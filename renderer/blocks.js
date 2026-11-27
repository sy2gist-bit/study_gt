/* blocks.js — 블록 타입 사전 렌더러 + 공용 유틸. 도메인 중립.
   이 파일에 특정 과목/콘텐츠 이름이 등장하면 실패다. */
(function (global) {
  "use strict";

  var PALETTE = ["blue", "orange", "teal", "red", "gray"];

  // adapter 의 label→color 매핑에서 color 토큰(blue/orange/teal/red/gray)을
  // 얻어 --cat-color/--cat-bg 인라인 스타일 문자열로 변환
  function catStyle(color) {
    var c = PALETTE.indexOf(color) >= 0 ? color : "gray";
    return "--cat-color:var(--" + c + ");--cat-bg:var(--" + c + "-soft);";
  }

  // 따옴표까지 이스케이프한다 — esc() 결과가 src="…"/alt="…" 같은 속성 안에
  // 들어가는 곳이 있어서(figureCard 의 imageUri 등) 따옴표를 남겨두면 속성을
  // 빠져나갈 수 있다. 출력은 항상 innerHTML 로 들어가므로 &quot; 는 그대로 " 로
  // 보인다 — 텍스트 자리에 써도 표시가 달라지지 않는다.
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // 콘텐츠 문자열은 인라인 <b>/<sub>/<svg> 를 허용하려고 innerHTML 로 삽입한다
  // (의도적 설계). 정적 콘텐츠는 직접 저작한 것이지만 "새 자료로 만들기"로 들어온
  // 모델 출력도 같은 경로를 타므로, 삽입 전에 실행 가능한 것만 걷어낸다:
  // <script> 류 요소, on* 이벤트 핸들러, javascript: URL. 서식 태그와 도형(svg)은
  // 그대로 둔다 — 정적 콘텐츠 렌더 결과는 바뀌지 않는다.
  var FORBIDDEN_TAGS = ["script", "iframe", "object", "embed", "link", "meta", "base", "form"];

  function sanitizeHtml(html) {
    var s = String(html == null ? "" : html);
    if (s.indexOf("<") < 0) return s; // 태그가 없으면 파싱할 것도 없다
    var root;
    try {
      var doc = new DOMParser().parseFromString('<body><div id="r">' + s + "</div></body>", "text/html");
      root = doc.getElementById("r");
    } catch (e) { /* 아래에서 처리 */ }
    if (!root) return esc(s); // 파싱이 안 되면 안전한 쪽으로 — 전부 이스케이프
    Array.prototype.slice.call(root.querySelectorAll("*")).forEach(function (node) {
      if (FORBIDDEN_TAGS.indexOf((node.tagName || "").toLowerCase()) >= 0) {
        if (node.parentNode) node.parentNode.removeChild(node);
        return;
      }
      Array.prototype.slice.call(node.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        // "java\tscript:" 처럼 공백·제어문자를 끼워 넣는 우회를 막으려고 제거 후 검사.
        // U+FFFD 도 함께 지운다 — HTML 파서가 원본의 U+0000 을 여기로 바꿔놓기 때문에
        // 제어문자 범위만으로는 걸러지지 않는다(브라우저가 URL 에서 U+FFFD 를 떼어내지는
        // 않아 실행으로 이어지진 않지만, 쓰레기 href 가 남는다).
        var value = String(attr.value || "").replace(/[\s\u0000-\u001F\uFFFD]/g, "");
        if (name.indexOf("on") === 0) node.removeAttribute(attr.name);
        else if (/^javascript:/i.test(value)) node.removeAttribute(attr.name);
      });
    });
    return root.innerHTML;
  }

  // adapter.notation 규칙 적용 (예: 화학식 아래첨자 자동 변환).
  // content 문자열에는 이미 인라인 <b>/<sub>/<i> 등 신뢰된 HTML이 섞여 있을 수
  // 있으므로 이 함수는 있는 그대로의 HTML에 정규식 치환만 추가로 얹는다.
  function applyNotation(html, adapter) {
    if (!html) return "";
    var rules = (adapter && adapter.notation) || [];
    // 표기 규칙을 얹기 전에 먼저 걸러낸다 — 정규식이 걸러지지 않은 HTML 위에서
    // 돌지 않도록.
    var out = sanitizeHtml(html);
    rules.forEach(function (rule) {
      if (rule.render !== "chemical-subscript") return;
      try {
        var re = new RegExp(rule.pattern, "g");
        out = out.replace(re, function (whole) {
          // 문자+숫자 조합을 문자/<sub>숫자</sub> 로 분해
          return whole.replace(/(\d+)/g, "<sub>$1</sub>");
        });
      } catch (e) { /* 잘못된 패턴은 조용히 건너뜀 */ }
    });
    return out;
  }

  // 출처 결속 버튼 (지시서 §7.3). sourceSpan(page/line)이 있으면 그 citation을
  // 라벨로 보여주고, conceptId(학습자료 모듈 id)가 있으면 클릭 시 해당 모듈로
  // 이동한다 — "틀렸을 때 어디로 돌아갈지"가 자동으로 해결된다.
  function sourceRefBtn(ref) {
    ref = ref || {};
    var span = ref.sourceSpan;
    var hasSpan = span && (span.page != null || span.line != null);
    var hasConcept = !!ref.conceptId;
    if (!hasSpan && !hasConcept) return "";

    var label = hasSpan
      ? "p." + span.page + (Array.isArray(span.line) ? " " + span.line[0] + "~" + span.line[1] + "행" : "")
      : "원문 보기";

    var id = "srcbtn-" + Math.random().toString(36).slice(2, 9);
    if (hasConcept) {
      setTimeout(function () {
        var e = document.getElementById(id);
        if (e && global.StudyNav) e.addEventListener("click", function () { global.StudyNav.gotoModule(ref.conceptId); });
      }, 0);
    }
    return '<button type="button" class="source-btn" id="' + id + '"' + (hasConcept ? "" : " disabled") + '>📖 ' + esc(label) + "</button>";
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  // ── 블록 타입 렌더러 ──────────────────────────────────────
  var BLOCK_RENDERERS = {
    prose: function (b, ctx) {
      return el("p", "", applyNotation(b.text, ctx.adapter));
    },
    list: function (b, ctx) {
      var tag = b.ordered ? "ol" : "ul";
      var html = (b.items || []).map(function (i) { return "<li>" + applyNotation(i, ctx.adapter) + "</li>"; }).join("");
      return el(tag, "", html);
    },
    callout: function (b, ctx) {
      var tone = b.tone && ["blue", "teal"].indexOf(b.tone) >= 0 ? " " + b.tone : "";
      return el("div", "callout" + tone, applyNotation(b.text, ctx.adapter));
    },
    termGrid: function (b, ctx) {
      var html = (b.items || []).map(function (t) {
        return '<div class="term"><div class="t-name">' + applyNotation(t.name, ctx.adapter) +
          '</div><div class="t-def">' + applyNotation(t.def, ctx.adapter) + "</div></div>";
      }).join("");
      return el("div", "term-grid", html);
    },
    equation: function (b, ctx) {
      var html = '<span class="eq-num">' + esc(b.num || "") + '</span>' +
        '<div class="eq">' + esc(b.expr || "") + "</div>" +
        '<div class="eq-mean">' + applyNotation(b.meaning || "", ctx.adapter) + "</div>";
      return el("div", "eq-wrap", html);
    },
    table: function (b, ctx) {
      var cols = b.columns || [];
      var rows = b.rows || [];
      var hl = new Set(b.highlightRows || []);
      var thead = "<tr>" + cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr>";
      var tbody = rows.map(function (r, i) {
        return '<tr class="' + (hl.has(i) ? "hl" : "") + '">' +
          r.map(function (v) { return "<td>" + applyNotation(v, ctx.adapter) + "</td>"; }).join("") + "</tr>";
      }).join("");
      var wrap = el("div", "tbl-scroll");
      wrap.innerHTML = "<table><thead>" + thead + "</thead><tbody>" + tbody + "</tbody></table>";
      return wrap;
    },
    figureCard: function (b, ctx) {
      var html = (b.items || []).map(function (f) {
        var img = f.imageUri ? '<img src="' + esc(f.imageUri) + '" alt="' + esc(f.tag || "") + '">' : "";
        return '<div class="fig-card"><div class="f-tag">' + esc(f.tag || "") + "</div>" +
          "<p>" + applyNotation(f.caption, ctx.adapter) + "</p>" + img +
          (f.takeaway ? '<div class="f-line">' + applyNotation(f.takeaway, ctx.adapter) + "</div>" : "") +
          "</div>";
      }).join("");
      return el("div", "fig-grid", html);
    },
    qaList: function (b, ctx) {
      var html = (b.items || []).map(function (qa) {
        return '<details class="qa-card"><summary>' + applyNotation(qa.q, ctx.adapter) +
          '</summary><div class="ans">' + applyNotation(qa.a, ctx.adapter) + "</div></details>";
      }).join("");
      return el("div", "qa-list-grid", html);
    },
    diagram: function (b, ctx) {
      var inner = b.svg ? sanitizeHtml(b.svg) : (b.imageUri ? '<img src="' + esc(b.imageUri) + '">' : "");
      var html = '<figure><div class="diagram-frame">' + inner + "</div>" +
        (b.caption ? "<figcaption>" + applyNotation(b.caption, ctx.adapter) + "</figcaption>" : "") + "</figure>";
      return el("div", "", html);
    }
  };

  function renderBlock(block, ctx) {
    var fn = BLOCK_RENDERERS[block.type];
    if (!fn) {
      console.warn("[blocks.js] 알 수 없는 block.type:", block.type);
      return el("p", "", applyNotation(block.text || JSON.stringify(block), ctx.adapter));
    }
    return fn(block, ctx);
  }

  global.StudyBlocks = {
    PALETTE: PALETTE,
    catStyle: catStyle,
    esc: esc,
    sanitizeHtml: sanitizeHtml,
    applyNotation: applyNotation,
    sourceRefBtn: sourceRefBtn,
    el: el,
    renderBlock: renderBlock
  };
})(window);
