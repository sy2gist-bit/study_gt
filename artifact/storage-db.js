/* storage-db.js — IndexedDB 레이어(storage.js)를 db 기능으로 갈아끼운 것.
   render.js 가 기대하는 이름과 반환 모양을 그대로 유지한다:
   listContents() / getContent(id) / saveContent(obj) / listAdapters() / getAdapter(id) / saveAdapter(obj)

   여기에 공유 기능이 더해진다. 기본은 비공개(나만)이고, 공유를 누른 것만
   library/ 로 복사돼 링크 가진 모두에게 보인다. */
(function (global) {
  "use strict";
  var R = global.StudyRuntime;

  // id -> { where:"mine"|"shared", owner:<uid> } — getContent 가 어디서 꺼낼지 아는 데 쓴다
  var index = Object.create(null);
  var lastList = [];

  function snapToContent(snap) {
    if (!snap || !snap.exists) return undefined;
    var d = snap.data();
    // 본체는 content 필드에 통째로 넣어 저장한다(문서 최상위는 객체여야 하고,
    // 메타만 따로 꺼내 목록에 쓰기 때문).
    return d && d.content ? d.content : undefined;
  }

  function summaryOf(content) {
    var m = (content && content.meta) || {};
    return { id: m.id, title: m.title || "(제목 없음)", subtitle: m.subtitle || "", eyebrow: m.eyebrow || "" };
  }

  // ── 목록 ────────────────────────────────────────────────
  // 내 비공개 콘텐츠 + 모든 사람이 공유한 콘텐츠를 합쳐 돌려준다.
  // 공유본은 본체를 다 읽지 않고 선반 목록 문서(library/<uid>)의 요약만 쓴다 —
  // 열 때 비로소 본체를 가져온다.
  function listContents() {
    return R.ready().then(function (rt) {
      if (!rt.db) return [];
      var refs = rt.uid ? R.refs(rt.db, rt.uid) : null;

      var mineP = refs
        ? refs.contents().get().then(function (q) {
            return q.docs.map(function (s) {
              var c = snapToContent(s);
              if (!c) return null;
              index[c.meta.id] = { where: "mine", owner: rt.uid };
              // __home: 홈 화면 아이콘(어댑터)과 복습 대기 배지에만 쓰는 정보.
              // 선반(공유 목록)에는 싣지 않으므로 summaryOf 와 따로 둔다.
              return {
                meta: summaryOf(c), __src: "mine", __owner: rt.uid,
                __home: {
                  adapter: c.adapter || null,
                  cardIds: (c.cards || []).map(function (k) { return k && k.id; }).filter(Boolean)
                }
              };
            }).filter(Boolean);
          }).catch(function () { return []; })
        : Promise.resolve([]);

      var sharedP = R.refs(rt.db, rt.uid || "x").allShelves().get().then(function (q) {
        var out = [];
        q.docs.forEach(function (s) {
          var d = s.data() || {};
          var owner = s.id;
          (d.items || []).forEach(function (it) {
            if (!it || !it.id) return;
            // 내가 공유한 것은 내 비공개 목록과 겹치므로 한 번만 보여준다
            if (index[it.id] && index[it.id].where === "mine") {
              index[it.id].shared = true;
              return;
            }
            index[it.id] = { where: "shared", owner: owner };
            out.push({ meta: summaryOf({ meta: it }), __src: "shared", __owner: owner });
          });
        });
        return out;
      }).catch(function () { return []; });

      return Promise.all([mineP, sharedP]).then(function (p) {
        lastList = p[0].concat(p[1]);
        return lastList;
      });
    });
  }

  // ── 하나 꺼내기 ─────────────────────────────────────────
  // 링크로 바로 들어온 경우(?content=id) 색인이 비어 있을 수 있어, 없으면 훑는다.
  function getContent(id) {
    return R.ready().then(function (rt) {
      if (!rt.db) return undefined;
      var hint = index[id];

      function fromMine() {
        if (!rt.uid) return Promise.resolve(undefined);
        return R.refs(rt.db, rt.uid).contents().doc(id).get().then(snapToContent).catch(function () { return undefined; });
      }
      function fromShelf(owner) {
        return R.refs(rt.db, rt.uid || "x").shelfItems(owner).doc(id).get().then(snapToContent).catch(function () { return undefined; });
      }

      if (hint && hint.where === "mine") return fromMine().then(function (c) { return c || scanShelves(); });
      if (hint && hint.where === "shared") return fromShelf(hint.owner);

      return fromMine().then(function (c) { return c || scanShelves(); });

      // 색인이 없을 때만 쓰는 마지막 수단 — 선반 목록을 읽어 주인을 찾는다
      function scanShelves() {
        return R.refs(rt.db, rt.uid || "x").allShelves().get().then(function (q) {
          var owner = null;
          q.docs.forEach(function (s) {
            ((s.data() || {}).items || []).forEach(function (it) { if (it && it.id === id) owner = s.id; });
          });
          return owner ? fromShelf(owner) : undefined;
        }).catch(function () { return undefined; });
      }
    });
  }

  function saveContent(content) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) throw new Error("로그인한 상태에서만 저장할 수 있습니다.");
      // db 경로로 못 쓰는 id 는 collection.doc() 이 TypeError 를 던진다. 그대로 두면
      // 5단계 생성을 다 마친 뒤 "저장 중…" 에서 터져 작업이 통째로 날아가므로,
      // 여기서 먼저 걸러 사람이 읽을 메시지로 알린다.
      if (!R.isValidId(content && content.meta && content.meta.id)) {
        throw new Error("콘텐츠 id 를 저장할 수 없는 형태로 만들었습니다: " +
          ((content && content.meta && content.meta.id) || "(없음)") +
          " — 영문·숫자·하이픈만 쓸 수 있습니다.");
      }
      var body = { content: content, savedAt: new Date().toISOString() };
      if (R.tooBig(body)) {
        throw new Error("콘텐츠가 저장 한도(약 240KB)를 넘었습니다. 자료를 나눠서 더 작게 만들어보세요.");
      }
      index[content.meta.id] = { where: "mine", owner: rt.uid };
      return R.refs(rt.db, rt.uid).contents().doc(content.meta.id).set(body);
    });
  }

  function deleteContent(id) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) return;
      return unshare(id).catch(function () {}).then(function () {
        delete index[id];
        return R.refs(rt.db, rt.uid).contents().doc(id).delete();
      });
    });
  }

  // ── 어댑터 ──────────────────────────────────────────────
  // 공유 콘텐츠의 어댑터는 콘텐츠와 함께 선반에 복사해 둔다(열 때 필요하므로).
  function getAdapter(id) {
    return R.ready().then(function (rt) {
      if (!rt.db) return undefined;
      function mine() {
        if (!rt.uid) return Promise.resolve(undefined);
        return R.refs(rt.db, rt.uid).adapters().doc(id).get()
          .then(function (s) { return s.exists ? (s.data() || {}).adapter : undefined; })
          .catch(function () { return undefined; });
      }
      return mine().then(function (a) {
        if (a) return a;
        // 공유본에 딸려 온 어댑터 찾기
        return R.refs(rt.db, rt.uid || "x").allShelves().get().then(function (q) {
          var found;
          q.docs.forEach(function (s) {
            var d = s.data() || {};
            (d.adapters || []).forEach(function (ad) { if (ad && ad.id === id) found = ad; });
          });
          return found;
        }).catch(function () { return undefined; });
      });
    });
  }

  function listAdapters() {
    return R.ready().then(function (rt) {
      if (!rt.db || !rt.uid) return [];
      return R.refs(rt.db, rt.uid).adapters().get().then(function (q) {
        return q.docs.map(function (s) { return (s.data() || {}).adapter; }).filter(Boolean);
      }).catch(function () { return []; });
    });
  }

  function saveAdapter(adapter) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) throw new Error("로그인한 상태에서만 저장할 수 있습니다.");
      if (!R.isValidId(adapter && adapter.id)) {
        throw new Error("과목 어댑터 id 를 저장할 수 없는 형태입니다: " +
          ((adapter && adapter.id) || "(없음)") + " — 영문·숫자·하이픈만 쓸 수 있습니다.");
      }
      return R.refs(rt.db, rt.uid).adapters().doc(adapter.id).set({ adapter: adapter });
    });
  }

  // ── 공유 / 공유 해제 ────────────────────────────────────
  function share(id) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) throw new Error("로그인한 상태에서만 공유할 수 있습니다.");
      var refs = R.refs(rt.db, rt.uid);
      return Promise.all([getContent(id), listAdapters()]).then(function (p) {
        var content = p[0];
        if (!content) throw new Error("콘텐츠를 찾을 수 없습니다.");
        var adapter = p[1].filter(function (a) { return a.id === content.adapter; })[0] || null;

        var body = { content: content, adapter: adapter, owner: rt.uid, sharedAt: new Date().toISOString() };
        if (R.tooBig(body)) throw new Error("공유 문서가 한도를 넘었습니다. 자료를 더 작게 만들어보세요.");

        return refs.shelfItems().doc(id).set(body).then(function () {
          // 선반 목록 문서 갱신 — 목록 화면이 본체를 다 읽지 않아도 되게 한다
          return refs.shelf().get().then(function (s) {
            var d = (s.exists && s.data()) || {};
            var items = (d.items || []).filter(function (it) { return it && it.id !== id; });
            items.push(Object.assign(summaryOf(content), { sharedAt: body.sharedAt }));
            var adapters = (d.adapters || []).filter(function (a) { return a && a.id !== (adapter && adapter.id); });
            if (adapter) adapters.push(adapter);
            return refs.shelf().set({ items: items, adapters: adapters, owner: rt.uid });
          });
        }).then(function () {
          if (index[id]) index[id].shared = true;
        });
      });
    });
  }

  function unshare(id) {
    return R.ready().then(function (rt) {
      if (!rt.canStore) return;
      var refs = R.refs(rt.db, rt.uid);
      return refs.shelfItems().doc(id).delete().then(function () {
        return refs.shelf().get().then(function (s) {
          if (!s.exists) return;
          var d = s.data() || {};
          var items = (d.items || []).filter(function (it) { return it && it.id !== id; });
          return refs.shelf().set({ items: items, adapters: d.adapters || [], owner: rt.uid });
        });
      }).then(function () {
        if (index[id]) index[id].shared = false;
      });
    });
  }

  /* ── 만들다 만 것(초안) ────────────────────────────────
     생성은 모델을 다섯 번 부른다. 중간에 Claude 사용 한도에 걸리거나 창을 닫으면
     그때까지 한 것이 전부 사라지는데, 긴 자료일수록 손해가 크다. 그래서 단계가
     끝날 때마다 여기에 적어두고, 다음에 열면 끝난 단계는 건너뛰고 이어서 만든다.
     저장은 내 비공개 영역이라 남에게 보이지 않는다. */
  function draftsRef(rt) {
    return rt.db.doc("data/users/" + rt.uid + "/store").collection("drafts");
  }

  function saveDraft(draft) {
    return R.ready().then(function (rt) {
      if (!rt.canStore || !R.isValidId(draft && draft.id)) return false;
      var body = { draft: draft, savedAt: new Date().toISOString() };
      // 초안이 문서 한도를 넘으면 저장을 건너뛴다 — 생성 자체를 막지는 않는다.
      if (R.tooBig(body)) { console.warn("[storage-db] 초안이 커서 저장하지 않았습니다:", draft.id); return false; }
      return draftsRef(rt).doc(draft.id).set(body).then(function () { return true; }, function (e) {
        console.warn("[storage-db] 초안 저장 실패(진행에는 영향 없음):", e && e.message);
        return false;
      });
    });
  }

  function listDrafts() {
    return R.ready().then(function (rt) {
      if (!rt.canStore) return [];
      return draftsRef(rt).get().then(function (q) {
        return q.docs.map(function (s) {
          var d = (s.data() || {}).draft;
          return d ? Object.assign({}, d, { savedAt: (s.data() || {}).savedAt }) : null;
        }).filter(Boolean);
      }).catch(function () { return []; });
    });
  }

  function deleteDraft(id) {
    return R.ready().then(function (rt) {
      if (!rt.canStore || !R.isValidId(id)) return;
      return draftsRef(rt).doc(id).delete().catch(function () {});
    });
  }

  function isShared(id) { return !!(index[id] && index[id].shared); }
  function infoOf(id) { return index[id] || null; }

  global.StudyStorage = {
    listContents: listContents,
    getContent: getContent,
    saveContent: saveContent,
    deleteContent: deleteContent,
    listAdapters: listAdapters,
    getAdapter: getAdapter,
    saveAdapter: saveAdapter,
    // 아티팩트 전용
    share: share,
    unshare: unshare,
    saveDraft: saveDraft,
    listDrafts: listDrafts,
    deleteDraft: deleteDraft,
    isShared: isShared,
    infoOf: infoOf,
    lastList: function () { return lastList; },
    // API 키를 쓰지 않으므로 설정 저장은 필요 없지만, 호출부 호환을 위해 둔다
    getSetting: function () { return Promise.resolve(undefined); },
    setSetting: function () { return Promise.resolve(); }
  };
})(window);
