@echo off
setlocal
pushd "%~dp0"

if "%PORT%"=="" set "PORT=3000"

where node >nul 2>&1
if errorlevel 1 (
  echo [NEXUS] ERROR: Node.js is not installed or not in PATH.
  popd
  exit /b 1
)

if not exist "node_modules" (
  echo [NEXUS] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [NEXUS] ERROR: npm install failed.
    popd
    exit /b 1
  )
)

if not exist "dist\server\index.js" (
  echo [NEXUS] Building NEXUS client and server...
  call npm run build
  if errorlevel 1 (
    echo [NEXUS] ERROR: Build failed.
    popd
    exit /b 1
  )
) else if not exist "dist\client\index.html" (
  echo [NEXUS] Building NEXUS client...
  call npm run build
  if errorlevel 1 (
    echo [NEXUS] ERROR: Build failed.
    popd
    exit /b 1
  )
)

set "NEXUS_HEALTH_URL=http://127.0.0.1:%PORT%/api/health"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri $env:NEXUS_HEALTH_URL -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 (
  echo [NEXUS] Already running at http://localhost:%PORT%
  if not "%NEXUS_NO_OPEN%"=="1" (
    start "" "http://localhost:%PORT%"
  )
  popd
  exit /b 0
)

if not exist "data" mkdir "data"

set "NEXUS_ENTRY=%CD%\dist\server\index.js"
set "NEXUS_WORKDIR=%CD%"
set "NEXUS_OUT_LOG=%CD%\data\nexus.out.log"
set "NEXUS_ERR_LOG=%CD%\data\nexus.err.log"

echo [NEXUS] Starting local server on http://127.0.0.1:%PORT% ...
powershell -NoProfile -Command "Start-Process -FilePath 'node' -ArgumentList ('\"' + $env:NEXUS_ENTRY + '\"') -WorkingDirectory $env:NEXUS_WORKDIR -WindowStyle Hidden -RedirectStandardOutput $env:NEXUS_OUT_LOG -RedirectStandardError $env:NEXUS_ERR_LOG"
if errorlevel 1 (
  echo [NEXUS] ERROR: Failed to launch NEXUS server process.
  popd
  exit /b 1
)

powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(15); while ((Get-Date) -lt $deadline) { try { $r = Invoke-WebRequest -Uri $env:NEXUS_HEALTH_URL -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1" >nul 2>&1
if errorlevel 1 (
  echo [NEXUS] ERROR: Server did not become healthy within 15 seconds.
  echo [NEXUS] Check logs: "%CD%\data\nexus.err.log"
  popd
  exit /b 1
)

echo [NEXUS] Running at http://localhost:%PORT%
if not "%NEXUS_NO_OPEN%"=="1" (
  start "" "http://localhost:%PORT%"
)

popd
exit /b 0
