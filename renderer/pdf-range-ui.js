/* pdf-range-ui.js — "이 PDF의 어느 쪽을 쓸지" 고르는 UI.
   GitHub Pages 판과 아티팩트판의 생성 모달이 함께 쓴다.

   파일을 고르면 PDF 마다 한 칸이 생긴다. 북마크가 있는 책이면 챕터 목록이
   실제 쪽 범위와 함께 뜨고, 없으면 쪽 번호를 직접 적는 길만 남는다.
   스타일은 이 파일이 직접 주입한다 — style.css 는 과목 중립이라 건드리지 않는다. */
(function (global) {
  "use strict";
  var R = global.StudyPdfRange;
  var B = global.StudyBlocks;

  var STYLE_ID = "pdf-range-ui-style";
  var CSS = [
    ".prg{display:flex;flex-direction:column;gap:12px;margin-top:4px}",
    ".prg-file{border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--surface)}",
    ".prg-head{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;justify-content:space-between}",
    ".prg-name{font-weight:600;font-size:13.5px;color:var(--ink);word-break:break-all;min-width:0}",
    ".prg-pages{font-family:'IBM Plex Mono',monospace;font-size:11.5px;color:var(--ink-faint);white-space:nowrap}",
    ".prg-warn{margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--orange-soft);color:var(--orange);font-size:12.5px;line-height:1.55}",
    ".prg-modes{display:flex;flex-wrap:wrap;gap:12px;margin-top:10px}",
    ".prg-modes label{display:inline-flex;align-items:center;gap:5px;font-size:13px;color:var(--ink-soft);cursor:pointer}",
    ".prg-body{margin-top:10px}",
    ".prg-chaps{max-height:210px;overflow-y:auto;border:1px solid var(--line);border-radius:8px;padding:6px}",
    ".prg-chap{display:flex;align-items:flex-start;gap:7px;padding:4px 6px;border-radius:6px;font-size:13px;line-height:1.45;cursor:pointer}",
    ".prg-chap:hover{background:var(--surface-soft)}",
    ".prg-chap input{margin-top:3px;flex:none}",
    ".prg-chap .t{flex:1;min-width:0;color:var(--ink)}",
    ".prg-chap .p{font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--ink-faint);white-space:nowrap}",
    ".prg-input{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font-size:13px;font-family:'IBM Plex Mono',monospace}",
    ".prg-sum{margin-top:9px;font-size:12.5px;color:var(--ink-soft)}",
    ".prg-sum b{color:var(--blue)}",
    ".prg-busy{font-size:12.5px;color:var(--ink-faint)}"
  ].join("\n");

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* mount(container) -> { setFiles(FileList), selection(), hasPending() }
     selection() 은 { 파일명: Set<number> } 를 돌려준다. 전체를 쓰는 파일은 담기지 않는다. */
  function mount(container) {
    ensureStyle();
    var wrap = el("div", "prg");
    container.appendChild(wrap);
    var states = [];   // { file, numPages, chapters, mode, chosen:Set|null, loading }

    function selection() {
      var out = {};
      states.forEach(function (st) {
        if (st.mode !== "all" && st.chosen && st.chosen.size) out[st.file.name] = st.chosen;
      });
      return out;
    }
    function hasPending() { return states.some(function (s) { return s.loading; }); }

    function renderOne(st) {
      var box = el("div", "prg-file");

      var head = el("div", "prg-head");
      head.appendChild(el("div", "prg-name", st.file.name));
      var pg = el("div", "prg-pages", st.loading ? "살펴보는 중…" : ("전체 " + st.numPages + "쪽"));
      head.appendChild(pg);
      box.appendChild(head);

      if (st.loading) { box.appendChild(el("div", "prg-busy", "목차를 읽고 있습니다.")); return box; }
      if (st.error) {
        box.appendChild(el("div", "prg-warn", "이 PDF를 열지 못했습니다: " + st.error + " — 전체를 그대로 보냅니다."));
        return box;
      }

      // 책 분량이면 범위를 좁히라고 먼저 말해준다
      if (st.numPages > 40 && st.mode === "all") {
        box.appendChild(el("div", "prg-warn",
          st.numPages + "쪽 전체를 보내면 시간이 오래 걸리고, 책 한 권짜리 학습 자료가 나와 쓸모가 떨어집니다. " +
          "공부할 챕터나 쪽 범위를 골라주세요."));
      }

      var modes = el("div", "prg-modes");
      var nm = "prg-" + st.idx;
      [["all", "전체 " + st.numPages + "쪽"],
       ["chap", "챕터 고르기" + (st.chapters.length ? " (" + st.chapters.length + "개)" : " — 목차 없음")],
       ["range", "쪽 직접 적기"]].forEach(function (m) {
        var lab = el("label");
        var r = document.createElement("input");
        r.type = "radio"; r.name = nm; r.value = m[0];
        r.checked = (st.mode === m[0]);
        if (m[0] === "chap" && !st.chapters.length) r.disabled = true;
        r.addEventListener("change", function () {
          st.mode = m[0];
          if (m[0] === "all") st.chosen = null;
          redraw();
        });
        lab.appendChild(r);
        lab.appendChild(document.createTextNode(m[1]));
        modes.appendChild(lab);
      });
      box.appendChild(modes);

      var body = el("div", "prg-body");

      if (st.mode === "chap" && st.chapters.length) {
        var list = el("div", "prg-chaps");
        st.chapters.forEach(function (c, i) {
          var row = el("label", "prg-chap");
          var cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = !!(st.picked && st.picked.has(i));
          cb.addEventListener("change", function () {
            st.picked = st.picked || new Set();
            if (cb.checked) st.picked.add(i); else st.picked.delete(i);
            recomputeChapters(st);
            drawSummary();
          });
          var t = el("span", "t", "  ".repeat(Math.min(c.depth, 3)) + c.title);
          var p = el("span", "p", "p." + c.from + (c.to > c.from ? "–" + c.to : ""));
          row.appendChild(cb); row.appendChild(t); row.appendChild(p);
          list.appendChild(row);
        });
        body.appendChild(list);
      } else if (st.mode === "range") {
        var inp = document.createElement("input");
        inp.type = "text";
        inp.className = "prg-input";
        inp.placeholder = "예:  120-145,  160,  200-212";
        inp.value = st.rangeText || "";
        inp.addEventListener("input", function () {
          st.rangeText = inp.value;
          st.chosen = R.parseRange(inp.value, st.numPages);
          drawSummary();
        });
        body.appendChild(inp);
      }

      var sum = el("div", "prg-sum");
      body.appendChild(sum);
      box.appendChild(body);

      function drawSummary() {
        if (st.mode === "all") { sum.innerHTML = "<b>전체 " + st.numPages + "쪽</b>을 보냅니다."; return; }
        if (!st.chosen || !st.chosen.size) {
          sum.textContent = st.mode === "chap" ? "고른 챕터가 없습니다 — 전체를 보냅니다." : "쪽을 적지 않으면 전체를 보냅니다.";
          return;
        }
        sum.innerHTML = "보낼 쪽: <b>" + B.esc(R.describe(st.chosen)) + "</b>";
      }
      drawSummary();
      return box;
    }

    function recomputeChapters(st) {
      var set = new Set();
      (st.picked ? Array.from(st.picked) : []).forEach(function (i) {
        var c = st.chapters[i];
        if (!c) return;
        for (var p = c.from; p <= c.to; p++) set.add(p);
      });
      st.chosen = set.size ? set : null;
    }

    function redraw() {
      wrap.innerHTML = "";
      states.forEach(function (st) { wrap.appendChild(renderOne(st)); });
    }

    function setFiles(files) {
      states = [];
      wrap.innerHTML = "";
      var pdfs = Array.prototype.filter.call(files || [], function (f) {
        return /\.pdf$/i.test(f.name || "");
      });
      if (!pdfs.length) return;

      pdfs.forEach(function (f, i) {
        var st = { file: f, idx: i, numPages: 0, chapters: [], mode: "all", chosen: null, picked: new Set(), loading: true };
        states.push(st);
      });
      redraw();

      states.forEach(function (st) {
        R.inspect(st.file).then(function (info) {
          st.numPages = info.numPages;
          st.chapters = info.chapters;
          st.loading = false;
          // 책 분량이고 목차가 있으면 챕터 고르기로 먼저 데려간다
          if (st.numPages > 40 && st.chapters.length) st.mode = "chap";
          redraw();
        }).catch(function (e) {
          st.loading = false;
          st.error = (e && e.message) || String(e);
          redraw();
        });
      });
    }

    return { setFiles: setFiles, selection: selection, hasPending: hasPending };
  }

  global.StudyPdfRangeUI = { mount: mount };
})(window);
