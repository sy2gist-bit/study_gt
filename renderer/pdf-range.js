/* pdf-range.js — PDF에서 "어느 쪽을 쓸지" 고르는 데 필요한 것들.
   GitHub Pages 판(ingest.js)과 아티팩트판(ingest-sample.js)이 함께 쓴다.

   책 한 권을 통째로 넣으면 추출도 오래 걸리고, 생성 단계에 들어갈 분량도
   아니고, 결과물도 "책 한 권짜리 학습 가이드"라 쓸모가 없다. 그래서 파일을
   고른 직후에 쪽 범위나 챕터를 먼저 고르게 한다.

   챕터는 PDF 북마크(outline)에서 읽는다. 북마크가 있으면 각 항목이 시작하는
   쪽을 구해 "다음 항목 시작 전까지"로 범위를 만든다. 북마크가 없는 PDF도
   많으므로(스캔본은 대개 없다) 그때는 쪽 번호를 직접 적는 길만 남긴다. */
(function (global) {
  "use strict";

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

  // 북마크 항목 하나가 가리키는 쪽 번호(1부터). 못 구하면 null.
  function destToPage(pdf, dest) {
    if (!dest) return Promise.resolve(null);
    var p = (typeof dest === "string") ? pdf.getDestination(dest) : Promise.resolve(dest);
    return p.then(function (arr) {
      if (!arr || !arr.length) return null;
      return pdf.getPageIndex(arr[0]).then(function (i) { return i + 1; });
    }).catch(function () { return null; });
  }

  // 중첩된 북마크를 한 줄짜리 목록으로 편다. depth 는 들여쓰기 표시에 쓴다.
  function flattenOutline(items, depth, out) {
    (items || []).forEach(function (it) {
      out.push({ title: (it.title || "").trim() || "(제목 없음)", dest: it.dest, depth: depth });
      if (it.items && it.items.length) flattenOutline(it.items, depth + 1, out);
    });
    return out;
  }

  /* inspect(file) -> { numPages, chapters: [{title, depth, from, to}] }
     chapters 는 북마크가 있고 쪽을 구할 수 있을 때만 채워진다. */
  function inspect(file) {
    return waitForPdfjs().then(function (pdfjsLib) {
      if (!pdfjsLib) throw new Error("PDF 처리기를 불러오지 못했습니다.");
      return file.arrayBuffer().then(function (buf) {
        return pdfjsLib.getDocument({
          data: buf,
          cMapUrl: global.__pdfjsCmapUrl, cMapPacked: true,
          standardFontDataUrl: global.__pdfjsFontUrl
        }).promise;
      }).then(function (pdf) {
        return pdf.getOutline().catch(function () { return null; }).then(function (outline) {
          var flat = flattenOutline(outline, 0, []);
          if (!flat.length) return { numPages: pdf.numPages, chapters: [] };

          return Promise.all(flat.map(function (f) { return destToPage(pdf, f.dest); }))
            .then(function (pages) {
              var withPage = [];
              flat.forEach(function (f, i) {
                if (pages[i]) withPage.push({ title: f.title, depth: f.depth, from: pages[i] });
              });
              // 시작 쪽 순으로 정렬한 뒤, 끝 쪽은 "다음 항목 시작 - 1" 로 잡는다.
              withPage.sort(function (a, b) { return a.from - b.from; });
              withPage.forEach(function (c, i) {
                var next = withPage[i + 1];
                c.to = next ? Math.max(c.from, next.from - 1) : pdf.numPages;
              });
              return { numPages: pdf.numPages, chapters: withPage };
            });
        });
      });
    });
  }

  /* parseRange("12, 20-24, 30") -> Set{12,20,21,22,23,24,30}
     max 를 넘거나 1 미만인 쪽은 버린다. 빈 문자열이면 null(= 전체). */
  function parseRange(text, max) {
    if (!text || !String(text).trim()) return null;
    var set = new Set();
    String(text).split(/[,\s]+/).forEach(function (part) {
      if (!part) return;
      var m = /^(\d+)\s*[-~–]\s*(\d+)$/.exec(part);
      if (m) {
        var a = parseInt(m[1], 10), b = parseInt(m[2], 10);
        if (a > b) { var t = a; a = b; b = t; }
        for (var i = a; i <= b; i++) if (i >= 1 && i <= max) set.add(i);
        return;
      }
      var n = parseInt(part, 10);
      if (!isNaN(n) && n >= 1 && n <= max) set.add(n);
    });
    return set.size ? set : null;
  }

  /* 사람이 읽을 요약: Set{1,2,3,7,9,10} -> "1–3, 7, 9–10 (6쪽)" */
  function describe(set) {
    if (!set || !set.size) return "전체";
    var nums = Array.from(set).sort(function (a, b) { return a - b; });
    var parts = [], start = nums[0], prev = nums[0];
    for (var i = 1; i <= nums.length; i++) {
      var n = nums[i];
      if (n !== prev + 1) {
        parts.push(start === prev ? String(start) : start + "–" + prev);
        start = n;
      }
      prev = n;
    }
    return parts.join(", ") + " · 모두 " + nums.length + "쪽";
  }

  global.StudyPdfRange = {
    waitForPdfjs: waitForPdfjs,
    inspect: inspect,
    parseRange: parseRange,
    describe: describe
  };
})(window);
