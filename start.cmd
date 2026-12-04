@echo off
rem Double-click to start Cubicle Chaos.
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js fehlt. Bitte von https://nodejs.org installieren.
  pause
  exit /b 1
)
if not exist node_modules call npm install || (pause & exit /b 1)
call npm start
pause
