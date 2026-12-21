# hamaynq.am - remove the daily collection from this computer.
#   irm https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/tools/windows/uninstall.ps1 | iex
# Removes the task "hamaynq-daily" and the folder %LOCALAPPDATA%\hamaynq (script, encrypted token, log).
# Also revoke the token on GitHub: Settings > Developer settings > Personal access tokens.

$dir = Join-Path $env:LOCALAPPDATA 'hamaynq'
try { Unregister-ScheduledTask -TaskName 'hamaynq-daily' -Confirm:$false -ErrorAction Stop; Write-Host '  Task removed.' -ForegroundColor Green }
catch { Write-Host '  No task to remove.' }
if (Test-Path $dir) { Remove-Item -Path $dir -Recurse -Force; Write-Host ('  Folder removed: ' + $dir) -ForegroundColor Green }
