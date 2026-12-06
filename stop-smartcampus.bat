@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

title SmartCampus AI - Stopping All Services

echo ==================================================
echo   SmartCampus AI - Stopping All Services
echo ==================================================
echo.

:: 1. Stop Next.js Web App (port 3000)
echo [1/4] Stopping Web Server (port 3000)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1

:: 2. Stop Node/Express API Server (port 4000)
echo [2/4] Stopping API Server (port 4000)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1

:: 3. Stop Python FastAPI AI Service (port 8000)
echo [3/4] Stopping AI Service (port 8000)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1

:: 4. Stop PostgreSQL Database (Prisma Dev / port 51214)
echo [4/4] Stopping PostgreSQL Database (port 51214)...
call npm run db:dev:stop >nul 2>&1
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 51214 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1

echo.
echo All SmartCampus AI servers and database processes have been stopped.
powershell -NoProfile -Command "Start-Sleep -Seconds 2" >nul 2>&1
exit /b 0
