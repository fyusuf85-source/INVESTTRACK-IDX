$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
if (-not (Test-Path -LiteralPath $mysql)) {
  throw "MySQL CLI tidak ditemukan: $mysql"
}

$secureRootPassword = Read-Host 'Masukkan kata sandi root MySQL (input tersembunyi)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureRootPassword)
$rootPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
$credentialFile = Join-Path $env:TEMP ("investtrack-mysql-{0}.cnf" -f [guid]::NewGuid().ToString('N'))
$localDir = Join-Path $root '.local'
$appEnvPath = Join-Path $root 'web\.env.local'
$tempOptionPassword = $rootPassword.Replace('\', '\\').Replace('"', '\"')
@"
[client]
user=root
password="$tempOptionPassword"
host=127.0.0.1
port=3306
protocol=tcp
"@ | Set-Content -LiteralPath $credentialFile -Encoding ascii

function Invoke-MySql([string[]] $Arguments) {
  & $mysql "--defaults-extra-file=$credentialFile" @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Perintah MySQL gagal dengan kode $LASTEXITCODE." }
}

function New-SecretHex([int] $Bytes) {
  $buffer = [byte[]]::new($Bytes)
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($buffer) } finally { $generator.Dispose() }
  return [BitConverter]::ToString($buffer).Replace('-', '').ToLowerInvariant()
}

try {
  $version = (& $mysql "--defaults-extra-file=$credentialFile" --batch --skip-column-names --execute='SELECT VERSION()')
  if ($LASTEXITCODE -ne 0) { throw 'Tidak dapat masuk ke MySQL. Periksa kata sandi root.' }
  Write-Host "Terhubung ke MySQL $version"

  $appPassword = New-SecretHex 32
  $setupToken = New-SecretHex 32
  $dbUrl = "mysql://investtrack:$appPassword@127.0.0.1:3306/investtrack_idx"
  @(
    'DATABASE_URL=' + $dbUrl
    'SETUP_TOKEN=' + $setupToken
    'APP_ORIGIN=http://localhost:3000'
  ) | Set-Content -LiteralPath $appEnvPath -Encoding ascii

  Invoke-MySql @('--execute=CREATE DATABASE IF NOT EXISTS investtrack_idx CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci')
  Invoke-MySql @("--execute=CREATE USER IF NOT EXISTS 'investtrack'@'127.0.0.1' IDENTIFIED BY '$appPassword'")
  Invoke-MySql @("--execute=ALTER USER 'investtrack'@'127.0.0.1' IDENTIFIED BY '$appPassword'")
  Invoke-MySql @("--execute=GRANT ALL PRIVILEGES ON investtrack_idx.* TO 'investtrack'@'127.0.0.1'")

  Invoke-MySql @('--database=investtrack_idx', "--execute=CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(64) NOT NULL PRIMARY KEY, applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4")
  $migrationFiles = Get-ChildItem (Join-Path $root 'database\migrations') -Filter '*.sql' | Sort-Object Name
  foreach ($migration in $migrationFiles) {
    $versionName = [IO.Path]::GetFileNameWithoutExtension($migration.Name)
    $alreadyApplied = (& $mysql "--defaults-extra-file=$credentialFile" --database=investtrack_idx --batch --skip-column-names --execute="SELECT COUNT(*) FROM schema_migrations WHERE version='$versionName'")
    if ($LASTEXITCODE -ne 0) { throw "Gagal membaca status migrasi $versionName." }
    if ([int]$alreadyApplied -gt 0) {
      Write-Host "Migrasi $versionName sudah diterapkan."
      continue
    }
    Write-Host "Menerapkan $versionName ..."
    $sql = Get-Content -LiteralPath $migration.FullName -Raw
    $sql = [regex]::Replace($sql, '(?m)^\s*--.*(?:\r?\n|$)', '')
    foreach ($statement in ($sql -split ';')) {
      $statement = $statement.Trim()
      if ($statement.Length -gt 0) { Invoke-MySql @('--database=investtrack_idx', "--execute=$statement") }
    }
    Invoke-MySql @('--database=investtrack_idx', "--execute=INSERT INTO schema_migrations (version) VALUES ('$versionName')")
  }

  New-Item -ItemType Directory -Path $localDir -Force | Out-Null
  $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
  $existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
  if (-not $existing) {
    $stdout = Join-Path $localDir 'web-dev.log'
    $stderr = Join-Path $localDir 'web-dev-error.log'
    $server = Start-Process -FilePath $npm -ArgumentList @('run', 'dev', '--', '--hostname', '127.0.0.1') -WorkingDirectory (Join-Path $root 'web') -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    Set-Content -LiteralPath (Join-Path $localDir 'web-dev.pid') -Value $server.Id -Encoding ascii
  }

  $ready = $false
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    try {
      $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
      if ($health.database -eq 'connected') { $ready = $true; break }
    } catch { Start-Sleep -Seconds 2 }
  }
  if (-not $ready) { throw "Aplikasi belum merespons. Periksa log di $localDir" }
  Start-Process 'http://localhost:3000'
  Write-Host 'InvestTrack IDX berjalan di http://localhost:3000'
  Write-Host 'Token setup pemilik tersimpan pada web\.env.local; gunakan token itu saat pendaftaran pertama.'
} finally {
  if (Test-Path -LiteralPath $credentialFile) { Remove-Item -LiteralPath $credentialFile -Force }
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $rootPassword = $null
  $tempOptionPassword = $null
}
