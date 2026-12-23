param(
    [int]$TopMost = 1,
    [string]$TitleKeyword = "期末复习"
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinTopHelper {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@

$HWND_TOPMOST = [IntPtr]::new(-1)
$HWND_NOTOPMOST = [IntPtr]::new(-2)
$SWP_NOMOVE = 0x0002
$SWP_NOSIZE = 0x0001
$SWP_SHOWWINDOW = 0x0040

$target = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$TitleKeyword*" } | Select-Object -First 1
if ($null -ne $target) {
    $flag = if ($TopMost -eq 1) { $HWND_TOPMOST } else { $HWND_NOTOPMOST }
    [WinTopHelper]::SetWindowPos($target.MainWindowHandle, $flag, 0, 0, 0, 0, $SWP_NOMOVE -bor $SWP_NOSIZE -bor $SWP_SHOWWINDOW) | Out-Null
}
