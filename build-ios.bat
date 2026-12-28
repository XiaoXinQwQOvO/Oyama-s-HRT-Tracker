@echo off
setlocal
for /f "tokens=2 delims=:" %%P in ('chcp') do set "previousCP=%%P"
chcp 65001 >nul
pushd "%~dp0"

set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker-main\mobile"
set "TMP=%TEMP%"
set "NODE_COMPILE_CACHE=%TEMP%\node-cache"
set "npm_config_cache=%TEMP%\npm-cache"
if not exist "%TEMP%\" mkdir "%TEMP%"

echo 正在打包 iOS 未签名 IPA
if not exist "node_modules\vite" (
    call npm.cmd ci --include=dev --no-audit --no-fund
    if errorlevel 1 goto finish
)

node "%~dp0mobile\ios.mjs"

:finish
set "result=%errorlevel%"
if "%result%"=="0" (
    echo iOS 未签名 IPA 打包完成
    echo 输出目录 "%~dp0release"
) else (
    echo iOS 未签名 IPA 打包失败，退出码为 %result%
)
popd
echo 按任意键关闭窗口
pause >nul
chcp %previousCP% >nul
exit /b %result%
