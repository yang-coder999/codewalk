#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
codewalk · 桌面启动器

双击后：
  1. 在本进程里起服务（127.0.0.1:8765）
  2. 用 Edge / Chrome 的「应用窗口」模式打开，没有地址栏和标签栏
  3. 关掉窗口时，服务一起退出

用 pythonw.exe 运行就不会弹出黑色控制台窗口（快捷方式已经这么配好了）。
"""

import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

PORT = 8765
URL = f"http://127.0.0.1:{PORT}"
PROFILE = os.path.join(
    os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "codewalk", "profile"
)

BROWSERS = [
    r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
    r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
    r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
    r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
]

LOG_PATH = os.path.join(os.path.dirname(PROFILE), "launch.log")


def log(message):
    """pythonw 没有控制台，把关键步骤写到日志里，出问题时能查。"""
    try:
        os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
        with open(LOG_PATH, "a", encoding="utf-8") as handle:
            handle.write(time.strftime("%H:%M:%S ") + str(message) + "\n")
    except Exception:
        pass


def server_alive():
    """用瞬时探活接口，并确认对面真的是 codewalk（不是别人占了端口）。"""
    try:
        with urllib.request.urlopen(URL + "/api/ping", timeout=1.0) as response:
            if response.status != 200:
                return False
            payload = json.loads(response.read().decode("utf-8"))
        return payload.get("app") == "codewalk"
    except Exception:
        return False


def start_server():
    """在后台线程里跑服务，返回 httpd 以便退出时关闭。"""
    import server
    from http.server import ThreadingHTTPServer

    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), server.Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


def find_browser():
    for candidate in BROWSERS:
        path = os.path.expandvars(candidate)
        if os.path.isfile(path):
            return path
    return None


def launch_window(browser):
    os.makedirs(PROFILE, exist_ok=True)
    args = [
        browser,
        f"--app={URL}",
        f"--user-data-dir={PROFILE}",
        "--no-first-run",
        "--no-default-browser-check",
        "--window-size=1320,880",
        "--disable-features=Translate,MediaRouter",
        "--lang=zh-CN",
    ]
    return subprocess.Popen(
        args,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=0x08000000,   # 别让浏览器再带出一个控制台
    )


def redirect_std_streams():
    """pythonw 下 sys.stdout / sys.stderr 是 None，任何 print 都会炸。
    这里把它们接到日志文件，既避免崩溃，也方便排查。"""
    if sys.stdout is not None and sys.stderr is not None:
        return
    try:
        os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
        stream = open(LOG_PATH, "a", encoding="utf-8", buffering=1)
    except Exception:
        return
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


APP_TITLE = "codewalk · 逐行看代码怎么跑"


def find_app_window(target_pid=None):
    """看应用窗口还在不在，返回 [(标题, 进程号)]。

    只盯进程不够：Edge 会把窗口「委托」给已在跑的实例，
    所以按窗口本身判断；一旦确定过窗口进程，后续只认这个进程的窗口，
    免得用户另外在普通浏览器标签里打开同一页面也被当成应用窗口。
    """
    try:
        import ctypes

        user32 = ctypes.windll.user32
        found = []

        prototype = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_ssize_t)

        def callback(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return 1
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return 1
            buffer = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buffer, length + 1)
            title = buffer.value
            if "codewalk" not in title.lower():
                return 1
            if _window_process_name(hwnd) not in ("msedge.exe", "chrome.exe"):
                return 1
            pid = _window_pid(hwnd)
            if target_pid is not None and pid != target_pid:
                return 1
            found.append((title, pid))
            return 1

        user32.EnumWindows(prototype(callback), 0)
        return found
    except Exception:
        return []


def _window_pid(hwnd):
    import ctypes

    user32 = ctypes.windll.user32
    user32.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
    pid = ctypes.c_uint(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def _window_process_name(hwnd):
    import ctypes

    kernel32 = ctypes.windll.kernel32
    user32 = ctypes.windll.user32
    user32.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint)]
    kernel32.OpenProcess.restype = ctypes.c_void_p
    kernel32.OpenProcess.argtypes = [ctypes.c_uint, ctypes.c_int, ctypes.c_uint]
    kernel32.QueryFullProcessImageNameW.argtypes = [
        ctypes.c_void_p, ctypes.c_uint, ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_uint)
    ]
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]

    pid = ctypes.c_uint(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return ""
    handle = kernel32.OpenProcess(0x1000, 0, pid.value)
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


def ollama_exe():
    """本机装过 Ollama 就返回它的路径（安装脚本放在 Programs/Ollama 下）。"""
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    for candidate in (
        os.path.join(base, "Programs", "Ollama", "ollama.exe"),
        os.path.join(base, "Programs", "Ollama", "bin", "ollama.exe"),
    ):
        if os.path.exists(candidate):
            return candidate
    found = shutil.which("ollama")
    return found or ""


def ensure_ollama():
    """本地模型服务没跑就悄悄拉起来，省得用户每次还得手动开。"""
    exe = ollama_exe()
    if not exe:
        return

    try:
        with socket.create_connection(("127.0.0.1", 11434), timeout=0.4):
            log("ollama already running")
            return
    except OSError:
        pass

    try:
        subprocess.Popen(
            [exe, "serve"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=0x08000000,
        )
        log("ollama started")
    except Exception as exc:  # noqa: BLE001
        log(f"ollama start failed: {exc}")


def main():
    redirect_std_streams()
    log("=== launch ===")
    ensure_ollama()
    started_here = False
    httpd = None

    if server_alive():
        log("reuse existing server")
    else:
        try:
            httpd = start_server()
            started_here = True
            log(f"server started on {PORT}")
        except OSError as exc:
            log(f"bind failed: {exc}")

    for _ in range(40):
        if server_alive():
            break
        time.sleep(0.12)

    if not server_alive():
        log("server not reachable, giving up")
        _fail("服务没能启动，端口 %d 可能被占用。" % PORT)
        return 1

    log("server reachable")

    browser = find_browser()
    if browser is None:
        log("no browser found, using default")
        import webbrowser

        webbrowser.open(URL)
        _wait_forever()
        return 0

    log(f"launching window: {browser}")
    try:
        process = launch_window(browser)
    except Exception as exc:
        log(f"launch failed: {exc}")
        _fail("启动窗口失败：%s" % exc)
        return 1

    log(f"window pid {process.pid}")

    # 先等窗口真正出现（Edge 可能把窗口委托给已有实例，进程会立刻退出）
    appeared = False
    window_pid = None
    for _ in range(40):
        windows = find_app_window()
        if windows:
            appeared = True
            window_pid = windows[0][1]
            break
        time.sleep(0.5)
    log(f"window appeared: {appeared} (pid {window_pid})")

    if not appeared:
        if started_here and httpd is not None:
            httpd.shutdown()
        log("give up: no window")
        _fail("窗口没能打开。可以试试用浏览器打开 " + URL)
        return 1

    # 之后只认这个进程的窗口；消失并持续几秒就当作关闭
    missing = 0
    while True:
        if find_app_window(window_pid):
            missing = 0
        else:
            missing += 1
            if missing >= 4:
                log("window closed")
                break
        time.sleep(1)

    if started_here and httpd is not None:
        httpd.shutdown()
        log("server stopped")

    # 顺手收掉本次拉起的浏览器进程，避免后台常驻
    try:
        if process.poll() is None:
            process.terminate()
            log("browser terminated")
    except Exception:
        pass

    return 0


def _wait_forever():
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass


def _fail(message):
    """pythonw 下没有控制台，用系统弹窗告知。"""
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, message, "codewalk", 0x10)
    except Exception:
        sys.stderr.write(message + "\n")


if __name__ == "__main__":
    raise SystemExit(main())