param(
  [int]$DaysStale = 2
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $root "web"

Write-Output "Menjalankan sinkronisasi harga pasar otomatis..."
Set-Location $webDir
npx tsx scripts/sync-market-prices.mts
if ($LASTEXITCODE -eq 0) {
  Write-Output "Sinkronisasi harga pasar berhasil."
} else {
  Write-Error "Sinkronisasi harga pasar gagal dengan exit code $LASTEXITCODE."
  exit $LASTEXITCODE
}
