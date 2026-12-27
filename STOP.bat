@echo off
setlocal
pushd "%~dp0"

if "%PORT%"=="" set "PORT=3000"

if exist "data\nexus.pid" (
  for /f "usebackq delims=" %%P in ("data\nexus.pid") do (
    if not "%%P"=="" if not "%%P"=="0" (
      taskkill /PID %%P /T /F >nul 2>&1
    )
  )
  del /f /q "data\nexus.pid" >nul 2>&1
)

for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:"127\.0\.0\.1:%PORT% .*LISTENING"') do (
  if not "%%P"=="" if not "%%P"=="0" (
    taskkill /PID %%P /T /F >nul 2>&1
  )
)

echo [NEXUS] Stopped (port %PORT%).
popd
exit /b 0
