@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"

set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker-main"
set "TMP=%TEMP%"
set "npm_config_cache=%TEMP%\npm-cache"
if not exist "%TEMP%\" mkdir "%TEMP%"

echo 正在安装依赖并构建 Linux x64 单文件...
call npm.cmd ci --include=dev --no-audit --no-fund && call npm.cmd run build:linux-x64
set "result=%errorlevel%"

popd
pause
exit /b %result%
