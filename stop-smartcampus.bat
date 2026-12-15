@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

title Campus - Stopping All Services

echo ==================================================
echo   Campus - Stopping All Services
echo ==================================================
echo.

:: Helper: terminate process tree owning a listening TCP port
:: 1. Stop Next.js Web App (port 3010)
echo [1/4] Stopping Web Server (port 3010)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"

:: 2. Stop Node/Express API Server (port 4010)
echo [2/4] Stopping API Server (port 4010)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"

:: 3. Stop Python FastAPI AI Service (port 8010)
echo [3/4] Stopping AI Service (port 8010)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"

:: 4. Stop PostgreSQL Database (Prisma Dev / ports 51214 & 51215)
echo [4/4] Stopping PostgreSQL Database (ports 51214, 51215)...
call npm run db:dev:stop >nul 2>&1
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 51214,51215 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"

echo.
powershell -NoProfile -Command "$active = Get-NetTCPConnection -LocalPort 3010,4010,8010,51214,51215 -State Listen -ErrorAction SilentlyContinue; if ($active) { Write-Host 'Warning: Some ports are still listening:' ($active.LocalPort -join ', ') } else { Write-Host 'All Campus servers and database processes have been stopped cleanly (3010, 4010, 8010, 51214).' }"
powershell -NoProfile -Command "Start-Sleep -Seconds 1" >nul 2>&1
exit /b 0
