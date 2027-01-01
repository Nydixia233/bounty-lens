@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  pause
  exit /b 1
)
if not exist "_build\js\release\build\bounty_lens.js" (
  moon build --target js --release
  if errorlevel 1 (
    echo Please install the MoonBit toolchain or use the bundled build.
    pause
    exit /b 1
  )
)
node main.mjs
set "result=%errorlevel%"
if "%result%"=="1" (
  pause
  exit /b 1
)
if exist "dist\board.html" start "" "dist\board.html"
exit /b %result%
