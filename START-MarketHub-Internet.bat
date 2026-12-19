@echo off
title MarketHub - Internet link
cd /d "%~dp0"

rem ---- Node.js (same search as START-MarketHub.bat) ----
where node >nul 2>nul || if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul || if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
where node >nul 2>nul || (echo Node.js was not found. Run START-MarketHub.bat first for help installing it. & pause & exit /b)

rem ---- cloudflared (free Cloudflare Tunnel tool) ----
set TRIED=
:findcf
where cloudflared >nul 2>nul || if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "PATH=%ProgramFiles(x86)%\cloudflared;%PATH%"
where cloudflared >nul 2>nul || if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "PATH=%ProgramFiles%\cloudflared;%PATH%"
where cloudflared >nul 2>nul || if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"
where cloudflared >nul 2>nul && goto run
if defined TRIED goto nocf
set TRIED=1
echo.
echo  Installing Cloudflare Tunnel (cloudflared) - one time only. Click "Yes" if Windows asks.
echo.
winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
goto findcf

:run
echo.
echo  Starting the dashboard in a second window (keep it open)...
start "MarketHub dashboard" cmd /k node --no-warnings server.js
timeout /t 3 /nobreak >nul
echo.
echo  ================================================================
echo   In a few seconds a link like  https://something.trycloudflare.com
echo   appears below. Send THAT link to the team.
echo   - Keep this window AND the dashboard window open.
echo   - The link changes every time you start this file.
echo   - Accounts that still use the first password must change it
echo     on the office network before they can sign in from outside.
echo  ================================================================
echo.
cloudflared tunnel --no-autoupdate --url http://localhost:3000
pause
exit /b

:nocf
echo.
echo  Cloudflare Tunnel could not be installed automatically.
echo  1. The download page opens now - download "cloudflared-windows-amd64.msi" and install it.
echo  2. Run START-MarketHub-Internet.bat again.
start "" https://github.com/cloudflare/cloudflared/releases/latest
pause
