// يجمع نصوص الأسئلة من بنوك الموقع (كل نص ينتهي بـ ؟) عشان نسجلها بصوت المذيع.
// node tools/tts-texts.mjs  → يطبع العدد ومجموع الحروف
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = ["data.js", "lists.js", "banks/_init.js", ...fs.readdirSync(path.join(ROOT, "banks")).filter((f) => f !== "_init.js").sort().map((f) => "banks/" + f),
  "choices.js", "extra.js", ...fs.readdirSync(ROOT).filter((f) => /^q\d+\.js$/.test(f)).sort(), "screen-data.js", "room-data.js", "fib-data.js", "story-data.js", "odd-data.js"];

// نفس التنظيف اللي في app.js (TTS.clean) عشان المفتاح يطلع نفسه
export const clean = (t) => String(t || "").replace(/[«»"_]/g, " ").replace(/\s+/g, " ").trim();
// FNV-1a 32 بت: اسم ملف الصوت
export const key = (t) => { let h = 0x811c9dc5; for (const ch of clean(t)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };

export function collect() {
  const ctx = vm.createContext({ document: { addEventListener() {} }, console });
  ctx.window = ctx; ctx.self = ctx;
  for (const f of DATA) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    try { vm.runInContext(fs.readFileSync(p, "utf8"), ctx, { filename: f }); } catch (e) { console.error("skip", f, e.message); }
  }
  const out = new Map(), seen = new Set();
  const walk = (v) => {
    if (v == null || seen.has(v)) return;
    if (typeof v === "string") { const t = clean(v); if (t.length >= 6 && t.length <= 220 && /[؟?]$/.test(t) && /[\u0600-\u06FF]/.test(t)) out.set(key(t), t); return; }
    if (typeof v !== "object" && typeof v !== "function") return;
    seen.add(v);
    if (typeof v === "function") return;
    for (const x of Object.values(v)) walk(x);
  };
  walk(ctx);
  // جمل ثابتة في الألعاب
  ["وين هذا المكان؟", "المذيع شغّال", "تعادل!"].forEach((t) => out.set(key(t), clean(t)));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const m = collect();
  let chars = 0; for (const t of m.values()) chars += t.length;
  console.log("texts", m.size, "chars", chars);
  console.log([...m.values()].slice(0, 5).join("\n"));
}
