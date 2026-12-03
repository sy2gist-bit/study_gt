/* render.js — 뼈대 오케스트레이터. content JSON + adapter JSON 을 읽어
   전체 페이지를 구성한다. 이 파일에 특정 과목/콘텐츠 이름이 등장하면 실패다. */
(function (global) {
  "use strict";
  var B = global.StudyBlocks;

  var TAB_ORDER = ["guide", "read", "study", "cards", "output", "final"];
  var TAB_COLOR = { guide: "ink", read: "blue", study: "blue", cards: "teal", output: "orange", final: "red" };
  // 어댑터가 모르는 마지막 단계(마무리)의 기본 이름표
  var TAB_DEFAULT_LABEL = { final: "마무리" };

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
  /* 선택 화면 — 자료 하나가 아이콘 하나다.

     전에는 제목·부제·숫자를 다 담은 카드를 늘어놓았는데, 자료가 서넛만 되어도
     어느 것이 어느 것인지 **읽어야** 알 수 있었다. 아이콘 격자는 읽기 전에
     알아보게 한다: 색과 글리프가 과목을, 배지가 오늘 할 일을 말한다.
     색·글리프는 어댑터에서 오므로(blocks.js iconFor) 이 파일은 과목을 모른다. */
  App.prototype.renderPicker = function () {
    var self = this;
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
      var all = mine.concat(samples);

      // 아이콘에 쓸 어댑터와, 배지에 쓸 "오늘 복습" 장수를 함께 받아온다.
      return Promise.all([loadAdapters(all), loadDue(all)]).then(function (r) {
        var adapters = r[0], due = r[1];
        all.forEach(function (it) {
          it.adapterObj = adapters[it.adapter] || null;
          var d = due[it.id] || {};
          it.started = !!d.started;
          /* 배지 규칙: 손도 대지 않은 자료에는 배지를 달지 않는다. 함께 들어 있는
             예시까지 "66장 밀렸다"고 떠들면, 오늘 할 일이 아닌 것이 오늘 할 일처럼
             보여서 배지가 믿을 게 못 된다. 한 번 열어 본 뒤부터 센다. */
          it.due = (it.started || it.local) ? (d.due || 0) : 0;
        });
        pickColors(all);
        return { mine: mine, samples: samples };
      });
    }).then(function (g) {
      self.home = g;
      self.drawHome();
    });
  };

  /* 홈을 그린다. 자료는 renderPicker 가 한 번만 읽어 두고, 보기를 바꿀 때마다
     여기만 다시 돈다 — 토글 한 번에 네트워크를 다시 타지 않게. */
  App.prototype.drawHome = function () {
    var self = this;
    var mine = this.home.mine, samples = this.home.samples;
    var view = loadView();
    var isList = view === "list";
    var canImport = !!(global.StudyPortable && global.StudyStorage);

    /* 오늘 할 일 한 줄. 복습이 밀린 자료 중 가장 많이 밀린 것 하나를 골라
       카드 탭으로 바로 보낸다 — 홈에서 "무엇부터 하지"를 고민하지 않게. */
    var today = { total: 0, count: 0, best: null };
    mine.concat(samples).forEach(function (it) {
      if (!it.due) return;
      today.total += it.due;
      today.count++;
      if (!today.best || it.due > today.best.due) today.best = it;
    });
    var todayMin = Math.max(1, Math.round(today.total * 18 / 60));   // 카드 한 장 18초 어림
    var todayTitle = today.total
      ? "오늘 복습할 카드 <b>" + today.total + "</b>장"
      : "오늘 복습할 카드가 없습니다";
    var todaySub = today.total
      ? (today.count > 1 ? today.count + "개 자료에 걸쳐 있습니다 · " : "") + "약 " + todayMin + "분"
      : "새 자료를 만들거나 예시를 둘러보세요";

    {
      var totalDue = today.total;

      document.body.innerHTML =
        '<div class="wrap home">' +
          '<div class="home-bar">' +
            '<span class="home-mark">' + HOME_SVG + "</span>" +
            '<span class="home-name">스터디 가이드</span>' +
            (totalDue
              ? '<span class="home-due">오늘 복습할 카드 <b>' + totalDue + "</b>장 · 약 " + todayMin + "분</span>"
              : "") +
          "</div>" +

          '<div class="hero">' +
            '<span class="eyebrow">' + B.esc(todayLabel()) + "</span>" +
            "<h1>무엇을 공부할까요?</h1>" +
            '<p class="hero-lead">자료를 넣으면 <b>공부법 → 원문 읽기 → 학습자료 → 카드 암기 → 리허설</b> 다섯 단계로 바꿔 드립니다. ' +
            "한 번 만들어 둔 자료는 <b>Claude 사용 한도와 상관없이</b> 언제든 그대로 공부할 수 있습니다.</p>" +
          "</div>" +

          '<button type="button" class="today-card" id="today-card"' + (today.best ? "" : " disabled") + ">" +
            '<span class="today-icon" aria-hidden="true">' + CLOCK_SVG + "</span>" +
            '<span class="today-body"><span class="today-title">' + todayTitle + "</span>" +
            '<span class="today-sub">' + B.esc(todaySub) + "</span></span>" +
            (today.best ? '<span class="today-go" aria-hidden="true">바로 시작 →</span>' : "") +
          "</button>" +

          '<section class="picker-section">' +
            // 아티팩트판에서는 남이 공유한 자료도 이 목록에 섞인다(boot.js 가 배지를 붙인다).
            '<div class="section-head"><h2>' + (global.StudyRuntime ? "내 자료 · 공유받은 자료" : "내 학습 자료") + "</h2>" +
              '<input type="search" id="picker-filter" class="picker-filter" placeholder="제목으로 찾기" aria-label="제목으로 찾기" hidden>' +
              '<button type="button" class="view-toggle" id="view-toggle" aria-pressed="' + isList + '">' +
                (isList ? GRID_SVG : LIST_SVG) +
                "<span>" + (isList ? "아이콘으로 보기" : "목록·관리") + "</span></button>" +
            "</div>" +
            (isList
              ? '<div class="picker-grid" id="picker-grid"></div>'
              : '<div class="icon-grid" id="icon-grid"></div>') +
            '<p class="picker-empty" id="picker-empty" hidden>아직 만든 자료가 없습니다. 위의 <b>새 자료</b>로 시작해 보세요.</p>' +
          "</section>" +

          (samples.length
            ? '<section class="picker-section">' +
                '<div class="section-head"><h2>예시로 둘러보기</h2></div>' +
                '<p class="section-note">이 저장소에 함께 들어 있는 완성본입니다. 어떤 모습으로 만들어지는지 먼저 보세요.</p>' +
                (isList
                  ? '<div class="picker-grid" id="picker-grid-samples"></div>'
                  : '<div class="icon-grid" id="icon-grid-samples"></div>') +
              "</section>"
            : "") +
        "</div>";
    }

    var grid = qs("#picker-grid") || qs("#icon-grid");

    if (isList) {
      // 목록 보기에서는 시작하는 두 가지를 격자 밖, 목록 위에 따로 둔다.
      var row = B.el("div", "start-row");
      row.appendChild(startCard("start-new", "＋", "새 자료로 만들기",
        "PDF · 사진 · 텍스트를 올리면 " +
        (global.StudyRuntime ? "내 Claude 계정으로 만듭니다 (API 키 필요 없음)" : "Anthropic API 키로 만듭니다"), true));
      if (canImport) {
        row.appendChild(startCard("start-import", "⬆", "파일에서 가져오기",
          "내려받아 둔 <code>.studyguide.json</code> — 만드는 과정이 없어 한도와 무관합니다", false));
      }
      grid.parentNode.insertBefore(row, grid);

      fillList(grid, mine);
      if (samples.length) fillList(qs("#picker-grid-samples"), samples);
      // 아티팩트판 boot.js 가 이 목록에 공유 배지·공유 단추를 붙인다.
      global.dispatchEvent(new CustomEvent("study:picker-list-rendered"));
    } else {
      fillIconGrid(grid, mine);
      grid.appendChild(actionTile("start-new", PLUS_SVG, "새 자료", "만들기",
        "PDF · 사진 · 텍스트를 올리면 " +
        (global.StudyRuntime ? "내 Claude 계정으로 만듭니다 (API 키 필요 없음)" : "Anthropic API 키로 만듭니다")));
      if (canImport) {
        grid.appendChild(actionTile("start-import", UPLOAD_SVG, "파일에서", "가져오기",
          "내려받아 둔 .studyguide.json — 만드는 과정이 없어 한도와 무관합니다"));
      }
      if (samples.length) fillIconGrid(qs("#icon-grid-samples"), samples);
    }
    qs("#picker-empty").hidden = mine.length > 0;

    // 자료가 많아지면 눈으로는 못 찾는다. 그때만 찾기 칸을 보여준다.
    if (mine.length > 8) {
      var filter = qs("#picker-filter");
      filter.hidden = false;
      filter.addEventListener("input", function () {
        var q = filter.value.trim().toLowerCase();
        Array.prototype.forEach.call(grid.children, function (cell) {
          if (!cell.dataset.search) return;   // 새 자료·가져오기 타일은 늘 보인다
          cell.hidden = !!q && cell.dataset.search.indexOf(q) < 0;
        });
      });
    }

    // 가장 많이 밀린 자료의 카드 탭으로 바로 간다
    qs("#today-card").addEventListener("click", function () {
      if (today.best) location.href = "?content=" + encodeURIComponent(today.best.id) + "&tab=cards";
    });

    qs("#view-toggle").addEventListener("click", function () {
      saveView(isList ? "icons" : "list");
      self.drawHome();
    });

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
  };

  // ── 아이콘 격자에 필요한 것들 ─────────────────────────────
  var HOME_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1Z"/></svg>';
  var PLUS_SVG = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';
  var UPLOAD_SVG = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/></svg>';

  var CLOCK_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/></svg>';
  var LIST_SVG ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="M4.5 6h.01"/><path d="M4.5 12h.01"/><path d="M4.5 18h.01"/></svg>';
  var GRID_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/></svg>';

  /* 홈의 보기 방식. 기본은 아이콘이고, 공유·내려받기 같은 관리는 목록에서 한다.
     고른 것은 이 브라우저에만 남는다 — 진도가 아니라 화면 취향이라서 localStorage
     로 충분하고, 저장소를 못 쓰는 상황에서도 홈은 떠야 한다. */
  var VIEW_KEY = "studyguide:home-view";
  function loadView() {
    try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "icons"; } catch (e) { return "icons"; }
  }
  function saveView(v) {
    try { localStorage.setItem(VIEW_KEY, v); } catch (e) { /* 사생활 보호 모드 등 — 이번 화면에만 적용된다 */ }
  }

  // 목록 보기의 "새 자료로 만들기" · "파일에서 가져오기"
  function startCard(id, mark, title, subHtml, primary) {
    var b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "start-card" + (primary ? " start-primary" : "");
    b.innerHTML =
      '<span class="start-icon" aria-hidden="true">' + mark + "</span>" +
      '<span class="start-body"><span class="start-title">' + B.esc(title) + "</span>" +
      '<span class="start-sub">' + subHtml + "</span></span>";
    return b;
  }

  function todayLabel() {
    var DAYS = ["일", "월", "화", "수", "목", "금", "토"];
    var d = new Date();
    return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + DAYS[d.getDay()] + "요일";
  }

  // 아이콘 색·글리프는 어댑터에 있다. 자료마다 한 번씩만 읽는다.
  function loadAdapters(items) {
    var want = {};
    items.forEach(function (it) { if (it.adapter) want[it.adapter] = true; });
    var ids = Object.keys(want);
    return Promise.all(ids.map(function (id) {
      var local = global.StudyStorage
        ? global.StudyStorage.getAdapter(id).catch(function () { return null; })
        : Promise.resolve(null);
      var bundled = fetch("../adapters/" + id + ".json")
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
      return Promise.all([local, bundled]).then(function (two) {
        var a = two[0], b = two[1];
        if (!a) return b;
        // 먼저 만들어 둔 어댑터에는 icon 이 없다(이 기능보다 먼저 저장된 것들).
        // 같은 id 의 번들 어댑터가 있으면 거기서 아이콘만 빌려 온다.
        if (!a.icon && b && b.icon) return Object.assign({}, a, { icon: b.icon });
        return a;
      }).catch(function () { return null; });
    })).then(function (list) {
      var out = {};
      ids.forEach(function (id, i) { out[id] = list[i]; });
      return out;
    });
  }

  /* 배지에 올릴 "오늘 복습할 카드" 장수. FSRS 상태가 없는 카드는 새 카드라
     바로 복습 대상이고, 있는 카드는 due 가 지났을 때만 센다 — 카드 암기 화면이
     실제로 꺼내 주는 것과 같은 기준이다. 진도를 못 읽으면 0 으로 둔다(배지 없음). */
  /* 자료마다 "오늘 복습할 카드" 장수와, 한 번이라도 공부를 시작했는지를 읽는다.
     아직 본 적 없는 카드도 대기로 센다 — 카드 탭의 "복습 대기 n / 전체" 와 같은
     셈법이다. started 를 따로 보는 이유는 아래 badgeOf 의 주석에 적었다. */
  function loadDue(items) {
    var now = Date.now();
    return Promise.all(items.map(function (it) {
      var pre = (global.StudyProgress && global.StudyProgress.preload)
        ? global.StudyProgress.preload(it.id).catch(function () {})
        : Promise.resolve();
      return pre.then(function () {
        var states = new global.StudyProgress(it.id).get("cardStates", {}) || {};
        var n = 0;
        (it.cardIds || []).forEach(function (id) {
          var st = states[id];
          if (!st || !st.due || new Date(st.due).getTime() <= now) n++;
        });
        return { due: n, started: Object.keys(states).length > 0 };
      }).catch(function () { return { due: 0, started: false }; });
    })).then(function (rows) {
      var out = {};
      items.forEach(function (it, i) { out[it.id] = rows[i]; });
      return out;
    });
  }

  // 선택 화면 아이콘 한 개에 필요한 것만 추린다.
  /* 목록 한 줄. 저장소에 따라 본체가 통째로 오기도 하고(정적 사이트판),
     목록용 요약만 오기도 한다(아티팩트판 — 본체는 열 때 읽는다). 뒤쪽은
     아이콘과 복습 배지에 필요한 것만 __home 에 담아 보내므로 그쪽도 본다. */
  function summarize(c, local) {
    var home = c.__home || {};
    var cards = c.cards || [];
    return {
      id: c.meta.id,
      adapter: c.adapter || home.adapter || null,
      title: c.meta.title,
      subtitle: c.meta.subtitle,
      eyebrow: c.meta.eyebrow,
      minutes: c.meta.estimatedMinutes || null,
      modules: (c.modules || []).length,
      cards: cards.length,
      cardIds: cards.length ? cards.map(function (x) { return x.id; }) : (home.cardIds || []),
      local: !!local
    };
  }

  function actionTile(id, svg, line1, line2, hint) {
    var cell = document.createElement("div");
    cell.className = "icon-cell";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = id;
    btn.className = "icon-tile icon-action";
    btn.title = hint;
    btn.innerHTML =
      '<span class="icon-wrap"><span class="subj-icon icon-dashed">' + svg + "</span></span>" +
      '<span class="icon-label">' + B.esc(line1) + "<br>" + B.esc(line2) + "</span>";
    cell.appendChild(btn);
    return cell;
  }

  /* 한 화면 안에서 같은 과목 자료가 같은 색을 뽑으면 비켜간다.

     색은 콘텐츠 id 로 정해서 자료마다 고정이다(자료가 늘어도 내 자료 색은
     그대로다). 다만 우연히 겹치면 격자에서 두 자료가 똑같아 보여서, 아이콘을
     쓰는 이유가 사라진다. 그래서 겹칠 때만 가족 안의 다음 색으로 한 칸 민다 —
     이 경우에만 색이 "그 화면에서 무엇이 함께 보이는가"에 달린다. */
  function pickColors(items) {
    var used = {};   // adapter id -> { color: true }
    items.forEach(function (it) {
      var info = B.iconFor(it.adapterObj, it.id);
      var key = it.adapter || "-";
      used[key] = used[key] || {};
      var c = info.color;
      for (var i = 1; i < info.colors.length && used[key][c]; i++) {
        c = info.colors[(info.at + i) % info.colors.length];
      }
      used[key][c] = true;
      it.color = c;
    });
  }

  // 자료 하나를 파일로 내보낸다. 파일만 있으면 Claude 사용 한도와 무관하게,
  // 다른 기기에서도 그대로 공부할 수 있다. 두 보기에서 같은 단추를 쓴다.
  function exportBtn(it, svg) {
    if (!global.StudyPortable) return null;
    var dl = document.createElement("button");
    dl.type = "button";
    dl.className = "picker-export";
    dl.title = "파일로 내려받기 — 한도·인터넷과 무관하게, 다른 기기에서도 공부할 수 있습니다";
    dl.setAttribute("aria-label", (it.title || "자료") + " 파일로 내려받기");
    dl.innerHTML = svg;
    dl.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      dl.disabled = true;
      global.StudyPortable.exportContent(it.id)
        .catch(function (err) { alert("내려받지 못했습니다: " + ((err && err.message) || err)); })
        .then(function () { dl.disabled = false; });
    });
    return dl;
  }

  var DL_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M4.5 19.5h15"/></svg>';

  function factsOf(it) {
    var facts = [];
    if (it.modules) facts.push("학습자료 " + it.modules + "개");
    if (it.cards) facts.push("카드 " + it.cards + "장");
    if (it.minutes) facts.push("약 " + it.minutes + "분");
    return facts;
  }

  // 아이콘 보기 — 홈의 기본. 제목을 읽기 전에 과목을 알아보는 것이 일이다.
  function fillIconGrid(grid, items) {
    items.forEach(function (it) {
      var sub = htmlToPlainText(it.subtitle || "");
      var facts = factsOf(it);

      var a = document.createElement("a");
      a.href = "?content=" + encodeURIComponent(it.id);
      a.className = "icon-tile";
      // 아이콘에 담기지 않는 것들은 툴팁으로 — 격자는 조용해야 한다.
      a.title = (it.title || "") + (facts.length ? "\n" + facts.join(" · ") : "") + (sub ? "\n\n" + sub : "");
      a.innerHTML =
        '<span class="icon-wrap">' +
          B.iconHtml(it.adapterObj, it.id, 96, it.title || "자료", it.color) +
          (it.due ? '<span class="icon-badge">' + it.due + "</span>" : "") +
        "</span>" +
        '<span class="icon-label">' + B.esc(it.title || "(제목 없음)") + "</span>";

      var cell = document.createElement("div");
      cell.className = "icon-cell";
      cell.dataset.search = String(it.title || "").toLowerCase() + " " + sub.toLowerCase();
      cell.appendChild(a);
      var dl = exportBtn(it, DL_SVG);
      if (dl) cell.appendChild(dl);
      grid.appendChild(cell);
    });
  }

  /* 목록 보기 — 한 줄에 다 적어 두는 관리용 화면. 아티팩트판에서는 boot.js 가
     여기에 "내 자료"·"공유됨" 배지와 공유 단추를 붙인다(study:picker-list-rendered).
     그래서 격자 id 와 카드 class 이름을 boot.js 가 아는 그대로 둔다. */
  function fillList(grid, items) {
    items.forEach(function (it) {
      // 자르기는 이스케이프 "전에" 해야 한다 — 이스케이프된 문자열을 자르면
      // &amp; 같은 엔티티가 중간에서 끊겨 깨진 글자가 남는다.
      var sub = htmlToPlainText(it.subtitle || "");
      var facts = factsOf(it);

      var a = document.createElement("a");
      a.href = "?content=" + encodeURIComponent(it.id);
      a.className = "picker-card";
      a.innerHTML =
        '<div class="eyebrow">' + B.esc(it.eyebrow || "") + "</div>" +
        '<div class="picker-title">' + B.esc(it.title || "(제목 없음)") + "</div>" +
        '<div class="picker-sub">' + B.esc(sub.length > 120 ? sub.slice(0, 120) + "…" : sub) + "</div>" +
        (facts.length ? '<div class="picker-facts">' + B.esc(facts.join(" · ")) + "</div>" : "") +
        '<span class="picker-go">공부하러 가기 →</span>';

      var cell = document.createElement("div");
      cell.className = "picker-cell";
      cell.dataset.search = String(it.title || "").toLowerCase() + " " + sub.toLowerCase();
      cell.appendChild(a);
      var dl = exportBtn(it, DL_SVG);
      if (dl) cell.appendChild(dl);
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
    this.renderFinal();
    bindLightbox();
    this.renderWeakBox();
    global.addEventListener("study:weakpoints-changed", this.renderWeakBox.bind(this));
    qs("#app-footer").textContent = (content.meta.sourceRef || "") + " · " + adapter.label + " 어댑터 · schema " + content.schemaVersion;

    // 블록을 다 그린 뒤 다른 스크립트가 붙을 수 있게 알린다. 지금은
    // problem-solve.js 가 연습문제 카드에 "다시 풀어보기" 버튼을 붙이는 데 쓴다.
    // 이렇게 두면 render.js 가 그 기능을 몰라도 된다.
    global.dispatchEvent(new CustomEvent("study:content-rendered", { detail: content }));

    // 홈에서 특정 탭으로 바로 들어올 수 있다 (?content=id&tab=cards)
    var startTab = qp("tab", "guide");
    this.showTab(TAB_ORDER.indexOf(startTab) >= 0 ? startTab : "guide");
  };

  /* ── 마무리(5단계): 모의시험 · PPT ───────────────────────
     패널을 index.html 템플릿이 아니라 여기서 만든다. 정적 사이트판과
     아티팩트판이 같은 템플릿을 쓰는데, 마무리는 final.js 가 있을 때만
     의미가 있어서 틀을 미리 박아두지 않는다. */
  App.prototype.renderFinal = function () {
    var panel = qs("#panel-final");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "panel-final";
      panel.className = "app-panel";
      panel.setAttribute("data-panel", "final");
      panel.hidden = true;
      var after = qs("#panel-output");
      if (after && after.parentNode) after.parentNode.insertBefore(panel, after.nextSibling);
      else (qs("#app-root") || document.body).appendChild(panel);
    }
    if (global.StudyFinal) this.final = global.StudyFinal.mount(panel, this.content, this.adapter, this.progress);
    else panel.innerHTML = '<p class="picker-empty">마무리 단계를 불러오지 못했습니다. 새로고침 해 보세요.</p>';
  };

  // 학습자료의 그림(원문에서 잘라 온 것 포함)을 누르면 크게 본다
  function bindLightbox() {
    if (bindLightbox.done) return;
    bindLightbox.done = true;
    document.addEventListener("click", function (e) {
      var img = e.target && e.target.closest && e.target.closest("img.zoomable");
      if (!img) return;
      var box = document.createElement("div");
      box.className = "lightbox";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-label", "그림 크게 보기");
      var big = document.createElement("img");
      big.src = img.src; big.alt = img.alt || "";
      var close = document.createElement("button");
      close.type = "button"; close.className = "lightbox-close"; close.setAttribute("aria-label", "닫기"); close.textContent = "✕";
      box.appendChild(big); box.appendChild(close);
      function done() { box.remove(); document.removeEventListener("keydown", onKey); }
      function onKey(ev) { if (ev.key === "Escape") done(); }
      box.addEventListener("click", done);
      document.addEventListener("keydown", onKey);
      document.body.appendChild(box);
      close.focus();
    });
  }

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

    /* 탭 막대 맨 앞에 홈으로 돌아가는 자리를 만든다. 선택 화면에는 없고
       자료 안에서만 켜지는 아이콘이다 — "지금 한 자료 안에 들어와 있다"는 것을
       말해 주는 것이 절반, 나가는 길이 절반이다.

       탭(단계 이동)과 홈(나가기)은 성격이 다른 동작이라 세로선으로 갈라 둔다.
       같은 줄에 섞이면 홈도 여섯 번째 탭처럼 보인다.

       과목 아이콘을 옆에 두는 이유: 히어로가 스크롤로 밀려 올라가면 화면에
       제목이 하나도 안 남는다. 색과 글리프만으로도 어느 자료인지 알아본다. */
    var home = B.el("div", "tab-home");
    home.innerHTML =
      '<a class="home-btn" href="?" aria-label="홈으로 돌아가기" title="홈으로 돌아가기">' +
        HOME_SVG + '<span class="home-btn-lab">홈</span></a>' +
      '<span class="tab-home-div" aria-hidden="true"></span>' +
      B.iconHtml(adapter, (this.content.meta || {}).id, 30, null);
    bar.innerHTML = "";
    bar.appendChild(home);

    var tabsHtml = TAB_ORDER.map(function (tab, i) {
      var label = (adapter.tabLabels && adapter.tabLabels[tab]) || TAB_DEFAULT_LABEL[tab] || tab;
      // 어댑터의 stageTags 는 다섯 단계까지만 안다. 그 뒤는 번호로 이어 붙인다.
      var tag = tags[i] || (i >= 5 ? i + "단계" : "");
      return '<button class="tab-btn" data-tab="' + tab + '" role="tab" aria-selected="false" ' +
        'style="--tab-color:var(--' + TAB_COLOR[tab] + ')">' + B.esc(label) +
        (tag ? ' <span class="tag">' + B.esc(tag) + "</span>" : "") + "</button>";
    }).join("");
    var tabs = B.el("div", "tab-list", tabsHtml);
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "학습 모드 선택");
    bar.appendChild(tabs);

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
          adapter: adapter, progress: progress, blockKey: m.id + "#" + bi,
          figures: content.figures || null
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
