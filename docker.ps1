# PowerShell Docker Helper Script for CampusConnect
# Simplifies Docker operations on Windows

param(
    [Parameter(Position=0)]
    [string]$Command = "help"
)

$ProjectName = "campusconnect"
$ImageName = "campusconnect:latest"
$DevImageName = "campusconnect:dev"
$ContainerName = "campusconnect-app"
$DevContainerName = "campusconnect-dev"

function Show-Help {
    Write-Host "`n=== CampusConnect Docker Helper ===" -ForegroundColor Cyan
    Write-Host "`nUsage: .\docker.ps1 <command>`n" -ForegroundColor Yellow
    Write-Host "Production Commands:" -ForegroundColor Green
    Write-Host "  build      - Build production Docker image"
    Write-Host "  start      - Start production container (detached)"
    Write-Host "  stop       - Stop production container"
    Write-Host "  restart    - Restart production container"
    Write-Host "  logs       - View production container logs"
    Write-Host "  shell      - Open shell in production container"
    Write-Host "  clean      - Remove production container and image"
    Write-Host "`nDevelopment Commands:" -ForegroundColor Green
    Write-Host "  dev        - Start development environment"
    Write-Host "  dev-stop   - Stop development environment"
    Write-Host "  dev-logs   - View development logs"
    Write-Host "  dev-shell  - Open shell in dev container"
    Write-Host "`nUtility Commands:" -ForegroundColor Green
    Write-Host "  status     - Show container status"
    Write-Host "  prune      - Clean up unused Docker resources"
    Write-Host "  health     - Check container health status"
    Write-Host "  help       - Show this help message"
    Write-Host ""
}

function Test-EnvFile {
    if (-not (Test-Path ".env.local")) {
        Write-Host "ERROR: .env.local file not found!" -ForegroundColor Red
        Write-Host "Please create .env.local with required environment variables:" -ForegroundColor Yellow
        Write-Host "  NEXT_PUBLIC_SUPABASE_URL"
        Write-Host "  NEXT_PUBLIC_SUPABASE_ANON_KEY"
        Write-Host "  NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL"
        exit 1
    }
}

function Build-Production {
    Write-Host "`nBuilding production image..." -ForegroundColor Cyan
    Test-EnvFile
    docker-compose build --no-cache
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nProduction image built successfully!" -ForegroundColor Green
    } else {
        Write-Host "`nBuild failed!" -ForegroundColor Red
        exit 1
    }
}

function Start-Production {
    Write-Host "`nStarting production container..." -ForegroundColor Cyan
    Test-EnvFile
    docker-compose up -d
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nProduction container started!" -ForegroundColor Green
        Write-Host "Access the application at: http://localhost:3000" -ForegroundColor Yellow
        Start-Sleep -Seconds 2
        Show-Status
    } else {
        Write-Host "`nFailed to start container!" -ForegroundColor Red
        exit 1
    }
}

function Stop-Production {
    Write-Host "`nStopping production container..." -ForegroundColor Cyan
    docker-compose down
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nProduction container stopped!" -ForegroundColor Green
    }
}

function Restart-Production {
    Write-Host "`nRestarting production container..." -ForegroundColor Cyan
    docker-compose restart
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nProduction container restarted!" -ForegroundColor Green
    }
}

function Show-Logs {
    Write-Host "`nShowing production logs (Ctrl+C to exit)..." -ForegroundColor Cyan
    docker-compose logs -f
}

function Open-Shell {
    Write-Host "`nOpening shell in production container..." -ForegroundColor Cyan
    docker exec -it $ContainerName /bin/sh
}

function Clean-Production {
    Write-Host "`nCleaning production resources..." -ForegroundColor Cyan
    Write-Host "This will remove the container and image. Continue? (Y/N): " -NoNewline -ForegroundColor Yellow
    $confirm = Read-Host
    if ($confirm -eq "Y" -or $confirm -eq "y") {
        docker-compose down
        docker rmi $ImageName -f
        Write-Host "`nProduction resources cleaned!" -ForegroundColor Green
    } else {
        Write-Host "`nCancelled." -ForegroundColor Yellow
    }
}

function Start-Development {
    Write-Host "`nStarting development environment..." -ForegroundColor Cyan
    Test-EnvFile
    docker-compose -f docker-compose.dev.yml up
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nDevelopment environment started!" -ForegroundColor Green
    }
}

function Stop-Development {
    Write-Host "`nStopping development environment..." -ForegroundColor Cyan
    docker-compose -f docker-compose.dev.yml down
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`nDevelopment environment stopped!" -ForegroundColor Green
    }
}

function Show-DevLogs {
    Write-Host "`nShowing development logs (Ctrl+C to exit)..." -ForegroundColor Cyan
    docker-compose -f docker-compose.dev.yml logs -f
}

function Open-DevShell {
    Write-Host "`nOpening shell in development container..." -ForegroundColor Cyan
    docker exec -it $DevContainerName /bin/sh
}

function Show-Status {
    Write-Host "`n=== Container Status ===" -ForegroundColor Cyan
    docker ps -a --filter "name=$ProjectName" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
    Write-Host ""
}

function Show-Health {
    Write-Host "`n=== Health Check ===" -ForegroundColor Cyan
    $health = docker inspect --format='{{.State.Health.Status}}' $ContainerName 2>$null
    if ($health) {
        Write-Host "Container: $ContainerName" -ForegroundColor Yellow
        Write-Host "Health Status: $health" -ForegroundColor $(if ($health -eq "healthy") { "Green" } else { "Red" })
    } else {
        Write-Host "Container is not running or health check not configured" -ForegroundColor Yellow
    }
    Write-Host ""
}

function Invoke-Prune {
    Write-Host "`nPruning unused Docker resources..." -ForegroundColor Cyan
    Write-Host "This will remove:" -ForegroundColor Yellow
    Write-Host "  - All stopped containers"
    Write-Host "  - All unused networks"
    Write-Host "  - All dangling images"
    Write-Host "  - All build cache"
    Write-Host "`nContinue? (Y/N): " -NoNewline -ForegroundColor Yellow
    $confirm = Read-Host
    if ($confirm -eq "Y" -or $confirm -eq "y") {
        docker system prune -a -f
        Write-Host "`nDocker resources pruned!" -ForegroundColor Green
    } else {
        Write-Host "`nCancelled." -ForegroundColor Yellow
    }
}

# Main command router
switch ($Command.ToLower()) {
    "build" { Build-Production }
    "start" { Start-Production }
    "stop" { Stop-Production }
    "restart" { Restart-Production }
    "logs" { Show-Logs }
    "shell" { Open-Shell }
    "clean" { Clean-Production }
    "dev" { Start-Development }
    "dev-stop" { Stop-Development }
    "dev-logs" { Show-DevLogs }
    "dev-shell" { Open-DevShell }
    "status" { Show-Status }
    "health" { Show-Health }
    "prune" { Invoke-Prune }
    "help" { Show-Help }
    default {
        Write-Host "`nUnknown command: $Command" -ForegroundColor Red
        Show-Help
        exit 1
    }
}
