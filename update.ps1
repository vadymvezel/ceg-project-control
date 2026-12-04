# Safe update with automatic rollback.
#   .\update.ps1                         -> production takes the latest checked version from GitHub (origin/main)
#   .\update.ps1 -Ref ae839e7            -> go to (or back to) a specific version
#   .\update.ps1 -Environment test       -> same for the test copy
# Steps: refuse if files were edited by hand -> stop the app and wait until its port is free -> copy the database ->
# switch the code -> install its packages (npm ci) -> npm run check -> start -> health check. If the install, the check
# or the health check fails, the previous version is restored and started again; the database copy path is printed.
# Run it as an administrator in the folder that serves the environment (on the server: a separate clone used only for production).
#
# How the app is started, in this order:
#   1. the Windows service (production: CEGOne, display name "CEG One"; test: CEGOneTest), run by its own account;
#   2. production only: the scheduled task "CEG Project Control" (the director's PC);
#   3. development and test only: node started directly as the person running this script.
# Production never starts node as the person running the update: the Zoho secrets are encrypted for the service account
# and files the app creates in data\ would get the wrong owner. Without a service or task, the update stops with an error.
param(
  [string]$Ref = 'origin/main',
  [ValidateSet('production','test','development')][string]$Environment = 'production',
  [string]$ServiceName = '',
  [string]$TaskName = 'CEG Project Control'
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$ports = @{ production = 8765; development = 8766; test = 8767 }
$services = @{ production = 'CEGOne'; test = 'CEGOneTest'; development = '' }
$port = $ports[$Environment]
if (-not $ServiceName) { $ServiceName = $services[$Environment] }
$taskName = $TaskName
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
function Get-AppService {
  if (-not $ServiceName) { return $null }
  $s = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
  if (-not $s -and $Environment -eq 'production') { $s = Get-Service -DisplayName 'CEG One' -ErrorAction SilentlyContinue | Select-Object -First 1 }
  return $s
}
function Get-AppTask { if ($Environment -eq 'production') { Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue } }
function Get-Listeners { Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique }
# Makes sure the app can be started the right way before anything is stopped or changed.
function Assert-CanStart {
  if (Get-AppService) { return }
  if (Get-AppTask) { return }
  if ($Environment -eq 'production') { throw "Neither the Windows service '$ServiceName' (CEG One) nor the scheduled task '$taskName' was found. Production is not started as $env:USERNAME, because the Zoho secrets belong to the service account. Install the service first (docs/SERVER_SETUP.md, step 6)." }
}
function Stop-App {
  $service = Get-AppService
  if ($service) {
    if ($service.Status -ne 'Stopped') { Write-Host "Stopping service $($service.Name)"; Stop-Service -InputObject $service -Force }
  } else {
    $task = Get-AppTask
    if ($task -and $task.State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
    foreach ($id in Get-Listeners) { if ((Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName -eq 'node') { Stop-Process -Id $id -Force } }
  }
  # Only when the port is free has the old version really ended; then the code and packages may change.
  for ($i = 0; $i -lt 60; $i++) { if (-not (Get-Listeners)) { return } Start-Sleep -Milliseconds 500 }
  throw "Port $port is still in use 30 seconds after stopping the app. Nothing was changed; find what holds the port (Get-NetTCPConnection -LocalPort $port)."
}
function Start-App {
  $service = Get-AppService
  # A service that fails to start is reported by the health check, which then rolls back.
  if ($service) { try { Start-Service -InputObject $service } catch { Write-Host "The service did not start: $_" -ForegroundColor Red }; return }
  if (Get-AppTask) { Start-ScheduledTask -TaskName $taskName; return }
  if ($Environment -eq 'production') { throw "No service or scheduled task to start production with." }
  Start-Process -FilePath $node -ArgumentList 'server.mjs',"--env=$Environment" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
}
function Test-Health {
  for ($i = 0; $i -lt 30; $i++) {
    # /api/health answers without sign-in; versions before 2026-12-04 only have /api/state (no sign-in on the PC).
    foreach ($path in '/api/health', '/api/state?mode=live') {
      try { $s = Invoke-RestMethod -Uri "http://127.0.0.1:$port$path" -TimeoutSec 3; if ($s.app -eq 'ceg-project-control') { return $true } } catch { }
    }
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
Assert-CanStart

Stop-App
# The app is stopped, so the copy is consistent.
$backup = & $node scripts/snapshot-db.mjs $Environment "before-$($target.Substring(0,7))"
if ($LASTEXITCODE -ne 0) { Start-App; throw 'The database copy failed; the update was not started and the app runs again on the old version.' }
Write-Host "Database copy: $backup"

Invoke-Git checkout --quiet --detach $target
$installed = Install-Packages
if ($installed) { & $node scripts/check.mjs }
if (-not $installed -or $LASTEXITCODE -ne 0) {
  Invoke-Git checkout --quiet --detach $previous
  $null = Install-Packages
  Start-App
  if (Test-Health) { Write-Host "Package install or check failed: stayed on $($previous.Substring(0,7)), which is running again." -ForegroundColor Red }
  else { Write-Host "Package install or check failed, and $($previous.Substring(0,7)) did not start again. Check the service log." -ForegroundColor Red }
  exit 1
}
Start-App
if (Test-Health) { Write-Host "Updated to $($target.Substring(0,7)) and running." -ForegroundColor Green; exit 0 }

Write-Host 'The new version did not start. Rolling back.' -ForegroundColor Red
Stop-App
Invoke-Git checkout --quiet --detach $previous
$null = Install-Packages
Start-App
if (Test-Health) { Write-Host "Rolled back to $($previous.Substring(0,7)); it is running again." -ForegroundColor Yellow }
else { Write-Host 'The previous version did not start either. Check the service log.' -ForegroundColor Red }
Write-Host "If the data must also go back, stop the app and copy $backup over $Environment's ceg.sqlite (on PostgreSQL: restore the provider's backup from before the update)."
exit 1
