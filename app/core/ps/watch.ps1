# Emits one JSON line per change:
#   {"k":"app","present":bool,"min":bool,"l":..,"t":..,"r":..,"b":..}   Claude Desktop window state/position
#   {"k":"fg","process":"name","l":..,"t":..,"r":..,"b":..}              foreground window (process name + rect only, never titles)
. "$PSScriptRoot\common.ps1"
$hwnd = [IntPtr]::Zero; $n = 0; $lastApp = ''; $lastFg = [IntPtr]::Zero; $lastFsig = ''; $name = ''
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
  $n++
  Start-Sleep -Milliseconds 100
}
