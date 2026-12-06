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

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int index);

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

# Media sessions and device usage are cached: the probe is sampled every 2s and
# these queries are more expensive than window metadata. No content is read.
$script:mediaCache = @{ at = 0; supported = $null; value = @{ playing = $false; app = '' } }
$script:deviceCache = @{ at = 0; value = @{ mic = $false; cam = $false; micApps = @(); camApps = @() } }

function Get-MediaState {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($script:mediaCache.supported -eq $false) { return $script:mediaCache.value }
    if ($now - $script:mediaCache.at -lt 5000) { return $script:mediaCache.value }
    $script:mediaCache.at = $now
    try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime -ErrorAction Stop
        $mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
        $op = $mgrType::RequestAsync()
        $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
            $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
        })[0]
        $task = $asTask.MakeGenericMethod($mgrType).Invoke($null, @($op))
        if (-not $task.Wait(1500)) { throw 'media session timeout' }
        $mgr = $task.Result
        $playingApp = ''
        foreach ($session in $mgr.GetSessions()) {
            try {
                $info = $session.GetPlaybackInfo()
                if ($info.PlaybackStatus.ToString() -eq 'Playing') {
                    $playingApp = [string]$session.SourceAppUserModelId
                    break
                }
            } catch { }
        }
        $script:mediaCache.supported = $true
        $script:mediaCache.value = @{ playing = ($playingApp.Length -gt 0); app = $playingApp }
    } catch {
        $script:mediaCache.supported = $false
        $script:mediaCache.value = @{ playing = $false; app = '' }
    }
    return $script:mediaCache.value
}

function Get-DeviceUse {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($now - $script:deviceCache.at -lt 3000) { return $script:deviceCache.value }
    $script:deviceCache.at = $now
    $result = @{ mic = $false; cam = $false; micApps = @(); camApps = @() }
    foreach ($device in @('microphone', 'webcam')) {
        $base = "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\$device"
        if (-not (Test-Path $base)) { continue }
        $entries = @()
        foreach ($direct in (Get-ChildItem $base -ErrorAction SilentlyContinue)) {
            if ($direct.PSChildName -eq 'NonPackaged') {
                $entries += Get-ChildItem $direct.PSPath -ErrorAction SilentlyContinue
            } else {
                $entries += $direct
            }
        }
        $active = New-Object System.Collections.ArrayList
        foreach ($entry in $entries) {
            $props = Get-ItemProperty $entry.PSPath -ErrorAction SilentlyContinue
            if ($null -eq $props -or $null -eq $props.LastUsedTimeStart) { continue }
            $start = [int64]$props.LastUsedTimeStart
            $stop = 0
            if ($null -ne $props.LastUsedTimeStop) { $stop = [int64]$props.LastUsedTimeStop }
            if ($start -le 0) { continue }
            if ($stop -eq 0 -or $stop -lt $start) {
                $name = $entry.PSChildName
                $name = ($name -split '#')[-1]
                $name = [System.IO.Path]::GetFileNameWithoutExtension($name)
                if ($name.Length -gt 0) { [void]$active.Add($name) }
            }
        }
        $unique = @($active | Select-Object -Unique | Select-Object -First 6)
        if ($device -eq 'microphone') { $result.mic = $unique.Count -gt 0; $result.micApps = $unique }
        else { $result.cam = $unique.Count -gt 0; $result.camApps = $unique }
    }
    $script:deviceCache.value = $result
    return $result
}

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

    $coverRatio = 0.0
    if ($hasRect -and $hasMonitor) {
        $windowArea = [double]([Math]::Max(0, $rect.Right - $rect.Left)) * [Math]::Max(0, $rect.Bottom - $rect.Top)
        $monitorArea = [double]([Math]::Max(0, $monitor.rcMonitor.Right - $monitor.rcMonitor.Left)) * [Math]::Max(0, $monitor.rcMonitor.Bottom - $monitor.rcMonitor.Top)
        if ($monitorArea -gt 0) { $coverRatio = [Math]::Min(1.0, [Math]::Max(0.0, $windowArea / $monitorArea)) }
    }
    if ($fullscreen) { $coverRatio = 1.0 }

    $media = Get-MediaState
    $devices = Get-DeviceUse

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
        coverRatio = [Math]::Round($coverRatio, 3)
        monitorCount = [DshExecActivity]::GetSystemMetrics(80)
        micInUse = [bool]$devices.mic
        camInUse = [bool]$devices.cam
        micApps = @($devices.micApps)
        camApps = @($devices.camApps)
        media = @{ playing = [bool]$media.playing; app = [string]$media.app }
        mediaSupported = ($script:mediaCache.supported -ne $false)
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

