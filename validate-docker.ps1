$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

foreach ($command in @("docker", "docker compose")) {
    if ($command -eq "docker") {
        docker --version
    } else {
        docker compose version
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Required Docker command failed: $command"
    }
}

$requiredFiles = @(
    "Dockerfile",
    "compose.yaml",
    ".dockerignore",
    "next.config.mjs",
    "package.json",
    "package-lock.json"
)

foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath $file)) {
        throw "Required Docker project file is missing: $file"
    }
}

$requiredSecrets = @{
    DB_PASSWORD = "compose-validation-db-password"
    DB_APP_PASSWORD = "compose-validation-app-password"
    DB_CRON_PASSWORD = "compose-validation-cron-password"
    DB_BACKUP_PASSWORD = "compose-validation-backup-password"
    DB_ADMIN_ACTIONS_PASSWORD = "compose-validation-admin-actions-password"
    JWT_SECRET = "compose-validation-jwt-secret"
}

foreach ($name in $requiredSecrets.Keys) {
    Set-Item -Path "Env:$name" -Value $requiredSecrets[$name]
}

docker compose --env-file .env.template -f compose.yaml config --quiet
if ($LASTEXITCODE -ne 0) {
    throw "Docker Compose configuration validation failed."
}

Write-Host "Docker and Compose configuration checks passed."
