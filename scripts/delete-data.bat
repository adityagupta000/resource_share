@echo off
REM Delete all data from database (keeps schema)

echo ==========================================
echo   WARNING: DELETE ALL DATA
echo ==========================================
echo.
echo This will delete ALL data from the database!
echo Schema will be preserved, but all data will be lost.
echo.

set /p confirm="Type 'DELETE ALL DATA' to confirm: "

if not "%confirm%"=="DELETE ALL DATA" (
  echo.
  echo Aborted. No data was deleted.
  exit /b 0
)

echo.
echo Deleting all data...
echo.

docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts\delete-all-data.sql

echo.
echo ==========================================
echo   All data deleted successfully!
echo ==========================================
echo.
echo Tables and schema are still intact.
echo You can now create new users and data.
echo.
pause
