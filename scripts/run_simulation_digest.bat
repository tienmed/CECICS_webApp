@echo off
REM =========================================================================
REM CECICS Clinical Simulation Weekly Digest - Headless Runner
REM Tự động kích hoạt lúc 8:00 AM sáng Thứ 7 hàng tuần
REM =========================================================================
setlocal
call "%~dp0guard_primary_scheduler.bat"
if errorlevel 1 exit /b 0
set "REPO_DIR=%~dp0.."
cd /d "%REPO_DIR%"
if not exist "public\digests" mkdir "public\digests"
call npx tsx scripts/simulation_digest_cron.ts >> "public\digests\digest_cron.log" 2>&1
endlocal
