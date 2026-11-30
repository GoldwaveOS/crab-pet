# Finds the app window under a screen point (PET_X, PET_Y; physical px) and then reports its rectangle while it moves.
#   {"k":"perch","none":true}                       nothing there
#   {"k":"perch","process":"x","l":..,"t":..,"r":..,"b":..}   window found / moved
#   {"k":"perch","gone":true}                       closed / minimised
. "$PSScriptRoot\common.ps1"
$x = [int]$env:PET_X; $y = [int]$env:PET_Y; $own = [uint32]$env:PET_PID
$h = [W]::At($x, $y, $own)
if ($h -eq [IntPtr]::Zero) { Emit @{ k = 'perch'; none = $true }; exit 0 }
$wp = 0; [void][W]::GetWindowThreadProcessId($h, [ref]$wp); $name = (Get-Process -Id $wp).ProcessName
$last = ''
while ($true) {
  if (-not [W]::IsWindow($h) -or [W]::IsIconic($h) -or -not [W]::IsWindowVisible($h)) { Emit @{ k = 'perch'; gone = $true }; exit 0 }
  $r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r)
  $sig = "$($r.L)|$($r.T)|$($r.Rt)|$($r.B)"
  if ($sig -ne $last) { $last = $sig; Emit @{ k = 'perch'; process = $name; l = $r.L; t = $r.T; r = $r.Rt; b = $r.B } }
  Start-Sleep -Milliseconds 33
}
