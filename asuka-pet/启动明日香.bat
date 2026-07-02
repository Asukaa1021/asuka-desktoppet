@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  🦾 明日香桌面精灵 启动中...
echo.
start "" /B "%~dp0node_modules\.bin\electron.cmd" "%~dp0"
echo   ✓ 明日香已到达桌面！
echo.
echo   关闭方法: 右键明日香 → 退出
echo   或者在任务管理器结束 Electron
echo.
timeout /t 3 >nul
