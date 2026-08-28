@echo off
setlocal

title SQLManager - Database Manager & Visualizer
echo ===================================================================
echo   SQLManager - Database Manager & Visualizer
echo   MSSQL, PostgreSQL, MySQL, Oracle, SQLite Support Enabled
echo ===================================================================
echo.

:: Check if virtual environment directory exists
if not exist "venv\Scripts\python.exe" (
    echo [Launcher] Virtual environment "venv" not found or incomplete.
    echo [Launcher] Initializing environment setup...
    call Install.bat
    if errorlevel 1 (
        echo [ERROR] Environment setup failed. Cannot launch SQLManager.
        pause
        exit /b 1
    )
)

echo [Launcher] Starting SQLManager on http://127.0.0.1:8000 ...
echo [Launcher] Press Ctrl+C in this console to stop the server.
echo.

.\venv\Scripts\python.exe run.py
if errorlevel 1 (
    echo.
    echo [Launcher Warning] venv execution returned error code.
    echo [Launcher] Attempting fallback to system python...
    python run.py
)

echo.
echo ===================================================================
echo   SQLManager server has stopped.
echo ===================================================================
pause
