@echo off
cd /d "%~dp0"
if not exist ".pid" (
  echo Not running.
  pause
  exit /b
)
set /p PID=<".pid"
taskkill /F /PID %PID%
del /Q ".pid" 2>nul
echo Stopped.
pause
