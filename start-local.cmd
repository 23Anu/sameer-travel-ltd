@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found on PATH. Install Node.js 22.13 or newer, then reopen this file.
  pause
  exit /b 1
)
echo Starting Sameer Travel Staff Portal...
echo A second window will show the server status. Keep that window open.
start "Sameer Travel Staff Server" cmd /k "cd /d ""%CD%"" && node --env-file-if-exists=.env server.mjs"
timeout /t 4 /nobreak >nul
start "" "http://127.0.0.1:4173"
echo If the browser shows an error, read the server window for the startup message.
pause
