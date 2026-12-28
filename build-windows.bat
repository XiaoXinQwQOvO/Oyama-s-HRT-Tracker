@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"

set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker-main\windows"
set "TMP=%TEMP%"
set "VITE_API_ORIGIN=https://hrt.mtf.quest"
set "npm_config_cache=%TEMP%\npm-cache"
set "CARGO_HOME=%TEMP%\cargo"
set "LOCALAPPDATA=%TEMP%\local"
if not exist "%TEMP%\" mkdir "%TEMP%"

echo 正在构建 Windows 客户端和 MSI 安装包...
call npm.cmd ci --include=dev --no-audit --no-fund && call npm.cmd run tauri:build -- --bundles msi
set "result=%errorlevel%"

popd
pause
exit /b %result%
