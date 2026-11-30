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
  fs.copyFileSync(path.join(C.ROOT, 'package.json'), path.join(C.DATA, 'package.json'));
  log('installing electron into ' + C.DATA + ' (one time, ~100 MB)');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  // Electron downloads its binary in a postinstall script. Force scripts on (some machines set ignore-scripts=true)
  // and make sure a stray ELECTRON_SKIP_BINARY_DOWNLOAD cannot suppress the download.
  const env = C.cleanEnv(); delete env.ELECTRON_SKIP_BINARY_DOWNLOAD; env.npm_config_ignore_scripts = 'false';
  const r = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts=false', '--foreground-scripts'], {
    cwd: C.DATA, stdio: 'inherit', shell: process.platform === 'win32', env,
  });
  if (r.status !== 0) throw new Error('npm install failed (exit ' + r.status + '). Is Node.js/npm on PATH?');
  if (!C.findElectron()) {
    // The postinstall did not leave a binary behind: run Electron's own installer explicitly so we see its error.
    log('electron binary missing after npm install, running electron/install.js directly');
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
  process.exit(1);
}
try { fs.unlinkSync(lock); } catch (_) {}
log('launching pet: ' + C.launchPet());
