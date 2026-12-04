# Starts CEG One automatically when you sign in to Windows (hidden window). The task keeps its original name.
# Run once:  powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1
# Remove:    powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'CEG Project Control'
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue; Write-Host 'Autostart removed.'; exit 0 }
$node = (Get-Command node -ErrorAction Stop).Source
$server = Join-Path $PSScriptRoot 'server.mjs'
# Start node without a console window: closing a visible console window would stop the server.
$launch = "Start-Process -FilePath '$node' -ArgumentList '`"$server`"' -WorkingDirectory '$PSScriptRoot' -WindowStyle Hidden"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$launch`"" -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host "Autostart installed. The application will start at your next sign-in (or run: Start-ScheduledTask -TaskName '$name')."
Write-Host 'Open http://127.0.0.1:8765/ at any time. Data and OAuth stay protected for your Windows account.'
