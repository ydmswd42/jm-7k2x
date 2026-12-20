#!/usr/bin/env node
/*
 * فحص بنوك الأسئلة: يدوّر على الأسئلة المكررة والإجابات المعطوبة.
 * ما يعدّل أي ملف، بس يقرأ ويطبع تقرير.
 *
 * التشغيل:  node tools/check-banks.js           (تقرير نصي)
 *           node tools/check-banks.js --json    (النتائج JSON)
 *           node tools/check-banks.js --near=0.8  (عتبة التشابه للأسئلة المتقاربة، الافتراضي 0.8)
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const nearArg = args.find((a) => a.startsWith("--near="));
const NEAR = nearArg ? Number(nearArg.split("=")[1]) : 0.8;

/* ---------- تحميل الملفات بنفس ترتيب index.html ---------- */
function scriptOrder() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const out = [];
  const re = /<script[^>]+src="([^"?]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const f = m[1];
    if (/^q\d+\.js$/.test(f) || /^banks\//.test(f)) out.push(f);
  }
  // ملفات موجودة على القرص بس مو مربوطة في index.html
  const onDisk = fs.readdirSync(ROOT).filter((f) => /^q\d+\.js$/.test(f))
    .concat(fs.readdirSync(path.join(ROOT, "banks")).map((f) => "banks/" + f));
  const unlinked = onDisk.filter((f) => !out.includes(f));
  return { order: out, unlinked };
}

const entries = []; // { file, line, bank, game, cat, idx, raw }
const problems = []; // { type, file, line, bank, idx, detail }
const qRegistrations = {}; // cat -> [files] لاكتشاف Q() اللي يمسح بعضه

function lineIndex(src) {
  // يرجّع أرقام أسطر كل سطر يبدأ بـ "[" داخل الملف بالترتيب
  const lines = src.split("\n");
  const starts = [];
  lines.forEach((l, i) => { if (/^\s*\[\s*-?\d/.test(l)) starts.push(i + 1); });
  return starts;
}

function loadFile(file) {
  const full = path.join(ROOT, file);
  const src = fs.readFileSync(full, "utf8");
  const lines = lineIndex(src);
  let cursor = 0;
  const record = (bank, game, cat, list) => {
    if (!Array.isArray(list)) {
      problems.push({ type: "not_array", file, line: null, bank, idx: null, detail: "قائمة الأسئلة مو مصفوفة" });
      return;
    }
    list.forEach((raw, idx) => {
      entries.push({ file, line: lines[cursor++] || null, bank, game, cat, idx, raw });
    });
  };
  const win = {};
  win.QG = {};
  const ctx = {
    window: win,
    Q: (id, list) => { (qRegistrations[id] = qRegistrations[id] || []).push(file); record("عام/" + id, null, id, list); },
    QGadd: (game, cat, list) => record(game + "/" + cat, game, cat, list),
  };
  win.Q = ctx.Q;
  win.QGadd = ctx.QGadd;
  ctx.QG = win.QG;
  vm.createContext(ctx);
  // الملفات تكتب window.QGadd = window.QGadd || ...  فنثبّت دالتنا قبل وبعد
  const patched = src.replace(/window\.QGadd\s*=\s*window\.QGadd\s*\|\|/g, "window.QGadd = window.QGadd ||");
  try {
    vm.runInContext("var QG = window.QG; var QGadd = window.QGadd; var Q = window.Q;\n" + patched, ctx, { filename: file });
  } catch (e) {
    problems.push({ type: "syntax", file, line: null, bank: null, idx: null, detail: "الملف ما يشتغل: " + e.message });
  }
}

/* ---------- تطبيع النص العربي للمقارنة ---------- */
const normCache = new Map();
function norm(s) {
  s = String(s);
  if (normCache.has(s)) return normCache.get(s);
  const out = s
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // تشكيل وتطويل
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/-(?=\d)/g, "سالب")
    .replace(/[«»"'“”‘’()\[\]{}.,،؛;:!?؟\-–—_/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  normCache.set(s, out);
  return out;
}
const STOP = new Set(["في", "من", "على", "الى", "عن", "ما", "ماذا", "وش", "اي", "هو", "هي", "اللي", "التي", "الذي", "كم", "مين", "من", "و", "يا", "هل", "ايش", "شو", "اسم"]);
const tokCache = new Map();
function tokens(s) { const k = norm(s); if (!tokCache.has(k)) tokCache.set(k, k.split(" ").filter((t) => t && !STOP.has(t))); return tokCache.get(k); }
function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((t) => { if (B.has(t)) inter++; });
  return inter / (A.size + B.size - inter);
}

/* ---------- فحص شكل كل سؤال ---------- */
function checkEntry(e) {
  const r = e.raw;
  const push = (type, detail) => problems.push({ type, file: e.file, line: e.line, bank: e.bank, idx: e.idx, detail, q: Array.isArray(r) ? r[1] : undefined });
  if (!Array.isArray(r)) return push("bad_shape", "العنصر مو مصفوفة");
  const [lvl, q, a, w] = r;
  // أسئلة صح أو خطأ: [الصعوبة، العبارة، "صح..." أو "خطأ..."] بدون خيارات (نفس منطق toMC في app.js)
  if (e.cat === "didyouknow" || (typeof q === "string" && /^صح ولا خطأ/.test(q))) {
    if (![1, 2, 3].includes(lvl)) push("bad_level", `الصعوبة ${JSON.stringify(lvl)} مو 1 أو 2 أو 3`);
    if (typeof q !== "string" || !q.trim()) push("empty_question", "نص السؤال فاضي أو مو نص");
    if (typeof a !== "string" || !/^(صح|خطأ)/.test(a.trim())) push("bad_tf_answer", `إجابة صح/خطأ لازم تبدأ بـ«صح» أو «خطأ»، الموجود: ${JSON.stringify(a)}`);
    else if (a !== a.trim()) push("bad_tf_answer", "مسافة في بداية الإجابة تخلي اللعبة تحسبها «خطأ» دايماً");
    if (r.length > 4 || (r.length === 4 && r[3] != null)) push("bad_shape", "سؤال صح/خطأ فيه خيارات زايدة، اللعبة تتجاهلها");
    return;
  }
  if (r.length !== 4) push("bad_shape", `عدد الحقول ${r.length} بدل 4`);
  if (![1, 2, 3].includes(lvl)) push("bad_level", `الصعوبة ${JSON.stringify(lvl)} مو 1 أو 2 أو 3`);
  if (typeof q !== "string" || !q.trim()) push("empty_question", "نص السؤال فاضي أو مو نص");
  if (typeof a !== "string" && typeof a !== "number") push("bad_answer", `الإجابة نوعها ${typeof a}`);
  else if (!String(a).trim()) push("empty_answer", "الإجابة فاضية");
  if (typeof q === "string" && q !== q.trim()) push("whitespace", "مسافة زايدة في بداية أو نهاية السؤال");
  if (typeof a === "string" && a !== a.trim()) push("whitespace", "مسافة زايدة في بداية أو نهاية الإجابة");
  if (!Array.isArray(w)) { push("bad_wrongs", "الخيارات الغلط مو مصفوفة (اللعبة بتختار 3 إجابات عشوائية من نفس القسم)"); return; }
  if (w.length !== 3) push("bad_wrongs", `عدد الخيارات الغلط ${w.length} بدل 3`);
  w.forEach((x, i) => {
    if (typeof x !== "string" && typeof x !== "number") push("bad_wrongs", `الخيار الغلط رقم ${i + 1} نوعه ${typeof x}`);
    else if (!String(x).trim()) push("bad_wrongs", `الخيار الغلط رقم ${i + 1} فاضي`);
    else if (typeof x === "string" && x !== x.trim()) push("whitespace", `مسافة زايدة في الخيار الغلط «${x}»`);
  });
  const na = norm(a);
  const nw = w.map(norm);
  if (w.includes(a)) push("answer_in_wrongs", `الإجابة الصحيحة «${a}» موجودة ضمن الخيارات الغلط، فيطلع زرّين بنفس النص وواحد منهم يُحسب غلط`);
  else if (nw.includes(na)) push("answer_like_wrong", `خيار غلط «${w[nw.indexOf(na)]}» يطابق الإجابة «${a}» لو شلنا التشكيل والهمزات، فيربك اللاعب`);
  const seen = new Set();
  nw.forEach((x, i) => { if (seen.has(x)) push("dup_wrongs", `الخيار الغلط «${w[i]}» مكرر`); seen.add(x); });
  if (typeof q === "string" && na && na.length > 2 && norm(q).split(" ").includes(na)) {
    // الإجابة كلمة كاملة مكتوبة داخل السؤال، غالباً تكشف الحل
    push("answer_in_question", `الإجابة «${a}» مكتوبة داخل نص السؤال`);
  }
}

/* ---------- التشغيل ---------- */
const { order, unlinked } = scriptOrder();
order.forEach((f) => { if (fs.existsSync(path.join(ROOT, f))) loadFile(f); else problems.push({ type: "missing_file", file: f, detail: "الملف مربوط في index.html بس مو موجود" }); });
unlinked.filter((f) => f !== "banks/_init.js").forEach((f) => problems.push({ type: "unlinked_file", file: f, detail: "الملف موجود بس مو مربوط في index.html (اللعبة ما تقرأه)" }));

Object.entries(qRegistrations).forEach(([cat, files]) => {
  if (files.length > 1) problems.push({ type: "overwritten_cat", file: files.join(" + "), bank: "عام/" + cat, detail: `القسم «${cat}» معرّف أكثر من مرة بـ Q()، والأخير يمسح اللي قبله (${files.join(" ثم ")})` });
});

// أقسام البنوك اللي مو موجودة في CATS
try {
  const dctx = { window: {} };
  vm.createContext(dctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "data.js"), "utf8"), dctx);
  const catIds = new Set((dctx.window.CATS || []).map((c) => c.id));
  const bankCats = new Set(entries.map((e) => e.cat));
  bankCats.forEach((c) => { if (catIds.size && !catIds.has(c)) problems.push({ type: "unknown_cat", bank: c, detail: `القسم «${c}» مستخدم في البنوك بس مو موجود في CATS في data.js` }); });
} catch (e) { /* data.js ما اشتغل لحاله، نتجاهل هالفحص */ }

entries.forEach(checkEntry);

// التكرار
const valid = entries.filter((e) => Array.isArray(e.raw) && typeof e.raw[1] === "string");
const byQ = new Map();
valid.forEach((e) => { const k = norm(e.raw[1]); (byQ.get(k) || byQ.set(k, []).get(k)).push(e); });
const exactDups = [...byQ.values()].filter((g) => g.length > 1);

// تكرار متقارب: نفس الإجابة + تشابه كلمات السؤال عالي
const byA = new Map();
valid.forEach((e) => { const k = norm(e.raw[2]); (byA.get(k) || byA.set(k, []).get(k)).push(e); });
const nearDups = [];
byA.forEach((group) => {
  for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
    const x = group[i], y = group[j];
    if (norm(x.raw[1]) === norm(y.raw[1])) continue;
    const s = jaccard(tokens(x.raw[1]), tokens(y.raw[1]));
    if (s >= NEAR) nearDups.push({ sim: s, a: x, b: y });
  }
});

// نفس السؤال بإجابات مختلفة = تعارض
const conflicts = exactDups.filter((g) => new Set(g.map((e) => norm(e.raw[2]))).size > 1);

// تصنيف: داخل نفس الحوض (نفس اللعبة/القسم) أخطر لأن اللاعب ممكن يشوف السؤال مرتين في نفس الجلسة
const scope = (g) => {
  const banks = new Set(g.map((e) => e.bank));
  if (banks.size === 1) return "same_bank";
  const games = new Set(g.map((e) => e.game || "عام"));
  return games.size === 1 ? "same_game" : "cross_game";
};

// الحوض الفعلي لكل لعبة: لكل قسم، بنك اللعبة الخاص إذا موجود وإلا البنك العام (نفس منطق pool() في app.js).
// التكرار داخل الحوض الفعلي هو اللي ممكن يطلع للاعبين مرتين في نفس اللعبة.
const games = [...new Set(entries.map((e) => e.game).filter(Boolean))];
const ownCats = {};
entries.forEach((e) => { if (e.game) (ownCats[e.game] = ownCats[e.game] || new Set()).add(e.cat); });
const effPool = (game) => valid.filter((e) => game ? (e.game === game || (!e.game && !ownCats[game].has(e.cat))) : !e.game);
const inGame = [];
[null, ...games].forEach((game) => {
  const p = effPool(game), seen = new Set();
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
    const x = p[i], y = p[j];
    const exact = norm(x.raw[1]) === norm(y.raw[1]);
    const sim = exact ? 1 : (norm(x.raw[2]) === norm(y.raw[2]) ? jaccard(tokens(x.raw[1]), tokens(y.raw[1])) : 0);
    if (sim >= NEAR) inGame.push({ game: game || "الألعاب اللي تستخدم البنك العام", sim, a: x, b: y });
  }
});

const ref = (e) => `${e.file}:${e.line ?? "?"} [${e.bank} #${e.idx}]`;

if (asJson) {
  const slim = (e) => ({ file: e.file, line: e.line, bank: e.bank, idx: e.idx, q: e.raw[1], a: e.raw[2] });
  console.log(JSON.stringify({
    totals: { questions: entries.length, files: order.length },
    problems,
    exactDuplicates: exactDups.map((g) => ({ scope: scope(g), items: g.map(slim) })),
    conflicts: conflicts.map((g) => g.map(slim)),
    inGameDuplicates: inGame.map((n) => ({ game: n.game, sim: +n.sim.toFixed(2), a: slim(n.a), b: slim(n.b) })),
    nearDuplicates: nearDups.map((n) => ({ sim: +n.sim.toFixed(2), scope: scope([n.a, n.b]), a: slim(n.a), b: slim(n.b) })),
  }, null, 2));
} else {
  const L = console.log;
  L(`عدد الملفات: ${order.length}  ·  عدد الأسئلة: ${entries.length}  ·  عدد البنوك: ${new Set(entries.map((e) => e.bank)).size}`);
  L("");
  L(`== مشاكل في الشكل والإجابات (${problems.length}) ==`);
  problems.forEach((p) => L(`- [${p.type}] ${p.file || ""}${p.line ? ":" + p.line : ""} ${p.bank ? "[" + p.bank + (p.idx != null ? " #" + p.idx : "") + "]" : ""}\n    ${p.detail}${p.q ? "\n    السؤال: " + p.q : ""}`));
  L("");
  L(`== ⚠️ تكرار ممكن يطلع في نفس اللعبة (${inGame.length}) ==`);
  inGame.forEach((n) => {
    L(`  • [${n.game}] تشابه ${n.sim.toFixed(2)}  الإجابة: ${n.a.raw[2]}${norm(n.a.raw[2]) !== norm(n.b.raw[2]) ? " / " + n.b.raw[2] : ""}`);
    L(`      ${ref(n.a)}  ${n.a.raw[1]}`);
    L(`      ${ref(n.b)}  ${n.b.raw[1]}`);
  });
  L("");
  const label = { same_bank: "نفس البنك", same_game: "نفس اللعبة، قسم مختلف", cross_game: "بين ألعاب/بنوك مختلفة" };
  L(`== أسئلة مكررة حرفياً (${exactDups.length} مجموعة) ==`);
  ["same_bank", "same_game", "cross_game"].forEach((sc) => {
    const gs = exactDups.filter((g) => scope(g) === sc);
    L(`-- ${label[sc]}: ${gs.length}`);
    gs.forEach((g) => { L(`  • ${g[0].raw[1]}`); g.forEach((e) => L(`      ${ref(e)}  ← ${e.raw[2]}`)); });
  });
  L("");
  L(`== نفس السؤال بإجابات مختلفة (${conflicts.length}) ==`);
  conflicts.forEach((g) => { L(`  • ${g[0].raw[1]}`); g.forEach((e) => L(`      ${ref(e)}  ← ${e.raw[2]}`)); });
  L("");
  L(`== أسئلة متقاربة بنفس الإجابة، تشابه ≥ ${NEAR} (${nearDups.length}) ==`);
  nearDups.sort((x, y) => y.sim - x.sim).forEach((n) => {
    L(`  • ${n.sim.toFixed(2)} (${label[scope([n.a, n.b])]})  الإجابة: ${n.a.raw[2]}`);
    L(`      ${ref(n.a)}  ${n.a.raw[1]}`);
    L(`      ${ref(n.b)}  ${n.b.raw[1]}`);
  });
}
process.exitCode = problems.some((p) => !["whitespace", "answer_in_question", "answer_like_wrong"].includes(p.type)) ? 1 : 0;
