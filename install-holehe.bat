@echo off
setlocal
cd /d "%~dp0"
set "HPY=%~dp0.lattice-holehe\Scripts\python.exe"
if exist "%~dp0.lattice-holehe\installed.txt" if exist "%HPY%" (
  "%HPY%" -I -c "import importlib, importlib.metadata as m, os; from holehe.modules.programing.github import github; from holehe.modules.music.spotify import spotify; from holehe.modules.social_media.twitter import twitter; importlib.import_module('cffi') if os.name == 'nt' else None; assert m.version('holehe') == '1.61' and m.version('httpx') == '0.28.1'" >nul 2>nul
  if errorlevel 1 goto install
  "%HPY%" -I -m pip check >nul 2>nul
  if errorlevel 1 goto install
  goto ready
)
:install
set "PYLAUNCH=py -3"
where py >nul 2>nul
if errorlevel 1 (
  where python >nul 2>nul
  if errorlevel 1 goto missing
  set "PYLAUNCH=python"
)
%PYLAUNCH% -c "import sys; sys.exit(0 if sys.version_info >= (3,11,5) else 1)" >nul 2>nul
if errorlevel 1 goto missing
if not exist "%HPY%" (
  echo Creating Lattice's local Holehe environment...
  %PYLAUNCH% -m venv "%~dp0.lattice-holehe"
  if errorlevel 1 goto failed
)
echo Installing pinned Holehe packages from the bundled offline files...
"%HPY%" -I -m pip install --force-reinstall --no-index --find-links "%~dp0vendor\holehe\wheels" --require-hashes -r "%~dp0vendor\holehe\requirements.lock"
if errorlevel 1 goto failed
"%HPY%" -I -m pip check
if errorlevel 1 goto failed
"%HPY%" -I -c "import importlib, importlib.metadata as m, os; from holehe.modules.programing.github import github; from holehe.modules.music.spotify import spotify; from holehe.modules.social_media.twitter import twitter; importlib.import_module('cffi') if os.name == 'nt' else None; assert m.version('holehe') == '1.61' and m.version('httpx') == '0.28.1'" >nul 2>nul
if errorlevel 1 goto failed
:ready
>"%~dp0.lattice-holehe\installed.txt" echo cffi-win-20261111
echo Holehe setup is ready. Email checks remain opt-in.
exit /b 0
:missing
echo WARNING: Holehe needs Python 3.11.5 or newer, available as py or python.
echo Install Python from python.org and run start.bat again. Lattice will start without Holehe.
exit /b 1
:failed
echo WARNING: Holehe installation failed. Lattice will start without it.
echo Check Python and pip; remove the .lattice-holehe folder to retry setup if necessary.
exit /b 1
