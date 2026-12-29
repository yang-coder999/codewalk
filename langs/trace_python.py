#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
codewalk · Python 追踪器

由 server.py 以子进程方式调用，互不影响（用户代码崩了、死循环了都不会拖垮服务）：

    python trace_python.py <源码.py> <输出.json> [--max-steps N]

产出的 JSON 与 C 追踪器同构，供前端统一回放。
"""

import argparse
import io
import json
import os
import sys
import types

MAX_ITEMS = 24
MAX_VALUE_DEPTH = 3


class _StopTracing(BaseException):
    """达到步数上限时，用它从被追踪的代码里跳出来。

    必须继承 BaseException：用户代码里的 `except Exception` 很常见，
    如果继承 Exception，这个信号会被用户自己吞掉，程序继续跑直到超时。
    """


# ---------------------------------------------------------------------------
# 值的序列化
# ---------------------------------------------------------------------------

def _short(text, limit=120):
    text = str(text).replace("\n", "\\n").replace("\t", "\\t")
    return text if len(text) <= limit else text[:limit] + "…"


def fmt(value, depth=0, path=None):
    if path is None:
        path = set()

    if value is None:
        return {"k": "none", "v": "None"}
    if isinstance(value, bool):
        return {"k": "bool", "v": "True" if value else "False"}
    if isinstance(value, str):
        return {"k": "str", "v": _short(value, 400)}
    if isinstance(value, (int, float, complex)):
        return {"k": "num", "v": repr(value)}
    if isinstance(value, (bytes, bytearray)):
        return {"k": "str", "v": _short(repr(value))}
    if isinstance(value, type):
        return {"k": "type", "cls": "type", "v": value.__name__}
    if isinstance(value, types.ModuleType):
        # 模块只留名字，否则会把几百个成员全倒出来
        return {"k": "module", "cls": "module", "v": getattr(value, "__name__", str(value))}
    if callable(value) and hasattr(value, "__name__"):
        return {"k": "func", "cls": "function", "v": getattr(value, "__name__", "<function>")}
    if isinstance(value, io.IOBase):
        return {"k": "other", "cls": type(value).__name__, "v": _short(repr(value))}

    oid = id(value)
    if oid in path:
        return {"k": "cyc", "v": "..."}
    if depth >= MAX_VALUE_DEPTH:
        return {"k": "other", "cls": type(value).__name__, "v": _short(repr(value))}

    path = path | {oid}

    if isinstance(value, (list, tuple, set, frozenset)):
        items = [fmt(x, depth + 1, path) for x in list(value)[:MAX_ITEMS]]
        return {
            "k": "seq",
            "cls": type(value).__name__,
            "v": items,
            "id": oid,
            "len": len(value),
            "more": len(value) > MAX_ITEMS,
        }

    if isinstance(value, dict):
        pairs = [
            [fmt(k, depth + 1, path), fmt(v, depth + 1, path)]
            for k, v in list(value.items())[:MAX_ITEMS]
        ]
        return {
            "k": "dict",
            "cls": type(value).__name__,
            "v": pairs,
            "id": oid,
            "len": len(value),
            "more": len(value) > MAX_ITEMS,
        }

    attrs = getattr(value, "__dict__", None)
    if isinstance(attrs, dict):
        return {
            "k": "obj",
            "cls": type(value).__name__,
            "v": [[name, fmt(val, depth + 1, path)] for name, val in list(attrs.items())[:MAX_ITEMS]],
            "id": oid,
        }

    return {"k": "other", "cls": type(value).__name__, "v": _short(repr(value))}


# ---------------------------------------------------------------------------
# 输出捕获
# ---------------------------------------------------------------------------

class _Tee(io.TextIOBase):
    def __init__(self, recorder):
        self.recorder = recorder

    def write(self, text):
        if text:
            # 记成「当前这一步」的序号：此刻 steps 里最后一条就是正在执行的行。
            # 记成 len(steps) 会晚一步显示，最后一条 print 甚至永远不显示。
            self.recorder.output.append([max(0, len(self.recorder.steps) - 1), text])
        return len(text)

    def flush(self):
        return None

    def isatty(self):
        return False


class Recorder:
    def __init__(self, filename, max_steps=20000):
        self.filename = os.path.abspath(filename)
        self.max_steps = max_steps
        self.steps = []
        self.stack = []
        self.output = []
        self.error = None
        self.truncated = False

    def global_trace(self, frame, event, arg):
        if frame.f_code.co_filename != self.filename:
            return None
        if event == "call":
            self.stack.append({"func": frame.f_code.co_name, "line": frame.f_lineno})
            return self.local_trace
        return None

    def local_trace(self, frame, event, arg):
        if frame.f_code.co_filename != self.filename:
            return None
        if event == "line":
            self.push(frame, "line")
        elif event == "return":
            self.push(frame, "return", ret=arg)
            if self.stack:
                self.stack.pop()
        elif event == "exception":
            exc_type, exc_value, _ = arg
            self.push(
                frame,
                "exc",
                error={"type": exc_type.__name__, "message": _short(str(exc_value), 300)},
            )
        return self.local_trace

    def push(self, frame, kind, ret=None, error=None):
        if len(self.steps) >= self.max_steps:
            self.truncated = True
            sys.settrace(None)
            raise _StopTracing()

        if self.stack:
            self.stack[-1]["line"] = frame.f_lineno

        local_vars = {
            name: fmt(value)
            for name, value in frame.f_locals.items()
            if not (name.startswith("__") and name.endswith("__"))
        }

        step = {
            "i": len(self.steps),
            "kind": kind,
            "line": frame.f_lineno,
            "func": frame.f_code.co_name,
            "stack": [dict(info) for info in self.stack],
            "vars": local_vars,
            "scope": frame.f_code.co_name,
        }

        # 调用链上每一层的变量都留着，别被里层的覆盖掉。
        # 当前帧 → 调用者帧 → 模块级（只在更深的嵌套里才需要单独带）。
        caller = self._caller_frame(frame)
        caller_vars = self._frame_vars(caller) if caller is not None else {}
        if caller_vars:
            step["outer"] = caller_vars
            step["outer_scope"] = caller.f_code.co_name

        if frame.f_code.co_name != "<module>" and (caller is None or caller.f_code.co_name != "<module>"):
            globals_vars = {}
            seen = set(local_vars) | set(caller_vars)
            for name, value in frame.f_globals.items():
                if name.startswith("__") and name.endswith("__"):
                    continue
                if name in seen:
                    continue
                globals_vars[name] = fmt(value)
                if len(globals_vars) >= 40:
                    break
            if globals_vars:
                step["globals"] = globals_vars

        if kind == "return":
            step["ret"] = fmt(ret)
        if kind == "exc":
            step["error"] = error
        self.steps.append(step)

    @staticmethod
    def _outer_vars(frame, local_vars):
        if frame.f_code.co_name == "<module>":
            return {}
        out = {}
        try:
            globals_map = frame.f_globals
        except Exception:
            return {}
        for name, value in globals_map.items():
            if name.startswith("__") and name.endswith("__"):
                continue
            if name in local_vars:
                continue
            out[name] = fmt(value)
            if len(out) >= 40:
                break
        return out

    def _frame_vars(self, frame, limit=40):
        """某一帧的局部变量，最多 limit 个。"""
        out = {}
        if frame is None:
            return out
        try:
            items = list(frame.f_locals.items())
        except Exception:
            return out
        for name, value in items:
            if name.startswith("__") and name.endswith("__"):
                continue
            out[name] = fmt(value)
            if len(out) >= limit:
                break
        return out

    def _caller_frame(self, frame):
        """往上找第一个属于用户代码的帧（跳过追踪器自己的帧）。"""
        back = frame.f_back
        while back is not None:
            if back.f_code.co_filename == self.filename:
                return back
            back = back.f_back
        return None

    def run(self, source, stdin_text=""):
        try:
            code = compile(source, self.filename, "exec")
        except SyntaxError as exc:
            self.error = {
                "type": "SyntaxError",
                "message": _short(exc.msg, 400),
                "line": exc.lineno,
            }
            return False

        namespace = {"__name__": "__main__", "__file__": self.filename, "__builtins__": __builtins__}
        old_stdout, old_stdin, old_trace = sys.stdout, sys.stdin, sys.gettrace()
        sys.stdout = _Tee(self)
        # 用户提供的输入：input() 每次读一行，读完了才是 EOF
        sys.stdin = io.StringIO(stdin_text or "")
        try:
            sys.settrace(self.global_trace)
            try:
                exec(code, namespace)
            except _StopTracing:
                pass
            except SystemExit as exc:
                if exc.code not in (None, 0):
                    self.record_exception(exc)
            except BaseException as exc:  # noqa: BLE001
                self.record_exception(exc)
            finally:
                sys.settrace(old_trace)
                try:
                    sys.stdout.flush()
                except Exception:
                    pass
        finally:
            sys.stdout, sys.stdin = old_stdout, old_stdin

        return True

    def record_exception(self, exc):
        tb = exc.__traceback__
        line = None
        while tb is not None:
            if tb.tb_frame.f_code.co_filename == self.filename:
                line = tb.tb_lineno
            tb = tb.tb_next
        self.error = {"type": type(exc).__name__, "message": _short(str(exc), 400), "line": line}


def main(argv=None):
    parser = argparse.ArgumentParser(prog="trace_python.py")
    parser.add_argument("source")
    parser.add_argument("output")
    parser.add_argument("--max-steps", type=int, default=20000)
    parser.add_argument("--stdin", dest="stdin_path", default=None, help="程序输入文件（每行一次 input）")
    args = parser.parse_args(argv)

    with open(args.source, "r", encoding="utf-8-sig") as handle:
        source = handle.read()

    stdin_text = ""
    if args.stdin_path and os.path.exists(args.stdin_path):
        with open(args.stdin_path, "r", encoding="utf-8-sig") as handle:
            stdin_text = handle.read()

    recorder = Recorder(args.source, max_steps=args.max_steps)
    recorder.run(source, stdin_text=stdin_text)

    payload = {
        "language": "python",
        "steps": recorder.steps,
        "output": recorder.output,
        "error": recorder.error,
        "truncated": recorder.truncated,
    }
    with open(args.output, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())