'use strict';
// Copied to ~/.claude-pet/start.js. Run at Windows login by the Startup shortcut: launches the pet (single instance).
const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
let l; try { l = JSON.parse(fs.readFileSync(path.join(__dirname, 'launcher.json'), 'utf8')); } catch (_) { process.exit(0); }
if (!l.electron || !fs.existsSync(l.electron) || !l.root || !fs.existsSync(l.root)) process.exit(0);
const env = Object.assign({}, process.env); delete env.ELECTRON_RUN_AS_NODE;
spawn(l.electron, [l.root], { detached: true, stdio: 'ignore', env }).unref();
