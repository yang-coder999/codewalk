// 验证：循环标记 + 点行号轮换到下一次执行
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

const CODE = [
  "xs = [5, 2, 9]",
  "for i in range(len(xs)):",
  "    print(i, xs[i])",
  "print('done')",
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
  await sleep(3000);

  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = ${JSON.stringify(CODE)};
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3200);

  const checks = [];
  const check = (name, ok, detail) => {
    checks.push(ok);
    console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
  };

  // 1. 走到第 3 步（循环体内）时，for 那行应显示 ↻ 1
  await run(`document.getElementById('btnNext').click();
    document.getElementById('btnNext').click(); true`);
  await sleep(400);
  const badge1 = await run(`(function(){
    var b = document.querySelector('#code .loop-badge');
    var head = document.querySelector('#code .row.loop-live');
    return { text: b ? b.textContent : null, headLine: head ? head.dataset.line : null };
  })()`);
  check("循环体里能看到「第几次循环」", badge1.text === "↻ 1" && badge1.headLine === "2",
        JSON.stringify(badge1));

  // 2. 再走一圈，计数应该变成 2
  await run(`(function(){
    for (var i = 0; i < 2; i++) document.getElementById('btnNext').click();
    return true;
  })()`);
  await sleep(400);
  const badge2 = await run(`(function(){
    var b = document.querySelector('#code .loop-badge');
    var cur = document.querySelector('#code .row.cur');
    return { text: b ? b.textContent : null, curLine: cur ? cur.dataset.line : null };
  })()`);
  check("第二轮循环时计数变 2", badge2.text === "↻ 2", JSON.stringify(badge2));

  // 3. 点行号能轮换到该行的下一次执行（而不是永远回到第一次）
  const cycle = await run(`(function(){
    var ln = document.querySelector('#code .row[data-line="3"] .ln');
    var before = document.getElementById('readout').textContent;
    ln.click();
    var afterFirst = document.getElementById('readout').textContent;
    ln.click();
    var afterSecond = document.getElementById('readout').textContent;
    return { before: before, first: afterFirst, second: afterSecond };
  })()`);
  check("点行号会在多次执行之间轮换",
        cycle.first !== cycle.second &&
        cycle.first.indexOf("第 3 行") !== -1 && cycle.second.indexOf("第 3 行") !== -1,
        JSON.stringify(cycle));

  const shot = await client.send("Page.captureScreenshot", {});
  const fs = await import("node:fs");
  fs.writeFileSync("shots/27-loop.png", Buffer.from(shot.data, "base64"));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(2); });