@echo off
setlocal
cd /d "%~dp0"

set "LOG_DIR=%~dp0logs"
set "LOG_FILE=%LOG_DIR%\server.log"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 20.9 or newer, then run this file again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm was not found. Reinstall Node.js with npm, then run this file again.
  pause
  exit /b 1
)

if not exist "node_modules\next\package.json" (
  echo Dependencies are missing. Installing with npm ci...
  echo [%date% %time%] Dependencies missing; running npm ci.>>"%LOG_FILE%"
  call npm ci >>"%LOG_FILE%" 2>&1
  if errorlevel 1 (
    echo Dependency installation failed. See logs\server.log
    echo [%date% %time%] npm ci failed with exit code %ERRORLEVEL%.>>"%LOG_FILE%"
    pause
    exit /b 1
  )
)

echo Preparing localhost-only demo security settings...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Prepare Local Demo.ps1"
if errorlevel 1 (
  echo Could not prepare local demo security settings. See logs\server.log
  pause
  exit /b 1
)

echo Hospital website launcher started.
echo The demo will be available at http://127.0.0.1:3000 on this computer only.
echo Output and restart notices append to logs\server.log
echo Press Ctrl+C in this window to stop.

:preflight
powershell.exe -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 1 }"
if not errorlevel 1 goto build
echo Port 3000 is already in use. Close the other server window, then try again.
echo [%date% %time%] Startup stopped: port 3000 is already in use.>>"%LOG_FILE%"
pause
exit /b 1

:build
echo Building the website for a stable local demo...
echo [%date% %time%] Building the production demo.>>"%LOG_FILE%"
call npm run build >>"%LOG_FILE%" 2>&1
if errorlevel 1 (
  echo The website build failed. See logs\server.log for details.
  echo [%date% %time%] Build failed; server was not started.>>"%LOG_FILE%"
  pause
  exit /b 1
)

:restart
echo [%date% %time%] Starting the Next.js production server.>>"%LOG_FILE%"
if defined BROWSER_OPENED goto runserver
set "BROWSER_OPENED=1"
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Open Demo Browser.ps1"

:runserver
echo [%date% %time%] Starting the loopback-only production server.>>"%LOG_FILE%"
call npm run start -- --hostname 127.0.0.1 >>"%LOG_FILE%" 2>&1
set "SERVER_EXIT=%ERRORLEVEL%"
echo [%date% %time%] Server exited with code %SERVER_EXIT%; restarting in 5 seconds.>>"%LOG_FILE%"
echo Server stopped with code %SERVER_EXIT%. Rebuilding and retrying in 5 seconds...
timeout /t 5 /nobreak >nul
goto build
