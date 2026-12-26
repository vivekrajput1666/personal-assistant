@echo off
title My Assistant
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js from https://nodejs.org first. & pause & exit /b 1)
if not exist node_modules (
  echo First run: installing...
  call npm install || (pause & exit /b 1)
)
if not exist .env copy .env.example .env >nul
node src/index.js
pause
