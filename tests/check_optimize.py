import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import optimize  # noqa: E402

PY_BAD = '''xs = [5, 2, 9, 1, 7]
result = []
text = ""
for x in xs:
    for y in xs:
        if x + y > 10:
            result.append(x * y)
    if x in xs:
        text += "hit"

items = list(range(5))
for i in range(len(items)):
    print(items[i])

if text == True:
    pass

try:
    value = int("x")
except:
    pass

def add(item, bucket=[]):
    bucket.append(item)
    return bucket

def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)

f = open("a.txt")
'''

C_BAD = '''#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    int m[2][2] = {{1, 2}, {3, 4}};
    for (int i = 0; i < 2; i++) {
        for (int j = 0; j < 2; j++) {
            printf("%d\\n", m[i][j]);
        }
    }

    char s[100];
    gets(s);
    for (int i = 0; i < strlen(s); i++) {
        printf("%c", s[i]);
    }

    int n;
    scanf("%d", n);

    int *p = malloc(sizeof(int) * 10);
    return 0;
}
'''

for label, language, source in (
    ("Python 问题代码", "python", PY_BAD),
    ("C 问题代码", "c", C_BAD),
    ("Python 干净代码", "python", "def add(a, b):\n    return a + b\n"),
):
    result = optimize.analyze(language, source)
    print(f"\n== {label} ==")
    print("  复杂度估计:", result["summary"]["complexity"],
          "| 问题数:", result["summary"]["total"],
          f"(高 {result['summary']['high']} / 中 {result['summary']['medium']} / 低 {result['summary']['low']})")
    for item in result["findings"]:
        print(f"  [{item['severity']:<6}] L{item['line']:<3} {item['category']} · {item['title']}")