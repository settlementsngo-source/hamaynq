# hamaynq.am - set up the daily collection of yeghegnadzor.am pages on this Windows computer.
#
# Run once in PowerShell:
#   irm https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/tools/windows/install.ps1 | iex
#
# It puts hamaynq-collect.ps1 in %LOCALAPPDATA%\hamaynq, keeps the GitHub token there encrypted by
# Windows for this user (token.dat), adds the task "hamaynq-daily" to Task Scheduler (every day at
# 21:47, or as soon as the computer is on if it was off then) and runs the first collection.
# No administrator rights are needed. To remove it: uninstall.ps1 in the same folder on GitHub.

$ErrorActionPreference = 'Stop'
try {
    $sp = [Net.ServicePointManager]::SecurityProtocol
    if ($sp -ne [Net.SecurityProtocolType]::SystemDefault) { [Net.ServicePointManager]::SecurityProtocol = $sp -bor [Net.SecurityProtocolType]::Tls12 }
} catch { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 }

$Dir = Join-Path $env:LOCALAPPDATA 'hamaynq'
$Script = Join-Path $Dir 'hamaynq-collect.ps1'
$TokenFile = Join-Path $Dir 'token.dat'
$Raw = 'https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/tools/windows/'
$Repo = 'https://api.github.com/repos/settlementsngo-source/hamaynq'
$TaskName = 'hamaynq-daily'
$PowerShellExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function Say([string]$m, [string]$color = 'Gray') { Write-Host ('  ' + $m) -ForegroundColor $color }

try {
    Write-Host ''
    Say 'hamaynq.am - daily collection from yeghegnadzor.am' 'Cyan'
    Write-Host ''

    # 1. the script
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    Invoke-WebRequest -UseBasicParsing -Uri ($Raw + 'hamaynq-collect.ps1?t=' + [DateTime]::UtcNow.Ticks) -OutFile $Script
    Say ('1/4  Script saved: ' + $Script) 'Green'

    # 2. the token (typed by you, never shown; Windows encrypts it for your user account)
    $sec = $null
    if (Test-Path $TokenFile) {
        $sec = Read-Host '  2/4  A token is already saved. Press Enter to keep it, or paste a new token' -AsSecureString
        if ($sec.Length -eq 0) { $sec = $null; Say '2/4  Token kept.' 'Green' }
    } else {
        $sec = Read-Host '  2/4  Paste the GitHub token (it will not be shown) and press Enter' -AsSecureString
        if ($sec.Length -eq 0) { throw 'No token was pasted.' }
    }
    if ($sec) {
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
        try {
            $r = Invoke-RestMethod -Uri $Repo -Headers @{ Authorization = 'Bearer ' + $plain.Trim(); Accept = 'application/vnd.github+json'; 'User-Agent' = 'hamaynq-setup' }
        } catch {
            throw 'GitHub did not accept this token. Check that it was copied whole and that it has access to the repository hamaynq.'
        }
        $plain = $null
        $sec | ConvertFrom-SecureString | Set-Content -Path $TokenFile -Encoding ASCII
        Say '2/4  Token checked and saved (encrypted for your Windows account).' 'Green'
    }

    # 3. the task: every day at 21:47; if the computer was off, as soon as it is on again
    $action = New-ScheduledTaskAction -Execute $PowerShellExe -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Script + '"')
    $trigger = New-ScheduledTaskTrigger -Daily -At '21:47'
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'hamaynq.am: yeghegnadzor.am pages to GitHub, once a day' -Force | Out-Null
    Say ('3/4  Task Scheduler: "' + $TaskName + '", every day at 21:47.') 'Green'

    # 4. the first collection, now
    Say '4/4  First collection (about a minute) ...'
    & $PowerShellExe -NoProfile -ExecutionPolicy Bypass -File $Script -Force
    Write-Host ''
    if ($LASTEXITCODE -eq 0) {
        Say 'Done. The site will update by itself every day.' 'Green'
        Say ('Log: ' + (Join-Path $Dir 'log.txt'))
    } else {
        Say 'The task is set up, but the first collection did not work. The line above says why.' 'Yellow'
    }
} catch {
    Write-Host ''
    Say ('ERROR: ' + $_.Exception.Message) 'Red'
}
Write-Host ''
