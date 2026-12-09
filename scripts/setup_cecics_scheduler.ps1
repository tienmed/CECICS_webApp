<#
.SYNOPSIS
  Install or auto-clean the 4 CECICS scheduled tasks using Single Scheduler Host policy.
  - On primaryHost (scripts/scheduler_host.json): register 4 silent wscript.exe tasks.
  - On any other host: automatically delete all 4 CECICS_* tasks to prevent duplicate emails.
#>
param(
  [switch]$ForceClaimPrimary
)

$ErrorActionPreference = "Stop"
$scriptDir = $PSScriptRoot
$repoDir = Split-Path -Parent $scriptDir
$cfgPath = Join-Path $scriptDir "scheduler_host.json"

if (-not (Test-Path $cfgPath)) {
  throw "Config file not found: $cfgPath"
}

$cfg = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$currentHost = $env:COMPUTERNAME

if ($ForceClaimPrimary -and ($cfg.primaryHost -ne $currentHost)) {
  $cfg.primaryHost = $currentHost
  $cfg.updatedAt = (Get-Date).ToString("yyyy-MM-ddTHH:mm:sszzz")
  $cfg | ConvertTo-Json -Depth 4 | Set-Content -Path $cfgPath -Encoding UTF8
  Write-Output "[OK] Switched primaryHost to: $currentHost"
}

$taskNames = @(
  "CECICS_EOffice_DailyReport",
  "CECICS_EmailSchedule_Crawl_T567",
  "CECICS_SimulationDigest_Weekly",
  "CECICS_EmailSchedule_Preview_Sun"
)

if ($currentHost -ine $cfg.primaryHost) {
  Write-Output "[GUARD] Current host ($currentHost) is NOT primaryHost ($($cfg.primaryHost))."
  foreach ($tn in $taskNames) {
    $existing = Get-ScheduledTask -TaskName $tn -ErrorAction SilentlyContinue
    if ($existing) {
      Unregister-ScheduledTask -TaskName $tn -Confirm:$false
      Write-Output "  -> Deleted duplicate task on secondary host: $tn"
    }
  }
  Write-Output "[OK] Cleaned up CECICS tasks on secondary host $currentHost."
  exit 0
}

# Pin scripts locally on OneDrive to avoid cloud-only 0x8007016A errors
try {
  & attrib -U +P "$scriptDir\*.bat" 2>$null
  & attrib -U +P "$scriptDir\*.vbs" 2>$null
  & attrib -U +P "$scriptDir\scheduler_host.json" 2>$null
} catch {}

$vbsPath = Join-Path $scriptDir "run_hidden_task.vbs"
$wscriptExe = "wscript.exe"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -WakeToRun `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30)

$taskDefs = @(
  @{
    Name        = "CECICS_EOffice_DailyReport"
    Bat         = "run_eoffice_daily_report.bat"
    Trigger     = (New-ScheduledTaskTrigger -Daily -At "07:00")
    Description = "CECICS: Daily E-Office 24h notification report at 07:00 (primaryHost only)"
  },
  @{
    Name        = "CECICS_EmailSchedule_Crawl_T567"
    Bat         = "run_email_schedule_crawl_t567.bat"
    Trigger     = (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Thursday,Friday,Saturday -At "17:00")
    Description = "CECICS: Incoming email schedule crawler at 17:00 Thu-Fri-Sat"
  },
  @{
    Name        = "CECICS_SimulationDigest_Weekly"
    Bat         = "run_simulation_digest.bat"
    Trigger     = (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At "08:00")
    Description = "CECICS: Weekly Clinical Simulation Digest at 08:00 Saturday"
  },
  @{
    Name        = "CECICS_EmailSchedule_Preview_Sun"
    Bat         = "run_email_schedule_preview_sun.bat"
    Trigger     = (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At "08:00")
    Description = "CECICS: Sunday schedule preview email at 08:00 Sunday"
  }
)

foreach ($td in $taskDefs) {
  $action = New-ScheduledTaskAction `
    -Execute $wscriptExe `
    -Argument "//B //NoLogo `"$vbsPath`" `"$($td.Bat)`"" `
    -WorkingDirectory $repoDir

  Register-ScheduledTask `
    -TaskName $td.Name `
    -Action $action `
    -Trigger $td.Trigger `
    -Principal $principal `
    -Settings $settings `
    -Description $td.Description `
    -Force | Out-Null

  Write-Output "[OK] Registered: $($td.Name)"
}
