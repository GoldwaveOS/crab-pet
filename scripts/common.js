'use strict';
// Shared helpers for hook / launcher / MCP scripts. Zero dependencies.
const os = require('os');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// Runtime state (port, token, config, logs). Independent from the plugin install path.
const HOME = process.env.CLAUDE_PET_HOME || path.join(os.homedir(), '.claude-pet');
// Where Electron is installed (survives plugin updates).
const DATA = process.env.CLAUDE_PLUGIN_DATA || path.join(os.homedir(), '.claude', 'plugins', 'data', 'claude-pet');

function ensureDir(d) { try { fs.mkdirSync(d, { recursive: true }); } catch (_) {} }

function readDaemon() {
  try { return JSON.parse(fs.readFileSync(path.join(HOME, 'daemon.json'), 'utf8')); } catch (_) { return null; }
}

// Tiny JSON-over-HTTP client for the local pet daemon. Resolves {status, json} or rejects.
function request(method, route, body, opts = {}) {
  const info = opts.info || readDaemon();
  return new Promise((resolve, reject) => {
    if (!info || !info.port) return reject(new Error('no daemon'));
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port: info.port, path: route, method,
      headers: Object.assign({ 'x-pet-token': info.token || '' },
        data ? { 'content-type': 'application/json', 'content-length': data.length } : {}),
      timeout: opts.timeout || 800,
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        let json = null; try { json = buf ? JSON.parse(buf) : null; } catch (_) {}
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function daemonAlive() {
  try { const r = await request('GET', '/ping', undefined, { timeout: 500 }); return r.status === 200 && r.json && r.json.app === 'claude-pet'; }
  catch (_) { return false; }
}

// Path to the Electron executable, or null if it has not been installed yet.
// anyVersion: also accept an Electron older than package.json asks for (to report it, or to fall back to it offline).
function findElectron(anyVersion) {
  let wanted = ''; try { wanted = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies.electron; } catch (_) {}
  const roots = [path.join(DATA, 'node_modules'), path.join(ROOT, 'node_modules')];
  for (const r of roots) {
    try {
      if (!anyVersion && wanted && JSON.parse(fs.readFileSync(path.join(r, 'electron', 'package.json'), 'utf8')).version !== wanted) continue;
      const pt = path.join(r, 'electron', 'path.txt');
      const rel = fs.readFileSync(pt, 'utf8').trim();
      const exe = path.join(r, 'electron', 'dist', rel);
      if (fs.existsSync(exe)) return exe;
    } catch (_) {}
  }
  return null;
}

function cleanEnv() {
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE; // set by VS Code terminals; would make electron behave as plain node
  return env;
}

// Start the pet (or install Electron first, then start it). Fully detached, never throws.
function launchPet(anyVersion) {
  try {
    if (process.env.CLAUDE_PET_NO_LAUNCH) return 'disabled';
    ensureDir(HOME);
    const exe = findElectron(anyVersion);
    const out = fs.openSync(path.join(HOME, 'pet.log'), 'a');
    if (exe) {
      const args = [ROOT];
      if (process.platform === 'linux') args.push('--no-sandbox');
      spawn(exe, args, { detached: true, stdio: ['ignore', out, out], env: cleanEnv(), windowsHide: false }).unref();
      return 'started';
    }
    spawn(process.execPath, [path.join(__dirname, 'bootstrap.js')], {
      detached: true, stdio: ['ignore', out, out], env: cleanEnv(), windowsHide: true,
    }).unref();
    return 'bootstrapping';
  } catch (e) { return 'error:' + e.message; }
}

function loadConfigSync() {
  try { return JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8')); } catch (_) { return {}; }
}

// Remember where the pet lives so the Windows autostart entry (a stable stub in ~/.claude-pet) can launch it
// even after the plugin directory changed. Refreshed on every SessionStart / petctl call.
function writeLauncher() {
  try {
    const exe = findElectron(true); if (!exe) return;
    ensureDir(HOME);
    fs.writeFileSync(path.join(HOME, 'launcher.json'), JSON.stringify({ root: ROOT, electron: exe, node: process.execPath, updated: Date.now() }));
    fs.copyFileSync(path.join(__dirname, 'autostart-stub.js'), path.join(HOME, 'start.js'));
  } catch (_) {}
}

module.exports = { writeLauncher, ROOT, HOME, DATA, ensureDir, readDaemon, request, daemonAlive, findElectron, cleanEnv, launchPet, loadConfigSync };
