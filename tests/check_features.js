// 覆盖：出错停步、别名箭头、树、示例、分享链接、Ctrl+/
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

  const runCode = async (code) => {
    await run(`(function(){
      var t = document.getElementById('codeInput');
      t.value = ${JSON.stringify(code)};
      t.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('btnRunCode').click();
      return true;
    })()`);
    await sleep(3200);
  };

  // 1. 出错时停在出错的那一步
  await runCode("x = 1\ny = 0\nz = x / y\nprint(z)\n");
  const err = await run(`(function(){
    var cur = document.querySelector('#code .row.cur');
    var btn = document.getElementById('btnJumpError');
    return {
      curLine: cur ? cur.dataset.line : null,
      hasJump: !!btn,
      readout: document.getElementById('readout').textContent,
      errShown: !document.getElementById('errCard').hidden,
    };
  })()`);
  check("出错后直接停在出错那一行",
        err.errShown && err.curLine === "3" && err.readout.indexOf("第 3 行") !== -1,
        JSON.stringify(err));
  check("错误卡提供「跳到出错那一行」", err.hasJump === true, "");

  // 2. 两个名字指向同一个列表 → 别名标记
  await runCode("a = [1, 2]\nb = a\nc = a[:]\nb.append(3)\nprint(a, c)\n");
  await run(`document.getElementById('btnLast').click(); true`);
  await sleep(500);
  const alias = await run(`(function(){
    var chips = Array.prototype.map.call(document.querySelectorAll('#vars .alias'),
      function(el){ return el.textContent.trim(); });
    return { chips: chips };
  })()`);
  check("同一个列表的两个名字互相标出",
        alias.chips.length >= 2 && alias.chips.some((c) => c.indexOf("b") !== -1),
        JSON.stringify(alias));

  // 3. 树形结构画出来
  const treeCode = [
    "class Node:",
    "    def __init__(self, val, left=None, right=None):",
    "        self.val = val",
    "        self.left = left",
    "        self.right = right",
    "",
    "root = Node(1, Node(2, Node(4)), Node(3))",
    "print('ok')",
  ].join("\\n");
  await runCode(treeCode.replace(/\\n/g, "\n"));
  await run(`document.getElementById('btnLast').click(); true`);
  await sleep(500);
  const tree = await run(`(function(){
    return {
      nodes: document.querySelectorAll('#vars .viz-tree .tree-node').length,
      text: (document.querySelector('#vars .viz-tree') || {}).textContent || '',
    };
  })()`);
  check("二叉树按形状画出来",
        tree.nodes >= 4 && tree.text.indexOf("1") !== -1,
        JSON.stringify(tree).slice(0, 120));

  // 4. 新示例出现在下拉里
  const templates = await run(`(function(){
    var opts = Array.prototype.map.call(document.querySelectorAll('#templateSel option'),
      function(o){ return o.value; });
    return opts;
  })()`);
  check("示例补全了（FizzBuzz/二分/树/别名）",
        ["fizzbuzz", "binary", "tree", "alias", "dictcount", "errors"].every(
          (key) => templates.indexOf(key) !== -1),
        JSON.stringify(templates));

  // 5. Ctrl+/ 注释
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'a = 1';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    t.focus();
    t.setSelectionRange(0, 0);
    return true;
  })()`);
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true }));
    return true;
  })()`);
  await sleep(400);
  const commented = await run(`document.getElementById('codeInput').value`);
  check("Ctrl+/ 能给行加注释", commented.trim().indexOf("#") === 0, JSON.stringify(commented));

  // 6. 分享链接打开即还原
  const payload = Buffer.from("print('来自分享')", "utf8").toString("base64");
  await client.send("Page.navigate", {
    url: `${APP}/?code=${encodeURIComponent(payload)}&lang=py`,
  });
  await sleep(3000);
  const shared = await run(`document.getElementById('codeInput').value`);
  check("分享链接能还原代码", shared.indexOf("来自分享") !== -1, JSON.stringify(shared));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });