/* 아티팩트판 생성 파이프라인을 모형 sample 로 돌려본다.
   - 흔들리는 응답(JSON 깨짐 / rate_limited / 일시 오류)에서 재시도로 살아나는가
   - 한도에 걸려 멈춘 뒤, 초안으로 이어서 만들면 끝난 단계를 건너뛰는가 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

const win = {};
win.window = win;
win.console = console;
win.setTimeout = (fn, ms) => setTimeout(fn, Math.min(ms, 5)); // 대기는 짧게
win.Promise = Promise;
win.JSON = JSON;
win.Object = Object;
win.Array = Array;
win.String = String;
win.Number = Number;
win.Math = Math;
win.Date = Date;
win.Error = Error;
win.RegExp = RegExp;
win.isNaN = isNaN;
win.parseInt = parseInt;
win.Blob = class { constructor(p) { this.size = JSON.stringify(p).length; } };

const ctx = vm.createContext(win);
function load(rel) { vm.runInContext(fs.readFileSync(path.join(ROOT, rel), "utf8"), ctx, { filename: rel }); }

// ── 모형 저장소 ───────────────────────────────────────────
const saved = { contents: {}, adapters: {}, drafts: {} };
win.StudyStorage = {
  saveContent: (c) => { saved.contents[c.meta.id] = c; return Promise.resolve(); },
  saveAdapter: (a) => { saved.adapters[a.id] = a; return Promise.resolve(); },
  saveDraft: (d) => { saved.drafts[d.id] = { ...d, savedAt: new Date().toISOString() }; return Promise.resolve(true); },
  listDrafts: () => Promise.resolve(Object.values(saved.drafts)),
  deleteDraft: (id) => { delete saved.drafts[id]; return Promise.resolve(); }
};
win.StudyRuntime = {
  safeId: (text, prefix) => prefix + "t" + Object.keys(saved.contents).length,
  isValidId: () => true
};

load("renderer/ingest-prompts.js");
load("artifact/ingest-sample.js");
const Ingest = win.StudyIngest;

// ── 모형 모델 ─────────────────────────────────────────────
const REPLY = [
  JSON.stringify({ sections: [{ id: "s1", navLabel: "A", title: "A", paragraphs: [{ id: "s1-p1", tag: "본문 ①", original: "원문", assist: "쉬움", guide: "중요" }] }] }),
  JSON.stringify({ choice: "new", adapter: { id: "mock-sub", label: "모형", moduleCategories: [{ id: "core", label: "핵심", color: "teal" }] } }),
  JSON.stringify({ modules: [{ id: "m1", category: "core", title: "모듈", blocks: [] }] }),
  JSON.stringify({ cards: [{ id: "c1", front: "앞", back: "뒤", conceptId: "m1" }] }),
  JSON.stringify({ meta: { title: "모형 자료", eyebrow: "테스트", subtitle: "s", sourceRef: "f.pdf", oneLiner: "o", pills: [], estimatedMinutes: 30 }, guide: { headline: "h", intro: "i", steps: [], closingCallout: "c" }, output: { title: "t", targetMinutes: 10, segments: [] } }),
  // 5 — 연습문제. 파이프라인에서는 모듈 다음에 오지만, 기존 시나리오의 단계
  //     번호를 밀지 않으려고 배열 맨 뒤에 둔다. stageOf 는 순서가 아니라
  //     system 문구로 찾으므로 위치는 상관없다.
  JSON.stringify({ problems: [{ n: "1.2", question: "문제", given: null, hint: "방향", steps: ["① 식"], answer: "42 m", source: "textbook" }] })
];

// 어느 단계인지는 호출 순서가 아니라 system 문구로 알아낸다 — 단계가 실패해도
// 기본값으로 넘어가는 경우가 있어 호출 횟수로는 어긋난다.
const STAGE_BY_SYSTEM = [
  "원문을 구조화하는",
  "과목을 판별해",
  "학습 모듈을 설계하는",
  "플래시카드를 설계하는",
  "리허설 대본을 설계하는",
  "연습문제를 찾아"
];
function stageOf(body) {
  for (let i = 0; i < STAGE_BY_SYSTEM.length; i++) if (body.includes(STAGE_BY_SYSTEM[i])) return i;
  throw new Error("모르는 단계: " + body.slice(0, 40));
}

function makeSample(plan) {
  const log = [];
  return {
    log,
    sample(body, opts) {
      const stage = stageOf(body);
      const script = plan[stage] || [];
      const attempt = script.__n = (script.__n || 0);
      script.__n++;
      const act = script[attempt] || "ok";
      log.push(`stage${stage + 1}#${attempt + 1} -> ${act}`);
      if (act === "ok") { return Promise.resolve({ text: REPLY[stage] }); }
      if (act === "garbage") return Promise.resolve({ text: "죄송합니다, 다음과 같습니다:\n```json\n" + REPLY[stage] + "\n```" });
      if (act === "broken") return Promise.resolve({ text: "그건 좀 어렵네요." });
      if (act === "rate") { const e = new Error("rate limited"); e.code = "rate_limited"; return Promise.reject(e); }
      if (act === "blip") return Promise.reject(new Error("network hiccup"));
      if (act === "hardrate") { const e = new Error("rate limited"); e.code = "rate_limited"; return Promise.reject(e); }
      return Promise.resolve({ text: REPLY[stage] });
    }
  };
}

const notes = [];
const baseOpts = () => ({
  files: [], mode: "exam", targetDate: null, existingAdapters: [],
  onProgress: (m) => notes.push(m)
});

function run(name, plan, extra) {
  const m = makeSample(plan);
  notes.length = 0;
  return Ingest.generate(Object.assign({}, baseOpts(), { sample: m.sample }, extra || {}))
    .then((c) => ({ name, ok: true, content: c, log: m.log }),
          (e) => ({ name, ok: false, err: e.message, log: m.log }));
}

(async () => {
  let failures = 0;
  const show = (r, expectOk) => {
    const good = r.ok === expectOk;
    if (!good) failures++;
    console.log(`${good ? "✓" : "✗"} ${r.name} → ${r.ok ? "완성" : "실패: " + r.err}`);
    console.log("   " + r.log.join(", "));
  };

  // 1) 전부 정상 — 원문 추출 단계는 초안으로 건너뛴다
  const seed = { id: "draft-seed", stage: "source", files: ["f.pdf"], sourceJson: JSON.parse(REPLY[0]) };
  show(await run("1 정상", { }, { resume: seed }), true);

  // 2) 말머리가 붙은 JSON, 일시 오류, rate_limited 를 섞어도 재시도로 완성되는가
  const plan2 = { 1: ["garbage"], 2: ["blip"], 3: ["rate"], 4: ["broken"] };
  show(await run("2 흔들리는 응답", plan2, { resume: { ...seed, id: "draft-2" } }), true);

  // 3) 2단계(어댑터)가 끝내 실패해도 기본 어댑터로 계속되는가
  const plan3 = { 1: ["broken", "broken", "broken", "broken", "broken", "broken"] };
  show(await run("3 어댑터 실패", plan3, { resume: { ...seed, id: "draft-3" } }), true);

  // 4) 3단계(모듈)에서 한도가 끝내 안 풀리면 멈추되, 초안이 남는가
  const plan4 = { 2: ["hardrate", "hardrate", "hardrate", "hardrate", "hardrate", "hardrate"] };
  const r4 = await run("4 한도로 중단", plan4, { resume: { ...seed, id: "draft-4" } });
  show(r4, false);
  const d4 = saved.drafts["draft-4"];
  console.log(`   초안 남음: ${!!d4} / 단계: ${d4 && d4.stage} / adapter 보관: ${!!(d4 && d4.adapter)}`);
  if (!d4 || !d4.adapter) failures++;

  // 5) 그 초안으로 이어서 만들면 1·2단계는 건너뛰고 3단계부터인가
  const r5 = await run("5 이어서 만들기", { }, { resume: d4 });
  show(r5, true);
  const skipped = notes.filter((n) => /이미 끝남/.test(n));
  console.log("   건너뛴 단계: " + skipped.join(" | "));
  if (skipped.length !== 2) failures++;
  console.log(`   완료 후 초안 삭제됨: ${!saved.drafts["draft-4"]}`);
  if (saved.drafts["draft-4"]) failures++;

  // 6) 저장 결과가 열 수 있는 모양인가 (어댑터가 함께 저장됐는가)
  const c = r5.content;
  const okShape = c && c.adapter && saved.adapters[c.adapter] && c.modules && c.cards && c.source;
  console.log(`${okShape ? "✓" : "✗"} 6 저장 모양 — adapter=${c && c.adapter}, 어댑터 저장됨=${!!(c && saved.adapters[c.adapter])}`);
  if (!okShape) failures++;

  // 7) 연습문제가 있는 자료: "연습문제 풀이" 모듈이 뒤에 붙는가
  const r7 = await run("7 연습문제 붙음", {}, { resume: { ...seed, id: "draft-7" } });
  show(r7, true);
  {
    const mods = (r7.content && r7.content.modules) || [];
    const probMod = mods.filter((m) => m.id === "mprob")[0];
    const set = probMod && (probMod.blocks || []).filter((b) => b.type === "problemSet")[0];
    const good = !!(set && set.items.length === 1 && set.items[0].answer === "42 m");
    if (!good) failures++;
    console.log(`${good ? "\u2713" : "\u2717"}   연습문제 모듈이 modules 뒤에 붙는다`);
  }

  // 8) 연습문제 단계가 끝내 실패해도 나머지는 완성되는가 (선택 단계이므로)
  const r8 = await run("8 연습문제 실패해도 완성", { 5: ["broken", "broken", "broken", "broken", "broken", "broken"] },
    { resume: { ...seed, id: "draft-8" } });
  show(r8, true);
  {
    const mods = (r8.content && r8.content.modules) || [];
    const noProb = !mods.some((m) => m.id === "mprob");
    const told = notes.some((n) => n.indexOf("연습문제 단계를 건너뜁니다") >= 0);
    const good = noProb && told;
    if (!good) failures++;
    console.log(`${good ? "\u2713" : "\u2717"}   연습문제 없이 완성되고, 건너뛴 사실을 말해 준다`);
  }

  console.log(failures ? `\n✗ ${failures}건 실패` : "\n✓ 모두 통과");
  process.exit(failures ? 1 : 0);
})();
