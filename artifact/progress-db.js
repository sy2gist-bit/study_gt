/* progress-db.js — localStorage 진도(progress.js)를 db 의 per-viewer 영역으로 옮긴 것.
   data/users/<uid>/store/progress/<contentId> 한 문서에 그 콘텐츠의 진도를 전부 담는다.
   이 경로는 플랫폼이 사람별로 막아두는 자리라, 아티팩트 소유자도 남의 진도를 못 본다.

   render.js 는 new StudyProgress(id) 를 만든 뒤 get/set 을 "동기로" 부른다.
   db 는 비동기라 그대로는 맞지 않으므로, boot.js 가 화면을 그리기 전에
   preload() 로 메모리에 올려두고, 이후 읽기는 메모리에서 즉시 답하고
   쓰기는 뒤에서 모아 보낸다(문서당 한 번에 하나씩).

   로그인하지 않았거나 db 가 없으면 메모리에만 남는다 — 새로고침하면 사라지지만
   앱은 그대로 돌아간다. */
(function (global) {
  "use strict";
  var R = global.StudyRuntime;

  var cache = Object.create(null);   // contentId -> { key: value }
  var dirty = Object.create(null);   // contentId -> true
  var chain = Promise.resolve();     // 문서별 직렬화 대신 전체 직렬화(문서 수가 적다)
  var timer = null;

  function preload(contentId) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) { cache[contentId] = cache[contentId] || {}; return; }
      return R.refs(rt.db, rt.uid).progress().doc(contentId).get().then(function (s) {
        cache[contentId] = (s.exists && s.data()) || {};
      }).catch(function () { cache[contentId] = {}; });
    });
  }

  function scheduleFlush(contentId) {
    dirty[contentId] = true;
    if (timer) return;
    // 카드를 연속으로 넘길 때 매번 쓰지 않도록 묶는다
    timer = setTimeout(function () {
      timer = null;
      var ids = Object.keys(dirty);
      dirty = Object.create(null);
      ids.forEach(function (id) {
        chain = chain.then(function () {
          return R.ready().then(function (rt) {
            if (!rt.canStore) return;
            var body = Object.assign({}, cache[id] || {});
            if (R.tooBig(body)) {
              console.warn("[progress-db] 진도 문서가 한도를 넘어 저장하지 않았습니다:", id);
              return;
            }
            return R.refs(rt.db, rt.uid).progress().doc(id).set(body);
          });
        }).catch(function (e) {
          console.warn("[progress-db] 진도 저장 실패:", e && e.code, e && e.message);
        });
      });
    }, 900);
  }

  function Progress(contentId) {
    this.id = contentId;
    if (!cache[contentId]) cache[contentId] = {};
  }

  Progress.prototype.get = function (k, fallback) {
    var v = cache[this.id][k];
    return (v === undefined || v === null) ? fallback : v;
  };

  Progress.prototype.set = function (k, v) {
    cache[this.id][k] = v;
    scheduleFlush(this.id);
  };

  Progress.prototype.getSet = function (k) {
    var arr = this.get(k, []);
    return new Set(Array.isArray(arr) ? arr : []);
  };

  Progress.prototype.toggleInSet = function (k, id) {
    var s = this.getSet(k);
    if (s.has(id)) s.delete(id); else s.add(id);
    this.set(k, Array.from(s));
    return s;
  };

  Progress.preload = preload;
  // 떠나기 전 남은 쓰기를 밀어낸다 (보장은 못 하지만 대개 붙잡힌다)
  global.addEventListener("pagehide", function () {
    if (timer) { clearTimeout(timer); timer = null; }
    Object.keys(dirty).forEach(function (id) {
      R.ready().then(function (rt) {
        if (rt.canStore) R.refs(rt.db, rt.uid).progress().doc(id).set(Object.assign({}, cache[id] || {})).catch(function () {});
      });
    });
  });

  global.StudyProgress = Progress;
})(window);
