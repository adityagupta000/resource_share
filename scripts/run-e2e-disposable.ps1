param(
    [string]$Grep,
    [switch]$KeepTempOnFailure,
    [switch]$CaptureResourceSearchTelemetry,
    [switch]$CaptureResourceDetailTelemetry,
    [switch]$CaptureAdminDashboardTelemetry,
    [switch]$RunServerPageAccessIntegration,
    [switch]$RunPhase07PostgresIntegration
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$composeFile = Join-Path $repoRoot "compose.yaml"
$integrationFile = Join-Path $repoRoot ".compose.integration.yaml"
$runId = [Guid]::NewGuid().ToString("N")
$projectName = "cc-e2e-$($runId.Substring(0, 12))"
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) "campusconnect-e2e-$runId"
$envFile = Join-Path $tempRoot "e2e.env"
$artifactDir = Join-Path $tempRoot "artifacts"
$privateStorageDir = Join-Path $tempRoot "campus-private-integration-$runId"
$composePrefix = @(
    "--env-file", $envFile,
    "-p", $projectName,
    "-f", $composeFile,
    "-f", $integrationFile
)
$exitCode = 1
$composeStarted = $false
$locationPushed = $false
$trackedEnvironment = @(
    "CAMPUSCONNECT_IMAGE",
    "CAMPUSCONNECT_CRON_IMAGE",
    "PLAYWRIGHT_BASE_URL",
    "PLAYWRIGHT_EXPECT_PRODUCTION_CSP",
    "MAILPIT_BASE_URL",
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
    "DB_APP_USER",
    "DB_APP_PASSWORD",
    "DB_ADMIN_ACTIONS_USER",
    "DB_ADMIN_ACTIONS_PASSWORD",
    "JWT_SECRET",
    "PHASE08_DATABASE_E2E",
    "PHASE07_DATABASE_E2E",
    "PHASE07_INTEGRATION_DB",
    "PRIVATE_UPLOADS_DATABASE_E2E",
    "ACCESS_MATRIX_INTEGRATION_DB",
    "UPLOAD_STORAGE_DIR"
)
$savedEnvironment = @{}
$parsedEnvironment = @{}

function Get-FreePort {
    param([int[]]$ExcludedPorts = @())

    do {
        $listener = [System.Net.Sockets.TcpListener]::new(
            [System.Net.IPAddress]::Loopback,
            0
        )
        $listener.Start()
        $port = $listener.LocalEndpoint.Port
        $listener.Stop()
    } while ($ExcludedPorts -contains $port)

    return $port
}

foreach ($name in $trackedEnvironment) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable(
        $name,
        "Process"
    )
}

try {
    New-Item -ItemType Directory -Path $tempRoot | Out-Null
    Push-Location $repoRoot
    $locationPushed = $true

    & node "scripts/generate-secrets.js" "--output-file" $envFile
    if ($LASTEXITCODE -ne 0) {
        throw "Disposable browser environment generation failed."
    }

    $usedPorts = @()
    $appPort = Get-FreePort -ExcludedPorts $usedPorts
    $usedPorts += $appPort
    $mailpitPort = Get-FreePort -ExcludedPorts $usedPorts
    $usedPorts += $mailpitPort
    $databasePort = Get-FreePort -ExcludedPorts $usedPorts

    $environmentLines = Get-Content -LiteralPath $envFile
    $environmentLines = $environmentLines | ForEach-Object {
        if ($_ -match "^APP_URL=") {
            "APP_URL=http://localhost:$appPort"
        } elseif ($_ -match "^APP_PORT=") {
            "APP_PORT=$appPort"
        } elseif ($_ -match "^MAILPIT_UI_PORT=") {
            "MAILPIT_UI_PORT=$mailpitPort"
        } elseif ($_ -match "^DB_TEST_PORT=") {
            "DB_TEST_PORT=$databasePort"
        } else {
            $_
        }
    }
    if (-not ($environmentLines -match "^DB_TEST_PORT=")) {
        $environmentLines += "DB_TEST_PORT=$databasePort"
    }
    [System.IO.File]::WriteAllLines(
        $envFile,
        [string[]]$environmentLines,
        [System.Text.UTF8Encoding]::new($false)
    )
    New-Item -ItemType Directory -Path $artifactDir | Out-Null
    New-Item -ItemType Directory -Path $privateStorageDir | Out-Null

    Write-Host "Starting isolated Compose project $projectName."
    # Clean revisions share tags. Give uncommitted and exported sources private tags.
    $imageTag = "e2e-$runId"
    if ((Test-Path .git) -and (Get-Command git -ErrorAction SilentlyContinue)) {
        $revision = & git rev-parse --verify HEAD
        if ($LASTEXITCODE -eq 0) {
            $changes = & git --no-optional-locks status --porcelain
            if ($LASTEXITCODE -eq 0 -and -not $changes) {
                $imageTag = "e2e-$revision"
            }
        }
    }
    $env:CAMPUSCONNECT_IMAGE = "campusconnect:$imageTag"
    $env:CAMPUSCONNECT_CRON_IMAGE = "campusconnect-cron:$imageTag"

    # BuildKit checks the actual context even when both tags already exist.
    & docker compose @composePrefix build app cron
    if ($LASTEXITCODE -ne 0) {
        throw "Disposable Compose build failed."
    }
    $composeStarted = $true
    & docker compose @composePrefix up --no-build --detach
    if ($LASTEXITCODE -ne 0) {
        throw "Disposable Compose startup failed."
    }

    $appUrl = "http://localhost:$appPort"
    $ready = $false
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        try {
            $response = Invoke-WebRequest `
                -Uri "$appUrl/api/health/ready" `
                -UseBasicParsing `
                -TimeoutSec 5
            if ($response.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $ready) {
        throw "Disposable app did not become healthy."
    }

    foreach ($line in Get-Content -LiteralPath $envFile) {
        if ($line -match "^([^#=]+)=(.*)$") {
            $parsedEnvironment[$matches[1]] = $matches[2]
        }
    }

    $env:PLAYWRIGHT_BASE_URL = $appUrl
    $env:MAILPIT_BASE_URL = "http://localhost:$mailpitPort"
    $env:DB_HOST = "127.0.0.1"
    $env:DB_PORT = "$databasePort"
    $env:DB_NAME = $parsedEnvironment["DB_NAME"]
    $env:DB_USER = $parsedEnvironment["DB_USER"]
    $env:DB_PASSWORD = $parsedEnvironment["DB_PASSWORD"]
    $env:DB_APP_USER = "campusconnect_app_login"
    $env:DB_APP_PASSWORD = $parsedEnvironment["DB_APP_PASSWORD"]
    $env:DB_ADMIN_ACTIONS_USER = "campusconnect_admin_actions_login"
    $env:DB_ADMIN_ACTIONS_PASSWORD = $parsedEnvironment["DB_ADMIN_ACTIONS_PASSWORD"]
    $env:JWT_SECRET = $parsedEnvironment["JWT_SECRET"]
    $env:PHASE08_DATABASE_E2E = "true"
    $env:PHASE07_DATABASE_E2E = "true"
    if ($RunPhase07PostgresIntegration) {
        $env:PHASE07_INTEGRATION_DB = "true"
        Write-Host "Running the Phase 07 PostgreSQL integration suite."
        & npx jest --runInBand --runTestsByPath tests/integration/phase07-conversations-postgres.integration.test.ts
        if ($LASTEXITCODE -ne 0) {
            throw "Phase 07 PostgreSQL integration suite failed."
        }
    }
    $env:PRIVATE_UPLOADS_DATABASE_E2E = "true"
    $env:UPLOAD_STORAGE_DIR = $privateStorageDir

    Write-Host "Running the complete Chromium E2E suite."
    $env:PLAYWRIGHT_EXPECT_PRODUCTION_CSP = "true"
    $playwrightArgs = @(
        "test",
        "--project=chromium",
        "--workers=1",
        "--reporter=line",
        "--output", $artifactDir
    )
    if ($Grep) {
        $playwrightArgs += @("--grep", $Grep)
    }
    & npx playwright @playwrightArgs
    $exitCode = $LASTEXITCODE
    if ($RunServerPageAccessIntegration -and $exitCode -eq 0) {
        $env:ACCESS_MATRIX_INTEGRATION_DB = "true"
        Write-Host "Running the server-page access integration suite."
        & npm test -- --runTestsByPath tests/integration/server-page-access.integration.test.ts
        $exitCode = $LASTEXITCODE
    }
    if (
        ($CaptureResourceSearchTelemetry -or $CaptureResourceDetailTelemetry -or $CaptureAdminDashboardTelemetry) -and
        $exitCode -eq 0
    ) {
        $telemetryLines = & docker compose @composePrefix logs --no-color app 2>&1
        $telemetryEvents = @(
            foreach ($line in $telemetryLines) {
                $jsonMatch = [System.Text.RegularExpressions.Regex]::Match(
                    [string]$line,
                    '\{.*\}$'
                )
                if (-not $jsonMatch.Success) {
                    continue
                }

                try {
                    $entry = $jsonMatch.Value | ConvertFrom-Json -ErrorAction Stop
                } catch {
                    continue
                }
                if (
                    ($CaptureResourceSearchTelemetry -and $entry.message -match '^performance\.resource_search\.') -or
                    ($CaptureResourceDetailTelemetry -and $entry.message -match '^performance\.resource_detail(?:_view)?\.') -or
                    ($CaptureAdminDashboardTelemetry -and $entry.message -match '^performance\.admin_dashboard\.')
                ) {
                    $context = $entry.context
                    [PSCustomObject]@{
                        message = $entry.message
                        requestId = $context.requestId
                        route = $context.route
                        label = $context.label
                        operation = $context.operation
                        queryCount = $context.queryCount
                        serverElapsedMs = $context.serverElapsedMs
                        poolCheckoutWaitMs = $context.poolCheckoutWaitMs
                        sqlExecutionMs = $context.sqlExecutionMs
                        ratingCount = $context.ratingCount
                        uploaderPresent = $context.uploaderPresent
                    }
                } else {
                    continue
                }
            }
        )
        if ($CaptureResourceSearchTelemetry) {
            Write-Host "RESOURCE_SEARCH_SERVER_TELEMETRY $($telemetryEvents | ConvertTo-Json -Compress)"
        }
        if ($CaptureResourceDetailTelemetry) {
            Write-Host "RESOURCE_DETAIL_SERVER_TELEMETRY $($telemetryEvents | ConvertTo-Json -Compress)"
        }
        if ($CaptureAdminDashboardTelemetry) {
            Write-Host "ADMIN_DASHBOARD_SERVER_TELEMETRY $($telemetryEvents | ConvertTo-Json -Compress)"
        }
    }
} catch {
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 1
} finally {
    if ($composeStarted -and $exitCode -ne 0) {
        try {
            $logText = (& docker compose @composePrefix logs --no-color app 2>&1 |
                Out-String)
            foreach ($name in @("DB_PASSWORD", "DB_APP_PASSWORD", "DB_ADMIN_ACTIONS_PASSWORD", "JWT_SECRET")) {
                $secret = $parsedEnvironment[$name]
                if ($secret) {
                    $logText = $logText.Replace($secret, "[REDACTED]")
                }
            }
            $logText = [System.Text.RegularExpressions.Regex]::Replace(
                $logText,
                "(?i)(authorization\s*[:=]\s*bearer\s+)[^\s]+",
                '$1[REDACTED]'
            )
            $logText = [System.Text.RegularExpressions.Regex]::Replace(
                $logText,
                "(?i)(password|token|secret|cookie)([""'\s:=]+)[^,\s""'}]+",
                '$1$2[REDACTED]'
            )
            $diagnosticLines = @(
                $logText -split "`r?`n" |
                    Where-Object {
                        $_ -match "Database query error|Health check failed|Login failed|permission denied|does not exist|authentication failed|ECONN|FATAL|ERROR"
                    }
            )
            [System.IO.File]::WriteAllText(
                (Join-Path $tempRoot "sanitized-app-errors.log"),
                ($diagnosticLines -join [Environment]::NewLine),
                [System.Text.UTF8Encoding]::new($false)
            )
            Write-Host "Sanitized app diagnostics captured."
        } catch {
            Write-Host "WARNING: Sanitized app diagnostics could not be captured."
        }
    }

    if ($composeStarted) {
        & docker compose @composePrefix down --volumes --remove-orphans
        if ($LASTEXITCODE -ne 0) {
            Write-Host "ERROR: Disposable Compose cleanup failed for $projectName." -ForegroundColor Red
            $exitCode = 1
        }
    }
    foreach ($name in $trackedEnvironment) {
        if ($null -eq $savedEnvironment[$name]) {
            Remove-Item "Env:$name" -ErrorAction SilentlyContinue
        } else {
            Set-Item "Env:$name" $savedEnvironment[$name]
        }
    }

    if ($locationPushed) {
        Pop-Location
    }
    if (
        (Test-Path -LiteralPath $tempRoot) -and
        (-not $KeepTempOnFailure -or $exitCode -eq 0)
    ) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    } elseif (Test-Path -LiteralPath $tempRoot) {
        Write-Host "Disposable diagnostics retained at $tempRoot."
    }
}

exit $exitCode
