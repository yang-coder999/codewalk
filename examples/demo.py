# 冒泡排序 + 类 + 链表：用来试 codewalk 的几个典型结构

xs = [5, 2, 9, 1, 7]
for i in range(len(xs)):
    for j in range(len(xs) - 1 - i):
        if xs[j] > xs[j + 1]:
            xs[j], xs[j + 1] = xs[j + 1], xs[j]
print("排序后:", xs)


class Dog:
    def __init__(self, name):
        self.name = name
        self.tricks = []

    def learn(self, trick):
        self.tricks.append(trick)


wang = Dog("旺财")
wang.learn("坐下")
wang.learn("打滚")
print(wang.name, wang.tricks)

alias = wang.tricks      # 两个名字指向同一个列表
alias.append("握手")


class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


head = None
for v in [3, 2, 1]:
    head = Node(v, head)

node = head
while node:
    print(node.val)
    node = node.next


def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)


for i in range(1, 5):
    print(i, factorial(i))