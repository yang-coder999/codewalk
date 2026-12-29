# -*- coding: utf-8 -*-
"""
代码优化建议（本地规则，不联网）。

只看源码文本，给出三类问题：
  - 复杂度：循环嵌套、列表成员判断、循环内重复计算
  - 内存：字符串累加、无谓的大列表、malloc 不释放
  - 可读性：range(len())、== True、裸 except、缺少 with 等

每条建议都带行号，界面点一下就能跳到对应行。
"""

import ast
import re

# ---------------------------------------------------------------------------
# 数据结构
# ---------------------------------------------------------------------------

def finding(severity, category, line, title, detail, suggestion, example=None):
    item = {
        "severity": severity,
        "category": category,
        "line": line,
        "title": title,
        "detail": detail,
        "suggestion": suggestion,
    }
    if example:
        item["example"] = example
    return item


# ---------------------------------------------------------------------------
# Python
# ---------------------------------------------------------------------------

class _PyVisitor(ast.NodeVisitor):
    def __init__(self, source):
        self.lines = source.splitlines()
        self.findings = []
        self.max_loop_depth = 0
        self._loop_stack = []
        self._parents = {}
        self.tree = None

    def analyze(self, tree):
        self.tree = tree
        self._build_parents(tree)
        self.list_names = self._collect_list_names(tree)
        self.visit(tree)
        return self.findings

    @staticmethod
    def _is_list_expr(value):
        if isinstance(value, (ast.List, ast.ListComp)):
            return True
        if isinstance(value, ast.Call) and isinstance(value.func, ast.Name):
            return value.func.id in ("list", "sorted", "reversed")
        return False

    def _collect_list_names(self, tree):
        """记住哪些变量装的是列表，后面判断 `x in 名字` 才有依据。"""
        names = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and self._is_list_expr(node.value):
                        names.add(target.id)
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
                if self._is_list_expr(node.value):
                    names.add(node.target.id)
        return names

    def _build_parents(self, node, parent=None):
        for child in ast.iter_child_nodes(node):
            self._parents[child] = parent
            self._build_parents(child, node)

    def _line(self, node):
        return getattr(node, "lineno", 0)

    def _inside_with(self, node):
        current = self._parents.get(node)
        while current is not None:
            if isinstance(current, (ast.With, ast.AsyncWith)):
                return True
            current = self._parents.get(current)
        return False

    # --- 循环 ---
    def visit_For(self, node):
        self._enter_loop(node)
        self.generic_visit(node)
        self._exit_loop()

    def visit_AsyncFor(self, node):
        self.visit_For(node)

    def visit_While(self, node):
        self._enter_loop(node)
        self.generic_visit(node)
        self._exit_loop()

    def _enter_loop(self, node):
        self._loop_stack.append(node)
        depth = len(self._loop_stack)
        self.max_loop_depth = max(self.max_loop_depth, depth)

        if depth >= 2:
            outer = self._loop_stack[0]
            self.findings.append(
                finding(
                    "high",
                    "复杂度",
                    self._line(node),
                    f"循环嵌套 {depth} 层，复杂度至少 O(n^{depth})",
                    f"外层循环在第 {self._line(outer)} 行，内层在第 {self._line(node)} 行。"
                    "如果两层都在遍历同一批数据，数据量翻倍耗时会变成 4 倍甚至更多。",
                    "考虑用哈希表（dict / set）把「查找」从 O(n) 降到 O(1)，"
                    "或者先排序再用双指针，通常能把 O(n²) 降到 O(n log n) 或 O(n)。",
                )
            )

    def _exit_loop(self):
        self._loop_stack.pop()

    def _in_loop(self):
        return bool(self._loop_stack)

    # --- range(len(x)) ---
    def visit_Call(self, node):
        if (
            isinstance(node.func, ast.Name)
            and node.func.id == "range"
            and len(node.args) == 1
            and isinstance(node.args[0], ast.Call)
            and isinstance(node.args[0].func, ast.Name)
            and node.args[0].func.id == "len"
        ):
            target = ""
            inner = node.args[0]
            if inner.args and isinstance(inner.args[0], ast.Name):
                target = inner.args[0].id
            self.findings.append(
                finding(
                    "low",
                    "可读性",
                    self._line(node),
                    "用 range(len(x)) 再加下标取值",
                    "这种写法要同时维护下标和元素，容易看错，也容易越界。",
                    f"直接用 enumerate('{target or 'x'}')，同时拿到下标和元素。",
                    "for i, item in enumerate(xs):\n    print(i, item)",
                )
            )

        # 循环里反复求长度
        if (
            isinstance(node.func, ast.Name)
            and node.func.id == "len"
            and self._in_loop()
            and isinstance(node.args[0] if node.args else None, (ast.List, ast.Dict, ast.Set))
        ):
            self.findings.append(
                finding(
                    "low",
                    "复杂度",
                    self._line(node),
                    "循环里反复构造容器再求长度",
                    "每次迭代都新建一个容器，长度其实没变。",
                    "把长度提到循环外面算一次。",
                )
            )

        # 循环里排序
        if isinstance(node.func, ast.Name) and node.func.id in ("sorted", "sort") and self._in_loop():
            self.findings.append(
                finding(
                    "high",
                    "复杂度",
                    self._line(node),
                    "在循环里排序",
                    "每次迭代都排一遍，整体会变成 O(n² log n) 级别。",
                    "把排序提到循环外面做一次；如果只是找最值，用 min()/max() 就够。",
                )
            )

        # open 没有 with
        if isinstance(node.func, ast.Name) and node.func.id == "open" and not self._inside_with(node):
            self.findings.append(
                finding(
                    "medium",
                    "正确性",
                    self._line(node),
                    "open() 没有用 with",
                    "一旦中途抛异常，文件句柄不会被关闭，句柄越攒越多。",
                    "改成 with open(...) as f:，退出时自动关闭。",
                    "with open('a.txt', encoding='utf-8') as f:\n    data = f.read()",
                )
            )

        self.generic_visit(node)

    # --- 成员判断 ---
    def visit_Compare(self, node):
        for op, comparator in zip(node.ops, node.comparators):
            if isinstance(op, (ast.In, ast.NotIn)) and self._in_loop():
                is_list_literal = isinstance(comparator, (ast.List, ast.Tuple))
                is_known_list = (
                    isinstance(comparator, ast.Name) and comparator.id in self.list_names
                )
                if is_list_literal or is_known_list:
                    name = comparator.id if isinstance(comparator, ast.Name) else "这个列表"
                    self.findings.append(
                        finding(
                            "high",
                            "复杂度",
                            self._line(node),
                            f"循环里用 in 判断 {name} 是否包含某元素",
                            "list 的 in 是逐个比较，每次 O(n)，放进循环就是 O(n²)。",
                            "改用 set（或 dict 的 key）做成员判断，平均 O(1)。",
                            f"seen = set({name})\nfor v in data:\n    if v in seen:\n        ...",
                        )
                    )

            if isinstance(op, (ast.Eq, ast.NotEq)) and isinstance(
                comparator, ast.Constant
            ) and comparator.value in (True, False, None):
                word = {True: "True", False: "False", None: "None"}[comparator.value]
                if isinstance(op, ast.Eq):
                    hint = "if x:" if word != "None" else "if x is None:"
                else:
                    hint = "if not x:" if word != "None" else "if x is not None:"
                self.findings.append(
                    finding(
                        "low",
                        "可读性",
                        self._line(node),
                        f"和 {word} 比较",
                        "和 True/False/None 做 == 比较既啰嗦，也容易在自定义对象上出现意外行为。",
                        f"直接用 {hint} 或 is 判断。",
                    )
                )
        self.generic_visit(node)

    # --- 字符串累加 ---
    def visit_AugAssign(self, node):
        if isinstance(node.op, ast.Add) and self._in_loop():
            if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                self.findings.append(
                    finding(
                        "medium",
                        "内存",
                        self._line(node),
                        "循环里用 += 拼接字符串",
                        "字符串不可变，每次 += 都要复制一份旧的，n 次拼接是 O(n²) 的搬运。",
                        "先收进列表，最后 ''.join(parts) 一次性拼好。",
                        "parts = []\nfor w in words:\n    parts.append(w)\ntext = ''.join(parts)",
                    )
                )
        self.generic_visit(node)

    # --- 裸 except ---
    def visit_ExceptHandler(self, node):
        if node.type is None:
            self.findings.append(
                finding(
                    "medium",
                    "正确性",
                    self._line(node),
                    "except 没有指定异常类型",
                    "会连 KeyboardInterrupt、内存不足这类错误一起吞掉，出问题时非常难查。",
                    "写明具体异常，比如 except ValueError:；确实要兜底就用 except Exception:。",
                )
            )
        self.generic_visit(node)

    # --- 可变默认参数 ---
    def visit_FunctionDef(self, node):
        for default in list(node.args.defaults) + [d for d in node.args.kw_defaults if d]:
            if isinstance(default, (ast.List, ast.Dict, ast.Set)):
                self.findings.append(
                    finding(
                        "high",
                        "正确性",
                        self._line(node),
                        "默认参数用了可变对象",
                        "默认值只在定义时创建一次，多次调用会共用同一个列表/字典，数据越积越多。",
                        "默认值写 None，函数里再 if arg is None: arg = []。",
                        "def add(item, bucket=None):\n    if bucket is None:\n        bucket = []\n    bucket.append(item)\n    return bucket",
                    )
                )
        self.generic_visit(node)


def analyze_python(source):
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        return {
            "ok": False,
            "message": f"第 {exc.lineno} 行有语法错误，先修好再分析：{exc.msg}",
            "findings": [],
        }

    visitor = _PyVisitor(source)
    findings = visitor.analyze(tree)

    # 递归没做记忆化
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            calls_self = any(
                isinstance(inner, ast.Call)
                and isinstance(inner.func, ast.Name)
                and inner.func.id == node.name
                for inner in ast.walk(node)
            )
            if not calls_self:
                continue
            body = ast.get_source_segment(source, node) or ""
            memoized = (
                "memo" in body
                or "cache" in body
                or "lru_cache" in body
                or "@functools.cache" in body
            )
            if not memoized:
                findings.append(
                    finding(
                        "medium",
                        "复杂度",
                        node.lineno,
                        f"递归函数 {node.name}() 没有缓存",
                        "同样的参数会被重复计算很多次，n 一大就慢得离谱（斐波那契那种是指数级）。",
                        "用 functools.lru_cache，或自己维护一个 dict 存已经算过的结果。",
                        "@functools.lru_cache(maxsize=None)\ndef fib(n):\n    ...",
                    )
                )

    return {
        "ok": True,
        "findings": findings,
        "metrics": {"max_loop_depth": visitor.max_loop_depth},
    }


# ---------------------------------------------------------------------------
# C
# ---------------------------------------------------------------------------

def analyze_c(source):
    lines = source.splitlines()
    findings = []

    # 循环嵌套深度：按花括号层级 + 循环关键字
    loop_stack = []
    depth = 0
    max_depth = 0
    for number, raw in enumerate(lines, start=1):
        code = re.sub(r"//.*$", "", raw)
        code = re.sub(r'"(?:\\.|[^"\\])*"', '""', code)

        is_loop = re.search(r"\b(for|while)\s*\(", code) is not None
        if is_loop:
            loop_stack.append(number)
            depth += 1
            max_depth = max(max_depth, depth)
            if depth >= 2:
                findings.append(
                    finding(
                        "high",
                        "复杂度",
                        number,
                        f"循环嵌套 {depth} 层，复杂度至少 O(n^{depth})",
                        f"外层循环在第 {loop_stack[0]} 行。两层遍历同一批数据时，数据量翻倍耗时变成 4 倍。",
                        "考虑用哈希表（数组当桶）把查找降到 O(1)，或先排序再用双指针。",
                    )
                )

        closes = code.count("}")
        for _ in range(min(closes, len(loop_stack))):
            loop_stack.pop()
            depth = max(0, depth - 1)

    text = "\n".join(lines)

    # malloc / free
    mallocs = [i for i, line in enumerate(lines, 1) if re.search(r"\bmalloc\s*\(", line)]
    frees = [i for i, line in enumerate(lines, 1) if re.search(r"\bfree\s*\(", line)]
    if mallocs and len(mallocs) > len(frees):
        findings.append(
            finding(
                "high",
                "内存",
                mallocs[0],
                f"malloc 了 {len(mallocs)} 次，只 free 了 {len(frees)} 次",
                "没释放的内存会一直占着，循环里反复申请还会持续增长。",
                "每条成功返回的路径上都要 free；多个返回点时可以让每个分支各自释放。",
            )
        )

    for number in mallocs:
        window = "\n".join(lines[number - 1 : number + 3])
        if "free" in window:
            continue
        if not re.search(r"(==\s*NULL|!=\s*NULL|!\s*\w+\s*\))", window):
            findings.append(
                finding(
                    "medium",
                    "正确性",
                    number,
                    "malloc 之后没有判空",
                    "内存不足时 malloc 返回 NULL，直接解引用会段错误。",
                    "申请后立刻 if (p == NULL) { 处理错误 }。",
                )
            )

    # 循环条件里反复 strlen
    for number, raw in enumerate(lines, start=1):
        if re.search(r"\b(for|while)\s*\([^)]*strlen\s*\(", raw):
            findings.append(
                finding(
                    "high",
                    "复杂度",
                    number,
                    "循环条件里反复调用 strlen",
                    "strlen 每次都要从头扫到结尾，循环 n 次就是 O(n²)。",
                    "循环前把长度存到变量里：size_t n = strlen(s);",
                )
            )

    # gets
    for number, raw in enumerate(lines, start=1):
        if re.search(r"\bgets\s*\(", raw):
            findings.append(
                finding(
                    "high",
                    "正确性",
                    number,
                    "用了 gets()",
                    "gets 不检查缓冲区长度，输入长一点就会溢出，已经被 C 标准移除。",
                    "改用 fgets(buf, sizeof(buf), stdin)。",
                )
            )

    # scanf 少了取地址符
    for number, raw in enumerate(lines, start=1):
        match = re.search(r'\bscanf\s*\(\s*"[^"]*"\s*,\s*([A-Za-z_]\w*)\s*\)', raw)
        if match and not match.group(1).startswith("&"):
            findings.append(
                finding(
                    "high",
                    "正确性",
                    number,
                    f"scanf 给 {match.group(1)} 传参少了 &",
                    "scanf 需要变量的地址才能写回，少了 & 会把读到的值当地址用，直接崩。",
                    f"改成 scanf(..., &{match.group(1)});",
                )
            )

    # if 里赋值
    for number, raw in enumerate(lines, start=1):
        if re.search(r"\bif\s*\([^=!<>]*[^=!<>]=[^=]", raw):
            findings.append(
                finding(
                    "medium",
                    "正确性",
                    number,
                    "if 条件里像是用了赋值 =",
                    "如果本意是判断相等，这里会永远为真（或者悄悄改写变量）。",
                    "判断相等用 ==；确实想赋值就先赋值再判断。",
                )
            )

    # 大数组开在栈上
    for number, raw in enumerate(lines, start=1):
        match = re.search(r"\b(?:int|char|double|float|long)\s+(\w+)\s*\[\s*(\d{4,})\s*\]", raw)
        if match:
            findings.append(
                finding(
                    "low",
                    "内存",
                    number,
                    f"在栈上开了 {match.group(2)} 个元素的数组",
                    "函数内的数组放在栈上，几 MB 就可能把栈撑爆（Windows 默认 1MB 左右）。",
                    "这么大的数据改用 malloc / 全局数组。",
                )
            )

    return {
        "ok": True,
        "findings": findings,
        "metrics": {"max_loop_depth": max_depth},
    }


# ---------------------------------------------------------------------------
# 对外
# ---------------------------------------------------------------------------

def analyze(language, source):
    if language == "python":
        result = analyze_python(source)
    elif language == "c":
        result = analyze_c(source)
    else:
        return {"ok": False, "message": "只支持 Python 和 C", "findings": []}

    findings = result.get("findings") or []
    order = {"high": 0, "medium": 1, "low": 2}
    findings.sort(key=lambda item: (order.get(item["severity"], 3), item["line"]))

    depth = (result.get("metrics") or {}).get("max_loop_depth", 0)
    complexity = "O(1)"
    if depth <= 0:
        complexity = "没有循环，基本是常数级"
    elif depth == 1:
        complexity = "O(n)"
    elif depth == 2:
        complexity = "最多 O(n²)"
    else:
        complexity = f"最多 O(n^{depth})"

    result["findings"] = findings
    result["summary"] = {
        "total": len(findings),
        "high": sum(1 for item in findings if item["severity"] == "high"),
        "medium": sum(1 for item in findings if item["severity"] == "medium"),
        "low": sum(1 for item in findings if item["severity"] == "low"),
        "complexity": complexity,
        "max_loop_depth": depth,
    }
    return result