/* tools/check.js — 올리기 전에 돌리는 점검.  실행:  node tools/check.js

   세 가지를 본다.
   1) 모든 .js 가 문법에 맞는가 (node --check)
   2) 소스에 제어 문자나 U+FFFD 가 섞이지 않았는가
      — 아티팩트 업로드는 이런 바이트가 있는 파일을 거부한다. 정규식 안에
        \u0000 같은 이스케이프를 쓰려다 진짜 제어 바이트를 써 넣는 실수가
        두 번 났다. 눈으로는 안 보여서 이 점검이 필요하다.
   3) content/*.json 과 adapters/*.json 의 상호 참조가 맞는가
      — 어댑터가 없거나 moduleCategories 가 어긋나면 화면이 조용히 깨진다. */
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SKIP = new Set([".git", "node_modules", "vendor", ".claude"]);
let fails = 0;
const fail = (m) => { console.error("  ✗ " + m); fails++; };

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

const files = walk(ROOT);

// 1) 문법
console.log("1) JS 문법");
for (const f of files.filter((f) => f.endsWith(".js") || f.endsWith(".mjs"))) {
  try { cp.execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { fail(path.relative(ROOT, f) + "\n" + String(e.stderr || e.message).trim()); }
}

// 2) 제어 문자 / U+FFFD
console.log("2) 제어 문자·U+FFFD");
// 정규식 리터럴을 쓰지 않는다 — 바로 이 줄에 제어 문자를 잘못 써 넣는 것이
// 막으려는 실수이기 때문이다. 코드포인트를 숫자로 비교하면 그럴 일이 없다.
const REPLACEMENT_CHAR = 0xfffd;
function badCodePoint(cp) {
  if (cp === 9 || cp === 10 || cp === 13) return false; // 탭·줄바꿈·CR 은 허용
  return cp < 0x20 || cp === REPLACEMENT_CHAR;
}
for (const f of files.filter((f) => /\.(js|mjs|json|css|html|md)$/.test(f))) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      if (badCodePoint(cp)) {
        fail(path.relative(ROOT, f) + ":" + (i + 1) + " 에 U+" +
          cp.toString(16).toUpperCase().padStart(4, "0") + " 가 들어 있습니다");
        break;
      }
    }
  });
}

// 3) content ↔ adapter 상호 참조
console.log("3) content ↔ adapter 참조");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const manifestPath = path.join(ROOT, "content", "manifest.json");
if (fs.existsSync(manifestPath)) {
  const manifest = readJson(manifestPath);
  for (const entry of manifest) {
    const cPath = path.join(ROOT, "content", entry.id + ".json");
    if (!fs.existsSync(cPath)) { fail("manifest 의 " + entry.id + " 에 해당하는 content 파일이 없습니다"); continue; }
    const content = readJson(cPath);
    if (content.adapter !== entry.adapter) fail(entry.id + ": manifest 의 adapter(" + entry.adapter + ") 와 파일 안(" + content.adapter + ")이 다릅니다");
    const aPath = path.join(ROOT, "adapters", content.adapter + ".json");
    if (!fs.existsSync(aPath)) { fail(entry.id + ": 어댑터 " + content.adapter + " 파일이 없습니다"); continue; }
    const adapter = readJson(aPath);

    const catIds = new Set((adapter.moduleCategories || []).map((c) => c.id));
    for (const m of content.modules || []) {
      if (m.category && !catIds.has(m.category)) fail(entry.id + ": 모듈 " + m.id + " 의 category '" + m.category + "' 가 어댑터에 없습니다");
    }
    const conceptIds = new Set((content.concepts || content.modules || []).map((x) => x.id));
    for (const card of content.cards || []) {
      if (card.conceptId && !conceptIds.has(card.conceptId)) fail(entry.id + ": 카드 " + card.id + " 의 conceptId '" + card.conceptId + "' 를 찾을 수 없습니다");
    }

    // 학습법의 링크가 실제로 있는 곳을 가리키는가. anchor 가 가리키는 대상은
    // 탭마다 다르다 — study 탭이면 모듈 id, read 탭이면 원문 섹션 id.
    const moduleIds = new Set((content.modules || []).map((m) => m.id));
    const sectionIds = new Set(((content.source || {}).sections || []).map((s) => s.id));
    for (const step of ((content.guide || {}).steps || [])) {
      for (const link of (step.links || [])) {
        if (!link.anchor) continue;
        const known = link.tab === "read" ? sectionIds : link.tab === "study" ? moduleIds : null;
        if (known && !known.has(link.anchor)) {
          fail(entry.id + ": 학습법 " + step.n + "단계의 링크가 없는 곳을 가리킵니다 (tab=" + link.tab + ", anchor=" + link.anchor + ")");
        }
      }
    }
  }
} else {
  console.log("  (content/manifest.json 없음 — 건너뜀)");
}

// 4) 어댑터 아이콘 — 글리프 이름과 색 대비
//    아이콘 위에는 흰 선 글리프가 얹힌다. 밝은 색을 넣으면 글리프가 안 보이는데,
//    모델이 만든 어댑터에서 충분히 일어날 수 있는 일이라 여기서 막는다.
console.log("4) 어댑터 아이콘");
const GLYPHS = new Set("flask atom thermo wave chart globe leaf gear sigma book circuit scale doc".split(" "));
function lum(hex) {
  const v = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
const adaptersDir = path.join(ROOT, "adapters");
if (fs.existsSync(adaptersDir)) {
  for (const f of fs.readdirSync(adaptersDir).filter((n) => n.endsWith(".json"))) {
    const a = readJson(path.join(adaptersDir, f));
    if (!a.icon) continue;   // 아이콘은 선택 — 없으면 렌더러가 기본값으로 내려간다
    if (a.icon.glyph && !GLYPHS.has(a.icon.glyph)) {
      fail(f + ": 모르는 glyph '" + a.icon.glyph + "' (blocks.js 의 GLYPHS 에 없음)");
    }
    const colors = a.icon.colors || (a.icon.color ? [a.icon.color] : []);
    for (const c of colors) {
      if (!/^#[0-9a-fA-F]{6}$/.test(c)) { fail(f + ": 색 '" + c + "' 은 #RRGGBB 형식이 아닙니다"); continue; }
      const ratio = 1.05 / (lum(c) + 0.05);
      if (ratio < 4.5) fail(f + ": 색 " + c + " 은 흰 글리프에 너무 밝습니다 (대비 " + ratio.toFixed(1) + ":1, 4.5 필요)");
    }
  }
}

console.log(fails ? "\n✗ " + fails + "건" : "\n✓ 이상 없음");
process.exit(fails ? 1 : 0);
