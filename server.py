#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Мини-сервер MiniCAD: открывает программу, сохраняет проекты и ведёт журнал.

Запуск:  python server.py  (или start-server.bat в Windows)
Адрес:   http://127.0.0.1:8765/minicad.html

Журнал работы пишется в папку «логи проекта» (файл minicad.log).
При каждом запуске сервера папка журнала очищается.
"""
import base64
import binascii
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
SAVE_DIR = os.path.join(ROOT, "сохранение")
LOG_DIR = os.path.join(ROOT, "логи проекта")
LOG_FILE = os.path.join(LOG_DIR, "minicad.log")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765

LOG_LOCK = threading.Lock()


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


def reset_logs(reason="запуск"):
    """Очищает папку журнала и создаёт новый файл с заголовком."""
    with LOG_LOCK:
        try:
            os.makedirs(LOG_DIR, exist_ok=True)
            for name in os.listdir(LOG_DIR):
                path = os.path.join(LOG_DIR, name)
                try:
                    if os.path.isdir(path) and not os.path.islink(path):
                        shutil.rmtree(path, ignore_errors=True)
                    else:
                        os.remove(path)
                except OSError as exc:  # noqa: PERF203
                    print("Не удалось удалить старый журнал %s: %s" % (name, exc))
            with open(LOG_FILE, "w", encoding="utf-8", newline="\n") as f:
                f.write("# Журнал MiniCAD\n")
                f.write("# Создан: %s (%s)\n" % (now_str(), reason))
                f.write("# Формат: дата | уровень | сообщение | данные\n")
        except Exception as exc:  # noqa: BLE001
            print("Не удалось очистить журнал: %s" % exc)
    return LOG_FILE


def log_line(level, message, data=None):
    """Добавляет одну строку в журнал (потокобезопасно)."""
    line = "%s | %s | %s" % (now_str(), level, message)
    if data not in (None, ""):
        try:
            extra = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
        except Exception:  # noqa: BLE001
            extra = str(data)
        line += " | " + extra.replace("\n", " ")[:4000]
    try:
        with LOG_LOCK:
            os.makedirs(LOG_DIR, exist_ok=True)
            with open(LOG_FILE, "a", encoding="utf-8", newline="\n") as f:
                f.write(line + "\n")
    except Exception as exc:  # noqa: BLE001
        print("Не удалось записать журнал: %s" % exc)
    return line


def append_lines(lines):
    """Добавляет готовые строки от браузера."""
    clean = []
    for item in lines:
        text = str(item).replace("\r", " ").strip()
        if text:
            clean.append(text[:4000])
    if not clean:
        return 0
    try:
        with LOG_LOCK:
            os.makedirs(LOG_DIR, exist_ok=True)
            with open(LOG_FILE, "a", encoding="utf-8", newline="\n") as f:
                for text in clean:
                    f.write(text + "\n")
    except Exception as exc:  # noqa: BLE001
        print("Не удалось дописать журнал: %s" % exc)
        return 0
    return len(clean)


def read_log():
    try:
        with LOG_LOCK:
            with open(LOG_FILE, "r", encoding="utf-8", errors="replace") as f:
                return f.read()
    except OSError:
        return ""


def safe_name(name):
    name = str(name or "detal.json").strip().replace("\\", "_").replace("/", "_")
    name = re.sub(r'[<>:"|?*\x00-\x1f]', "_", name)
    name = name.strip(". ") or "detal.json"
    if not name.lower().endswith(".json"):
        name += ".json"
    return name[:120]


# ---------- Агент MiniCAD через локальный OpenCode (Termux/ПК) ----------

AI_LOCK = threading.Lock()          # один запуск OpenCode за раз: телефон не перегружаем
AI_STATE_LOCK = threading.Lock()
AI_CACHE = {"models": [], "ts": 0.0}
AI_MODELS_TTL = 300
AI_TIMEOUT = 300
AI_MAX_IMAGE = 6 * 1024 * 1024
AI_MAX_PROMPT = 24000
MODEL_RE = re.compile(r"^[A-Za-z0-9._\-]+/[A-Za-z0-9._\-~:#@/+]+$")
ANSI_RE = re.compile(r"\x1b\[[0-9;:]*[A-Za-z]")


class AiBusy(Exception):
    pass


class AiTimeout(Exception):
    pass


def valid_model_name(model):
    """Имя модели OpenCode вида provider/model#variant; без шелл-метасимволов."""
    if not isinstance(model, str):
        return False
    model = model.strip()
    if not (3 <= len(model) <= 140) or model.startswith(("-", "/")) or ".." in model:
        return False
    return bool(MODEL_RE.match(model))


def parse_models_output(text):
    models = []
    for line in str(text or "").splitlines():
        line = line.strip()
        if line and MODEL_RE.match(line) and valid_model_name(line):
            models.append(line)
    return models


def build_opencode_cmd(exe, model, prompt, image_path):
    cmd = [exe, "run", "-m", model, "--archived", "--title", "MiniCAD agent"]
    if image_path:
        cmd += ["-f", image_path]
    cmd.append(prompt)
    return cmd


def extract_run_text(text):
    return ANSI_RE.sub("", str(text or "")).strip()


def decode_image_payload(obj):
    """Картинка от браузера: dataURL-строка или {'data': b64, 'mime': ...}. -> (bytes, ext) | None"""
    img = obj.get("image") if isinstance(obj, dict) else None
    if img is None:
        return None
    mime = "image/png"
    if isinstance(img, dict):
        raw = img.get("data") or img.get("b64") or ""
        mime = str(img.get("mime") or img.get("type") or mime)
    else:
        raw = str(img)
        m = re.match(r"data:([^;,]+);base64,(.*)$", raw, re.S)
        if m:
            mime = m.group(1)
            raw = m.group(2)
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg",
           "image/webp": "webp", "image/gif": "gif"}.get(mime, "png")
    try:
        data = base64.b64decode(re.sub(r"\s+", "", raw), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("картинка не является корректным base64") from exc
    if not data or len(data) > AI_MAX_IMAGE:
        raise ValueError("картинка пустая или больше 6 МБ")
    return data, ext


def opencode_exe():
    return shutil.which("opencode")


def list_opencode_models():
    """Модели из `opencode models` (кэш 5 минут). Возвращает (models, error|None)."""
    with AI_STATE_LOCK:
        fresh = AI_CACHE.get("models") or []
        if fresh and time.time() - AI_CACHE.get("ts", 0) < AI_MODELS_TTL:
            return fresh, None
    exe = opencode_exe()
    if not exe:
        return [], "opencode не найден в PATH сервера. Запустите MiniCAD на машине с OpenCode (Termux/ПК) или выберите другой источник ИИ."
    try:
        proc = subprocess.run([exe, "models"], capture_output=True, text=True, timeout=30)
    except Exception as exc:  # noqa: BLE001
        return [], "не удалось выполнить opencode models: %s" % exc
    models = parse_models_output(proc.stdout)
    if not models:
        return [], "opencode models не вернул ни одной модели (код %s)" % proc.returncode
    with AI_STATE_LOCK:
        AI_CACHE["models"] = models
        AI_CACHE["ts"] = time.time()
    return models, None


def run_opencode_agent(model, prompt, image):
    """Запуск выбранной модели OpenCode в пустом временном каталоге.
    image: (bytes, ext) | None. Возвращает (текст ответа, миллисекунды)."""
    if not AI_LOCK.acquire(blocking=False):
        raise AiBusy("агент OpenCode уже работает — дождитесь предыдущего ответа")
    tmpdir = tempfile.mkdtemp(prefix="minicad-ai-")
    started = time.time()
    try:
        exe = opencode_exe()
        if not exe:
            raise FileNotFoundError("opencode не найден в PATH сервера")
        image_path = None
        if image:
            image_path = os.path.join(tmpdir, "image." + image[1])
            with open(image_path, "wb") as f:
                f.write(image[0])
        cmd = build_opencode_cmd(exe, model, prompt, image_path)
        try:
            proc = subprocess.run(cmd, cwd=tmpdir, capture_output=True, text=True,
                                  timeout=AI_TIMEOUT, env=dict(os.environ))
        except subprocess.TimeoutExpired as exc:
            raise AiTimeout("OpenCode не ответил за %d секунд" % AI_TIMEOUT) from exc
        text = extract_run_text(proc.stdout)
        if not text:
            tail = extract_run_text(proc.stderr)[-500:]
            raise RuntimeError("OpenCode завершился без ответа (код %s): %s" % (proc.returncode, tail))
        return text, int((time.time() - started) * 1000)
    finally:
        AI_LOCK.release()
        shutil.rmtree(tmpdir, ignore_errors=True)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    # ---------- служебное ----------
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def send_json(self, code, obj):
        self.send_text(code, json.dumps(obj, ensure_ascii=False), "application/json; charset=utf-8")

    def send_text(self, code, text, ctype="text/plain; charset=utf-8"):
        data = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def read_body(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return ""
        return self.rfile.read(length).decode("utf-8", errors="replace")

    # ---------- GET ----------
    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/ai/health":
            with AI_STATE_LOCK:
                cached = len(AI_CACHE.get("models") or [])
            self.send_json(200, {"ok": True, "opencode": bool(opencode_exe()), "models_cached": cached})
            return
        if parsed.path == "/api/ai/models":
            models, err = list_opencode_models()
            if err and not models:
                self.send_json(503, {"ok": False, "error": err, "models": []})
            else:
                self.send_json(200, {"ok": True, "models": models, "source": "opencode models"})
            return
        if parsed.path == "/exists":
            q = parse_qs(parsed.query)
            name = safe_name(q.get("name", [""])[0])
            exists = os.path.isfile(os.path.join(SAVE_DIR, name))
            self.send_text(200, "1" if exists else "0")
            return
        if parsed.path in ("/log", "/log/"):
            self.send_text(200, read_log())
            return
        if parsed.path in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/minicad.html")
            self.end_headers()
            return
        super().do_GET()

    # ---------- POST ----------
    def do_POST(self):
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            if path == "/save":
                self.handle_save()
            elif path == "/log":
                self.handle_log()
            elif path == "/log/reset":
                self.handle_log_reset()
            elif path == "/api/ai/opencode":
                self.handle_ai_opencode()
            else:
                self.send_text(404, "Not found")
        except Exception as exc:  # noqa: BLE001
            log_line("ОШИБКА", "сервер: исключение при обработке " + path, {"ошибка": str(exc)})
            self.send_text(500, "Ошибка сервера: %s" % exc)

    def handle_save(self):
        body = self.read_body()
        obj = json.loads(body)
        name = safe_name(obj.get("name"))
        data = obj.get("data")
        if not isinstance(data, str) or not data.strip():
            raise ValueError("empty data")
        os.makedirs(SAVE_DIR, exist_ok=True)
        target = os.path.join(SAVE_DIR, name)
        with open(target, "w", encoding="utf-8", newline="\n") as f:
            f.write(data)
        log_line("СИСТЕМА", "проект сохранён на диск", {
            "файл": name, "байт": len(data.encode("utf-8")), "папка": SAVE_DIR
        })
        print("Сохранение: %s" % target)
        self.send_text(200, "Сохранено: " + name)

    def handle_ai_opencode(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length > AI_MAX_IMAGE * 2 + 1024 * 1024:
            self.send_json(413, {"ok": False, "error": "тело запроса слишком велико"})
            return
        try:
            obj = json.loads(self.read_body() or "{}")
        except Exception:  # noqa: BLE001
            self.send_json(400, {"ok": False, "error": "ожидался JSON {model, prompt, image?}"})
            return
        model = str(obj.get("model") or "").strip()
        prompt = str(obj.get("prompt") or "").strip()
        if not valid_model_name(model):
            self.send_json(400, {"ok": False, "error": "Укажите корректную модель вида provider/model (список: кнопка «Список моделей» или opencode models)"})
            return
        if not prompt or len(prompt) > AI_MAX_PROMPT:
            self.send_json(400, {"ok": False, "error": "Пустой промпт или длиннее %d символов" % AI_MAX_PROMPT})
            return
        try:
            image = decode_image_payload(obj)
        except ValueError as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})
            return
        try:
            text, ms = run_opencode_agent(model, prompt, image)
        except AiBusy as exc:
            self.send_json(409, {"ok": False, "error": str(exc)})
            return
        except AiTimeout as exc:
            log_line("ОШИБКА", "агент OpenCode: тайм-аут", {"модель": model})
            self.send_json(504, {"ok": False, "error": str(exc)})
            return
        except FileNotFoundError as exc:
            self.send_json(503, {"ok": False, "error": str(exc)})
            return
        except Exception as exc:  # noqa: BLE001
            log_line("ОШИБКА", "агент OpenCode: сбой запуска", {"модель": model, "ошибка": str(exc)[:300]})
            self.send_json(502, {"ok": False, "error": str(exc)[:500]})
            return
        log_line("СИСТЕМА", "агент OpenCode выполнен", {
            "модель": model, "мс": ms, "картинка": bool(image), "символов_ответа": len(text)})
        self.send_json(200, {"ok": True, "model": model, "text": text, "ms": ms})

    def handle_log(self):
        body = self.read_body()
        lines = None
        try:
            obj = json.loads(body)
            if isinstance(obj, dict):
                lines = obj.get("lines")
            elif isinstance(obj, list):
                lines = obj
        except Exception:  # noqa: BLE001
            lines = [body]
        if lines is None:
            lines = [body]
        if isinstance(lines, str):
            lines = lines.splitlines()
        if not isinstance(lines, list):
            lines = [str(lines)]
        count = append_lines(lines)
        self.send_text(200, "ok %d" % count)

    def handle_log_reset(self):
        body = self.read_body()
        reason = "новый сеанс"
        try:
            obj = json.loads(body) if body.strip() else {}
            if isinstance(obj, dict) and obj.get("reason"):
                reason = str(obj["reason"])[:200]
        except Exception:  # noqa: BLE001
            pass
        reset_logs(reason)
        log_line("СИСТЕМА", "журнал очищен", {"причина": reason})
        self.send_text(200, "Журнал очищен")

    def log_message(self, fmt, *args):
        # Не засоряем журнал каждым запросом статики — только в консоль.
        sys.stdout.write("%s - %s\n" % (self.address_string(), fmt % args))


def open_browser(url):
    try:
        webbrowser.open(url)
    except Exception as exc:  # noqa: BLE001
        print("Не удалось открыть браузер: %s" % exc)
        print("Откройте вручную: %s" % url)


def main():
    os.makedirs(SAVE_DIR, exist_ok=True)
    reset_logs("запуск сервера")
    url = "http://127.0.0.1:%d/minicad.html" % PORT
    log_line("СИСТЕМА", "сервер запущен", {
        "адрес": url, "порт": PORT, "папка_проектов": SAVE_DIR, "журнал": LOG_FILE
    })
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print("Порт %d уже занят — открываю уже запущенный MiniCAD." % PORT)
        reset_logs("повторный запуск")
        log_line("СИСТЕМА", "порт занят, открыт уже запущенный экземпляр", {"порт": PORT})
        open_browser(url)
        return
    print("MiniCAD запущен: %s" % url)
    print("Проекты сохраняются в: %s" % SAVE_DIR)
    print("Журнал работы: %s" % LOG_FILE)
    print("Остановить: Ctrl+C")
    if "--no-browser" not in sys.argv:
        threading.Timer(1.0, open_browser, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено")
        log_line("СИСТЕМА", "сервер остановлен", {"порт": PORT})


if __name__ == "__main__":
    main()
