# Keeps the list of visible app windows (top-most first) and emits it whenever it changes:
#   {"k":"wins","list":[{"h":"123","l":..,"t":..,"r":..,"b":..,"p":"processname"}, ...]}
# Used to decide INSTANTLY, at the moment the pet is dropped, whether it stands on a window's top edge (no waiting for PowerShell).
. "$PSScriptRoot\common.ps1"
$own = [uint32]$env:PET_PID; $names = @{}; $last = $null
while ($true) {
  $s = [W]::Snapshot($own)
  if ($s -ne $last) {
    $last = $s; $arr = @()
    foreach ($line in $s.Split("`n")) {
      if (-not $line) { continue }
      $p = $line.Split('|'); $wp = [int]$p[5]
      if (-not $names.ContainsKey($wp)) { $names[$wp] = (Get-Process -Id $wp).ProcessName }
      $arr += ,@{ h = $p[0]; l = [int]$p[1]; t = [int]$p[2]; r = [int]$p[3]; b = [int]$p[4]; p = $names[$wp] }
    }
    Emit @{ k = 'wins'; list = $arr }
  }
  Start-Sleep -Milliseconds 40
}
