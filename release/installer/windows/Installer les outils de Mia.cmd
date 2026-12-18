@echo off
rem Double-clic : installe les outils de Mia (sans droit administrateur).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-tools.ps1" %*
echo.
pause
