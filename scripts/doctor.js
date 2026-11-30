#!/usr/bin/env node
'use strict';
// petctl doctor: one screen that says what works and what does not. Safe to run any time; changes nothing.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const C = require('./common');
const { launch } = require('../app/core/server');

const lines = []; let bad = 0; let warn = 0;
const out = (mark, msg, hint) => { lines.push(`${mark} ${msg}`); if (hint) lines.push(`    -> ${hint}`); };
const ok = (m) => out('[ OK ]', m); const no = (m, h) => { bad++; out('[FAIL]', m, h); }; const wn = (m, h) => { warn++; out('[WARN]', m, h); }; const info = (m) => out('[ .. ]', m);
const pkg = JSON.parse(fs.readFileSync(path.join(C.ROOT, 'package.json'), 'utf8'));
const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (_) { return null; } };

function probe(bin) {
  return new Promise((resolve) => {
    let o = ''; let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const { cmd, shell } = launch(bin);
      const c = spawn(cmd, ['--version'], { shell, windowsHide: true });
      const t = setTimeout(() => { try { c.kill(); } catch (_) {} fin(''); }, 8000);
      c.stdout.on('data', (d) => (o += d)); c.on('error', () => { clearTimeout(t); fin(''); }); c.on('close', () => { clearTimeout(t); fin(o.trim()); });
    } catch (_) { fin(''); }
  });
}
function head(url, ms = 5000) {
  return new Promise((resolve) => { const r = https.request(url, { method: 'HEAD', timeout: ms }, (res) => { res.resume(); resolve(res.statusCode); }); r.on('timeout', () => { r.destroy(); resolve(0); }); r.on('error', () => resolve(0)); r.end(); });
}
function watchProbe(ms) {            // run the Windows watcher for a few seconds and see whether it finds Claude Desktop
  return new Promise((resolve) => {
    const script = path.join(C.ROOT, 'app', 'core', 'ps', 'watch.ps1'); const seen = { app: null, fg: 0, err: '' };
    const c = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true });
    let buf = '';
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { const j = JSON.parse(l); if (j.k === 'app') seen.app = j; if (j.k === 'fg') seen.fg++; } catch (_) {} } });
    c.stderr.on('data', (d) => (seen.err += d));
    setTimeout(() => { try { c.kill(); } catch (_) {} resolve(seen); }, ms);
  });
}

(async () => {
  lines.push(`Crab Pet doctor  -  v${pkg.version}  -  ${process.platform} ${os.release()}`, `plugin folder: ${C.ROOT}`, '');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  nodeMajor >= 18 ? ok(`Node.js ${process.version}`) : no(`Node.js ${process.version} is too old`, 'install Node.js 18 or newer');

  const exe = C.findElectron(true);
  if (exe && !C.findElectron()) wn('Electron is older than this version asks for', 'it is updated the next time the pet is started');
  exe ? ok(`Electron installed: ${exe}`) : no('Electron is not installed yet', 'run: node scripts/petctl.js start   (it downloads Electron once, about a minute)');

  const alive = await C.daemonAlive(); let state = null;
  if (alive) { try { state = (await C.request('GET', '/state')).json; } catch (_) {} }
  if (alive) ok(`pet is running (v${(state && state.pet && state.pet.version) || '?'})`); else wn('pet is not running right now', 'start it with: node scripts/petctl.js start   (or open a Code session)');
  if (alive && state && state.pet && state.pet.version && state.pet.version !== pkg.version) wn(`running pet is v${state.pet.version} but this folder is v${pkg.version}`, 'quit it (petctl.js quit) and start again');

  // ---- hooks
  const st = read(path.join(claudeDir, 'settings.json')) || {};
  const direct = Object.values(st.hooks || {}).flat().filter((h) => (h.hooks || []).some((x) => String(x.command).includes('--crab-pet'))).length;
  const plugKey = Object.keys(st.enabledPlugins || {}).find((k) => /^crab-pet@/.test(k));
  const plugOn = plugKey && st.enabledPlugins[plugKey] !== false;
  if (direct) ok(`direct hooks registered in settings.json (${direct} events) -> they run THIS folder`);
  else if (plugOn) info(`hooks come from the plugin "${plugKey}" (Claude keeps its own copy of the plugin)`);
  else wn('no hooks found: the pet will not react to Claude Code', 'run: node scripts/petctl.js hooks on   (or install/enable the plugin)');
  if (direct && plugOn) wn('direct hooks AND the plugin are both on: events arrive twice', 'run: node scripts/petctl.js hooks on   (it switches the plugin entry off)');
  const cacheRoot = path.join(claudeDir, 'plugins', 'cache');
  const copies = []; try { (function walk(d, depth) { if (depth > 4) return; for (const n of fs.readdirSync(d)) { const p = path.join(d, n); let s; try { s = fs.statSync(p); } catch (_) { continue; } if (s.isDirectory()) { const pj = read(path.join(p, '.claude-plugin', 'plugin.json')); if (pj && pj.name === 'crab-pet') copies.push({ p, v: pj.version }); else walk(p, depth + 1); } } })(cacheRoot, 0); } catch (_) {}
  for (const c of copies) c.v === pkg.version ? info(`plugin cache copy v${c.v}: ${c.p}`) : wn(`stale plugin cache copy v${c.v} (this folder is v${pkg.version}): ${c.p}`, direct ? 'harmless: direct hooks are used' : 'update the plugin in Claude, or run: node scripts/petctl.js hooks on');

  if (alive && state && state.bound) info(`attached to chat ${String(state.bound.id).slice(0, 8)} in ${state.bound.cwd || '?'}${state.bound.fromDisk ? ' (newest chat found on disk)' : ' (live session)'}`);
  else if (alive) info('not attached to any chat yet: the first message from the pet will start a new chat');
  // ---- sessions + claude binary
  if (state && state.sessions && state.sessions.length) {
    for (const s of state.sessions) {
      let line = `session ${String(s.id).slice(0, 8)} in ${s.cwd || '?'}`;
      if (s.claudeBin) { const v = await probe(s.claudeBin); v && /Claude Code/i.test(v) ? ok(`${line}: claude = ${s.claudeBin} (${v})`) : wn(`${line}: reported binary does not answer --version: ${s.claudeBin}`); }
      else wn(`${line}: claude binary not reported yet`, 'it is found automatically from the session process when you send a message from the pet');
    }
  } else if (alive) wn('no Claude Code session seen yet', 'open a Local session in the Code tab and send a message in it');

  // ---- Windows desktop integration
  if (process.platform === 'win32') {
    info('checking Claude Desktop window detection (4 s)...');
    const w = await watchProbe(4000);
    if (w.err.trim()) wn('PowerShell watcher printed errors: ' + w.err.trim().split('\n')[0]);
    w.app && w.app.present ? ok(`Claude Desktop window found (${w.app.r - w.app.l}x${w.app.b - w.app.t}${w.app.min ? ', minimised' : ''})`) : wn('Claude Desktop window NOT found (or it is hidden in the tray)', 'open the app window; if it is open and still not found, send me this report');
    if (state && state.desktop && state.desktop.busyName) wn(`chat detector currently thinks Claude is writing, triggered by the button: "${state.desktop.busyName}"`, 'if that is wrong, set "chatStopRegex" in config.json or switch the detector off in the pet menu');
    w.fg ? ok('foreground-window tracking works') : wn('foreground-window tracking produced no events');
    const lnk = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Claude Pet.lnk');
    fs.existsSync(lnk) ? ok('autostart with Windows: ON') : info('autostart with Windows: off (enable: petctl.js autostart on)');
    const dump = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(C.ROOT, 'app', 'core', 'ps', 'uia.ps1')], { env: Object.assign({}, process.env, { PET_UIA_DUMP: '1' }), encoding: 'utf8', timeout: 45000 });
    const m = /buttons found: (\d+)/.exec(dump.stdout || ''); const stop = /<== matches/.test(dump.stdout || '');
    m ? (Number(m[1]) ? ok(`chat detector sees ${m[1]} buttons in Claude Desktop` + (stop ? ' (a "Stop" button matched: only visible while Claude is writing)' : '')) : wn('chat detector sees 0 buttons', 'regular-chat reactions will not work; Code-tab reactions are unaffected')) : wn('chat detector could not read Claude Desktop', (dump.stdout || '').trim().split('\n')[0]);
  }

  // ---- network (memes) + config
  const code = await head('https://api.imgflip.com/get_memes');
  code && code < 500 ? ok('memes: imgflip reachable') : wn('memes: imgflip not reachable (memes will use cached / your own pictures)');
  const cfgFile = path.join(C.HOME, 'config.json'); info(`config: ${cfgFile}${fs.existsSync(cfgFile) ? '' : ' (defaults)'}   log: ${path.join(C.HOME, 'pet.log')}`);

  console.log(lines.join('\n') + `\n\n${bad ? bad + ' problem(s)' : 'no blocking problems'}, ${warn} warning(s).`);
  process.exitCode = bad ? 1 : 0;
})().catch((e) => { console.log(lines.join('\n') + '\ndoctor crashed: ' + e.message); process.exitCode = 1; });
