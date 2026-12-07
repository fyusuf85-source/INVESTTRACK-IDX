param(
  [int]$Keep = 14
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logPath = Join-Path $logDir ("backup-{0}.log" -f (Get-Date -Format "yyyyMMdd-HHmmss"))
$runStart = Get-Date
$startedAt = $runStart.ToUniversalTime().ToString("o")

. (Join-Path $PSScriptRoot "lib\job-run.ps1")

$code = 0
try {
  Write-Output "Menjalankan backup database lokal (retensi $Keep hari)..."

  # mysqldump can write warnings to stderr; treat those as output instead of
  # terminating the wrapper while still relying on backup-local.ps1 to throw.
  $previousErrorAction = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & (Join-Path $PSScriptRoot "backup-local.ps1") -Keep $Keep 2>&1 | Tee-Object -FilePath $logPath
  $ErrorActionPreference = $previousErrorAction

  $localCode = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }
  if ($localCode -ne 0) { throw "backup-local.ps1 gagal dengan exit code $localCode." }

  $latest = Get-ChildItem -LiteralPath (Join-Path $root "backups") -Filter "investtrack-*.sql" -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -ge $runStart.AddMinutes(-1) } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  $summary = @{ retentionDays = $Keep }
  if ($latest) {
    $summary.file = $latest.Name
    $summary.sizeBytes = $latest.Length
  }

  Write-JobRun -RepositoryRoot $root -Job "backup" -Status "success" -StartedAt $startedAt -ExitCode 0 -Summary $summary
  Write-Output "Backup selesai. Log: $logPath"
} catch {
  $code = 1
  $message = $_.Exception.Message
  ($_ | Out-String) | Tee-Object -FilePath $logPath -Append
  Write-JobRun -RepositoryRoot $root -Job "backup" -Status "failed" -StartedAt $startedAt -ExitCode 1 -Message $message -Summary @{ retentionDays = $Keep }
  Write-Error "Backup database gagal: $message. Log: $logPath"
} finally {
  $ErrorActionPreference = "Stop"
}

Get-ChildItem -LiteralPath $logDir -Filter "backup-*.log" -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
  Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
