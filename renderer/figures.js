/* figures.js — PDF 에서 그림·표를 잘라 학습자료에 넣는다 (선택 기능).

   "새 자료로 만들기"에서 사용자가 켜면, 고른 쪽들을 그림으로 그려 Claude 에게
   보여 주고 그림·표가 있는 영역(상자)을 받아 잘라낸다. 잘라낸 것마다 한 번 더
   물어 "이 그림에서 읽어야 할 것" 한 줄과 읽는 법을 받고, 표는 글자로 옮겨 적게
   한다(읽히는 경우만). 결과는 content.figures 에 { id: {...} } 로 들어가고,
   학습 모듈의 figureCard 는 imageUri 에 "fig:<id>" 를 적어 가리킨다.

   그림 파일은 아티팩트의 assets 저장소에 올린다 — 콘텐츠 문서 한 개는 240KB
   상한이라 그림을 통째로 넣을 수 없다. assets 를 못 쓰는 사람(권한 없음 등)은
   작게 줄인 JPEG 를 콘텐츠 안에 직접 넣되, 합쳐서 일정 크기를 넘으면 거기서 멈춘다.

   이 파일에도 과목 이름이 등장하면 안 된다. */
(function (global) {
  "use strict";

  var MAX_PAGES = 30;          // 그림을 찾아볼 최대 쪽 수 (생성 시간·한도 보호)
  var RENDER_W = 1600;         // 쪽을 그릴 폭(px)
  var UPLOAD_MAX_W = 1400;     // 올릴 그림의 최대 폭
  var INLINE_MAX_W = 820;      // assets 없이 넣을 때의 최대 폭
  var INLINE_BUDGET = 110 * 1024;  // assets 없이 넣을 때 그림 전체 합계 상한(문자 수)

  function waitForPdfjs() {
    if (global.StudyPdfRange) return global.StudyPdfRange.waitForPdfjs();
    return Promise.resolve(global.pdfjsLib || null);
  }

  function openPdf(file) {
    return waitForPdfjs().then(function (pdfjsLib) {
      if (!pdfjsLib) throw new Error("PDF 처리기를 불러오지 못했습니다.");
      return file.arrayBuffer().then(function (buf) {
        return pdfjsLib.getDocument({
          data: buf,
          cMapUrl: global.__pdfjsCmapUrl, cMapPacked: true,
          standardFontDataUrl: global.__pdfjsFontUrl
        }).promise;
      });
    });
  }

  function renderPage(pdf, n) {
    return pdf.getPage(n).then(function (page) {
      var vp0 = page.getViewport({ scale: 1 });
      var scale = Math.min(3, RENDER_W / vp0.width);
      var vp = page.getViewport({ scale: scale });
      var c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { return c; });
    });
  }

  function toBlob(canvas, type, q) {
    return new Promise(function (res) { canvas.toBlob(function (b) { res(b); }, type || "image/jpeg", q || 0.88); });
  }

  function scaled(canvas, maxW) {
    if (canvas.width <= maxW) return canvas;
    var k = maxW / canvas.width;
    var o = document.createElement("canvas");
    o.width = Math.round(canvas.width * k); o.height = Math.round(canvas.height * k);
    var ctx = o.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, o.width, o.height);
    ctx.drawImage(canvas, 0, 0, o.width, o.height);
    return o;
  }

  function crop(canvas, box) {
    var b = box.map(Number), pad = 10;
    var x0 = Math.max(0, b[0] / 1000 * canvas.width - pad), y0 = Math.max(0, b[1] / 1000 * canvas.height - pad);
    var x1 = Math.min(canvas.width, b[2] / 1000 * canvas.width + pad), y1 = Math.min(canvas.height, b[3] / 1000 * canvas.height + pad);
    if (!(x1 - x0 >= 50 && y1 - y0 >= 40)) return null;
    var o = document.createElement("canvas");
    o.width = Math.round(x1 - x0); o.height = Math.round(y1 - y0);
    var ctx = o.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, o.width, o.height);
    ctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, o.width, o.height);
    return o;
  }

  function parseLoose(text) {
    var t = String(text == null ? "" : text).trim();
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
    if (fence) t = fence[1].trim();
    var a = t.indexOf("["), o = t.indexOf("{");
    var start = (a >= 0 && (o < 0 || a < o)) ? a : o;
    var end = Math.max(t.lastIndexOf("]"), t.lastIndexOf("}"));
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
    return JSON.parse(t);
  }

  function askJson(sample, prompt, images, signal) {
    return sample(prompt, { modelTier: "default", images: images, signal: signal }).then(function (res) {
      return parseLoose((res && res.text) || "");
    });
  }

  var FIND_PROMPT = function (pageNos) {
    return [
      "첨부한 이미지들은 학습 자료의 페이지입니다. 순서대로 p." + pageNos.join(", p.") + " 입니다.",
      "각 페이지에서 학습에 쓸 만한 그림(Figure·그래프·사진·도식)과 표(Table) 영역을 찾아 주세요.",
      "- 본문 글, 머리글·바닥글, 로고, 장식은 제외합니다.",
      "- 그림 번호 캡션(예: 'Figure 3.' 'Table 2.')은 caption 에 옮기되, 상자에는 그림·표 본체만 넣습니다. 표는 제목 줄과 각주까지 넣어도 됩니다.",
      "- 좌표는 그 페이지 이미지의 왼쪽 위를 (0,0), 오른쪽 아래를 (1000,1000)으로 한 정수입니다. 축 눈금·범례·표의 마지막 줄이 잘리지 않게 넉넉히 잡으세요.",
      '출력: 설명 없이 JSON 배열 하나만. [{"page":페이지번호,"kind":"figure 또는 table","label":"Figure 3","caption":"캡션 원문 첫 문장(없으면 빈 문자열)","box":[x0,y0,x1,y1]}]  없으면 []'
    ].join("\n");
  };

  var EXPLAIN_PROMPT = function (items) {
    return [
      "첨부한 이미지들은 학습 자료에서 잘라 낸 그림·표입니다. 순서대로 아래 목록과 같습니다.",
      JSON.stringify(items.map(function (f) { return { id: f.id, kind: f.kind, label: f.label, caption: f.caption }; })),
      "각각에 대해 학습자가 무엇을 읽어야 하는지 적어 주세요.",
      "- takeaway: 이 그림·표에서 알아야 할 것 한 문장. 가능하면 숫자와 단위를 넣습니다.",
      "- explain: 읽는 법 2~3문장 — 축·열이 무엇이고, 어디를 먼저 보고, 무엇과 비교하는지.",
      "- table: kind 가 table 이고 글자가 또렷하게 읽힐 때만 {\"columns\":[...],\"rows\":[[...],...]} 로 옮겨 적습니다. 읽기 어렵거나 30줄을 넘으면 null.",
      "- 이미지에 보이지 않는 사실·숫자는 지어내지 않습니다. 불확실하면 [판독 불확실] 이라고 적습니다.",
      '출력: 설명 없이 JSON 하나만. {"items":[{"id":"...","takeaway":"...","explain":"...","table":null}]}'
    ].join("\n");
  };

  // 그림 파일을 저장한다: assets 가 되면 /_blob/ 주소, 아니면 작은 data URL.
  function storer() {
    var inlineUsed = 0, warned = false;
    var assetsP = (global.claude && global.claude.use)
      ? global.claude.use("assets").catch(function () { return null; })
      : Promise.resolve(null);
    return function store(canvas, onNote) {
      return assetsP.then(function (assets) {
        if (assets) {
          var c = scaled(canvas, UPLOAD_MAX_W);
          return toBlob(c, "image/jpeg", 0.9).then(function (blob) {
            return assets.upload(blob).then(function (r) {
              return { url: r.url || ("/_blob/" + r.id), assetId: r.id, w: c.width, h: c.height };
            });
          }).catch(function (e) {
            if (!warned) { warned = true; onNote("※ 그림 저장소에 올리지 못해 작게 줄여 넣습니다 — " + ((e && e.message) || e)); }
            return inline(canvas);
          });
        }
        return inline(canvas);
      });
    };
    function inline(canvas) {
      var c = scaled(canvas, INLINE_MAX_W);
      var url = c.toDataURL("image/jpeg", 0.72);
      if (inlineUsed + url.length > INLINE_BUDGET) return null;
      inlineUsed += url.length;
      return { url: url, w: c.width, h: c.height };
    }
  }

  function aborted(signal) {
    if (signal && signal.aborted) { var e = new Error("aborted"); e.name = "AbortError"; throw e; }
  }

  /* collect(opts) -> Promise<[{id, kind, label, caption, page, src, url, w, h, takeaway, explain, table}]>
     opts: files, pageSelection({파일명: Set}), sample, signal, onProgress */
  function collect(opts) {
    var note = opts.onProgress || function () {};
    var sample = opts.sample;
    var files = Array.prototype.filter.call(opts.files || [], function (f) { return /\.pdf$/i.test(f.name || ""); });
    if (!files.length || !sample) return Promise.resolve([]);

    var limitsP = (typeof sample.limits === "function") ? sample.limits().catch(function () { return null; }) : Promise.resolve(null);
    var store = storer();
    var out = [], seq = 0, crops = [];

    return limitsP.then(function (lim) {
      if (lim && !lim.images) throw new Error("이 화면에서는 Claude 에게 이미지를 보여 줄 수 없습니다");
      var per = Math.max(1, Math.min(6, (lim && lim.images && lim.images.maxCount) || 4));
      var budget = MAX_PAGES;

      return files.reduce(function (chain, file) {
        return chain.then(function () {
          if (budget <= 0) return;
          return openPdf(file).then(function (pdf) {
            var sel = opts.pageSelection && opts.pageSelection[file.name];
            var pages = [];
            for (var i = 1; i <= pdf.numPages; i++) if (!sel || sel.has(i)) pages.push(i);
            if (pages.length > budget) {
              note("※ 그림은 앞쪽 " + budget + "쪽에서만 찾습니다 (" + file.name + ")");
              pages = pages.slice(0, budget);
            }
            budget -= pages.length;
            var batches = [];
            for (var k = 0; k < pages.length; k += per) batches.push(pages.slice(k, k + per));

            return batches.reduce(function (c2, nos) {
              return c2.then(function () {
                aborted(opts.signal);
                note("그림·표 찾는 중… " + file.name + " p." + nos[0] + (nos.length > 1 ? "–" + nos[nos.length - 1] : ""));
                return Promise.all(nos.map(function (n) { return renderPage(pdf, n); })).then(function (canvases) {
                  return Promise.all(canvases.map(function (c) { return toBlob(scaled(c, 1400), "image/jpeg", 0.85); })).then(function (blobs) {
                    return askJson(sample, FIND_PROMPT(nos), blobs, opts.signal).then(function (found) {
                      (Array.isArray(found) ? found : []).forEach(function (fg) {
                        var idx = nos.indexOf(Number(fg.page));
                        if (idx < 0 || !Array.isArray(fg.box) || fg.box.length !== 4) return;
                        var piece = crop(canvases[idx], fg.box);
                        if (!piece) return;
                        seq++;
                        crops.push({
                          id: "f" + seq,
                          kind: fg.kind === "table" ? "table" : "figure",
                          label: String(fg.label || (fg.kind === "table" ? "Table" : "Figure")).slice(0, 40),
                          caption: String(fg.caption || "").slice(0, 300),
                          page: nos[idx], src: file.name, canvas: piece
                        });
                      });
                    }, function (e) {
                      if (e && (e.name === "AbortError" || e.code === "aborted")) throw e;
                      if (e && e.code === "rate_limited") throw e;
                      note("※ p." + nos[0] + "… 에서 그림을 찾지 못하고 넘어갑니다");
                    });
                  });
                });
              });
            }, Promise.resolve());
          });
        });
      }, Promise.resolve()).then(function () {
        if (!crops.length) return [];
        note("그림·표 " + crops.length + "개를 찾았습니다. 해설을 붙이는 중…");
        // 해설: 잘라 낸 것을 묶어 보여 주고 takeaway·읽는 법·표 옮겨 적기를 받는다
        var groups = [];
        for (var g = 0; g < crops.length; g += per) groups.push(crops.slice(g, g + per));
        var notes = {};
        return groups.reduce(function (c3, grp) {
          return c3.then(function () {
            aborted(opts.signal);
            return Promise.all(grp.map(function (f) { return toBlob(scaled(f.canvas, 1200), "image/jpeg", 0.88); })).then(function (blobs) {
              return askJson(sample, EXPLAIN_PROMPT(grp), blobs, opts.signal).then(function (r) {
                ((r && r.items) || []).forEach(function (it) { if (it && it.id) notes[it.id] = it; });
              }, function (e) {
                if (e && (e.name === "AbortError" || e.code === "aborted")) throw e;
                note("※ 일부 그림은 해설 없이 넣습니다");
              });
            });
          });
        }, Promise.resolve()).then(function () {
          note("그림·표 저장하는 중…");
          return crops.reduce(function (c4, f) {
            return c4.then(function () {
              return store(f.canvas, note).then(function (saved) {
                if (!saved) return;
                var n = notes[f.id] || {};
                var table = (f.kind === "table" && n.table && Array.isArray(n.table.columns) && Array.isArray(n.table.rows)) ? {
                  columns: n.table.columns.map(String).slice(0, 12),
                  rows: n.table.rows.slice(0, 30).map(function (r) { return (Array.isArray(r) ? r : []).map(String).slice(0, 12); })
                } : null;
                out.push({
                  id: f.id, kind: f.kind, label: f.label, caption: f.caption, page: f.page, src: f.src,
                  url: saved.url, assetId: saved.assetId || null, w: saved.w, h: saved.h,
                  takeaway: String(n.takeaway || "").slice(0, 400),
                  explain: String(n.explain || "").slice(0, 800),
                  table: table
                });
              });
            });
          }, Promise.resolve()).then(function () {
            if (out.length < crops.length) note("※ 크기 한도 때문에 그림 " + (crops.length - out.length) + "개는 넣지 못했습니다.");
            return out;
          });
        });
      });
    });
  }

  // 모듈 프롬프트에 덧붙일 목록 — 모델이 figureCard 에 "fig:<id>" 로 배치하게 한다
  function promptList(figs) {
    if (!figs || !figs.length) return "";
    return "\n\n자료에서 잘라 온 그림·표 목록입니다. 관련 내용을 다루는 모듈에 figureCard 로 배치하세요. " +
      "figureCard 의 items 에 {\"tag\":\"<label>\",\"caption\":\"<이 그림을 왜 보는지 한 문장>\",\"imageUri\":\"fig:<id>\",\"takeaway\":\"<읽어야 할 것>\"} 를 넣습니다. " +
      "imageUri 는 반드시 목록에 있는 id 를 \"fig:\" 뒤에 붙여 씁니다. 한 그림을 두 번 넣지 마세요.\n" +
      JSON.stringify(figs.map(function (f) {
        return { id: f.id, kind: f.kind, label: f.label, page: f.page, caption: f.caption, takeaway: f.takeaway };
      }));
  }

  // 모듈 어디에도 배치되지 않은 그림·표를 모아 마지막 모듈로 붙인다
  function gatherModule(figs, modules, adapter) {
    if (!figs || !figs.length) return null;
    var used = {};
    (modules || []).forEach(function (m) {
      (m.blocks || []).forEach(function (b) {
        if (b && b.type === "figureCard") (b.items || []).forEach(function (it) {
          var u = it && it.imageUri;
          if (typeof u === "string" && u.indexOf("fig:") === 0) used[u.slice(4)] = true;
        });
      });
    });
    var rest = figs.filter(function (f) { return !used[f.id]; });
    var withTable = figs.filter(function (f) { return f.table; });
    if (!rest.length && !withTable.length) return null;
    var ids = ((adapter && adapter.moduleCategories) || []).map(function (c) { return c.id; });
    var cat = ["fig", "figure", "graph", "exp", "concept"].filter(function (c) { return ids.indexOf(c) >= 0; })[0] || ids[0] || "concept";
    var blocks = [{ type: "callout", tone: "teal",
      text: "<b>원문 그림·표 —</b> 자료에서 그대로 잘라 온 것입니다. 그림을 누르면 크게 볼 수 있습니다. 해설은 자동으로 붙인 것이라 원문과 대조해 보세요." }];
    rest.forEach(function (f) {
      blocks.push({ type: "figureCard", items: [{
        tag: f.label + (f.page ? " · p." + f.page : ""), caption: f.caption || f.explain || "",
        imageUri: "fig:" + f.id, takeaway: f.takeaway || ""
      }] });
      if (f.explain && f.caption) blocks.push({ type: "prose", text: f.explain });
    });
    withTable.forEach(function (f) {
      blocks.push({ type: "callout", tone: "blue", text: "<b>" + escHtml(f.label) + " 옮겨 적기 —</b> 그림으로 자른 표를 글자로 옮긴 것입니다. 숫자는 원문 그림과 꼭 대조하세요." });
      blocks.push({ type: "table", columns: f.table.columns, rows: f.table.rows, highlightRows: [] });
    });
    var ids2 = {}; (modules || []).forEach(function (m) { ids2[m.id] = true; });
    var k = (modules || []).length + 1; while (ids2["m" + k]) k++;
    return { id: "m" + k, category: cat, title: "자료 속 그림·표 — 원문 그대로 보기", blocks: blocks };
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // content.figures 에 넣을 모양
  function toContentMap(figs) {
    var map = {};
    (figs || []).forEach(function (f) {
      map[f.id] = { kind: f.kind, label: f.label, caption: f.caption, page: f.page, src: f.src,
        url: f.url, assetId: f.assetId, w: f.w, h: f.h, takeaway: f.takeaway };
    });
    return map;
  }

  global.StudyFigures = {
    collect: collect,
    promptList: promptList,
    gatherModule: gatherModule,
    toContentMap: toContentMap
  };
})(window);
