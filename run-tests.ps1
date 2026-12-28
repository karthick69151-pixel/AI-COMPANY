<#
.SYNOPSIS
  Runs the automated backend test suite and verifies the frontend TypeScript build.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "=== Backend tests ===" -ForegroundColor Cyan
python -m pytest backend/tests -q
if ($LASTEXITCODE -ne 0) { throw "Backend tests failed" }

Write-Host "=== Frontend build ===" -ForegroundColor Cyan
Push-Location (Join-Path $root 'frontend')
try {
  if (-not (Test-Path 'node_modules')) { npm install --no-audit --no-fund }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
} finally { Pop-Location }

Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
