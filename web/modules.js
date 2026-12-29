/* ===========================================================
   codewalk · Python 模块速查（给完全不会的人看）

   每个模块长这样：
     id     短名
     name   显示名
     cn     一句话定位
     need   "内置，不用装" / "要装：pip install xxx"
     imp    推荐导入写法
     intro  几段白话：它是什么、由哪几块组成、什么时候会想到它
     use    典型使用场景（2~4 条）
     groups 按用途分组的函数清单
            group: { name, note 这一组是干嘛的, items: [{t,n,d,ex,out}] }
            t: 类 / 函 / 法 / 算 / 常 / 库
     tips   坑和习惯用法
     doc    官方中文文档
   =========================================================== */

window.CW_MODULES = [];

window.CW_MODULES.push(
  {
    id: "builtins",
    name: "内置函数",
    cn: "不用 import，直接就能写",
    need: "内置，不用装",
    imp: "（不用 import，任何文件里都能直接写）",
    intro:
      "Python 一打开就带在身上的函数，一共七十几 个，常用的其实只有二十来个。它们不需要 import，写名字就能用。\n" +
      "可以粗分成四类：算东西的（len / sum / max / min / abs / round）、转类型的（int / float / str / list / dict）、做循环辅助的（range / enumerate / zip / map / filter）、以及跟外界打交道的（print / input / open / help）。\n" +
      "判断「该不该用内置函数」有个简单标准：你正在写一个通用到谁都用得上的操作（数个数、排个序），大概率 Python 已经给好了，不用自己写循环。",
    use: [
      "想知道列表有几个元素、总和多少、最大最小是谁",
      "把 input 读到的文字转成数字",
      "遍历时要同时拿到序号（enumerate）或者把两个列表配对（zip）",
      "什么都不会的时候，help(某个东西) 看它到底能干嘛"
    ],
    groups: [
      {
        name: "看和算",
        note: "最常用的几个，先记这四个就够写作业了",
        items: [
          { t: "函", n: "len(x)", d: "一共有多少个元素。字符串按字符数算，列表按元素个数算。", ex: "len(\"你好\")", out: "2" },
          { t: "函", n: "sum(x)", d: "把一串数字加起来。元素不是数字会报 TypeError。", ex: "sum([1, 2, 3])", out: "6" },
          { t: "函", n: "max(x) / min(x)", d: "最大值 / 最小值，可以喂列表，也可以直接喂一串数。", ex: "max([3, 9, 2]), min(3, 9, 2)", out: "9, 2" },
          { t: "函", n: "abs(x) / round(x, 位数)", d: "绝对值 / 四舍五入到几位小数（不给位数就取整）。", ex: "abs(-5), round(3.14159, 2)", out: "5, 3.14" },
          { t: "函", n: "sorted(x, reverse=False)", d: "排好序后返回一个新列表，原来的不动。reverse=True 是从大到小。", ex: "sorted([3, 1, 2])", out: "[1, 2, 3]" },
          { t: "函", n: "any(x) / all(x)", d: "只要有一个为真 / 必须全部为真。判断「有没有」「是不是都」。", ex: "any([0, 0, 3]), all([1, 0])", out: "True, False" }
        ]
      },
      {
        name: "转类型",
        note: "input 读进来的永远是文字，算数之前必须转",
        items: [
          { t: "函", n: "int(x) / float(x)", d: "把文字或小数转成整数 / 小数。注意 int 是直接砍掉小数部分，不是四舍五入。", ex: "int(\"42\"), int(3.9), float(\"3.5\")", out: "42, 3, 3.5" },
          { t: "函", n: "str(x)", d: "转成文字，方便拼接。", ex: "str(42) + \"岁\"", out: "\"42岁\"" },
          { t: "函", n: "list(x) / tuple(x) / set(x)", d: "换一种容器：列表（可改、有序）、元组（不可改）、集合（自动去重、无序）。", ex: "list(\"abc\"), set([1, 1, 2])", out: "['a','b','c'], {1, 2}" },
          { t: "函", n: "dict() / bool(x)", d: "造空字典 / 变成真假值（0、\"\"、[]、None 都算假）。", ex: "bool(0), bool(\"a\")", out: "False, True" },
          { t: "函", n: "type(x) / isinstance(x, 类型)", d: "看它是什么类型 / 判断是不是某种类型（isinstance 更推荐，能管继承）。", ex: "type(1), isinstance(1, int)", out: "<class 'int'>, True" }
        ]
      },
      {
        name: "循环辅助",
        note: "让 for 循环少写两行的东西",
        items: [
          { t: "函", n: "range(开始, 结束, 步长)", d: "生成一串数字，结束那个取不到；只写一个数就是从 0 开始。", ex: "list(range(1, 5))", out: "[1, 2, 3, 4]" },
          { t: "函", n: "enumerate(x, start=0)", d: "循环时同时拿到「第几个」和「值」，不用自己开计数器。", ex: "for i, v in enumerate([\"a\", \"b\"]):\n    print(i, v)", out: "0 a\n1 b" },
          { t: "函", n: "zip(a, b)", d: "把两个列表一对一地并起来，长度以短的为准。", ex: "list(zip([1, 2], [\"a\", \"b\"]))", out: "[(1, 'a'), (2, 'b')]" },
          { t: "函", n: "map(函数, x) / filter(函数, x)", d: "对每个元素套同一个函数 / 只留下返回 True 的。结果要 list() 一下才看得到。", ex: "list(map(str, [1, 2])), list(filter(lambda v: v > 1, [1, 2, 3]))", out: "['1','2'], [2, 3]" },
          { t: "函", n: "reversed(x)", d: "倒着遍历，不改原列表。", ex: "list(reversed([1, 2, 3]))", out: "[3, 2, 1]" }
        ]
      },
      {
        name: "跟外界打交道",
        note: "屏幕、键盘、文件、帮助",
        items: [
          { t: "函", n: "print(值, sep=..., end=...)", d: "打印到屏幕。sep 是多个值之间的分隔（默认空格），end 是结尾（默认换行）。", ex: "print(\"a\", 1, sep=\"-\")", out: "a-1" },
          { t: "函", n: "input(提示语)", d: "停下来等你在键盘敲一行，拿到的永远是字符串。", ex: "name = input(\"名字？\")", out: "name 里是用户敲的那行字" },
          { t: "函", n: "open(路径, \"r\")", d: "打开文件。\"r\" 读、\"w\" 写（会清空原文）、\"a\" 追加。配 with 用能自动关文件。", ex: "with open(\"a.txt\", \"w\", encoding=\"utf-8\") as f:\n    f.write(\"hi\")", out: "多了一个 a.txt，内容是 hi" },
          { t: "函", n: "help(x) / dir(x)", d: "看说明文档 / 看它所有的方法名。什么都不会时最好用的两招。", ex: "dir(\"abc\")", out: "['capitalize', 'count', 'encode', …]" }
        ]
      }
    ],
    tips: [
      "函数和方法要分清：len(x) 是函数（独立存在），x.upper() 是方法（挂在某个值后面）。",
      "input() 拿到的永远不是数字，直接拿去做加法会报错，记得 int() 一下。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/functions.html"
  },

  {
    id: "str",
    name: "字符串 str",
    cn: "文字的各种加工",
    need: "内置，不用装",
    imp: "（任何字符串都能点出来用，不用 import）",
    intro:
      "字符串是 Python 里最常碰的东西：input 读到的、文件读到的、屏幕上打出来的，全是它。它自己带着四十多个方法，用「变量.方法()」调。\n" +
      "最关键的一点：字符串是「不可变」的——所有方法都不会修改原字符串，而是返回一个新的。所以 s.strip() 单独写一行等于白做，必须 s = s.strip() 接住。\n" +
      "常用方法按用途分四组：清理（strip）、切开和拼回去（split / join）、查找替换（find / replace / count）、判断和格式化（isdigit / startswith / f-string）。记住这四组，日常够用了。",
    use: [
      "读了一行文件，末尾有换行符要去掉",
      "把「a,b,c」这种一行数据拆成列表，或者反过来拼回去",
      "判断用户输入的是不是纯数字",
      "把变量塞进一句中文里，不想用一堆加号"
    ],
    groups: [
      {
        name: "清理",
        note: "读文件、读输入后面几乎都要跟一个 strip",
        items: [
          { t: "法", n: ".strip() / .lstrip() / .rstrip()", d: "去掉首尾空白（空格、换行、Tab）。l/r 是只去左 / 只去右。", ex: "\"  hi \\n\".strip()", out: "\"hi\"" },
          { t: "法", n: ".replace(旧, 新)", d: "把所有「旧」换成「新」，返回新字符串。", ex: "\"a-b\".replace(\"-\", \"+\")", out: "\"a+b\"" },
          { t: "法", n: ".splitlines()", d: "按行切成列表，处理多行文本用它。", ex: "\"a\\nb\".splitlines()", out: "['a', 'b']" }
        ]
      },
      {
        name: "切开与拼回去",
        note: "split 和 join 是一对，方向相反",
        items: [
          { t: "法", n: ".split(分隔符, 次数)", d: "按分隔符切成列表；不给参数就按任意空白切（会把连续空格当一个）。", ex: "\"a,b,c\".split(\",\")", out: "['a', 'b', 'c']" },
          { t: "法", n: "分隔符.join(列表)", d: "把一堆字符串拼起来。注意是分隔符在调方法，不是列表。列表里有数字要先转成文字。", ex: "\"-\".join([\"a\", \"b\"])", out: "\"a-b\"" },
          { t: "法", n: "s[开始:结束:步长]", d: "切片，取一段。右边取不到，省略就取到头；[::-1] 是倒过来。", ex: "\"abcdef\"[1:4], \"abc\"[::-1]", out: "\"bcd\", \"cba\"" }
        ]
      },
      {
        name: "查找与判断",
        note: "校验输入、判断文件类型全在这组",
        items: [
          { t: "法", n: ".find(x) / .index(x)", d: "第一次出现在第几位。find 找不到返回 -1，index 找不到直接报错。", ex: "\"abc\".find(\"c\"), \"abc\".find(\"z\")", out: "2, -1" },
          { t: "法", n: ".count(x)", d: "出现了几次。", ex: "\"banana\".count(\"a\")", out: "3" },
          { t: "法", n: ".startswith(x) / .endswith(x)", d: "是不是以某段开头 / 结尾。判断 .py 文件就用 endswith。", ex: "\"a.py\".endswith(\".py\")", out: "True" },
          { t: "法", n: ".isdigit() / .isalpha() / .isspace()", d: "是不是全是数字 / 全是字母 / 全是空白。", ex: "\"123\".isdigit(), \"12a\".isdigit()", out: "True, False" },
          { t: "法", n: ".in?", d: "判断「包不包含」用 in 关键字，不是方法：\"a\" in \"abc\"。", ex: "\"ab\" in \"abc\"", out: "True" }
        ]
      },
      {
        name: "变形与格式化",
        note: "输出好看、对齐、拼句子",
        items: [
          { t: "法", n: ".upper() / .lower()", d: "全部变大写 / 全部变小写。", ex: "\"Hi\".upper()", out: "\"HI\"" },
          { t: "法", n: ".title() / .capitalize()", d: "每个词首字母大写 / 只有第一个字母大写。", ex: "\"hello world\".title()", out: "\"Hello World\"" },
          { t: "法", n: ".zfill(位数) / .center(宽) / .ljust(宽)", d: "左边补 0 / 居中补齐 / 左对齐补齐，做编号和表格对齐。", ex: "\"7\".zfill(3)", out: "\"007\"" },
          { t: "算", n: "f\"{变量}\"", d: "格式化（f-string）：大括号里直接塞变量、算式、方法调用，比用加号拼清楚得多。", ex: "name = \"小明\"\nf\"{name}考了{90 + 5}分\"", out: "\"小明考了95分\"" }
        ]
      }
    ],
    tips: [
      "字符串不可变：s.strip() 不改 s，必须 s = s.strip()。这是新手第一大坑。",
      "切片越界不报错，会老实给你能取到的部分，所以查边界问题时要多 print 一下。",
      "中文也能切片、能 len，但一个汉字算 1 个字符（跟你看到的宽度不一样）。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/stdtypes.html#string-methods"
  },

  {
    id: "math",
    name: "math",
    cn: "算数学题用的",
    need: "内置，不用装",
    imp: "import math",
    intro:
      "Python 自带的数学工具箱，处理的是「小数级别」的数学：开方、取整、对数、指数、三角函数、几个常数。\n" +
      "它的返回结果几乎都是 float（小数），哪怕是 sqrt(16) 也给 4.0 而不是 4。要整数得自己转。\n" +
      "常见混淆：math 只收一个数、算一个值；要处理「一串数」的数学（求和、矩阵、标准差），用 statistics（标准库）或 numpy（第三方）。另外 abs()、round()、pow()、sum() 是内置函数，不用 import math 也能用。",
    use: [
      "求平方根、阶乘、最大公约数",
      "小数取整（floor / ceil / trunc 三者方向不同）",
      "算对数、指数、三角函数（注意参数是弧度）",
      "判断两个小数是不是「差不多相等」"
    ],
    groups: [
      {
        name: "开方与幂",
        note: "sqrt 返回小数，isqrt 给整数",
        items: [
          { t: "函", n: "math.sqrt(x)", d: "开平方根，结果是小数。传负数会报 ValueError。", ex: "math.sqrt(16)", out: "4.0" },
          { t: "函", n: "math.isqrt(x)", d: "开平方根只要整数部分。大数时比 int(sqrt(x)) 更准（不会有浮点误差）。", ex: "math.isqrt(17)", out: "4" },
          { t: "函", n: "math.pow(x, y)", d: "x 的 y 次方，返回小数。一般直接用 x ** y 更方便，还支持整数精确计算。", ex: "math.pow(2, 10), 2 ** 10", out: "1024.0, 1024" },
          { t: "函", n: "math.exp(x)", d: "e 的 x 次方（e≈2.718）。", ex: "math.exp(1)", out: "2.718281828459045" }
        ]
      },
      {
        name: "取整",
        note: "三个函数方向不一样，负数最容易翻车",
        items: [
          { t: "函", n: "math.floor(x)", d: "向下取整：往数轴左边走。-2.1 变成 -3。", ex: "math.floor(2.7), math.floor(-2.1)", out: "2, -3" },
          { t: "函", n: "math.ceil(x)", d: "向上取整：往数轴右边走。-2.9 变成 -2。", ex: "math.ceil(2.1), math.ceil(-2.9)", out: "3, -2" },
          { t: "函", n: "math.trunc(x)", d: "直接砍掉小数部分，正负都朝 0 走。", ex: "math.trunc(2.9), math.trunc(-2.9)", out: "2, -2" },
          { t: "函", n: "round(x, 位数)", d: "内置的四舍五入（严格说是「四舍六入五成双」，2.5 会变成 2）。", ex: "round(2.5), round(3.5)", out: "2, 4" }
        ]
      },
      {
        name: "对数、阶乘、公约数",
        note: "做题、算法题最常来的地方",
        items: [
          { t: "函", n: "math.log(x, 底)", d: "对数。不给底就是自然对数 ln；x 必须大于 0。", ex: "math.log(8, 2)", out: "3.0" },
          { t: "函", n: "math.log2(x) / math.log10(x)", d: "以 2 / 以 10 为底，比写 math.log(x, 2) 更准更快。", ex: "math.log10(1000), math.log2(8)", out: "3.0, 3.0" },
          { t: "函", n: "math.factorial(n)", d: "阶乘 n!，n 必须是整数且非负。", ex: "math.factorial(5)", out: "120" },
          { t: "函", n: "math.gcd(a, b)", d: "最大公约数。最小公倍数 = a * b // math.gcd(a, b)。", ex: "math.gcd(12, 18)", out: "6" },
          { t: "函", n: "math.comb(n, k) / math.perm(n, k)", d: "组合数 C(n,k) / 排列数 P(n,k)，比手写阶乘再除干净。", ex: "math.comb(5, 2), math.perm(5, 2)", out: "10, 20" }
        ]
      },
      {
        name: "三角与几何",
        note: "参数是弧度！不是角度",
        items: [
          { t: "函", n: "math.sin(x) / cos(x) / tan(x)", d: "三角函数，x 必须是弧度。给角度要先 radians() 一下。", ex: "math.sin(math.pi / 2)", out: "1.0" },
          { t: "函", n: "math.radians(度) / math.degrees(弧度)", d: "角度和弧度互转。", ex: "math.radians(180), math.degrees(math.pi)", out: "3.141592653589793, 180.0" },
          { t: "函", n: "math.hypot(x, y)", d: "直角三角形斜边长 √(x²+y²)，比手写更稳（不会中间溢出）。", ex: "math.hypot(3, 4)", out: "5.0" },
          { t: "函", n: "math.dist(p, q)", d: "两点之间的距离，给的是一对坐标。", ex: "math.dist((0, 0), (3, 4))", out: "5.0" }
        ]
      },
      {
        name: "常量和精度",
        note: "浮点数比较千万别用 ==，用 isclose",
        items: [
          { t: "常", n: "math.pi / math.e", d: "圆周率 / 自然常数（e）。", ex: "round(math.pi, 6)", out: "3.141593" },
          { t: "常", n: "math.inf / math.nan", d: "无穷大 / 「不是数字」。inf 可以拿来当「初始最大值」。", ex: "math.inf > 10 ** 100, math.isnan(math.nan)", out: "True, True" },
          { t: "函", n: "math.isclose(a, b)", d: "两个小数是不是「差不多相等」。0.1 + 0.2 在电脑里不等于 0.3，就用它判断。", ex: "math.isclose(0.1 + 0.2, 0.3)", out: "True" },
          { t: "函", n: "math.fsum(x) / math.prod(x)", d: "比 sum 更准的求和（小数多时） / 连乘。", ex: "math.prod([1, 2, 3, 4])", out: "24" }
        ]
      }
    ],
    tips: [
      "0.1 + 0.2 == 0.3 是 False，这是浮点数的通病，不是 Python 的 bug；比大小用 math.isclose。",
      "开根号还有个不用 import 的写法：x ** 0.5；取整数部分也能用 // 或 int()。",
      "sin / cos / tan 吃弧度，画图或做游戏时忘了转角度，结果会莫名其妙。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/math.html"
  },

  {
    id: "random",
    name: "random",
    cn: "随机数、随机挑一个",
    need: "内置，不用装",
    imp: "import random",
    intro:
      "抽奖、掷骰子、洗牌、随机出题、模拟实验都靠它。\n" +
      "它是「伪随机」：靠一个种子（seed）按公式算出来的序列，看起来随机。好处是可以复现——同一个种子、同样的调用顺序，出来的数字完全一样，调试时很有用；坏处是它不能用来做密码、验证码那种需要真随机的地方（那要用 secrets）。\n" +
      "按用途分三组：要一个数（random / randint / uniform）、要从一堆里挑（choice / choices / sample）、要打乱（shuffle）。",
    use: [
      "掷骰子、猜数字、抽奖抽签",
      "随机出题、随机选一个元素",
      "洗牌、随机分组",
      "做蒙特卡洛之类的模拟实验"
    ],
    groups: [
      {
        name: "要一个随机数",
        note: "小数用 random / uniform，整数用 randint / randrange",
        items: [
          { t: "函", n: "random.random()", d: "0 到 1 之间的小数（取得到 0，取不到 1）。", ex: "random.random()", out: "0.3724…（每次不同）" },
          { t: "函", n: "random.uniform(a, b)", d: "a 到 b 之间的小数，两边都可能取到。", ex: "random.uniform(1.5, 2.5)", out: "2.0731…" },
          { t: "函", n: "random.randint(a, b)", d: "a 到 b 之间的整数，两边都能取到（闭区间）。", ex: "random.randint(1, 6)", out: "4（1~6 都可能）" },
          { t: "函", n: "random.randrange(开始, 结束, 步长)", d: "像 range 一样指定范围，结束取不到。要「0~99 的偶数」就靠它。", ex: "random.randrange(0, 10, 2)", out: "0/2/4/6/8 随机一个" },
          { t: "函", n: "random.gauss(均值, 标准差)", d: "正态分布的随机数（大部分落在均值附近）。", ex: "random.gauss(0, 1)", out: "0.31…" }
        ]
      },
      {
        name: "从一堆里挑",
        note: "一个用 choice，重复抽用 choices，不重复用 sample",
        items: [
          { t: "函", n: "random.choice(序列)", d: "随机挑一个。序列不能是空的。", ex: "random.choice([\"石头\", \"剪刀\", \"布\"])", out: "\"剪刀\"" },
          { t: "函", n: "random.choices(序列, k=n)", d: "有放回地抽 n 个，结果可能有重复。还能用 weights 给不同权重。", ex: "random.choices([1, 2, 3], k=3)", out: "[2, 2, 1]" },
          { t: "函", n: "random.sample(序列, k)", d: "不重复地抽 k 个，像抽签、抽奖号码。要求 k 不超过长度。", ex: "random.sample(range(1, 50), 6)", out: "[7, 12, 33, 41, 45, 49]" }
        ]
      },
      {
        name: "打乱与复现",
        note: "shuffle 是原地改，没有返回值",
        items: [
          { t: "函", n: "random.shuffle(列表)", d: "就地打乱顺序，返回值是 None。别写 a = random.shuffle(a)，那样 a 会变成 None。", ex: "a = [1, 2, 3]\nrandom.shuffle(a)", out: "a 变成 [3, 1, 2] 之类" },
          { t: "函", n: "random.seed(n)", d: "固定种子，之后每次运行都出同一串「随机数」，方便调试、对答案。", ex: "random.seed(42)\nrandom.randint(1, 100)", out: "每次都一样" }
        ]
      }
    ],
    tips: [
      "所有「原地改」的方法（shuffle、sort、append）都返回 None，写成 x = x.shuffle() 会把数据变没。",
      "要真随机（密码、token、验证码）用 secrets 模块：secrets.randbelow(10)、secrets.token_hex(16)。",
      "需要「每个元素被抽中的概率不同」时，用 choices(..., weights=[...])，别自己写一堆 if。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/random.html"
  },

  {
    id: "datetime",
    name: "datetime",
    cn: "日期和时间",
    need: "内置，不用装",
    imp: "from datetime import datetime, date, timedelta",
    intro:
      "处理年月日时分秒的模块。它不是一堆零散函数，而是五个类分工：date 只有年月日；time 只有时分秒微秒；datetime 日期+时间（最常用）；timedelta 表示一段时间差，专门用来加减；timezone 表示时区偏移（Python 3.9 之后还有 zoneinfo 能按名字取时区）。\n" +
      "三个最容易混的地方：now() / today() 是 datetime 和 date 各自的「拿现在」；strftime 是「日期→文字」，strptime 是「文字→日期」，名字只差一个字母；两个 datetime 相减得到的是 timedelta 对象，要 .days / .seconds 才拿到数字。\n" +
      "补充关系：time 模块管时间戳和计时（time.time / time.sleep），calendar 模块管某月几天、从周几开始、闰年。",
    use: [
      "记录一条数据的创建时间",
      "算出「7 天后」「3 天前」是哪天",
      "把日期按指定格式打印出来，或者解析用户输入的日期",
      "算两个时间点之间差了多少天、多少小时"
    ],
    groups: [
      {
        name: "五个类（组成）",
        note: "先认清这五个，后面全是在它们之间转换",
        items: [
          { t: "类", n: "datetime.datetime", d: "日期 + 时间，最常用的那个。", ex: "datetime(2026, 12, 12, 14, 30)", out: "2026-12-12 14:30:00" },
          { t: "类", n: "datetime.date", d: "只有年月日，没有时分秒。", ex: "date(2026, 12, 12)", out: "2026-12-12" },
          { t: "类", n: "datetime.time", d: "只有时分秒微秒。", ex: "time(14, 30, 5)", out: "14:30:05" },
          { t: "类", n: "datetime.timedelta", d: "一段时间间隔，用来给日期加减。", ex: "timedelta(days=7, hours=3)", out: "7 days, 3:00:00" },
          { t: "类", n: "datetime.timezone", d: "时区偏移量，做跨时区计算时才用得到。", ex: "timezone(timedelta(hours=8))", out: "UTC+08:00" }
        ]
      },
      {
        name: "拿现在的时间",
        note: "now() 有分秒，today() 只有日期",
        items: [
          { t: "函", n: "datetime.now()", d: "现在的本地日期时间（带微秒）。", ex: "datetime.now()", out: "2026-12-12 14:30:05.123456" },
          { t: "函", n: "date.today()", d: "今天的日期。", ex: "date.today()", out: "2026-12-12" },
          { t: "函", n: "datetime.utcnow() / datetime.now(timezone.utc)", d: "UTC 时间（服务器上存时间常用它，避免时区问题）。", ex: "datetime.now(timezone.utc)", out: "2026-12-12 06:30:05+00:00" }
        ]
      },
      {
        name: "日期 ↔ 文字",
        note: "f 是 format（变文字），p 是 parse（变日期），只差一个字母",
        items: [
          { t: "法", n: ".strftime(\"%Y-%m-%d\")", d: "日期变文字。%Y 四位年、%m 月、%d 日、%H 时（24 小时）、%M 分、%S 秒、%A 星期几。", ex: "datetime.now().strftime(\"%Y-%m-%d %H:%M:%S\")", out: "\"2026-12-12 14:30:05\"" },
          { t: "函", n: "datetime.strptime(文字, 格式)", d: "文字变日期，格式必须和文字完全对上，对不上就报 ValueError。", ex: "datetime.strptime(\"2026-12-12\", \"%Y-%m-%d\")", out: "2026-12-12 00:00:00" },
          { t: "法", n: ".isoformat() / datetime.fromisoformat(s)", d: "标准格式互转，存数据库、传接口时用它最保险。", ex: "datetime(2026, 12, 12).isoformat()", out: "\"2026-12-12T00:00:00\"" }
        ]
      },
      {
        name: "加减与比较",
        note: "日期之间别用 + 数字，要用 timedelta",
        items: [
          { t: "算", n: "日期 + timedelta(...)", d: "往后推几天几小时；减去就是往前走。", ex: "now + timedelta(days=7)", out: "7 天后的同一时刻" },
          { t: "算", n: "日期 - 日期", d: "两个日期相减，得到 timedelta，再用 .days / .seconds / .total_seconds() 取数字。", ex: "(date(2026, 12, 31) - date(2026, 12, 12)).days", out: "19" },
          { t: "算", n: "a < b / a == b", d: "日期对象可以直接比大小、判相等，不用转成字符串。", ex: "date(2026, 1, 1) < date(2026, 2, 1)", out: "True" },
          { t: "法", n: ".year / .month / .day / .hour / .minute / .second", d: "取出各个部分，都是整数。想改就得造一个新的（不可变）。", ex: "datetime.now().year", out: "2026" },
          { t: "法", n: ".weekday() / .isoweekday()", d: "周几。weekday() 周一算 0，isoweekday() 周一算 1。", ex: "date(2026, 12, 12).weekday()", out: "5（周六）" }
        ]
      },
      {
        name: "时间戳",
        note: "时间戳 = 1970 年起的秒数",
        items: [
          { t: "法", n: ".timestamp()", d: "转成时间戳（带小数，精确到微秒）。", ex: "date(2026, 12, 12).timestamp()", out: "1797004800.0" },
          { t: "函", n: "datetime.fromtimestamp(秒)", d: "从时间戳还原成本地时间。", ex: "datetime.fromtimestamp(0)", out: "1970-01-01 08:00:00（东八区）" }
        ]
      }
    ],
    tips: [
      "strftime（f=format）日期→文字，strptime（p=parse）文字→日期，只差一个字母，记混了就会对着报错发呆。",
      "两个 datetime 相减得到 timedelta：用 .days 拿天数、.total_seconds() 拿总秒数；直接 print 出来是「19 days, 0:00:00」这种。",
      "存到文件/数据库里建议统一用 isoformat() 或 UTC 时间，否则换个时区就全乱。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/datetime.html"
  },

  {
    id: "time",
    name: "time",
    cn: "时间戳、等待、计时",
    need: "内置，不用装",
    imp: "import time",
    intro:
      "跟「时钟」打交道的底层模块：现在的时间戳是多少、让程序停一会儿、量一段代码跑了多久。\n" +
      "它和 datetime 的分工：time 面向「秒数」和「计时」，datetime 面向「日历上的日期时间」。要算「昨天是哪天」用 datetime；要算「这段循环花了多少秒」用 time。\n" +
      "四个常用：time() 拿时间戳、sleep() 让程序停、perf_counter() 精确计时、strftime() 格式化当前时间。",
    use: [
      "让程序停一下（做倒计时、限速、等接口）",
      "量自己的代码跑了多久",
      "拿到当前时间戳（很多接口和文件名都用它）",
      "把现在的时间按格式打出来"
    ],
    groups: [
      {
        name: "拿时间",
        note: "时间戳就是一个数字，方便存、方便比较",
        items: [
          { t: "函", n: "time.time()", d: "现在的时间戳：1970 年 1 月 1 日到现在的秒数，带小数。", ex: "time.time()", out: "1797000000.123" },
          { t: "函", n: "time.localtime([时间戳])", d: "拆成年月日时分秒的结构体，用 .tm_year / .tm_mon 取。", ex: "time.localtime().tm_year", out: "2026" },
          { t: "函", n: "time.ctime([时间戳])", d: "变成人能读的一行英文。", ex: "time.ctime(0)", out: "\"Thu Jan  1 08:00:00 1970\"" },
          { t: "函", n: "time.strftime(格式)", d: "把当前时间格式化成文字，格式符和 datetime 那套一样。", ex: "time.strftime(\"%H:%M:%S\")", out: "\"14:30:05\"" }
        ]
      },
      {
        name: "等待与计时",
        note: "计时别用 time() 相减，用 perf_counter()",
        items: [
          { t: "函", n: "time.sleep(秒)", d: "让程序暂停几秒，可以给小数。注意整个程序都会卡住，不是只停这一行。", ex: "time.sleep(0.5)", out: "停 0.5 秒再继续" },
          { t: "函", n: "time.perf_counter()", d: "高精度计时器，专用来量耗时（不受系统时间调整影响）。前后各取一次相减。", ex: "t = time.perf_counter()\nfor i in range(100000): pass\nprint(time.perf_counter() - t)", out: "0.0031…（跑了多少秒）" },
          { t: "函", n: "time.process_time()", d: "只算「CPU 真正干活」的时间，不含 sleep 和等待。", ex: "time.process_time()", out: "0.031" }
        ]
      }
    ],
    tips: [
      "sleep 期间程序是干等的，单线程下界面会假死 —— codewalk 里跑带 sleep 的代码会感觉卡，这是真的。",
      "量耗时别用 time.time() 相减：那个可能被系统对时改掉，用 perf_counter()。",
      "要「等一等但别卡住界面」得用线程或异步，不是 time 模块能解决的。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/time.html"
  }
);

window.CW_MODULES.push(
  {
    id: "os",
    name: "os",
    cn: "文件、目录、操作系统",
    need: "内置，不用装",
    imp: "import os",
    intro:
      "让 Python 去操作「电脑上的东西」：看某个文件夹里有什么、建目录、删文件、拼路径、读环境变量。\n" +
      "这个模块很大，但新手真正需要的只有两块：os.path（路径处理：拼、判存在、取文件名）和目录操作（listdir / mkdir / remove / rename）。其余的（进程、权限、fork）先不用管。\n" +
      "注意 os.path 在 Windows 上用的是反斜杠 \\，在 Mac/Linux 上是正斜杠 /。所以永远别自己用字符串 + 拼路径，一律 os.path.join。新写的代码更推荐 pathlib（下一个模块）。",
    use: [
      "批量改名、批量处理一个文件夹里的文件",
      "判断某个文件在不在，再决定读不读",
      "排查「明明有文件却报找不到」——打印 abspath 和 getcwd 一看就明白",
      "建输出目录、删临时文件"
    ],
    groups: [
      {
        name: "路径（os.path）",
        note: "这一组是 os 里用得最多的，别自己拼字符串",
        items: [
          { t: "函", n: "os.path.join(a, b, …)", d: "拼路径，自动用对的斜杠。有任意一段是绝对路径时，前面的会被丢掉。", ex: "os.path.join(\"data\", \"a.txt\")", out: "\"data\\\\a.txt\"（Windows）" },
          { t: "函", n: "os.path.exists(路径)", d: "这个东西在不在。读、删之前先问一句，能省掉一半崩溃。", ex: "os.path.exists(\"a.txt\")", out: "True / False" },
          { t: "函", n: "os.path.abspath(路径) / os.getcwd()", d: "转成完整绝对路径 / 当前工作目录。排查找不到文件的两把钥匙。", ex: "os.path.abspath(\"a.txt\")", out: "\"C:\\\\…\\\\a.txt\"" },
          { t: "函", n: "os.path.basename / dirname / splitext", d: "取文件名 / 取所在目录 / 拆出后缀。", ex: "os.path.splitext(\"a.py\")", out: "('a', '.py')" },
          { t: "函", n: "os.path.isfile / isdir / getsize", d: "是文件吗 / 是目录吗 / 多少字节。", ex: "os.path.getsize(\"a.txt\")", out: "12" }
        ]
      },
      {
        name: "看目录",
        note: "listdir 只给名字，walk 会一层层往下钻",
        items: [
          { t: "函", n: "os.listdir(路径)", d: "列出这个目录下的东西（只有名字，不含完整路径）。", ex: "os.listdir(\".\")", out: "['a.py', 'data']" },
          { t: "函", n: "os.walk(目录)", d: "一层层遍历整个目录树，每轮给 (当前目录, 子目录列表, 文件列表)。", ex: "for root, dirs, files in os.walk(\".\"):\n    print(root, len(files))", out: "每个目录一行" }
        ]
      },
      {
        name: "改目录和文件",
        note: "删除不可恢复，先 exists 一下",
        items: [
          { t: "函", n: "os.mkdir(名字) / os.makedirs(路径)", d: "建一层目录 / 连着建多层（父目录不存在也能建）。", ex: "os.makedirs(\"out/img\", exist_ok=True)", out: "建好 out/img" },
          { t: "函", n: "os.remove(文件)", d: "删一个文件。删目录要用 os.rmdir（要求空目录）。", ex: "os.remove(\"tmp.txt\")", out: "文件没了" },
          { t: "函", n: "os.rename(旧, 新)", d: "改名，也能顺带移动位置（同磁盘内）。", ex: "os.rename(\"a.txt\", \"b.txt\")", out: "改名成功" }
        ]
      },
      {
        name: "其他",
        note: "偶尔用得上",
        items: [
          { t: "函", n: "os.getenv(\"名字\", 默认值)", d: "读环境变量，没有就给默认值（不报错）。", ex: "os.getenv(\"PATH\")", out: "一长串路径" },
          { t: "常", n: "os.sep / os.linesep", d: "当前系统的路径分隔符 / 换行符。", ex: "os.sep", out: "\"\\\\\"（Windows）" }
        ]
      }
    ],
    tips: [
      "os.remove 只能删文件；shutil.rmtree(目录) 会把整个目录连内容一起删掉，补不回来，用之前一定 print 一下路径。",
      "\"找不到文件\"九成是工作目录不对：print(os.getcwd()) 看你现在在哪儿，而不是你以为的地方。",
      "新代码可以用 pathlib 代替 os.path，写法更顺：Path(\"data\") / \"a.txt\"。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/os.html"
  },

  {
    id: "pathlib",
    name: "pathlib",
    cn: "把路径当对象用（新版推荐）",
    need: "内置，不用装",
    imp: "from pathlib import Path",
    intro:
      "os.path 是一堆函数传字符串；pathlib 换了个思路：把「路径」做成一个对象，用斜杠拼、用属性取、用方法读。写起来更像自然语言。\n" +
      "Python 3.4 之后就有了，官方现在也推荐它。它和 os 不是竞争关系：pathlib 能干的活基本都是常见操作（拼、读、写、列、判存在），更底层的（权限、进程、符号链接细节）还得 os。\n" +
      "唯一要记的坑：Windows 上编码默认不是 UTF-8，读写中文一定要写 encoding=\"utf-8\"。",
    use: [
      "读一个小配置文件、写一段文本",
      "找某个目录下所有 .py 文件",
      "建多层输出目录，已存在也不报错",
      "把 Windows 上难看的反斜杠路径写得干净点"
    ],
    groups: [
      {
        name: "造路径和拼路径",
        note: "斜杠就是拼接符",
        items: [
          { t: "类", n: "Path(\"data/a.txt\")", d: "造一个路径对象，文件不存在也能先造出来（造对象不等于创建文件）。", ex: "p = Path(\"data/a.txt\")", out: "一个路径对象" },
          { t: "算", n: "a / b", d: "用斜杠拼路径，跨系统都对。字符串是拼不动的。", ex: "Path(\"data\") / \"a.txt\"", out: "data\\\\a.txt" },
          { t: "法", n: ".name / .stem / .suffix / .parent", d: "文件名 / 去掉后缀的名字 / 后缀 / 所在目录。", ex: "p = Path(\"a/b.txt\")\np.stem, p.suffix", out: "('b', '.txt')" }
        ]
      },
      {
        name: "读写文件",
        note: "小文件一行搞定，大文件还是用 open",
        items: [
          { t: "法", n: ".read_text(encoding=\"utf-8\")", d: "一次读成字符串，并且自动关文件。", ex: "Path(\"a.txt\").read_text(encoding=\"utf-8\")", out: "\"hi\"" },
          { t: "法", n: ".write_text(s, encoding=\"utf-8\")", d: "一次写入，会覆盖原内容。", ex: "Path(\"a.txt\").write_text(\"hi\", encoding=\"utf-8\")", out: "文件里是 hi" },
          { t: "法", n: ".read_bytes() / .write_bytes(b)", d: "按二进制读写，处理图片、压缩包时用。", ex: "Path(\"a.bin\").read_bytes()", out: "b'\\x00\\x01…'" }
        ]
      },
      {
        name: "查和遍历",
        note: "glob 的通配符和命令行一样",
        items: [
          { t: "法", n: ".exists() / .is_file() / .is_dir()", d: "在不在 / 是文件吗 / 是目录吗。", ex: "Path(\"a.txt\").exists()", out: "True" },
          { t: "法", n: ".glob(\"*.py\")", d: "按通配符找，返回一串路径；**/*.py 能递归到子目录。", ex: "for f in Path(\".\").glob(\"*.py\"):\n    print(f.name)", out: "每个 .py 文件名" },
          { t: "法", n: ".iterdir()", d: "列出一层里的所有东西（类似 os.listdir，但给的是路径对象）。", ex: "for p in Path(\".\").iterdir():\n    print(p.name)", out: "每个名字" },
          { t: "法", n: ".mkdir(parents=True, exist_ok=True)", d: "建目录；parents 让多层一起建，exist_ok 让已存在时不报错。", ex: "Path(\"out/img\").mkdir(parents=True, exist_ok=True)", out: "目录建好" }
        ]
      }
    ],
    tips: [
      "读写中文一定加 encoding=\"utf-8\"，Windows 默认是 GBK，会乱码或直接报 UnicodeDecodeError。",
      "Path 对象要当普通字符串用时（比如传给老函数），用 str(p) 转一下。",
      "Path 对象可以直接和字符串拼：Path(\"data\") / \"a.txt\"，但不能用 + 拼。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/pathlib.html"
  },

  {
    id: "json",
    name: "json",
    cn: "存数据、发数据",
    need: "内置，不用装",
    imp: "import json",
    intro:
      "JSON 是一种「文本格式」，长得几乎和 Python 的字典/列表一模一样，是互联网上交换数据最通用的写法。json 模块就是 Python 和它之间的大门。\n" +
      "四个函数，就按「带不带 s」分两组：dumps/loads 里的 s 是 string，处理的是字符串；dump/load 处理的是文件。这是最容易记混的一对，记不住就背「有 s 的跟字符串玩」。\n" +
      "还有一个小坑：默认情况下中文会被转成 \\u4f60\\u597d 这种转义，看着像乱码。加 ensure_ascii=False 就正常显示中文。",
    use: [
      "把配置、成绩、爬到的数据存成文件",
      "读别人给的 .json 文件",
      "调接口时把字典发出去、把返回的字符串解析成字典",
      "把复杂数据打印出来看一眼（indent=2 排版）"
    ],
    groups: [
      {
        name: "字符串 ↔ 字典",
        note: "带 s 的，处理的是字符串，不碰文件",
        items: [
          { t: "函", n: "json.dumps(对象, ensure_ascii=False, indent=2)", d: "字典/列表 → JSON 文字。ensure_ascii=False 保留中文，indent=2 排版好看。", ex: "json.dumps({\"名字\": \"小明\"}, ensure_ascii=False)", out: "'{\"名字\": \"小明\"}'" },
          { t: "函", n: "json.loads(文字)", d: "JSON 文字 → 字典/列表。文字不合法会抛 JSONDecodeError。", ex: "json.loads('{\"a\": 1}')", out: "{\"a\": 1}" }
        ]
      },
      {
        name: "文件 ↔ 字典",
        note: "不带 s 的，自己负责开文件",
        items: [
          { t: "函", n: "json.dump(对象, 文件, ensure_ascii=False)", d: "直接写进打开的文件，不用先转字符串。", ex: "with open(\"a.json\", \"w\", encoding=\"utf-8\") as f:\n    json.dump({\"a\": 1}, f, ensure_ascii=False)", out: "a.json 里有内容了" },
          { t: "函", n: "json.load(文件)", d: "从文件读出来变成字典。", ex: "with open(\"a.json\", encoding=\"utf-8\") as f:\n    data = json.load(f)", out: "data 是字典" }
        ]
      }
    ],
    tips: [
      "dumps/loads 跟字符串打交道，dump/load 跟文件打交道——记「有 s = string」。",
      "中文变 \\uXXXX 不是坏了，是默认转义；加 ensure_ascii=False 就好。",
      "JSON 里没有 True/False 的大写？其实是 true/false；转成 Python 字典后才是 True/False，别手动拼 JSON 字符串。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/json.html"
  },

  {
    id: "re",
    name: "re 正则表达式",
    cn: "按规则找文字",
    need: "内置，不用装",
    imp: "import re",
    intro:
      "正则是一小段「规则」，用来在一大段文字里找符合规则的东西、替换、切分。学会一点就能省掉一堆循环和 if。\n" +
      "先记五个符号就够用：\\d 是数字、\\w 是字母数字下划线、. 是任意一个字符、+ 是一个或多个、* 是零个或多个。再加 {2,4} 表示「2 到 4 个」。\n" +
      "三个最容易踩的坑：规则前面要加 r（写成 r\"\\d+\"），否则反斜杠会被 Python 先吃一遍；match 只从开头匹配，search 才是全局找第一个；findall 直接给列表，search 给的是对象，要 .group() 才拿到文字。",
    use: [
      "从一段文字里把所有数字、手机号、邮箱抠出来",
      "校验用户输入格式对不对（学号、日期、密码强度）",
      "批量替换某些模式（把所有空格换成逗号）",
      "按多个分隔符切分（逗号、分号、顿号一起）"
    ],
    groups: [
      {
        name: "找",
        note: "search 找一个，findall 找全部；match 只管开头",
        items: [
          { t: "函", n: "re.search(规则, 文字)", d: "从头往后找到第一个匹配，返回对象（.group() 取内容），没找到返回 None。最常用。", ex: "m = re.search(r\"\\d+\", \"abc123\")\nm.group()", out: "\"123\"" },
          { t: "函", n: "re.match(规则, 文字)", d: "只从开头匹配，开头不对就是 None。想校验整段用 fullmatch。", ex: "re.match(r\"\\d+\", \"abc123\")", out: "None" },
          { t: "函", n: "re.findall(规则, 文字)", d: "找出所有匹配，返回字符串列表。规则里带括号的话，返回括号里的内容。", ex: "re.findall(r\"\\d+\", \"a1b22c333\")", out: "['1', '22', '333']" },
          { t: "函", n: "re.fullmatch(规则, 文字)", d: "整段必须完全符合规则，校验格式就用它，最不会误判。", ex: "bool(re.fullmatch(r\"\\d{11}\", \"13800138000\"))", out: "True" },
          { t: "函", n: "re.finditer(规则, 文字)", d: "逐个给匹配对象，能拿到位置（.start()/.end()），定位问题用。", ex: "for m in re.finditer(r\"\\d+\", \"a1b22\"):\n    print(m.group(), m.start())", out: "1 1\n22 3" }
        ]
      },
      {
        name: "换和切",
        note: "替换、按模式切分",
        items: [
          { t: "函", n: "re.sub(规则, 换成, 文字, count=0)", d: "把所有匹配替换掉，count 限制替换几个。", ex: "re.sub(r\"\\d\", \"*\", \"a1b2\")", out: "\"a*b*\"" },
          { t: "函", n: "re.split(规则, 文字)", d: "按匹配到的东西切开，比 str.split 灵活（能一次按多种分隔符切）。", ex: "re.split(r\"[,;]\", \"a,b;c\")", out: "['a', 'b', 'c']" }
        ]
      },
      {
        name: "编译和分组",
        note: "规则复用先 compile；括号分组用 .group(n) 取",
        items: [
          { t: "函", n: "re.compile(规则)", d: "规则反复用时先编译，能复用也能带标志（如 re.I 忽略大小写）。", ex: "pat = re.compile(r\"\\d+\")\npat.findall(\"a1b2\")", out: "['1', '2']" },
          { t: "法", n: ".(规则) 分组", d: "规则里的括号是一组，匹配后用 .group(1) / .group(2) 分别取。", ex: "m = re.search(r\"(\\d+)-(\\d+)\", \"12-34\")\nm.group(1), m.group(2)", out: "('12', '34')" }
        ]
      }
    ],
    tips: [
      "规则前加 r：r\"\\d+\"。不加的话 Python 会先把 \\d 当转义处理，新手九成的「正则不生效」都在这。",
      "只要判断「有没有/合不合规」就用 fullmatch 或 search，别用 findall 再看长度。",
      "规则写长了就拆开调：先 re.findall 看看抓到了什么，再慢慢加条件。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/re.html"
  },

  {
    id: "collections",
    name: "collections",
    cn: "更好用的几种容器",
    need: "内置，不用装",
    imp: "from collections import Counter, defaultdict, deque, namedtuple",
    intro:
      "list 和 dict 是通用容器，但有几类活干起来别扭：数每个东西出现几次、给字典的键设默认值、要两头都能快速进出的队列、想要「能按名字取值」的元组。collections 就是为这些场景准备的。\n" +
      "最该记住的两个：Counter 替代「for + 字典累加计数」，defaultdict 替代「if key not in d: d[key] = []」。这两段代码是新手最常手写的，用它们能直接删掉一行 if。\n" +
      "deque 是双向队列，做 BFS、滑动窗口时比 list 快得多（list 从头删是 O(n)，deque 是 O(1)）。",
    use: [
      "统计一段文字里每个字/词出现几次",
      "把一堆数据按键分组（比如按班级分组学生）",
      "写 BFS、滑动窗口、最近 N 条记录",
      "想让元组有字段名，t.x 比 t[0] 好读"
    ],
    groups: [
      {
        name: "数数与分组",
        note: "这两个能删掉你手写的 for 循环",
        items: [
          { t: "类", n: "Counter(可迭代)", d: "直接数每个元素出现几次，结果像字典。.most_common(n) 取最多的前 n 个。", ex: "Counter(\"banana\").most_common(2)", out: "[('a', 3), ('n', 2)]" },
          { t: "类", n: "defaultdict(默认类型)", d: "普通字典缺键会 KeyError，这个会自动造一个默认值（list / int / set），做分组和计数特别好用。", ex: "g = defaultdict(list)\ng[\"a\"].append(1)", out: "g = {'a': [1]}" }
        ]
      },
      {
        name: "队列",
        note: "两头进出都是 O(1)，list 不行",
        items: [
          { t: "类", n: "deque(可迭代, maxlen=None)", d: "双端队列：append / appendleft / pop / popleft 都是 O(1)。maxlen 能自动丢掉旧数据（做「最近 N 条」）。", ex: "q = deque([1, 2])\nq.popleft()", out: "1" }
        ]
      },
      {
        name: "带名字的元组",
        note: "轻量版的类，不用写 class",
        items: [
          { t: "类", n: "namedtuple(\"名字\", [字段])", d: "元组但能按名字取值，也能当普通元组解包。", ex: "P = namedtuple(\"P\", [\"x\", \"y\"])\np = P(1, 2)\np.x, p.y", out: "(1, 2)" },
          { t: "类", n: "OrderedDict()", d: "记住插入顺序的字典。Python 3.7 以后普通 dict 也保序了，所以现在很少用。", ex: "OrderedDict([(\"b\", 1), (\"a\", 2)])", out: "按 b、a 的顺序" }
        ]
      }
    ],
    tips: [
      "数词频的标准写法：Counter(文字.split()).most_common(3)，比手写字典快也短。",
      "defaultdict(list) 做分组、defaultdict(int) 做计数，这两个覆盖九成场景。",
      "打印 Counter 的对象是可以直接 print 的，长得像 {'a': 3, 'n': 2}，但它还有 .most_common() 等方法。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/collections.html"
  },

  {
    id: "itertools",
    name: "itertools",
    cn: "排列、组合、拼接",
    need: "内置，不用装",
    imp: "import itertools",
    about: "",
    intro:
      "做「穷举」场景的模块：所有排列、所有组合、所有搭配。这些东西手写要好几层嵌套循环，用 itertools 一行就出来。\n" +
      "它里面的函数都是「惰性」的：不会一次性把所有结果算出来塞进内存，而是一个一个给你。好处是省内存、能应对很大的数量；代价是结果要看内容得先 list() 一下，而且不能重复遍历第二次（走完就空了）。\n" +
      "按用途分三组：排列组合（product / permutations / combinations）、拼接（chain）、数不完的序列（count / cycle）。",
    use: [
      "穷举所有可能的密码、走法、搭配",
      "从一堆东西里选几个的所有方案",
      "把多个列表接成一串遍历",
      "给不同的人群随机分配（配合 combinations）"
    ],
    groups: [
      {
        name: "排列组合",
        note: "product 管「每格几种选择」，combinations 管「选几个」",
        items: [
          { t: "函", n: "itertools.product(序列, repeat=n)", d: "笛卡尔积，等于 n 层 for 循环。repeat=2 就是两两搭配。", ex: "list(itertools.product(\"ab\", repeat=2))", out: "[('a','a'), ('a','b'), ('b','a'), ('b','b')]" },
          { t: "函", n: "itertools.permutations(序列, r)", d: "排列：顺序不同算不同（AB 和 BA 都算）。", ex: "list(itertools.permutations([1, 2, 3], 2))", out: "[(1,2), (1,3), (2,1), (2,3), (3,1), (3,2)]" },
          { t: "函", n: "itertools.combinations(序列, r)", d: "组合：顺序不同不算新的（AB 和 BA 算一个）。", ex: "list(itertools.combinations([1, 2, 3], 2))", out: "[(1,2), (1,3), (2,3)]" },
          { t: "函", n: "itertools.combinations_with_replacement(序列, r)", d: "可重复的组合（自己跟自己也能配）。", ex: "list(itertools.combinations_with_replacement(\"ab\", 2))", out: "[('a','a'), ('a','b'), ('b','b')]" }
        ]
      },
      {
        name: "拼接和分组",
        note: "chain 接起来，groupby 要先排序",
        items: [
          { t: "函", n: "itertools.chain(a, b, …)", d: "把几个可以遍历的东西接成一串，遍历时感觉像一个大列表。", ex: "list(itertools.chain([1], [2, 3]))", out: "[1, 2, 3]" },
          { t: "函", n: "itertools.groupby(序列, 键)", d: "把相邻且键相同的一组打包。用之前必须先排序，否则同一个键会分成好几段。", ex: "for k, g in itertools.groupby(sorted(\"aabbc\")):\n    print(k, len(list(g)))", out: "a 2\nb 2\nc 1" }
        ]
      },
      {
        name: "数不完的序列",
        note: "无限序列要配 islice 或 zip 限制数量",
        items: [
          { t: "函", n: "itertools.count(开始, 步长)", d: "无限递增的数字，自己不会停，要配 zip / islice 用。", ex: "list(zip(itertools.count(1), \"ab\"))", out: "[(1, 'a'), (2, 'b')]" },
          { t: "函", n: "itertools.cycle(序列)", d: "把序列无限循环下去，做轮播、轮流分配用。", ex: "list(itertools.islice(itertools.cycle(\"ab\"), 5))", out: "['a', 'b', 'a', 'b', 'a']" },
          { t: "函", n: "itertools.islice(可迭代, n)", d: "只取前 n 个（无限序列必配）。", ex: "list(itertools.islice(itertools.count(), 3))", out: "[0, 1, 2]" }
        ]
      }
    ],
    tips: [
      "这些函数返回的是迭代器：要看内容就 list()，而且遍历过一次就空了，不能再看第二遍。",
      "groupby 只合并「相邻」的相同键，忘了 sorted 会得到好多个同名的组。",
      "数量大时（比如 permutations 10 个元素就是 362 万组）别急着 list()，直接 for 循环着处理。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/itertools.html"
  },

  {
    id: "statistics",
    name: "statistics",
    cn: "平均、中位、标准差",
    need: "内置，不用装",
    imp: "import statistics",
    intro:
      "统计课上的那几个指标：平均数、中位数、众数、标准差、方差。喂它一个普通列表就行，不用装任何东西。\n" +
      "它的定位是「小数据、看得懂、够准」：用的是精确的分数/小数运算，不会像浮点那样有累积误差。代价是慢——几十万条数据还是用 numpy 或 pandas。\n" +
      "选哪个指标比怎么算更重要：平均值会被极端值带偏（一个 100 分能把平均拉高很多），中位数不会；想表达「波动大小」用标准差，不用方差。",
    use: [
      "算一组成绩的平均分、中位数、最高最低",
      "看数据波动大不大（标准差）",
      "找出出现最多的那个值（众数）",
      "做作业或实验报告时算统计量，不想另外装库"
    ],
    groups: [
      {
        name: "集中趋势",
        note: "平均 / 中位 / 众数，三个说的不是一件事",
        items: [
          { t: "函", n: "statistics.mean(x)", d: "平均数（总和 ÷ 个数）。", ex: "statistics.mean([80, 90, 100])", out: "90" },
          { t: "函", n: "statistics.median(x)", d: "中位数：排好序取中间。有极端值时它比平均数更代表「大多数」。", ex: "statistics.median([1, 2, 100])", out: "2" },
          { t: "函", n: "statistics.mode(x)", d: "众数：出现次数最多的值。并列最多会报错，用 multimode 全给出来。", ex: "statistics.mode([1, 2, 2, 3])", out: "2" }
        ]
      },
      {
        name: "离散程度",
        note: "标准差 = 方差的平方根，看波动用标准差",
        items: [
          { t: "函", n: "statistics.stdev(x)", d: "样本标准差，数据越分散数值越大。至少两个数。", ex: "statistics.stdev([2, 4, 4, 4, 5, 5, 7, 9])", out: "2.138…" },
          { t: "函", n: "statistics.variance(x)", d: "样本方差，就是标准差的平方。", ex: "statistics.variance([2, 4, 4, 4, 5, 5, 7, 9])", out: "4.571…" },
          { t: "函", n: "statistics.pstdev(x) / pvariance(x)", d: "总体标准差 / 方差（你手上就是全部数据时用它，除数少一个）。", ex: "statistics.pstdev([2, 4, 4, 4, 5, 5, 7, 9])", out: "2.0" }
        ]
      }
    ],
    tips: [
      "有极端值时，mean（平均）会被拉走，这时候看 median（中位）更公允。",
      "只能传数字列表，里面有一个字符串就报错；空列表算 mean 会报 StatisticsError。",
      "数据量上万就用 numpy.mean / pandas，statistics 的强项是准和小数据。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/statistics.html"
  },

  {
    id: "csv",
    name: "csv",
    cn: "读写表格文件",
    need: "内置，不用装",
    imp: "import csv",
    intro:
      ".csv 是 Excel 也能打开的纯文本表格：一行一行，字段用逗号隔开。自己用 split(\",\") 也能切，但一旦某个字段本身带逗号（比如「张三, 班长」）就全乱，csv 模块帮你处理这些细节。\n" +
      "三个类：reader 一行行给列表（位置访问）、DictReader 把首行当表头给你字典（按列名访问，最推荐）、writer / DictWriter 反过来写出去。\n" +
      "两个 Windows 特有的坑：open 时必须加 newline=\"\"，否则每行之间会多一个空行；Excel 存的中文 CSV 常常是 GBK 编码，读出来乱码就把 encoding 改成 \"gbk\" 或 \"gb18030\"。",
    use: [
      "读 Excel 导出的成绩表、名单",
      "把程序算出来的结果存成表格给别人看",
      "批量处理一批 csv 文件",
      "接着做统计（配 statistics 或 pandas）"
    ],
    groups: [
      {
        name: "读",
        note: "推荐 DictReader，按列名取值不会数错位置",
        items: [
          { t: "类", n: "csv.reader(文件)", d: "一行一行读，每行是一个字符串列表。", ex: "with open(\"a.csv\", newline=\"\", encoding=\"utf-8\") as f:\n    for row in csv.reader(f):\n        print(row)", out: "['姓名', '分数']\n['小明', '95']" },
          { t: "类", n: "csv.DictReader(文件)", d: "首行当表头，每行给成字典，按列名取值。最推荐这个。", ex: "for row in csv.DictReader(f):\n    print(row[\"姓名\"], row[\"分数\"])", out: "小明 95" }
        ]
      },
      {
        name: "写",
        note: "记得 newline=\"\"，否则 Windows 上多空行",
        items: [
          { t: "类", n: "csv.writer(文件).writerow([...])", d: "写出一行，自动处理带逗号和引号的字段。", ex: "with open(\"a.csv\", \"w\", newline=\"\", encoding=\"utf-8\") as f:\n    w = csv.writer(f)\n    w.writerow([\"姓名\", \"分数\"])", out: "文件里有了表头" },
          { t: "类", n: "csv.DictWriter(文件, fieldnames=[...])", d: "按字典写，先 writeheader() 写表头，再 writerow(字典)。", ex: "w = csv.DictWriter(f, fieldnames=[\"姓名\", \"分数\"])\nw.writeheader()\nw.writerow({\"姓名\": \"小明\", \"分数\": 95})", out: "一行数据" }
        ]
      }
    ],
    tips: [
      "open 时加 newline=\"\"，Windows 不加会每行多一个空行，这个坑几乎人人都踩过。",
      "读出来的一切都是字符串，想算数要 int(row[\"分数\"]) 一下。",
      "真正的 .xlsx 文件 csv 模块读不了，要用 openpyxl 或 pandas。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/csv.html"
  },

  {
    id: "hashlib",
    name: "hashlib",
    cn: "算内容的指纹",
    need: "内置，不用装",
    imp: "import hashlib",
    intro:
      "把任意长度的内容算成一串固定长度、看起来毫无规律的「指纹」（哈希值）。同内容必定同指纹，改一个字节指纹就全变。\n" +
      "两个典型用途：校验文件有没有下载坏（官方给个 MD5，你算一遍对比）；存密码（存指纹不存原文，就算数据库泄露别人也反推不出密码）。\n" +
      "它有两个特性要清楚：不可逆（从指纹推不回原文）；会碰撞（理论上不同内容可能同指纹，所以用 SHA-256 比 MD5 稳）。",
    use: [
      "下载完文件核对 MD5/SHA256",
      "注册登录时把密码存成哈希值",
      "给文件、缓存、去重做唯一标识",
      "验证两份内容是不是完全一样（比逐字节快）"
    ],
    groups: [
      {
        name: "常用算法",
        note: "SHA-256 更安全，MD5 快但已不推荐用在安全场景",
        items: [
          { t: "函", n: "hashlib.md5(b\"内容\").hexdigest()", d: "算 MD5，返回 32 位十六进制字符串。参数必须是 bytes，字符串要 .encode()。", ex: "hashlib.md5(b\"hi\").hexdigest()", out: "\"49f68a5c8493ec2c0bf489821c21fc3b\"" },
          { t: "函", n: "hashlib.sha256(b\"内容\").hexdigest()", d: "算 SHA-256，64 位。安全场景用这个。", ex: "hashlib.sha256(b\"hi\").hexdigest()", out: "\"8f434346…（64 位）\"" },
          { t: "函", n: "hashlib.new(\"算法名\")", d: "用名字取算法，像 \"sha1\"、\"sha512\"，方便按配置切换。", ex: "hashlib.new(\"sha1\", b\"hi\").hexdigest()", out: "一串 40 位十六进制" }
        ]
      },
      {
        name: "分块算大文件",
        note: "不要一次把电影读进内存",
        items: [
          { t: "算", n: "h = md5(); h.update(块); h.hexdigest()", d: "分几次 update 和一次算完结果一样，大文件就这么干。", ex: "h = hashlib.md5()\nfor chunk in iter(lambda: f.read(8192), b\"\"):\n    h.update(chunk)\nh.hexdigest()", out: "整个文件的指纹" }
        ]
      }
    ],
    tips: [
      "传字符串会报 TypeError，必须先 encode()：md5(b\"hi\") 或 md5(\"hi\".encode(\"utf-8\"))。",
      "存密码实际上更推荐用 bcrypt/argon2 这类「慢哈希」（第三方库），普通 hashlib 太快，容易被暴力破解。",
      "hexdigest() 给文字，digest() 给原始字节，想看/存就用 hexdigest。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/hashlib.html"
  },

  {
    id: "sys",
    name: "sys",
    cn: "跟 Python 本身打交道",
    need: "内置，不用装",
    imp: "import sys",
    intro:
      "这个模块管的是「Python 解释器自己」：它从哪启动的、版本多少、命令行带了什么参数、import 时会去哪些目录找模块。\n" +
      "新手最常用的是 sys.argv（命令行参数）和 sys.exit()（直接结束程序）；排查 import 问题就用 sys.path 打印一下搜索路径。\n" +
      "它和 os 有点像（都在「跟系统打交道」），区别是：sys 面向 Python 自己，os 面向操作系统。",
    use: [
      "让脚本接受命令行参数（python a.py 张三）",
      "中途发现问题直接退出并给个错误码",
      "排查 ModuleNotFoundError：看看 Python 到底在哪些目录找模块",
      "判断当前是不是被别的程序当模块导入（配合 __name__）"
    ],
    groups: [
      {
        name: "运行环境",
        note: "排查问题全靠这几个",
        items: [
          { t: "常", n: "sys.argv", d: "命令行参数列表：[0] 是脚本名，[1] 起是你传的参数，全是字符串。", ex: "# 运行 python a.py hello\nprint(sys.argv)", out: "['a.py', 'hello']" },
          { t: "常", n: "sys.version / sys.version_info", d: "Python 版本，前者是文字，后者能按数字比较（如 >= (3, 10)）。", ex: "sys.version_info.major", out: "3" },
          { t: "常", n: "sys.path", d: "import 时会去哪些目录找。检查「为什么装了这个包却 import 不到」就看它。", ex: "sys.path[0]", out: "当前脚本所在目录" },
          { t: "常", n: "sys.platform / sys.executable", d: "系统标识（win32 / darwin / linux）/ 当前 Python 解释器的完整路径。", ex: "sys.platform", out: "\"win32\"" }
        ]
      },
      {
        name: "控制程序",
        note: "exit 之后代码立刻停，finally 还是会跑",
        items: [
          { t: "函", n: "sys.exit(码)", d: "立刻结束程序，码 0 表示正常退出，非 0 表示出错（别的程序靠它判断成败）。", ex: "sys.exit(0)", out: "程序立刻停止" },
          { t: "常", n: "sys.stdin / sys.stdout / sys.stderr", d: "标准输入/输出/错误流。想临时改 print 的落点就用 stdout。", ex: "print(\"错误\", file=sys.stderr)", out: "输出到错误流" }
        ]
      }
    ],
    tips: [
      "sys.argv 里的东西全是字符串，数字要自己 int()。",
      "带参数的程序别只靠位置，复杂了就用 argparse（标准库，自带帮助信息）。",
      "sys.exit() 在函数里调用时是抛 SystemExit 异常，try/finally 里的清理代码照样会执行。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/sys.html"
  },

  {
    id: "calendar",
    name: "calendar",
    cn: "日历、星期、闰年",
    need: "内置，不用装",
    imp: "import calendar",
    intro:
      "专门回答「日历上的问题」：这个月有几天、从周几开始、今年是不是闰年、某天是周几。还能直接打印一张排版好的月历。\n" +
      "它和 datetime 的分工：datetime 管「具体的年月日时分秒」，calendar 管「日历结构」（这个月几号到几号、一周从哪天排）。算「某个月有几天」用日历模块最不容易算错。\n" +
      "注意它的星期编号是「周一 = 0，周日 = 6」，和 datetime.weekday() 一致，但和 isoweekday()（周一 = 1）不一样。",
    use: [
      "做日历界面、排班表",
      "算某月有几天（闰年 2 月就是这里出的问题）",
      "判断某年是不是闰年",
      "算这个月有几周、从周几排起"
    ],
    groups: [
      {
        name: "查日历",
        note: "monthrange 返回 (起始周几, 天数)，验证一下就知道怎么用",
        items: [
          { t: "函", n: "calendar.monthrange(年, 月)", d: "返回 (这个月 1 号是周几, 一共几天)。周一算 0。", ex: "calendar.monthrange(2026, 12)", out: "(1, 31)" },
          { t: "函", n: "calendar.isleap(年)", d: "是不是闰年（能被 4 整除但不能被 100 整除，或者能被 400 整除）。", ex: "calendar.isleap(2024)", out: "True" },
          { t: "函", n: "calendar.weekday(年, 月, 日)", d: "这天是周几，周一 0。", ex: "calendar.weekday(2026, 12, 12)", out: "5" },
          { t: "函", n: "calendar.month(年, 月)", d: "返回一张排版好的月历文字，直接 print 就能看。", ex: "print(calendar.month(2026, 12))", out: "一张 12 月日历" }
        ]
      }
    ],
    tips: [
      "月份是 1~12，不是 0~11（和 range 的直觉不一样）。",
      "要「第几周的第几天」这类复杂计算，用 date.isocalendar() 更省事。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/calendar.html"
  },

  {
    id: "turtle",
    name: "turtle 画图",
    cn: "用一只笔画出图形",
    need: "内置，不用装",
    imp: "import turtle",
    about: "",
    intro:
      "turtle 是 Python 自带的画图工具，想象一只夹着笔的海龟趴在纸中间：你让它前进、转弯，它就画出一条线。\n" +
      "它的好处是「看得见」：循环、角度、坐标这些抽象东西，一到 turtle 里就变成图形，特别适合上手。画正方形就是「前进 + 右转 90 度」重复四次。\n" +
      "注意：它会弹出一个独立窗口，不在网页里画，所以需要本机装好 Python；在 codewalk 里跑只能看到代码在走，图窗口是单独弹的。",
    use: [
      "练循环和角度：画三角、正方形、五角星",
      "理解坐标系（goto 到某点）",
      "给小朋友演示编程是什么感觉",
      "画几何作业里的图形"
    ],
    groups: [
      {
        name: "走和转",
        note: "默认朝右（东），前进就是沿着当前方向走",
        items: [
          { t: "函", n: "turtle.forward(距离) / backward(距离)", d: "往前 / 往后画这么长。", ex: "turtle.forward(100)", out: "画一条 100 的横线" },
          { t: "函", n: "turtle.right(角度) / left(角度)", d: "向右 / 向左原地转多少度（只在原地转头，不移动）。", ex: "turtle.right(90)", out: "头朝下" },
          { t: "函", n: "turtle.goto(x, y)", d: "直接走到坐标点（原来在纸上就画过去）。", ex: "turtle.goto(0, 100)", out: "到了正上方 100 的位置" },
          { t: "函", n: "turtle.circle(半径, 角度)", d: "画圆或画弧，半径给负数就往另一边画。", ex: "turtle.circle(50)", out: "一个半径 50 的圆" }
        ]
      },
      {
        name: "抬笔和样式",
        note: "挪位置前先抬笔，不然会留一条线",
        items: [
          { t: "函", n: "turtle.penup() / pendown()", d: "抬笔（移动不留痕）/ 落笔（开始画）。", ex: "turtle.penup()\nturtle.goto(0, 50)\nturtle.pendown()", out: "跳到新位置接着画" },
          { t: "函", n: "turtle.color(\"red\") / pencolor / fillcolor", d: "换颜色：color 同时改画笔和填充，pencolor 只改画笔。", ex: "turtle.color(\"red\")", out: "变红" },
          { t: "函", n: "turtle.pensize(粗细) / speed(n)", d: "线宽 / 速度（0 最快，1 最慢，10 快）。", ex: "turtle.speed(0)", out: "立刻画完" },
          { t: "函", n: "turtle.begin_fill() / end_fill()", d: "中间画的图形会被填充颜色。", ex: "turtle.begin_fill()\nturtle.circle(40)\nturtle.end_fill()", out: "一个实心圆" }
        ]
      },
      {
        name: "收尾",
        note: "不写 done() 窗口会一闪而过",
        items: [
          { t: "函", n: "turtle.done()", d: "进入等待状态，窗口留住不关。放在程序最后一行。", ex: "turtle.done()", out: "窗口留住" },
          { t: "函", n: "turtle.hideturtle() / clear()", d: "藏起海龟光标 / 清空画布（但海龟还在）。", ex: "turtle.hideturtle()", out: "只剩图形" }
        ]
      }
    ],
    tips: [
      "画完不写 turtle.done()，窗口画完就关，看起来像「什么都没发生」。",
      "画正 N 边形：循环 N 次，每次 forward(边长) 再 right(360 / N)。",
      "这个窗口是本机弹的，不在网页里；在 codewalk 里跑能看代码怎么走，但图要去那个窗口看。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/turtle.html"
  },

  {
    id: "functools",
    name: "functools",
    cn: "给函数加装备",
    need: "内置，不用装",
    imp: "import functools",
    intro:
      "这是个「函数的工具箱」：把函数当东西加工——记住算过的、先固定几个参数、把一串值折叠成一个。\n" +
      "最值得学的是 lru_cache：给递归函数加一行装饰器，原本要算几分钟的斐波那契瞬间出结果，因为同样的参数不再重算。它就相当于给函数加了个「结果备忘录」。\n" +
      "reduce 是「累加累乘」的通用写法（Python 3 把它从内置挪到了这里）；partial 能把参数先钉死，造出一个更简单的函数。",
    use: [
      "给递归（斐波那契、爬楼梯）提速",
      "写一个已经固定了部分参数的新函数",
      "把列表折叠成一个值（累乘、连字符串）",
      "给还没实现的函数占位（partial 也能这么用）"
    ],
    groups: [
      {
        name: "两种常用工具",
        items: [
          { t: "函", n: "@functools.lru_cache(maxsize=None)", d: "装饰器：同样参数第二次进来直接给缓存结果。不加括号也行（3.8+），加了能设容量。", ex: "@functools.lru_cache(maxsize=None)\ndef fib(n):\n    return n if n < 2 else fib(n-1) + fib(n-2)\nfib(60)", out: "秒出 1548008755920" },
          { t: "函", n: "functools.reduce(函数, 序列, 初始值)", d: "从初始值开始，把序列元素依次「卷」进去，最后合成一个值。", ex: "functools.reduce(lambda a, b: a * b, [1, 2, 3, 4])", out: "24" },
          { t: "函", n: "functools.partial(函数, 固定参数)", d: "先钉住几个参数，造出一个新函数。", ex: "int2 = functools.partial(int, base=2)\nint2(\"1010\")", out: "10" }
        ]
      }
    ],
    tips: [
      "lru_cache 只适合「参数是数字/字符串/元组、结果只跟参数有关」的函数；参数里有列表会报「不可哈希」。",
      "@lru_cache 会占内存（记住每个参数的结果），跑很大的输入时给 maxsize 设个上限。",
      "累加直接用 sum()，reduce 留给「累乘」「自定义合并」这类。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/functools.html"
  },

  {
    id: "operator",
    name: "operator",
    cn: "把「取值」和「运算」变成函数",
    need: "内置，不用装",
    imp: "from operator import itemgetter, attrgetter",
    intro:
      "sorted() 的 key 参数要一个「函数」，可你只想按第 2 个元素排，写 lambda x: x[1] 又长又得想一下变量名。operator 里全是这种现成的函数：itemgetter(1) 就是「取下标 1」这个动作本身。\n" +
      "最常用的是三个取值函数：itemgetter 取下标（列表、元组、字典的键都行）、attrgetter 取属性（对象的 .name）、methodcaller 调方法。它们能一次给好几个，做多字段排序特别顺手：itemgetter(0, 2)。\n" +
      "另外还有一大堆「运算符的函数版」：add、mul、lt…… 这些主要是给 reduce / map / min(key=) 这类「要传函数」的地方用的。自己写着玩用 x + y 就行，不必绕。",
    use: [
      "按元组的第 2 项排序：sorted(rows, key=itemgetter(1))",
      "先按第 1 项、再按第 3 项排序：itemgetter(0, 2)",
      "对字典列表按某个键排序：itemgetter(\"score\")",
      "对对象列表按属性排序：sorted(people, key=attrgetter(\"age\"))"
    ],
    groups: [
      {
        name: "取值（最常用）",
        note: "返回的是一个函数，所以 key=itemgetter(1) 后面不加括号",
        items: [
          { t: "函", n: "itemgetter(下标…)", d: "返回「取这些下标」的函数。给一个下标就取一个，给多个就把结果包成元组，正好用来做多字段排序。", ex: "rows = [(\"a\", 3), (\"b\", 1)]\nsorted(rows, key=itemgetter(1))", out: "[('b', 1), ('a', 3)]" },
          { t: "函", n: "itemgetter(\"键\")", d: "取字典里的某个键，等价于 lambda d: d[\"键\"]。", ex: "people = [{\"n\": \"甲\", \"s\": 90}, {\"n\": \"乙\", \"s\": 85}]\nsorted(people, key=itemgetter(\"s\"))", out: "乙在前、甲在后" },
          { t: "函", n: "attrgetter(\"属性\")", d: "取对象属性。属性里有 . 时支持 \"a.b\" 这种嵌套写法。", ex: "sorted(people, key=attrgetter(\"age\"))", out: "按 age 排好序" },
          { t: "函", n: "methodcaller(\"方法\", 参数…)", d: "返回「调用这个方法」的函数，比如统一 strip 一下再比较。", ex: "list(map(methodcaller(\"upper\"), [\"ab\", \"cd\"]))", out: "['AB', 'CD']" },
          { t: "算", n: "itemgetter(1)(x)", d: "itemgetter(1) 本身是函数，想立刻取值就在后面再加一对括号。", ex: "f = itemgetter(2)\nf((\"a\", \"b\", \"c\"))", out: "\"c\"" }
        ]
      },
      {
        name: "运算符当函数",
        note: "主要给 reduce / map / 需要传函数的场合用",
        items: [
          { t: "函", n: "operator.add(a, b) / sub / mul", d: "加、减、乘。名字和运算符一一对应。", ex: "reduce(operator.mul, [1, 2, 3, 4])", out: "24" },
          { t: "函", n: "operator.truediv / floordiv / mod / pow", d: "除（得小数）、整除、取余、乘方。", ex: "operator.floordiv(7, 2), operator.mod(7, 2)", out: "3, 1" },
          { t: "函", n: "operator.lt / le / gt / ge / eq / ne", d: "小于、≤、大于、≥、等于、不等于，返回 True/False。", ex: "operator.gt(5, 3)", out: "True" },
          { t: "函", n: "operator.length_hint(x) / countOf(a, b)", d: "长度 / b 在 a 里出现几次（真的遍历一遍）。", ex: "operator.countOf(\"banana\", \"a\")", out: "3" }
        ]
      }
    ],
    tips: [
      "itemgetter 本身就是函数，所以 key=itemgetter(1) —— 别再写成 itemgetter(1)()，那是立刻调用。",
      "itemgetter 比 lambda 快一点点，但更重要的是短：多字段排序 itemgetter(1, 3) 比 lambda 清楚得多。",
      "排序要倒序时用 reverse=True，或者给数字取负；别指望 itemgetter 帮你取负号。",
      "从 left 取下标 0 就是「按第一个元素排」，所以 sorted(data, key=itemgetter(0)) 等于 sorted(data)（对元组列表而言）。"
    ],
    doc: "https://docs.python.org/zh-cn/3/library/operator.html"
  },

  {
    id: "third-party",
    name: "第三方库（要装）",
    cn: "pandas / requests 这些",
    need: "要装：pip install 名字",
    imp: "pip install requests pandas matplotlib openpyxl",
    intro:
      "上面那些都是 Python 自带的；这一页的要先装一次才能 import。装在「命令提示符 / PowerShell」里，不是在 Python 交互环境里敲。\n" +
      "装的时候有两个常见问题：一是网慢（加国内镜像），二是「装完了还是 import 不到」——通常是电脑上有多个 Python，装到了另一个里面，用 python -m pip install 名字 最稳，它保证装进当前这个 Python。\n" +
      "还有一点要知道：codewalk 的逐行追踪主要覆盖 Python 标准库的调用，第三方库内部是编译好的或几百层深，跑起来只能看到你自己那几行。",
    use: [
      "抓网页数据（requests + beautifulsoup4）",
      "处理 Excel / 表格统计（pandas + openpyxl）",
      "画折线图柱状图（matplotlib）",
      "做数据分析作业、机器学习入门"
    ],
    groups: [
      {
        name: "最常装的几个",
        note: "按需装，不用一次全装",
        items: [
          { t: "库", n: "requests（发网络请求）", d: "抓网页、调接口。比自带的 urllib 好用太多，几乎人人都装。", ex: "import requests\nr = requests.get(\"https://example.com\")\nr.status_code", out: "200" },
          { t: "库", n: "pandas（表格数据）", d: "读 Excel/CSV、筛选、分组、统计，数据分析的瑞士军刀。", ex: "import pandas as pd\ndf = pd.read_csv(\"a.csv\")\ndf[\"分数\"].mean()", out: "88.5" },
          { t: "库", n: "matplotlib（画图）", d: "折线、柱状、散点，最常见的画图库。", ex: "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [2, 4, 9])\nplt.show()", out: "弹出一张折线图" },
          { t: "库", n: "openpyxl（读写 .xlsx）", d: "真正的 Excel 文件，csv 模块读不了它。", ex: "import openpyxl\nwb = openpyxl.load_workbook(\"a.xlsx\")", out: "拿到工作簿对象" },
          { t: "库", n: "beautifulsoup4（解析网页）", d: "把 HTML 变成能按标签取的对象，配合 requests 抓数据。", ex: "from bs4 import BeautifulSoup\nsoup = BeautifulSoup(html, \"html.parser\")\nsoup.title.text", out: "网页标题" }
        ]
      }
    ],
    tips: [
      "装不上先升级 pip：python -m pip install --upgrade pip",
      "国内慢就加镜像：pip install 名字 -i https://pypi.tuna.tsinghua.edu.cn/simple",
      "import 不到多半是装错 Python：一律用 python -m pip install 名字，和运行代码用的是同一个 python。",
      "pandas / matplotlib 第一次 import 比较慢（几秒），不是卡死了。"
    ],
    doc: "https://pypi.org/"
  }
);

/* ---------------------------------------------------------------
   口语别名：新手不会搜 "strftime"，会搜「日期转文字」。
   这里按「模块 id | 函数签名」补一批大白话关键词，只影响搜索。
   --------------------------------------------------------------- */
(function () {
  var ALIAS = {
    "builtins|len(x)": "长度 多长 几个 多少个 元素个数",
    "builtins|print(值, sep=..., end=...)": "打印 输出 显示 换行",
    "builtins|input(提示语)": "输入 键盘 读一行 用户输入",
    "builtins|int(x) / float(x)": "转数字 转整数 取整 类型转换",
    "builtins|str(x)": "转文字 转字符串",
    "builtins|sum(x)": "求和 总和 加起来 累加",
    "builtins|max(x) / min(x)": "最大值 最小值 最大的 最小的",
    "builtins|sorted(x, reverse=False)": "排序 从小到大 从大到小 排行 排名",
    "builtins|range(开始, 结束, 步长)": "循环 生成数字 次数",
    "builtins|enumerate(x, start=0)": "序号 下标 索引 第几个",
    "builtins|zip(a, b)": "配对 并起来 同时遍历",
    "builtins|map(函数, x) / filter(函数, x)": "批量处理 逐个处理 筛选 过滤",
    "builtins|open(路径, \"r\")": "读文件 写文件 打开文件 存文件",
    "builtins|help(x) / dir(x)": "帮助 文档 怎么用 有哪些方法",
    "builtins|type(x) / isinstance(x, 类型)": "类型 判断类型 是不是",
    "builtins|abs(x) / round(x, 位数)": "绝对值 四舍五入 保留几位小数",

    "str|.strip() / .lstrip() / .rstrip()": "去空格 去空白 去换行 清理",
    "str|.replace(旧, 新)": "替换 换掉 改文字",
    "str|.split(分隔符, 次数)": "切分 拆分 分割 拆成列表 按逗号",
    "str|分隔符.join(列表)": "拼接 连接 合并 拼成字符串",
    "str|.find(x) / .index(x)": "查找 找位置 包含 在哪",
    "str|.count(x)": "出现几次 统计次数",
    "str|.startswith(x) / .endswith(x)": "开头 结尾 后缀 判断扩展名",
    "str|.isdigit() / .isalpha() / .isspace()": "是不是数字 是不是字母 校验",
    "str|.upper() / .lower()": "大小写 大写 小写",
    "str|f\"{变量}\"": "格式化 拼接 拼字符串 输出变量",
    "str|s[开始:结束:步长]": "切片 取一段 截取 倒序",

    "math|math.sqrt(x)": "开根号 根号 平方根 开方",
    "math|math.isqrt(x)": "开根号 取整数 平方根",
    "math|math.floor(x)": "向下取整 取整 去掉小数",
    "math|math.ceil(x)": "向上取整 取整 进一",
    "math|math.factorial(n)": "阶乘 排列",
    "math|math.gcd(a, b)": "最大公约数 约分",
    "math|math.log(x, 底)": "对数 指数",
    "math|math.pow(x, y)": "次方 乘方 幂",
    "math|math.isclose(a, b)": "小数相等 浮点误差 判断相等",

    "random|random.randint(a, b)": "随机整数 骰子 抽奖 猜数字",
    "random|random.choice(序列)": "随机选 抽一个 挑一个",
    "random|random.shuffle(列表)": "洗牌 打乱 乱序 随机排序",
    "random|random.sample(序列, k)": "抽几个 不重复 抽签 随机取",
    "random|random.uniform(a, b)": "随机小数",
    "random|random.seed(n)": "固定随机 复现 种子",

    "datetime|datetime.now()": "现在几点 当前时间 今天 当前时间戳",
    "datetime|date.today()": "今天 今天的日期 当前日期",
    "datetime|.strftime(\"%Y-%m-%d\")": "日期转文字 格式化日期 打印时间",
    "datetime|datetime.strptime(文字, 格式)": "文字转日期 解析日期 字符串转时间",
    "datetime|日期 + timedelta(...)": "加减日期 几天后 几天前 日期计算",
    "datetime|日期 - 日期": "相差几天 时间差 两个日期差",
    "datetime|.weekday() / .isoweekday()": "星期几 周几 礼拜几",
    "datetime|.timestamp()": "时间戳 转秒数",
    "datetime|datetime.fromtimestamp(秒)": "时间戳转日期 还原时间",

    "time|time.sleep(秒)": "等待 暂停 延时 倒计时 慢一点",
    "time|time.perf_counter()": "计时 测耗时 跑了多久 性能",
    "time|time.time()": "时间戳 当前秒数",
    "time|time.strftime(格式)": "格式化时间 打印时间",

    "os|os.path.join(a, b, …)": "拼路径 路径 拼接目录",
    "os|os.path.exists(路径)": "文件存在 判断存在 有没有",
    "os|os.listdir(路径)": "列目录 文件夹里有什么 遍历文件",
    "os|os.walk(目录)": "遍历目录 递归找文件 所有文件",
    "os|os.mkdir(名字) / os.makedirs(路径)": "建文件夹 创建目录",
    "os|os.remove(文件)": "删除文件 删掉",
    "os|os.rename(旧, 新)": "改名 重命名 移动文件",
    "os|os.path.abspath(路径) / os.getcwd()": "绝对路径 当前目录 找不到文件",

    "pathlib|.read_text(encoding=\"utf-8\")": "读文件 读取文本 打开文件",
    "pathlib|.write_text(s, encoding=\"utf-8\")": "写文件 保存文本 存文件",
    "pathlib|.glob(\"*.py\")": "找文件 遍历目录 通配符",
    "pathlib|a / b": "拼路径 路径",

    "json|json.dumps(对象, ensure_ascii=False, indent=2)": "转json 存数据 序列化 转字符串",
    "json|json.loads(文字)": "解析json 转字典 反序列化",
    "json|json.dump(对象, 文件, ensure_ascii=False)": "写json 存文件",
    "json|json.load(文件)": "读json 配置文件",

    "re|re.search(规则, 文字)": "正则查找 匹配 提取",
    "re|re.findall(规则, 文字)": "找全部 提取所有 匹配所有 提出数字",
    "re|re.sub(规则, 换成, 文字, count=0)": "正则替换 批量替换",
    "re|re.split(规则, 文字)": "按正则切分 多个分隔符",
    "re|re.fullmatch(规则, 文字)": "校验格式 手机号 学号",
    "re|re.compile(规则)": "编译正则 复用",

    "collections|Counter(可迭代)": "统计 计数 词频 出现次数 最多",
    "collections|defaultdict(默认类型)": "分组 字典默认值 归类",
    "collections|deque(可迭代, maxlen=None)": "队列 双端队列 bfs 滑动窗口",
    "collections|namedtuple(\"名字\", [字段])": "带名字的元组 结构体",

    "itertools|itertools.product(序列, repeat=n)": "笛卡尔积 所有搭配 穷举 组合所有",
    "itertools|itertools.permutations(序列, r)": "排列 全排列 穷举顺序",
    "itertools|itertools.combinations(序列, r)": "组合 选出几个 不重复",
    "itertools|itertools.chain(a, b, …)": "拼接 连接 多个列表",
    "itertools|itertools.groupby(序列, 键)": "分组 合并相邻",

    "statistics|statistics.mean(x)": "平均数 平均值 平均分",
    "statistics|statistics.median(x)": "中位数 中间值",
    "statistics|statistics.mode(x)": "众数 最多的",
    "statistics|statistics.stdev(x)": "标准差 波动 离散",
    "statistics|statistics.variance(x)": "方差",

    "csv|csv.reader(文件)": "读csv 读表格",
    "csv|csv.DictReader(文件)": "读csv 按列名 表格转字典",
    "csv|csv.writer(文件).writerow([...])": "写csv 存表格 excel",
    "csv|csv.DictWriter(文件, fieldnames=[...])": "写csv 表头",

    "hashlib|hashlib.md5(b\"内容\").hexdigest()": "md5 校验 指纹 文件完整性",
    "hashlib|hashlib.sha256(b\"内容\").hexdigest()": "sha256 加密 密码 校验",

    "sys|sys.argv": "命令行参数 传参",
    "sys|sys.exit(码)": "退出 结束程序",
    "sys|sys.path": "import 找不到模块 搜索路径",

    "calendar|calendar.monthrange(年, 月)": "这个月几天 天数 日历",
    "calendar|calendar.isleap(年)": "闰年",
    "calendar|calendar.weekday(年, 月, 日)": "星期几 周几",

    "turtle|turtle.forward(距离) / backward(距离)": "前进 画线 海龟",
    "turtle|turtle.right(角度) / left(角度)": "转弯 角度 旋转",
    "turtle|turtle.circle(半径, 角度)": "画圆 画弧",
    "turtle|turtle.done()": "窗口关闭 留住窗口",
    "turtle|turtle.penup() / pendown()": "抬笔 落笔 移动不留痕",

    "functools|@functools.lru_cache(maxsize=None)": "缓存 加速 递归提速 记忆化",
    "functools|functools.reduce(函数, 序列, 初始值)": "累乘 折叠 聚合",
    "functools|functools.partial(函数, 固定参数)": "固定参数 预设参数",

    "operator|itemgetter(下标…)": "排序 按第二个 取元素 多字段排序 key",
    "operator|itemgetter(\"键\")": "按字典键排序 字典排序",
    "operator|attrgetter(\"属性\")": "按属性排序 对象属性",
    "operator|methodcaller(\"方法\", 参数…)": "调用方法 批量处理",
    "operator|itemgetter(1)(x)": "取值 立即调用",
    "operator|operator.add(a, b) / sub / mul": "累乘 乘法 加法 运算符",
    "operator|operator.lt / le / gt / ge / eq / ne": "比较 大小 等于",
    "operator|operator.length_hint(x) / countOf(a, b)": "长度 统计 出现次数",
    "operator|operator.truediv / floordiv / mod / pow": "除法 取余 乘方"
  };

  window.CW_MODULES.forEach(function (mod) {
    (mod.groups || []).forEach(function (group) {
      (group.items || []).forEach(function (item) {
        var key = mod.id + "|" + item.n;
        if (ALIAS[key]) item.k = ALIAS[key];
      });
    });
  });
})();