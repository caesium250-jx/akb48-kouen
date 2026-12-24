@echo off
setlocal
chcp 65001 >nul
title AKB48 API Check
pushd "%~dp0" || exit /b 1
echo.
echo  AKB48 官网接口测试（只读）
echo  正在检查匿名会话、成员和日历，请稍候。
echo.
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto :missing
node.exe "scripts\check-api.js" --report
set "result=%errorlevel%"
echo.
if "%result%"=="0" echo 两项检查均已通过。可双击“更新公演数据.bat”同步。
if not "%result%"=="0" echo 请查看上方结果。本次测试不会更改日程和成员数据。
goto :end

:missing
echo 未找到 Node.js 22 或更高版本。请安装后重新运行。
echo https://nodejs.org/
set "result=1"

:end
popd
if /i not "%~1"=="--no-pause" pause
exit /b %result%
