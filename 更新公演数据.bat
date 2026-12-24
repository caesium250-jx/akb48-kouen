@echo off
setlocal
chcp 65001 >nul
title AKB48 Theater Update
pushd "%~dp0" || exit /b 1
echo.
echo  AKB48 剧场日程与成员更新
echo  -----------------------
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto :missing
node.exe "scripts\build-data.js" --recent
set "result=%errorlevel%"
echo.
if "%result%"=="0" echo 更新完成。打开日程页或按 Ctrl+F5 刷新。
if not "%result%"=="0" echo 更新失败。请检查网络连接和上方错误信息。
goto :end

:missing
echo 未找到 Node.js 22 或更高版本。请安装后重新运行。
echo https://nodejs.org/
set "result=1"

:end
popd
if /i not "%~1"=="--no-pause" pause
exit /b %result%
