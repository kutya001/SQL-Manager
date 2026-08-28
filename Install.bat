@echo off
setlocal enabledelayedexpansion

title SQLManager - Dependency Installer & Environment Setup
echo ===================================================================
echo   SQLManager - Dependency Installer & Environment Setup
echo ===================================================================
echo.

:: 1. Detect Python
set PYTHON_CMD=
py -3.12 --version >nul 2>&1
if not errorlevel 1 (
    set PYTHON_CMD=py -3.12
) else (
    py -3.11 --version >nul 2>&1
    if not errorlevel 1 (
        set PYTHON_CMD=py -3.11
    ) else (
        py --version >nul 2>&1
        if not errorlevel 1 (
            set PYTHON_CMD=py
        ) else (
            python --version >nul 2>&1
            if not errorlevel 1 (
                set PYTHON_CMD=python
            )
        )
    )
)

if "%PYTHON_CMD%"=="" (
    echo [ERROR] Python is not installed or not found in system PATH.
    echo Please install Python 3.10+ from https://www.python.org/
    echo.
    pause
    exit /b 1
)

echo [1/4] Python detected:
%PYTHON_CMD% --version
echo.

:: 2. Create Virtual Environment
if not exist "venv" (
    echo [2/4] Creating virtual environment [venv]...
    %PYTHON_CMD% -m venv venv
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment.
        pause
        exit /b 1
    )
) else (
    echo [2/4] Virtual environment [venv] already exists. Reusing...
)
echo.

:: 3. Upgrade pip and install requirements
echo [3/4] Installing dependencies from requirements.txt...
.\venv\Scripts\python.exe -m pip install --upgrade pip --quiet --trusted-host pypi.org --trusted-host files.pythonhosted.org

.\venv\Scripts\python.exe -m pip install -r requirements.txt --trusted-host pypi.org --trusted-host files.pythonhosted.org
if errorlevel 1 (
    echo.
    echo [WARNING] Some dependencies failed to install. Retrying core packages...
    .\venv\Scripts\python.exe -m pip install fastapi uvicorn sqlalchemy psycopg2-binary pymysql oracledb cryptography
)
echo.

:: 4. Verify Installation
echo [4/4] Verifying installation...
.\venv\Scripts\python.exe -c "import fastapi, uvicorn, sqlalchemy; print('Core packages verified successfully!')"
if errorlevel 1 (
    echo [ERROR] Verification failed. Please check the error logs above.
    pause
    exit /b 1
)

echo.
echo ===================================================================
echo   [SUCCESS] Setup completed successfully!
echo   Run start.bat to launch SQLManager.
echo ===================================================================
echo.
pause
