# Safe update with automatic rollback.
#   .\update.ps1                         -> production takes the latest checked version from GitHub (origin/main)
#   .\update.ps1 -Ref ae839e7            -> go to (or back to) a specific version
#   .\update.ps1 -Environment test       -> same for the test copy
# Steps: refuse if files were edited by hand -> remember the running version -> copy the database ->
# switch the code -> install its packages (npm ci) -> npm run check -> restart -> health check. If the check or the health check fails,
# the previous version is restored and started again; the database copy path is printed for a manual restore.
# Run it in the folder that serves the environment (on the server: a separate clone used only for production).
param(
  [string]$Ref = 'origin/main',
  [ValidateSet('production','test','development')][string]$Environment = 'production'
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$ports = @{ production = 8765; development = 8766; test = 8767 }
$port = $ports[$Environment]
$node = (Get-Command node).Source
$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $git) { $git = Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe' }

function Invoke-Git { & $git @args; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed" } }
# Installs exactly the package versions in package-lock.json (versions before 2026-12-04 have none and need none).
function Install-Packages {
  if (-not (Test-Path package-lock.json)) { return $true }
  & npm ci --no-audit --no-fund --loglevel=error | Out-Host
  return ($LASTEXITCODE -eq 0)
}
function Stop-App {
  $ids = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($id in $ids) { if ((Get-Process -Id $id).ProcessName -eq 'node') { Stop-Process -Id $id -Force } }
  Start-Sleep -Seconds 1
}
function Start-App {
  $task = Get-ScheduledTask -TaskName 'CEG Project Control' -ErrorAction SilentlyContinue
  if ($Environment -eq 'production' -and $task) { Start-ScheduledTask -TaskName 'CEG Project Control' }
  else { Start-Process -FilePath $node -ArgumentList 'server.mjs',"--env=$Environment" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden }
}
function Test-Health {
  for ($i = 0; $i -lt 30; $i++) {
    try { $s = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/state?mode=live" -TimeoutSec 3; if ($s.app -eq 'ceg-project-control') { return $true } } catch { }
    Start-Sleep -Seconds 1
  }
  return $false
}

if (& $git status --porcelain) { throw 'Files in this folder were changed by hand. Commit or discard them first; an update must start from a clean version.' }
$previous = (& $git rev-parse HEAD).Trim()
if (& $git remote) { Invoke-Git fetch --quiet origin }
$target = (& $git rev-parse "$Ref^{commit}").Trim()
if ($LASTEXITCODE -ne 0) { throw "Unknown version $Ref" }
Write-Host "Environment: $Environment (port $port)"
Write-Host "Running:     $($previous.Substring(0,7))"
Write-Host "Updating to: $($target.Substring(0,7))"
if ($target -eq $previous) { Write-Host 'Already on this version.'; exit 0 }

$backup = & $node scripts/snapshot-db.mjs $Environment "before-$($target.Substring(0,7))"
Write-Host "Database copy: $backup"

Invoke-Git checkout --quiet --detach $target
$installed = Install-Packages
if ($installed) { & $node scripts/check.mjs }
if (-not $installed -or $LASTEXITCODE -ne 0) {
  Invoke-Git checkout --quiet --detach $previous
  $null = Install-Packages
  Write-Host "Package install or check failed: stayed on $($previous.Substring(0,7)). Nothing was restarted." -ForegroundColor Red
  exit 1
}
Stop-App; Start-App
if (Test-Health) { Write-Host "Updated to $($target.Substring(0,7)) and running." -ForegroundColor Green; exit 0 }

Write-Host 'The new version did not start. Rolling back.' -ForegroundColor Red
Stop-App
Invoke-Git checkout --quiet --detach $previous
$null = Install-Packages
Start-App
if (Test-Health) { Write-Host "Rolled back to $($previous.Substring(0,7)); it is running again." -ForegroundColor Yellow }
else { Write-Host 'The previous version did not start either. Check the server log.' -ForegroundColor Red }
Write-Host "If the data must also go back, stop the app and copy $backup over $Environment's ceg.sqlite (on PostgreSQL: restore the provider's backup from before the update)."
exit 1
