param(
  [string]$TestDatabaseUrl = $env:TEST_DATABASE_URL,
  [int]$PreferredPort = 3307
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$web = Join-Path $root "web"
$startedServer = $false
$serverProcess = $null
$dataRoot = $null
$mysqlBin = $null
$port = $PreferredPort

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

function Wait-DatabaseReady([string]$bin, [int]$candidate, [int]$attempts = 60) {
  $previousErrorAction = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    for ($i = 0; $i -lt $attempts; $i++) {
      Start-Sleep -Seconds 1
      & (Join-Path $bin "mysql.exe") -h 127.0.0.1 -P $candidate -u root --connect-timeout=2 -e "SELECT 1" 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { return $true }
    }
    return $false
  } finally {
    $ErrorActionPreference = $previousErrorAction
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

$exitCode = 1
try {
  if (-not $TestDatabaseUrl) {
    $mysqlHome = Get-ChildItem "C:\Program Files\MySQL" -Directory -ErrorAction SilentlyContinue |
      Where-Object { Test-Path (Join-Path $_.FullName "bin\mysqld.exe") } |
      Sort-Object Name -Descending |
      Select-Object -First 1 -ExpandProperty FullName
    if (-not $mysqlHome) {
      throw "TEST_DATABASE_URL tidak diset dan instalasi MySQL tidak ditemukan. Set TEST_DATABASE_URL ke database test yang dapat direset."
    }

    $mysqlBin = Join-Path $mysqlHome "bin"
    while (-not (Test-PortAvailable $port)) {
      $port++
      if ($port -gt ($PreferredPort + 50)) { throw "Tidak ada port kosong untuk MySQL test." }
    }

    $dataRoot = Join-Path $env:TEMP "investtrack-integration-mysql-$PID"
    if (Test-Path -LiteralPath $dataRoot) { Remove-Item -Recurse -Force -LiteralPath $dataRoot }
    New-Item -ItemType Directory -Path $dataRoot | Out-Null
    $initLog = Join-Path $dataRoot "init.log"

    Write-Output "Menyiapkan MySQL sementara pada port $port..."
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & (Join-Path $mysqlBin "mysqld.exe") --initialize-insecure "--basedir=$mysqlHome" "--datadir=$dataRoot\data" --console *> $initLog
    $ErrorActionPreference = $previousErrorAction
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
    $serverProcess = Start-Process -FilePath (Join-Path $mysqlBin "mysqld.exe") -ArgumentList $serverArgs -PassThru -WindowStyle Hidden
    $startedServer = $true

    if (-not (Wait-DatabaseReady $mysqlBin $port)) {
      Get-Content -LiteralPath (Join-Path $dataRoot "error.log") -Tail 30 -ErrorAction SilentlyContinue
      throw "MySQL sementara tidak siap pada port $port."
    }

    $TestDatabaseUrl = "mysql://root@127.0.0.1:$port/investtrack_idx_test"
    Write-Output "MySQL sementara siap: $TestDatabaseUrl"
  } else {
    Write-Output "Memakai TEST_DATABASE_URL dari environment."
  }

  $env:TEST_DATABASE_URL = $TestDatabaseUrl
  Push-Location $web
  try {
    & npm run test:integration
    $exitCode = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }
  } finally {
    Pop-Location
  }
} finally {
  if ($startedServer) {
    Write-Output "Mematikan MySQL sementara..."
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & (Join-Path $mysqlBin "mysqladmin.exe") -h 127.0.0.1 -P $port -u root shutdown 2>$null | Out-Null
    $ErrorActionPreference = $previousErrorAction
    if ($serverProcess) {
      try { Wait-Process -Id $serverProcess.Id -Timeout 15 -ErrorAction Stop } catch { }
      if (-not $serverProcess.HasExited) {
        Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
      }
    }
    Remove-DataDirectory $dataRoot
  }
}

exit $exitCode
