@echo off
cd /d "%~dp0"
if exist "runtime\python.exe" (
  "runtime\python.exe" install.py --remove
) else (
  python install.py --remove
)
echo.
pause
