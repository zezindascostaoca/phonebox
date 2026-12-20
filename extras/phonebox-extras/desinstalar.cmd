@echo off
chcp 65001 >nul
rem um programa sem janela so mostra o texto passando por outro comando
"%~dp0phonebox-extras.exe" remover | findstr "^"
pause
