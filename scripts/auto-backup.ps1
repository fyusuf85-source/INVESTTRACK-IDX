param(
  [int]$Keep = 14
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logPath = Join-Path $logDir ("backup-{0}.log" -f (Get-Date -Format "yyyyMMdd-HHmmss"))

$code = 0
try {
  Write-Output "Menjalankan backup database lokal (retensi $Keep hari)..."
  & (Join-Path $PSScriptRoot "backup-local.ps1") -Keep $Keep 2>&1 | Tee-Object -FilePath $logPath
  Write-Output "Backup selesai. Log: $logPath"
} catch {
  $code = 1
  ($_ | Out-String) | Tee-Object -FilePath $logPath -Append
  Write-Error "Backup database gagal: $($_.Exception.Message). Log: $logPath"
}

Get-ChildItem -LiteralPath $logDir -Filter "backup-*.log" -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
  Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
