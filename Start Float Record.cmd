@echo off
setlocal
if not exist "%~dp0Start Float Record.lnk" (
  node "%~dp0desktop\build-launcher.cjs"
  if errorlevel 1 exit /b 1
)
start "" "%~dp0Start Float Record.lnk"
exit /b 0
