'use strict';
// Windows-only watchers (PowerShell + user32 / UI Automation, no native node modules).
//   WinWatch: Claude Desktop window presence/position + foreground window (process name & rect only; the one exception
//             is the easter egg in ps/watch.ps1, which checks a browser title for one song and passes on only a signal)
//   UiaWatch: best-effort "Claude is writing" detection in the regular chat
const { spawn } = require('child_process');
const path = require('path');
const EventEmitter = require('events');

const PS_DIR = path.join(__dirname, 'ps');

class PsWatcher extends EventEmitter {
  constructor(script, env) { super(); this.script = script; this.env = env || {}; this.child = null; }
  start() {
    if (process.platform !== 'win32' || this.child) return;
    this.child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(PS_DIR, this.script)], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, this.env),
    });
    let buf = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        try { this.emit('event', JSON.parse(line)); } catch (_) { this.emit('log', line); }
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (d) => this.emit('log', 'stderr: ' + d.trim()));
    const child = this.child;                         // a restart may already have replaced it when it reports its exit
    child.on('exit', (code) => { if (this.child === child) this.child = null; this.emit('log', this.script + ' exited ' + code); });
    this.child.on('error', (e) => this.emit('log', 'spawn error: ' + e.message));
  }
  stop() { if (this.child) { try { this.child.kill(); } catch (_) {} this.child = null; } }
}

class WinWatch extends PsWatcher { constructor() { super('watch.ps1'); } }
class WinListWatch extends PsWatcher { constructor(pid) { super('winlist.ps1', { PET_PID: String(pid) }); } }
class PerchWatch extends PsWatcher { constructor(x, y, pid) { super('perch.ps1', { PET_X: String(x), PET_Y: String(y), PET_PID: String(pid) }); } }
class UiaWatch extends PsWatcher { constructor(regex) { super('uia.ps1', regex ? { PET_UIA_RX: regex } : {}); } }
module.exports = { WinWatch, UiaWatch, PerchWatch, WinListWatch, PsWatcher, PS_DIR };
