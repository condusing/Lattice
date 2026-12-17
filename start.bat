@echo off
setlocal
cd /d "%~dp0"
title Lattice - Local Windows server
echo.
echo Checking dependencies...
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js was not found. Lattice needs Node.js 20 or newer.
  echo Download Node.js LTS from https://nodejs.org/ and install it, then try again.
  echo On a managed computer, ask your administrator if installation is blocked.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo ERROR: Node.js 20 or newer is required. Please update Node.js.
  pause
  exit /b 1
)
if not exist "launch.cjs" (
  echo ERROR: launch.cjs was not found. Extract the entire ZIP before starting.
  pause
  exit /b 1
)
call "%~dp0install-holehe.bat"
echo.
node launch.cjs
set "LATTICE_EXIT=%ERRORLEVEL%"
echo.
if not "%LATTICE_EXIT%"=="0" echo Lattice could not start or stopped with an error. See the message above.
echo This window can now be closed.
pause
exit /b %LATTICE_EXIT%
