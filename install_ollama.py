#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
一键安装本地免费模型（Ollama 便携版），装完 codewalk 会自动识别。

    python install_ollama.py                  # 默认装 qwen2.5:3b（约 2GB）
    python install_ollama.py --model qwen2.5:1.5b   # 更小更快
    python install_ollama.py --model qwen2.5-coder:7b  # 更适合看代码，约 4.7GB

特性：
  - 断点续传：网断了重跑会自动接着下
  - 多源回退：GitHub 直连慢就换代理镜像
  - 免安装、不需要管理员权限：解压到 %LOCALAPPDATA%\\Programs\\Ollama
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile

VERSION = "v0.40.21"
ZIP_NAME = "ollama-windows-amd64.zip"
TARGET_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Programs", "Ollama")
ZIP_PATH = os.path.join(TARGET_DIR, "ollama.zip")

SOURCES = [
    f"https://github.com/ollama/ollama/releases/download/{VERSION}/{ZIP_NAME}",
    f"https://ghfast.top/https://github.com/ollama/ollama/releases/download/{VERSION}/{ZIP_NAME}",
    f"https://gh-proxy.com/https://github.com/ollama/ollama/releases/download/{VERSION}/{ZIP_NAME}",
]


def human(size):
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.1f} {unit}"
        size /= 1024


def download():
    os.makedirs(TARGET_DIR, exist_ok=True)

    for source in SOURCES:
        have = os.path.getsize(ZIP_PATH) if os.path.exists(ZIP_PATH) else 0
        print(f"\n下载源：{source}")
        if have:
            print(f"  已有 {human(have)}，尝试续传")

        command = [
            "curl.exe", "-L", "--fail", "--retry", "3", "--retry-delay", "2",
            "-C", "-", "-o", ZIP_PATH, source,
        ]
        started = time.time()
        process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        last_report = 0
        last_size = 0
        stalled = 0
        while process.poll() is None:
            time.sleep(2)
            size = os.path.getsize(ZIP_PATH) if os.path.exists(ZIP_PATH) else 0
            speed = (size - last_size) / 2 / 1024 / 1024
            last_size = size
            now = time.time()
            if now - last_report > 5:
                elapsed = now - started
                print(f"  {human(size)}  {speed:.2f} MB/s  已用 {elapsed:.0f}s", end="\r", flush=True)
                last_report = now
            stalled = stalled + 1 if speed < 0.05 else 0
            if stalled > 15:  # 卡住半分钟以上就换源
                process.kill()
                print("\n  这个源太慢，换下一个")
                break

        if process.returncode == 0:
            print()
            return True

    return False


def extract():
    bin_dir = os.path.join(TARGET_DIR, "bin")
    exe = os.path.join(bin_dir, "ollama.exe")
    if os.path.exists(exe):
        print("已经解压过了")
        return exe

    print("解压中…")
    with zipfile.ZipFile(ZIP_PATH) as archive:
        # 压缩包里是 bin/ollama.exe 的结构
        archive.extractall(TARGET_DIR)
    return os.path.join(TARGET_DIR, "bin", "ollama.exe")


def server_ready(timeout=25):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=1.5) as response:
                if response.status == 200:
                    return True
        except Exception:
            time.sleep(0.8)
    return False


def start_server(exe):
    if server_ready(timeout=1):
        print("服务已经在跑")
        return
    print("启动 Ollama 服务…")
    creation = 0x00000008 if os.name == "nt" else 0  # DETACHED_PROCESS
    subprocess.Popen(
        [exe, "serve"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=creation,
    )
    if not server_ready():
        raise RuntimeError("Ollama 服务没能起来，可以手动运行：" + exe + " serve")


def pull_model(exe, model):
    print(f"\n拉取模型 {model}（第一次会下几百 MB 到几 GB，可随时 Ctrl+C 重跑续传）")
    process = subprocess.Popen([exe, "pull", model], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for raw in process.stdout:
        line = raw.decode("utf-8", errors="replace").strip()
        if line:
            print("  " + line[:110])
    process.wait()
    if process.returncode != 0:
        raise RuntimeError("模型拉取失败，重跑本脚本可以继续")


def configure_codewalk(model):
    """把 codewalk 的接口设置指向本机 Ollama。"""
    settings_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "settings.json")
    data = {"base_url": "", "api_key": "", "model": ""}
    try:
        with open(settings_path, "r", encoding="utf-8") as handle:
            stored = json.load(handle)
        data.update({k: stored.get(k, "") for k in data})
    except Exception:
        pass

    if data.get("base_url") and "11434" not in data["base_url"]:
        print(f"\n注意：你已经配了别的接口（{data['base_url']}），没有覆盖。")
        return

    data["base_url"] = "http://127.0.0.1:11434/v1"
    data["model"] = model
    with open(settings_path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    print("已把 codewalk 的接口设置指向本机 Ollama")


def setup_quiet(quiet):
    """静默模式：pythonw 没有控制台，把输出写进日志，结束时弹个消息框。"""
    if not quiet:
        return None

    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    log_dir = os.path.join(base, "codewalk")
    os.makedirs(log_dir, exist_ok=True)
    log_path = os.path.join(log_dir, "install.log")

    handle = open(log_path, "a", encoding="utf-8", buffering=1)
    sys.stdout = handle
    sys.stderr = handle
    print("\n=== " + time.strftime("%Y-%m-%d %H:%M:%S") + " 开始安装 ===")
    return log_path


def notify(title, message):
    """静默运行时用系统消息框告知结果。"""
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(0, message, title, 0x40)
    except Exception:
        pass


def main():
    parser = argparse.ArgumentParser(description="安装本地免费模型（Ollama）")
    parser.add_argument("--model", default="qwen2.5:3b", help="要拉取的模型，默认 qwen2.5:3b")
    parser.add_argument("--skip-model", action="store_true", help="只装程序，不拉模型")
    parser.add_argument("--quiet", action="store_true", help="不显示黑窗口，日志写到文件，结束时弹提示")
    args = parser.parse_args()

    log_path = setup_quiet(args.quiet)

    code = _install(args)
    if args.quiet:
        if code == 0:
            notify("codewalk", "本地模型装好了。\n回到 codewalk 点「让 AI 深入分析」就能用。")
        else:
            notify("codewalk", "安装没完成，可以再双击一次接着装。\n详情看日志：\n" + str(log_path))
    return code


def _install(args):
    print("目标目录：", TARGET_DIR)

    exe = os.path.join(TARGET_DIR, "bin", "ollama.exe")
    if not os.path.exists(exe):
        if not os.path.exists(ZIP_PATH) or os.path.getsize(ZIP_PATH) < 100 * 1024 * 1024:
            if not download():
                print("\n下载失败：网络太慢或被拦截。可以稍后重跑本脚本，会断点续传。")
                return 1
        try:
            exe = extract()
        except zipfile.BadZipFile:
            print("压缩包不完整，删掉重跑：", ZIP_PATH)
            return 1

    print("程序位置：", exe)

    try:
        start_server(exe)
    except Exception as exc:
        print("启动失败：", exc)
        return 1

    if not args.skip_model:
        try:
            pull_model(exe, args.model)
        except Exception as exc:
            print("拉模型失败：", exc)
            return 1
        configure_codewalk(args.model)

    print("\n完成。回到 codewalk 点「让 AI 深入分析」就能用本地模型了。")
    print("（也可以在齿轮里点「检测本地模型」确认一下）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())