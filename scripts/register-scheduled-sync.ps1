param(
  [string]$TaskName = "InvestTrackIDXAutoSync",
  [string]$Time = "07:00"
)

$ErrorActionPreference = "Stop"
$scriptPath = Join-Path $PSScriptRoot "auto-sync-prices.ps1"
$psPath = (Get-Command powershell).Source

$action = New-ScheduledTaskAction -Execute $psPath -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Output "Scheduled task '$TaskName' successfully registered to run daily at $Time."
