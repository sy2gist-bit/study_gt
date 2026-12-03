/* final.js — 마지막 단계(마무리): 모의시험과 PPT 스튜디오 연결.

   다섯 단계를 거친 뒤 "정말 아는지" 꺼내 보는 자리다.
   ① 모의시험 — 이 자료만으로 대학(학부 전공) 수준 시험지를 만든다. 객관식은
      바로 채점하고, 단답·계산·서술은 채점 기준을 주고 Claude 가 채점한다.
      답안과 결과는 사람마다 따로(per-viewer 진도 문서) 남는다.
   ② PPT — 정리한 내용과 PDF 에서 잘라 온 그림·표를 "PPT 스튜디오" 작업 파일로
      묶어 내려받게 하고, PPT 스튜디오를 연다. 두 아티팩트는 저장소를 공유하지
      않아서 파일 한 개로 넘긴다 — PPT 스튜디오의 "작업 불러오기"가 받는다.

   이 파일에도 과목 이름이 등장하면 안 된다. */
(function (global) {
  "use strict";
  var B = global.StudyBlocks;

  var PPT_STUDIO_URL = "https://claude.ai/artifact/UfcmKvvaE617okAN74WwmE";
  var MATERIAL_BUDGET = 90000;   // 시험지 만들기에 싣는 자료 글자 수 상한
  var HISTORY_MAX = 10;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function plain(html) {
    var d = document.createElement("div");
    d.innerHTML = B.sanitizeHtml(String(html == null ? "" : html));
    Array.prototype.forEach.call(d.querySelectorAll("svg,style"), function (n) { n.remove(); });
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  function parseLoose(text) {
    var t = String(text == null ? "" : text).trim();
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
    if (fence) t = fence[1].trim();
    var a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
    return JSON.parse(t);
  }
  function mmss(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function errMsg(e) {
    var code = e && e.code;
    if (code === "rate_limited") return "요청이 몰려 제한됐습니다. 몇 분 뒤 다시 눌러 주세요.";
    if (code === "not_granted") return "Claude 사용 권한이 거부되었습니다. 권한을 허용한 뒤 다시 시도해 주세요.";
    return (e && e.message) || String(e);
  }

  /* Claude 에게 묻기 — 두 배포판이 서로 다른 길로 묻는다.
     아티팩트판은 보는 사람의 Claude 세션(StudyRuntime.sample), 정적 사이트판은
     저장해 둔 API 키(StudyIngest.ask). 어느 쪽도 없으면 사람이 읽을 말로 알린다.
     돌려주는 모양은 { text } 하나로 맞춘다. */
  function askClaude(prompt, tier) {
    if (global.StudyRuntime && global.StudyRuntime.ready) {
      return global.StudyRuntime.ready().then(function (rt) {
        if (!rt.sample) throw new Error("이 화면에서는 Claude 에게 물어볼 수 없습니다. Claude 계정으로 로그인한 상태에서 열어 주세요.");
        return rt.sample(prompt, { modelTier: tier || "default" });
      });
    }
    if (global.StudyIngest && global.StudyIngest.ask) {
      return global.StudyIngest.ask(prompt, { maxTokens: 8192 }).then(function (text) { return { text: text }; });
    }
    return Promise.reject(new Error("Claude 에게 물어볼 방법이 없습니다 — ‘새 자료로 만들기’ 에서 API 키를 한 번 넣어 주세요."));
  }

  // ── 자료를 글로 펴기 (시험지·PPT 공용) ───────────────────
  function blockText(b) {
    if (!b) return "";
    switch (b.type) {
      case "prose": case "callout": return plain(b.text);
      case "list": return (b.items || []).map(function (i) { return "- " + plain(i); }).join("\n");
      case "termGrid": return (b.items || []).map(function (t) { return plain(t.name) + ": " + plain(t.def); }).join("\n");
      case "equation": return "[식] " + (b.num || "") + " " + String(b.expr || "") + " — " + plain(b.meaning);
      case "table": return "[표] " + (b.columns || []).map(plain).join(" | ") + "\n" +
        (b.rows || []).map(function (r) { return (r || []).map(plain).join(" | "); }).join("\n");
      case "figureCard": return (b.items || []).map(function (f) { return "[그림] " + plain(f.tag) + " — " + plain(f.caption) + " " + plain(f.takeaway); }).join("\n");
      case "qaList": return (b.items || []).map(function (q) { return "Q. " + plain(q.q) + "\nA. " + plain(q.a); }).join("\n");
      case "diagram": return b.caption ? "[도식] " + plain(b.caption) : "";
      case "problemSet": return (b.items || []).map(function (p) { return "[문제] " + plain(p.question) + (p.answer ? " → " + plain(p.answer) : ""); }).join("\n");
      default: return b.text ? plain(b.text) : "";
    }
  }
  function modulesText(content) {
    return (content.modules || []).map(function (m) {
      return "## [" + m.id + "] " + plain(m.title) + "\n" + (m.blocks || []).map(blockText).filter(Boolean).join("\n");
    }).join("\n\n");
  }
  function cardsText(content) {
    return (content.cards || []).map(function (c) { return "Q. " + plain(c.q) + " / A. " + plain(c.a); }).join("\n");
  }
  function sourceText(content) {
    return ((content.source || {}).sections || []).map(function (s) {
      return "## " + plain(s.title) + "\n" + (s.paragraphs || []).map(function (p) { return plain(p.original); }).join("\n\n");
    }).join("\n\n");
  }

  // ── 모의시험 ─────────────────────────────────────────────
  function examPrompt(content, adapter, n, minutes) {
    var m = content.meta || {};
    var material = modulesText(content);
    var cards = cardsText(content);
    var room = MATERIAL_BUDGET - material.length;
    if (room < 0) { material = material.slice(0, MATERIAL_BUDGET) + " …(이하 생략)"; cards = ""; }
    else if (cards.length > room) cards = cards.slice(0, room) + " …(이하 생략)";
    var mods = (content.modules || []).map(function (x) { return { id: x.id, title: plain(x.title) }; });
    return [
      "당신은 대학 전공 과목의 시험 출제자입니다. 아래 학습 자료만을 근거로 모의시험 한 벌을 만듭니다.",
      "자료: " + plain(m.title) + (m.subtitle ? " — " + plain(m.subtitle) : ""),
      "과목 성격: " + ((adapter && adapter.label) || "일반"),
      "",
      "【학습 모듈】", material,
      cards ? "\n【플래시카드】\n" + cards : "",
      "",
      "【출제 조건】",
      "- 수준: 대학(학부 전공) 중간·기말고사. 단순 암기보다 이해·적용·비교·해석을 묻습니다. 정의를 그대로 되묻는 문항은 전체의 20% 이하로.",
      "- 문항 수: " + n + "문항. 제한 시간 " + minutes + "분에 맞춰 분량을 잡습니다.",
      "- 유형 비율: 객관식(mc) 약 40%, 단답(short) 약 20%, 계산·적용(calc) 약 20%, 서술(essay) 약 20%. 자료에 수치·식이 없으면 calc 대신 short·essay 로 채웁니다.",
      "- 객관식은 보기 4~5개, 정답 1개. 오답 보기는 자료에서 헷갈리기 쉬운 짝·흔한 오해로 만듭니다. '모두 맞다/틀리다' 보기는 쓰지 않습니다.",
      "- 자료에 없는 사실·수치를 지어내지 않습니다. 계산 문항의 숫자는 자료의 값을 쓰거나 자료의 식에 넣어 풀 수 있는 값으로 정합니다.",
      "- 배점(points): mc 2, short 3, calc 5, essay 6 을 기본으로 합니다.",
      "- conceptId 는 그 문항을 다시 공부할 모듈 id 입니다. 반드시 아래 목록 중 하나: " + JSON.stringify(mods),
      "- rubric 은 채점자가 부분 점수를 줄 수 있게 '핵심 요소 → 점수' 꼴로 씁니다. explanation 은 정답 해설 2~4문장.",
      "- 수식·화학식은 일반 글자로 씁니다(예: NO2, k[HO2][NO]). HTML 은 <b>, <sub>, <sup> 만 씁니다.",
      "",
      '출력: 설명 없이 JSON 하나만. {"title":"…","minutes":' + minutes + ',"questions":[{"id":"q1","type":"mc|short|calc|essay","points":2,"q":"문제","choices":["…","…","…","…"],"answer":0,"rubric":"…","explanation":"…","conceptId":"m1"}]}',
      "mc 의 answer 는 정답 보기의 번호(0부터), 나머지 유형의 answer 는 모범답안(단위 포함) 문자열입니다. mc 가 아니면 choices 를 넣지 않습니다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  function gradePrompt(exam, answers) {
    var items = exam.questions.filter(function (q) { return q.type !== "mc"; }).map(function (q) {
      return { id: q.id, type: q.type, points: q.points, question: plain(q.q), model_answer: plain(q.answer), rubric: plain(q.rubric), student_answer: String(answers[q.id] || "").slice(0, 3000) };
    });
    return [
      "당신은 대학 전공 시험의 채점자입니다. 각 문항의 모범답안과 채점 기준(rubric)에 따라 학생 답안을 채점하세요.",
      "- 부분 점수를 줍니다(0.5점 단위). 빈 답안은 0점.",
      "- 표현이 달라도 핵심이 맞으면 인정합니다. 단위가 틀리거나 빠진 계산 답은 감점합니다.",
      "- feedback 은 학생에게 직접 말하듯 2~3문장: 맞은 점, 빠진 점, 다음에 고칠 점.",
      "",
      JSON.stringify(items),
      "",
      '출력: 설명 없이 JSON 하나만. {"results":[{"id":"q2","score":2.5,"feedback":"…"}],"overall":"전체 총평 2~3문장 — 강점과 다시 볼 곳"}'
    ].join("\n");
  }

  function normalizeExam(raw, n, minutes, moduleIds) {
    var qs = ((raw && raw.questions) || []).filter(function (q) { return q && q.q; }).slice(0, Math.max(n, 5) + 5);
    var types = { mc: 2, short: 3, calc: 5, essay: 6 };
    qs = qs.map(function (q, i) {
      var type = types[q.type] ? q.type : (Array.isArray(q.choices) && q.choices.length ? "mc" : "short");
      var out = {
        id: "q" + (i + 1), type: type,
        points: Math.max(1, Math.min(20, Number(q.points) || types[type])),
        q: String(q.q), rubric: String(q.rubric || ""), explanation: String(q.explanation || ""),
        conceptId: moduleIds.indexOf(q.conceptId) >= 0 ? q.conceptId : null
      };
      if (type === "mc") {
        out.choices = (q.choices || []).map(String).slice(0, 6);
        var a = Number(q.answer);
        out.answer = (a >= 0 && a < out.choices.length) ? a : 0;
        if (out.choices.length < 2) { out.type = "short"; out.answer = String(q.answer || ""); delete out.choices; }
      } else {
        out.answer = String(q.answer == null ? "" : q.answer);
      }
      return out;
    });
    if (!qs.length) throw new Error("시험지를 만들지 못했습니다. 다시 시도해 주세요.");
    return { title: String((raw && raw.title) || "모의시험"), minutes: Number(raw && raw.minutes) || minutes, questions: qs, createdAt: new Date().toISOString() };
  }

  function Final(panel, content, adapter, progress) {
    this.panel = panel; this.content = content; this.adapter = adapter; this.progress = progress;
    this.timer = null;
    this.moduleIds = (content.modules || []).map(function (m) { return m.id; });
    this.renderHome();
  }

  Final.prototype.state = function () { return this.progress.get("mockExam", null); };
  Final.prototype.setState = function (s) { this.progress.set("mockExam", s); };

  Final.prototype.stopTimer = function () { if (this.timer) { clearInterval(this.timer); this.timer = null; } };

  Final.prototype.renderHome = function () {
    var self = this;
    this.stopTimer();
    var st = this.state();
    var hist = this.progress.get("mockHistory", []) || [];
    var figs = this.content.figures ? Object.keys(this.content.figures).length : 0;
    var isPresentation = ((this.content.output && this.content.output.mode) || (this.adapter && this.adapter.outputMode)) === "presentation";

    this.panel.innerHTML = "";
    var wrap = el("div", "fin-wrap");
    wrap.appendChild(el("div", "fin-intro",
      "<h2>마무리 — 배운 것을 실전처럼 꺼내 보기</h2>" +
      "<p>카드까지 끝냈다면 이제 확인할 차례입니다. 시험을 앞두고 있다면 <b>모의시험</b>으로, 발표를 앞두고 있다면 <b>PPT 자료</b>로 이어가세요.</p>"));

    var grid = el("div", "fin-grid");

    // 모의시험 카드
    var ex = el("section", "fin-card");
    ex.innerHTML =
      '<div class="fin-card-head"><span class="fin-ic fin-ic-exam" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8l3 3v13H5V4h3"/><path d="M9 11h6M9 15h4"/><path d="m8.5 7.5 1.3 1.3 2.4-2.6"/></svg></span>' +
        "<div><h3>모의시험 응시</h3><p>이 자료만으로 <b>대학 전공 수준</b> 시험지를 만듭니다. 객관식·단답·계산·서술이 섞이고, 끝나면 채점과 해설, 다시 볼 모듈을 알려 드립니다.</p></div></div>" +
      '<div class="fin-opts">' +
        '<label>문항 수<select id="fin-n"><option value="10">10문항</option><option value="15" selected>15문항</option><option value="20">20문항</option></select></label>' +
        '<label>제한 시간<select id="fin-min"><option value="30">30분</option><option value="50" selected>50분</option><option value="75">75분</option><option value="0">제한 없음</option></select></label>' +
      "</div>" +
      '<div class="fin-actions"></div>' +
      '<p class="fin-msg" id="fin-exam-msg" hidden></p>' +
      (hist.length ? '<div class="fin-hist"><div class="fin-hist-h">지난 응시</div>' + hist.slice(-5).reverse().map(function (h) {
        var pct = h.total ? Math.round(h.score / h.total * 100) : 0;
        return '<div class="fin-hist-row"><span>' + B.esc(String(h.at || "").slice(0, 10)) + '</span><span class="num">' + B.esc(String(h.score)) + " / " + B.esc(String(h.total)) + '</span><span class="fin-bar"><i style="width:' + pct + '%"></i></span><span class="num">' + pct + "%</span></div>";
      }).join("") + "</div>" : "");
    var actions = ex.querySelector(".fin-actions");
    if (st && st.exam && !st.result) {
      var resume = el("button", "fin-btn fin-primary", "풀던 시험 이어서 풀기");
      resume.type = "button";
      resume.addEventListener("click", function () { self.renderExam(); });
      actions.appendChild(resume);
    }
    if (st && st.result) {
      var last = el("button", "fin-btn", "지난 결과 다시 보기");
      last.type = "button";
      last.addEventListener("click", function () { self.renderResult(); });
      actions.appendChild(last);
    }
    var make = el("button", "fin-btn" + (st && st.exam && !st.result ? "" : " fin-primary"), st && st.exam ? "새 시험지 만들기" : "시험지 만들기");
    make.type = "button";
    make.addEventListener("click", function () { self.makeExam(make); });
    actions.appendChild(make);
    grid.appendChild(ex);

    // PPT 카드
    var pp = el("section", "fin-card");
    pp.innerHTML =
      '<div class="fin-card-head"><span class="fin-ic fin-ic-ppt" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/><path d="m7 12 3-3 2 2 4-4"/></svg></span>' +
        "<div><h3>PPT 자료 만들기</h3><p>정리한 내용" + (figs ? "과 <b>원문 그림·표 " + figs + "개</b>" : "") + "를 <b>PPT 스튜디오</b>로 넘겨 발표 슬라이드를 만듭니다." +
        (isPresentation ? " 발표 리허설 대본도 함께 넘어갑니다." : "") + "</p></div></div>" +
      '<ol class="fin-steps"><li><b>작업 파일 내려받기</b>를 누릅니다.</li><li><b>PPT 스튜디오 열기</b>로 새 탭을 엽니다.</li><li>PPT 스튜디오의 자료 올리기 칸(또는 <b>작업 불러오기</b>)에 내려받은 파일을 넣고 <b>구성안 만들기</b>를 누릅니다.</li></ol>' +
      '<div class="fin-actions"><button type="button" class="fin-btn fin-primary" id="fin-ppt-dl">작업 파일 내려받기</button>' +
      '<a class="fin-btn" id="fin-ppt-open" href="' + PPT_STUDIO_URL + '" target="_blank" rel="noopener">PPT 스튜디오 열기 ↗</a></div>' +
      '<p class="fin-msg" id="fin-ppt-msg" hidden></p>' +
      '<p class="fin-note">PPT 스튜디오에 접근 권한이 있는 사람만 열 수 있습니다.</p>';
    pp.querySelector("#fin-ppt-dl").addEventListener("click", function (e) { self.exportPpt(e.currentTarget); });
    grid.appendChild(pp);

    wrap.appendChild(grid);
    this.panel.appendChild(wrap);
  };

  Final.prototype.makeExam = function (btn) {
    var self = this;
    var msg = this.panel.querySelector("#fin-exam-msg");
    var n = Number(this.panel.querySelector("#fin-n").value) || 15;
    var minutes = Number(this.panel.querySelector("#fin-min").value);
    btn.disabled = true;
    msg.hidden = false; msg.className = "fin-msg"; msg.textContent = "시험지를 만드는 중입니다… (1분 안팎 걸립니다)";
    askClaude(examPrompt(self.content, self.adapter, n, minutes || 50), "complex").then(function (res) {
      var exam;
      try { exam = normalizeExam(parseLoose(res && res.text), n, minutes, self.moduleIds); }
      catch (e) { throw new Error("시험지 형식을 읽지 못했습니다. 다시 눌러 주세요."); }
      exam.limitMinutes = minutes || 0;
      self.setState({ exam: exam, answers: {}, startedAt: Date.now(), result: null });
      self.renderExam();
    }).catch(function (e) {
      btn.disabled = false;
      msg.className = "fin-msg err"; msg.textContent = errMsg(e);
    });
  };

  Final.prototype.renderExam = function () {
    var self = this, st = this.state();
    if (!st || !st.exam) return this.renderHome();
    var exam = st.exam, answers = Object.assign({}, st.answers || {});
    var total = exam.questions.reduce(function (a, q) { return a + q.points; }, 0);
    this.stopTimer();
    this.panel.innerHTML = "";

    var bar = el("div", "exam-bar");
    bar.innerHTML = '<div class="exam-title"><span class="exam-eyebrow">모의시험 · ' + exam.questions.length + "문항 · " + total + "점</span><b>" + B.esc(exam.title) + "</b></div>" +
      '<span class="exam-clock num" id="exam-clock"></span>' +
      '<button type="button" class="fin-btn" id="exam-leave">나가기</button>';
    this.panel.appendChild(bar);

    var form = el("form", "exam-form");
    form.setAttribute("novalidate", "");
    exam.questions.forEach(function (q, i) {
      var card = el("fieldset", "exam-q");
      var TYPE = { mc: "객관식", short: "단답", calc: "계산·적용", essay: "서술" };
      var head = '<legend><span class="exam-n">' + (i + 1) + '</span><span class="exam-type">' + TYPE[q.type] + " · " + q.points + "점</span></legend>" +
        '<div class="exam-qtext">' + B.applyNotation(q.q, self.adapter) + "</div>";
      card.innerHTML = head;
      if (q.type === "mc") {
        var list = el("div", "exam-choices");
        q.choices.forEach(function (c, ci) {
          var lab = el("label", "exam-choice");
          var r = document.createElement("input");
          r.type = "radio"; r.name = q.id; r.value = String(ci);
          if (String(answers[q.id]) === String(ci)) r.checked = true;
          r.addEventListener("change", function () { answers[q.id] = ci; save(); });
          var span = el("span", "", '<b class="exam-ci">' + "①②③④⑤⑥".charAt(ci) + "</b> " + B.applyNotation(c, self.adapter));
          lab.appendChild(r); lab.appendChild(span);
          list.appendChild(lab);
        });
        card.appendChild(list);
      } else {
        var id = "ans-" + q.id;
        var lab2 = el("label", "exam-ans-lab", q.type === "essay" ? "답안 (서술)" : q.type === "calc" ? "풀이와 답 (단위까지)" : "답");
        lab2.setAttribute("for", id);
        var ta = document.createElement("textarea");
        ta.id = id; ta.className = "exam-ans"; ta.rows = q.type === "essay" ? 6 : q.type === "calc" ? 5 : 2;
        ta.value = answers[q.id] || "";
        ta.addEventListener("input", function () { answers[q.id] = ta.value; saveSoon(); });
        card.appendChild(lab2); card.appendChild(ta);
      }
      form.appendChild(card);
    });
    var submitRow = el("div", "exam-submit");
    submitRow.innerHTML = '<p class="fin-msg" id="exam-msg" hidden></p><button type="submit" class="fin-btn fin-primary exam-go">제출하고 채점받기</button>';
    form.appendChild(submitRow);
    this.panel.appendChild(form);

    var saveT = null;
    function save() { st.answers = answers; self.setState(st); }
    function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 600); }

    bar.querySelector("#exam-leave").addEventListener("click", function () { save(); self.renderHome(); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      save();
      var empty = exam.questions.filter(function (q) { return answers[q.id] == null || String(answers[q.id]).trim() === ""; }).length;
      var go = form.querySelector(".exam-go");
      if (empty && !go.dataset.confirm) {
        go.dataset.confirm = "1";
        go.textContent = "빈 문항 " + empty + "개 — 그대로 제출";
        return;
      }
      self.grade(go);
    });

    // 시계: 제한 시간이 있으면 남은 시간, 없으면 지난 시간
    var clock = bar.querySelector("#exam-clock");
    var limit = (exam.limitMinutes || 0) * 60;
    function tick() {
      var used = (Date.now() - (st.startedAt || Date.now())) / 1000;
      if (limit) {
        var left = limit - used;
        clock.textContent = "남은 " + mmss(left);
        clock.classList.toggle("warn", left < 300);
        if (left <= 0) {
          self.stopTimer();
          clock.textContent = "시간 종료";
          var m = form.querySelector("#exam-msg");
          m.hidden = false; m.className = "fin-msg err"; m.textContent = "시간이 끝났습니다. 지금까지 쓴 답으로 제출하세요.";
        }
      } else {
        clock.textContent = "경과 " + mmss(used);
      }
    }
    tick();
    this.timer = setInterval(tick, 1000);
    try { this.panel.scrollIntoView({ block: "start" }); } catch (e) {}
  };

  Final.prototype.grade = function (btn) {
    var self = this, st = this.state();
    var exam = st.exam, answers = st.answers || {};
    var msg = this.panel.querySelector("#exam-msg");
    btn.disabled = true;
    msg.hidden = false; msg.className = "fin-msg"; msg.textContent = "채점하는 중입니다…";
    this.stopTimer();

    var results = {};
    exam.questions.forEach(function (q) {
      if (q.type !== "mc") return;
      var ok = String(answers[q.id]) === String(q.answer);
      results[q.id] = { score: ok ? q.points : 0, feedback: ok ? "정답입니다." : "오답입니다." };
    });
    var open = exam.questions.filter(function (q) { return q.type !== "mc"; });
    var p = open.length
      ? askClaude(gradePrompt(exam, answers), "default")
          .then(function (res) { return parseLoose(res && res.text); })
      : Promise.resolve({ results: [], overall: "" });

    p.then(function (g) {
      ((g && g.results) || []).forEach(function (r) {
        var q = exam.questions.filter(function (x) { return x.id === r.id; })[0];
        if (!q || q.type === "mc") return;
        var sc = Math.max(0, Math.min(q.points, Math.round((Number(r.score) || 0) * 2) / 2));
        results[q.id] = { score: sc, feedback: String(r.feedback || "") };
      });
      open.forEach(function (q) { if (!results[q.id]) results[q.id] = { score: 0, feedback: "채점 결과를 받지 못했습니다." }; });
      var score = 0, total = 0;
      exam.questions.forEach(function (q) { total += q.points; score += results[q.id].score; });
      st.result = { results: results, overall: String((g && g.overall) || ""), score: score, total: total, at: new Date().toISOString(),
        seconds: Math.round((Date.now() - (st.startedAt || Date.now())) / 1000) };
      self.setState(st);
      var hist = (self.progress.get("mockHistory", []) || []).slice(-(HISTORY_MAX - 1));
      hist.push({ at: st.result.at, score: score, total: total });
      self.progress.set("mockHistory", hist);
      self.renderResult();
    }).catch(function (e) {
      btn.disabled = false;
      msg.className = "fin-msg err";
      msg.textContent = errMsg(e) + " — 답안은 저장되어 있으니 다시 눌러 주세요.";
    });
  };

  Final.prototype.renderResult = function () {
    var self = this, st = this.state();
    if (!st || !st.result) return this.renderHome();
    var exam = st.exam, r = st.result, answers = st.answers || {};
    var pct = r.total ? Math.round(r.score / r.total * 100) : 0;
    this.stopTimer();
    this.panel.innerHTML = "";

    var head = el("div", "exam-result-head");
    head.innerHTML = '<div class="exam-score"><span class="num">' + r.score + "</span><small>/ " + r.total + "점</small></div>" +
      '<div class="exam-score-side"><b>' + pct + "%</b><span>" + (r.seconds ? "걸린 시간 " + mmss(r.seconds) : "") + "</span>" +
      '<span class="fin-bar wide"><i style="width:' + pct + '%"></i></span></div>';
    this.panel.appendChild(head);
    if (r.overall) this.panel.appendChild(el("div", "callout teal", "<b>총평 —</b> " + B.esc(r.overall)));

    // 다시 볼 모듈: 깎인 점수가 큰 순
    var lost = {};
    exam.questions.forEach(function (q) {
      var got = (r.results[q.id] || {}).score || 0;
      if (q.conceptId && got < q.points) lost[q.conceptId] = (lost[q.conceptId] || 0) + (q.points - got);
    });
    var weak = Object.keys(lost).sort(function (a, b) { return lost[b] - lost[a]; }).slice(0, 4);
    if (weak.length) {
      var box = el("div", "exam-weak", '<div class="fin-hist-h">다시 볼 곳</div>');
      weak.forEach(function (id) {
        var mod = (self.content.modules || []).filter(function (m) { return m.id === id; })[0];
        if (!mod) return;
        var b = el("button", "goto-link", B.esc(plain(mod.title)) + " · −" + lost[id] + "점");
        b.type = "button";
        b.addEventListener("click", function () { if (global.StudyNav) global.StudyNav.gotoModule(id); });
        box.appendChild(b);
      });
      this.panel.appendChild(box);
    }

    exam.questions.forEach(function (q, i) {
      var res = r.results[q.id] || { score: 0, feedback: "" };
      var full = res.score >= q.points, zero = res.score <= 0;
      var card = el("div", "exam-q exam-done " + (full ? "ok" : zero ? "no" : "part"));
      var mine = answers[q.id];
      var mineHtml, keyHtml;
      if (q.type === "mc") {
        mineHtml = (mine == null || mine === "") ? '<i class="exam-empty">무응답</i>' : B.applyNotation(q.choices[Number(mine)] || "", self.adapter);
        keyHtml = "①②③④⑤⑥".charAt(q.answer) + " " + B.applyNotation(q.choices[q.answer] || "", self.adapter);
      } else {
        mineHtml = (mine && String(mine).trim()) ? B.esc(String(mine)).replace(/\n/g, "<br>") : '<i class="exam-empty">무응답</i>';
        keyHtml = B.applyNotation(q.answer, self.adapter);
      }
      card.innerHTML =
        '<div class="exam-done-head"><span class="exam-n">' + (i + 1) + '</span><span class="exam-pts num">' + res.score + " / " + q.points + "</span></div>" +
        '<div class="exam-qtext">' + B.applyNotation(q.q, self.adapter) + "</div>" +
        '<div class="exam-row"><span class="exam-k">내 답</span><div>' + mineHtml + "</div></div>" +
        '<div class="exam-row"><span class="exam-k">정답</span><div>' + keyHtml + "</div></div>" +
        (res.feedback && q.type !== "mc" ? '<div class="exam-row"><span class="exam-k">채점</span><div>' + B.esc(res.feedback) + "</div></div>" : "") +
        (q.explanation ? '<div class="exam-row"><span class="exam-k">해설</span><div>' + B.applyNotation(q.explanation, self.adapter) + "</div></div>" : "");
      if (q.conceptId) {
        var go = el("button", "goto-link", "→ 이 내용 다시 보기");
        go.type = "button";
        go.addEventListener("click", function () { if (global.StudyNav) global.StudyNav.gotoModule(q.conceptId); });
        card.appendChild(go);
      }
      self.panel.appendChild(card);
    });

    var row = el("div", "fin-actions exam-end");
    var again = el("button", "fin-btn", "같은 시험 다시 풀기");
    again.type = "button";
    again.addEventListener("click", function () {
      self.setState({ exam: exam, answers: {}, startedAt: Date.now(), result: null });
      self.renderExam();
    });
    var back = el("button", "fin-btn fin-primary", "마무리 처음으로");
    back.type = "button";
    back.addEventListener("click", function () { self.renderHome(); });
    row.appendChild(again); row.appendChild(back);
    this.panel.appendChild(row);
    try { this.panel.scrollIntoView({ block: "start" }); } catch (e) {}
  };

  // ── PPT 스튜디오 작업 파일 ───────────────────────────────
  function blobToDataUrl(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = rej; r.readAsDataURL(blob); });
  }
  function figureDataUrl(f) {
    if (!f || !f.url) return Promise.resolve(null);
    if (/^data:image\//.test(f.url)) return Promise.resolve(f.url);
    return fetch(f.url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
      .then(blobToDataUrl).catch(function () { return null; });
  }

  function pptProject(content, adapter) {
    var m = content.meta || {};
    var isPres = ((content.output && content.output.mode) || (adapter && adapter.outputMode)) === "presentation";
    var paperLike = /논문|paper|journal/i.test(((adapter && adapter.label) || "") + " " + ((adapter && adapter.id) || ""));
    var kind = isPres ? (paperLike ? "저널리뷰(논문 소개)" : "스터디·강의 정리") : "스터디·강의 정리";

    var pages = [], n = 0;
    function addPage(title, text) {
      text = String(text || "").trim();
      if (!text) return;
      // 한 쪽이 너무 길면 나눈다 (PPT 스튜디오가 쪽 단위로 자료를 다룬다)
      for (var i = 0; i < text.length; i += 6000) { n++; pages.push({ n: n, text: (i ? "" : "[" + title + "]\n") + text.slice(i, i + 6000), scanned: false }); }
    }
    addPage("개요", [plain(m.title), plain(m.subtitle), plain(m.oneLiner), m.sourceRef ? "출처: " + plain(m.sourceRef) : ""].filter(Boolean).join("\n"));
    ((content.source || {}).sections || []).forEach(function (s) {
      addPage("원문 · " + plain(s.title), (s.paragraphs || []).map(function (p) { return plain(p.original); }).join("\n\n"));
    });
    addPage("학습 정리", modulesText(content));
    var segs = (content.output && content.output.segments) || [];
    if (segs.length) addPage(isPres ? "발표 대본" : "리허설 대본", segs.map(function (s) { return (s.time ? s.time + " " : "") + plain(s.title) + "\n" + plain(s.script); }).join("\n\n"));

    var figs = content.figures || {};
    var ids = Object.keys(figs);
    return Promise.all(ids.map(function (id) { return figureDataUrl(figs[id]); })).then(function (urls) {
      var out = {}, seq = 0, missing = 0;
      ids.forEach(function (id, i) {
        if (!urls[i]) { missing++; return; }
        var f = figs[id];
        seq++;
        out["f" + seq] = { dataUrl: urls[i], w: f.w || 4, h: f.h || 3, label: f.label || id, caption: f.caption || f.takeaway || "", page: f.page || null, src: f.src || "" };
      });
      var project = {
        app: "ppt-studio", version: 2,
        from: "study-guide",
        opts: { kind: kind, topic: plain(m.title), minutes: (content.output && content.output.targetMinutes) || 15 },
        request: "스터디 가이드 「" + plain(m.title) + "」에서 정리한 자료로 " + (isPres ? "발표" : "스터디 정리") + " 슬라이드를 만들어 줘. " +
          "원문에 있는 사실·숫자만 쓰고, 핵심 수식과 외울 숫자표를 빠뜨리지 말고, 그림 목록의 원문 그림·표는 알맞은 슬라이드에 넣어 줘. 마지막에 요약과 예상 질문을 넣어 줘.",
        sources: [{ name: plain(m.title) + " (스터디 가이드)", kind: "text", pages: pages }],
        outline: null, deck: null, figures: out, figSeq: seq
      };
      return { project: project, missing: missing };
    });
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  Final.prototype.exportPpt = function (btn) {
    var msg = this.panel.querySelector("#fin-ppt-msg");
    var title = plain((this.content.meta || {}).title) || "study";
    btn.disabled = true;
    msg.hidden = false; msg.className = "fin-msg"; msg.textContent = "작업 파일을 만드는 중…";
    pptProject(this.content, this.adapter).then(function (r) {
      var name = title.replace(/[\\/:*?"<>|\u0000-\u001F]/g, "").trim().slice(0, 60) || "study";
      download(name + ".ppt-studio.json", JSON.stringify(r.project));
      msg.textContent = "내려받았습니다 — 이제 ‘PPT 스튜디오 열기’를 누르고 그 파일을 넣으세요." +
        (r.missing ? " (그림 " + r.missing + "개는 가져오지 못했습니다)" : "");
    }).catch(function (e) {
      msg.className = "fin-msg err"; msg.textContent = "만들지 못했습니다: " + errMsg(e);
    }).then(function () { btn.disabled = false; });
  };

  global.StudyFinal = {
    mount: function (panel, content, adapter, progress) { return new Final(panel, content, adapter, progress); },
    PPT_STUDIO_URL: PPT_STUDIO_URL,
    _pptProject: pptProject
  };
})(window);
