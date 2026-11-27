@echo off
setlocal

if /I not "%~1"=="cc-disposable" (
  echo Refusing: pass the explicit disposable Compose project name cc-disposable.
  exit /b 2
)

if not "%~2"=="" (
  echo Refusing: exactly one project name is required.
  exit /b 2
)

set /p "confirm=Type DELETE cc-disposable to clear only that disposable database: "
if not "%confirm%"=="DELETE cc-disposable" (
  echo Aborted. No data was deleted.
  exit /b 1
)

set "ROOT_DIR=%~dp0.."
docker compose --project-name cc-disposable --project-directory "%ROOT_DIR%" -f "%ROOT_DIR%\compose.yaml" exec -T db sh -c "exec psql -v ON_ERROR_STOP=1 -U $POSTGRES_USER -d $POSTGRES_DB" < "%~dp0delete-all-data.sql"
set "STATUS=%ERRORLEVEL%"
if not "%STATUS%"=="0" exit /b %STATUS%

echo All data deleted from disposable project cc-disposable; schema preserved.
exit /b 0
