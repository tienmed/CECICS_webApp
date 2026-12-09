@echo off
REM =========================================================================
REM CECICS Single-Host Scheduler Guard
REM Chi cho phep chay tren may chu lich chinh khai bao trong scheduler_host.json.
REM Neu phat hien chay tren may khac: tu dong XOA toan bo 4 task CECICS_* tren
REM may do va dung ngay (exit /b 99) de ngan chan gui trung email.
REM =========================================================================
setlocal EnableExtensions
set "SCRIPT_DIR=%~dp0"
set "REPO_DIR=%SCRIPT_DIR%.."
set "CFG_FILE=%SCRIPT_DIR%scheduler_host.json"

if not exist "%CFG_FILE%" (
  echo [GUARD] Khong tim thay scheduler_host.json - cho phep tiep tuc.
  exit /b 0
)

set "PRIMARY_HOST="
for /f "usebackq tokens=2 delims=:," %%A in (`findstr /i "primaryHost" "%CFG_FILE%"`) do set "RAW_HOST=%%A"
if not defined RAW_HOST goto :no_host
set "PRIMARY_HOST=%RAW_HOST: =%"
set "PRIMARY_HOST=%PRIMARY_HOST:"=%"
if "%PRIMARY_HOST%"=="" goto :no_host
if /I "%COMPUTERNAME%"=="%PRIMARY_HOST%" exit /b 0
goto :unauthorized

:no_host
echo [GUARD] Khong doc duoc primaryHost - dung an toan.
exit /b 99

:unauthorized

REM May khong phai may chu lich chinh -> tu dong xoa 4 task CECICS_*
schtasks /Delete /TN "CECICS_EOffice_DailyReport" /F >nul 2>&1
schtasks /Delete /TN "CECICS_EmailSchedule_Crawl_T567" /F >nul 2>&1
schtasks /Delete /TN "CECICS_SimulationDigest_Weekly" /F >nul 2>&1
schtasks /Delete /TN "CECICS_EmailSchedule_Preview_Sun" /F >nul 2>&1

if not exist "%REPO_DIR%\public\reports" mkdir "%REPO_DIR%\public\reports"
echo [%DATE% %TIME%] [GUARD] Chan chay tren may "%COMPUTERNAME%" (may chu chinh: "%PRIMARY_HOST%"). Da tu dong xoa 4 task CECICS_* tren may "%COMPUTERNAME%".>> "%REPO_DIR%\public\reports\scheduler_guard.log"
exit /b 99
