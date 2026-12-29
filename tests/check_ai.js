// 验证界面上的 AI 链路：检测本地模型 → 优化检查 → 让 AI 深入分析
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
const check = (name, ok, detail) => {
  checks.push(ok);
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
};

const CODE = ["xs = [3, 1, 2]", "for i in range(len(xs)):", "    print(xs[i])"].join("\n");

(async () => {
  const list = await (await fetch(`${CDP}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const client = await connect(page.webSocketDebuggerUrl);
  const run = async (expr, awaitPromise = true) => {
    const r = await client.send("Runtime.evaluate", {
      expression: expr, returnByValue: true, awaitPromise,
    });
    if (r.exceptionDetails) return { __err: r.exceptionDetails.text };
    return r.result.value;
  };

  await client.send("Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.send("Page.navigate", { url: `${APP}/?theme=light` });
  await sleep(3000);

  await run(`(function(){
    var pyBtn = document.querySelector('#langSeg button[data-lang="python"]');
    if (pyBtn) pyBtn.click();
    var t = document.getElementById('codeInput');
    t.value = ${JSON.stringify(CODE)};
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3000);

  // 优化检查
  await run(`document.getElementById('btnCheckCode').click(); true`);
  await sleep(2500);
  const opt = await run(`(function(){
    var tab = document.querySelector('.tab[data-tab="optimize"]');
    tab.click();
    return {
      findings: document.querySelectorAll('#optList .opt-item').length,
      headline: (document.getElementById('optSummary') || {}).textContent || '',
    };
  })()`);
  check("优化检查能扫出问题", opt.findings >= 1, JSON.stringify(opt).slice(0, 80));

  // 让 AI 深入分析
  await run(`document.getElementById('btnOptAi').click(); true`);
  await sleep(12000);
  const ai = await run(`(function(){
    var box = document.getElementById('optAiResult');
    return { text: (box.textContent || '').trim().slice(0, 120), len: (box.textContent || '').length };
  })()`);
  check("本地模型给出了评审意见", ai.len > 40, JSON.stringify(ai).slice(0, 140));

  // 设置面板能认出本地模型
  await run(`document.getElementById('btnSettings').click(); true`);
  await sleep(800);
  await run(`(function(){
    var b = document.getElementById('btnOllama');
    if (b) b.click();
    return true;
  })()`);
  await sleep(2500);
  const local = await run(`(function(){
    return {
      msg: (document.getElementById('modalMsg') || {}).textContent || '',
      model: (document.getElementById('inModel') || {}).value || '',
      base: (document.getElementById('inBase') || {}).value || '',
    };
  })()`);
  check("设置里认出了本地模型", /xiaojingyu|qwen|llama|deepseek/i.test(local.msg + local.model),
        JSON.stringify(local).slice(0, 160));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });