@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/zezindascostaoca/phonebox/main/extras/phonebox-extras/instalar-tudo.ps1 | iex"
pause
