param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile,
  [switch]$Force,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root "web\.env.local"
$mysql = "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"
if (-not (Test-Path -LiteralPath $mysql)) { throw "mysql client tidak ditemukan: $mysql" }
if (-not (Test-Path -LiteralPath $envPath)) { throw "File konfigurasi tidak ditemukan: $envPath" }
if (-not (Test-Path -LiteralPath $BackupFile)) { throw "File backup tidak ditemukan: $BackupFile" }

$file = Get-Item -LiteralPath $BackupFile
$hashPath = "$($file.FullName).sha256"
if (Test-Path -LiteralPath $hashPath) {
  $expected = (Get-Content -LiteralPath $hashPath -TotalCount 1).Split(" ")[0].ToLowerInvariant()
  $actual = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($expected -ne $actual) { throw "Checksum backup tidak cocok. File mungkin rusak atau berubah." }
  Write-Output "Checksum SHA256 cocok."
} else {
  Write-Warning "File .sha256 tidak ditemukan; checksum tidak diverifikasi."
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

Write-Output "Target restore: $dbHost`:$dbPort/$dbName"
Write-Output "File backup: $($file.FullName) ($([Math]::Round($file.Length / 1MB, 2)) MB)"
if ($DryRun) {
  Write-Output "Dry run selesai. Tidak ada data yang diubah."
  exit 0
}

if (-not $Force) {
  $answer = Read-Host "Restore akan MENGGANTI data pada database $dbName. Ketik RESTORE untuk melanjutkan"
  if ($answer -ne "RESTORE") { throw "Restore dibatalkan." }
}

$credentialFile = Join-Path $env:TEMP ("investtrack-restore-{0}.cnf" -f [guid]::NewGuid().ToString("N"))
$escapedPassword = $dbPassword.Replace("\", "\\").Replace('"', '\"')
$cnf = @"
[client]
user=$dbUser
password="$escapedPassword"
host=$dbHost
port=$dbPort
protocol=tcp
"@
$forwardPath = $file.FullName.Replace("\", "/")
try {
  Set-Content -LiteralPath $credentialFile -Value $cnf -Encoding ascii
  & $mysql "--defaults-extra-file=$credentialFile" "--database=$dbName" "--execute=SOURCE $forwardPath"
  if ($LASTEXITCODE -ne 0) { throw "Restore gagal dengan kode $LASTEXITCODE" }
  Write-Output "Restore selesai. Jalankan npm run verify:workbook dan npm run verify:workbook-rights untuk memeriksa integritas data."
} finally {
  if (Test-Path -LiteralPath $credentialFile) { Remove-Item -LiteralPath $credentialFile -Force }
}
