# -*- coding: utf-8 -*-
"""本地规则：解释错误原因、识别代码意图、预测下一步。

不依赖任何外部服务，离线可用；接入了 API 时，界面会把更详细的解释交给模型。
"""

# ---------------------------------------------------------------------------
# 异常解释
# ---------------------------------------------------------------------------

PY_EXC = {
    "ZeroDivisionError": (
        "除以零",
        "除号右边的值这一刻是 0。",
        ["先打印或检查除数，确认它为什么变成了 0", "加法求和后求平均值时，要单独处理空列表的情况"],
    ),
    "IndexError": (
        "下标越界",
        "用了一个超过序列长度的下标。",
        ["检查下标最大值应该是 len(x) - 1", "循环的边界条件写成 < 而不是 <="],
    ),
    "KeyError": (
        "字典里没有这个键",
        "读取了一个不存在的 key。",
        ["用 dict.get(key, 默认值) 代替 dict[key]", "先判断 key in dict 再取值"],
    ),
    "TypeError": (
        "类型不匹配",
        "参与运算或调用的对象类型不对，比如把字符串当数字用。",
        ["确认变量在那一刻的真实类型", "必要时用 int() / str() 显式转换"],
    ),
    "ValueError": (
        "值的格式不对",
        "类型是对的，但内容无法被解析，比如 int('abc')。",
        ["检查输入数据的格式", "用 try/except 包住可能失败的转换"],
    ),
    "NameError": (
        "变量没有定义",
        "这个名字在当前位置还不存在。",
        ["检查拼写，或者变量是否在使用前才赋值", "确认变量没有超出作用域"],
    ),
    "UnboundLocalError": (
        "局部变量还没赋值就被使用",
        "函数里给这个变量赋过值，所以它被当成局部变量，但这一行在赋值之前。",
        ["把赋值提到使用之前", "如果要用外层变量，加上 global 或 nonlocal"],
    ),
    "AttributeError": (
        "对象没有这个属性或方法",
        "对某个值调用了一个它不支持的属性/方法。",
        ["确认对象类型是否和预期一致", "注意 None.xxx 这种空值调用"],
    ),
    "RecursionError": (
        "递归太深",
        "递归没有正确收敛，或者缺少终止条件。",
        ["检查递归出口的判断条件", "确认每次递归的规模确实在变小"],
    ),
    "IndentationError": (
        "缩进错误",
        "Python 靠缩进划分代码块，这里对齐不对。",
        ["同一层级的语句缩进量必须一致", "不要混用空格和 Tab"],
    ),
    "SyntaxError": (
        "语法错误",
        "这一行不符合 Python 语法。",
        ["检查是否漏了冒号、括号、引号", "上一行的括号没闭合也会报在这一行"],
    ),
    "FileNotFoundError": (
        "找不到文件",
        "给出的路径在当前工作目录下不存在。",
        ["打印 os.getcwd() 确认当前目录", "检查文件名大小写和扩展名"],
    ),
    "StopIteration": (
        "迭代已经结束",
        "对已经耗尽的迭代器继续取下一个值。",
        ["确认生成器/迭代器没有被重复消费", "需要重复使用时先转成 list"],
    ),
    "EOFError": (
        "输入被读完了",
        "程序调用了 input()，但可用的输入已经用尽。",
        [
            "在编辑器的「程序输入」里补上要输入的内容，一行对应一次 input()",
            "核对 input() 的调用次数和提供的行数是否一致",
        ],
    ),
}

C_SIGNAL = {
    "SIGFPE": (
        "算术错误（信号 SIGFPE）",
        "整数除以 0 或对 0 取模。",
        ["在除法前检查除数是否为 0", "注意整数除法是截断的，不会得到小数"],
    ),
    "SIGSEGV": (
        "段错误（信号 SIGSEGV）",
        "访问了不属于这个程序的内存。",
        ["检查指针是否为 NULL 再解引用", "数组下标是否越界或没有初始化", "局部数组不要返回它的地址"],
    ),
    "SIGABRT": (
        "程序被中止（信号 SIGABRT）",
        "调用了 abort()，通常是断言失败或堆被写坏。",
        ["看 assert 条件在哪一步失败", "检查数组写入是否超出了 malloc 的大小"],
    ),
}

# gcc 常见报错 -> 人话（按顺序匹配，先命中先用。
# 顺序很重要：'(' 的规则必须排在分号前面，否则 "expected ')' before ';'" 会被判成分号问题）
GCC_RULES = [
    (r"No such file or directory", "找不到文件或头文件",
     "检查 #include 的名字，或确认文件路径正确"),
    (r"expected\s+.*'\)'", "括号没有配对", "检查这一行和之前的括号是否成对"),
    (r"expected\s+.*'\}'|expected declaration or statement at end of input",
     "花括号没有配对", "检查代码块是否少了一个 }"),
    (r"fatal error", "编译无法继续", "先解决这条 fatal error，后面的报错通常由它引起"),
    (r"expected\s+.*[;,]|expected\s+.*';'", "语句结尾少了分号", "在报错行或上一行末尾补上 ;"),
    (r"expected expression", "表达式不完整", "检查运算符两边是否都有值"),
    (r"undeclared|was not declared in this scope", "变量/函数不在当前作用域",
     "确认拼写，或者在函数上方先声明"),
    (r"implicit declaration of function", "调用了未声明的函数",
     "补上对应的头文件，例如 #include <stdio.h>"),
    (r"undefined reference", "链接时找不到这个函数的实现",
     "检查是否漏了 -lm 之类的库，或函数名拼错"),
    (r"format .* expects", "printf 的格式符和参数类型对不上",
     "对照变量类型改用 %d / %f / %s"),
    (r"uninitialized", "变量未初始化就使用", "声明时给它一个初值"),
    (r"assignment makes integer from pointer", "把指针赋给了整型",
     "检查是否漏了 * 号或取地址符"),
    (r"comparison between pointer and integer", "指针和整数在比较",
     "检查是否漏了 & 或 *"),
    (r"stray '\\\\", "出现了不该有的反斜杠", "字符串里的引号需要转义"),
    (r"division by zero", "除数为 0", "检查除法表达式的除数"),
    (r"too few arguments to function", "函数调用参数个数不够", "对照函数定义补齐参数"),
    (r"return type defaults to 'int'|return type is not", "函数缺少返回类型", "在函数名前写上返回类型"),
]


def explain_error(language, error, source_lines=None):
    """把追踪器给出的错误翻译成「是什么 + 为什么 + 怎么改」。"""
    if not error:
        return None

    kind = error.get("type") or ""
    message = (error.get("message") or "").strip()
    line = error.get("line")

    if kind in ("Timeout", "TimeoutError"):
        return {
            "title": "运行超时",
            "cause": message or "程序在限定时间内没有结束。",
            "raw": message,
            "line": line,
            "hints": ["检查循环的终止条件", "需要 input() / scanf() 的程序目前无法回放"],
            "source": "local",
        }

    if language == "c":
        if kind in C_SIGNAL:
            title, cause, hints = C_SIGNAL[kind]
            return {
                "title": title,
                "cause": cause,
                "raw": message,
                "line": line,
                "hints": hints,
                "source": "local",
            }
        if kind == "CompileError":
            return {
                "title": "编译没通过",
                "cause": _gcc_cause(message),
                "raw": message,
                "line": _gcc_line(message),
                "hints": _gcc_hints(message),
                "source": "local",
            }
        return {
            "title": kind or "运行时出错",
            "cause": message or "程序异常退出。",
            "raw": message,
            "line": line,
            "hints": [],
            "source": "local",
        }

    # Python
    info = PY_EXC.get(kind)
    if info:
        title, cause, hints = info
        return {
            "title": f"{title}（{kind}）",
            "cause": cause,
            "raw": message,
            "line": line,
            "hints": hints,
            "source": "local",
        }

    return {
        "title": kind or "运行时出错",
        "cause": message or "程序异常退出。",
        "raw": message,
        "line": line,
        "hints": [],
        "source": "local",
    }


def _gcc_line(message):
    for row in (message or "").splitlines():
        stripped = row.strip()
        if "error:" in stripped:
            # 形如  demo.c:7:5: error: ...
            parts = stripped.split(":")
            for index, part in enumerate(parts[:-1]):
                if part.isdigit() and index + 1 < len(parts):
                    return int(part)
    return None


def _gcc_match(message):
    import re

    low = message or ""
    for pattern, title, hint in GCC_RULES:
        try:
            if re.search(pattern, low):
                return title, hint
        except re.error:
            continue
    return None, None


def _gcc_cause(message):
    title, _ = _gcc_match(message)
    return title or "编译器在这一行发现了问题。"


def _gcc_hints(message):
    _, hint = _gcc_match(message)
    return [hint] if hint else []


# ---------------------------------------------------------------------------
# 意图识别（本地规则）
# ---------------------------------------------------------------------------

PATTERNS = [
    {
        "name": "冒泡排序",
        "why": "两层循环，反复比较相邻的两个元素并交换",
        "test": lambda s: _has_adjacent(s) and "for" in s,
        "then": "每轮把当前最大（或最小）的元素挪到一端，内层循环次数会一轮比一轮少。",
    },
    {
        "name": "二分查找",
        "why": "用 lo / hi 维护区间，每步取 mid 对半砍",
        "test": lambda s: "mid" in s and ("lo" in s or "low" in s) and ("hi" in s or "high" in s),
        "then": "每次比较后区间减半，所以复杂度是 O(log n)。",
    },
    {
        "name": "递归",
        "why": "函数在自己的函数体里又调用了自己",
        "test": lambda s: _is_recursive(s),
        "then": "调用栈会一层层往下堆，最内层先返回，外层再依次接着算。",
    },
    {
        "name": "字典计数",
        "why": "用字典累加每个键出现的次数",
        "test": lambda s: ("count[" in s or "cnt[" in s) and (".get(" in s or "+= 1" in s),
        "then": "遍历一遍数据，一次遍历就能统计完所有频次。",
    },
    {
        "name": "链表遍历",
        "why": "顺着 node.next 逐个节点往后走",
        "test": lambda s: ".next" in s and ("while" in s or "node" in s),
        "then": "注意先保存 next 再改指针，否则后面的节点会丢。",
    },
    {
        "name": "累加求和",
        "why": "用一个变量不断 += 元素",
        "test": lambda s: "+=" in s and "for" in s,
        "then": "循环结束后这个变量就是总和；注意初始值要设成 0。",
    },
]


def _has_adjacent(source):
    import re

    # xs[j + 1] / a[i+1] 这类相邻元素访问
    return bool(re.search(r"\[\s*\w+\s*[+-]\s*1\s*\]", source))


def _is_recursive(source):
    """优先用 AST 判断：只有「同名函数直接调用自己」才算递归。

    方法调用（self.f() / obj.f()）不算，避免把 wang.learn() 误判成递归。
    """
    import ast
    import re

    try:
        tree = ast.parse(source)
    except SyntaxError:
        tree = None

    if tree is not None:
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for inner in ast.walk(node):
                    if (
                        isinstance(inner, ast.Call)
                        and isinstance(inner.func, ast.Name)
                        and inner.func.id == node.name
                    ):
                        return True
        return False

    # C：函数定义体内再次出现同名调用
    for match in re.finditer(r"(\w+)\s*\([^;{)]*\)\s*\{", source):
        name = match.group(1)
        if name in ("if", "for", "while", "switch", "return", "sizeof"):
            continue
        body = source[match.end():]
        if re.search(r"\b" + re.escape(name) + r"\s*\(", body):
            return True
    return False


def detect_intent(language, source):
    found = []
    for pattern in PATTERNS:
        try:
            if pattern["test"](source):
                found.append(
                    {
                        "name": pattern["name"],
                        "why": pattern["why"],
                        "then": pattern["then"],
                    }
                )
        except Exception:
            continue
    return found[:3]


# ---------------------------------------------------------------------------
# 下一步预测（基于已录制的轨迹，属于「确定性预测」）
# ---------------------------------------------------------------------------

def predict_next(trace, index):
    steps = trace.get("steps") or []
    if not steps:
        return None
    if index >= len(steps) - 1:
        return {
            "line": None,
            "text": "已经是最后一步，程序在这里结束。",
            "changes": [],
        }

    current = steps[index]
    upcoming = steps[index + 1]

    # 哪些变量会在下一步发生变化
    old = current.get("vars") or {}
    new = upcoming.get("vars") or {}
    changes = []
    for name, value in new.items():
        if name not in old:
            changes.append({"name": name, "text": "新出现", "value": value})
        elif old[name] != value:
            changes.append({"name": name, "text": "会变成", "value": value})

    verbs = {
        "line": "执行",
        "return": "返回",
        "exc": "抛错",
    }
    verb = verbs.get(upcoming.get("kind"), "执行")
    func = upcoming.get("func") or ""
    where = f"第 {upcoming.get('line')} 行"
    if func and func != "<module>":
        where += f"（在函数 {func} 里）"

    return {
        "line": upcoming.get("line"),
        "text": f"下一步{verb}{where}",
        "changes": changes[:6],
    }