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

  /* ── 과목 아이콘 ──────────────────────────────────────────
     선택 화면은 자료를 아이콘 격자로 보여준다. 제목은 두 줄까지만 보이므로
     "어느 자료인가"를 알아보는 일은 글자가 아니라 색과 글리프가 한다.

     둘 다 **어댑터**(과목)에서 온다 — 자료마다 따로 고르지 않는다. 그래야
     같은 과목 자료가 쌓여도 한 덩어리로 보인다. 다만 같은 과목 자료가 여럿일
     때 전부 같은 색이면 서로 구별이 안 되므로, 어댑터는 색 하나가 아니라
     **색 가족**을 주고 그 안에서 콘텐츠 id 로 하나를 고른다.

     어댑터에 icon 이 없어도 화면은 돌아간다 — 중립 색과 문서 글리프로 내려간다.
     렌더러는 과목을 모르는 채로 있어야 하므로 여기에 과목 이름은 없다. */
  var GLYPHS = {
    // 선으로만 그린다. 면으로 그리면 작은 크기에서 뭉개진다.
    flask: '<path d="M9 3v6.5L4.6 17.4A2 2 0 0 0 6.3 20.5h11.4a2 2 0 0 0 1.7-3.1L15 9.5V3"/><path d="M7.5 3h9"/><path d="M7 14h10"/>',
    atom: '<circle cx="12" cy="12" r="2.4"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(60 12 12)"/>',
    thermo: '<path d="M4 18.5h16"/><path d="M6.5 18.5c0-4 2-5.5 2-8.5"/><path d="M17.5 18.5c0-4-2-5.5-2-8.5"/><path d="M7 6.5h10"/><path d="M9.5 10h5"/>',
    wave: '<path d="M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/><path d="M3 18h18"/><path d="M3 6h5"/>',
    chart: '<path d="M4 19.5V4.5"/><path d="M4 19.5h16"/><path d="m7.5 15 3.5-4.5 3 2.5 4-6"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><ellipse cx="12" cy="12" rx="4" ry="8.5"/>',
    leaf: '<path d="M19.5 4.5c0 8-5 12.5-11 12.5H5.5C5.5 9 11 4.5 19.5 4.5Z"/><path d="M5 20c2.5-5 6-8 11-10"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.4M12 18.6V21M4.2 7.5l2 1.2M17.8 15.3l2 1.2M4.2 16.5l2-1.2M17.8 8.7l2-1.2"/>',
    sigma: '<path d="M17.5 5.5H6.8l5.4 6.4-5.4 6.6h10.7"/>',
    book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a1.6 1.6 0 0 0-1.6-1.6H4Z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a1.6 1.6 0 0 1 1.6-1.6H20Z"/>',
    circuit: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6h6a4 4 0 0 1 4 4v6"/><path d="M6 8v6a4 4 0 0 0 4 4h6"/>',
    scale: '<path d="M12 4.5V20"/><path d="M7 20h10"/><path d="M4 9h16"/><path d="M4 9l-2 5a3 3 0 0 0 4 0Z"/><path d="M20 9l2 5a3 3 0 0 1-4 0Z"/>',
    doc: '<path d="M6.5 3.5h7L18 8v12a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 20V5a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="M13.5 3.5V8H18"/><path d="M8.5 13h7"/><path d="M8.5 16.5h4.5"/>'
  };

  // 중립 색 가족 — 어댑터가 색을 주지 않을 때. style.css 의 토큰과 같은 값이다.
  var ICON_FALLBACK = ["#1E4E6B", "#276E62", "#A6392B", "#C8631F", "#4C5C58"];

  function hashOf(str) {
    var h = 0, s = String(str == null ? "" : str);
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  /* adapter 는 없을 수도 있다(어댑터를 못 읽은 경우) — 그때도 아이콘은 나온다.
     colors 를 함께 돌려주는 이유: 같은 과목 자료 둘이 우연히 같은 색을 뽑으면
     격자에서 구별이 안 된다. 그때 호출하는 쪽이 가족 안의 다음 색으로 비켜갈 수
     있도록 선택지를 같이 준다(render.js fillGrid). */
  function iconFor(adapter, contentId) {
    var icon = (adapter && adapter.icon) || {};
    var colors = icon.colors;
    if (!Array.isArray(colors) || !colors.length) colors = icon.color ? [icon.color] : ICON_FALLBACK;
    var at = hashOf(contentId || (adapter && adapter.id)) % colors.length;
    var glyph = GLYPHS[icon.glyph] ? icon.glyph : "doc";
    return { color: colors[at], colors: colors, at: at, glyph: glyph };
  }

  // size 는 바깥 사각형의 한 변(px). 모서리는 30%, 글리프는 48% — Icon 규격.
  // color 를 주면 그 색을 쓴다(겹침을 피해 비켜간 색).
  function iconHtml(adapter, contentId, size, label, color) {
    var it = iconFor(adapter, contentId);
    if (color) it.color = color;
    var g = Math.round(size * 0.48);
    return '<span class="subj-icon" style="width:' + size + "px;height:" + size + "px;" +
      "border-radius:" + Math.round(size * 0.3) + "px;background:" + it.color + '">' +
      '<svg width="' + g + '" height="' + g + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
      (label ? 'role="img" aria-label="' + esc(label) + '"' : 'aria-hidden="true"') + ">" +
      GLYPHS[it.glyph] + "</svg></span>";
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  // ── 연습문제 3라운드 게이트 ──────────────────────
  var PROB_DWELL_MS = 25000;   // "모르겠어요" 가 열리기까지 기다리는 시간
  var PROB_MIN_CHARS = 12;     // 이만큼 적으면 바로 제출할 수 있다

  var PROB_ROUNDS = [
    { label: "1라운드 · 혼자 생각",
      ask: "식을 쓰기 전에 <b>어떻게 접근할지</b>부터 적어보세요. 무엇을 구해야 하고, 무엇이 주어져 있나요?",
      ph: "예) 주어진 값으로 먼저 ○○를 구하고, 거기서 △△를 얻으면 될 것 같다",
      opens: "hint", opensLabel: "힌트" },
    { label: "2라운드 · 힌트 보고 다시",
      ask: "힌트를 봤습니다. 이번엔 <b>쓰는 식과 대입하는 숫자</b>를 적어보세요.",
      ph: "예) A = εlc 에 ε=…, l=…, c=… 를 넣으면 …",
      opens: "steps", opensLabel: "풀이 과정" },
    { label: "3라운드 · 풀이 보고 내 답",
      ask: "풀이 과정을 봤으니, 이제 <b>최종 답을 단위까지</b> 써보세요.",
      ph: "예) 0.38 pptv",
      opens: "answer", opensLabel: "답" }
  ];

  // progress 가 없는 환경(미리보기 등)에서도 화면은 돌아가야 한다.
  var probMemory = {};
  function probStore(ctx) {
    var pr = ctx && ctx.progress;
    if (pr && typeof pr.get === "function") {
      return {
        get: function () { return pr.get("probAttempts", {}) || {}; },
        set: function (all) { pr.set("probAttempts", all); }
      };
    }
    return { get: function () { return probMemory; }, set: function (all) { probMemory = all; } };
  }

  function problemCard(p, i, ctx) {
    var store = probStore(ctx);
    var key = (ctx && ctx.blockKey ? ctx.blockKey : "b") + "#" + (p.n != null ? p.n : i);
    var saved = (store.get() || {})[key];
    var state = { round: (saved && saved.round) || 0, notes: (saved && saved.notes) || [] };
    function save() {
      var all = store.get() || {};
      all[key] = state;
      store.set(all);
    }

    var card = el("div", "prob-card");
    card.dataset.probKey = key;

    var head = el("div", "prob-head");
    head.innerHTML = '<span class="prob-n">' + esc(p.n ? ("문제 " + p.n) : ("문제 " + (i + 1))) + "</span>";
    // 교과서가 답을 주지 않아 직접 푼 문제는 눈에 띄게 표시한다 — 검산하라는 뜻
    if (p.source === "derived") {
      head.innerHTML += '<span class="prob-flag" title="교과서에 답이 없어 직접 푼 결과입니다">검산 필요</span>';
    }
    var dots = el("span", "prob-dots");
    head.appendChild(dots);
    card.appendChild(head);

    card.appendChild(el("div", "prob-q", applyNotation(p.question, ctx.adapter)));
    if (p.given) card.appendChild(el("div", "prob-given", applyNotation(p.given, ctx.adapter)));

    // 라운드마다 열리는 자료. 내용이 없는 칸은 아예 만들지 않는다.
    var panels = {};
    function addPanel(kind, label, html) {
      if (!html) return;
      var panel = el("div", "prob-reveal prob-" + kind,
        '<span class="prob-reveal-label">' + esc(label) + "</span>" + html);
      panel.hidden = true;
      card.appendChild(panel);
      panels[kind] = panel;
    }
    addPanel("hint", "힌트", p.hint ? applyNotation(p.hint, ctx.adapter) : "");
    addPanel("steps", "풀이 과정", (p.steps && p.steps.length)
      // ol 이 번호를 붙이므로 본문이 들고 온 번호(① 또는 "1)")는 떼어낸다 —
      // 안 떼면 "1. ① ..." 처럼 두 번 매겨진다. 숫자로 시작하는 정상 문장을
      // 다치게 하지 않으려고 뒤에 . 나 ) 가 붙은 경우만 번호로 본다.
      ? "<ol>" + p.steps.map(function (st) {
          return "<li>" + applyNotation(String(st).replace(/^\s*(?:[①-⑳]|\d+[.)])\s*/, ""), ctx.adapter) + "</li>";
        }).join("") + "</ol>"
      : "");
    addPanel("answer", "답", p.answer ? applyNotation(p.answer, ctx.adapter) : "");

    var work = el("div", "prob-work");
    card.appendChild(work);
    var log = el("div", "prob-log");
    log.hidden = true;
    card.appendChild(log);

    var timer = null;

    function drawDots() {
      var out = "";
      for (var r = 0; r < PROB_ROUNDS.length; r++) {
        var cls = r < state.round ? "on" : (r === state.round ? "now" : "");
        out += '<span class="prob-dot ' + cls + '"></span>';
      }
      out += '<span class="prob-dot-lab">' + Math.min(state.round, 3) + " / 3 라운드</span>";
      dots.innerHTML = out;
    }

    function revealUpTo(round) {
      for (var r = 0; r < round; r++) {
        var panel = panels[PROB_ROUNDS[r].opens];
        if (panel) panel.hidden = false;
      }
    }

    function finish() {
      if (panels.answer) {
        work.hidden = true;
        work.innerHTML = "";
      } else {
        work.hidden = false;
        work.innerHTML = '<p class="prob-nudge">이 문제는 자료에 답이 실려 있지 않습니다. ' +
          "적어 둔 세 번의 기록을 직접 검산해 보세요.</p>";
      }
      log.hidden = false;
      log.innerHTML = '<div class="prob-log-head">내가 적은 것</div>' +
        PROB_ROUNDS.map(function (r, idx) {
          var note = state.notes[idx];
          var body = note ? "<p>" + esc(note) + "</p>" : '<p class="prob-log-skip">건너뜀</p>';
          return '<div class="prob-log-row"><span class="prob-log-n">' +
            esc(r.label.split(" · ")[0]) + "</span>" + body + "</div>";
        }).join("") +
        '<button type="button" class="prob-btn prob-again">처음부터 다시 풀기</button>';
      log.querySelector(".prob-again").addEventListener("click", function () {
        state = { round: 0, notes: [] };
        save();
        Object.keys(panels).forEach(function (k) { panels[k].hidden = true; });
        log.hidden = true;
        drawRound();
      });
      card.dispatchEvent(new CustomEvent("prob:solved", { bubbles: true }));
    }

    function drawRound() {
      drawDots();
      if (timer) { clearInterval(timer); timer = null; }
      if (state.round >= PROB_ROUNDS.length) { finish(); return; }

      var r = PROB_ROUNDS[state.round];
      work.hidden = false;
      work.innerHTML =
        '<div class="prob-round-lab">' + esc(r.label) + "</div>" +
        '<p class="prob-ask">' + r.ask + "</p>" +
        '<textarea class="prob-note" rows="3" placeholder="' + esc(r.ph) + '"></textarea>' +
        '<div class="prob-actions">' +
          '<button type="button" class="prob-btn prob-submit" disabled>적은 대로 제출</button>' +
          '<button type="button" class="prob-btn prob-skip" disabled>모르겠어요</button>' +
        "</div>" +
        '<p class="prob-nudge">' +
          (panels[r.opens]
            ? "제출하면 <b>" + esc(r.opensLabel) + "</b>이(가) 열립니다."
            : "제출하면 다음 라운드로 넘어갑니다.") +
          " 틀려도 됩니다 — 적어 본 것과 정답을 나중에 나란히 놓고 보는 게 목적입니다.</p>";

      var ta = work.querySelector(".prob-note");
      var submit = work.querySelector(".prob-submit");
      var skip = work.querySelector(".prob-skip");

      ta.addEventListener("input", function () {
        submit.disabled = ta.value.trim().length < PROB_MIN_CHARS;
      });

      // "모르겠어요" 는 처음 25초 동안 잠겨 있다. 남은 시간을 버튼에 적어 둬야
      // 고장난 버튼으로 오해하지 않는다.
      var until = Date.now() + PROB_DWELL_MS;
      function tick() {
        var left = Math.ceil((until - Date.now()) / 1000);
        if (left > 0) {
          skip.textContent = "모르겠어요 (" + left + "초)";
          skip.disabled = true;
        } else {
          skip.textContent = "모르겠어요 — 넘어가기";
          skip.disabled = false;
          if (timer) { clearInterval(timer); timer = null; }
        }
      }
      tick();
      timer = setInterval(tick, 1000);

      function advance(note) {
        state.notes[state.round] = note;
        state.round += 1;
        save();
        var panel = panels[r.opens];
        if (panel) panel.hidden = false;
        drawRound();
      }
      submit.addEventListener("click", function () {
        var v = ta.value.trim();
        if (v.length < PROB_MIN_CHARS) return;
        advance(v);
      });
      skip.addEventListener("click", function () {
        if (skip.disabled) return;
        advance(ta.value.trim() || "");
      });
    }

    revealUpTo(state.round);
    drawRound();
    return card;
  }

  /* figureCard 의 그림 주소. "fig:<id>" 는 PDF 에서 잘라 온 그림(content.figures)을
     가리킨다. 모델이 적은 주소를 그대로 믿지 않고, 이 앱이 만든 것(/_blob/, 이미지
     data URL)과 https 주소만 쓴다. */
  function figureUrl(uri, ctx) {
    if (!uri || typeof uri !== "string") return "";
    if (uri.indexOf("fig:") === 0) {
      var f = ctx && ctx.figures && ctx.figures[uri.slice(4)];
      uri = f && f.url;
      if (!uri) return "";
    }
    if (/^\/_blob\/[A-Za-z0-9_\-.]+$/.test(uri)) return uri;
    if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(uri)) return uri;
    if (/^https:\/\//i.test(uri)) return uri;
    if (/^(\.\.?\/)?[A-Za-z0-9_\-./]+\.(png|jpe?g|webp|gif|svg)$/i.test(uri)) return uri; // 번들된 정적 그림
    return "";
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
        var uri = figureUrl(f.imageUri, ctx);
        var img = uri ? '<img class="zoomable" loading="lazy" src="' + esc(uri) + '" alt="' + esc(f.tag || f.caption || "그림") + '">' : "";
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
    // 연습문제 + 풀이. 문제만 먼저 보이고 힌트→풀이→답 순으로 열린다 —
    // 먼저 스스로 풀어보게 하려는 것이라, 답을 바로 펼쳐두지 않는다.
    // "다시 풀어보기" 버튼은 problem-solve.js 가 나중에 붙인다(없으면 안 붙음).
    /* 연습문제 — 정답은 세 번 고민한 뒤에 열린다.

       전에는 힌트·풀이·답 세 단추를 나란히 두고 눌러서 펼치게 했는데, 그건
       "답 보기" 버튼을 예쁘게 포장한 것에 지나지 않았다. 모르는 문제 앞에서
       사람은 당연히 답부터 누른다. 그래서 순서를 강제한다.

         1라운드  문제만 보고 접근을 적는다     → 제출하면 힌트가 열린다
         2라운드  힌트를 보고 식을 적는다       → 제출하면 풀이 과정이 열린다
         3라운드  풀이를 보고 최종 답을 적는다  → 제출하면 답이 열린다

       빠져나갈 길은 둔다 — 정말 막혔는데 갇히면 공부 자체를 그만두게 되기
       때문이다. 다만 "모르겠어요" 는 라운드 시작 후 25초 동안 눌리지 않는다.
       12자 이상 적으면 그 즉시 제출되니, 성실하게 푸는 쪽이 늘 더 빠르다.

       기록은 progress 에 남는다. 끝나면 세 번에 걸쳐 내가 뭐라고 적었는지가
       정답 옆에 나란히 선다 — 어디서 어긋났는지는 거기서 보인다. */
    problemSet: function (b, ctx) {
      var wrap = el("div", "prob-set");
      (b.items || []).forEach(function (p, i) {
        wrap.appendChild(problemCard(p, i, ctx));
      });
      return wrap;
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
    iconFor: iconFor,
    iconHtml: iconHtml,
    renderBlock: renderBlock
  };
})(window);
