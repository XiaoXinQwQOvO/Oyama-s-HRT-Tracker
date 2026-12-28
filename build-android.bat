@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker-main\mobile"
set "TMP=%TEMP%"
set "ANDROID_USER_HOME=%TEMP%\android-home"
set "NODE_COMPILE_CACHE=%TEMP%\node-cache"
set "npm_config_cache=%TEMP%\npm-cache"
if not exist "%TEMP%" mkdir "%TEMP%"
if not exist node_modules\vite call npm.cmd ci --include=dev --no-audit --no-fund
node mobile\android.mjs
set "result=%errorlevel%"
popd
pause
exit /b %result%
