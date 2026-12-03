/* boot.js — 아티팩트판의 시작 순서를 맡는다.

   render.js 는 진도(StudyProgress)를 동기로 쓰는데 db 는 비동기다. 그래서
   순서가 중요하다: 런타임 해석 → 해당 콘텐츠 진도 미리 읽기 → 화면 틀 세우기
   → 그제서야 render.js 주입. render.js 는 이미 로드가 끝난 상태에서도
   시작하도록 고쳐두었다.

   선택 화면에는 render.js 가 모르는 것(공유 여부, 만든 사람)을 뒤에서 덧붙인다. */
(function (global) {
  "use strict";

  function qp(name) {
    try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; }
  }

  function fail(msg) {
    var root = document.getElementById("app-root");
    if (root) root.innerHTML = '<div class="boot-note"><h2>열지 못했습니다</h2><p>' +
      (global.StudyBlocks ? global.StudyBlocks.esc(msg) : msg) + "</p></div>";
  }

  function mountShell() {
    var tpl = document.getElementById("app-shell");
    var root = document.getElementById("app-root");
    if (!tpl || !root) return;
    root.innerHTML = "";
    root.appendChild(tpl.content.cloneNode(true));
  }

  // render.js 앞에 붙는 선택 모듈들 — 하나가 실패해도 앱은 뜬다
  // (figures.js: PDF 그림·표 가져오기, final.js: 마무리 단계 모의시험·PPT 연결)
  var EXTRA = ["figures.js", "final.js"];
  function loadScript(src) {
    return new Promise(function (res) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { res(true); };
      s.onerror = function () { console.warn("[boot] 불러오지 못함:", src); res(false); };
      document.body.appendChild(s);
    });
  }
  function injectRenderer() {
    return EXTRA.reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve())
      .then(function () { return loadScript("render.js"); })
      .then(function (ok) { if (!ok) fail("렌더러를 불러오지 못했습니다."); });
  }

  // ── 선택 화면 꾸미기 ────────────────────────────────────
  // render.js 가 카드를 그린 뒤, 공유 배지와 공유/해제 버튼을 붙인다.
  function decoratePicker(rt) {
    var grid = document.getElementById("picker-grid");
    if (!grid) return false;
    if (grid.dataset.decorated) return true;
    grid.dataset.decorated = "1";

    var list = global.StudyStorage.lastList ? global.StudyStorage.lastList() : [];
    var byId = Object.create(null);
    list.forEach(function (it) { if (it && it.meta) byId[it.meta.id] = it; });

    var owners = {};
    list.forEach(function (it) { if (it.__owner) owners[it.__owner] = true; });
    var ownerIds = Object.keys(owners);
    var profilesP = (rt.user && ownerIds.length)
      ? rt.user.profiles(ownerIds).catch(function () { return {}; })
      : Promise.resolve({});

    profilesP.then(function (profiles) {
      Array.prototype.forEach.call(grid.querySelectorAll("a.picker-card"), function (card) {
        var href = card.getAttribute("href") || "";
        var m = /\?content=(.+)$/.exec(href);
        if (!m) return;
        var id = decodeURIComponent(m[1]);
        var info = byId[id];
        if (!info) return; // 번들된 정적 콘텐츠

        // 선택 화면이 아이콘 격자가 되면서, 공유 표시와 단추는 아이콘(링크) "안"이
        // 아니라 그 바깥 칸에 붙인다. 링크 안에 단추를 넣는 것은 원래도 맞지
        // 않았고(중첩된 조작 요소), 96px 아이콘 안에는 들어가지도 않는다.
        var cell = card.closest(".icon-cell") || card.parentNode || card;
        var eyebrow = card.querySelector(".eyebrow");
        var mine = info.__src === "mine";
        if (eyebrow) {
          var badge = document.createElement("span");
          badge.className = mine ? "mine-badge" : "shared-badge";
          badge.textContent = mine ? "내 자료" : "공유됨";
          eyebrow.appendChild(badge);
        }

        if (!mine) {
          var who = document.createElement("div");
          who.className = "share-row";
          var name = document.createElement("span");
          name.className = "who";
          name.textContent = global.StudyRuntime.nameOf(profiles, info.__owner) + " 님이 공유";
          who.appendChild(name);
          cell.appendChild(who);
          return;
        }

        if (!rt.canStore) return;
        var row = document.createElement("div");
        row.className = "picker-card-actions";
        var shared = global.StudyStorage.isShared(id);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mini-btn" + (shared ? " on" : "");
        btn.textContent = shared ? "✓ 공유 중" : "공유하기";
        btn.addEventListener("click", function (e) {
          e.preventDefault(); e.stopPropagation();
          btn.disabled = true;
          var now = global.StudyStorage.isShared(id);
          var p = now ? global.StudyStorage.unshare(id) : global.StudyStorage.share(id);
          p.then(function () {
            var s = global.StudyStorage.isShared(id);
            btn.className = "mini-btn" + (s ? " on" : "");
            btn.textContent = s ? "✓ 공유 중" : "공유하기";
          }).catch(function (err) {
            btn.textContent = (err && err.message) ? "실패: " + err.message : "실패";
          }).then(function () { btn.disabled = false; });
        });
        row.appendChild(btn);
        cell.appendChild(row);
      });
    });
    return true;
  }

  // 홈의 기본은 아이콘 화면이고, 공유 배지·공유 단추가 붙는 곳은 "목록·관리"
  // 쪽이다. 목록을 그릴 때마다 render.js 가 알려주므로 그때 다시 붙인다.
  // (아이콘 화면에는 #picker-grid 가 아예 없어 decoratePicker 가 그냥 지나간다)
  function watchPicker(rt) {
    global.addEventListener("study:picker-list-rendered", function () { decoratePicker(rt); });
    decoratePicker(rt);
  }

  // ── 시작 ────────────────────────────────────────────────
  global.StudyRuntime.ready().then(function (rt) {
    var id = qp("content");

    if (!id) {
      // 선택 화면: render.js 가 body 를 통째로 다시 그리므로 틀을 세우지 않는다
      injectRenderer();
      watchPicker(rt);
      return;
    }

    return global.StudyProgress.preload(id).then(function () {
      mountShell();
      injectRenderer();
    });
  }).catch(function (e) {
    fail((e && e.message) || "준비 중 문제가 생겼습니다.");
  });
})(window);
