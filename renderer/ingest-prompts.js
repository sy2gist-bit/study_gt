/* ingest-prompts.js — 생성 프롬프트를 두 판이 함께 쓰는 한 곳.

   왜 따로 뺐나:
   정적 사이트판(ingest.js)과 아티팩트판(ingest-sample.js)이 같은 프롬프트를
   각자 들고 있었다. 한쪽만 고치면 품질이 갈라진다. 실제로 "도식을 잘 그려라"
   같은 지침이 한쪽에만 들어가 있었다.

   무엇을 담았나:
   이 저장소의 content/perca-ceas.json 은 사람이 손으로 만든 결과물이고, 여기서
   목표로 삼는 품질 기준이다. 그 파일을 뜯어 보고 아래를 수치로 뽑았다.

     원문 30문단 → 모듈 12개 · 블록 94개 · 도식 7 · 수식 8 · 표 3 · 카드 66장
     원문 11문단 → 모듈  7개 · 블록 36개 · 도식 3 · 수식 5 · 표 3 · 카드 30장

   즉 문단 1개당 블록 약 3개, 카드 약 2장, 문단 4~5개당 도식 1개다. "분량에
   비례해서" 라고만 적어두면 모델은 늘 적게 만든다. 그래서 숫자로 지시한다.

   목차·문체·도식 규칙도 같은 파일에서 뽑았다 — 모듈 뼈대(왜 필요한가 → 원리 →
   스토리라인 → 숫자표 → 수식 → 용어집 → 그림 해설 → 강점·한계 → 예상질문 →
   심화질문 → 발표 대본), currentColor 와 aria-label 을 쓰는 SVG, "번호 — 이름"
   꼴의 수식 제목, "<b>라벨 —</b>" 으로 시작하는 콜아웃이 그것이다. */
(function (global) {
  "use strict";

  var RULES = "규칙(반드시 지킬 것): (1) 제공된 원문에 없는 사실·숫자·용어를 지어내지 않는다 — 모르면 비워두거나 생략한다. " +
    "(2) 원문을 요약해서 'original'에 넣지 않는다 — 원문 그대로 옮긴다. 쉬운 설명은 별도 필드에 쓴다. " +
    "(3) 글자가 불확실하면 [판독 불확실]로 표시하고 추측하지 않는다. " +
    "(4) 다른 설명 없이 유효한 JSON 객체 하나만 출력한다. 마크다운 코드펜스도 쓰지 않는다.";

  // ── 분량 목표 ──────────────────────────────────────────
  // 원문 문단 수에서 목표치를 뽑는다. 짧은 자료를 억지로 늘리지 않으려고
  // 하한을 낮게 두고, 긴 책 한 챕터에서 끝없이 불어나지 않도록 상한을 둔다.
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function planOf(sourceJson) {
    var paras = 0, sections = (sourceJson && sourceJson.sections) || [];
    sections.forEach(function (s) { paras += ((s.paragraphs || []).length); });
    if (!paras) paras = 6;
    return {
      paragraphs: paras,
      // 모듈 수는 분량보다 뼈대(배경·원리·숫자표·수식·용어집·그림·한계·질문…)에
      // 더 끌린다. 짧은 자료라도 들어갈 자리가 있어서, 기본 4에 분량을 얹는다.
      // 손으로 만든 것: 30문단→12개, 11문단→7개. 이 식이 둘 다 맞춘다.
      modules: clamp(Math.round(4 + paras / 4), 3, 14),
      blocks: clamp(Math.round(paras * 3), 10, 120),
      diagrams: clamp(Math.round(paras / 4.5), 2, 10),
      cards: clamp(Math.round(paras * 2), 8, 80),
      coreCards: clamp(Math.round(paras * 2 / 3), 3, 26)
    };
  }

  // ── 공통 지침 ──────────────────────────────────────────
  var DIAGRAM_RULES =
    "도식(diagram) — 이 앱에서 이해를 가장 크게 바꾸는 블록입니다. 흐름·순환·구조·인과 관계가 나오면 글로 풀지 말고 그림으로 그리세요.\n" +
    "- svg 는 viewBox=\"0 0 680 320\" 안팎(폭 680~720)으로 그리고, 글자는 font-size 11.5~17 로 씁니다. 폭에 비해 글자가 작으면 읽히지 않습니다.\n" +
    "- 색은 stroke=\"currentColor\" / fill=\"currentColor\" 를 기본으로 씁니다. 하드코딩한 색(#333 등)은 다크 모드에서 사라집니다. " +
    "강조가 필요하면 var(--blue), var(--teal), var(--orange), var(--red) 를 쓰세요.\n" +
    "- <svg> 에 role=\"img\" 와 aria-label=\"(그림 전체를 한 문장으로 설명)\" 을 반드시 넣습니다.\n" +
    "- 화살표는 <defs><marker id=\"arrow\" viewBox=\"0 0 10 10\" refX=\"8\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M0,0 L10,5 L0,10 z\" fill=\"currentColor\"/></marker></defs> 를 정의해 marker-end=\"url(#arrow)\" 로 씁니다.\n" +
    "- caption 은 \"그림 1\" 같은 이름이 아니라 **이 그림에서 알아야 할 것 한 문장**입니다. 가능하면 숫자를 넣으세요.\n" +
    "  좋은 예: \"분자 1개가 순환 고리에 들어가면 매 회전마다 생성물이 하나씩 나온다. 이 장비는 평균 30회 돌게 설계되었다.\"\n" +
    "  나쁜 예: \"반응 과정 모식도\"\n" +
    "- 원문 그림을 그대로 베끼지 말고 논리 구조를 재구성하고, 재구성했다는 사실을 caption 에 밝히세요.\n" +
    "- 그림 아래에 ①②③ 번호로 '읽는 순서' 해설을 prose 나 list 로 덧붙이면 좋습니다.";

  var EQUATION_RULES =
    "수식(equation) — 식을 베껴 적는 것이 아니라 '무엇으로부터 무엇을 구하는가'를 외우게 만드는 블록입니다.\n" +
    "- num 은 번호만 쓰지 말고 \"Eq.(2) — 사슬길이 CL 산출\" 처럼 번호와 이름을 함께 씁니다.\n" +
    "- expr 은 여러 줄이어도 되고, 줄 끝에 \"← 순환 고리\" 같은 짧은 주석을 달아도 됩니다.\n" +
    "- meaning 은 비우면 안 됩니다. 기호가 무엇인지, 단위가 무엇인지, 부호가 뭘 뜻하는지를 한두 문장으로 풀어 쓰세요.\n" +
    "- 유도 과정을 길게 쓸 필요는 없습니다. 대응 관계와 쓰임새가 먼저입니다.";

  var TABLE_RULES =
    "표(table) — 두 가지 용도로 씁니다.\n" +
    "- **외울 숫자표**: columns 를 [\"구분\",\"항목\",\"값\"] 으로 잡고 자료 전체의 숫자를 한 표에 모읍니다. " +
    "값에는 단위를 붙이고, 숫자와 단위 사이에는 &nbsp; 를 넣습니다(줄바꿈으로 갈라지지 않게). 꼭 외울 행은 highlightRows 로 지정합니다.\n" +
    "- **용어·기호집**: 기호 / 한글 이름 / 의미 3열. 또는 termGrid 블록을 씁니다.\n" +
    "- 원문의 표를 통째로 옮기지 말고, 거기서 읽어야 할 결론을 문장으로 함께 적으세요.";

  var VOICE_RULES =
    "문체와 깊이:\n" +
    "- 존댓말 안내체로 씁니다. 읽는 사람은 이 분야를 처음 보는 사람입니다.\n" +
    "- callout 은 <b>라벨 —</b> 으로 시작하세요. 예: \"<b>핵심 로직 —</b>\", \"<b>왜 더 늘리지 않았나? —</b>\", \"<b>한 줄 요약 —</b>\".\n" +
    "- 설계·선택이 나오면 반드시 **왜 다른 길로 가지 않았는지(트레이드오프)** 를 적으세요. 이해의 깊이는 여기서 갈립니다.\n" +
    "- 어려운 개념에는 비유를 하나씩 답니다. 예: \"NO 는 라디칼을 먹고 NO2 를 뱉는 산화제\".\n" +
    "- 자료가 밝히지 않은 것은 지어내지 말고 \"원문은 이유를 밝히지 않습니다\", \"~로 보입니다\" 처럼 적습니다.\n" +
    "- 숫자는 단위까지, 숫자와 단위 사이는 &nbsp; 로 붙입니다.";

  function moduleSkeleton(mode) {
    return "모듈 뼈대 — 아래 순서로 짜세요. 자료에 해당하는 내용이 없는 항목은 건너뜁니다(억지로 채우지 마세요).\n" +
      " 1) 왜 이걸 배우는가 — 이 분야를 처음 보는 사람을 위한 0단계 배경.\n" +
      " 2) 핵심 원리 — 자료의 심장. 도식 1개를 반드시 넣습니다.\n" +
      " 3) 전체 흐름 — 자료를 3~4막으로 쪼갠 스토리라인. 통째로 외우기 위한 것입니다.\n" +
      " 4) 외울 숫자표 — 자료의 수치를 한 표에 모읍니다.\n" +
      " 5) 핵심 수식·반응식 — equation 블록으로 하나씩.\n" +
      " 6) 용어·기호집 — termGrid 또는 3열 표.\n" +
      " 7) 자료에 실린 그림 해설 — figureCard 로, 그림마다 takeaway 한 줄.\n" +
      " 8) 강점과 한계 — 30초 안에 말할 수 있게.\n" +
      " 9) 예상 질문 — qaList. 자료를 읽고 당연히 떠오를 질문들.\n" +
      "10) 심화 질문 — qaList. 이 분야 전공자가 던질 법한 날카로운 질문(가정·표본·한계를 파고드는 것).\n" +
      (mode === "presentation"
        ? "11) 발표 흐름의 뼈대 — 어떤 순서로 말할지. 숫자는 4)의 표에서 그대로 인용합니다.\n"
        : "11) 시험에 나올 함정 — 헷갈리기 쉬운 짝, 자주 틀리는 지점.\n");
  }

  // ── 단계별 프롬프트 ────────────────────────────────────
  var SYS = {
    source: "당신은 학습 자료 원문을 구조화하는 도구입니다. 절대 요약하거나 내용을 지어내지 않습니다.",
    adapter: "당신은 학습 자료의 과목을 판별해 알맞은 UI 설정을 고르거나 새로 만드는 도구입니다.",
    modules: "당신은 원문을 바탕으로 학습 모듈을 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
    cards: "당신은 능동회상(active recall)용 플래시카드를 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
    final: "당신은 학습 가이드(0단계)와 리허설 대본을 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
    problems: "당신은 학습 자료에 실린 연습문제를 찾아 풀이를 쓰는 도구입니다. " +
      "원문에 없는 문제를 지어내지 않고, 계산을 건너뛰지 않습니다."
  };

  function modulesPrompt(sourceJsonText, catIds, plan, mode) {
    return "원문(JSON): " + sourceJsonText + "\n\n" +
      "이 원문을 바탕으로 학습 모듈을 설계하세요.\n\n" +
      "분량 목표 — 원문이 " + plan.paragraphs + "문단이므로 **모듈 " + plan.modules + "개 안팎, 블록 총 " +
      plan.blocks + "개 안팎, 그중 도식(diagram) " + plan.diagrams + "개 이상**을 만드세요. " +
      "이 목표는 사람이 손으로 만든 가이드의 실제 밀도에서 나온 것입니다. 모자라게 만드는 것이 가장 흔한 실패입니다. " +
      "다만 원문에 없는 내용으로 채우지는 마세요 — 같은 내용을 더 잘 보여주는 쪽으로 채웁니다.\n\n" +
      moduleSkeleton(mode) + "\n" +
      "사용 가능한 module category: " + JSON.stringify(catIds) + "\n" +
      "블록 타입은 이 9개만 사용: prose({text}), list({ordered,items}), callout({tone:blue|teal|null,text}), termGrid({items:[{name,def}]}), " +
      "equation({num,expr,meaning — meaning 필수}), table({columns,rows,highlightRows}), figureCard({items:[{tag,caption,imageUri:null,takeaway}]}), " +
      "qaList({items:[{q,a}]}), diagram({svg,caption}).\n" +
      "prose 와 list 만으로 채운 모듈은 실패작입니다. 모듈마다 보여주는 블록(diagram·table·equation·termGrid·figureCard)을 최소 하나 넣으세요.\n\n" +
      DIAGRAM_RULES + "\n\n" + EQUATION_RULES + "\n\n" + TABLE_RULES + "\n\n" + VOICE_RULES + "\n\n" +
      '출력 스키마: {"modules":[{"id":"m1","category":"<위 카테고리 중 하나>","title":"...","blocks":[...]}]}\n' +
      "title 은 \"서론\" 같은 목차 제목이 아니라 \"PERCA 증폭 원리 — 이 논문의 심장\" 처럼 무엇을 얻어 가는지 적으세요.\n" + RULES;
  }

  function cardsPrompt(sourceJsonText, modulesJsonText, catIds, plan) {
    return "원문: " + sourceJsonText + "\n\n모듈: " + modulesJsonText + "\n\n" +
      "이를 바탕으로 플래시카드를 만드세요.\n\n" +
      "분량 목표 — 원문이 " + plan.paragraphs + "문단이므로 **" + plan.cards + "장 안팎**을 만드세요. " +
      "그중 priority=\"core\" 는 " + plan.coreCards + "장 이하로 두세요(전부 core 로 두면 우선순위가 사라집니다).\n\n" +
      "좋은 카드의 모습:\n" +
      "- q 는 질문 문장입니다. \"~는 정확히 무엇의 합인가?\", \"왜 A 가 아니라 B 로 설계했나?\", \"~는 얼마인가?\"\n" +
      "- a 는 숫자와 단위까지 포함한 완결된 답입니다. 키워드만 던지지 마세요. 두세 문장까지 괜찮습니다.\n" +
      "- 개념 카드만 만들지 말고 **숫자 카드, 왜-그렇게-했나 카드, 함정 카드, 용어 카드**를 섞으세요.\n" +
      "- conceptId 는 그 내용을 다시 읽을 모듈의 id 입니다. **반드시 채우세요** — 비면 \"원문 보기\" 가 동작하지 않습니다.\n\n" +
      "사용 가능한 card category: " + JSON.stringify(catIds) + "\n" +
      '출력 스키마: {"cards":[{"id":"c1","category":"<카테고리>","priority":"core|normal","q":"...","a":"...","conceptId":"<관련 module id>","sourceSpan":{"page":<원문의 sourceSpan.page 또는 null>,"line":null}}]}\n' + RULES;
  }

  function finalPrompt(sourceJsonText, modulesJsonText, cardsJsonText, mode) {
    return "원문: " + sourceJsonText + "\n\n모듈: " + modulesJsonText + "\n\n카드: " + cardsJsonText + "\n\n" +
      'output.mode = "' + (mode || "exam") + '" 로 고정합니다.\n' +
      '출력 스키마: {"meta":{"eyebrow":"...","title":"...","subtitle":"...","sourceRef":"자료 출처(파일명 등)","oneLiner":"이 내용을 한 문장으로 — <b>강조</b> 가능","pills":["...","...","...","..."],"estimatedMinutes":<정수>},' +
      '"guide":{"headline":"...","intro":"...","steps":[{"n":1,"title":"...","minutes":<정수>,"body":"...","links":[{"tab":"study","anchor":"<module id>","label":"..."}]}],"closingCallout":"..."},' +
      '"output":{"title":"...","targetMinutes":<정수>,"segments":[{"time":"0:00","title":"...","script":"...","keywords":["...","..."]}]}}\n\n' +
      "guide.steps 는 6개로, **그림·개요 먼저 보기 → 한 문장으로 압축 읽기 → 가리고 맞히기 → 카드 암기 → 남에게 설명해보기(티치백) → 예상질문 점검** 순서를 따르세요. " +
      "각 step 의 links 에는 그 단계에서 열어야 할 모듈 id 를 적습니다(anchor 는 실제로 존재하는 module id 여야 합니다).\n" +
      "output.segments 는 6~8개로 나누고, script 는 읽으면 그대로 말이 되는 **입말**로 씁니다. keywords 는 그 구간에서 반드시 입에 올려야 할 단어·숫자입니다.\n" +
      "meta.title 과 meta.eyebrow 에는 HTML 태그도 &amp; 같은 엔티티도 쓰지 마세요 — 글자 그대로 보입니다.\n" + RULES;
  }

  // ── 만들고 난 뒤의 자가 점검 ───────────────────────────
  // 모델을 한 번 더 부르지 않는다(그만큼 끊길 확률이 올라간다). 대신 결과를
  // 세어 보고 얇은 곳을 사용자에게 말해 준다 — 다시 만들지는 본인이 정한다.
  function review(content, plan) {
    var notes = [];
    var modules = (content && content.modules) || [];
    var cards = (content && content.cards) || [];
    var blocks = [];
    modules.forEach(function (m) { (m.blocks || []).forEach(function (b) { blocks.push(b); }); });
    var countOf = function (t) { return blocks.filter(function (b) { return b.type === t; }).length; };

    var diagrams = countOf("diagram");
    if (diagrams === 0) notes.push("도식이 하나도 없습니다 — 흐름·구조가 있는 자료라면 다시 만들어 보세요.");
    else if (plan && diagrams < plan.diagrams) notes.push("도식 " + diagrams + "개 (권장 " + plan.diagrams + "개).");

    if (plan && blocks.length < plan.blocks * 0.6) {
      notes.push("학습자료가 얇습니다 — 블록 " + blocks.length + "개 (권장 " + plan.blocks + "개).");
    }
    var showy = diagrams + countOf("table") + countOf("equation") + countOf("termGrid") + countOf("figureCard");
    if (modules.length && showy < modules.length) {
      notes.push("글만 있는 모듈이 있습니다 — 표·도식·수식이 모듈 수보다 적습니다.");
    }
    var noMeaning = blocks.filter(function (b) { return b.type === "equation" && !b.meaning; }).length;
    if (noMeaning) notes.push("뜻풀이가 빠진 수식 " + noMeaning + "개.");

    var noConcept = cards.filter(function (c) { return !c.conceptId; }).length;
    if (noConcept) notes.push("‘원문 보기’가 안 뜨는 카드 " + noConcept + "장 (conceptId 비어 있음).");
    if (plan && cards.length < plan.cards * 0.6) {
      notes.push("카드 " + cards.length + "장 (권장 " + plan.cards + "장).");
    }
    var core = cards.filter(function (c) { return c.priority === "core"; }).length;
    if (cards.length && core === cards.length) notes.push("카드가 전부 core 라 우선순위가 없습니다.");

    // guide.links 가 실제로 있는 곳을 가리키는지 — 깨진 링크는 눌러도 아무 일이 없다.
    // anchor 가 가리키는 대상은 탭마다 다르다: study 탭이면 모듈 id,
    // read 탭이면 원문 섹션 id 다. 한 쪽 목록으로만 보면 멀쩡한 링크를 잡는다.
    var moduleIds = {}, sectionIds = {};
    modules.forEach(function (m) { moduleIds[m.id] = true; });
    ((((content || {}).source) || {}).sections || []).forEach(function (s) { sectionIds[s.id] = true; });
    var dead = 0;
    (((content || {}).guide || {}).steps || []).forEach(function (s) {
      (s.links || []).forEach(function (l) {
        if (!l.anchor) return;
        var known = (l.tab === "read") ? sectionIds : (l.tab === "study" ? moduleIds : null);
        if (known && !known[l.anchor]) dead++;
      });
    });
    if (dead) notes.push("학습법에서 없는 곳을 가리키는 링크 " + dead + "개.");

    /* 연습문제 — 화면에서 hint → steps → answer 가 라운드마다 하나씩 열린다.
       hint 안에 이미 답이 적혀 있으면 1라운드에서 전부 끝나 버려서 게이트가
       아무 일도 하지 않는다. 모델이 자주 저지르는 실수라 여기서 세어 둔다. */
    var probItems = [];
    blocks.forEach(function (b) {
      if (b.type === "problemSet") (b.items || []).forEach(function (it) { probItems.push(it); });
    });
    if (probItems.length) {
      var leaked = probItems.filter(function (it) {
        var a = String(it.answer == null ? "" : it.answer).trim();
        if (a.length < 2) return false;
        return String(it.hint == null ? "" : it.hint).indexOf(a) >= 0;
      }).length;
      if (leaked) notes.push("힌트에 답이 그대로 들어 있는 연습문제 " + leaked + "개 — 1라운드에서 다 보입니다.");
      var noSteps = probItems.filter(function (it) { return !(it.steps && it.steps.length); }).length;
      if (noSteps) notes.push("풀이 과정이 비어 있는 연습문제 " + noSteps + "개 — 2라운드에서 열 것이 없습니다.");
    }

    return notes;
  }

  /* 연습문제 — 화면에서 정답은 세 라운드를 거친 뒤에 열린다(blocks.js).
     그래서 hint / steps / answer 는 "펼치면 나오는 세 칸" 이 아니라 **서로 다른
     라운드에 쓰이는 서로 다른 물건**이다. 셋의 역할이 겹치면 게이트가 무의미해진다:
       hint   — 1라운드를 끝낸 사람에게 준다. 방향만 가리키고 답은 들어 있지 않아야 한다.
       steps  — 2라운드를 끝낸 사람에게 준다. 식과 숫자를 전부 드러내되 최종 답은 빼 둔다.
       answer — 3라운드를 끝낸 사람에게만. 단위까지 포함한 최종 값.
     이 분리를 프롬프트에 명시하지 않으면 모델이 hint 에 답부터 적어 버린다. */
  function problemsPrompt(sourceJsonText) {
    return "원문(JSON): " + sourceJsonText + "\n\n" +
      "이 원문에 **연습문제·예제·Problems·Exercises** 가 들어 있으면 찾아서 풀이를 쓰세요.\n" +
      "그런 문제가 없으면 빈 배열을 돌려주세요 — 없는 문제를 만들어내지 마세요.\n\n" +
      '출력 스키마: {"problems":[{"n":"문제 번호(원문 표기 그대로, 없으면 null)",' +
      '"question":"문제 본문(원문 그대로)","given":"주어진 값·조건(없으면 null)",' +
      '"hint":"방향만 가리키는 한 문장","steps":["① 쓰는 식과 대입하는 숫자","② ..."],' +
      '"answer":"단위까지 포함한 최종 답","source":"textbook 또는 derived"}]}\n\n' +
      "이 세 칸은 학습자에게 **다른 시점에** 보입니다. 역할을 섞지 마세요.\n" +
      "- hint 는 아직 아무것도 못 푼 사람이 봅니다. 어떤 개념·어떤 식으로 접근하는지만 " +
      "가리키고, **숫자나 답은 넣지 마세요.** 힌트에 답이 들어 있으면 문제가 통째로 무의미해집니다.\n" +
      "- steps 는 힌트를 보고 한 번 더 푼 사람이 봅니다. 쓰는 식과 대입하는 숫자를 **전부** " +
      "적되, 마지막 값은 answer 에 남겨 두세요. 암산으로 건너뛰면 대조할 수가 없습니다.\n" +
      "- answer 는 맨 마지막에 열립니다. 단위까지 포함한 최종 값 한 줄.\n\n" +
      "그 밖에:\n" +
      "- 단위를 매 단계 붙이세요.\n" +
      "- source 는 원문에 답이 실려 있으면 \"textbook\", 직접 푼 것이면 \"derived\" 로 적으세요.\n" +
      "- 문제에 주어지지 않은 값이 필요하면 지어내지 말고, hint 에 무엇이 더 필요한지 적고 " +
      "steps 는 거기까지만 쓰세요.\n" +
      "- 자신 없는 부분은 steps 안에 자신 없다고 적으세요. 틀린 답을 확신에 차서 쓰는 것이 " +
      "가장 나쁩니다.\n" + RULES;
  }

  // 연습문제 모듈을 modules 뒤에 덧붙인다. category 는 어댑터에 실제로 있는 것 중에서 고른다.
  function problemModule(problems, adapter) {
    if (!problems || !problems.length) return null;
    var ids = ((adapter && adapter.moduleCategories) || []).map(function (c) { return c.id; });
    var cat = ["qa", "prob", "exercise", "trap", "concept"].filter(function (c) {
      return ids.indexOf(c) >= 0;
    })[0] || ids[0];
    if (!cat) return null;
    return {
      id: "mprob",
      category: cat,
      title: "연습문제 풀이",
      blocks: [
        { type: "callout", tone: "blue",
          text: "문제마다 <b>세 라운드</b>를 거칩니다 — 혼자 생각 → 힌트 보고 다시 → 풀이 보고 내 답. " +
            "각 라운드에 적은 것을 제출해야 다음이 열리고, 정답은 세 번째를 끝낸 뒤에 나옵니다. " +
            "<b>“검산 필요”</b> 표시가 붙은 문제는 원문에 답이 없어 직접 푼 것이라 반드시 확인하세요." }
      ].concat([{ type: "problemSet", items: problems }])
    };
  }

  global.StudyPrompts = {
    RULES: RULES,
    review: review,
    SYS: SYS,
    planOf: planOf,
    modulesPrompt: modulesPrompt,
    cardsPrompt: cardsPrompt,
    finalPrompt: finalPrompt,
    problemsPrompt: problemsPrompt,
    problemModule: problemModule,
    DIAGRAM_RULES: DIAGRAM_RULES,
    EQUATION_RULES: EQUATION_RULES,
    TABLE_RULES: TABLE_RULES,
    VOICE_RULES: VOICE_RULES
  };
})(window);
