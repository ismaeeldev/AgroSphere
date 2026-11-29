# Local-only: rebuild and (re)start the production server on :3300 (marketing localhost:3300, stores <slug>.localhost:3300).
# Stops whatever listens on :3300, builds with the local env, starts `next start`. Not for real deployments.
param([switch]$SkipBuild)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$env:ROOT_DOMAIN = "localhost:3300"
$env:TRUST_PROXY = "1"
$env:RAG_V2_TENANTS = "*"
$env:INNGEST_DEV_OVERRIDE = "1"  # local-only: SDK honours it only on localhost with no signing key
$conns = Get-NetTCPConnection -LocalPort 3300 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
if (-not $SkipBuild) { npx next build; if ($LASTEXITCODE -ne 0) { throw "next build failed" } }
Start-Process -FilePath "npx.cmd" -ArgumentList "next","start","-p","3300" -WindowStyle Hidden -RedirectStandardOutput "prod.log" -RedirectStandardError "prod.err.log"
