// 模块速查面板的 UI 检查：node tests/check_modules.js [应用端口] [调试端口]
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
  await sleep(2500);

  // 记下原始草稿：后面「试一下」会把它换成例子代码，跑完要还原，
  // 否则下一个用例（cdp_check）看到的「初始代码」就不是原来那段了
  await evaluate(`window.__cwOrigCode = (document.getElementById('codeInput') || {}).value || ''; true`);

  // 1. 打开面板
  await evaluate(`document.getElementById('btnMods').click(); true`);
  await sleep(400);
  const opened = await evaluate(`(function(){
    var modal = document.getElementById('modModal');
    return {
      on: modal.classList.contains('on'),
      modules: document.querySelectorAll('#modList .ml-item').length,
      count: document.getElementById('modCount').textContent,
      title: (document.querySelector('#modDetail .md-title') || {}).textContent || '',
      paras: document.querySelectorAll('#modDetail .md-para').length,
      groups: document.querySelectorAll('#modDetail .md-gt').length,
      rows: document.querySelectorAll('#modDetail .mk-row').length,
      dimp: (document.querySelector('#modDetail .md-imp') || {}).textContent || '',
    };
  })()`);
  check("点顶栏按钮能打开模块面板", opened.on === true, JSON.stringify(opened).slice(0, 120));
  check("左侧列出全部模块", opened.modules >= 19, `modules=${opened.modules} / ${opened.count}`);
  check("默认模块有介绍、导入写法和分组", opened.paras >= 2 && opened.groups >= 2 && opened.rows >= 8,
        `para=${opened.paras} group=${opened.groups} row=${opened.rows}`);
  check("默认模块的函数条目带例子和结果", await evaluate(`
    document.querySelectorAll('#modDetail .mk-ex pre').length >= 8 &&
    document.querySelectorAll('#modDetail .mk-out').length >= 8
  `), "");

  // 2. 中文搜索：搜「随机」应该出现 random
  await evaluate(`(function(){
    var box = document.getElementById('modSearch');
    box.value = '随机';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(250);
  const searched = await evaluate(`(function(){
    var names = Array.prototype.map.call(document.querySelectorAll('#modList .ml-item'), function(b){
      return b.dataset.mod;
    });
    return { names: names, count: document.getElementById('modCount').textContent };
  })()`);
  check("中文搜「随机」能搜到 random", searched.names.indexOf("random") > -1, JSON.stringify(searched));

  // 3. 搜「开根号」应该能命中 math.sqrt，并在右侧高亮
  await evaluate(`(function(){
    var box = document.getElementById('modSearch');
    box.value = '开根号';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(250);
  const viaFunc = await evaluate(`(function(){
    var items = Array.prototype.map.call(document.querySelectorAll('#modList .ml-item'), function(b){
      return b.dataset.mod;
    });
    var math = document.querySelector('#modList .ml-item[data-mod="math"]');
    if (math) math.click();
    return { modules: items };
  })()`);
  await sleep(300);
  const mathHit = await evaluate(`(function(){
    var hits = Array.prototype.map.call(document.querySelectorAll('#modDetail .mk-row.hit'), function(r){
      return (r.querySelector('.mk-n') || {}).textContent || '';
    });
    return {
      hits: hits,
      title: (document.querySelector('#modDetail .md-title') || {}).textContent || '',
      hint: (document.querySelector('#modDetail .md-hint') || {}).textContent || '',
    };
  })()`);
  check("搜「开根号」能在模块列表里找到 math", viaFunc.modules.indexOf("math") > -1, JSON.stringify(viaFunc.modules));
  check("切到 math 后命中行被高亮", mathHit.hits.some((h) => h.indexOf("sqrt") > -1),
        `hits=${JSON.stringify(mathHit.hits)} hint=${mathHit.hint}`);
  check("高亮行显示提示语", mathHit.hint.indexOf("开根号") > -1, mathHit.hint);

  // 4. 清空后恢复全部模块
  await evaluate(`document.getElementById('btnModClear').click(); true`);
  await sleep(200);
  check("清空搜索后模块恢复全量",
        (await evaluate(`document.querySelectorAll('#modList .ml-item').length`)) >= 19, "");

  // 5. 搜不到时给一句人话
  await evaluate(`(function(){
    var box = document.getElementById('modSearch');
    box.value = 'zzzz不存在的词';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(200);
  check("搜不到时给出提示而不是空白",
        (await evaluate(`(document.getElementById('modList').textContent || '').indexOf('没搜到') > -1`)) === true, "");
  await evaluate(`document.getElementById('btnModClear').click(); true`);

  // 6. datetime 的介绍要够详细（这是用户点名的样例）
  await evaluate(`document.querySelector('#modList .ml-item[data-mod="datetime"]').click(); true`);
  await sleep(250);
  const dt = await evaluate(`(function(){
    var detail = document.getElementById('modDetail');
    return {
      text: detail.textContent.replace(/\\s+/g, ' '),
      groups: detail.querySelectorAll('.md-group').length,
      rows: detail.querySelectorAll('.mk-row').length,
      tips: detail.querySelectorAll('.md-tips li').length,
      uses: detail.querySelectorAll('.md-use li').length,
      doc: (detail.querySelector('.md-doc') || {}).href || '',
    };
  })()`);
  check("datetime 有五大类的介绍", dt.text.indexOf("五个类") > -1 || dt.text.indexOf("timedelta") > -1, "");
  check("datetime 分组多、条目全", dt.groups >= 4 && dt.rows >= 15,
        `groups=${dt.groups} rows=${dt.rows} uses=${dt.uses} tips=${dt.tips}`);
  check("文档链接指向官方中文文档", dt.doc.indexOf("docs.python.org/zh-cn") > -1, dt.doc);

  // 7. 试一下：把例子放进编辑器并真的跑起来
  await evaluate(`(function(){
    var rows = document.querySelectorAll('#modDetail .mk-row');
    for (var i = 0; i < rows.length; i++) {
      var btn = rows[i].querySelector('.mk-try');
      var code = (rows[i].querySelector('.mk-ex pre') || {}).textContent || '';
      if (btn && code.indexOf('date.today()') > -1) { btn.click(); return true; }
    }
    document.querySelector('#modDetail .mk-try').click();
    return true;
  })()`);
  await sleep(2600);
  const tried = await evaluate(`(function(){
    var input = document.getElementById('codeInput');
    return {
      modalClosed: !document.getElementById('modModal').classList.contains('on'),
      code: input.value,
      workspace: !document.getElementById('workspace').hidden,
      out: (document.getElementById('output') || {}).textContent || '',
      readout: (document.getElementById('readout') || {}).textContent || '',
    };
  })()`);
  check("点「试一下」会关掉面板并把例子放进编辑器", tried.modalClosed && tried.code.length > 0,
        JSON.stringify(tried.code).slice(0, 80));
  check("例子真的跑起来了（进可视化并出结果）", tried.workspace === true && tried.readout.length > 0,
        `readout=${tried.readout} out=${JSON.stringify(tried.out).slice(0, 60)}`);

  // 8. 深链 ?mods=math 能直接打开并选中 math
  await client.send("Page.navigate", { url: `${BASE}/?mods=math` });
  await sleep(2000);
  const deep = await evaluate(`(function(){
    return {
      on: document.getElementById('modModal').classList.contains('on'),
      active: (document.querySelector('#modList .ml-item.on') || {}).dataset
        ? document.querySelector('#modList .ml-item.on').dataset.mod : '',
      title: (document.querySelector('#modDetail .md-title') || {}).textContent || '',
    };
  })()`);
  check("深链 ?mods=math 直接打开并选中 math",
        deep.on === true && deep.active === "math" && deep.title.indexOf("math") > -1,
        JSON.stringify(deep));

  // 9. Esc 关闭
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`);
  await sleep(200);
  check("Esc 能关掉面板",
        (await evaluate(`document.getElementById('modModal').classList.contains('on')`)) === false, "");

  // 把草稿还原成测试前的样子，别影响后面的用例
  await evaluate(`(function(){
    var text = document.getElementById('codeInput');
    text.value = window.__cwOrigCode || '';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(900);

  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\n共 ${checks.length} 项，失败 ${failed}`);
  client.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error("模块面板测试异常:", err.message);
  process.exit(2);
});