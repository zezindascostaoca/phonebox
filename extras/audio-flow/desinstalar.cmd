@echo off
where node >nul 2>nul || (echo Instale o Node.js 22 ou mais novo: https://nodejs.org & pause & exit /b 1)
chcp 65001 >nul
node "%~dp0uninstall.mjs"
pause
