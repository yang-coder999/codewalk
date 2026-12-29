/* ===========================================================
   codewalk · 轻量语法高亮（无依赖）

   CWHighlight.lines(source, language) -> [ [token, ...], ... ]
   token = { t: 类型, v: 文本 }
   类型：kw / str / com / num / fn / pp / op / plain
   =========================================================== */

(function (global) {
  "use strict";

  var PY_KEYWORDS = ("False None True and as assert async await break class continue def del elif else "
    + "except finally for from global if import in is lambda nonlocal not or pass raise return try "
    + "while with yield match case").split(" ");

  var PY_BUILTINS = ("print len range str int float list dict set tuple sorted sum min max abs round "
    + "open enumerate zip map filter any all isinstance type super self input repr format").split(" ");

  var C_KEYWORDS = ("auto break case char const continue default do double else enum extern float for "
    + "goto if inline int long register restrict return short signed sizeof static struct switch "
    + "typedef union unsigned void volatile while NULL true false").split(" ");

  var C_BUILTINS = ("printf scanf malloc free strlen strcpy strcmp fopen fclose memset memcpy sizeof "
    + "calloc realloc exit puts gets strcat").split(" ");

  function set(list) {
    var out = Object.create(null);
    for (var i = 0; i < list.length; i++) out[list[i]] = true;
    return out;
  }

  var PY_KW = set(PY_KEYWORDS);
  var PY_FN = set(PY_BUILTINS);
  var C_KW = set(C_KEYWORDS);
  var C_FN = set(C_BUILTINS);

  var IDENT_START = /[A-Za-z_\u4e00-\u9fa5]/;
  var IDENT_PART = /[A-Za-z0-9_\u4e00-\u9fa5]/;
  var DIGIT = /[0-9]/;

  // ------------------------------------------------------------------
  // Python
  // ------------------------------------------------------------------

  function pythonLines(source) {
    var lines = source.split("\n");
    var result = [];
    var inTriple = null; // ''' 或 """

    for (var n = 0; n < lines.length; n++) {
      var text = lines[n];
      var tokens = [];
      var i = 0;
      var plainStart = 0;

      function flush(upto) {
        if (upto > plainStart) tokens.push({ t: "plain", v: text.slice(plainStart, upto) });
      }

      while (i < text.length) {
        // 三引号字符串（可能跨行）
        if (inTriple) {
          var end = text.indexOf(inTriple, i);
          if (end === -1) {
            flush(i);
            tokens.push({ t: "str", v: text.slice(i) });
            i = text.length;
            plainStart = i;
            break;
          }
          flush(i);
          tokens.push({ t: "str", v: text.slice(i, end + 3) });
          i = end + 3;
          plainStart = i;
          inTriple = null;
          continue;
        }

        var ch = text[i];

        // 注释
        if (ch === "#") {
          flush(i);
          tokens.push({ t: "com", v: text.slice(i) });
          i = text.length;
          plainStart = i;
          break;
        }

        // 三引号
        if (ch === '"' || ch === "'") {
          var triple = text.slice(i, i + 3);
          if (triple === '"""' || triple === "'''") {
            var close = text.indexOf(triple, i + 3);
            flush(i);
            if (close === -1) {
              tokens.push({ t: "str", v: text.slice(i) });
              inTriple = triple;
              i = text.length;
            } else {
              tokens.push({ t: "str", v: text.slice(i, close + 3) });
              i = close + 3;
            }
            plainStart = i;
            continue;
          }

          // 普通字符串，处理转义
          flush(i);
          var j = i + 1;
          while (j < text.length) {
            if (text[j] === "\\") { j += 2; continue; }
            if (text[j] === ch) { j += 1; break; }
            j += 1;
          }
          tokens.push({ t: "str", v: text.slice(i, j) });
          i = j;
          plainStart = i;
          continue;
        }

        // 数字
        if (DIGIT.test(ch) && (i === 0 || !IDENT_PART.test(text[i - 1]))) {
          var k = i;
          while (k < text.length && /[0-9a-fA-FxXoObB._]/.test(text[k])) k++;
          flush(i);
          tokens.push({ t: "num", v: text.slice(i, k) });
          i = k;
          plainStart = i;
          continue;
        }

        // 标识符 / 关键字
        if (IDENT_START.test(ch)) {
          var m = i;
          while (m < text.length && IDENT_PART.test(text[m])) m++;
          var word = text.slice(i, m);
          var isCall = false;
          var lookahead = m;
          while (lookahead < text.length && text[lookahead] === " ") lookahead++;
          if (text[lookahead] === "(") isCall = true;

          flush(i);
          if (PY_KW[word]) tokens.push({ t: "kw", v: word });
          else if (PY_FN[word]) tokens.push({ t: "fn", v: word });
          else if (isCall) tokens.push({ t: "fn", v: word });
          else {
            plainStart = i;
            i = m;
            continue;
          }
          i = m;
          plainStart = i;
          continue;
        }

        i++;
      }

      flush(text.length);
      result.push(tokens);
    }

    return result;
  }

  // ------------------------------------------------------------------
  // C
  // ------------------------------------------------------------------

  function cLines(source) {
    var lines = source.split("\n");
    var result = [];
    var inBlockComment = false;

    for (var n = 0; n < lines.length; n++) {
      var text = lines[n];
      var tokens = [];
      var i = 0;
      var plainStart = 0;

      function flush(upto) {
        if (upto > plainStart) tokens.push({ t: "plain", v: text.slice(plainStart, upto) });
      }

      // 预处理指令整行
      if (!inBlockComment && /^\s*#/.test(text)) {
        result.push([{ t: "pp", v: text }]);
        continue;
      }

      while (i < text.length) {
        if (inBlockComment) {
          var endC = text.indexOf("*/", i);
          if (endC === -1) {
            flush(i);
            tokens.push({ t: "com", v: text.slice(i) });
            i = text.length;
            plainStart = i;
            break;
          }
          flush(i);
          tokens.push({ t: "com", v: text.slice(i, endC + 2) });
          i = endC + 2;
          plainStart = i;
          inBlockComment = false;
          continue;
        }

        var ch = text[i];

        if (ch === "/" && text[i + 1] === "/") {
          flush(i);
          tokens.push({ t: "com", v: text.slice(i) });
          i = text.length;
          plainStart = i;
          break;
        }

        if (ch === "/" && text[i + 1] === "*") {
          flush(i);
          var closeB = text.indexOf("*/", i + 2);
          if (closeB === -1) {
            tokens.push({ t: "com", v: text.slice(i) });
            inBlockComment = true;
            i = text.length;
          } else {
            tokens.push({ t: "com", v: text.slice(i, closeB + 2) });
            i = closeB + 2;
          }
          plainStart = i;
          continue;
        }

        if (ch === '"' || ch === "'") {
          flush(i);
          var j = i + 1;
          while (j < text.length) {
            if (text[j] === "\\") { j += 2; continue; }
            if (text[j] === ch) { j += 1; break; }
            j += 1;
          }
          tokens.push({ t: "str", v: text.slice(i, j) });
          i = j;
          plainStart = i;
          continue;
        }

        if (DIGIT.test(ch) && (i === 0 || !IDENT_PART.test(text[i - 1]))) {
          var k = i;
          while (k < text.length && /[0-9a-fA-FxX._]/.test(text[k])) k++;
          flush(i);
          tokens.push({ t: "num", v: text.slice(i, k) });
          i = k;
          plainStart = i;
          continue;
        }

        if (IDENT_START.test(ch)) {
          var m = i;
          while (m < text.length && IDENT_PART.test(text[m])) m++;
          var word = text.slice(i, m);
          var look = m;
          while (look < text.length && text[look] === " ") look++;
          var isCall = text[look] === "(";

          flush(i);
          if (C_KW[word]) tokens.push({ t: "kw", v: word });
          else if (C_FN[word]) tokens.push({ t: "fn", v: word });
          else if (isCall) tokens.push({ t: "fn", v: word });
          else {
            plainStart = i;
            i = m;
            continue;
          }
          i = m;
          plainStart = i;
          continue;
        }

        i++;
      }

      flush(text.length);
      result.push(tokens);
    }

    return result;
  }

  // ------------------------------------------------------------------

  function escapeHtml(text) {
    return text.replace(/[&<>]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c];
    });
  }

  /** 直接生成一行的 HTML；空行返回空字符串。 */
  function lineHtml(tokens) {
    if (!tokens || !tokens.length) return "";
    var html = "";
    for (var i = 0; i < tokens.length; i++) {
      var token = tokens[i];
      var text = escapeHtml(token.v);
      if (token.t === "plain") html += text;
      else html += '<span class="tok-' + token.t + '">' + text + "</span>";
    }
    return html;
  }

  global.CWHighlight = {
    lines: function (source, language) {
      if (language === "c") return cLines(source);
      return pythonLines(source);
    },
    lineHtml: lineHtml
  };
})(window);