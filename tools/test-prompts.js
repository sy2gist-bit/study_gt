/* 생성 프롬프트가 "사람이 손으로 만든 품질"을 실제로 요구하는지 확인한다.

   기준은 이 저장소에 있는 손으로 만든 콘텐츠다. 거기서 뽑은 밀도(문단당 블록
   약 3개, 카드 약 2장, 문단 4~5개당 도식 1개)를 planOf 가 재현해야 한다.
   프롬프트 문구를 손보다가 이 숫자가 흐려지면 여기서 걸린다. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const win = { Math, JSON, String, Number, Object, Array };
win.window = win;
const ctx = vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(ROOT, "renderer/ingest-prompts.js"), "utf8"), ctx, { filename: "ingest-prompts.js" });
const P = win.StudyPrompts;

let fails = 0;
const ok = (cond, label, detail) => {
  if (!cond) fails++;
  console.log((cond ? "✓ " : "✗ ") + label + (detail ? " — " + detail : ""));
};

// ── 손으로 만든 콘텐츠의 실제 밀도 ─────────────────────
function measure(id) {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, "content", id + ".json"), "utf8"));
  let paras = 0;
  ((c.source || {}).sections || []).forEach((s) => { paras += (s.paragraphs || []).length; });
  const blocks = [];
  (c.modules || []).forEach((m) => (m.blocks || []).forEach((b) => blocks.push(b)));
  return {
    id, paragraphs: paras,
    modules: (c.modules || []).length,
    blocks: blocks.length,
    diagrams: blocks.filter((b) => b.type === "diagram").length,
    cards: (c.cards || []).length,
    source: { sections: (c.source || {}).sections || [] }
  };
}

console.log("1) 목표치가 손으로 만든 결과의 밀도와 맞는가");
for (const id of ["perca-ceas", "perca-cantrell-1982"]) {
  const real = measure(id);
  const plan = P.planOf(real.source);
  const near = (a, b, tol) => Math.abs(a - b) <= Math.max(1, b * tol);
  console.log(`  [${id}] 문단 ${real.paragraphs} — 실제 모듈 ${real.modules}/블록 ${real.blocks}/도식 ${real.diagrams}/카드 ${real.cards}` +
    ` vs 목표 ${plan.modules}/${plan.blocks}/${plan.diagrams}/${plan.cards}`);
  ok(near(plan.modules, real.modules, 0.4), `  ${id} 모듈 목표`);
  ok(near(plan.blocks, real.blocks, 0.3), `  ${id} 블록 목표`);
  ok(plan.diagrams >= 2 && plan.diagrams <= real.diagrams + 2, `  ${id} 도식 목표`);
  ok(near(plan.cards, real.cards, 0.35), `  ${id} 카드 목표`);
}

console.log("2) 짧은 자료를 억지로 늘리지 않는가");
const tiny = { sections: [{ paragraphs: [{}, {}, {}] }] };
const tinyPlan = P.planOf(tiny);
ok(tinyPlan.modules <= 5 && tinyPlan.cards <= 12, "  3문단 자료의 목표가 작다", JSON.stringify(tinyPlan));

console.log("3) 긴 자료에서 목표가 무한정 커지지 않는가");
const huge = { sections: [{ paragraphs: new Array(400).fill({}) }] };
const hugePlan = P.planOf(huge);
ok(hugePlan.modules <= 14 && hugePlan.blocks <= 120 && hugePlan.cards <= 80, "  400문단 자료에도 상한이 걸린다", JSON.stringify(hugePlan));

console.log("4) 프롬프트에 품질 지침이 실제로 들어가는가");
const plan = P.planOf(measure("perca-ceas").source);
const mp = P.modulesPrompt('{"sections":[]}', ["bg", "num"], plan, "exam");
for (const needle of [
  "도식(diagram)", "currentColor", "aria-label", "marker-end", "viewBox",
  "모듈 뼈대", "트레이드오프", "&nbsp;", "meaning 은 비우면 안 됩니다",
  "prose 와 list 만으로 채운 모듈은 실패작"
]) ok(mp.indexOf(needle) >= 0, "  모듈 프롬프트에 '" + needle + "'");
ok(mp.indexOf("도식(diagram) " + plan.diagrams + "개 이상") >= 0, "  도식 목표 수가 문장에 박혀 있다");

const cp = P.cardsPrompt("{}", "{}", ["concept"], plan);
ok(cp.indexOf("conceptId 는 그 내용을 다시 읽을 모듈의 id") >= 0, "  카드 프롬프트에 conceptId 지시");
ok(cp.indexOf(plan.cards + "장 안팎") >= 0, "  카드 목표 수가 문장에 박혀 있다");

const fp = P.finalPrompt("{}", "{}", "{}", "presentation");
ok(fp.indexOf("티치백") >= 0, "  학습법 6단계에 티치백");
ok(fp.indexOf("입말") >= 0, "  리허설 대본은 입말로");

console.log("5) 발표 모드와 시험 모드의 뼈대가 다른가");
ok(P.modulesPrompt("{}", [], plan, "presentation").indexOf("발표 흐름의 뼈대") >= 0, "  발표 모드");
ok(P.modulesPrompt("{}", [], plan, "exam").indexOf("시험에 나올 함정") >= 0, "  시험 모드");

// 자가 점검(review)의 눈금이 맞는지. 손으로 만든 것에 잔소리를 하면 눈금이 틀린
// 것이고, 엉성한 것을 통과시키면 쓸모가 없는 것이다.
console.log("6) 자가 점검의 눈금");
for (const id of ["perca-ceas", "perca-cantrell-1982"]) {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, "content", id + ".json"), "utf8"));
  const notes = P.review(c, P.planOf(c.source));
  ok(notes.length === 0, `  ${id} 는 잔소리 없이 통과`, notes.join(" / "));
}
const flimsy = {
  modules: [{ id: "m1", blocks: [{ type: "prose" }, { type: "equation", num: "1", expr: "x" }] }],
  cards: [{ id: "c1", priority: "core" }],
  source: { sections: [] },
  guide: { steps: [{ n: 1, links: [{ tab: "study", anchor: "nope" }] }] }
};
const flimsyNotes = P.review(flimsy, P.planOf({ sections: [{ paragraphs: new Array(30).fill({}) }] }));
ok(flimsyNotes.length >= 5, "  엉성한 결과는 여러 건 잡힌다", flimsyNotes.length + "건");
ok(flimsyNotes.some((n) => n.indexOf("도식이 하나도") === 0), "  도식 없음을 잡는다");
ok(flimsyNotes.some((n) => n.indexOf("conceptId") > 0), "  conceptId 빠짐을 잡는다");
ok(flimsyNotes.some((n) => n.indexOf("없는 곳을 가리키는 링크") > 0), "  깨진 링크를 잡는다");

console.log(fails ? "\n✗ " + fails + "건 실패" : "\n✓ 모두 통과");
process.exit(fails ? 1 : 0);
