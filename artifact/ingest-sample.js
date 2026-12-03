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
  // 프롬프트 본문은 ingest-prompts.js 한 곳에 있다 — 정적 사이트판과 같은 글을
  // 써야 양쪽 품질이 갈라지지 않는다. 스크립트 순서가 틀려도 터지지 않도록
  // 불러올 때가 아니라 쓸 때 꺼낸다.
  function prompts() {
    var P = global.StudyPrompts;
    if (!P) throw new Error("프롬프트 모듈(ingest-prompts.js)을 불러오지 못했습니다. 페이지를 새로고침 해보세요.");
    return P;
  }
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

  // 모델이 코드펜스를 두르거나 앞뒤에 말을 붙여도 JSON 을 건져낸다.
  function parseLoose(text) {
    var t = String(text == null ? "" : text).trim();
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
    if (fence) t = fence[1].trim();
    var first = t.indexOf("{"), last = t.lastIndexOf("}");
    if (first >= 0 && last > first) t = t.slice(first, last + 1);
    return JSON.parse(t);
  }

  function wait(ms, signal) {
    return new Promise(function (res, rej) {
      var id = setTimeout(res, ms);
      if (signal) signal.addEventListener("abort", function () { clearTimeout(id); var e = new Error("aborted"); e.name = "AbortError"; rej(e); });
    });
  }

  /* ask — 한 단계를 모델에 묻고 JSON 으로 받는다.

     5단계를 연달아 부르므로 한 번의 실패가 전체를 날린다. 그래서 여기서 되도록
     살려낸다. sample.json 대신 sample() 로 글을 받아 직접 파싱하는 이유도 같다 —
     실패했을 때 원문을 쥐고 있어야 "JSON 만 다시" 라고 되물을 수 있다.

     되살리는 경우: JSON 이 아닐 때(최대 2회 되물음), 요청이 몰렸을 때(기다렸다
     최대 2회), 일시적 오류(1회). 되살리지 않는 경우: 사용자가 중단했을 때,
     권한이 거부됐을 때 — 다시 물어도 같은 답이 온다. */
  function ask(sample, opts) {
    var input = opts.system ? (opts.system + "\n\n" + opts.prompt) : opts.prompt;
    var note = opts.onNote || function () {};
    var MAX_JSON_RETRY = 2, MAX_RATE_RETRY = 2, MAX_TRANSIENT_RETRY = 1;

    function attempt(extra, jsonTries, rateTries, transientTries) {
      var o = { modelTier: opts.tier || "complex", signal: opts.signal };
      if (opts.images && opts.images.length) o.images = opts.images;
      var body = extra ? (input + extra) : input;

      return sample(body, o).then(function (res) {
        var text = (res && res.text) || "";
        try {
          // 동결된 값이 섞여 들어오지 않도록 파싱 결과를 그대로 쓴다(JSON.parse 결과는 자유롭다).
          return parseLoose(text);
        } catch (parseErr) {
          if (jsonTries >= MAX_JSON_RETRY) {
            console.warn("[ingest] JSON 파싱 실패:", parseErr, text.slice(0, 500));
            throw new Error("모델이 돌려준 응답을 읽지 못했습니다(JSON 형식이 아님). 자료를 조금 줄여서 다시 시도해보세요.");
          }
          note("응답이 JSON으로 안 읽혀서 다시 요청 중… (" + (jsonTries + 1) + "/" + MAX_JSON_RETRY + ")");
          // 분량 목표를 올린 뒤로는 "JSON 이 아니다" 의 상당수가 사실은 길이 초과로
          // 중간에 잘린 응답이다. 그래서 줄일 곳을 같이 알려준다.
          return attempt(
            "\n\n(이전 응답이 유효한 JSON이 아니었습니다. 설명도 코드펜스도 없이 JSON 객체 하나만 출력하세요. " +
            "응답이 길어서 잘린 것이라면 도식 SVG의 장식을 덜어내고 분량 목표를 조금 낮춰서라도 " +
            "**끝까지 닫힌** JSON 하나로 출력하세요 — 잘린 응답은 통째로 버려집니다.)",
            jsonTries + 1, rateTries, transientTries
          );
        }
      }, function (e) {
        var code = e && e.code;
        if ((e && e.name === "AbortError") || code === "aborted") throw e;
        if (code === "not_granted") {
          throw new Error("Claude 사용 권한이 거부되어 생성할 수 없습니다. 페이지의 권한 설정에서 허용한 뒤 다시 시도해주세요.");
        }
        if (code === "rate_limited") {
          if (rateTries >= MAX_RATE_RETRY) throw new Error("요청이 몰려 제한됐습니다. 몇 분 뒤에 다시 시도해주세요.");
          var backoff = 4000 * (rateTries + 1);
          note("요청이 몰려 " + Math.round(backoff / 1000) + "초 기다렸다 다시 시도합니다… (" + (rateTries + 1) + "/" + MAX_RATE_RETRY + ")");
          return wait(backoff, opts.signal).then(function () { return attempt(extra, jsonTries, rateTries + 1, transientTries); });
        }
        if (transientTries < MAX_TRANSIENT_RETRY) {
          note("일시적인 오류라 한 번 더 시도합니다…");
          return wait(1500, opts.signal).then(function () { return attempt(extra, jsonTries, rateTries, transientTries + 1); });
        }
        throw new Error((e && e.message) || "생성 중 오류가 났습니다.");
      });
    }

    return attempt("", 0, 0, 0);
  }

  // 어댑터 단계가 실패했을 때 쓸 기본 설정. 과목을 모르는 중립적인 구성이라
  // 어떤 자료에 붙여도 화면이 깨지지 않는다 — 나중에 사용자가 바꿀 수 있다.
  function defaultAdapter(mode) {
    var exam = (mode || "exam") !== "presentation";
    return {
      id: "general",
      label: "일반",
      tabLabels: { guide: "학습법", read: "자료 읽기", study: "학습자료", cards: "카드 암기", output: exam ? "시험 리허설" : "발표 리허설" },
      stageTags: ["0단계", "1단계", "2단계", "3단계", "4단계"],
      assistLabelDefault: "쉬운 말 풀이",
      cardCategories: [
        { id: "concept", label: "개념", color: "blue" },
        { id: "term", label: "용어", color: "blue" },
        { id: "number", label: "수치", color: "orange" },
        { id: "trap", label: "함정", color: "red" }
      ],
      moduleCategories: [
        { id: "concept", color: "blue" }, { id: "num", color: "orange" },
        { id: "fig", color: "teal" }, { id: "qa", color: "teal" }, { id: "trap", color: "red" }
      ],
      notation: [],
      outputMode: exam ? "exam" : "presentation",
      readingLevel: "general"
    };
  }

  // 마지막 단계(표지·학습법·리허설)가 실패해도 앞 네 단계의 결과는 살린다.
  // 여기까지 오는 데 이미 네 번을 물었으므로, 통째로 버리는 것이 가장 나쁘다.
  function fallbackFinal(fileNames, modulesJson, mode) {
    var name = (fileNames && fileNames[0]) || "학습 자료";
    var title = String(name).replace(/\.[^.]+$/, "").slice(0, 60) || "학습 자료";
    var mods = (modulesJson && modulesJson.modules) || [];
    return {
      meta: {
        eyebrow: "자동 생성", title: title, subtitle: "업로드한 자료로 만든 학습 콘텐츠입니다.",
        sourceRef: String(name), oneLiner: "이 자료의 핵심을 모듈과 카드로 정리했습니다.",
        pills: ["모듈 " + mods.length + "개"], estimatedMinutes: Math.max(20, mods.length * 15)
      },
      guide: {
        headline: "이렇게 공부하세요",
        intro: "학습법 안내를 만들지 못해 기본 순서를 넣었습니다. 모듈을 훑은 뒤 카드로 반복하세요.",
        steps: [
          { n: 1, title: "학습자료 훑어보기", minutes: 15, body: "먼저 모듈 전체를 빠르게 넘겨 구조를 잡으세요.", links: mods.length ? [{ tab: "study", anchor: mods[0].id, label: "→ 첫 모듈로" }] : [] },
          { n: 2, title: "원문과 대조하며 읽기", minutes: 25, body: "원문 읽기 탭에서 문단마다 확인하세요.", links: [] },
          { n: 3, title: "카드로 반복", minutes: 20, body: "카드 암기 탭에서 돌리세요. 틀린 카드는 원문 보기로 돌아갑니다.", links: [] }
        ],
        closingCallout: "이 안내는 자동 생성이 실패해 기본값으로 채운 것입니다. 모듈과 카드는 정상입니다."
      },
      output: { title: "리허설", targetMinutes: 10, segments: [] }
    };
  }

  // 뒤 단계로 갈수록 보내는 양이 불어난다(원문 + 모듈 + 카드). 뒤 단계가 실제로
  // 필요한 것은 구조이지 원문 전체가 아니므로, original 을 잘라 보낸다 —
  // 응답이 잘려 JSON 이 깨지는 것을 줄이고 시간도 아낀다.
  function trimSource(src, keep) {
    try {
      return {
        sections: (src.sections || []).map(function (s) {
          return {
            id: s.id, navLabel: s.navLabel, title: s.title,
            paragraphs: (s.paragraphs || []).map(function (p) {
              return {
                id: p.id, tag: p.tag,
                original: String(p.original || "").slice(0, keep),
                assist: p.assist, guide: p.guide, sourceSpan: p.sourceSpan
              };
            })
          };
        })
      };
    } catch (e) { return src; }
  }

  // ── 3. 5단계 파이프라인 ────────────────────────────────
  /* 어댑터의 icon 은 선택 화면의 아이콘이다 — 제목을 읽기 전에 과목을 알아보게
     하는 것이 그 일이다. renderer/ingest.js 의 같은 이름 상수와 문구를 맞춘다. */
  var ICON_RULE =
    "icon 은 선택 화면에 뛰 아이콘입니다.\n" +
    "- glyph 는 이 중 하나만: flask atom thermo wave chart globe leaf gear sigma book circuit scale doc. " +
    "과목에 맞는 것이 없으면 doc 를 쓰세요.\n" +
    "- colors 는 한 과목의 **색 가족**입니다. 같은 과목 자료가 여럿일 때 서로 구별되도록 4개를 주되, " +
    "넷이 한눈에 같은 과목으로 보이도록 비슷한 채도·명도로 고르세요.\n" +
    "- 아이콘 위에 **흰 선 글리프**가 얘히므로 네 색 모두 충분히 어두워야 합니다(흰색과 대비 4.5:1 이상). " +
    "밝은 파스텔은 쓰지 마세요.\n\n";

  function generate(opts) {
    var progress = opts.onProgress || function () {};
    var sample = opts.sample;
    if (!sample) return Promise.reject(new Error("이 화면에서는 Claude에 물어볼 수 없습니다. Claude 계정으로 로그인한 상태인지 확인해주세요."));

    var P = prompts(), plan = null;
    var adapterResolved, adapterIsNew = false, sourceJson, modulesJson, cardsJson, images = [];
    var figures = (resume && resume.figures) || [];
    var partial = false;
    var fileNames = Array.prototype.map.call(opts.files || [], function (f) { return f.name; });

    // 이어서 만들기: 앞서 끊긴 초안이 있으면 끝난 단계는 건너뛴다.
    // Claude 사용 한도에 걸려 중간에 멈춰도 다음에 이어 붙일 수 있게 하는 장치다.
    var resume = opts.resume || null;
    var draftId = (resume && resume.id) || global.StudyRuntime.safeId(fileNames[0] || "draft", "draft-");

    function saveStage(stage, patch) {
      var d = Object.assign({ id: draftId, stage: stage, files: fileNames, mode: opts.mode, targetDate: opts.targetDate,
        figures: figures.length ? figures : undefined }, patch);
      // 저장이 실패해도 생성은 계속된다 — 초안은 보조 장치일 뿐이다.
      return global.StudyStorage.saveDraft(d).then(function (ok) {
        if (ok === false && !saveStage.warned) {
          saveStage.warned = true;
          progress("※ 자료가 커서 중간 저장을 못 했습니다 — 중단되면 처음부터 다시 해야 합니다.");
        }
        return patch;
      }, function () { return patch; });
    }

    progress(resume ? "이어서 만들기 — 끝난 단계는 건너뜁니다…" : "자료에서 원문 추출 중…");
    return Promise.resolve().then(function () {
      if (resume && resume.sourceJson) { progress("원문 구조화 — 이미 끝남 (1/5)"); return resume.sourceJson; }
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
        images: images, signal: opts.signal, onNote: progress
      });
      });
    }).then(function (src) {
      sourceJson = src;
      // 원문 분량에서 모듈·블록·도식·카드의 목표치를 뽑는다(ingest-prompts.js).
      plan = P.planOf(src);
      return saveStage("source", { sourceJson: src }).then(function () { return src; });
    }).then(function (src) {
      /* 그림·표 (선택). 사용자가 켰을 때만 PDF 쪽을 그려 Claude 에게 보여 주고
         그림·표를 잘라 온다. 실패해도 생성 전체는 계속한다. */
      if (!opts.withFigures || !global.StudyFigures || (resume && resume.figures)) return src;
      if (!(opts.files && opts.files.length)) return src;
      progress("그림·표 찾는 중… (선택)");
      return global.StudyFigures.collect({
        files: opts.files, pageSelection: opts.pageSelection, sample: sample,
        signal: opts.signal, onProgress: progress
      }).then(function (figs) {
        figures = figs || [];
        progress(figures.length ? "그림·표 " + figures.length + "개를 학습자료에 넣습니다." : "자료에서 그림·표를 찾지 못했습니다 — 건너뜁니다.");
        return saveStage("source", { sourceJson: src, figures: figures }).then(function () { return src; });
      }, function (e) {
        if (e && (e.name === "AbortError" || e.code === "aborted")) throw e;
        progress("※ 그림·표 단계를 건너뜁니다 — " + ((e && e.message) || e));
        return src;
      });
    }).then(function (src) {
      if (resume && resume.adapter) { progress("과목 어댑터 — 이미 끝남 (2/5)"); return { choice: "existing", id: resume.adapter.id, __resumed: resume.adapter }; }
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
          '{"choice":"new","adapter":{"id":"<영문 소문자-하이픈 id>","label":"<과목명>",' +
          '"icon":{"glyph":"<목록에서 하나>","colors":["#RRGGBB","#RRGGBB","#RRGGBB","#RRGGBB"]},' +
          '"tabLabels":{"guide":"공부법","read":"자료 읽기","study":"학습자료","cards":"카드 암기","output":"시험 리허설"},' +
          '"stageTags":["0단계","1단계","2단계","3단계","4단계"],"assistLabelDefault":"쉬운 말 풀이",' +
          '"cardCategories":[{"id":"concept","label":"개념","color":"blue"},{"id":"term","label":"용어","color":"blue"},{"id":"number","label":"수치","color":"orange"},{"id":"trap","label":"함정","color":"red"}],' +
          '"moduleCategories":[{"id":"concept","color":"blue"},{"id":"trap","color":"red"}],"notation":[],"outputMode":"' + (opts.mode || "exam") + '","readingLevel":"middle"}}\n' +
          "color 값은 blue/orange/teal/red/gray 중에서만 고르세요.\n\n" + ICON_RULE +
          "다른 설명 없이 JSON만 출력하세요.",
        signal: opts.signal, onNote: progress
      });
    }).catch(function (e) {
      // 어댑터 단계는 UI 설정을 고르는 일이라, 실패했다고 앞 단계까지 버릴 이유가 없다.
      // 기존 어댑터가 있으면 그중 하나를, 없으면 기본 설정을 쓴다.
      if (e && e.name === "AbortError") throw e;
      progress("과목 설정을 못 정해서 기본값으로 진행합니다…");
      var pick = (opts.existingAdapters || [])[0];
      return { choice: pick ? "existing" : "new", id: pick && pick.id, adapter: pick ? null : defaultAdapter(opts.mode) };
    }).then(function (choice) {
      // 어댑터 객체에는 아무것도 덧붙이지 않는다. 모델이 준 것도(sample 반환값),
      // 저장소에서 꺼낸 것도(db 스냅샷) 동결돼 있어서 필드 하나 붙이는 것만으로
      // "object is not extensible" 로 터진다. 그래서 항상 복사본을 만들고,
      // "새로 만든 것인가" 는 객체 밖 변수로 들고 간다.
      if (choice && choice.__resumed) {
        adapterResolved = Object.assign({}, choice.__resumed);
        adapterIsNew = !!(resume && resume.adapterIsNew);
      } else if (choice && choice.choice === "existing") {
        var found = (opts.existingAdapters || []).filter(function (a) { return a.id === choice.id; })[0];
        if (!found) throw new Error("모델이 존재하지 않는 어댑터 id를 골랐습니다: " + choice.id);
        adapterResolved = Object.assign({}, found);
        adapterIsNew = false;
      } else {
        var cand = choice && choice.adapter;
        if (!cand || typeof cand !== "object") {
          throw new Error('모델이 과목 어댑터를 형식에 맞게 돌려주지 않았습니다 (choice="' + (choice && choice.choice) + '"). 다시 시도해보세요.');
        }
        if (!cand.id || typeof cand.id !== "string") {
          throw new Error("모델이 만든 과목 어댑터에 id가 없습니다. 다시 시도해보세요.");
        }
        adapterResolved = Object.assign({}, cand);
        // 프롬프트로 "영문 소문자-하이픈 id" 를 부탁하지만 강제되지는 않는다.
        // 한글이 섞여 오면 db 경로로 못 쓰므로 여기서 좁힌다 — 화면에 보이는 것은
        // adapter.label 이라 id 가 바뀌어도 사용자에게 달라지는 것은 없다.
        if (!global.StudyRuntime.isValidId(adapterResolved.id)) {
          adapterResolved.id = global.StudyRuntime.safeId(adapterResolved.label || adapterResolved.id, "subj-");
        }
        adapterIsNew = true;
      }
      // 어댑터까지 정한 것도 저장해 둔다 — 안 그러면 여기서 멈출 때 1·2단계를 다시 해야 한다.
      return saveStage("adapter", { sourceJson: sourceJson, adapter: adapterResolved, adapterIsNew: adapterIsNew }).then(function () {
      if (resume && resume.modulesJson) { progress("학습 모듈 — 이미 끝남 (3/5)"); return resume.modulesJson; }
      progress("학습 모듈 작성 중… (3/5)");
      var catIds = (adapterResolved.moduleCategories || []).map(function (c) { return c.id; });
      return ask(sample, {
        system: P.SYS.modules,
        prompt: P.modulesPrompt(JSON.stringify(trimSource(sourceJson, 1200)), catIds, plan, opts.mode) +
          (figures.length && global.StudyFigures ? global.StudyFigures.promptList(figures) : ""),
        signal: opts.signal, onNote: progress
      });
      });
    }).then(function (mods) {
      modulesJson = mods;
      // 모듈에 배치되지 않은 그림·표와 옮겨 적은 표를 마지막 모듈로 모은다
      if (figures.length && global.StudyFigures && !(resume && resume.modulesJson)) {
        var figMod = global.StudyFigures.gatherModule(figures, modulesJson.modules, adapterResolved);
        if (figMod) modulesJson.modules = (modulesJson.modules || []).concat([figMod]);
      }
      /* 연습문제 (선택). 자료에 문제가 실려 있으면 "연습문제 풀이" 모듈을 하나
         더 붙인다. 화면에서는 세 라운드를 거쳐야 정답이 열린다(blocks.js).

         이 단계만은 실패해도 생성 전체를 깨뜨리지 않는다 — 네 단계를 통과하고
         선택 단계에서 넘어져 처음부터 다시 하는 건 얻는 것에 비해 잃는 게 크다.
         이어서 만들기로 들어온 경우엔 이미 modulesJson 안에 들어 있으니 건너뛴다. */
      if (resume && resume.modulesJson) return null;
      progress("연습문제 찾는 중… (선택)");
      return ask(sample, {
        system: P.SYS.problems,
        prompt: P.problemsPrompt(JSON.stringify(trimSource(sourceJson, 1200))),
        signal: opts.signal, onNote: progress
      }).then(function (res) {
        var problems = (res && res.problems) || [];
        var mod = problems.length ? P.problemModule(problems, adapterResolved) : null;
        if (mod) {
          modulesJson.modules = (modulesJson.modules || []).concat([mod]);
          progress("연습문제 " + problems.length + "개를 찾았습니다.");
        } else {
          progress("연습문제는 없는 자료입니다 — 건너뜁니다.");
        }
        return null;
      }, function (e) {
        // 중단 요청만은 그대로 올려 보낸다. 나머지 실패는 삼킨다.
        if (e && (e.name === "AbortError" || /중단/.test(e.message || ""))) throw e;
        progress("※ 연습문제 단계를 건너뜁니다 — " + ((e && e.message) || e));
        return null;
      });
    }).then(function () {
      return saveStage("modules", { sourceJson: sourceJson, adapter: adapterResolved, adapterIsNew: adapterIsNew, modulesJson: modulesJson });
    }).then(function () {
      if (resume && resume.cardsJson) { progress("플래시카드 — 이미 끝남 (4/5)"); return resume.cardsJson; }
      progress("플래시카드 작성 중… (4/5)");
      var catIds = (adapterResolved.cardCategories || []).map(function (c) { return c.id; });
      return ask(sample, {
        system: P.SYS.cards,
        prompt: P.cardsPrompt(JSON.stringify(trimSource(sourceJson, 500)), JSON.stringify(modulesJson), catIds, plan),
        signal: opts.signal, onNote: progress
      });
    }).then(function (cards) {
      cardsJson = cards;
      return saveStage("cards", { sourceJson: sourceJson, adapter: adapterResolved, adapterIsNew: adapterIsNew, modulesJson: modulesJson, cardsJson: cards }).then(function () { return cards; });
    }).then(function (cards) {
      progress("학습법·리허설 정리 중… (5/5)");
      return ask(sample, {
        system: P.SYS.final,
        prompt: P.finalPrompt(JSON.stringify(trimSource(sourceJson, 300)), JSON.stringify(modulesJson), JSON.stringify(cardsJson), opts.mode),
        signal: opts.signal, onNote: progress
      }).catch(function (e) {
        // 여기까지 네 번을 물었다. 표지·학습법을 못 만들었다고 그걸 전부 버리는 것이
        // 가장 나쁘다 — 기본값으로 채워서라도 모듈과 카드는 건진다.
        if (e && e.name === "AbortError") throw e;
        progress("학습법 안내를 만들지 못해 기본값으로 채웁니다 — 모듈과 카드는 그대로입니다.");
        partial = true;
        return fallbackFinal(fileNames, modulesJson, opts.mode);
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
      if (figures.length && global.StudyFigures) content.figures = global.StudyFigures.toContentMap(figures);
      // 모델을 또 부르지 않고 결과만 세어 본다. 얇은 곳이 있으면 말해 준다.
      P.review(content, plan).forEach(function (n) { progress("※ " + n); });

      progress("저장 중…");
      // 어댑터를 먼저 저장한다 — 자료만 저장되고 어댑터가 빠지면 그 자료는 열리지 않는다.
      var p = adapterIsNew
        ? Promise.resolve(global.StudyStorage.saveAdapter(adapterResolved))
            .then(function () { return global.StudyStorage.saveContent(content); })
        : Promise.resolve(global.StudyStorage.saveContent(content));
      // 본 저장이 끝났으니 초안은 지운다. 실패해도 본 결과에는 영향이 없다.
      return p.then(function () {
        return global.StudyStorage.deleteDraft(draftId).catch(function () {});
      }).then(function () {
        content.__partial = partial;
        return content;
      });
    });
  }

  /* 생성 파이프라인 바깥에서 보는 사람의 Claude 에게 한 번 물어보는 통로.
     지금 쓰는 곳은 problem-solve.js 의 "다른 풀이로 한 번 더" 하나뿐이다.
     JSON 을 기대하지 않고 글을 그대로 돌려준다 — 사람이 읽을 풀이이기 때문이다.
     sample 은 system 인자를 따로 받지 않으므로 위의 ask() 와 같은 방식으로
     본문 앞에 붙인다. */
  function askText(prompt, opts) {
    opts = opts || {};
    return global.StudyRuntime.ready().then(function (rt) {
      if (!rt || !rt.sample) throw new Error("이 화면에서는 Claude 에게 물어볼 수 없습니다.");
      var sys = opts.system || "당신은 학습자의 연습문제 풀이를 돕는 도구입니다. 과정을 건너뛰지 않습니다.";
      return rt.sample(sys + "\n\n" + prompt, { modelTier: "complex", signal: opts.signal });
    }).then(function (res) { return (res && res.text) || ""; });
  }

  global.StudyIngest = { generate: generate, extractAll: extractAll, ask: askText };
})(window);
