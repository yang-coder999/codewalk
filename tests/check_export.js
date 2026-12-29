// 验证导出的单文件 HTML 能独立打开并单步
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

  await client.send("Page.navigate", { url: `${APP}/?sample=py&theme=light` });
  await sleep(4000);

  const html = await run(`window.__cwExport ? window.__cwExport() : ""`);
  if (!html || html.length < 1000) {
    console.error("导出内容为空");
    process.exit(1);
  }

  const fs = await import("node:fs");
  const path = "shots/_export_preview.html";
  fs.writeFileSync(path, html, "utf8");
  console.log("导出大小:", Math.round(html.length / 1024), "KB");

  await client.send("Page.navigate", { url: `file:///${process.cwd().replace(/\\/g, "/")}/${path}` });
  await sleep(2500);

  const state = await run(`(function(){
    return {
      title: document.getElementById('title').textContent,
      pos: document.getElementById('pos').textContent,
      rows: document.querySelectorAll('#code .row').length,
      cur: document.querySelectorAll('#code .row.cur').length,
    };
  })()`);
  console.log(JSON.stringify(state));

  await client.send("Runtime.evaluate", { expression: "go(5)" });
  await sleep(300);
  const after = await run(`document.getElementById('pos').textContent`);
  console.log("单步后:", after);

  const ok = state.rows > 3 && state.cur === 1 && after.indexOf("第 6") !== -1;
  console.log(ok ? "PASS 导出文件可独立单步" : "FAIL 导出文件有问题");
  client.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });