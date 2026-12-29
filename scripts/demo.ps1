# Run only in a local development checkout. Uses a private PostgreSQL cluster.
[CmdletBinding()]
param(
    [string]$BunExe = "bun.exe",
    [string]$PgBin = "",
    [switch]$Check
)
$ErrorActionPreference = "Stop"
$runtime = (Get-Command $BunExe -CommandType Application).Source
if (!$PgBin) { $PgBin = Split-Path (Get-Command initdb.exe -CommandType Application).Source }
$PgBin = (Resolve-Path -LiteralPath $PgBin).Path
$prior = @{}
foreach ($name in @('PATH','DATABASE_URL','PORT','HOST','WEBHOOK_SECRET','DEMO_SEED','SECURE_COOKIE','WORKER_MS')) {
    $prior[$name] = [Environment]::GetEnvironmentVariable($name)
}
$started = $false
Push-Location (Join-Path $PSScriptRoot "..")
try {
    $env:PATH = (Split-Path $runtime) + ";" + $PgBin + ";" + $env:PATH
    $env:PORT = "3010"
    $env:HOST = "127.0.0.1"
    $env:DEMO_SEED = "true"
    $env:SECURE_COOKIE = "false"
    $env:WORKER_MS = "3000"
    $env:WEBHOOK_SECRET = "demo-local-only-temporary-windows-1234"
    $env:DATABASE_URL = "postgres://ledger:local_demo_only@127.0.0.1:55433/postgres"
    if (!(Test-Path "node_modules/hono/package.json")) {
        & $runtime install --frozen-lockfile --ignore-scripts
        if ($LASTEXITCODE) { throw "Install failed" }
    }
    if (!(Test-Path ".local/pg/PG_VERSION")) {
        [void](New-Item -ItemType Directory -Path ".local" -Force)
        Set-Content ".local/demo-password" -Value "local_demo_only" -Encoding ASCII
        & (Join-Path $PgBin "initdb.exe") -D .local/pg -U ledger --encoding=UTF8 --locale=C --auth=scram-sha-256 --pwfile=.local/demo-password
        if ($LASTEXITCODE) { throw "initdb failed" }
    }
    $pg = Start-Process -WindowStyle Hidden -PassThru -FilePath (Join-Path $PgBin "postgres.exe") -ArgumentList @("-D", ".local/pg", "-h", "127.0.0.1", "-p", "55433") -RedirectStandardError ".local/server.log"
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 500
        if ($pg.HasExited) { break }
        & (Join-Path $PgBin "pg_isready.exe") -h 127.0.0.1 -p 55433 -U ledger -d postgres -q
        if (!$LASTEXITCODE -and (Test-Path ".local/pg/postmaster.pid") -and ((Get-Content ".local/pg/postmaster.pid" -TotalCount 1) -eq $pg.Id)) {
            $started = $true
            break
        }
    }
    if (!$started) { throw "Check .local/server.log and port 55433" }
    if ($Check) {
        & $runtime run verify
        if ($LASTEXITCODE) { throw "Checks failed" }
    } else {
        & $runtime run build
        if ($LASTEXITCODE) { throw "Build failed" }
        Write-Host "LedgerFlow http://127.0.0.1:3010   Swagger http://127.0.0.1:3010/docs"
        & $runtime server/main.ts
        if ($LASTEXITCODE) { throw "Server stopped with an error" }
    }
} finally {
    if ($started) { & (Join-Path $PgBin "pg_ctl.exe") -D .local/pg -m fast -w stop }
    foreach ($key in $prior.Keys) { [Environment]::SetEnvironmentVariable($key, $prior[$key]) }
    Pop-Location
}

