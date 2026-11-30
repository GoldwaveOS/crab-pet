#!/usr/bin/env node
'use strict';
// Command line control for the pet.
//   petctl.js status | show | hide | chat | sleep | wake | quit | start
//   petctl.js call | friend | summary | note <minutes> <text>
//   petctl.js say <text> | emote <state> [seconds] | meme | timer <minutes>|cancel
//   petctl.js doctor                       (checks everything and says what is wrong)
//   petctl.js hooks on|off|status         (register hooks in ~/.claude/settings.json, pointing at this folder)
//   petctl.js autostart on|off|status      (Windows: start the pet with Windows)
//   petctl.js windows                      (Windows: which windows the pet can sit on)
//   petctl.js uia-learn                    (Windows: learn which button means "Claude is writing" in your Claude Desktop)
//   petctl.js uia-dump                     (Windows: list buttons the chat detector can see in Claude Desktop)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const C = require('./common');

const [cmd, ...rest] = process.argv.slice(2);

function startupDir() {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}

function autostart(mode) {
  if (process.platform !== 'win32') return console.log('Autostart is only implemented for Windows.');
  const lnk = path.join(startupDir(), 'Claude Pet.lnk');   // old name kept: renaming would strand the shortcut of existing installs
  if (mode === 'off') {
    try { fs.unlinkSync(lnk); console.log('Autostart disabled.'); } catch (_) { console.log('Autostart was not enabled.'); }
    return;
  }
  if (mode === 'status' || !mode) return console.log(fs.existsSync(lnk) ? 'Autostart: ON (' + lnk + ')' : 'Autostart: OFF');
  C.writeLauncher();
  if (!fs.existsSync(path.join(C.HOME, 'start.js'))) {
    return console.log('Electron is not installed yet. Run "petctl.js start", wait until the pet appears, then repeat.');
  }
  // wscript runs node without flashing a console window
  const vbs = path.join(C.HOME, 'start.vbs');
  const q = '"';
  fs.writeFileSync(vbs, 'CreateObject("WScript.Shell").Run ' + q + q + q + process.execPath + q + q + ' ' + q + q + path.join(C.HOME, 'start.js') + q + q + q + ', 0, False\r\n');
  const ps = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:PET_LNK); $s.TargetPath=$env:PET_TARGET; " +
    "$s.Arguments='\"' + $env:PET_VBS + '\"'; $s.WorkingDirectory=$env:PET_HOME; $s.WindowStyle=7; $s.Save()";
  fs.mkdirSync(startupDir(), { recursive: true });
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
    env: Object.assign({}, process.env, {
      PET_LNK: lnk, PET_TARGET: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe'), PET_VBS: vbs, PET_HOME: C.HOME,
    }),
    encoding: 'utf8',
  });
  console.log(r.status === 0 && fs.existsSync(lnk)
    ? 'Autostart enabled: the pet starts with Windows and lives next to Claude Desktop.'
    : 'Could not create the shortcut: ' + (r.stderr || r.stdout));
}

function uiaDump() {
  if (process.platform !== 'win32') return console.log('Windows only.');
  const script = path.join(__dirname, '..', 'app', 'core', 'ps', 'uia.ps1');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    env: Object.assign({}, process.env, { PET_UIA_DUMP: '1' }), encoding: 'utf8', timeout: 60000,
  });
  console.log((r.stdout || '') + (r.stderr || ''));
}

// Register the hooks directly in the user's Claude settings (shared by Claude Desktop's Code tab and the CLI).
// They point at THIS folder, so they always run the current code (no stale plugin cache). Marker: --crab-pet
const MARK = '--crab-pet';
function settingsFile() { return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'); }
function readSettings(f) { try { const raw = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); return raw.trim() ? JSON.parse(raw) : {}; } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } }
const isOurs = (h) => (h.hooks || []).some((x) => typeof x.command === 'string' && x.command.includes(MARK));
function hooksCmd(mode) {
  const f = settingsFile(); const s = readSettings(f);
  const plugin = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
  s.hooks = s.hooks || {};
  for (const ev of Object.keys(s.hooks)) { s.hooks[ev] = (s.hooks[ev] || []).filter((h) => !isOurs(h)); if (!s.hooks[ev].length) delete s.hooks[ev]; }
  const fwd = (p) => p.replace(/\\/g, '/');
  if (mode === 'on') {
    const node = fwd(process.execPath); const hook = fwd(path.join(__dirname, 'hook.js'));
    for (const ev of Object.keys(plugin)) {
      (s.hooks[ev] = s.hooks[ev] || []).push({ hooks: [{ type: 'command', command: '"' + node + '" "' + hook + '" ' + ev + ' ' + MARK, timeout: plugin[ev][0].hooks[0].timeout || 5 }] });
    }
    // the plugin would fire the same hooks a second time: switch it off while direct hooks are on
    for (const k of Object.keys(s.enabledPlugins || {})) if (/^crab-pet@/.test(k)) s.enabledPlugins[k] = false;
  } else if (mode === 'off') {
    for (const k of Object.keys(s.enabledPlugins || {})) if (/^crab-pet@/.test(k)) s.enabledPlugins[k] = true;
  } else { const n = Object.values(readSettings(f).hooks || {}).flat().filter(isOurs).length; return console.log('Direct hooks: ' + (n ? 'ON (' + n + ' events) in ' + f : 'OFF')); }
  if (!Object.keys(s.hooks).length) delete s.hooks;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak');
  fs.writeFileSync(f, JSON.stringify(s, null, 2));
  console.log(mode === 'on' ? 'Direct hooks installed in ' + f + ' (backup: settings.json.bak).\nFully restart Claude Desktop / start a new session. The plugin entry was switched off to avoid duplicates.' : 'Direct hooks removed; plugin entry re-enabled.');
}

// Learn the exact name of the "Claude is writing" button in the user's Claude Desktop (any language / version).
async function uiaLearn() {
  if (process.platform !== 'win32') return console.log('Windows only.');
  const { spawn } = require('child_process'); const L = require('../app/core/learn');
  const script = path.join(__dirname, '..', 'app', 'core', 'ps', 'uia.ps1');
  console.log('Open Claude Desktop in the regular CHAT tab. Do not type or dictate anything yet.');
  console.log('In about 5 seconds, send a message that needs a LONG answer (e.g. "write a 500-word story") and wait until the answer is finished.');
  console.log('Watching for 70 seconds...');
  const samples = []; let buf = '';
  const c = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { env: Object.assign({}, process.env, { PET_UIA_SNAP: '1' }), windowsHide: true });
  c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { const j = JSON.parse(l); if (j.k === 'snap') samples.push(j); } catch (_) {} } });
  await new Promise((r) => setTimeout(r, 70000)); c.kill();
  if (!samples.some((x) => x.found)) return console.log('Could not see the Claude Desktop window. Open it (not minimised, not only in the tray) and run again.');
  const names = L.learnStopNames(samples);
  if (!names.length) return console.log('No button appeared and disappeared while Claude was answering. Possible reasons: the message was sent too late/too early, the answer was too short, or Claude Desktop does not expose this button to Windows. Run again with a longer answer; if it still fails, send me the output of: petctl.js uia-dump (run while Claude is writing).');
  const cfgFile = path.join(C.HOME, 'config.json'); let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (_) {}
  cfg.chatStopRegex = L.regexFor(names); cfg.chatDetect = true; fs.mkdirSync(C.HOME, { recursive: true }); fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  console.log('Learned the "Claude is writing" button: ' + names.map((n) => '"' + n + '"').join(', ') + '\nSaved to ' + cfgFile);
  if (await C.daemonAlive()) { try { await C.request('POST', '/ctl', { cmd: 'reload' }); console.log('The running pet was told to reload.'); } catch (_) {} }
}

(async () => {
  if (cmd === 'windows') {                       // what window list does the pet's PowerShell helper see? (needed for "sit on windows")
    if (process.platform !== 'win32') return console.log('Windows only.');
    const { spawn } = require('child_process'); const script = path.join(__dirname, '..', 'app', 'core', 'ps', 'winlist.ps1'); let buf = ''; let last = null; let err = '';
    const c = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { env: Object.assign({}, process.env, { PET_PID: '0' }), windowsHide: true });
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { last = JSON.parse(l); } catch (_) {} } }); c.stderr.on('data', (d) => (err += d));
    await new Promise((r) => setTimeout(r, 5000)); c.kill();
    if (!last) return console.log('The helper produced no window list. PowerShell output:\n' + (err.trim() || '(nothing)') + '\nSend me this text.');
    console.log('Windows the pet can sit on (' + last.list.length + '):'); for (const w of last.list.slice(0, 12)) console.log('  ' + String(w.p).padEnd(22) + ' left ' + w.l + ' top ' + w.t + ' right ' + w.r + ' bottom ' + w.b);
    return;
  }
  if (cmd === 'uia-learn') return uiaLearn();
  if (cmd === 'doctor') return require('./doctor');
  if (cmd === 'hooks') return hooksCmd(rest[0] || 'status');
  if (cmd === 'autostart') return autostart(rest[0]);
  if (cmd === 'uia-dump') return uiaDump();
  const alive = await C.daemonAlive();
  if (cmd === 'start') {
    if (alive) return console.log('Crab Pet is already running.');
    console.log('Launching: ' + C.launchPet() + ' (first run installs Electron, give it a minute)');
    return;
  }
  if (!alive) { console.log('Crab Pet is not running. Start it with: petctl.js start (or just begin a new Claude Code session).'); process.exitCode = 1; return; }
  let r;
  if (cmd === 'say') r = await C.request('POST', '/say', { text: rest.join(' ') });
  else if (cmd === 'emote') r = await C.request('POST', '/emote', { state: rest[0], seconds: Number(rest[1]) || 4 });
  else if (cmd === 'call' || cmd === 'friend' || cmd === 'summary') r = await C.request('POST', '/ctl', { cmd });
  else if (cmd === 'note') r = await C.request('POST', '/ctl', { cmd: 'note:' + (Number(rest[0]) || 0) + ':' + rest.slice(1).join(' ') });
  else if (cmd === 'timer') r = await C.request('POST', '/ctl', { cmd: 'timer:' + (rest[0] || 'cancel') });
  else if (cmd === 'status' || !cmd) r = await C.request('GET', '/state');
  else r = await C.request('POST', '/ctl', { cmd });
  console.log(JSON.stringify(r.json, null, 2));
})().catch((e) => { console.error('petctl error: ' + e.message); process.exitCode = 1; });
