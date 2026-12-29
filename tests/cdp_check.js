// 用 CDP 真机驱动页面，验证编辑器输入、高亮同步、快捷键行为。
// 用法：node tests/cdp_check.js [应用端口] [调试端口]
const APP_PORT = process.argv[2] || "8810";
const CDP_PORT = process.argv[3] || "9333";
const BASE = `http://127.0.0.1:${APP_PORT}`;
const CDP = `http://127.0.0.1:${CDP_PORT}`;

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
    ws.addEventListener("error", (e) => reject(new Error("ws error")));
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // 找一个可用的调试目标
  const version = await getJSON(`${CDP}/json/version`).catch(() => null);
  if (!version) {
    console.error("拿不到 CDP 端点");
    process.exit(2);
  }

  const tabs = await getJSON(`${CDP}/json/list`);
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

  await client.send("Page.enable");
  await client.send("Page.navigate", { url: `${BASE}/?theme=light` });
  await sleep(2500);

  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? "  — " + detail : ""}`);
  };

  // 1. 初始高亮
  // 草稿可能被别的用例改过（比如模块速查里的「试一下」），先载入一个示例再断言，
  // 免得测试之间互相污染
  await evaluate(`(function(){
    var sel = document.getElementById('templateSel');
    sel.value = 'bubble';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(500);

  let hasTokens = 0;
  for (let i = 0; i < 12 && hasTokens === 0; i++) {
    hasTokens = await evaluate(`document.querySelectorAll('#editorHl .tok-kw').length`);
    if (!hasTokens) await sleep(250);
  }
  check("编辑器初始有高亮关键字", hasTokens > 0, `tok-kw=${hasTokens}`);

  // 2. 输入后高亮同步更新
  await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    t.focus();
    t.value = '';
    t.setSelectionRange(0,0);
    return true;
  })()`);
  await client.send("Input.insertText", { text: "def hello(name):\n    return 'hi ' + name\n" });
  await sleep(300);

  const state = await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    var hl = document.getElementById('editorHl');
    return {
      value: t.value,
      hlText: hl.textContent,
      kw: hl.querySelectorAll('.tok-kw').length,
      str: hl.querySelectorAll('.tok-str').length,
      gutter: document.getElementById('gutter').textContent.trim(),
    };
  })()`);

  check("输入后 textarea 有内容", state.value.includes("def hello"), JSON.stringify(state.value.slice(0, 30)));
  check("高亮层跟随输入", state.hlText.includes("def hello"), `kw=${state.kw} str=${state.str}`);
  check("高亮关键字/字符串都被识别", state.kw >= 1 && state.str >= 1, `kw=${state.kw} str=${state.str}`);
  check("行号与内容同步", state.gutter.split("\n").length >= 2, `gutter=${JSON.stringify(state.gutter)}`);

  // 3. Tab 缩进进入撤销栈（值会变、行号更新）
  const before = await evaluate(`document.getElementById('codeInput').value`);
  await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await sleep(250);
  const afterTab = await evaluate(`document.getElementById('codeInput').value`);
  check("Tab 插入缩进", afterTab !== before && afterTab.includes("    "), JSON.stringify(afterTab.slice(0, 20)));

  // 4. 运行代码后进入回放，代码区带语法高亮
  await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    t.value = "xs = [3, 1, 2]\\nfor x in xs:\\n    print(x)\\n";
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await evaluate(`document.getElementById('btnRunCode').click()`);
  await sleep(3000);

  const replay = await evaluate(`(function(){
    return {
      rows: document.querySelectorAll('#code .row').length,
      kw: document.querySelectorAll('#code .tok-kw').length,
      fn: document.querySelectorAll('#code .tok-fn').length,
      cur: document.querySelectorAll('#code .row.cur').length,
      readout: document.getElementById('readout').textContent,
    };
  })()`);
  check("回放页渲染代码行", replay.rows >= 3, `rows=${replay.rows}`);
  check("回放页代码高亮生效", replay.kw >= 1 && replay.fn >= 1, `kw=${replay.kw} fn=${replay.fn}`);
  check("回放页有当前行", replay.cur === 1, `cur=${replay.cur}`);

  // 5. 焦点在按钮上按空格，不应同时播放
  await evaluate(`document.getElementById('btnNext').focus()`);
  const beforeSpace = await evaluate(`document.getElementById('readout').textContent`);
  await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " });
  await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
  await sleep(1200);
  const afterSpace = await evaluate(`(function(){
    return {
      readout: document.getElementById('readout').textContent,
      playing: document.getElementById('playIcon').innerHTML.indexOf('h14') > -1,
    };
  })()`);
  check("空格在按钮上不误触发播放", afterSpace.playing === false,
        `playing=${afterSpace.playing} before=${JSON.stringify(beforeSpace)} after=${JSON.stringify(afterSpace.readout)}`);

  // 7. 抛硬币：显示假装 50:50，实际按 45/45/10 + 连击加权
  await evaluate(`(function(){
    localStorage.removeItem('codewalk-coin');
    var pop = document.getElementById('coinPop');
    if (pop.hidden) document.getElementById('btnCoin').click();
    document.getElementById('btnCoinReset').click();
    return true;
  })()`);
  await sleep(200);

  const coinStart = await evaluate(`(function(){
    return {
      py: document.getElementById('oddsPy').textContent,
      c: document.getElementById('oddsC').textContent,
      edgeHidden: document.getElementById('edgeLine').hidden,
    };
  })()`);
  check("显示假装是 50:50（并隐藏立了那一行）",
        coinStart.py === "50%" && coinStart.c === "50%" && coinStart.edgeHidden === true,
        JSON.stringify(coinStart));

  // 连中 3 次 Python（真实概率里 Python 41%→37%→33%）
  await evaluate(`window.__origRandom = Math.random; Math.random = () => 0.1; true`);
  for (let i = 0; i < 3; i++) {
    await evaluate(`document.getElementById('btnFlip').click()`);
    await sleep(650);
  }
  const afterThree = await evaluate(`(function(){
    return {
      py: document.getElementById('oddsPy').textContent,
      c: document.getElementById('oddsC').textContent,
      note: document.getElementById('coinNote').textContent,
      edgeHidden: document.getElementById('edgeLine').hidden,
      streak: JSON.parse(localStorage.getItem('codewalk-coin') || '{}'),
    };
  })()`);
  check("连中三次后显示 37 : 63（「立了」那 10% 仍然隐藏）",
        afterThree.py === "37%" && afterThree.c === "63%" &&
        afterThree.edgeHidden === true && afterThree.note.indexOf("连中 3 次") > -1 &&
        afterThree.streak.streak === 3 && afterThree.streak.streakSide === "python",
        JSON.stringify(afterThree));

  // random=0.4（40）：真实 Python 只剩 33%，所以这轮应该判给 C —— 证明加权真的生效
  await evaluate(`Math.random = () => 0.4; true`);
  await evaluate(`document.getElementById('btnFlip').click()`);
  await sleep(700);
  const afterBiased = await evaluate(`(function(){
    return {
      result: document.getElementById('coinResult').textContent,
      state: JSON.parse(localStorage.getItem('codewalk-coin') || '{}'),
      py: document.getElementById('oddsPy').textContent,
    };
  })()`);
  check("隐藏加权生效（40 判给被加权的 C）",
        afterBiased.result.includes("C") && afterBiased.state.streakSide === null &&
        afterBiased.py === "50%",
        JSON.stringify(afterBiased));

  // 「立了」：random=0.99 → 落在最后 10%
  await evaluate(`Math.random = () => 0.99; true`);
  await evaluate(`document.getElementById('btnFlip').click()`);
  await sleep(700);
  const afterEdge = await evaluate(`(function(){
    return {
      result: document.getElementById('coinResult').textContent,
      face: document.getElementById('coinText').textContent,
      py: document.getElementById('oddsPy').textContent,
      c: document.getElementById('oddsC').textContent,
    };
  })()`);
  check("硬币「立了」可发生，且显示仍装作 50:50",
        afterEdge.face === "立了" && afterEdge.result.includes("硬币「立了」") &&
        afterEdge.py === "50%" && afterEdge.c === "50%",
        JSON.stringify(afterEdge));

  // 抛中语言后：编辑器语言切过去，示例下拉只剩该语言
  await evaluate(`(function(){
    document.querySelector('#langSeg button[data-lang="c"]').click();
    return true;
  })()`);
  await evaluate(`Math.random = () => 0.1; true`);
  await evaluate(`document.getElementById('btnFlip').click()`);
  await sleep(800);
  const afterPick = await evaluate(`(function(){
    var active = null;
    document.querySelectorAll('#langSeg button').forEach(function(b){
      if (b.classList.contains('on')) active = b.dataset.lang;
    });
    var opts = Array.prototype.map.call(
      document.querySelectorAll('#templateSel option'),
      function(o){ return o.value; }
    ).filter(function(v){ return v; });
    return { lang: active, options: opts };
  })()`);
  check("抛中语言后编辑器与示例一起切换",
        afterPick.lang === "python" && afterPick.options.length > 0 &&
        afterPick.options.indexOf("sum") === -1,
        JSON.stringify(afterPick));

  // 抽奖动画：转的时候按钮禁用、写着「抽奖中」，落定后有碎屑和结果条
  await evaluate(`(function(){
    localStorage.removeItem('codewalk-coin');
    document.getElementById('btnCoinReset').click();
    return true;
  })()`);
  await sleep(250);
  await evaluate(`Math.random = () => 0.1; true`);
  await evaluate(`document.getElementById('btnFlip').click(); true`);
  await sleep(150);
  const spinning = await evaluate(`(function(){
    return {
      spinning: document.getElementById('coinFace').classList.contains('flipping'),
      note: document.getElementById('coinNote').textContent,
      disabled: document.getElementById('btnFlip').disabled,
    };
  })()`);
  check("抛的时候在转、按钮禁用、备注写着抽奖中",
        spinning.spinning && spinning.disabled && spinning.note.indexOf("抽奖") > -1,
        JSON.stringify(spinning));

  await sleep(700);
  const landed = await evaluate(`(function(){
    return {
      landed: document.getElementById('coinFace').classList.contains('landed'),
      sparks: document.querySelectorAll('#coinSpark i').length,
      disabled: document.getElementById('btnFlip').disabled,
      show: document.getElementById('coinResult').classList.contains('show'),
      resultShown: !document.getElementById('coinResult').hidden,
    };
  })()`);
  check("落定时有碎屑、结果条带出现动画、按钮恢复",
        landed.landed && landed.sparks > 0 && landed.disabled === false &&
        landed.show && landed.resultShown,
        JSON.stringify(landed));

  await evaluate(`window.__origRandom && (Math.random = window.__origRandom); true`);
  const saved = await evaluate(`JSON.parse(localStorage.getItem('codewalk-coin') || '{}')`);
  check("抛硬币状态写入 localStorage",
        saved.last === "python" || saved.last === "c" || saved.last === "edge",
        JSON.stringify(saved));

  // 8. 优化分析：点按钮才跑
  await evaluate(`document.querySelector('.tab[data-tab="optimize"]').click()`);
  const beforeAnalyze = await evaluate(`document.getElementById('optSummary').hidden`);
  await evaluate(`document.getElementById('btnAnalyze').click()`);
  await sleep(1500);
  const afterAnalyze = await evaluate(`(function(){
    return {
      summaryShown: !document.getElementById('optSummary').hidden,
      aiBoxShown: !document.getElementById('optAiBox').hidden,
      chips: document.getElementById('optSummary').textContent,
    };
  })()`);
  check("优化分析需点击：点前无结果、点后有结论",
        beforeAnalyze === true && afterAnalyze.summaryShown === true,
        `before hidden=${beforeAnalyze}, after=${JSON.stringify(afterAnalyze.chips).slice(0, 40)}`);
  check("优化页出现 AI 入口", afterAnalyze.aiBoxShown === true, "");

  // 9. 程序输入：在可视化界面里原地改代码 + 填输入
  await evaluate(`(function(){
    if (document.getElementById('workspace').hidden) return true;
    if (document.getElementById('btnEdit').hidden) return true;
    document.getElementById('btnEdit').click();
    return true;
  })()`);
  await sleep(400);
  const wsEditOpen = await evaluate(`(function(){
    return {
      open: !document.getElementById('wsEdit').hidden,
      codeShown: document.getElementById('codeScroll').hidden,
      hasCode: document.getElementById('wsCode').value.length > 0,
    };
  })()`);
  check("在可视化界面里能原地编辑",
        wsEditOpen.open && wsEditOpen.codeShown && wsEditOpen.hasCode,
        JSON.stringify(wsEditOpen));

  await evaluate(`(function(){
    var code = document.getElementById('wsCode');
    code.value = 'greeting = "hi"\\nname = input("名字？")\\nprint("你好", name)\\n';
    document.getElementById('wsStdinToggle').click();
    var stdin = document.getElementById('wsStdin');
    stdin.value = '小明';
    document.getElementById('btnWsRun').click();
    return true;
  })()`);
  await sleep(3000);
  // 回放从第 1 步开始，先跳到末尾才能看到完整输出
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(300);
  const stdinRun = await evaluate(`(function(){
    return {
      output: document.getElementById('output').textContent,
      error: !document.getElementById('errCard').hidden,
    };
  })()`);
  check("原地改完代码并填输入后能跑通",
        stdinRun.output.includes("你好 小明") && stdinRun.error === false,
        JSON.stringify(stdinRun).slice(0, 120));

  // 预填的输入不够时：不报错，就地接着问（缺哪一问问哪一问）
  await evaluate(`document.getElementById('btnEdit').click(); true`);
  await sleep(400);
  await evaluate(`(function(){
    var code = document.getElementById('wsCode');
    code.value = 'a = input("A")\\nb = input("B")\\nprint(a, b)\\n';
    var stdin = document.getElementById('wsStdin');
    stdin.value = '小明';
    stdin.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnWsRun').click();
    return true;
  })()`);

  let partialAsk = null;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    partialAsk = await evaluate(`(function(){
      return {
        inline: !document.getElementById('inlineInput').hidden,
        meta: document.getElementById('inlineMeta').textContent,
        errShown: !document.getElementById('errCard').hidden,
      };
    })()`);
    if (partialAsk.inline || partialAsk.errShown) break;
  }
  check("预填不够时不报错，改成就地接着问",
        partialAsk && partialAsk.inline === true && partialAsk.errShown === false,
        JSON.stringify(partialAsk));

  // 把剩下的问答完（最多两轮）
  const rest = ["小明", "小刚"];
  for (let i = 0; i < 3; i++) {
    const stillAsking = await evaluate(`!document.getElementById('inlineInput').hidden`);
    if (!stillAsking) break;
    await evaluate(`(function(v){
      document.getElementById('inlineAnswer').value = v;
      document.getElementById('btnInlineOk').click();
      return true;
    })(${JSON.stringify(rest[Math.min(i, 1)])})`);
    await sleep(2600);
  }
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(400);
  const filledOut = await evaluate(`(function(){
    return {
      out: (document.getElementById('output') || {}).textContent || '',
      errShown: !document.getElementById('errCard').hidden,
    };
  })()`);
  check("补上缺的输入后程序跑完",
        filledOut.errShown === false && filledOut.out.indexOf("小明") > -1,
        JSON.stringify(filledOut).slice(0, 120));

  // 10. 边跑边问：跑到 input 行时弹出输入框（弹在可视化界面上）
  await evaluate(`(function(){
    if (!document.getElementById('wsEdit').hidden) document.getElementById('btnWsCancel').click();
    if (document.getElementById('btnEdit').hidden) return true;
    document.getElementById('btnEdit').click();
    return true;
  })()`);
  await sleep(400);
  await evaluate(`(function(){
    var code = document.getElementById('wsCode');
    code.value = 'greeting = "hi"\\nname = input("名字？")\\nprint("你好", name)\\n';
    var stdin = document.getElementById('wsStdin');
    stdin.value = '';
    document.getElementById('btnWsRun').click();
    return true;
  })()`);
  await sleep(2200);

  const promptShown = await evaluate(`(function(){
    var box = document.getElementById('inlineInput');
    return {
      shown: !box.hidden,
      meta: document.getElementById('inlineMeta').textContent,
      prompt: document.getElementById('inlinePrompt').textContent,
      inVarsPane: !!box.closest('#paneVars'),
      activeTab: (document.querySelector('.tab.on') || {}).dataset
        ? document.querySelector('.tab.on').dataset.tab : '',
      varsShown: document.querySelectorAll('#vars .var').length,
    };
  })()`);
  check("输入框长在变量栏里，并且带着当前变量",
        promptShown.shown && promptShown.inVarsPane && promptShown.activeTab === "vars" &&
        promptShown.prompt.indexOf("名字") !== -1 && promptShown.varsShown > 0,
        JSON.stringify(promptShown));

  // 在变量栏里回答
  await evaluate(`(function(){
    var box = document.getElementById('inlineAnswer');
    box.value = '小明';
    document.getElementById('btnInlineOk').click();
    return true;
  })()`);
  await sleep(3000);
  await evaluate(`document.getElementById('btnLast').click(); true`);
  await sleep(300);
  const afterPrompt = await evaluate(`(function(){
    return {
      inputHidden: document.getElementById('inlineInput').hidden,
      output: document.getElementById('output').textContent,
      error: !document.getElementById('errCard').hidden,
    };
  })()`);
  check("在变量栏里回答后继续跑完",
        afterPrompt.inputHidden && afterPrompt.output.includes("你好 小明") && afterPrompt.error === false,
        JSON.stringify(afterPrompt).slice(0, 130));

  // 12. 代码记忆：改完刷新页面还在
  await evaluate(`(function(){
    if (!document.getElementById('wsEdit').hidden) document.getElementById('btnWsCancel').click();
    document.getElementById('btnEdit').click();
    var code = document.getElementById('wsCode');
    code.value = 'memory_check = 12345\\nprint(memory_check)\\n';
    code.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(1500);
  await client.send("Page.reload", {});
  await sleep(3200);
  const restored = await evaluate(`(function(){
    return {
      code: document.getElementById('codeInput').value,
      lang: (document.querySelector('#langSeg button.on') || {}).dataset.lang,
    };
  })()`);
  check("刷新后代码还在（草稿记忆）",
        restored.code.includes("memory_check = 12345"),
        JSON.stringify(restored).slice(0, 110));

  // 11. 缩放：按钮放大缩小、百分比复位
  const zoomStart = await evaluate(`(function(){
    document.getElementById('btnZoomReset').click();
    var before = document.body.style.zoom;
    document.getElementById('btnZoomIn').click();
    document.getElementById('btnZoomIn').click();
    var after = {
      zoom: document.body.style.zoom,
      label: document.getElementById('btnZoomReset').textContent,
    };
    document.getElementById('btnZoomReset').click();
    return {
      before: before,
      zoomed: after.zoom,
      label: after.label,
      restored: document.body.style.zoom,
      saved: localStorage.getItem('codewalk-zoom'),
    };
  })()`);
  check("缩放按钮能放大并复位",
        zoomStart.zoomed === "1.2" && zoomStart.label === "120%" &&
        zoomStart.restored === "1" && zoomStart.saved === "1",
        JSON.stringify(zoomStart));

  // 13. 作用域：进函数后调用者的变量还在
  await evaluate(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'total = 0\\ndef add(n):\\n    part = n * 2\\n    return part\\n\\nfor i in [3, 4]:\\n    total += add(i)\\nprint(total)\\n';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    var s = document.getElementById('stdinInput');
    s.value = '';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3200);

  // 跳到函数体那一行（第 3 行）：点行号
  await evaluate(`(function(){
    var rows = document.querySelectorAll('#code .row');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.line === '3') { rows[i].querySelector('.ln').click(); return true; }
    }
    return false;
  })()`);
  await sleep(400);
  const scoped = await evaluate(`(function(){
    var heads = Array.prototype.map.call(
      document.querySelectorAll('#vars .scope-head'),
      function(h){ return h.textContent.replace(/\\s+/g, ' ').trim(); }
    );
    var names = Array.prototype.map.call(
      document.querySelectorAll('#vars .var .name'),
      function(n){ return n.textContent; }
    );
    return { heads: heads, names: names };
  })()`);
  check("函数内同时显示当前变量和调用者变量",
        scoped.heads.length >= 2 &&
        scoped.names.indexOf("n") !== -1 && scoped.names.indexOf("total") !== -1,
        JSON.stringify(scoped).slice(0, 150));

  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error("CDP 测试异常:", err.message);
  process.exit(2);
});