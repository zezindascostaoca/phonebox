@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/zezindascostaoca/phonebox/main/extras/audio-flow/instalar-tudo.ps1 | iex"
pause
