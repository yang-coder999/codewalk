@echo off
rem 启动 codewalk：用 pythonw 起，不留黑窗口
cd /d "%~dp0"
if exist "codewalk.pyw" (
  start "" pythonw "codewalk.pyw"
  exit /b 0
)
echo 没找到 codewalk.pyw
pause