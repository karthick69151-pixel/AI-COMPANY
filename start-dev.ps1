<#
.SYNOPSIS
  Development mode: backend with auto-reload + Vite dev server with hot reload.
  Backend: http://127.0.0.1:8000   Frontend: http://127.0.0.1:5173
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#') -or -not $t.Contains('=')) { continue }
    $idx = $t.IndexOf('=')
    $k = $t.Substring(0, $idx).Trim()
    $v = $t.Substring($idx + 1).Trim().Trim('"').Trim("'")
    if ($k -and -not (Test-Path "env:$k")) { [Environment]::SetEnvironmentVariable($k, $v, 'Process') }
  }
}

if (-not (Test-Path (Join-Path $root 'frontend\node_modules'))) {
  Write-Host "[frontend] Installing npm dependencies..." -ForegroundColor Cyan
  Push-Location (Join-Path $root 'frontend'); npm install --no-audit --no-fund; Pop-Location
}

Write-Host "[dev] Launching backend and frontend in separate windows..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload" -WindowStyle Normal
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev" -WindowStyle Normal
Write-Host "[dev] Frontend: http://127.0.0.1:5173  |  API: http://127.0.0.1:8000/docs" -ForegroundColor Cyan
