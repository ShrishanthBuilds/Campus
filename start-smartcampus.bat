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
if exist "var\logs\startup.error" del /Q "var\logs\startup.error" >nul 2>&1
echo [%DATE% %TIME%] Starting Campus services REBUILD_FLAG=%REBUILD_FLAG% > "%LOG_FILE%"

:: 0. Ensure .env and node_modules exist on a fresh PC
if not exist ".env" if exist ".env.example" (
    copy /Y ".env.example" ".env" >nul
    echo [0/6] Copied .env from .env.example >> "%LOG_FILE%"
)
if exist "node_modules" goto :step1_pg
echo [0/6] Installing npm workspace dependencies... >> "%LOG_FILE%"
call npm install >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    set "FAIL_MSG=[0/6] ERROR: npm install failed."
    goto :fail
)

:step1_pg
:: 1. Ensure PostgreSQL on port 51214 is running
powershell -NoProfile -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 (
    echo [1/6] PostgreSQL already listening on port 51214. >> "%LOG_FILE%"
    goto :step2_db
)
echo [1/6] Starting Prisma Dev PostgreSQL on port 51214... >> "%LOG_FILE%"
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npx --prefix packages\database prisma dev start default > var\logs\prisma-dev.log 2>&1' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
powershell -NoProfile -Command "for ($i=0; $i -lt 20; $i++) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { Start-Sleep -Milliseconds 250 } }; exit 1" >nul 2>&1
if errorlevel 1 (
    echo [1/6] Creating and detaching default Prisma Dev PostgreSQL server on port 51214... >> "%LOG_FILE%"
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npx --prefix packages\database prisma dev --detach -P 51214 >> var\logs\prisma-dev.log 2>&1' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
    powershell -NoProfile -Command "for ($i=0; $i -lt 80; $i++) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 51214); $c.Close(); exit 0 } catch { Start-Sleep -Milliseconds 250 } }; exit 1" >nul 2>&1
    if errorlevel 1 (
        set "FAIL_MSG=[1/6] ERROR: PostgreSQL failed to listen on port 51214."
        goto :fail
    )
)

:step2_db
:: 2. Run db:create, db:generate, db:migrate, and seeds only when --rebuild, missing client, or schema/migrations/seed changed
set "DB_STAMP_FILE=var\logs\db.stamp"
set "NEEDS_DB_SETUP=0"
if /i "%REBUILD_FLAG%"=="--rebuild" set "NEEDS_DB_SETUP=1"
if not exist "packages\database\generated\prisma\client.ts" set "NEEDS_DB_SETUP=1"
if not exist "%DB_STAMP_FILE%" set "NEEDS_DB_SETUP=1"
if "%NEEDS_DB_SETUP%"=="1" goto :run_db_setup
powershell -NoProfile -Command "$parts=@(); foreach($p in @('packages\database\prisma\schema.prisma','packages\database\src\seed.ts','packages\database\src\seed-india-catalog.ts')){ if(Test-Path $p){ $parts += (Get-Item $p).LastWriteTimeUtc.Ticks.ToString() } }; $migs=Get-ChildItem 'packages\database\prisma\migrations' -Directory -ErrorAction SilentlyContinue | Sort-Object Name; $parts += ('m:' + $migs.Count + ':' + ($migs | Select-Object -Last 1).Name); $cur=($parts -join '|'); $old=(Get-Content '%DB_STAMP_FILE%' -Raw -ErrorAction SilentlyContinue).Trim(); if($cur -eq $old){ exit 1 } else { exit 0 }" >nul 2>&1
if errorlevel 1 (
    echo [2/6] Database schema, client, and seeds up to date — skipped. >> "%LOG_FILE%"
    goto :step3_build
)

:run_db_setup
echo [2/6] Running db:create, db:generate, db:migrate, and seeds... >> "%LOG_FILE%"
call npm run db:create >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    set "FAIL_MSG=[2/6] ERROR: db:create failed."
    goto :fail
)
call npm run db:generate >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    set "FAIL_MSG=[2/6] ERROR: db:generate failed."
    goto :fail
)
call npm run db:migrate >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    set "FAIL_MSG=[2/6] ERROR: db:migrate failed. Check database migrations."
    goto :fail
)
call npm run db:seed >> "%LOG_FILE%" 2>&1
if errorlevel 1 echo [2/6] WARNING: db:seed returned non-zero exit code. >> "%LOG_FILE%"
call npx tsx packages/database/src/seed-india-catalog.ts >> "%LOG_FILE%" 2>&1
if errorlevel 1 echo [2/6] WARNING: seed-india-catalog returned non-zero exit code. >> "%LOG_FILE%"
powershell -NoProfile -Command "$parts=@(); foreach($p in @('packages\database\prisma\schema.prisma','packages\database\src\seed.ts','packages\database\src\seed-india-catalog.ts')){ if(Test-Path $p){ $parts += (Get-Item $p).LastWriteTimeUtc.Ticks.ToString() } }; $migs=Get-ChildItem 'packages\database\prisma\migrations' -Directory -ErrorAction SilentlyContinue | Sort-Object Name; $parts += ('m:' + $migs.Count + ':' + ($migs | Select-Object -Last 1).Name); ($parts -join '|') | Set-Content '%DB_STAMP_FILE%'" >nul 2>&1

:step3_build
:: 3. Build production artifacts if missing, stale, or --rebuild was passed
set "NEEDS_BUILD=0"
if /i "%REBUILD_FLAG%"=="--rebuild" set "NEEDS_BUILD=1"
if not exist "packages\contracts\dist\index.js" set "NEEDS_BUILD=1"
if not exist "packages\contracts\dist\classes.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\index.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\assignments.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\classes.js" set "NEEDS_BUILD=1"
if not exist "apps\api\dist\routes\classes\management-routes.js" set "NEEDS_BUILD=1"
if not exist "apps\web\.next\BUILD_ID" set "NEEDS_BUILD=1"
if "%NEEDS_BUILD%"=="1" goto :run_build
powershell -NoProfile -Command "$apiDist=(Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc; $webBuild=(Get-Item 'apps\web\.next\BUILD_ID').LastWriteTimeUtc; $cut=[DateTime]::new([Math]::Min($apiDist.Ticks,$webBuild.Ticks)); $newer=Get-ChildItem -Recurse -File apps\api\src,apps\web\src,apps\web\public\images,packages\contracts\src,packages\auth\src,packages\database\src,packages\database\prisma,packages\storage\src,packages\config\src,packages\ingest\src -Include *.ts,*.tsx,*.css,*.prisma,*.jpg,*.png -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTimeUtc -gt $cut } | Select-Object -First 1; if ($newer) { exit 0 } else { exit 1 }" >nul 2>&1
if errorlevel 1 (
    echo [3/6] Build artifacts up to date. >> "%LOG_FILE%"
    goto :step4_ai
)

:run_build
echo [3/6] Stopping stale API/Web processes if running before rebuilding... >> "%LOG_FILE%"
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3010,4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"
echo [3/6] Building workspace packages, API, and Next.js web app... >> "%LOG_FILE%"
call npm run build >> "%LOG_FILE%" 2>&1
if errorlevel 1 (
    set "FAIL_MSG=[3/6] ERROR: npm run build failed. Check build output above."
    goto :fail
)

:step4_ai
:: 4. Repair moved Python AI editable path, auto-create/heal .venv & start FastAPI AI Service on port 8010
if exist "services\ai\.venv\Lib\site-packages\__editable__.smartcampus_ai_service-0.1.0.pth" (
    echo %~dp0services\ai> "services\ai\.venv\Lib\site-packages\__editable__.smartcampus_ai_service-0.1.0.pth"
)
where python >nul 2>&1
set "HAS_SYSTEM_PYTHON=%ERRORLEVEL%"
if not exist "services\ai\.venv\Scripts\python.exe" if "%HAS_SYSTEM_PYTHON%"=="0" (
    echo [4/6] Creating Python AI virtual environment... >> "%LOG_FILE%"
    python -m venv "services\ai\.venv" >> "%LOG_FILE%" 2>&1
)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8010/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if not errorlevel 1 (
    echo [4/6] Python AI Service already healthy on 8010. >> "%LOG_FILE%"
    goto :step5_api
)
echo [4/6] Starting Python AI Service on 127.0.0.1:8010... >> "%LOG_FILE%"
if exist "services\ai\.venv\Scripts\python.exe" goto :start_ai_venv
if "%HAS_SYSTEM_PYTHON%"=="0" goto :start_ai_sys
echo [4/6] WARNING: Optional AI service skipped because Python is unavailable. >> "%LOG_FILE%"
goto :step5_api

:start_ai_venv
set "AI_DEPS_OK=0"
if /i not "%REBUILD_FLAG%"=="--rebuild" if exist "var\logs\ai.deps.stamp" (
    powershell -NoProfile -Command "$cur=if(Test-Path 'services\ai\pyproject.toml'){(Get-Item 'services\ai\pyproject.toml').LastWriteTimeUtc.Ticks.ToString()}else{'0'}; $old=(Get-Content 'var\logs\ai.deps.stamp' -Raw -ErrorAction SilentlyContinue).Trim(); if($cur -eq $old){ exit 0 } else { exit 1 }" >nul 2>&1
    if not errorlevel 1 set "AI_DEPS_OK=1"
)
if "%AI_DEPS_OK%"=="0" (
    "services\ai\.venv\Scripts\python.exe" -c "import docx, openpyxl, pypdf, pptx, fastapi, uvicorn, rapidocr_onnxruntime" >nul 2>&1
    if errorlevel 1 (
        echo [4/6] Installing Python AI dependencies in .venv... >> "%LOG_FILE%"
        "services\ai\.venv\Scripts\python.exe" -m pip install -q -e "%~dp0services\ai" >> "%LOG_FILE%" 2>&1
    )
    if not errorlevel 1 powershell -NoProfile -Command "if(Test-Path 'services\ai\pyproject.toml'){(Get-Item 'services\ai\pyproject.toml').LastWriteTimeUtc.Ticks.ToString() | Set-Content 'var\logs\ai.deps.stamp'}" >nul 2>&1
)
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%~dp0services\ai\.venv\Scripts\python.exe' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8010' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\ai.log' -RedirectStandardError '%~dp0var\logs\ai.err.log'"
goto :step5_api

:start_ai_sys
python -c "import docx, openpyxl, pypdf, pptx, fastapi, uvicorn" >nul 2>&1
if errorlevel 1 (
    echo [4/6] Installing Python AI dependencies... >> "%LOG_FILE%"
    python -m pip install -q -e "%~dp0services\ai" >> "%LOG_FILE%" 2>&1
)
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'python' -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8010' -WorkingDirectory '%~dp0services\ai' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\ai.log' -RedirectStandardError '%~dp0var\logs\ai.err.log'"

:step5_api
:: 5. Start Node/Express API Server on port 4010 hidden in background
if not exist "apps\api\dist\index.js" (
    set "FAIL_MSG=[5/6] ERROR: Missing apps\api\dist\index.js after build."
    goto :fail
)
set "API_NEEDS_START=0"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:4010/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    set "API_NEEDS_START=1"
    goto :launch_api
)
powershell -NoProfile -Command "$m=if(Test-Path 'apps\api\dist\index.js'){(Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc.Ticks.ToString()}else{''}; $run=if(Test-Path 'var\logs\api.mtime'){Get-Content 'var\logs\api.mtime' -Raw}else{''}; if($m.Trim() -ne $run.Trim()){ Get-NetTCPConnection -LocalPort 4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }; exit 0 } else { exit 1 }" >nul 2>&1
if not errorlevel 1 set "API_NEEDS_START=1"

:launch_api
if "%API_NEEDS_START%"=="0" (
    echo [5/6] Node API Server already healthy on 4010. >> "%LOG_FILE%"
    goto :step6_web
)
echo [5/6] Starting Node API Server on 127.0.0.1:4010... >> "%LOG_FILE%"
powershell -NoProfile -Command "if(Test-Path 'apps\api\dist\index.js'){ (Get-Item 'apps\api\dist\index.js').LastWriteTimeUtc.Ticks.ToString() | Set-Content 'var\logs\api.mtime' }" >nul 2>&1
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList 'dist/index.js' -WorkingDirectory '%~dp0apps\api' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\api.log' -RedirectStandardError '%~dp0var\logs\api.err.log'"

:step6_web
:: 6. Start Next.js Web App on port 3010 hidden in background
if not exist "apps\web\.next\BUILD_ID" (
    set "FAIL_MSG=[6/6] ERROR: Missing apps\web\.next\BUILD_ID after build."
    goto :fail
)
set "WEB_NEEDS_START=0"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3010/api/version' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if errorlevel 1 (
    set "WEB_NEEDS_START=1"
    goto :launch_web
)
powershell -NoProfile -Command "$bid=if(Test-Path 'apps\web\.next\BUILD_ID'){Get-Content 'apps\web\.next\BUILD_ID' -Raw}else{''}; $run=if(Test-Path 'var\logs\web.build_id'){Get-Content 'var\logs\web.build_id' -Raw}else{''}; if($bid.Trim() -ne $run.Trim()){ Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }; exit 0 } else { exit 1 }" >nul 2>&1
if not errorlevel 1 set "WEB_NEEDS_START=1"

:launch_web
if "%WEB_NEEDS_START%"=="0" (
    echo [6/6] Next.js Web App already healthy on 3010. >> "%LOG_FILE%"
    goto :wait_health
)
echo [6/6] Starting Next.js Web App on localhost:3010... >> "%LOG_FILE%"
if exist "apps\web\.next\BUILD_ID" copy /Y "apps\web\.next\BUILD_ID" "var\logs\web.build_id" >nul 2>&1
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'node' -ArgumentList '..\..\node_modules\next\dist\bin\next','start','-p','3010' -WorkingDirectory '%~dp0apps\web' -WindowStyle Hidden -RedirectStandardOutput '%~dp0var\logs\web.log' -RedirectStandardError '%~dp0var\logs\web.err.log'"

:wait_health
powershell -NoProfile -Command "for ($i=0; $i -lt 90; $i++) { $coreOk=$false; try { $b=Invoke-WebRequest 'http://127.0.0.1:4010/health' -UseBasicParsing -TimeoutSec 1; $c=Invoke-WebRequest 'http://127.0.0.1:3010/api/version' -UseBasicParsing -TimeoutSec 1; if ($b.StatusCode -eq 200 -and $c.StatusCode -eq 200) { $coreOk=$true } } catch {}; if ($coreOk) { $aiUp=$false; try { $a=Invoke-WebRequest 'http://127.0.0.1:8010/health' -UseBasicParsing -TimeoutSec 1; if ($a.StatusCode -eq 200) { $aiUp=$true } } catch {}; Add-Content '%LOG_FILE%' $(if($aiUp){'ALL_SERVICES_HEALTHY'}else{'CORE_SERVICES_HEALTHY - AI warming'}); exit 0 }; Start-Sleep -Milliseconds 300 }; Add-Content '%LOG_FILE%' 'TIMEOUT_WAITING_FOR_HEALTH'; exit 1" >nul 2>&1
if errorlevel 1 (
    set "FAIL_MSG=Startup timed out waiting for Web or API health."
    goto :fail
)
exit /b 0

:fail
echo %FAIL_MSG% >> "%LOG_FILE%"
echo %FAIL_MSG% > "var\logs\startup.error"
exit /b 1
