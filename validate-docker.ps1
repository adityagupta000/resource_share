# Docker Setup Validation Script
# Run this to verify your Docker implementation

Write-Host "`n=== CampusConnect Docker Setup Validation ===" -ForegroundColor Cyan
Write-Host ""

$errors = 0
$warnings = 0

# Check Docker installation
Write-Host "Checking Docker installation..." -ForegroundColor Yellow
try {
    $dockerVersion = docker --version
    Write-Host "  ✓ Docker found: $dockerVersion" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Docker not found! Please install Docker Desktop" -ForegroundColor Red
    $errors++
}

# Check Docker Compose
Write-Host "`nChecking Docker Compose..." -ForegroundColor Yellow
try {
    $composeVersion = docker-compose --version
    Write-Host "  ✓ Docker Compose found: $composeVersion" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Docker Compose not found!" -ForegroundColor Red
    $errors++
}

# Check required files
Write-Host "`nChecking required files..." -ForegroundColor Yellow
$requiredFiles = @(
    "Dockerfile",
    "Dockerfile.dev",
    "docker-compose.yml",
    "docker-compose.dev.yml",
    ".dockerignore",
    "docker.ps1",
    "next.config.mjs",
    "package.json"
)

foreach ($file in $requiredFiles) {
    if (Test-Path $file) {
        Write-Host "  ✓ $file" -ForegroundColor Green
    } else {
        Write-Host "  ✗ $file missing!" -ForegroundColor Red
        $errors++
    }
}

# Check environment file
Write-Host "`nChecking environment configuration..." -ForegroundColor Yellow
if (Test-Path ".env.local") {
    Write-Host "  ✓ .env.local found" -ForegroundColor Green
    
    # Check for required variables
    $envContent = Get-Content ".env.local" -Raw
    $requiredVars = @(
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY"
    )
    
    foreach ($var in $requiredVars) {
        if ($envContent -match $var) {
            Write-Host "    ✓ $var configured" -ForegroundColor Green
        } else {
            Write-Host "    ✗ $var not found in .env.local" -ForegroundColor Red
            $errors++
        }
    }
} else {
    Write-Host "  ⚠ .env.local not found (copy from .env.example)" -ForegroundColor Yellow
    $warnings++
}

# Check health API endpoint
Write-Host "`nChecking health API endpoint..." -ForegroundColor Yellow
if (Test-Path "app/api/health/route.ts") {
    Write-Host "  ✓ Health check endpoint exists" -ForegroundColor Green
} else {
    Write-Host "  ✗ Health check endpoint missing!" -ForegroundColor Red
    $errors++
}

# Check Docker configuration
Write-Host "`nValidating Docker configuration..." -ForegroundColor Yellow

# Check Dockerfile for Node 20
$dockerfileContent = Get-Content "Dockerfile" -Raw
if ($dockerfileContent -match "node:20-alpine") {
    Write-Host "  ✓ Using Node.js 20 LTS" -ForegroundColor Green
} else {
    Write-Host "  ⚠ Not using Node.js 20 LTS" -ForegroundColor Yellow
    $warnings++
}

# Check for curl (healthcheck)
if ($dockerfileContent -match "curl") {
    Write-Host "  ✓ curl installed for healthcheck" -ForegroundColor Green
} else {
    Write-Host "  ✗ curl not installed (healthcheck will fail)" -ForegroundColor Red
    $errors++
}

# Check for tini
if ($dockerfileContent -match "tini") {
    Write-Host "  ✓ Tini init system configured" -ForegroundColor Green
} else {
    Write-Host "  ⚠ Tini not configured" -ForegroundColor Yellow
    $warnings++
}

# Check next.config.mjs for standalone output
Write-Host "`nChecking Next.js configuration..." -ForegroundColor Yellow
$nextConfigContent = Get-Content "next.config.mjs" -Raw
if ($nextConfigContent -match "output.*standalone") {
    Write-Host "  ✓ Standalone output enabled" -ForegroundColor Green
} else {
    Write-Host "  ✗ Standalone output not enabled!" -ForegroundColor Red
    $errors++
}

# Check docker-compose for resource limits
Write-Host "`nChecking resource limits..." -ForegroundColor Yellow
$composeContent = Get-Content "docker-compose.yml" -Raw
if ($composeContent -match "resources:") {
    Write-Host "  ✓ Resource limits configured" -ForegroundColor Green
} else {
    Write-Host "  ⚠ Resource limits not configured" -ForegroundColor Yellow
    $warnings++
}

# Check if Docker daemon is running
Write-Host "`nChecking Docker daemon..." -ForegroundColor Yellow
try {
    docker info | Out-Null
    Write-Host "  ✓ Docker daemon is running" -ForegroundColor Green
} catch {
    Write-Host "  ✗ Docker daemon not running! Start Docker Desktop" -ForegroundColor Red
    $errors++
}

# Summary
Write-Host "`n=== Validation Summary ===" -ForegroundColor Cyan
if ($errors -eq 0) {
    Write-Host "Errors: $errors" -ForegroundColor Green
} else {
    Write-Host "Errors: $errors" -ForegroundColor Red
}

if ($warnings -eq 0) {
    Write-Host "Warnings: $warnings" -ForegroundColor Green
} else {
    Write-Host "Warnings: $warnings" -ForegroundColor Yellow
}

if ($errors -eq 0 -and $warnings -eq 0) {
    Write-Host "`nAll checks passed! Your Docker setup is production-ready." -ForegroundColor Green
    Write-Host "`nTo get started:" -ForegroundColor Cyan
    Write-Host "  1. .\docker.ps1 build" -ForegroundColor White
    Write-Host "  2. .\docker.ps1 start" -ForegroundColor White
    Write-Host "  3. .\docker.ps1 health" -ForegroundColor White
} elseif ($errors -eq 0) {
    Write-Host "`nSetup has warnings but should work. Review items above." -ForegroundColor Yellow
} else {
    Write-Host "`nSetup has errors. Please fix the issues above before proceeding." -ForegroundColor Red
}

Write-Host ""
