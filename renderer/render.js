/* render.js — 뼈대 오케스트레이터. content JSON + adapter JSON 을 읽어
   전체 페이지를 구성한다. 이 파일에 특정 과목/콘텐츠 이름이 등장하면 실패다. */
(function (global) {
  "use strict";
  var B = global.StudyBlocks;

  var TAB_ORDER = ["guide", "read", "study", "cards", "output"];
  var TAB_COLOR = { guide: "ink", read: "blue", study: "blue", cards: "teal", output: "orange" };

  function qs(sel) { return document.querySelector(sel); }
  function htmlToPlainText(html) {
    var d = document.createElement("div");
    d.innerHTML = html;
    return d.textContent || "";
  }
  function qp(name, fallback) {
    var v = new URLSearchParams(location.search).get(name);
    return v || fallback;
  }

  function App() {
    this.root = document.body;
  }

  App.prototype.boot = function () {
    var self = this;
    var contentId = qp("content", null);

    if (!contentId) {
      this.renderPicker();
      return;
    }

    this.loadContentAndAdapter(contentId)
      .then(function (result) {
        self.content = result.content;
        self.adapter = result.adapter;
        self.progress = new global.StudyProgress(self.content.meta.id);
        self.init();
      })
      .catch(function (err) {
        document.body.innerHTML = '<div style="padding:40px;font-family:monospace;white-space:pre-wrap;">콘텐츠를 불러오지 못했습니다.\n' +
          'renderer/index.html 은 반드시 웹 서버로 열어야 합니다 (file:// 직접 열기는 fetch() 가 차단됩니다).\n' +
          '예: 이 폴더에서 `python3 -m http.server 8000` 실행 후 http://localhost:8000/renderer/?content=' + contentId + ' 접속.\n\n' +
          String(err);
      });
  };

  // 정적 파일(content/*.json, adapters/*.json)을 먼저 찾고, 없으면 이 브라우저에
  // 저장된(IndexedDB) 사용자 생성 콘텐츠/어댑터에서 찾는다 — "새 자료로 만들기"로
  // 만든 콘텐츠도 똑같은 방식(?content=id)으로 열 수 있게 하기 위함.
  function fetchJson(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error("not found: " + path);
      return r.json();
    });
  }
  App.prototype.loadContentAndAdapter = function (contentId) {
    return fetchJson("../content/" + contentId + ".json")
      .catch(function () {
        if (!global.StudyStorage) throw new Error("콘텐츠를 찾을 수 없습니다: " + contentId);
        return global.StudyStorage.getContent(contentId).then(function (c) {
          if (!c) throw new Error("콘텐츠를 찾을 수 없습니다: " + contentId);
          return c;
        });
      })
      .then(function (content) {
        return fetchJson("../adapters/" + content.adapter + ".json")
          .catch(function () {
            if (!global.StudyStorage) throw new Error("어댑터를 찾을 수 없습니다: " + content.adapter);
            return global.StudyStorage.getAdapter(content.adapter).then(function (a) {
              if (!a) throw new Error("어댑터를 찾을 수 없습니다: " + content.adapter);
              return a;
            });
          })
          .then(function (adapter) { return { content: content, adapter: adapter }; });
      });
  };

  // 쿼리 파라미터 없이 열었을 때: manifest 를 읽어 콘텐츠 선택 화면을 보여준다.
  // 렌더러 자체에는 어떤 콘텐츠 id도 하드코딩하지 않는다 (수용 테스트 A).
  // 정적 콘텐츠에 더해, 이 브라우저에 저장된 사용자 생성 콘텐츠도 함께 보여주고
  // "새 자료로 만들기" 카드로 ingest 모달을 연다.
  App.prototype.renderPicker = function () {
    var staticList = fetch("../content/manifest.json")
      .then(function (r) { return r.json(); })
      .then(function (list) {
        return Promise.all(list.map(function (entry) {
          return fetch("../content/" + entry.id + ".json").then(function (r) { return r.json(); })
            .then(function (c) { return summarize(c, false); });
        }));
      })
      .catch(function () { return []; });

    var storedList = (global.StudyStorage ? global.StudyStorage.listContents() : Promise.resolve([]))
      .then(function (list) {
        return list.map(function (c) { return summarize(c, true); });
      })
      .catch(function () { return []; });

    Promise.all([staticList, storedList]).then(function (pair) {
      var mine = pair[1];
      // 같은 id 가 양쪽에 있으면(예: 번들된 예시를 파일로 들여온 경우) 한 번만 보인다.
      var mineIds = {};
      mine.forEach(function (m) { mineIds[m.id] = true; });
      var samples = pair[0].filter(function (s) { return !mineIds[s.id]; });

      // 화면 순서 = 할 일 순서다. ① 무엇을 하는 곳인지 → ② 시작하는 두 가지 방법
      // → ③ 내가 가진 자료 → ④ 둘러볼 예시. 처음 온 사람은 ②에서 멈추고,
      // 다시 온 사람은 ③으로 바로 간다.
      document.body.innerHTML =
        '<div class="wrap">' +
          '<div class="hero">' +
            '<span class="eyebrow">스터디 가이드</span>' +
            '<h1>무엇을 공부할까요?</h1>' +
            '<p class="hero-lead">자료를 넣으면 <b>공부법 → 원문 읽기 → 학습자료 → 카드 암기 → 리허설</b> 다섯 단계로 바꿔 드립니다. ' +
            '한 번 만들어 둔 자료는 <b>Claude 사용 한도와 상관없이</b> 언제든 그대로 공부할 수 있습니다.</p>' +
          '</div>' +

          '<div class="start-row">' +
            '<button type="button" class="start-card start-primary" id="start-new">' +
              '<span class="start-icon">＋</span>' +
              '<span class="start-body"><span class="start-title">새 자료로 만들기</span>' +
              '<span class="start-sub">PDF · 사진 · 텍스트를 올리면 ' +
              (global.StudyRuntime ? '내 Claude 계정으로 만듭니다 (API 키 필요 없음)' : 'Anthropic API 키로 만듭니다') +
              '</span></span></button>' +
            (global.StudyPortable && global.StudyStorage
              ? '<button type="button" class="start-card" id="start-import">' +
                '<span class="start-icon">⬆</span>' +
                '<span class="start-body"><span class="start-title">파일에서 가져오기</span>' +
                '<span class="start-sub">내려받아 둔 <code>.studyguide.json</code> — 만드는 과정이 없어 한도와 무관합니다</span></span></button>'
              : "") +
          '</div>' +

          '<section class="picker-section">' +
            // 아티팩트판에서는 남이 공유한 자료도 이 목록에 섞인다(boot.js 가 배지를 붙인다).
            '<div class="section-head"><h2>' + (global.StudyRuntime ? "내 자료 · 공유받은 자료" : "내 학습 자료") + "</h2>" +
            '<input type="search" id="picker-filter" class="picker-filter" placeholder="제목으로 찾기" hidden></div>' +
            '<div class="picker-grid" id="picker-grid"></div>' +
            '<p class="picker-empty" id="picker-empty" hidden>아직 만든 자료가 없습니다. 위의 <b>새 자료로 만들기</b>로 시작해 보세요.</p>' +
          '</section>' +

          (samples.length
            ? '<section class="picker-section">' +
                '<div class="section-head"><h2>예시로 둘러보기</h2></div>' +
                '<p class="section-note">이 저장소에 함께 들어 있는 완성본입니다. 어떤 모습으로 만들어지는지 먼저 보세요.</p>' +
                '<div class="picker-grid" id="picker-grid-samples"></div>' +
              "</section>"
            : "") +
        "</div>";

      fillGrid(qs("#picker-grid"), mine);
      if (samples.length) fillGrid(qs("#picker-grid-samples"), samples);
      qs("#picker-empty").hidden = mine.length > 0;

      // 자료가 많아지면 목록만으로는 못 찾는다. 그때만 찾기 칸을 보여준다.
      if (mine.length > 6) {
        var filter = qs("#picker-filter");
        filter.hidden = false;
        filter.addEventListener("input", function () {
          var q = filter.value.trim().toLowerCase();
          Array.prototype.forEach.call(qs("#picker-grid").children, function (cell) {
            cell.hidden = !!q && (cell.dataset.search || "").indexOf(q) < 0;
          });
        });
      }

      qs("#start-new").addEventListener("click", function () {
        if (!global.StudyIngestUI) { alert("생성 기능을 불러오지 못했습니다. 페이지를 새로고침 해보세요."); return; }
        global.StudyIngestUI.openModal({
          onDone: function (content) { location.href = "?content=" + encodeURIComponent(content.meta.id); }
        });
      });

      // 내려받아 둔 파일을 다시 들여온다. 들여오기는 Claude 를 부르지 않는다.
      var imp = qs("#start-import");
      if (imp) imp.addEventListener("click", function () {
        global.StudyPortable.pickAndImport().then(function (content) {
          if (content) location.href = "?content=" + encodeURIComponent(content.meta.id);
        }, function (err) {
          alert("가져오지 못했습니다: " + ((err && err.message) || err));
        });
      });
    });
  };

  // 선택 화면 카드 한 장에 필요한 것만 추린다.
  function summarize(c, local) {
    return {
      id: c.meta.id,
      title: c.meta.title,
      subtitle: c.meta.subtitle,
      eyebrow: c.meta.eyebrow,
      minutes: c.meta.estimatedMinutes || null,
      modules: (c.modules || []).length,
      cards: (c.cards || []).length,
      local: !!local
    };
  }

  function fillGrid(grid, items) {
    items.forEach(function (it) {
      // 자르기는 이스케이프 "전에" 해야 한다 — 이스케이프된 문자열을 자르면
      // &amp; 같은 엔티티가 중간에서 끊겨 깨진 글자가 남는다. 120자를 넘을
      // 때만 말줄임표를 붙인다.
      var sub = htmlToPlainText(it.subtitle || "");
      var facts = [];
      if (it.modules) facts.push("학습자료 " + it.modules + "개");
      if (it.cards) facts.push("카드 " + it.cards + "장");
      if (it.minutes) facts.push("약 " + it.minutes + "분");

      var a = document.createElement("a");
      a.href = "?content=" + encodeURIComponent(it.id);
      a.className = "picker-card";
      a.innerHTML =
        '<div class="eyebrow">' + B.esc(it.eyebrow || "") + "</div>" +
        '<div class="picker-title">' + B.esc(it.title || "(제목 없음)") + "</div>" +
        '<div class="picker-sub">' + B.esc(sub.length > 120 ? sub.slice(0, 120) + "…" : sub) + "</div>" +
        (facts.length ? '<div class="picker-facts">' + B.esc(facts.join(" · ")) + "</div>" : "") +
        '<span class="picker-go">공부하러 가기 →</span>';

      // 카드 하나를 파일로 내보낸다. 파일만 있으면 Claude 사용 한도와 무관하게,
      // 다른 기기에서도 그대로 공부할 수 있다.
      var cell = document.createElement("div");
      cell.className = "picker-cell";
      cell.dataset.search = String(it.title || "").toLowerCase() + " " + sub.toLowerCase();
      cell.appendChild(a);
      if (global.StudyPortable) {
        var dl = document.createElement("button");
        dl.type = "button";
        dl.className = "picker-export";
        dl.title = "파일로 내려받기 — 한도·인터넷과 무관하게, 다른 기기에서도 공부할 수 있습니다";
        dl.setAttribute("aria-label", (it.title || "자료") + " 파일로 내려받기");
        dl.textContent = "⬇";
        dl.addEventListener("click", function (e) {
          e.preventDefault(); e.stopPropagation();
          dl.disabled = true;
          global.StudyPortable.exportContent(it.id)
            .catch(function (err) { alert("내려받지 못했습니다: " + ((err && err.message) || err)); })
            .then(function () { dl.disabled = false; });
        });
        cell.appendChild(dl);
      }
      grid.appendChild(cell);
    });
  }

  App.prototype.init = function () {
    var content = this.content, adapter = this.adapter, self = this;

    global.StudyNav = {
      gotoTab: function (tab) { self.showTab(tab); },
      gotoModule: function (id) {
        self.showTab("study");
        setTimeout(function () {
          var el = document.getElementById("mod-" + id);
          if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); el.classList.add("nav-flash"); setTimeout(function () { el.classList.remove("nav-flash"); }, 1200); }
        }, 30);
      },
      gotoParagraph: function (id) {
        self.showTab("read");
        setTimeout(function () {
          var el = document.getElementById("para-" + id);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 30);
      }
    };

    this.renderHero();
    this.renderTabbar();
    this.renderGuide();
    this.renderRead();
    this.renderStudy();
    this.cards = new global.StudyCards(this.root, content, adapter, this.progress);
    this.output = new global.StudyOutput(this.root, content, adapter);
    this.renderWeakBox();
    global.addEventListener("study:weakpoints-changed", this.renderWeakBox.bind(this));
    qs("#app-footer").textContent = (content.meta.sourceRef || "") + " · " + adapter.label + " 어댑터 · schema " + content.schemaVersion;

    // 블록을 다 그린 뒤 다른 스크립트가 붙을 수 있게 알린다. 지금은
    // problem-solve.js 가 연습문제 카드에 "다시 풀어보기" 버튼을 붙이는 데 쓴다.
    // 이렇게 두면 render.js 가 그 기능을 몰라도 된다.
    global.dispatchEvent(new CustomEvent("study:content-rendered", { detail: content }));

    this.showTab("guide");
  };

  // ── HERO / PITCH ─────────────────────────────────────────
  App.prototype.renderHero = function () {
    var m = this.content.meta;
    document.title = m.title || "스터디 가이드";
    qs("#hero-eyebrow").textContent = m.eyebrow || "";
    qs("#hero-title").textContent = m.title || "";
    qs("#hero-sub").innerHTML = B.sanitizeHtml(m.subtitle || "");
    qs("#hero-pills").innerHTML = (m.pills || []).map(function (p) { return '<span class="pill">' + B.esc(p) + "</span>"; }).join("");
    qs("#pitch-text").innerHTML = B.sanitizeHtml(m.oneLiner || "");
  };

  // ── TAB BAR ──────────────────────────────────────────────
  App.prototype.renderTabbar = function () {
    var self = this;
    var adapter = this.adapter;
    var bar = qs("#tabbar");
    var tags = adapter.stageTags || [];
    bar.innerHTML = TAB_ORDER.map(function (tab, i) {
      var label = (adapter.tabLabels && adapter.tabLabels[tab]) || tab;
      return '<button class="tab-btn" data-tab="' + tab + '" role="tab" aria-selected="false" ' +
        'style="--tab-color:var(--' + TAB_COLOR[tab] + ')">' + B.esc(label) +
        (tags[i] ? ' <span class="tag">' + B.esc(tags[i]) + "</span>" : "") + "</button>";
    }).join("");
    Array.from(bar.querySelectorAll(".tab-btn")).forEach(function (btn) {
      btn.addEventListener("click", function () { self.showTab(btn.dataset.tab); });
    });
  };

  App.prototype.showTab = function (tab) {
    TAB_ORDER.forEach(function (t) {
      var panel = qs('[data-panel="' + t + '"]');
      if (panel) panel.hidden = (t !== tab);
      var btn = qs('.tab-btn[data-tab="' + t + '"]');
      if (btn) btn.setAttribute("aria-selected", String(t === tab));
    });
    // 좁은 화면에서는 탭 막대가 가로로 넘쳐서 고른 탭이 화면 밖에 남는다.
    var active = qs('.tab-btn[aria-selected="true"]');
    if (active && active.scrollIntoView) {
      try { active.scrollIntoView({ inline: "center", block: "nearest" }); } catch (e) {}
    }
  };

  // ── GUIDE TAB ────────────────────────────────────────────
  App.prototype.renderGuide = function () {
    var self = this, content = this.content, progress = this.progress;
    var g = content.guide || {};
    qs("#guide-headline").textContent = g.headline || "";
    qs("#guide-intro-text").innerHTML = B.sanitizeHtml(g.intro || "");
    qs("#guide-closing").innerHTML = B.sanitizeHtml(g.closingCallout || "");

    var done = progress.getSet("guideDone");
    var steps = g.steps || [];

    function renderProgress() {
      var d = progress.getSet("guideDone");
      qs("#guide-progress-text").textContent = d.size + " / " + steps.length + " 단계 완료";
      qs("#guide-progress-fill").style.width = (steps.length ? Math.round((d.size / steps.length) * 100) : 0) + "%";
    }

    qs("#guide-steps").innerHTML = steps.map(function (s) {
      var isDone = done.has(String(s.n));
      var links = (s.links || []).map(function (l) {
        return '<button type="button" class="goto-link" data-tab="' + B.esc(l.tab) + '" data-anchor="' + B.esc(l.anchor || "") + '">' + B.esc(l.label) + "</button>";
      }).join("");
      return '<div class="guide-step' + (isDone ? " gs-done" : "") + '" data-step="' + s.n + '">' +
        '<div class="guide-step-head"><span class="gs-num">' + s.n + '</span><h3>' + B.esc(s.title) + '</h3>' +
        '<span class="guide-time">약 ' + s.minutes + '분</span>' +
        '<label class="chk"><input type="checkbox" data-guide-step="' + s.n + '"' + (isDone ? " checked" : "") + '> 완료</label></div>' +
        '<p>' + B.sanitizeHtml(s.body || "") + '</p>' +
        (links ? '<div class="guide-links">' + links + '</div>' : "") +
        '</div>';
    }).join("");

    Array.from(qs("#guide-steps").querySelectorAll("[data-guide-step]")).forEach(function (chk) {
      chk.addEventListener("change", function () {
        progress.toggleInSet("guideDone", chk.dataset.guideStep);
        chk.closest(".guide-step").classList.toggle("gs-done", chk.checked);
        renderProgress();
      });
    });
    Array.from(qs("#guide-steps").querySelectorAll(".goto-link")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var tab = btn.dataset.tab, anchor = btn.dataset.anchor;
        if (tab === "study" && anchor) global.StudyNav.gotoModule(anchor);
        else if (tab === "read" && anchor) { self.showTab("read"); global.StudyNav.gotoParagraph(anchor); }
        else global.StudyNav.gotoTab(tab);
      });
    });

    renderProgress();
  };

  // ── READ TAB ─────────────────────────────────────────────
  App.prototype.renderRead = function () {
    var content = this.content, adapter = this.adapter, progress = this.progress;
    var src = content.source || {};
    var sections = src.sections || [];
    var totalParas = sections.reduce(function (n, s) { return n + (s.paragraphs || []).length; }, 0);

    qs("#read-toc-links").innerHTML = sections.map(function (s) {
      return '<a data-jump="' + B.esc(s.id) + '">' + B.esc(s.navLabel || s.title) + "</a>";
    }).join("");
    Array.from(qs("#read-toc-links").querySelectorAll("a")).forEach(function (a) {
      a.addEventListener("click", function () {
        var el = document.getElementById("sec-" + a.dataset.jump);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    var toggleBtn = qs("#trans-toggle-btn");
    var label = adapter.assistLabelDefault || src.assistLabel || "보조 해설";
    var hidden = (src.assistToggleDefault === "hidden");
    function syncToggleLabel() {
      toggleBtn.textContent = (hidden ? label + " 보기" : label + " 숨기기");
      toggleBtn.setAttribute("aria-pressed", String(!hidden));
      qs("#panel-read").classList.toggle("hide-trans", hidden);
    }
    toggleBtn.addEventListener("click", function () { hidden = !hidden; syncToggleLabel(); });
    syncToggleLabel();

    function renderReadProgress() {
      var done = progress.getSet("readDone");
      qs("#read-progress-text").textContent = done.size + " / " + totalParas + " 문단 완료";
      qs("#read-progress-fill").style.width = (totalParas ? Math.round((done.size / totalParas) * 100) : 0) + "%";
    }

    var doneSet = progress.getSet("readDone");
    qs("#read-sections").innerHTML = sections.map(function (sec) {
      var paras = (sec.paragraphs || []).map(function (p) {
        var isDone = doneSet.has(p.id);
        return '<div class="para-card" id="para-' + B.esc(p.id) + '">' +
          '<div class="para-head"><span class="para-tag">' + B.esc(p.tag || "") + '</span>' +
          '<div class="para-head-right"><label class="chk"><input type="checkbox" data-para="' + B.esc(p.id) + '"' + (isDone ? " checked" : "") + '> 이해완료</label></div></div>' +
          '<p class="para-orig">' + B.sanitizeHtml(p.original || "") + '</p>' +
          '<div class="para-trans"><span class="tr-label">' + B.esc(label) + '</span><p>' + B.sanitizeHtml(p.assist || "") + '</p></div>' +
          (p.guide ? '<div class="para-guide"><span class="g-label">이해 가이드</span><p>' + B.sanitizeHtml(p.guide) + '</p></div>' : "") +
          '</div>';
      }).join("");
      return '<section id="sec-' + B.esc(sec.id) + '" class="mod"><div class="mod-head"><h2>' + B.esc(sec.title) + '</h2></div>' +
        '<div class="mod-body">' + paras + '</div></section>';
    }).join("");

    Array.from(qs("#read-sections").querySelectorAll("[data-para]")).forEach(function (chk) {
      chk.addEventListener("change", function () {
        progress.toggleInSet("readDone", chk.dataset.para);
        renderReadProgress();
      });
    });
    renderReadProgress();
  };

  // ── STUDY TAB ────────────────────────────────────────────
  App.prototype.renderStudy = function () {
    var content = this.content, adapter = this.adapter, progress = this.progress;
    var mods = content.modules || [];
    var mount = qs("#study-modules");
    mount.innerHTML = "";

    var doneSet = progress.getSet("moduleDone");
    mods.forEach(function (m) {
      var cat = (adapter.moduleCategories || []).filter(function (c) { return c.id === m.category; })[0] || { color: "gray" };
      var style = B.catStyle(cat.color);
      var section = B.el("section", "mod");
      section.id = "mod-" + m.id;
      section.style.cssText = style;
      var isDone = doneSet.has(m.id);
      var head = B.el("div", "mod-head",
        '<span class="idx">' + B.esc((m.id + "").replace(/^m/, "")) + '</span>' +
        "<h2>" + B.esc(m.title) + "</h2>" +
        '<label class="chk"><input type="checkbox"' + (isDone ? " checked" : "") + '> 완료</label>');
      var body = B.el("div", "mod-body");
      (m.blocks || []).forEach(function (b, bi) {
        // blockKey 는 연습문제 진도를 저장할 때 쓰는 자리표다. 모듈 안에서
        // 블록 순서가 바뀌면 기록도 함께 옮겨가야 하므로 id+순번으로 잡는다.
        body.appendChild(B.renderBlock(b, {
          adapter: adapter, progress: progress, blockKey: m.id + "#" + bi
        }));
      });
      section.appendChild(head);
      section.appendChild(body);
      mount.appendChild(section);

      head.querySelector("input[type=checkbox]").addEventListener("change", function (e) {
        progress.toggleInSet("moduleDone", m.id);
      });
    });
  };

  // ── 취약 지점 집계 (§7.5) ────────────────────────────────
  App.prototype.renderWeakBox = function () {
    if (!this.cards) return;
    var weak = this.cards.getWeakest(3);
    var box = qs("#weak-box");
    if (!weak.length) { box.hidden = true; return; }
    box.hidden = false;
    qs("#weak-list").innerHTML = weak.map(function (w) {
      return '<div class="weak-item"><span>' + B.esc(w.q) + '</span><span class="w-count">틀린 횟수 ' + w.count + '</span></div>';
    }).join("");
  };

  // 이 스크립트가 DOMContentLoaded 뒤에 주입될 수도 있다(아티팩트판은 저장 계층을
  // 먼저 준비한 뒤 render.js 를 넣는다). 그때 리스너만 걸면 영영 부팅되지 않으므로
  // 이미 로드가 끝난 경우엔 바로 시작한다.
  function start() { new App().boot(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(window);
