@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   ============================================
echo    Install local free AI model (Ollama)
echo   ============================================
echo.
echo   Downloads about 1.66 GB + a model.
echo   You can close this window and rerun later:
echo   the download resumes where it stopped.
echo.
python install_ollama.py %*
echo.
pause