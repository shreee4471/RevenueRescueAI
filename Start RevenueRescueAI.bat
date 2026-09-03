@echo off
setlocal
title Revenue Rescue AI
set "ROOT=%~dp0"

echo.
echo  ============================================================
echo    REVENUE RESCUE AI  -  AI-powered revenue recovery
echo  ============================================================
echo.

REM ---- Already running? Just open the browser --------------------------
curl -s --fail -o NUL http://localhost:4000/api/health 2>NUL
if not errorlevel 1 (
  echo   App is already running. Opening it in your browser...
  start "" http://localhost:4000
  ping -n 3 127.0.0.1 >nul
  exit /b 0
)

echo   Checking setup...

REM ---- First run: install server dependencies ---------------------------
if not exist "%ROOT%server\node_modules" (
  echo   Installing server dependencies ^(first run only^)...
  pushd "%ROOT%server"
  call npm install --no-audit --no-fund
  if errorlevel 1 (popd & goto :error)
  popd
)

REM ---- First run: build the web app if needed ---------------------------
if not exist "%ROOT%client\dist\index.html" (
  echo   Building the web app ^(first run only^)...
  if not exist "%ROOT%client\node_modules" (
    pushd "%ROOT%client"
    call npm install --no-audit --no-fund
    if errorlevel 1 (popd & goto :error)
    popd
  )
  pushd "%ROOT%client"
  call npm run build
  if errorlevel 1 (popd & goto :error)
  popd
)

REM ---- First run: generate data and train the model ---------------------
if not exist "%ROOT%data\model.json" (
  echo   Generating transaction corpus and training the recovery model...
  echo   ^(first run only, takes about a minute^)
  pushd "%ROOT%server"
  call node scripts\seed.js
  if errorlevel 1 (popd & goto :error)
  call node scripts\train.js
  if errorlevel 1 (popd & goto :error)
  popd
)

echo   Starting server...
echo.
echo   The app will open in your browser in a few seconds.
echo   KEEP THIS WINDOW OPEN while using the app.
echo   To quit: close this window or press Ctrl+C.
echo.

REM ---- Open the browser shortly after the server comes up ---------------
start "" /B cmd /c "ping -n 5 127.0.0.1 >nul && start http://localhost:4000"

REM ---- Run the server in this window (window = app) ---------------------
title Revenue Rescue AI  -  RUNNING (keep this window open)
pushd "%ROOT%server"
node index.js
popd
goto :end

:error
echo.
echo   ============================================================
echo     SOMETHING WENT WRONG. Read the message above this box.
echo     Common fixes:
echo       - Is Node.js installed? https://nodejs.org
echo       - Run "Reset Demo Data.bat" for a fresh start
echo   ============================================================
echo.
pause

:end
endlocal
