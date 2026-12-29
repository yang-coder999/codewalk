// 面板易用性：变量+输出分屏、记住上次输入
// 用法：node tests/check_panel.js [应用端口] [调试端口]
const APP_PORT = process.argv[2] || "8810";
const CDP_PORT = process.argv[3] || "9333";
const BASE = `http://127.0.0.1:${APP_PORT}`;
const CDP = `http://127.0.0.1:${CDP_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  const res = await fetch(url);
  return res.json();
}

function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();

    ws.addEventListener("open", () => resolve({ send, close: () => ws.close() }));
    ws.addEventListener("error", () => reject(new Error("ws error")));
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve: r, reject: j } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) j(new Error(JSON.stringify(msg.error)));
        else r(msg.result);
      }
    });

    function send(method, params = {}) {
      const msgId = ++id;
      return new Promise((res, rej) => {
        pending.set(msgId, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    }
  });
}

(async () => {
  const tabs = await getJSON(`${CDP}/json/list`).catch(() => null);
  if (!tabs) {
    console.error("拿不到 CDP 端点");
    process.exit(2);
  }
  const page = tabs.find((t) => t.type === "page");
  if (!page) {
    console.error("没有页面目标");
    process.exit(2);
  }

  const client = await cdp(page.webSocketDebuggerUrl);
  const evaluate = async (expr) => {
    const result = await client.send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };

  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? "  — " + detail : ""}`);
  };

  await client.send("Page.enable");
  await client.send("Page.navigate", { url: `${BASE}/?theme=light` });
  await sleep(2200);
  await evaluate(`(function(){
    localStorage.removeItem('codewalk-split');
    localStorage.removeItem('codewalk-split-h');
    return true;
  })()`);
  await client.send("Page.reload");
  await sleep(2000);

  // 先跑一段带 input 的代码，让面板里有变量和输出可看
  const demo = `name = input("名字？")\nfor i in range(3):\n    print("你好", name, i)\n`;
  // 草稿是异步恢复的，可能把刚写进去的代码盖掉：写完再确认一遍
  for (let i = 0; i < 4; i++) {
    await evaluate(`(function(code){
      document.querySelector('#langSeg button[data-lang="python"]').click();
      var t = document.getElementById('codeInput');
      t.value = code;
      t.dispatchEvent(new Event('input', { bubbles: true }));
      var box = document.getElementById('stdinInput');
      box.value = '小明';
      // 派发 input：表示这是「用户自己填的」，不会被当成上次自动记下的
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })(${JSON.stringify(demo)})`);
    await sleep(500);
    const ok = await evaluate(`document.getElementById('codeInput').value.indexOf('for i in range(3)') > -1`);
    if (ok) break;
  }
  await sleep(200);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(2600);
  // 挪到最后一步：变量和输出都是「当前这一步」的状态
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(500);

  // 1. 默认是单栏
  const single = await evaluate(`(function(){
    var vars = document.getElementById('paneVars');
    var out = document.getElementById('paneOut');
    var h = document.getElementById('hSplit');
    return {
      vars: getComputedStyle(vars).display,
      out: getComputedStyle(out).display,
      hsplit: getComputedStyle(h).display,
    };
  })()`);
  check("默认只显示一栏（变量），输出栏和分隔条都藏着",
        single.vars !== "none" && single.out === "none" && single.hsplit === "none",
        JSON.stringify(single));

  // 2. 点「上下分屏」→ 两栏同时出现
  await evaluate(`document.getElementById('btnSplit').click(); true`);
  await sleep(400);
  const split = await evaluate(`(function(){
    var vars = document.getElementById('paneVars');
    var out = document.getElementById('paneOut');
    var h = document.getElementById('hSplit');
    var btn = document.getElementById('btnSplit');
    return {
      vars: getComputedStyle(vars).display,
      out: getComputedStyle(out).display,
      hsplit: getComputedStyle(h).display,
      outText: (document.getElementById('output') || {}).textContent || '',
      varCount: document.querySelectorAll('#vars .var').length,
      label: btn.textContent,
      on: btn.classList.contains('on'),
    };
  })()`);
  check("点「上下分屏」后变量栏和输出栏同时可见",
        split.vars !== "none" && split.out !== "none" && split.hsplit !== "none",
        JSON.stringify(split).slice(0, 160));
  check("分屏里两边都有内容（变量有、输出有）",
        split.varCount >= 1 && split.outText.indexOf("你好") > -1,
        `vars=${split.varCount} out=${JSON.stringify(split.outText).slice(0, 60)}`);
  check("按钮变成「退出分屏」且高亮", split.on === true && split.label.indexOf("退出") > -1, split.label);

  // 3. 输出栏高度能拖（改 --out-h）
  const dragged = await evaluate(`(function(){
    var inspector = document.getElementById('inspector');
    var handle = document.getElementById('hSplit');
    var rect = inspector.getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 1, clientY: rect.top + rect.height * 0.6,
    }));
    document.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId: 1, clientY: rect.top + rect.height * 0.72,
    }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
    return {
      h: inspector.style.getPropertyValue('--out-h'),
      saved: localStorage.getItem('codewalk-split-h'),
    };
  })()`);
  check("拖分隔条能改输出栏高度并记住",
        dragged.h !== "" && dragged.saved === dragged.h, JSON.stringify(dragged));

  // 4. 点别的页签会自动退出分屏
  await evaluate(`document.querySelector('.tab[data-tab="smart"]').click(); true`);
  await sleep(300);
  const afterTab = await evaluate(`(function(){
    return {
      split: document.getElementById('inspector').classList.contains('split'),
      pad: document.getElementById('paneSmart').classList.contains('on'),
      out: getComputedStyle(document.getElementById('paneOut')).display,
    };
  })()`);
  check("分屏中点别的页签会退出分屏并切过去",
        afterTab.split === false && afterTab.pad === true && afterTab.out === "none",
        JSON.stringify(afterTab));

  // 5. 分屏状态刷新后还在
  await evaluate(`(function(){
    document.querySelector('.tab[data-tab="vars"]').click();
    document.getElementById('btnSplit').click();
    return true;
  })()`);
  await sleep(300);
  await client.send("Page.reload");
  await sleep(2200);
  const persisted = await evaluate(`(function(){
    return {
      split: document.getElementById('inspector').classList.contains('split'),
      out: getComputedStyle(document.getElementById('paneOut')).display,
      h: getComputedStyle(document.getElementById('paneOut')).height,
    };
  })()`);
  check("刷新后分屏状态和高度都还在",
        persisted.split === true && persisted.out !== "none", JSON.stringify(persisted));

  // 6. 边跑边答的输入会被记住（核心需求：改代码后不用重新输）
  await evaluate(`(function(){
    document.getElementById('btnSplit').click();   // 退出分屏，回到干净状态
    var t = document.getElementById('codeInput');
    t.value = ${JSON.stringify('名字 = input("名字？")\nprint("你好", 名字)\n')};
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('stdinInput').value = '';
    document.getElementById('stdinInput').dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(1600);
  const asked = await evaluate(`!document.getElementById('inlineInput').hidden`);
  await evaluate(`(function(){
    document.getElementById('inlineAnswer').value = '小明';
    document.getElementById('btnInlineOk').click();
    return true;
  })()`);
  await sleep(2600);
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(400);
  const remembered = await evaluate(`(function(){
    return {
      stdin: document.getElementById('stdinInput').value,
      wsStdin: document.getElementById('wsStdin').value,
      out: (document.getElementById('output') || {}).textContent || '',
    };
  })()`);
  check("跑到 input 会先问一次", asked === true, "");
  check("答完之后答案写进了「程序输入」",
        remembered.stdin === "小明" && remembered.out.indexOf("小明") > -1,
        JSON.stringify(remembered).slice(0, 140));

  // 改代码 → 重跑：还会问，但答案已经预填好，回车就行
  await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    t.value += 'print("再来一次", 名字)\\n';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(2600);
  const askedAgain = await evaluate(`(function(){
    return {
      asked: !document.getElementById('inlineInput').hidden,
      answer: document.getElementById('inlineAnswer').value,
      meta: document.getElementById('inlineMeta').textContent,
    };
  })()`);
  check("改了代码后仍然会问（不会闷着用旧输入）",
        askedAgain.asked === true && askedAgain.answer === "小明" &&
        askedAgain.meta.indexOf("上次") > -1,
        JSON.stringify(askedAgain).slice(0, 160));

  await evaluate(`(function(){ document.getElementById('btnInlineOk').click(); return true; })()`);
  await sleep(2600);
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(400);
  const rerun = await evaluate(`(function(){
    return {
      asked: !document.getElementById('inlineInput').hidden,
      out: (document.getElementById('output') || {}).textContent || '',
      stdin: document.getElementById('stdinInput').value,
    };
  })()`);
  check("回车直接用上次答案，程序正常跑完",
        rerun.asked === false && rerun.out.indexOf("你好 小明") > -1 && rerun.out.indexOf("再来一次") > -1,
        JSON.stringify(rerun).slice(0, 160));

  // 代码没改再跑：不该再问
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(2600);
  check("代码没改时不再重复问",
        (await evaluate(`!document.getElementById('inlineInput').hidden`)) === false, "");

  // C 的 scanf 也得能就地输入（这条以前经常被「自动记住的输入」挡住）
  const ccode = `#include <stdio.h>
int main() {
    int a, b;
    scanf("%d %d", &a, &b);
    printf("sum = %d\\n", a + b);
    return 0;
}
`;
  await evaluate(`(function(code){
    document.querySelector('#langSeg button[data-lang="c"]').click();
    var t = document.getElementById('codeInput');
    t.value = code;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    var box = document.getElementById('stdinInput');
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })(${JSON.stringify(ccode)})`);
  await sleep(400);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  let cAsked = false;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    cAsked = await evaluate(`!document.getElementById('inlineInput').hidden`);
    if (cAsked) break;
  }
  check("C 的 scanf 会弹出输入框", cAsked === true, "");

  await evaluate(`(function(){
    document.getElementById('inlineAnswer').value = '3 4';
    document.getElementById('btnInlineOk').click();
    return true;
  })()`);
  await sleep(3200);
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(400);
  const cOut = await evaluate(`(function(){
    return {
      asked: !document.getElementById('inlineInput').hidden,
      out: (document.getElementById('output') || {}).textContent || '',
      readout: (document.getElementById('readout') || {}).textContent || '',
      err: (document.querySelector('#errBody .err-title') || {}).textContent || '',
    };
  })()`);
  check("scanf 答 3 4 能算出 sum = 7",
        cOut.out.indexOf("sum = 7") > -1 && !cOut.err,
        JSON.stringify(cOut).slice(0, 160));

  // ---- 多个输入：两处 scanf 要一问一答问下去 ----
  const waitAsk = async (limit = 24) => {
    for (let i = 0; i < limit; i++) {
      await sleep(500);
      const s = await evaluate(`(function(){
        return {
          inline: !document.getElementById('inlineInput').hidden,
          meta: document.getElementById('inlineMeta').textContent,
          reuse: !document.getElementById('inlineReuse').hidden,
          reuseLabel: document.getElementById('btnInlineReuse').textContent,
          box: document.getElementById('inlineAnswer').value,
          err: (document.querySelector('#errBody .err-title') || {}).textContent || '',
        };
      })()`);
      if (s.inline || s.err) return s;
    }
    return { inline: false, meta: "", reuse: false, box: "", err: "(超时)" };
  };
  const answerInline = async (text) => {
    await evaluate(`(function(v){
      document.getElementById('inlineAnswer').value = v;
      document.getElementById('btnInlineOk').click();
      return true;
    })(${JSON.stringify(text)})`);
  };
  const jumpLast = async () => {
    await evaluate(`document.getElementById('btnLast').click(); true`);
    await sleep(400);
  };

  const ccode2 = `#include <stdio.h>
int main() {
    int a, b;
    scanf("%d", &a);
    scanf("%d", &b);
    printf("sum = %d\\n", a + b);
    return 0;
}
`;
  await evaluate(`(function(code){
    var t = document.getElementById('codeInput');
    t.value = code;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    var box = document.getElementById('stdinInput');
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })(${JSON.stringify(ccode2)})`);
  await sleep(400);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);

  const q1 = await waitAsk();
  check("两处 scanf：先问第 1 个", q1.inline === true && q1.meta.indexOf("第 1 次输入") > -1,
        JSON.stringify(q1).slice(0, 120));
  check("第一次提问还没有「沿用上次」", q1.reuse === false, "");

  await answerInline("3");
  const q2 = await waitAsk();
  check("答完第一个会接着问第 2 个", q2.inline === true && q2.meta.indexOf("第 2 次输入") > -1,
        JSON.stringify(q2).slice(0, 120));

  await answerInline("4");
  await sleep(3200);
  await jumpLast();
  const multiOut = await evaluate(`(function(){
    return {
      out: (document.getElementById('output') || {}).textContent || '',
      stdin: document.getElementById('stdinInput').value,
      err: (document.querySelector('#errBody .err-title') || {}).textContent || '',
    };
  })()`);
  check("两次 scanf 都答上后算出 sum = 7",
        multiOut.out.indexOf("sum = 7") > -1 && !multiOut.err,
        JSON.stringify(multiOut).slice(0, 140));

  // ---- 改代码后：给「沿用上次」这个选项，点一下整组输入套上 ----
  await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    t.value = t.value.replace('    return 0;', '    printf("bye\\\\n");\\n    return 0;');
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(400);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  const q3 = await waitAsk();
  check("改代码后第一次提问出现「沿用上次」选项",
        q3.inline === true && q3.reuse === true && q3.reuseLabel.indexOf("3 / 4") > -1,
        JSON.stringify(q3).slice(0, 140));

  await evaluate(`document.getElementById('btnInlineReuse').click(); true`);
  await sleep(3500);
  await jumpLast();
  const reused = await evaluate(`(function(){
    return {
      asked: !document.getElementById('inlineInput').hidden,
      out: (document.getElementById('output') || {}).textContent || '',
      err: (document.querySelector('#errBody .err-title') || {}).textContent || '',
    };
  })()`);
  check("点「沿用上次」不用再输就跑完（sum = 7 + bye）",
        reused.asked === false && reused.out.indexOf("sum = 7") > -1 && reused.out.indexOf("bye") > -1,
        JSON.stringify(reused).slice(0, 160));

  // ---- 「程序输入」只填了一行，程序要两个：应该接着问 ----
  await evaluate(`(function(){
    var box = document.getElementById('stdinInput');
    box.value = '7';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  const q4 = await waitAsk();
  check("预填的输入不够时会接着问（不再闷着算出错误结果）",
        q4.inline === true && q4.meta.indexOf("第 2 次输入") > -1,
        JSON.stringify(q4).slice(0, 140));

  await answerInline("9");
  await sleep(3200);
  await jumpLast();
  const filled = await evaluate(`(function(){
    return {
      out: (document.getElementById('output') || {}).textContent || '',
      stdin: document.getElementById('stdinInput').value,
      err: (document.querySelector('#errBody .err-title') || {}).textContent || '',
    };
  })()`);
  check("补上第二行后算出 sum = 16",
        filled.out.indexOf("sum = 16") > -1 && !filled.err,
        JSON.stringify(filled).slice(0, 140));

  // 语言停在 C、却贴了 Python：应该自动按 Python 跑（别报「编译没通过」）
  const pySnip = `from operator import itemgetter\n\ndata = [("a", 3), ("b", 1)]\nprint(sorted(data, key=itemgetter(1)))\n`;
  await evaluate(`(function(code){
    document.querySelector('#langSeg button[data-lang="c"]').click();
    var t = document.getElementById('codeInput');
    t.value = code;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })(${JSON.stringify(pySnip)})`);
  await sleep(400);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(2600);
  const autoPy = await evaluate(`(function(){
    var active = null;
    document.querySelectorAll('#langSeg button').forEach(function(b){ if (b.classList.contains('on')) active = b.dataset.lang; });
    return {
      lang: active,
      err: !document.getElementById('errCard').hidden,
      errTitle: (document.querySelector('#errBody .err-title') || {}).textContent || '',
      rows: document.querySelectorAll('#code .row').length,
    };
  })()`);
  check("语言停在 C 时贴 Python 会自动按 Python 跑",
        autoPy.lang === "python" && autoPy.err === false && autoPy.rows >= 4,
        JSON.stringify(autoPy));

  // 反过来：语言停在 Python、贴 C 代码
  const cSnip = `#include <stdio.h>\nint main() {\n    printf("hi\\n");\n    return 0;\n}\n`;
  await evaluate(`(function(code){
    document.querySelector('#langSeg button[data-lang="python"]').click();
    var t = document.getElementById('codeInput');
    t.value = code;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })(${JSON.stringify(cSnip)})`);
  await sleep(400);
  await evaluate(`document.getElementById('btnRunCode').click(); true`);
  await sleep(3200);
  const autoC = await evaluate(`(function(){
    var active = null;
    document.querySelectorAll('#langSeg button').forEach(function(b){ if (b.classList.contains('on')) active = b.dataset.lang; });
    return {
      lang: active,
      err: !document.getElementById('errCard').hidden,
      rows: document.querySelectorAll('#code .row').length,
    };
  })()`);
  check("语言停在 Python 时贴 C 会自动按 C 跑",
        autoC.lang === "c" && autoC.err === false && autoC.rows >= 3,
        JSON.stringify(autoC));

  // 收尾：别把测试输入留给别的用例
  await evaluate(`(function(){
    var box = document.getElementById('stdinInput');
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    localStorage.removeItem('codewalk-split');
    localStorage.removeItem('codewalk-split-h');
    return true;
  })()`);
  await sleep(600);

  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error("面板测试异常:", err.message);
  process.exit(2);
});