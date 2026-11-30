# Shared helpers for the Crab Pet Windows watchers (ASCII only on purpose).
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L; public int T; public int Rt; public int B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int sz);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);

  // One line per visible app window, top-most first: handle|l|t|r|b|pid   (same filters as At below)
  public static string Snapshot(uint ownPid) {
    StringBuilder sb = new StringBuilder();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid); if (pid == ownPid) return true;
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      int ex = GetWindowLong(h, -20); if ((ex & 0x80) != 0 || (ex & 0x20) != 0) return true;
      StringBuilder cls = new StringBuilder(64); GetClassName(h, cls, 64); string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      if (GetWindowTextLength(h) == 0) return true;
      R r; GetWindowRect(h, out r); if (r.Rt - r.L < 100 || r.B - r.T < 60) return true;
      sb.Append(h.ToInt64()).Append('|').Append(r.L).Append('|').Append(r.T).Append('|').Append(r.Rt).Append('|').Append(r.B).Append('|').Append(pid).Append('\n');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }

  // Top-most visible app window under (x,y), ignoring this pet's own windows, tool/overlay windows, the desktop and the taskbar.
  public static IntPtr At(int x, int y, uint ownPid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid); if (pid == ownPid) return true;
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      int ex = GetWindowLong(h, -20); if ((ex & 0x80) != 0 || (ex & 0x20) != 0) return true;
      StringBuilder cls = new StringBuilder(64); GetClassName(h, cls, 64); string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      if (GetWindowTextLength(h) == 0) return true;
      R r; GetWindowRect(h, out r);
      if (x >= r.L && x < r.Rt && y >= r.T && y < r.B) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  // Biggest visible Chromium top-level window (with a title) that belongs to one of the given process ids.
  public static IntPtr FindMain(uint[] pids) {
    IntPtr best = IntPtr.Zero; long bestArea = 0;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Array.IndexOf(pids, pid) < 0) return true;
      StringBuilder sb = new StringBuilder(64); GetClassName(h, sb, 64);
      if (sb.ToString() != "Chrome_WidgetWin_1") return true;
      if (GetWindowTextLength(h) == 0) return true;
      R r; GetWindowRect(h, out r);
      long area = (long)(r.Rt - r.L) * (r.B - r.T);
      if (area > bestArea) { bestArea = area; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }
}
"@
[void][W]::SetProcessDPIAware()

function Emit($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }

# Claude Desktop main window handle, or Zero when the app is closed / hidden in the tray.
function Find-Claude {
  $pids = [uint32[]]@(Get-Process -Name claude | ForEach-Object { $_.Id })
  if ($pids.Length -eq 0) { return [IntPtr]::Zero }
  return [W]::FindMain($pids)
}
