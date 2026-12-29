# -*- coding: utf-8 -*-
"""
让本机的豆包桌面版充当「思考员」。

这里只负责三件事，都是安全、可撤销的：
  1. 把问题写成一个 md 文件（默认 D:\\豆包\\codewalk，不可写时自动降级）
  2. 把问题复制到剪贴板
  3. 把豆包窗口唤到前台

**刻意不代替用户输入**：往聊天窗口盲打字会误触、串到别的会话，
所以只做到「问题已就位」，Ctrl+V 和回车由用户自己按。
"""

import ctypes
import os
import subprocess
import time
import uuid

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SW_RESTORE = 9

HANDLE = ctypes.c_void_p

# --- 64 位下必须声明签名，否则句柄会被截断成 int32，一用就崩 ---
kernel32.GlobalAlloc.restype = HANDLE
kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
kernel32.GlobalLock.restype = HANDLE
kernel32.GlobalLock.argtypes = [HANDLE]
kernel32.GlobalUnlock.restype = ctypes.c_int
kernel32.GlobalUnlock.argtypes = [HANDLE]
kernel32.GlobalFree.restype = HANDLE
kernel32.GlobalFree.argtypes = [HANDLE]
kernel32.OpenProcess.restype = HANDLE
kernel32.OpenProcess.argtypes = [ctypes.c_uint, ctypes.c_int, ctypes.c_uint]
kernel32.CloseHandle.restype = ctypes.c_int
kernel32.CloseHandle.argtypes = [HANDLE]
kernel32.QueryFullProcessImageNameW.restype = ctypes.c_int
kernel32.QueryFullProcessImageNameW.argtypes = [
    HANDLE, ctypes.c_uint, ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_uint)
]

user32.OpenClipboard.restype = ctypes.c_int
user32.OpenClipboard.argtypes = [HANDLE]
user32.EmptyClipboard.restype = ctypes.c_int
user32.CloseClipboard.restype = ctypes.c_int
user32.GetClipboardData.restype = HANDLE
user32.GetClipboardData.argtypes = [ctypes.c_uint]
user32.SetClipboardData.restype = HANDLE
user32.SetClipboardData.argtypes = [ctypes.c_uint, HANDLE]
user32.GetWindowThreadProcessId.restype = ctypes.c_uint
user32.GetWindowThreadProcessId.argtypes = [HANDLE, ctypes.POINTER(ctypes.c_uint)]
user32.GetWindowTextLengthW.restype = ctypes.c_int
user32.GetWindowTextLengthW.argtypes = [HANDLE]
user32.GetWindowTextW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [HANDLE, ctypes.c_wchar_p, ctypes.c_int]
user32.IsWindowVisible.restype = ctypes.c_int
user32.IsWindowVisible.argtypes = [HANDLE]
user32.GetForegroundWindow.restype = HANDLE
user32.SetForegroundWindow.restype = ctypes.c_int
user32.SetForegroundWindow.argtypes = [HANDLE]
user32.ShowWindow.restype = ctypes.c_int
user32.ShowWindow.argtypes = [HANDLE, ctypes.c_int]
user32.IsIconic.restype = ctypes.c_int
user32.IsIconic.argtypes = [HANDLE]

EXE_CANDIDATES = [
    os.path.expandvars(r"%LOCALAPPDATA%\Doubao\Application\Doubao.exe"),
    os.path.expandvars(r"%ProgramFiles%\Doubao\Doubao.exe"),
    os.path.expandvars(r"%ProgramFiles(x86)%\Doubao\Doubao.exe"),
]

# 豆包相关的问题 / 回答都放在这个目录里，方便豆包用「本地电脑」直接读
QUESTION_DIR = os.environ.get("CODEWALK_DOUBAO_DIR", r"D:\豆包\codewalk")

_QUESTION_DIR_CACHE = None


# ---------------------------------------------------------------------------
# 问题文件
# ---------------------------------------------------------------------------

def question_dir():
    """挑一个真正能写的目录。

    D:\\豆包 这类目录常常只有管理员可写（ACL 里 Users 只有 RX），
    所以依次尝试，最后退回本机应用数据目录。
    """
    global _QUESTION_DIR_CACHE
    if _QUESTION_DIR_CACHE:
        return _QUESTION_DIR_CACHE

    candidates = [
        QUESTION_DIR,
        os.path.dirname(QUESTION_DIR),
        os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "codewalk", "doubao"),
    ]

    for directory in candidates:
        if not directory:
            continue
        try:
            os.makedirs(directory, exist_ok=True)
            probe = os.path.join(directory, ".codewalk-write-test")
            with open(probe, "w", encoding="utf-8") as handle:
                handle.write("ok")
            os.remove(probe)
        except Exception:
            continue
        _QUESTION_DIR_CACHE = directory
        return directory

    import tempfile

    _QUESTION_DIR_CACHE = tempfile.gettempdir()
    return _QUESTION_DIR_CACHE


def write_question(question, title="问题"):
    """把问题写成一个 md 文件，返回路径。豆包可以按路径直接读。"""
    directory = question_dir()
    stamp = time.strftime("%Y%m%d-%H%M%S")
    # 同一秒里连点两次也不能互相覆盖
    unique = uuid.uuid4().hex[:6]
    try:
        path = os.path.join(directory, f"{title}-{stamp}-{unique}.md")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(question)
        return path
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# 窗口
# ---------------------------------------------------------------------------

def _window_pid(hwnd):
    pid = ctypes.c_uint(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def _window_process_name(hwnd):
    pid = _window_pid(hwnd)
    if not pid:
        return ""
    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
    if not handle:
        return ""
    try:
        buffer = ctypes.create_unicode_buffer(1024)
        size = ctypes.c_uint(1024)
        if kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            return os.path.basename(buffer.value).lower()
        return ""
    finally:
        kernel32.CloseHandle(handle)


class _Rect(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


def _window_area(hwnd):
    rect = _Rect()
    if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
        return max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)
    return 0


user32.GetWindowRect.argtypes = [HANDLE, ctypes.POINTER(_Rect)]


def find_window():
    """返回属于 Doubao.exe 的最大可见窗口，找不到返回 0。

    豆包可能同时开着主窗口和工作台小窗，挑面积最大的那个当主窗口。
    """
    found = []

    prototype = ctypes.WINFUNCTYPE(ctypes.c_int, HANDLE, ctypes.c_ssize_t)

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return 1
        if user32.GetWindowTextLengthW(hwnd) <= 0:
            return 1
        if _window_process_name(hwnd) == "doubao.exe":
            found.append((_window_area(hwnd), hwnd))
        return 1

    user32.EnumWindows(prototype(callback), 0)
    if not found:
        return 0
    found.sort(reverse=True)
    return found[0][1]


def exe_path():
    for candidate in EXE_CANDIDATES:
        if os.path.isfile(candidate):
            return candidate
    return None


def available():
    return bool(exe_path())


def ensure_running(timeout=20):
    hwnd = find_window()
    if hwnd:
        return hwnd

    path = exe_path()
    if not path:
        raise RuntimeError("没找到豆包桌面版")

    subprocess.Popen([path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=0x08000000)
    deadline = time.time() + timeout
    while time.time() < deadline:
        time.sleep(0.7)
        hwnd = find_window()
        if hwnd:
            return hwnd
    raise RuntimeError("豆包启动超时")


def focus(hwnd):
    """把窗口切到前台，并确认前台确实属于同一个豆包进程。"""
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    user32.SetForegroundWindow(hwnd)
    time.sleep(0.45)
    return _window_pid(user32.GetForegroundWindow()) == _window_pid(hwnd)


# ---------------------------------------------------------------------------
# 剪贴板
# ---------------------------------------------------------------------------

def _open_clipboard(retries=12):
    for _ in range(retries):
        if user32.OpenClipboard(None):
            return True
        time.sleep(0.08)
    return False


def set_clipboard(text):
    if not _open_clipboard():
        raise RuntimeError("打不开剪贴板")
    try:
        user32.EmptyClipboard()
        data = text.encode("utf-16-le") + b"\x00\x00"
        handle = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not handle:
            raise RuntimeError("剪贴板内存分配失败")
        pointer = kernel32.GlobalLock(handle)
        if not pointer:
            kernel32.GlobalFree(handle)
            raise RuntimeError("剪贴板内存锁定失败")
        ctypes.memmove(pointer, data, len(data))
        kernel32.GlobalUnlock(handle)

        if not user32.SetClipboardData(CF_UNICODETEXT, handle):
            # 交给系统之后句柄归系统所有，失败则要自己释放
            kernel32.GlobalFree(handle)
            raise RuntimeError("写入剪贴板失败")
    finally:
        user32.CloseClipboard()


def get_clipboard():
    if not _open_clipboard():
        return ""
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return ""
        pointer = kernel32.GlobalLock(handle)
        if not pointer:
            return ""
        try:
            return ctypes.wstring_at(ctypes.cast(pointer, ctypes.c_wchar_p))
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


# ---------------------------------------------------------------------------
# 对外入口
# ---------------------------------------------------------------------------

def prepare(question, focus_window=True, save_file=True):
    """把问题准备好交给豆包：存文件 → 复制 → 唤到前台。"""
    if not available():
        raise RuntimeError("这台机器上没找到豆包桌面版")

    path = write_question(question) if save_file else ""
    hwnd = ensure_running()
    set_clipboard(question)

    focused = True
    if focus_window:
        focused = bool(focus(hwnd))

    return {
        "ok": True,
        "focused": focused,
        "file": path,
        "question_length": len(question),
    }


if __name__ == "__main__":
    print("exe:", exe_path())
    print("window:", find_window())
    print("available:", available())
    print("question dir:", question_dir())