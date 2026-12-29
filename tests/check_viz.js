// 验证值可视化：数字数组→柱状、二维表→网格、链表→方块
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

const PY = [
  "xs = [5, 2, 9, 1, 7]",
  "grid = [[1, 2], [3, 4]]",
  "class Node:",
  "    def __init__(self, v, n=None):",
  "        self.v = v",
  "        self.next = n",
  "head = Node(1, Node(2, Node(3)))",
  "print(sum(xs))",
].join("\n");

(async () => {
  const list = await (await fetch(`${CDP}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const client = await connect(page.webSocketDebuggerUrl);
  const evalJs = async (expr) => {
    const r = await client.send("Runtime.evaluate", {
      expression: expr, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) return { __err: r.exceptionDetails.text };
    return r.result.value;
  };

  await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.send("Page.navigate", { url: `${APP}/?theme=light` });
  await sleep(2800);

  await evalJs(`(function(){
    var t = document.getElementById('codeInput');
    t.value = ${JSON.stringify(PY)};
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3500);

  // 跳到末尾，此时 xs / grid / head 都在
  await evalJs(`document.getElementById('btnLast').click(); true`);
  await sleep(500);

  const viz = await evalJs(`(function(){
    return {
      bars: document.querySelectorAll('#vars .viz-bars .viz-bar').length,
      grid: document.querySelectorAll('#vars .viz-grid td').length,
      chain: document.querySelectorAll('#vars .viz-chain .viz-node').length,
      vars: document.querySelectorAll('#vars .var').length,
      headText: (document.querySelector('#vars .viz-chain') || {}).textContent || '',
    };
  })()`);

  const shot = await client.send("Page.captureScreenshot", {}).catch(() => null);
  if (shot) {
    const fs = await import("node:fs");
    fs.writeFileSync("shots/21-viz.png", Buffer.from(shot.data, "base64"));
  }

  console.log(JSON.stringify(viz));
  const ok = viz.bars === 5 && viz.grid === 4 && viz.chain >= 3;
  console.log(ok ? "PASS 值可视化正常" : "FAIL 可视化缺失");
  client.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });