@echo off
title Packing Project
echo ===================================================
echo   SQLManager Project Packager
echo ===================================================
echo.
echo Packing project to SQLManager_Release.zip (excluding venv)...

:: Run PowerShell script to compress files excluding venv and other build artifacts
powershell -Command "Get-ChildItem -Path . -Exclude venv,*.zip,*.rar,*.tar.gz,.git,.agents,.gemini,*.db-journal,*.log | Compress-Archive -DestinationPath SQLManager_Release.zip -Force"
if errorlevel 1 (
    echo.
    echo [ERROR] Failed to pack the project.
    pause
    exit /b 1
)

echo.
echo ===================================================
echo   [SUCCESS] Project successfully packed!
echo   Archive created: SQLManager_Release.zip
echo ===================================================
echo.
pause
