@echo off
setlocal

title SQLManager - Release Builder & Packager
echo ===================================================================
echo   SQLManager - Release Builder & Packager
echo ===================================================================
echo.

:: 1. Check for PyInstaller and build executable
set PYINSTALLER_CMD=
if exist ".\venv\Scripts\pyinstaller.exe" (
    set PYINSTALLER_CMD=.\venv\Scripts\pyinstaller.exe
) else (
    pyinstaller --version >nul 2>&1
    if not errorlevel 1 (
        set PYINSTALLER_CMD=pyinstaller
    )
)

if not "%PYINSTALLER_CMD%"=="" (
    echo [1/2] Building standalone executable with PyInstaller...
    %PYINSTALLER_CMD% --noconfirm run.spec
    if errorlevel 1 (
        echo [WARNING] PyInstaller compilation encountered issues. Proceeding with packaging...
    ) else (
        echo [SUCCESS] Executable built at dist/run.exe
    )
) else (
    echo [INFO] PyInstaller not found. Skipping .exe compilation.
)
echo.

:: 2. Packaging to release archive
echo [2/2] Packing release archive to SQLManager_Release.zip...
powershell -Command "Get-ChildItem -Path . -Exclude venv,build,*.zip,*.rar,*.tar.gz,.git,.agents,.gemini,*.db,*.db-journal,*.log,__pycache__ | Compress-Archive -DestinationPath SQLManager_Release.zip -Force"
if errorlevel 1 (
    echo [ERROR] Failed to compress release package.
    pause
    exit /b 1
)

echo.
echo ===================================================================
echo   [SUCCESS] SQLManager packaged successfully!
echo   Output archive: SQLManager_Release.zip
echo ===================================================================
echo.
pause
