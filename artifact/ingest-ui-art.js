/* ingest-ui-art.js — "새 자료로 만들기" 모달의 아티팩트판.
   renderer/ingest-ui.js 와 달리 API 키 입력란이 없다 — 보는 사람의 Claude 세션으로
   생성이 돌아가기 때문이다. 대신 "만들고 바로 공유" 선택지가 붙는다. */
(function (global) {
  "use strict";
  var B = global.StudyBlocks;
  var R = global.StudyRuntime;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function openModal(opts) {
    opts = opts || {};
    var backdrop = el("div", "ingest-backdrop");
    var modal = el("div", "ingest-modal");
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    modal.innerHTML = '<div class="ing-loading">불러오는 중…</div>';

    var running = { current: false };
    var controller = { current: null };

    function requestClose() {
      if (running.current) {
        // 아티팩트 뷰어는 confirm() 을 띄우지 않고 즉시 false 를 돌려준다.
        // 그래서 확인 절차를 모달 안에 직접 만든다.
        var foot = modal.querySelector(".ingest-foot");
        if (foot && !foot.querySelector(".ing-confirm")) {
          var c = el("div", "ing-confirm", '<span>진행 중입니다. 지금 중단할까요? 끝난 단계까지는 저장되어 있어, 다음에 열면 <b>이어서 만들기</b>로 계속할 수 있습니다.</span>');
          var yes = el("button", "btn-primary", "중단");
          var no = el("button", "btn-ghost", "계속");
          yes.type = "button"; no.type = "button";
          yes.addEventListener("click", function () {
            if (controller.current) controller.current.abort();
            running.current = false;
            cleanup();
          });
          no.addEventListener("click", function () { c.remove(); });
          c.appendChild(yes); c.appendChild(no);
          foot.appendChild(c);
        }
        return;
      }
      cleanup();
    }
    function cleanup() {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
    }
    function onKey(e) { if (e.key === "Escape") requestClose(); }
    backdrop.addEventListener("click", function (e) { if (e.target === backdrop) requestClose(); });
    document.addEventListener("keydown", onKey);

    Promise.all([R.ready(), global.StudyStorage.listAdapters(), collectStaticAdapters()])
      .then(function (r) {
        renderForm(r[0], (r[1] || []).concat(r[2] || []));
      })
      .catch(function (err) {
        modal.innerHTML = '<div class="ing-loading">불러오지 못했습니다: ' + B.esc(String(err)) + "</div>";
      });

    function renderForm(rt, adapters) {
      if (!rt.canGenerate) {
        modal.innerHTML =
          '<div class="ingest-head"><h2>새 자료로 만들기</h2><button type="button" class="ingest-close" aria-label="닫기">✕</button></div>' +
          '<div class="ingest-body"><p class="ing-hint">이 화면에서는 Claude에 물어볼 수 없어 새 자료를 만들 수 없습니다. ' +
          'Claude 계정으로 로그인한 상태에서 이 페이지를 열면 사용할 수 있습니다. 이미 만들어진 자료는 그대로 공부하실 수 있습니다.</p></div>' +
          '<div class="ingest-foot"><button type="button" class="btn-ghost" id="ing-cancel">닫기</button></div>';
        modal.querySelector(".ingest-close").addEventListener("click", requestClose);
        modal.querySelector("#ing-cancel").addEventListener("click", requestClose);
        return;
      }

      modal.innerHTML =
        '<div class="ingest-head"><h2>새 자료로 학습 콘텐츠 만들기</h2><button type="button" class="ingest-close" aria-label="닫기">✕</button></div>' +
        '<div class="ingest-body">' +
          '<p class="ing-hint">PDF·사진·텍스트를 올리면 <b>여러분의 Claude</b>가 읽고 학습 콘텐츠로 바꿉니다. API 키는 필요 없습니다.</p>' +
          '<label class="ing-field"><span>학습 자료 파일 <span class="ing-optional">(PDF · JPG/PNG · TXT · MD, 여러 개 가능)</span></span>' +
          '<input type="file" id="ing-files" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.txt,.md,.markdown"></label>' +
          '<div id="ing-resume"></div>' +
          '<div id="ing-range"></div>' +
          '<div class="ing-figs" id="ing-figs" hidden>' +
            '<label class="ing-field"><span><input type="checkbox" id="ing-withfigs"> PDF 속 <b>그림·표</b>도 잘라서 학습자료에 넣기</span></label>' +
            '<p class="ing-hint">논문·교재의 Figure·Table 을 그대로 잘라 와 해설을 붙이고, 표는 글자로도 옮겨 적습니다. 쪽마다 한 번 더 살펴보느라 <b>시간과 Claude 사용량이 더 듭니다</b> (최대 30쪽).</p>' +
          "</div>" +
          '<div class="ing-row">' +
            '<label class="ing-field ing-inline"><span>학습 목적</span><select id="ing-mode"><option value="exam">시험 대비</option><option value="presentation">발표 준비</option></select></label>' +
            '<label class="ing-field ing-inline"><span>목표일 <span class="ing-optional">(선택)</span></span><input type="date" id="ing-date"></label>' +
          '</div>' +
          '<label class="ing-field"><span><input type="checkbox" id="ing-share"> 만들고 나서 바로 공유하기</span></label>' +
          '<p class="ing-hint">공유하면 이 링크를 가진 모두가 볼 수 있습니다. 공유하지 않으면 나만 보이고, 나중에 목록에서 언제든 공유할 수 있습니다.</p>' +
          '<div class="ing-progress" id="ing-progress" hidden></div>' +
          '<div class="ing-error" id="ing-error" hidden></div>' +
        "</div>" +
        '<div class="ingest-foot"><button type="button" class="btn-ghost" id="ing-cancel">취소</button><button type="button" class="btn-primary" id="ing-start">생성 시작</button></div>';

      modal.querySelector(".ingest-close").addEventListener("click", requestClose);
      modal.querySelector("#ing-cancel").addEventListener("click", requestClose);

      // 만들다 끊긴 것이 있으면 이어서 만들 수 있게 한다.
      // Claude 사용 한도에 걸려 멈췄을 때 처음부터 다시 하지 않아도 되는 장치다.
      var resumeWith = null;
      var resumeBox = modal.querySelector("#ing-resume");
      global.StudyStorage.listDrafts().then(function (drafts) {
        if (!drafts || !drafts.length) return;
        drafts.sort(function (a, b) { return String(b.savedAt || "").localeCompare(String(a.savedAt || "")); });
        var STEP = { source: "원문 구조화까지", adapter: "과목 설정까지", modules: "학습 모듈까지", cards: "플래시카드까지" };
        resumeBox.innerHTML = '<p class="ing-hint"><b>만들다 멈춘 것이 있습니다.</b> 이어서 만들면 끝난 단계는 다시 묻지 않습니다.</p>';
        drafts.slice(0, 3).forEach(function (d) {
          var row = el("div", "ing-field");
          var name = (d.files && d.files[0]) || d.id;
          var when = String(d.savedAt || "").slice(0, 16).replace("T", " ");
          row.innerHTML = '<span>' + B.esc(name) + ' — ' + B.esc(STEP[d.stage] || d.stage) + ' 완료 · ' + B.esc(when) + "</span>";
          var go = el("button", "btn-ghost", "이어서 만들기");
          var drop = el("button", "btn-ghost", "버리기");
          go.type = "button"; drop.type = "button";
          go.addEventListener("click", function () {
            resumeWith = d;
            resumeBox.innerHTML = '<p class="ing-hint">✓ <b>' + B.esc(name) + '</b> 를 이어서 만듭니다. 파일을 다시 고르지 않아도 됩니다.</p>';
          });
          drop.addEventListener("click", function () {
            global.StudyStorage.deleteDraft(d.id).then(function () { row.remove(); });
          });
          row.appendChild(go); row.appendChild(drop);
          resumeBox.appendChild(row);
        });
      }).catch(function () {});

      // 책 한 권을 통째로 넣었을 때 쪽 범위·챕터를 고르는 칸
      var ranger = global.StudyPdfRangeUI ? global.StudyPdfRangeUI.mount(modal.querySelector("#ing-range")) : null;
      if (ranger) {
        modal.querySelector("#ing-files").addEventListener("change", function (e) {
          ranger.setFiles(e.target.files);
        });
      }
      // 그림·표 가져오기는 PDF 를 골랐을 때만 보인다
      modal.querySelector("#ing-files").addEventListener("change", function (e) {
        var hasPdf = Array.prototype.some.call(e.target.files || [], function (f) { return /\.pdf$/i.test(f.name || ""); });
        modal.querySelector("#ing-figs").hidden = !hasPdf || !global.StudyFigures;
        if (!hasPdf) modal.querySelector("#ing-withfigs").checked = false;
      });

      modal.querySelector("#ing-start").addEventListener("click", function () {
        var files = modal.querySelector("#ing-files").files;
        var errBox = modal.querySelector("#ing-error");
        errBox.hidden = true;
        if ((!files || !files.length) && !(resumeWith && resumeWith.sourceJson)) {
          errBox.hidden = false; errBox.textContent = "파일을 1개 이상 선택하세요."; return;
        }
        if (!rt.canStore) { errBox.hidden = false; errBox.textContent = "로그인한 상태에서만 저장할 수 있습니다."; return; }

        var wantShare = modal.querySelector("#ing-share").checked;
        setRunning(true);
        var progBox = modal.querySelector("#ing-progress");
        progBox.hidden = false; progBox.innerHTML = "";
        function addStep(label) {
          progBox.appendChild(el("div", "ing-step", '<span class="ing-dot"></span>' + B.esc(label)));
          progBox.scrollTop = progBox.scrollHeight;
        }

        var ac = (typeof AbortController !== "undefined") ? new AbortController() : null;
        controller.current = ac;

        if (ranger && ranger.hasPending()) { errBox.hidden = false; errBox.textContent = "PDF 목차를 아직 읽는 중입니다. 잠시 뒤 다시 눌러주세요."; setRunning(false); return; }

        global.StudyIngest.generate({
          sample: rt.sample,
          files: files,
          pageSelection: ranger ? ranger.selection() : null,
          withFigures: !!(modal.querySelector("#ing-withfigs") && modal.querySelector("#ing-withfigs").checked),
          mode: modal.querySelector("#ing-mode").value,
          targetDate: modal.querySelector("#ing-date").value || null,
          existingAdapters: adapters,
          resume: resumeWith,
          onProgress: addStep,
          signal: ac ? ac.signal : undefined
        }).then(function (content) {
          if (!wantShare) return content;
          addStep("공유하는 중…");
          return global.StudyStorage.share(content.meta.id).then(function () { return content; });
        }).then(function (content) {
          addStep("완료! 학습 화면으로 이동합니다…");
          setRunning(false); controller.current = null;
          if (opts.onDone) opts.onDone(content);
          cleanup();
        }).catch(function (err) {
          setRunning(false); controller.current = null;
          if (err && err.name === "AbortError") return;
          errBox.hidden = false;
          var msg = (err && err.message) || String(err);
          if (/한도|rate|limit/i.test(msg)) {
            msg = "Claude 사용 한도에 걸렸습니다. 끝난 단계까지는 저장되어 있으니, 한도가 풀린 뒤 이 창을 다시 열어 \"이어서 만들기\"를 누르면 계속됩니다. 그동안 이미 있는 자료는 그대로 공부하실 수 있습니다.";
          } else {
            msg += " — 끝난 단계까지는 저장되어 있어, 다시 열면 \"이어서 만들기\"로 계속할 수 있습니다.";
          }
          errBox.textContent = msg;
        });
      });
    }

    function setRunning(on) {
      running.current = on;
      Array.prototype.forEach.call(modal.querySelectorAll("input,select,#ing-start"), function (e) { e.disabled = on; });
      var c = modal.querySelector("#ing-cancel");
      if (c) c.textContent = on ? "생성 중단" : "취소";
    }
  }

  // 저장소에 번들된 정적 어댑터도 재사용 후보에 넣는다
  function collectStaticAdapters() {
    return fetch("../content/manifest.json").then(function (r) { return r.json(); })
      .then(function (list) {
        var ids = [];
        list.forEach(function (e) { if (e.adapter && ids.indexOf(e.adapter) < 0) ids.push(e.adapter); });
        return Promise.all(ids.map(function (id) {
          return fetch("../adapters/" + id + ".json").then(function (r) { return r.json(); });
        }));
      })
      .catch(function () { return []; });
  }

  global.StudyIngestUI = { openModal: openModal };
})(window);
