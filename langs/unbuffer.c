#include <stdio.h>

/* 关掉 stdout/stderr 缓冲，这样 gdb 每一步都能读到此刻已经输出的部分 */
__attribute__((constructor)) static void codewalk_unbuffer(void) {
    setvbuf(stdout, NULL, _IONBF, 0);
    setvbuf(stderr, NULL, _IONBF, 0);
}