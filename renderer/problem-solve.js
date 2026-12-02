/* problem-solve.js — 세 라운드를 끝낸 문제에만 붙는 "두 번째 의견" 버튼.

   blocks.js 가 그린 .prob-card 는 혼자서도 완결돼 있다. 이 파일은 거기에
   선택적으로 한 가지를 더한다: 답을 본 뒤에도 납득이 안 될 때 모델에게
   다시 풀어달라고 묻는 버튼이다.

   붙이는 시점이 중요하다. 세 라운드가 끝나기 전에 이 버튼이 보이면 그게
   곧 "답 보기" 버튼이 되어 버려서, 게이트를 만든 이유가 사라진다. 그래서
   prob:solved 가 올라온 카드에만 붙인다.

   모델을 부르는 방법은 판마다 다르므로 여기서는 알지 못하고, StudyIngest.ask
   (프롬프트) 가 있으면 쓴다:
     - 정적 사이트판: 저장된 API 키로 Anthropic 을 직접 부른다
     - 아티팩트판: sample 기능으로 보는 사람의 Claude 에게 묻는다
   둘 다 없으면 버튼을 아예 붙이지 않는다(읽기 전용으로 자연스럽게 내려감).

   미리 만들어 둔 풀이가 이미 있는데도 이 버튼을 두는 이유: 생성 당시의 풀이가
   틀렸을 수 있기 때문이다. 이 저장소의 전제대로 "AI가 푼 것은 대조 대상" 이라,
   두 번째 의견을 받는 자리에 가깝다. */
(function (global) {
  "use strict";

  var ASK_LABEL = "🤖 다른 풀이로 한 번 더";

  function canAsk() {
    return !!(global.StudyIngest && typeof global.StudyIngest.ask === "function");
  }

  function textOf(el) { return el ? (el.textContent || "").trim() : ""; }

  function solved(card) {
    // 세 라운드를 끝낸 카드에만 기록 영역이 열려 있다.
    var log = card.querySelector(".prob-log");
    return !!(log && !log.hidden);
  }

  function myNotes(card) {
    return Array.prototype.map.call(
      card.querySelectorAll(".prob-log-row"),
      function (row) {
        var n = textOf(row.querySelector(".prob-log-n"));
        var body = row.querySelector(".prob-log-skip") ? "(건너뜀)" : textOf(row.querySelector("p"));
        return n + ": " + body;
      }
    ).filter(function (s) { return s.indexOf("(건너뜀)") < 0; });
  }

  function buildPrompt(card, content) {
    var q = textOf(card.querySelector(".prob-q"));
    var given = textOf(card.querySelector(".prob-given"));
    var n = textOf(card.querySelector(".prob-n"));
    var answer = textOf(card.querySelector(".prob-answer"));
    var notes = myNotes(card);
    var title = (content && content.meta && content.meta.title) || "";
    var src = (content && content.meta && content.meta.sourceRef) || "";

    return "아래 연습문제를 풀어라. 이것은 학습 자료의 문제이고, 답만 주는 것이 아니라 " +
      "**과정을 따라갈 수 있게** 써야 한다.\n\n" +
      (title ? "자료: " + title + "\n" : "") +
      (src ? "출처: " + src + "\n" : "") +
      (n ? n + "\n" : "") +
      "문제: " + q + "\n" +
      (given ? "주어진 것: " + given + "\n" : "") +
      (answer ? "\n자료에 실린 답: " + answer + "\n" : "") +
      (notes.length
        ? "\n학습자가 풀면서 적어 둔 것(이미 세 라운드를 거친 뒤다):\n- " + notes.join("\n- ") + "\n"
        : "") +
      "\n지켜야 할 것:\n" +
      "- 쓰는 식과 대입하는 숫자를 전부 드러내라. 암산으로 건너뛰지 마라.\n" +
      "- 단위를 매 단계 붙이고, 마지막에 단위까지 포함한 답을 적어라.\n" +
      (notes.length
        ? "- 학습자가 적은 것 중에서 **어디까지가 맞고 어디서 어긋났는지** 먼저 짚어라.\n"
        : "") +
      (answer
        ? "- 네 답이 자료의 답과 다르면 그 사실을 분명히 말하고, 어느 쪽이 왜 맞는지 따져라.\n"
        : "") +
      "- 문제에 주어지지 않은 값이 필요하면 **지어내지 말고** 무엇이 더 필요한지 말하라.\n" +
      "- 가정을 세웠다면 어떤 가정인지 밝혀라.\n" +
      "- 자신이 없는 부분은 자신 없다고 적어라. 틀린 답을 확신에 차서 쓰는 것이 가장 나쁘다.\n" +
      "- 한국어로, 수식은 일반 문자로 쓴다(LaTeX 쓰지 않음).";
  }

  function attach(card, content) {
    if (card.dataset.askWired) return;
    card.dataset.askWired = "1";

    var box = document.createElement("div");
    box.className = "prob-ask-box";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "prob-btn";
    btn.textContent = ASK_LABEL;
    box.appendChild(btn);
    card.appendChild(box);

    var out = null;
    btn.addEventListener("click", function () {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = "푸는 중…";
      if (out) out.remove();
      out = document.createElement("div");
      out.className = "prob-ask-out";
      out.textContent = "";
      box.appendChild(out);

      global.StudyIngest.ask(buildPrompt(card, content), {
        onText: function (t) { out.textContent = t; }
      }).then(function (text) {
        out.textContent = text || "(빈 응답)";
        btn.disabled = false;
        btn.textContent = "🤖 한 번 더 묻기";
      }).catch(function (e) {
        out.remove(); out = null;
        var err = document.createElement("div");
        err.className = "prob-ask-err";
        err.textContent = (e && e.message) || String(e);
        box.appendChild(err);
        setTimeout(function () { err.remove(); }, 8000);
        btn.disabled = false;
        btn.textContent = ASK_LABEL;
      });
    });
  }

  var lastContent = null;

  function wireAll(content) {
    if (content) lastContent = content;
    if (!canAsk()) return;
    Array.prototype.forEach.call(document.querySelectorAll(".prob-card"), function (c) {
      if (solved(c)) attach(c, lastContent);
    });
  }

  global.StudyProblemSolve = { wireAll: wireAll, canAsk: canAsk };

  // 학습자료 탭은 render.js 가 한 번에 그리므로, 그 뒤에 한 번 훑으면 된다.
  // 이미 세 라운드를 끝내 둔 문제(진도 복원)는 이때 바로 걸린다.
  global.addEventListener("study:content-rendered", function (e) {
    wireAll(e && e.detail);
  });

  // 이번에 막 끝낸 문제는 그 순간에 걸어 준다.
  global.addEventListener("prob:solved", function (e) {
    var card = e.target && e.target.closest ? e.target.closest(".prob-card") : null;
    if (card && canAsk() && solved(card)) attach(card, lastContent);
  }, true);
})(window);
