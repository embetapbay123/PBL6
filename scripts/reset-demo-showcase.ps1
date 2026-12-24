# -Yes   thay toàn bộ đơn, sản phẩm, tin nhắn trên demo bằng bộ mới.
# -Open  giữ nguyên dữ liệu, chỉ thêm đơn đang mở. Chạy trước buổi demo.
param([switch]$Yes, [switch]$Open, [string]$SshTarget = 'pbl6-demo')
$ErrorActionPreference = 'Stop'
if ($Yes -eq $Open) { throw 'Chọn một: -Yes để thay toàn bộ dữ liệu trên demo, -Open để chỉ thêm đơn đang mở.' }
$mode = if ($Open) { 'open' } else { 'full' }
$repo = Split-Path -Parent $PSScriptRoot
$id = [Guid]::NewGuid().ToString('N')
$archive = Join-Path ([IO.Path]::GetTempPath()) "pbl6-reset-$id.tgz"
$options = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30')
try {
    & tar.exe -C $repo -czf $archive scripts/reset-demo-showcase.sh scripts/seed_demo_showcase.cjs data/marketplace-showcase.cjs frontend/public/catalog
    if ($LASTEXITCODE -ne 0) { throw 'Chưa đóng gói được.' }
    & scp.exe @options $archive "${SshTarget}:.pbl6-reset-$id.tgz"
    if ($LASTEXITCODE -ne 0) { throw 'Chưa tải lên được.' }
    # Tách khỏi phiên ssh, để rớt mạng giữa chừng không làm dừng việc nạp.
    $run = "stage=`$(mktemp -d) && tar -xzf .pbl6-reset-$id.tgz -C `$stage && rm .pbl6-reset-$id.tgz && chmod -R a+rX `$stage && log=`$HOME/pbl6-demo/artifacts/reset-$id.log && (nohup bash `$stage/scripts/reset-demo-showcase.sh `$stage $mode > `$log 2>&1; echo EXIT `$? >> `$log; rm -rf `$stage) & until grep -qs ^EXIT `$HOME/pbl6-demo/artifacts/reset-$id.log; do sleep 3; done; cat `$HOME/pbl6-demo/artifacts/reset-$id.log"
    & ssh.exe @options $SshTarget "bash -c '$($run -replace "'", "'\''")'" | Tee-Object -Variable output | Write-Host
    if (-not ($output -match '^RESET_OK ')) { throw "Chưa thay được dữ liệu demo. Nhật ký: ~/pbl6-demo/artifacts/reset-$id.log" }
}
finally { Remove-Item -LiteralPath $archive -ErrorAction SilentlyContinue }
