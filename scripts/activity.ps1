# dsh-execution-mode: foreground activity probe for Windows.
#
# Reads one command per line from stdin and writes exactly one compact JSON
# line per command to stdout. It only reads window metadata and the Windows
# last-input tick: no screen capture, no keystroke content, no window list.
#
# Commands: "sample" | "ping" | "exit"

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$source = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class DshExecActivity
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO
    {
        public uint cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassNameW(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

    [DllImport("user32.dll")]
    public static extern bool GetLastInputInfo(ref LASTINPUTINFO info);

    [DllImport("user32.dll")]
    public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool GetMonitorInfoW(IntPtr monitor, ref MONITORINFO info);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attribute, out RECT rect, int size);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    private const uint MONITOR_DEFAULTTONEAREST = 2;

    public static string Title(IntPtr hWnd)
    {
        var buffer = new StringBuilder(512);
        GetWindowTextW(hWnd, buffer, buffer.Capacity);
        return buffer.ToString();
    }

    public static string ClassName(IntPtr hWnd)
    {
        var buffer = new StringBuilder(256);
        GetClassNameW(hWnd, buffer, buffer.Capacity);
        return buffer.ToString();
    }

    public static string ProcessName(uint pid)
    {
        try { return Process.GetProcessById(unchecked((int)pid)).ProcessName ?? ""; }
        catch { return ""; }
    }

    public static long IdleMilliseconds()
    {
        var info = new LASTINPUTINFO();
        info.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
        if (!GetLastInputInfo(ref info)) return -1;
        uint now = unchecked((uint)Environment.TickCount);
        return unchecked(now - info.dwTime);
    }

    public static bool TryRect(IntPtr hWnd, out RECT rect)
    {
        rect = new RECT();
        if (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out rect, Marshal.SizeOf(typeof(RECT))) == 0)
        {
            if (rect.Right > rect.Left && rect.Bottom > rect.Top) return true;
        }
        return GetWindowRect(hWnd, out rect);
    }

    public static bool TryMonitor(IntPtr hWnd, out MONITORINFO info)
    {
        info = new MONITORINFO();
        info.cbSize = (uint)Marshal.SizeOf(typeof(MONITORINFO));
        IntPtr monitor = MonitorFromWindow(hWnd, MONITOR_DEFAULTTONEAREST);
        return monitor != IntPtr.Zero && GetMonitorInfoW(monitor, ref info);
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp | Out-Null

# Report physical pixels even on scaled displays; window and monitor rectangles
# then share one coordinate space for the full-screen comparison.
try { [void][DshExecActivity]::SetProcessDPIAware() } catch { }

function New-Sample {
    $hwnd = [DshExecActivity]::GetForegroundWindow()
    if ($hwnd -eq [IntPtr]::Zero) {
        return [ordered]@{ ok = $false; error = 'no-foreground-window'; idleMs = [DshExecActivity]::IdleMilliseconds() }
    }

    [uint32]$processId = 0
    [void][DshExecActivity]::GetWindowThreadProcessId($hwnd, [ref]$processId)

    $rect = [DshExecActivity+RECT]::new()
    $hasRect = [DshExecActivity]::TryRect($hwnd, [ref]$rect)

    $monitor = [DshExecActivity+MONITORINFO]::new()
    $hasMonitor = [DshExecActivity]::TryMonitor($hwnd, [ref]$monitor)

    $fullscreen = $false
    if ($hasRect -and $hasMonitor) {
        $tolerance = 2
        $fullscreen = ([Math]::Abs($rect.Left - $monitor.rcMonitor.Left) -le $tolerance) -and
                      ([Math]::Abs($rect.Top - $monitor.rcMonitor.Top) -le $tolerance) -and
                      ([Math]::Abs($rect.Right - $monitor.rcMonitor.Right) -le $tolerance) -and
                      ([Math]::Abs($rect.Bottom - $monitor.rcMonitor.Bottom) -le $tolerance)
    }

    $process = [DshExecActivity]::ProcessName($processId)
    $className = [DshExecActivity]::ClassName($hwnd)

    # The desktop shell covers the screen but is not a full-screen app.
    if ($fullscreen -and ($process -ieq 'explorer') -and ($className -in @('Progman', 'WorkerW', 'SHELLDLL_DefView'))) {
        $fullscreen = $false
    }

    return [ordered]@{
        ok        = $true
        idleMs    = [DshExecActivity]::IdleMilliseconds()
        hwnd      = $hwnd.ToInt64()
        pid       = [int]$processId
        process   = $process
        title     = [DshExecActivity]::Title($hwnd)
        className = $className
        minimized = [DshExecActivity]::IsIconic($hwnd)
        fullscreen = [bool]$fullscreen
        rect      = if ($hasRect) { @{ left = $rect.Left; top = $rect.Top; right = $rect.Right; bottom = $rect.Bottom } } else { $null }
        monitor   = if ($hasMonitor) { @{ left = $monitor.rcMonitor.Left; top = $monitor.rcMonitor.Top; right = $monitor.rcMonitor.Right; bottom = $monitor.rcMonitor.Bottom } } else { $null }
    }
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $command = $line.Trim().ToLowerInvariant()
    if ($command -eq 'exit') { break }

    if ($command -eq 'ping') {
        [Console]::Out.WriteLine('{"ok":true,"pong":true}')
        [Console]::Out.Flush()
        continue
    }

    try {
        $sample = New-Sample
        $sample['ts'] = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $json = $sample | ConvertTo-Json -Compress -Depth 5
        [Console]::Out.WriteLine($json)
        [Console]::Out.Flush()
    } catch {
        $message = $_.Exception.Message
        $message = $message.Replace('\', '\\').Replace('"', '\"').Replace("`r", ' ').Replace("`n", ' ')
        [Console]::Out.WriteLine('{"ok":false,"error":"' + $message + '"}')
        [Console]::Out.Flush()
    }
}

