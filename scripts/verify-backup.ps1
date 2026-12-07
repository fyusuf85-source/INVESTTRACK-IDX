param(
  [string]$BackupFile = "",
  [switch]$KeepScratch,
  [switch]$SkipJobRecord
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$runStart = Get-Date
$startedAt = $runStart.ToUniversalTime().ToString("o")
$logsDir = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logsDir -Force | Out-Null

$mysqlHome = Get-ChildItem "C:\Program Files\MySQL" -Directory -ErrorAction SilentlyContinue |
  Where-Object { Test-Path (Join-Path $_.FullName "bin\mysqld.exe") } |
  Sort-Object Name -Descending |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $mysqlHome) { throw "Instalasi MySQL tidak ditemukan di C:\Program Files\MySQL." }
$mysqlBin = Join-Path $mysqlHome "bin"
$mysqld = Join-Path $mysqlBin "mysqld.exe"
$mysql = Join-Path $mysqlBin "mysql.exe"
$mysqladmin = Join-Path $mysqlBin "mysqladmin.exe"

. (Join-Path $PSScriptRoot "lib\job-run.ps1")

function Test-PortAvailable([int]$candidate) {
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidate)
    $listener.Start()
    $listener.Stop()
    return $true
  } catch {
    return $false
  }
}

function Wait-DatabaseReady([int]$candidate, [int]$attempts = 60) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    for ($i = 0; $i -lt $attempts; $i++) {
      Start-Sleep -Seconds 1
      & $mysql -h 127.0.0.1 -P $candidate -u root --connect-timeout=2 -e "SELECT 1" 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { return $true }
    }
    return $false
  } finally {
    $ErrorActionPreference = $previous
  }
}

function Remove-DataDirectory([string]$path, [int]$attempts = 10) {
  for ($i = 0; $i -lt $attempts; $i++) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    try {
      Remove-Item -Recurse -Force -LiteralPath $path -ErrorAction Stop
      return
    } catch {
      Start-Sleep -Seconds 1
    }
  }
  Write-Warning "Direktori sementara belum dapat dihapus: $path"
}

function Invoke-TempScalar([string]$Sql) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $value = (& $mysql -h 127.0.0.1 -P $port -u root --database=$scratchDatabase "-N" "-B" "--connect-timeout=8" "-e" $Sql 2>$null | Out-String).Trim()
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) { throw "Query validasi gagal (exit $code): $Sql" }
  return $value
}

$exitCode = 0
$failure = ""
$serverProcess = $null
$dataRoot = $null
$startedServer = $false
$port = 3308
$scratchDatabase = "investtrack_restore_check"
$summary = @{}

try {
  if (-not $BackupFile) {
    $candidates = Get-ChildItem -LiteralPath (Join-Path $root "backups") -Filter "investtrack-*.sql" -ErrorAction SilentlyContinue
    if (-not $candidates) { throw "Tidak ada file backup di folder backups." }
    $BackupFile = ($candidates | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
  }
  if (-not (Test-Path -LiteralPath $BackupFile)) { throw "File backup tidak ditemukan: $BackupFile" }

  $file = Get-Item -LiteralPath $BackupFile
  $summary.backupFile = $file.Name
  $summary.backupSizeBytes = $file.Length
  Write-Output "Menguji backup: $($file.FullName) ($([Math]::Round($file.Length / 1MB, 2)) MB)"

  $hashPath = "$($file.FullName).sha256"
  if (-not (Test-Path -LiteralPath $hashPath)) {
    throw "Checksum .sha256 tidak ditemukan untuk backup ini; uji restore dibatalkan."
  }
  $expected = (Get-Content -LiteralPath $hashPath -TotalCount 1).Split(" ")[0].ToLowerInvariant()
  $actual = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($expected -ne $actual) { throw "Checksum backup tidak cocok. File mungkin rusak atau berubah." }
  Write-Output "Checksum SHA256 cocok."

  while (-not (Test-PortAvailable $port)) {
    $port++
    if ($port -gt 3360) { throw "Tidak ada port kosong untuk MySQL sementara." }
  }

  $dataRoot = Join-Path $env:TEMP "investtrack-restore-drill-$PID"
  if (Test-Path -LiteralPath $dataRoot) { Remove-Item -Recurse -Force -LiteralPath $dataRoot }
  New-Item -ItemType Directory -Path $dataRoot | Out-Null
  $initLog = Join-Path $dataRoot "init.log"

  Write-Output "Menyiapkan instans MySQL sementara pada port $port..."
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & $mysqld --initialize-insecure "--basedir=$mysqlHome" "--datadir=$dataRoot\data" --console *> $initLog
  $ErrorActionPreference = $previous
  if (-not (Test-Path -LiteralPath (Join-Path $dataRoot "data\mysql"))) {
    Get-Content -LiteralPath $initLog -Tail 20 -ErrorAction SilentlyContinue
    throw "Inisialisasi MySQL sementara gagal. Log: $initLog"
  }

  $serverArgs = @(
    "--basedir=`"$mysqlHome`"",
    "--datadir=`"$dataRoot\data`"",
    "--port=$port",
    "--bind-address=127.0.0.1",
    "--mysqlx=OFF",
    "--skip-log-bin",
    "--pid-file=`"$dataRoot\mysqld.pid`"",
    "--log-error=`"$dataRoot\error.log`""
  )
  $serverProcess = Start-Process -FilePath $mysqld -ArgumentList $serverArgs -PassThru -WindowStyle Hidden
  $startedServer = $true

  if (-not (Wait-DatabaseReady $port)) {
    Get-Content -LiteralPath (Join-Path $dataRoot "error.log") -Tail 30 -ErrorAction SilentlyContinue
    throw "MySQL sementara tidak siap pada port $port."
  }
  Write-Output "MySQL sementara siap."

  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & $mysql -h 127.0.0.1 -P $port -u root -e "CREATE DATABASE $scratchDatabase CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci" 2>$null
  $createCode = $LASTEXITCODE
  $ErrorActionPreference = $previous
  if ($createCode -ne 0) { throw "Database percobaan tidak dapat dibuat (exit $createCode)." }

  Write-Output "Memulihkan dump ke MySQL sementara..."
  $restoreArguments = "-h 127.0.0.1 -P $port -u root --default-character-set=utf8mb4 --database=$scratchDatabase"
  $commandLine = "`"$mysql`" $restoreArguments < `"$($file.FullName)`""
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $env:ComSpec /c $commandLine
    $restoreCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($restoreCode -ne 0) { throw "Restore dump gagal dengan exit code $restoreCode." }

  $migrations = [long](Invoke-TempScalar "SELECT COUNT(*) FROM schema_migrations")
  if ($migrations -lt 1) { throw "Tabel schema_migrations kosong pada hasil restore." }
  $summary.migrations = $migrations

  $requiredTables = @(
    "app_users",
    "stocks",
    "securities",
    "security_accounts",
    "stock_positions",
    "stock_trades",
    "cash_flow_events",
    "portfolio_snapshots",
    "stock_price_points",
    "audit_events",
    "schema_migrations"
  )
  $tableList = ($requiredTables | ForEach-Object { "'$_'" }) -join ","
  $presentTables = [long](Invoke-TempScalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$scratchDatabase' AND table_name IN ($tableList)")
  if ($presentTables -ne $requiredTables.Count) {
    throw "Hanya $presentTables dari $($requiredTables.Count) tabel inti yang ada pada hasil restore."
  }
  $summary.tables = $presentTables

  $users = [long](Invoke-TempScalar "SELECT COUNT(*) FROM app_users")
  if ($users -lt 1) { throw "Backup tidak berisi akun pemilik (app_users kosong)." }
  $summary.users = $users

  $counts = @{}
  foreach ($table in @("stocks", "securities", "security_accounts", "stock_positions", "stock_trades", "cash_flow_events", "portfolio_snapshots", "stock_price_points", "audit_events")) {
    $counts[$table] = [long](Invoke-TempScalar "SELECT COUNT(*) FROM $table")
  }
  $summary.stocks = $counts.stocks
  $summary.trades = $counts.stock_trades
  $summary.positions = $counts.stock_positions
  $summary.snapshots = $counts.portfolio_snapshots

  $integrityChecks = @(
    @{ Label = "transaksi tanpa pemilik"; Sql = "SELECT COUNT(*) FROM stock_trades t LEFT JOIN app_users u ON u.id=t.user_id WHERE u.id IS NULL" },
    @{ Label = "posisi tanpa saham"; Sql = "SELECT COUNT(*) FROM stock_positions p LEFT JOIN stocks s ON s.id=p.stock_id AND s.user_id=p.user_id WHERE s.id IS NULL" },
    @{ Label = "arus kas tanpa akun"; Sql = "SELECT COUNT(*) FROM cash_flow_events c LEFT JOIN security_accounts a ON a.id=c.account_id AND a.user_id=c.user_id WHERE a.id IS NULL" },
    @{ Label = "snapshot tidak seimbang"; Sql = "SELECT COUNT(*) FROM portfolio_snapshots WHERE total_value <> cash_value + stock_market_value" },
    @{ Label = "kuantitas posisi negatif"; Sql = "SELECT COUNT(*) FROM stock_positions WHERE quantity_shares < 0" }
  )
  $failedChecks = 0
  foreach ($check in $integrityChecks) {
    $value = [long](Invoke-TempScalar $check.Sql)
    if ($value -ne 0) {
      $failedChecks++
      Write-Warning "Pemeriksaan '$($check.Label)' menemukan $value baris bermasalah."
    }
  }
  if ($failedChecks -gt 0) { throw "$failedChecks pemeriksaan integritas gagal pada hasil restore." }
  $summary.integrityChecks = $integrityChecks.Count

  $summary.durationMs = [int]((Get-Date) - $runStart).TotalMilliseconds
  Write-Output "Uji restore berhasil: $($summary.trades) transaksi, $($summary.positions) posisi, $($summary.snapshots) snapshot, $($summary.migrations) migrasi."
  if (-not $SkipJobRecord) {
    Write-JobRun -RepositoryRoot $root -Job "restore_drill" -Status "success" -StartedAt $startedAt -ExitCode 0 -Summary $summary
  }
} catch {
  $exitCode = 1
  $failure = $_.Exception.Message
  $summary.durationMs = [int]((Get-Date) - $runStart).TotalMilliseconds
  if (-not $SkipJobRecord) {
    Write-JobRun -RepositoryRoot $root -Job "restore_drill" -Status "failed" -StartedAt $startedAt -ExitCode 1 -Message $failure -Summary $summary
  }
  Write-Output "Uji restore backup gagal: $failure"
} finally {
  if ($startedServer) {
    Write-Output "Mematikan MySQL sementara..."
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & $mysqladmin -h 127.0.0.1 -P $port -u root shutdown 2>$null | Out-Null
    $ErrorActionPreference = $previous
    if ($serverProcess) {
      try { Wait-Process -Id $serverProcess.Id -Timeout 15 -ErrorAction Stop } catch { }
      if (-not $serverProcess.HasExited) {
        Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
      }
    }
    if (-not $KeepScratch) {
      Remove-DataDirectory $dataRoot
    } else {
      Write-Output "Direktori percobaan dipertahankan: $dataRoot"
    }
  }
}

exit $exitCode
