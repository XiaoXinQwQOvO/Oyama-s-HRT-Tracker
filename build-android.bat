@echo off
setlocal
for /f "tokens=2 delims=:" %%P in ('chcp') do set "previousCP=%%P"
chcp 65001 >nul
pushd "%~dp0"

set "TEMP=E:\agent临时文件\Oyama-s-HRT-Tracker-main\mobile"
set "TMP=%TEMP%"
set "ANDROID_USER_HOME=%TEMP%\android-home"
set "NODE_COMPILE_CACHE=%TEMP%\node-cache"
set "npm_config_cache=%TEMP%\npm-cache"
if not exist "%TEMP%\" mkdir "%TEMP%"

echo 正在打包 Android APK
if not exist "node_modules\vite" (
    call npm.cmd ci --include=dev --no-audit --no-fund
    if errorlevel 1 goto finish
)

if not defined HRT_KEYSTORE if not defined HRT_STORE_PASS (
    set "HRT_SIGNING_CREDENTIAL=%~dp0..\SaltDX\.signing\SaltDXMobile\android.credential.xml"
)

node "%~dp0mobile\android.mjs"

:finish
set "result=%errorlevel%"
if "%result%"=="0" (
    echo Android APK 打包完成
    echo 输出目录 "%~dp0release"
) else (
    echo Android APK 打包失败，退出码为 %result%
)
popd
echo 按任意键关闭窗口
pause >nul
chcp %previousCP% >nul
exit /b %result%
