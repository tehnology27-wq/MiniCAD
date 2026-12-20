@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "URL=http://127.0.0.1:8765/minicad.html"
set "PY="
where python >nul 2>nul
if not errorlevel 1 set "PY=python"
if not defined PY (
  where py >nul 2>nul
  if not errorlevel 1 set "PY=py -3"
)
if not defined PY (
  echo Python не найден. Установите Python 3.8+ и повторите запуск.
  pause
  exit /b 1
)
echo Запускаю MiniCAD: %URL%
echo Журнал работы: %~dp0логи проекта\minicad.log
start "MiniCAD server" cmd /k "%PY% server.py"
timeout /t 3 >nul
echo.
echo Если браузер не открылся автоматически, откройте вручную:
echo %URL%
echo.
echo Окно сервера закрывать нельзя, пока работаете с программой.
pause
