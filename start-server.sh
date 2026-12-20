#!/bin/sh
cd "$(dirname "$0")"
URL="http://127.0.0.1:8765/minicad.html"
echo "MiniCAD: $URL"
echo "Проекты сохраняются в папку «сохранение»."
echo "Журнал работы: «логи проекта/minicad.log» (очищается при запуске)."
if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 & fi
exec python3 server.py
