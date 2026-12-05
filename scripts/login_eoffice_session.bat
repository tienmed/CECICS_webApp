@echo off
chcp 65001 >nul
setlocal
set "REPO_DIR=%~dp0.."
cd /d "%REPO_DIR%"
python -u "scripts\eoffice_daily_report.py" --login
pause
endlocal
