@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

if not exist "var\logs" mkdir "var\logs" >nul 2>&1

:: If not launched as the hidden background worker, open ONLY the loading screen
:: and re-launch this script completely hidden in the background.
if /i not "%~1"=="--worker" (
    if /i not "%~1"=="--no-browser" (
        start "" "%~dp0apps\web\public\loading.html"
    )
    if /i "%~1"=="--rebuild" (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','\"%~f0\" --worker --rebuild' -WindowStyle Hidden"
    ) else if /i "%~2"=="--rebuild" (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','\"%~f0\" --worker --rebuild' -WindowStyle Hidden"
    ) else (
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','\"%~f0\" --worker' -WindowStyle Hidden"
    )
    exit /b 0
)

set "REBUILD_FLAG=%~2"
set "LOG_FILE=%~dp0var\logs\smartcampus-start.log"
echo [%DATE% %TIME%] Starting Campus services (REBUILD_FLAG=%REBUILD_FLAG%) > "%LOG_FILE%"

:: 0. Ensure .env and node_modules exist on a fresh PC
if not exist ".env" (
    if exist ".env.example" (
        copy /Y ".env.example" ".env" >nul
        echo [0/6] Copied .env from .env.example >> "%LOG_FILE%"
    )
)
if not exist "node_modules" (
    echo [0/6] Installing npm workspace dependencies... >> "%LOG_FILE%"
    call npm install >> "%LOG_FILE%" 2>&1
)

:: 1. Ensure PostgreSQL (Prisma Dev on port 51214) is running
powershell -NoProfile -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    echo [1/6] Starting Prisma Dev PostgreSQL on port 51214... >> "%LOG_FILE%"
    call npx --prefix packages\database prisma dev start default >> "%LOG_FILE%" 2>&1
    powershell -NoProfile -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
    if errorlevel 1 (
        echo [1/6] Creating and detaching default Prisma Dev PostgreSQL server on port 51214... >> "%LOG_FILE%"
        call npx --prefix packages\database prisma dev --detach -P 51214 >> "%LOG_FILE%" 2>&1
    )
    powershell -NoProfile -Command "for ($i=0; $i -lt 35; $i++) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { Start-Sleep -Seconds 1 } }; exit 1" >nul 2>&1
) else (
    echo [1/6] PostgreSQL already listening on port 51214. >> "%LOG_FILE%"
)

:: 2. Ensure database exists, Prisma client is generated, migrations and seeds are current
echo [2/6] Running db:create, db:generate, db:migrate, and seeds... >> "%LOG_FILE%"
call npm run db:create >> "%LOG_FILE%" 2>&1
call npm run db:generate >> "%LOG_FILE%" 2>&1
call npm run db:migrate >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    echo [2/6] WARNING: db:migrate reported a non-zero exit code. Check logs. >> "%LOG_FILE%"
)
call npm run db:seed >> "%LOG_FILE%" 2>&1
call npx tsx packages/database/src/seed-india-catalog.ts >> "%LOG_FILE%" 2>&1

:: 3. Build production artifacts if missing, stale, or --rebuild was passed
set "NEEDS_BUILD=0"
if /i "%REBUILD_FLAG%"=="--rebuild" set "NEEDS_BUILD=1"
if not exist "packages\contracts\dist\classes.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\index.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\assignments.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\classes.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\classes\management-routes.js" set "NEEDS_BUILD=1"
if not exist "apps\web\.next\BUILD_ID" set "NEEDS_BUILD=1"
if "%NEEDS_BUILD%"=="0" (
    powershell -NoProfile -Command "$apiDist=(Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc; $webBuild=(Get-Item 'apps\web\.next\BUILD_ID').LastWriteTimeUtc; $cut=[DateTime]::new([Math]::Min($apiDist.Ticks,$webBuild.Ticks)); $newer=Get-ChildItem -Recurse -File apps\api\src,apps\web\src,apps\web\public\images,packages\contracts\src,packages\auth\src,packages\database\src,packages\database\prisma,packages\storage\src,packages\config\src,packages\ingest\src -Include *.ts,*.tsx,*.css,*.prisma,*.jpg,*.png -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTimeUtc -gt $cut } | Select-Object -First 1; if ($newer) { exit 0 } else { exit 1 }" >nul 2>&1
    if not errorlevel 1 set "NEEDS_BUILD=1"
)
if "%NEEDS_BUILD%"=="1" (
    echo [3/6] Stopping stale API/Web processes if running before rebuilding... >> "%LOG_FILE%"
    powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3010,4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"
    echo [3/6] Building workspace packages, API, and Next.js web app... >> "%LOG_FILE%"
    call npm run build >> "%LOG_FILE%" 2>&1
) else (
    echo [3/6] Build artifacts up to date. >> "%LOG_FILE%"
)

:: 4. Repair moved Python AI editable path, auto-create/heal .venv & start FastAPI AI Service (port 8010)
if exist "services\ai\.venv\Lib\site-packages\__editable__.smartcampus_ai_service-0.1.0.pth" (
    echo %~dp0services\ai> "services\ai\.venv\Lib\site-packages\__editable__.smartcampus_ai_service-0.1.0.pth"
)
if not exist "services\ai\.venv\Scripts\python.exe" (
    echo [4/6] Creating Python AI virtual environment... >> "%LOG_FILE%"
    python -m venv "services\ai\.venv" >> "%LOG_FILE%" 2>&1
)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8010/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    echo [4/6] Starting Python AI Service on 127.0.0.1:8010... >> "%LOG_FILE%"
    if exist "services\ai\.venv\Scripts\python.exe" (
        "services\ai\.venv\Scripts\python.exe" -c "import docx, openpyxl, pypdf, pptx, fastapi, uvicorn, rapidocr_onnxruntime" >nul 2>&1
        if errorlevel 1 (
            echo [4/6] Installing Python AI dependencies in .venv... >> "%LOG_FILE%"
            "services\ai\.venv\Scripts\python.exe" -m pip install -q -e "%~dp0services\ai" >> "%LOG_FILE%" 2>&1
        )
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%~dp0services\ai\.venv\Scripts\python.exe' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8010' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\ai.log' -RedirectStandardError '%~dp0var\logs\ai.err.log'"
    ) else (
        python -c "import docx, openpyxl, pypdf, pptx, fastapi, uvicorn" >nul 2>&1
        if errorlevel 1 (
            echo [4/6] Installing Python AI dependencies... >> "%LOG_FILE%"
            python -m pip install -q -e "%~dp0services\ai" >> "%LOG_FILE%" 2>&1
        )
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'python' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8010' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\ai.log' -RedirectStandardError '%~dp0var\logs\ai.err.log'"
    )
) else (
    echo [4/6] Python AI Service already healthy on 8010. >> "%LOG_FILE%"
)

:: 5. Start Node/Express API Server (port 4010) hidden in background (restart if dist/index.js changed)
set "API_NEEDS_START=0"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4010/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    set "API_NEEDS_START=1"
) else (
    powershell -NoProfile -Command "$m=if(Test-Path 'apps\api\dist\index.js'){(Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc.Ticks.ToString()}else{''}; $run=if(Test-Path 'var\logs\api.mtime'){Get-Content 'var\logs\api.mtime' -Raw}else{''}; if($m.Trim() -ne $run.Trim()){ Get-NetTCPConnection -LocalPort 4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }; exit 0 } else { exit 1 }" >nul 2>&1
    if not errorlevel 1 set "API_NEEDS_START=1"
)
if "%API_NEEDS_START%"=="1" (
    echo [5/6] Starting Node API Server on 127.0.0.1:4010... >> "%LOG_FILE%"
    powershell -NoProfile -Command "if(Test-Path 'apps\api\dist\index.js'){ (Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc.Ticks.ToString() | Set-Content 'var\logs\api.mtime' }" >nul 2>&1
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'dist/index.js' -WorkingDirectory '%~dp0apps\api' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\api.log' -RedirectStandardError '%~dp0var\logs\api.err.log'"
) else (
    echo [5/6] Node API Server already healthy on 4010. >> "%LOG_FILE%"
)

:: 6. Start Next.js Web App (port 3010) hidden in background (restart if BUILD_ID changed)
set "WEB_NEEDS_START=0"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3010/' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    set "WEB_NEEDS_START=1"
) else (
    powershell -NoProfile -Command "$bid=if(Test-Path 'apps\web\.next\BUILD_ID'){Get-Content 'apps\web\.next\BUILD_ID' -Raw}else{''}; $run=if(Test-Path 'var\logs\web.build_id'){Get-Content 'var\logs\web.build_id' -Raw}else{''}; if($bid.Trim() -ne $run.Trim()){ Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }; exit 0 } else { exit 1 }" >nul 2>&1
    if not errorlevel 1 set "WEB_NEEDS_START=1"
)
if "%WEB_NEEDS_START%"=="1" (
    echo [6/6] Starting Next.js Web App on localhost:3010... >> "%LOG_FILE%"
    if exist "apps\web\.next\BUILD_ID" copy /Y "apps\web\.next\BUILD_ID" "var\logs\web.build_id" >nul 2>&1
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList '%~dp0node_modules\next\dist\bin\next','start','-p','3010' -WorkingDirectory '%~dp0apps\web' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\web.log' -RedirectStandardError '%~dp0var\logs\web.err.log'"
) else (
    echo [6/6] Next.js Web App already healthy on 3010. >> "%LOG_FILE%"
)

powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $a=Invoke-WebRequest 'http://127.0.0.1:8010/health' -UseBasicParsing -TimeoutSec 2; $b=Invoke-WebRequest 'http://127.0.0.1:4010/health' -UseBasicParsing -TimeoutSec 2; $c=Invoke-WebRequest 'http://127.0.0.1:3010/' -UseBasicParsing -TimeoutSec 2; if ($a.StatusCode -eq 200 -and $b.StatusCode -eq 200 -and $c.StatusCode -eq 200) { Add-Content '%LOG_FILE%' ('ALL_SERVICES_HEALTHY'); exit 0 } } catch {}; Start-Sleep -Seconds 1 }; Add-Content '%LOG_FILE%' ('TIMEOUT_WAITING_FOR_HEALTH'); exit 0" >nul 2>&1
exit /b 0
