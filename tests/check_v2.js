// 覆盖五项新功能：多文件、内存视图、别名连线、分段图形化、编辑器增强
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

  // ---- 1. 多文件 ----
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'print("file one")';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnFiles').click();
    return true;
  })()`);
  await sleep(800);
  await run(`document.getElementById('btnFileSaveAs').click(); true`);
  await sleep(900);
  const saved = await run(`(function(){
    return {
      rows: document.querySelectorAll('#filesList .file-row').length,
      modalOpen: document.getElementById('filesModal').classList.contains('on'),
      name: (document.querySelector('#filesList .file-name') || {}).textContent || '',
    };
  })()`);
  check("能把手上的代码存进「我的代码」",
        saved.rows >= 1 && saved.modalOpen && saved.name.length > 0,
        JSON.stringify(saved));

  await run(`document.getElementById('btnFilesClose').click(); true`);
  await run(`(function(){
    document.getElementById('btnFiles').click();
    document.getElementById('btnFileNew').click();
    var input = document.getElementById('newFileName');
    input.value = 'second.py';
    document.getElementById('btnNewOk').click();
    return true;
  })()`);
  await sleep(900);
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'print("second file")';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(1400);   // 等自动保存落盘

  await run(`(function(){
    document.getElementById('btnFiles').click();
    return true;
  })()`);
  await sleep(900);
  const reopen = await run(`(function(){
    var rows = Array.prototype.map.call(document.querySelectorAll('#filesList .file-row'),
      function(row){ return row.querySelector('.file-name').textContent; });
    return { rows: rows };
  })()`);
  // 打开第一份（不是当前这份）
  await run(`(function(){
    var rows = document.querySelectorAll('#filesList .file-row');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('.file-name').textContent === 'second.py') { rows[i].click(); return true; }
    }
    return false;
  })()`);
  await sleep(900);
  const reopened = await run(`document.getElementById('codeInput').value`);
  check("能新建并切回存过的代码",
        reopen.rows.length >= 2 && reopened.indexOf("second file") !== -1,
        JSON.stringify({ files: reopen.rows, code: reopened }));

  // ---- 2. 分段面板图形化 ----
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'for i in range(3):\\n    for j in range(2):\\n        print(i, j)';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3200);
  await run(`document.querySelector('.tab[data-tab="blocks"]').click(); true`);
  await sleep(300);
  const blocks = await run(`(function(){
    var nodes = document.querySelectorAll('#blocks .blocks-tree .blk');
    var nested = document.querySelectorAll('#blocks .blk.nested');
    var guides = document.querySelectorAll('#blocks .blk-guide');
    return { total: nodes.length, nested: nested.length, guides: guides.length };
  })()`);
  check("分段面板画成缩进树",
        blocks.total >= 3 && blocks.nested >= 1,
        JSON.stringify(blocks));

  // ---- 3. 别名连线 ----
  await run(`(function(){
    var t = document.getElementById('codeInput');
    t.value = 'a = [1, 2]\\nb = a\\nb.append(3)\\nprint(a)';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(3200);
  await run(`document.getElementById('btnLast').click(); true`);
  await sleep(600);
  const lines = await run(`(function(){
    return {
      paths: document.querySelectorAll('#vars .alias-lines path').length,
      chips: document.querySelectorAll('#vars .alias').length,
    };
  })()`);
  check("同一对象的两个名字之间有连线",
        lines.paths >= 1 && lines.chips >= 2,
        JSON.stringify(lines));

  // ---- 4. 内存视图（C）----
  await run(`(function(){
    document.querySelector('#langSeg button[data-lang="c"]').click();
    var t = document.getElementById('codeInput');
    t.value = '#include <stdio.h>\\n\\nint main(void) {\\n    int x = 7;\\n    int *p = &x;\\n    printf("%d\\\\n", *p);\\n    return 0;\\n}';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btnRunCode').click();
    return true;
  })()`);
  await sleep(6000);
  await run(`document.querySelector('.tab[data-tab="memory"]').click(); true`);
  await sleep(400);
  const memory = await run(`(function(){
    var rows = document.querySelectorAll('#memory .mem-row').length;
    var addrs = document.querySelectorAll('#memory .mem-addr').length;
    var text = document.getElementById('memory').textContent;
    return { rows: rows, addrs: addrs, hasAddr: /0x/.test(text) };
  })()`);
  check("C 的内存视图显示变量与地址",
        memory.rows >= 2 && memory.hasAddr,
        JSON.stringify(memory));

  // ---- 5. 编辑器增强（在可视化界面的原地编辑器里测）----
  await run(`(function(){
    if (document.getElementById('btnEdit').hidden) return false;
    document.getElementById('btnEdit').click();
    var t = document.getElementById('wsCode');
    t.value = '';
    t.focus();
    t.setSelectionRange(0, 0);
    return true;
  })()`);
  await sleep(500);
  await client.send("Input.dispatchKeyEvent", {
    type: "keyDown", key: "(", code: "Digit9", text: "(", unmodifiedText: "(",
    windowsVirtualKeyCode: 57, nativeVirtualKeyCode: 57,
  });
  await client.send("Input.dispatchKeyEvent", {
    type: "keyUp", key: "(", code: "Digit9", windowsVirtualKeyCode: 57,
  });
  await sleep(200);
  const paired = await run(`document.getElementById('wsCode').value`);
  check("括号自动配对", paired === "()", JSON.stringify(paired));

  await run(`(function(){
    var t = document.getElementById('wsCode');
    t.value = 'int main() {';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  const indented = await run(`document.getElementById('wsCode').value`);
  check("左花括号后回车自动缩进", indented.indexOf("int main() {\n    ") === 0, JSON.stringify(indented));

  await run(`(function(){
    var t = document.getElementById('wsCode');
    t.value = 'pri';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    t.focus();
    t.setSelectionRange(3, 3);
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  const suggest = await run(`(function(){
    var box = document.querySelector('.suggest');
    return { shown: !!box && !box.hidden, first: box ? (box.querySelector('.suggest-item') || {}).textContent : '' };
  })()`);
  check("输入前缀会弹补全", suggest.shown && suggest.first.indexOf("print") === 0,
        JSON.stringify(suggest));

  const failed = checks.filter((c) => !c).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("异常:", e.message); process.exit(2); });
