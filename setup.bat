@echo off
setlocal

set "SETUP_ENV_FILE=.env"
if defined COMPOSE_ENV_FILE set "SETUP_ENV_FILE=%COMPOSE_ENV_FILE%"

if not exist "%SETUP_ENV_FILE%" (
  echo No local environment file found; generating one with unique credentials.
  node scripts\generate-secrets.js --output-file "%SETUP_ENV_FILE%"
  if errorlevel 1 goto setup_failed
)

set "COMPOSE_ENV_ARGS="
if defined COMPOSE_ENV_FILE set COMPOSE_ENV_ARGS=--env-file "%COMPOSE_ENV_FILE%"

echo Building and starting CampusConnect without removing existing data...
docker compose %COMPOSE_ENV_ARGS% -f compose.yaml up -d --build
if errorlevel 1 goto setup_failed

echo Waiting for the database and application to become healthy...
set "ATTEMPT=0"

:wait_loop
set "DB_HEALTH="
set "APP_HEALTH="
for /f "delims=" %%H in ('docker compose %COMPOSE_ENV_ARGS% -f compose.yaml ps --format "{{.Health}}" db 2^>nul') do set "DB_HEALTH=%%H"
for /f "delims=" %%H in ('docker compose %COMPOSE_ENV_ARGS% -f compose.yaml ps --format "{{.Health}}" app 2^>nul') do set "APP_HEALTH=%%H"

if "%DB_HEALTH%"=="healthy" if "%APP_HEALTH%"=="healthy" goto setup_ready

set /a ATTEMPT+=1
if %ATTEMPT% geq 90 goto setup_timeout
echo Waiting... (%ATTEMPT%/90)
ping 127.0.0.1 -n 3 >nul
goto wait_loop

:setup_ready
echo CampusConnect database and application are healthy.
docker compose %COMPOSE_ENV_ARGS% -f compose.yaml ps
if errorlevel 1 goto setup_failed
echo Before student signup, provision the first administrator with:
echo   docker compose %COMPOSE_ENV_ARGS% -f compose.yaml run --rm admin-provisioner
exit /b 0

:setup_timeout
echo CampusConnect did not become healthy before the timeout.
docker compose %COMPOSE_ENV_ARGS% -f compose.yaml ps
docker compose %COMPOSE_ENV_ARGS% -f compose.yaml logs --tail 50 db app
exit /b 1

:setup_failed
echo Setup failed. Existing data and volumes were not removed.
exit /b 1
