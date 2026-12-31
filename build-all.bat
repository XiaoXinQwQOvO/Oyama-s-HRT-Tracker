@echo off
setlocal
for /f "tokens=2 delims=:" %%P in ('chcp') do set "previousCP=%%P"
chcp 65001 >nul
pushd "%~dp0"

set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker\build-all"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "npm_config_cache=%TEMP%\npm-cache"
set "NODE_COMPILE_CACHE=%TEMP%\node-cache"
set "XDG_CACHE_HOME=%TEMP%\cache"
if not exist "%TEMP%\" mkdir "%TEMP%"

if not exist "node_modules\@tauri-apps\cli\tauri.js" (
    call npm.cmd ci --include=dev --no-audit --no-fund
    if errorlevel 1 goto finish
)
echo 正在并行构建 Linux x64 服务端、Android、iOS、macOS 和 Windows
node scripts\build-all.mjs

:finish
set "result=%errorlevel%"
if "%result%"=="0" (
    echo 五个平台的构建已完成，输出目录 "%~dp0release"
) else (
    echo 构建失败，版本号未递增。请查看上方错误后重试
)
popd
if /i not "%~1"=="--no-pause" pause
chcp %previousCP% >nul
exit /b %result%
