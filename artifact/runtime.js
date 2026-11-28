/* runtime.js — 아티팩트 런타임 기능을 한 번만 해석해서 들고 있는 얇은 층.
   db/user/sample 중 무엇이 없어도 앱이 죽지 않아야 한다 — 로그아웃 상태나
   권한 거부에서는 전부 null 로 돌아오고, 그때는 읽기 전용으로 동작한다.

   저장 위치 (아래 경로 규칙이 공유 범위를 결정한다):
     data/users/<uid>/store/contents/<id>   내가 만든 콘텐츠 — 나만. 소유자도 못 본다
     data/users/<uid>/store/adapters/<id>   내가 만든 과목 어댑터 — 나만
     data/users/<uid>/store/progress/<id>   카드 진도·체크박스 — 사람마다 따로
     library/<uid>                          내가 공유한 것들의 목록 문서
     library/<uid>/items/<id>               공유한 콘텐츠 본체 — 링크 가진 모두가 읽음

   경로의 칸 수가 짝수면 문서, 홀수면 컬렉션이다. data/users/<uid> 가 이미
   3칸(컬렉션)이라, 이름 붙은 목록은 per-viewer 문서(.../store, 4칸) 아래
   서브컬렉션(5칸)으로 내려야 한다 — 그래서 경로에 store 가 한 칸 들어간다.

   문서 하나는 직렬화 기준 256 KiB 가 상한이다. 생성 콘텐츠가 그보다 크면
   저장이 거부되므로 storage-db.js 가 미리 재고 사람이 읽을 메시지로 막는다.
*/
(function (global) {
  "use strict";

  var state = null;
  var pending = null;

  function resolve() {
    if (state) return Promise.resolve(state);
    if (pending) return pending;

    pending = Promise.all([
      global.claude ? global.claude.use("db").catch(function () { return null; }) : null,
      global.claude ? global.claude.use("user").catch(function () { return null; }) : null,
      global.claude ? global.claude.use("sample").catch(function () { return null; }) : null
    ]).then(function (r) {
      var db = r[0], user = r[1], sample = r[2];
      var uidP = user ? user.id().catch(function () { return null; }) : Promise.resolve(null);
      var editP = user ? user.canEdit().catch(function () { return false; }) : Promise.resolve(false);
      return Promise.all([uidP, editP]).then(function (u) {
        state = {
          db: db,
          user: user,
          sample: sample,
          uid: u[0],
          canEdit: !!u[1],
          // 로그인하지 않았거나 db 가 없으면 저장이 불가능하다 — 정적 콘텐츠만 읽는다
          canStore: !!(db && u[0]),
          canGenerate: !!sample
        };
        return state;
      });
    }).catch(function () {
      state = { db: null, user: null, sample: null, uid: null, canEdit: false, canStore: false, canGenerate: false };
      return state;
    });
    return pending;
  }

  // 경로 헬퍼 — 칸 수(짝=문서/홀=컬렉션)를 한 군데서만 다뤄야 어긋나지 않는다
  function refs(db, uid) {
    var mine = db.doc("data/users/" + uid + "/store"); // 4칸 문서
    return {
      contents: function () { return mine.collection("contents"); },   // 5칸
      adapters: function () { return mine.collection("adapters"); },
      progress: function () { return mine.collection("progress"); },
      shelf: function (who) { return db.doc("library/" + (who || uid)); },        // 2칸 문서
      shelfItems: function (who) { return db.collection("library/" + (who || uid) + "/items"); }, // 3칸
      allShelves: function () { return db.collection("library"); }
    };
  }

  // db 경로의 한 칸에 쓸 수 있는 글자는 A-Za-z0-9_-.~:@+ 뿐이다. 한글 제목에서
  // 뽑은 id 를 그대로 쓰면 collection.doc() 이 TypeError 를 던지며, 그게 5단계
  // 생성을 전부 마친 "저장 중…" 에서 터져 작업이 통째로 날아간다. 그래서 id 는
  // 만들 때부터 ASCII 로 좁힌다. id 는 화면에 안 보이고(표지는 meta.title 을 쓴다)
  // 주소줄에만 들어가므로 읽기 좋은 한글을 포기해도 잃는 게 없다.
  var ID_OK = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

  function isValidId(s) { return typeof s === "string" && ID_OK.test(s); }

  function safeId(text, prefix, stamp) {
    var base = String(text == null ? "" : text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")   // 한글 등 ASCII 밖은 전부 하이픈으로
      .replace(/^-+|-+$/g, "")
      .slice(0, 32)
      .replace(/-+$/g, "");
    var tail = stamp || Date.now().toString(36);
    return base ? (prefix + base + "-" + tail) : (prefix + tail);
  }

  // 문서 상한 256 KiB. 여유를 조금 두고 240 KiB 에서 막는다.
  var DOC_LIMIT = 240 * 1024;
  function tooBig(obj) {
    try { return new Blob([JSON.stringify(obj)]).size > DOC_LIMIT; }
    catch (e) { return JSON.stringify(obj).length > DOC_LIMIT; }
  }

  // 이름 표시용. 해석이 안 되면 빈 문자열이 오므로 ?? 가 아니라 || 를 쓴다.
  function nameOf(profiles, id) {
    var p = profiles && profiles[id];
    return (p && p.name) || "누군가";
  }

  global.StudyRuntime = {
    ready: resolve,
    refs: refs,
    nameOf: nameOf,
    tooBig: tooBig,
    safeId: safeId,
    isValidId: isValidId,
    DOC_LIMIT: DOC_LIMIT
  };
})(window);
