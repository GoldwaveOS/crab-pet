# Crab Pet installer for Windows (PowerShell 5.1+). Run via "Install.cmd" (double click) or:  powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = 'Stop'
function Pause-Exit($code) { Write-Host ''; Read-Host 'Press Enter to close'; exit $code }
Write-Host ''
Write-Host '=== Crab Pet: installer ===' -ForegroundColor Cyan

$src  = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest = Join-Path $HOME 'crab-pet'

# 1. Node.js (needed for the hooks and for downloading Electron)
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js not found - installing it with winget (a Windows prompt may ask for permission)...' -ForegroundColor Yellow
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host 'winget is not available. Install Node.js LTS from https://nodejs.org , then run this installer again.' -ForegroundColor Red
    Pause-Exit 1
  }
  # --source: a fresh Windows may fail to open the msstore source, and winget then refuses to choose one
  winget install OpenJS.NodeJS.LTS --source winget --accept-package-agreements --accept-source-agreements
  $wingetExit = $LASTEXITCODE
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    if ($wingetExit -ne 0) {
      Write-Host "Node.js could not be installed (winget error $wingetExit). Install Node.js LTS from https://nodejs.org , then run this installer again." -ForegroundColor Red
    } else {
      Write-Host 'Node.js was installed, but this window cannot see it yet. Close this window and run the installer once more.' -ForegroundColor Yellow
    }
    Pause-Exit 1
  }
}
if ([version]((node -v) -replace '^v|-.*$', '') -lt [version]'22.12.0') {
  Write-Host ('Node.js ' + (node -v) + ' is too old: 22.12 or newer is needed. Run "winget upgrade OpenJS.NodeJS.LTS --source winget", then this installer again.') -ForegroundColor Red
  Pause-Exit 1
}
Write-Host ('Node.js ' + (node -v)) -ForegroundColor Green

# 2. Copy the plugin to a permanent place (%USERPROFILE%\crab-pet). Do not delete or move that folder afterwards.
$same = $false
if (Test-Path $dest) { $same = ((Resolve-Path $src).Path -eq (Resolve-Path $dest).Path) }
if (-not $same) {
  if (Test-Path (Join-Path $dest 'scripts\petctl.js')) { try { node (Join-Path $dest 'scripts\petctl.js') quit | Out-Null } catch {} ; Start-Sleep -Seconds 2 }
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force -Exclude 'dist','node_modules','.git'
}
Write-Host "Installed to: $dest" -ForegroundColor Green

# 3. Hooks: tell Claude Code (and the Claude Desktop Code tab) to report to the pet. A backup of settings.json is made.
node (Join-Path $dest 'scripts\petctl.js') hooks on

# 4. Start the pet (first launch downloads Electron, about a minute)
Write-Host 'Starting the pet (the first start downloads Electron, give it about a minute)...' -ForegroundColor Yellow
node (Join-Path $dest 'scripts\petctl.js') start

# 5. Optional: start with Windows
$a = Read-Host 'Start the pet automatically when Windows starts? (y/N)'
if ($a -match '^(y|Y|д|Д)') { Start-Sleep -Seconds 5; node (Join-Path $dest 'scripts\petctl.js') autostart on }

Write-Host ''
Write-Host 'Done!' -ForegroundColor Green
Write-Host '  1. Fully restart Claude Desktop (also close it in the tray), open the Code tab, start a LOCAL session and send any message.'
Write-Host '  2. The crab appears at the bottom right of the screen. Click it to chat, right-click for the menu (games, looks, memes...).'
Write-Host '  3. Something wrong?  Run:  node "$HOME\crab-pet\scripts\petctl.js" doctor'
Pause-Exit 0
