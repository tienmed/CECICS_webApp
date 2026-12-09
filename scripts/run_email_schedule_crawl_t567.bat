@echo off
REM =========================================================================
REM CECICS Incoming Email Schedule Crawler (Thu / Fri / Sat - 17:00)
REM Cào email lịch phòng / giảng đường gửi đến để chốt lịch tuần kế tiếp
REM =========================================================================
setlocal
call "%~dp0guard_primary_scheduler.bat"
if errorlevel 1 exit /b 0
set "REPO_DIR=%~dp0.."
cd /d "%REPO_DIR%"
if not exist "data" mkdir "data"
call npx tsx scripts/email_schedule_cron.ts --mode=crawl >> "data\email_schedule_cron.log" 2>&1
endlocal
