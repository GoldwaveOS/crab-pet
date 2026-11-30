#!/usr/bin/env node
'use strict';
// First-run installer: puts Electron into the plugin data dir, then starts the pet.
// Run detached by hook.js. Progress is written to ~/.claude-pet/pet.log
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const C = require('./common');

const log = (m) => console.log(`[bootstrap ${new Date().toISOString()}] ${m}`);
C.ensureDir(C.HOME);
C.ensureDir(C.DATA);

const lock = path.join(C.HOME, 'bootstrap.lock');
try {
  const st = fs.statSync(lock);
  if (Date.now() - st.mtimeMs < 10 * 60 * 1000) { log('another bootstrap is running'); process.exit(0); }
} catch (_) {}
fs.writeFileSync(lock, String(process.pid));

const PS_EXTRACT = String.raw`
$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$ver=$env:PET_EL_VER; $arch=$env:PET_EL_ARCH; $d=$env:PET_EL_DIR
$zip=Join-Path $env:TEMP "electron-v$ver-win32-$arch.zip"
$c=Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter "electron-v$ver-win32-$arch.zip" -ErrorAction SilentlyContinue | Select-Object -First 1
if($c){ Copy-Item $c.FullName $zip -Force }
else { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest "https://github.com/electron/electron/releases/download/v$ver/electron-v$ver-win32-$arch.zip" -OutFile $zip }
if(Test-Path "$d\dist"){ Remove-Item "$d\dist" -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath "$d\dist" -Force
[IO.File]::WriteAllText("$d\path.txt","electron.exe")
`;

function winExtractFallback(env) {
  try {
    const dir = path.join(C.DATA, 'node_modules', 'electron');
    const ver = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
    const enc = Buffer.from(PS_EXTRACT, 'utf16le').toString('base64');
    const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], {
      stdio: 'inherit', windowsHide: true, env: Object.assign({}, env, { PET_EL_VER: ver, PET_EL_ARCH: process.arch, PET_EL_DIR: dir }),
    });
    log('PowerShell extraction exited with ' + r.status);
  } catch (e) { log('fallback failed: ' + e.message); }
}

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12 or newer is needed to install Electron, found ' + process.version);
  fs.copyFileSync(path.join(C.ROOT, 'package.json'), path.join(C.DATA, 'package.json'));
  log('installing electron into ' + C.DATA + ' (one time, ~160 MB)');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  // A stray ELECTRON_SKIP_BINARY_DOWNLOAD or ignore-scripts setting must not get in the way.
  const env = C.cleanEnv(); delete env.ELECTRON_SKIP_BINARY_DOWNLOAD; env.npm_config_ignore_scripts = 'false';
  const r = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts=false', '--foreground-scripts'], {
    cwd: C.DATA, stdio: 'inherit', shell: process.platform === 'win32', env,
  });
  if (r.status !== 0) throw new Error('npm install failed (exit ' + r.status + '). Is Node.js/npm on PATH?');
  if (!C.findElectron()) {
    // Electron 42+ no longer downloads itself during npm install: run its installer (also shows its errors).
    log('downloading the electron binary');
    const inst = path.join(C.DATA, 'node_modules', 'electron', 'install.js');
    const r2 = spawnSync(process.execPath, [inst], { cwd: path.join(C.DATA, 'node_modules', 'electron'), stdio: 'inherit', env });
    if (r2.status !== 0) log('electron/install.js exited with ' + r2.status);
  }
  if (!C.findElectron() && process.platform === 'win32') {
    // Last resort on Windows: unpack the cached/downloaded release zip with PowerShell instead of Electron's extractor.
    log('trying PowerShell extraction fallback');
    winExtractFallback(env);
  }
  if (!C.findElectron()) {
    let listing = ''; try { listing = fs.readdirSync(path.join(C.DATA, 'node_modules', 'electron')).join(', '); } catch (_) {}
    throw new Error('electron binary not found after install (electron dir: ' + listing + ')');
  }
  log('electron installed');
} catch (e) {
  log('FAILED: ' + e.message);
  try { fs.unlinkSync(lock); } catch (_) {}
  if (C.findElectron(true)) log('starting with the Electron that is already here: ' + C.launchPet(true));   // better old than no pet
  process.exit(1);
}
try { fs.unlinkSync(lock); } catch (_) {}
log('launching pet: ' + C.launchPet());
