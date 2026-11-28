/* ingest-sample.js — 자료를 학습 콘텐츠로 바꾸는 파이프라인의 아티팩트판.
   renderer/ingest.js 와 단계 구성과 규칙은 같고, Anthropic API 대신
   sample 기능으로 "보는 사람의 Claude" 에게 묻는다 — API 키가 필요 없다.

   파일 추출(pdf.js/이미지/텍스트)은 ingest.js 와 같은 방식이다. 스캔본 페이지는
   dataURL 이 아니라 Blob 으로 만들어 sample 의 images 로 함께 보낸다. */
(function (global) {
  "use strict";

  // ── 1. 파일 → 원문 조각 ────────────────────────────────
  function readAsText(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
      r.readAsText(file);
    });
  }

  function waitForPdfjs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    return new Promise(function (resolve) {
      global.addEventListener("study:pdfjs-ready", function h() {
        global.removeEventListener("study:pdfjs-ready", h);
        resolve(global.pdfjsLib);
      });
      var n = 0;
      var iv = setInterval(function () {
        if (global.pdfjsLib) { clearInterval(iv); resolve(global.pdfjsLib); }
        else if (++n > 100) { clearInterval(iv); resolve(null); }
      }, 100);
    });
  }

  // pages: Set<number> 또는 null(전체). 책 한 권을 통째로 넣었을 때
  // 필요한 쪽만 뽑기 위한 것 — pdf-range.js 가 만들어 넘겨준다.
  function extractPdf(file, label, pages) {
    return waitForPdfjs().then(function (pdfjsLib) {
      if (!pdfjsLib) throw new Error("PDF 처리기를 불러오지 못했습니다. 새로고침 후 다시 시도해보세요.");
      return file.arrayBuffer().then(function (buf) {
        return pdfjsLib.getDocument({
          data: buf,
          cMapUrl: global.__pdfjsCmapUrl, cMapPacked: true,
          standardFontDataUrl: global.__pdfjsFontUrl
        }).promise;
      }).then(function (pdf) {
        var jobs = [];
        var _page = function (i) {
          if (pages && !pages.has(i)) return;
          jobs.push(pdf.getPage(i).then(function (page) {
            return page.getTextContent().then(function (tc) {
              var text = tc.items.map(function (it) { return it.str; }).join(" ").replace(/\s+/g, " ").trim();
              if (text.length >= 25) return { type: "text", label: label + " p." + i, text: text };
              // 텍스트가 거의 없으면 스캔본으로 보고 이미지로 렌더링한다.
              // 이 경로는 requestAnimationFrame 에 의존해서, 탭이 백그라운드면 멈춘다.
              var vp = page.getViewport({ scale: 1.6 });
              var cv = document.createElement("canvas");
              cv.width = vp.width; cv.height = vp.height;
              return page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise.then(function () {
                return new Promise(function (res) {
                  cv.toBlob(function (b) { res({ type: "image", label: label + " p." + i, blob: b }); }, "image/png");
                });
              });
            });
          }));
        };
        for (var i = 1; i <= pdf.numPages; i++) _page(i);
        return Promise.all(jobs);
      });
    });
  }

  function extractFile(file, pages) {
    var name = file.name || "파일";
    var ext = (name.split(".").pop() || "").toLowerCase();
    if (["txt", "md", "markdown"].indexOf(ext) >= 0) {
      return readAsText(file).then(function (t) { return [{ type: "text", label: name, text: t }]; });
    }
    if (ext === "pdf") return extractPdf(file, name, pages);
    if (["jpg", "jpeg", "png", "webp", "gif"].indexOf(ext) >= 0) {
      return Promise.resolve([{ type: "image", label: name, blob: file }]);
    }
    return Promise.reject(new Error(name + ": 지원하지 않는 형식입니다 (pdf/jpg/png/txt/md 만 가능)"));
  }

  // selection: { "<파일명>": Set<number> } — 없으면 그 파일은 전체를 쓴다
  function extractAll(files, selection) {
    selection = selection || {};
    return Promise.all(Array.prototype.map.call(files, function (f) {
      return extractFile(f, selection[f.name] || null);
    })).then(function (g) {
      return g.reduce(function (a, x) { return a.concat(x); }, []);
    });
  }

  // ── 2. sample 호출 ─────────────────────────────────────
  var RULES = "규칙(반드시 지킬 것): (1) 제공된 원문에 없는 사실·숫자·용어를 지어내지 않는다 — 모르면 비워두거나 생략한다. " +
    "(2) 원문을 요약해서 'original'에 넣지 않는다 — 원문 그대로 옮긴다. 쉬운 설명은 별도 필드에 쓴다. " +
    "(3) 글자가 불확실하면 [판독 불확실]로 표시하고 추측하지 않는다. " +
    "(4) 다른 설명 없이 유효한 JSON 객체 하나만 출력한다. 마크다운 코드펜스도 쓰지 않는다.";

  function fragmentsToText(fragments) {
    return fragments.map(function (f) {
      if (f.type === "text") return "── [" + f.label + "] ──\n" + f.text;
      return "── [" + f.label + "] ── (이 페이지는 스캔본이라 이미지로 함께 보냅니다)";
    }).join("\n\n");
  }

  function ask(sample, opts) {
    // opts: { system, prompt, images, signal, tier }
    var input = opts.system ? (opts.system + "\n\n" + opts.prompt) : opts.prompt;
    var o = { modelTier: opts.tier || "complex", signal: opts.signal };
    if (opts.images && opts.images.length) o.images = opts.images;
    return sample.json(input, o).catch(function (e) {
      var code = e && e.code;
      if (code === "not_granted") throw new Error("Claude 사용 권한이 거부되어 생성할 수 없습니다. 페이지의 권한 설정에서 허용한 뒤 다시 시도해주세요.");
      if (code === "rate_limited") throw new Error("요청이 몰려 잠시 제한됐습니다. 조금 뒤에 다시 시도해주세요.");
      throw new Error((e && e.message) || "생성 중 오류가 났습니다.");
    });
  }

  // ── 3. 5단계 파이프라인 ────────────────────────────────
  function generate(opts) {
    var progress = opts.onProgress || function () {};
    var sample = opts.sample;
    if (!sample) return Promise.reject(new Error("이 화면에서는 Claude에 물어볼 수 없습니다. Claude 계정으로 로그인한 상태인지 확인해주세요."));

    var adapterResolved, sourceJson, modulesJson, cardsJson, images = [];

    progress("자료에서 원문 추출 중…");
    return extractAll(opts.files, opts.pageSelection).then(function (fragments) {
      if (!fragments.length) throw new Error("추출된 내용이 없습니다.");
      images = fragments.filter(function (f) { return f.type === "image" && f.blob; }).map(function (f) { return f.blob; });
      var body = fragmentsToText(fragments);

      progress("원문 구조화 중… (1/5)");
      return ask(sample, {
        system: "당신은 학습 자료 원문을 구조화하는 도구입니다. 절대 요약하거나 내용을 지어내지 않습니다.",
        prompt: body + "\n\n위 원문을 의미 단위로 섹션과 문단으로 나눠 다음 JSON 스키마로 출력하세요:\n" +
          '{"sections":[{"id":"s1","navLabel":"짧은 제목","title":"섹션 제목","paragraphs":[' +
          '{"id":"s1-p1","tag":"문단 표시(예: 본문 ①)","original":"원문 그대로","assist":"쉬운 말 풀이(중학생도 이해할 수준)","guide":"이 문단이 왜 중요한지 1~2문장","sourceSpan":{"page":<라벨의 페이지 번호 또는 null>,"line":null}}' +
          "]}]}\n" + RULES,
        images: images, signal: opts.signal
      });
    }).then(function (src) {
      sourceJson = src;
      progress("과목 어댑터 결정 중… (2/5)");
      var titles = (src.sections || []).map(function (s) { return s.title; }).join(", ");
      var existing = (opts.existingAdapters || []).map(function (a) {
        return { id: a.id, label: a.label, cardCategories: (a.cardCategories || []).map(function (c) { return c.id + ":" + c.label; }) };
      });
      return ask(sample, {
        system: "당신은 학습 자료의 과목을 판별해 알맞은 UI 설정을 고르거나 새로 만드는 도구입니다.",
        tier: "default",
        prompt: "학습 자료의 섹션 제목: " + titles + "\n\n기존 어댑터 목록: " + JSON.stringify(existing) + "\n\n" +
          "이 중 과목 성격이 잘 맞는 게 있으면 그 id를 고르세요. 잘 맞는 게 없으면 새 어댑터를 만드세요.\n" +
          '출력 스키마 (둘 중 하나):\n{"choice":"existing","id":"<기존 id>"}\n또는\n' +
          '{"choice":"new","adapter":{"id":"<영문 소문자-하이픈 id>","label":"<과목명>","tabLabels":{"guide":"공부법","read":"자료 읽기","study":"학습자료","cards":"카드 암기","output":"시험 리허설"},' +
          '"stageTags":["0단계","1단계","2단계","3단계","4단계"],"assistLabelDefault":"쉬운 말 풀이",' +
          '"cardCategories":[{"id":"concept","label":"개념","color":"blue"},{"id":"term","label":"용어","color":"blue"},{"id":"number","label":"수치","color":"orange"},{"id":"trap","label":"함정","color":"red"}],' +
          '"moduleCategories":[{"id":"concept","color":"blue"},{"id":"trap","color":"red"}],"notation":[],"outputMode":"' + (opts.mode || "exam") + '","readingLevel":"middle"}}\n' +
          "color 값은 blue/orange/teal/red/gray 중에서만 고르세요. 다른 설명 없이 JSON만 출력하세요.",
        signal: opts.signal
      });
    }).then(function (choice) {
      if (choice && choice.choice === "existing") {
        adapterResolved = (opts.existingAdapters || []).filter(function (a) { return a.id === choice.id; })[0];
        if (!adapterResolved) throw new Error("모델이 존재하지 않는 어댑터 id를 골랐습니다: " + choice.id);
        adapterResolved._isNew = false;
      } else {
        adapterResolved = choice && choice.adapter;
        if (!adapterResolved || typeof adapterResolved !== "object") {
          throw new Error('모델이 과목 어댑터를 형식에 맞게 돌려주지 않았습니다 (choice="' + (choice && choice.choice) + '"). 다시 시도해보세요.');
        }
        if (!adapterResolved.id || typeof adapterResolved.id !== "string") {
          throw new Error("모델이 만든 과목 어댑터에 id가 없습니다. 다시 시도해보세요.");
        }
        // 프롬프트로 "영문 소문자-하이픈 id" 를 부탁하지만 강제되지는 않는다.
        // 한글이 섞여 오면 db 경로로 못 쓰므로 여기서 좁힌다 — 화면에 보이는 것은
        // adapter.label 이라 id 가 바뀌어도 사용자에게 달라지는 것은 없다.
        if (!global.StudyRuntime.isValidId(adapterResolved.id)) {
          adapterResolved.id = global.StudyRuntime.safeId(adapterResolved.label || adapterResolved.id, "subj-");
        }
        adapterResolved._isNew = true;
      }
      progress("학습 모듈 작성 중… (3/5)");
      var catIds = (adapterResolved.moduleCategories || []).map(function (c) { return c.id; });
      return ask(sample, {
        system: "당신은 원문을 바탕으로 학습 모듈을 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
        prompt: "원문(JSON): " + JSON.stringify(sourceJson) + "\n\n" +
          "이 원문을 바탕으로 학습 모듈을 설계하세요. 모듈 개수와 분량은 원문 분량에 비례해야 합니다 — 짧은 자료를 억지로 늘리지 마세요.\n" +
          "그림·도식·표로 정리하는 데 공을 들이세요. 흐름·순환·구조 관계는 diagram(인라인 SVG)으로, 3개 이상 항목의 비교나 외울 숫자 모음은 table 로, 원문의 그림은 figureCard 로 옮기세요. " +
          "SVG 는 viewBox 폭을 680~720으로 잡고 글자는 14~17 단위로 쓰며, 색은 var(--ink)/var(--blue) 같은 CSS 변수만 씁니다(하드코딩한 색은 다크 모드에서 사라집니다).\n" +
          "사용 가능한 module category: " + JSON.stringify(catIds) + "\n" +
          "블록 타입은 이 9개만 사용: prose({text}), list({ordered,items}), callout({tone:blue|teal|null,text}), termGrid({items:[{name,def}]}), " +
          "equation({num,expr,meaning — meaning 필수}), table({columns,rows,highlightRows}), figureCard({items:[{tag,caption,imageUri:null,takeaway}]}), qaList({items:[{q,a}]}), diagram({svg,caption}).\n" +
          '출력 스키마: {"modules":[{"id":"m1","category":"<위 카테고리 중 하나>","title":"...","blocks":[...]}]}\n' + RULES,
        signal: opts.signal
      });
    }).then(function (mods) {
      modulesJson = mods;
      progress("플래시카드 작성 중… (4/5)");
      var catIds = (adapterResolved.cardCategories || []).map(function (c) { return c.id; });
      return ask(sample, {
        system: "당신은 능동회상(active recall)용 플래시카드를 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
        prompt: "원문: " + JSON.stringify(sourceJson) + "\n\n모듈: " + JSON.stringify(modulesJson) + "\n\n" +
          "이를 바탕으로 플래시카드를 만드세요. 카드 개수는 원문 분량에 비례하게(짧은 자료는 5~15장 정도) — 억지로 늘리지 마세요.\n" +
          "사용 가능한 card category: " + JSON.stringify(catIds) + "\n" +
          '출력 스키마: {"cards":[{"id":"c1","category":"<카테고리>","priority":"core|normal","q":"...","a":"...","conceptId":"<이 카드를 뽑아낸 module id — 반드시 채울 것>","sourceSpan":{"page":<원문의 sourceSpan.page 참고 또는 null>,"line":null}}]}\n' +
          "conceptId 는 빠짐없이 채우세요 — 틀렸을 때 돌아갈 모듈을 가리키는 값이라 비면 '원문 보기' 버튼이 뜨지 않습니다.\n" +
          "priority 는 시험에 가장 자주 나올 핵심만 core로(전체의 2할 안팎), 나머지는 normal로 표시하세요.\n" + RULES,
        signal: opts.signal
      });
    }).then(function (cards) {
      cardsJson = cards;
      progress("학습법·리허설 정리 중… (5/5)");
      return ask(sample, {
        system: "당신은 학습 가이드(0단계)와 리허설 대본을 설계하는 도구입니다. 원문에 없는 내용은 추가하지 않습니다.",
        prompt: "원문: " + JSON.stringify(sourceJson) + "\n\n모듈: " + JSON.stringify(modulesJson) + "\n\n카드: " + JSON.stringify(cardsJson) + "\n\n" +
          'output.mode = "' + (opts.mode || "exam") + '" 로 고정합니다.\n' +
          '출력 스키마: {"meta":{"eyebrow":"...","title":"...","subtitle":"...","sourceRef":"자료 출처(파일명 등)","oneLiner":"이 내용을 한 문장으로 — <b>강조</b> 가능","pills":["...","...","..."],"estimatedMinutes":<정수>},' +
          '"guide":{"headline":"...","intro":"...","steps":[{"n":1,"title":"...","minutes":<정수>,"body":"...","links":[{"tab":"study","anchor":"<module id>","label":"..."}]}],"closingCallout":"..."},' +
          '"output":{"title":"...","targetMinutes":<정수>,"segments":[{"time":"0:00","title":"...","script":"...","keywords":["...","..."]}]}}\n' +
          "meta.title 과 meta.eyebrow 에는 HTML 태그도 &amp; 같은 엔티티도 쓰지 마세요 — 글자 그대로 보입니다.\n" +
          "guide.steps 는 5~6개, 그림/개요 먼저 보기 → 압축 읽기 → 가리고 맞히기 → 카드 암기 → 예상문제 점검 순서를 따르세요. " + RULES,
        signal: opts.signal
      });
    }).then(function (final) {
      // id 는 db 경로의 한 칸이 되므로 ASCII 로만 만든다 (StudyRuntime.safeId 참고).
      var id = global.StudyRuntime.safeId((final.meta && final.meta.title), "gen-");
      var content = {
        schemaVersion: "1.0",
        adapter: adapterResolved.id,
        meta: Object.assign({ id: id, targetDate: opts.targetDate || null }, final.meta),
        guide: final.guide,
        source: {
          assistLabel: adapterResolved.assistLabelDefault || "쉬운 말 풀이",
          assistToggleDefault: "shown",
          sections: sourceJson.sections
        },
        modules: modulesJson.modules,
        cards: cardsJson.cards,
        output: Object.assign({ mode: opts.mode || "exam" }, final.output)
      };
      progress("저장 중…");
      var p = global.StudyStorage.saveContent(content);
      if (adapterResolved._isNew) {
        p = p.then(function () {
          var a = Object.assign({}, adapterResolved);
          delete a._isNew;
          return global.StudyStorage.saveAdapter(a);
        });
      }
      return p.then(function () { return content; });
    });
  }

  global.StudyIngest = { generate: generate, extractAll: extractAll };
})(window);
