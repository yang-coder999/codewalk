import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import blocks  # noqa: E402

CASES = {
    "嵌套初始化列表": """#include <stdio.h>

int main(void) {
    int m[2][2] = {{1, 2}, {3, 4}};
    printf("%d\\n", m[0][1]);
    return 0;
}
""",
    "多个初始化列表": """#include <stdio.h>

int main(void) {
    int a[2] = {1, 2}, b[2] = {3, 4};
    printf("%d %d\\n", a[1], b[1]);
    return 0;
}
""",
    "块注释里的花括号": """#include <stdio.h>

int main(void) {
    /* } 这是注释里的花括号 */
    int x = 1;
    return 0;
}
""",
    "else if 链": """#include <stdio.h>

int main(void) {
    int x = 3;
    if (x > 5) {
        printf("big\\n");
    } else if (x > 1) {
        printf("mid\\n");
    } else {
        printf("small\\n");
    }
    return 0;
}
""",
    "Allman 风格": """#include <stdio.h>

int main(void)
{
    if (1)
    {
        printf("ok\\n");
    }
    return 0;
}
""",
    "do-while": """#include <stdio.h>

int main(void) {
    int i = 0;
    do {
        i++;
    } while (i < 3);
    return 0;
}
""",
}

for name, source in CASES.items():
    result = blocks.blocks_c(source)
    print(f"\n== {name} ==")
    for block in result:
        print(f"  {block['start']:>2}-{block['end']:<2} d{block['depth']} {block['kind']:<6} {block['label'][:44]}")
    # 基本校验：区间合法、不越界
    total = len(source.splitlines())
    bad = [b for b in result if b["start"] > b["end"] or b["end"] > total or b["start"] < 1]
    if bad:
        print("  !! 非法区间:", bad)