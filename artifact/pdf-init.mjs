// pdf.js 로더 — 아티팩트판.
//
// renderer/vendor/pdfjs/pdf-init.mjs 와 같은 일을 하되 두 가지가 다르다.
//
// 1) 워커를 base64 .txt 에서 복원한다.
//    pdf.worker.min.mjs 는 minify 된 번들이라 문자열 리터럴 안에 ESC 같은 제어
//    바이트가 들어 있고, 아티팩트는 그런 바이트가 섞인 텍스트 파일을 올릴 수 없다.
//    그래서 base64 로 담아 올린 뒤 여기서 Blob 으로 되돌려 쓴다(워커는 blob: URL
//    에서 돌아간다). 번들 자체는 한 바이트도 고치지 않았다.
//
// 2) cmaps/ 와 standard_fonts/ 경로를 알려주지 않는다.
//    .bcmap 과 .pfb 확장자도 서빙되지 않아 함께 올릴 수 없다. 영향은 CJK 전용
//    인코딩(CID)으로 글자를 담은 PDF 의 텍스트 추출 품질에 한정된다. 영문 논문과
//    스캔본(이미지로 변환해 보내는 경로)은 영향이 없다. 전체 cmap 이 필요하면
//    GitHub Pages 판을 쓰면 된다.
import * as pdfjsLib from "./pdf.min.mjs";

window.pdfjsLib = pdfjsLib;
window.__pdfjsCmapUrl = undefined;
window.__pdfjsFontUrl = undefined;

async function wireWorker() {
  try {
    const res = await fetch(new URL("./pdf.worker.min.b64.txt", import.meta.url));
    if (!res.ok) throw new Error("worker " + res.status);
    const b64 = (await res.text()).trim();
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
    pdfjsLib.GlobalWorkerOptions.workerSrc = url;
  } catch (e) {
    // 워커를 못 세우면 pdf.js 가 메인 스레드로 떨어진다 — 느리지만 동작은 한다.
    console.warn("[pdf-init] 워커를 준비하지 못해 메인 스레드로 처리합니다:", e && e.message);
  }
  window.dispatchEvent(new Event("study:pdfjs-ready"));
}

wireWorker();
