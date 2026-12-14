@echo off
where pwsh >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  pwsh -NoProfile -File "%~dp0scripts\Prepare-Local.ps1" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Prepare-Local.ps1" %*
)
if %ERRORLEVEL% NEQ 0 (
  echo Setup failed. Check the message above.
) else (
  echo Setup complete. Run Start-BSS.bat to launch the demo.
)
pause
