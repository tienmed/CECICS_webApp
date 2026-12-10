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
REM Buoc 1: Dong bo tat ca 6 thu muc E-Office trong 24h qua vao data\eoffice_proposals.json (khong gui email)
python "scripts\eoffice_daily_report.py" --all-folders --hours=24 --dry-run --output="public\reports\eoffice_all_folders_24h.html" >> "public\reports\eoffice_daily_cron.log" 2>&1
REM Buoc 2: Cao Thong bao 24h qua, tom tat PDF tam roi xoa, xuat HTML & gui email bao cao hang ngay
python "scripts\eoffice_daily_report.py" --hours=24 --to=tienmed@gmail.com >> "public\reports\eoffice_daily_cron.log" 2>&1
endlocal
