@echo off
setlocal enabledelayedexpansion

echo ==========================================
echo   CampusConnect - Fresh Setup Script
echo ==========================================
echo.

echo [1/7] Stopping all containers...
docker-compose down 2>nul

echo [2/7] Removing Docker volumes...
docker volume rm campusconnect_postgres_data 2>nul
docker volume rm campusconnect_certbot_data 2>nul
docker-compose down -v --remove-orphans 2>nul

echo [3/7] Removing old images...
docker rmi -f campusconnect:latest campus-cron:latest campus-backup:latest 2>nul

echo [4/7] Building fresh images...
docker-compose build --no-cache

echo [5/7] Starting services...
docker-compose up -d

echo [6/7] Waiting for database to be ready...
set COUNT=0
:wait_loop
docker exec campusconnect-db pg_isready -U campusconnect -d campusconnect >nul 2>&1
if %errorlevel% equ 0 goto db_ready
set /a COUNT+=1
if %COUNT% gtr 30 goto db_timeout
echo|set /p=.
timeout /t 1 /nobreak >nul
goto wait_loop

:db_ready
echo.
echo Database is ready!

echo [7/7] Verifying tables were created...
ping 127.0.0.1 -n 4 >nul

for /f %%i in ('docker exec campusconnect-db psql -U campusconnect -d campusconnect -t -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';" 2^>nul') do set TABLE_COUNT=%%i

if %TABLE_COUNT% geq 8 (
    echo Success! %TABLE_COUNT% tables created
    echo.
    echo ==========================================
    echo   Setup Complete!
    echo ==========================================
    echo.
    echo CampusConnect is running at:
    echo    http://localhost:3000
    echo.
    echo Services:
    docker-compose ps
) else (
    echo Error: Tables not created ^(found: %TABLE_COUNT%^)
    echo.
    echo Checking database logs:
    docker logs campusconnect-db --tail 20
    exit /b 1
)
goto end

:db_timeout
echo.
echo Error: Database did not become ready in time
docker logs campusconnect-db --tail 20
exit /b 1

:end
