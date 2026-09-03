@echo off
title Reset Demo Data
echo.
echo  ============================================================
echo    RESET DEMO DATA
echo  ============================================================
echo.
echo   This erases ALL progress: actions taken, batch sweeps,
echo   live incidents - and regenerates a fresh 90-day dataset
echo   with a newly trained model.
echo.
echo   Press Ctrl+C to cancel, or
pause

pushd "%~dp0server"
echo.
echo   Generating fresh dataset...
call node scripts\seed.js
if errorlevel 1 (popd & goto :error)
echo.
echo   Training recovery model...
call node scripts\train.js
if errorlevel 1 (popd & goto :error)
popd

echo.
echo   ============================================================
echo     DONE. Fresh data is ready.
echo     Start the app with "Start RevenueRescueAI.bat"
echo   ============================================================
echo.
pause
goto :eof

:error
echo.
echo   Reset failed - read the message above.
pause
