/* ===========================================================
   codewalk · 前端
   =========================================================== */

(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var el = function (selector, root) { return (root || document).querySelector(selector); };
  var all = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };

  var state = {
    trace: null,
    i: 0,
    playing: false,
    timer: null,
    speed: 260,
    fileId: null,
    pinned: [],
    narrate: false,
    notes: {},
    narratePending: null,
    narrateDead: null,
    breakpoints: [],
    lastRun: null,
    lang: "python",
    lineToStep: {},
    lineToSteps: {},
    loopBlocks: [],
    execLines: {},
    aiReady: false,
    aiText: null,
    lang: "python",
    lastOptimize: null
  };

  var fname = "";

  // ------------------------------------------------------------------
  // 小工具
  // ------------------------------------------------------------------

  function esc(text) {
    return String(text).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var toastTimer = null;
  function toast(message, ms) {
    var node = $("toast");
    node.textContent = message;
    node.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove("on"); }, ms || 2600);
  }

  function busy(on, text) {
    $("busyText").textContent = text || "正在运行…";
    $("busy").classList.toggle("on", !!on);
  }

  async function api(path, body) {
    var options = body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { method: "GET" };
    var response = await fetch(path, options);
    return response.json();
  }

  // ------------------------------------------------------------------
  // 主题
  // ------------------------------------------------------------------

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("codewalk-theme", theme); } catch (e) { /* ignore */ }
  }

  $("btnTheme").addEventListener("click", function () {
    var now = document.documentElement.getAttribute("data-theme");
    applyTheme(now === "dark" ? "light" : "dark");
  });

  try {
    var saved = localStorage.getItem("codewalk-theme");
    if (saved) applyTheme(saved);
    else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) applyTheme("dark");
  } catch (e) { /* ignore */ }

  // ------------------------------------------------------------------
  // 值渲染
  // ------------------------------------------------------------------

  function shareBadge(id, shared) {
    if (!id || !shared || !shared[id] || shared[id] < 2) return "";
    return '<span class="shared" title="有 ' + shared[id] + ' 个名字指向同一个对象">共享</span>';
  }

  function valueHtml(node, shared) {
    if (!node) return '<span class="v-none">?</span>';
    switch (node.k) {
      case "num": return '<span class="v-num">' + esc(node.v) + "</span>";
      case "str": return '<span class="v-str">&quot;' + esc(node.v) + "&quot;</span>";
      case "bool": return '<span class="v-bool">' + esc(node.v) + "</span>";
      case "none": return '<span class="v-none">' + esc(node.v || "None") + "</span>";
      case "func": return '<span class="v-func">' + esc(node.v) + "</span>";
      case "type": return '<span class="v-func">' + esc(node.v) + "</span>";
      case "module": return '<span class="v-module">module ' + esc(node.v) + "</span>";
      case "cyc": return '<span class="v-cyc">…</span>';
      case "other": return '<span class="v-other">' + esc(node.v) + "</span>";
      case "seq": {
        var open = node.cls === "tuple" ? "(" : node.cls === "set" ? "{" : "[";
        var close = node.cls === "tuple" ? ")" : node.cls === "set" ? "}" : "]";
        var parts = node.v.map(function (item) { return valueHtml(item, shared); });
        if (node.more) parts.push('<span class="v-punc">…</span>');
        var body = '<span class="v-punc">' + open + "</span>" +
                   parts.join('<span class="v-punc">, </span>') +
                   '<span class="v-punc">' + close + "</span>" + shareBadge(node.id, shared);

        // 长列表默认折叠，避免占满整屏
        if (node.v.length > 8) {
          var preview = node.v.slice(0, 3).map(function (item) { return valueHtml(item, shared); });
          var summary = '<span class="v-punc">' + open + "</span>" + preview.join('<span class="v-punc">, </span>') +
                        '<span class="v-punc">, …</span><span class="v-punc">' + close + "</span>" +
                        ' <span class="fold-count">' + (node.len != null ? node.len : node.v.length) + " 项</span>" +
                        shareBadge(node.id, shared);
          return '<details class="fold"><summary>' + summary + "</summary>" +
                 '<div class="fold-body">' + body + "</div></details>";
        }
        return body;
      }
      case "dict": {
        var pairs = node.v.map(function (pair) {
          return valueHtml(pair[0], shared) + '<span class="v-punc">: </span>' + valueHtml(pair[1], shared);
        });
        if (node.more) pairs.push('<span class="v-punc">…</span>');
        var dictBody = '<span class="v-punc">{</span>' + pairs.join('<span class="v-punc">, </span>') +
                       '<span class="v-punc">}</span>' + shareBadge(node.id, shared);

        if (node.v.length > 6) {
          var dictSummary = '<span class="v-punc">{</span><span class="v-punc">…</span><span class="v-punc">}</span>' +
                            ' <span class="fold-count">' + (node.len != null ? node.len : node.v.length) + " 项</span>" +
                            shareBadge(node.id, shared);
          return '<details class="fold"><summary>' + dictSummary + "</summary>" +
                 '<div class="fold-body">' + dictBody + "</div></details>";
        }
        return dictBody;
      }
      case "obj": {
        var fields = node.v.map(function (pair) {
          return '<span class="v-key">' + esc(pair[0]) + '</span><span class="v-punc">=</span>' +
                 valueHtml(pair[1], shared);
        });
        var objBody = '<span class="v-func">' + esc(node.cls) + "</span>" +
                      '<span class="v-punc">(</span>' + fields.join('<span class="v-punc">, </span>') +
                      '<span class="v-punc">)</span>' + shareBadge(node.id, shared);

        // 属性多的对象（比如导入进来的东西）默认只露个名字
        if (node.v.length > 5) {
          var objSummary = '<span class="v-func">' + esc(node.cls) + "</span>" +
                           '<span class="v-punc">(</span><span class="v-punc">…</span><span class="v-punc">)</span>' +
                           ' <span class="fold-count">' + node.v.length + " 个属性</span>" +
                           shareBadge(node.id, shared);
          return '<details class="fold"><summary>' + objSummary + "</summary>" +
                 '<div class="fold-body">' + objBody + "</div></details>";
        }
        return objBody;
      }
      default: return '<span class="v-other">' + esc(node.v || "") + "</span>";
    }
  }

  function shareCount(vars) {
    var counts = {};

    function visit(node) {
      if (!node || typeof node !== "object") return;
      if (node.id) counts[node.id] = (counts[node.id] || 0) + 1;
      if (node.k === "seq") node.v.forEach(visit);
      if (node.k === "dict") node.v.forEach(function (pair) { visit(pair[0]); visit(pair[1]); });
      if (node.k === "obj") node.v.forEach(function (pair) { visit(pair[1]); });
    }

    Object.keys(vars).forEach(function (key) { visit(vars[key]); });
    return counts;
  }

  // ------------------------------------------------------------------
  // 载入轨迹
  // ------------------------------------------------------------------

  // 直接切到可视化界面（还没拿到轨迹时先摆个壳）
  function beginRun(name, code) {
    var language = /\.c$/i.test(name) ? "c" : "python";
    state.trace = {
      file: name,
      source: code.split("\n"),
      language: language,
      steps: [],
      output: [],
      blocks: [],
      meta: {},
    };
    state.i = 0;
    state.playing = false;

    $("welcome").classList.add("hidden");
    $("workspace").hidden = false;
    $("transport").hidden = false;
    $("btnEdit").hidden = false;
    $("fileChip").hidden = false;
    $("fileName").textContent = name;
    var badge = $("langBadge");
    badge.textContent = language === "c" ? "C" : "PY";
    badge.className = "lang" + (language === "c" ? " c" : "");

    $("runStat").textContent = "正在执行…";
    $("readout").textContent = "正在执行…";
    $("vars").innerHTML = '<div class="note">正在执行，结果马上出来…</div>';
    $("output").innerHTML = "";
    $("stack").innerHTML = "";
    $("errCard").hidden = true;
    $("seek").max = "0";
    $("seek").value = "0";

    renderCode();
    renderBlocks();
    closeWsEdit();
    window.scrollTo(0, 0);
  }

  function loadTrace(trace) {
    state.trace = trace;
    state.i = 0;
    state.aiText = null;
    stop();

    // 新一轮跑完了：把上一次「程序在等输入」的框收起来，别压在变量列表上面
    $("inlineInput").hidden = true;
    $("inlineReuse").hidden = true;

    fname = trace.file || "snippet";
    $("welcome").classList.add("hidden");
    $("workspace").hidden = false;
    $("transport").hidden = false;
    $("btnEdit").hidden = false;

    $("fileChip").hidden = false;
    $("fileName").textContent = fname;
    var badge = $("langBadge");
    badge.textContent = trace.language === "c" ? "C" : "PY";
    badge.className = "lang" + (trace.language === "c" ? " c" : "");

    var steps = trace.steps || [];
    state.lineToStep = {};
    state.lineToSteps = {};
    state.execLines = {};
    steps.forEach(function (step, index) {
      if (step.kind === "line") {
        if (state.lineToStep[step.line] === undefined) state.lineToStep[step.line] = index;
        if (!state.lineToSteps[step.line]) state.lineToSteps[step.line] = [];
        state.lineToSteps[step.line].push(index);
        state.execLines[step.line] = true;
      }
    });

    // 循环块：用来在 for / while 那一行标出「这是第几次循环」
    state.stackTree = undefined;
    state.notes = {};
    state.narratePending = null;
    state.narrateDead = null;
    state.loopBlocks = (trace.blocks || []).filter(function (block) {
      return block.kind === "for" || block.kind === "while" || block.kind === "do";
    }).map(function (block) {
      var hits = [];
      steps.forEach(function (step, index) {
        if (step.kind === "line" && step.line === block.start) hits.push(index);
      });
      return { start: block.start, end: block.end, label: block.label, hits: hits };
    });

    var meta = trace.meta || {};
    var hasSteps = steps.length > 0;

    // 换了代码就清掉旧的断点（行号对不上了）
    var sourceText = (trace.source || []).join("\n");
    if (state.lastSource !== undefined && state.lastSource !== sourceText) {
      state.breakpoints = [];
    }
    state.lastSource = sourceText;
    state.lang = trace.language === "c" ? "c" : "python";
    $("runStat").textContent = hasSteps
      ? steps.length + " 步 · " + (meta.elapsed != null ? meta.elapsed + "s" : "")
      : "";

    // 编译错误这类没有可回放的步骤：不显示播放条，免得一堆空按钮
    $("transport").hidden = !hasSteps;
    $("seek").max = String(Math.max(0, steps.length - 1));

    renderCode();
    renderBlocks();
    renderIntent();
    renderError();
    resetOptimize();

    if (hasSteps) {
      // 出错了就直接停在出错那一步，往前倒着看它是怎么走到这的
      var errorLine = trace.explain && trace.explain.line;
      if (errorLine) {
        var stopAt = -1;
        steps.forEach(function (item, index) {
          if (item.line === errorLine && (item.kind === "line" || item.kind === "exc")) {
            stopAt = index;
          }
        });
        state.i = stopAt >= 0 ? stopAt : steps.length - 1;
      }
      update();
      closeWsEdit();
    } else {
      $("readout").innerHTML = "";
      $("vars").innerHTML = '<div class="note">没有可以回放的执行步骤</div>';
      $("stack").innerHTML = "";
      $("output").innerHTML = "";
      showTab(trace.explain ? "smart" : "vars");
    }

    if (meta.truncated) {
      toast("步数达到上限（" + meta.max_steps + "），轨迹已截断", 4200);
    }
    if (trace.needs_input) {
      toast("这段代码会读输入，在编辑器的「程序输入」里填上再运行", 5200);
    }

    reportGuess(trace);
    compareWithLast(trace);
    if (!steps.length && trace.explain) {
      showTab("smart");
    }
  }

  function heatLevels() {
    var counts = {};
    (state.trace.steps || []).forEach(function (step) {
      if (step.kind !== "line") return;
      counts[step.line] = (counts[step.line] || 0) + 1;
    });

    var max = 1;
    Object.keys(counts).forEach(function (line) { max = Math.max(max, counts[line]); });

    var levels = {};
    Object.keys(counts).forEach(function (line) {
      levels[line] = Math.max(1, Math.min(4, Math.ceil(counts[line] / max * 4)));
    });
    return { counts: counts, levels: levels };
  }

  function renderCode() {
    var trace = state.trace;
    var lines = trace.source || [];
    var heat = heatLevels();

    // 语法高亮：整段先分词，再按行取
    var tokenLines = null;
    if (window.CWHighlight) {
      try {
        tokenLines = CWHighlight.lines(lines.join("\n"), trace.language);
      } catch (e) {
        tokenLines = null;
      }
    }

    var html = "";
    for (var n = 1; n <= lines.length; n++) {
      var text = lines[n - 1];
      var rendered = "";
      if (tokenLines && tokenLines[n - 1] && tokenLines[n - 1].length) {
        rendered = CWHighlight.lineHtml(tokenLines[n - 1]);
      } else {
        rendered = esc(text);
      }
      html += '<div class="row' + (state.execLines[n] ? " exec" : "") +
              '" data-line="' + n + '"' +
              (heat.counts[n] ? ' data-heat="' + heat.levels[n] + '"' : "") +
              (heat.counts[n] ? ' title="执行了 ' + heat.counts[n] + " 次" + '"' : "") + ">" +
              '<span class="ln">' + n + "</span>" +
              '<span class="src">' + (rendered || "&nbsp;") + "</span></div>";
    }
    var code = $("code");
    code.innerHTML = html || '<div class="empty">（空文件）</div>';

    all(".row", code).forEach(function (row) {
      var ln = row.querySelector(".ln");
      ln.addEventListener("click", function (event) {
        var line = Number(row.dataset.line);

        // Alt + 点行号：在这行设断点；再点一次取消
        if (event.altKey) {
          event.preventDefault();
          toggleBreakpoint(line);
          return;
        }

        var hits = state.lineToSteps[line] || [];
        if (!hits.length) return;

        // 同一行执行过多次（循环体）时，点一下换到下一次，绕一圈还能回来
        var next = hits[0];
        var here = hits.indexOf(state.i);
        if (here !== -1) next = hits[(here + 1) % hits.length];
        else {
          for (var k = 0; k < hits.length; k++) {
            if (hits[k] > state.i) { next = hits[k]; break; }
          }
        }
        stop();
        seek(next);
      });
    });
    $("codeScroll").scrollTop = 0;
    renderBreakpoints();
  }

  function blockAt(line) {
    var best = null;
    (state.trace.blocks || []).forEach(function (block) {
      if (line >= block.start && line <= block.end) {
        if (!best || block.depth >= best.depth) best = block;
      }
    });
    return best;
  }

  function renderBlocks() {
    var trace = state.trace;
    var blocks = (trace.blocks || []).slice().sort(function (a, b) {
      return a.start - b.start || a.depth - b.depth;
    });

    var counts = {};
    (trace.steps || []).forEach(function (step) {
      var block = blockAt(step.line);
      if (!block) return;
      var key = block.start + "-" + block.end;
      counts[key] = (counts[key] || 0) + 1;
    });

    $("blocks").innerHTML = '<div class="blocks-tree">' + blocks.map(function (block) {
      var key = block.start + "-" + block.end;
      var isLoop = block.kind === "for" || block.kind === "while" || block.kind === "do";
      return '<div class="blk' + (block.depth ? " nested" : "") +
             '" data-start="' + block.start + '" data-end="' + block.end +
             '" style="margin-left:' + block.depth * 16 + 'px">' +
             '<span class="blk-guide"></span>' +
             '<span class="tag ' + block.kind + '">' + esc(block.kind) + "</span>" +
             '<span class="txt">' + esc(block.label) + "</span>" +
             '<span class="meta">' + block.start + "–" + block.end + " · " +
             (counts[key] || 0) + " 步" + (isLoop ? " · ↻" : "") + "</span></div>";
    }).join("") + "</div>" || '<div class="empty">没有可用的分段</div>';

    all(".blk", $("blocks")).forEach(function (node) {
      node.addEventListener("click", function () {
        var index = state.lineToStep[Number(node.dataset.start)];
        if (index === undefined) {
          index = firstStepInRange(Number(node.dataset.start), Number(node.dataset.end));
        }
        if (index !== undefined) { stop(); seek(index); }
      });
    });
  }

  function firstStepInRange(start, end) {
    var steps = state.trace.steps || [];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i].line >= start && steps[i].line <= end) return i;
    }
    return undefined;
  }

  function renderIntent() {
    var intent = state.trace.intent || [];
    if (!intent.length) {
      $("intentBody").innerHTML = '<p class="muted">还没有识别出明显的编程模式。继续单步看看。</p>';
      return;
    }
    $("intentBody").innerHTML =
      '<div class="chip-row">' +
      intent.map(function (item) { return '<span class="chip">' + esc(item.name) + "</span>"; }).join("") +
      "</div>" +
      intent.map(function (item) {
        return '<div class="intent-item"><div class="why">为什么这么判断：' + esc(item.why) + "</div>" +
               '<div class="then">接下来：' + esc(item.then) + "</div></div>";
      }).join("");
  }

  function renderError() {
    var trace = state.trace;
    var info = trace.explain;
    var card = $("errCard");

    if (!info) {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    // 是不是「输入不够」这类问题，是就给个直达输入框的按钮
    var needsStdin = (trace.error && trace.error.type === "EOFError") ||
                     (info.hints || []).some(function (hint) {
                       return hint.indexOf("程序输入") !== -1;
                     });

    var line = info.line;
    var hints = (info.hints || []).map(function (hint) { return "<li>" + esc(hint) + "</li>"; }).join("");

    $("errBody").innerHTML =
      '<div class="err-title">' + esc(info.title || "出错了") + "</div>" +
      '<div class="err-cause">' + esc(info.cause || "") + "</div>" +
      (line ? '<p class="muted">出错位置：第 ' + line + " 行</p>" : "") +
      (hints ? '<ul class="err-hints">' + hints + "</ul>" : "") +
      (info.raw ? '<div class="err-raw">' + esc(info.raw) + "</div>" : "") +
      '<div class="err-actions">' +
        (line ? '<button class="btn small" id="btnJumpError">跳到出错那一行</button>' : "") +
        '<button class="btn small" id="btnAiExplain">到「智能」页交给豆包细看</button>' +
        (needsStdin ? '<button class="btn small primary" id="btnFillStdin">去填「程序输入」</button>' : "") +
      "</div>";

    var jumpButton = $("btnJumpError");
    if (jumpButton) {
      jumpButton.addEventListener("click", function () {
        var steps = (state.trace && state.trace.steps) || [];
        for (var i = steps.length - 1; i >= 0; i--) {
          if (steps[i].line === line && (steps[i].kind === "line" || steps[i].kind === "exc")) {
            stop();
            seek(i);
            return;
          }
        }
      });
    }

    var button = $("btnAiExplain");
    button.addEventListener("click", function () { showTab("smart"); });

    var stdinButton = $("btnFillStdin");
    if (stdinButton) {
      stdinButton.addEventListener("click", function () { openWsEdit(true); });
    }
  }

  // ------------------------------------------------------------------
  // 单步渲染
  // ------------------------------------------------------------------

  function currentStep() {
    return (state.trace.steps || [])[state.i];
  }

  function update() {
    var trace = state.trace;
    if (!trace) return;
    var steps = trace.steps || [];
    var step = steps[state.i];
    if (!step) return;

    var readout = $("readout");
    readout.innerHTML = "第 <b>" + (state.i + 1) + "</b> / " + steps.length +
      ' 步 · <span class="ln-no">第 ' + step.line + " 行</span>";

    $("seek").value = String(state.i);

    highlightLine(step);
    renderVars(step, steps[state.i - 1]);
    renderStack(step);
    renderMemory(step);
    renderOutput();
    renderNext(step, steps[state.i + 1]);
    highlightBlock(step.line);
    renderNarration();
    ensureNarration();
    updateButtons();
  }

  function highlightLine(step) {
    var scroll = $("codeScroll");
    var code = $("code");

    var prev = el(".row.cur", code);
    if (prev) prev.classList.remove("cur");

    // 只有「程序真的因为错误结束」时才标红；被 try/except 捕获的异常不算
    var errorLine = state.trace.explain && state.trace.explain.line;
    var prevErr = el(".row.errline", code);
    if (prevErr) prevErr.classList.remove("errline");
    if (errorLine) {
      var errRow = el('.row[data-line="' + errorLine + '"]', code);
      if (errRow) errRow.classList.add("errline");
    }

    var row = el('.row[data-line="' + step.line + '"]', code);
    if (!row) return;
    row.classList.add("cur");

    // 循环标记：当前在第几次循环，标在 for / while 那一行
    all(".loop-badge", code).forEach(function (badge) { badge.remove(); });
    all(".row.loop-live", code).forEach(function (item) { item.classList.remove("loop-live"); });

    (state.loopBlocks || []).forEach(function (loop) {
      if (step.line < loop.start || step.line > loop.end) return;

      var count = 0;
      loop.hits.forEach(function (index) { if (index <= state.i) count += 1; });
      if (!count) return;

      var head = el('.row[data-line="' + loop.start + '"]', code);
      if (!head) return;

      var badge = document.createElement("span");
      badge.className = "loop-badge";
      badge.textContent = "↻ " + count;
      badge.title = "第 " + count + " 次循环（点行号可跳到下一次）";
      head.appendChild(badge);
      head.classList.add("loop-live");
    });

    // 用 getBoundingClientRect 统一坐标系：offsetTop 在不同 offsetParent 下容易算错
    var rowBox = row.getBoundingClientRect();
    var scrollBox = scroll.getBoundingClientRect();
    var rowTop = rowBox.top - scrollBox.top + scroll.scrollTop;

    if (rowTop < scroll.scrollTop + 24 || rowTop > scroll.scrollTop + scroll.clientHeight - 80) {
      scroll.scrollTop = Math.max(0, rowTop - scroll.clientHeight * 0.42);
    }
  }

  function aliasMap(step) {
    var byId = {};

    function take(name, node) {
      if (!node || !node.id) return;
      if (!byId[node.id]) byId[node.id] = [];
      if (byId[node.id].indexOf(name) === -1) byId[node.id].push(name);
    }

    Object.keys(step.vars || {}).forEach(function (name) { take(name, step.vars[name]); });
    Object.keys(step.outer || {}).forEach(function (name) { take(name, step.outer[name]); });
    Object.keys(step.globals || {}).forEach(function (name) { take(name, step.globals[name]); });
    return byId;
  }

  // 递归 / 函数调用树：从步骤的调用栈还原
  function buildCallTree() {
    var steps = state.trace.steps || [];
    var roots = [];
    var stack = [];
    var previousDepth = 0;

    steps.forEach(function (step, index) {
      var frames = step.stack || [];
      var depth = frames.length;
      if (!depth) { previousDepth = 0; return; }

      // 新进入一层
      while (stack.length < depth) {
        var frame = frames[stack.length] || {};
        var node = {
          name: frame.func || "?",
          line: frame.line,
          start: index,
          end: index,
          ret: null,
          children: [],
          depth: stack.length,
        };
        if (stack.length) stack[stack.length - 1].children.push(node);
        else roots.push(node);
        stack.push(node);
      }

      // 退出若干层
      while (stack.length > depth) {
        var leaving = stack.pop();
        leaving.end = index;
        if (step.kind === "return" && step.ret) leaving.ret = step.ret;
      }

      if (stack.length) stack[stack.length - 1].end = index;
      previousDepth = depth;
    });

    return roots;
  }

  function callTreeHtml(nodes) {
    if (!nodes.length) return "";

    function walk(node) {
      var label = '<span class="ct-name">' + esc(node.name) + "</span>" +
        '<span class="ct-meta">第 ' + (node.start + 1) + "–" + (node.end + 1) + " 步</span>" +
        (node.ret ? '<span class="ct-ret">→ ' + esc(shortText(node.ret)) + "</span>" : "");

      var kids = node.children.map(function (child) {
        return '<div class="ct-row">' + walk(child) + "</div>";
      }).join("");

      return '<div class="ct-node">' + label + (kids ? '<div class="ct-kids">' + kids + "</div>" : "") + "</div>";
    }

    return '<div class="calltree"><div class="ct-title">调用树</div>' +
           nodes.map(walk).join("") + "</div>";
  }

  function shortText(node, limit) {
    var text = "";
    try {
      text = JSON.stringify(node);
    } catch (e) {
      text = String(node);
    }
    if (node && node.v !== undefined) text = String(node.v);
    limit = limit || 18;
    return text.length > limit ? text.slice(0, limit) + "…" : text;
  }
  function seriesFor(name) {
    var steps = state.trace.steps || [];
    var out = [];

    steps.forEach(function (step, index) {
      var map = stepVarMap(step);
      if (map[name]) out.push({ i: index, line: step.line, node: map[name] });
    });
    return out;
  }

  function stepVarMap(step) {
    var map = {};
    ["vars", "outer", "globals"].forEach(function (key) {
      Object.keys(step[key] || {}).forEach(function (name) {
        if (!(name in map)) map[name] = step[key][name];
      });
    });
    return map;
  }

  function sparkline(series) {
    var points = [];
    series.forEach(function (item, index) {
      var value = Number(item.node.v);
      if (!isNaN(value)) points.push({ x: index, y: value, i: item.i });
    });
    if (points.length < 2) return "";

    var values = points.map(function (p) { return p.y; });
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var span = max - min || 1;
    var width = 100;
    var height = 40;

    var path = points.map(function (p) {
      var x = (p.x / (points.length - 1)) * width;
      var y = height - ((p.y - min) / span) * (height - 4) - 2;
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");

    return '<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none">' +
      '<polyline points="' + path + '" fill="none" stroke="var(--accent)" ' +
      'stroke-width="1.6" stroke-linejoin="round"/>' +
      "</svg>" +
      '<div class="spark-meta">最小 ' + esc(String(min)) + " · 最大 " + esc(String(max)) +
      " · " + series.length + " 次出现</div>";
  }

  function seriesList(series) {
    var rows = [];
    var last = null;
    series.forEach(function (item) {
      var text = valueHtml(item.node, {}).replace(/<[^>]+>/g, "");
      if (text === last) return;
      last = text;
      rows.push('<div class="tl-row"><span class="tl-step">第 ' + (item.i + 1) + ' 步</span>' +
                '<span class="tl-val">' + esc(text) + "</span></div>");
    });
    return rows.slice(-10).join("");
  }

  function toggleTimeline(name) {
    var host = $("vars");
    var old = el(".timeline", host);
    if (old && old.dataset.name === name) { old.remove(); return; }
    if (old) old.remove();

    var series = seriesFor(name);
    if (!series.length) return;

    var html = '<div class="timeline" data-name="' + esc(name) + '">' +
      '<div class="tl-head">' + esc(name) + " 的变化 · 共 " + series.length + " 次</div>" +
      (sparkline(series) || seriesList(series)) +
      "</div>";

    var box = document.createElement("div");
    box.innerHTML = html;
    host.appendChild(box.firstChild);
  }

  function loadPins() {
    try {
      var raw = localStorage.getItem("codewalk-pins");
      if (raw) state.pinned = JSON.parse(raw) || [];
    } catch (e) { /* ignore */ }
  }

  function savePins() {
    try { localStorage.setItem("codewalk-pins", JSON.stringify(state.pinned)); } catch (e) { /* ignore */ }
  }

  function togglePin(name) {
    var index = state.pinned.indexOf(name);
    if (index === -1) state.pinned.push(name);
    else state.pinned.splice(index, 1);
    savePins();
    update();
  }

  function renderPinned(step) {
    if (!state.pinned.length) return "";
    var map = stepVarMap(step);
    var rows = state.pinned.map(function (name) {
      var node = map[name];
      return '<div class="var pinned-row" data-name="' + esc(name) + '">' +
             '<span class="name">' + esc(name) + "</span>" +
             '<span class="val">' + (node ? valueHtml(node, {}) : '<span class="v-none">未定义</span>') +
             "</span></div>";
    }).join("");
    return '<div class="pinned-box"><div class="pinned-head">监视</div>' + rows + "</div>";
  }

  function varRow(name, node, prevMap, shared, showViz, aliases) {
    var changed = !prevMap[name] || JSON.stringify(prevMap[name]) !== JSON.stringify(node);
    var viz = showViz ? vizHtml(node) : "";

    // 两个名字指向同一个对象：标出「还是谁」
    var alias = "";
    var same = (node && node.id && aliases && aliases[node.id]) || [];
    var others = same.filter(function (other) { return other !== name; });
    if (others.length) {
      alias = '<span class="alias" title="和它指向同一个对象">↔ ' + esc(others.join(", ")) + "</span>";
    }

    var pinned = state.pinned.indexOf(name) !== -1;
    return '<div class="var' + (changed ? " changed" : "") + '" data-name="' + esc(name) + '">' +
           '<span class="name" title="点一下看它的变化">' + esc(name) + "</span>" +
           '<span class="val">' + valueHtml(node, shared) + alias +
             '<button class="pin' + (pinned ? " on" : "") + '" data-pin="' + esc(name) +
             '" title="' + (pinned ? "取消监视" : "钉在顶部监视") + '">' +
             (pinned ? "●" : "○") + "</button>" +
           "</span>" +
           viz + "</div>";
  }

  // 同一对象的两个名字之间拉一条线
  var ALIAS_COLORS = ["#7c5cff", "#12855c", "#b26a00", "#2f6feb", "#d64545"];

  function drawAliasLines(aliases) {
    var host = $("vars");
    if (!host) return;

    var old = el(".alias-lines", host);
    if (old) old.remove();

    var groups = [];
    Object.keys(aliases || {}).forEach(function (id) {
      var names = aliases[id];
      if (names && names.length > 1) groups.push(names);
    });
    if (!groups.length) return;

    var hostBox = host.getBoundingClientRect();
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "alias-lines");
    svg.setAttribute("width", String(hostBox.width));
    svg.setAttribute("height", String(hostBox.height));

    groups.forEach(function (names, index) {
      var color = ALIAS_COLORS[index % ALIAS_COLORS.length];
      var points = names.map(function (name) {
        var row = el('.var[data-name="' + name.replace(/"/g, '\\"') + '"]', host);
        if (!row) return null;
        var box = row.getBoundingClientRect();
        return { x: box.left - hostBox.left, y: box.top - hostBox.top + box.height / 2 };
      }).filter(Boolean);

      for (var i = 1; i < points.length; i += 1) {
        var a = points[0];
        var b = points[i];
        var reach = Math.max(4, 8);
        var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
          "d",
          "M " + (a.x + 2) + " " + a.y +
          " C " + (a.x - reach) + " " + a.y + ", " + (b.x - reach) + " " + b.y +
          ", " + (b.x + 2) + " " + b.y
        );
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", color);
        path.setAttribute("stroke-width", "1.4");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("opacity", "0.75");
        svg.appendChild(path);
      }
    });

    host.appendChild(svg);
  }

  function renderVars(step, prev) {
    var showViz = $("vizToggle").checked;
    var prevStep = prev || {};
    var rows = [];
    var aliases = aliasMap(step);

    function section(label, scopeName, vars, prevVars) {
      var map = vars || {};
      var names = Object.keys(map).sort(function (a, b) {
        return a.toLowerCase().localeCompare(b.toLowerCase());
      });
      if (!names.length) return false;

      if (label !== null) {
        rows.push('<div class="scope-head">' + esc(label) +
          (scopeName ? '<span class="scope-name">' + esc(scopeName) + "</span>" : "") +
          "</div>");
      }
      names.forEach(function (name) {
        rows.push(varRow(name, map[name], prevVars || {}, shareCount(map), showViz, aliases));
      });
      return true;
    }

    var note = "";
    if (step.kind === "line") note = "这一行执行之前的状态";
    else if (step.kind === "return") note = "函数即将返回";
    else if (step.kind === "exc") note = "这里抛出了异常（可能已被 try/except 接住）";

    var scope = step.scope || step.func || "<module>";
    var isModule = scope === "<module>";

    // 当前这一层
    section(isModule ? null : "当前", isModule ? null : scope, step.vars, prevStep.vars);
    // 调用它的那一层：不进函数也照样看得见，不会被覆盖
    section("调用者", step.outer_scope || null, step.outer, prevStep.outer);
    // 更深的嵌套里，模块级变量单独列出来
    section("全局", null, step.globals, prevStep.globals);

    if (step.kind === "return" && step.ret) {
      rows.push(varRow("return", step.ret, {}, shareCount({ ret: step.ret }), showViz, aliases));
    }

    var pinnedHtml = renderPinned(step);

    $("vars").innerHTML = (pinnedHtml || "") + (rows.length
      ? (note ? '<div class="note">' + note + "</div>" : "") + rows.join("")
      : '<div class="note">' + (note || "这里还没有变量") + "</div>");

    // 点变量名看变化、点小圆点钉住
    all(".var .name", $("vars")).forEach(function (node) {
      node.addEventListener("click", function () {
        toggleTimeline(node.parentNode.dataset.name);
      });
    });
    all(".pin", $("vars")).forEach(function (button) {
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        togglePin(button.dataset.pin);
      });
    });

    // 名字指向同一个对象时，把线画出来
    requestAnimationFrame(function () { drawAliasLines(aliases); });
  }

  function renderStack(step) {
    var frames = (step.stack || []).slice().reverse();
    if (!frames.length) {
      $("stack").innerHTML = '<div class="empty">还没有调用栈</div>';
      return;
    }
    var frameHtml = frames.map(function (frame, index) {
      return '<div class="frame' + (index === 0 ? " top" : "") + '">' +
             '<span class="depth">#' + (frames.length - 1 - index) + "</span>" +
             '<span class="fn">' + esc(frame.func) + "</span>" +
             '<span class="at">第 ' + frame.line + " 行</span></div>";
    }).join("");

    // 递归的时候，光看栈不够直观，再来一棵调用树
    var tree = "";
    if (state.stackTree === undefined) state.stackTree = buildCallTree();
    if (state.stackTree && state.stackTree.length) {
      tree = callTreeHtml(state.stackTree);
    }

    $("stack").innerHTML = tree + '<div class="stack-frames">' + frameHtml + "</div>";
  }

  function renderOutput() {
    var chunks = state.trace.output || [];
    var text = chunks
      .filter(function (chunk) { return chunk[0] <= state.i; })
      .map(function (chunk) { return chunk[1]; })
      .join("");
    var node = $("output");
    if (text) node.textContent = text;
    else node.innerHTML = '<span class="empty">还没有输出</span>';
  }

  // 指针关系画成图：变量 → 地址
  function memoryGraph(vars) {
    var pointers = [];
    var addresses = [];
    var indexOf = {};

    Object.keys(vars).sort().forEach(function (name) {
      var node = vars[name];
      if (!node || !node.addr) return;
      pointers.push({ name: name, node: node });
      if (!(node.addr in indexOf)) {
        indexOf[node.addr] = addresses.length;
        addresses.push({ addr: node.addr, label: shortText(node, 16), type: node.cls || "" });
      }
    });

    if (!pointers.length) return "";

    var rowHeight = 34;
    var height = Math.max(pointers.length, addresses.length) * rowHeight + 10;
    var leftX = 4;
    var rightX = 210;
    var boxW = 150;

    var svg = ['<svg class="mem-graph" viewBox="0 0 380 ' + height + '" preserveAspectRatio="xMinYMin meet">'];

    pointers.forEach(function (item, index) {
      var y = index * rowHeight + 6;
      svg.push('<rect x="' + leftX + '" y="' + y + '" width="' + boxW + '" height="24" rx="6" ' +
               'class="mg-var"/>');
      svg.push('<text x="' + (leftX + 8) + '" y="' + (y + 16) + '" class="mg-var-text">' +
               esc(item.name) + "</text>");
    });

    addresses.forEach(function (item, index) {
      var y = index * rowHeight + 6;
      svg.push('<rect x="' + rightX + '" y="' + y + '" width="' + boxW + '" height="24" rx="6" ' +
               'class="mg-mem"/>');
      svg.push('<text x="' + (rightX + 8) + '" y="' + (y + 16) + '" class="mg-mem-text">' +
               esc(item.addr) + "</text>");
    });

    pointers.forEach(function (item, index) {
      var fromY = index * rowHeight + 18;
      var target = addresses[indexOf[item.addr]];
      var toIndex = addresses.indexOf(target);
      var toY = toIndex * rowHeight + 18;
      var midX = (leftX + boxW + rightX) / 2;
      svg.push('<path d="M ' + (leftX + boxW) + " " + fromY +
               " C " + midX + " " + fromY + ", " + midX + " " + toY +
               ", " + (rightX - 6) + " " + toY + '" class="mg-edge" marker-end="url(#mg-arrow)"/>');
    });

    svg.push('<defs><marker id="mg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" ' +
             'markerHeight="6" orient="auto"><path d="M0,0 L8,4 L0,8 z" class="mg-arrow"/></marker></defs>');
    svg.push("</svg>");
    return '<div class="mem-graph-box">' + svg.join("") + "</div>";
  }

  // 内存视图：C 的指针、地址、谁指向同一块
  function renderMemory(step) {
    var host = $("memory");
    if (!host) return;

    var trace = state.trace || {};
    var vars = {};
    Object.keys(step.vars || {}).forEach(function (k) { vars[k] = step.vars[k]; });
    Object.keys(step.outer || {}).forEach(function (k) {
      if (!(k in vars)) vars[k] = step.outer[k];
    });

    if (trace.language !== "c") {
      host.innerHTML = '<div class="note">Python 的变量都是「名字 → 对象」的引用，' +
        "看「变量」栏里的 ↔ 标记和连线就够了。<br>C 代码才有裸地址和指针。</div>";
      return;
    }

    var rows = [];
    var byAddr = {};

    Object.keys(vars).sort().forEach(function (name) {
      var node = vars[name];
      if (!node) return;

      if (node.addr) {
        byAddr[node.addr] = byAddr[node.addr] || [];
        byAddr[node.addr].push(name);
      }

      var addr = node.addr ? String(node.addr) : null;
      var type = node.cls || (node.k === "num" ? "int" : node.k);
      rows.push(
        '<div class="mem-row">' +
          '<span class="mem-name">' + esc(name) + "</span>" +
          '<span class="mem-type">' + esc(type) + "</span>" +
          '<span class="mem-val">' + valueHtml(node, {}) + "</span>" +
          (addr ? '<span class="mem-addr">' + esc(addr) + "</span>" : "") +
        "</div>"
      );
    });

    if (!rows.length) {
      host.innerHTML = '<div class="note">这一步还没有变量</div>';
      return;
    }

    var aliases = Object.keys(byAddr).filter(function (addr) { return byAddr[addr].length > 1; })
      .map(function (addr) {
        return '<div class="mem-alias">两个名字指向同一处内存 ' +
               esc(byAddr[addr].join(" / ")) + " @ " + esc(addr) + "</div>";
      });

    host.innerHTML =
      '<div class="mem-head">这一帧的变量与地址</div>' +
      rows.join("") +
      aliases.join("") +
      memoryGraph(vars) +
      '<div class="note">地址是这一次运行时的真实值，每次跑都可能不同。' +
      "指针里的 *p 已经展开，数组按元素列出。</div>";
  }

  function renderNext(step, next) {
    var body = $("nextBody");

    if (!next) {
      body.innerHTML = '<p class="muted">已经是最后一步。</p>';
      return;
    }

    var verbs = { line: "执行", return: "返回", exc: "抛错" };
    var verb = verbs[next.kind] || "执行";
    var where = "第 " + next.line + " 行";
    if (next.func && next.func !== "<module>") where += "（函数 " + next.func + " 里）";

    var oldVars = step.vars || {};
    var newVars = next.vars || {};
    var changes = [];
    Object.keys(newVars).forEach(function (name) {
      if (!(name in oldVars)) {
        changes.push({ name: name, what: "出现", value: newVars[name] });
      } else if (JSON.stringify(oldVars[name]) !== JSON.stringify(newVars[name])) {
        changes.push({ name: name, what: "会变成", value: newVars[name] });
      }
    });

    var shared = shareCount(newVars);
    var list = changes.slice(0, 6).map(function (item) {
      return '<div class="change"><span class="who">' + esc(item.name) + "</span>" +
             '<span class="what">' + item.what + "</span>" +
             "<span>" + valueHtml(item.value, shared) + "</span></div>";
    }).join("");

    body.innerHTML =
      '<div class="next-head">下一步' + verb + where + "</div>" +
      (list || '<p class="muted">变量不会有变化。</p>');
  }

  function highlightBlock(line) {
    var block = blockAt(line);
    all(".blk", $("blocks")).forEach(function (node) {
      var selected = block &&
        Number(node.dataset.start) === block.start &&
        Number(node.dataset.end) === block.end;
      node.classList.toggle("sel", !!selected);
    });
  }

  function updateButtons() {
    var last = (state.trace.steps || []).length - 1;
    $("btnFirst").disabled = $("btnPrev").disabled = state.i <= 0;
    $("btnNext").disabled = $("btnLast").disabled = state.i >= last;

    $("playIcon").innerHTML = state.playing
      ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>'
      : '<path d="M8 5v14l11-7z"/>';
  }

  // ------------------------------------------------------------------
  // 播放
  // ------------------------------------------------------------------

  function seek(index) {
    if (!state.trace) return;
    var steps = state.trace.steps || [];
    state.i = Math.max(0, Math.min(steps.length - 1, index));
    update();
  }

  function play() {
    if (!state.trace || state.playing) return;
    if (state.i >= (state.trace.steps || []).length - 1) state.i = 0;
    state.playing = true;
    updateButtons();
    tick();
  }

  function tick() {
    clearTimeout(state.timer);
    if (!state.playing) return;
    state.timer = setTimeout(function () {
      if (!state.playing) return;
      if (state.i >= (state.trace.steps || []).length - 1) { stop(); return; }
      state.i += 1;
      update();

      // 撞上断点就停下来
      var step = currentStep();
      if (step && hitBreakpoint(step)) {
        stop();
        toast("停在断点：第 " + step.line + " 行", 2400);
        return;
      }
      tick();
    }, state.speed);
  }

  function stop() {
    state.playing = false;
    clearTimeout(state.timer);
    if (state.trace) updateButtons();
  }

  function jumpBlock(direction) {
    if (!state.trace) return;
    var steps = state.trace.steps || [];
    var line = (steps[state.i] || {}).line || 0;
    var blocks = (state.trace.blocks || []).slice().sort(function (a, b) { return a.start - b.start; });
    var target = null;

    if (direction > 0) {
      for (var i = 0; i < blocks.length; i++) {
        if (blocks[i].start > line) { target = blocks[i]; break; }
      }
    } else {
      for (var j = blocks.length - 1; j >= 0; j--) {
        if (blocks[j].start < line) { target = blocks[j]; break; }
      }
    }
    if (!target) return;
    var index = state.lineToStep[target.start];
    if (index === undefined) index = firstStepInRange(target.start, target.end);
    if (index !== undefined) { stop(); seek(index); }
  }

  // ------------------------------------------------------------------
  // 标签页
  // ------------------------------------------------------------------

  var activeTab = "vars";
  var splitOn = false;

  function showTab(name) {
    // 分屏只服务「变量 + 输出」，点了别的页签就自动退出分屏
    if (splitOn && name !== "vars" && name !== "out") setSplit(false);

    activeTab = name;
    all(".tab").forEach(function (tab) {
      tab.classList.toggle("on", tab.dataset.tab === name);
    });
    all(".tab-body").forEach(function (body) { body.classList.remove("on"); });
    var pane = $("pane" + name.charAt(0).toUpperCase() + name.slice(1));
    if (pane) pane.classList.add("on");

    if (splitOn) {
      $("paneVars").classList.add("on");
      $("paneOut").classList.add("on");
    }
  }

  function setSplit(on) {
    splitOn = !!on;
    $("inspector").classList.toggle("split", splitOn);
    $("btnSplit").classList.toggle("on", splitOn);
    $("btnSplit").textContent = splitOn ? "退出分屏" : "上下分屏";
    $("hSplit").hidden = !splitOn;
    try { localStorage.setItem("codewalk-split", splitOn ? "1" : "0"); } catch (e) { /* 忽略 */ }

    if (splitOn) {
      showTab("vars");
    } else {
      showTab(activeTab === "out" ? "out" : activeTab);
    }
  }

  all(".tab").forEach(function (tab) {
    tab.addEventListener("click", function () { showTab(tab.dataset.tab); });
  });

  $("btnSplit").addEventListener("click", function (event) {
    event.stopPropagation();
    setSplit(!splitOn);
  });

  // 拖中间那条横线调整「输出」多高；双击恢复默认
  (function () {
    var dragging = false;
    var handle = $("hSplit");

    handle.addEventListener("pointerdown", function (event) {
      if (!splitOn) return;
      dragging = true;
      handle.classList.add("dragging");
      document.body.classList.add("resizing-rows");
      try { handle.setPointerCapture(event.pointerId); } catch (e) { /* 忽略 */ }
      event.preventDefault();
    });

    document.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      var rect = $("inspector").getBoundingClientRect();
      if (!rect.height) return;
      var pct = ((rect.bottom - event.clientY) / rect.height) * 100;
      pct = Math.max(14, Math.min(70, pct));
      $("inspector").style.setProperty("--out-h", pct.toFixed(1) + "%");
      event.preventDefault();
    });

    document.addEventListener("pointerup", function () {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove("dragging");
      document.body.classList.remove("resizing-rows");
      try {
        localStorage.setItem("codewalk-split-h",
          $("inspector").style.getPropertyValue("--out-h") || "");
      } catch (e) { /* 忽略 */ }
    });

    handle.addEventListener("dblclick", function () {
      $("inspector").style.removeProperty("--out-h");
      try { localStorage.removeItem("codewalk-split-h"); } catch (e) { /* 忽略 */ }
      toast("输出栏已恢复默认高度", 1800);
    });
  })();

  // 恢复上次的分屏选择
  (function () {
    try {
      var savedH = localStorage.getItem("codewalk-split-h");
      if (savedH) $("inspector").style.setProperty("--out-h", savedH);
      if (localStorage.getItem("codewalk-split") === "1") setSplit(true);
    } catch (e) { /* 忽略 */ }
  })();

  // ------------------------------------------------------------------
  // 文件载入
  // ------------------------------------------------------------------

  // 上次边跑边答的内容：用来给下一次预填，省得重敲
  var answerMemory = [];
  // 「程序输入」框里的内容是上次自动记下来的？记着它属于哪段代码 ——
  // 代码一改就不能再硬套旧输入，否则程序会读不到东西、也不再问人
  var stdinAuto = false;
  var stdinAutoCode = null;

  async function traceAndLoad(name, code, stdin) {
    var prefill = stdin !== undefined
      ? stdin
      : ($("stdinInput") ? $("stdinInput").value : "");

    // 只有「用户自己填的」或者「代码没改的自动记录」才直接当输入用；
    // 代码改了就走边跑边问（输入框里预填上次的答案，回车即用）。
    // 调用方显式传了 stdin（比如工作区里点「重新运行」），就当用户自己填的，照用。
    var explicit = stdin !== undefined;
    var stale = !explicit && stdinAuto && stdinAutoCode !== code;
    var usePrefill = !!prefill.trim() && !stale;
    var interactive = !usePrefill;
    var answers = [];
    var prompts = [];

    saveDraft(true, {
      name: name,
      language: /\.c$/i.test(name) ? "c" : "python",
      code: code,
      stdin: prefill,
    });   // 跑之前先落盘，免得改了一半关掉丢了
    // 先切到可视化界面，输入框就弹在这上面
    if (!stdin) beginRun(name, code);

    busy(true, "正在执行 " + name + " …");
    try {
      for (var round = 0; round < 40; round++) {
        var payload = { name: name, code: code };
        if (interactive) {
          payload.interactive = true;
          payload.answers = answers;
          payload.prompts = prompts;
        } else {
          payload.stdin = prefill;
        }

        var data = await api("/api/trace", payload);

        if (data.ok && data.awaiting_input) {
          busy(false);

          // 用「程序输入」直接喂的那种跑法，喂到一半没了：把已经填的当成答过的答案，
          // 从此改成边跑边问，剩下的接着问（不然程序会拿着半截输入算出乱七八糟的结果）
          if (!interactive) {
            interactive = true;
            answers = prefill.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
            if (answers.length === 1 && answers[0] === "") answers = [];
            prompts = answers.map(function () { return ""; });
          }

          prompts.push(data.awaiting_input.prompt || "");
          var answer = await askForInput(data.awaiting_input, answers.length);
          if (answer === null) {
            toast("已取消运行", 2200);
            return false;
          }

          // 点了「沿用上次」：把那组输入整体套上，接着往下跑
          if (typeof answer === "object" && answer && answer.reuse) {
            answers = answer.reuse.slice();
            prompts = answers.map(function () { return ""; });
            rememberAnswers(answers, code);
            busy(true, "正在执行 " + name + " …");
            continue;
          }
          answers.push(answer);
          rememberAnswers(answers, code);
          busy(true, "正在执行 " + name + " …");
          continue;
        }

        busy(false);
        if (!data.ok) {
          showFatal(data.error || {});
          return false;
        }
        loadTrace(data);
        return true;
      }

      busy(false);
      toast("需要输入的次数太多了，可以在「程序输入」里一次性填好", 5000);
      return false;
    } catch (error) {
      busy(false);
      toast("请求失败：" + error.message, 4000);
      return false;
    }
  }

  // 运行到需要输入的那一行时，在「变量」栏里就地提问
  var pendingInput = null;

  function askForInput(info, round) {
    return new Promise(function (resolve) {
      pendingInput = resolve;

      // 先把它停下那一刻的变量摆出来，边看边答
      if (info.snapshot) {
        try {
          var snap = info.snapshot;
          renderVars({
            kind: snap.kind || "line",
            vars: snap.vars || {},
            scope: snap.scope || snap.func || "<module>",
            outer: snap.outer,
            outer_scope: snap.outer_scope,
            globals: snap.globals,
            line: snap.line,
          }, null);
        } catch (e) { /* 快照画不出来就算了，不影响提问 */ }
      }

      $("inlineMeta").textContent =
        "第 " + (info.line || "?") + " 行 · 第 " + (round + 1) + " 次输入" +
        (info.language === "c" ? "（scanf）" : "（input）");

      var prompt = (info.prompt || "").trim();
      $("inlinePrompt").textContent = prompt;
      $("inlinePrompt").hidden = !prompt;

      $("inlineInput").hidden = false;
      showTab("vars");

      var box = $("inlineAnswer");
      box.value = "";
      // 上次这一问填过什么？预填进去，回车就能用，也能直接改
      var last = answerMemory[round];
      if (last !== undefined && last !== null && String(last).length) {
        box.value = String(last);
        $("inlineMeta").textContent += " · 上次填的是「" + String(last) + "」，回车直接用";
      }

      // 第一次提问时给两条明路：沿用上次的那组输入，或者自己输新的
      var remembered = (answerMemory || []).filter(function (item) {
        return item !== undefined && item !== null && String(item).length;
      });
      var canReuse = remembered.length > 0 && round === 0;
      $("inlineReuse").hidden = !canReuse;
      if (canReuse) {
        $("btnInlineReuse").textContent = "沿用上次（" + remembered.join(" / ") + "）";
        $("inlineReuseTip").textContent = "或者在上面输入新的数字";
      }

      setTimeout(function () { box.select(); box.focus(); }, 30);
    });
  }

  function resolveInput(value) {
    $("inlineInput").hidden = true;
    $("inlineReuse").hidden = true;
    if (pendingInput) {
      var done = pendingInput;
      pendingInput = null;
      done(value);
    }
  }

  // 边跑边答的输入要记下来：改完代码重跑就不用再一个字一个字敲一遍。
  // 写进「程序输入」那个框，下次直接走预填，还跟着草稿一起存盘。
  // 注意：代码改过之后不能拿旧输入硬当 stdin（会读空、也不再问人），
  // 只把它当成提问时的「默认答案」。
  function rememberAnswers(answers, owner_code) {
    var text = (answers || []).join("\n");
    answerMemory = (answers || []).slice();
    if ($("stdinInput")) $("stdinInput").value = text;
    if ($("wsStdin") && !$("wsStdin").hidden) $("wsStdin").value = text;
    stdinAuto = true;
    stdinAutoCode = owner_code || null;
    try { localStorage.setItem(STDIN_KEY, text); } catch (e) { /* 忽略 */ }
    try { syncStdinState(); } catch (e) { /* 忽略 */ }
    try { saveDraft(false); } catch (e) { /* 忽略 */ }
  }

  $("btnInlineOk").addEventListener("click", function () {
    resolveInput($("inlineAnswer").value);
  });
  $("btnInlineReuse").addEventListener("click", function () {
    var remembered = (answerMemory || []).filter(function (item) {
      return item !== undefined && item !== null && String(item).length;
    });
    if (!remembered.length) return;
    resolveInput({ reuse: remembered.slice() });
  });
  $("inlineAnswer").addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      resolveInput(this.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      resolveInput(null);
    }
  });

  function showFatal(info) {
    $("welcome").classList.add("hidden");
    $("workspace").hidden = false;
    $("transport").hidden = true;
    $("fileChip").hidden = true;
    // 上一次留下的「程序在等输入」别赖在这儿
    $("inlineInput").hidden = true;
    $("inlineReuse").hidden = true;
    pendingInput = null;

    // 清掉上一次的轨迹，否则方向键还会在旧数据上乱跳
    state.trace = null;
    state.i = 0;
    stop();
    $("code").innerHTML = "";
    $("vars").innerHTML = "";
    $("stack").innerHTML = "";
    $("output").innerHTML = "";
    $("blocks").innerHTML = "";
    $("readout").innerHTML = "";
    $("runStat").textContent = "";
    $("seek").max = "0";
    $("nextBody").innerHTML = "";
    $("intentBody").innerHTML = "";

    $("errCard").hidden = false;
    $("btnEdit").hidden = true;
    var hints = (info.hints || []).map(function (hint) { return "<li>" + esc(hint) + "</li>"; }).join("");
    $("errBody").innerHTML =
      '<div class="err-title">' + esc(info.title || "没能运行") + "</div>" +
      '<div class="err-cause">' + esc(info.cause || "") + "</div>" +
      (hints ? '<ul class="err-hints">' + hints + "</ul>" : "") +
      (info.raw ? '<div class="err-raw">' + esc(info.raw) + "</div>" : "");
    showTab("smart");
  }

  function decodeBytes(buffer) {
    // 先严格按 UTF-8 解码；失败再按 GB18030（记事本存的 ANSI 中文）
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch (e) {
      try {
        return new TextDecoder("gb18030").decode(buffer);
      } catch (e2) {
        return new TextDecoder("utf-8").decode(buffer);
      }
    }
  }

  function looksLikeC(text) {
    if (/#\s*include\s*[<"]/.test(text)) return true;
    if (/#\s*define\s+/.test(text)) return true;
    if (/\bint\s+main\s*\(/.test(text)) return true;
    if (/\bprintf\s*\(/.test(text)) return true;
    return false;
  }

  async function readFile(file) {
    if (!file) return;
    var name = file.name || "snippet.py";

    // 后台上限 2 MB，先在本地拦一下，给出人话提示
    if (file.size > 1.5 * 1024 * 1024) {
      toast("文件有 " + (file.size / 1024 / 1024).toFixed(1) + " MB，太大了，先精简一下", 4200);
      return;
    }

    var buffer;
    try {
      buffer = await file.arrayBuffer();
    } catch (error) {
      toast("这个文件读不出来：" + error.message, 4000);
      return;
    }

    var text = decodeBytes(buffer);
    if (text.indexOf("\u0000") !== -1) {
      toast("这看起来是二进制文件，不是源代码：" + name, 4000);
      return;
    }
    if (!text.trim()) {
      toast("文件是空的：" + name, 3000);
      return;
    }

    var lower = name.toLowerCase();
    var isC = /\.c$/.test(lower);
    if (!/\.(py|c)$/.test(lower)) {
      // 扩展名不认识：看内容判断，别直接拒绝
      isC = looksLikeC(text);
      name = isC ? "snippet.c" : "snippet.py";
      toast("已按" + (isC ? " C " : " Python ") + "解析：" + file.name, 3200);
    }

    fillEditor(text, isC ? "c" : "python");
    traceAndLoad(name, text);
  }

  $("btnOpen").addEventListener("click", function () { $("fileInput").click(); });
  $("btnPick").addEventListener("click", function () { $("fileInput").click(); });
  $("fileInput").addEventListener("change", function () {
    if (this.files && this.files[0]) readFile(this.files[0]);
    this.value = "";
  });

  $("btnCloseFile").addEventListener("click", function () {
    state.trace = null;
    $("workspace").hidden = true;
    $("transport").hidden = true;
    $("fileChip").hidden = true;
    $("btnEdit").hidden = true;
    $("welcome").classList.remove("hidden");
  });

  // 在可视化界面里直接改代码
  function openWsEdit(showStdin) {
    var trace = state.trace;
    if (!trace) return;
    $("wsCode").value = (trace.source || []).join("\n");
    $("wsStdin").value = $("stdinInput") ? $("stdinInput").value : "";

    // 语言跟着当前这份代码走，允许就地切换
    state.lang = trace.language === "c" ? "c" : "python";
    syncWsLang();

    $("wsEdit").hidden = false;
    $("codeScroll").hidden = true;
    $("codeHint").textContent = "改完点「重新运行」";
    $("btnEdit").hidden = true;
    $("transport").hidden = true;   // 编辑时先藏起上一轮的播放条

    if (showStdin) {
      $("wsStdin").hidden = false;
      $("wsStdinToggle").classList.add("on");
      $("wsStdin").focus();
    } else {
      $("wsCode").focus();
    }
  }

  function closeWsEdit() {
    $("wsEdit").hidden = true;
    $("codeScroll").hidden = false;
    $("codeHint").textContent = "点行号在多次执行间轮换";
    if (state.trace) {
      $("btnEdit").hidden = false;
      var steps = (state.trace.steps || []).length;
      $("transport").hidden = steps === 0;
    }
  }

  function runFromWsEdit() {
    var code = $("wsCode").value;
    alignLanguage(code);
    // 按当前语言取名字：别让 .py 里跑 C 代码
    var name = editorFileName();
    fname = name;
    var stdinText = $("wsStdin").value;

    // 两个输入框保持一致，回首页也不会丢
    if ($("stdinInput")) $("stdinInput").value = stdinText;
    try { localStorage.setItem(STDIN_KEY, stdinText); } catch (e) { /* ignore */ }
    syncStdinState();

    traceAndLoad(name, code, stdinText);
  }

  $("btnEdit").addEventListener("click", function () { openWsEdit(false); });
  $("btnWsCancel").addEventListener("click", function () { closeWsEdit(); });
  $("btnWsRun").addEventListener("click", function () { runFromWsEdit(); });
  $("wsStdinToggle").addEventListener("click", function () {
    var input = $("wsStdin");
    input.hidden = !input.hidden;
    this.classList.toggle("on", !input.hidden);
    if (!input.hidden) input.focus();
  });

  function syncWsLang() {
    all("#wsLang button").forEach(function (button) {
      button.classList.toggle("on", button.dataset.wslang === state.lang);
    });
  }

  all("#wsLang button").forEach(function (button) {
    button.addEventListener("click", function () {
      state.lang = button.dataset.wslang === "c" ? "c" : "python";
      // 文件名后缀跟着换，免得拿 .py 跑 C
      if (fname && !fname.toLowerCase().endsWith(state.lang === "c" ? ".c" : ".py")) {
        fname = state.lang === "c" ? "snippet.c" : "snippet.py";
      }
      syncWsLang();
      try { saveDraft(true); } catch (e) { /* ignore */ }
    });
  });
  $("wsCode").addEventListener("keydown", function (event) {
    if (event.key === "Tab") {
      event.preventDefault();
      document.execCommand("insertText", false, "    ");
    }
    // Ctrl+Enter 直接跑
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      runFromWsEdit();
    }
  });

  // 回到首页（编辑器入口），带着当前代码
  function backToEditor(focusStdin) {
    var trace = state.trace;
    if (trace) {
      fillEditor((trace.source || []).join("\n"), trace.language === "c" ? "c" : "python");
    }
    $("workspace").hidden = true;
    $("transport").hidden = true;
    $("fileChip").hidden = true;
    $("btnEdit").hidden = true;
    $("welcome").classList.remove("hidden");

    if (focusStdin) {
      toggleStdin(true);
      $("stdinInput").scrollIntoView({ block: "center" });
      toast("把程序要读的内容填进来，一行对应一次 input / scanf", 4200);
    } else {
      $("codeInput").focus();
    }
  }

  // 拖拽
  var dragDepth = 0;

  function resetDrag() {
    dragDepth = 0;
    $("dropVeil").classList.remove("on");
  }

  window.addEventListener("dragenter", function (event) {
    event.preventDefault();
    dragDepth += 1;
    $("dropVeil").classList.add("on");
  });
  window.addEventListener("dragover", function (event) { event.preventDefault(); });
  window.addEventListener("dragleave", function (event) {
    event.preventDefault();
    dragDepth -= 1;
    if (dragDepth <= 0) resetDrag();
  });
  window.addEventListener("dragend", resetDrag);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) resetDrag();
  });
  window.addEventListener("blur", function () {
    // 拖到别的窗口松手时不一定有 drop/dragend
    setTimeout(resetDrag, 300);
  });
  window.addEventListener("drop", function (event) {
    event.preventDefault();
    resetDrag();
    var files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) readFile(files[0]);
  });

  // ------------------------------------------------------------------
  // 示例
  // ------------------------------------------------------------------

  var TEMPLATES = {
    bubble: {
      lang: "python",
      label: "冒泡排序",
      name: "bubble.py",
      code: [
        "# 冒泡排序：外层每轮把最大的推到末尾",
        "xs = [5, 2, 9, 1, 7]",
        "",
        "for i in range(len(xs)):",
        "    for j in range(len(xs) - 1 - i):",
        "        if xs[j] > xs[j + 1]:",
        "            xs[j], xs[j + 1] = xs[j + 1], xs[j]",
        "",
        "print('排序后:', xs)"
      ].join("\n")
    },
    klass: {
      lang: "python",
      label: "类与别名",
      name: "dog.py",
      code: [
        "class Dog:",
        "    def __init__(self, name):",
        "        self.name = name",
        "        self.tricks = []",
        "",
        "    def learn(self, trick):",
        "        self.tricks.append(trick)",
        "",
        "",
        "wang = Dog('旺财')",
        "wang.learn('坐下')",
        "alias = wang.tricks      # 两个名字指向同一个列表",
        "alias.append('握手')",
        "print(wang.name, wang.tricks)"
      ].join("\n")
    },
    sum: {
      lang: "c",
      label: "数组求和",
      name: "sum.c",
      code: [
        "#include <stdio.h>",
        "",
        "int main(void) {",
        "    int xs[3] = {3, 1, 2};",
        "    int total = 0;",
        "",
        "    for (int i = 0; i < 3; i++) {",
        "        total += xs[i];",
        "        printf(\"i=%d total=%d\\n\", i, total);",
        "    }",
        "",
        "    printf(\"sum = %d\\n\", total);",
        "    return 0;",
        "}"
      ].join("\n")
    },
    error: {
      lang: "python",
      label: "会出错的代码",
      name: "average.py",
      code: [
        "def average(xs):",
        "    return sum(xs) / len(xs)",
        "",
        "data = [1, 2, 3]",
        "print('平均:', average(data))",
        "",
        "empty = []",
        "print('空列表的平均:', average(empty))"
      ].join("\n")
    },
    imports: {
      lang: "python",
      label: "导入模块与长列表",
      name: "imports.py",
      code: [
        "import math",
        "",
        "# 长列表默认折叠，模块只显示名字",
        "nums = list(range(12))",
        "squares = [x * x for x in nums]",
        "",
        "total = math.fsum(squares)",
        "print('平方和:', total)",
        "print('平方根:', math.sqrt(total))"
      ].join("\n")
    },

    fizzbuzz: {
      lang: "python",
      label: "FizzBuzz",
      name: "fizzbuzz.py",
      code: [
        "for i in range(1, 16):",
        "    if i % 15 == 0:",
        "        print('FizzBuzz')",
        "    elif i % 3 == 0:",
        "        print('Fizz')",
        "    elif i % 5 == 0:",
        "        print('Buzz')",
        "    else:",
        "        print(i)"
      ].join("\n")
    },

    dictcount: {
      lang: "python",
      label: "字典计数",
      name: "count.py",
      code: [
        "text = 'hello'",
        "count = {}",
        "for ch in text:",
        "    if ch != ' ':",
        "        count[ch] = count.get(ch, 0) + 1",
        "",
        "for ch, n in sorted(count.items()):",
        "    print(ch, n)"
      ].join("\n")
    },

    binary: {
      lang: "python",
      label: "二分查找",
      name: "search.py",
      code: [
        "def search(xs, x):",
        "    lo, hi = 0, len(xs) - 1",
        "    while lo <= hi:",
        "        mid = (lo + hi) // 2",
        "        if xs[mid] == x:",
        "            return mid",
        "        if xs[mid] < x:",
        "            lo = mid + 1",
        "        else:",
        "            hi = mid - 1",
        "    return -1",
        "",
        "print(search([2, 5, 8, 12, 16, 23, 38], 16))"
      ].join("\n")
    },

    tree: {
      lang: "python",
      label: "二叉树与递归",
      name: "tree.py",
      code: [
        "class Node:",
        "    def __init__(self, val, left=None, right=None):",
        "        self.val = val",
        "        self.left = left",
        "        self.right = right",
        "",
        "root = Node(1, Node(2, Node(4)), Node(3))",
        "",
        "def depth(node):",
        "    if node is None:",
        "        return 0",
        "    return 1 + max(depth(node.left), depth(node.right))",
        "",
        "print('深度', depth(root))"
      ].join("\n")
    },

    errors: {
      lang: "python",
      label: "异常处理",
      name: "except.py",
      code: [
        "for d in [2, 0, 5]:",
        "    try:",
        "        print(10 / d)",
        "    except ZeroDivisionError:",
        "        print('不能除以 0')"
      ].join("\n")
    },

    alias: {
      lang: "python",
      label: "两个名字一个列表",
      name: "alias.py",
      code: [
        "a = [1, 2, 3]",
        "b = a",
        "c = a[:]",
        "",
        "b.append(4)",
        "print('a =', a)",
        "print('c =', c)"
      ].join("\n")
    }
  };

  // 兼容旧的深链写法 ?sample=py|c|pyerr
  var SAMPLE_ALIAS = { py: "bubble", c: "sum", pyerr: "error" };

  // ------------------------------------------------------------------
  // 在线编辑器
  // ------------------------------------------------------------------

  function setLang(lang) {
    state.lang = lang;
    all("#langSeg button").forEach(function (button) {
      button.classList.toggle("on", button.dataset.lang === lang);
    });
    // 示例下拉只列当前语言的例子
    rebuildTemplates(lang);
    // 换语言后关键字表不同，重刷高亮
    if ($("editorHl") && $("codeInput").value) syncEditorHighlight();
    // 文件名后缀跟语言不符时丢掉，免得拿 .py 的名字跑 C 代码
    if (fname && !fname.toLowerCase().endsWith(lang === "c" ? ".c" : ".py")) fname = "";
    if (typeof saveDraft === "function") saveDraft(false);
  }

  function rebuildTemplates(lang) {
    var select = $("templateSel");
    if (!select) return;
    var html = '<option value="">示例…</option>';
    Object.keys(TEMPLATES).forEach(function (key) {
      var template = TEMPLATES[key];
      if (lang && template.lang !== lang) return;
      html += '<option value="' + key + '">' + esc(template.label || template.name) + "</option>";
    });
    select.innerHTML = html;
  }

  function fillEditor(code, lang) {
    var input = $("codeInput");
    input.value = code || "";
    if (lang) setLang(lang);
    syncGutter();
    syncEditorHighlight();
  }

  function syncEditorHighlight() {
    var overlay = $("editorHl");
    if (!overlay || !window.CWHighlight) return;
    var input = $("codeInput");
    var text = input.value;

    var html;
    try {
      var tokenLines = CWHighlight.lines(text, state.lang === "c" ? "c" : "python");
      html = tokenLines.map(function (tokens) {
        return CWHighlight.lineHtml(tokens);
      }).join("\n");
    } catch (e) {
      return;
    }

    // 末尾补一个换行，保证最后一行的空行也占位
    overlay.innerHTML = html + "\n";
    overlay.scrollTop = input.scrollTop;
    overlay.scrollLeft = input.scrollLeft;
  }

  function syncGutter() {
    var input = $("codeInput");
    var count = input.value.split("\n").length;
    var out = [];
    for (var i = 1; i <= count; i++) out.push(i);
    $("gutter").textContent = out.join("\n");
    $("gutter").scrollTop = input.scrollTop;
  }

  function editorFileName() {
    if (fname && fname.toLowerCase().endsWith(state.lang === "c" ? ".c" : ".py")) {
      return fname;
    }
    return state.lang === "c" ? "snippet.c" : "snippet.py";
  }

  function setEditorFileName(name) {
    if (name) fname = name;
  }

  // 一眼看出代码是哪门语言：只看「只有这门语言才会出现的写法」。
  // 上次跑过 C、这次贴进 Python，语言还停在 C 就会报「编译没通过」，太冤了。
  function looksLikeC(code) {
    return /#\s*include\s*</.test(code) ||
      /\bint\s+main\s*\(/.test(code) ||
      /\b(printf|scanf|getchar|puts)\s*\(/.test(code) ||
      /(^|\n)\s*#\s*define\s+\w+/.test(code) ||
      /\b(int|float|double|char|void)\s+\w+\s*(\[[^\]]*\])?\s*(=|;|,|\))/.test(code);
  }

  function looksLikePython(code) {
    if (/(^|\n)\s*(def|class)\s+\w+\s*(\(|:)/.test(code)) return true;
    if (/(^|\n)\s*(from\s+[\w.]+\s+import|import\s+[\w.]+)/.test(code)) return true;
    if (/(^|\n)\s*(for|while|if|elif|else|try|except|with|return)\b[^\n]*:\s*$/.test(code)) return true;
    if (/\b(print|input|len|range|sorted|enumerate|isinstance)\s*\(/.test(code)) return true;
    return false;
  }

  function detectiveLang(code) {
    var isC = looksLikeC(code);
    var isPy = looksLikePython(code);
    if (isC && !isPy) return "c";
    if (isPy && !isC) return "python";
    if (isC && isPy) return null;      // 两个都像：别自作主张
    return null;
  }

  // 语言明显不对时自动换过去，并告诉用户一声
  function alignLanguage(code) {
    var guess = detectiveLang(code);
    if (!guess || guess === state.lang) return;
    setLang(guess);
    toast("这段看着是 " + (guess === "c" ? "C" : "Python") + "，已按 " +
      (guess === "c" ? "C" : "Python") + " 运行", 3000);
  }

  function runFromEditor() {
    var code = $("codeInput").value;
    if (!code.trim()) {
      toast("先写点代码，或从「示例…」载入一个");
      return;
    }
    alignLanguage(code);
    traceAndLoad(editorFileName(), code);
  }

  $("codeInput").addEventListener("input", function () {
    syncGutter();
    syncEditorHighlight();
  });
  $("codeInput").addEventListener("scroll", function () {
    $("gutter").scrollTop = this.scrollTop;
    var overlay = $("editorHl");
    if (overlay) {
      overlay.scrollTop = this.scrollTop;
      overlay.scrollLeft = this.scrollLeft;
    }
  });
  $("codeInput").addEventListener("keydown", function (event) {
    // Tab 缩进：走 execCommand 才能进浏览器自己的撤销栈
    if (event.key === "Tab") {
      event.preventDefault();
      var before = this.value;
      var done = false;
      try {
        done = document.execCommand("insertText", false, "    ");
      } catch (e) {
        done = false;
      }
      if (!done || this.value === before) {
        var start = this.selectionStart;
        var end = this.selectionEnd;
        this.value = this.value.slice(0, start) + "    " + this.value.slice(end);
        this.selectionStart = this.selectionEnd = start + 4;
      }
      syncGutter();
      return;
    }
    // Ctrl+Enter 运行
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      runFromEditor();
    }
  });

  all("#langSeg button").forEach(function (button) {
    button.addEventListener("click", function () {
      setLang(button.dataset.lang);
    });
  });

  $("btnRunCode").addEventListener("click", runFromEditor);

  $("btnClearCode").addEventListener("click", function () {
    fillEditor("");
    $("codeInput").focus();
  });

  $("templateSel").addEventListener("change", function () {
    var template = TEMPLATES[this.value];
    if (template) fillEditor(template.code, template.lang);
    this.value = "";
  });

  // 程序输入（input / scanf 要读的内容）
  var STDIN_KEY = "codewalk-stdin";

  function syncStdinState() {
    var value = $("stdinInput").value;
    var lines = value ? value.replace(/\n$/, "").split("\n").length : 0;
    $("stdinCount").textContent = value.trim()
      ? lines + " 行已填写"
      : "未填写（程序要是用 input / scanf 就需要它）";
  }

  function toggleStdin(open) {
    var input = $("stdinInput");
    var show = open === undefined ? input.hidden : open;
    input.hidden = !show;
    $("stdinToggle").classList.toggle("open", show);
    if (show) input.focus();
  }

  $("stdinToggle").addEventListener("click", function () {
    toggleStdin($("stdinInput").hidden);
  });
  $("stdinInput").addEventListener("input", function () {
    // 用户自己动了这个框：以他填的为准，不再当成「上次自动记下来的」
    stdinAuto = false;
    stdinAutoCode = null;
    answerMemory = this.value.replace(/\n$/, "").split("\n").filter(function (line, i, arr) {
      return arr.length > 1 || line !== "";
    });
    syncStdinState();
    try { localStorage.setItem(STDIN_KEY, this.value); } catch (e) { /* ignore */ }
  });

  try {
    var savedStdin = localStorage.getItem(STDIN_KEY);
    if (savedStdin) {
      $("stdinInput").value = savedStdin;
      // 不知道它属于哪段代码，就当成「自动记下来的」：代码一改照样会问
      stdinAuto = true;
      stdinAutoCode = null;
      answerMemory = savedStdin.replace(/\n$/, "").split("\n");
    }
  } catch (e) { /* ignore */ }
  syncStdinState();

  // 关掉再打开，上次写的代码还在
  var draftTimer = null;
  var sharedCodeOpened = false;
  var draftSavedAt = 0;
  // 用户已经动过代码了：草稿晚到也别覆盖（异步恢复和手速会打架）
  var userTouchedCode = false;

  function currentDraft() {
    var onWorkspace = !$("workspace").hidden && !!state.trace;
    var editing = !$("wsEdit").hidden;

    var code;
    if (editing) code = $("wsCode").value;
    else if (onWorkspace) code = (state.trace.source || []).join("\n");
    else code = $("codeInput").value;

    var language = onWorkspace && state.trace.language
      ? state.trace.language
      : (state.lang === "c" ? "c" : "python");

    return {
      name: (state.trace && state.trace.file) || editorFileName(),
      language: language,
      code: code,
      stdin: $("stdinInput") ? $("stdinInput").value : "",
      file_id: state.fileId || "",
    };
  }

  function saveDraft(now, override) {
    var payload = override || currentDraft();
    if (!payload.code) return;

    function write() {
      draftTimer = null;
      draftSavedAt = Date.now();
      api("/api/draft", payload).catch(function () { /* 存不上就算了，不打扰用户 */ });
    }

    if (draftTimer) clearTimeout(draftTimer);
    if (now) return write();
    draftTimer = setTimeout(write, 800);
  }

  function restoreDraft() {
    return api("/api/draft").then(function (data) {
      if (sharedCodeOpened) return false;   // 分享链接优先
      // 用户已经开始打字了：别拿草稿把他刚写的盖掉
      if (userTouchedCode) return false;
      var draft = data && data.draft;
      if (!draft || !draft.code) return false;

      fillEditor(draft.code, draft.language === "c" ? "c" : "python");
      if (draft.stdin && $("stdinInput")) {
        $("stdinInput").value = draft.stdin;
        try { localStorage.setItem(STDIN_KEY, draft.stdin); } catch (e) { /* ignore */ }
        // 这份输入是跟着这段代码记下来的：代码一改就不再自动套用
        stdinAuto = true;
        stdinAutoCode = draft.code || null;
        answerMemory = draft.stdin.replace(/\n$/, "").split("\n");
        syncStdinState();
      }
      if (draft.name) setEditorFileName(draft.name);
      return true;
    }).catch(function () { return false; });
  }

  // 打字就存（延迟 0.8 秒），运行前再立刻存一次
  $("codeInput").addEventListener("input", function () {
    userTouchedCode = true;
    saveDraft(false);
  });
  $("wsCode").addEventListener("input", function () {
    userTouchedCode = true;
    saveDraft(false);
  });
  // 工作区里自己改过输入框：也算用户自己填的
  $("wsStdin").addEventListener("input", function () {
    stdinAuto = false;
    stdinAutoCode = null;
  });
  $("stdinInput").addEventListener("input", function () { saveDraft(false); });

  // 关窗口前也存一把
  window.addEventListener("beforeunload", function () {
    try {
      var payload = currentDraft();
      if (payload.code) {
        navigator.sendBeacon("/api/draft", new Blob([JSON.stringify(payload)],
          { type: "application/json" }));
      }
    } catch (e) { /* ignore */ }
  });

  restoreDraft().then(function (restored) {
    if (sharedCodeOpened) return;   // 分享链接优先，别被草稿盖掉
    if (!restored) fillEditor(TEMPLATES.bubble.code, TEMPLATES.bubble.lang);
    else toast("已恢复上次写的代码", 2200);
  });

  // ------------------------------------------------------------------
  // 播放控件事件
  // ------------------------------------------------------------------

  $("btnFirst").addEventListener("click", function () { stop(); seek(0); });
  $("btnPrev").addEventListener("click", function () { stop(); seek(state.i - 1); });
  $("btnNext").addEventListener("click", function () { stop(); seek(state.i + 1); });
  $("btnLast").addEventListener("click", function () {
    stop();
    seek((state.trace.steps || []).length - 1);
  });
  $("vizToggle").addEventListener("change", function () {
    try { localStorage.setItem("codewalk-viz", this.checked ? "1" : "0"); } catch (e) { /* ignore */ }
    update();
  });
  try {
    if (localStorage.getItem("codewalk-viz") === "0") $("vizToggle").checked = false;
  } catch (e) { /* ignore */ }

  $("btnPlay").addEventListener("click", function () { state.playing ? stop() : play(); });
  $("seek").addEventListener("input", function () { stop(); seek(Number(this.value)); });

  all(".speed button").forEach(function (button) {
    button.addEventListener("click", function () {
      all(".speed button").forEach(function (other) { other.classList.remove("on"); });
      button.classList.add("on");
      state.speed = Number(button.dataset.speed);
      if (state.playing) tick();
    });
  });

  document.addEventListener("keydown", function (event) {
    // 输入控件、按钮、折叠标题上不要抢按键（按钮本来就会响应空格/回车）
    if (event.target.closest &&
        event.target.closest("input, textarea, select, button, summary, a")) {
      return;
    }
    if (!state.trace) return;

    if (event.key === "ArrowLeft") { stop(); seek(state.i - 1); event.preventDefault(); }
    else if (event.key === "ArrowRight") { stop(); seek(state.i + 1); event.preventDefault(); }
    else if (event.key === "ArrowUp") { jumpBlock(-1); event.preventDefault(); }
    else if (event.key === "ArrowDown") { jumpBlock(1); event.preventDefault(); }
    else if (event.key === " ") { state.playing ? stop() : play(); event.preventDefault(); }
    else if (event.key === "Home") { stop(); seek(0); event.preventDefault(); }
    else if (event.key === "End") {
      stop();
      seek((state.trace.steps || []).length - 1);
      event.preventDefault();
    }
  });

  // ------------------------------------------------------------------
  // 我的代码（多文件）
  // ------------------------------------------------------------------

  function closeFiles() {
    $("filesModal").classList.remove("on");
  }

  function renderFiles(data) {
    var list = $("filesList");
    var files = (data && data.files) || [];
    state.fileId = data ? data.active : null;

    if (!files.length) {
      list.innerHTML = '<div class="files-empty">还没有保存过。写好代码点「把当前代码存起来」。</div>';
      return;
    }

    list.innerHTML = files.map(function (file) {
      var badge = file.language === "c" ? "C" : "PY";
      var when = file.updated ? new Date(file.updated * 1000) : null;
      var stamp = when
        ? (when.getMonth() + 1) + "/" + when.getDate() + " " +
          String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0")
        : "";
      return '<div class="file-row' + (file.id === state.fileId ? " active" : "") +
             '" data-id="' + esc(file.id) + '">' +
             '<span class="lang' + (file.language === "c" ? " c" : "") + '">' + badge + "</span>" +
             '<span class="file-name">' + esc(file.name) + "</span>" +
             '<span class="file-meta">' + esc(stamp) + "</span>" +
             '<button class="file-del" data-del="' + esc(file.id) + '" title="删除">×</button>' +
             "</div>";
    }).join("");

    all(".file-row", list).forEach(function (row) {
      row.addEventListener("click", function (event) {
        if (event.target.dataset.del) return;
        openFile(row.dataset.id);
      });
    });
    all(".file-del", list).forEach(function (button) {
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        removeFile(button.dataset.del);
      });
    });
  }

  function loadFiles() {
    return api("/api/files").then(function (data) {
      renderFiles(data);
      return data;
    }).catch(function () {
      renderFiles({ files: [] });
      return null;
    });
  }

  function openFile(id) {
    api("/api/files?id=" + encodeURIComponent(id)).then(function (data) {
      var file = data && data.file;
      if (!file) return;
      fillEditor(file.code || "", file.language === "c" ? "c" : "python");
      setEditorFileName(file.name);
      if (file.stdin && $("stdinInput")) {
        $("stdinInput").value = file.stdin;
        syncStdinState();
      }
      state.fileId = file.id;
      saveDraft(true, {
        name: file.name, language: file.language, code: file.code || "", stdin: file.stdin || "",
      });
      closeFiles();
      toast("打开：" + file.name, 2000);
    }).catch(function () {
      toast("打不开了，可能文件已被删除", 2600);
    });
  }

  function saveCurrentAs() {
    var payload = currentDraft();
    payload.action = "save";
    // 已经开着某一份就更新它，别每次又新建一份
    if (state.fileId) payload.id = state.fileId;
    if (!payload.code.trim()) {
      toast("先写点代码再存");
      return;
    }
    api("/api/files", payload).then(function (data) {
      renderFiles(data);
      if (data.file) {
        state.fileId = data.file.id;
        setEditorFileName(data.file.name);
      }
      toast("已存到「我的代码」", 2200);
    }).catch(function () {
      toast("保存失败", 2600);
    });
  }

  function newFile() {
    $("filesNew").hidden = false;
    var input = $("newFileName");
    input.value = "untitled.py";
    input.focus();
    input.select();
  }

  function createFile() {
    var clean = ($("newFileName").value || "untitled").trim() || "untitled";
    if (!/\.(py|c)$/i.test(clean)) clean += ".py";

    api("/api/files", { action: "new", name: clean }).then(function (data) {
      renderFiles(data);
      if (data.file) {
        state.fileId = data.file.id;
        fillEditor("", clean.toLowerCase().endsWith(".c") ? "c" : "python");
        setEditorFileName(clean);
        saveDraft(true);
        $("filesNew").hidden = true;
        closeFiles();
      }
    });
  }

  function removeFile(id) {
    api("/api/files", { action: "delete", id: id }).then(function (data) {
      if (state.fileId === id) state.fileId = null;
      renderFiles(data);
      toast("已删除", 1800);
    });
  }

  $("btnFiles").addEventListener("click", function () {
    loadFiles().then(function () { $("filesModal").classList.add("on"); });
  });
  $("btnFilesClose").addEventListener("click", closeFiles);
  $("btnFileSaveAs").addEventListener("click", saveCurrentAs);
  $("btnFileNew").addEventListener("click", newFile);
  $("btnNewOk").addEventListener("click", createFile);
  $("newFileName").addEventListener("keydown", function (event) {
    if (event.key === "Enter") { event.preventDefault(); createFile(); }
    if (event.key === "Escape") { event.preventDefault(); $("filesNew").hidden = true; }
  });
  $("filesModal").addEventListener("click", function (event) {
    if (event.target === this) closeFiles();
  });

  // ------------------------------------------------------------------
  // 搜索跳转：跳到「某变量等于某值」的那一步
  // ------------------------------------------------------------------

  function nodeText(node) {
    if (!node) return "";
    if (node.v === undefined) return "";
    if (typeof node.v === "string") return node.v;
    if (Array.isArray(node.v)) {
      return node.v.map(function (item) {
        return Array.isArray(item) ? nodeText(item[1] || item[0]) : nodeText(item);
      }).join(" ");
    }
    return String(node.v);
  }

  function parseQuery(text) {
    var query = (text || "").trim();
    if (!query) return null;

    var outputMatch = query.match(/^(输出|out|print)\s*[:：=]?\s*(.+)$/i);
    if (outputMatch) return { kind: "output", value: outputMatch[2].trim() };

    var match = query.match(/^([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5\[\].]*)\s*(?:==|=|变成|是)\s*(.+)$/);
    if (match) return { kind: "var", name: match[1], value: match[2].trim() };

    // 「i 2」这种空格分隔的也认
    var loose = query.match(/^([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5\[\].]*)\s+(.+)$/);
    if (loose) return { kind: "var", name: loose[1], value: loose[2].trim() };

    return { kind: "raw", value: query };
  }

  function findStep(query) {
    var steps = state.trace.steps || [];
    var plan = parseQuery(query);
    if (!plan) return -1;

    for (var index = 0; index < steps.length; index++) {
      var step = steps[index];

      if (plan.kind === "output") {
        var text = (step.output || "").toString();
        if (text.indexOf(plan.value) !== -1) return index;
        continue;
      }

      var map = stepVarMap(step);
      if (plan.kind === "var") {
        var node = map[plan.name];
        if (!node) continue;
        var rendered = nodeText(node);
        if (rendered === plan.value || rendered.indexOf(plan.value) !== -1) return index;
        continue;
      }

      // 直接给值：任意变量命中就算
      var hit = Object.keys(map).some(function (name) {
        return nodeText(map[name]).indexOf(plan.value) !== -1;
      });
      if (hit) return index;
    }
    return -1;
  }

  function openFind() {
    $("findBar").hidden = false;
    var input = $("findInput");
    input.focus();
    input.select();
  }

  function runFind() {
    var query = $("findInput").value;
    if (!state.trace) return;
    var index = findStep(query);
    if (index === -1) {
      toast("没找到符合「" + query + "」的步骤", 2600);
      return;
    }
    stop();
    seek(index);
    toast("跳到第 " + (index + 1) + " 步", 1800);
  }

  $("btnFind").addEventListener("click", openFind);
  $("btnFindGo").addEventListener("click", runFind);
  $("btnFindClose").addEventListener("click", function () { $("findBar").hidden = true; });
  $("findInput").addEventListener("keydown", function (event) {
    if (event.key === "Enter") { event.preventDefault(); runFind(); }
    if (event.key === "Escape") { event.preventDefault(); $("findBar").hidden = true; }
  });

  // ------------------------------------------------------------------
  // 断点（Alt + 点行号）
  // ------------------------------------------------------------------

  function toggleBreakpoint(line, condition) {
    var index = -1;
    state.breakpoints.forEach(function (item, i) { if (item.line === line) index = i; });

    if (index !== -1) {
      if (condition === undefined) state.breakpoints.splice(index, 1);
      else state.breakpoints[index].condition = condition;
    } else {
      state.breakpoints.push({ line: line, condition: condition || "" });
    }
    renderBreakpoints();
  }

  function renderBreakpoints() {
    all(".row.bp", $("code")).forEach(function (row) { row.classList.remove("bp"); });
    state.breakpoints.forEach(function (item) {
      var row = el('.row[data-line="' + item.line + '"]', $("code"));
      if (row) {
        row.classList.add("bp");
        if (item.condition) row.dataset.bpCond = item.condition;
      }
    });
  }

  function conditionPass(step, condition) {
    if (!condition) return true;
    var plan = parseQuery(condition);
    if (!plan || plan.kind !== "var") return true;
    var map = stepVarMap(step);
    var node = map[plan.name];
    if (!node) return false;

    var text = nodeText(node);
    var valueMatch = plan.value.match(/^([<>=!]+)?\s*(.+)$/);
    var op = valueMatch && valueMatch[1] ? valueMatch[1] : "==";
    var target = valueMatch ? valueMatch[2].trim() : plan.value;

    var actual = Number(text);
    var want = Number(target);
    if (!isNaN(actual) && !isNaN(want)) {
      if (op === ">") return actual > want;
      if (op === "<") return actual < want;
      if (op === ">=") return actual >= want;
      if (op === "<=") return actual <= want;
      if (op === "!=") return actual !== want;
      return actual === want;
    }
    if (op === "!=") return text !== target;
    return text === target || text.indexOf(target) !== -1;
  }

  function hitBreakpoint(step) {
    return state.breakpoints.some(function (item) {
      return item.line === step.line && conditionPass(step, item.condition);
    });
  }
  // ------------------------------------------------------------------
  // 盲猜输出：先猜后跑，自动对答案
  // ------------------------------------------------------------------

  function normalizeOutput(text) {
    return (text || "").replace(/\r\n/g, "\n").replace(/\s+$/g, "").trim();
  }

  function openGuess() {
    $("guessModal").classList.add("on");
    var box = $("guessText");
    box.value = "";
    setTimeout(function () { box.focus(); }, 40);
  }

  function closeGuess() {
    $("guessModal").classList.remove("on");
  }

  function submitGuess(text) {
    state.pendingGuess = text;
    closeGuess();
    runFromEditor();
  }

  function reportGuess(trace) {
    var guess = state.pendingGuess;
    state.pendingGuess = null;
    if (guess === undefined || guess === null) return;

    var actual = (trace.output || []).map(function (chunk) { return chunk[1]; }).join("");
    var guessText = normalizeOutput(guess);
    var actualText = normalizeOutput(actual);

    if (!guessText) {
      toast("没猜也没关系，下次试试", 2000);
      return;
    }

    var box = $("guessResult");
    if (box) {
      if (guessText === actualText) {
        box.className = "guess-result ok";
        box.textContent = "猜对了！输出就是你想的那样。";
      } else {
        box.className = "guess-result bad";
        box.textContent = "差一点。你猜的是：" + (guessText.slice(0, 80) || "（空）") +
          "；实际输出：" + (actualText.slice(0, 120) || "（空）");
      }
      box.hidden = false;
    }
  }

  $("btnGuess").addEventListener("click", openGuess);
  $("btnGuessClose").addEventListener("click", closeGuess);
  $("btnGuessSkip").addEventListener("click", function () { submitGuess(""); });
  $("btnGuessRun").addEventListener("click", function () { submitGuess($("guessText").value); });
  $("guessModal").addEventListener("click", function (event) {
    if (event.target === this) closeGuess();
  });

  // ------------------------------------------------------------------
  // 两次运行对比
  // ------------------------------------------------------------------

  function runSummary(trace) {
    var steps = trace.steps || [];
    var output = (trace.output || []).map(function (chunk) { return chunk[1]; }).join("");
    return {
      steps: steps.length,
      output: normalizeOutput(output),
      error: (trace.error || {}).title || (trace.error || {}).type || "",
      code: (trace.source || []).join("\n"),
    };
  }

  function summarizeDiff(prev, now) {
    if (!prev) return "";
    var parts = [];

    var delta = now.steps - prev.steps;
    if (delta !== 0) parts.push("步数 " + prev.steps + " → " + now.steps +
      "（" + (delta > 0 ? "+" : "") + delta + "）");

    if (prev.output !== now.output) {
      var before = prev.output ? prev.output.split("\n") : [];
      var after = now.output ? now.output.split("\n") : [];
      var added = after.filter(function (line) { return before.indexOf(line) === -1; }).length;
      var removed = before.filter(function (line) { return after.indexOf(line) === -1; }).length;
      parts.push("输出变了（+" + added + " / -" + removed + " 行）");
    }

    if (prev.error !== now.error) {
      parts.push("异常：" + (prev.error || "无") + " → " + (now.error || "无"));
    }

    if (!parts.length) return "和上次一样";
    return parts.join(" · ");
  }

  function compareWithLast(trace) {
    var now = runSummary(trace);
    var diff = summarizeDiff(state.lastRun, now);
    state.lastRun = now;

    var box = $("runDiff");
    if (!box) return;
    if (!diff) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = "对比上次：" + diff;
  }

  // ------------------------------------------------------------------
  // 导出单文件 HTML
  // ------------------------------------------------------------------

  function buildExportHtml(trace) {
    var payload = JSON.stringify({
      source: trace.source || [],
      steps: (trace.steps || []).map(function (step) {
        return { line: step.line, kind: step.kind, vars: step.vars || {}, stack: step.stack || [] };
      }),
      output: trace.output || [],
      language: trace.language || "python",
      file: trace.file || "snippet.py",
    }).replace(/</g, "\\u003c");

    return "<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"utf-8\">\n" +
      "<title>codewalk 回放 · " + (trace.file || "snippet") + "</title>\n<style>\n" +
      "body{margin:0;padding:20px;font:14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;" +
      "background:#f6f7f9;color:#1f2430}" +
      ".wrap{max-width:960px;margin:0 auto;display:grid;grid-template-columns:1.4fr 1fr;gap:14px}" +
      ".card{background:#fff;border:1px solid #e6e8ec;border-radius:12px;padding:14px}" +
      "h1{font-size:15px;margin:0 0 10px}" +
      ".code{font:12.5px/1.75 ui-monospace,Consolas,monospace;white-space:pre;overflow:auto;max-height:70vh}" +
      ".row{display:flex;gap:12px;padding:0 6px;border-radius:5px}" +
      ".row.cur{background:#fff4d6;box-shadow:inset 3px 0 0 #f0a020}" +
      ".ln{width:34px;text-align:right;color:#9aa3b2;flex:0 0 auto}" +
      ".vars{font:12.5px/1.9 ui-monospace,Consolas,monospace}" +
      ".vars div{display:flex;gap:10px}.vars b{color:#2f6feb;font-weight:600}" +
      ".bar{display:flex;gap:8px;align-items:center;margin:10px 0}" +
      "button{padding:5px 12px;border:1px solid #d7dbe2;background:#fff;border-radius:7px;cursor:pointer}" +
      "button:hover{border-color:#2f6feb;color:#2f6feb}" +
      "pre{background:#0f1420;color:#e6eaf2;padding:10px;border-radius:10px;overflow:auto;max-height:32vh;" +
      "font:12.5px/1.7 ui-monospace,Consolas,monospace}" +
      "</style>\n</head>\n<body>\n<div class=\"wrap\">\n" +
      "  <div class=\"card\"><h1 id=\"title\"></h1><div class=\"bar\">" +
      "<button onclick=\"go(-1)\">← 上一步</button>" +
      "<button onclick=\"go(1)\">下一步 →</button>" +
      "<span id=\"pos\"></span></div><div class=\"code\" id=\"code\"></div></div>\n" +
      "  <div>\n    <div class=\"card\"><h1>变量</h1><div class=\"vars\" id=\"vars\"></div></div>\n" +
      "    <div class=\"card\" style=\"margin-top:14px\"><h1>输出</h1><pre id=\"out\"></pre></div>\n  </div>\n" +
      "</div>\n<script>\nvar D=" + payload + ";\n" +
      "var i=0;\n" +
      "function esc(s){return String(s).replace(/[&<>]/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]})}\n" +
      "function val(n){if(!n)return '';if(n.v!==undefined&&typeof n.v!=='object')return String(n.v);\n" +
      "if(Array.isArray(n.v))return '['+n.v.map(function(x){return Array.isArray(x)?val(x[1]):val(x)}).join(', ')+']';\n" +
      "return n.cls||'…'}\n" +
      "function draw(){var s=D.steps[i]||{line:1,vars:{}};\n" +
      "document.getElementById('title').textContent=D.file;\n" +
      "document.getElementById('pos').textContent='第 '+(i+1)+' / '+D.steps.length+' 步 · 第 '+s.line+' 行';\n" +
      "var html='';D.source.forEach(function(line,idx){var n=idx+1;\n" +
      "html+='<div class=\"row'+(n===s.line?' cur':'')+'\"><span class=\"ln\">'+n+'</span><span>'+esc(line||' ')+'</span></div>'});\n" +
      "document.getElementById('code').innerHTML=html;\n" +
      "var keys=Object.keys(s.vars||{});document.getElementById('vars').innerHTML=keys.length?keys.map(function(k){\n" +
      "return '<div><b>'+esc(k)+'</b><span>'+esc(val(s.vars[k]))+'</span></div>'}).join(''):'<div>（还没有变量）</div>';\n" +
      "var out='';D.output.forEach(function(c){if(c[0]<=i)out+=c[1]});document.getElementById('out').textContent=out||'（还没有输出）'}\n" +
      "function go(d){i=Math.max(0,Math.min(D.steps.length-1,i+d));draw()}\n" +
      "document.addEventListener('keydown',function(e){if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)});\n" +
      "draw();\n</script>\n</body>\n</html>";
  }

  function exportHtml() {
    if (!state.trace || !(state.trace.steps || []).length) {
      toast("先运行一次再导出", 2200);
      return;
    }
    var html = buildExportHtml(state.trace);
    var blob = new Blob([html], { type: "text/html;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = ((state.trace.file || "codewalk").replace(/\.[^.]+$/, "")) + "-回放.html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast("已导出，双击就能离线单步看", 3000);
  }

  $("btnExport").addEventListener("click", exportHtml);

  // 方便排查 / 测试：拿到当前轨迹对应的导出内容
  window.__cwExport = function () {
    return state.trace ? buildExportHtml(state.trace) : "";
  };

  // ------------------------------------------------------------------
  // 逐步解说：让本地模型给每一步写一句人话
  // ------------------------------------------------------------------

  function briefVars(step) {
    var map = stepVarMap(step);
    var parts = [];
    Object.keys(map).forEach(function (name) {
      if (name.startsWith("__")) return;
      var node = map[name];
      var text = nodeText(node);
      if (text.length > 18) text = text.slice(0, 18) + "…";
      parts.push(name + "=" + text);
    });
    return parts.slice(0, 5).join(", ");
  }

  function narrationKey() {
    return (state.trace && state.trace.file || "") + ":" + (state.trace && (state.trace.source || []).join("\n").length);
  }

  function loadNarratePref() {
    try {
      state.narrate = localStorage.getItem("codewalk-narrate") === "1";
    } catch (e) { /* ignore */ }
  }

  function ensureNarration() {
    if (!state.narrate || !state.trace) return;

    var steps = state.trace.steps || [];
    var current = state.i;
    if (Object.prototype.hasOwnProperty.call(state.notes, current)) return;

    // 从当前位置往后收集还没解说的步骤
    var batch = [];
    for (var index = current; index < steps.length && batch.length < 10; index++) {
      if (Object.prototype.hasOwnProperty.call(state.notes, index)) continue;
      var step = steps[index];
      if (step.kind !== "line") continue;
      batch.push({
        i: index,
        line: step.line,
        code: ((state.trace.source || [])[step.line - 1] || "").trim(),
        vars: briefVars(step),
      });
    }
    if (!batch.length) return;

    var key = narrationKey();
    if (state.narratePending === key) return;

    state.narratePending = key;
    renderNarration();

    api("/api/narrate", {
      language: state.trace.language || "python",
      source: (state.trace.source || []).join("\n"),
      steps: batch,
    }).then(function (reply) {
      if (narrationKey() !== key) return;
      if (!reply.ok) {
        state.narrateDead = key;
        toast(reply.error || "解说没生成出来", 4000);
        return;
      }
      Object.keys(reply.notes || {}).forEach(function (stepIndex) {
        state.notes[Number(stepIndex)] = reply.notes[stepIndex];
      });
    }).catch(function (error) {
      state.narrateDead = key;
      toast("解说失败：" + error.message, 4000);
    }).then(function () {
      if (state.narratePending === key) state.narratePending = null;
      renderNarration();
    });
  }

  function renderNarration() {
    var bar = $("narrateBar");
    if (!bar) return;
    bar.hidden = !state.narrate;
    if (!state.narrate) return;

    var text = state.notes[state.i];
    if (text) {
      $("nbText").textContent = text;
      bar.classList.remove("pending");
      return;
    }

    if (state.narratePending) {
      $("nbText").textContent = "让本地模型想想这一步在干什么…";
      bar.classList.add("pending");
      return;
    }

    bar.classList.remove("pending");
    $("nbText").textContent = state.narrateDead ? "（这一步没有解说）" : "「" + "还没生成" + "」";
  }

  function toggleNarrate() {
    if (!state.trace) return;
    state.narrate = !state.narrate;
    state.narrateDead = null;
    try { localStorage.setItem("codewalk-narrate", state.narrate ? "1" : "0"); } catch (e) { /* ignore */ }
    $("btnNarrate").classList.toggle("on", state.narrate);
    renderNarration();
    ensureNarration();
  }

  $("btnNarrate").addEventListener("click", toggleNarrate);

  // ------------------------------------------------------------------
  // 分享链接 / 全屏
  // ------------------------------------------------------------------
  function encodeCode(text) {
    try {
      return btoa(unescape(encodeURIComponent(text)));
    } catch (e) {
      return "";
    }
  }

  function decodeCode(text) {
    try {
      return decodeURIComponent(escape(atob(text)));
    } catch (e) {
      return "";
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy") ? resolve() : reject(new Error("复制失败"));
      } catch (error) {
        reject(error);
      } finally {
        area.remove();
      }
    });
  }

  $("btnShare").addEventListener("click", function () {
    var code = currentDraft().code;
    if (!code.trim()) {
      toast("先写点代码再分享");
      return;
    }
    var language = currentDraft().language;
    var url = location.origin + "/?code=" + encodeURIComponent(encodeCode(code)) +
              "&lang=" + (language === "c" ? "c" : "py");
    copyText(url).then(function () {
      toast("链接已复制，打开就是这段代码", 3000);
    }).catch(function () {
      toast("复制失败，浏览器不允许访问剪贴板", 3000);
    });
  });

  $("btnFull").addEventListener("click", function () {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen();
    }
  });

  // ------------------------------------------------------------------
  // 编辑器增强：括号配对、自动缩进、补全
  // ------------------------------------------------------------------

  var PAIRS = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'" };

  var WORDS = {
    python: ["def", "class", "return", "if", "elif", "else", "for", "while", "in",
             "not", "and", "or", "try", "except", "finally", "import", "from", "as",
             "with", "lambda", "yield", "global", "assert", "del", "raise", "pass",
             "break", "continue", "None", "True", "False", "print", "input", "len",
             "range", "int", "str", "list", "dict", "set", "sum", "min", "max",
             "sorted", "enumerate", "zip", "abs", "round", "open", "append"],
    c: ["int", "char", "float", "double", "void", "return", "if", "else", "for",
        "while", "do", "switch", "case", "break", "continue", "struct", "typedef",
        "sizeof", "malloc", "free", "printf", "scanf", "include", "define", "NULL",
        "const", "unsigned", "long", "short", "static", "extern", "main", "string"],
  };

  var suggestBox = null;
  var suggestState = { items: [], index: 0, area: null, start: 0 };

  function areaLanguage(area) {
    if (area.id === "codeInput") return state.lang === "c" ? "c" : "python";
    return state.trace && state.trace.language === "c" ? "c" : "python";
  }

  function caretPoint(area) {
    var mirror = document.createElement("div");
    var style = getComputedStyle(area);
    ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing",
     "paddingTop", "paddingLeft", "borderWidth", "whiteSpace", "wordWrap"].forEach(function (name) {
      mirror.style[name] = style[name];
    });
    mirror.style.position = "fixed";
    mirror.style.visibility = "hidden";
    mirror.style.top = "0";
    mirror.style.left = "0";
    mirror.style.whiteSpace = "pre-wrap";
    mirror.style.wordWrap = "break-word";
    mirror.style.width = area.clientWidth + "px";
    mirror.textContent = area.value.slice(0, area.selectionStart);

    var marker = document.createElement("span");
    marker.textContent = "\u200b";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);

    var box = marker.getBoundingClientRect();
    var areaBox = area.getBoundingClientRect();
    mirror.remove();

    return {
      left: areaBox.left + (box.left - areaBox.left) - area.scrollLeft,
      top: areaBox.top + (box.top - areaBox.top) - area.scrollTop + parseFloat(style.lineHeight || 18),
    };
  }

  function hideSuggest() {
    if (suggestBox) suggestBox.hidden = true;
    suggestState.items = [];
    suggestState.area = null;
  }

  function showSuggest(area, prefix, start) {
    if (!suggestBox) {
      suggestBox = document.createElement("div");
      suggestBox.className = "suggest";
      suggestBox.hidden = true;
      document.body.appendChild(suggestBox);
    }

    var words = WORDS[areaLanguage(area)] || [];
    var matches = words.filter(function (word) { return word.indexOf(prefix) === 0 && word !== prefix; });
    if (!matches.length) { hideSuggest(); return; }

    suggestState = { items: matches.slice(0, 8), index: 0, area: area, start: start };

    suggestBox.innerHTML = suggestState.items.map(function (word, index) {
      return '<div class="suggest-item' + (index === 0 ? " on" : "") + '" data-word="' +
             esc(word) + '">' + esc(word) + "</div>";
    }).join("");

    var point = caretPoint(area);
    suggestBox.style.left = point.left + "px";
    suggestBox.style.top = (point.top + 2) + "px";
    suggestBox.hidden = false;

    all(".suggest-item", suggestBox).forEach(function (node, index) {
      node.addEventListener("mousedown", function (event) {
        event.preventDefault();
        suggestState.index = index;
        acceptSuggest();
      });
    });
  }

  function acceptSuggest() {
    var area = suggestState.area;
    if (!area || !suggestState.items.length) return;

    var word = suggestState.items[suggestState.index];
    var caret = area.selectionStart;
    var start = suggestState.start;
    area.setRangeText(word, start, caret, "end");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    hideSuggest();
  }

  function onEditorKeyDown(event) {
    var area = event.target;
    if (!area || (area.id !== "codeInput" && area.id !== "wsCode")) return;
    var key = event.key;

    // 补全列表打开时的方向键 / 回车
    if (suggestBox && !suggestBox.hidden) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        var delta = key === "ArrowDown" ? 1 : -1;
        suggestState.index = (suggestState.index + delta + suggestState.items.length) % suggestState.items.length;
        all(".suggest-item", suggestBox).forEach(function (node, index) {
          node.classList.toggle("on", index === suggestState.index);
        });
        return;
      }
      if (key === "Enter" || key === "Tab") {
        event.preventDefault();
        acceptSuggest();
        return;
      }
      if (key === "Escape") {
        event.preventDefault();
        hideSuggest();
        return;
      }
    }

    // 括号 / 引号自动配对
    if (PAIRS[key] && !event.ctrlKey && !event.metaKey && !event.altKey) {
      var start = area.selectionStart;
      var end = area.selectionEnd;
      if (start !== end) {
        event.preventDefault();
        var picked = area.value.slice(start, end);
        area.setRangeText(key + picked + PAIRS[key], start, end, "select");
        return;
      }
      // 引号在已有同一字符后面时不重复插
      if ((key === '"' || key === "'") && area.value[start] === key) {
        event.preventDefault();
        area.setSelectionRange(start + 1, start + 1);
        return;
      }
      event.preventDefault();
      area.setRangeText(key + PAIRS[key], start, start, "end");
      area.setSelectionRange(start + 1, start + 1);
      return;
    }

    // 退格删除成对括号
    if (key === "Backspace") {
      var pos = area.selectionStart;
      if (pos === area.selectionEnd && pos > 0) {
        var before = area.value[pos - 1];
        var after = area.value[pos];
        if (PAIRS[before] && PAIRS[before] === after) {
          event.preventDefault();
          area.setRangeText("", pos - 1, pos + 1, "end");
          return;
        }
      }
    }

    // 回车自动缩进
    if (key === "Enter" && !event.ctrlKey && !event.metaKey) {
      var caret = area.selectionStart;
      var lineStart = area.value.lastIndexOf("\n", caret - 1) + 1;
      var line = area.value.slice(lineStart, caret);
      var indent = (line.match(/^[ \t]*/) || [""])[0];
      var previous = line.trimEnd();
      var extra = "";

      if (areaLanguage(area) === "python" && previous.endsWith(":")) extra = "    ";
      if (areaLanguage(area) === "c" && previous.endsWith("{")) extra = "    ";

      if (!indent && !extra) return;   // 没有缩进就交给浏览器
      event.preventDefault();
      area.setRangeText("\n" + indent + extra, caret, area.selectionEnd, "end");
      return;
    }
  }

  function onEditorInput(event) {
    var area = event.target;
    if (!area || (area.id !== "codeInput" && area.id !== "wsCode")) return;

    var caret = area.selectionStart;
    var text = area.value.slice(0, caret);
    var match = text.match(/[A-Za-z_][A-Za-z0-9_]*$/);
    if (!match) { hideSuggest(); return; }

    var prefix = match[0];
    if (prefix.length < 2) { hideSuggest(); return; }
    showSuggest(area, prefix, caret - prefix.length);
  }

  document.addEventListener("keydown", onEditorKeyDown, true);
  document.addEventListener("input", onEditorInput, true);

  // ------------------------------------------------------------------
  // 快捷键：Ctrl+Enter 运行、Ctrl+/ 注释
  // ------------------------------------------------------------------

  function toggleComment(area) {
    var start = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
    var end = area.value.indexOf("\n", area.selectionEnd);
    if (end === -1) end = area.value.length;

    var block = area.value.slice(start, end);
    var prefix = (state.lang === "c" && !$("wsEdit").hidden) || /\.c$/i.test(editorFileName()) ? "// " : "# ";
    if ($("workspace").hidden === false && state.trace && state.trace.language === "c") prefix = "// ";

    var lines = block.split("\n");
    var allCommented = lines.every(function (line) {
      return !line.trim() || line.trimStart().indexOf(prefix.trim()) === 0;
    });

    var changed = lines.map(function (line) {
      if (!line.trim()) return line;
      if (allCommented) {
        var indent = line.length - line.trimStart().length;
        var body = line.slice(indent);
        return line.slice(0, indent) + body.replace(/^(\/\/|#)\s?/, "");
      }
      return prefix + line;
    }).join("\n");

    area.setRangeText(changed, start, end, "select");
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }

  document.addEventListener("keydown", function (event) {
    var area = event.target;
    var inCode = area && (area.id === "codeInput" || area.id === "wsCode");

    // Ctrl+F 打开搜索跳转
    if ((event.ctrlKey || event.metaKey) && event.key === "f" && state.trace) {
      event.preventDefault();
      openFind();
      return;
    }

    // Ctrl+/ 注释当前行
    if (inCode && (event.ctrlKey || event.metaKey) && event.key === "/") {
      event.preventDefault();
      toggleComment(area);
      return;
    }

    // Ctrl+Enter 运行
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      if (area && area.id === "wsCode") {
        event.preventDefault();
        runFromWsEdit();
        return;
      }
      if (!$("welcome").classList.contains("hidden")) {
        event.preventDefault();
        runFromEditor();
        return;
      }
    }
  });

  // ------------------------------------------------------------------
  // 设置与模型
  // ------------------------------------------------------------------

  function openSettings() {
    $("modal").classList.add("on");
    $("modalMsg").textContent = "";
    $("modalMsg").className = "modal-msg";
  }

  $("btnSettings").addEventListener("click", openSettings);
  $("btnCloseModal").addEventListener("click", function () { $("modal").classList.remove("on"); });
  $("modal").addEventListener("click", function (event) {
    if (event.target === $("modal")) $("modal").classList.remove("on");
  });

  async function loadSettings() {
    try {
      var data = await api("/api/settings");
      $("inBase").value = data.base_url || "";
      $("inModel").value = data.model || "";
      $("inKey").placeholder = data.has_key ? "已保存（留空则保持不变）" : "sk-...（可留空）";
      state.aiReady = !!(data.base_url && data.model);
      var badge = $("aiState");
      badge.textContent = state.aiReady ? "接口已接" : "豆包可用";
      badge.classList.toggle("on", state.aiReady);
      $("btnAskApi").hidden = !state.aiReady;
      $("aiHint").textContent = state.aiReady
        ? "问题可以直接交给本机豆包，也可以走已配置的接口。"
        : "把当前这一步整理成问题交给豆包；在齿轮里配置接口后还能直接自动回答。";
    } catch (e) {
      state.aiReady = false;
    }
  }

  $("btnSave").addEventListener("click", async function () {
    var payload = {
      base_url: $("inBase").value.trim(),
      model: $("inModel").value.trim()
    };
    var key = $("inKey").value.trim();
    if (key) payload.api_key = key;

    var data = await api("/api/settings", payload);
    $("inKey").value = "";
    await loadSettings();
    showModalMsg("已保存", "ok");
    toast(data.base_url && data.model ? "接口已接入" : "已保存（未填地址或模型，仍用本地规则）");
  });

  $("btnOllama").addEventListener("click", async function () {
    showModalMsg("正在检测本机 Ollama…", "");
    try {
      var result = await api("/api/ollama");
      if (!result.ok) {
        showModalMsg("没检测到本地模型。装 Ollama 后执行 ollama pull qwen2.5:3b，再点一次。", "err");
        return;
      }
      $("inBase").value = result.base_url;
      $("inModel").value = result.models[0];
      showModalMsg("找到 " + result.models.length + " 个本地模型，已填好，点保存即可免费用", "ok");
    } catch (error) {
      showModalMsg("检测失败：" + error.message, "err");
    }
  });

  $("btnTest").addEventListener("click", async function () {
    showModalMsg("正在测试…", "");
    var payload = { base_url: $("inBase").value.trim(), model: $("inModel").value.trim() };
    var key = $("inKey").value.trim();
    if (key) payload.api_key = key;
    if (!payload.base_url || !payload.model) {
      showModalMsg("先填接口地址和模型名", "err");
      return;
    }
    await api("/api/settings", payload);
    try {
      var result = await api("/api/settings/test", {});
      if (result.ok) showModalMsg("通了：" + (result.reply || "接口正常").slice(0, 60), "ok");
      else showModalMsg(result.error || "没通", "err");
    } catch (error) {
      showModalMsg("没通：" + error.message, "err");
    }
  });

  function showModalMsg(text, kind) {
    var node = $("modalMsg");
    node.textContent = text;
    node.className = "modal-msg " + (kind || "");
  }

  // ------------------------------------------------------------------
  // 值的图形化（借鉴 kodewick 那类可视化）
  // ------------------------------------------------------------------

  function isNumberNode(node) {
    return !!node && node.k === "num";
  }

  function numberValue(node) {
    var value = parseFloat(node.v);
    return isNaN(value) ? 0 : value;
  }

  // 树：对象里有 left / right（或 children）就按形状画
  function treeChildren(node) {
    if (!node || node.k !== "obj") return null;
    var map = {};
    node.v.forEach(function (pair) { map[pair[0]] = pair[1]; });

    if (map.left || map.right) {
      return [
        { side: "L", node: map.left },
        { side: "R", node: map.right },
      ];
    }
    if (map.children && map.children.k === "seq" && map.children.v.length <= 8) {
      return map.children.v.map(function (child, index) {
        return { side: String(index + 1), node: child };
      });
    }
    return null;
  }

  function treeNodeLabel(node) {
    if (!node) return "None";
    if (node.k === "none") return "None";
    if (node.k === "num" || node.k === "str" || node.k === "bool") return String(node.v);
    if (node.k === "obj") {
      var map = {};
      node.v.forEach(function (pair) { map[pair[0]] = pair[1]; });
      var key = null;
      ["val", "value", "key", "data", "v"].forEach(function (name) {
        if (key === null && map[name]) key = name;
      });
      if (key !== null) return String(map[key].v);
      return node.cls || "node";
    }
    return "…";
  }

  function treeHtml(root) {
    var count = 0;

    function walk(node, depth) {
      if (count > 20 || depth > 4) return "";
      count += 1;

      var label = treeNodeLabel(node);
      var kids = treeChildren(node);
      var inner = "";

      if (kids) {
        var rendered = kids.map(function (child) {
          if (!child.node || child.node.k === "none") return "";
          return '<div class="tree-row"><span class="tree-empty">' + esc(child.side) +
                 "</span>" + walk(child.node, depth + 1) + "</div>";
        }).join("");
        if (rendered) inner = '<div class="tree-kids">' + rendered + "</div>";
      }

      return '<span class="tree-node">' + esc(label) + "</span>" + inner;
    }

    var html = walk(root, 0);
    return html ? '<div class="viz viz-tree">' + html + "</div>" : "";
  }

  // 数字列表 → 柱状图
  function barsHtml(node) {
    var values = node.v.map(numberValue);
    var max = Math.max.apply(null, values.map(Math.abs).concat([1]));
    var withLabel = node.v.length <= 12;
    var bars = node.v.map(function (item, index) {
      var value = values[index];
      var height = Math.max(2, Math.round(Math.abs(value) / max * 100));
      var label = withLabel ? "<span>" + esc(item.v) + "</span>" : "";
      return '<div class="viz-bar' + (value < 0 ? " neg" : "") + '" style="height:' + height +
             '%" title="' + esc(item.v) + '">' + label + "</div>";
    });
    return '<div class="viz viz-bars">' + bars.join("") + "</div>";
  }

  // 二维数字表 → 网格
  function gridHtml(node) {
    var rows = node.v.map(function (row) {
      var cells = row.v.map(function (cell) {
        return "<td>" + esc(cell.v) + "</td>";
      }).join("");
      return "<tr>" + cells + "</tr>";
    }).join("");
    return '<div class="viz"><table class="viz-grid">' + rows + "</table></div>";
  }

  // 链表：顺着 next 一路画方块
  var VALUE_KEYS = ["val", "value", "data", "key", "item", "x"];
  function nodeValueAndNext(node) {
    if (!node || node.k !== "obj") return null;
    var map = {};
    node.v.forEach(function (pair) { map[pair[0]] = pair[1]; });
    var nextKey = null;
    Object.keys(map).forEach(function (key) {
      if (!nextKey && /^(next|next_node|nextNode)$/i.test(key)) nextKey = key;
    });
    if (!nextKey) return null;

    var valueKey = null;
    VALUE_KEYS.forEach(function (key) {
      if (!valueKey && map[key]) valueKey = key;
    });
    if (!valueKey) {
      // 没认出来就用第一个不是 next 的字段（比如字段名叫 v 的节点）
      Object.keys(map).forEach(function (key) {
        if (!valueKey && key !== nextKey) valueKey = key;
      });
    }
    if (!valueKey) return null;

    var next = map[nextKey];
    var ended = !next || next.k === "none" ||
                (next.k === "other" && String(next.v || "").indexOf("0x0") === 0);
    return {
      value: map[valueKey],
      next: ended ? null : next,
    };
  }

  function chainHtml(head) {
    var parts = [];
    var current = head;
    var seen = 0;
    while (current && seen < 10) {
      var info = nodeValueAndNext(current);
      if (!info) break;
      parts.push('<span class="viz-node">' + valueHtml(info.value, null) + "</span>");
      parts.push('<span class="viz-arrow">→</span>');
      current = info.next;
      seen += 1;
    }
    if (!parts.length) return "";
    parts.push('<span class="viz-null">None</span>');
    return '<div class="viz viz-chain">' + parts.join("") + "</div>";
  }

  function vizHtml(node) {
    if (!node) return "";

    if (node.k === "seq" && node.v.length >= 2) {
      // 全是数字：柱状图
      if (node.v.every(isNumberNode) && node.v.length <= 40) {
        return barsHtml(node);
      }
      // 二维数字表：网格
      var isMatrix = node.v.length <= 8 && node.v.every(function (row) {
        return row && row.k === "seq" && row.v.length > 0 &&
               row.v.length <= 12 && row.v.every(isNumberNode);
      });
      if (isMatrix) return gridHtml(node);
      return "";
    }

    if (node.k === "obj") {
      var chain = chainHtml(node);
      if (chain) return chain;
      // 不是链表的话，看看是不是树
      if (treeChildren(node)) return treeHtml(node);
      return "";
    }

    return "";
  }

  // ------------------------------------------------------------------
  // 外部 AI（豆包 / 接口）
  // ------------------------------------------------------------------

  function plainValue(node) {
    if (!node) return "?";
    if (node.k === "seq") return "[" + node.v.map(plainValue).join(", ") + "]";
    if (node.k === "dict") return "{" + node.v.map(function (pair) {
      return plainValue(pair[0]) + ": " + plainValue(pair[1]);
    }).join(", ") + "}";
    if (node.k === "obj") return node.cls + "(" + node.v.map(function (pair) {
      return pair[0] + "=" + plainValue(pair[1]);
    }).join(", ") + ")";
    if (node.k === "str") return '"' + node.v + '"';
    return String(node.v);
  }

  function buildQuestion() {
    var trace = state.trace;
    if (!trace) return "";
    var step = currentStep() || {};
    var lines = trace.source || [];
    var info = trace.explain || {};
    var focus = info.line || step.line || 1;

    var low = Math.max(1, focus - 12);
    var high = Math.min(lines.length, focus + 12);
    var snippet = [];
    for (var n = low; n <= high; n++) {
      var mark = n === focus ? "→" : " ";
      snippet.push(mark + String(n).padStart(4, " ") + " | " + (lines[n - 1] || ""));
    }

    var langLabel = trace.language === "c" ? "C" : "Python";
    var vars = step.vars || {};
    var names = Object.keys(vars).slice(0, 12);
    var varText = names.length
      ? names.map(function (name) { return name + " = " + plainValue(vars[name]); }).join("；")
      : "（还没有变量）";

    var question = "我在逐行理解一段 " + langLabel + " 代码，请用中文帮我看看。\n\n";
    question += "代码（→ 是当前执行位置）：\n" + snippet.join("\n") + "\n\n";

    if (trace.error) {
      question += "运行到第 " + focus + " 行时出错了：" + (info.title || trace.error.type) + "。\n";
      question += "此刻的变量：" + varText + "\n\n";
      question += "问题：这个错误具体是怎么产生的？给出改好的那几行代码。";
    } else {
      question += "执行到第 " + step.line + " 行，此刻的变量：" + varText + "\n\n";
      question += "问题：这一行在做什么？接下来会发生什么？说人话，别复述我的代码。";
    }
    return question;
  }

  // 模型爱用 markdown，这里简单渲染一下：代码块、列表、加粗
  function mdLite(text) {
    var blocks = String(text || "").split(/```/);
    return blocks.map(function (chunk, index) {
      // 奇数段是 ``` 围起来的代码
      if (index % 2 === 1) {
        var body = chunk.replace(/^[a-zA-Z0-9+#.-]*\n/, "");
        return "<pre>" + esc(body.replace(/\s+$/, "")) + "</pre>";
      }

      return chunk.split("\n").map(function (line) {
        var trimmed = line.trim();
        if (!trimmed) return "";

        var bullet = trimmed.match(/^[-*]\s+(.*)$/);
        if (bullet) {
          return '<div class="md-li"><span class="md-dot">·</span>' + inlineMd(bullet[1]) + "</div>";
        }

        var numbered = trimmed.match(/^(\d+)[.、)]\s*(.*)$/);
        if (numbered) {
          return '<div class="md-li"><span class="md-num">' + numbered[1] + ".</span>" +
                 inlineMd(numbered[2]) + "</div>";
        }

        return '<div class="md-p">' + inlineMd(trimmed) + "</div>";
      }).join("");
    }).join("");
  }

  function inlineMd(text) {
    return esc(text)
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  function showAiResult(text, meta) {
    var node = $("aiResult");
    node.hidden = false;
    node.innerHTML = (meta ? '<p class="muted" style="margin:0 0 6px">' + esc(meta) + "</p>" : "") +
                     mdLite(text);
  }

  async function copyQuestion() {
    var question = buildQuestion();
    if (!question) return;
    try {
      await navigator.clipboard.writeText(question);
      toast("问题已复制到剪贴板");
    } catch (error) {
      toast("复制失败：" + error.message, 3500);
    }
  }

  async function askDoubao() {
    var question = buildQuestion();
    if (!question) return;
    var button = $("btnAskDoubao");
    button.disabled = true;
    button.textContent = "正在唤出豆包…";
    try {
      var result = await api("/api/doubao", { question: question });
      if (!result.ok) {
        toast("豆包没起来：" + (result.error || "未知原因"), 4500);
        return;
      }
      var tip = "问题已复制，豆包已切到前台。";
      if (result.file) tip += "\n问题也存到了：" + result.file;
      showAiResult(
        tip + "\n\n在豆包里按 Ctrl+V → 回车，等它答完，再把回答粘到下面的框里。",
        "交给豆包"
      );
      $("aiPaste").focus();
    } catch (error) {
      toast("请求失败：" + error.message, 4000);
    } finally {
      button.disabled = false;
      button.textContent = "复制问题并唤出豆包";
    }
  }

  function usePaste() {
    var text = $("aiPaste").value.trim();
    if (!text) return;
    showAiResult(text, "豆包的回答");
  }

  async function askApi() {
    var trace = state.trace;
    if (!trace) return;
    var step = currentStep() || {};
    var button = $("btnAskApi");
    button.disabled = true;
    button.textContent = "正在请求…";
    try {
      var result;
      if (trace.error) {
        result = await api("/api/explain", {
          language: trace.language,
          source: (trace.source || []).join("\n"),
          error: trace.error || {},
          line: (trace.explain || {}).line,
          current_line: step.line
        });
      } else {
        result = await api("/api/predict", {
          language: trace.language,
          source: (trace.source || []).join("\n"),
          index: state.i,
          focus_line: (trace.steps || [])[state.i + 1] ? trace.steps[state.i + 1].line : step.line
        });
      }
      if (result.ai) showAiResult(result.ai, "接口回答");
      else showAiResult(result.ai_error || "接口没有返回内容", "接口");
    } catch (error) {
      toast("请求失败：" + error.message, 4000);
    } finally {
      button.disabled = false;
      button.textContent = "用接口回答";
    }
  }

  $("btnAskDoubao").addEventListener("click", askDoubao);
  $("btnCopyQuestion").addEventListener("click", copyQuestion);
  $("btnUsePaste").addEventListener("click", usePaste);
  $("btnAskApi").addEventListener("click", askApi);
  $("aiPaste").addEventListener("input", function () {
    $("btnUsePaste").disabled = !this.value.trim();
  });

  // ------------------------------------------------------------------
  // 优化建议（点按钮才分析）
  // ------------------------------------------------------------------

  function currentSource() {
    if (state.trace && state.trace.source && state.trace.source.length) {
      return state.trace.source.join("\n");
    }
    return $("codeInput").value;
  }

  function currentLanguage() {
    if (state.trace && state.trace.language) return state.trace.language;
    return state.lang === "c" ? "c" : "python";
  }

  function resetOptimize() {
    state.lastOptimize = null;
    $("optSummary").hidden = true;
    $("optSummary").innerHTML = "";
    $("optList").innerHTML = "";
    $("optAiBox").hidden = true;
    $("optAiResult").hidden = true;
    $("optAiResult").textContent = "";
    $("optAiHint").textContent = "";
  }

  var SEV_TEXT = { high: "高", medium: "中", low: "低" };

  function renderOptimize(result) {
    if (!result || !result.ok) {
      toast((result && result.message) || "分析失败", 4200);
      return;
    }

    var summary = result.summary || {};
    var chips = ['<span class="opt-chip complexity">复杂度 ' + esc(summary.complexity || "未知") + "</span>",
                 '<span class="opt-chip">' + (summary.total || 0) + " 个问题</span>"];
    if (summary.high) chips.push('<span class="opt-chip high">高 ' + summary.high + "</span>");
    if (summary.medium) chips.push('<span class="opt-chip medium">中 ' + summary.medium + "</span>");
    if (summary.low) chips.push('<span class="opt-chip">低 ' + summary.low + "</span>");

    $("optSummary").innerHTML = chips.join("");
    $("optSummary").hidden = false;

    var findings = result.findings || [];
    if (!findings.length) {
      $("optList").innerHTML =
        '<div class="empty">本地规则没有发现明显问题。可以点下面的按钮让模型再读一遍。</div>';
    } else {
      $("optList").innerHTML = findings.map(function (item) {
        return '<div class="opt-item ' + esc(item.severity) + '" data-line="' + (item.line || 0) + '">' +
          '<div class="opt-head-row">' +
            '<span class="opt-sev">' + (SEV_TEXT[item.severity] || "提示") + "</span>" +
            '<span class="opt-title">' + esc(item.title) + "</span>" +
            (item.line ? '<span class="opt-line">第 ' + item.line + " 行</span>" : "") +
          "</div>" +
          '<div class="opt-detail">' + esc(item.detail || "") + "</div>" +
          (item.suggestion ? '<div class="opt-suggest"><b>建议：</b>' + esc(item.suggestion) + "</div>" : "") +
          (item.example ? '<pre class="opt-example">' + esc(item.example) + "</pre>" : "") +
          "</div>";
      }).join("");

      all(".opt-item", $("optList")).forEach(function (node) {
        node.addEventListener("click", function () {
          var line = Number(node.dataset.line);
          if (!line || !state.trace) return;
          if (state.lineToStep[line] !== undefined) {
            stop();
            seek(state.lineToStep[line]);
          } else {
            toast("第 " + line + " 行没有被执行到，看不到它的运行状态");
          }
        });
      });
    }

    $("optAiBox").hidden = false;
    $("optAiHint").textContent = result.model
      ? "（" + (result.model.kind === "ollama" ? "本地模型 " : "接口 ") + result.model.name + "）"
      : "（装个 Ollama 就能用本地免费模型）";
  }

  async function analyzeCode() {
    var source = currentSource();
    if (!source.trim()) {
      toast("还没有代码可以分析");
      return;
    }

    var button = $("btnAnalyze");
    var label = button.textContent;
    button.disabled = true;
    button.textContent = "分析中…";

    try {
      var result = await api("/api/optimize", {
        language: currentLanguage(),
        source: source
      });
      state.lastOptimize = result;
      renderOptimize(result);
    } catch (error) {
      toast("分析失败：" + error.message, 4000);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  async function optimizeWithAi() {
    var result = state.lastOptimize;
    if (!result || !result.ok) {
      toast("先做一次本地分析");
      return;
    }

    var button = $("btnOptAi");
    var label = button.textContent;
    button.disabled = true;
    button.textContent = "模型分析中…";
    $("optAiResult").hidden = false;
    $("optAiResult").textContent = "正在等模型回答…";

    try {
      var reply = await api("/api/optimize/ai", {
        language: result.language || currentLanguage(),
        source: currentSource(),
        findings: result.findings || [],
        summary: result.summary || {}
      });
      if (reply.ok) {
        $("optAiResult").innerHTML = mdLite(reply.text);
      } else {
        $("optAiResult").textContent = "没能拿到回答：" + (reply.error || "未知原因");
      }
    } catch (error) {
      $("optAiResult").textContent = "请求失败：" + error.message;
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  $("btnAnalyze").addEventListener("click", analyzeCode);
  $("btnOptAi").addEventListener("click", optimizeWithAi);

  $("btnCheckCode").addEventListener("click", async function () {
    var code = $("codeInput").value;
    if (!code.trim()) {
      toast("先写点代码");
      return;
    }
    var ok = await traceAndLoad(editorFileName(), code);
    if (!ok) return;
    showTab("optimize");
    analyzeCode();
  });

  // ------------------------------------------------------------------
  // 整体缩放
  // ------------------------------------------------------------------

  var ZOOM_KEY = "codewalk-zoom";
  var ZOOM_MIN = 0.7;
  var ZOOM_MAX = 2;
  var zoomLevel = 1;

  function applyZoom(value, announce) {
    var next = Math.round(value * 100) / 100;
    next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    zoomLevel = next;

    document.body.style.zoom = String(next);
    $("btnZoomReset").textContent = Math.round(next * 100) + "%";

    try { localStorage.setItem(ZOOM_KEY, String(next)); } catch (e) { /* ignore */ }
    if (announce) toast("缩放 " + Math.round(next * 100) + "%", 1200);
  }

  function nudgeZoom(delta) {
    applyZoom(zoomLevel + delta, true);
  }

  try {
    var savedZoom = parseFloat(localStorage.getItem(ZOOM_KEY) || "1");
    if (!isNaN(savedZoom)) applyZoom(savedZoom, false);
  } catch (e) { /* ignore */ }

  $("btnZoomIn").addEventListener("click", function () { nudgeZoom(0.1); });
  $("btnZoomOut").addEventListener("click", function () { nudgeZoom(-0.1); });
  $("btnZoomReset").addEventListener("click", function () { applyZoom(1, true); });

  // Ctrl + 滚轮
  window.addEventListener("wheel", function (event) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    nudgeZoom(event.deltaY < 0 ? 0.1 : -0.1);
  }, { passive: false });

  // ------------------------------------------------------------------
  // 抛硬币选语言（娱乐向）
  // ------------------------------------------------------------------

  var COIN_KEY = "codewalk-coin";
  var coin = { streakSide: null, streak: 0, last: null };

  function loadCoin() {
    try {
      var raw = localStorage.getItem(COIN_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (!data) return;
      coin.streakSide = data.streakSide === "python" || data.streakSide === "c" ? data.streakSide : null;
      coin.streak = Number(data.streak) || 0;
      coin.last = data.last === "python" || data.last === "c" ? data.last : null;
    } catch (e) { /* 忽略损坏的存档 */ }
  }

  function saveCoin() {
    try { localStorage.setItem(COIN_KEY, JSON.stringify(coin)); } catch (e) { /* 忽略 */ }
  }

  // 基础概率 45 : 45，剩下 10% 是「硬币立了」。
  // 连续抛中同一语言时，另一种语言每次 +4%；抛中它之后重置。
  var COIN_BASE = 45;
  var COIN_EDGE = 10;

  function coinOdds() {
    if (!coin.streakSide) return { python: COIN_BASE, c: COIN_BASE, edge: COIN_EDGE };

    var other = coin.streakSide === "python" ? "c" : "python";
    // 最多顶到 90%，始终给「立了」留 10%
    var otherChance = Math.min(100 - COIN_EDGE, COIN_BASE + 4 * coin.streak);
    var odds = { python: 0, c: 0, edge: COIN_EDGE };
    odds[other] = otherChance;
    odds[coin.streakSide] = 100 - otherChance - COIN_EDGE;
    return odds;
  }

  function nameOf(side) {
    return side === "c" ? "C" : "Python";
  }

  // 面板只摊开两种语言之间的比例：「立了」那 10% 始终藏着，
  // 剩下的按 100% 重新分配。所以基础 45/45/10 看起来正好是 50 : 50，
  // 连中之后会变成 54 : 46、59 : 41 这样。
  function displayOdds() {
    var odds = coinOdds();
    var total = odds.python + odds.c;
    if (total <= 0) total = 1;
    var py = Math.round((odds.python / total) * 100);
    return { python: py, c: 100 - py };
  }

  function renderCoin() {
    var disp = displayOdds();
    $("oddsPy").textContent = disp.python + "%";
    $("oddsC").textContent = disp.c + "%";
    $("barPy").style.width = disp.python + "%";
    $("barC").style.width = disp.c + "%";
    $("barEdge").style.width = "0%";

    var face = $("coinFace");
    face.classList.toggle("c", coin.last === "c");
    face.classList.toggle("edge", coin.last === "edge");
    $("coinText").textContent =
      coin.last === "python" ? "PY" : coin.last === "c" ? "C" : coin.last === "edge" ? "立了" : "?";

    if (coin.streakSide && coin.streak > 0) {
      var boosted = coin.streakSide === "python" ? "c" : "python";
      $("coinNote").textContent =
        nameOf(coin.streakSide) + " 连中 " + coin.streak + " 次 → 这一把偏向 " +
        nameOf(boosted) + "：" + disp.python + " : " + disp.c;
    } else {
      $("coinNote").textContent = "看起来是一枚公平的硬币：50 : 50。";
    }

    if (coin.last) {
      $("coinResult").hidden = false;
      if (coin.last === "edge") {
        $("coinResult").innerHTML = "结果：<b>硬币「立了」</b> · 这次不算数，可以再抛一次";
      } else {
        $("coinResult").innerHTML = "上次结果：<b>" + nameOf(coin.last) + "</b>";
      }
    }
  }

  // 抽奖时牌面上快速闪过的字样（纯视觉效果，结果早就定了）
  var reelTimer = null;
  var REEL = ["PY", "C", "立了", "C", "PY", "抽"];

  function startReel() {
    stopReel();
    var index = 0;
    $("coinText").textContent = REEL[0];
    reelTimer = setInterval(function () {
      index = (index + 1) % REEL.length;
      $("coinText").textContent = REEL[index];
    }, 70);
  }

  function stopReel() {
    if (reelTimer) {
      clearInterval(reelTimer);
      reelTimer = null;
    }
  }

  // 落定时炸开一圈小碎屑
  var sparkTimer = null;

  function burstSpark(side) {
    var box = $("coinSpark");
    if (!box) return;
    // 上一轮还没清完的定时器会把这轮刚撒的碎屑擦掉，先停掉
    if (sparkTimer) {
      clearTimeout(sparkTimer);
      sparkTimer = null;
    }
    box.innerHTML = "";

    var colors = side === "c"
      ? ["#f0883e", "#ffb27a", "#d9631a"]
      : side === "edge"
        ? ["#9aa3b2", "#c3cad6", "#6f7787"]
        : ["#3b6ef5", "#7aa0ff", "#8b5cf6"];

    for (var i = 0; i < 22; i++) {
      var dot = document.createElement("i");
      var angle = (Math.PI * 2 * i) / 22 + Math.random() * 0.28;
      var distance = 48 + Math.random() * 38;
      dot.style.setProperty("--tx", Math.cos(angle) * distance + "px");
      dot.style.setProperty("--ty", Math.sin(angle) * distance + "px");
      dot.style.setProperty("--d", Math.floor(Math.random() * 90) + "ms");
      dot.style.color = colors[i % colors.length];
      dot.style.background = colors[i % colors.length];
      dot.style.width = dot.style.height = (6 + Math.random() * 5).toFixed(1) + "px";
      box.appendChild(dot);
    }

    sparkTimer = setTimeout(function () {
      sparkTimer = null;
      if (box) box.innerHTML = "";
    }, 1100);
  }

  function flipCoin() {
    var odds = coinOdds();
    var roll = Math.random() * 100;

    var winner;
    if (roll < odds.python) winner = "python";
    else if (roll < odds.python + odds.c) winner = "c";
    else winner = "edge";

    var other = coin.streakSide === "python" ? "c" : "python";
    var reset = false;

    if (winner === "edge") {
      // 立起来：不算任何一边，概率原样保留
    } else if (coin.streakSide && winner === other) {
      coin.streakSide = null;
      coin.streak = 0;
      reset = true;
    } else if (coin.streakSide && winner === coin.streakSide) {
      coin.streak += 1;
    } else {
      coin.streakSide = winner;
      coin.streak = 1;
    }

    coin.last = winner;
    saveCoin();

    var face = $("coinFace");
    // 先收掉上一轮的光环/碎屑，再重新播
    face.classList.remove("flipping", "landed");
    $("coinResult").classList.remove("show");
    $("coinNote").textContent = "抽奖中……";
    void face.offsetWidth; // 强制重排，让动画能重播
    face.classList.add("flipping");
    startReel();

    $("btnFlip").disabled = true;

    setTimeout(function () {
      stopReel();
      face.classList.remove("flipping");
      face.classList.add("landed");
      renderCoin();
      burstSpark(winner);
      $("coinResult").classList.add("show");
      $("btnFlip").disabled = false;

      if (reset) toast("硬币：" + nameOf(winner), 2200);
      else if (winner === "edge") toast("硬币「立了」，这次不算", 2200);
      else {
        // 抛中哪门语言，编辑器和「示例…」就切到哪门
        applyCoinLanguage(winner);
      }
    }, 520);
  }

  function applyCoinLanguage(side) {
    var lang = side === "c" ? "c" : "python";
    setLang(lang);
    rebuildTemplates(lang);
    toast("硬币选了 " + nameOf(side) + "，示例已切到 " + nameOf(side), 2400);
  }

  function openCoin(open) {
    $("coinPop").hidden = !open;
    if (open) renderCoin();
  }

  $("btnCoin").addEventListener("click", function (event) {
    event.stopPropagation();
    openCoin($("coinPop").hidden);
  });
  $("btnCoinClose").addEventListener("click", function () { openCoin(false); });
  $("btnFlip").addEventListener("click", flipCoin);
  $("btnCoinReset").addEventListener("click", function () {
    coin = { streakSide: null, streak: 0, last: null };
    saveCoin();
    renderCoin();
    toast("已重置为 50 : 50", 1800);
  });
  document.addEventListener("click", function (event) {
    if ($("coinPop").hidden) return;
    if (event.target.closest("#coinPop") || event.target.closest("#btnCoin")) return;
    openCoin(false);
  });

  loadCoin();
  loadPins();
  loadNarratePref();

  // ------------------------------------------------------------------
  // 可拖动的分隔线
  // ------------------------------------------------------------------

  (function initSplitter() {
    var splitter = $("splitter");
    var workspace = $("workspace");
    if (!splitter || !workspace) return;

    var KEY = "codewalk-inspector-w";
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
    if (saved) {
      // 存的值可能是宽屏下调的，窗口变窄后要把代码区留出来
      var limit = Math.max(350, window.innerWidth - 460);
      var width = Math.min(parseInt(saved, 10) || 400, limit);
      workspace.style.setProperty("--inspector-w", width + "px");
    }

    var dragging = false;

    function currentWidth() {
      var value = parseInt(
        getComputedStyle(workspace).getPropertyValue("--inspector-w") || "400", 10
      );
      return isNaN(value) ? 400 : value;
    }

    splitter.addEventListener("pointerdown", function (event) {
      dragging = true;
      splitter.classList.add("dragging");
      document.body.classList.add("resizing");
      try { splitter.setPointerCapture(event.pointerId); } catch (e) { /* ignore */ }
      event.preventDefault();
    });

    splitter.addEventListener("pointermove", function (event) {
      if (!dragging) return;
      var width = window.innerWidth - event.clientX;
      var min = 300;
      var max = Math.max(min + 50, window.innerWidth - 460);
      width = Math.max(min, Math.min(max, width));
      workspace.style.setProperty("--inspector-w", width + "px");
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove("dragging");
      document.body.classList.remove("resizing");
      try { localStorage.setItem(KEY, String(currentWidth())); } catch (e) { /* ignore */ }
    }

    splitter.addEventListener("pointerup", endDrag);
    splitter.addEventListener("pointercancel", endDrag);
    splitter.addEventListener("lostpointercapture", endDrag);

    splitter.addEventListener("dblclick", function () {
      workspace.style.removeProperty("--inspector-w");
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      toast("已恢复默认宽度");
    });

    // 窗口变窄时不要把右侧挤没
    window.addEventListener("resize", function () {
      var width = currentWidth();
      var max = Math.max(350, window.innerWidth - 460);
      if (width > max) {
        workspace.style.setProperty("--inspector-w", max + "px");
      }
    });
  })();

  // ------------------------------------------------------------------
  // 启动
  // ------------------------------------------------------------------

  loadSettings();

  // 深链：?sample=py|c|pyerr  ?tab=vars|smart|stack|out|blocks  ?step=12  ?line=26  ?theme=dark
  (function applyQuery() {
    var params = new URLSearchParams(location.search);

    var theme = params.get("theme");
    if (theme === "dark" || theme === "light") applyTheme(theme);

    if (params.get("coin")) openCoin(true);
    if (params.get("stdin")) toggleStdin(true);

    // 分享链接：代码就在地址里
    var shared = params.get("code");
    if (shared) {
      var sharedCode = decodeCode(shared);
      if (sharedCode) {
        sharedCodeOpened = true;
        fillEditor(sharedCode, params.get("lang") === "c" ? "c" : "python");
        toast("已打开分享的代码", 2500);
        return;
      }
    }

    function afterLoad() {
      var tab = params.get("tab");
      if (tab) showTab(tab);

      var step = params.get("step");
      var line = params.get("line");
      if (step) {
        stop();
        seek(Number(step) - 1);
      } else if (line && state.lineToStep[Number(line)] !== undefined) {
        stop();
        seek(state.lineToStep[Number(line)]);
      }

      // 深链直接跑一次优化分析：?tab=optimize&analyze=1
      if (params.get("analyze") && state.trace) {
        showTab("optimize");
        analyzeCode();
      }
    }

    var sample = params.get("sample");
  if (sample) {
    var key = SAMPLE_ALIAS[sample] || sample;
    var template = TEMPLATES[key];
    if (template) {
      fillEditor(template.code, template.lang);
      traceAndLoad(template.name, template.code).then(function (ok) {
        if (ok) afterLoad();
      });
    }
  }
  })();

  // ------------------------------------------------------------------
  // Python 模块速查
  // ------------------------------------------------------------------

  var MODS = window.CW_MODULES || [];
  var modSel = MODS.length ? MODS[0].id : "";
  var modQuery = "";
  var modItems = [];

  // 预先摊平：搜索要跨模块搜到「函数」，展示要按顺序取 data-i
  MODS.forEach(function (mod) {
    var parts = [mod.name, mod.cn, mod.need || "", mod.intro || "", (mod.use || []).join(" ")];
    mod._flat = [];
    (mod.groups || []).forEach(function (group) {
      parts.push(group.name, group.note || "");
      (group.items || []).forEach(function (item) {
        mod._flat.push(item);
        parts.push(item.n, item.d, item.ex || "", item.out || "", item.k || "");
      });
    });
    mod._blob = parts.join(" ");
  });

  function modMatch(mod, query) {
    if (!query) return [];
    return mod._flat.filter(function (item) {
      return (item.n + " " + item.d + " " + (item.ex || "") + " " + (item.out || "") + " " + (item.k || ""))
        .indexOf(query) > -1;
    });
  }

  function renderModCount(shown, query) {
    var total = MODS.reduce(function (sum, mod) { return sum + mod._flat.length; }, 0);
    $("modCount").textContent = query
      ? "搜到 " + shown + " 个模块 · " + MODS.reduce(function (sum, mod) {
          return sum + modMatch(mod, query).length;
        }, 0) + " 个函数"
      : MODS.length + " 个模块 · " + total + " 个函数";
  }

  function renderModList() {
    var query = modQuery.trim();
    var html = "";
    var shown = 0;

    MODS.forEach(function (mod) {
      var hits = modMatch(mod, query);
      var direct = !query || (mod._blob && mod._blob.indexOf(query) > -1);
      if (query && !hits.length && !direct) return;
      shown++;

      html +=
        '<button class="ml-item' + (mod.id === modSel ? " on" : "") + '" data-mod="' + mod.id + '">' +
          '<span class="ml-name">' + esc(mod.name) +
            (query && hits.length ? '<i class="ml-hit">' + hits.length + "</i>" : "") +
          "</span>" +
          '<span class="ml-cn">' + esc(mod.cn) + "</span>" +
        "</button>";
    });

    $("modList").innerHTML =
      html || '<div class="ml-empty">没搜到。换个说法试试：随机、开根号、读文件、星期几</div>';
    renderModCount(shown, query);
  }

  function renderModDetail() {
    var mod = MODS.filter(function (item) { return item.id === modSel; })[0] || MODS[0];
    if (!mod) return;

    var query = modQuery.trim();
    var hits = modMatch(mod, query);
    var hitIdx = {};
    hits.forEach(function (item) { hitIdx[mod._flat.indexOf(item)] = true; });
    modItems = mod._flat;

    var html = "";
    html +=
      '<div class="md-head">' +
        '<div class="md-title">' + esc(mod.name) +
          '<span class="md-cn">' + esc(mod.cn) + "</span></div>" +
        '<div class="md-tags">' +
          '<span class="md-tag ' + ((mod.need || "").indexOf("内置") === 0 ? "ok" : "warn") + '">' +
            esc(mod.need || "") + "</span>" +
          '<a class="md-doc" href="' + mod.doc + '" target="_blank" rel="noreferrer">官方文档 ↗</a>' +
        "</div>" +
      "</div>";

    if (mod.imp) html += '<pre class="md-imp">' + esc(mod.imp) + "</pre>";

    String(mod.intro || "").split("\n").forEach(function (para) {
      if (para.trim()) html += '<p class="md-para">' + esc(para.trim()) + "</p>";
    });

    if (mod.use && mod.use.length) {
      html += '<div class="md-use"><div class="md-use-t">什么时候会用到</div><ul>';
      mod.use.forEach(function (item) { html += "<li>" + esc(item) + "</li>"; });
      html += "</ul></div>";
    }

    if (query && hits.length) {
      html += '<div class="md-hint">正在高亮「' + esc(query) + '」相关的 ' + hits.length + " 个函数</div>";
    }

    var idx = 0;
    (mod.groups || []).forEach(function (group) {
      html +=
        '<div class="md-group">' +
          '<div class="md-gt">' + esc(group.name) +
            (group.note ? '<span class="md-gn">' + esc(group.note) + "</span>" : "") +
          "</div>";

      (group.items || []).forEach(function (item) {
        html +=
          '<div class="mk-row' + (hitIdx[idx] ? " hit" : "") + '">' +
            '<div class="mk-top">' +
              '<span class="mk-t">' + esc(item.t || "函") + "</span>" +
              '<code class="mk-n">' + esc(item.n) + "</code>" +
              '<button class="mk-try" data-i="' + idx + '" title="放进编辑器跑一遍">试一下</button>' +
            "</div>" +
            '<div class="mk-d">' + esc(item.d) + "</div>" +
            '<div class="mk-ex" data-i="' + idx + '" title="点一下复制">' +
              "<pre>" + esc(item.ex || "") + "</pre>" +
              (item.out ? '<div class="mk-out">→ ' + esc(item.out) + "</div>" : "") +
            "</div>" +
          "</div>";
        idx++;
      });

      html += "</div>";
    });

    if (mod.tips && mod.tips.length) {
      html += '<div class="md-tips"><div class="md-tips-t">几个坑</div><ul>';
      mod.tips.forEach(function (item) { html += "<li>" + esc(item) + "</li>"; });
      html += "</ul></div>";
    }

    $("modDetail").innerHTML = html;
    $("modDetail").scrollTop = 0;

    var firstHit = $("modDetail").querySelector(".mk-row.hit");
    if (firstHit) firstHit.scrollIntoView({ block: "nearest" });
  }

  function openMod(open) {
    $("modModal").classList.toggle("on", !!open);
    if (!open) return;
    renderModList();
    renderModDetail();
    var box = $("modSearch");
    box.value = modQuery;
    setTimeout(function () { box.focus(); }, 40);
  }

  function closeMod() { $("modModal").classList.remove("on"); }

  function tryModExample(code) {
    if (!code) return;
    closeMod();
    fillEditor(code, "python");
    runFromEditor();
  }

  $("btnMods").addEventListener("click", function () { openMod(true); });
  $("btnModClose").addEventListener("click", closeMod);
  $("modModal").addEventListener("click", function (event) {
    if (event.target.closest(".modal-card")) return;
    closeMod();
  });
  $("btnModClear").addEventListener("click", function () {
    modQuery = "";
    $("modSearch").value = "";
    renderModList();
    renderModDetail();
    $("modSearch").focus();
  });

  $("modSearch").addEventListener("input", function () {
    modQuery = this.value;
    $("btnModClear").hidden = !modQuery;
    renderModList();
    renderModDetail();
  });
  $("modSearch").addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.stopPropagation(); closeMod(); }
    if (event.key === "Enter") {
      var first = $("modList").querySelector(".ml-item");
      if (first) first.click();
    }
  });

  $("modList").addEventListener("click", function (event) {
    var button = event.target.closest(".ml-item");
    if (!button) return;
    modSel = button.dataset.mod;
    renderModList();
    renderModDetail();
  });

  $("modDetail").addEventListener("click", function (event) {
    var tryBtn = event.target.closest(".mk-try");
    if (tryBtn) {
      var hit = modItems[Number(tryBtn.dataset.i)];
      if (hit) tryModExample(hit.ex);
      return;
    }
    var example = event.target.closest(".mk-ex");
    if (example) {
      var item = modItems[Number(example.dataset.i)];
      if (item && item.ex) copyText(item.ex).then(function () { toast("例子已复制"); }).catch(function () {});
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && $("modModal").classList.contains("on")) closeMod();
  });

  (function () {
    var wanted = new URLSearchParams(location.search).get("mods");
    if (!wanted) return;
    var found = MODS.filter(function (mod) {
      return mod.id === wanted || mod.name.toLowerCase() === wanted.toLowerCase();
    })[0];
    if (found) modSel = found.id;
    openMod(true);
  })();
})();
