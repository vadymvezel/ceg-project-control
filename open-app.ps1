# Opens CEG Project Control in its own Edge app window (no tabs).
# Starts the server hidden in the background if it is not running yet.
# Used by the "CEG Project Control" desktop / Start menu shortcuts.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$port = if ($env:PORT) { $env:PORT } else { '8765' }
$url = "http://127.0.0.1:$port"

function Test-CegServer {
  try { (Invoke-RestMethod -Uri "$url/api/state" -TimeoutSec 2).app -eq 'ceg-project-control' } catch { $false }
}

if (-not (Test-CegServer)) {
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show('Install Node.js 24 LTS from https://nodejs.org', 'CEG Project Control') | Out-Null
    exit 1
  }
  Start-Process -FilePath $node -ArgumentList "`"$(Join-Path $PSScriptRoot 'server.mjs')`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
  for ($i = 0; $i -lt 30 -and -not (Test-CegServer); $i++) { Start-Sleep -Milliseconds 500 }
}

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Start-Process -FilePath $edge -ArgumentList "--app=$url" } else { Start-Process $url }
