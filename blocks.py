# -*- coding: utf-8 -*-
"""把源码切成「一部分一部分」，供界面里的分段导航使用。"""

import ast
import re

_C_KINDS = (
    ("for", "for"),
    ("while", "while"),
    ("switch", "switch"),
    ("do", "while"),
    ("else if", "if"),
    ("if", "if"),
    ("else", "if"),
    ("struct", "struct"),
    ("union", "struct"),
    ("enum", "struct"),
)

_PY_KIND_NAMES = {
    ast.FunctionDef: "def",
    ast.AsyncFunctionDef: "def",
    ast.ClassDef: "class",
    ast.For: "for",
    ast.AsyncFor: "for",
    ast.While: "while",
    ast.If: "if",
    ast.Try: "try",
    ast.With: "with",
    ast.Import: "import",
    ast.ImportFrom: "import",
}


def blocks_python(source):
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return []

    lines = source.splitlines()
    out = []

    def walk(statements, depth):
        for node in statements:
            end = getattr(node, "end_lineno", None) or node.lineno
            kind = _PY_KIND_NAMES.get(type(node), "stmt")
            label = lines[node.lineno - 1].strip()[:90] if node.lineno - 1 < len(lines) else ""
            out.append(
                {"start": node.lineno, "end": end, "depth": depth, "kind": kind, "label": label}
            )
            for field in ("body", "orelse", "finalbody"):
                child = getattr(node, field, None)
                if isinstance(child, list) and child and isinstance(child[0], ast.stmt):
                    walk(child, depth + 1)
            for handler in getattr(node, "handlers", []) or []:
                walk(handler.body, depth + 1)

    walk(tree.body, 0)
    return out


# ---------------------------------------------------------------------------
# C
# ---------------------------------------------------------------------------

def _strip_c_line(line, in_block_comment):
    """去掉 // 与 /* */ 注释，返回 (剩下的代码, 是否仍在块注释里)。"""
    out = []
    index = 0
    while index < len(line):
        if in_block_comment:
            end = line.find("*/", index)
            if end == -1:
                return "".join(out), True
            index = end + 2
            in_block_comment = False
            continue

        block = line.find("/*", index)
        single = line.find("//", index)

        if single != -1 and (block == -1 or single < block):
            out.append(line[index:single])
            return "".join(out), False
        if block == -1:
            out.append(line[index:])
            return "".join(out), False

        out.append(line[index:block])
        index = block + 2
        in_block_comment = True

    return "".join(out), in_block_comment


_STRING_RE = re.compile(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'')


def _c_kind(text):
    stripped = text.strip()
    # } else { 这类，先剥掉行首的右花括号再判断
    while stripped.startswith("}"):
        stripped = stripped[1:].strip()
    if not stripped:
        return None

    lowered = stripped.lower()
    for keyword, kind in _C_KINDS:
        if (
            lowered == keyword
            or lowered.startswith(keyword + " ")
            or lowered.startswith(keyword + "(")
        ):
            return kind

    # 函数定义：以 ) 结尾
    if stripped.endswith(")") or (")" in stripped and "(" in stripped):
        return "def"
    return "stmt"


def blocks_c(source):
    """用花括号配平做分段。

    要点：入栈和出栈必须逐字符配对，初始化列表里的 { } 也要占位（只是不产出块），
    否则 `int m[2][2] = {{1,2},{3,4}};` 会把外层函数块提前关掉。
    """
    lines = source.splitlines()
    out = []

    # 栈里每项：{"start", "kind"(None 表示不是代码块), "label", "depth"}
    stack = []
    in_block_comment = False
    last_code_line = ""

    for number, raw in enumerate(lines, start=1):
        code, in_block_comment = _strip_c_line(raw, in_block_comment)
        code = _STRING_RE.sub('""', code)

        if "{" not in code and "}" not in code:
            if code.strip():
                last_code_line = raw.strip()
            continue

        index = 0
        while index < len(code):
            char = code[index]
            if char == "{":
                prefix = code[:index].strip()
                # 初始化列表（int a[3] = {...}）不是代码块，但也要占位；
                # 已经处在初始化列表里的 { 同样只是嵌套的花括号
                is_init = prefix.endswith("=") or (stack and stack[-1]["kind"] is None)
                if is_init:
                    stack.append({"start": number, "kind": None, "label": "", "depth": 0})
                else:
                    label = prefix.lstrip("}").strip()
                    if not label:
                        # Allman 风格：花括号单独一行，用上一行当标签
                        label = last_code_line
                    stack.append(
                        {
                            "start": number,
                            "kind": _c_kind(label) or "stmt",
                            "label": (label or raw.strip())[:90],
                            "depth": sum(1 for frame in stack if frame["kind"]),
                        }
                    )
            elif char == "}":
                if stack:
                    frame = stack.pop()
                    if frame["kind"]:
                        out.append(
                            {
                                "start": frame["start"],
                                "end": number,
                                "depth": frame["depth"],
                                "kind": frame["kind"],
                                "label": frame["label"],
                            }
                        )
            index += 1

        if code.strip():
            last_code_line = code.strip()

    last = len(lines)
    while stack:
        frame = stack.pop()
        if frame["kind"]:
            out.append(
                {
                    "start": frame["start"],
                    "end": last,
                    "depth": frame["depth"],
                    "kind": frame["kind"],
                    "label": frame["label"],
                }
            )

    # 补上不在任何块里的顶层语句
    covered = set()
    for block in out:
        if block["depth"] == 0:
            covered.update(range(block["start"], block["end"] + 1))

    in_block_comment = False
    for number, raw in enumerate(lines, start=1):
        code, in_block_comment = _strip_c_line(raw, in_block_comment)
        stripped = raw.strip()
        if not stripped or number in covered:
            continue
        if stripped.startswith(("//", "/*", "*", "#", "}")):
            continue
        if "{" in code or "}" in code:
            continue
        # Allman 风格里「函数头单独一行、花括号在下一行」，别把函数头当成独立语句
        following = lines[number] if number < len(lines) else ""
        if following.strip().startswith("{"):
            continue
        out.append(
            {"start": number, "end": number, "depth": 0, "kind": "stmt", "label": stripped[:90]}
        )

    out.sort(key=lambda block: (block["start"], block["depth"]))
    return out


def for_language(language, source):
    if language == "python":
        return blocks_python(source)
    if language == "c":
        return blocks_c(source)
    return []