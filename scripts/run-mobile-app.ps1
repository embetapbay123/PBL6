# Open the PBL6 buyer app on a connected Android phone, or on the "pbl6" emulator.
param(
    [string]$Sdk = 'C:\Android\sdk',
    [string]$Avd = 'pbl6',
    [string]$Apk
)

$repo = Split-Path -Parent $PSScriptRoot
$app = 'com.example.pbl6_mobile'
$adb = Join-Path $Sdk 'platform-tools\adb.exe'
$emulator = Join-Path $Sdk 'emulator\emulator.exe'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Stop-WithMessage([string]$Text) {
    Write-Host "`nLỖI: $Text" -ForegroundColor Red
    exit 1
}
function Get-Device {
    $rows = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\S' })
    $script:blocked = @($rows | Where-Object { $_ -match '\tunauthorized' }).Count -gt 0
    $ready = @($rows | Where-Object { $_ -match '\tdevice$' } | ForEach-Object { ($_ -split '\t')[0] })
    # A real phone wins over the emulator.
    @($ready | Sort-Object { $_ -like 'emulator-*' })[0]
}
# The emulator can open taller than the screen, with its title bar out of reach.
function Move-EmulatorIntoView {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Pbl6Window {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
}
'@
        [void][Pbl6Window]::SetProcessDPIAware()
        $window = (Get-Process qemu-system-* -ErrorAction Stop |
            Where-Object { $_.MainWindowTitle -like "*$Avd*" } | Select-Object -First 1).MainWindowHandle
        if (-not $window) { return }
        [void][Pbl6Window]::ShowWindow($window, 9)
        $area = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        $rect = New-Object Pbl6Window+Rect
        [void][Pbl6Window]::GetWindowRect($window, [ref]$rect)
        $width = $rect.Right - $rect.Left
        $height = $rect.Bottom - $rect.Top
        $limit = [int]($area.Height * 0.9)
        if ($height -gt $limit) {
            $width = [int]($width * $limit / $height)
            $height = $limit
        }
        $x = $area.Left + [int](($area.Width - $width) / 2)
        $y = $area.Top + [int](($area.Height - $height) / 2)
        [void][Pbl6Window]::SetWindowPos($window, [IntPtr]::Zero, $x, $y, $width, $height, 0x0040)
        [void][Pbl6Window]::SetForegroundWindow($window)
    } catch {
        Write-Host '      Không tự đặt được vị trí cửa sổ máy ảo. Bấm vào máy ảo rồi nhấn Windows + mũi tên phải.' -ForegroundColor Yellow
    }
}

if (-not $Apk) {
    $newest = Get-ChildItem (Join-Path $repo 'outputs\PBL6-Market-*.apk') -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime | Select-Object -Last 1
    if ($newest) { $Apk = $newest.FullName }
}
if (-not $Apk -or -not (Test-Path $Apk)) { Stop-WithMessage 'Không thấy tệp PBL6-Market-*.apk trong thư mục outputs.' }
if (-not (Test-Path $adb)) { Stop-WithMessage "Không thấy Android SDK ở $Sdk." }

Write-Host '[1/3] Tìm điện thoại hoặc máy ảo...'
$device = Get-Device
if (-not $device) {
    if ($blocked) { Stop-WithMessage 'Điện thoại chưa cho phép gỡ lỗi USB. Bấm "Cho phép" trên điện thoại rồi chạy lại.' }
    if (-not (Test-Path $emulator)) { Stop-WithMessage 'Chưa cài máy ảo. Cắm điện thoại Android đã bật gỡ lỗi USB rồi chạy lại.' }
    if (@(& $emulator -list-avds) -notcontains $Avd) { Stop-WithMessage "Không có máy ảo tên $Avd." }
    $free = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
    if ($free -lt 2.5) { Write-Host "      Máy chỉ còn $free GB RAM trống. Đóng bớt chương trình nếu thấy chậm." -ForegroundColor Yellow }
    Write-Host '      Đang bật máy ảo, thường mất 1-2 phút...'
    $process = Start-Process $emulator -ArgumentList '-avd', $Avd, '-no-boot-anim' -WindowStyle Hidden -PassThru
    $deadline = (Get-Date).AddMinutes(5)
    while (-not ($device = Get-Device)) {
        if ($process.HasExited) { Stop-WithMessage 'Máy ảo tự tắt. Đóng bớt chương trình để có thêm RAM rồi chạy lại.' }
        if ((Get-Date) -gt $deadline) { Stop-WithMessage 'Chờ quá 5 phút mà máy ảo chưa bật xong.' }
        Start-Sleep -Seconds 2
    }
}
$deadline = (Get-Date).AddMinutes(5)
while ("$(& $adb -s $device shell getprop sys.boot_completed)".Trim() -ne '1') {
    if ((Get-Date) -gt $deadline) { Stop-WithMessage 'Thiết bị chưa khởi động xong sau 5 phút.' }
    Start-Sleep -Seconds 2
}
Write-Host "      Dùng thiết bị $device"
if ($device -like 'emulator-*') { Move-EmulatorIntoView }

$path = "$(& $adb -s $device shell pm path $app | Select-Object -First 1)".Trim() -replace '^package:'
$installed = if ($path) { ("$(& $adb -s $device shell md5sum $path)" -split '\s+')[0] }
if ($installed -and $installed -eq (Get-FileHash $Apk -Algorithm MD5).Hash) {
    Write-Host '[2/3] App đã cài đúng bản này.'
} else {
    Write-Host "[2/3] Đang cài $(Split-Path -Leaf $Apk)..."
    & $adb -s $device install -r $Apk
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Cài app không thành công. Xem dòng báo lỗi phía trên.' }
}

Write-Host '[3/3] Mở app...'
& $adb -s $device shell am start -W -n "$app/.MainActivity" | Out-Null
Start-Sleep -Seconds 1
if (-not "$(& $adb -s $device shell pidof $app)".Trim()) { Stop-WithMessage 'App chưa mở được. Chạy lại tệp này một lần nữa.' }
Write-Host "`nXONG. App đã mở. Có thể đóng cửa sổ này." -ForegroundColor Green
