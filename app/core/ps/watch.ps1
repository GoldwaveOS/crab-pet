# Emits one JSON line per change:
#   {"k":"app","present":bool,"min":bool,"l":..,"t":..,"r":..,"b":..}   Claude Desktop window state/position
#   {"k":"fg","process":"name","l":..,"t":..,"r":..,"b":..}              foreground window (process name + rect only, never titles)
#   {"k":"song"}                                                          easter egg, only with PET_EGG=1: see below
. "$PSScriptRoot\common.ps1"
$hwnd = [IntPtr]::Zero; $n = 0; $lastApp = ''; $lastFg = [IntPtr]::Zero; $lastFsig = ''; $name = ''
# Easter egg: is one particular song open on YouTube in the browser in front? This is the only place a window title is read.
# It is compared right here and forgotten: nothing but {"k":"song"} leaves this script.
$songRx = 'it has to be this way.*youtube'
$browsers = '^(chrome|msedge|firefox|opera|opera_gx|brave|vivaldi|browser|yandex|arc)$'
$songOn = $false; $songAt = [DateTime]::MinValue
function Test-Song($title, $now) {   # true once per opening: popups and short visits to another tab do not make it a new one
  if ($title -match $songRx) { $first = -not $script:songOn; $script:songOn = $true; $script:songAt = $now; return $first }
  if ($script:songOn -and ($now - $script:songAt).TotalSeconds -gt 30) { $script:songOn = $false }
  return $false
}
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Egg { [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
while ($true) {
  if ($n % 8 -eq 0 -or $hwnd -eq [IntPtr]::Zero -or -not [W]::IsWindow($hwnd)) { $hwnd = Find-Claude }
  if ($hwnd -ne [IntPtr]::Zero) {
    $r = New-Object W+R; [void][W]::GetWindowRect($hwnd, [ref]$r)
    $min = [W]::IsIconic($hwnd)
    $sig = "1|$min|$($r.L)|$($r.T)|$($r.Rt)|$($r.B)"
    if ($sig -ne $lastApp) { $lastApp = $sig; Emit @{ k = 'app'; present = $true; min = [bool]$min; l = $r.L; t = $r.T; r = $r.Rt; b = $r.B } }
  } elseif ($lastApp -ne '0') {
    $lastApp = '0'; Emit @{ k = 'app'; present = $false }
  }
  $f = [W]::GetForegroundWindow()
  if ($f -ne [IntPtr]::Zero) {
    $fr = New-Object W+R; [void][W]::GetWindowRect($f, [ref]$fr)
    $fsig = "$f|$($fr.L)|$($fr.T)|$($fr.Rt)|$($fr.B)"
    if ($fsig -ne $lastFsig) {
      $lastFsig = $fsig
      if ($f -ne $lastFg) { $lastFg = $f; $wp = 0; [void][W]::GetWindowThreadProcessId($f, [ref]$wp); $name = (Get-Process -Id $wp).ProcessName }
      Emit @{ k = 'fg'; process = $name; l = $fr.L; t = $fr.T; r = $fr.Rt; b = $fr.B }
    }
  }
  if ($env:PET_EGG -eq '1' -and $f -ne [IntPtr]::Zero -and $n % 5 -eq 0 -and $name -match $browsers) {
    $text = New-Object Text.StringBuilder 512; [void][Egg]::GetWindowText($f, $text, 512)
    if (Test-Song $text.ToString() (Get-Date)) { Emit @{ k = 'song' } }
  }
  $n++
  Start-Sleep -Milliseconds 100
}
