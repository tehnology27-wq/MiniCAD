#!/usr/bin/env python3
"""Тесты прокси к OpenCode в server.py: python3 tests/test_server_ai.py"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("minicad_server", os.path.join(ROOT, "server.py"))
srv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(srv)

ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print("  ok  " + name)
    else:
        fail += 1
        print("FAIL  " + name + (" :: " + str(extra) if extra else ""))


# --- валидация имени модели provider/model#variant ---
check("модель opencode/...", srv.valid_model_name("opencode/muse-ember-1.1-free"))
check("модель с вариантом", srv.valid_model_name("openrouter/anthropic/claude-sonnet-4.5#high"))
check("модель с ~ и :tee", srv.valid_model_name("openrouter/~deepseek/deepseek-flash-latest:tee"))
check("плохая модель: точка с запятой", not srv.valid_model_name("opencode/x;rm -rf"))
check("плохая модель: пробел", not srv.valid_model_name("opencode/x y"))
check("плохая модель: нет провайдера", not srv.valid_model_name("muse-ember"))
check("плохая модель: пустая", not srv.valid_model_name(""))
check("плохая модель: шелл-метасимволы", not srv.valid_model_name("opencode/$(whoami)"))

# --- разбор `opencode models` ---
sample = "opencode/muse-ember-1.1-free\nopenrouter/~anthropic/claude-haiku-latest\n\nuser@host something\nollama/llama3.1\n"
models = srv.parse_models_output(sample)
check("parse_models_output", models == [
    "opencode/muse-ember-1.1-free",
    "openrouter/~anthropic/claude-haiku-latest",
    "ollama/llama3.1",
], models)

# --- команда запуска ---
cmd = srv.build_opencode_cmd("/usr/bin/opencode", "opencode/muse-ember-1.1-free", "привет", "/tmp/a.png")
check("cmd run -m --archived -f", cmd[:5] == ["/usr/bin/opencode", "run", "-m", "opencode/muse-ember-1.1-free", "--archived"], cmd)
check("cmd содержит -f и промпт последним", "-f" in cmd and cmd[-1] == "привет" and "/tmp/a.png" in cmd, cmd)
cmd2 = srv.build_opencode_cmd("opencode", "p/m", "текст", None)
check("cmd без картинки без -f", "-f" not in cmd2, cmd2)

# --- текст ответа (default format, возможны ANSI) ---
check("extract_run_text чистит ANSI", srv.extract_run_text("\x1b[0m[{\"op\":\"demo\"}]\n") == '[{"op":"demo"}]')

# --- декодирование картинки из браузера ---
img = srv.decode_image_payload({"image": "data:image/png;base64,aGVsbG8="})
check("decode_image dataURL", img == (b"hello", "png"), img)
try:
    srv.decode_image_payload({"image": "!!!"})
    check("decode_image мусор отклонён", False)
except ValueError:
    check("decode_image мусор отклонён", True)
check("decode_image нет поля -> None", srv.decode_image_payload({}) is None)

# --- интеграция: живой сервер на отдельном порту ---
PORT = 8877
proc = subprocess.Popen(
    [sys.executable, os.path.join(ROOT, "server.py"), str(PORT), "--no-browser"],
    cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
base = "http://127.0.0.1:%d" % PORT
try:
    up = False
    for _ in range(50):
        try:
            with urllib.request.urlopen(base + "/api/ai/health", timeout=2) as r:
                health = json.loads(r.read().decode("utf-8"))
            up = True
            break
        except Exception:
            time.sleep(0.2)
    check("сервер поднялся, health отвечает", up and isinstance(health.get("ok"), bool), locals().get("health"))
    check("health: поле opencode", up and "opencode" in health, health if up else "")

    def post(path, obj):
        req = urllib.request.Request(base + path, data=json.dumps(obj).encode("utf-8"),
                                     headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            try:
                return e.code, json.loads(body or "{}")
            except Exception:
                return e.code, {"raw": body[:200]}

    code, out = post("/api/ai/opencode", {"model": "bad;rm", "prompt": "x"})
    check("POST плохая модель -> 400", code == 400, (code, out))
    code, out = post("/api/ai/opencode", {"prompt": "x"})
    check("POST без модели -> 400", code == 400, (code, out))
    code, out = post("/api/ai/opencode", {"model": "opencode/muse-ember-1.1-free"})
    check("POST без промпта -> 400", code == 400, (code, out))

    if shutil.which("opencode") and up:
        req = urllib.request.urlopen(base + "/api/ai/models", timeout=40)
        mout = json.loads(req.read().decode("utf-8"))
        check("GET /api/ai/models ok", mout.get("ok") is True and len(mout.get("models", [])) > 0,
              str(mout)[:200])
        check("GET /api/ai/models содержит muse-ember",
              any("muse-ember" in m for m in mout.get("models", [])), str(mout)[:200])
finally:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except Exception:
        proc.kill()

print("\n%d passed, %d failed" % (ok, fail))
sys.exit(1 if fail else 0)
