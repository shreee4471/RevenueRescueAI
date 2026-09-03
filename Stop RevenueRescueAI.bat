@echo off
title Stop Revenue Rescue AI
echo.
echo  Stopping Revenue Rescue AI...
set "FOUND=0"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :4000 ^| findstr LISTENING') do (
  taskkill /pid %%p /t /f >nul 2>&1
  set "FOUND=1"
)
if "%FOUND%"=="1" (
  echo   Server stopped.
) else (
  echo   Server is not running.
)
echo.
ping -n 3 127.0.0.1 >nul
