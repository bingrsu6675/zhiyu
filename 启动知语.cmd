@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" goto missing
if not exist "dist\index.html" call npm.cmd run build
if not exist "data\catalog.sqlite" (
 .venv\Scripts\python.exe extract.py
 if errorlevel 1 goto missing
 .venv\Scripts\python.exe import_data.py
 if errorlevel 1 goto missing
)
.venv\Scripts\python.exe app.py --open
if errorlevel 1 pause
exit /b
:missing
echo See README.md for setup.
pause
