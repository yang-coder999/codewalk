import json
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PORT = 8794
BASE = f"http://127.0.0.1:{PORT}"

proc = subprocess.Popen([sys.executable, "server.py", "--port", str(PORT), "--no-open"],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/api/ping", timeout=1)
            break
        except Exception:
            time.sleep(0.25)

    def trace(name, code, timeout=300):
        req = urllib.request.Request(
            BASE + "/api/trace",
            data=json.dumps({"name": name, "code": code}).encode(),
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read()
        return len(raw), json.loads(raw.decode())

    # 1. 并发：同时跑 4 个不同的追踪，结果不能串
    cases = [
        ("a.py", "print('A', 1 + 1)\n", "A 2"),
        ("b.py", "print('B', 2 * 21)\n", "B 42"),
        ("c.c", '#include <stdio.h>\nint main(void){printf("C\\n");return 0;}\n', "C"),
        ("d.py", "xs = [3, 1, 2]\nprint('D', sorted(xs))\n", "D [1, 2, 3]"),
    ]
    started = time.time()
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(trace, name, code) for name, code, _ in cases]
        results = [f.result() for f in futures]
    elapsed = time.time() - started

    ok = True
    for (name, _, expect), (_, data) in zip(cases, results):
        text = "".join(chunk[1] for chunk in data.get("output") or []).strip()
        if expect not in text:
            ok = False
            print(f"  并发结果异常 {name}: 期望 {expect!r} 得到 {text!r}")
    print(f"并发 4 个任务: {'PASS' if ok else 'FAIL'}（{elapsed:.2f}s）")

    # 2. 长文件：1000 行的循环体
    lines = ["total = 0"]
    for i in range(300):
        lines.append(f"total += {i}")
    big_code = "\n".join(lines) + "\nprint(total)\n"
    started = time.time()
    size, data = trace("big.py", big_code)
    elapsed = time.time() - started
    expect = sum(range(300))
    text = "".join(chunk[1] for chunk in data.get("output") or []).strip()
    print(f"长文件 {len(lines)+1} 行: {size/1024:.0f} KB, {len(data['steps'])} 步, {elapsed:.2f}s, "
          f"输出 {'正确' if text == str(expect) else '错误 ' + text}")

    # 3. 步数上限：死循环
    started = time.time()
    _, data = trace("loop.py", "i = 0\nwhile True:\n    i += 1\n")
    print(f"死循环: 截断={data['truncated']}, 步数={len(data['steps'])}, 耗时={time.time()-started:.1f}s")
finally:
    proc.terminate()
    proc.wait(timeout=5)