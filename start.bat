@echo off
title Database Schema Visualizer
echo ===================================================
echo   Database Schema Visualizer Launcher
echo   MSSQL ^& SQLite Support Enabled
echo ===================================================
echo.

:: Check if virtual environment directory exists
if not exist "venv" (
    echo [Launcher] Virtual environment "venv" not found.
    echo [Launcher] Checking for Python in the system...
    
    python --version >nul 2>&1
    if errorlevel 1 (
        echo [ERROR] Python is not installed or not added to PATH.
        echo [ERROR] Please install Python 3.8+ and try again.
        echo.
        pause
        exit /b 1
    )
    
    echo [Launcher] Creating virtual environment...
    python -m venv venv
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment.
        echo.
        pause
        exit /b 1
    )
    
    echo [Launcher] Installing dependencies from requirements.txt...
    .\venv\Scripts\python.exe -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [ERROR] Failed to install dependencies.
        echo.
        pause
        exit /b 1
    )
    echo [Launcher] Setup complete!
    echo.
)

echo Activating virtual environment and starting server...
echo.
.\venv\Scripts\python.exe run.py
if errorlevel 1 (
    echo.
    echo [Launcher] Trying system Python because venv execution failed...
    python run.py
)

echo.
echo Server has shut down.
pause
