@echo off
rem ringfall render pack: double-click to turn the episode file + song in this folder into a video.
rem You can also drag the episode .json and/or the song onto this file.
setlocal
title Render reel
if exist "%~dp0kit\render.ps1" goto run
echo.
echo  The "kit" folder is missing next to this file.
echo  Unzip the whole download first: right-click the .zip file, choose "Extract All",
echo  then open the new folder and double-click "Render reel" there.
echo.
pause
exit /b 1

:run
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0kit\render.ps1" %*
set "RC=%ERRORLEVEL%"
rem render.ps1 waits for a key itself and exits 0 (done) or 3 (failed, message shown); anything else means
rem PowerShell could not run it, so keep the window open
if "%RC%"=="0" exit /b 0
if "%RC%"=="3" exit /b 3
echo.
echo  PowerShell could not run kit\render.ps1 (code %RC%).
if not "%RINGFALL_NO_PAUSE%"=="1" pause
exit /b %RC%
