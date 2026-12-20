@echo off
chcp 65001 >nul
rem um programa sem janela so mostra o texto passando por outro comando
"%~dp0phonebox-extras.exe" instalar | findstr "^"
start "" "%~dp0phonebox-extras.exe"
pause
