// 验证「逐步解说」：开关、拉取、换步刷新、缓存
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

const CODE = [
  "xs = [5, 2, 9]",
  "for i in range(len(xs)):",
  "    if xs[i] > 4:",
  '        print("big", xs[i])',
].join("\n");

const PLACEHOLDER = ["让本地模型想想", "还没生成", "（这一步没有解说）"];

function isNote(text) {
  if (!text || text.length < 4) return false;
  return !PLACEHOLDER.some((p) => text.indexOf(p) !== -1);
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
  const readNote = () => run(`(function(){
    return {
      text: document.getElementById('nbText').textContent,
      pending: document.getElementById('narrateBar').classList.contains('pending'),
      hidden: document.getElementById('narrateBar').hidden,
    };
  })()`);

  await client.send("Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await client.send("Page.navigate", { url: `${APP}/?theme=light` });
  await sleep(3000);
  await run(`localStorage.setItem('codewalk-narrate','0'); true`);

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

  const before = await readNote();
  check("默认不显示解说条", before.hidden === true, JSON.stringify(before).slice(0, 60));

  await run(`document.getElementById('btnNarrate').click(); true`);
  await sleep(1200);
  const shown = await readNote();
  check("开了之后解说条出现", shown.hidden === false, JSON.stringify(shown).slice(0, 60));

  let note = "";
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const got = await readNote();
    if (!got.pending && isNote(got.text)) { note = got.text; break; }
  }
  check("模型写出了这一步的解说", note.length > 0, note.slice(0, 60));

  await run(`document.getElementById('btnNext').click(); true`);
  let second = "";
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const got = await readNote();
    if (!got.pending && isNote(got.text) && got.text !== note) { second = got.text; break; }
  }
  check("换到下一步会生成新的解说", second.length > 0, second.slice(0, 60));

  await run(`document.getElementById('btnPrev').click(); true`);
  await sleep(400);
  const cached = await readNote();
  check("走回上一步直接用缓存",
        cached.pending === false && cached.text === note,
        JSON.stringify(cached).slice(0, 80));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });