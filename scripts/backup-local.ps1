param(
  [int]$Keep = 14,
  [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root "web\.env.local"
$mysqlBin = "C:\Program Files\MySQL\MySQL Server 8.4\bin"
$mysqldump = Join-Path $mysqlBin "mysqldump.exe"
if (-not (Test-Path -LiteralPath $mysqldump)) {
  throw "mysqldump tidak ditemukan: $mysqldump"
}
if (-not (Test-Path -LiteralPath $envPath)) {
  throw "File konfigurasi tidak ditemukan: $envPath"
}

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

if (-not $OutputDir) { $OutputDir = Join-Path $root "backups" }
New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$sqlPath = Join-Path $OutputDir "investtrack-$stamp.sql"
$credentialFile = Join-Path $env:TEMP ("investtrack-backup-{0}.cnf" -f [guid]::NewGuid().ToString("N"))
$escapedPassword = $dbPassword.Replace("\", "\\").Replace('"', '\"')
$cnf = @"
[client]
user=$dbUser
password="$escapedPassword"
host=$dbHost
port=$dbPort
protocol=tcp
"@

try {
  Set-Content -LiteralPath $credentialFile -Value $cnf -Encoding ascii
  & $mysqldump "--defaults-extra-file=$credentialFile" "--single-transaction" "--quick" "--routines" "--triggers" "--events" "--no-tablespaces" "--set-gtid-purged=OFF" "--default-character-set=utf8mb4" "--result-file=$sqlPath" $dbName
  if ($LASTEXITCODE -ne 0) { throw "mysqldump gagal dengan kode $LASTEXITCODE" }
  if (-not (Test-Path -LiteralPath $sqlPath)) { throw "File backup tidak terbentuk." }
  $file = Get-Item -LiteralPath $sqlPath
  if ($file.Length -lt 4096) { throw "File backup terlalu kecil ($($file.Length) byte); proses dihentikan." }

  $hash = (Get-FileHash -LiteralPath $sqlPath -Algorithm SHA256).Hash.ToLowerInvariant()
  $hashPath = "$sqlPath.sha256"
  Set-Content -LiteralPath $hashPath -Value "$hash  $($file.Name)" -Encoding ascii

  $cutoff = (Get-Date).AddDays(-[Math]::Max($Keep, 1))
  Get-ChildItem -LiteralPath $OutputDir -Filter "investtrack-*.sql" |
    Where-Object { $_.LastWriteTime -lt $cutoff } |
    ForEach-Object {
      Remove-Item -LiteralPath $_.FullName -Force
      $oldHash = "$($_.FullName).sha256"
      if (Test-Path -LiteralPath $oldHash) { Remove-Item -LiteralPath $oldHash -Force }
    }

  $sizeMb = [Math]::Round($file.Length / 1MB, 2)
  Write-Output "Backup selesai: $($file.FullName) ($sizeMb MB)"
  Write-Output "SHA256: $hash"
  Write-Output "Retensi: $Keep hari"
} finally {
  if (Test-Path -LiteralPath $credentialFile) { Remove-Item -LiteralPath $credentialFile -Force }
}
