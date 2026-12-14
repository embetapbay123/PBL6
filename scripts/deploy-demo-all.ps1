param(
    [string]$Password = $env:DEPLOY_PASSWORD
)
if (-not $Password) { throw 'Set DEPLOY_PASSWORD explicitly for this legacy helper.' }


$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$server = 'realkhoa@alpine.khoav4.com'
$sshOptions = @('-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')

$expectedTemp = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ("pbl6-all-" + [Guid]::NewGuid().ToString("N"))))
$temp = (New-Item -ItemType Directory -Path $expectedTemp).FullName
$askpass = Join-Path $temp 'askpass.cmd'
$env:PBL6_SSH_PASSWORD = $Password
[IO.File]::WriteAllText($askpass, '@powershell.exe -NoLogo -NoProfile -NonInteractive -Command "[Console]::Write([Environment]::GetEnvironmentVariable(''PBL6_SSH_PASSWORD''))"' + "`r`n", [Text.Encoding]::ASCII)
$env:SSH_ASKPASS = $askpass
$env:SSH_ASKPASS_REQUIRE = 'force'
$env:DISPLAY = ':0'

$tarFile = Join-Path $temp 'backend-update.tar.gz'

try {
    Write-Host '1. Deploying frontend...'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'deploy-demo-web.ps1') -SshTarget $server -SshPort 2122
    if ($LASTEXITCODE -ne 0) { throw 'Frontend deployment failed.' }

    Write-Host '2. Packaging backend and contracts...'
    Push-Location $repo
    try {
        & tar.exe --exclude="node_modules" --exclude="dist" --exclude=".git" --exclude=".env" --exclude=".env.*" --exclude=".venv" --exclude="__pycache__" -czf $tarFile backend docs .dockerignore scripts/deploy-demo-backend.sh
        if ($LASTEXITCODE -ne 0) { throw 'Packaging backend failed.' }
    }
    finally {
        Pop-Location
    }

    $revision = (Get-FileHash -LiteralPath $tarFile -Algorithm SHA256).Hash.ToLowerInvariant()
    $remoteArchive = "backend-update-$revision.tar.gz"
    Write-Host '3. Uploading backend update to demo server...'
    & scp.exe -P 2122 @sshOptions $tarFile "${server}:/home/realkhoa/pbl6-demo/$remoteArchive"
    if ($LASTEXITCODE -ne 0) { throw 'Backend tarball upload failed.' }

    Write-Host '4. Deploying the Node APIs and their complete worker cohort...'
    $deployCmd = "cd ~/pbl6-demo && tar -xOf $remoteArchive scripts/deploy-demo-backend.sh > .backend-launch-$revision.sh && bash .backend-launch-$revision.sh $revision"
    & ssh.exe -p 2122 @sshOptions $server $deployCmd
    if ($LASTEXITCODE -ne 0) { throw 'Backend deployment failed; inspect migrations, process revisions and readiness before reopening ingress.' }

    Write-Host '6. Verifying search API on demo server...'
    Start-Sleep -Seconds 5
    $test = Invoke-RestMethod -Uri "https://demo.congnguyen.me/api/v1/products?q=%C3%A1o" -Method Get
    Write-Host "Search results for 'áo': $($test.total) items"
    Write-Host "First item: $($test.items[0].title)"
    if ($test.items[0].title -notlike "*Áo*") {
        Write-Warning "First item does not have 'Áo' in title: $($test.items[0].title)"
    } else {
        Write-Host "VERIFICATION_SUCCESS: First item is '$($test.items[0].title)'!"
    }

    Write-Host '7. Verifying store products search API on demo server...'
    $storeTest = Invoke-RestMethod -Uri "https://demo.congnguyen.me/api/v1/stores/d01b0f73-9130-4d8e-ba65-631ff9c6cd6a/products?q=ao+hoodie" -Method Get
    Write-Host "Store search results for 'ao hoodie' in An Nhiên Studio: $($storeTest.total) items"
    if ($storeTest.total -eq 1 -and $storeTest.items[0].title -like "*hoodie*") {
        Write-Host "VERIFICATION_SUCCESS: Found exactly 1 item '$($storeTest.items[0].title)'!"
    } else {
        Write-Warning "Store search returned unexpected: total=$($storeTest.total)"
    }
}
finally {
    Remove-Item Env:PBL6_SSH_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $askpass -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $tarFile -ErrorAction SilentlyContinue
    if ([IO.Path]::GetFullPath($temp) -ne $expectedTemp) { throw 'Unexpected deployment temporary directory.' }
    Remove-Item -LiteralPath $expectedTemp -Recurse -Force -ErrorAction SilentlyContinue
}
