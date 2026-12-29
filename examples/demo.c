// 数组求和：for 循环 + 数组下标
#include <stdio.h>

int main(void) {
    int xs[3] = {3, 1, 2};
    int total = 0;

    for (int i = 0; i < 3; i++) {
        total += xs[i];
        printf("i=%d total=%d\n", i, total);
    }

    printf("sum = %d\n", total);
    return 0;
}