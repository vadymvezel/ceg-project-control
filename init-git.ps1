# One-time: put the source code under git (private data, config and secrets are excluded by .gitignore).
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Write-Host 'Install Git for Windows first: https://git-scm.com/download/win'; exit 1 }
if (-not (Test-Path .git)) { git init -b main }
git add -A
git status --short
git commit -m 'CEG Project Control 1.1 baseline' 
Write-Host 'Done. data/, config.local.json, *.dpapi and logs were not added.'
