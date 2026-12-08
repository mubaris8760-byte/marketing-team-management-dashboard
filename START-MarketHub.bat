@echo off
title MarketHub - Marketing Department
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download the LTS version from https://nodejs.org & pause & exit /b)
echo Starting MarketHub... Keep this window open while you use the app.
start "" http://localhost:3000
node --no-warnings server.js
pause
