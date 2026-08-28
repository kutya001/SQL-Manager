@echo off
setlocal

title Installing Dependencies and Verification
echo ===================================================
echo   SQLManager Installer ^& Verifier
echo ===================================================
echo.

:: 1. Check Python installation
set PYTHON_CMD=
py -3.12 --version >nul 2>&1
if not errorlevel 1 (
    set PYTHON_CMD=py -3.12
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

if "%PYTHON_CMD%"=="" (
    echo [ERROR] Python is not installed or not in PATH.
    echo Please install Python 3.10+ from https://www.python.org/
    echo.
    pause
    exit /b 1
)

echo [1/4] Python detected (%PYTHON_CMD%):
%PYTHON_CMD% --version
echo.

:: 2. Remove old venv
if exist "venv" (
    echo [INFO] Removing existing venv ^(to ensure correct Python version^)...
    rmdir /s /q venv
)

:: Create venv
echo [2/4] Creating virtual environment [venv]...
%PYTHON_CMD% -m venv venv
if errorlevel 1 (
    echo [ERROR] Failed to create virtual environment.
    echo.
    pause
    exit /b 1
)
echo.

:: 3. Install dependencies
echo [3/4] Installing core packages...

.\venv\Scripts\python.exe -m pip install --upgrade pip --trusted-host pypi.org --trusted-host files.pythonhosted.org >nul 2>&1

if errorlevel 1 (
    echo [WARNING] Failed to upgrade pip. Continuing...
)

.\venv\Scripts\python.exe -m pip install fastapi==0.111.0 uvicorn==0.30.1 sqlalchemy==2.0.31 --trusted-host pypi.org --trusted-host files.pythonhosted.org

if errorlevel 1 (
    echo.
    echo ===================================================
    echo   [ERROR] Failed to install core python packages!
    echo ===================================================
    echo.
    pause
    exit /b 1
)

:: pyodbc
echo.
echo [3.5/4] Installing pyodbc...

.\venv\Scripts\python.exe -m pip install pyodbc==5.1.0 --trusted-host pypi.org --trusted-host files.pythonhosted.org >nul 2>&1

if errorlevel 1 (
    set PYODBC_STATUS=FAIL
    echo [WARNING] pyodbc installation failed!
) else (
    set PYODBC_STATUS=SUCCESS
    echo [SUCCESS] pyodbc installed successfully!
)
echo.

:: 4. Verify
echo [4/4] Verifying installation...

if "%PYODBC_STATUS%"=="SUCCESS" (
    .\venv\Scripts\python.exe -c "import fastapi, uvicorn, sqlalchemy, pyodbc"
) else (
    .\venv\Scripts\python.exe -c "import fastapi, uvicorn, sqlalchemy"
)

if errorlevel 1 (
    echo [ERROR] Verification failed.
    pause
    exit /b 1
)

echo.
echo ===================================================
echo   [SUCCESS] Setup completed!
echo ===================================================
echo.

pause
