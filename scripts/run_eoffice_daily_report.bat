@echo off
chcp 65001 >nul
REM =========================================================================
REM CECICS E-Office Daily Notification HTML Report Runner (07:00 AM Daily)
REM Tu dong cao E-Office 24h, doc & tom tat PDF tam roi xoa file,
REM xuat HTML, gui email tu cecics@pnt.edu.vn -> tienmed@gmail.com,
REM va xoa vinh vien email da gui trong ca Sent & Trash.
REM =========================================================================
setlocal
call "%~dp0guard_primary_scheduler.bat"
if errorlevel 1 exit /b 0
set "REPO_DIR=%~dp0.."
cd /d "%REPO_DIR%"
if not exist "public\reports" mkdir "public\reports"
python "scripts\eoffice_daily_report.py" --hours=24 --to=tienmed@gmail.com >> "public\reports\eoffice_daily_cron.log" 2>&1
endlocal
