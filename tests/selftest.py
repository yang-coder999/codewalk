#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
codewalk 自检脚本。

自己起一个服务（默认 8788 端口），把 Python / C 的各种情况跑一遍，
最后打印 PASS / FAIL 汇总。

    python tests/selftest.py
    python tests/selftest.py --port 8790 --verbose
"""

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BASE = ""


class Results:
    def __init__(self):
        self.items = []

    def check(self, name, ok, detail=""):
        self.items.append((name, bool(ok), detail))
        mark = "PASS" if ok else "FAIL"
        line = f"[{mark}] {name}"
        if detail and (not ok or VERBOSE):
            line += f"  — {detail}"
        print(line)
        return ok

    def summary(self):
        failed = [item for item in self.items if not item[1]]
        print("\n" + "=" * 60)
        print(f"共 {len(self.items)} 项，通过 {len(self.items) - len(failed)}，失败 {len(failed)}")
        for name, _, detail in failed:
            print(f"  ✗ {name}: {detail}")
        return 1 if failed else 0


VERBOSE = False


def post(path, payload, timeout=300):
    data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        BASE + path, data=data, headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def raw_post(path, body, timeout=60):
    request = urllib.request.Request(
        BASE + path, data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def get(path, timeout=30):
    with urllib.request.urlopen(BASE + path, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def trace(name, code):
    return post("/api/trace", {"name": name, "code": code})


# ---------------------------------------------------------------------------
# 用例
# ---------------------------------------------------------------------------

PY_OK = '''xs = [5, 2, 9, 1, 7]
for i in range(len(xs)):
    for j in range(len(xs) - 1 - i):
        if xs[j] > xs[j + 1]:
            xs[j], xs[j + 1] = xs[j + 1], xs[j]
print("排序后:", xs)
'''

PY_SYNTAX = """x = 1
if x > 0
    print(x)
"""

PY_ZERO = """def average(xs):
    return sum(xs) / len(xs)

print(average([1, 2, 3]))
print(average([]))
"""

PY_HANDLED = '''results = []
for d in [2, 0, 5]:
    try:
        results.append(10 // d)
    except ZeroDivisionError:
        results.append(None)
print(results)
'''

PY_RECURSION = '''def fact(n):
    if n <= 1:
        return 1
    return n * fact(n - 1)

print(fact(4))
'''

PY_UNICODE = '''# 中文注释：测试 UTF-8
名字 = "小明"
print("你好，", 名字)
'''

PY_INPUT = '''name = input("你叫什么？")
age = int(input("几岁？"))
print("你好", name, "明年", age + 1, "岁")
'''

C_INPUT = r'''#include <stdio.h>

int main(void) {
    int a = 0, b = 0;
    scanf("%d %d", &a, &b);
    printf("和 = %d\n", a + b);
    return 0;
}
'''

PY_LOOP_MANY = '''total = 0
for i in range(200):
    total += i
print(total)
'''

PY_BIG = '''import math

nums = list(range(500))
squares = [n * n for n in nums]
total = math.fsum(squares)
print("长度", len(nums), "平方和", total)
'''

C_OK = r'''#include <stdio.h>

int main(void) {
    int xs[3] = {3, 1, 2};
    int total = 0;

    for (int i = 0; i < 3; i++) {
        total += xs[i];
        printf("i=%d total=%d\n", i, total);
    }

    printf("sum = %d\n", total);
    return 0;
}
'''

C_COMPILE = r'''#include <stdio.h>

int main(void) {
    int x = 1
    printf("%d\n", x)
    return 0;
}
'''

C_FPE = r'''#include <stdio.h>

int main(void) {
    int total = 6;
    int half = total / 0;
    printf("%d\n", half);
    return 0;
}
'''

C_RECUR = r'''#include <stdio.h>

int fact(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * fact(n - 1);
}

int main(void) {
    printf("%d\n", fact(4));
    return 0;
}
'''

C_PTR = r'''#include <stdio.h>
#include <stdlib.h>

typedef struct {
    int x;
    int y;
} Point;

int main(void) {
    Point *p = malloc(sizeof(Point));
    p->x = 3;
    p->y = 4;
    printf("%d,%d\n", p->x, p->y);
    free(p);
    return 0;
}
'''

C_NESTED_INIT = r'''#include <stdio.h>

int main(void) {
    int m[2][2] = {{1, 2}, {3, 4}};
    printf("%d\n", m[0][1]);
    return 0;
}
'''

C_BLOCK_COMMENT = r'''#include <stdio.h>

int main(void) {
    /* } 注释里的花括号不该影响分段 */
    int x = 1;
    return 0;
}
'''


def output_text(trace_result):
    return "".join(chunk[1] for chunk in trace_result.get("output") or [])


def run_all(results):
    # --- 基础 ---
    results.check("ping 可用", get("/api/ping").get("ok") is True)
    health = get("/api/health")
    tools = health.get("tools", {})
    results.check("gcc / gdb 可用", bool(tools.get("gcc")) and bool(tools.get("gdb")),
                  f"gcc={tools.get('gcc')} gdb={tools.get('gdb')}")

    # --- Python ---
    started = time.time()
    result = trace("bubble.py", PY_OK)
    elapsed = time.time() - started
    results.check("Python 正常代码", result.get("ok") and len(result.get("steps") or []) > 20,
                  f"ok={result.get('ok')} steps={len(result.get('steps') or [])}")
    results.check("Python 输出正确", output_text(result).strip() == "排序后: [1, 2, 5, 7, 9]",
                  repr(output_text(result)))
    results.check("Python 无误报错误", result.get("error") is None, str(result.get("error")))
    results.check("Python 分段非空", len(result.get("blocks") or []) > 0,
                  f"{len(result.get('blocks') or [])} 块")
    results.check("Python 意图识别", any(i["name"] == "冒泡排序" for i in result.get("intent") or []),
                  str([i["name"] for i in result.get("intent") or []]))
    results.check("Python 追踪耗时可接受", elapsed < 10, f"{elapsed:.2f}s")

    result = trace("bad.py", PY_SYNTAX)
    explain = result.get("explain") or {}
    results.check("Python 语法错误被解释", explain.get("source") == "local" and "语法" in (explain.get("title") or ""),
                  str(explain.get("title")))
    results.check("Python 语法错误行号正确", explain.get("line") == 2, f"line={explain.get('line')}")

    result = trace("zero.py", PY_ZERO)
    explain = result.get("explain") or {}
    results.check("Python 除以零被解释", "除以零" in (explain.get("title") or ""), str(explain.get("title")))
    results.check("Python 除以零行号正确", explain.get("line") == 2, f"line={explain.get('line')}")

    # 被捕获的异常不应该被当成程序错误
    result = trace("handled.py", PY_HANDLED)
    results.check("Python try/except 不算错误", result.get("error") is None, str(result.get("error")))
    results.check("Python try/except 结果正确", output_text(result).strip() == "[5, None, 2]",
                  repr(output_text(result)))
    exc_steps = [s for s in result.get("steps") or [] if s.get("kind") == "exc"]
    results.check("Python 记录到被捕获的异常步骤（供回放）", len(exc_steps) >= 1, f"{len(exc_steps)} 步")

    result = trace("fact.py", PY_RECURSION)
    deepest = max((len(s.get("stack") or []) for s in result.get("steps") or []), default=0)
    results.check("Python 递归调用栈", deepest >= 4, f"最深 {deepest} 层")
    results.check("Python 递归意图识别",
                  any(i["name"] == "递归" for i in result.get("intent") or []),
                  str([i["name"] for i in result.get("intent") or []]))

    result = trace("unicode.py", PY_UNICODE)
    results.check("Python 中文变量名", result.get("ok") and "你好" in output_text(result),
                  repr(output_text(result)))

    result = trace("input.py", PY_INPUT)
    results.check("Python input() 不卡死", result.get("ok"), "调用返回")
    results.check("Python 未提供输入时报 EOFError",
                  (result.get("error") or {}).get("type") == "EOFError",
                  str(result.get("error")))
    results.check("Python 缺输入时给出去填输入的提示",
                  any("程序输入" in hint for hint in (result.get("explain") or {}).get("hints") or []),
                  str((result.get("explain") or {}).get("hints")))
    results.check("Python 会提示需要输入", result.get("needs_input") is True,
                  str(result.get("needs_input")))

    # 提供输入后应该正常跑完
    result = post("/api/trace", {
        "name": "input.py", "code": PY_INPUT, "stdin": "小明\n18\n",
    })
    results.check("Python 提供输入后跑通", result.get("error") is None
                  and "你好 小明 明年 19 岁" in output_text(result),
                  repr(output_text(result)))
    results.check("Python 提供输入后不再提示", result.get("needs_input") is False,
                  str(result.get("needs_input")))

    # C 的 scanf 同样支持
    result = post("/api/trace", {"name": "sum.c", "code": C_INPUT, "stdin": "3 4\n"})
    results.check("C scanf 读到输入", "和 = 7" in output_text(result),
                  repr(output_text(result)))

    # 交互模式：跑到 input 那行才要求输入（Python 用 EOFError 判断）
    result = post("/api/trace", {"name": "input.py", "code": PY_INPUT, "interactive": True, "answers": []})
    info = result.get("awaiting_input") or {}
    results.check("Python 交互模式先询问输入",
                  info.get("line") == 1 and "你叫什么" in (info.get("prompt") or ""),
                  str(info))
    results.check("Python 交互模式不直接报错", result.get("error") is None, str(result.get("error")))

    result = post("/api/trace", {
        "name": "input.py", "code": PY_INPUT, "interactive": True,
        "answers": ["小明", "18"], "prompts": ["你叫什么？"],
    })
    results.check("Python 交互模式给足输入后跑完",
                  result.get("error") is None and "你好 小明 明年 19 岁" in output_text(result),
                  repr(output_text(result))[:120])

    # 交互模式：C 用断点判断 scanf
    result = post("/api/trace", {"name": "sum.c", "code": C_INPUT, "interactive": True, "answers": []})
    info = result.get("awaiting_input") or {}
    results.check("C 交互模式先询问输入", info.get("prompt") is not None or info.get("line") is not None,
                  str(info))

    result = post("/api/trace", {
        "name": "sum.c", "code": C_INPUT, "interactive": True, "answers": ["3 4"],
    })
    results.check("C 交互模式给足输入后跑完", "和 = 7" in output_text(result),
                  repr(output_text(result))[:120])

    # getchar 是按字符读的，不能按行算
    getchar_code = r'''#include <stdio.h>

int main(void) {
    int a = getchar();
    int b = getchar();
    putchar(a);
    putchar(b);
    printf("\n");
    return 0;
}
'''
    result = post("/api/trace", {
        "name": "gc.c", "code": getchar_code, "interactive": True, "answers": ["ab"],
    })
    results.check("getchar 给足字符就直接跑完，不再追问",
                  not result.get("awaiting_input") and "ab" in output_text(result),
                  repr(output_text(result))[:80])

    result = post("/api/trace", {
        "name": "gc.c", "code": getchar_code, "interactive": True, "answers": [],
    })
    results.check("getchar 没给输入时会问", bool(result.get("awaiting_input")),
                  str(result.get("awaiting_input"))[:80])

    getchar_five = r'''#include <stdio.h>

int main(void) {
    int i, count = 0;
    for (i = 0; i < 5; i++) {
        int c = getchar();
        if (c == EOF) {
            break;
        }
        count++;
    }
    printf("read = %d\n", count);
    return 0;
}
'''
    result = post("/api/trace", {
        "name": "five.c", "code": getchar_five, "interactive": True, "answers": ["ab"],
    })
    results.check("getchar 字符不够时会继续问", bool(result.get("awaiting_input")),
                  str(result.get("awaiting_input"))[:80])

    result = post("/api/trace", {
        "name": "five.c", "code": getchar_five, "interactive": True,
        "answers": ["ab", "cde"],
    })
    results.check("getchar 补足字符后能读满", "read = 5" in output_text(result),
                  repr(output_text(result))[:80])

    # 作用域：进函数后，调用者的变量要保留，不能被覆盖
    scope_code = '''total = 0

def bump(n):
    extra = n * 2
    return extra

for i in range(2):
    total += bump(i)
'''
    result = trace("scope.py", scope_code)
    inside = [step for step in result.get("steps") or [] if step.get("scope") == "bump"]
    results.check("函数内能看到调用者的变量",
                  bool(inside) and "total" in (inside[0].get("outer") or {}),
                  str((inside[0].get("outer") if inside else None))[:80])
    results.check("函数内的当前变量单独一栏",
                  bool(inside) and "n" in (inside[0].get("vars") or {}),
                  str((inside[0].get("vars") if inside else None))[:80])
    results.check("调用者作用域有名字",
                  bool(inside) and inside[0].get("outer_scope") == "<module>",
                  str(inside[0].get("outer_scope") if inside else None))

    # 代码记忆：存了之后能读回来
    draft_code = "print('记忆测试')\n"
    saved = post("/api/draft", {"name": "memo.py", "language": "python",
                                "code": draft_code, "stdin": "一行输入"})
    results.check("草稿能保存", saved.get("ok") is True, str(saved)[:80])
    with urllib.request.urlopen(BASE + "/api/draft", timeout=10) as response:
        draft = json.loads(response.read().decode()).get("draft") or {}
    results.check("草稿能读回且内容一致",
                  draft.get("code") == draft_code and draft.get("stdin") == "一行输入",
                  str(draft)[:120])

    bad = post("/api/draft", {"code": 123})
    results.check("非法草稿被拒绝", bad.get("ok") is False, str(bad)[:80])

    # 长循环：体积和耗时
    started = time.time()
    result = trace("loop.py", PY_LOOP_MANY)
    elapsed = time.time() - started
    size_kb = len(json.dumps(result, ensure_ascii=False).encode("utf-8")) / 1024
    results.check("Python 200 次循环", result.get("ok") and output_text(result).strip() == "19900",
                  repr(output_text(result)))
    results.check("长循环轨迹体积可控（< 8MB）", size_kb < 8192, f"{size_kb:.0f} KB，{elapsed:.2f}s")
    results.check("长循环耗时可接受（< 15s）", elapsed < 15, f"{elapsed:.2f}s")

    result = trace("big.py", PY_BIG)
    results.check("Python 大列表不报错", result.get("ok") and "平方和" in output_text(result),
                  repr(output_text(result)[:60]))

    # --- C ---
    result = trace("sum.c", C_OK)
    results.check("C 正常代码", result.get("ok") and len(result.get("steps") or []) > 5,
                  f"ok={result.get('ok')} steps={len(result.get('steps') or [])}")
    results.check("C 输出正确", "sum = 6" in output_text(result), repr(output_text(result)))
    results.check("C 分段非空", len(result.get("blocks") or []) > 0, f"{len(result.get('blocks') or [])} 块")

    result = trace("broken.c", C_COMPILE)
    explain = result.get("explain") or {}
    results.check("C 编译错误被解释", "编译" in (explain.get("title") or ""), str(explain.get("title")))
    results.check("C 编译错误行号正确", explain.get("line") == 5, f"line={explain.get('line')}")
    results.check("C 编译错误原因可读", "分号" in (explain.get("cause") or ""), str(explain.get("cause")))

    result = trace("fpe.c", C_FPE)
    explain = result.get("explain") or {}
    results.check("C 除零信号被识别", explain.get("title", "").startswith("算术错误"),
                  str(explain.get("title")))
    results.check("C 除零停在出错行", explain.get("line") == 5, f"line={explain.get('line')}")

    result = trace("fact.c", C_RECUR)
    funcs = {s.get("func") for s in result.get("steps") or []}
    deepest = max((len(s.get("stack") or []) for s in result.get("steps") or []), default=0)
    results.check("C 函数调用被记录", "fact" in funcs, str(funcs))
    results.check("C 递归调用栈", deepest >= 4, f"最深 {deepest} 层")

    result = trace("point.c", C_PTR)
    objs = []
    for step in result.get("steps") or []:
        value = (step.get("vars") or {}).get("p")
        if value and value.get("k") == "obj":
            objs.append(value)
    results.check("C 指针展开成结构体", bool(objs), str(objs[:1])[:120])

    result = trace("init.c", C_NESTED_INIT)
    top = [b for b in result.get("blocks") or [] if b.get("depth") == 0]
    results.check("C 嵌套初始化列表不破坏分段",
                  len(top) == 1 and top[0]["kind"] == "def", str(top))

    result = trace("comment.c", C_BLOCK_COMMENT)
    top = [b for b in result.get("blocks") or [] if b.get("depth") == 0]
    # main 是 3-7；若注释里的 } 被当成代码，块会提前关在第 4 行
    results.check("C 块注释里的花括号被忽略",
                  len(top) == 1 and top[0]["start"] == 3 and top[0]["end"] == 7, str(top))

    # --- 输出时序 ---
    result = trace("hi.py", "print('hi')\n")
    tags = [chunk[0] for chunk in result.get("output") or []]
    results.check("输出对齐到 print 那一步", bool(tags) and min(tags) == 0, f"tags={tags}")

    # --- 接口细节 ---
    results.check("ping 带应用标识", get("/api/ping").get("app") == "codewalk")

    status = None
    try:
        with urllib.request.urlopen(BASE + "/C:/Windows/win.ini", timeout=5) as response:
            status = response.status
    except urllib.error.HTTPError as exc:
        status = exc.code
    except Exception:
        status = -1
    results.check("目录穿越被拒绝", status in (403, 404), f"status={status}")

    result = post("/api/predict", {"language": "python", "source": PY_OK, "index": -1})
    results.check("预测接口容忍越界索引", result.get("ok") is True, str(result)[:80])

    # --- 优化建议 ---
    nested = """xs = [1, 2, 3]
total = 0
for x in xs:
    for y in xs:
        total += x * y
print(total)
"""
    result = post("/api/optimize", {"language": "python", "source": nested})
    summary = result.get("summary") or {}
    results.check("优化：识别循环嵌套复杂度",
                  result.get("ok") and summary.get("high", 0) >= 1
                  and "O(n" in (summary.get("complexity") or ""),
                  str(summary))
    results.check("优化：问题带行号",
                  all(item.get("line") for item in result.get("findings") or []),
                  str(result.get("findings"))[:120])

    clean = "def add(a, b):\n    return a + b\n"
    result = post("/api/optimize", {"language": "python", "source": clean})
    results.check("优化：干净代码不误报", (result.get("summary") or {}).get("total") == 0,
                  str(result.get("summary")))

    leak = """#include <stdlib.h>
int main(void) {
    int *p = malloc(sizeof(int) * 10);
    return 0;
}
"""
    result = post("/api/optimize", {"language": "c", "source": leak})
    titles = " ".join(item.get("title") or "" for item in result.get("findings") or [])
    results.check("优化：C 能发现内存泄漏", "malloc" in titles, titles[:80])

    result = post("/api/optimize", {"language": "python", "source": PY_OK})
    # 没配接口时：要么给出「装个 Ollama」的提示，
    # 要么本机正好跑着 Ollama（会自动用上），两种情况都算对
    reply = post("/api/optimize/ai", {
        "language": "python", "source": nested,
        "findings": result.get("findings") or [], "summary": result.get("summary") or {},
    })
    readable = (
        (reply.get("ok") is False and "Ollama" in (reply.get("error") or ""))
        or (reply.get("ok") is True and len(reply.get("text") or "") > 10)
    )
    results.check("优化：没有模型时给出可读提示", readable,
                  str(reply.get("error") or (reply.get("text") or "")[:60]))

    result = post("/api/optimize", {"language": "python", "source": "   "})
    results.check("优化：空代码被拒绝", result.get("ok") is False, str(result.get("message")))

    # 逐步解说：有模型就给解说，没模型就给可读提示
    narrate = post("/api/narrate", {
        "language": "python",
        "source": "xs = [1, 2]\nfor i in range(2):\n    print(xs[i])\n",
        "steps": [
            {"i": 1, "line": 1, "code": "xs = [1, 2]", "vars": ""},
            {"i": 2, "line": 2, "code": "for i in range(2):", "vars": "xs=[1, 2]"},
        ],
    })
    if narrate.get("ok"):
        results.check("解说：拿到了逐步解说",
                      len(narrate.get("notes") or {}) >= 1,
                      str(list((narrate.get("notes") or {}).values()))[:80])
    else:
        results.check("解说：没有模型时给出可读提示",
                      "Ollama" in (narrate.get("error") or ""),
                      str(narrate.get("error"))[:80])

    # --- 异常输入 ---
    result = trace("note.txt", "hello")
    results.check("不支持的类型被拒绝", result.get("ok") is False and
                  "不支持" in ((result.get("error") or {}).get("title") or ""),
                  str(result.get("error")))

    status, body = raw_post("/api/trace", b"{not json")
    results.check("非法 JSON 返回 400", status == 400, f"status={status}")

    big = json.dumps({"name": "big.py", "code": "x = 1" * 900000}).encode("utf-8")
    status, body = raw_post("/api/trace", big, timeout=30)
    results.check("超大请求被明确拒绝", status in (400, 413), f"status={status} 体积={len(big)//1024}KB")

    # 拒绝时也要给出可读原因，而不是让客户端看到连接被重置
    try:
        payload = json.loads(body.decode("utf-8"))
        readable = bool((payload.get("error") or {}).get("title"))
    except Exception:
        readable = False
    results.check("超大请求有可读错误信息", readable, body[:120].decode("utf-8", "replace"))

    return results


def main():
    global BASE, VERBOSE

    parser = argparse.ArgumentParser(description="codewalk 自检")
    parser.add_argument("--port", type=int, default=8788)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    VERBOSE = args.verbose

    BASE = f"http://127.0.0.1:{args.port}"

    proc = subprocess.Popen(
        [sys.executable, os.path.join(ROOT, "server.py"), "--port", str(args.port), "--no-open"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )

    results = Results()
    try:
        for _ in range(60):
            try:
                with urllib.request.urlopen(BASE + "/api/ping", timeout=1) as response:
                    if response.status == 200:
                        break
            except Exception:
                time.sleep(0.25)
        else:
            print("服务没能启动")
            return 2

        run_all(results)
        code = results.summary()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    return code


if __name__ == "__main__":
    raise SystemExit(main())