@echo off
title OSINT//GLOBUS
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt. Bitte installieren: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --no-audit --no-fund
call npm run update
start "" http://localhost:8080
call npm start
