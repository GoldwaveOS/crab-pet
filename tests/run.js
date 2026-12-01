'use strict';
// Dependency-free test suite:  node tests/run.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-test-'));
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude-config');          // tests must never see the real ~/.claude chats
let passed = 0; let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

const { Brain } = require('../app/core/brain');
const { PetServer } = require('../app/core/server');
const { Config } = require('../app/core/config');

function brainAt() { const c = { t: 0 }; const b = new Brain({ now: () => c.t, sleepAfterSec: 90, typingForAnyWork: false }); return { b, c, ev: (e) => b.handle(Object.assign({ session_id: 's' }, e)) }; }

async function startServer(cfg = {}) {
  const home = fs.mkdtempSync(path.join(tmp, 'home-'));
  const config = new Config(home); Object.assign(config.data, cfg);
  const brain = new Brain({});
  const server = new PetServer({ home, brain, config });
  server.findKnownClaude = () => []; server.findRunningClaude = async () => [];   // never run the real Claude installed on this machine
  const info = await server.start();
  return { home, config, brain, server, info };
}
function req(info, method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: '127.0.0.1', port: info.port, path: route, method, headers: Object.assign({ 'x-pet-token': info.token }, data ? { 'content-type': 'application/json' } : {}, headers) }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, json: b ? JSON.parse(b) : null }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}

(async () => {
  console.log('brain (state machine)');
  await test('tools map to animations and settle back to idle', () => {
    const { b, c, ev } = brainAt();
    ev({ event: 'SessionStart' }); assert.strictEqual(b.current, 'happy');
    c.t += 2000; b.tick(); assert.strictEqual(b.current, 'idle');
    ev({ event: 'UserPromptSubmit', prompt_len: 5 }); assert.strictEqual(b.current, 'reading');
    c.t += 3000; b.tick(); assert.strictEqual(b.current, 'thinking');
    ev({ event: 'PreToolUse', tool_name: 'Edit' }); assert.strictEqual(b.current, 'typing');
    ev({ event: 'PostToolUse', tool_name: 'Edit' }); assert.strictEqual(b.current, 'typing'); // sticky: no flicker between tool calls
    ev({ event: 'PreToolUse', tool_name: 'Grep' }); assert.strictEqual(b.current, 'reading');
    ev({ event: 'Stop' }); assert.strictEqual(b.current, 'happy');
    c.t += 4000; b.tick(); assert.strictEqual(b.current, 'idle');
  });
  await test('permission request -> alert until resolved; tool failure -> error', () => {
    const { b, c, ev } = brainAt();
    ev({ event: 'PreToolUse', tool_name: 'Bash' });
    ev({ event: 'PermissionRequest', tool_name: 'Bash' }); assert.strictEqual(b.current, 'alert');
    ev({ event: 'PostToolUse', tool_name: 'Bash' }); assert.notStrictEqual(b.current, 'alert');
    ev({ event: 'PostToolUseFailure', tool_name: 'Bash' }); assert.strictEqual(b.current, 'error');
    c.t += 2500; b.tick(); assert.notStrictEqual(b.current, 'error');
  });
  await test('"!" alert ends: by timeout (Esc/no event), by any next event of the session (deny), by PermissionDenied, and by the pet buttons', () => {
    let x = brainAt();
    x.ev({ event: 'PermissionRequest', tool_name: 'Bash' }); assert.strictEqual(x.b.current, 'alert');
    x.c.t += 24000; x.b.tick(); assert.strictEqual(x.b.current, 'alert', 'still waiting');
    x.c.t += 2000; x.b.tick(); assert.notStrictEqual(x.b.current, 'alert', 'gives up after ~25 s even if nothing arrives');
    x = brainAt(); x.ev({ event: 'PermissionRequest' }); x.ev({ event: 'PreToolUse', tool_name: 'Read' }); assert.notStrictEqual(x.b.current, 'alert', 'next tool after a denial');
    x = brainAt(); x.ev({ event: 'PermissionRequest' }); x.ev({ event: 'PermissionDenied' }); assert.notStrictEqual(x.b.current, 'alert');
    x = brainAt(); x.ev({ event: 'PermissionRequest' }); x.b.clearPerm('s'); assert.notStrictEqual(x.b.current, 'alert', 'pet Allow/Deny buttons');
    x = brainAt(); x.ev({ event: 'PermissionRequest' }); x.ev({ event: 'Notification', notification_type: 'permission_prompt' }); assert.strictEqual(x.b.current, 'alert', 'the follow-up notification must not end it');
    x.ev({ event: 'SubagentStop' }); assert.strictEqual(x.b.current, 'alert');
  });
  await test('StopFailure -> error; idle for a while -> sleeping; any event wakes', () => {
    const { b, c, ev } = brainAt();
    ev({ event: 'StopFailure', error_type: 'rate_limit' }); assert.strictEqual(b.current, 'error');
    c.t += 6000; b.tick(); assert.strictEqual(b.current, 'idle');
    c.t += 100000; b.tick(); assert.strictEqual(b.current, 'sleeping');
    ev({ event: 'UserPromptSubmit', prompt_len: 1 }); assert.notStrictEqual(b.current, 'sleeping');
  });
  await test('break reminder: Claude busy for 2+ minutes -> one longWorking event per turn', () => {
    const c = { t: 1000 }; const b = new Brain({ now: () => c.t, longWorkSec: 120 }); const got = []; b.on('longWorking', (e) => got.push(e));
    b.handle({ event: 'UserPromptSubmit', session_id: 'W', cwd: '/p' }); c.t += 100000; b.tick(); assert.strictEqual(got.length, 0);
    c.t += 30000; b.tick(); b.tick(); assert.strictEqual(got.length, 1); c.t += 600000; b.tick(); assert.strictEqual(got.length, 1, 'only once per turn');
    b.handle({ event: 'Stop', session_id: 'W' }); b.handle({ event: 'UserPromptSubmit', session_id: 'W' }); c.t += 130000; b.tick(); assert.strictEqual(got.length, 2, 'next turn can remind again');
  });
  await test('phrases file + all UI strings used by the menu exist in both languages', () => {
    const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'data', 'phrases.json'), 'utf8'));
    for (const l of ['ru', 'en']) { assert.ok(p[l].length >= 25 && p[l].every((x) => typeof x === 'string' && x.length > 5 && x.length < 220), l); assert.strictEqual(new Set(p[l]).size, p[l].length, 'no duplicates ' + l); assert.ok(p.care[l].length >= 5, 'care ' + l); }
    const T = require('../app/core/i18n').T; const used = new Set(); for (const f of ['app/main.js', 'app/renderer/pet.js', 'app/renderer/chat.js']) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/\b(?:tr|T)\('(\w+)'\)/g)) used.add(m[1]);
    for (const k of used) for (const l of ['ru', 'en']) assert.ok(T[l][k], `missing string ${l}.${k}`);
  });
  await test('neverSleep: no automatic sleep (manual sleep still works, toggling off restores it)', () => {
    const c = { t: 0 }; const b = new Brain({ now: () => c.t, sleepAfterSec: 90, neverSleep: true });
    c.t += 10 * 3600 * 1000; b.tick(); assert.strictEqual(b.current, 'idle');
    b.sleep(); assert.strictEqual(b.current, 'sleeping'); b.wake(); assert.strictEqual(b.current, 'idle');
    b.setNeverSleep(false); c.t += 100000; b.tick(); assert.strictEqual(b.current, 'sleeping');
  });
  await test('child (`claude -p --resume`) sessions never end/replace the real session', () => {
    const { b, ev } = brainAt();
    ev({ event: 'SessionStart', claude_pid: 111 });
    ev({ event: 'SessionStart', child: true, claude_pid: 222 });
    ev({ event: 'SessionEnd', child: true });
    assert.strictEqual(b.sessions.size, 1); assert.strictEqual(b.sessions.get('s').pid, 111);
  });
  await test('sweep drops sessions whose claude process died', () => {
    const { b, ev } = brainAt(); ev({ event: 'SessionStart', claude_pid: 4242 });
    assert.deepStrictEqual(b.sweep(() => true), []); assert.deepStrictEqual(b.sweep(() => false), ['s']);
  });

  await test('regular chat: "writing" detector -> typing, finish -> happy, no stuck state', () => {
    const { b, c } = brainAt();
    b.setChatBusy(true); assert.strictEqual(b.current, 'typing');
    c.t += 3000; b.setChatBusy(false); assert.strictEqual(b.current, 'happy');
    c.t += 3000; b.tick(); assert.strictEqual(b.current, 'idle');
    b.setChatBusy(true); c.t += 300; b.setChatBusy(false); assert.notStrictEqual(b.current, 'happy'); // flicker: no celebration
  });

  console.log('insistent call');
  const nagBrain = () => {
    const c = { t: 0 }; const b = new Brain({ now: () => c.t, nagAfterSec: 45 }); const got = []; b.on('nag', (e) => got.push(e));
    const ev = (event, session_id = 'a') => b.handle({ event, session_id, cwd: '/w/proj', tool_name: 'Bash' });
    const run = (sec) => { for (let i = 0; i < sec; i++) { c.t += 1000; b.tick(); } };
    return { b, ev, run, got };
  };
  await test('an unanswered permission calls you at 45 s, 90 s and 135 s, then gives up', () => {
    const { b, ev, run, got } = nagBrain(); b.setAtClaude(false); ev('PermissionRequest');
    run(44); assert.strictEqual(got.length, 0); run(2); assert.deepStrictEqual(got, [{ session_id: 'a', cwd: '/w/proj' }]);
    ev('Notification');                                             // other noise from the same request changes nothing
    run(45); assert.strictEqual(got.length, 2); run(500); assert.strictEqual(got.length, 3);
    assert.ok(b.waiting('a')); ev('PostToolUse'); assert.ok(!b.waiting('a'));
  });
  await test('no call when you have seen Claude, already answered, the foreground is unknown, or it is switched off', () => {
    { const { ev, run, got } = nagBrain(); ev('PermissionRequest'); run(200); assert.strictEqual(got.length, 0, 'unknown foreground'); }
    { const { b, ev, run, got } = nagBrain(); b.setAtClaude(false); ev('PermissionRequest'); run(10); b.setAtClaude(true); run(5); b.setAtClaude(false); run(200); assert.strictEqual(got.length, 0, 'visited Claude (it may be running the approved command)'); }
    { const { b, ev, run, got } = nagBrain(); b.setAtClaude(true); ev('PermissionRequest'); b.setAtClaude(false); run(200); assert.strictEqual(got.length, 0, 'was looking at Claude'); }
    { const { b, ev, run, got } = nagBrain(); b.setAtClaude(false); ev('PermissionRequest'); run(20); ev('PostToolUse'); run(200); assert.strictEqual(got.length, 0, 'answered'); }
    { const c = { t: 0 }; const b = new Brain({ now: () => c.t, nagAfterSec: 0 }); let n = 0; b.on('nag', () => n++); b.setAtClaude(false); b.handle({ event: 'PermissionRequest', session_id: 'z' }); c.t = 999000; b.tick(); assert.strictEqual(n, 0, 'off'); }
  });

  console.log('task summary / victory');
  const turnBrain = () => {
    const c = { t: 1000 }; const b = new Brain({ now: () => c.t }); const got = []; b.on('summary', (e) => got.push(e));
    const ev = (event, extra) => b.handle(Object.assign({ event, session_id: 's', cwd: '/w/proj' }, extra));
    const ok = (tool_name, extra) => ev('PostToolUse', Object.assign({ tool_name }, extra));
    const fail = (tool_name, extra) => ev('PostToolUseFailure', Object.assign({ tool_name }, extra));
    return { b, c, ev, ok, fail, got };
  };
  await test('a finished turn reports duration, distinct files, commands and errors, then starts from zero', () => {
    const { c, ev, ok, fail, got } = turnBrain(); ev('UserPromptSubmit');
    ok('Edit', { file_key: 'f1' }); ok('Write', { file_key: 'f2' }); ok('Edit', { file_key: 'f1' }); ok('Read', { file_key: 'f9' });
    ok('Bash', { tool_hint: 'npm test' }); fail('PowerShell', { tool_hint: 'dir x' }); fail('Edit', { file_key: 'f3' });
    ok('Bash', { child: true });                                       // the pet's own resume child is not your task
    c.t += 245000; ev('Stop');
    assert.deepStrictEqual(got, [{ session_id: 's', cwd: '/w/proj', sec: 245, files: 2, commands: 2, errors: 2, victory: 0 }]);
    ev('UserPromptSubmit'); c.t += 1000; ev('Stop');
    assert.deepStrictEqual([got[1].files, got[1].commands, got[1].errors, got[1].victory], [0, 0, 0, 0]);
    ev('Stop'); assert.strictEqual(got.length, 2, 'a Stop without a prompt has nothing to report');
  });
  await test('victory: the same command succeeds after 3+ failures, even with edits in between', () => {
    const { b, ev, ok, fail, got } = turnBrain(); ev('UserPromptSubmit');
    for (let i = 0; i < 6; i++) { fail('Bash', { tool_hint: 'npm test' }); ok('Edit', { file_key: 'a' }); }
    ok('Bash', { tool_hint: 'npm test -- --watch=false' }); ev('Stop');
    assert.strictEqual(got[0].victory, 7); assert.strictEqual(b.current, 'victory');
  });
  await test('no victory: two failures, a different command succeeding, giving up, or a failed turn', () => {
    const { b, ev, ok, fail, got } = turnBrain();
    ev('UserPromptSubmit'); fail('Bash', { tool_hint: 'npm test' }); fail('Bash', { tool_hint: 'npm test' }); ok('Bash', { tool_hint: 'npm test' }); ev('Stop');
    ev('UserPromptSubmit'); for (let i = 0; i < 4; i++) fail('Bash', { tool_hint: 'npm test' }); ok('Bash', { tool_hint: 'ls' }); ev('Stop');
    assert.deepStrictEqual(got.map((g) => g.victory), [0, 0]); assert.strictEqual(b.current, 'happy');
    ev('UserPromptSubmit'); for (let i = 0; i < 4; i++) fail('Edit'); ok('Edit'); ev('StopFailure'); ev('UserPromptSubmit'); ev('Stop');
    assert.strictEqual(got[2].victory, 0, 'a failed turn does not carry over');
  });
  await test('summary line: Russian and English plurals, zero parts left out', () => {
    const { workLine } = require('../app/core/summary');
    assert.strictEqual(workLine('ru', { files: 1, commands: 2, errors: 5 }), '1 файл · 2 команды · 5 ошибок');
    assert.strictEqual(workLine('ru', { files: 11, commands: 21, errors: 0 }), '11 файлов · 21 команда');
    assert.strictEqual(workLine('ru', { files: 22, commands: 0, errors: 112 }), '22 файла · 112 ошибок');
    assert.strictEqual(workLine('en', { files: 1, commands: 2, errors: 1 }), '1 file · 2 commands · 1 error');
    assert.strictEqual(workLine('en', { files: 0, commands: 0, errors: 0 }), '');
  });

  console.log('beach ball');
  const { BeachBall } = require('../app/core/ball');
  const AREA = { x: 100, y: 50, width: 1600, height: 900 }; const GROUND = 950;
  const mkBall = (opts) => new BeachBall(Object.assign({ area: AREA, ground: GROUND, scale: 4, minX: AREA.x + 160, maxX: AREA.x + AREA.width - 160, x: 900, rng: () => 0.7 }, opts));
  const play = (b, sec, check) => { const ev = []; for (let i = 0; i < sec * 60; i++) { ev.push(...b.step(1 / 60)); if (check) check(b); } return ev; };
  await test('the ball starts resting on the ground and nothing happens until you throw it', () => {
    const b = mkBall(); const x = b.x; assert.deepStrictEqual(play(b, 5), []); assert.ok(b.resting && b.x === x && Math.abs(b.y + b.r - GROUND) < 1);
  });
  await test('a ball dropped over the crab is hit back up and counted', () => {
    const b = mkBall(); b.grab(); b.drag(900, 200, 0); b.release(500);
    let top = Infinity; const ev = [];
    for (let i = 0; i < 120 && !ev.length; i++) ev.push(...b.step(1 / 60));
    assert.deepStrictEqual(ev, [{ type: 'hit', hits: 1 }]); assert.ok(b.vy < 0, 'flying up');
    for (let i = 0; i < 30; i++) { b.step(1 / 60); top = Math.min(top, b.y); } assert.ok(top < GROUND - 300);
  });
  await test('the crab runs to where the ball will come down; the rally gets harder until the ball drops', () => {
    const b = mkBall({ x: 300 }); b.throw(700, 200, 0, -300);                       // lands 400 px away from where the crab stands
    let outside = 0; const ev = play(b, 600, (s) => { if (s.crabX < AREA.x + 160 || s.crabX > AREA.x + AREA.width - 160) outside++; });
    const drop = ev.find((e) => e.type === 'drop'); assert.ok(drop, 'eventually missed'); assert.ok(drop.hits >= 3 && drop.hits <= 40, 'rally length ' + drop.hits);
    assert.strictEqual(ev.filter((e) => e.type === 'drop').length, 1, 'one fall is reported once'); assert.strictEqual(b.hits, 0); assert.ok(b.resting); assert.strictEqual(outside, 0);
  });
  await test('a hard throw nobody can reach: it falls, and the ball never leaves the screen', () => {
    let seed = 1; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const b = mkBall({ rng });
    for (let n = 0; n < 60; n++) {
      b.throw(AREA.x + 40 + rng() * 1500, AREA.y + 40 + rng() * 800, (rng() - 0.5) * 20000, (rng() - 0.5) * 20000);
      play(b, 2, (s) => assert.ok(s.x - s.r >= AREA.x - 0.5 && s.x + s.r <= AREA.x + AREA.width + 0.5 && s.y - s.r >= AREA.y - 0.5 && s.y + s.r <= GROUND + 0.5, 'inside: ' + [s.x, s.y]));
    }
  });
  await test('under the landing spot the crab stands still: no stop-and-go while the prediction wobbles by a pixel', () => {
    for (const vx of [40, 120, -90]) {
      const b = mkBall({ x: 300 }); b.throw(700, 200, vx, -300);
      let toggles = 0; let was = false; let hit = false;
      for (let i = 0; i < 400 && !hit; i++) { hit = b.step(i % 2 ? 0.031 : 0.015).length > 0; if (!hit && b.moving !== was) { toggles++; was = b.moving; } }   // uneven frames, like a Windows timer
      assert.ok(hit, 'still reaches it, vx ' + vx); assert.ok(toggles <= 2, 'sets off once, stops once; vx ' + vx + ': ' + toggles);
    }
  });
  await test('the throw follows the speed of your hand, and a held ball stays in it', () => {
    const b = mkBall(); b.grab(); for (let i = 0; i <= 6; i++) b.drag(500 + i * 20, 400, 1000 + i * 20);
    assert.deepStrictEqual(play(b, 1), []); assert.deepStrictEqual([b.x, b.y], [620, 400]);
    b.release(1125); assert.ok(b.vx > 800 && b.vx < 1200 && Math.abs(b.vy) < 1, 'vx ' + b.vx);
    b.grab(); b.drag(500, 400, 3000); b.release(3800); assert.deepStrictEqual([b.vx, b.vy], [0, 0], 'let go while holding still');
  });

  console.log('presses');
  await test('a press eaten by Windows (window that cannot take focus) is handed to the page', () => {
    const { keepPresses } = require('../app/core/presses');
    let hook = null; const sent = [];
    const win = { hookWindowMessage: (msg, cb) => { assert.strictEqual(msg, 0x21); hook = cb; }, getBounds: () => ({ x: 400, y: 500 }), webContents: { sendInputEvent: (e) => sent.push(e) } };
    const screen = { getCursorScreenPoint: () => ({ x: 450, y: 590 }) };
    keepPresses(win, screen, 'linux'); assert.strictEqual(hook, null, 'Windows only');
    keepPresses(win, screen, 'win32');
    const press = (msg) => { const l = Buffer.alloc(8); l.writeUInt16LE(1, 0); l.writeUInt16LE(msg, 2); hook(Buffer.alloc(8), l); };
    press(0x201); press(0x204); press(0x207);                        // left, right, middle (ignored)
    assert.deepStrictEqual(sent.map((e) => [e.type, e.button, e.x, e.y, e.globalX, e.globalY]), [['mouseDown', 'left', 50, 90, 450, 590], ['mouseDown', 'right', 50, 90, 450, 590]]);
  });

  console.log('regular chat');
  await test('the text goes into a claude:// link; too long for Windows -> clipboard, never cut short', () => {
    const { chatLink } = require('../app/core/regularchat');
    assert.deepStrictEqual(chatLink('привет & пока? #1'), { url: 'claude://claude.ai/new?q=' + encodeURIComponent('привет & пока? #1'), paste: false });
    assert.deepStrictEqual(chatLink('я'.repeat(400)), { url: 'claude://claude.ai/new', paste: true });
    const edge = 2081 - 'claude://claude.ai/new?q='.length;
    assert.strictEqual(chatLink('a'.repeat(edge)).paste, false); assert.strictEqual(chatLink('a'.repeat(edge + 1)).paste, true);
    assert.strictEqual(chatLink('half an emoji \ud800').paste, false, 'does not throw');
  });

  // the clipboard of Electron 44+: everything returns a promise and whole items are read and written
  const chatRig = (paste, { platform = 'win32', before = 'old clipboard', openFails = false, readFails = false } = {}) => {
    class Item { constructor(data) { this.data = data; this.types = Object.keys(data); } async getType(t) { return this.data[t]; } }
    const cb = { items: before ? [new Item({ 'text/plain': before, 'image/png': 'PICTURE' })] : [new Item({})],
      read: async () => { if (readFails) throw new Error('busy'); return cb.items; }, readText: async () => (cb.items[0] && cb.items[0].data['text/plain']) || '',
      writeText: async (t) => { cb.items = [new Item({ 'text/plain': t })]; }, write: async (items) => { cb.items = items; }, clear: () => { cb.items = []; } };
    const rig = { cb, opened: [], later: [], pasted: 0, value: () => cb.readText(), runLater: () => Promise.all(rig.later.map((f) => f())) };
    rig.send = (text) => require('../app/core/regularchat').sendToChat(text, { platform, clipboard: cb, ClipboardItem: Item, paste: async () => { rig.pasted++; return paste; },
      openLink: async (u) => { if (openFails) throw new Error('no app'); rig.opened.push(u); }, later: (fn) => rig.later.push(fn) });
    return rig;
  };
  await test('pasted into the open chat: no new chat, your clipboard comes back unless you copied something meanwhile', async () => {
    const a = chatRig('pasted'); assert.deepStrictEqual(await a.send('привет'), { ok: true, via: 'chat', status: 'chatPasted' });
    assert.deepStrictEqual([a.opened, await a.value()], [[], 'привет'], 'still there while Claude reads it'); await a.runLater();
    assert.deepStrictEqual([await a.value(), a.cb.items[0].types], ['old clipboard', ['text/plain', 'image/png']], 'every format is back');
    const b = chatRig('pasted'); await b.send('привет'); await b.cb.writeText('something new'); await b.runLater(); assert.strictEqual(await b.value(), 'something new');
    const c = chatRig('pasted', { before: '' }); await c.send('x'); await c.runLater(); assert.deepStrictEqual(c.cb.items, []);
    const d = chatRig('pasted', { readFails: true }); await d.send('x'); await d.runLater(); assert.strictEqual(await d.value(), 'x', 'could not save it, so never wipe');
  });
  await test('Claude could not be brought forward: the text stays in the clipboard, nothing else happens', async () => {
    for (const result of ['blocked', 'garbage', '']) { const a = chatRig(result); assert.strictEqual((await a.send('важное')).status, 'chatPaste'); assert.deepStrictEqual([a.opened, await a.value(), a.later.length], [[], 'важное', 0]); }
  });
  await test('no Claude window: a new chat by link; too long or no app never loses the text', async () => {
    const a = chatRig('nowindow'); assert.strictEqual((await a.send('hi')).status, 'chatOpened'); assert.deepStrictEqual([a.opened.length, await a.value()], [1, 'old clipboard']);
    const long = 'я'.repeat(400); const b = chatRig('nowindow'); assert.strictEqual((await b.send(long)).status, 'chatPaste'); assert.deepStrictEqual([b.opened, await b.value()], [['claude://claude.ai/new'], long]);
    const c = chatRig('nowindow', { openFails: true }); assert.deepStrictEqual(await c.send(long), { ok: false, error: 'noDesktop' }); assert.strictEqual(await c.value(), long);
    const d = chatRig('pasted', { platform: 'darwin' }); await d.send('hi'); assert.deepStrictEqual([d.pasted, d.opened.length, await d.value()], [0, 1, 'old clipboard']);
  });
  await test('the paste script never presses Enter', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app', 'core', 'ps', 'paste.ps1'), 'utf8');
    assert.ok(/^[\x00-\x7f]*$/.test(src), 'ASCII only'); assert.ok(!/0x0D|SendKeys|ENTER\}|~/i.test(src.replace(/^#.*$/gm, '')), 'no Enter key');
    assert.ok(src.indexOf('-ne $h) { \'blocked\'') > 0 && src.indexOf('-ne $h) { \'blocked\'') < src.indexOf('keybd_event($'), 'checks the window before typing');
  });

  console.log('electron upgrade');
  await test('an older Electron does not count as installed, but is still there as a fallback', () => {
    const data = fs.mkdtempSync(path.join(tmp, 'data-')); const el = path.join(data, 'node_modules', 'electron'); fs.mkdirSync(path.join(el, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(el, 'path.txt'), 'electron.exe'); fs.writeFileSync(path.join(el, 'dist', 'electron.exe'), '');
    const ask = (version) => { fs.writeFileSync(path.join(el, 'package.json'), JSON.stringify({ version }));
      return JSON.parse(spawnSync(process.execPath, ['-e', 'const C = require(process.argv[1]); console.log(JSON.stringify([!!C.findElectron(), !!C.findElectron(true)]))', path.join(ROOT, 'scripts', 'common.js')], { env: Object.assign({}, process.env, { CLAUDE_PLUGIN_DATA: data }), encoding: 'utf8' }).stdout); };
    const wanted = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies.electron;
    assert.deepStrictEqual(ask('33.4.11'), [false, true]); assert.deepStrictEqual(ask(wanted), [true, true]);
  });

  console.log('jokes');
  await test('a joke card reports its size while its window is still hidden (no animation frames there)', () => {
    const el = () => ({ style: {}, className: '', textContent: '', offsetWidth: 200, offsetHeight: 80, classList: { add() {}, remove() {} } });
    const els = { card: el(), img: el(), cap: el() }; let show; let ready = null;
    const window = { api: { onMemeShow: (f) => { show = f; }, onMemeOut() {}, memeReady: (size) => { ready = size; }, memeDismiss() {} } };
    const document = { getElementById: (id) => els[id], body: { addEventListener() {} } };
    new Function('window', 'document', 'requestAnimationFrame', fs.readFileSync(path.join(ROOT, 'app', 'renderer', 'meme.js'), 'utf8'))(window, document, () => {});   // frames never come
    show({ text: 'шутка' }); assert.deepStrictEqual(ready, { w: 210, h: 90 });
  });

  console.log('languages');
  const EXTRA = ['zh', 'hi', 'es', 'ar', 'fr'];
  await test('every extra language has every text, with the same {placeholders}', () => {
    const { LOCALES } = require('../app/core/locales'); const { T } = require('../app/core/i18n');
    assert.deepStrictEqual(Object.keys(LOCALES), EXTRA);
    assert.deepStrictEqual(Object.keys(T.ru).sort(), Object.keys(T.en).sort(), 'ru and en');
    const marks = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    const enP = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'data', 'comments.json'), 'utf8')).en;
    const cos = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'sprites', 'cosmetics.json'), 'utf8'));
    for (const [code, l] of Object.entries(LOCALES)) {
      assert.ok(l.name, code + ' name');
      assert.deepStrictEqual(Object.keys(l.ui).sort(), Object.keys(T.en).sort(), code + ' ui keys');
      for (const [k, v] of Object.entries(l.ui)) { assert.ok(typeof v === 'string' && (v.trim() || !T.en[k].trim()), code + '.' + k); assert.strictEqual(marks(v), marks(T.en[k]), code + '.' + k + ' placeholders'); }
      assert.ok(l.phrases.length >= 25 && new Set(l.phrases).size === l.phrases.length && l.phrases.every((x) => x.length > 5 && x.length < 220), code + ' phrases');
      assert.ok(l.care.length >= 5, code + ' care');
      assert.deepStrictEqual(Object.keys(l.comments).sort(), Object.keys(enP).sort(), code + ' comment categories');
      for (const [c, list] of Object.entries(l.comments)) { assert.ok(list.length >= 2 && list.every((x) => x.length > 2 && x.length < 140), code + '.' + c); for (const x of list) assert.strictEqual(marks(x), marks(enP[c][0]), code + '.' + c + ' placeholders'); }
      const { DEFS } = require('../app/core/achievements');
      for (const d of DEFS) assert.ok(d.name[code] && d.desc[code], code + ' achievement ' + d.id);
      for (const g of ['colors', 'hats', 'glasses', 'extras']) for (const id of Object.keys(cos[g])) assert.ok(l.cosmetics[g][id], code + ' cosmetics ' + id);
      for (const k of ['files', 'commands', 'errors']) assert.ok(l.words[k].other, code + ' word ' + k);
      const { workLine } = require('../app/core/summary'); const work = { files: 3, commands: 1, errors: 2 }; const line = workLine(code, work);
      assert.ok(line.split(' · ').length === 3 && !line.includes('undefined') && line !== workLine('en', work), code + ': ' + line);
    }
  });
  await test('automatic language follows the system, a choice wins, unknown falls back to English', () => {
    const { pick } = require('../app/core/i18n');
    assert.deepStrictEqual(['zh-CN', 'hi', 'es-ES', 'ar-SA', 'fr-FR', 'ru-RU', 'de-DE', ''].map((s) => pick('auto', s)), ['zh', 'hi', 'es', 'ar', 'fr', 'ru', 'en', 'en']);
    assert.strictEqual(pick('fr', 'ru-RU'), 'fr'); assert.strictEqual(pick('xx', 'es'), 'es');
  });
  await test('windows take their texts from the table, not from a Russian-or-English switch', () => {
    for (const f of fs.readdirSync(path.join(ROOT, 'app', 'renderer')).filter((x) => x.endsWith('.js') && x !== 'checkers.js')) {
      const src = fs.readFileSync(path.join(ROOT, 'app', 'renderer', f), 'utf8'); assert.ok(!/[\u0430-\u044f]{3}|lang === 'ru'/i.test(src), f);
    }
    assert.ok(!/lang === 'ru'/.test(fs.readFileSync(path.join(ROOT, 'app', 'main.js'), 'utf8')), 'main.js');
  });

  console.log('easter egg');
  await test('the little crabs leave the crab, form the man for 5 seconds and come home', () => {
    const N = require('../app/renderer/nano');
    assert.ok(N.MAN.every((r) => r.length === N.MAN[0].length) && N.MAN.every((r) => r === [...r].reverse().join('')), 'a symmetric picture');
    const from = { x: 88, y: 204, w: 144, h: 102 }; let seed = 3; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [width, height] of [[320, 318], [320, 430], [384, 486]]) {
      const { cell, parts } = N.plan({ width, height, from, top: 46, rng }); assert.ok(parts.length > 100 && cell >= 10, 'cell ' + cell);
      const inside = (p) => p.x >= 0 && p.y >= 40 && p.x + cell <= width && p.y + cell <= height;
      for (const p of parts) {
        const a = N.at(p, 0); const b = N.at(p, N.GATHER + 1); const c = N.at(p, N.GATHER + N.HOLD - 1); const d = N.at(p, N.TOTAL);
        assert.ok(a.x >= from.x && a.x <= from.x + from.w && a.y >= from.y && a.y <= from.y + from.h, 'starts inside the crab');
        assert.deepStrictEqual([b.x, b.y, c.x, c.y], [p.x1, p.y1, p.x1, p.y1]); assert.ok(inside(b), 'the man fits the window');
        assert.deepStrictEqual([d.x, d.y], [a.x, a.y], 'comes back');
      }
    }
    assert.strictEqual(N.HOLD, 5000); assert.deepStrictEqual([0, N.GATHER, N.GATHER + 4999, N.GATHER + 5000, N.TOTAL].map(N.phase), ['break', 'pose', 'pose', 'back', 'done']);
    assert.strictEqual(N.WORDS, 'NANOMACHINES SON!');
  });
  await test('only the YouTube song in a browser counts, and only a yes leaves the watcher, never the title', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app', 'core', 'ps', 'watch.ps1'), 'utf8');
    const song = new RegExp(/\$songRx = '(.*)'/.exec(src)[1], 'i'); const browsers = new RegExp(/\$browsers = '(.*)'/.exec(src)[1], 'i');
    for (const t of ['Metal Gear Rising: Revengeance OST - It Has To Be This Way Extended - YouTube - Google Chrome', '(3) IT HAS TO BE THIS WAY (lyrics) - YouTube \u2014 Mozilla Firefox', 'It Has to Be This Way - YouTube Music']) assert.ok(song.test(t), t);
    for (const t of ['It Has To Be This Way - lyrics site - Google Chrome', 'YouTube - Google Chrome', 'Rules of Nature - YouTube', 'YouTube trick: it has to be done this way']) assert.ok(!song.test(t), 'must not match: ' + t);
    assert.ok(['chrome', 'msedge', 'firefox', 'browser', 'opera'].every((p) => browsers.test(p)) && !['code', 'claude', 'telegram'].some((p) => browsers.test(p)));
    assert.ok(src.includes("$env:PET_EGG -eq '1'"), 'switch'); assert.ok(src.includes("Emit @{ k = 'song' }"), 'a bare signal');
    assert.strictEqual((src.match(/\$title/g) || []).length, 2, 'the title is read once and compared once');
    assert.strictEqual(new (require('../app/core/config').Config)(fs.mkdtempSync(path.join(tmp, 'egg-'))).get('egg'), true);
  });

  await test('a return counts once the title was out of front for over 5 seconds; popups and quick switches do not', () => {
    if (process.platform !== 'win32') return;
    const src = fs.readFileSync(path.join(ROOT, 'app', 'core', 'ps', 'watch.ps1'), 'utf8').replace(/\r\n/g, '\n');
    const song = 'It Has To Be This Way - YouTube'; const other = 'Cats - YouTube';
    const steps = [                                                         // [title in the browser in front, second, signal]
      [other, 0, 0], [song, 1, 1], ['', 2, 0], [song, 3, 0], [song, 7, 0], [song, 11, 0],  // a popup, then watching on
      [song, 600, 1],                                                       // back to the same tab from another program
      ['youtube.com/watch', 601, 0], [song, 603, 0],                        // the same retry is not counted twice
      [other, 610, 0], [song, 623, 1],                                      // another tab for a while
      [other, 624, 0], [song, 627, 0]];                                     // a quick look elsewhere
    const script = [/\$songRx = '.*'/.exec(src)[0], /^.*\$songAt = \[DateTime\]::MinValue.*$/m.exec(src)[0], /function Test-Song[\s\S]*?\n\}/.exec(src)[0], '$t0 = Get-Date',
      ...steps.map(([t, sec]) => "[int](Test-Song '" + t + "' $t0.AddSeconds(" + sec + '))')].join('\n');
    const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    assert.strictEqual(out.trim().split(/\s+/).join(''), steps.map((s) => s[2]).join(''));
  });

  console.log('config');
  await test('new reminder / meme / friend frequencies; a saved copy of an old default is upgraded once, a user value is kept', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'cfg-'));
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ careEveryMin: 45, longWorkSec: 120, friendEveryMin: [45, 90], memeMinMin: 12, memeMaxMin: 40 }));
    const keys = ['careEveryMin', 'longWorkSec', 'friendEveryMin', 'memeMinMin', 'memeMaxMin'];
    const c = new Config(dir);
    assert.deepStrictEqual(keys.map((k) => c.get(k)), [70, 300, [25, 50], 7, 40]);
    c.set('careEveryMin', 45);
    assert.strictEqual(new Config(dir).get('careEveryMin'), 45, 'chosen again by the user: stays');
  });

  console.log('desktop anchor');
  const anchor = require('../app/core/anchor');
  await test('pet sits at the app window corner, follows it, remembers drag offset', () => {
    const app = { l: 100, t: 50, r: 1100, b: 750 }; const size = { width: 320, height: 390 };
    const p = anchor.position(app, size, {});
    assert.deepStrictEqual(p, { x: 1100 - 320 - 16, y: 750 - 390 - 6 });
    const moved = anchor.position({ l: 300, t: 150, r: 1300, b: 850 }, size, {});
    assert.deepStrictEqual([moved.x - p.x, moved.y - p.y], [200, 100]);
    const off = anchor.offsetFrom(app, size, { x: p.x - 120, y: p.y - 40 }); assert.deepStrictEqual(off, { dx: -120, dy: -40 });
    assert.deepStrictEqual(anchor.position(app, size, off), { x: p.x - 120, y: p.y - 40 });
  });
  await test('visibility: hidden when app absent/minimised, floating fallback, user-hidden wins', () => {
    assert.strictEqual(anchor.visible({ present: true, min: false }), true);
    assert.strictEqual(anchor.visible({ present: true, min: true }), false);
    assert.strictEqual(anchor.visible({ present: false }), false);
    assert.strictEqual(anchor.visible({ present: false, floating: true }), true);
    assert.strictEqual(anchor.visible({ present: true, userHidden: true }), false);
  });

  await test('long task (>= threshold) emits longDone with the duration; short ones do not', () => {
    const c = { t: 0 }; const b = new Brain({ now: () => c.t, longTaskSec: 20 }); const got = []; b.on('longDone', (e) => got.push(e));
    b.handle({ event: 'UserPromptSubmit', session_id: 'L', cwd: '/p' }); c.t += 5000; b.handle({ event: 'Stop', session_id: 'L', cwd: '/p' }); assert.strictEqual(got.length, 0);
    b.handle({ event: 'UserPromptSubmit', session_id: 'L', cwd: '/p' }); c.t += 65000; b.handle({ event: 'Stop', session_id: 'L', cwd: '/p' });
    assert.strictEqual(got.length, 1); assert.strictEqual(Math.round(got[0].sec), 65);
    b.handle({ event: 'UserPromptSubmit', session_id: 'L', child: true }); c.t += 90000; b.handle({ event: 'Stop', session_id: 'L', child: true }); assert.strictEqual(got.length, 1, 'pet-originated child turns are ignored');
  });

  await test('fullscreen detection: apps covering the whole display hide the pet; desktop shell / Claude / smaller windows do not', () => {
    const disp = { width: 1920, height: 1080 }; const A = require('../app/core/anchor');
    assert.ok(A.isFullscreen({ l: 0, t: 0, r: 1920, b: 1080 }, disp, 'vlc')); assert.ok(A.isFullscreen({ l: -1, t: -1, r: 1921, b: 1081 }, disp, 'game'));
    assert.ok(!A.isFullscreen({ l: 0, t: 0, r: 1920, b: 1080 }, disp, 'explorer')); assert.ok(!A.isFullscreen({ l: 0, t: 0, r: 1920, b: 1080 }, disp, 'Claude'));
    assert.ok(!A.isFullscreen({ l: 0, t: 0, r: 1920, b: 1040 }, disp, 'chrome'), 'maximised (taskbar visible) is not full screen'); assert.ok(!A.isFullscreen(null, disp, 'x'));
  });
  await test('turn event: every finished Claude turn reports its duration (for the daily summary); pet child turns do not', () => {
    const c = { t: 1000 }; const b = new Brain({ now: () => c.t }); const got = []; b.on('turn', (e) => got.push(e));
    b.handle({ event: 'UserPromptSubmit', session_id: 'S', cwd: '/p' }); c.t += 42000; b.handle({ event: 'Stop', session_id: 'S', cwd: '/p' });
    b.handle({ event: 'UserPromptSubmit', session_id: 'S', child: true }); c.t += 9000; b.handle({ event: 'Stop', session_id: 'S', child: true });
    assert.strictEqual(got.length, 1); assert.strictEqual(Math.round(got[0].sec), 42);
  });

  console.log('commentary / achievements / typing for any work');
  const { Commentator, categoryOf } = require('../app/core/commentary'); const { Achievements, streakOf } = require('../app/core/achievements');
  const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'data', 'comments.json'), 'utf8'));
  await test('comments: both languages cover every category; apps are classified by process name only', () => {
    const cats = Object.keys(lines.ru); assert.deepStrictEqual(Object.keys(lines.en).sort(), cats.slice().sort());
    for (const l of ['ru', 'en']) for (const c of cats) assert.ok(lines[l][c].length >= 2 && lines[l][c].every((x) => x.length > 8 && x.length < 140), l + '.' + c);
    assert.deepStrictEqual(['chrome', 'Code', 'WindowsTerminal', 'Telegram', 'spotify', 'steam', 'WINWORD', 'figma', 'notepad4'].map(categoryOf), ['browser', 'editor', 'terminal', 'messenger', 'music', 'game', 'office', 'design', '']);
  });
  await test('commentator: comments on any app (not only Claude), rate limited, remembers long stays, flags error streaks and many edits', () => {
    const T0 = Date.UTC(2026, 5, 1, 14, 0, 0); const mk = () => new Commentator({ lines, lang: 'ru', rng: () => 0.1 });
    let c = mk(); c.foreground('explorer', T0); c.foreground('Code', T0 + 1000); let r = c.foreground('chrome', T0 + 60000); assert.strictEqual(r.cat, 'browser'); assert.ok(lines.ru.browser.includes(r.text));
    assert.strictEqual(c.foreground('Code', T0 + 90000), null, 'global gap of 3 minutes'); r = c.foreground('discord', T0 + 290000); assert.strictEqual(r.cat, 'messenger', 'after the gap it comments again');
    c = mk(); c.foreground('chrome', T0); const lng = c.tick(T0 + 41 * 60000, 14); assert.strictEqual(lng.cat, 'longSame'); assert.ok(/41 минут/.test(lng.text));
    c = mk(); c.foreground('Code', T0); assert.strictEqual(c.tick(T0 + 1000, 2).cat, 'night'); assert.strictEqual(mk().tick(T0, 3), null, 'no app seen yet -> nothing to say');
    c = mk(); const ev = (e, t) => c.claude(e, T0 + t * 1000); ev({ event: 'PostToolUseFailure' }, 1); ev({ event: 'PostToolUseFailure' }, 2); assert.strictEqual(ev({ event: 'PostToolUseFailure' }, 3).cat, 'failStreak');
    ev({ event: 'PostToolUseFailure' }, 4); ev({ event: 'PostToolUse' }, 5); ev({ event: 'PostToolUseFailure' }, 6); assert.strictEqual(ev({ event: 'PostToolUseFailure' }, 7), null, 'a success resets the streak');
    c = mk(); let got = null; for (let i = 0; i < 15; i++) got = ev({ event: 'PreToolUse', tool_name: 'Edit' }, 10 + i) || got; assert.strictEqual(got.cat, 'manyFiles');
    c = mk(); assert.strictEqual(c.claude({ event: 'Stop' }, T0, 10).cat, 'firstDone'); assert.strictEqual(c.claude({ event: 'Stop' }, T0 + 400000, 10), null, 'only the first one of the day'); assert.strictEqual(c.claude({ event: 'Stop', child: true }, T0 + 9e6, 999), null);
    c = new Commentator({ lines, lang: 'en', rng: () => 0.1, perDay: 2, minGapMs: 0, catCooldownMs: 0 }); c.foreground('Code', T0); let n = 0; for (let i = 1; i < 10; i++) { c.foreground(i % 2 ? 'chrome' : 'Code', T0 + i * 60000) && n++; } assert.ok(n <= 2, 'daily cap');
  });
  await test('achievements: unlock once, from counters / today / streak; game results with level; streak maths', () => {
    const a = new Achievements(); assert.deepStrictEqual(a.evaluate({ todayTasks: 0, streak: 0 }), []);
    a.bump('tasks'); assert.deepStrictEqual(a.evaluate({ todayTasks: 1, streak: 1 }).map((d) => d.id), ['first_task']); assert.deepStrictEqual(a.evaluate({ todayTasks: 1, streak: 1 }), [], 'only once');
    a.game({ game: 'chess', result: 'w', level: 3 }); a.game({ game: 'ttt', result: 'd', level: 3 }); a.game({ game: 'ttt', result: 'd', level: 1 }); a.game({ game: 'snake', score: 23 });
    assert.deepStrictEqual(a.evaluate({ todayTasks: 12, streak: 7 }).map((d) => d.id).sort(), ['chess_hard', 'chess_win', 'snake_20', 'streak_7', 'ten_a_day', 'ttt_hard_draw'].sort());
    const days = { '2026-06-01': { tasks: 2 }, '2026-05-31': { tasks: 1 }, '2026-05-30': { tasks: 4 }, '2026-05-28': { tasks: 1 } };
    assert.strictEqual(streakOf(days, '2026-06-01'), 3); assert.strictEqual(streakOf(days, '2026-06-02'), 3, 'yesterday still counts'); assert.strictEqual(streakOf(days, '2026-06-04'), 0);
    assert.strictEqual(a.list().length, 14);
  });
  await test('laptop animation for ANY work in ANY chat (tools, thinking, helpers), but not for a chat that went silent', () => {
    const c = { t: 1000 }; const b = new Brain({ now: () => c.t });
    b.handle({ event: 'SessionStart', session_id: 'A' }); b.handle({ event: 'SessionStart', session_id: 'B' }); c.t += 5000; b.tick(); assert.strictEqual(b.current, 'idle');
    b.handle({ event: 'UserPromptSubmit', session_id: 'B', prompt_len: 3 }); c.t += 4000; b.tick(); assert.strictEqual(b.current, 'typing', 'model is thinking in chat B');
    b.handle({ event: 'PreToolUse', session_id: 'A', tool_name: 'Grep' }); assert.strictEqual(b.current, 'typing', 'even a read-only tool');
    b.handle({ event: 'Stop', session_id: 'A' }); b.handle({ event: 'SubagentStart', session_id: 'A' }); c.t += 10000; b.tick(); assert.strictEqual(b.current, 'typing', 'chat B still working / a helper is running');
    b.handle({ event: 'Stop', session_id: 'B' }); b.handle({ event: 'SubagentStop', session_id: 'A' }); c.t += 5000; b.tick(); assert.notStrictEqual(b.current, 'typing');
    const d = new Brain({ now: () => c.t }); d.handle({ event: 'UserPromptSubmit', session_id: 'Z', prompt_len: 1 }); c.t += 5 * 60000; d.tick(); assert.notStrictEqual(d.current, 'typing', 'silent for minutes: not stuck at work');
    const e = new Brain({ now: () => c.t, typingForAnyWork: false }); e.handle({ event: 'UserPromptSubmit', session_id: 'Y', prompt_len: 1 }); c.t += 4000; e.tick(); assert.strictEqual(e.current, 'thinking', 'old behaviour when switched off');
  });
  console.log('roaming / fidgets');
  const { Roamer } = require('../app/core/roam');
  const rctx = (o = {}) => Object.assign({ pos: { x: 500, y: 300 }, size: { width: 320, height: 390 }, area: { x: 0, y: 0, width: 1600, height: 860 }, scale: 5, canWalk: true, idle: true, dragging: false }, o);
  const simulate = (r, ctx, ms, stepMs = 33) => { const seen = new Set(); let t = 1000; let pos = ctx.pos; for (let i = 0; i < ms / stepMs; i++) { t += stepMs; const o = r.step(t, Object.assign({}, ctx, { pos })); pos = { x: o.x, y: o.y }; if (o.anim) seen.add(o.anim); } return { pos, seen, t }; };
  await test('roaming surfaces: climbs up to a higher surface (window top / taller monitor), falls to a lower one, follows the allowed x range', () => {
    const r = new Roamer({ rng: () => 0.5, now: 1000 }); const base = rctx(); const floor = r.floorY(base);
    const high = Object.assign({}, base, { surfaceY: floor - 300, range: { min: 600, max: 900 }, pos: { x: 700, y: floor } }); let pos = high.pos; let t = 1000; const anims = new Set();
    for (let i = 0; i < 90; i++) { t += 33; const o = r.step(t, Object.assign({}, high, { pos })); pos = { x: o.x, y: o.y }; if (o.anim) anims.add(o.anim); } assert.ok(Math.abs(pos.y - (floor - 300)) < 2 && anims.has('hop'), 'climbed: ' + pos.y);
    const low = Object.assign({}, base, { surfaceY: floor, range: { min: 600, max: 900 }, pos }); for (let i = 0; i < 90; i++) { t += 33; const o = r.step(t, Object.assign({}, low, { pos })); pos = { x: o.x, y: o.y }; } assert.ok(Math.abs(pos.y - floor) < 2, 'fell back down: ' + pos.y);
    const off = Object.assign({}, base, { surfaceY: floor, range: { min: 1000, max: 1100 }, pos: { x: 300, y: floor } }); pos = off.pos; for (let i = 0; i < 120; i++) { t += 33; const o = r.step(t, Object.assign({}, off, { pos })); pos = { x: o.x, y: o.y }; } assert.ok(pos.x >= 930, 'slid under the window: ' + pos.x);
  });

  await test('dropped pet falls to the floor, then walks sideways inside the screen and fidgets', () => {
    let seed = 11; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const r = new Roamer({ rng, now: 1000 }); const ctx = rctx();
    const { pos, seen } = simulate(r, ctx, 120000);
    assert.ok(seen.has('carried') && seen.has('land') && seen.has('walk'), [...seen].join());
    const lim = r.limits(ctx); assert.ok(pos.x >= lim.min - 1 && pos.x <= lim.max + 1, 'x within limits');
    assert.ok(Math.abs(pos.y - r.floorY(ctx)) < 1.5, 'standing on the floor');
    assert.ok(['yawn', 'lookAround', 'wave', 'dance', 'hop'].some((a) => seen.has(a)), 'fidgets happen');
  });
  await test('walking disabled: never moves, still fidgets rarely; busy/dragged pets are left alone', () => {
    let seed = 5; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const r = new Roamer({ rng, now: 1000 }); const ctx = rctx({ canWalk: false });
    const a = simulate(r, ctx, 90000); assert.deepStrictEqual(a.pos, ctx.pos); assert.ok(!a.seen.has('walk') && !a.seen.has('carried'));
    const r2 = new Roamer({ rng, now: 1000 }); const b = simulate(r2, rctx({ idle: false, pos: { x: 500, y: r2.floorY(rctx()) } }), 30000); assert.strictEqual(b.seen.size, 0, 'a busy pet standing on the floor stays still');
    const r3 = new Roamer({ rng, now: 1000 }); const c = simulate(r3, rctx({ dragging: true }), 5000); assert.strictEqual(c.seen.size, 0); assert.deepStrictEqual(c.pos, { x: 500, y: 300 });
  });

  await test('gravity works whatever the pet is doing (Claude busy, chat open, meme scene) but not while it is held', () => {
    const r = new Roamer({ rng: () => 0.5, now: 1000 });
    const a = simulate(r, rctx({ idle: false, pos: { x: 500, y: 100 } }), 3000);                       // e.g. Claude is working / chat is open
    const floor = r.floorY(rctx()); assert.ok(Math.abs(a.pos.y - floor) < 1.5, 'fell although not idle: ' + a.pos.y);
    const r2 = new Roamer({ rng: () => 0.5, now: 1000 }); r2.lock(); const b = simulate(r2, rctx({ idle: true, pos: { x: 500, y: 100 } }), 3000); assert.ok(Math.abs(b.pos.y - floor) < 1.5, 'fell during the meme scene');
    const r3 = new Roamer({ rng: () => 0.5, now: 1000 }); const c = simulate(r3, rctx({ dragging: true, pos: { x: 500, y: 100 } }), 3000); assert.strictEqual(c.pos.y, 100, 'held pet does not fall');
    const r4 = new Roamer({ rng: () => 0.5, now: 1000 }); const d = simulate(r4, rctx({ canWalk: false, idle: false, pos: { x: 500, y: 100 } }), 3000); assert.strictEqual(d.pos.y, 100, 'roaming off: anchored, no gravity');
    const r5 = new Roamer({ rng: () => 0.5, now: 1000 }); const e = simulate(r5, rctx({ idle: false, pos: { x: -400, y: 300 } }), 3000); assert.ok(e.pos.x >= r5.limits(rctx()).min - 1, 'pulled back inside the screen');
  });

  await test('dropping the pet near an edge / over the side of a window never makes it slide away from the cursor', () => {
    const base = rctx(); const r = new Roamer({ rng: () => 0.5, now: 1000 }); const floor = r.floorY(base);
    // crab flush with the right screen edge: window x = right - 280 (crab spans x+40 .. x+280)
    const edge = { x: base.area.x + base.area.width - 280, y: floor }; let pos = edge; let t = 1000; for (let i = 0; i < 300; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); pos = { x: o.x, y: o.y }; }
    assert.ok(Math.abs(pos.x - edge.x) < 2 || r.diag().state !== 'rest' || pos.x <= edge.x, 'crab parked at the screen edge stays: ' + pos.x + ' vs ' + edge.x);
    const still = new Roamer({ rng: () => 0.9, now: 1000 }); const nb = rctx({ canWalk: true, idle: false }); const e2 = { x: nb.area.x + nb.area.width - 280, y: still.floorY(nb) }; pos = e2; t = 1000;
    for (let i = 0; i < 200; i++) { t += 33; const o = still.step(t, Object.assign({}, nb, { pos })); pos = { x: o.x, y: o.y }; } assert.strictEqual(pos.x, e2.x, 'no slide at the edge');
    // on a window: crab centre may be anywhere over it, including close to its right edge
    const win = { l: 500, r: 1100, top: 300 }; const range = { min: win.l - base.size.width / 2 + 20, max: win.r - base.size.width / 2 - 20 }; const surf = Object.assign({}, nb, { surfaceY: win.top - nb.size.height + 2 * nb.scale, range });
    const x0 = win.r - 60 - nb.size.width / 2; const p3 = { x: x0, y: surf.surfaceY }; pos = p3; const r3 = new Roamer({ rng: () => 0.9, now: 1000 }); t = 1000;
    for (let i = 0; i < 200; i++) { t += 33; const o = r3.step(t, Object.assign({}, surf, { pos })); pos = { x: o.x, y: o.y }; } assert.ok(Math.abs(pos.x - x0) < 2, 'dropped near the window edge: stays where it was dropped (' + pos.x + ' vs ' + x0 + ')');
  });
  await test('after being put down the pet does not wander off for a long while', () => {
    const r = new Roamer({ rng: () => 0.2, now: 1000 }); const base = rctx({ pos: { x: 600, y: new Roamer().floorY(rctx()) } }); let pos = base.pos; let t = 1000; let anims = new Set();
    r.step(t, Object.assign({}, base, { pos, dragging: true })); for (let i = 0; i < 300; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); pos = { x: o.x, y: o.y }; if (o.anim) anims.add(o.anim); }
    assert.strictEqual(anims.size, 0, 'nothing (no walk, no fidget) in the first 10 s after the drop: ' + [...anims]); assert.strictEqual(pos.x, 600);
  });
  await test('a fall / walk in progress stops dead the moment walking is disallowed (glued to a window, pinned)', () => {
    const r = new Roamer({ rng: () => 0.5, now: 1000 }); const base = rctx({ pos: { x: 700, y: 100 } }); let pos = base.pos; let t = 1000;
    for (let i = 0; i < 6; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); pos = { x: o.x, y: o.y }; } assert.ok(pos.y > 100 && r.state === 'fall', 'falling');
    const y = pos.y; for (let i = 0; i < 60; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos, canWalk: false })); assert.strictEqual(o.y, pos.y); pos = { x: o.x, y: o.y }; } assert.strictEqual(pos.y, y, 'stays exactly where it was');
  });
  await test('sit on a window = glued: only dropped-on-the-top-edge counts, feet snap to the edge, then the pet moves exactly with the window', () => {
    const G = require('../app/core/glue'); const win = { l: 400, t: 300, r: 1200, b: 800 }; const sc = 5; const H = 430; const Wd = 320;
    const feet = (y) => y + H - 2 * sc;
    const drop = { x: 700, y: 300 - H + 2 * sc + 30, width: Wd, height: H };                              // feet 30 px below the edge
    const g = G.attach(drop, win, sc); assert.ok(g, 'attached'); assert.strictEqual(g.y, 300 - H + 2 * sc, 'feet snapped onto the edge'); assert.strictEqual(g.dx, 700 - 400);
    assert.deepStrictEqual(G.follow(g, { l: 450, t: 350, r: 1250, b: 850 }), { x: 750, y: 350 - H + 2 * sc }, 'moves 1:1 with the window');
    assert.deepStrictEqual(G.follow(g, { l: -100, t: 20, r: 700, b: 520 }), { x: 200, y: 20 - H + 2 * sc });
    assert.strictEqual(G.attach(Object.assign({}, drop, { y: 600 }), win, sc), null, 'dropped in the middle of the window: no glue');
    assert.strictEqual(G.attach(Object.assign({}, drop, { y: 50 }), win, sc), null, 'far above the window: no glue');
    assert.strictEqual(G.attach(Object.assign({}, drop, { x: 1500 }), win, sc), null, 'not over the window');
    assert.strictEqual(G.attach(drop, { l: 400, t: 300, r: 500, b: 380 }, sc), null, 'tiny window');
    assert.strictEqual(G.attach(drop, { l: -32000, t: -32000, r: -31840, b: -31972 }, sc), null, 'minimised window');
    const edge = G.attach(Object.assign({}, drop, { y: 300 - H + 2 * sc - 80 }), win, sc); assert.ok(edge && edge.y === 300 - H + 2 * sc, 'up to ~90 px above still counts');
  });
  await test('a falling pet lands on the first window top it passes, and only on edges that can be seen', () => {
    const G = require('../app/core/glue'); const sc = 3; const H = 318; const foot = H - 2 * sc;
    const at = (feetY) => feetY - foot;                                                              // window y that puts the feet there
    const pet = (feetY, x = 400) => ({ x, y: at(feetY), width: 320, height: H });                    // centre = x + 160
    const win = (h, l, t, r, b, extra) => Object.assign({ h, l, t, r, b }, extra); const A = win(1, 300, 400, 900, 700);
    const fall = (from, to, wins) => G.catchFall(pet(from), at(to), wins, sc, 60);
    assert.deepStrictEqual(fall(100, 420, [A]), { hwnd: '1', dx: 100, dy: -foot, y: at(400) });
    assert.strictEqual(fall(100, 380, [A]), null, 'not there yet');
    assert.strictEqual(fall(450, 480, [A]), null, 'already below the edge: falls past, never jumps up');
    assert.ok(fall(401, 420, [A]), 'a pixel of rounding still counts as standing on it');
    assert.strictEqual(G.catchFall(pet(100, 900), at(420), [A], sc, 60), null, 'beside the window');
    assert.strictEqual(fall(100, 800, [win(2, 300, 600, 900, 900), A]).hwnd, '1', 'the first one on the way down');
    const front = win(3, 300, 350, 900, 800, { skip: true });
    assert.strictEqual(fall(100, 790, [front, A, win(2, 300, 600, 900, 900)]), null, 'hidden edges, and excluded programs, catch nothing');
    assert.strictEqual(fall(360, 900, [front, win(4, 300, 850, 900, 1000)]).hwnd, '4', 'an edge showing below the front window does');
    assert.strictEqual(fall(100, 420, [A, front]).hwnd, '1', 'a window behind hides nothing');
    assert.strictEqual(fall(100, 420, [win(5, 500, 400, 640, 480)]), null, 'tiny window');
    assert.strictEqual(fall(0, 90, [win(6, 300, 30, 900, 500)]), null, 'no room for the crab above it (maximised, snapped to the top)');
  });
  await test('the fall ends where the catch says, a held pet is never asked, and the landing pose survives being glued', () => {
    const base = rctx({ pos: { x: 700, y: 100 } }); const calls = [];
    const ctx = Object.assign({}, base, { catch: (x, from, to) => { calls.push([x, from, to]); return to >= 250 ? { y: 250, hwnd: '7' } : null; } });
    const r = new Roamer({ rng: () => 0.5, now: 1000 }); let pos = base.pos; let t = 1000; let o;
    for (let i = 0; i < 60 && !(o && o.perch); i++) { t += 33; o = r.step(t, Object.assign({}, ctx, { pos })); pos = { x: o.x, y: o.y }; }
    assert.deepStrictEqual([o.y, o.anim, o.perch && o.perch.hwnd], [250, 'land', '7']);
    assert.ok(calls[0][1] === 100 && calls.every(([, a, b], i) => b >= a && (!i || a === calls[i - 1][2])), 'asked about each stretch fallen, without gaps');
    t += 33; o = r.step(t, Object.assign({}, ctx, { pos, canWalk: false, perched: true })); assert.deepStrictEqual([o.y, o.anim, o.perch], [250, 'land', undefined]);
    calls.length = 0; simulate(new Roamer({ rng: () => 0.5, now: 1000 }), Object.assign({}, ctx, { dragging: true }), 3000); assert.strictEqual(calls.length, 0, 'carried past a window: nothing grabs it');
  });
  await test('roaming never keeps pushing against a wall: stuck detection turns it around, both sides get visited', () => {
    let seed = 21; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const floor = new Roamer().floorY(rctx()); const r = new Roamer({ rng, now: 1000 }); const ctx = rctx({ pos: { x: 600, y: floor } });
    const WALL_L = 400; const WALL_R = 900;                                   // the OS refuses to move the window beyond these
    let pos = ctx.pos; let t = 1000; let stuckMs = 0; let worst = 0; let minX = 1e9; let maxX = -1e9; let lastX = pos.x;
    for (let i = 0; i < 4000; i++) {
      t += 33; const o = r.step(t, Object.assign({}, ctx, { pos })); pos = { x: Math.max(WALL_L, Math.min(WALL_R, o.x)), y: o.y };
      if (o.anim === 'walk' && Math.abs(pos.x - lastX) < 0.01) { stuckMs += 33; worst = Math.max(worst, stuckMs); } else stuckMs = 0;
      lastX = pos.x; minX = Math.min(minX, pos.x); maxX = Math.max(maxX, pos.x);
    }
    assert.ok(worst < 1500, 'pushed against a wall for ' + worst + ' ms'); assert.ok(r.diag().log.some((e) => e.ev === 'moved-by-others'), 'wall noticed');
    assert.ok(minX < WALL_L + 150 && maxX > WALL_R - 150, `visited both sides: ${minX}..${maxX}`);
  });

  await test('stalls of the main loop (long gaps between steps) are never mistaken for walls: no learned limits, pet roams the whole width', () => {
    let seed = 8; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const floor = new Roamer().floorY(rctx()); const r = new Roamer({ rng, now: 1000 }); const ctx = rctx({ pos: { x: 700, y: floor } });
    let pos = ctx.pos; let t = 1000; let minX = 1e9; let maxX = -1e9;
    for (let i = 0; i < 20000; i++) { t += (i % 17 === 0 ? 950 : 33); const o = r.step(t, Object.assign({}, ctx, { pos })); pos = { x: o.x, y: o.y }; minX = Math.min(minX, pos.x); maxX = Math.max(maxX, pos.x); }
    assert.strictEqual(r.diag().log.length, 0, 'no phantom walls: ' + JSON.stringify(r.diag().log[0]));
    const lim = r.limits(ctx); assert.ok(minX < lim.min + 200 && maxX > lim.max - 200, `uses the whole width: ${minX}..${maxX} of ${lim.min}..${lim.max}`);
  });

  await test('Windows-like integer window positions (rounding, 1px lag on scaled displays, 16/33 ms ticks): no freezing, no phantom walls, no drift to the middle', () => {
    for (const scale of [3, 4, 5]) for (const dpi of [1, 1.25, 1.5]) {
      let seed = 3 + scale; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const base = rctx({ scale }); const floor = new Roamer().floorY(base); const r = new Roamer({ rng, now: 1000 }); const ctx = Object.assign({}, base, { pos: { x: 700, y: floor } });
      let pos = ctx.pos; let t = 1000; const buckets = [0, 0, 0]; const lim = r.limits(ctx);
      for (let i = 0; i < 40000; i++) {
        t += i % 3 === 0 ? 16 : 33;
        const o = r.step(t, Object.assign({}, ctx, { pos }));
        const px = Math.floor(Math.round(o.x) * dpi) / dpi;                      // what the OS hands back
        pos = { x: Math.round(px), y: Math.round(o.y) };
        if (o.anim === 'walk' || i % 50 === 0) buckets[Math.min(2, Math.floor(3 * (pos.x - lim.min) / (lim.max - lim.min + 1)))]++;
      }
      assert.strictEqual(r.diag().log.length, 0, `phantom wall scale ${scale} dpi ${dpi}: ${JSON.stringify(r.diag().log[0])}`);
      const tot = buckets[0] + buckets[1] + buckets[2]; assert.ok(buckets[0] / tot > 0.15 && buckets[2] / tot > 0.15, `drifts to the middle (scale ${scale}, dpi ${dpi}): ${buckets.map((b) => Math.round(100 * b / tot)).join('/')}%`);
    }
  });

  await test('a held pet (cursor on it) stops walking at once, and wanders on again when released', () => {
    const r = new Roamer({ rng: () => 0.2, now: 1000 }); const base = rctx({ pos: { x: 600, y: new Roamer().floorY(rctx()) } }); let pos = base.pos; let t = 1000; let walking = false;
    for (let i = 0; i < 400 && !walking; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); pos = { x: o.x, y: o.y }; walking = o.anim === 'walk'; } assert.ok(walking, 'started walking');
    const at = pos.x; for (let i = 0; i < 90; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos, idle: false })); pos = { x: o.x, y: o.y }; assert.strictEqual(pos.x, o.x); } assert.ok(Math.abs(pos.x - at) < 8, 'stopped within a frame or two: moved ' + (pos.x - at));
    const frozen = pos.x; for (let i = 0; i < 60; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos, idle: false })); pos = { x: o.x, y: o.y }; } assert.strictEqual(pos.x, frozen, 'stays put while held');
    let moved = false; for (let i = 0; i < 600; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); pos = { x: o.x, y: o.y }; if (o.anim === 'walk') moved = true; } assert.ok(moved, 'wanders again');
  });
  await test('a pet that is not walking never moves the window (no fighting with attach / drag / chat placement)', () => {
    const r = new Roamer({ rng: () => 0.5, now: 1000 }); const base = rctx({ idle: false, canWalk: true, pos: { x: 500, y: r.floorY(rctx()) } });
    let pos = base.pos; let t = 1000;
    for (let i = 0; i < 300; i++) { t += 33; pos = { x: pos.x + 0.3, y: pos.y }; const o = r.step(t, Object.assign({}, base, { pos })); assert.strictEqual(o.x, pos.x, 'returned the position it was given'); pos = { x: o.x, y: o.y }; }
    const r2 = new Roamer({ rng: () => 0.9, now: 1000 }); const c2 = rctx({ canWalk: false, pos: { x: 640.4, y: 300 } }); let p2 = c2.pos; let t2 = 1000;
    for (let i = 0; i < 2000; i++) { t2 += 33; const o = r2.step(t2, Object.assign({}, c2, { pos: p2 })); assert.deepStrictEqual([o.x, o.y], [640.4, 300]); }
  });
  await test('a walk is abandoned when somebody else moves the window (no tug of war); a pet off-screen walks back in', () => {
    const r = new Roamer({ rng: () => 0.2, now: 1000 }); const base = rctx({ pos: { x: 600, y: r.floorY(rctx()) } }); let pos = base.pos; let t = 1000; let walked = false; let gave = false;
    let hold = 0; let holdPos = null;
    for (let i = 0; i < 600; i++) { t += 33; const o = r.step(t, Object.assign({}, base, { pos })); if (o.anim === 'walk') walked = true; pos = { x: o.x, y: o.y };
      if (hold > 0) { pos = holdPos; hold--; }                                                  // the other mover keeps the window where it put it
      else if (walked && !gave && o.anim === 'walk') { holdPos = { x: pos.x + 150, y: pos.y }; pos = holdPos; hold = 12; gave = true; } }
    assert.ok(r.diag().log.some((e) => e.ev === 'moved-by-others'), 'noticed the outside move');
    const r3 = new Roamer({ rng: () => 0.5, now: 1000 }); const c3 = rctx({ pos: { x: 2500, y: r3.floorY(rctx()) } }); let p3 = c3.pos; let t3 = 1000; for (let i = 0; i < 200; i++) { t3 += 33; const o = r3.step(t3, Object.assign({}, c3, { pos: p3 })); p3 = { x: o.x, y: o.y }; } assert.ok(p3.x <= r3.limits(c3).max + 31, 'walked back in: ' + p3.x);
  });

  console.log('memes');
  const { Memes } = require('../app/core/memes');
  await test('memes: only imgflip hosts, validates content type/size, caches, works offline, avoids repeats', async () => {
    const home = fs.mkdtempSync(path.join(tmp, 'memes-')); const hits = [];
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const fetchFn = async (url) => {
      hits.push(url);
      if (url.startsWith('https://api.imgflip.com/')) return { ok: true, status: 200, json: async () => ({ data: { memes: [{ id: '1', name: 'A', url: 'https://i.imgflip.com/a.png' }, { id: '2', name: 'B', url: 'https://evil.example/b.png' }, { id: '3', name: 'C', url: 'http://i.imgflip.com/c.png' }, { id: '4', name: 'D', url: 'https://i.imgflip.com/d.png' }] } }) };
      if (url.endsWith('d.png')) return { ok: true, status: 200, headers: { get: () => 'text/html' }, arrayBuffer: async () => Buffer.from('<html>') };
      return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => png };
    };
    const m = new Memes({ home, fetchFn, rng: () => 0.1 });
    const a = await m.pick(); assert.ok(a && a.dataUrl.startsWith('data:image/png;base64,') && fs.existsSync(a.file));
    assert.ok(hits.every((u) => u.startsWith('https://api.imgflip.com/') || u.startsWith('https://i.imgflip.com/')), 'no foreign hosts: ' + hits.join());
    const list = await m.getList(); assert.deepStrictEqual(list.map((x) => x.id), ['1', '4'], 'foreign host and http filtered out');
    const offline = new Memes({ home, fetchFn: async () => { throw new Error('offline'); }, rng: () => 0.9 });
    const b = await offline.pick(); assert.ok(b, 'cached meme shown offline');
    fs.writeFileSync(path.join(home, 'my-memes', 'mine.png'), png);
    const mine = new Memes({ home, fetchFn: async () => { throw new Error('offline'); }, rng: () => 0.1 }); const c = await mine.pick(); assert.strictEqual(path.basename(c.file), 'mine.png', 'own pictures are used');
    const empty = new Memes({ home: fs.mkdtempSync(path.join(tmp, 'memes-')), fetchFn: async () => { throw new Error('offline'); } }); assert.strictEqual(await empty.pick(), null);
  });

  console.log('daemon (HTTP, security, delivery)');
  await test('rejects missing/wrong token and browser Origin; /ping is public but origin-checked', async () => {
    const { server, info } = await startServer();
    assert.strictEqual((await req(info, 'POST', '/event', { event: 'Stop' }, { 'x-pet-token': 'nope' })).status, 403);
    assert.strictEqual((await req(info, 'POST', '/event', { event: 'Stop' }, { origin: 'http://evil.example' })).status, 403);
    assert.strictEqual((await req(info, 'GET', '/ping', null, { origin: 'http://evil.example' })).status, 403);
    assert.strictEqual((await req(info, 'GET', '/ping')).status, 200);
    assert.strictEqual((await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'x' })).status, 200);
    server.stop();
  });
  await test('daemon.json is written 0600 with port+token and removed on stop', async () => {
    const { server, info, home } = await startServer();
    const f = path.join(home, 'daemon.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.strictEqual(j.port, info.port); assert.ok(j.token.length >= 32);
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
    server.stop(); assert.ok(!fs.existsSync(f));
  });
  await test('message goes through the live channel and the Stop hook returns the reply', async () => {
    const { server, info, brain } = await startServer({ delivery: 'auto', channelAckMs: 60000 });
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'S1', cwd: '/w', claude_pid: process.pid });
    // fake MCP side: open SSE channel
    const got = []; const chReq = http.request({ host: '127.0.0.1', port: info.port, path: '/channel?session_id=S1&pid=' + process.pid + '&cwd=/w', headers: { 'x-pet-token': info.token } }, (res) => { res.setEncoding('utf8'); res.on('data', (d) => got.push(d)); });
    chReq.end(); await sleep(150);
    const replies = []; server.on('reply', (r) => replies.push(r));
    const r = await server.sendUserMessage('hi there');
    assert.deepStrictEqual([r.ok, r.via], [true, 'channel']);
    await sleep(100); assert.ok(got.join('').includes('"text":"hi there"'));
    await req(info, 'POST', '/event', { event: 'UserPromptSubmit', session_id: 'S1' });
    await req(info, 'POST', '/event', { event: 'Stop', session_id: 'S1', last_assistant_message: 'hello human' });
    assert.strictEqual(replies.length, 1); assert.strictEqual(replies[0].text, 'hello human'); assert.strictEqual(replies[0].via, 'channel');
    chReq.destroy(); server.stop();
  });
  await test('channel silent (flag off) -> falls back to `claude -p --resume`, prompt via stdin', async () => {
    const fake = path.join(tmp, 'fakeclaude.js'); const log = path.join(tmp, 'fake.log');
    fs.writeFileSync(fake, `if(process.argv.includes('--version')){console.log('2.0.0 (Claude Code)');process.exit(0)}let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').writeFileSync(${JSON.stringify(log)},JSON.stringify({argv:process.argv.slice(2),stdin:s,child:process.env.CLAUDE_PET_CHILD}));console.log(JSON.stringify({result:'fallback answer',is_error:false}))})`);
    const bin = process.platform === 'win32' ? fake : fake;
    fs.chmodSync(fake, 0o755);
    const wrapper = path.join(tmp, process.platform === 'win32' ? 'fc.cmd' : 'fc.sh');
    fs.writeFileSync(wrapper, process.platform === 'win32' ? `@node "${fake}" %*` : `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`); fs.chmodSync(wrapper, 0o755);
    // the session's own binary (from the hook's CLAUDE_CODE_EXECPATH) must win over a wrong/missing config value
    const own = path.join(tmp, 'bin'); fs.mkdirSync(own, { recursive: true });
    const ownBin = path.join(own, process.platform === 'win32' ? 'claude.cmd' : 'claude'); fs.copyFileSync(wrapper, ownBin); fs.chmodSync(ownBin, 0o755);
    const { server, info } = await startServer({ delivery: 'auto', channelAckMs: 300, claudeBin: 'definitely-not-installed' });
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'S2', cwd: os.tmpdir(), claude_bin: ownBin });
    const chReq = http.request({ host: '127.0.0.1', port: info.port, path: '/channel?session_id=S2&pid=0&cwd=' + encodeURIComponent(os.tmpdir()), headers: { 'x-pet-token': info.token } }, (res) => res.resume()); chReq.end(); await sleep(150);
    const replies = []; server.on('reply', (r) => replies.push(r));
    const r = await server.sendUserMessage('question?'); assert.strictEqual(r.via, 'channel');
    await sleep(1500);
    assert.strictEqual(replies.length, 1, 'reply expected'); assert.strictEqual(replies[0].text, 'fallback answer'); assert.strictEqual(replies[0].via, 'resume');
    const seen = JSON.parse(fs.readFileSync(log, 'utf8'));
    assert.deepStrictEqual(seen.argv, ['-p', '--resume', 'S2', '--output-format', 'json']); assert.strictEqual(seen.stdin, 'question?'); assert.strictEqual(seen.child, '1');
    chReq.destroy(); server.stop();
  });
  await test('claude binary is found from the session process when the hook did not report it; GUI exe is never run', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'bins-'));
    // fake programs: a shell script on Linux/macOS, a .cmd wrapper on Windows
    const mk = (name, sh, cmd) => { const win = process.platform === 'win32'; const f = path.join(dir, win ? name + '.cmd' : name); fs.writeFileSync(f, win ? cmd : sh); fs.chmodSync(f, 0o755); return f; };
    const fakeJs = path.join(dir, 'cli.js'); fs.writeFileSync(fakeJs, `if(process.argv.includes('--version')){console.log('2.0.0 (Claude Code)');process.exit(0)}process.stdin.resume().on('end',()=>console.log(JSON.stringify({result:'via pid'})))`);
    const cli = mk('claude', `#!/bin/sh\nexec "${process.execPath}" "${fakeJs}" "$@"\n`, `@node "${fakeJs}" %*`);
    const gui = mk('claude-desktop', `#!/bin/sh\necho "Claude Desktop 1.0"\n`, '@echo Claude Desktop 1.0');
    { const { server, info } = await startServer({ delivery: 'resume', claudeBin: 'nope' });
      server.execPathFromPid = async (pid) => (pid === 4242 ? cli : '');
      await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'P1', cwd: os.tmpdir(), claude_pid: 4242 });
      const rep = []; server.on('reply', (r) => rep.push(r)); await server.sendUserMessage('hi'); await sleep(1200);
      assert.strictEqual(rep[0].text, 'via pid'); server.stop(); }
    { const { server, info } = await startServer({ delivery: 'resume', claudeBin: 'nope' });
      server.execPathFromPid = async () => gui;                         // looks like a GUI app: must be rejected by the --version probe
      await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'P2', cwd: os.tmpdir(), claude_pid: 4243 });
      const rep = []; server.on('reply', (r) => rep.push(r)); await server.sendUserMessage('hi'); await sleep(1200);
      assert.strictEqual(rep[0].error, 'noClaude'); server.stop(); }
  });
  await test('missing claude program -> friendly noClaude error (not a raw shell message)', async () => {
    const { server, info } = await startServer({ delivery: 'resume', claudeBin: 'definitely-not-installed' });
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'S3', cwd: os.tmpdir() });
    const replies = []; server.on('reply', (r) => replies.push(r));
    await server.sendUserMessage('x'); await sleep(800);
    assert.strictEqual(replies[0].error, 'noClaude'); server.stop();
  });
  const mkChat = (id, cwd, ageMs = 0) => {     // a transcript on disk, like Claude Code writes it
    const d = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', cwd.replace(/[^\w]/g, '-')); fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, id + '.jsonl'); fs.writeFileSync(f, JSON.stringify({ type: 'user', cwd, sessionId: id, message: { role: 'user', content: 'hi' } }) + '\n');
    const t = new Date(Date.now() - ageMs); fs.utimesSync(f, t, t); return f;
  };
  const mkFake = (name, resultFor) => {                 // fake `claude` that logs argv/cwd/stdin
    const dir = fs.mkdtempSync(path.join(tmp, 'fake-')); const log = path.join(dir, 'log.json'); const js = path.join(dir, 'fake.js'); const bin = path.join(dir, process.platform === 'win32' ? name + '.cmd' : name);
    fs.writeFileSync(js, `if(process.argv.includes('--version')){console.log('2.0.0 (Claude Code)');process.exit(0)}let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync(${JSON.stringify(log)},JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd(),stdin:s})+'\\n');console.log(JSON.stringify(${resultFor}))})`);
    fs.writeFileSync(bin, process.platform === 'win32' ? `@node "${js}" %*` : `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); fs.chmodSync(bin, 0o755);
    return { bin, calls: () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
  };
  await test('claude.cmd in a folder with spaces / & / parentheses is probed and run', async () => {
    const fake = mkFake('claude', "{result:'ran from a spaced path'}");
    const dir = path.join(tmp, 'Program Files (x86) & co'); fs.mkdirSync(dir, { recursive: true });
    const bin = path.join(dir, path.basename(fake.bin)); fs.copyFileSync(fake.bin, bin); fs.chmodSync(bin, 0o755);
    const { server, info } = await startServer({ delivery: 'resume', claudeBin: 'definitely-not-installed' });
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'W1', cwd: os.tmpdir(), claude_bin: bin });
    const replies = []; server.on('reply', (r) => replies.push(r));
    await server.sendUserMessage('hi'); await sleep(1500);
    assert.strictEqual(replies[0].text, 'ran from a spaced path', replies[0].error); server.stop();
  });
  await test('a session id that is not a plain id never reaches the command line', async () => {
    const fake = mkFake('claude', "{result:'ran'}");
    const { server, info } = await startServer({ delivery: 'resume' });
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'x & echo pwned', cwd: os.tmpdir(), claude_bin: fake.bin });
    const replies = []; server.on('reply', (r) => replies.push(r));
    await server.sendUserMessage('hi'); await sleep(900);
    assert.strictEqual(replies[0].error, 'noSession'); assert.throws(() => fake.calls(), 'claude was not started'); server.stop();
  });
  await test('no chat at all -> the pet starts its own chat, then keeps using it', async () => {
    fs.rmSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true, force: true });
    const fake = mkFake('claude', "{result:'hello from a new chat',session_id:'11111111-2222-3333-4444-555555555555'}");
    const { server, home } = await startServer({ delivery: 'resume', claudeBin: fake.bin });
    assert.strictEqual(server.pickSession(), null);
    const made = []; server.on('newChat', (c) => made.push(c)); const rep = []; server.on('reply', (r) => rep.push(r));
    const r = await server.sendUserMessage('first ever message'); assert.deepStrictEqual([r.ok, r.via], [true, 'new']); await sleep(1500);
    assert.strictEqual(rep[0].text, 'hello from a new chat'); assert.strictEqual(made[0].id, '11111111-2222-3333-4444-555555555555');
    const c0 = fake.calls()[0]; assert.deepStrictEqual(c0.argv, ['-p', '--output-format', 'json']); assert.strictEqual(c0.stdin, 'first ever message'); assert.ok(c0.cwd.endsWith('pet-chat') || fs.realpathSync(c0.cwd) === fs.realpathSync(path.join(home, 'pet-chat')));
    mkChat('11111111-2222-3333-4444-555555555555', path.join(home, 'pet-chat'));          // Claude Code would have written this transcript
    server.diskCache = { at: 0, v: null }; const s2 = server.pickSession(); assert.strictEqual(s2.id, '11111111-2222-3333-4444-555555555555');
    await server.sendUserMessage('second'); await sleep(1200); assert.deepStrictEqual(fake.calls()[1].argv.slice(0, 3), ['-p', '--resume', '11111111-2222-3333-4444-555555555555']);
    server.stop();
  });
  await test('attaches to the newest local chat on disk; a newer hook session (new chat) wins; fromDisk chats use the last known claude binary', async () => {
    fs.rmSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true, force: true });
    const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    fs.mkdirSync(os.tmpdir() + '/projA', { recursive: true }); fs.mkdirSync(os.tmpdir() + '/projB', { recursive: true });
    mkChat(A, os.tmpdir() + '/projA', 60000); mkChat(B, os.tmpdir() + '/projB', 5000);
    const fake = mkFake('claude', "{result:'ok'}");
    const { server, info, home } = await startServer({ delivery: 'resume', claudeBin: 'definitely-not-installed' });
    server.lastBin = fake.bin;
    let cur = server.pickSession(); assert.strictEqual(cur.id, B, 'newest transcript'); assert.ok(cur.fromDisk); assert.strictEqual(cur.cwd, os.tmpdir() + '/projB');
    const bound = []; server.on('bound', (b) => bound.push(b)); server.checkBound(); assert.strictEqual(bound[0].id, B);
    await server.sendUserMessage('to B'); await sleep(1200); const c = fake.calls()[0]; assert.deepStrictEqual(c.argv.slice(0, 3), ['-p', '--resume', B]);
    // user starts a NEW local chat: its SessionStart is newer than any transcript -> attach to it
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', cwd: '/new/chat', claude_pid: 0 }); await sleep(50);
    cur = server.pickSession(); assert.strictEqual(cur.id, 'cccccccc-cccc-cccc-cccc-cccccccccccc'); assert.strictEqual(bound[bound.length - 1].id, cur.id);
    // ... and when the user goes back to chat A and sends a message there, A becomes the target again
    await sleep(20); await req(info, 'POST', '/event', { event: 'UserPromptSubmit', session_id: A, cwd: os.tmpdir() + '/projA', claude_pid: 0 });
    cur = server.pickSession(); assert.strictEqual(cur.id, A);
    server.stop();
  });

  console.log('permission answers from the pet');
  await test('permission broker: off by default, allow/deny/timeout, cancelled when answered elsewhere, plan tools never auto-answered', async () => {
    const post = (info, body) => req(info, 'POST', '/permission', body);
    { const { server, info } = await startServer(); assert.deepStrictEqual((await post(info, { tool: 'Bash', details: 'ls' })).json, { action: 'none' }, 'disabled -> instant none'); server.stop(); }
    const { server, info } = await startServer({ permissionFromPet: true, permissionWaitSec: 5 });
    const shown = []; server.on('permission', (p) => shown.push(p));
    let pr = post(info, { session_id: 'S', tool: 'Bash', details: 'rm -rf x', cwd: '/p' }); await sleep(100);
    assert.strictEqual(shown.length, 1); assert.strictEqual(shown[0].details, 'rm -rf x'); assert.ok(server.resolvePermission(shown[0].id, 'allow')); assert.deepStrictEqual((await pr).json, { action: 'allow' });
    pr = post(info, { session_id: 'S', tool: 'Write', details: 'a.txt' }); await sleep(100); server.resolvePermission(shown[1].id, 'deny'); assert.deepStrictEqual((await pr).json, { action: 'deny' });
    pr = post(info, { session_id: 'S', tool: 'Bash', details: 'x' }); await sleep(100); server.resolvePermission(shown[2].id, 'bogus'); assert.deepStrictEqual((await pr).json, { action: 'none' }, 'unknown action = none');
    pr = post(info, { session_id: 'S', tool: 'Bash', details: 'y' }); await sleep(100); await req(info, 'POST', '/event', { event: 'PostToolUse', session_id: 'S', tool_name: 'Bash' }); assert.deepStrictEqual((await pr).json, { action: 'none' }, 'answered elsewhere');
    assert.deepStrictEqual((await post(info, { tool: 'ExitPlanMode' })).json, { action: 'none' }); assert.deepStrictEqual((await post(info, { tool: 'AskUserQuestion' })).json, { action: 'none' });
    assert.strictEqual(server.perms.size, 0, 'nothing left pending'); server.stop();
  });

  console.log('hook bridge');
  await test('hook.js forwards a reduced payload, prints nothing, exits 0 (also with no daemon / bad stdin)', async () => {
    const { server, info, home } = await startServer(); const events = []; server.on('x', () => {});
    const brainEvents = []; server.brain.on('state', (s) => brainEvents.push(s));
    // async spawn: the daemon lives in this very process, a blocking spawnSync would starve it
    const run = (ev, input, env = {}) => new Promise((resolve) => {
      const c = spawn(process.execPath, [path.join(ROOT, 'scripts', 'hook.js'), ev], { env: Object.assign({}, process.env, { CLAUDE_PET_HOME: home, CLAUDE_PET_NO_LAUNCH: '1' }, env) });
      let stdout = ''; c.stdout.on('data', (d) => (stdout += d)); c.on('close', (status) => resolve({ status, stdout })); c.stdin.end(input);
    });
    const secret = 'TOP-SECRET-FILE-CONTENT';
    const r = await run('PreToolUse', JSON.stringify({ session_id: 'H1', cwd: '/p', tool_name: 'Write', tool_input: { file_path: '/p/a.txt', content: secret } }), { CLAUDE_PID: '123' });
    assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
    assert.strictEqual(server.recent.length, 1); assert.strictEqual(server.recent[0].tool, 'Write');
    assert.strictEqual(server.brain.sessions.get('H1').pid, 123); assert.strictEqual(server.brain.current, 'typing');
    assert.ok(!JSON.stringify(server.brain.snapshot()).includes(secret));
    server.stop();
    assert.strictEqual((await run('Stop', 'not json')).status, 0);                       // daemon gone + garbage stdin
    assert.strictEqual((await run('Stop', '')).stdout, '');
  });

  await test('hook.js sends a short hash per edited file, so long paths that look alike are still told apart', async () => {
    const { server, home } = await startServer(); const seen = []; server.on('hook', (e) => seen.push(e));
    const deep = '/p/' + 'very-long-folder-name/'.repeat(6);
    for (const [tool, input] of [['Edit', { file_path: deep + 'one.js' }], ['Edit', { file_path: deep + 'two.js' }], ['NotebookEdit', { notebook_path: deep + 'n.ipynb' }], ['Read', { file_path: deep + 'one.js' }]]) {
      await new Promise((resolve) => { const c = spawn(process.execPath, [path.join(ROOT, 'scripts', 'hook.js'), 'PostToolUse'], { env: Object.assign({}, process.env, { CLAUDE_PET_HOME: home, CLAUDE_PET_NO_LAUNCH: '1' }) }); c.on('close', resolve); c.stdin.end(JSON.stringify({ session_id: 'H2', cwd: '/p', tool_name: tool, tool_input: input })); });
    }
    const keys = seen.map((e) => e.file_key);
    assert.ok(keys.slice(0, 3).every((k) => /^[0-9a-f]{12}$/.test(k)) && new Set(keys.slice(0, 3)).size === 3, JSON.stringify(keys));
    assert.strictEqual(keys[3], undefined, 'only edits'); server.stop();
  });

  console.log('direct hooks installer (settings.json)');
  await test('petctl hooks on/off merges into existing settings, is idempotent and reversible', () => {
    const cfg = fs.mkdtempSync(path.join(tmp, 'cfg-')); const f = path.join(cfg, 'settings.json');
    fs.writeFileSync(f, JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] }, enabledPlugins: { 'crab-pet@crab-pet-marketplace': true, 'other@x': true } }));
    const run = (a) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'petctl.js'), 'hooks', a], { env: Object.assign({}, process.env, { CLAUDE_CONFIG_DIR: cfg }), encoding: 'utf8' });
    assert.strictEqual(run('on').status, 0); assert.strictEqual(run('on').status, 0);                 // twice
    let s = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.strictEqual(s.theme, 'dark'); assert.strictEqual(s.enabledPlugins['crab-pet@crab-pet-marketplace'], false); assert.strictEqual(s.enabledPlugins['other@x'], true);
    const ours = (ev) => (s.hooks[ev] || []).filter((h) => h.hooks[0].command.includes('--crab-pet'));
    for (const ev of ['SessionStart', 'PreToolUse', 'Stop']) assert.strictEqual(ours(ev).length, 1, ev + ' registered exactly once');
    assert.ok(s.hooks.Stop.some((h) => h.hooks[0].command === 'echo mine'), 'user hook preserved');
    assert.ok(ours('Stop')[0].hooks[0].command.includes('hook.js') && !ours('Stop')[0].hooks[0].command.includes('\\'), 'forward slashes');
    assert.ok(fs.existsSync(f + '.bak'));
    assert.strictEqual(run('off').status, 0); s = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepStrictEqual(Object.keys(s.hooks), ['Stop']); assert.strictEqual(s.enabledPlugins['crab-pet@crab-pet-marketplace'], true);
  });

  console.log('MCP channel server');
  await test('speaks MCP: declares claude/channel, lists tools, pushes pet messages as channel notifications', async () => {
    const { server, info, home } = await startServer({ delivery: 'channel' });
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'mcp.js')], { env: Object.assign({}, process.env, { CLAUDE_PET_HOME: home, CLAUDE_CODE_SESSION_ID: 'M1' }), stdio: ['pipe', 'pipe', 'inherit'] });
    const lines = []; let buf = ''; child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
    const send = (o) => child.stdin.write(JSON.stringify(o) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {} } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    send({ jsonrpc: '2.0', id: 3, method: 'nope/unknown' });
    await sleep(400);
    const init = lines.find((l) => l.id === 1).result;
    assert.ok(init.capabilities.experimental['claude/channel']); assert.ok(init.instructions.includes('<channel'));
    assert.deepStrictEqual(lines.find((l) => l.id === 2).result.tools.map((t) => t.name), ['pet_say', 'pet_emote']);
    assert.strictEqual(lines.find((l) => l.id === 3).error.code, -32601);
    await req(info, 'POST', '/event', { event: 'SessionStart', session_id: 'M1', cwd: process.cwd() });
    await sleep(2500);                                                  // mcp connects to the daemon
    assert.strictEqual(server.channels.size, 1); assert.strictEqual([...server.channels][0].session_id, 'M1');
    const r = await server.sendUserMessage('from the pet'); assert.strictEqual(r.via, 'channel');
    await sleep(300);
    const note = lines.find((l) => l.method === 'notifications/claude/channel');
    assert.ok(note, 'channel notification expected'); assert.strictEqual(note.params.content, 'from the pet'); assert.ok(note.params.meta.message_id);
    const said = []; server.on('say', (s) => said.push(s));
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pet_say', arguments: { text: 'hello' } } });
    await sleep(300); assert.strictEqual(said[0].text, 'hello');
    child.stdin.end(); await sleep(500);                                  // Claude exits -> channel closes
    assert.strictEqual(server.channels.size, 0); server.stop();
  });

  console.log('installer');
  await test('Node.js comes from the winget source; a failed install is reported as a failure', () => {
    if (process.platform !== 'win32') return;
    const src = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8'); const part = src.split('# 2.')[0];
    assert.ok(part !== src, 'marker of section 2');
    // only the Node.js part runs, with winget and node faked: nothing is installed or copied
    const run = (code, nodeAfter) => {
      const fake = ['function Read-Host {}', '$global:ran = $false', "function node { 'v22.12.0' }",
        "function Get-Command($Name) { if ($Name -eq 'winget' -or ($global:ran -and " + (nodeAfter ? '$true' : '$false') + ')) { $true } }',
        "function winget { Write-Host ('winget ' + ($args -join ' ')); $global:ran = $true; $global:LASTEXITCODE = " + code + ' }'].join('\n');
      const file = path.join(fs.mkdtempSync(path.join(tmp, 'inst-')), 'part.ps1'); fs.writeFileSync(file, '﻿' + fake + '\n' + part);
      return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { encoding: 'utf8' });
    };
    const failed = run(-1978335138, false);
    assert.match(failed.stdout, /winget install OpenJS\.NodeJS\.LTS .*--source winget/);
    assert.ok(!/was installed/.test(failed.stdout), 'no false success: ' + failed.stdout);
    assert.match(failed.stdout, /could not be installed[\s\S]*nodejs\.org/); assert.strictEqual(failed.status, 1);
    const hidden = run(0, false); assert.match(hidden.stdout, /cannot see it yet/); assert.strictEqual(hidden.status, 1);
    const present = run(-1978335189, true); assert.match(present.stdout, /Node\.js v22\.12\.0/); assert.strictEqual(present.status, 0, present.stdout + present.stderr);
    for (const cmd of src.match(/winget (install|upgrade) [^\r\n"]*/g)) assert.ok(cmd.includes('--source winget'), cmd);
  });

  console.log('plugin structure');
  await test('manifest, marketplace, hooks, animations and sprites are consistent', () => {
    const j = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    const m = j('.claude-plugin/plugin.json'); assert.strictEqual(m.name, 'crab-pet'); assert.ok(m.mcpServers.pet); assert.strictEqual(m.channels[0].server, 'pet');
    assert.strictEqual(j('.claude-plugin/marketplace.json').plugins[0].name, 'crab-pet');
    const h = j('hooks/hooks.json').hooks;
    for (const e of ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied', 'Notification', 'Stop', 'StopFailure']) {
      assert.ok(h[e], 'hook ' + e); assert.ok(h[e][0].hooks[0].command.includes('${CLAUDE_PLUGIN_ROOT}'));
    }
    const sprite = j('app/sprites/crab.json'); const palette = Object.keys(sprite.palette);
    for (const sect of [sprite.parts, sprite.props]) for (const [k, p] of Object.entries(sect)) for (const row of p.rows) for (const ch of row) assert.ok(ch === '.' || palette.includes(ch), `${k}: bad palette char ${ch}`);
    const dir = path.join(ROOT, 'app', 'animations');
    for (const f of fs.readdirSync(dir)) {
      const a = j('app/animations/' + f); assert.strictEqual(a.name + '.json', f);
      for (const p of a.props || []) assert.ok(sprite.props[p.sprite], `${f}: unknown prop ${p.sprite}`);
      for (const [t, keys] of Object.entries(a.tracks || {})) { assert.ok(keys.length); keys.reduce((prev, k) => { assert.ok(k[0] >= prev, `${f}.${t}: keys must be ascending`); return k[0]; }, 0); }
    }
    // the chat-detector patterns in uia.ps1 must be valid regexes (an unbalanced paren once disabled the detector silently)
    { const src = fs.readFileSync(path.join(ROOT, 'app', 'core', 'ps', 'uia.ps1'), 'utf8'); const un = (x) => x.replace(/''/g, "'").replace(/\\u([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\t/g, '\t');
      const stop = new RegExp(un(/\$rx = \[regex\]::Unescape\('(.*)'\) }/.exec(src)[1]), 'i'); const voice = new RegExp(un(/\$voiceRx = \[regex\]::Unescape\('(.*)'\)/.exec(src)[1]), 'i');
      for (const n of ['Stop response', 'Stop generating', 'Остановить ответ', 'Остановить', 'Stop', 'Прервать генерацию']) assert.ok(stop.test(n), 'should match: ' + n);
      for (const n of ['Остановить запись', 'Stop recording', 'Stop sharing', 'Отправить', 'Send']) assert.ok(!stop.test(n), 'must not match: ' + n);
      for (const n of ['Остановить запись', 'Stop recording', 'Voice input', 'Голосовой ввод', 'Stop dictation']) assert.ok(voice.test(n), 'voice: ' + n); }
    const SHAPES = ['open', 'wide', 'happy', 'x', 'line', 'half'];
    for (const f of fs.readdirSync(dir)) { const a = j('app/animations/' + f); assert.ok(SHAPES.includes(a.eyes || 'open'), f + ' eyes'); for (const [, sh] of a.eyesTrack || []) assert.ok(SHAPES.includes(sh), f + ' eyesTrack ' + sh); assert.ok(['cursor', 'input', 'dir', 'none', undefined].includes(a.look), f + ' look'); }
    const cos = j('app/sprites/cosmetics.json'); const allowed = new Set([...palette, 'o']);
    for (const g of ['hats', 'glasses', 'extras']) for (const [k, it] of Object.entries(cos[g])) { assert.ok(it.name.ru && it.name.en, g + '.' + k + ' names'); assert.ok(it.at.length === 2); for (const row of it.rows) for (const ch of row) assert.ok(ch === '.' || allowed.has(ch), `${g}.${k}: palette char ${ch}`); }
    for (const [k, c] of Object.entries(cos.colors)) assert.ok(/^#[0-9a-f]{6}$/i.test(c.hex), 'colour ' + k);
    for (const n of ['walk', 'yawn', 'lookAround', 'wave', 'dance', 'hop', 'land', 'pocketOut', 'holdMeme', 'pocketIn']) assert.ok(fs.existsSync(path.join(dir, n + '.json')), 'animation ' + n);
    const { TOOL_STATES } = require('../app/core/brain'); for (const [, st] of TOOL_STATES) assert.ok(fs.existsSync(path.join(dir, st + '.json')), 'animation for ' + st);
    for (const st of ['idle', 'thinking', 'typing', 'reading', 'happy', 'error', 'sleeping', 'alert', 'readingInput', 'carried']) assert.ok(fs.existsSync(path.join(dir, st + '.json')), st);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
