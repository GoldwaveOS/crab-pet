# Brings the Claude Desktop window forward and presses Ctrl+V into the chat that is open there. Ctrl+V only: sending the
# message stays with the human (Anthropic consumer terms). Prints one word: pasted | nowindow | blocked
. "$PSScriptRoot\common.ps1"
# PET_PASTE_HWND lets a test aim at its own window instead of Claude
$h = if ($env:PET_PASTE_HWND) { [IntPtr][long]$env:PET_PASTE_HWND } else { Find-Claude }
if ($h -eq [IntPtr]::Zero) { 'nowindow'; exit }
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Keys {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
if ([W]::IsIconic($h)) { [void][Keys]::ShowWindow($h, 9) }
[void][Keys]::SetForegroundWindow($h)
for ($i = 0; $i -lt 20 -and [W]::GetForegroundWindow() -ne $h; $i++) { Start-Sleep -Milliseconds 50 }
Start-Sleep -Milliseconds 300     # time for the page to give the keyboard back to its input box
if ([W]::GetForegroundWindow() -ne $h) { 'blocked'; exit }     # never type into some other program
# Ctrl down, V down, V up, Ctrl up. Virtual key codes, so a Russian keyboard layout makes no difference.
foreach ($k in @(@(0x11, 0), @(0x56, 0), @(0x56, 2), @(0x11, 2))) { [Keys]::keybd_event($k[0], 0, $k[1], [UIntPtr]::Zero) }
'pasted'
