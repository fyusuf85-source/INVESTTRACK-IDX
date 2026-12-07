function Write-JobRun {
  param(
    [Parameter(Mandatory = $true)][string]$RepositoryRoot,
    [Parameter(Mandatory = $true)][string]$Job,
    [Parameter(Mandatory = $true)][string]$Status,
    [Parameter(Mandatory = $true)][string]$StartedAt,
    [int]$ExitCode = 0,
    [string]$Message = "",
    [hashtable]$Summary = @{}
  )

  $payloadFile = Join-Path $env:TEMP ("investtrack-job-{0}.json" -f [guid]::NewGuid().ToString("N"))
  try {
    $payload = @{
      job        = $Job
      status     = $Status
      startedAt  = $StartedAt
      finishedAt = (Get-Date).ToUniversalTime().ToString("o")
      exitCode   = $ExitCode
      message    = if ($Message) { $Message } else { $null }
      summary    = $Summary
    } | ConvertTo-Json -Compress -Depth 6

    # Windows PowerShell 5.1 writes a BOM with Set-Content -Encoding utf8,
    # which breaks JSON.parse on the Node side.
    [System.IO.File]::WriteAllText($payloadFile, $payload, (New-Object System.Text.UTF8Encoding($false)))
    Push-Location (Join-Path $RepositoryRoot "web")
    try {
      & npx tsx scripts/record-job-run.mts "--payload-file=$payloadFile" 2>&1 | Out-Null
      if ($LASTEXITCODE -ne 0) {
        Write-Warning "Status job $Job tidak dapat dicatat (exit code $LASTEXITCODE)."
      }
    } finally {
      Pop-Location
    }
  } catch {
    Write-Warning "Status job $Job tidak dapat dicatat: $($_.Exception.Message)"
  } finally {
    Remove-Item -LiteralPath $payloadFile -Force -ErrorAction SilentlyContinue
  }
}
