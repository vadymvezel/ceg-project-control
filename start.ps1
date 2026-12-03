$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$cegNode = (Get-Command node -ErrorAction Stop).Source
$cegPort = if ($env:PORT) { $env:PORT } else { '8765' }
$cegUrl = "http://127.0.0.1:$cegPort"
try {
  $cegCheck = Invoke-RestMethod -Uri "$cegUrl/api/state" -TimeoutSec 2
  if ($cegCheck.app -eq 'ceg-project-control') { Start-Process $cegUrl; exit 0 }
} catch { }
Write-Host "CEG Project Control 1.0 - $cegUrl"
Write-Host 'Keep this window open. Press Ctrl+C to stop.'
$cegHelper = Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile','-NonInteractive','-Command',"Start-Sleep -Seconds 2; Start-Process '$cegUrl'"
& $cegNode (Join-Path $PSScriptRoot 'server.mjs')
exit $LASTEXITCODE
