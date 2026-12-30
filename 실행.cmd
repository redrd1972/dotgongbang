@echo off
setlocal enabledelayedexpansion
set "PAGE=%~dp0dist\index.html"
if not exist "%PAGE%" (
  echo dist\index.html not found. Run "npm run build" first.
  pause
  exit /b 1
)
set "URL=file:///%PAGE:\=/%"
set "URL=!URL: =%%20!"
set "URL=!URL:#=%%23!"
for %%B in (
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
) do if exist %%B (
  start "" %%B --app="!URL!"
  exit /b 0
)
start "" "%PAGE%"
