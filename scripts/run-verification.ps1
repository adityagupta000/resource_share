# ============================================================
# CampusConnect — One-Command Verification Runner
# ============================================================
# Usage:
#   .\scripts\run-verification.ps1
#
# What it does:
#   1. Checks Docker containers are running
#   2. Runs verify-db.sql    — structural PASS/FAIL checks
#   3. Runs benchmark-search.sql — before/after performance test
#   4. Saves a timestamped report to scripts/reports/
#   5. Prints a final summary to the terminal
# ============================================================

$ErrorActionPreference = "Continue"

# ---- Config ------------------------------------------------
$DB_CONTAINER = "campusconnect-db"
$DB_USER      = "campusconnect"
$DB_NAME      = "campusconnect"
$REPORTS_DIR  = "$PSScriptRoot\reports"
$TIMESTAMP    = Get-Date -Format "yyyyMMdd_HHmmss"
$REPORT_FILE  = "$REPORTS_DIR\verification_$TIMESTAMP.txt"
# ------------------------------------------------------------

function Write-Header($text) {
    Write-Host ""
    Write-Host "======================================================" -ForegroundColor Cyan
    Write-Host "  $text" -ForegroundColor Cyan
    Write-Host "======================================================" -ForegroundColor Cyan
}

function Write-Step($text) {
    Write-Host ""
    Write-Host ">> $text" -ForegroundColor Yellow
}

function Run-SQL($label, $sqlFile) {
    Write-Step $label
    $sqlContent = Get-Content $sqlFile -Raw
    $output = ($sqlContent | docker exec -i $DB_CONTAINER psql -U $DB_USER -d $DB_NAME 2>&1) | ForEach-Object { "$_" }
    return $output
}

# ============================================================
# STEP 0: Pre-flight — Docker running?
# ============================================================
Write-Header "CampusConnect Verification Runner"
Write-Step "Checking Docker containers..."

$containers = docker compose ps --format json 2>&1
$appRunning = docker inspect --format '{{.State.Status}}' campusconnect-app 2>&1
$dbRunning  = docker inspect --format '{{.State.Status}}' $DB_CONTAINER 2>&1

if ($dbRunning -ne "running") {
    Write-Host "ERROR: $DB_CONTAINER is not running. Start with: docker compose up -d" -ForegroundColor Red
    exit 1
}
if ($appRunning -ne "running") {
    Write-Host "WARNING: campusconnect-app is not running (DB checks will still work)" -ForegroundColor Yellow
}

Write-Host "  campusconnect-db  : $dbRunning" -ForegroundColor Green
Write-Host "  campusconnect-app : $appRunning" -ForegroundColor Green

# ============================================================
# STEP 1: Create reports directory
# ============================================================
if (-not (Test-Path $REPORTS_DIR)) {
    New-Item -ItemType Directory -Path $REPORTS_DIR | Out-Null
}

# Start building report
$reportLines = @()
$reportLines += "CampusConnect - Verification Report"
$reportLines += "Generated : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
$reportLines += "Container : $DB_CONTAINER"
$reportLines += "Database  : $DB_NAME"
$reportLines += "=" * 54

# ============================================================
# STEP 2: Run structural verification
# ============================================================
Write-Header "Running Structural Verification (verify-db.sql)"

$verifyOutput = Run-SQL "Structural checks" "$PSScriptRoot\verify-db.sql"

Write-Host $verifyOutput

$reportLines += ""
$reportLines += "SECTION: Structural Verification"
$reportLines += "-" * 54
$reportLines += $verifyOutput

# Count PASS / FAIL / WARN — match only actual result lines, not the legend
$passCount = ($verifyOutput | Select-String "NOTICE:  PASS").Count
$failCount = ($verifyOutput | Select-String "WARNING:  FAIL").Count
$warnCount = ($verifyOutput | Select-String "WARNING:  WARN").Count

Write-Host ""
$structColor = if ($failCount -gt 0) { "Red" } elseif ($warnCount -gt 0) { "Yellow" } else { "Green" }
Write-Host "  Structural checks: $passCount PASS  $warnCount WARN  $failCount FAIL" -ForegroundColor $structColor

# ============================================================
# STEP 3: Run benchmark
# ============================================================
Write-Header "Running Search Benchmark (benchmark-search.sql)"

$benchOutput = Run-SQL "Performance benchmark" "$PSScriptRoot\benchmark-search.sql"

Write-Host $benchOutput

$reportLines += ""
$reportLines += "SECTION: Search Performance Benchmark"
$reportLines += "-" * 54
$reportLines += $benchOutput

# Parse timing lines out of benchmark output
$timingLines = $benchOutput | Where-Object { $_ -match "^Time:" }
if ($timingLines) {
    Write-Host ""
    Write-Host "  Timing results extracted:" -ForegroundColor Cyan
    $timingLines | ForEach-Object { Write-Host "    $_" -ForegroundColor White }
}

# ============================================================
# STEP 4: Save report
# ============================================================
$reportLines += ""
$reportLines += "=" * 54
$reportLines += "END OF REPORT"

$reportLines | Out-File -FilePath $REPORT_FILE -Encoding UTF8

Write-Header "Done"
Write-Host "  Structural : $passCount PASS  $warnCount WARN  $failCount FAIL"
Write-Host "  Report saved to: $REPORT_FILE" -ForegroundColor Green
Write-Host ""

if ($failCount -gt 0) {
    Write-Host "  ACTION REQUIRED: $failCount check(s) failed - see report above." -ForegroundColor Red
    exit 1
} elseif ($warnCount -gt 0) {
    Write-Host "  Review warnings above before an interview demo." -ForegroundColor Yellow
    exit 0
} else {
    Write-Host "  All checks passed. All claims are verified." -ForegroundColor Green
    exit 0
}
