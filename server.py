#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
codewalk · 本地服务

只监听 127.0.0.1，代码不离开这台电脑。

    python server.py            # 然后浏览器打开 http://127.0.0.1:8765
    python server.py --port 9000
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import blocks as blocks_mod  # noqa: E402
import explain as explain_mod  # noqa: E402
import llm  # noqa: E402
import optimize as optimize_mod  # noqa: E402

WEB_DIR = os.path.join(HERE, "web")
LANGS_DIR = os.path.join(HERE, "langs")

PY_MAX_STEPS = 8000
C_MAX_STEPS = 2500
PY_TIMEOUT = 30
C_COMPILE_TIMEOUT = 60
C_TRACE_TIMEOUT = 180
MAX_BODY = 2 * 1024 * 1024  # 2 MB

SUPPORTED = {".py": "python", ".c": "c"}


# ---------------------------------------------------------------------------
# 追踪
# ---------------------------------------------------------------------------

CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def _run(cmd, timeout, cwd=None, env=None):
    return subprocess.run(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=timeout,
        # 主程序是 pythonw（没有控制台），这里不隐藏的话
        # gcc / gdb / python 会各弹一个黑窗口
        creationflags=CREATE_NO_WINDOW,
    )


def _data_dir():
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    path = os.path.join(base, "codewalk")
    os.makedirs(path, exist_ok=True)
    return path


DRAFT_PATH = os.path.join(_data_dir(), "draft.json")
FILES_PATH = os.path.join(_data_dir(), "files.json")


def _read_json(path, fallback):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except Exception:
        return fallback


def _write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False)
    os.replace(tmp, path)


def load_files():
    """「我的代码」里存的多段代码。"""
    data = _read_json(FILES_PATH, {"items": [], "active": None})
    if not isinstance(data, dict):
        data = {"items": [], "active": None}
    items = [item for item in (data.get("items") or []) if isinstance(item, dict) and item.get("id")]
    return {"items": items, "active": data.get("active")}


def save_files(data):
    _write_json(FILES_PATH, data)


def files_summary():
    data = load_files()
    return {
        "ok": True,
        "active": data["active"],
        "files": [
            {
                "id": item["id"],
                "name": item.get("name") or "未命名",
                "language": item.get("language") or "python",
                "updated": item.get("updated"),
                "size": len(item.get("code") or ""),
            }
            for item in sorted(data["items"], key=lambda i: i.get("updated") or 0, reverse=True)
        ],
    }


def upsert_file(body, action):
    data = load_files()
    items = data["items"]
    fid = str(body.get("id") or "").strip()

    if action == "new":
        fid = ""
        body = dict(body, code="", name=body.get("name") or "未命名.py", language="python")

    if action == "delete":
        data["items"] = [item for item in items if item["id"] != fid]
        if data.get("active") == fid:
            data["active"] = None
        save_files(data)
        return files_summary()

    target = next((item for item in items if item["id"] == fid), None)
    if target is None:
        import uuid

        target = {"id": uuid.uuid4().hex[:8]}
        items.append(target)

    language = "c" if body.get("language") == "c" else "python"
    target["name"] = str(body.get("name") or target.get("name") or "未命名." + ("c" if language == "c" else "py"))[:120]
    target["language"] = language
    target["code"] = str(body.get("code") or "")
    target["stdin"] = str(body.get("stdin") or "")[:20000]
    target["updated"] = time.time()
    data["active"] = target["id"]
    save_files(data)

    summary = files_summary()
    summary["file"] = {
        "id": target["id"],
        "name": target["name"],
        "language": target["language"],
        "code": target["code"],
        "stdin": target["stdin"],
    }
    return summary


def load_draft():
    """上次写过的代码：关掉程序再打开还能接着改。"""
    try:
        with open(DRAFT_PATH, "r", encoding="utf-8") as handle:
            data = json.load(handle)
    except Exception:
        return None

    if not isinstance(data, dict) or not isinstance(data.get("code"), str):
        return None

    language = "c" if data.get("language") == "c" else "python"
    return {
        "name": str(data.get("name") or "snippet." + ("c" if language == "c" else "py")),
        "language": language,
        "code": data["code"],
        "stdin": str(data.get("stdin") or ""),
        "at": data.get("at"),
    }


def save_draft(body):
    code = body.get("code")
    if not isinstance(code, str):
        return {"ok": False, "error": {"title": "草稿无效", "cause": "code 必须是字符串"}}
    if len(code) > 2 * 1024 * 1024:
        return {"ok": False, "error": {"title": "草稿太大", "cause": "代码超过 2MB，没有保存"}}

    language = "c" if body.get("language") == "c" else "python"
    payload = {
        "name": str(body.get("name") or "snippet." + ("c" if language == "c" else "py"))[:200],
        "language": language,
        "code": code,
        "stdin": str(body.get("stdin") or "")[:20000],
        "at": time.time(),
    }

    try:
        tmp = DRAFT_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False)
        os.replace(tmp, DRAFT_PATH)
    except Exception as exc:
        return {"ok": False, "error": {"title": "保存失败", "cause": str(exc)[:200]}}

    # 打开着某个「我的代码」时，顺手把那份也更新掉
    file_id = str(body.get("file_id") or "")
    if file_id:
        data = load_files()
        target = next((item for item in data["items"] if item["id"] == file_id), None)
        if target is not None:
            target["code"] = code
            target["language"] = language
            target["stdin"] = payload["stdin"]
            target["updated"] = payload["at"]
            data["active"] = file_id
            try:
                save_files(data)
            except Exception:
                pass

    return {"ok": True, "at": payload["at"]}


def _input_funcs_in(code):
    """代码里真正用到的输入函数。

    只挂这些，避免 getchar 内部又调用 getc 导致同一个字符被数两次。
    """
    found = []
    for name in ("getchar", "getc", "fgetc", "fgets", "gets", "getline", "scanf", "scanf_s"):
        if re.search(r"\b" + name + r"\s*\(", code):
            found.append(name)
    return found


def trace_python(source_path, workdir, stdin_path=None):
    out_path = os.path.join(workdir, "trace.json")
    command = [
        sys.executable, os.path.join(LANGS_DIR, "trace_python.py"),
        source_path, out_path, "--max-steps", str(PY_MAX_STEPS),
    ]
    if stdin_path:
        command += ["--stdin", stdin_path]
    proc = _run(command, timeout=PY_TIMEOUT)
    if not os.path.exists(out_path):
        message = (proc.stderr or b"").decode("utf-8", errors="replace")[-800:]
        return {
            "language": "python",
            "steps": [],
            "output": [],
            "error": {"type": "TracerError", "message": message or "追踪器没有产出结果", "line": None},
            "truncated": False,
        }
    with open(out_path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def trace_c(source_path, workdir, stdin_path=None, interactive=False, answers=0, chars=0,
            input_funcs=None):
    exe_path = os.path.join(workdir, "prog.exe" if os.name == "nt" else "prog")
    unbuffer = os.path.join(LANGS_DIR, "unbuffer.c")

    compile_proc = _run(
        ["gcc", "-g", "-O0", "-fno-omit-frame-pointer", "-std=c11",
         "-o", exe_path, source_path, unbuffer],
        timeout=C_COMPILE_TIMEOUT,
    )
    stderr = (compile_proc.stderr or b"").decode("utf-8", errors="replace")
    if compile_proc.returncode != 0 or not os.path.exists(exe_path):
        # 只保留和用户源码有关的部分
        filtered = "\n".join(
            row for row in stderr.splitlines()
            if "unbuffer.c" not in row
        )
        return {
            "language": "c",
            "steps": [],
            "output": [],
            "error": {"type": "CompileError", "message": filtered.strip()[:1500], "line": None},
            "truncated": False,
        }

    out_path = os.path.join(workdir, "trace.json")
    env = dict(os.environ)
    env.update(
        {
            "CW_OUT": "trace.json",
            "CW_SRC": source_path,
            "CW_MAX_STEPS": str(C_MAX_STEPS),
            "CW_STDOUT": "prog.out",
            "CW_STDERR": "prog.err",
        }
    )
    if stdin_path:
        env["CW_STDIN"] = stdin_path
    env["CW_INTERACTIVE"] = "1" if interactive else "0"
    env["CW_ANSWERS"] = str(answers)
    env["CW_CHARS"] = str(chars)
    if input_funcs is not None:
        env["CW_INPUT_FUNCS"] = ",".join(input_funcs)
    if os.environ.get("CW_DEBUG"):
        env["CW_DEBUG"] = os.environ["CW_DEBUG"]

    gdb_script = os.path.join(LANGS_DIR, "trace_c.gdb.py")
    timed_out = False
    try:
        _run(
            ["gdb", "-q", "-batch", "-x", gdb_script, "--args", exe_path],
            timeout=C_TRACE_TIMEOUT,
            cwd=workdir,
            env=env,
        )
    except subprocess.TimeoutExpired:
        timed_out = True

    if timed_out:
        return {
            "language": "c",
            "steps": [],
            "output": [],
            "error": {
                "type": "Timeout",
                "message": f"调试运行超过 {C_TRACE_TIMEOUT} 秒仍未结束",
                "line": None,
            },
            "truncated": False,
        }

    if not os.path.exists(out_path):
        return {
            "language": "c",
            "steps": [],
            "output": [],
            "error": {"type": "TracerError", "message": "调试器没有产出轨迹", "line": None},
            "truncated": False,
        }

    with open(out_path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def _tail_prompt(output_chunks, previous_prompts=None):
    """从已有输出里猜出「提示语」——最后一次换行之后那段文字。

    input() 的提示语不带换行，多轮下来会连成一串，
    所以把前几轮已经问过的提示语从开头剔掉。
    """
    text = "".join(chunk[1] for chunk in output_chunks or [])
    tail = text.rsplit("\n", 1)[-1].strip()

    prefix = "".join(previous_prompts or [])
    if prefix and tail.startswith(prefix):
        tail = tail[len(prefix):].strip()

    if len(tail) > 80:
        tail = "…" + tail[-80:]
    return tail


def build_trace(name, code, stdin_text="", answers=None, interactive=False, prompts=None):
    extension = os.path.splitext(name)[1].lower()
    language = SUPPORTED.get(extension)
    if language is None:
        return {
            "ok": False,
            "error": {
                "title": "不支持这种文件",
                "cause": f"目前只支持 .py 和 .c，收到的是 {extension or '无扩展名'}。",
                "hints": ["换个 .py 或 .c 文件试试"],
                "raw": "",
                "line": None,
            },
        }

    answers = list(answers or [])

    workdir = tempfile.mkdtemp(prefix="codewalk-")
    try:
        safe_name = "main" + extension
        source_path = os.path.join(workdir, safe_name)
        with open(source_path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(code)

        # 程序要的输入（input / scanf）落到文件里，两种语言都从文件读
        stdin_path = None
        stdin_content = ""
        if stdin_text:
            stdin_content = stdin_text if stdin_text.endswith("\n") else stdin_text + "\n"
            stdin_path = os.path.join(workdir, "stdin.txt")
            with open(stdin_path, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(stdin_content)
        elif interactive:
            # 交互模式也要有个输入文件，程序才不会一上来就撞 EOF
            if answers:
                stdin_content = "\n".join(answers) + "\n"
            stdin_path = os.path.join(workdir, "stdin.txt")
            with open(stdin_path, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(stdin_content)

        started = time.time()
        if language == "python":
            trace = trace_python(source_path, workdir, stdin_path)
        else:
            trace = trace_c(
                source_path, workdir, stdin_path,
                interactive=interactive, answers=len(answers),
                chars=len(stdin_content), input_funcs=_input_funcs_in(code),
            )
        elapsed = round(time.time() - started, 2)

        error = trace.get("error") or {}
        # 非交互、又一点输入都没给的：保持原来的「缺输入」报错（界面会给出补充入口）；
        # 交互模式、或者给了输入但读到一半不够的，都抛回界面接着问
        if error.get("type") in ("EOFError", "InputNeeded") and (interactive or stdin_text):
            # 程序跑到需要输入的地方停下了：把这一问抛回给界面，
            # 顺带带上停下那一刻的变量，界面可以直接显示。
            # 注意：预填的输入用完了也算（否则程序会拿着半截输入算出乱七八糟的结果）
            snapshot = None
            for step in reversed(trace.get("steps") or []):
                if step.get("kind") == "line":
                    snapshot = {
                        key: step.get(key)
                        for key in ("vars", "scope", "outer", "outer_scope", "globals", "func", "line")
                    }
                    break
            return {
                "ok": True,
                "awaiting_input": {
                    "index": len(answers),
                    "line": error.get("line"),
                    "prompt": _tail_prompt(trace.get("output"), prompts),
                    "language": language,
                    "snapshot": snapshot,
                },
                "file": name,
                "language": language,
            }

        source = code.replace("\r\n", "\n").split("\n")
        trace["source"] = source
        trace["file"] = name

        # 编译报错里带着临时目录路径和 main.c，换回用户看到的文件名
        error = trace.get("error") or {}
        if error.get("type") == "CompileError" and error.get("message"):
            cleaned = error["message"].replace(workdir + os.sep, "").replace(workdir, "")
            cleaned = re.sub(r"\bmain\.[cC]\b", name, cleaned)
            cleaned = re.sub(r"(?m)^\s*\d+\s*\|.*$", "", cleaned)  # 去掉源码摘录行
            cleaned = re.sub(r"(?m)^\s*\|\s*\^~*\s*$", "", cleaned)
            error["message"] = "\n".join(
                row for row in cleaned.splitlines() if row.strip()
            )

        trace["language"] = language
        trace["blocks"] = blocks_mod.for_language(language, "\n".join(source))
        trace["explain"] = explain_mod.explain_error(language, trace.get("error"), source)
        trace["intent"] = explain_mod.detect_intent(language, "\n".join(source))

        # 代码会读输入但没提供时，界面给个提醒，免得又是 EOFError
        if language == "python":
            wants_input = "input(" in code
        else:
            wants_input = any(token in code for token in ("scanf", "gets(", "fgets("))
        trace["needs_input"] = bool(wants_input and not stdin_text)
        trace["meta"] = {
            "elapsed": elapsed,
            "steps": len(trace.get("steps") or []),
            "truncated": trace.get("truncated", False),
            "max_steps": C_MAX_STEPS if language == "c" else PY_MAX_STEPS,
        }
        return {"ok": True, **trace}
    except subprocess.TimeoutExpired as exc:
        return {
            "ok": False,
            "error": {
                "title": "运行超时",
                "cause": f"程序在 {int(exc.timeout)} 秒内没有结束，可能有死循环或正在等待输入。",
                "hints": ["检查循环的终止条件", "需要 input() 的代码目前无法回放"],
                "raw": str(exc),
                "line": None,
            },
        }
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        return {
            "ok": False,
            "error": {
                "title": "追踪失败",
                "cause": str(exc),
                "hints": [],
                "raw": traceback.format_exc()[-800:],
                "line": None,
            },
        }
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


# ---------------------------------------------------------------------------
# 环境自检
# ---------------------------------------------------------------------------

_TOOLS_CACHE = None


def check_tools(force=False):
    """探测 gcc / gdb。结果缓存，避免每次探活都去启动子进程。"""
    global _TOOLS_CACHE
    if _TOOLS_CACHE is not None and not force:
        return _TOOLS_CACHE

    result = {"python": sys.version.split()[0], "gcc": None, "gdb": None}
    for name in ("gcc", "gdb"):
        path = shutil.which(name)
        if not path:
            result[name] = None
            continue
        try:
            proc = _run([name, "--version"], timeout=10)
            first = (proc.stdout or b"").decode("utf-8", errors="replace").splitlines()
            result[name] = first[0].strip() if first else path
        except Exception:
            result[name] = path
    _TOOLS_CACHE = result
    return result


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

class BodyTooLarge(Exception):
    """请求体超过上限。"""


class Handler(BaseHTTPRequestHandler):
    server_version = "codewalk/2.0"

    def log_message(self, fmt, *args):  # 安静一点
        # pythonw 下 sys.stderr 可能是 None，直接写会抛异常并断开请求
        if sys.stderr is None:
            return
        try:
            if "/api/" in (fmt % args):
                sys.stderr.write("[api] " + (fmt % args) + "\n")
        except Exception:
            pass

    # ---- 工具 -----------------------------------------------------------
    def _send(self, status, body, content_type="application/json; charset=utf-8"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _drain_body(self, length, limit=64 * 1024 * 1024):
        """把请求体读掉。

        不读就回错误并关连接的话，客户端会看到「连接被意外关闭」而不是我们的响应。
        """
        remaining = min(int(length or 0), limit)
        while remaining > 0:
            chunk = self.rfile.read(min(65536, remaining))
            if not chunk:
                break
            remaining -= len(chunk)

    def _json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            self._drain_body(length)
            raise BodyTooLarge(f"请求体太大（{length // 1024} KB，上限 {MAX_BODY // 1024} KB）")
        raw = self.rfile.read(length) if length else b"{}"
        return json.loads(raw.decode("utf-8", errors="replace") or "{}")

    def _static(self, path):
        if path == "/":
            path = "/index.html"
        safe = os.path.normpath(path.lstrip("/"))

        # 只允许落在 web/ 目录里：normpath 之后仍可能是绝对路径（如 C:/Windows/...），
        # 那样 os.path.join 会直接丢掉 WEB_DIR
        target = os.path.abspath(os.path.join(WEB_DIR, safe))
        try:
            inside = os.path.commonpath([os.path.abspath(WEB_DIR), target]) == os.path.abspath(WEB_DIR)
        except ValueError:
            inside = False
        if not inside:
            return self._send(403, {"error": "forbidden"})

        if not os.path.isfile(target):
            return self._send(404, {"error": "not found"})
        types = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
        }
        ext = os.path.splitext(target)[1]
        with open(target, "rb") as handle:
            data = handle.read()
        self._send(200, data, types.get(ext, "application/octet-stream"))

    # ---- 路由 -----------------------------------------------------------
    def do_GET(self):
        if self.path.startswith("/api/"):
            if self.path.startswith("/api/ping"):
                return self._send(200, {"ok": True, "app": "codewalk"})
            if self.path.startswith("/api/ollama"):
                models = llm.probe_ollama()
                return self._send(200, {
                    "ok": bool(models),
                    "models": models,
                    "base_url": "http://127.0.0.1:11434/v1" if models else "",
                })
            if self.path.startswith("/api/settings"):
                return self._send(200, llm.public_settings())
            if self.path.startswith("/api/health"):
                refresh = "refresh=1" in self.path
                return self._send(200, {"ok": True, "tools": check_tools(force=refresh)})
            if self.path.startswith("/api/draft"):
                return self._send(200, {"ok": True, "draft": load_draft()})
            if self.path.startswith("/api/files"):
                if "id=" in self.path:
                    fid = self.path.split("id=", 1)[1].split("&")[0]
                    data = load_files()
                    target = next((item for item in data["items"] if item["id"] == fid), None)
                    if target is None:
                        return self._send(404, {"ok": False, "error": {"title": "找不到这份代码"}})
                    return self._send(200, {"ok": True, "file": target})
                return self._send(200, files_summary())
            return self._send(404, {"error": "unknown api"})
        return self._static(self.path.split("?")[0])

    def do_POST(self):
        try:
            body = self._json_body()
        except BodyTooLarge as exc:
            return self._send(413, {"ok": False, "error": {"title": "文件太大", "cause": str(exc)}})
        except json.JSONDecodeError:
            # 注意：JSONDecodeError 是 ValueError 的子类，必须先捕获
            return self._send(400, {"ok": False, "error": {"title": "请求无效", "cause": "不是合法 JSON"}})
        except ValueError as exc:
            return self._send(400, {"ok": False, "error": {"title": "请求无效", "cause": str(exc)}})

        try:
            if self.path.startswith("/api/draft"):
                return self._send(200, save_draft(body))
            if self.path.startswith("/api/files"):
                action = str(body.get("action") or "save")
                if action not in ("save", "new", "delete"):
                    return self._send(400, {"ok": False, "error": {
                        "title": "操作无效", "cause": "action 只能是 save / new / delete"}})
                return self._send(200, upsert_file(body, action))
            if self.path.startswith("/api/trace"):
                name = str(body.get("name") or "snippet.py")
                code = str(body.get("code") or "")
                stdin_text = str(body.get("stdin") or "")
                answers = body.get("answers")
                if not isinstance(answers, list):
                    answers = []
                answers = [str(item)[:2000] for item in answers][:50]
                prompts = body.get("prompts")
                if not isinstance(prompts, list):
                    prompts = []
                prompts = [str(item)[:200] for item in prompts][:50]
                interactive = bool(body.get("interactive")) and not stdin_text

                total = len(stdin_text) + sum(len(item) for item in answers)
                if total > 20000:
                    return self._send(200, {
                        "ok": False,
                        "error": {
                            "title": "输入内容太长",
                            "cause": "程序输入超过 20000 个字符，精简一下再做可视化。",
                            "hints": [],
                            "raw": "",
                            "line": None,
                        },
                    })
                return self._send(
                    200,
                    build_trace(name, code, stdin_text, answers=answers, interactive=interactive, prompts=prompts),
                )

            if self.path.startswith("/api/settings/test"):
                try:
                    reply = llm.chat(
                        [{"role": "user", "content": "只回复两个字：通了"}],
                        timeout=20,
                        temperature=0,
                    )
                    return self._send(200, {"ok": True, "reply": reply})
                except Exception as exc:  # noqa: BLE001
                    return self._send(200, {"ok": False, "error": str(exc)})

            if self.path.startswith("/api/settings"):
                llm.save_settings(body if isinstance(body, dict) else {})
                return self._send(200, {"ok": True, **llm.public_settings()})

            if self.path.startswith("/api/doubao"):
                try:
                    import doubao

                    question = str(body.get("question") or "").strip()
                    if not question:
                        return self._send(200, {"ok": False, "error": "问题为空"})
                    result = doubao.prepare(question)
                    return self._send(200, result)
                except Exception as exc:  # noqa: BLE001
                    return self._send(200, {"ok": False, "error": str(exc)})

            if self.path.startswith("/api/narrate"):
                return self._send(200, self._handle_narrate(body))

            if self.path.startswith("/api/optimize/ai"):
                return self._send(200, self._handle_optimize_ai(body))

            if self.path.startswith("/api/optimize"):
                return self._send(200, self._handle_optimize(body))

            if self.path.startswith("/api/explain"):
                return self._send(200, self._handle_explain(body))

            if self.path.startswith("/api/predict"):
                return self._send(200, self._handle_predict(body))

            return self._send(404, {"ok": False, "error": {"title": "未知接口"}})
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            return self._send(500, {"ok": False, "error": {"title": "服务出错", "cause": str(exc)}})

    # ---- 智能功能 -------------------------------------------------------
    def _handle_optimize(self, body):
        language = body.get("language") or "python"
        source = str(body.get("source") or "")
        if not source.strip():
            return {"ok": False, "message": "还没有代码可以分析", "findings": []}

        result = optimize_mod.analyze(language, source)
        result["language"] = language
        # 这里不探本地模型：探测要等网络超时，会把「分析」拖慢一秒多
        result["model"] = None
        if llm.is_configured():
            settings = llm.load_settings()
            result["model"] = {"kind": "api", "name": settings.get("model")}
        return result

    def _handle_narrate(self, body):
            """给回放的某几步写中文解说（本地模型/任意接口都行）。"""
            import re as _re

            language = body.get("language") or "python"
            source = str(body.get("source") or "")
            steps = body.get("steps") or []
            if not steps:
                return {"ok": False, "error": "没有要解说的步骤"}

            config, source_kind = llm.active_config()
            if not config:
                return {
                    "ok": False,
                    "error": "还没有可用的模型。装个 Ollama 就能免费解说，或者在齿轮里填接口。",
                }

            wanted = [
                {
                    "i": int(item.get("i", 0)),
                    "line": int(item.get("line", 0)),
                    "code": str(item.get("code", "")).replace('"', "'")[:120],
                    "vars": str(item.get("vars", "")).replace('"', "'")[:160],
                }
                for item in steps[:12]
            ]

            notes = {}
            last_raw = ""

            # 小模型常常只写第一条，所以缺哪几步就再问一次，最多补 4 轮
            for _attempt in range(4):
                todo = [item for item in wanted if str(item["i"]) not in notes]
                if not todo:
                    break

                listing = "\n".join(
                    '{"i": %d, "line": %d, "code": "%s", "vars": "%s"}'
                    % (item["i"], item["line"], item["code"], item["vars"])
                    for item in todo
                )
                prompt = (
                    "你在给一段代码的运行过程配解说词，读者是刚学编程的人。\n"
                    f"完整代码（{language}）：\n```\n{source[:2500]}\n```\n\n"
                    f"下面是连续 {len(todo)} 步的执行情况，每步一行 JSON（行号、那行代码、当时的变量）：\n"
                    f"{listing}\n\n"
                    f"请为这 {len(todo)} 步各写一句中文解说：\n"
                    "- 10 到 30 个汉字，一句话说完，说清「谁变成了什么」\n"
                    "- 带上关键变量的当前值，例如「i 变成 1，xs 还是 [5, 2, 9]」\n"
                    "- 不要复述行号，不要客套，不要 markdown\n"
                    f"- 必须输出 {len(todo)} 条，一条不少，格式：\n"
                    + "\n".join('{"i": %d, "note": "…"}' % item["i"] for item in todo)
                )

                try:
                    raw = llm.chat(
                        [{"role": "user", "content": prompt}],
                        timeout=90, temperature=0.2, config=config,
                    )
                except Exception as exc:  # noqa: BLE001
                    if notes:
                        break
                    return {"ok": False, "error": f"模型没有返回内容：{exc}"}

                last_raw = (raw or "").strip()
                ordered = []

                # 模型可能返回大数组，也可能每步一个小数组，逐个抓 {...} 最稳
                for piece in _re.finditer(r"\{[^{}]*\}", last_raw):
                    try:
                        item = json.loads(piece.group(0))
                    except Exception:  # noqa: BLE001
                        continue
                    note = str(item.get("note") or item.get("text") or "").strip()
                    key = item.get("i", item.get("index"))
                    if note:
                        ordered.append((str(key) if key is not None else "", note))

                # 不是 JSON 就退回「序号 + 解说」逐行解析
                if not ordered:
                    for line in last_raw.splitlines():
                        found = _re.match(r"^\s*(\d+)\s*[.、:|\-）)\]]\s*(.+)$", line)
                        if found:
                            note = found.group(2).strip().strip('"').strip()
                            if note:
                                ordered.append((found.group(1), note))

                wanted_keys = [str(item["i"]) for item in todo]
                by_key = {}
                for key, note in ordered:
                    if key in wanted_keys:
                        by_key.setdefault(key, note)

                if len(by_key) == len(wanted_keys):
                    notes.update(by_key)
                else:
                    # 序号对不上就按出现顺序对齐（小模型常把序号数错）
                    for index, key in enumerate(wanted_keys):
                        if index < len(ordered):
                            notes.setdefault(key, ordered[index][1])

                if not ordered:
                    break

            if not notes:
                return {
                    "ok": False,
                    "error": "模型给的内容解析不出来，再试一次",
                    "raw": last_raw[:300],
                }

            result = {"ok": True, "notes": notes,
                      "model": {"kind": source_kind, "name": config["model"]}}
            if len(notes) < len(wanted):
                result["raw"] = last_raw[:300]
            return result

    def _handle_optimize_ai(self, body):
        language = body.get("language") or "python"
        source = str(body.get("source") or body.get("code") or "")
        findings = body.get("findings") or []
        summary = body.get("summary") or {}

        config, source_kind = llm.active_config()
        if not config:
            return {
                "ok": False,
                "error": "还没有可用的模型。装一个 Ollama 就能免费用本机模型，"
                         "或者在齿轮里填任意 OpenAI 兼容接口。",
            }

        # 规则发现的问题给模型当提示，让它别重复、别漏
        issues = "\n".join(
            f"- 第{item.get('line')}行 [{item.get('category')}] {item.get('title')}"
            for item in findings[:20]
        ) or "（本地规则没有发现问题）"

        snippet = source if len(source) <= 5000 else source[:5000] + "\n...（后文省略）"
        prompt = (
            f"下面是一段 {language} 代码。本地静态规则已经扫出这些问题：\n{issues}\n\n"
            f"复杂度粗估：{summary.get('complexity', '未知')}\n\n"
            f"代码：\n```\n{snippet}\n```\n\n"
            "请用中文给出评审意见，直接说结论，不要客套：\n"
            "1. 最值得改的 3 点，按影响从大到小。每点写清：问题在哪、为什么、改成什么（给出具体代码片段）\n"
            "2. 规则没提到的其他问题（内存、复杂度、可读性、正确性都可以）\n"
            "3. 一句话总结这段代码当前的主要瓶颈\n"
            "不要复述整段代码。"
        )

        try:
            text = llm.chat(
                [
                    {"role": "system", "content": "你是有经验的代码评审，回答具体、简短、可执行。"},
                    {"role": "user", "content": prompt},
                ],
                config=config,
                timeout=90,
            )
            return {"ok": True, "text": text, "model": {"kind": source_kind, "name": config.get("model")}}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "error": str(exc)}

    def _handle_explain(self, body):
        language = body.get("language") or "python"
        error = body.get("error") or {}
        source = str(body.get("source") or "")
        line = body.get("line")
        step_line = body.get("current_line")

        local = explain_mod.explain_error(language, error, source.split("\n")) or {}

        config, _kind = llm.active_config()
        if not config:
            return {"ok": True, "explain": local, "ai": None,
                    "ai_error": "还没有可用的模型（可以装个 Ollama 免费用本机模型）"}

        # 给模型一小段上下文：出错行前后各 12 行
        lines = source.split("\n")
        target = line or step_line or 1
        low = max(1, target - 12)
        high = min(len(lines), target + 12)
        snippet = "\n".join(f"{i:>4} | {lines[i - 1]}" for i in range(low, high + 1))

        prompt = (
            f"下面是一段 {language} 代码，运行时出错。\n\n"
            f"错误类型：{error.get('type')}\n错误信息：{error.get('message')}\n"
            f"出错位置：第 {target} 行\n\n"
            f"代码（含行号）：\n{snippet}\n\n"
            "请用中文回答，结构如下，不要客套：\n"
            "1. 一句话说明错在哪（不超过 40 字）\n"
            "2. 为什么会这样（结合上面具体的变量值或表达式）\n"
            "3. 怎么改（给出改后的那一两行代码）"
        )

        try:
            text = llm.chat(
                [
                    {"role": "system", "content": "你是耐心的编程助教，讲解要具体、简短，直接指出问题所在。"},
                    {"role": "user", "content": prompt},
                ],
                config=config,
            )
            return {"ok": True, "explain": local, "ai": text, "ai_error": None}
        except Exception as exc:  # noqa: BLE001
            return {"ok": True, "explain": local, "ai": None, "ai_error": str(exc)}

    def _handle_predict(self, body):
        language = body.get("language") or "python"
        source = str(body.get("source") or "")
        trace = body.get("trace") or {}
        steps = (trace or {}).get("steps") or []
        try:
            index = int(body.get("index") or 0)
        except (TypeError, ValueError):
            index = 0
        if steps:
            index = max(0, min(len(steps) - 1, index))
        else:
            index = max(0, index)

        next_step = explain_mod.predict_next(trace, index)
        intent = explain_mod.detect_intent(language, source)

        config, _kind = llm.active_config()
        if not config:
            return {"ok": True, "next": next_step, "intent": intent, "ai": None, "ai_error": None}

        lines = source.split("\n")
        focus = (next_step or {}).get("line") or int(body.get("focus_line") or 1)
        low = max(1, focus - 10)
        high = min(len(lines), focus + 10)
        snippet = "\n".join(f"{i:>4} | {lines[i - 1]}" for i in range(low, high + 1))

        prompt = (
            f"这是一段 {language} 代码，程序现在正要执行第 {focus} 行附近。\n\n"
            f"代码（含行号）：\n{snippet}\n\n"
            "请用中文一句话预测：这段代码接下来想做什么、下一步大概会发生什么。"
            "只输出一句话，不要解释你自己在做什么。"
        )

        try:
            text = llm.chat(
                [
                    {"role": "system", "content": "你是读代码的助手，预测要具体，落在这一行实际做的事上。"},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.3,
                config=config,
            )
            return {"ok": True, "next": next_step, "intent": intent, "ai": text, "ai_error": None}
        except Exception as exc:  # noqa: BLE001
            return {"ok": True, "next": next_step, "intent": intent, "ai": None, "ai_error": str(exc)}


def main():
    parser = argparse.ArgumentParser(prog="server.py", description="codewalk 本地服务")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()

    if not os.path.isdir(WEB_DIR):
        print("缺少 web/ 目录", file=sys.stderr)
        return 2

    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as exc:
        url = f"http://127.0.0.1:{args.port}"
        print(f"端口 {args.port} 已被占用（{exc}）。")
        print(f"如果 codewalk 已经在运行，直接打开：{url}")
        print("换端口启动：python server.py --port 8766")
        if not args.no_open:
            _open(url)
        return 1

    url = f"http://127.0.0.1:{args.port}"

    print("codewalk 已启动：", url)
    print("  把 .py / .c 文件拖进浏览器页面即可开始")
    print("  只监听本机 127.0.0.1，代码不会离开这台电脑")
    tools = check_tools()
    print(f"  Python {tools['python']} · gcc {'可用' if tools['gcc'] else '缺失（C 无法追踪）'}"
          f" · gdb {'可用' if tools['gdb'] else '缺失（C 无法追踪）'}")
    print("  Ctrl+C 停止")

    if not args.no_open:
        threading.Thread(target=lambda: (time.sleep(0.6), _open(url)), daemon=True).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    return 0


def _open(url):
    try:
        if os.name == "nt":
            os.startfile(url)  # type: ignore[attr-defined]
        else:
            import webbrowser

            webbrowser.open(url)
    except Exception:
        pass


if __name__ == "__main__":
    raise SystemExit(main())