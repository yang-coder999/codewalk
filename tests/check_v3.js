// 覆盖十项：热力图、pin、时间轴、搜索、断点、调用树、指针图、猜输出、对比、导出
const APP = `http://127.0.0.1:${process.argv[2] || "8810"}`;
const CDP = `http://127.0.0.1:${process.argv[3] || "9333"}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
    }
  });
  return {
    send(method, params = {}) {
      const msgId = ++id;
      return new Promise((res, rej) => {
        pending.set(msgId, { res, rej });
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    },
    close: () => ws.close(),
  };
}

const checks = [];
function check(name, ok, detail) {
  checks.push(ok);
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
}

const PY = [
  "def fact(n):",
  "    if n <= 1:",
  "        return 1",
  "    return n * fact(n - 1)",
  "",
  "xs = [3, 1, 2]",
  "for i in range(len(xs)):",
  "    print(i, xs[i])",
  "print(fact(3))",
].join("\n");

(async () => {
  const list = await (await fetch(`${CDP}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const client = await connect(page.webSocketDebuggerUrl);
  const run = async (expr) => {
    const r = await client.send("Runtime.evaluate", {
      expression: expr, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) return { __err: r.exceptionDetails.text };
    return r.result.value;
  };

  await client.send("Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.send("Page.navigate", { url: `${APP}/?theme=light` });
  await sleep(1500);
  // 钉住的变量是记在本地的：先清掉，免得前面用例留下的钉子和这里打架
  await run(`(function(){ localStorage.removeItem('codewalk-pins'); return true; })()`);
  await client.send("Page.reload");
  await sleep(3000);

  // 猜输出 → 运行
  // 注意：草稿是异步恢复的，可能把刚写进去的代码盖掉，写完要确认一遍
  for (let attempt = 0; attempt < 4; attempt++) {
    await run(`(function(){
      var t = document.getElementById('codeInput');
      var pyBtn = document.querySelector('#langSeg button[data-lang="python"]');
      if (pyBtn) pyBtn.click();
      t.value = ${JSON.stringify(PY)};
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(500);
    const same = await run(`document.getElementById('codeInput').value === ${JSON.stringify(PY)}`);
    if (same) break;
  }
  await run(`document.getElementById('btnGuess').click(); true`);
  await sleep(400);
  const guessOpen = await run(`document.getElementById('guessModal').classList.contains('on')`);
  check("能打开猜输出", guessOpen === true, "");

  await run(`(function(){
    document.getElementById('guessText').value = '0 3\\n1 1\\n2 2\\n6';
    document.getElementById('btnGuessRun').click();
    return true;
  })()`);
  await sleep(4000);

  const guessed = await run(`(function(){
    var box = document.getElementById('guessResult');
    return { shown: !box.hidden, text: box.textContent, cls: box.className };
  })()`);
  check("猜完会给出对错判断", guessed.shown && guessed.text.length > 0,
        JSON.stringify(guessed).slice(0, 90));

  // 热力图
  const heat = await run(`(function(){
    return {
      rows: document.querySelectorAll('#code .row[data-heat]').length,
      maxHeat: document.querySelectorAll('#code .row[data-heat="4"]').length,
    };
  })()`);
  check("行号上有执行热度", heat.rows >= 3, JSON.stringify(heat));

  // 调用树
  await run(`document.getElementById('btnLast').click(); true`);
  await sleep(300);
  await run(`document.querySelector('.tab[data-tab="stack"]').click(); true`);
  await sleep(300);
  const tree = await run(`(function(){
    return {
      nodes: document.querySelectorAll('#stack .calltree .ct-node').length,
      names: Array.prototype.map.call(document.querySelectorAll('#stack .ct-name'),
        function(n){ return n.textContent; }),
    };
  })()`);
  check("递归调用画成树", tree.nodes >= 3 && tree.names.filter((n) => n === "fact").length >= 2,
        JSON.stringify(tree));

  // 变量 pin
  await run(`document.querySelector('.tab[data-tab="vars"]').click(); true`);
  await run(`document.getElementById('btnLast').click(); true`);
  await sleep(400);
  // 最后一步可能已经回到 <module>，那一刻没有变量：一步步往前退，直到有变量可钉
  for (let i = 0; i < 14; i++) {
    const pinnedNow = await run(`(function(){
      var pin = document.querySelector('#vars .pin');
      if (pin) { pin.click(); return true; }
      return false;
    })()`);
    if (pinnedNow) break;
    await run(`(function(){
      var prev = document.getElementById('btnPrev');
      if (prev && !prev.disabled) prev.click();
      return true;
    })()`);
    await sleep(180);
  }
  await sleep(400);
  const pinned = await run(`(function(){
    return {
      box: document.querySelectorAll('#vars .pinned-box').length,
      rows: document.querySelectorAll('#vars .pinned-box .pinned-row').length,
      vars: document.querySelectorAll('#vars .var').length,
      readout: (document.getElementById('readout') || {}).textContent || '',
      text: (document.getElementById('vars').textContent || '').replace(/\\s+/g, ' ').slice(0, 90),
    };
  })()`);
  check("变量能钉住监视", pinned.box === 1 && pinned.rows >= 1, JSON.stringify(pinned));

  // 时间轴
  await run(`(function(){
    var name = document.querySelector('#vars .var .name');
    if (name) name.click();
    return true;
  })()`);
  await sleep(400);
  const timeline = await run(`(function(){
    return {
      box: document.querySelectorAll('#vars .timeline').length,
      spark: document.querySelectorAll('#vars .spark').length,
      rows: document.querySelectorAll('#vars .tl-row').length,
    };
  })()`);
  check("点变量能看变化曲线", timeline.box === 1 && (timeline.spark > 0 || timeline.rows > 0),
        JSON.stringify(timeline));

  // 搜索跳转
  await run(`(function(){
    document.getElementById('btnFind').click();
    document.getElementById('findInput').value = 'i 2';
    document.getElementById('btnFindGo').click();
    return true;
  })()`);
  await sleep(500);
  const found = await run(`(function(){
    return {
      readout: document.getElementById('readout').textContent,
      barShown: !document.getElementById('findBar').hidden,
    };
  })()`);
  check("搜索能跳到 i 变成 2 的那一步",
        found.readout.indexOf("第 8 行") !== -1 || found.readout.indexOf("第 7 行") !== -1,
        JSON.stringify(found));

  // 两次运行对比：改一处再跑
  await run(`(function(){
    var t = document.getElementById('btnEdit');
    if (!t.hidden) t.click();
    var code = document.getElementById('wsCode');
    code.value = ${JSON.stringify(PY.replace("print(fact(3))", "print(fact(4))"))};
    document.getElementById('btnWsRun').click();
    return true;
  })()`);
  await sleep(4000);
  const diff = await run(`(function(){
    var box = document.getElementById('runDiff');
    return { shown: !box.hidden, text: box.textContent };
  })()`);
  check("两次运行能做对比", diff.shown && diff.text.indexOf("对比上次") !== -1,
        JSON.stringify(diff).slice(0, 100));

  // 断点
  await run(`(function(){
    var ln = document.querySelector('#code .row[data-line="8"] .ln');
    ln.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }));
    return true;
  })()`);
  await sleep(300);
  const bp = await run(`(function(){
    return { dots: document.querySelectorAll('#code .row.bp').length };
  })()`);
  check("Alt+点行号能设断点", bp.dots === 1, JSON.stringify(bp));

  // 断点要真的让播放停下来
  await run(`(function(){
    document.getElementById('btnFirst').click();
    document.getElementById('btnPlay').click();
    return true;
  })()`);
  await sleep(3000);
  const stopped = await run(`(function(){
    var cur = document.querySelector('#code .row.cur');
    return {
      line: cur ? cur.dataset.line : null,
      readout: document.getElementById('readout').textContent,
      playing: document.getElementById('playIcon').innerHTML.indexOf('h14') > -1,
    };
  })()`);
  check("播放会在断点处停下", stopped.playing === false && stopped.line === "8",
        JSON.stringify(stopped));

  // 导出 HTML 能独立打开
  const exported = await run(`(function(){
    try {
      var html = typeof window.__cwExport === 'function' ? window.__cwExport() : '';
      return { ok: html.length > 1000, html: html.slice(0, 60) };
    } catch (e) { return { ok: false, err: e.message }; }
  })()`);
  check("导出函数能生成 HTML（内部检查）", exported.ok === true, JSON.stringify(exported).slice(0, 80));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });