param(
  [switch]$DryRun,
  [switch]$Strict
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $root "web"
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logPath = Join-Path $logDir ("price-sync-{0}.log" -f (Get-Date -Format "yyyyMMdd-HHmmss"))

$code = 0
Push-Location $webDir
try {
  Write-Output "Menjalankan sinkronisasi harga pasar dari Yahoo Finance..."
  $arguments = @("tsx", "scripts/sync-market-prices.mts")
  if ($DryRun) { $arguments += "--dry-run" }
  if ($Strict) { $arguments += "--strict" }

  & npx @arguments 2>&1 | Tee-Object -FilePath $logPath
  $code = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }
  if ($code -eq 0 -and -not $DryRun) {
    Write-Output "Membuat snapshot portofolio harian..."
    & npx tsx scripts/create-snapshot.mts 2>&1 | Tee-Object -FilePath $logPath -Append
    $snapshotCode = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }
    if ($snapshotCode -ne 0) {
      $code = $snapshotCode
      Write-Error "Snapshot portofolio gagal dengan exit code $snapshotCode. Log: $logPath"
    }
  }
  if ($code -eq 0) {
    Write-Output "Sinkronisasi harga pasar selesai. Log: $logPath"
  } else {
    Write-Error "Sinkronisasi harga pasar gagal dengan exit code $code. Log: $logPath"
  }
} catch {
  $code = 1
  ($_ | Out-String) | Tee-Object -FilePath $logPath -Append
  Write-Error "Sinkronisasi harga pasar gagal: $($_.Exception.Message). Log: $logPath"
} finally {
  Pop-Location
}

Get-ChildItem -LiteralPath $logDir -Filter "price-sync-*.log" -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
  Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
