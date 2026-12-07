param(
  [switch]$Apply,
  [switch]$SkipJobRecord
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$runStart = Get-Date
$startedAt = $runStart.ToUniversalTime().ToString("o")

. (Join-Path $PSScriptRoot "lib\job-run.ps1")

$exitCode = 0
$script:findings = @()
$summary = @{}

function Add-Finding([string]$Check, [string]$Message, [int]$Count) {
  $script:findings += @{
    check      = $Check
    message    = $Message
    count      = $Count
    severity   = if ($Count -gt 0) { "error" } else { "ok" }
  }
}

try {
  $envPath = Join-Path $root "web\.env.local"
  if (-not (Test-Path -LiteralPath $envPath)) { throw "File konfigurasi tidak ditemukan: $envPath" }

  $urlLine = Get-Content -LiteralPath $envPath | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
  if (-not $urlLine) { throw "DATABASE_URL tidak ditemukan di $envPath" }

  $databaseUrl = [uri]($urlLine.Substring("DATABASE_URL=".Length))
  $userInfo = $databaseUrl.UserInfo.Split(":", 2)
  if ($userInfo.Count -ne 2) { throw "DATABASE_URL tidak memuat kredensial yang valid." }

  $dbUser = [uri]::UnescapeDataString($userInfo[0])
  $dbPassword = [uri]::UnescapeDataString($userInfo[1])
  $dbHost = $databaseUrl.Host
  $dbPort = if ($databaseUrl.Port -gt 0) { $databaseUrl.Port } else { 3306 }
  $dbName = $databaseUrl.AbsolutePath.TrimStart("/")
  if (-not $dbName) { throw "DATABASE_URL tidak memuat nama database." }

  $mysqlBin = "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"
  if (-not (Test-Path -LiteralPath $mysqlBin)) { throw "mysql client tidak ditemukan: $mysqlBin" }

  $credentialFile = Join-Path $env:TEMP ("investtrack-integrity-{0}.cnf" -f [guid]::NewGuid().ToString("N"))
  $escapedPassword = $dbPassword.Replace("\\", "\\").Replace('"', '\"')
  @"
[client]
user=$dbUser
password="$escapedPassword"
host=$dbHost
port=$dbPort
protocol=tcp
"@ | Set-Content -LiteralPath $credentialFile -Encoding ascii

  function Run-Scalar([string]$Sql) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $value = (& $mysqlBin "--defaults-extra-file=$credentialFile" "--database=$dbName" "-N" "-B" "--connect-timeout=8" "-e" $Sql 2>$null | Out-String).Trim()
      $code = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { throw "Query gagal (exit $code): $Sql" }
    return $value
  }

  function Run-Fix([string]$Sql) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      & $mysqlBin "--defaults-extra-file=$credentialFile" "--database=$dbName" "--connect-timeout=8" "-e" $Sql 2>$null | Out-Null
      $code = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { throw "Perbaikan gagal (exit $code): $Sql" }
  }

  Write-Output "=== Pemeriksaan integritas data InvestTrack IDX ==="
  Write-Output "Waktu: $runStart"
  Write-Output "Database: $dbName"

  # 1. Transaksi tanpa pemilik
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_trades t LEFT JOIN app_users u ON u.id=t.user_id WHERE u.id IS NULL")
  Add-Finding "Transaksi tanpa pemilik" "Terdapat transaksi yang tidak terikat pada pemilik data." $count

  # 2. Posisi tanpa saham
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_positions p LEFT JOIN stocks s ON s.id=p.stock_id AND s.user_id=p.user_id WHERE s.id IS NULL")
  Add-Finding "Posisi tanpa saham" "Terdapat posisi referensi saham yang tidak valid." $count

  # 3. Kuantitas posisi negatif
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_positions WHERE quantity_shares < 0")
  Add-Finding "Kuantitas posisi negatif" "Terdapat posisi dengan jumlah saham negatif." $count

  # 4. Arus kas tanpa akun
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM cash_flow_events c LEFT JOIN security_accounts a ON a.id=c.account_id AND a.user_id=c.user_id WHERE a.id IS NULL")
  Add-Finding "Arus kas tanpa akun" "Terdapat arus kas yang tidak terikat pada akun sekuritas." $count

  # 5. Snapshot tidak seimbang
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM portfolio_snapshots WHERE total_value <> cash_value + stock_market_value")
  Add-Finding "Snapshot tidak seimbang" "Terdapat snapshot dengan total yang tidak sama dengan kas + nilai saham." $count

  # 6. Transaksi dengan kuantitas nol atau negatif
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_trades WHERE quantity_shares <= 0")
  Add-Finding "Transaksi kuantitas nol/negatif" "Terdapat transaksi dengan kuantitas saham nol atau negatif." $count

  # 7. Transaksi terjual melebihi posisi pada waktu terjadinya
  # Pemeriksaan ringkas: total penjualan per saham vs total pembelian sebelumnya
  $count = [long](Run-Scalar @"
SELECT COUNT(*)
FROM stock_trades s
WHERE s.side = 'sell'
  AND s.quantity_shares > (
    SELECT COALESCE(SUM(
      CASE WHEN b.side = 'buy' THEN b.quantity_shares ELSE -b.quantity_shares END
    ), 0)
    FROM stock_trades b
    WHERE b.stock_id = s.stock_id
      AND b.user_id = s.user_id
      AND b.account_id = s.account_id
      AND (b.occurred_at < s.occurred_at OR (b.occurred_at = s.occurred_at AND b.id < s.id))
  )
"@)
  Add-Finding "Jual melebihi pembelian kumulatif" "Terdapat transaksi jual yang melebihi total pembelian bersih pada waktu terjadinya." $count

  # 8. Sumber harga palsu (provider legacy)
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_price_points WHERE source_type = 'provider' AND source_label = 'Yahoo Finance sync script'")
  Add-Finding "Harga palsu legacy" "Terdapat harga palsu yang ditulis oleh script sync lama." $count

  # 9. Harga tanpa observasi (observed_at null)
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM stock_price_points WHERE observed_at IS NULL")
  Add-Finding "Harga tanpa waktu observasi" "Terdapat titik harga tanpa waktu observasi." $count

  # 10. Session expired yang belum dicabut (lebih dari 7 hari)
  $count = [long](Run-Scalar "SELECT COUNT(*) FROM auth_sessions WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 7 DAY) AND revoked_at IS NULL")
  Add-Finding "Sesi kadaluarsa belum dicabut" "Terdapat sesi yang kadaluarsa lebih dari 7 hari dan belum dicabut." $count

  # 11. Migration tidak lengkap (tabel inti hilang)
  $requiredTables = @(
    "app_users", "stocks", "securities", "security_accounts", "stock_positions",
    "stock_trades", "cash_flow_events", "portfolio_snapshots", "stock_price_points",
    "audit_events", "schema_migrations"
  )
  $tableList = ($requiredTables | ForEach-Object { "'$_'" }) -join ","
  $presentTables = [long](Run-Scalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$dbName' AND table_name IN ($tableList)")
  if ($presentTables -ne $requiredTables.Count) {
    Add-Finding "Tabel inti hilang" "Hanya $presentTables dari $($requiredTables.Count) tabel inti yang ada." $requiredTables.Count - $presentTables
  }

  $summary.checks = $findings.Count
  $summary.errors = ($findings | Where-Object { $_.severity -eq "error" }).Count
  $summary.durationMs = [int]((Get-Date) - $runStart).TotalMilliseconds

  Write-Output ""
  Write-Output "=== Hasil Pemeriksaan ==="
  foreach ($f in $findings) {
    $status = if ($f.severity -eq "error") { "ERROR" } else { "OK" }
    Write-Output ("[{0}] {1} ({2})" -f $status, $f.check, $f.message)
  }
  Write-Output ""
  Write-Output ("Total pemeriksaan: {0}, kesalahan: {1}, durasi: {2} ms" -f $summary.checks, $summary.errors, $summary.durationMs)

  if (-not $SkipJobRecord) {
    $jobStatus = if ($summary.errors -gt 0) { "failed" } else { "success" }
    Write-JobRun -RepositoryRoot $root -Job "integrity_check" -Status $jobStatus -StartedAt $startedAt -ExitCode $exitCode -Summary $summary
  }

  if ($summary.errors -gt 0) {
    $exitCode = 1
    Write-Warning "Integritas data ditemukan $($summary.errors) masalah."
  }
} catch {
  $exitCode = 1
  $summary.durationMs = [int]((Get-Date) - $runStart).TotalMilliseconds
  if (-not $SkipJobRecord) {
    Write-JobRun -RepositoryRoot $root -Job "integrity_check" -Status "failed" -StartedAt $startedAt -ExitCode 1 -Message $_.Exception.Message -Summary $summary
  }
  Write-Error "Pemeriksaan integritas gagal: $($_.Exception.Message)"
} finally {
  Remove-Item -LiteralPath $credentialFile -Force -ErrorAction SilentlyContinue
}

exit $exitCode
