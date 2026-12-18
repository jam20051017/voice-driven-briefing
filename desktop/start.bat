@echo off
cd /d "%~dp0"
if exist "runtime\python.exe" (
  "runtime\python.exe" app.py %*
) else (
  python app.py %*
)
