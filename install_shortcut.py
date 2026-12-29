#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成图标 + 创建桌面 / 文件夹快捷方式。

    python install_shortcut.py            # 生成图标并建快捷方式
    python install_shortcut.py --no-desktop
"""

import argparse
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
ICON = os.path.join(ASSETS, "codewalk.ico")
INSTALLER_ICON = os.path.join(ASSETS, "install-ollama.ico")
TARGET = os.path.join(HERE, "codewalk.pyw")
INSTALLER_TARGET = os.path.join(HERE, "install_ollama.cmd")


def make_icon():
    """画一个圆角方块 + 尖括号标记，输出多尺寸 ico。"""
    from PIL import Image, ImageDraw

    scale = 8
    size = 256
    canvas = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))

    # 渐变底
    gradient = Image.new("RGB", (size * scale, size * scale))
    draw_gradient = ImageDraw.Draw(gradient)
    start = (59, 110, 245)
    end = (124, 92, 255)
    for y in range(size * scale):
        ratio = y / (size * scale)
        draw_gradient.line(
            [(0, y), (size * scale, y)],
            fill=(
                int(start[0] + (end[0] - start[0]) * ratio),
                int(start[1] + (end[1] - start[1]) * ratio),
                int(start[2] + (end[2] - start[2]) * ratio),
            ),
        )

    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * scale - 1, size * scale - 1], radius=58 * scale, fill=255
    )
    canvas.paste(gradient, (0, 0), mask)

    # 尖括号
    draw = ImageDraw.Draw(canvas)
    stroke = 15 * scale
    white = (255, 255, 255, 255)
    cx = size * scale / 2
    cy = size * scale / 2

    draw.line(
        [(cx - 14 * scale, cy - 30 * scale), (cx - 52 * scale, cy), (cx - 14 * scale, cy + 30 * scale)],
        fill=white, width=stroke, joint="curve",
    )
    draw.line(
        [(cx + 14 * scale, cy - 30 * scale), (cx + 52 * scale, cy), (cx + 14 * scale, cy + 30 * scale)],
        fill=white, width=stroke, joint="curve",
    )

    os.makedirs(ASSETS, exist_ok=True)
    icon = canvas.resize((size, size), Image.LANCZOS)
    icon.save(ICON, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return ICON


def pythonw_path():
    candidate = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    return candidate if os.path.isfile(candidate) else sys.executable


def stable_icon(source=None, filename="codewalk.ico"):
    """把图标复制到固定位置，避免快捷方式指向工程目录（目录一挪图标就没了）。"""
    source = source or ICON
    target_dir = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "codewalk")
    os.makedirs(target_dir, exist_ok=True)
    target = os.path.join(target_dir, filename)
    shutil.copyfile(source, target)
    return target


def make_installer_icon():
    """给「安装本地模型」脚本画一个下载箭头图标。"""
    from PIL import Image, ImageDraw

    scale = 8
    size = 256
    canvas = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))

    gradient = Image.new("RGB", (size * scale, size * scale))
    painter = ImageDraw.Draw(gradient)
    start = (18, 133, 92)
    end = (58, 110, 245)
    for y in range(size * scale):
        ratio = y / (size * scale)
        painter.line(
            [(0, y), (size * scale, y)],
            fill=(
                int(start[0] + (end[0] - start[0]) * ratio),
                int(start[1] + (end[1] - start[1]) * ratio),
                int(start[2] + (end[2] - start[2]) * ratio),
            ),
        )

    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * scale - 1, size * scale - 1], radius=58 * scale, fill=255
    )
    canvas.paste(gradient, (0, 0), mask)

    draw = ImageDraw.Draw(canvas)
    white = (255, 255, 255, 255)
    cx = size * scale / 2
    cy = size * scale / 2
    width = 14 * scale

    # 向下箭头
    draw.line([(cx, cy - 38 * scale), (cx, cy + 18 * scale)], fill=white, width=width)
    draw.line(
        [(cx - 27 * scale, cy - 8 * scale), (cx, cy + 20 * scale), (cx + 27 * scale, cy - 8 * scale)],
        fill=white, width=width, joint="curve",
    )
    # 底部托盘
    draw.line(
        [(cx - 34 * scale, cy + 40 * scale), (cx + 34 * scale, cy + 40 * scale)],
        fill=white, width=width,
    )

    os.makedirs(ASSETS, exist_ok=True)
    icon = canvas.resize((size, size), Image.LANCZOS)
    icon.save(INSTALLER_ICON, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return INSTALLER_ICON


def pythonw_path():
    """优先用 pythonw.exe，避免点快捷方式弹黑窗口。"""
    candidate = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    return candidate if os.path.exists(candidate) else sys.executable


def create_installer_shortcut(directory):
    """建一个「安装本地模型」的快捷方式：静默安装，不弹黑窗口。"""
    import subprocess

    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, "安装本地AI模型.lnk")
    icon = stable_icon(INSTALLER_ICON, "install-ollama.ico")
    runner = pythonw_path()
    arguments = f'"{os.path.join(HERE, "install_ollama.py")}" --quiet'
    script = (
        "$ws = New-Object -ComObject WScript.Shell;"
        f"$s = $ws.CreateShortcut('{path}');"
        f"$s.TargetPath = '{runner}';"
        f"$s.Arguments = '{arguments}';"
        f"$s.WorkingDirectory = '{HERE}';"
        f"$s.IconLocation = '{icon},0';"
        "$s.Description = '下载并安装本机免费模型（Ollama），后台进行';"
        "$s.Save();"
    )
    result = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True,
        text=True,
        creationflags=0x08000000,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "创建快捷方式失败")
    return path


def create_shortcut(directory, name="codewalk"):
    """用 PowerShell 的 WScript.Shell 建快捷方式，避免额外依赖。"""
    import subprocess

    os.makedirs(directory, exist_ok=True)
    path = os.path.join(directory, name + ".lnk")
    icon = stable_icon()
    script = (
        "$ws = New-Object -ComObject WScript.Shell;"
        f"$s = $ws.CreateShortcut('{path}');"
        f"$s.TargetPath = '{pythonw_path()}';"
        f"$s.Arguments = '\"{TARGET}\"';"
        f"$s.WorkingDirectory = '{HERE}';"
        f"$s.IconLocation = '{icon},0';"
        "$s.Description = 'codewalk · 逐行看代码怎么跑';"
        "$s.Save();"
    )
    result = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "创建快捷方式失败")
    return path


def refresh_icon_cache():
    """让资源管理器重新读图标，否则可能还显示成白纸文件。"""
    import subprocess

    for command in (
        ["ie4uinit.exe", "-show"],
        ["ie4uinit.exe", "-ClearIconCache"],
    ):
        try:
            subprocess.run(command, capture_output=True, timeout=15)
        except Exception:
            continue


def desktop_path():
    import subprocess

    result = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command",
         "[Environment]::GetFolderPath('Desktop')"],
        capture_output=True, text=True,
    )
    return result.stdout.strip() or os.path.join(os.path.expanduser("~"), "Desktop")


def main():
    parser = argparse.ArgumentParser(description="生成 codewalk 图标与快捷方式")
    parser.add_argument("--no-desktop", action="store_true", help="只在程序目录建快捷方式")
    args = parser.parse_args()

    icon = make_icon()
    print("图标 ->", icon)

    make_installer_icon()
    print("安装脚本图标 ->", INSTALLER_ICON)

    local = create_shortcut(HERE)
    print("快捷方式 ->", local)

    if not args.no_desktop:
        desktop = desktop_path()
        try:
            placed = create_shortcut(desktop)
            print("桌面快捷方式 ->", placed)
        except Exception as exc:
            print("桌面快捷方式创建失败：", exc)

    # 「安装本地模型」的快捷方式，程序目录和桌面都放一份
    try:
        create_installer_shortcut(HERE)
        if not args.no_desktop:
            print("桌面安装脚本 ->", create_installer_shortcut(desktop_path()))
    except Exception as exc:
        print("安装脚本快捷方式创建失败：", exc)

    refresh_icon_cache()
    print("\n完成。双击桌面上的 codewalk 图标即可启动。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())