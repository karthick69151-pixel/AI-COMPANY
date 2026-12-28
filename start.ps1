<#
.SYNOPSIS
  Starts the AI Company Platform (backend + built frontend) on http://127.0.0.1:8000
.EXAMPLE
  .\start.ps1
  .\start.ps1 -Build     # rebuild frontend before starting
#>
param([switch]$Build, [int]$Port = 8000)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# Load .env into process environment (server-side only; never sent to browser)
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#') -or -not $t.Contains('=')) { continue }
    $idx = $t.IndexOf('=')
    $k = $t.Substring(0, $idx).Trim()
    $v = $t.Substring($idx + 1).Trim().Trim('"').Trim("'")
    # .env is authoritative for every variable it defines (overrides inherited process env)
    if ($k) { [Environment]::SetEnvironmentVariable($k, $v, 'Process') }
  }
  Write-Host "[env] Loaded .env" -ForegroundColor Cyan
} else {
  Write-Host "[env] No .env found. Copy .env.example to .env to connect AI providers." -ForegroundColor Yellow
}

if ($Build -or -not (Test-Path (Join-Path $root 'frontend\dist\index.html'))) {
  Write-Host "[frontend] Installing dependencies and building..." -ForegroundColor Cyan
  Push-Location (Join-Path $root 'frontend')
  try {
    if (-not (Test-Path 'node_modules')) { npm install --no-audit --no-fund }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
  } finally { Pop-Location }
}

Write-Host "[backend] Starting FastAPI on http://127.0.0.1:$Port" -ForegroundColor Green
Write-Host "[info] API docs: http://127.0.0.1:$Port/docs" -ForegroundColor DarkGray
python -m uvicorn backend.main:app --host 127.0.0.1 --port $Port
