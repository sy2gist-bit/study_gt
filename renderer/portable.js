/* portable.js — 학습 자료를 파일 하나로 내보내고 다시 들여오는 기능.

   왜 필요한가:
   생성은 Claude(또는 API)를 부르지만, 공부 자체는 아무것도 부르지 않는다.
   한 번 만들어 둔 자료만 손에 있으면 사용 한도에 걸려도, 인터넷이 끊겨도,
   다른 브라우저·다른 기기에서도 그대로 공부할 수 있다. 그 "손에 있는 것"을
   만들어 주는 게 이 파일이다.

   파일 형태는 content 와 adapter 를 함께 담은 묶음 하나다. 어댑터가 빠지면
   화면이 뜨지 않으므로 반드시 같이 넣는다.

   정적판(localStorage)과 아티팩트판(db) 모두 같은 StudyStorage 인터페이스를
   쓰므로 이 파일은 양쪽에서 그대로 돌아간다. */
(function (global) {
  "use strict";

  var FORMAT = "study-guide-bundle";
  var FORMAT_VERSION = 1;

  function storage() {
    if (!global.StudyStorage) throw new Error("저장소를 쓸 수 없는 화면입니다.");
    return global.StudyStorage;
  }

  // 정적 파일로 들어있는 자료도 내보낼 수 있어야 한다.
  function loadAny(id) {
    return fetchJson("../content/" + id + ".json")
      .catch(function () { return storage().getContent(id); })
      .then(function (content) {
        if (!content) throw new Error("자료를 찾을 수 없습니다: " + id);
        var aid = content.adapter;
        return fetchJson("../adapters/" + aid + ".json")
          .catch(function () { return storage().getAdapter(aid); })
          .then(function (adapter) {
            if (!adapter) throw new Error("어댑터를 찾을 수 없습니다: " + aid);
            return { content: content, adapter: adapter };
          });
      });
  }

  function fetchJson(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      return r.json();
    });
  }

  function exportContent(id) {
    return loadAny(id).then(function (pair) {
      var bundle = {
        format: FORMAT,
        formatVersion: FORMAT_VERSION,
        exportedAt: new Date().toISOString(),
        content: pair.content,
        adapter: pair.adapter
      };
      var name = safeFileName(pair.content.meta && pair.content.meta.title) || id;
      download(name + ".studyguide.json", JSON.stringify(bundle, null, 2));
      return bundle;
    });
  }

  function safeFileName(title) {
    if (!title) return "";
    // 파일 이름에 못 쓰는 글자만 걷어낸다. 한글은 그대로 둔다 — 파일 이름은
    // db 경로와 달리 한글을 받아준다.
    return String(title).replace(/[\\/:*?"<>|\u0000-\u001F]/g, "").trim().slice(0, 60);
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result)); };
      fr.onerror = function () { reject(new Error("파일을 읽지 못했습니다.")); };
      fr.readAsText(file);
    });
  }

  function validate(bundle) {
    if (!bundle || bundle.format !== FORMAT) throw new Error("이 앱에서 내보낸 파일이 아닙니다.");
    if (!bundle.content || !bundle.content.meta || !bundle.content.meta.id) throw new Error("파일에 자료 내용이 없습니다.");
    if (!bundle.adapter || !bundle.adapter.id) throw new Error("파일에 어댑터가 없습니다.");
    if (bundle.content.adapter !== bundle.adapter.id) throw new Error("자료와 어댑터가 서로 맞지 않습니다.");
    return bundle;
  }

  function importFile(file) {
    return readFile(file).then(function (text) {
      var bundle;
      try { bundle = JSON.parse(text); }
      catch (e) { throw new Error("JSON 형식이 아닙니다."); }
      validate(bundle);
      var S = storage();
      // 어댑터를 먼저 넣는다 — 자료만 있고 어댑터가 없으면 화면이 뜨지 않는다.
      return Promise.resolve(S.saveAdapter(bundle.adapter))
        .then(function () { return S.saveContent(bundle.content); })
        .then(function () { return bundle.content; });
    });
  }

  // 파일 고르기 창을 띄우고, 고른 파일을 들여온다.
  function pickAndImport() {
    return new Promise(function (resolve, reject) {
      var input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.style.display = "none";
      document.body.appendChild(input);
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        input.remove();
        if (!f) { resolve(null); return; }
        importFile(f).then(resolve, reject);
      });
      input.click();
    });
  }

  global.StudyPortable = {
    exportContent: exportContent,
    importFile: importFile,
    pickAndImport: pickAndImport,
    FORMAT: FORMAT
  };
})(window);
