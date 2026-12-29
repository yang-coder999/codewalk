import json
import subprocess
import sys
import time
import urllib.request

BASE = "http://127.0.0.1:8789"
proc = subprocess.Popen(
    [sys.executable, "server.py", "--port", "8789", "--no-open"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
)
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/api/ping", timeout=1)
            break
        except Exception:
            time.sleep(0.25)

    def trace(name, code):
        req = urllib.request.Request(
            BASE + "/api/trace",
            data=json.dumps({"name": name, "code": code}).encode(),
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with urllib.request.urlopen(req, timeout=300) as response:
            raw = response.read()
        return len(raw), json.loads(raw.decode())

    cases = {
        "200 次循环": "total = 0\nfor i in range(200):\n    total += i\nprint(total)\n",
        "500 次循环": "total = 0\nfor i in range(500):\n    total += i\nprint(total)\n",
        "带模块与全局的循环": (
            "import math\nMODULE_CONST = 3.14\nhelper = [1, 2, 3]\n"
            "total = 0\nfor i in range(200):\n    total += i * MODULE_CONST\nprint(total)\n"
        ),
    }
    for label, code in cases.items():
        started = time.time()
        size, data = trace("loop.py", code)
        print(f"{label}: {size/1024:.0f} KB, {len(data['steps'])} 步, {time.time()-started:.2f}s, "
              f"带 outer 的步数 {sum(1 for s in data['steps'] if s.get('outer'))}")
finally:
    proc.terminate()
    proc.wait(timeout=5)