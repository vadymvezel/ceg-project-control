# Stops the running CEG Project Control server (only the process listening on its port) and starts it again hidden.
$ErrorActionPreference = 'SilentlyContinue'
Set-Location -LiteralPath $PSScriptRoot
$port = if ($env:PORT) { [int]$env:PORT } else { 8765 }
$pids = Get-NetTCPConnection -LocalPort $port -State Listen | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($p in $pids) { $proc = Get-Process -Id $p; if ($proc.ProcessName -eq 'node') { Stop-Process -Id $p -Force; Write-Host "Stopped server (node, PID $p)." } }
Start-Sleep -Seconds 1
& (Join-Path $PSScriptRoot 'open-app.ps1')
