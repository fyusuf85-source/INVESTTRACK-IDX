param(
  [string]$Time = "08:00"
)

$ErrorActionPreference = "Stop"
$scriptPath = Join-Path $PSScriptRoot "integrity-check.ps1"
$psPath = (Get-Command powershell).Source

$action = New-ScheduledTaskAction -Execute $psPath -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName "InvestTrackIDXIntegrityCheck" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Output "Scheduled task 'InvestTrackIDXIntegrityCheck' registered to run daily at $Time."
