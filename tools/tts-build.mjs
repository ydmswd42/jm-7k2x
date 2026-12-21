// يسجّل أسئلة الموقع بصوت المذيع (Azure، صوت سعودي) ويحطها في audio/tts.
// المفتاح ما ينكتب هنا: يجي من AZURE_SPEECH_KEY، أو من بيئة تضيفه للطلب بنفسها.
//   node tools/tts-build.mjs            → يسجّل الناقص بس
//   node tools/tts-build.mjs --limit 20 → تجربة على 20 سؤال
// الخطة المجانية: 20 طلب بالدقيقة، فنجمع 40 سؤال في الطلب الواحد بينها سكتة طويلة، ونقصّها بـ ffmpeg.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { collect, ROOT } from "./tts-texts.mjs";

const REGION = process.env.AZURE_SPEECH_REGION || "eastus";
const VOICE = process.env.TTS_VOICE || "ar-SA-HamedNeural";
const KEY = process.env.AZURE_SPEECH_KEY || "via-network-secret";
const OUT = path.join(ROOT, "audio/tts");
const BATCH = 40, GAP = 1600, PER_MIN = 18;
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const limit = Number(arg("--limit")) || Infinity;

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const ssml = (texts) => `<speak version="1.0" xml:lang="ar-SA" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${VOICE}"><prosody rate="-4%">${texts.map(esc).join(`<break time="${GAP}ms"/>`)}</prosody></voice></speak>`;

let stamps = [];
async function tts(texts) {
  // نلتزم بحد الخطة المجانية
  const now = Date.now(); stamps = stamps.filter((t) => now - t < 60000);
  if (stamps.length >= PER_MIN) await new Promise((r) => setTimeout(r, 60000 - (now - stamps[0]) + 200));
  stamps.push(Date.now());
  for (let k = 0; k < 4; k++) {
    const r = await fetch(`https://${REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "jamaa-tts-build" },
      body: ssml(texts)
    });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 15000 * (k + 1))); continue; }
    throw new Error("Azure " + r.status + " " + (await r.text()).slice(0, 200));
  }
  throw new Error("Azure: too many retries");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tts-"));
export function cuts(src) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", src, "-af", `silencedetect=noise=-45dB:d=${(GAP / 1000 * 0.75).toFixed(2)}`, "-f", "null", "-"], { encoding: "utf8" });
  const starts = [...r.stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...r.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const dur = +(r.stderr.match(/time=(\d+):(\d+):([\d.]+)/g) || ["time=0:0:0"]).pop().slice(5).split(":").reduce((a, v) => a * 60 + +v, 0);
  return { starts, ends, dur };
}
export function save(src, from, to, file) {
  const a = ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-ss", String(Math.max(0, from)), ...(to != null ? ["-to", String(to)] : []), "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.15", "-ac", "1", "-ar", "24000", "-b:a", "40k", file];
  execFileSync("ffmpeg", a);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const all = collect();
  const todo = [...all.entries()].filter(([k]) => !fs.existsSync(path.join(OUT, k + ".mp3"))).slice(0, limit);
  console.log("texts", all.size, "to record", todo.length, "voice", VOICE);
  let done = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const part = todo.slice(i, i + BATCH);
    const src = path.join(tmp, "b.mp3");
    fs.writeFileSync(src, await tts(part.map(([, t]) => t)));
    const { starts, ends, dur } = cuts(src);
    // آخر سكتة ممكن تكون نهاية الملف: ناخذ السكتات اللي بعدها كلام بس
    const gaps = starts.map((s, j) => [s, ends[j]]).filter(([, e]) => e != null && e < dur - 0.15);
    if (gaps.length === part.length - 1) {
      part.forEach(([k], j) => save(src, j ? gaps[j - 1][1] - 0.05 : 0, j < gaps.length ? gaps[j][0] + 0.05 : null, path.join(OUT, k + ".mp3")));
    } else {
      // القص ما ضبط: نسجّلها وحدة وحدة
      console.log("  batch split mismatch", gaps.length, "vs", part.length - 1, "→ one by one");
      for (const [k, t] of part) { fs.writeFileSync(src, await tts([t])); save(src, 0, null, path.join(OUT, k + ".mp3")); }
    }
    done += part.length;
    writeIndex(all);
    console.log("  recorded", done, "/", todo.length);
  }
  writeIndex(all);
}
function writeIndex(all) {
  const have = [...all.keys()].filter((k) => fs.existsSync(path.join(OUT, k + ".mp3"))).sort();
  fs.writeFileSync(path.join(OUT, "index.js"), `/* قائمة تسجيلات المذيع (${VOICE}): تنكتب بـ tools/tts-build.mjs */\nwindow.TTS_CLIPS = "${have.join(" ")}";\n`);
}
if (process.argv[1] && process.argv[1].endsWith("tts-build.mjs")) main().catch((e) => { console.error(e.message); process.exit(1); });
