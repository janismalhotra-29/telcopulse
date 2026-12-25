@echo off
rem Double-click this file to start TelcoPulse.
title TelcoPulse
cd /d "%~dp0"

netstat -ano | findstr /R /C:":8002 .*LISTENING" >nul
if not errorlevel 1 (
  echo TelcoPulse, or another program, is already using port 8002.
  echo To load new changes, close the other TelcoPulse window and run this file again.
  start "" http://localhost:8002
  pause
  exit /b
)

if not exist "venv\Scripts\python.exe" (
  echo First start: installing the libraries. This takes a few minutes.
  python -m venv venv
  if errorlevel 1 goto failed
  "venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
)

echo Starting TelcoPulse. Your browser opens in a few seconds.
echo Keep this window open while you use it. Close it to stop.
start "" /min cmd /c "timeout /t 10 /nobreak >nul & start http://localhost:8002"
"venv\Scripts\python.exe" -m uvicorn src.app:app --port 8002

:failed
echo.
echo TelcoPulse has stopped. If you see an error above, take a screenshot of it.
pause
