@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

:: If not launched as the hidden background worker, open ONLY the loading screen
:: and re-launch this script completely hidden in the background.
if /i not "%~1"=="--worker" (
    start "" "%~dp0apps\web\public\loading.html"
    if /i "%~1"=="--rebuild" (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','\"%~f0\" --worker --rebuild' -WindowStyle Hidden"
    ) else (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','\"%~f0\" --worker' -WindowStyle Hidden"
    )
    exit /b 0
)

set "REBUILD_FLAG=%~2"

:: 0. Ensure .env and node_modules exist on a fresh PC
if not exist ".env" (
    if exist ".env.example" (
        copy /Y ".env.example" ".env" >nul
    )
)
if not exist "node_modules" (
    call npm install >nul 2>&1
)

:: 1. Ensure PostgreSQL (Prisma Dev on port 51214) is running
powershell -NoProfile -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    call npm run db:dev >nul 2>&1
    powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { Start-Sleep -Seconds 1 } }; exit 1" >nul 2>&1
)

:: Ensure database migrations, core roles, and Indian institution catalog are up to date
call npm run db:migrate >nul 2>&1
call npm run db:seed >nul 2>&1
call npx tsx packages/database/src/seed-india-catalog.ts >nul 2>&1

:: 2. Build if production artifacts are missing or --rebuild was passed
if /i "%REBUILD_FLAG%"=="--rebuild" (
    call npm run build >nul 2>&1
) else if not exist "apps\api\dist\index.js" (
    call npm run build >nul 2>&1
) else if not exist "apps\web\.next\BUILD_ID" (
    call npm run build >nul 2>&1
)

:: 3. Start Python FastAPI AI Service (port 8000) hidden in background
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    if exist "services\ai\.venv\Scripts\python.exe" (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%~dp0services\ai\.venv\Scripts\python.exe' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden"
    ) else (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'python' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden"
    )
)

:: 4. Start Node/Express API Server (port 4000) hidden in background
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:4000/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'dist/index.js' -WorkingDirectory '%~dp0apps\api' -WindowStyle Hidden"
)

:: 5. Start Next.js Web App (port 3000) hidden in background
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:3000/' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npx next start -p 3000' -WorkingDirectory '%~dp0apps\web' -WindowStyle Hidden"
)

exit /b 0
