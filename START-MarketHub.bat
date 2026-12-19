@echo off
title MarketHub - Marketing Department
cd /d "%~dp0"

rem Find Node.js even when this window's PATH does not list it yet
where node >nul 2>nul || if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul || if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
where node >nul 2>nul || if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
where node >nul 2>nul || if exist "%APPDATA%\nvm\nodejs\node.exe" set "PATH=%APPDATA%\nvm\nodejs;%PATH%"

where node >nul 2>nul || goto nonode

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)" || goto oldnode

echo Starting MarketHub... Keep this window open while you use the app.
start "" http://localhost:3000
node --no-warnings server.js
pause
exit /b

:nonode
echo.
echo  Node.js was not found on this computer.
echo  1. The Node.js download page will open now. Download the "LTS" version and install it (Next, Next, Install).
echo  2. Restart the computer (or sign out and back in).
echo  3. Double-click START-MarketHub.bat again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b

:oldnode
echo.
node -v
echo  This Node.js version is too old. MarketHub needs Node.js 22.5 or newer.
echo  Install the current "LTS" version from the page that opens now, then run this file again.
echo.
start "" https://nodejs.org/en/download
pause
exit /b
