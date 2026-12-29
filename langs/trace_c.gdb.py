# -*- coding: utf-8 -*-
"""
codewalk · C 追踪器（在 gdb 内运行）

由 server.py 通过
    gdb -q -batch -x tracer_c.gdb.py --args prog.exe
调用，通过环境变量接收参数：

    CW_OUT        输出 JSON 路径
    CW_SRC        用户源码的绝对路径（只记录这个文件里的位置）
    CW_MAX_STEPS  最多记录多少步
    CW_STDOUT     程序标准输出重定向到的文件
    CW_STDERR     程序标准错误重定向到的文件

产出与 Python 追踪器相同结构的 trace JSON。
"""

import json
import os
import sys

import gdb


def norm(path):
    return (path or "").replace("\\", "/")


OUT_PATH = os.environ.get("CW_OUT", "trace.json")
SRC_PATH = norm(os.environ.get("CW_SRC", ""))
MAX_STEPS = int(os.environ.get("CW_MAX_STEPS", "4000"))
STDOUT_PATH = os.environ.get("CW_STDOUT", "")
STDERR_PATH = os.environ.get("CW_STDERR", "")
STDIN_PATH = os.environ.get("CW_STDIN", "")
# 交互模式：程序读到第 N+1 次输入时准备停下来问用户（N = 已经提供的行数）
INTERACTIVE = os.environ.get("CW_INTERACTIVE", "0") == "1"
ANSWERS = int(os.environ.get("CW_ANSWERS", "0"))
# 已经喂给程序的 stdin 一共有多少个字符（getchar 按字符算）
CHARS = int(os.environ.get("CW_CHARS", "0"))

SRC_BASE = os.path.basename(SRC_PATH).lower()
IS_WINDOWS = os.name == "nt"
NULL_DEVICE = "NUL" if IS_WINDOWS else "/dev/null"
# 有输入文件就从它读；没有就退回空输入
STDIN_SOURCE = STDIN_PATH if STDIN_PATH else NULL_DEVICE


def is_user_file(path):
    """gdb 报的文件名可能是相对名，按 basename 兜底比对。"""
    if not path:
        return False
    candidate = norm(path)
    if candidate == SRC_PATH:
        return True
    return os.path.basename(candidate).lower() == SRC_BASE


def is_program_exit(message):
    low = (message or "").lower()
    return ("not being run" in low) or ("exited" in low) or ("no inferior" in low)

MAX_ITEMS = 24


def safe_str(value):
    try:
        return str(value)
    except Exception:
        return "<unreadable>"


# ---------------------------------------------------------------------------
# 值格式化
# ---------------------------------------------------------------------------

def fmt_value(val, depth=0):
    try:
        t = val.type.strip_typedefs()
    except Exception:
        return {"k": "other", "v": safe_str(val)}

    code = t.code

    try:
        if code == gdb.TYPE_CODE_ARRAY:
            target = t.target().strip_typedefs()
            try:
                count = int(t.sizeof // max(1, t.target().sizeof))
            except Exception:
                count = 0
            # char 数组当字符串看
            if target.code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR) and target.sizeof == 1:
                try:
                    return {"k": "str", "v": val.string(errors="replace")}
                except Exception:
                    pass
            if depth >= 2:
                return {"k": "other", "cls": "array", "v": safe_str(val)}
            n = min(count, MAX_ITEMS)
            items = []
            for i in range(n):
                try:
                    items.append(fmt_value(val[i], depth + 1))
                except Exception:
                    items.append({"k": "other", "v": "?"})
            return {
                "k": "seq",
                "cls": "array",
                "v": items,
                "len": count,
                "more": count > MAX_ITEMS,
            }

        if code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
            if depth >= 2:
                return {"k": "other", "cls": t.name or "struct", "v": safe_str(val)}
            fields = []
            try:
                field_list = t.fields()
            except Exception:
                field_list = []
            for field in field_list[:MAX_ITEMS]:
                if getattr(field, "is_base_class", False):
                    continue
                name = field.name or "?"
                try:
                    fields.append([name, fmt_value(val[field], depth + 1)])
                except Exception:
                    fields.append([name, {"k": "other", "v": "?"}])
            return {"k": "obj", "cls": t.name or "struct", "v": fields}

        if code == gdb.TYPE_CODE_PTR:
            raw_target = t.target()
            target = raw_target.strip_typedefs()
            if target.code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR) and target.sizeof == 1:
                try:
                    text = val.string(errors="replace")
                    if text is not None:
                        return {"k": "str", "v": text}
                except Exception:
                    pass
                return {"k": "none", "v": "NULL"}

            addr = safe_str(val).split(" ")[0]
            if addr in ("0x0", "0x0 <repeats>"):
                return {"k": "none", "v": "NULL"}

            # 指针指向结构体 / 数组 / 普通变量时，展开一层，显示 *p 的内容
            if depth < 2 and target.code not in (gdb.TYPE_CODE_VOID, gdb.TYPE_CODE_FUNC):
                try:
                    node = fmt_value(val.dereference(), depth + 1)
                    if node.get("k") in ("obj", "seq", "num", "str"):
                        base = raw_target.name or target.name or node.get("cls") or "ptr"
                        node["cls"] = base + " *"
                        node["addr"] = addr
                        return node
                except Exception:
                    pass

            return {"k": "other", "cls": (raw_target.name or "ptr") + " *", "v": addr}

        if code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_ENUM, gdb.TYPE_CODE_FLT,
                    gdb.TYPE_CODE_BOOL):
            return {"k": "num", "v": safe_str(val)}

        return {"k": "other", "cls": t.name or str(t), "v": safe_str(val)}
    except Exception:
        return {"k": "other", "v": safe_str(val)}


# ---------------------------------------------------------------------------
# 栈帧与局部变量
# ---------------------------------------------------------------------------

def frame_file(frame):
    try:
        sal = frame.find_sal()
        if sal.symtab is None:
            return None, None
        return norm(sal.symtab.filename), sal.line
    except Exception:
        return None, None


def locals_of(frame):
    out = {}
    try:
        block = frame.block()
    except Exception:
        return out
    seen = set()
    while block is not None and not block.is_global:
        try:
            symbols = list(block)
        except Exception:
            break
        for sym in symbols:
            try:
                if not (sym.is_argument or sym.is_variable):
                    continue
            except Exception:
                continue
            name = sym.name
            if not name or name in seen:
                continue
            seen.add(name)
            try:
                val = frame.read_var(sym, block)
            except Exception:
                continue
            out[name] = fmt_value(val)
        try:
            block = block.superblock
        except Exception:
            break
    return out


def stack_of(frame):
    frames = []
    current = gdb.newest_frame()
    while current is not None:
        name = "?"
        try:
            name = current.name() or "?"
        except Exception:
            pass
        _, line = frame_file(current)
        frames.append({"func": name, "line": line or 0})
        if current == frame:
            pass
        try:
            current = current.older()
        except Exception:
            break
    frames.reverse()
    return frames


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------

SIG_HINTS = {
    "SIGFPE": "算术错误，最常见的是整数除以 0 或取模 0",
    "SIGSEGV": "非法内存访问，常见于空指针解引用、数组越界、使用已释放的内存",
    "SIGABRT": "程序被 abort() 终止，常见于断言失败或堆损坏",
    "SIGILL": "执行了非法指令，常见于函数指针类型不匹配",
    "SIGBUS": "内存访问对齐错误",
    "SIGTRAP": "断点或调试陷阱",
}

# gdb 在收到信号时不会抛异常，要靠 stop 事件感知
SIGNALS = {}


# 交互式输入：在 scanf / gets / fgets / getchar 上挂断点。
# scanf / fgets / gets / getline 一次读一行；getchar 一次读一个字符，
# 两者要分开计数，否则 getchar 第二个字符就会被误判成「还要输入」。
LINE_FUNCS = ("scanf", "scanf_s", "fgets", "gets", "getline")
CHAR_FUNCS = ("getchar", "getc", "fgetc")
INPUT_STATE = {"lines": 0, "chars": 0, "need_input": False, "func": "", "depth": 0,
               "line": None, "fmt": None, "arg": None}


def _read_c_string(address, limit=200):
    """从被调试进程的内存里读一个 C 字符串（scanf 的格式串）。"""
    if not address:
        return ""
    data = b""
    try:
        data = gdb.selected_inferior().read_memory(int(address), limit).tobytes()
    except Exception:
        return ""
    end = data.find(b"\x00")
    if end >= 0:
        data = data[:end]
    try:
        return data.decode("utf-8", "replace")
    except Exception:
        return ""


def _scanf_expected(fmt):
    """scanf 的格式串里要读几个值（%% 和 %*n 这种跳过的不算）。"""
    if not fmt:
        return 0
    count = 0
    i = 0
    length = len(fmt)
    while i < length:
        if fmt[i] != "%":
            i += 1
            continue
        i += 1
        if i >= length:
            break
        if fmt[i] == "%":
            i += 1
            continue
        if fmt[i] == "*":          # %*d：读了但丢掉，不算「要用户给一个值」
            while i < length and fmt[i] not in "diouxXeEfFgGaAcspn[":
                i += 1
            i += 1
            continue
        # 跳字段宽度
        while i < length and fmt[i].isdigit():
            i += 1
        # 跳长度修饰
        while i < length and fmt[i] in "hljztL":
            i += 1
        if i < length:
            spec = fmt[i]
            i += 1
            if spec == "[":
                while i < length and fmt[i] != "]":
                    i += 1
                i += 1
            if spec != "n":        # %n 不算输入
                count += 1
    return count


def _raw_return(breakpoint, func):
    """这次输入调用返回了什么。
    停在 PLT 桩上时 gdb 不知道返回类型，self.return_value 会是 None，
    这时候直接读返回值寄存器（Windows/x86-64 上就是 rax）。"""
    try:
        value = breakpoint.return_value
    except Exception:
        value = None
    if value is not None:
        try:
            return int(value)
        except Exception:
            pass
    try:
        return int(gdb.parse_and_eval("$rax"))
    except Exception:
        return None


def _is_eof(func, ret):
    """是不是读到了 EOF / 读失败：scanf 返回 -1、fgets 返回 NULL、getchar 返回 -1。
    注意寄存器读出来的 -1 可能是无符号的 0xFFFFFFFF / 0xFFFF...FF，要一起认。"""
    if ret is None:
        return False
    if ret in (-1, 0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF):
        return True
    if ret == 0 and func in ("fgets", "gets", "getline"):
        return True
    return False


class _InputDone(gdb.FinishBreakpoint):
    """一次输入调用返回了：把嵌套计数减回去，顺便看看是不是读到了 EOF。"""

    def __init__(self, kind="line", func=""):
        self.kind = kind
        self.func = func
        super().__init__(internal=True)

    def stop(self):
        INPUT_STATE["depth"] = max(0, INPUT_STATE["depth"] - 1)

        # 读到 EOF，或者「格式串要 3 个数只读到 1 个」，都算喂进去的输入不够：
        # 停下来让上层再问一次，别让程序拿着半截输入算出乱七八糟的结果
        ret = _raw_return(self, self.func)
        eof = _is_eof(self.func, ret)

        short = False
        if not eof and self.func.startswith("scanf") and ret is not None and ret >= 0:
            expected = _scanf_expected(_read_c_string(INPUT_STATE.get("fmt")))
            if expected and ret < expected:
                short = True

        if os.environ.get("CW_DEBUG"):
            try:
                with open(os.environ["CW_DEBUG"], "a", encoding="utf-8") as handle:
                    handle.write("done func=%s kind=%s ret=%r eof=%s short=%s fmt=%r\n" % (
                        self.func, self.kind, ret, eof, short,
                        _read_c_string(INPUT_STATE.get("fmt"))))
            except Exception:
                pass

        if eof or short:
            INPUT_STATE["need_input"] = True
            INPUT_STATE["func"] = self.func or self.kind
            return True
        return False


class _InputProbe(gdb.Breakpoint):
    def __init__(self, spec, kind):
        self.kind = kind
        self.name = spec
        super().__init__(spec, internal=True)

    def stop(self):
        # 同一个调用可能命中多个符号位置（PLT / 真实函数），只数最外层一次
        if os.environ.get("CW_DEBUG"):
            try:
                with open(os.environ["CW_DEBUG"], "a", encoding="utf-8") as handle:
                    handle.write("%s depth=%d chars=%d lines=%d loc=%s\n" % (
                        self.kind, INPUT_STATE["depth"], INPUT_STATE["chars"],
                        INPUT_STATE["lines"], self.location))
            except Exception:
                pass

        if INPUT_STATE["depth"] > 0:
            INPUT_STATE["depth"] += 1
            return False

        INPUT_STATE["depth"] = 1
        # 记下是哪一行要输入、以及 scanf 的格式串（格式串在 Windows x64 上是第 1 个参数 rcx）
        INPUT_STATE["line"] = caller_line() or INPUT_STATE.get("line")
        try:
            INPUT_STATE["fmt"] = int(gdb.parse_and_eval("$rcx"))
        except Exception:
            INPUT_STATE["fmt"] = None
        try:
            _InputDone(self.kind, self.name)
        except Exception:
            INPUT_STATE["depth"] = 0

        # 非交互（直接喂了 stdin 文件）：不按次数判断，交给 EOF 检测
        if not INTERACTIVE:
            return False

        if self.kind == "char":
            INPUT_STATE["chars"] += 1
            # 已提供的输入里剩多少字符，就用掉多少
            if INPUT_STATE["chars"] > CHARS:
                INPUT_STATE["need_input"] = True
                INPUT_STATE["func"] = "getchar"
                if os.environ.get("CW_DEBUG"):
                    try:
                        with open(os.environ["CW_DEBUG"], "a", encoding="utf-8") as handle:
                            handle.write("NEED chars=%d limit=%d\n" % (INPUT_STATE["chars"], CHARS))
                    except Exception:
                        pass
                return True
            return False

        INPUT_STATE["lines"] += 1
        if INPUT_STATE["lines"] > ANSWERS:
            INPUT_STATE["need_input"] = True
            INPUT_STATE["func"] = "scanf"
            return True
        return False


def install_input_probes():
    # 只挂代码里真的用到的函数，避免 getchar 内部再走 getc 被数两次
    wanted = [name.strip() for name in os.environ.get("CW_INPUT_FUNCS", "").split(",") if name.strip()]
    if not wanted:
        return

    if os.environ.get("CW_DEBUG"):
        try:
            with open(os.environ["CW_DEBUG"], "a", encoding="utf-8") as handle:
                handle.write("---- install funcs=%s answers=%d chars=%d interactive=%s\n" % (
                    ",".join(wanted), ANSWERS, CHARS, INTERACTIVE))
        except Exception:
            pass

    for name in wanted:
        kind = "char" if name in CHAR_FUNCS else "line"
        try:
            _InputProbe(name, kind)
        except Exception:
            continue


def caller_line():
    """停在这些库函数里时，往回找最近的用户代码行。"""
    try:
        frame = gdb.newest_frame()
        while frame is not None:
            filename, line = frame_file(frame)
            if is_user_file(filename):
                return line
            frame = frame.older()
    except Exception:
        pass
    return None


def _on_stop(event):
    try:
        signal = getattr(event, "stop_signal", None)
        if signal and signal not in ("SIGTRAP",):
            SIGNALS["last"] = signal
    except Exception:
        pass


try:
    gdb.events.stop.connect(_on_stop)
except Exception:
    pass


def main():
    steps = []
    output_marks = []
    error = None
    truncated = False

    gdb.execute("set pagination off")
    gdb.execute("set confirm off")
    gdb.execute("set width 0")
    gdb.execute("set breakpoint pending on")
    gdb.execute("set step-mode off")
    # 让信号停下来交给我们判断，而不是直接传给程序
    try:
        gdb.execute("handle SIGSEGV stop print nopass")
        gdb.execute("handle SIGFPE stop print nopass")
        gdb.execute("handle SIGABRT stop print nopass")
    except gdb.error:
        pass

    out_file = STDOUT_PATH
    err_file = STDERR_PATH
    redirect = ""
    if out_file:
        redirect += " > " + out_file
    if err_file:
        redirect += " 2> " + err_file

    install_input_probes()

    try:
        gdb.execute("tbreak main")
        gdb.execute("run < " + STDIN_SOURCE + redirect)
    except gdb.error as exc:
        error = {"type": "StartError", "message": safe_str(exc)[:400], "line": None}

    last_offset = 0
    last_line = None

    while error is None:
        if len(steps) >= MAX_STEPS:
            truncated = True
            break

        # 程序跑到需要第 N+1 行输入了：停下来，让上层去问用户
        if INPUT_STATE["need_input"]:
            error = {
                "type": "InputNeeded",
                "message": "程序正在等待输入",
                "line": INPUT_STATE.get("line") or caller_line() or last_line,
            }
            break

        signal = SIGNALS.pop("last", None)

        # 程序已结束
        try:
            gdb.selected_frame()
        except gdb.error:
            if signal:
                error = {
                    "type": signal,
                    "message": SIG_HINTS.get(signal, signal),
                    "line": last_line,
                }
            break

        try:
            frame = gdb.selected_frame()
            filename, line = frame_file(frame)
        except gdb.error:
            break

        # 已经跑进 libc 之类：退回调用者（若还能退）
        if not is_user_file(filename):
            if signal:
                error = {
                    "type": signal,
                    "message": SIG_HINTS.get(signal, signal),
                    "line": last_line,
                }
                break
            try:
                gdb.execute("finish")
                continue
            except gdb.error as exc:
                message = safe_str(exc)
                if not is_program_exit(message):
                    error = {"type": "Runtime", "message": message[:600], "line": last_line}
                break

        step = {
            "i": len(steps),
            "kind": "exc" if signal else "line",
            "line": line,
            "func": frame.name() or "?",
            "stack": stack_of(frame),
            "vars": locals_of(frame),
        }
        if signal:
            error = {"type": signal, "message": SIG_HINTS.get(signal, signal), "line": line}
            step["error"] = {"type": signal, "message": SIG_HINTS.get(signal, signal)}
        steps.append(step)
        last_line = line

        # 记录此刻已经产生的输出长度（用于把输出对齐到步）
        if out_file and os.path.exists(out_file):
            try:
                size = os.path.getsize(out_file)
                if size > last_offset:
                    output_marks.append([len(steps) - 1, last_offset, size])
                    last_offset = size
            except Exception:
                pass

        if signal:
            break

        try:
            gdb.execute("step")
        except gdb.error as exc:
            message = safe_str(exc)
            if not is_program_exit(message):
                error = {"type": "Runtime", "message": message[:600], "line": line}
            break

    # 收尾：读取程序输出并按步切开
    output = []
    if out_file and os.path.exists(out_file):
        try:
            raw = open(out_file, "rb").read()
            # 国内教材的 C 程序常把控制台设成 GBK，先试 UTF-8 再回退
            try:
                data = raw.decode("utf-8")
            except UnicodeDecodeError:
                data = raw.decode("gbk", errors="replace")
            cursor = 0
            for index, start, end in output_marks:
                output.append([index, data[cursor:end]])
                cursor = end
            if cursor < len(data):
                tail_index = len(steps) - 1 if steps else 0
                output.append([tail_index, data[cursor:]])
        except Exception:
            pass

    payload = {
        "language": "c",
        "steps": steps,
        "output": output,
        "error": error,
        "truncated": truncated,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)


try:
    main()
except Exception as exc:  # noqa: BLE001
    try:
        with open(OUT_PATH, "w", encoding="utf-8") as handle:
            json.dump(
                {
                    "language": "c",
                    "steps": [],
                    "output": [],
                    "error": {"type": "TracerError", "message": safe_str(exc)[:600], "line": None},
                    "truncated": False,
                },
                handle,
                ensure_ascii=False,
            )
    except Exception:
        pass
    sys.stderr.write("tracer error: %s\n" % safe_str(exc))