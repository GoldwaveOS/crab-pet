# Best-effort "Claude is writing an answer" detector for Claude Desktop (regular chat has no hooks).
# While the model streams, the chat shows a stop-generation button. We look for a button whose accessible name matches
# $env:PET_UIA_RX (default: "Stop response / Stop generating", Russian equivalents). Buttons that look like voice dictation
# ("Stop recording" ...) are ignored: dictating a message must not look like Claude writing.
# Emits {"k":"busy","v":true|false,"name":"<button>"} on change.
# Diagnostics:  $env:PET_UIA_DUMP='1'  prints every button name once and exits.
. "$PSScriptRoot\common.ps1"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$rx = $env:PET_UIA_RX
if (-not $rx) { $rx = [regex]::Unescape('^[ \t]*(stop (response|generating|generation|answer|reply|streaming)|stop[ \t]*$|\u043e\u0441\u0442\u0430\u043d\u043e\u0432\u0438\u0442\u044c (\u043e\u0442\u0432\u0435\u0442|\u0433\u0435\u043d\u0435\u0440\u0430\u0446\u0438\u044e|\u0433\u0435\u043d\u0435\u0440\u0438\u0440\u043e\u0432\u0430\u043d\u0438\u0435|\u0441\u0442\u0440\u0438\u043c\u0438\u043d\u0433)|\u043e\u0441\u0442\u0430\u043d\u043e\u0432\u0438\u0442\u044c[ 	]*$|\u043f\u0440\u0435\u0440\u0432\u0430\u0442\u044c (\u043e\u0442\u0432\u0435\u0442|\u0433\u0435\u043d\u0435\u0440\u0430\u0446\u0438\u044e|\u0433\u0435\u043d\u0435\u0440\u0438\u0440\u043e\u0432\u0430\u043d\u0438\u0435))') }
$voiceRx = [regex]::Unescape('(record|dictat|voice|microphone|speech|\u0437\u0430\u043f\u0438\u0441|\u0434\u0438\u043a\u0442\u043e\u0432|\u0433\u043e\u043b\u043e\u0441|\u043c\u0438\u043a\u0440\u043e\u0444\u043e\u043d|\u0440\u0435\u0447\u044c)')

function Get-Buttons($h) {
  $root = [Windows.Automation.AutomationElement]::FromHandle($h)
  $cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
  return $root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)
}

if ($env:PET_UIA_SNAP -eq '1') {      # learning mode: stream the list of button names every 700 ms
  while ($true) {
    $h = Find-Claude; $list = @()
    if ($h -ne [IntPtr]::Zero) { foreach ($b in (Get-Buttons $h)) { $nm = $b.Current.Name; if ($nm) { $list += $nm } } }
    Emit @{ k = 'snap'; names = @($list | Sort-Object -Unique); found = ($h -ne [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 700
  }
}

if ($env:PET_UIA_DUMP -eq '1') {
  $h = Find-Claude
  if ($h -eq [IntPtr]::Zero) { Write-Output 'Claude Desktop window not found (is it open and not hidden in the tray?)'; exit 1 }
  $names = @{}
  foreach ($b in (Get-Buttons $h)) { $nm = $b.Current.Name; if ($nm) { $names[$nm] = 1 } }
  Write-Output ("buttons found: " + $names.Count)
  $names.Keys | Sort-Object | ForEach-Object {
    $tag = ''
    if ($_ -match $voiceRx) { $tag = '   <== voice/dictation (ignored)' } elseif ($_ -match $rx) { $tag = '   <== matches stop pattern' }
    Write-Output ("  [" + $_ + "]" + $tag)
  }
  exit 0
}

$last = $null
while ($true) {
  $busy = $false; $why = ''; $voice = $false
  $h = Find-Claude
  if ($h -ne [IntPtr]::Zero -and -not [W]::IsIconic($h)) {
    foreach ($b in (Get-Buttons $h)) {
      $nm = $b.Current.Name
      if (-not $nm) { continue }
      if ($nm -match $voiceRx) { $voice = $true; break }
      if (-not $busy -and $nm -match $rx) { $busy = $true; $why = $nm }
    }
  }
  if ($voice) { $busy = $false; $why = '' }
  if ($busy -ne $last) { $last = $busy; Emit @{ k = 'busy'; v = [bool]$busy; name = $why } }
  Start-Sleep -Milliseconds 700
}
