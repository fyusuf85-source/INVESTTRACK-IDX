param(
  [string]$TaskName = "InvestTrackIDXDailyBackup",
  [string]$Time = "23:30",
  [int]$Keep = 14
)

$ErrorActionPreference = "Stop"
$scriptPath = Join-Path $PSScriptRoot "auto-backup.ps1"
$psPath = (Get-Command powershell).Source

$action = New-ScheduledTaskAction -Execute $psPath -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$scriptPath`" -Keep $Keep"
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description "Backup harian database InvestTrack IDX ke folder backups lokal." | Out-Null

Write-Output "Scheduled task '$TaskName' berhasil didaftarkan setiap hari pukul $Time (retensi $Keep hari)."
