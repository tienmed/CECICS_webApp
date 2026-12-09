@echo off
REM =========================================================================
REM CECICS Sunday Schedule Preview Email for CN. Pham Nguyen Tuong Van (08:00)
REM Tổng hợp kết quả cào T5-T6-T7 và gửi email xem trước cho vanpnt@pnt.edu.vn
REM =========================================================================
setlocal
call "%~dp0guard_primary_scheduler.bat"
if errorlevel 1 exit /b 0
set "REPO_DIR=%~dp0.."
cd /d "%REPO_DIR%"
if not exist "data" mkdir "data"
call npx tsx scripts/email_schedule_cron.ts --mode=send-preview >> "data\email_schedule_cron.log" 2>&1
endlocal
