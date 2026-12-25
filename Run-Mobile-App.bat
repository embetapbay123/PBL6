@echo off
chcp 65001 >nul
title PBL6 Market - Android
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-mobile-app.ps1" %*
set "APP_EXIT=%ERRORLEVEL%"
echo.
pause
exit /b %APP_EXIT%
