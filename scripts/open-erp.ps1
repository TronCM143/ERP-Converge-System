$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$server = Join-Path $root 'converge_server'
$frontend = Join-Path $root 'converge_frontend'

foreach ($port in 5090, 5173) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use. If ERP is running, open http://localhost:5173/. To restart, close its old terminals and double-click Open ERP again."
    }
}

Get-Command dotnet, npm.cmd -ErrorAction Stop | Out-Null
$psql = Join-Path $env:ProgramFiles 'PostgreSQL\18\bin\psql.exe'
if (-not (Test-Path -LiteralPath $psql)) {
    $psql = (Get-Command psql.exe -ErrorAction Stop).Source
}

$settingsPath = Join-Path $server 'appsettings.json'
if (-not (Test-Path -LiteralPath $settingsPath)) {
    Copy-Item -LiteralPath (Join-Path $root 'appsettings.json') -Destination $settingsPath
}
$settings = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json
if ([string]::IsNullOrWhiteSpace($settings.Jwt.Key)) {
    throw 'The backend settings are missing Jwt.Key. Copy the Jwt section from the root appsettings.json into converge_server\appsettings.json.'
}

$db = New-Object System.Data.Common.DbConnectionStringBuilder
$db.ConnectionString = 'Host=localhost;Port=5432;Database=converge_dev;Username=postgres'
$configured = New-Object System.Data.Common.DbConnectionStringBuilder
$configured.ConnectionString = $settings.ConnectionStrings.DefaultConnection
$password = if ($configured.ContainsKey('Password')) { [string]$configured['Password'] }
if (-not $password -or $password -eq 'YOUR_OWN_POSTGRES_PASSWORD') {
    $secret = Read-Host 'Local PostgreSQL password for postgres' -AsSecureString
    $password = [PSCredential]::new('postgres', $secret).GetNetworkCredential().Password
}
if (-not $password) { throw 'Enter your PostgreSQL password to start ERP.' }
$db['Password'] = $password
$env:PGPASSWORD = $password
try {
    & $psql -w -h localhost -p 5432 -U postgres -d converge_dev -c 'SELECT current_database();'
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Retry with the password for your local PostgreSQL installation.'
        $retry = Read-Host 'PostgreSQL password' -AsSecureString
        if ($retry.Length -eq 0) { throw 'No password entered.' }
        $env:PGPASSWORD = [PSCredential]::new('postgres', $retry).GetNetworkCredential().Password
        & $psql -w -h localhost -p 5432 -U postgres -d converge_dev -c 'SELECT current_database();'
        if ($LASTEXITCODE -ne 0) { throw 'Database check failed. For first-time database setup, see README.txt.' }
        $db['Password'] = $env:PGPASSWORD
    }
} finally {
    Remove-Item Env:PGPASSWORD
}

Set-Location -LiteralPath $frontend
if (-not (Test-Path 'node_modules\.bin\vite.cmd')) {
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
}

$env:ConnectionStrings__DefaultConnection = $db.ConnectionString
try {
    $backend = Start-Process dotnet -WorkingDirectory $server -ArgumentList 'run','--launch-profile','http' -PassThru
} finally {
    Remove-Item Env:ConnectionStrings__DefaultConnection
}
Write-Host 'Waiting for the ERP backend. Keep both ERP windows open while working.'
try {
    $ready = $false
    $deadline = (Get-Date).AddMinutes(3)
    while ((Get-Date) -lt $deadline) {
        if ($backend.HasExited) { throw 'The backend exited during startup. Run dotnet run in converge_server to see its startup error.' }
        try {
            $reply = Invoke-WebRequest 'http://localhost:5090/swagger/index.html' -UseBasicParsing -TimeoutSec 2
            $ready = $reply.StatusCode -eq 200
        } catch { }
        if ($ready) { break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Backend startup timed out. Check the backend window for the first error.' }
    & npm.cmd run dev -- --open
    if ($LASTEXITCODE -ne 0) { throw 'The frontend exited. Check the error above.' }
} finally {
    if (-not $backend.HasExited) { & taskkill.exe /PID $backend.Id /T /F | Out-Null }
}
