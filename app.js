(() => {
  "use strict";

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "style") e.style.cssText = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return e;
  }
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const norm = (s) => String(s || "")
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/(^|\s)ال/g, "$1").replace(/\s+/g, "").toLowerCase();

  /* answer lists may hold aliases: "بايثون|python" */
  const disp = (x) => String(x || "").split("|")[0];
  const aliasHit = (item, v) => String(item).split("|").some((al) => { const n = norm(al); return n === v || (v.length >= 3 && n.length >= 3 && (n.includes(v) || v.includes(n))); });

  const store = {
    get(k, d) { try { const v = localStorage.getItem("jamaa:" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("jamaa:" + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  };

  const COLORS = ["var(--gold)", "var(--teal)", "var(--coral)", "var(--sky)"];
  const TEAM_NAMES = ["الصقور", "النمور", "الذيابة", "النسور"];
  const S = {
    teams: store.get("teams", [{ name: "", score: 0 }, { name: "", score: 0 }]),
    sel: new Set(store.get("sel", ["ksa_football", "movies", "geography", "food", "riddles", "saudi", "animals", "oldies"])),
    custom: store.get("custom", []),
    sound: store.get("sound", true),
    used: new Set(store.get("used2", [])),
    turn: null
  };
  // أسماء الفرق يكتبها اللاعبين: الأسماء الافتراضية القديمة تنمسح مرة وحدة
  if (!store.get("tnames2", false)) { S.teams.forEach((t) => { if (TEAM_NAMES.includes(t.name) || /^فريق \d+$/.test(t.name)) t.name = ""; }); store.set("tnames2", true); store.set("teams", S.teams); }
  const save = () => { store.set("teams", S.teams); store.set("sel", [...S.sel]); store.set("custom", S.custom); store.set("sound", S.sound); };
  const tc = (i) => COLORS[i % COLORS.length];
  const initial = (n) => String(n || "").trim().replace(/^ال(?=\S{2,})/, "").charAt(0);

  const allCats = () => [...CATS, ...S.custom.map((c) => ({ id: c.id, name: c.name, g: "custom" }))];
  const catName = (id) => (allCats().find((c) => c.id === id) || {}).name || "";
  const catQs = (id) => { const c = S.custom.find((x) => x.id === id); return c ? c.qs : QB[id] || []; };
  function selectedIds() {
    const ids = [...S.sel].filter((id) => allCats().some((c) => c.id === id) && catQs(id).length);
    if (!ids.length) { toast("ما اخترتوا أقسام، بنلعب من الكل"); return allCats().map((c) => c.id); }
    return ids;
  }
  // كل لعبة لها بنك أسئلة خاص فيها (QG[اللعبة][القسم]). القسم اللي ما له بنك للعبة يسحب من البنك العام.
  const gameQs = (game, id) => { const g = game && window.QG && QG[game]; return g && g[id] && g[id].length ? g[id] : null; };
  function pool(ids, game) {
    const out = [];
    ids.forEach((id) => { const own = gameQs(game, id), list = own || catQs(id), pre = own ? game + "/" : "";
      list.forEach((x, i) => out.push({ id: pre + id + ":" + i, cat: id, idx: i, own: !!own, game: own ? game : null, level: x[0], q: x[1], a: x[2], w: Array.isArray(x[3]) ? x[3] : null })); });
    return out;
  }
  function drawQ(ids, level, exclude, game) {
    const p = pool(ids, game).filter((x) => !(exclude && exclude.has(x.id)));
    const tries = [
      (x) => x.level === level && !S.used.has(x.id),
      (x) => !S.used.has(x.id),
      (x) => x.level === level,
      () => true
    ];
    for (const f of tries) { const c = p.filter(f); if (c.length) { const q = pick(c); S.used.add(q.id); store.set("used2", [...S.used].slice(-3000)); return q; } }
    return null;
  }
  /* سؤال بأربع خيارات */
  function allAnswers() { const out = []; Object.values(QB).forEach((l) => l.forEach((x) => out.push(x[2]))); return out; }
  function toMC(q) {
    if (!q) return null;
    const cat = q.cat, idx = q.idx;
    if (cat === "didyouknow" || /^صح ولا خطأ/.test(q.q)) return { q: q.q, a: q.a, opts: ["صح", "خطأ"], ci: /^صح/.test(q.a) ? 0 : 1, cat };
    let wrong = q.w || (!q.own && window.OPTS && OPTS[cat] && OPTS[cat][+idx]) || null;
    if (!wrong) {
      const sameCat = (gameQs(q.game, cat) || catQs(cat)).map((x) => x[2]).filter((a) => a !== q.a);
      wrong = shuffle(sameCat.length >= 3 ? sameCat : [...sameCat, ...shuffle(allAnswers()).filter((a) => a !== q.a)]).slice(0, 3);
    }
    const opts = shuffle([q.a, ...wrong]);
    return { q: q.q, a: q.a, opts, ci: opts.indexOf(q.a), cat };
  }
  const drawMC = (ids, level, exclude, game) => toMC(drawQ(ids, level, exclude, game));
  function letterMC(L, i) {
    const item = (LETTERS[L] || [])[i]; if (!item) return null;
    const wrong = (window.LETTER_OPTS && LETTER_OPTS[L] && LETTER_OPTS[L][i]) || shuffle(allAnswers()).slice(0, 3);
    const opts = shuffle([item[1], ...wrong]);
    return { q: item[0] + "؟", a: item[1], opts, ci: opts.indexOf(item[1]) };
  }

  /* مسائل رياضيات تتولد تلقائياً (مستوى صعب جداً + مواجهة المعادلة) */
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const latin = (s) => String(s || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  function numOpts(ans) {
    const set = new Set([ans]);
    for (const d of shuffle([1, 2, 3, 5, 10, -1, -2, -3, -5, -10, 11, -11, 20, -20])) { if (set.size >= 4) break; if (ans + d > 0) set.add(ans + d); }
    return shuffle([...set]).map(String);
  }
  function mathMC() {
    const t = rnd(0, 4); let q, a;
    if (t === 0) { const x = rnd(12, 29), y = rnd(11, 19); q = `كم ناتج ${x} × ${y}؟`; a = x * y; }
    else if (t === 1) { const x = rnd(13, 25); q = `كم ناتج ${x} × ${x}؟`; a = x * x; }
    else if (t === 2) { const x = rnd(120, 480), y = rnd(150, 520), z = rnd(30, 99); q = `كم ناتج ${x} + ${y} − ${z}؟`; a = x + y - z; }
    else if (t === 3) { const p = pick([15, 25, 35, 45, 75]), y = rnd(4, 19) * 20; q = `كم ${p}% من ${y}؟`; a = (p * y) / 100; }
    else { const y = rnd(6, 14), x = y * rnd(13, 29); q = `كم ناتج ${x} ÷ ${y}؟`; a = x / y; }
    const opts = numOpts(a);
    return { q, a: String(a), opts, ci: opts.indexOf(String(a)), cat: "math" };
  }
  function equationQ() {
    const t = rnd(0, 2); let eq, x;
    if (t === 0) { const a = rnd(3, 9), b = rnd(5, 40); x = rnd(4, 19); eq = `${a}س + ${b} = ${a * x + b}`; }
    else if (t === 1) { const a = rnd(3, 8), b = rnd(2, 9); x = rnd(b + 2, b + 15); eq = `${a}(س − ${b}) = ${a * (x - b)}`; }
    else { const c = rnd(2, 5), a = c + rnd(2, 4), b = rnd(3, 30); x = rnd(4, 16); eq = `${a}س + ${b} = ${c}س + ${b + (a - c) * x}`; }
    return { eq, a: x };
  }
  const SV_TIME = [20, 15, 10, 7], SV_STAGES = ["سهل", "متوسط", "صعب", "صعب جداً"];
  const svStage = (r) => (r < 3 ? 0 : r < 6 ? 1 : r < 9 ? 2 : 3);
  const svSecs = (r) => { const s = svStage(r); return s < 3 ? SV_TIME[s] : Math.max(5, 7 - Math.floor((r - 9) / 3)); };
  const svQ = (ids, stage) => (stage < 3 ? drawMC(ids, stage + 1, null, "survive") || mathMC() : mathMC());
  const pyLevel = (v) => (v < 2 ? 1 : v < 4 ? 2 : v < 6 ? 3 : 4);
  const pyQ = (ids, v) => { const L = pyLevel(v); return L < 4 ? drawMC(ids, L, null, "pyramid") || mathMC() : mathMC(); };
  function pyramidEl(lv, names) {
    const box = h("div", { class: "pyr", "aria-label": "الهرم" });
    for (let s = 7; s >= 0; s--) {
      const row = h("div", { class: "pyr-row" + (s === 7 ? " top" : s === 0 ? " base" : ""), style: `--w:${s === 0 ? 100 : 30 + (7 - s) * 10}%` }, h("span", { class: "pyr-n" }, s === 0 ? "البداية" : s === 7 ? "القمة" : s));
      lv.forEach((v, i) => { if (v === s) row.append(h("i", { class: "pyr-team", style: `--c:${tc(i)}`, title: names[i] }, initial(names[i]))); });
      box.append(row);
    }
    return box;
  }

  // كل لعبة قوائم لها مواضيعها: القنبلة BOMB_T والمزاد AUC_T (وتحدي 10 له TEN)
  function promptPool(kind) {
    const src = kind === "auction" ? (window.AUC_T || []) : (window.BOMB_T || window.PROMPTS || []);
    const ids = selectedIds();
    let list = src.filter((p) => ids.includes(p.c));
    if (list.length < 4) list = src.slice();
    return shuffle(list);
  }

  /* ---------- sound ---------- */
  let ac = null;
  function ctx() { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (A) ac = new A(); } return ac; }
  function tone(f, d, type, vol, when) {
    if (!S.sound) return;
    try {
      const a = ctx(); if (!a) return;
      const t = a.currentTime + (when || 0);
      const o = a.createOscillator(), g = a.createGain();
      o.type = type || "sine"; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(vol || 0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
    } catch (e) { /* audio unavailable */ }
  }
  const sfx = {
    tick: () => tone(1250, 0.04, "square", 0.05),
    click: () => tone(520, 0.05, "triangle", 0.08),
    good: () => { tone(660, 0.12, "triangle", 0.18); tone(990, 0.2, "triangle", 0.18, 0.1); },
    bad: () => { tone(240, 0.18, "sawtooth", 0.1); tone(170, 0.28, "sawtooth", 0.1, 0.14); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, "triangle", 0.16, i * 0.12)),
    boom: () => {
      if (!S.sound) return;
      try {
        const a = ctx(); if (!a) return;
        const len = a.sampleRate * 1.1, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
        const src = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain();
        src.buffer = buf; lp.type = "lowpass"; lp.frequency.value = 900; g.gain.value = 0.9;
        src.connect(lp).connect(g).connect(a.destination); src.start();
        tone(70, 0.6, "sine", 0.5);
      } catch (e) { /* audio unavailable */ }
    }
  };

  /* ---------- timers ---------- */
  const timers = new Set();
  function makeTimer(sec, opts) {
    opts = opts || {};
    const big = !!opts.big, size = big ? 140 : 74, r = big ? 62 : 30, C = 2 * Math.PI * r;
    const el = h("div", { class: "timer" + (big ? " big" : ""), role: "timer", "aria-label": "الوقت المتبقي" });
    el.innerHTML = `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle class="bg" cx="${size / 2}" cy="${size / 2}" r="${r}"/><circle class="fg" cx="${size / 2}" cy="${size / 2}" r="${r}"/></svg><b class="num"></b>`;
    const fg = el.querySelector(".fg"), b = el.querySelector("b");
    fg.style.strokeDasharray = C;
    // ⏱️ قص الوقت من السوق: أسئلة الفريق اللي عليه الدور تنقص 5 ثواني
    if (!opts.mm && sec <= 60 && typeof G !== "undefined" && G.fx && S.turn != null && G.fx[S.turn] && G.fx[S.turn].cut) sec = Math.max(5, sec - 5);
    let left = sec, total = sec, id = null;
    const draw = () => { b.textContent = opts.mm ? Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0") : left; fg.style.strokeDashoffset = C * (1 - left / total); el.classList.toggle("low", left <= 10); };
    draw();
    const api = {
      el,
      start() { if (id) return api; timers.add(api); id = setInterval(() => { left--; if (left <= 5 && left > 0) sfx.tick(); draw(); if (left <= 0) { api.stop(); sfx.bad(); opts.onEnd && opts.onEnd(); } }, 1000); return api; },
      stop() { clearInterval(id); id = null; timers.delete(api); },
      add(s) { left += s; total = Math.max(total, left); draw(); },
      get left() { return left; }
    };
    return api;
  }
  const stopTimers = () => [...timers].forEach((t) => t.stop());

  /* ---------- toast / modal / confetti ---------- */
  let toastT;
  function toast(msg) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = h("div", { class: "toast", role: "status" }, msg);
    $("#app").append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600);
  }
  let modalOpts = {};
  function openModal(build, opts) {
    modalOpts = opts || {};
    const m = $("#modal"), card = $("#modalCard");
    card.innerHTML = ""; build(card); m.hidden = false;
    const f = card.querySelector("[data-focus]") || card.querySelector("button, input");
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 30);
  }
  function closeModal() {
    stopTimers();
    $("#modal").hidden = true; $("#modalCard").innerHTML = "";
    if (modalOpts.onClose) { const f = modalOpts.onClose; modalOpts = {}; f(); }
  }
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" && modalOpts.dismiss) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden && modalOpts.dismiss) closeModal(); });
  const closeX = () => h("button", { class: "icon-btn close-x", type: "button", "aria-label": "إغلاق", onclick: closeModal, html: ICON.x });

  function confetti() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = $("#confetti"), c = cv.getContext("2d");
    cv.hidden = false; cv.width = innerWidth; cv.height = innerHeight;
    const cols = ["#1f5f45", "#a07a2c", "#e3c77a", "#2e7d4f", "#d9cba4"];
    const ps = Array.from({ length: 160 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.5, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6, s: 6 + Math.random() * 6, c: pick(cols), w: Math.random() * 0.2 }));
    const t0 = performance.now();
    (function f(t) {
      c.clearRect(0, 0, cv.width, cv.height);
      ps.forEach((p) => { p.x += p.vx; p.y += p.vy; p.r += p.w; c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); c.restore(); });
      if (t - t0 < 3200) requestAnimationFrame(f); else { c.clearRect(0, 0, cv.width, cv.height); cv.hidden = true; }
    })(t0);
  }

  /* ---------- icons + art ---------- */
  const ICON = {
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>',
    on: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/></svg>',
    off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>'
  };
  const hexPts = (cx, cy, s) => [0, 1, 2, 3, 4, 5].map((i) => { const a = Math.PI / 180 * (60 * i - 90); return (cx + s * Math.cos(a)).toFixed(1) + "," + (cy + s * Math.sin(a)).toFixed(1); }).join(" ");
  const ART = {
    where: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="70" y="16" width="180" height="118" rx="14" class="f-raised"/><path d="M84 120 l44 -52 30 30 24 -22 54 44z" style="fill:var(--sky)"/><circle cx="210" cy="46" r="12" class="f-gold"/>${[0, 1, 2].map((i) => `<rect x="${70 + i * 60}" y="16" width="60" height="40" class="f-line" opacity="${i === 1 ? 0 : 0.85}"/>`).join("")}</svg>`,
    draw: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="60" y="18" width="200" height="114" rx="14" class="f-raised"/><path d="M92 104 q22 -58 46 -14 t44 -12 t40 -30" fill="none" stroke-width="7" stroke-linecap="round" style="stroke:var(--coral)"/><circle cx="118" cy="52" r="13" fill="none" stroke-width="6" style="stroke:var(--sky)"/><path d="M226 30 l26 -14 8 12 -26 16z" class="f-gold"/><path d="M226 30 l8 12 -12 4z" class="f-muted"/></svg>`,
    board: () => { let s = ""; const vals = [200, 400, 600]; for (let c = 0; c < 6; c++) { s += `<rect x="${22 + c * 47}" y="18" width="41" height="22" rx="5" class="f-line"/>`; for (let r = 0; r < 3; r++) { const used = (c + r) % 4 === 0; s += `<rect x="${22 + c * 47}" y="${46 + r * 30}" width="41" height="25" rx="5" class="${used ? "f-teal" : "f-raised"}"/>`; if (!used) s += `<text x="${42.5 + c * 47}" y="${64 + r * 30}" text-anchor="middle" class="f-gold svg-t" font-size="13">${vals[r]}</text>`; } } return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}</svg>`; },
    ten: () => { let s = ""; for (let i = 0; i < 10; i++) { const col = i < 5 ? 0 : 1, row = i % 5, x = col ? 30 : 170, y = 14 + row * 25; const on = [0, 1, 3, 5, 6].includes(i); s += `<rect x="${x}" y="${y}" width="120" height="20" rx="5" class="${on ? "f-teal" : "f-raised"}"/><text x="${x + 110}" y="${y + 15}" text-anchor="end" class="${on ? "f-bg" : "f-muted"} svg-t" font-size="13">${i + 1}</text>`; if (on) s += `<rect x="${x + 12}" y="${y + 8}" width="${50 + (i * 13) % 40}" height="5" rx="2" class="f-bg"/>`; } return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}</svg>`; },
    hex: () => { const L = ["ج", "م", "ع", "ة", "ر", "س", "ق", "ل", "ب", "ن", "ف", "ك"]; let s = "", k = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const cx = 92 + c * 44 + (r % 2 ? 22 : 0), cy = 36 + r * 38; const cls = [1, 5, 6, 7].includes(k) ? "f-sky" : [8, 2].includes(k) ? "f-gold" : "f-raised"; s += `<polygon points="${hexPts(cx, cy, 24)}" class="${cls}"/><text x="${cx}" y="${cy + 7}" text-anchor="middle" class="${cls === "f-raised" ? "f-text" : "f-bg"} svg-t" font-size="18">${L[k++]}</text>`; } return `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="68" y="6" width="5" height="138" rx="2" class="f-sky"/><rect x="268" y="6" width="5" height="138" rx="2" class="f-sky"/>${s}</svg>`; },
    bomb: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><circle cx="160" cy="86" r="46" class="f-raised"/><circle cx="144" cy="70" r="10" class="f-line"/><rect x="148" y="30" width="24" height="16" rx="3" class="f-line"/><path d="M160 30 C 165 14, 190 10, 200 22" fill="none" stroke-width="4" class="s-muted" stroke-linecap="round"/><circle cx="202" cy="22" r="9" class="f-coral"/><circle cx="202" cy="22" r="4" class="f-gold"/><text x="160" y="98" text-anchor="middle" class="f-coral svg-t" font-size="30">؟</text></svg>`,
    auction: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><g transform="rotate(-28 140 70)"><rect x="96" y="48" width="78" height="34" rx="8" class="f-gold"/><rect x="128" y="80" width="14" height="66" rx="5" class="f-line"/></g><rect x="70" y="124" width="110" height="12" rx="4" class="f-raised"/><text x="238" y="98" text-anchor="middle" class="f-gold svg-t" font-size="72">8</text><text x="238" y="128" text-anchor="middle" class="f-muted" font-size="13">إجابات</text></svg>`,
    story: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="40" y="22" width="120" height="106" rx="8" class="f-raised"/><rect x="160" y="22" width="120" height="106" rx="8" class="f-raised"/><path d="M160 22v106" class="f-line" stroke-width="2"/><g class="f-line" stroke-width="3" stroke-linecap="round"><path d="M58 46h84M58 62h70M58 78h84M58 94h56"/></g><circle cx="200" cy="58" r="14" class="f-teal"/><text x="200" y="64" text-anchor="middle" class="f-gold svg-t" font-size="16" fill="#fff">1</text><circle cx="242" cy="58" r="14" class="f-raised" stroke="currentColor" stroke-opacity=".2"/><text x="242" y="64" text-anchor="middle" class="f-gold svg-t" font-size="16">2</text><circle cx="221" cy="98" r="14" class="f-raised" stroke="currentColor" stroke-opacity=".2"/><text x="221" y="104" text-anchor="middle" class="f-gold svg-t" font-size="16">3</text></svg>`,
    ladder: () => { let s = `<rect x="118" y="10" width="8" height="132" rx="3" class="f-line"/><rect x="194" y="10" width="8" height="132" rx="3" class="f-line"/>`; const v = [100, 200, 400, 800, 1600]; v.forEach((n, i) => { const y = 128 - i * 27; const on = i < 3; s += `<rect x="126" y="${y}" width="68" height="9" rx="3" class="${on ? "f-teal" : "f-raised"}"/><text x="214" y="${y + 9}" class="${on ? "f-teal" : "f-muted"} svg-t" font-size="13">${n}</text>`; }); s += `<polygon points="160,24 172,40 148,40" class="f-gold"/>`; return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}</svg>`; }
  };

  ART.survive = () => { let s = ""; const st = ["f-teal", "f-teal", "f-coral", "f-teal", "f-line", "f-teal", "f-coral", "f-teal"]; st.forEach((c, i) => { const x = 40 + i * 32; s += `<circle cx="${x + 10}" cy="58" r="11" class="${c}"/><rect x="${x}" y="72" width="20" height="34" rx="9" class="${c}"/>`; if (c !== "f-teal") s += `<path d="M${x + 2} 50 l16 16 M${x + 18} 50 l-16 16" class="s-text" stroke-width="3" stroke-linecap="round"/>`; }); return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}<rect x="40" y="122" width="250" height="8" rx="4" class="f-raised"/><rect x="40" y="122" width="90" height="8" rx="4" class="f-coral"/></svg>`; };
  ART.pyramid = () => { let s = ""; for (let i = 0; i < 7; i++) { const w = 40 + i * 30, y = 12 + i * 18; s += `<rect x="${160 - w / 2}" y="${y}" width="${w}" height="14" rx="3" class="${i === 0 ? "f-gold" : i > 3 ? "f-raised" : "f-line"}"/>`; } s += `<circle cx="130" cy="73" r="7" class="f-sky"/><circle cx="185" cy="37" r="7" class="f-coral"/>`; return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}</svg>`; };

  ART.mini = () => `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="40" y="30" width="80" height="90" rx="14" class="f-raised"/><circle cx="80" cy="75" r="24" class="f-coral"/><circle cx="80" cy="75" r="10" class="f-gold"/><rect x="132" y="30" width="80" height="90" rx="14" class="f-raised"/><rect x="146" y="44" width="23" height="23" rx="5" class="f-teal"/><rect x="175" y="44" width="23" height="23" rx="5" class="f-sky"/><rect x="146" y="73" width="23" height="23" rx="5" class="f-gold"/><rect x="175" y="73" width="23" height="23" rx="5" class="f-coral"/><rect x="224" y="30" width="56" height="90" rx="14" class="f-raised"/><path d="M256 46l-14 22h11l-3 20 15-25h-11z" class="f-gold"/></svg>`;

  ART.mix = () => `<svg viewBox="0 0 320 150" aria-hidden="true"><g transform="rotate(-8 120 80)"><rect x="70" y="30" width="96" height="120" rx="12" class="f-text"/><text x="118" y="104" text-anchor="middle" class="f-bg svg-t" font-size="58">؟</text></g><g transform="rotate(8 200 80)"><rect x="152" y="24" width="96" height="120" rx="12" class="f-gold"/><path d="M206 44l-26 42h20l-6 38 28-48h-20z" class="f-bg"/></g></svg>`;

  // مين الدخيل: كروت كلها «؟» وواحد مختلف طالع من الصف
  ART.odd = () => { let s = ""; for (let i = 0; i < 5; i++) { const x = 30 + i * 54, odd = i === 3; s += `<g transform="rotate(${odd ? 9 : (i - 2) * 2} ${x + 22} 80)"><rect x="${x}" y="${odd ? 28 : 44}" width="44" height="62" rx="10" class="${odd ? "f-coral" : "f-raised"}"/><text x="${x + 22}" y="${odd ? 69 : 85}" text-anchor="middle" font-size="26" class="${odd ? "f-bg" : "f-muted"} svg-t">${odd ? "!" : "؟"}</text></g>`; } return `<svg viewBox="0 0 320 150" aria-hidden="true">${s}<path d="M36 126h248" stroke-width="5" stroke-linecap="round" class="s-muted"/></svg>`; };

  // تقاسم ولا تخون: ورقة «½» وورقة خنجر فوق صندوق الكنز
  ART.split = () => `<svg viewBox="0 0 320 150" aria-hidden="true"><g transform="rotate(-11 104 64)"><rect x="70" y="16" width="68" height="92" rx="12" class="f-teal"/><text x="104" y="76" text-anchor="middle" font-size="40" class="f-bg svg-t">½</text></g><g transform="rotate(11 216 64)"><rect x="182" y="16" width="68" height="92" rx="12" class="f-coral"/><path d="M216 30 l8 13 v31 h-16 v-31z" class="f-bg"/><rect x="201" y="74" width="30" height="7" rx="3" class="f-bg"/><rect x="211.5" y="81" width="9" height="17" rx="3" class="f-bg"/></g><path d="M124 112 q0 -24 36 -24 q36 0 36 24z" class="f-gold" opacity=".75"/><rect x="122" y="108" width="76" height="36" rx="7" class="f-gold"/><rect x="122" y="108" width="76" height="7" class="f-line"/><rect x="153" y="112" width="14" height="15" rx="3" class="f-raised"/></svg>`;

  /* ---------- scores ---------- */
  // raw: بدون تأثيرات السوق (للتعديل اليدوي والشراء)
  function addScore(i, n, raw) {
    if (!S.teams[i]) return;
    const fx = !raw && n > 0 && G.fx && G.fx[i];
    if (fx && fx.dbl && !fx.frz) n *= 2;
    else if (fx && fx.frz && !fx.dbl) n = Math.round(n / 20) * 10;
    if (fx && fx.mute && n > 0) { fx.mute = false; n = 0; announce("🙊 " + S.teams[i].name + " مسكّتين: هالنقاط ما تنحسب!"); }
    if (!raw && G.def) { G.gain = G.gain || []; G.gain[i] = (G.gain[i] || 0) + n; } // نقاط هاللعبة بس، عشان نعرف فايزها
    S.teams[i].score += n; save(); renderScores();
  }
  function scoreChip(i, interactive) {
    const t = S.teams[i];
    const fxs = fxIcons(i), inner = [h("span", { class: "dot", "aria-hidden": "true" }, initial(t.name) || i + 1), t.name || h("span", { class: "muted" }, "بدون اسم"), h("b", { class: "num" }, t.score), h("span", { class: "coin num", title: "جَمعة كوين" }, "🪙" + (t.coins || 0)), fxs ? h("span", { class: "fx-ic", title: fxTitle(i) }, fxs) : null];
    if (!interactive) return h("span", { class: "chip-score" + (S.turn === i ? " is-turn" : ""), style: `--c:${tc(i)}` }, inner);
    const wrap = h("span", { style: "position:relative" });
    const btn = h("button", { class: "chip-score" + (S.turn === i ? " is-turn" : ""), type: "button", style: `--c:${tc(i)}`, "aria-label": `${t.name}: ${t.score} نقطة. اضغط لتعديل النقاط`, "aria-expanded": "false" }, inner);
    btn.onclick = () => {
      const open = wrap.querySelector(".adjust");
      document.querySelectorAll(".adjust").forEach((a) => a.remove());
      if (open) return btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-expanded", "true");
      wrap.append(h("div", { class: "adjust" },
        h("button", { type: "button", onclick: () => addScore(i, 100, true) }, "+100"),
        h("button", { type: "button", onclick: () => addScore(i, -100, true) }, "−100")));
    };
    wrap.append(btn);
    return wrap;
  }
  function renderScores() {
    const mini = $("#miniScores"); mini.innerHTML = ""; S.teams.forEach((_, i) => mini.append(scoreChip(i, false)));
    const st = $("#stageScores"); st.innerHTML = ""; if (!G.noTeams) S.teams.forEach((_, i) => st.append(scoreChip(i, true)));
  }
  document.addEventListener("click", (e) => { if (!e.target.closest(".adjust") && !e.target.closest("button.chip-score")) document.querySelectorAll(".adjust").forEach((a) => a.remove()); });


  /* ---------- 🔊 المذيع ----------
     يقرأ الأسئلة بصوت الجهاز (speechSynthesis) بالعربي. مطفي من الأساس، والإعداد لكل جهاز لحاله.
     لو مشغّل: يقرأ كل سؤال أول ما يطلع. ولو مطفي: زر «🔊» جنب السؤال يقرأه مرة. بدون صوت عربي ما يطلع شي. */
  const TTS = (() => {
    const ss = window.speechSynthesis;
    let voice = null, on = !!store.get("tts", false), lastKey = null;
    const pickVoice = () => {
      if (!ss) return;
      const vs = ss.getVoices().filter((v) => /^ar/i.test(v.lang));
      voice = vs.find((v) => /SA/i.test(v.lang)) || vs.find((v) => /AE|KW|QA|BH|OM/i.test(v.lang)) || vs[0] || null;
      document.documentElement.classList.toggle("has-tts", !!voice);
      renderBtn();
    };
    const clean = (t) => String(t || "").replace(/[«»"_]/g, " ").replace(/\s+/g, " ").trim();
    function speak(text) {
      if (!ss || !voice || !text) return;
      ss.cancel();
      const u = new SpeechSynthesisUtterance(clean(text));
      u.voice = voice; u.lang = voice.lang; u.rate = 0.95;
      ss.speak(u);
    }
    // سؤال جديد: يقرأه لو المذيع شغّال (مرة وحدة لكل سؤال)
    function auto(key, text) { if (on && key !== lastKey) { lastKey = key; speak(text); } }
    function btn(textFn) {
      if (!voice) return null;
      return h("button", { class: "tts-btn", type: "button", "aria-label": "اقرأ السؤال بصوت", title: "اقرأ السؤال", onclick: (e) => { e.stopPropagation(); speak(textFn()); } }, "🔊");
    }
    function renderBtn() {
      const b = document.getElementById("ttsBtn"); if (!b) return;
      b.hidden = !voice;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.setAttribute("aria-label", on ? "المذيع شغّال: يقرأ كل سؤال" : "المذيع مطفي");
      b.title = on ? "المذيع شغّال" : "شغّل المذيع";
    }
    function toggle() { on = !on; store.set("tts", on); renderBtn(); if (on) speak("المذيع شغّال"); else if (ss) ss.cancel(); toast(on ? "🗣️ المذيع بيقرأ كل سؤال" : "المذيع انطفى"); }
    if (ss) { pickVoice(); ss.addEventListener ? ss.addEventListener("voiceschanged", pickVoice) : (ss.onvoiceschanged = pickVoice); }
    const b = document.getElementById("ttsBtn"); if (b) b.onclick = toggle;
    renderBtn();
    return { speak, auto, btn, get on() { return on; }, get ok() { return !!voice; } };
  })();
  // نص السؤال مع الخيارات، للقراءة
  const ttsText = (q, opts) => q + (opts && opts.length ? ". الخيارات: " + opts.join("، ") : "");
  // أي سؤال يطلع على الشاشة (ولا له زر قراءة) ناخذه هنا: زر 🔊 + قراءة تلقائية لو المذيع شغّال
  (() => {
    const SEL = ".q-text:not([data-notts]), .st-q .rg-q";
    let t = null;
    const scan = () => {
      t = null;
      if (!TTS.ok) return;
      document.querySelectorAll(SEL).forEach((el) => {
        if (el.querySelector(".tts-btn") || el.closest(".odd-secret, .q-line, #online")) return;
        const q = el.textContent.trim(); if (!q) return;
        const box = el.parentElement && el.parentElement.querySelector(".opts");
        const opts = box ? [...box.querySelectorAll(".opt")].map((b) => b.textContent.trim()) : [];
        const say = () => ttsText(q, opts);
        el.append(" ", TTS.btn(say));
        TTS.auto("el|" + q, say());
      });
    };
    new MutationObserver(() => { if (!t) t = setTimeout(scan, 0); }).observe(document.body, { childList: true, subtree: true });
  })();

  /* ---------- لوحة الرسم (ارسم وخمّن: الشاشة والغرفة) ----------
     الخطوط: { i, c, w, p:[x,y,x,y…] } والإحداثيات من 0 لـ1000 بالعرض و0 لـ750 بالطول */
  const SKETCH = (() => {
    const COLORS = ["#1d1b16", "#d0453a", "#2f6fd6", "#2a9255", "#e0a526", "#ffffff"], SIZES = [5, 11, 26];
    const W = 1000, H = 750;
    function paint(cv, strokes) {
      const ctx = cv.getContext("2d"), k = cv.width / W;
      ctx.fillStyle = "#fffdf7"; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      (strokes || []).forEach((s) => {
        const p = s.p || []; if (p.length < 2) return;
        ctx.strokeStyle = COLORS[s.c] || COLORS[0]; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = (SIZES[s.w] || SIZES[0]) * k;
        if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); return; }
        ctx.beginPath(); ctx.moveTo(p[0] * k, p[1] * k);
        for (let j = 2; j < p.length; j += 2) ctx.lineTo(p[j] * k, p[j + 1] * k);
        ctx.stroke();
      });
    }
    // لوحة وحدة تبقى نفسها بين الرسمات عشان الخط ما ينقطع لو تحدثت الشاشة
    function board(o) {
      const st = { strokes: o.strokes || [], c: 0, w: 0, cur: null, n: 0, can: !!o.canDraw };
      const cv = h("canvas", { class: "sk-cv", width: 1000, height: 750, "aria-label": "لوحة الرسم" });
      const tools = h("div", { class: "sk-tools" });
      const el = h("div", { class: "sk" }, cv, tools);
      const pt = (e) => { const r = cv.getBoundingClientRect(); return [Math.round(Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W))), Math.round(Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)))]; };
      const redraw = () => paint(cv, st.strokes);
      cv.addEventListener("pointerdown", (e) => {
        if (!st.can) return; e.preventDefault();
        try { cv.setPointerCapture(e.pointerId); } catch (_) { /* */ }
        st.cur = { i: Date.now().toString(36) + (st.n++), c: st.c, w: st.w, p: pt(e) };
        st.strokes.push(st.cur); redraw(); o.onLive && o.onLive(st.cur, true);
      });
      cv.addEventListener("pointermove", (e) => {
        if (!st.cur) return; e.preventDefault();
        const [x, y] = pt(e), p = st.cur.p, dx = x - p[p.length - 2], dy = y - p[p.length - 1];
        if (dx * dx + dy * dy < 16) return;
        if (p.length >= 800) return;
        p.push(x, y); redraw(); o.onLive && o.onLive(st.cur, false);
      });
      const up = () => { if (!st.cur) return; const s = st.cur; st.cur = null; o.onEnd && o.onEnd(s); };
      cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("lostpointercapture", () => { /* يكمل لو رجعت اللوحة */ });
      cv.style.touchAction = "none";
      function renderTools() {
        tools.innerHTML = ""; tools.hidden = !st.can;
        if (!st.can) return;
        COLORS.forEach((c, i) => tools.append(h("button", { class: "sk-c", type: "button", style: "--k:" + c, "aria-pressed": st.c === i ? "true" : "false", "aria-label": i === 5 ? "ممحاة" : "لون " + (i + 1), onclick: () => { st.c = i; if (i === 5) st.w = 2; renderTools(); } }, i === 5 ? "🧽" : "")));
        SIZES.forEach((s, i) => tools.append(h("button", { class: "sk-w", type: "button", "aria-pressed": st.w === i ? "true" : "false", "aria-label": "سماكة " + (i + 1), onclick: () => { st.w = i; renderTools(); } }, h("i", { style: `width:${4 + i * 5}px;height:${4 + i * 5}px` }))));
        tools.append(h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => { if (!st.strokes.length) return; st.strokes.pop(); redraw(); o.onUndo && o.onUndo(); } }, "↩️ تراجع"),
          h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => { st.strokes = []; redraw(); o.onClear && o.onClear(); } }, "🗑️ امسح"));
      }
      renderTools(); redraw();
      return {
        el, cv,
        get strokes() { return st.strokes; },
        set(strokes) { if (st.cur) return; st.strokes = strokes || []; redraw(); },
        setCan(v) { st.can = !!v; if (!v) st.cur = null; renderTools(); },
        reset() { st.strokes = []; st.cur = null; redraw(); }
      };
    }
    return { paint, board, COLORS };
  })();
  const drawWords = (d) => { const all = window.DRAWW || []; const pool = all.filter((x) => !d || x.d === d); return (pool.length ? pool : all); };
  const wordShow = (w) => String(w).split("|")[0];
  const wordHit = (w, guess) => { const g = norm(guess); return !!g && String(w).split("|").some((x) => norm(x) === g); };
  const wordNear = (w, guess) => { const g = norm(guess); return g.length >= 3 && String(w).split("|").some((x) => { const n = norm(x); return n !== g && n.length >= 3 && (n.includes(g) || g.includes(n)); }); };

  /* ---------- سوق الكوين ----------
     🪙 كوين غير النقاط: فايز كل لعبة الوحيد ياخذ كوين (وزيادة بالتاج والسلسلة). النقاط للترتيب بس.
     أنواع الأغراض (kind):
       now  = ينفّذ وقت الشراء (سرقة، صندوق الحظ، ضريبة)
       next = ينطبق على اللعبة الجاية بس، وينتقل لـ G.fx أول ما تبدأ (مضاعف، تجميد، قص الوقت...)
       keep = يبقى لين ينستخدم (درع، مرآة)
       count = ينجمع وينصرف داخل الأسئلة (50/50، تلميح، فرصة ثانية)
     المشتريات تنحفظ على الفريق نفسه (t.fx). الكتالوج مشترك مع غرفة الجوالات (J.SHOP). */
  const COIN_TOP = 1;
  const SHOP = [
    { id: "dbl", ic: "⚡", name: "مضاعف", cost: 2, kind: "next", desc: "نقاطكم في اللعبة الجاية ×2." },
    { id: "frz", ic: "🧊", name: "تجميد", cost: 2, kind: "next", target: true, atk: true, desc: "الخصم ياخذ نص نقاطه بس في اللعبة الجاية." },
    { id: "steal", ic: "🧲", name: "سرقة", cost: 3, kind: "now", target: true, atk: true, desc: "تاخذون 15% من نقاط الخصم على طول.", rname: "سرقة فوز", rdesc: "تاخذون فوز من الخصم على طول." },
    { id: "shield", ic: "🛡️", name: "درع", cost: 1, kind: "keep", desc: "يصد أول هجمة عليكم." },
    { id: "mirror", ic: "🪞", name: "مرآة", cost: 2, kind: "keep", desc: "أول هجمة عليكم ترتد على اللي سواها." },
    { id: "duel", ic: "🎯", name: "تحدّي مباشر", cost: 2, kind: "next", target: true, mine: true, desc: "اللي يجيب نقاط أكثر في اللعبة الجاية ياخذ 15% من نقاط الثاني.", rdesc: "اللي يجيب نقاط أكثر في اللعبة الجاية ياخذ فوز من الثاني." },
    { id: "luck", ic: "🎰", name: "صندوق الحظ", cost: 1, kind: "now", desc: "شي عشوائي: 🪙2، أو مضاعف، أو درع، أو… تجميد عليكم 😅" },
    { id: "ins", ic: "🧾", name: "تأمين", cost: 1, kind: "next", desc: "لو ما فزتوا باللعبة الجاية ترجع لكم 🪙2." },
    { id: "crown", ic: "👑", name: "تاج", cost: 3, kind: "next", desc: "لو فزتوا باللعبة الجاية تاخذون 🪙3 بدل 1.", rdesc: "لو فزتوا باللعبة الجاية تاخذون فوزين و🪙3." },
    { id: "swap", ic: "🔄", name: "تبديل", cost: 3, kind: "next", target: true, mine: true, atk: true, desc: "آخر اللعبة الجاية تتبادلون نقاطها مع الخصم." },
    { id: "pick", ic: "🎲", name: "اختيار اللعبة", cost: 1, kind: "now", room: true, desc: "في البطولة أنتم تختارون اللعبة الجاية." },
    { id: "tax", ic: "💸", name: "ضريبة", cost: 2, kind: "now", atk: true, desc: "المتصدر يعطي كل فريق 🪙1 من عنده." },
    { id: "cut", ic: "⏱️", name: "قص الوقت", cost: 1, kind: "next", target: true, atk: true, desc: "وقت الخصم ينقص 5 ثواني في أسئلته باللعبة الجاية." },
    { id: "fog", ic: "🌫️", name: "ضباب", cost: 2, kind: "next", target: true, atk: true, desc: "أسئلة الخصم تطلع مغبّشة أول 3 ثواني في اللعبة الجاية." },
    { id: "mix", ic: "🔀", name: "لخبطة", cost: 1, kind: "next", target: true, atk: true, desc: "خيارات الخصم تتحرك من مكانها وهو يجاوب في اللعبة الجاية." },
    { id: "mute", ic: "🙊", name: "إسكات", cost: 2, kind: "next", target: true, atk: true, desc: "أول نقاط يجيبها الخصم في اللعبة الجاية ما تنحسب." },
    { id: "half", ic: "✂️", name: "50/50", cost: 1, kind: "count", desc: "تحذفون خيارين غلط من سؤال فيه خيارات." },
    { id: "hint", ic: "🔍", name: "تلميح", cost: 1, kind: "count", desc: "يطلع لكم أول حرف من الجواب." },
    { id: "retry", ic: "⏩", name: "فرصة ثانية", cost: 2, kind: "count", desc: "لو غلطتوا في خيار تجاوبون مرة ثانية." },
    { id: "spy", ic: "👀", name: "تجسس", cost: 1, kind: "keep", room: true, desc: "تشوفون وش اشترت الفرق الثانية لين تخلص اللعبة الجاية." }
  ];
  const ITEM = Object.fromEntries(SHOP.map((x) => [x.id, x]));
  const NEXT = SHOP.filter((x) => x.kind === "next").map((x) => x.id);
  // السعر: الأساس + 1 عن كل مرة انشرى (لين +3)، وعرض اليوم ينقص 1
  const shopPrice = (it, bought, deal) => Math.max(1, it.cost + Math.min(3, (bought || {})[it.id] || 0) - (deal === it.id ? 1 : 0));
  // إعلان كبير بنص الشاشة لما أحد يشتري أو يخرّب
  let annT;
  function announce(msg) {
    let el = document.getElementById("shopAnn");
    if (!el) { el = h("div", { id: "shopAnn", class: "shop-ann", role: "status" }); document.body.append(el); }
    el.textContent = msg; el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    try { sfx.boom ? sfx.boom() : sfx.win(); } catch (e) { /* no sound */ }
    clearTimeout(annT); annT = setTimeout(() => el.classList.remove("show"), 2600);
  }

  const SS = { bought: store.get("shopBought", {}), deal: store.get("shopDeal", null), last: store.get("shopLast", null) };
  const saveShop = () => { store.set("shopBought", SS.bought); store.set("shopDeal", SS.deal); store.set("shopLast", SS.last); };
  const tfx = (i) => (S.teams[i].fx = S.teams[i].fx || {});
  const coins = (i) => S.teams[i].coins || 0;
  const giveCoins = (i, n) => { S.teams[i].coins = Math.max(0, coins(i) + n); };
  // تأثيرات الفريق: داخل اللعبة اللي شغالة الحين، وبرّاها اللي بتنطبق على الجاية
  function fxOf(i) {
    const p = (S.teams[i] || {}).fx || {}, a = G.def && G.fx ? G.fx[i] || {} : p, o = {};
    NEXT.forEach((k) => { if (a[k] != null && a[k] !== false) o[k] = a[k]; });
    ["shield", "mirror"].forEach((k) => { if (p[k]) o[k] = true; });
    ["half", "hint", "retry"].forEach((k) => { if (p[k]) o[k] = p[k]; });
    return o;
  }
  function fxIcons(i) { const f = fxOf(i); return Object.keys(f).map((k) => ITEM[k].ic + (typeof f[k] === "number" && ["half", "hint", "retry"].includes(k) && f[k] > 1 ? f[k] : "")).join(""); }
  function fxTitle(i) { const f = fxOf(i); return Object.keys(f).map((k) => ITEM[k].name).join(" · "); }
  // تبدأ لعبة: أغراض «الجاية» تنتقل للعبة الحالية
  function armFx() {
    G.fx = S.teams.map((t) => { const f = t.fx || {}, a = {}; NEXT.forEach((k) => { if (f[k] != null && f[k] !== false) { a[k] = f[k]; delete f[k]; } }); return a; });
    G.gain = S.teams.map(() => 0);
    save();
  }
  const turnFx = (k) => (G.fx && S.turn != null && G.fx[S.turn] && G.fx[S.turn][k] ? S.turn : null);
  const useCount = (i, k) => { const f = tfx(i); if (!f[k]) return false; f[k]--; if (!f[k]) delete f[k]; save(); renderScores(); return true; };
  // هجمة على فريق: المرآة ترجعها، والدرع يصدها. ترجع مين انصاب فعلاً (أو null)
  function attack(from, to, it) {
    const f = tfx(to);
    if (f.mirror) { delete f.mirror; save(); announce("🪞 مرآة " + S.teams[to].name + " رجّعت " + it.name + " على " + S.teams[from].name + "!"); return from; }
    if (f.shield) { delete f.shield; save(); announce("🛡️ درع " + S.teams[to].name + " صد " + it.name + " " + S.teams[from].name + "!"); return null; }
    return to;
  }
  const leader = () => { const top = Math.max(...S.teams.map((t) => t.score)), w = S.teams.map((_, i) => i).filter((i) => S.teams[i].score === top); return w.length === 1 ? w[0] : null; };
  function buy(i, it, j) {
    const t = S.teams[i], price = shopPrice(it, SS.bought, SS.deal);
    if (coins(i) < price) return false;
    if (it.target && (j == null || j === i || !S.teams[j])) return false;
    giveCoins(i, -price);
    SS.bought[it.id] = (SS.bought[it.id] || 0) + 1; saveShop();
    const me = t.name;
    if (it.id === "luck") {
      const r = Math.random();
      if (r < 0.3) { giveCoins(i, 2); announce("🎰 " + me + " طلع لهم 🪙2!"); }
      else if (r < 0.55) { tfx(i).dbl = true; announce("🎰 " + me + " طلع لهم ⚡ مضاعف!"); }
      else if (r < 0.75) { tfx(i).shield = true; announce("🎰 " + me + " طلع لهم 🛡️ درع!"); }
      else { tfx(i).frz = true; announce("🎰 " + me + " طلع لهم 🧊 تجميد على أنفسهم 😅"); }
    } else if (it.id === "tax") {
      const L = leader();
      if (L == null || L === i) { giveCoins(i, price); SS.bought.tax--; saveShop(); toast("ما فيه متصدر واحد غيركم"); return false; }
      const hit = attack(i, L, it);
      if (hit != null) { let paid = 0; S.teams.forEach((_, k) => { if (k !== hit && coins(hit) > 0) { giveCoins(hit, -1); giveCoins(k, 1); paid++; } }); announce("💸 " + S.teams[hit].name + " دفعوا ضريبة: 🪙" + paid); }
    } else if (it.atk && it.target) {
      const hit = attack(i, j, it);
      if (hit != null) {
        const o = S.teams[hit];
        if (it.id === "steal") { const thief = hit === i ? j : i, n = Math.max(10, Math.round(o.score * 0.15 / 10) * 10); const m = Math.min(n, Math.max(0, o.score)); o.score -= m; S.teams[thief].score += m; announce("🧲 " + S.teams[thief].name + " سرقوا " + m + " نقطة من " + o.name + "!"); }
        else if (it.id === "swap") { tfx(hit === i ? j : i).swap = hit; announce("🔄 " + S.teams[hit === i ? j : i].name + " بيتبادلون نقاط اللعبة الجاية مع " + o.name); }
        else { tfx(hit)[it.id] = true; announce(it.ic + " " + o.name + ": " + it.name + " في اللعبة الجاية!"); }
      }
    } else if (it.target) { tfx(i)[it.id] = j; announce(it.ic + " " + me + " تحدّوا " + S.teams[j].name + "!"); }
    else if (it.kind === "count") { tfx(i)[it.id] = (tfx(i)[it.id] || 0) + 1; toast(it.ic + " " + me + " اشتروا " + it.name); }
    else { tfx(i)[it.id] = true; toast(it.ic + " " + me + " اشتروا " + it.name); }
    save(); sfx.click(); renderScores();
    return true;
  }
  // نهاية لعبة (مرة وحدة): التبديل، التحدي، الفايز، التاج، التأمين، السلسلة، وعرض جديد
  function endGameFx() {
    if (!G.def || G.coinDone || !G.gain) return null;
    G.coinDone = true;
    const gain = G.gain, fx = G.fx || [], notes = [];
    fx.forEach((f, i) => {
      if (f.swap != null && S.teams[f.swap]) { const j = f.swap, d = gain[j] - gain[i]; S.teams[i].score += d; S.teams[j].score -= d; [gain[i], gain[j]] = [gain[j], gain[i]]; notes.push("🔄 " + S.teams[i].name + " و" + S.teams[j].name + " تبادلوا نقاط اللعبة"); }
    });
    fx.forEach((f, i) => {
      if (f.duel != null && S.teams[f.duel] && gain[i] !== gain[f.duel]) {
        const w = gain[i] > gain[f.duel] ? i : f.duel, l = w === i ? f.duel : i, n = Math.max(10, Math.round(S.teams[l].score * 0.15 / 10) * 10), m = Math.min(n, Math.max(0, S.teams[l].score));
        S.teams[l].score -= m; S.teams[w].score += m; notes.push("🎯 " + S.teams[w].name + " كسبوا التحدي وأخذوا " + m + " من " + S.teams[l].name);
      }
    });
    const top = Math.max(0, ...gain), who = gain.map((v, i) => i).filter((i) => top > 0 && gain[i] === top), win = who.length === 1 ? who[0] : null;
    if (win != null) {
      let c = COIN_TOP;
      if (fx[win] && fx[win].crown) { c = 3; notes.push("👑 التاج: " + S.teams[win].name + " ياخذون 🪙3"); }
      if (SS.last === win) { c++; notes.push("🔥 " + S.teams[win].name + " فازوا مرتين ورا بعض: 🪙 زيادة"); }
      giveCoins(win, c); notes.unshift("🪙 " + S.teams[win].name + " فازوا باللعبة: +" + c);
    }
    SS.last = win;
    fx.forEach((f, i) => { if (f.ins && i !== win) { giveCoins(i, 2); notes.push("🧾 تأمين " + S.teams[i].name + ": رجعت لهم 🪙2"); } });
    const pool = SHOP.filter((x) => !x.room);
    SS.deal = pool[Math.floor(Math.random() * pool.length)].id; saveShop();
    save(); renderScores();
    return notes;
  }
  let shopTeam = 0;
  function openShop() {
    let aim = null;
    if (!S.teams[shopTeam]) shopTeam = 0;
    const draw = (card) => {
      card.innerHTML = "";
      const i = shopTeam, t = S.teams[i], deal = SS.deal && ITEM[SS.deal];
      const items = SHOP.filter((x) => !x.room).map((it) => {
        const price = shopPrice(it, SS.bought, SS.deal), f = t.fx || {};
        const owned = it.kind === "keep" ? f[it.id] : it.kind === "next" && !it.target ? f[it.id] : it.mine ? f[it.id] != null : false;
        const targets = it.target ? S.teams.map((_, k) => k).filter((k) => k !== i) : [];
        const ok = coins(i) >= price && !owned && (!it.target || targets.length);
        return h("button", { class: "shop-item" + (aim === it.id ? " on" : "") + (SS.deal === it.id ? " deal" : ""), type: "button", disabled: !ok || null, title: it.desc,
          onclick: () => { if (it.target) { aim = aim === it.id ? null : it.id; draw(card); } else if (buy(i, it)) draw(card); } },
          h("span", { class: "si-ic", "aria-hidden": "true" }, it.ic), h("b", {}, it.name), h("span", { class: "num si-cost" }, "🪙" + price),
          owned ? h("small", { class: "muted" }, "عندكم") : null);
      });
      const aimIt = aim && ITEM[aim];
      card.append(closeX(), h("div", { class: "shop" },
        h("h2", {}, "🛒 السوق"),
        h("p", { class: "muted", style: "margin:0" }, "فايز كل لعبة ياخذ 🪙. اصرفوها هنا، ونقاطكم ما تنقص. الأسعار تغلى كل ما انشرى الغرض."),
        deal ? h("p", { class: "notice", style: "margin:0" }, "🎁 عرض اليوم: " + deal.ic + " " + deal.name + " بـ🪙" + shopPrice(deal, SS.bought, SS.deal)) : null,
        h("div", { class: "chips shop-tabs", role: "tablist" }, S.teams.map((x, k) => h("button", { class: "cat-chip", type: "button", role: "tab", "aria-pressed": k === i ? "true" : "false", style: `--c:${tc(k)}`, onclick: () => { shopTeam = k; aim = null; draw(card); } }, (x.name || "فريق " + (k + 1)) + " 🪙" + coins(k)))),
        h("div", { class: "shop-team", style: `--c:${tc(i)}` },
          h("div", { class: "shop-head" }, h("b", {}, t.name), fxIcons(i) ? h("span", { title: fxTitle(i) }, fxIcons(i)) : null, h("span", { class: "num shop-bal" }, "🪙" + coins(i), h("small", { class: "muted" }, " · " + t.score + " نقطة"))),
          h("div", { class: "shop-items" }, items),
          aimIt ? h("div", { class: "shop-aim" }, h("span", { class: "muted" }, aimIt.ic + " " + aimIt.name + " على مين؟"),
            S.teams.map((_, k) => k).filter((k) => k !== i).map((k) => h("button", { class: "btn btn-soft btn-sm", type: "button", style: `color:${tc(k)}`, onclick: () => { if (buy(i, aimIt, k)) { aim = null; draw(card); } } }, S.teams[k].name))) : null,
          aimIt ? h("p", { class: "muted", style: "margin:0;font-size:.9rem" }, aimIt.desc) : null),
        h("details", { class: "shop-help" }, h("summary", {}, "وش يسوي كل غرض؟"), h("ul", {}, SHOP.filter((x) => !x.room).map((x) => h("li", {}, x.ic + " ", h("b", {}, x.name), ": " + x.desc)))),
        h("div", { class: "q-row", style: "justify-content:center" }, h("button", { class: "btn btn-gold", type: "button", "data-focus": true, onclick: closeModal }, "خلصنا"))));
    };
    openModal(draw, { dismiss: true });
  }
  if ($("#openShop")) $("#openShop").onclick = openShop;
  if ($("#openShop2")) $("#openShop2").onclick = openShop;

  /* أدوات السوق داخل السؤال: تشتغل على الفريق اللي عليه الدور (S.turn).
     el: صندوق الخيارات أو null. mc: { opts, ci, a } أو { a } لسؤال مفتوح. */
  function questionFx(el, mc, qEl) {
    const out = h("div", { class: "q-row qfx" });
    const fog = turnFx("fog");
    if (fog != null) { [qEl, el].forEach((x) => x && x.classList.add("fog")); setTimeout(() => [qEl, el].forEach((x) => x && x.classList.remove("fog")), 3000); out.append(h("span", { class: "tag" }, "🌫️ ضباب على " + S.teams[fog].name)); }
    if (el && turnFx("mix") != null) {
      const btns = [...el.children]; let n = 0;
      const shuf = () => { if (!el.isConnected || n++ > 40 || btns.every((b) => b.disabled)) return; shuffle(btns.map((_, k) => k)).forEach((o, k) => (btns[k].style.order = o)); setTimeout(shuf, 1300); };
      setTimeout(shuf, 600); out.append(h("span", { class: "tag" }, "🔀 لخبطة"));
    }
    const i = S.turn, f = i != null && S.teams[i] && S.teams[i].fx || {};
    if (i != null && el && mc && mc.ci != null && f.half && mc.opts.length > 2) out.append(h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: (e) => {
      if (!useCount(i, "half")) return; e.currentTarget.remove();
      shuffle(mc.opts.map((_, k) => k).filter((k) => k !== mc.ci)).slice(0, 2).forEach((k) => { const b = el.children[k]; if (b) { b.disabled = true; b.style.visibility = "hidden"; } });
    } }, "✂️ 50/50 (" + f.half + ")"));
    if (i != null && mc && mc.a && f.hint) out.append(h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: (e) => {
      if (!useCount(i, "hint")) return; e.currentTarget.replaceWith(h("span", { class: "tag" }, "🔍 أول حرف: " + String(mc.a).trim().charAt(0)));
    } }, "🔍 تلميح (" + f.hint + ")"));
    return out.children.length ? out : null;
  }

  /* ---------- home ---------- */
  function renderTeams() {
    const box = $("#teamsList"); box.innerHTML = "";
    S.teams.forEach((t, i) => {
      const inp = h("input", { id: "team-name-" + i, value: t.name, maxlength: "18", placeholder: "اكتبوا اسم الفريق " + (i + 1), autocomplete: "off", "aria-label": "اسم الفريق " + (i + 1) });
      const card = h("div", { class: "team-card" + (t.name.trim() ? "" : " empty"), style: `--c:${tc(i)}` }, inp);
      inp.addEventListener("input", () => { S.teams[i].name = inp.value.trim(); card.classList.toggle("empty", !S.teams[i].name); card.classList.remove("need"); save(); renderScores(); });
      box.append(card);
      if (S.teams.length > 2) card.append(h("button", { class: "icon-btn", type: "button", "aria-label": "احذف الفريق " + (i + 1), html: ICON.trash, onclick: () => { S.teams.splice(i, 1); save(); renderTeams(); renderScores(); } }));
    });
    if (S.teams.length < 4) box.append(h("button", { class: "add-team", type: "button", onclick: () => { S.teams.push({ name: "", score: 0 }); save(); renderTeams(); renderScores(); } }, "+ أضف فريق"));
  }
  /* Shared category picker (single screen + phones lobby).
     o: { sel:Set, cats:[{id,name,g}], readonly, custom, onChange(Set), onEdit(id|null), count(id) } */
  const GROUP_LOOK = {
    sport: ["#e8b65f", '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z"/>'],
    fun: ["#e8b65f", '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M10 9.8v5.4l4.6-2.7z"/><path d="M8 3.5l2.5 2.5M16 3.5L13.5 6"/>'],
    culture: ["#e8b65f", '<path d="M4 5.5c3-1.4 5.6-1.2 8 .6 2.4-1.8 5-2 8-.6v13c-3-1.4-5.6-1.2-8 .6-2.4-1.8-5-2-8-.6z"/><path d="M12 6.1v13"/>'],
    sci: ["#e8b65f", '<circle cx="12" cy="12" r="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>'],
    life: ["#e8b65f", '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V19h12V9.5"/><path d="M10 19v-5h4v5"/>'],
    majlis: ["#e8b65f", '<path d="M6 9h10v5a5 5 0 01-10 0z"/><path d="M16 10.5h1.5a2 2 0 010 4H16"/><path d="M9 3.5c0 1.2 1 1.2 1 2.5M12.5 3.5c0 1.2 1 1.2 1 2.5"/>'],
    custom: ["#e8b65f", '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>']
  };
  const DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  let pkQuery = "";
  function catPicker(o) {
    const sel = new Set(o.sel), count = o.count || ((id) => (QB[id] || []).length);
    const valid = o.cats.filter((c) => count(c.id));
    const chipEls = new Map();
    let rndN = store.get("rndN", 6), busy = false;
    const commit = (s) => { if (!o.readonly) o.onChange(new Set(s)); };
    const pickedIn = (list) => list.filter((c) => sel.has(c.id));

    // meter
    const n = pickedIn(o.cats).length, total = o.cats.length, qs = pickedIn(o.cats).reduce((a, c) => a + count(c.id), 0);
    const C = 2 * Math.PI * 26, frac = total ? n / total : 0;
    const meter = h("div", { class: "pk-meter" },
      h("div", { class: "pk-ring", html: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" class="trk"/><circle cx="32" cy="32" r="26" class="val" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg><b class="num">${n}</b>` }),
      h("div", {}, h("strong", {}, n ? (n === total ? "كل الأقسام" : n + " من " + total + " قسم") : "ما فيه أقسام"),
        h("span", { class: "muted" }, n ? "تقريباً " + qs + " سؤال جاهز" : "اختاروا أقسام أو خلوها عشوائية")));

    // roll animation then commit
    function roll(final) {
      if (busy) return; busy = true;
      const ids = valid.map((c) => c.id); let k = 0;
      const tmr = setInterval(() => {
        chipEls.forEach((el) => el.classList.remove("rolling"));
        shuffle(ids).slice(0, final.size).forEach((id) => chipEls.get(id) && chipEls.get(id).classList.add("rolling"));
        sfx.tick();
        if (++k >= 10) { clearInterval(tmr); chipEls.forEach((el) => el.classList.remove("rolling")); sfx.good(); busy = false; commit(final); }
      }, 75);
    }
    const randomN = () => roll(new Set(shuffle(valid).slice(0, rndN).map((c) => c.id)));

    const tools = o.readonly ? h("span", { class: "pk-ro muted" }, "المضيف يختار الأقسام") : h("div", { class: "pk-tools" },
      h("div", { class: "pk-dice" },
        h("button", { class: "btn btn-gold btn-sm pk-roll", type: "button", onclick: (e) => { e.currentTarget.classList.add("spin"); randomN(); } }, h("span", { class: "ic", html: DICE }), "عشوائية"),
        h("div", { class: "pk-n", role: "group", "aria-label": "كم قسم عشوائي" }, [3, 6, 9].map((v) =>
          h("button", { type: "button", "aria-pressed": v === rndN ? "true" : "false", onclick: (e) => { rndN = v; store.set("rndN", v); e.currentTarget.parentNode.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === e.currentTarget ? "true" : "false")); } }, v)))),
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => commit(valid.map((c) => c.id)) }, "الكل"),
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => commit(o.cats.filter((c) => !sel.has(c.id) && count(c.id)).map((c) => c.id)) }, "اعكس"),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => commit([]) }, "مسح"));

    // كل الأقسام في شبكة وحدة بدون مجموعات، مع بحث
    const icon = (id) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(window.CAT_ICON || {})[id] || (window.CAT_ICON || {})._custom || ""}</svg>`;
    const grid = h("div", { class: "chips tiles flat" });
    const empty = h("p", { class: "muted pk-empty", hidden: true }, "ما فيه قسم بهذا الاسم.");
    const all = [...o.cats.filter((c) => c.g !== "custom"), ...(o.custom ? o.cats.filter((c) => c.g === "custom") : [])];
    all.forEach((c) => {
      const el = h("button", { class: "cat-chip cat-tile", type: "button", "data-name": norm(c.name), "aria-pressed": sel.has(c.id) ? "true" : "false", disabled: o.readonly || !count(c.id),
        onclick: () => { sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); sfx.click(); commit(sel); } },
        h("span", { class: "ti-ic", html: icon(c.id) }), h("span", { class: "ti-nm" }, c.name), h("span", { class: "ck", html: CHECK }));
      chipEls.set(c.id, el); grid.append(el);
      if (c.g === "custom" && o.onEdit && !o.readonly) grid.append(h("button", { class: "cat-chip add", type: "button", "data-name": norm(c.name), "aria-label": "عدّل قسم " + c.name, onclick: () => o.onEdit(c.id) }, "تعديل " + c.name));
    });
    if (o.custom && o.onEdit && !o.readonly) grid.append(h("button", { class: "cat-chip add", type: "button", "data-keep": "1", onclick: () => o.onEdit(null) }, "+ قسم من عندك"));
    const filter = (q) => {
      const v = norm(q); let shown = 0;
      grid.querySelectorAll("button").forEach((b) => { const ok = !v || b.dataset.keep || (b.dataset.name || "").includes(v); b.hidden = !ok; if (ok && !b.dataset.keep) shown++; });
      empty.hidden = shown > 0;
    };
    const search = h("input", { class: "input pk-search", type: "search", id: "cat-search-" + (o.readonly ? "ro" : "rw"), placeholder: "دوّر قسم: كورة، أفلام، شعر…", "aria-label": "ابحث عن قسم", value: pkQuery,
      oninput: (e) => { pkQuery = e.target.value; filter(pkQuery); } });
    filter(pkQuery);
    return h("div", { class: "picker" + (o.readonly ? " ro" : "") }, h("div", { class: "pk-bar" }, meter, tools), h("div", { class: "pk-find" }, search), grid, empty);
  }

  function renderCats() {
    const box = $("#groups"); box.innerHTML = "";
    box.append(catPicker({ sel: S.sel, cats: allCats(), custom: true, count: (id) => catQs(id).length,
      onChange: (s) => { S.sel = s; save(); renderCats(); }, onEdit: editCustom }));
  }
  $("#resetScores").onclick = () => { S.teams.forEach((t) => { t.score = 0; delete t.fx; delete t.coins; }); SS.bought = {}; SS.deal = null; SS.last = null; saveShop(); S.used.clear(); store.set("used2", []); save(); renderScores(); toast("تصفّرت النقاط"); };

  function editCustom(id) {
    const existing = S.custom.find((c) => c.id === id);
    const rows = existing ? existing.qs.map((q) => [...q]) : [[1, "", ""], [2, "", ""], [3, "", ""]];
    openModal((card) => {
      const name = h("input", { class: "input", id: "custom-name", value: existing ? existing.name : "", maxlength: "24", placeholder: "مثلاً: سوالف العائلة" });
      const list = h("div", { class: "qrows" });
      const err = h("p", { class: "err", role: "alert" });
      const drawRows = () => {
        list.innerHTML = "";
        rows.forEach((r, i) => {
          const q = h("input", { class: "input", id: "cq-" + i, value: r[1], placeholder: "السؤال", "aria-label": "السؤال " + (i + 1) });
          const a = h("input", { class: "input", id: "ca-" + i, value: r[2], placeholder: "الإجابة", "aria-label": "إجابة السؤال " + (i + 1) });
          const l = h("select", { id: "cl-" + i, "aria-label": "صعوبة السؤال " + (i + 1) }, ...[[1, "سهل · 200"], [2, "متوسط · 400"], [3, "صعب · 600"]].map(([v, t]) => h("option", { value: v, selected: r[0] === v }, t)));
          q.oninput = () => (r[1] = q.value); a.oninput = () => (r[2] = a.value); l.onchange = () => (r[0] = +l.value);
          list.append(h("div", { class: "qrow" }, q, a, l, h("button", { class: "icon-btn", type: "button", "aria-label": "احذف السؤال " + (i + 1), html: ICON.trash, onclick: () => { rows.splice(i, 1); drawRows(); } })));
        });
      };
      drawRows();
      let delArmed = false;
      card.append(closeX(),
        h("h2", { style: "font-size:2rem;margin-bottom:16px" }, existing ? "عدّل القسم" : "قسم جديد"),
        h("div", { class: "field", style: "margin-bottom:16px" }, h("label", { for: "custom-name" }, "اسم القسم"), name),
        h("p", { class: "muted", style: "margin-bottom:10px;font-size:.92rem" }, "اكتب الأسئلة وأجوبتها. لوحة الفئات تبي 6 أسئلة: 2 من كل صعوبة."),
        list,
        h("div", { class: "q-row", style: "margin-top:12px" }, h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => { rows.push([1, "", ""]); drawRows(); list.lastChild.querySelector("input").focus(); } }, "+ سؤال")),
        err,
        h("div", { class: "q-row split", style: "margin-top:18px" },
          existing ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: (e) => {
            if (!delArmed) { delArmed = true; e.currentTarget.textContent = "اضغط مرة ثانية للحذف"; return; }
            S.custom = S.custom.filter((c) => c.id !== id); S.sel.delete(id); save(); closeModal(); renderCats(); toast("انحذف القسم");
          } }, "احذف القسم") : h("span"),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => {
            const qs = rows.filter((r) => r[1].trim() && r[2].trim()).map((r) => [r[0], r[1].trim(), r[2].trim()]);
            if (!name.value.trim()) { err.textContent = "اكتب اسم القسم."; name.focus(); return; }
            if (!qs.length) { err.textContent = "اكتب سؤال واحد على الأقل مع جوابه."; return; }
            if (existing) { existing.name = name.value.trim(); existing.qs = qs; }
            else { const nid = "c_" + Date.now(); S.custom.push({ id: nid, name: name.value.trim(), qs }); S.sel.add(nid); }
            save(); closeModal(); renderCats(); toast("انحفظ القسم");
          } }, "احفظ القسم")));
    }, { dismiss: true });
  }

  const GAMES = [
    { id: "board", name: "لوحة الفئات", c: "var(--gold)", desc: "6 أقسام وأسئلة بـ200 و400 و600، ولكل فريق 3 وسائل مساعدة.", tags: ["2-4 فرق", "أسئلة وأجوبة"], start: startBoard },
    { id: "ten", name: "تحدي 10", c: "var(--teal)", desc: "اذكروا 10 إجابات لموضوع. بعد 3 أغلاط يسرق الخصم الجولة.", tags: ["2-4 فرق", "قوائم"], start: startTen },
    { id: "hex", name: "خلية الحروف", c: "var(--sky)", desc: "جاوب على الحرف وخذ خليته. أول فريق يوصّل طرف بطرف يفوز.", tags: ["فريقين", "حروف"], start: startHex },
    { id: "bomb", name: "القنبلة", c: "var(--coral)", desc: "جاوب ومرّر الجوال. اللي تنفجر عنده القنبلة يخسر.", tags: ["لاعبين أفراد"], fresh: true, start: startBomb },
    { id: "ladder", name: "السلّم", c: "var(--teal)", desc: "كل جواب صح يطلعك درجة. تكمل ولا تحفظ؟ الغلط يطيّحك.", tags: ["2-4 فرق"], fresh: true, start: startLadder },
    { id: "survive", name: "البقاء", c: "var(--coral)", desc: "اللي يغلط يطلع، والأسئلة تصعب. آخر فريق باقي يفوز.", tags: ["2-4 فرق", "إقصاء"], fresh: true, start: startSurvive },
    { id: "pyramid", name: "الهرم", c: "var(--sky)", desc: "7 مراحل ووقت واحد للكل. اللي بالقمة لحاله آخر الوقت يفوز.", tags: ["2-4 فرق", "سباق"], fresh: true, start: startPyramid },
    { id: "story", name: "ركّز معي", c: "var(--sky)", desc: "قصة من كتب التراث تقرونها في 3 دقائق، بعدها 3 أسئلة عنها.", tags: ["2-4 فرق", "تركيز"], fresh: true, start: startStory },
    { id: "map", name: "سيطر على الخريطة", c: "var(--coral)", desc: "كل جواب صح يعطيكم منطقة، وتقدرون تهاجمون أرض الخصم.", tags: ["2-4 فرق", "استراتيجية", "صعبة"], fresh: true, start: () => startMap() },
    { id: "odd", name: "مين الدخيل؟", c: "var(--teal)", desc: "كلكم نفس السؤال إلا واحد، وهو نفسه ما يدري. جاوبوا بالسر واكشفوه.", tags: ["3-12 لاعب", "خداع وكشف"], fresh: true, start: startOdd },
    { id: "split", name: "تقاسم ولا تخون؟", c: "var(--gold)", desc: "اثنين يجمعون كنز مع بعض، وبعدين كل واحد يقرر بالسر: يقاسم ولا ياخذه كله؟ والباقين يتوقعون وش بيصير.", tags: ["3-12 لاعب", "ثقة وخيانة"], fresh: true, start: startSplit },
    { id: "mix", name: "الخلطة", c: "var(--gold)", desc: "9 جولات: جولتين أسئلة ثم تحدي، والأسئلة تصعب مع الوقت.", tags: ["2-4 فرق", "أسئلة + تحديات"], fresh: true, start: startMix },
    { id: "where", name: "وين هذا؟", c: "var(--sky)", desc: "صورة مكان مشهور تنكشف شوي شوي. عرفتوه بدري؟ 500 نقطة. تأخرتوا؟ تنزل لين 100.", tags: ["2-4 فرق", "صور"], fresh: true, start: startWhere },
    { id: "draw", name: "ارسم وخمّن", c: "var(--coral)", desc: "واحد يرسم كلمة سرية في 60 ثانية، وفريقه يخمّن. كل ما عرفوها أسرع زادت النقاط.", tags: ["2-4 فرق", "رسم"], fresh: true, start: startDraw },
    { id: "mini", name: "تحديات سريعة", c: "var(--teal)", desc: "ألعاب مهارة بدون أسئلة: سرعة، ذاكرة، تركيز. الأفضل ياخذ الجولة.", tags: ["2-4 فرق", "مهارة"], fresh: true, start: () => startMini(null) }
  ];
  /* كل لعبة مرة وحدة في الجلسة: المفاتيح "g:<لعبة>" و"m:<تحدي سريع>" و"s:<جولة شاشة>".
     تنحسب لما توصل النتيجة، وزر «جلسة جديدة» يفتح الكل. الغرفة لها قائمتها في online.js. */
  const PLAYED_MSG = "لعبتوها هالجلسة. اختاروا غيرها أو ابدأوا جلسة جديدة";
  const played = new Set(store.get("played", []));
  const isPlayed = (k) => {
    if (k === "g:mini") return !!window.MINI && MINI.LIST.every((m) => played.has("m:" + m.id));
    return played.has(k);
  };
  const playedTag = (k) => (isPlayed(k) ? h("span", { class: "tag done" }, "لعبتوها ✓") : null);
  const playedCls = (k) => (isPlayed(k) ? " played" : "");
  function renderPlayed() { renderGames(); renderScreens(); renderMinis(); renderSession(); }
  function markPlayed(k) { if (played.has(k)) return; played.add(k); store.set("played", [...played]); renderPlayed(); }
  function newSession() { played.clear(); store.set("played", []); renderPlayed(); toast("جلسة جديدة: كل الألعاب انفتحت"); }
  const sessionBar = (n, onNew) => h("div", { class: "session-bar" },
    h("span", {}, "كل لعبة تنلعب مرة وحدة في الجلسة. لعبتوا ", h("b", { class: "num" }, n), "."),
    onNew ? h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: onNew }, "جلسة جديدة") : null);
  function renderSession() {
    const box = $("#sessionBar"); if (!box) return;
    box.innerHTML = ""; if (played.size) box.append(sessionBar(played.size, newSession));
  }
  function renderMinis() {
    const box = $("#miniList"); if (!box || !window.MINI) return;
    box.innerHTML = "";
    const def = GAMES.find((g) => g.id === "mini");
    MINI.LIST.forEach((m) => box.append(h("button", { class: "mini-card" + playedCls("m:" + m.id), type: "button", style: `--mc:${m.c}`, onclick: () => { openGame(Object.assign({}, def, { start: () => startMini(m.id) }), "m:" + m.id); } },
      h("span", { class: "mi", html: MINI.icon(m.id, 24) }), playedTag("m:" + m.id) || h("span", { class: "tag" }, m.unit), h("h3", {}, m.name), h("p", {}, m.rule))));
    box.append(h("button", { class: "mini-card rand", type: "button", onclick: () => openGame(def) },
      h("span", { class: "mi", html: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/></svg>' }),
      h("h3", {}, "جولة منوّعة"), h("p", {}, "اختاروا التحديات أو خلوها عشوائية.")));
  }
  function renderGames() {
    const box = $("#gamesList"); box.innerHTML = "";
    const SUITS = [["♠", "#1f3a2c"], ["♥", "#a07a2c"], ["♦", "#a07a2c"], ["♣", "#1f3a2c"]];
    GAMES.forEach((g, i) => box.append(h("button", { class: "game-card" + playedCls("g:" + g.id), type: "button", "data-s": SUITS[i % 4][0], style: `--c:${g.c};--suit:${SUITS[i % 4][1]}`, onclick: () => openGame(g) },
      h("div", { class: "art", html: ART[g.id]() }),
      h("div", { class: "body" }, h("h3", {}, g.name), h("p", {}, g.desc),
        h("div", { class: "meta" }, playedTag("g:" + g.id), g.fresh && !isPlayed("g:" + g.id) ? h("span", { class: "tag new" }, "لعبة جديدة") : null, ...g.tags.map((t) => h("span", { class: "tag" }, t)))))));
  }
  function heroHex() {
    const box = $("#heroHex"), rows = 4, cols = 5;
    if (!box) return;
    const L = ["ج", "م", "ع", "ة", "س", "ر", "ق", "ل", "ب", "ن", "ف", "ك", "ه", "د", "ط", "ي", "ح", "ش", "ز", "و"];
    const A = { "1,0": 0, "1,1": 1, "1,2": 2, "2,2": 3, "2,3": 4, "1,4": 5 }, B = { "0,3": 0, "1,3": 1, "2,4": 2, "3,3": 3 };
    let k = 0;
    hexLayout(box, rows, cols, (r, c, el) => {
      const key = r + "," + c, cls = key in A ? "a" : key in B ? "b" : "";
      el.className = "hex " + cls;
      if (cls) el.style.setProperty("--d", (cls === "a" ? A[key] * 0.35 : 0.2 + B[key] * 0.35) + "s");
      el.append(h("span", {}, L[k++ % L.length]));
    }, "div");
  }
  function hexLayout(box, rows, cols, each, tag) {
    const H = 1.1547, tw = cols + 0.5, th = (rows - 1) * 0.75 * H + H;
    box.innerHTML = ""; box.style.aspectRatio = `${tw} / ${th}`;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const el = document.createElement(tag || "div");
      el.style.left = ((c + (r % 2 ? 0.5 : 0)) / tw * 100) + "%";
      el.style.top = (r * 0.75 * H / th * 100) + "%";
      el.style.width = (1 / tw * 100) + "%";
      el.style.height = (H / th * 100) + "%";
      each(r, c, el); box.append(el);
    }
  }

  /* ---------- stage ---------- */
  let G = {};
  const body = () => $("#stageBody");
  // ألعاب الأفراد (القنبلة، مين الدخيل، تقاسم ولا تخون) ما تحتاج أسماء فرق
  const SOLO_GAMES = ["bomb", "odd", "split"];
  function namesMissing() {
    const miss = S.teams.map((t, i) => i).filter((i) => !(S.teams[i].name || "").trim());
    if (!miss.length) return false;
    renderTeams();
    miss.forEach((i) => { const c = document.getElementById("team-name-" + i); if (c) c.parentElement.classList.add("need"); });
    const first = document.getElementById("team-name-" + miss[0]);
    $("#teams").scrollIntoView({ behavior: "smooth", block: "start" });
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 400);
    toast("اكتبوا اسم كل فريق قبل ما تبدأون");
    return true;
  }
  function openGame(g, key) {
    if (isPlayed(key || "g:" + g.id)) return toast(PLAYED_MSG);
    if (!SOLO_GAMES.includes(g.id) && namesMissing()) return;
    sfx.click();
    G = { def: g }; armFx();
    const st = $("#stage");
    st.style.setProperty("--c", g.c);
    $("#stageTitle").textContent = g.name;
    st.hidden = false; st.scrollTop = 0;
    document.body.style.overflow = "hidden";
    g.start();
    renderScores();
  }
  function exitGame() {
    stopTimers(); if (G.cleanup) G.cleanup();
    const notes = endGameFx(); if (notes && notes.length) announce(notes.join(" · "));
    $("#modal").hidden = true; modalOpts = {};
    $("#stage").hidden = true; document.body.style.overflow = "";
    S.turn = null; G = {}; renderScores();
  }
  $("#exitGame").onclick = exitGame;
  if ($("#startMix")) $("#startMix").onclick = () => openGame(GAMES.find((g) => g.id === "mix"));
  $("#endGame").onclick = () => showResults();
  const turnPill = (i, label) => h("span", { class: "turn-pill", style: `--c:${tc(i)}` }, h("i", { "aria-hidden": "true" }), (label || "الدور على ") + S.teams[i].name);
  function setTurn(i) { S.turn = i; renderScores(); }

  function showResults(custom) {
    stopTimers(); if (G.pause) G.pause();
    // التحديات السريعة وجولات الشاشة تنحسب كل وحدة لحالها
    if (G.playKey) markPlayed(G.playKey); else if (G.def && !["mini", "screen"].includes(G.def.id)) markPlayed("g:" + G.def.id);
    const notes = endGameFx() || []; // قبل الترتيب: التبديل والتحدي يغيّرون النقاط
    const rows = custom || S.teams.map((t, i) => ({ name: t.name, s: t.score, label: t.score + " نقطة", c: tc(i) })).sort((a, b) => b.s - a.s);
    const tie = rows.length > 1 && rows[0].s === rows[1].s;
    openModal((card) => {
      card.append(h("div", { class: "results" },
        h("p", { class: "muted", style: "font-weight:600" }, G.def ? G.def.name : ""),
        notes.length ? h("div", { class: "notice", style: "margin:0;display:grid;gap:4px;text-align:start" }, notes.map((n) => h("span", {}, n))) : null,
        h("h2", {}, tie ? "تعادل!" : "الفايز: " + rows[0].name),
        h("div", { class: "standings" }, rows.map((r, i) => h("div", { class: "standing", style: `--c:${r.c}` }, h("span", { class: "rank num" }, i + 1), r.name, h("span", { class: "s" }, r.label)))),
        h("div", { class: "q-row", style: "justify-content:center" },
          h("button", { class: "btn btn-gold", type: "button", "data-focus": true, onclick: () => { const id = G.def && G.def.id; exitGame(); const to = $(id === "screen" ? "#screens" : id === "mini" ? "#minis" : "#games"); if (to) to.scrollIntoView({ behavior: "smooth", block: "start" }); } }, "اختاروا لعبة ثانية"),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => { closeModal(); openShop(); } }, "🛒 السوق"),
          h("button", { class: "btn btn-ghost", type: "button", onclick: exitGame }, "الرئيسية"))));
    }, { dismiss: true });
    if (!tie) { sfx.win(); confetti(); }
    if (TTS.on) TTS.speak(tie ? "تعادل!" : "الفايز: " + rows[0].name);
  }

  /* question modal shared by board / hex */
  function questionModal(o) {
    // o: { head, pts, q, a, time, team, lifelines, onAward(i|null), teams:[idx], onSwap }
    openModal((card) => {
      const timer = makeTimer(o.time || 60);
      const qText = h("p", { class: "q-text" }, o.q);
      const actions = h("div", { class: "q-row", style: "margin-top:20px" });
      const ansBox = h("div");
      let dbl = false;
      const lifeRow = h("div", { class: "lifelines" });
      if (o.lifelines) {
        const L = o.lifelines;
        const mk = (key, label, fn) => { const b = h("button", { class: "life", type: "button", disabled: !L[key] || null, "aria-pressed": "false" }, label); b.onclick = () => { if (!L[key]) return; L[key] = false; fn(b); }; lifeRow.append(b); return b; };
        mk("dbl", "×2 دبل النقاط", (b) => { dbl = true; b.classList.add("on"); b.setAttribute("aria-pressed", "true"); b.disabled = true; b.style.textDecoration = "none"; b.style.opacity = "1"; sfx.click(); });
        mk("swap", "غيّر السؤال", (b) => { const n = o.onSwap(); if (n) { o.q = n.q; o.a = n.a; qText.textContent = n.q; } b.disabled = true; sfx.click(); });
        mk("time", "+30 ثانية", (b) => { timer.add(30); b.disabled = true; sfx.click(); });
      }
      const reveal = h("button", { class: "btn btn-gold", type: "button", "data-focus": true }, "اكشف الإجابة");
      reveal.onclick = () => {
        timer.stop();
        lifeRow.querySelectorAll("button").forEach((b) => (b.disabled = true));
        ansBox.append(h("div", { class: "q-answer" }, h("small", {}, "الإجابة"), o.a));
        actions.innerHTML = "";
        const aw = h("div", { class: "award" });
        o.teams.forEach((i) => aw.append(h("button", { class: "btn", type: "button", style: `--c:${tc(i)}`, onclick: () => { closeModal(); sfx.good(); o.onAward(i, dbl); } }, S.teams[i].name + " جاوب صح")));
        aw.append(h("button", { class: "btn btn-ghost", type: "button", onclick: () => { closeModal(); sfx.bad(); o.onAward(null, dbl); } }, "ولا أحد"));
        actions.append(aw);
        aw.querySelector("button").focus();
      };
      actions.append(reveal);
      card.append(closeX(),
        h("div", { class: "q-head", style: "padding-inline-end:52px" }, h("span", {}, o.head), o.pts ? h("span", { class: "pts num" }, o.pts) : null),
        h("div", { class: "q-line" }, qText, TTS.btn(() => o.q)),
        questionFx(null, { a: o.a }, qText),
        h("div", { class: "q-row split" }, timer.el, lifeRow),
        h("div", { style: "margin-top:18px" }, ansBox),
        actions);
      timer.start();
      TTS.auto("qm|" + o.q, o.q);
    }, { dismiss: true });
  }

  /* ---------- 1. لوحة الفئات ---------- */
  function startBoard() {
    G.noTeams = false;
    const ids = shuffle(selectedIds()).slice(0, 6);
    const PTS = { 1: 200, 2: 400, 3: 600 };
    const cols = ids.map((id) => {
      const seen = new Set();
      return { id, tiles: [1, 1, 2, 2, 3, 3].map((l) => { const q = drawQ([id], l, seen); if (q) seen.add(q.id); return { l, pts: PTS[l], q, done: !q, by: null }; }) };
    });
    const st = { turn: 0, life: S.teams.map(() => ({ dbl: true, swap: true, time: true })) };
    if (ids.length < 6) toast(`${ids.length} أقسام بس، فاللوحة بتصغر`);
    function render() {
      setTurn(st.turn);
      const b = body(); b.innerHTML = "";
      const L = st.life[st.turn];
      b.append(h("div", { class: "turn-bar" }, turnPill(st.turn),
        h("span", { class: "muted", style: "font-weight:600" }, "وسائل " + S.teams[st.turn].name + ": " + ([L.dbl && "دبل", L.swap && "تغيير", L.time && "+30"].filter(Boolean).join(" · ") || "خلصت"))));
      const board = h("div", { class: "board", style: `--n:${cols.length}` });
      cols.forEach((col) => {
        const c = h("div", { class: "bcol" }, h("h3", {}, catName(col.id)));
        for (let r = 0; r < 3; r++) {
          const row = h("div", { class: "brow" });
          col.tiles.slice(r * 2, r * 2 + 2).forEach((t) => row.append(h("button", {
            class: "tile num" + (t.done ? " done" + (t.by == null ? " none" : "") : ""), type: "button",
            style: t.done && t.by != null ? `--c:${tc(t.by)}` : null,
            "aria-label": `${catName(col.id)}، ${t.pts} نقطة${t.done ? "، مستخدم" : ""}`,
            disabled: t.done || null,
            onclick: () => openTile(col, t)
          }, t.done ? (t.by == null ? "—" : initial(S.teams[t.by].name)) : t.pts)));
          c.append(row);
        }
        board.append(c);
      });
      b.append(board);
    }
    function openTile(col, t) {
      sfx.click();
      if (!t.q) { toast("أسئلة هالقسم خلصت"); t.done = true; render(); return; }
      const team = st.turn;
      questionModal({
        head: catName(col.id) + " · دور " + S.teams[team].name, pts: t.pts, q: t.q.q, a: t.q.a, time: 60,
        lifelines: st.life[team], teams: S.teams.map((_, i) => i),
        onSwap: () => { const taken = new Set(col.tiles.filter((x) => x.q).map((x) => x.q.id)); const n = drawQ([col.id], t.l, taken) || drawQ(selectedIds(), t.l, taken); if (n) t.q = n; else toast("ما فيه سؤال بديل"); return n; },
        onAward: (i, dbl) => {
          if (i != null) addScore(i, t.pts * (dbl && i === team ? 2 : 1));
          t.done = true; t.by = i;
          st.turn = (st.turn + 1) % S.teams.length;
          render();
          if (cols.every((c) => c.tiles.every((x) => x.done))) setTimeout(() => showResults(), 500);
        }
      });
    }
    render();
  }

  /* ---------- 2. تحدي 10 ---------- */
  function startTen() {
    G.noTeams = false;
    const ids = selectedIds();
    let topics = TEN.filter((t) => ids.includes(t.c));
    if (topics.length < 3) topics = TEN;
    topics = shuffle(topics);
    let ti = 0, starter = 0;
    const st = {};
    function newRound() {
      const t = topics[ti++ % topics.length];
      Object.assign(st, { t, slots: [], strikes: 0, pot: 0, team: starter, phase: "play", msg: null, revealed: false });
      starter = (starter + 1) % S.teams.length;
      render();
    }
    const stealer = () => (st.team + 1) % S.teams.length;
    function render() {
      setTurn(st.phase === "steal" ? stealer() : st.team);
      const b = body(); b.innerHTML = "";
      const slots = h("div", { class: "slots" });
      const known = st.t.a.filter((a) => !st.slots.some((s) => s.key && norm(s.key) === norm(a)));
      let rk = 0;
      for (let i = 0; i < 10; i++) {
        const s = st.slots[i];
        if (s) slots.append(h("div", { class: "slot filled", style: `--c:${tc(s.team)}` }, h("i", {}, i + 1), s.text));
        else if (st.revealed && known[rk]) slots.append(h("div", { class: "slot revealed" }, h("i", {}, i + 1), disp(known[rk++])));
        else slots.append(h("div", { class: "slot" }, h("i", {}, i + 1)));
      }
      const left = h("div", {}, h("p", { class: "muted", style: "font-weight:600" }, "اذكروا 10 من:"), h("h2", { class: "ten-topic" }, st.t.t), slots);

      const panel = h("div", { class: "panel" });
      const who = st.phase === "steal" ? stealer() : st.team;
      panel.append(st.phase === "done" ? h("span", { class: "muted", style: "font-weight:700" }, "انتهت الجولة") : turnPill(who, st.phase === "steal" ? "فرصة سرقة: " : "الدور على "));
      const strikes = h("div", { class: "strikes", "aria-label": `${st.strikes} أغلاط من 3` });
      for (let i = 0; i < 3; i++) strikes.append(h("span", { class: i < st.strikes ? "on" : "" }, "✕"));
      panel.append(h("div", { class: "pot" }, strikes, h("div", { style: "text-align:end" }, h("span", { class: "muted", style: "font-size:.85rem;display:block" }, "نقاط الجولة"), h("b", { class: "num" }, st.pot))));
      if (st.msg) panel.append(h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t));
      if (st.phase !== "done") {
        const inp = h("input", { class: "input", id: "ten-answer", placeholder: "اكتب الإجابة (اختياري)", autocomplete: "off" });
        const hint = h("p", { class: "hint", "aria-live": "polite" });
        inp.oninput = () => {
          const v = norm(inp.value);
          hint.className = "hint"; hint.textContent = "";
          if (v.length < 2) return;
          if (st.slots.some((s) => norm(s.text) === v)) { hint.className = "hint warn"; hint.textContent = "انقالت قبل"; return; }
          const m = st.t.a.find((a) => aliasHit(a, v));
          if (m) { hint.className = "hint ok"; hint.textContent = "بالقائمة: " + disp(m); }
          else if (st.t.strict) { hint.className = "hint warn"; hint.textContent = "مو بالقائمة"; }
        };
        panel.append(h("div", { class: "field" }, h("label", { for: "ten-answer" }, st.phase === "steal" ? "إجابة السرقة (وحدة بس)" : "الإجابة"), inp, hint));
        const matchKey = () => { const v = norm(inp.value); return st.t.a.find((a) => aliasHit(a, v)); };
        panel.append(h("div", { class: "q-row" },
          h("button", { class: "btn btn-good", type: "button", onclick: () => correct(inp.value.trim(), matchKey()) }, "صح ✓"),
          h("button", { class: "btn btn-bad", type: "button", onclick: wrong }, "غلط ✕")));
        setTimeout(() => inp.focus({ preventScroll: true }), 30);
      } else {
        panel.append(h("div", { class: "q-row" },
          !st.revealed ? h("button", { class: "btn btn-soft", type: "button", onclick: () => { st.revealed = true; render(); } }, "اكشف القائمة") : null,
          h("button", { class: "btn btn-gold", type: "button", onclick: newRound }, "الموضوع التالي")));
      }
      panel.append(h("p", { class: "muted", style: "font-size:.88rem" }, "كل إجابة صح بـ100، والعشرة كاملة +500. بعد 3 أغلاط يسرق الفريق اللي بعدكم بإجابة وحدة."));
      b.append(h("div", { class: "ten-layout" }, left, panel));
    }
    function correct(text, key) {
      sfx.good();
      if (st.phase === "play") {
        st.slots.push({ text: text || disp(key) || "إجابة صح", key, team: st.team });
        st.pot += 100;
        if (st.slots.length >= 10) { addScore(st.team, st.pot + 500); st.msg = { t: `${S.teams[st.team].name} كمّلوا العشرة! +${st.pot + 500}`, c: tc(st.team) }; st.phase = "done"; sfx.win(); confetti(); }
      } else if (st.phase === "steal") {
        const s = stealer();
        st.slots.push({ text: text || disp(key) || "إجابة صح", key, team: s });
        addScore(s, st.pot + 100);
        st.msg = { t: `${S.teams[s].name} سرقوا الجولة! +${st.pot + 100}`, c: tc(s) };
        st.phase = "done";
      }
      render();
    }
    function wrong() {
      sfx.bad();
      if (st.phase === "play") {
        st.strikes++;
        if (st.strikes >= 3) { st.phase = "steal"; st.msg = { t: `3 أغلاط! ${S.teams[stealer()].name} يسرقون بإجابة وحدة (${st.pot + 100} نقطة)`, c: tc(stealer()) }; }
      } else if (st.phase === "steal") {
        addScore(st.team, st.pot);
        st.msg = { t: `السرقة فشلت. ${S.teams[st.team].name} ياخذون ${st.pot}`, c: tc(st.team) };
        st.phase = "done";
      }
      render();
    }
    newRound();
  }

  /* ---------- 3. خلية الحروف ---------- */
  function startHex() {
    G.noTeams = false;
    const R = 5, C = 5, A = 0, B = 1;
    const letters = shuffle(Object.keys(LETTERS)).slice(0, R * C);
    const owner = Array(R * C).fill(null);
    const usedQ = {};
    let winPath = null;
    if (S.teams.length > 2) toast("الخلية تنلعب بأول فريقين بس");
    setTurn(null);
    const nb = (r, c) => (r % 2 === 0
      ? [[r - 1, c - 1], [r - 1, c], [r, c - 1], [r, c + 1], [r + 1, c - 1], [r + 1, c]]
      : [[r - 1, c], [r - 1, c + 1], [r, c - 1], [r, c + 1], [r + 1, c], [r + 1, c + 1]]).filter(([y, x]) => y >= 0 && y < R && x >= 0 && x < C);
    function findPath(team) {
      const startCells = [], isEnd = team === A ? (r, c) => c === C - 1 : (r, c) => r === R - 1;
      for (let i = 0; i < R; i++) { const [r, c] = team === A ? [i, 0] : [0, i]; if (owner[r * C + c] === team) startCells.push([r, c]); }
      const prev = new Map(), q = [...startCells];
      startCells.forEach(([r, c]) => prev.set(r * C + c, -1));
      while (q.length) {
        const [r, c] = q.shift();
        if (isEnd(r, c)) { const path = []; let k = r * C + c; while (k !== -1) { path.push(k); k = prev.get(k); } return path; }
        for (const [y, x] of nb(r, c)) { const k = y * C + x; if (owner[k] === team && !prev.has(k)) { prev.set(k, r * C + c); q.push([y, x]); } }
      }
      return null;
    }
    function render() {
      const b = body(); b.innerHTML = "";
      const board = h("div", { class: "hex-board", style: `--ca:${tc(A)};--cb:${tc(B)}` },
        h("span", { class: "edge l" }), h("span", { class: "edge r" }), h("span", { class: "edge t" }), h("span", { class: "edge b" }));
      const grid = h("div", { class: "hexgrid" });
      hexLayout(grid, R, C, (r, c, el) => {
        const k = r * C + c, o = owner[k];
        el.className = "cell-btn" + (o === A ? " a" : o === B ? " b" : "") + (winPath && winPath.includes(k) ? " win" : "");
        el.type = "button";
        el.setAttribute("aria-label", "حرف " + letters[k] + (o != null ? "، لفريق " + S.teams[o].name : ""));
        if (o != null || winPath) el.disabled = true;
        el.append(h("span", {}, letters[k]));
        el.onclick = () => openCell(k);
      }, "button");
      board.append(grid);
      const side = h("div", { class: "panel" },
        h("h3", { style: "font-size:1.4rem" }, "كيف تفوز؟"),
        h("div", { class: "legend" },
          h("div", { style: `--c:${tc(A)}` }, h("i"), S.teams[A].name + ": يوصّلون يمين ↔ يسار"),
          h("div", { style: `--c:${tc(B)}` }, h("i"), S.teams[B].name + ": يوصّلون فوق ↕ تحت")),
        h("p", { class: "muted", style: "font-size:.92rem" }, "اختاروا حرف، والجواب يبدأ فيه. أسرع فريق ياخذ الخلية بـ100."),
        h("button", { class: "btn btn-soft", type: "button", onclick: () => { G.def.start(); } }, "لوحة جديدة"));
      b.append(h("div", { class: "hex-layout" }, board, side));
    }
    function openCell(k) {
      sfx.click();
      const L = letters[k], list = LETTERS[L] || [];
      usedQ[L] = usedQ[L] || 0;
      const item = list[usedQ[L]++];
      const q = item ? item[0] : `اذكر ${pick(LETTER_FALLBACK)} يبدأ بحرف (${L})`;
      const a = item ? item[1] : "أي جواب صح يبدأ بالحرف";
      questionModal({
        head: "حرف", pts: L, q: item ? `${q}؟ (يبدأ بحرف ${L})` : q, a, time: 30, teams: [A, B],
        onAward: (i) => {
          if (i == null) return;
          owner[k] = i; addScore(i, 100);
          const p = findPath(i);
          if (p) { winPath = p; render(); addScore(i, 500); setTimeout(() => showResults(), 1400); return; }
          render();
        }
      });
    }
    render();
  }

  /* ---------- 4. القنبلة (بإعدادات وخيارات) ---------- */
  const BOMB_DUR = { short: [10, 25], mid: [20, 45], long: [35, 70] };
  function seg(label, value, options, onPick) {
    return h("div", { class: "field" }, h("label", {}, label),
      h("div", { class: "chips" }, options.map(([v, t]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": v === value ? "true" : "false", onclick: () => onPick(v) }, t))));
  }
  function bombSettings(cfg, onChange) {
    return h("div", { class: "panel bomb-cfg" },
      h("h3", { style: "font-size:1.4rem" }, "الإعدادات"),
      seg("نوع اللعب", cfg.mode, [["mc", "سؤال بخيارات"], ["open", "موضوع مفتوح"]], (v) => onChange({ mode: v })),
      seg("مدة القنبلة", cfg.dur, [["short", "قصيرة"], ["mid", "متوسطة"], ["long", "طويلة"]], (v) => onChange({ dur: v })),
      seg("عدد الجولات", cfg.rounds, [[3, "3"], [5, "5"], [10, "10"]], (v) => onChange({ rounds: v })),
      seg("اللي تنفجر عنده", cfg.elim, [[false, "يكمل معنا"], [true, "يطلع من اللعبة"]], (v) => onChange({ elim: v })));
  }
  function mcBlock(mc, onPick, disabled) {
    const box = h("div", { class: "opts" });
    const pick = (i, b) => {
      // ⏩ فرصة ثانية: أول غلطة للفريق اللي عليه الدور ما تنحسب
      const t = S.turn;
      if (t != null && mc.ci != null && i !== mc.ci && S.teams[t] && (S.teams[t].fx || {}).retry && useCount(t, "retry")) {
        b.disabled = true; b.classList.add("wrong"); toast("⏩ فرصة ثانية! جاوبوا مرة ثانية"); return;
      }
      onPick(i, b);
    };
    mc.opts.forEach((o, i) => box.append(h("button", { class: "opt", type: "button", disabled: disabled || null, onclick: (e) => pick(i, e.currentTarget) }, o)));
    if (!disabled) setTimeout(() => {
      if (!box.isConnected) return;
      const qEl = box.parentElement && [...box.parentElement.querySelectorAll(".q-text")].pop();
      const extra = questionFx(box, mc, qEl); if (extra) box.after(extra);
      const say = () => ttsText(mc.q || (qEl && qEl.textContent) || "", mc.opts);
      if (qEl && !qEl.querySelector(".tts-btn")) { const tb = TTS.btn(say); if (tb) qEl.append(" ", tb); }
      TTS.auto("mc|" + (mc.q || (qEl && qEl.textContent)) + "|" + mc.opts.join("|"), say());
    }, 0);
    return box;
  }
  function startBomb() {
    G.noTeams = true; setTurn(null);
    const prompts = promptPool("bomb"), ids = selectedIds();
    let pi = 0;
    const cfg = Object.assign({ mode: "mc", dur: "mid", rounds: 5, elim: false }, store.get("bombcfg", {}));
    const st = { players: store.get("players", ["لاعب 1", "لاعب 2", "لاعب 3", "لاعب 4"]).map((n) => ({ name: n, booms: 0, out: false })), cur: 0, phase: "ready", topic: prompts[0].t, round: 1, mc: null };
    let tickT = null, endT = null, t0 = 0, dur = 0;
    const savePlayers = () => store.set("players", st.players.map((p) => p.name));
    const alive = () => st.players.filter((p) => !p.out);
    const nextAlive = (from) => { for (let k = 1; k <= st.players.length; k++) { const i = (from + k) % st.players.length; if (!st.players[i].out) return i; } return from; };
    G.cleanup = G.pause = () => { clearTimeout(tickT); clearTimeout(endT); document.querySelectorAll(".boom").forEach((x) => x.remove()); if (st.phase === "live") st.phase = "ready"; };
    const bombSvg = () => `<svg class="bomb-svg${st.phase === "live" ? " ticking" : ""}" id="bombSvg" viewBox="0 0 200 200" aria-hidden="true"><circle cx="96" cy="118" r="66" class="f-raised"/><circle cx="72" cy="94" r="14" class="f-line"/><rect x="80" y="40" width="34" height="22" rx="4" class="f-line"/><path d="M97 40 C 104 18, 140 10, 156 26" fill="none" stroke-width="6" class="s-muted" stroke-linecap="round"/>${st.phase === "live" ? '<g class="spark" style="transform-box:fill-box"><circle cx="160" cy="28" r="13" class="f-coral"/><circle cx="160" cy="28" r="6" class="f-gold"/></g>' : '<circle cx="160" cy="28" r="7" class="f-line"/>'}</svg>`;
    function render() {
      const b = body(); b.innerHTML = "";
      const stage = h("div", { class: "bomb-stage" }, h("p", { class: "muted", style: "font-weight:600" }, `الجولة ${st.round} من ${cfg.elim ? "∞" : cfg.rounds}`));
      if (cfg.mode === "open") {
        stage.append(h("h2", { class: "bomb-topic" }, st.topic));
        const tp = (window.BOMB_T || []).find((x) => x.t === st.topic);
        if (tp && st.phase !== "live") stage.append(h("details", { class: "ans-list" }, h("summary", {}, "الأجوبة الصح (" + tp.a.length + ")"), h("div", { class: "chips" }, tp.a.map((x) => h("span", { class: "tag" }, x)))));
      }
      stage.append(h("div", { html: bombSvg(), style: st.phase === "live" && cfg.mode === "mc" ? "max-width:150px" : null }));
      if (st.phase === "live") {
        stage.append(h("p", { class: "holder", "aria-live": "polite" }, "القنبلة عند", h("b", {}, st.players[st.cur].name)));
        if (cfg.mode === "mc") {
          stage.append(h("p", { class: "q-text", style: "margin:0;font-size:clamp(1.3rem,3vw,1.8rem)" }, st.mc.q), mcBlock(st.mc, answer));
          stage.append(h("p", { class: "muted", style: "font-size:.9rem" }, "جاوب صح وتمرّرها. الغلط يخليها عندك."));
        } else {
          stage.append(h("button", { class: "btn btn-gold", type: "button", style: "min-height:64px;font-size:1.25rem;padding:0 40px", "data-pass": true, onclick: pass }, "جاوبت، مرّر ←"));
        }
      } else {
        stage.append(h("p", { class: "muted" }, "يبدأ " + st.players[st.cur].name + (cfg.mode === "mc" ? ". جاوب صح عشان تمرّر القنبلة." : ". قل إجابة من الموضوع واضغط مرّر.") + " ومحد يدري متى تنفجر."),
          h("div", { class: "q-row", style: "justify-content:center" },
            h("button", { class: "btn btn-gold", type: "button", onclick: light, disabled: alive().length < 2 || null }, "شغّل القنبلة"),
            cfg.mode === "open" ? h("button", { class: "btn btn-ghost", type: "button", onclick: () => { st.topic = prompts[++pi % prompts.length].t; render(); } }, "موضوع ثاني") : null));
      }
      const plist = h("div", { class: "players" });
      st.players.forEach((p, i) => {
        const inp = h("input", { id: "player-" + i, value: p.name, maxlength: "16", "aria-label": "اسم اللاعب " + (i + 1), disabled: st.phase === "live" || null });
        inp.oninput = () => { p.name = inp.value || "لاعب " + (i + 1); savePlayers(); };
        plist.append(h("div", { class: "player-row" + (i === st.cur && st.phase === "live" ? " cur" : ""), style: p.out ? "opacity:.45" : null }, inp,
          h("span", { class: "booms" }, p.out ? "طلع" : p.booms ? "💥 " + p.booms : ""),
          st.phase !== "live" && st.round === 1 && st.players.length > 2 ? h("button", { class: "icon-btn", type: "button", "aria-label": "احذف " + p.name, html: ICON.trash, onclick: () => { st.players.splice(i, 1); st.cur = 0; savePlayers(); render(); } }) : null));
      });
      const side = h("div", { style: "display:grid;gap:18px" });
      if (st.phase !== "live" && st.round === 1) side.append(bombSettings(cfg, (patch) => { Object.assign(cfg, patch); store.set("bombcfg", cfg); render(); }));
      side.append(h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "اللاعبين"), plist,
        st.phase !== "live" && st.round === 1 && st.players.length < 12 ? h("button", { class: "add-team", type: "button", onclick: () => { st.players.push({ name: "لاعب " + (st.players.length + 1), booms: 0, out: false }); savePlayers(); render(); } }, "+ أضف لاعب") : null));
      b.append(h("div", { class: "bomb-layout" }, stage, side));
    }
    function newMC() { st.mc = drawMC(ids, st.round < 3 ? 1 : 2, null, "bomb") || drawMC(ids, 1, null, "bomb"); }
    function light() {
      ctx(); sfx.click();
      const [a, z] = BOMB_DUR[cfg.dur];
      st.phase = "live"; dur = (a + Math.random() * (z - a)) * 1000; t0 = performance.now();
      if (cfg.mode === "mc") newMC();
      render(); loop();
      endT = setTimeout(explode, dur);
    }
    function loop() {
      const f = Math.min(1, (performance.now() - t0) / dur);
      sfx.tick();
      const svg = $("#bombSvg"); if (svg) svg.classList.toggle("fast", f > 0.7);
      tickT = setTimeout(loop, 700 - f * 520);
    }
    function pass() {
      if (st.phase !== "live") return;
      sfx.click();
      st.cur = nextAlive(st.cur);
      if (cfg.mode === "mc") { newMC(); render(); return; }
      const holder = body().querySelector(".holder b"); if (holder) holder.textContent = st.players[st.cur].name;
      body().querySelectorAll(".player-row").forEach((r, i) => r.classList.toggle("cur", i === st.cur));
    }
    function answer(i, btn) {
      if (st.phase !== "live") return;
      if (i === st.mc.ci) { btn.classList.add("correct"); sfx.good(); setTimeout(pass, 350); }
      else { btn.classList.add("wrong"); sfx.bad(); body().querySelectorAll(".opt").forEach((o) => (o.disabled = true)); setTimeout(() => { if (st.phase === "live") { newMC(); render(); } }, 700); }
    }
    function explode() {
      clearTimeout(tickT);
      st.phase = "boom";
      const p = st.players[st.cur]; p.booms++; if (cfg.elim) p.out = true;
      sfx.boom();
      const over = cfg.elim ? alive().length <= 1 : st.round >= cfg.rounds;
      const o = h("div", { class: "boom", role: "alert" }, h("div", {},
        h("h2", {}, "بووووم!"),
        h("p", {}, "انفجرت عند " + p.name + (cfg.elim ? " وطلع من اللعبة" : "")),
        h("button", { class: "btn btn-gold", type: "button", style: "margin-top:24px", onclick: () => {
          o.remove();
          if (over) return G.results();
          st.phase = "ready"; st.round++; st.topic = prompts[++pi % prompts.length].t; st.cur = nextAlive(st.cur); render();
        } }, over ? "شوف النتيجة" : "الجولة التالية")));
      $("#app").append(o); o.querySelector("button").focus();
      $("#stage").classList.add("shake-screen"); setTimeout(() => $("#stage").classList.remove("shake-screen"), 1000);
    }
    G.results = () => showResults(st.players.map((p) => ({ name: p.name, s: (p.out ? -100 : 0) - p.booms, label: p.out ? "طلع · 💥 " + p.booms : p.booms + " انفجار", c: p.booms ? "var(--coral)" : "var(--teal)" })).sort((a, b) => b.s - a.s));
    render();
  }


  /* ---------- 6. السلّم ---------- */
  function startLadder() {
    G.noTeams = false;
    const STEPS = [100, 200, 400, 800, 1600, 3200];
    const ids = selectedIds();
    const st = { team: 0, step: 0, phase: "idle", q: null, msg: null };
    let timer = null;
    const unbanked = () => (st.step > 0 ? STEPS[st.step - 1] : 0);
    function nextTeam() { st.team = (st.team + 1) % S.teams.length; st.step = 0; st.phase = "idle"; st.q = null; st.msg = null; render(); }
    function render() {
      if (timer && st.phase !== "q") { timer.stop(); timer = null; }
      setTurn(st.team);
      const b = body(); b.innerHTML = "";
      const ladder = h("div", { class: "ladder", style: `--c:${tc(st.team)}` });
      STEPS.forEach((v, i) => ladder.append(h("div", { class: "rung" + (i < st.step ? " passed" : "") + (i === st.step && st.phase !== "fell" ? " cur" : "") }, h("span", {}, "الدرجة " + (i + 1)), h("b", { class: "num" }, v))));
      const panel = h("div", { class: "ladder-q" });
      panel.append(h("div", { class: "turn-bar" }, turnPill(st.team), h("span", { class: "muted", style: "font-weight:600" }, "غير محفوظ: ", h("b", { class: "num", style: "color:var(--gold)" }, unbanked()))));
      if (st.phase === "idle") {
        panel.append(h("p", { class: "q-text", "data-notts": "", style: "font-size:1.6rem" }, "الدرجة الجاية بـ" + STEPS[st.step] + " نقطة"),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: draw }, "اسحب سؤال"));
      } else if (st.phase === "q" || st.phase === "ans") {
        panel.append(h("div", { class: "q-head" }, h("span", {}, catName(st.q.cat)), h("span", { class: "pts num" }, STEPS[st.step])), h("p", { class: "q-text" }, st.q.q));
        if (st.phase === "q") {
          timer = makeTimer(45); panel.append(h("div", { class: "q-row split" }, timer.el, h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.phase = "ans"; render(); } }, "اكشف الإجابة")));
          timer.start();
        } else {
          panel.append(h("div", { class: "q-answer" }, h("small", {}, "الإجابة"), st.q.a),
            h("div", { class: "q-row" }, h("button", { class: "btn btn-good", type: "button", "data-go": true, onclick: right }, "جاوبوا صح ✓"), h("button", { class: "btn btn-bad", type: "button", onclick: fell }, "غلط ✕")));
        }
      } else if (st.phase === "choice") {
        panel.append(h("div", { class: "notice", style: `--c:${tc(st.team)}` }, `صح! معكم ${unbanked()} نقطة. تحفظون ولا تكملون؟`),
          h("div", { class: "q-row", style: "margin-top:16px" },
            h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: draw }, "كمّل للدرجة " + (st.step + 1) + " (" + STEPS[st.step] + ")"),
            h("button", { class: "btn btn-ghost", type: "button", onclick: bank }, "احفظ " + unbanked() + " وسلّم الدور")));
      } else {
        panel.append(h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t), h("div", { class: "q-row", style: "margin-top:16px" }, h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: nextTeam }, "الدور التالي")));
      }
      panel.append(h("p", { class: "muted", style: "font-size:.88rem;margin-top:18px" }, "الأسئلة تصعب كل ما طلعتوا. القمة تنحفظ لحالها (3200)."));
      b.append(h("div", { class: "ladder-layout" }, ladder, panel));
      const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
    }
    function draw() { sfx.click(); st.q = drawQ(ids, st.step < 2 ? 1 : st.step < 4 ? 2 : 3, null, "ladder"); st.phase = "q"; render(); }
    function right() {
      sfx.good(); st.step++;
      if (st.step >= STEPS.length) { addScore(st.team, STEPS[STEPS.length - 1]); sfx.win(); confetti(); st.msg = { t: `${S.teams[st.team].name} وصلوا القمة! +${STEPS[STEPS.length - 1]}`, c: tc(st.team) }; st.phase = "done"; }
      else st.phase = "choice";
      render();
    }
    function fell() { sfx.bad(); st.msg = { t: `طحتوا! راحت ${unbanked()} نقطة.`, c: "var(--coral)" }; st.step = 0; st.phase = "fell"; render(); }
    function bank() { const v = unbanked(); addScore(st.team, v); sfx.good(); st.msg = { t: `${S.teams[st.team].name} حفظوا ${v} نقطة.`, c: tc(st.team) }; st.phase = "done"; render(); }
    G.cleanup = () => { if (timer) timer.stop(); };
    render();
  }

  /* ---------- ارسم وخمّن (الشاشة الوحدة): واحد يرسم على الشاشة، وفريقه يصارخون بالجواب ---------- */
  const DRAW_SECS = 60, DRAW_PTS = (left) => (left >= 40 ? 300 : left >= 20 ? 200 : 100);
  function startDraw() {
    G.noTeams = false;
    const per = S.teams.length > 2 ? 2 : 3, total = S.teams.length * per;
    const st = { turn: 0, team: 0, phase: "ready", word: null, peek: false, msg: null, used: new Set() };
    let timer = null, sk = null;
    function newWord() {
      const lvl = st.turn < S.teams.length ? 1 : st.turn < total - S.teams.length ? 2 : 3;
      const pool = drawWords(lvl).filter((x) => !st.used.has(x.w));
      const w = pick(pool.length ? pool : drawWords(lvl)); st.used.add(w.w); st.word = w.w;
    }
    function render() {
      if (timer && st.phase !== "draw") { timer.stop(); timer = null; }
      setTurn(st.team);
      const b = body(); b.innerHTML = "";
      const head = h("div", { class: "turn-bar" }, turnPill(st.team, "يرسم واحد من "), h("span", { class: "muted", style: "font-weight:600" }, "الرسمة " + (st.turn + 1) + " من " + total));
      const wrap = h("div", { class: "dw-wrap" }, head);
      if (st.phase === "ready") {
        wrap.append(h("div", { class: "panel dw-ready" },
          h("p", { class: "rg-q", style: "margin:0" }, "واحد من " + S.teams[st.team].name + " يجي للشاشة، والباقين لا يطالعون 🙈"),
          st.peek ? h("div", { class: "dw-word" }, h("small", {}, "ارسم:"), wordShow(st.word)) : h("p", { class: "muted", style: "margin:0" }, "الرسّام بس يضغط «شوف الكلمة»."),
          h("div", { class: "q-row" },
            st.peek ? h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: go }, "حفظتها، ابدأ الرسم (" + DRAW_SECS + " ثانية)")
              : h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.peek = true; sfx.click(); render(); } }, "👀 شوف الكلمة"),
            st.peek ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => { newWord(); render(); } }, "كلمة ثانية") : null),
          h("p", { class: "muted", style: "margin:0;font-size:.9rem" }, "بدون حروف ولا أرقام. فريقك يصارخ بالجواب: أسرع = نقاط أكثر (300 ثم 200 ثم 100).")));
      } else if (st.phase === "draw") {
        if (!sk) sk = SKETCH.board({ canDraw: true });
        timer = timer || makeTimer(DRAW_SECS, { onEnd: () => end(false) }).start();
        wrap.append(h("div", { class: "dw-play" }, sk.el,
          h("div", { class: "dw-side" }, timer.el,
            h("p", { class: "muted", style: "margin:0" }, "الحين بـ ", h("b", { class: "num" }, DRAW_PTS(timer.left))),
            h("button", { class: "btn btn-good", type: "button", "data-go": true, onclick: () => end(true) }, "عرفوها ✓"),
            h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => end(false) }, "ما عرفوها"))));
      } else {
        wrap.append(h("div", { class: "dw-play" }, sk ? sk.el : null,
          h("div", { class: "dw-side" },
            h("div", { class: "dw-word" }, h("small", {}, "الكلمة:"), wordShow(st.word)),
            h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t),
            h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: next }, st.turn + 1 >= total ? "شوف النتيجة" : "الرسمة الجاية"))));
        if (sk) sk.setCan(false);
      }
      b.append(wrap);
      const g = b.querySelector("[data-go]"); if (g) g.focus({ preventScroll: true });
    }
    function go() { st.phase = "draw"; sk = null; timer = null; sfx.click(); render(); }
    function end(ok) {
      if (st.phase !== "draw") return;
      const left = timer ? timer.left : 0;
      if (timer) { timer.stop(); timer = null; }
      if (ok) { const p = DRAW_PTS(left); addScore(st.team, p); sfx.good(); st.msg = { t: S.teams[st.team].name + " عرفوها! +" + p, c: tc(st.team) }; }
      else { sfx.bad(); st.msg = { t: "ما أحد عرفها هالمرة.", c: "var(--coral)" }; }
      st.phase = "end"; render();
    }
    function next() {
      st.turn++;
      if (st.turn >= total) return showResults();
      st.team = st.turn % S.teams.length; st.phase = "ready"; st.peek = false; sk = null; newWord(); render();
    }
    G.cleanup = () => { if (timer) timer.stop(); };
    newWord(); render();
  }

  /* ---------- وين هذا؟ بالصور: الصورة تنكشف على 5 مراحل، والنقاط تنزل من 500 لـ100 ---------- */
  const WH_PTS = [500, 400, 300, 200, 100], WH_MODES = ["zoom", "blur", "tiles"];
  const WH_ZOOM = [6, 4, 2.6, 1.6, 1], WH_BLUR = [26, 16, 9, 4, 0], WH_TILES = [1, 3, 5, 7, 9];
  // جولة: صورة + 4 خيارات + طريقة كشف عشوائية
  function whereDeal(used) {
    const all = (window.WHERE || []).filter((x) => x.img);
    if (!all.length) return null;
    let left = all.filter((x) => !used.has(x.img)); if (!left.length) { used.clear(); left = all; }
    const it = pick(left); used.add(it.img);
    const same = shuffle(all.filter((x) => x !== it && x.g === it.g)), other = shuffle(all.filter((x) => x !== it && x.g !== it.g));
    const opts = shuffle([it, ...[...same, ...other].slice(0, 3)]).map((x) => disp(x.a));
    return { img: it.img, a: disp(it.a), opts, ci: opts.indexOf(disp(it.a)), mode: pick(WH_MODES), fx: 25 + Math.round(Math.random() * 50), fy: 25 + Math.round(Math.random() * 50), order: shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]), cr: it.cr || "", src: it.src || "" };
  }
  // الصورة عند المرحلة (0 مخفية أكثر شي، 4 مكشوفة). full = اكشفها كلها
  function wherePic(r, stage, full) {
    const s = full ? 4 : Math.max(0, Math.min(4, stage));
    const img = h("img", { src: r.img, alt: full ? r.a : "صورة مكان مخفية", draggable: "false", decoding: "async" });
    const box = h("div", { class: "wh-pic", "data-mode": r.mode });
    if (r.mode === "zoom") { img.style.transformOrigin = r.fx + "% " + r.fy + "%"; img.style.transform = "scale(" + WH_ZOOM[s] + ")"; }
    else if (r.mode === "blur") { img.style.filter = "blur(" + WH_BLUR[s] + "px)"; img.style.transform = "scale(1.08)"; }
    box.append(img);
    if (r.mode === "tiles" && !full) {
      const open = r.order.slice(0, WH_TILES[s]);
      box.append(h("div", { class: "wh-tiles", "aria-hidden": "true" }, [...Array(9).keys()].map((i) => h("i", { class: open.includes(i) ? "open" : "" }))));
    }
    if (full && r.cr) box.append(h("a", { class: "wh-credit", href: r.src || "#", target: "_blank", rel: "noopener" }, "📷 " + r.cr));
    box.append(h("span", { class: "wh-mode" }, { zoom: "🔍 تقريب", blur: "🌫️ تغبيش", tiles: "🧩 مربعات" }[r.mode]));
    return box;
  }
  const whereMeter = (stage) => h("div", { class: "wh-meter", "aria-label": "النقاط الحين " + WH_PTS[stage] }, WH_PTS.map((p, i) => h("span", { class: i === stage ? "on" : i < stage ? "gone" : "" }, p)));

  function startWhere() {
    G.noTeams = false;
    const used = new Set(), n = S.teams.length, total = Math.max(6, n * 3);
    const st = { round: 0, team: 0, stage: 0, r: null, wrong: [], phase: "q", msg: null };
    let timer = null;
    function deal() { st.r = whereDeal(used); st.stage = 0; st.wrong = []; st.phase = "q"; st.team = st.round % n; }
    function render() {
      if (timer) { timer.stop(); timer = null; }
      setTurn(st.phase === "q" ? st.team : null);
      const b = body(); b.innerHTML = "";
      if (!st.r) { b.append(h("p", { class: "notice" }, "الصور ما وصلت. جرّبوا بعدين.")); return; }
      const side = h("div", { class: "wh-side" });
      side.append(h("div", { class: "turn-bar" }, st.phase === "q" ? turnPill(st.team) : h("span", {}), h("span", { class: "muted", style: "font-weight:600" }, "الصورة " + (st.round + 1) + " من " + total)), whereMeter(st.stage));
      if (st.phase === "q") {
        side.append(h("p", { class: "q-text", style: "margin:0" }, "وين هذا المكان؟"));
        const mc = { q: "وين هذا المكان؟", opts: st.r.opts, ci: st.r.ci, a: st.r.a };
        const box = mcBlock(mc, (i, btn) => answer(i, btn));
        st.wrong.forEach((i) => { const x = box.children[i]; if (x) { x.disabled = true; x.classList.add("wrong"); } });
        timer = makeTimer(15, { onEnd: () => more() });
        side.append(box, h("div", { class: "q-row split" }, timer.el,
          st.stage < 4 ? h("button", { class: "btn btn-soft", type: "button", onclick: () => more() }, "اكشف أكثر (" + WH_PTS[st.stage + 1] + ")") : null));
        timer.start();
      } else {
        side.append(h("div", { class: "q-answer" }, h("small", {}, "المكان"), st.r.a), h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: next }, st.round + 1 >= total ? "شوف النتيجة" : "الصورة الجاية"));
      }
      b.append(h("div", { class: "wh-layout" }, wherePic(st.r, st.stage, st.phase !== "q"), side));
      const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
    }
    function more() { if (st.phase !== "q") return; if (st.stage < 4) { st.stage++; sfx.click(); render(); } else { st.wrong.push(-1); pass(); } }
    function pass() {
      // الدور ينتقل للفريق الجاي، ولو ما بقى إلا الصح نكشف
      st.team = (st.team + 1) % n;
      if (st.wrong.filter((i) => i >= 0).length >= st.r.opts.length - 1 || st.wrong.length >= n * 5) { st.msg = { t: "محد عرفها.", c: "var(--coral)" }; st.phase = "end"; }
      render();
    }
    function answer(i) {
      if (st.phase !== "q") return;
      if (i === st.r.ci) { const p = WH_PTS[st.stage]; addScore(st.team, p); sfx.good(); st.msg = { t: S.teams[st.team].name + " عرفوها! +" + p, c: tc(st.team) }; st.phase = "end"; render(); return; }
      sfx.bad(); st.wrong.push(i); toast("غلط! الدور على " + S.teams[(st.team + 1) % n].name);
      if (st.stage < 4) st.stage++;
      pass();
    }
    function next() { st.round++; if (st.round >= total) return showResults(); deal(); render(); }
    G.cleanup = () => { if (timer) timer.stop(); };
    deal(); render();
  }

  /* ---------- ركّز معي: قصة ثم 3 أسئلة (مشتركة مع الغرفة) ---------- */
  const STORY_READ = 180, STORY_PTS = 100, STORY_BONUS = 50;
  const QK = { mc: "تفصيلة", not: "وش اللي ما صار؟", ord: "رتّب الأحداث" };
  function storyDeal() {
    const all = window.STORIES || [];
    let used = store.get("storiesPlayed", []).filter((i) => i < all.length);
    if (used.length >= all.length) used = [];
    const left = all.map((_, i) => i).filter((i) => !used.includes(i)), i = pick(left);
    store.set("storiesPlayed", [...used, i]);
    return all[i];
  }
  function storyBuild(st) {
    const mcO = shuffle([st.q.a, ...st.q.w]), notO = shuffle([st.n.n, ...st.n.y]);
    const idx = shuffle([0, 1, 2, 3]), ordO = idx.map((i) => st.o[i]);
    return {
      pub: { t: st.t, g: st.g, s: st.s, hl: st.q.hl, qs: [
        { k: "mc", q: st.q.q, o: mcO },
        { k: "not", q: "وش اللي ما صار في القصة؟", o: notO },
        { k: "ord", q: "رتّب الأحداث: اضغطها من الأول للآخر", o: ordO }] },
      key: [mcO.indexOf(st.q.a), notO.indexOf(st.n.n), [0, 1, 2, 3].map((k) => idx.indexOf(k))]
    };
  }
  const storyGrade = (key, a) => [a && a[0] === key[0], a && a[1] === key[1], !!(a && Array.isArray(a[2]) && a[2].length === 4 && a[2].every((v, i) => v === key[2][i]))];
  const storyPts = (ok) => ok.filter(Boolean).length * STORY_PTS + (ok.every(Boolean) ? STORY_BONUS : 0);
  function storyText(pub, mark) {
    const el = h("div", { class: "st-text" });
    const i = mark && pub.hl ? pub.s.indexOf(pub.hl) : -1;
    if (i < 0) el.textContent = pub.s; else el.append(pub.s.slice(0, i), h("mark", {}, pub.hl), pub.s.slice(i + pub.hl.length));
    return el;
  }
  // ls = { i, ans:[], ord:[] } يحفظه اللي ينادي عشان ما يضيع مع إعادة الرسم
  function storyQ(pub, ls, rerender, onDone) {
    const q = pub.qs[ls.i], box = h("div", { class: "st-q" });
    box.append(h("p", { class: "rg-head" }, "سؤال " + (ls.i + 1) + " من 3 · " + QK[q.k]), h("p", { class: "rg-q", style: "font-size:1.35rem" }, q.q));
    const step = (v) => { ls.ans[ls.i] = v; ls.i++; sfx.click(); if (ls.i >= 3) onDone(ls.ans.slice()); else rerender(); };
    if (q.k !== "ord") box.append(h("div", { class: "rg-opts" }, q.o.map((t, i) => h("button", { class: "rg-opt", type: "button", onclick: () => step(i) }, t))));
    else {
      const left = q.o.map((_, i) => i).filter((i) => !ls.ord.includes(i));
      if (ls.ord.length) box.append(h("div", { class: "rg-items" }, ls.ord.map((i, k) => h("div", { class: "rg-item" }, h("b", {}, k + 1), q.o[i]))));
      if (left.length) box.append(h("div", { class: "rg-items" }, left.map((i) => h("button", { class: "rg-item wait", type: "button", onclick: () => { ls.ord.push(i); sfx.click(); rerender(); } }, h("b", {}, "+"), q.o[i]))));
      box.append(h("div", { class: "q-row" },
        h("button", { class: "btn btn-gold", type: "button", disabled: left.length ? true : null, onclick: () => step(ls.ord.slice()) }, left.length ? "رتّبها كلها (" + left.length + " باقي)" : "تأكيد الترتيب"),
        ls.ord.length ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => { ls.ord = []; rerender(); } }, "من جديد") : null));
    }
    return box;
  }
  function storyReview(pub, key, ans) {
    const ok = ans ? storyGrade(key, ans) : null, wrap = h("div", { class: "st-review" });
    wrap.append(h("p", { class: "rg-head" }, "القصة مرة ثانية"), storyText(pub, true));
    pub.qs.forEach((q, n) => {
      const right = n < 2 ? h("b", {}, q.o[key[n]]) : h("ol", { class: "st-ord" }, key[2].map((i) => h("li", {}, q.o[i])));
      wrap.append(h("div", { class: "st-res" + (ok ? (ok[n] ? " ok" : " bad") : "") },
        h("span", { class: "muted" }, (ok ? (ok[n] ? "✓ " : "✕ ") : "") + (q.k === "ord" ? "الترتيب الصحيح" : q.q)), right));
    });
    return wrap;
  }

  function startStory() {
    G.noTeams = false;
    const ROUNDS = 2, total = ROUNDS * S.teams.length;
    const st = { turn: 0, phase: "intro", b: null, ls: null, ans: null };
    let timer = null;
    const team = () => st.turn % S.teams.length;
    function toQ() { if (timer) { timer.stop(); timer = null; } st.phase = "q"; st.ls = { i: 0, ans: [], ord: [] }; render(); }
    function render() {
      setTurn(team());
      const b = body(); b.innerHTML = "";
      const wrap = h("div", { class: "rg-wrap", style: "max-width:760px;margin-inline:auto" });
      const head = h("div", { class: "turn-bar" }, turnPill(team()), h("span", { class: "muted", style: "font-weight:600" }, "القصة " + (Math.floor(st.turn / S.teams.length) + 1) + " من " + ROUNDS));
      wrap.append(head);
      if (st.phase === "intro") {
        wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
          h("div", { class: "art", style: "width:min(260px,70vw)", html: ART.story() }),
          h("p", { style: "margin:0;max-width:34em" }, "عندكم 3 دقائق تقرون قصة من كتب التراث. خلصتوا بدري؟ اضغطوا «جاهزين للأسئلة»."),
          h("p", { style: "margin:0;max-width:34em" }, "بعدها تختفي وتجيكم 3 أسئلة. كل صح بـ100، والثلاثة كلها +50."),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.b = storyBuild(storyDeal()); st.phase = "read"; render(); } }, "ورّونا القصة")));
      } else if (st.phase === "read") {
        timer = makeTimer(STORY_READ, { onEnd: toQ, mm: true });
        wrap.append(h("div", { class: "panel" },
          h("div", { class: "q-row split" }, h("div", {}, h("p", { class: "rg-head" }, st.b.pub.g), h("h2", { class: "big-msg", style: "margin:0" }, st.b.pub.t)), timer.el),
          storyText(st.b.pub, false),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: toQ }, "جاهزين للأسئلة ←")));
        timer.start();
      } else if (st.phase === "q") {
        wrap.append(h("div", { class: "panel" }, storyQ(st.b.pub, st.ls, render, (a) => {
          st.ans = a; const ok = storyGrade(st.b.key, a), p = storyPts(ok);
          if (p) addScore(team(), p);
          if (p) sfx.good(); else sfx.bad();
          st.phase = "review"; render();
        })));
      } else {
        const ok = storyGrade(st.b.key, st.ans), p = storyPts(ok), last = st.turn + 1 >= total;
        wrap.append(h("div", { class: "notice", style: `--c:${tc(team())}` }, `${S.teams[team()].name}: ${ok.filter(Boolean).length} من 3 صح · +${p}` + (ok.every(Boolean) ? " مع البونص" : "")),
          h("div", { class: "panel" }, storyReview(st.b.pub, st.b.key, st.ans),
            h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { if (last) showResults(); else { st.turn++; st.phase = "intro"; render(); } } }, last ? "شوف النتيجة" : "الدور على " + S.teams[(st.turn + 1) % S.teams.length].name)));
      }
      b.append(wrap);
      const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
    }
    G.cleanup = () => { if (timer) timer.stop(); };
    render();
  }

  /* ---------- تحديات سريعة (شاشة وحدة): كل فريق يلعب دوره على نفس الجهاز ---------- */
  function startMini(preset) {
    G.noTeams = false; setTurn(null);
    const st = { phase: preset ? "turn" : "pick", ch: preset, i: 0, res: [], run: null, rows: null };
    const def = () => MINI.get(st.ch);
    const left = () => MINI.LIST.filter((m) => !isPlayed("m:" + m.id));
    const begin = (id) => { if (id !== "random" && isPlayed("m:" + id)) return toast(PLAYED_MSG); st.ch = id === "random" ? pick(left()).id : id; st.i = 0; st.res = []; st.rows = null; st.phase = "turn"; sfx.click(); render(); };
    function finishRound() {
      const rows = st.res.map((r, i) => ({ i, s: r.s, label: r.label })).sort((a, b) => MINI.cmp(st.ch, b.s, a.s));
      const top = rows[0].s;
      rows.forEach((r) => { r.win = r.s === top; if (r.win) addScore(r.i, 200); });
      markPlayed("m:" + st.ch);
      st.rows = rows; st.phase = "round"; sfx.win(); confetti(); render();
    }
    function pickGrid() {
      const grid = h("div", { class: "mini-grid" });
      MINI.LIST.forEach((m) => grid.append(h("button", { class: "mini-card" + playedCls("m:" + m.id), type: "button", style: `--mc:${m.c}`, onclick: () => begin(m.id) },
        h("span", { class: "mi", html: MINI.icon(m.id, 24) }), playedTag("m:" + m.id) || h("span", { class: "tag" }, m.unit), h("h3", {}, m.name), h("p", {}, m.rule))));
      grid.append(h("button", { class: "mini-card rand", type: "button", onclick: () => begin("random") }, h("h3", {}, "🎲 عشوائي"), h("p", {}, "خل الحظ يختار التحدي")));
      return grid;
    }
    function render() {
      if (st.run && st.phase !== "play") { st.run.stop(); st.run = null; }
      const b = body(); b.innerHTML = "";
      if (st.phase === "pick") {
        setTurn(null);
        b.append(h("div", { class: "band-head", style: "margin-bottom:14px" }, h("div", {}, h("h2", { style: "font-size:1.8rem" }, "اختاروا التحدي"), h("p", {}, "كل فريق يلعب بدوره، والأفضل ياخذ 200."))), pickGrid());
      } else if (st.phase === "turn") {
        setTurn(st.i);
        const d = def();
        b.append(h("div", { class: "panel", style: `max-width:560px;margin-inline:auto;--c:${tc(st.i)}` },
          h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.i), h("span", { class: "muted", style: "font-weight:600" }, (st.i + 1) + " من " + S.teams.length)),
          h("div", { class: "g-head", style: `--c:${d.c}` }, h("span", { class: "g-ic", html: MINI.icon(d.id, 22) }), h("h3", { style: "font-size:1.6rem" }, d.name)),
          h("p", { style: "font-size:1.05rem" }, d.rule),
          h("p", { class: "muted", style: "font-size:.92rem" }, "واحد من " + S.teams[st.i].name + " يمسك الجهاز. " + d.unit + "."),
          st.res.length ? h("div", { class: "mini-rows" }, st.res.map((r, i) => h("div", { class: "mini-row", style: `--c:${tc(i)}` }, h("span", { class: "rk" }, "✓"), h("span", { class: "nm" }, S.teams[i].name), h("span", { class: "sc" }, r.label)))) : null,
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.phase = "play"; render(); } }, "جاهزين، ابدأ")));
        const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
      } else if (st.phase === "play") {
        const box = h("div", { class: "mg-host" }); b.append(box);
        st.run = MINI.run(st.ch, box, (Date.now() ^ (st.i * 7919)) | 0, (s, label) => {
          st.res[st.i] = { s, label }; st.run = null;
          setTimeout(() => {
            if (st.phase !== "play") return;
            st.i++;
            if (st.i < S.teams.length) { st.phase = "turn"; render(); } else finishRound();
          }, 1600);
        });
      } else {
        const d = def();
        b.append(h("div", { class: "panel", style: "max-width:600px;margin-inline:auto" },
          h("h2", { class: "big-msg", style: "margin:0" }, st.rows.filter((r) => r.win).length > 1 ? "تعادل!" : "الجولة لـ" + S.teams[st.rows[0].i].name),
          h("p", { class: "muted" }, d.name + " · " + d.unit + " · الفايز ياخذ 200"),
          h("div", { class: "mini-rows" }, st.rows.map((r, k) => h("div", { class: "mini-row" + (r.win ? " win" : ""), style: `--c:${tc(r.i)}` }, h("span", { class: "rk" }, r.win ? "👑" : k + 1), h("span", { class: "nm" }, S.teams[r.i].name), h("span", { class: "sc" }, r.label)))),
          left().length ? h("div", { class: "q-row" },
            h("button", { class: "btn btn-gold", type: "button", onclick: () => { st.phase = "pick"; render(); } }, "تحدي ثاني"),
            h("button", { class: "btn btn-soft", type: "button", onclick: () => begin("random") }, "🎲 عشوائي"))
            : h("p", { class: "muted" }, "خلصتوا كل التحديات السريعة في هالجلسة 👏")));
      }
    }
    G.cleanup = () => { if (st.run) st.run.stop(); st.run = null; st.phase = "gone"; };
    render();
  }


  /* ---------- تحديات الشاشة الوحدة: 7 ألعاب يلعبها الكل على نفس الشاشة ---------- */
  const SC_ICON = {"emoji":"<path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/><path d=\"M9 10l.01 0\"/><path d=\"M15 10l.01 0\"/><path d=\"M9.5 15a3.5 3.5 0 0 0 5 0\"/>","proverb":"<path d=\"M10 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5\"/><path d=\"M19 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5\"/>","anagram":"<path d=\"M3 16v-6a2 2 0 1 1 4 0v6\"/><path d=\"M3 13h4\"/><path d=\"M10 8v6a2 2 0 1 0 4 0v-1a2 2 0 1 0 -4 0v1\"/><path d=\"M20.732 12a2 2 0 0 0 -3.732 1v1a2 2 0 0 0 3.726 1.01\"/>","closest":"<path d=\"M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0\"/><path d=\"M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0\"/><path d=\"M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0\"/>","tf":"<path d=\"M7 12l5 5l10 -10\"/><path d=\"M2 12l5 5m5 -5l5 -5\"/>","chrono":"<path d=\"M6.5 7h11\"/><path d=\"M6.5 17h11\"/><path d=\"M6 20v-2a6 6 0 1 1 12 0v2a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1\"/><path d=\"M6 4v2a6 6 0 1 0 12 0v-2a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1\"/>","memory":"<path d=\"M3.604 7.197l7.138 -3.109a.96 .96 0 0 1 1.27 .527l4.924 11.902a1 1 0 0 1 -.514 1.304l-7.137 3.109a.96 .96 0 0 1 -1.271 -.527l-4.924 -11.903a1 1 0 0 1 .514 -1.304l0 .001\"/><path d=\"M15 4h1a1 1 0 0 1 1 1v3.5\"/><path d=\"M20 6c.264 .112 .52 .217 .768 .315a1 1 0 0 1 .53 1.311l-2.298 5.374\"/>"};
  const scIcon = (id, s) => `<svg viewBox="0 0 24 24" width="${s || 24}" height="${s || 24}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SC_ICON[id] || ""}</svg>`;
  const SC_DEF = { id: "screen", name: "تحديات الشاشة", c: "var(--gold)" };
  function screenCard(m, onclick) {
    return h("button", { class: "mini-card sc-card" + playedCls("s:" + m.id), type: "button", onclick },
      h("span", { class: "mi", html: scIcon(m.id, 24) }), playedTag("s:" + m.id) || h("span", { class: "tag" }, m.unit), h("h3", {}, m.name), h("p", {}, m.rule));
  }
  function renderScreens() {
    const box = $("#screenList"); if (!box || !window.SCRN) return;
    box.innerHTML = "";
    SCRN.LIST.forEach((m) => box.append(screenCard(m, () => openGame(Object.assign({}, SC_DEF, { start: () => startScreen(m.id) }), "s:" + m.id))));
    box.append(h("button", { class: "mini-card rand", type: "button", onclick: () => openGame(Object.assign({}, SC_DEF, { start: () => startScreen(null) })) },
      h("span", { class: "mi", html: DICE }), h("h3", {}, "اختاروا بأنفسكم"), h("p", {}, "اختاروا التحديات بنفسكم.")));
  }
  function startScreen(preset) {
    G.noTeams = false; setTurn(null);
    const D = window.SCRN, ROUNDS = { emoji: 6, proverb: 6, anagram: 6, closest: 5, tf: 8, chrono: 4 }, PTS = 200;
    const st = { phase: "pick", id: null, r: 0, items: [], shown: false, cur: null };
    const def = () => D.LIST.find((x) => x.id === st.id);
    const scramble = (w) => { let s = w, k = 0; while (s === w && k++ < 30) s = shuffle([...w]).join(""); return [...s].join(" "); };
    const yr = (y) => (y < 0 ? -y + " ق.م" : String(y));
    const fmt = (n) => Number(n).toLocaleString("en-US");
    function begin(id) {
      const left = D.LIST.filter((x) => !isPlayed("s:" + x.id));
      if (id === "random" ? !left.length : isPlayed("s:" + id)) return toast(PLAYED_MSG);
      st.id = id === "random" ? pick(left).id : id; G.playKey = "s:" + st.id;
      st.r = 0; st.shown = false;
      if (st.id === "memory") { st.cards = shuffle([...D.memory, ...D.memory]).map((e) => ({ e, open: false, by: null })); st.turn = 0; st.flip = []; st.lock = false; st.phase = "memory"; }
      else { st.items = shuffle(D[st.id]).slice(0, ROUNDS[st.id]); st.phase = "round"; prep(); }
      sfx.click(); render();
    }
    function prep() { const it = st.items[st.r]; st.shown = false; st.cur = st.id === "chrono" ? shuffle(it) : st.id === "anagram" ? scramble(it[0]) : null; }
    function next() { st.r++; if (st.r >= st.items.length) { showResults(); return; } prep(); render(); }
    function head(extra) {
      const d = def();
      return h("div", { class: "sc-head" }, h("span", { class: "g-ic", html: scIcon(d.id, 20) }), h("h3", {}, d.name), h("span", { class: "muted num" }, extra));
    }
    function roundView(b) {
      const it = st.items[st.r], d = st.id;
      const timer = makeTimer(d === "closest" || d === "chrono" ? 45 : 30);
      const box = h("div", { class: "panel sc-panel" }, head("الجولة " + (st.r + 1) + " من " + st.items.length));
      let prompt;
      if (d === "emoji") prompt = h("p", { class: "sc-emoji", "aria-label": "إيموجي" }, it[0]);
      else if (d === "proverb") prompt = h("p", { class: "q-text sc-big" }, it[0]);
      else if (d === "anagram") prompt = h("div", {}, h("p", { class: "sc-letters", dir: "rtl" }, st.cur), h("p", { class: "muted", style: "text-align:center;font-weight:600" }, "تلميح: " + it[1]));
      else if (d === "tf") prompt = h("p", { class: "q-text sc-big" }, it[0]);
      else if (d === "closest") prompt = h("p", { class: "q-text sc-big" }, it[0]);
      else if (d === "chrono") prompt = h("div", {}, h("p", { class: "muted", style: "font-weight:600;margin:0 0 10px" }, "رتّبوها من الأقدم للأحدث:"), h("ol", { class: "sc-chrono" }, st.cur.map((e, i) => h("li", {}, h("b", {}, ["أ", "ب", "ج", "د"][i]), e[0]))));
      box.append(prompt);
      const inputs = [];
      if (d === "closest") {
        const grid = h("div", { class: "sc-guess" });
        S.teams.forEach((t, i) => { const inp = h("input", { class: "input num", id: "guess-" + i, type: "number", inputmode: "numeric", placeholder: "تخمين " + t.name, "aria-label": "تخمين " + t.name }); inputs.push(inp); grid.append(h("label", { style: `--c:${tc(i)}` }, h("span", {}, t.name), inp)); });
        box.append(grid);
      }
      const ans = h("div"), actions = h("div", { class: "q-row", style: "margin-top:16px" });
      const reveal = h("button", { class: "btn btn-gold", type: "button" }, d === "closest" ? "اكشف الجواب واحسب الأقرب" : "اكشف الجواب");
      reveal.onclick = () => {
        timer.stop(); st.shown = true; actions.innerHTML = "";
        if (d === "chrono") {
          const ord = [...it].sort((a, b) => a[1] - b[1]);
          ans.append(h("div", { class: "q-answer" }, h("small", {}, "الترتيب الصح"), h("ol", { class: "sc-chrono done" }, ord.map((e) => h("li", {}, h("b", { class: "num" }, yr(e[1])), e[0])))));
        } else if (d === "closest") {
          const real = it[1];
          const res = inputs.map((inp, i) => { const v = parseFloat(latin(inp.value)); return { i, v, diff: isNaN(v) ? Infinity : Math.abs(v - real) }; });
          const best = Math.min(...res.map((r) => r.diff));
          ans.append(h("div", { class: "q-answer" }, h("small", {}, "الجواب"), h("span", { class: "num" }, fmt(real))),
            h("div", { class: "mini-rows" }, res.slice().sort((a, b) => a.diff - b.diff).map((r) => h("div", { class: "mini-row" + (r.diff === best && best < Infinity ? " win" : ""), style: `--c:${tc(r.i)}` },
              h("span", { class: "rk" }, r.diff === best && best < Infinity ? "👑" : "·"), h("span", { class: "nm" }, S.teams[r.i].name), h("span", { class: "sc num" }, isNaN(r.v) ? "ما كتب" : fmt(r.v) + " (فرق " + fmt(r.diff) + ")")))));
          if (best < Infinity) { res.filter((r) => r.diff === best).forEach((r) => addScore(r.i, PTS)); sfx.good(); } else sfx.bad();
          actions.append(h("button", { class: "btn btn-gold", type: "button", "data-focus": true, onclick: next }, st.r + 1 >= st.items.length ? "النتيجة" : "الجولة الجاية"));
        } else {
          const a = d === "tf" ? (it[1] ? "صح ✓" : "خطأ ✗") : d === "anagram" ? it[0] : it[1];
          ans.append(h("div", { class: "q-answer" }, h("small", {}, "الجواب"), a));
        }
        if (d !== "closest") {
          const aw = h("div", { class: "award" });
          S.teams.forEach((t, i) => aw.append(h("button", { class: "btn", type: "button", style: `--c:${tc(i)}`, onclick: () => { sfx.good(); addScore(i, PTS); next(); } }, t.name + " جاب الجواب")));
          aw.append(h("button", { class: "btn btn-ghost", type: "button", onclick: () => { sfx.bad(); next(); } }, "ولا أحد"));
          actions.append(aw);
        }
        const f = actions.querySelector("button"); if (f) f.focus({ preventScroll: true });
      };
      actions.append(reveal);
      box.append(h("div", { class: "q-row split", style: "margin-top:14px" }, timer.el, h("span", { class: "pts num" }, PTS + " نقطة")), ans, actions);
      b.append(box);
      timer.start();
    }
    function memoryView(b) {
      setTurn(st.turn);
      const left = st.cards.filter((c) => c.by == null).length / 2;
      const box = h("div", { class: "panel sc-panel" }, head("باقي " + left + " أزواج"),
        h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.turn), h("span", { class: "muted", style: "font-weight:600" }, "كل زوج بـ100، واللي يطابق يكمل")));
      const grid = h("div", { class: "mem-grid" });
      st.cards.forEach((c, k) => grid.append(h("button", {
        class: "mem-card" + (c.open || c.by != null ? " up" : "") + (c.by != null ? " got" : ""), type: "button",
        style: c.by != null ? `--c:${tc(c.by)}` : null, disabled: c.by != null || null,
        "aria-label": c.open || c.by != null ? c.e : "كرت مقلوب " + (k + 1),
        onclick: () => flip(k) }, h("span", {}, c.open || c.by != null ? c.e : ""))));
      box.append(grid); b.append(box);
    }
    function flip(k) {
      const c = st.cards[k];
      if (st.lock || c.open || c.by != null) return;
      c.open = true; st.flip.push(k); sfx.click(); render();
      if (st.flip.length < 2) return;
      st.lock = true;
      const [a, z] = st.flip.map((i) => st.cards[i]);
      setTimeout(() => {
        if (st.phase !== "memory") return;
        if (a.e === z.e) { a.by = z.by = st.turn; addScore(st.turn, 100); sfx.good(); }
        else { st.turn = (st.turn + 1) % S.teams.length; sfx.bad(); }
        a.open = z.open = false; st.flip = []; st.lock = false; render();
        if (st.cards.every((x) => x.by != null)) setTimeout(() => showResults(), 600);
      }, a.e === z.e ? 450 : 950);
    }
    function render() {
      stopTimers();
      const b = body(); b.innerHTML = "";
      if (st.phase === "pick") {
        setTurn(null);
        const grid = h("div", { class: "mini-grid" });
        D.LIST.forEach((m) => grid.append(screenCard(m, () => begin(m.id))));
        grid.append(h("button", { class: "mini-card rand", type: "button", onclick: () => begin("random") }, h("span", { class: "mi", html: DICE }), h("h3", {}, "عشوائي"), h("p", {}, "خل الحظ يختار التحدي")));
        b.append(h("div", { class: "band-head", style: "margin-bottom:14px" }, h("div", {}, h("h2", { style: "font-size:1.8rem" }, "تحديات الشاشة"), h("p", {}, "أسرع جواب ياخذ النقاط."))), grid);
      } else if (st.phase === "round") { setTurn(null); roundView(b); }
      else if (st.phase === "memory") memoryView(b);
    }
    G.cleanup = () => { st.phase = "gone"; };
    if (preset) begin(preset); else render();
  }

  /* ---------- الخلطة (شاشة وحدة): جولتين أسئلة ثم تحدي سريع، 9 جولات ---------- */
  const MIX_PLAN = ["q", "q", "m", "q", "q", "m", "q", "q", "m"];
  const MIX_PTS = { 1: 100, 2: 200, 3: 300 };
  const mixLvl = (r) => (r < 3 ? 1 : r < 6 ? 2 : 3);
  const mixTrack = (r) => h("div", { class: "mix-track", "aria-label": "الجولات" }, MIX_PLAN.map((k, i) =>
    h("span", { class: "mix-step" + (k === "m" ? " m" : "") + (i < r ? " done" : "") + (i === r ? " cur" : "") }, k === "q" ? "؟" : "⚡")));
  function startMix() {
    G.noTeams = false; setTurn(null);
    const ids = selectedIds();
    const st = { r: 0, phase: "intro", ti: 0, mc: null, picked: null, ch: null, res: [], rows: null, run: null };
    let timer = null;
    function render() {
      if (timer && st.phase !== "q") { timer.stop(); timer = null; }
      if (st.run && st.phase !== "mplay") { st.run.stop(); st.run = null; }
      const b = body(); b.innerHTML = "";
      const kind = MIX_PLAN[st.r], lvl = mixLvl(st.r);
      b.append(h("div", { class: "mix-head" },
        h("div", {}, h("b", {}, "الجولة " + (st.r + 1) + " من " + MIX_PLAN.length),
          h("span", { class: "muted" }, kind === "q" ? " · سؤال لكل فريق بـ" + MIX_PTS[lvl] + " نقطة" : " · تحدي سريع، الفايز ياخذ 200")),
        mixTrack(st.r)));
      const panel = h("div", { class: "panel mix-panel" });
      b.append(panel);
      if (st.phase === "intro") {
        setTurn(null);
        panel.append(h("h3", { class: "big-msg", style: "margin:0" }, kind === "q" ? "جولة أسئلة" : "جولة تحدي"),
          h("p", { class: "muted" }, kind === "q" ? "سؤال لكل فريق: 4 خيارات و20 ثانية. الصح بـ" + MIX_PTS[lvl] + " نقطة." : "تحدي مهارة عشوائي، والأفضل ياخذ 200."),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.ti = 0; st.res = []; if (kind === "q") askQ(); else { st.ch = pick(MINI.LIST).id; st.phase = "mturn"; render(); } } }, "ابدأ الجولة"));
      } else if (st.phase === "q" || st.phase === "qrev") {
        setTurn(st.ti);
        if (st.phase === "q") timer = makeTimer(20, { onEnd: () => reveal(null) });
        panel.append(h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.ti), timer ? timer.el : h("span", { class: "pts num", style: "color:var(--gold);font-weight:800;font-size:1.5rem" }, MIX_PTS[lvl])),
          h("div", { class: "q-head" }, h("span", {}, catName(st.mc.cat)), h("span", { class: "pts" }, MIX_PTS[lvl])),
          h("p", { class: "q-text", style: "margin:6px 0" }, st.mc.q));
        const box = mcBlock(st.mc, (i) => reveal(i), st.phase !== "q");
        if (st.phase === "qrev") [...box.children].forEach((el, i) => { if (i === st.mc.ci) el.classList.add("correct"); else if (i === st.picked) el.classList.add("wrong"); });
        panel.append(box);
        if (st.phase === "qrev") {
          const ok = st.picked === st.mc.ci, last = st.ti + 1 >= S.teams.length;
          panel.append(h("p", { class: "feed " + (ok ? "ok" : "bad") }, ok ? "صح! +" + MIX_PTS[lvl] + " لـ" + S.teams[st.ti].name : (st.picked == null ? "خلص الوقت. " : "غلط. ") + "الإجابة: " + st.mc.a),
            h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => (last ? nextRound() : (st.ti++, askQ())) }, last ? (st.r + 1 >= MIX_PLAN.length ? "شوف النتيجة" : "الجولة الجاية") : "دور " + S.teams[st.ti + 1].name));
        }
        if (timer) timer.start();
      } else if (st.phase === "mturn") {
        setTurn(st.ti);
        const d = MINI.get(st.ch);
        panel.append(h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.ti), h("span", { class: "muted", style: "font-weight:600" }, (st.ti + 1) + " من " + S.teams.length)),
          h("div", { class: "g-head", style: `--c:${d.c}` }, h("span", { class: "g-ic", html: MINI.icon(d.id, 22) }), h("h3", { style: "font-size:1.6rem" }, d.name)),
          h("p", {}, d.rule), h("p", { class: "muted", style: "font-size:.92rem" }, "واحد من " + S.teams[st.ti].name + " يمسك الجهاز. " + d.unit + "."),
          st.res.length ? h("div", { class: "mini-rows" }, st.res.map((r, i) => h("div", { class: "mini-row", style: `--c:${tc(i)}` }, h("span", { class: "rk" }, "✓"), h("span", { class: "nm" }, S.teams[i].name), h("span", { class: "sc" }, r.label)))) : "",
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => { st.phase = "mplay"; render(); } }, "جاهزين، ابدأ"));
      } else if (st.phase === "mplay") {
        panel.classList.remove("panel"); panel.style.cssText = "";
        const box = h("div", { class: "mg-host" }); panel.append(box);
        st.run = MINI.run(st.ch, box, (Date.now() ^ (st.ti * 7919)) | 0, (s, label) => {
          st.res[st.ti] = { s, label }; st.run = null;
          setTimeout(() => { if (st.phase !== "mplay") return; st.ti++; if (st.ti < S.teams.length) { st.phase = "mturn"; render(); } else finishM(); }, 1500);
        });
      } else if (st.phase === "mround") {
        const d = MINI.get(st.ch), ties = st.rows.filter((r) => r.win).length > 1;
        panel.append(h("h3", { class: "big-msg", style: "margin:0" }, ties ? "تعادل!" : "التحدي لـ" + S.teams[st.rows[0].i].name),
          h("p", { class: "muted" }, d.name + " · " + d.unit),
          h("div", { class: "mini-rows" }, st.rows.map((r, k) => h("div", { class: "mini-row" + (r.win ? " win" : ""), style: `--c:${tc(r.i)}` }, h("span", { class: "rk" }, r.win ? "👑" : k + 1), h("span", { class: "nm" }, S.teams[r.i].name), h("span", { class: "sc" }, r.label)))),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: nextRound }, st.r + 1 >= MIX_PLAN.length ? "شوف النتيجة" : "الجولة الجاية"));
      }
      const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
    }
    function askQ() { st.mc = drawMC(ids, mixLvl(st.r), null, "mix"); st.picked = null; st.phase = "q"; render(); }
    function reveal(i) {
      if (st.phase !== "q") return;
      st.picked = i; st.phase = "qrev";
      if (i === st.mc.ci) { addScore(st.ti, MIX_PTS[mixLvl(st.r)]); sfx.good(); } else sfx.bad();
      render();
    }
    function finishM() {
      const rows = st.res.map((r, i) => ({ i, s: r.s, label: r.label })).sort((a, b) => MINI.cmp(st.ch, b.s, a.s));
      const top = rows[0].s;
      rows.forEach((r) => { r.win = r.s === top; if (r.win) addScore(r.i, 200); });
      st.rows = rows; st.phase = "mround"; sfx.win(); confetti(); render();
    }
    function nextRound() { st.r++; if (st.r >= MIX_PLAN.length) { st.phase = "gone"; return showResults(); } st.phase = "intro"; render(); }
    G.cleanup = () => { if (timer) timer.stop(); if (st.run) st.run.stop(); st.run = null; st.phase = "gone"; };
    render();
  }

  /* ---------- 7. البقاء (شاشة وحدة) ---------- */
  function startSurvive() {
    G.noTeams = false; setTurn(null);
    const ids = selectedIds();
    const saved = store.get("svplayers", null);
    const st = {
      players: (saved || S.teams.flatMap((t, i) => [{ name: "لاعب " + (i * 2 + 1), team: i }, { name: "لاعب " + (i * 2 + 2), team: i }])).map((p) => ({ name: p.name, team: Math.min(p.team, S.teams.length - 1), out: false })),
      phase: "setup", round: 0, mc: null, wrong: new Set(), msg: null
    };
    const save2 = () => store.set("svplayers", st.players.map((p) => ({ name: p.name, team: p.team })));
    const alive = () => st.players.filter((p) => !p.out);
    function render() {
      stopTimers();
      const b = body(); b.innerHTML = "";
      const side = h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "الفرق"));
      S.teams.forEach((t, i) => {
        const ps = st.players.filter((p) => p.team === i);
        side.append(h("div", { class: "lteam", style: `--c:${tc(i)};min-height:0` }, h("h4", {}, t.name + " · " + ps.filter((p) => !p.out).length + " باقي"),
          h("ul", {}, ps.map((p) => h("li", { class: p.out ? "off" : "" }, p.out ? h("s", {}, p.name) : p.name)))));
      });
      let main;
      if (st.phase === "setup") {
        const list = h("div", { class: "players" });
        st.players.forEach((p, i) => {
          const inp = h("input", { id: "sv-name-" + i, value: p.name, maxlength: "16", "aria-label": "اسم اللاعب " + (i + 1) });
          inp.oninput = () => { p.name = inp.value || "لاعب"; save2(); };
          const sel = h("select", { class: "input", id: "sv-team-" + i, style: "width:auto;min-height:40px", "aria-label": "فريق " + p.name }, S.teams.map((t, ti) => h("option", { value: ti, selected: ti === p.team }, t.name)));
          sel.onchange = () => { p.team = +sel.value; save2(); render(); };
          list.append(h("div", { class: "player-row", style: `box-shadow:inset 4px 0 0 ${tc(p.team)}` }, inp, sel,
            st.players.length > 2 ? h("button", { class: "icon-btn", type: "button", "aria-label": "احذف " + p.name, html: ICON.trash, onclick: () => { st.players.splice(i, 1); save2(); render(); } }) : null));
        });
        const teamsIn = new Set(st.players.map((p) => p.team)).size;
        main = h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "اللاعبين"),
          h("p", { class: "muted", style: "font-size:.92rem" }, "كل لاعب يقول جوابه أو يكتبه بورقة. بعد الكشف حددوا مين غلط عشان يطلع. الوقت يقل: 20، 15، 10، 7 ثواني."),
          list,
          h("button", { class: "add-team", type: "button", onclick: () => { st.players.push({ name: "لاعب " + (st.players.length + 1), team: st.players.length % S.teams.length, out: false }); save2(); render(); } }, "+ أضف لاعب"),
          h("button", { class: "btn btn-gold", type: "button", disabled: teamsIn < 2 || null, onclick: next }, teamsIn < 2 ? "يحتاج لاعبين من فريقين" : "ابدأ البقاء"));
      } else if (st.phase === "ask" || st.phase === "reveal") {
        const stage = svStage(st.round);
        const opts = h("div", { class: "opts" });
        st.mc.opts.forEach((o, i) => opts.append(h("div", { class: "opt" + (st.phase === "reveal" && i === st.mc.ci ? " correct" : ""), style: "display:grid;place-items:center" }, o)));
        main = h("div", { class: "panel" },
          h("div", { class: "q-head" }, h("span", {}, `السؤال ${st.round + 1} · ${SV_STAGES[stage]}`), h("span", { class: "muted" }, alive().length + " باقين")),
          h("p", { class: "q-text", style: "margin:6px 0" }, st.mc.q), opts);
        if (st.phase === "ask") {
          const timer = makeTimer(svSecs(st.round), { onEnd: () => { st.phase = "reveal"; render(); } });
          main.append(h("div", { class: "q-row split" }, timer.el, h("button", { class: "btn btn-gold", type: "button", onclick: () => { st.phase = "reveal"; render(); } }, "اكشف الإجابة")));
          timer.start();
        } else {
          const chips = h("div", { class: "chips" });
          alive().forEach((p) => chips.append(h("button", { class: "cat-chip", type: "button", "aria-pressed": st.wrong.has(p) ? "true" : "false", style: `border-color:${tc(p.team)}`, onclick: () => { st.wrong.has(p) ? st.wrong.delete(p) : st.wrong.add(p); render(); } }, p.name)));
          main.append(h("div", { class: "field" }, h("label", {}, "مين غلط أو ما لحق؟"), chips),
            h("button", { class: "btn btn-gold", type: "button", onclick: eliminate }, st.wrong.size ? "طلّعهم والسؤال التالي" : "كلهم صح، السؤال التالي"));
        }
        if (st.msg) main.append(h("div", { class: "notice" }, st.msg));
      }
      b.append(h("div", { class: "bomb-layout" }, main, side));
    }
    function next() { st.mc = svQ(ids, svStage(st.round)); st.wrong = new Set(); st.phase = "ask"; sfx.click(); render(); }
    function eliminate() {
      const al = alive();
      if (st.wrong.size && st.wrong.size === al.length) { st.msg = "كلكم غلطتوا، فتكملون كلكم"; }
      else { st.wrong.forEach((p) => (p.out = true)); st.msg = st.wrong.size ? "طلع: " + [...st.wrong].map((p) => p.name).join("، ") : null; if (st.wrong.size) sfx.bad(); }
      const teams = new Set(alive().map((p) => p.team));
      if (teams.size <= 1) { const w = [...teams][0]; if (w != null) addScore(w, 1000); stopTimers(); return showResults(); }
      st.round++; next();
    }
    render();
  }

  /* ---------- 8. الهرم (شاشة وحدة) ---------- */
  function startPyramid() {
    G.noTeams = false;
    const ids = selectedIds(), n = S.teams.length;
    const st = { lv: S.teams.map(() => 0), turn: 0, phase: "intro", left: 240, mc: null, last: null, msg: null };
    let clock = null;
    G.cleanup = G.pause = () => clearInterval(clock);
    const names = () => S.teams.map((t) => t.name);
    function nextTurn(from) { for (let k = 1; k <= n; k++) { const t = (from + k) % n; if (st.lv[t] < 7) return t; } return -1; }
    function render() {
      setTurn(st.phase === "climb" ? st.turn : null);
      const b = body(); b.innerHTML = "";
      const mm = Math.floor(st.left / 60) + ":" + String(st.left % 60).padStart(2, "0");
      const right = h("div", { style: "display:grid;gap:16px" });
      if (st.phase === "intro") right.append(h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "القواعد"),
        h("p", { class: "muted" }, "4 دقائق للكل، وكل فريق يجاوب بدوره. الصح يطلّعكم مرحلة، والغلط ينزّلكم. آخر الوقت: اللي بالقمة لحاله ياخذ 1000. أكثر من فريق؟ يتسابقون على معادلة."),
        h("button", { class: "btn btn-gold", type: "button", onclick: begin }, "ابدأ الهرم")));
      else if (st.phase === "climb") {
        const opts = mcBlock(st.mc, answer);
        right.append(h("div", { class: "panel" },
          h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.turn), h("span", { class: "muted", style: "font-weight:600" }, "المرحلة " + (st.lv[st.turn] + 1))),
          h("p", { class: "q-text", style: "margin:6px 0" }, st.mc.q), opts,
          st.last ? h("p", { class: "feed " + (st.last.ok ? "ok" : "bad") }, st.last.t) : null));
      } else right.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t),
        h("button", { class: "btn btn-gold", type: "button", onclick: () => showResults() }, "شوف النتيجة")));
      b.append(h("div", { class: "turn-bar" }, h("span", { class: "big-msg num", id: "pyClock" }, mm), h("span", { class: "muted", style: "font-weight:600" }, "الوقت الباقي للعبة كلها")),
        h("div", { class: "ladder-layout", style: "grid-template-columns:1fr 1fr" }, pyramidEl(st.lv, names()), right));
    }
    function begin() {
      st.phase = "climb"; st.mc = pyQ(ids, 0); sfx.click();
      clock = setInterval(() => { st.left--; const el = $("#pyClock"); if (el) el.textContent = Math.floor(st.left / 60) + ":" + String(st.left % 60).padStart(2, "0"); if (st.left <= 10 && st.left > 0) sfx.tick(); if (st.left <= 0) endClimb(); }, 1000);
      render();
    }
    function answer(i, btn) {
      if (st.phase !== "climb") return;
      const t = st.turn, ok = i === st.mc.ci;
      btn.classList.add(ok ? "correct" : "wrong"); body().querySelectorAll(".opt").forEach((o) => (o.disabled = true));
      ok ? sfx.good() : sfx.bad();
      const before = st.lv[t];
      st.lv[t] = ok ? Math.min(7, st.lv[t] + 1) : Math.max(0, st.lv[t] - 1);
      st.last = { ok, t: S.teams[t].name + (ok ? " طلعوا مرحلة" + (st.lv[t] === 7 ? " ووصلوا القمة!" : "") : (before > 0 ? " غلطوا ونزلوا مرحلة" : " غلطوا") + ". الإجابة: " + st.mc.a) };
      setTimeout(() => {
        if (st.phase !== "climb") return;
        const nt = nextTurn(t);
        if (nt === -1) return endClimb();
        st.turn = nt; st.mc = pyQ(ids, st.lv[nt]); render();
      }, ok ? 700 : 1600);
    }
    function endClimb() {
      if (st.phase !== "climb") return;
      clearInterval(clock); st.phase = "end";
      const tops = st.lv.map((v, i) => (v >= 7 ? i : -1)).filter((i) => i >= 0);
      if (!tops.length) { st.msg = { t: "محد وصل القمة، ولا أحد ياخذ نقاط", c: "var(--coral)" }; sfx.bad(); return render(); }
      if (tops.length === 1) { addScore(tops[0], 1000); st.msg = { t: S.teams[tops[0]].name + " وصلوا القمة لحالهم! +1000", c: tc(tops[0]) }; sfx.win(); confetti(); return render(); }
      render();
      const e = equationQ();
      questionModal({
        head: "مواجهة المعادلة: " + tops.map((i) => S.teams[i].name).join(" ضد "), pts: 1000, q: "حل المعادلة، كم قيمة س؟  ⁦" + e.eq + "⁩", a: "س = " + e.a, time: 15, teams: tops,
        onAward: (i) => { if (i != null) { addScore(i, 1000); st.msg = { t: S.teams[i].name + " حلوا المعادلة أول! +1000", c: tc(i) }; } else st.msg = { t: "محد حل المعادلة، ولا أحد ياخذ نقاط", c: "var(--coral)" }; render(); }
      });
    }
    render();
  }

  /* ---------- 9. سيطر على الخريطة ---------- */
  // جزيرة 12 منطقة (3 صفوف × 4). الحدود مشتركة فتتطابق، والسواحل متعرجة.
  const MAP = (() => {
    const R = 3, C = 4, W = 600, H = 420, J0 = [[0, 0], [9, -14], [-12, 10], [14, 6], [-8, -10], [6, 12], [-14, -6], [10, -8], [-6, 14], [12, 9], [-10, -12], [8, 4], [-4, 10], [13, -9], [-11, 7], [5, -13], [9, 11], [-13, -4], [7, 8], [-9, 13]];
    const vx = (r, c) => { const j = J0[(r * 5 + c) % J0.length], edge = r === 0 || r === R || c === 0 || c === C;
      let x = 40 + c * (W - 80) / C + j[0], y = 34 + r * (H - 68) / R + j[1];
      if (edge) { const cx = W / 2, cy = H / 2, k = ((r + c) % 3 === 0) ? 0.94 : 1; x = cx + (x - cx) * k; y = cy + (y - cy) * k; }
      return [x, y]; };
    const mid = (a, b, s, out) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, o = s * (out ? 16 : 9); return [(a[0] + b[0]) / 2 - dy / L * o, (a[1] + b[1]) / 2 + dx / L * o]; };
    const hs = (r, c) => ((r * 7 + c * 3) % 5) - 2, vs = (r, c) => ((r * 3 + c * 5) % 5) - 2;
    const hm = (r, c) => mid(vx(r, c), vx(r, c + 1), (r === 0 || r === R) ? (r === 0 ? -1 : 1) * (1 + Math.abs(hs(r, c)) / 2) : hs(r, c) / 2, r === 0 || r === R);
    const vm = (r, c) => mid(vx(r, c), vx(r + 1, c), (c === 0 || c === C) ? (c === 0 ? 1 : -1) * (1 + Math.abs(vs(r, c)) / 2) : vs(r, c) / 2, c === 0 || c === C);
    const NAMES = ["رأس الجمل", "خليج اللؤلؤ", "حصن المرسى", "جبل الصقر", "وادي الهيل", "تل القهوة", "كهف المرجان", "واحة النخيل", "كثبان الذهب", "قلعة الرمل", "قرية الدلّة", "سهل الخزامى"];
    const SPECIAL = { 5: "cap", 2: "fort", 9: "fort", 6: "gem" };
    const regions = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const k = r * C + c, pts = [vx(r, c), hm(r, c), vx(r, c + 1), vm(r, c + 1), vx(r + 1, c + 1), hm(r + 1, c), vx(r + 1, c), vm(r, c)];
      const n = []; if (r > 0) n.push(k - C); if (r < R - 1) n.push(k + C); if (c > 0) n.push(k - 1); if (c < C - 1) n.push(k + 1);
      const cx = pts.filter((_, i) => i % 2 === 0).reduce((a, p) => a + p[0], 0) / 4, cy = pts.filter((_, i) => i % 2 === 0).reduce((a, p) => a + p[1], 0) / 4;
      regions.push({ k, name: NAMES[k], sp: SPECIAL[k] || null, n, cx, cy, d: "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L") + "Z" });
    }
    const HOMES = { 2: [0, 11], 3: [0, 3, 9], 4: [0, 3, 8, 11] };
    const TURNS = { 1: 6, 2: 7, 3: 5, 4: 4 };
    const SP = { cap: ["👑", "العاصمة: تحسب منطقتين"], fort: ["🏰", "القلعة: سؤالها صعب، وما تنهاجم"], gem: ["🎁", "الكنز: اللي ياخذه ياخذ دور إضافي"] };
    const worth = (k) => (regions[k].sp === "cap" ? 2 : 1);
    const tally = (own, n) => Array.from({ length: n }, (_, t) => own.reduce((a, o, k) => a + (o === t ? worth(k) : 0), 0));
    // المناطق اللي يقدر الفريق يختارها: جنب أرضه، مو له، ومو قلعة مملوكة. اللي ما عنده أرض يختار أي وحدة.
    function targets(own, t) {
      const mine = own.some((o) => o === t);
      return regions.filter((g) => own[g.k] !== t && !(g.sp === "fort" && own[g.k] != null) && (!mine || g.n.some((x) => own[x] === t))).map((g) => g.k);
    }
    function svg(own, o) {
      o = o || {}; const col = o.col || tc;
      let s = `<svg class="map-svg" viewBox="0 0 600 420" role="img" aria-label="خريطة الجزيرة"><rect x="0" y="0" width="600" height="420" rx="22" class="map-sea"/>`;
      s += `<g class="map-waves">${[[70, 18], [470, 402], [560, 120], [30, 300]].map(([x, y]) => `<path d="M${x} ${y} q8 -6 16 0 t16 0"/>`).join("")}</g>`;
      regions.forEach((g) => {
        const ow = own[g.k], can = o.can && o.can.includes(g.k), hot = o.hot === g.k;
        s += `<path data-k="${g.k}" d="${g.d}" class="map-reg${ow != null ? " owned" : ""}${can ? " can" : ""}${hot ? " hot" : ""}" style="${ow != null ? `--c:${col(ow)}` : ""}"${can ? ` tabindex="0" role="button" aria-label="${g.name}"` : ""}/>`;
      });
      regions.forEach((g) => {
        const ic = g.sp ? SP[g.sp][0] : "";
        s += `<g class="map-lbl" pointer-events="none">${ic ? `<text x="${g.cx}" y="${g.cy - 8}" text-anchor="middle" font-size="22">${ic}</text>` : ""}<text x="${g.cx}" y="${g.cy + (ic ? 18 : 6)}" text-anchor="middle" class="map-nm">${g.name}</text></g>`;
      });
      return s + "</svg>";
    }
    return { regions, HOMES, TURNS, SP, worth, tally, targets, svg };
  })();
  ART.map = () => { const own = [0, 0, null, null, 0, null, 1, 1, null, null, 1, 1]; return MAP.svg(own, { col: (t) => (t ? "var(--coral)" : "var(--gold)") }).replace('class="map-svg"', 'class="map-svg art-map"'); };

  function startMap() {
    G.noTeams = false; setTurn(null);
    const ids = selectedIds(), n = S.teams.length;
    const own = Array(12).fill(null); (MAP.HOMES[n] || MAP.HOMES[4]).forEach((k, t) => (own[k] = t));
    const st = { phase: "pick", turn: 0, left: MAP.TURNS[n] * n, target: null, mc: null, picked: null, msg: null, extra: false, run: null };
    let timer = null;
    G.cleanup = () => { if (timer) timer.stop(); if (st.run) st.run.stop(); st.run = null; st.phase = "gone"; };
    const side = () => {
      const sc = MAP.tally(own, n);
      return h("div", { class: "panel map-side" }, h("h3", { style: "font-size:1.3rem" }, "المناطق"),
        h("div", { class: "mini-rows" }, S.teams.map((t, i) => h("div", { class: "mini-row" + (st.turn === i && st.phase !== "end" ? " win" : ""), style: `--c:${tc(i)}` }, h("span", { class: "rk" }, initial(t.name)), h("span", { class: "nm" }, t.name), h("span", { class: "sc num" }, sc[i])))),
        h("p", { class: "muted", style: "font-size:.88rem;margin:0" }, "باقي " + st.left + " دور"),
        h("ul", { class: "map-legend" }, Object.values(MAP.SP).map(([i, t]) => h("li", {}, i + " " + t))));
    };
    function render() {
      if (timer) { timer.stop(); timer = null; }
      setTurn(st.phase === "end" ? null : st.turn);
      const b = body(); b.innerHTML = "";
      const can = st.phase === "pick" ? MAP.targets(own, st.turn) : [];
      const mapBox = h("div", { class: "map-box", html: MAP.svg(own, { can, hot: st.target }) });
      mapBox.querySelectorAll(".map-reg.can").forEach((el) => { const go = () => choose(+el.dataset.k); el.addEventListener("click", go); el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }); });
      const panel = h("div", { class: "panel" });
      const g = st.target != null ? MAP.regions[st.target] : null, def = g && own[g.k] != null ? own[g.k] : null;
      if (st.phase === "pick") {
        panel.append(h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.turn), st.extra ? h("span", { class: "tag new" }, "🎁 دور إضافي") : ""),
          h("p", {}, can.length ? "اختاروا منطقة مضيئة. الفاضية سؤال لكم، وأرض الخصم مواجهة." : "ما فيه منطقة متاحة هالدور."),
          !can.length ? h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => endTurn(false) }, "الدور اللي بعده") : "");
        if (st.msg) panel.append(h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t));
      } else if (st.phase === "q" || st.phase === "qrev") {
        panel.append(h("div", { class: "turn-bar", style: "margin:0" }, turnPill(st.turn), st.phase === "q" ? (timer = makeTimer(g.sp === "fort" ? 25 : 20, { onEnd: () => answer(null) })).el : null),
          h("div", { class: "q-head" }, h("span", {}, (g.sp ? MAP.SP[g.sp][0] + " " : "") + g.name), h("span", { class: "muted" }, catName(st.mc.cat))),
          h("p", { class: "q-text", style: "margin:6px 0" }, st.mc.q));
        const box = mcBlock(st.mc, (i) => answer(i), st.phase !== "q");
        if (st.phase === "qrev") [...box.children].forEach((el, i) => { if (i === st.mc.ci) el.classList.add("correct"); else if (i === st.picked) el.classList.add("wrong"); });
        panel.append(box);
        if (st.phase === "qrev") panel.append(h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t), h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: () => endTurn(false) }, "كمّل"));
      } else if (st.phase === "duel") {
        panel.append(h("h3", { class: "big-msg", style: "margin:0" }, "⚔️ مواجهة"),
          h("p", {}, S.teams[st.turn].name + " يهاجمون " + g.name + " من " + S.teams[def].name + "."),
          h("p", { class: "muted" }, "سؤال للفريقين: أسرع جواب صح ياخذ المنطقة. محد عرف؟ تبقى لأصحابها."),
          h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: duelQ }, "طلّع السؤال"));
      } else if (st.phase === "end") {
        panel.append(h("div", { class: "notice", style: `--c:${st.msg.c}` }, st.msg.t), h("button", { class: "btn btn-gold", type: "button", "data-go": true, onclick: results }, "شوف النتيجة"));
      }
      b.append(h("div", { class: "map-layout" }, mapBox, h("div", { style: "display:grid;gap:16px;align-content:start" }, panel, side())));
      if (timer) timer.start();
      const go = b.querySelector("[data-go]"); if (go) go.focus({ preventScroll: true });
    }
    function choose(k) {
      if (st.phase !== "pick" || !MAP.targets(own, st.turn).includes(k)) return;
      sfx.click(); st.target = k; st.msg = null;
      const g = MAP.regions[k];
      if (own[k] == null) { st.mc = drawMC(ids, g.sp === "fort" ? 3 : 2, null, "map") || mathMC(); st.picked = null; st.phase = "q"; }
      else st.phase = "duel";
      render();
    }
    function take(k, t) {
      const g = MAP.regions[k]; own[k] = t;
      if (g.sp === "gem" && t === st.turn) st.extra = true;
    }
    function answer(i) {
      if (st.phase !== "q") return;
      const g = MAP.regions[st.target], ok = i === st.mc.ci;
      st.picked = i; st.phase = "qrev";
      if (ok) { take(st.target, st.turn); sfx.good(); st.msg = { t: S.teams[st.turn].name + " أخذوا " + g.name + "!" + (g.sp === "gem" ? " ولهم دور إضافي 🎁" : g.sp === "cap" ? " (تحسب منطقتين)" : ""), c: tc(st.turn) }; }
      else { sfx.bad(); st.msg = { t: (i == null ? "خلص الوقت. " : "غلط. ") + "الإجابة: " + st.mc.a + ". " + g.name + " تبقى فاضية.", c: "var(--coral)" }; }
      render();
    }
    function duelQ() {
      const k = st.target, g = MAP.regions[k], def = own[k], att = st.turn;
      const q = drawMC(ids, 2, null, "map") || mathMC();
      questionModal({ head: "⚔️ " + g.name + ": " + S.teams[att].name + " ضد " + S.teams[def].name, q: q.q, a: q.a, time: 20, teams: [att, def],
        onAward: (w) => {
          if (w === att) { take(k, att); st.msg = { t: S.teams[att].name + " انتزعوا " + g.name + " من " + S.teams[def].name + "!" + (g.sp === "gem" ? " ولهم دور إضافي 🎁" : ""), c: tc(att) }; }
          else st.msg = { t: S.teams[def].name + " دافعوا عن " + g.name + (w == null ? " (محد عرفها)" : "") + ".", c: tc(def) };
          endTurn(true);
        } });
    }
    function endTurn(fromDuel) {
      const extra = st.extra; st.extra = false; st.target = null; st.mc = null;
      if (!fromDuel) st.msg = null;
      st.left--;
      if (st.left <= 0 || own.every((o) => o != null && o === own[0])) return finishMap();
      if (extra) st.extra = true; else st.turn = (st.turn + 1) % n;
      st.phase = "pick";
      render();
    }
    function finishMap() {
      const sc = MAP.tally(own, n), top = Math.max(...sc), w = sc.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
      sc.forEach((v, i) => addScore(i, v * 100));
      st.phase = "end"; setTurn(null);
      st.msg = w.length > 1 ? { t: "تعادل بين " + w.map((i) => S.teams[i].name).join(" و") + " بـ" + top + " مناطق", c: "var(--gold)" } : { t: S.teams[w[0]].name + " سيطروا على الجزيرة بـ" + top + " مناطق! 🏆", c: tc(w[0]) };
      if (w.length === 1) { sfx.win(); confetti(); }
      render();
    }
    function results() {
      const sc = MAP.tally(own, n);
      showResults(S.teams.map((t, i) => ({ name: t.name, s: sc[i], label: sc[i] + " مناطق", c: tc(i) })).sort((a, b) => b.s - a.s));
    }
    G.results = () => { if (st.phase !== "end") { G.cleanup(); finishMap(); } results(); };
    render();
  }

  /* ---------- 10. مين الدخيل؟ ---------- */
  // كلهم نفس السؤال إلا واحد، وهو نفسه ما يدري. يكتبون أجوبتهم بالسر، تنكشف مع السؤال الأصلي، يتناقشون ويصوّتون.
  // وأحياناً ما فيه دخيل أصلاً. الدوال المشتركة هنا تستخدمها الغرفة بعد (online.js).
  const ODD_TWIST = 0.15, ODD_TALK = 90;
  function oddDeal() {
    const all = window.ODD || [];
    let used = store.get("oddUsed", []).filter((i) => i < all.length);
    if (used.length >= all.length) used = [];
    const i = pick(all.map((_, k) => k).filter((k) => !used.includes(k)));
    used.push(i); store.set("oddUsed", used);
    const x = all[i], sw = Math.random() < 0.5;
    return { main: sw ? x.b : x.a, decoy: sw ? x.a : x.b, t: x.t || "" };
  }
  const oddHint = (t) => ({ n: "اكتب رقم", p: "اكتب اسم واحد من الجالسين" })[t] || "جوابك بكلمة أو كلمتين";
  // votes: [{ v: المصوّت, to: المتهم، أو null يعني «ما فيه دخيل» }]
  function oddGrade(keys, odd, votes) {
    const pts = {}, tally = new Map();
    keys.forEach((k) => (pts[k] = 0));
    votes.forEach(({ v, to }) => { const k = to == null ? "none" : to; if (!tally.has(k)) tally.set(k, []); tally.get(k).push(v); });
    if (odd == null) votes.forEach(({ v, to }) => { if (to == null) pts[v] += 150; });
    else votes.forEach(({ v, to }) => { if (v === odd) return; if (to === odd) pts[v] += 100; else pts[odd] += 100; });
    const got = odd == null ? 0 : (tally.get(odd) || []).length;
    const other = Math.max(0, ...[...tally].filter(([k]) => k !== odd).map(([, l]) => l.length));
    const caught = odd != null && got > other;
    if (odd != null && !caught) pts[odd] += 100;   // فلت منهم
    return { pts, caught };
  }
  // كروت الأجوبة: للعرض، أو أزرار تصويت (onPick)، أو مع الأصوات بعد الكشف (votes)
  function oddCards(rows, o) {
    o = o || {};
    return h("div", { class: "odd-cards" + (o.deal ? " deal" : "") }, rows.map((r, i) => {
      const vs = o.votes ? o.votes.get(r.k) || [] : [];
      const kids = [h("span", { class: "nm" }, r.n), h("span", { class: "an" }, r.a || "—"),
        vs.length ? h("b", { class: "cnt num" }, vs.length) : null,
        vs.length ? h("span", { class: "vt" }, vs.map((v) => h("span", {}, v))) : null];
      const cls = "odd-card" + (o.odd != null && r.k === o.odd ? " is-odd" : "");
      return o.onPick
        ? h("button", { class: cls, type: "button", style: "--i:" + i, "aria-pressed": o.pick === r.k ? "true" : "false", disabled: r.k === o.self || o.locked || null, onclick: () => o.onPick(r.k) }, kids)
        : h("div", { class: cls, style: "--i:" + i }, kids);
    }));
  }
  // الكشف: «والدخيل هو…» وبعدها الاسم (seen: انعرض قبل، فبدون حركة)
  function oddVerdict(o) {
    return h("div", { class: "odd-verdict" + (o.seen ? " seen" : "") },
      h("p", { class: "sus" }, "والدخيل هو…"),
      o.name == null
        ? [h("p", { class: "who" }, "ما فيه دخيل! 😱"), h("p", { class: "more" }, "كلكم جاكم نفس السؤال.")]
        : [h("p", { class: "who" }, o.name), h("p", { class: "more" }, "سؤال الدخيل: ", h("b", {}, o.oddQ)),
          h("p", { class: "more odd-flag " + (o.caught ? "ok" : "bad") }, o.caught ? "انكشف! 🎯" : "فلت منكم! 😈")]);
  }

  // شاشة وحدة: جوال واحد يتمرّر. كل واحد يشوف سؤاله ويكتب جوابه، وبعدين التصويت بالسر بنفس الطريقة
  function startOdd() {
    G.noTeams = true; setTurn(null);
    const names = store.get("players", ["لاعب 1", "لاعب 2", "لاعب 3", "لاعب 4"]).slice(0, 12);
    while (names.length < 3) names.push("لاعب " + (names.length + 1));
    const st = { players: names.map((n) => ({ name: n, pts: 0 })), total: store.get("oddRounds", 5), round: 0, phase: "setup", deal: null, odd: null, i: 0, ans: [], votes: [], res: null, bag: [], twist: false, dealt: false, shown: false };
    const savePlayers = () => store.set("players", st.players.map((p) => p.name));
    const n = () => st.players.length;
    const qOf = (i) => (i === st.odd ? st.deal.decoy : st.deal.main);
    const cards = (self) => st.players.map((p, i) => ({ k: i, n: p.name + (i === self ? " (أنت)" : ""), a: st.ans[i] }));
    const head = () => h("p", { class: "rg-head" }, "الجولة " + st.round + " من " + st.total);

    function newRound() {
      st.round++;
      st.deal = oddDeal();
      const none = !st.twist && st.round > 1 && Math.random() < ODD_TWIST;
      if (none) st.twist = true;
      if (!st.bag.length) st.bag = shuffle(st.players.map((_, i) => i));
      st.odd = none ? null : st.bag.pop();
      st.ans = st.players.map(() => ""); st.votes = st.players.map(() => undefined);
      st.i = 0; st.res = null; st.dealt = false; st.shown = false; st.phase = "pass";
      sfx.click(); render();
    }
    function grade() {
      st.res = oddGrade(st.players.map((_, i) => i), st.odd, st.votes.map((to, v) => ({ v, to: to == null ? null : to })));
      st.players.forEach((p, i) => (p.pts += st.res.pts[i] || 0));
      st.phase = "result";
    }

    function setupView() {
      const plist = h("div", { class: "players" });
      st.players.forEach((p, i) => {
        const inp = h("input", { id: "odd-p-" + i, value: p.name, maxlength: "16", "aria-label": "اسم اللاعب " + (i + 1) });
        inp.oninput = () => { p.name = inp.value.trim() || "لاعب " + (i + 1); savePlayers(); };
        plist.append(h("div", { class: "player-row" }, inp,
          n() > 3 ? h("button", { class: "icon-btn", type: "button", "aria-label": "احذف " + p.name, html: ICON.trash, onclick: () => { st.players.splice(i, 1); savePlayers(); render(); } }) : null));
      });
      return [
        h("div", { class: "panel", style: "text-align:center;align-items:center" },
          h("div", { class: "art", style: "width:min(260px,70vw)", html: ART.odd() }),
          h("p", { style: "margin:0;max-width:34em" }, "كلكم يجيكم نفس السؤال، إلا واحد يجيه سؤال ثاني قريب منه. وهو نفسه ما يدري!"),
          h("p", { style: "margin:0;max-width:34em" }, "مرّروا الجوال: كل واحد يشوف سؤاله ويكتب جوابه بالسر. بعدين تنكشف الأجوبة مع السؤال الأصلي، وتصوّتون مين الدخيل."),
          h("p", { style: "margin:0;max-width:34em" }, "وأحياناً… ما فيه دخيل أصلاً 😏"),
          h("p", { class: "muted", style: "margin:0;font-size:.9rem;max-width:34em" }, "كشفته: +100 · الدخيل: +100 عن كل صوت راح لغيره، و+100 لو فلت · «ما فيه دخيل» وطلع صح: +150"),
          seg("عدد الجولات", st.total, [[3, "3"], [5, "5"], [8, "8"]], (v) => { st.total = v; store.set("oddRounds", v); render(); })),
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "اللاعبين"), plist,
          n() < 12 ? h("button", { class: "add-team", type: "button", onclick: () => { st.players.push({ name: "لاعب " + (n() + 1), pts: 0 }); savePlayers(); render(); } }, "+ أضف لاعب") : null,
          h("p", { class: "muted", style: "margin:0;font-size:.88rem" }, "لكل واحد جوال؟ العبوها بالغرفة، وكل واحد يجاوب من جواله.")),
        h("button", { class: "btn btn-gold", type: "button", style: "justify-self:center;min-width:220px", disabled: n() < 3 || null, onclick: newRound }, "ابدأ")
      ];
    }
    function passView() {
      const voting = st.phase === "vpass", p = st.players[st.i];
      return h("div", { class: "panel odd-pass" }, head(),
        h("p", { class: "muted", style: "margin:0;font-weight:700" }, voting ? "التصويت بالسر. مرّروا الجوال لـ" : "مرّروا الجوال لـ"),
        h("p", { class: "who" }, p.name),
        h("p", { class: "muted", style: "margin:0" }, voting ? "محد يشوف صوتك غيرك." : "🤫 لا تخلي أحد يشوف الشاشة."),
        h("button", { class: "btn btn-gold", type: "button", "data-autofocus": true, onclick: () => { sfx.click(); st.phase = voting ? "vote" : "peek"; render(); } }, "أنا " + p.name + (voting ? "، بصوّت" : "، ورّني سؤالي")),
        h("p", { class: "muted num", style: "margin:0;font-size:.85rem" }, (st.i + 1) + " من " + n()));
    }
    function peekView() {
      const p = st.players[st.i], last = st.i + 1 >= n();
      const inp = h("input", { class: "input", id: "odd-ans", placeholder: oddHint(st.deal.t), autocomplete: "off", maxlength: "40", "data-autofocus": true });
      const go = () => {
        const v = inp.value.trim();
        if (!v) { toast("اكتب جوابك أول"); inp.focus(); return; }
        st.ans[st.i] = v; sfx.click(); st.i++;
        st.phase = st.i < n() ? "pass" : "talk"; render();
      };
      return h("div", { class: "panel" }, head(),
        h("div", { class: "odd-secret" }, h("small", {}, "🤫 سؤالك يا " + p.name), h("p", { class: "rg-q" }, qOf(st.i))),
        h("form", { class: "field", onsubmit: (e) => { e.preventDefault(); go(); } },
          h("label", { for: "odd-ans" }, "اكتب جوابك بالسر"),
          h("div", { class: "q-row", style: "flex-wrap:nowrap" }, inp, h("button", { class: "btn btn-gold", type: "submit" }, last ? "خلصت ←" : "خبّه ومرّر ←"))));
    }
    function talkView() {
      const t = makeTimer(ODD_TALK), first = !st.dealt;
      st.dealt = true; t.start();
      if (first) sfx.good();
      return h("div", { class: "panel" }, head(),
        h("p", { class: "rg-head" }, "السؤال الأصلي كان:"), h("p", { class: "rg-q" }, st.deal.main),
        h("p", { style: "margin:0" }, "واحد منكم جاه سؤال ثاني… أو يمكن لا 😏 ناقشوا: جواب مين ما يركب؟"),
        oddCards(cards(), { deal: first }),
        h("div", { class: "q-row split" }, t.el, h("button", { class: "btn btn-gold", type: "button", onclick: () => { stopTimers(); st.i = 0; st.phase = "vpass"; render(); } }, "يلا نصوّت ←")));
    }
    function voteView() {
      const me = st.i, p = st.players[me];
      const cast = (k) => { st.votes[me] = k; sfx.click(); st.i++; if (st.i < n()) st.phase = "vpass"; else grade(); render(); };
      return h("div", { class: "panel" }, head(),
        h("p", { class: "rg-q", style: "font-size:1.45rem" }, "مين الدخيل يا " + p.name + "؟"),
        h("p", { class: "muted", style: "margin:0" }, "السؤال الأصلي: " + st.deal.main),
        oddCards(cards(me), { self: me, onPick: cast }),
        h("button", { class: "odd-none", type: "button", onclick: () => cast(null) }, "🤷 ما فيه دخيل، كلنا نفس السؤال"));
    }
    function resultView() {
      const r = st.res, last = st.round >= st.total, seen = st.shown;
      const vmap = new Map(), noneBy = [];
      st.votes.forEach((to, v) => { const nm = st.players[v].name; if (to == null) noneBy.push(nm); else { if (!vmap.has(to)) vmap.set(to, []); vmap.get(to).push(nm); } });
      const gains = st.players.map((p, i) => ({ n: p.name, g: r.pts[i] || 0 })).filter((x) => x.g > 0);
      if (!seen) { st.shown = true; setTimeout(() => { if (st.odd == null) sfx.good(); else if (r.caught) { sfx.win(); confetti(); } else sfx.boom(); }, 1500); }
      return h("div", { class: "panel" }, head(),
        oddVerdict({ name: st.odd == null ? null : st.players[st.odd].name, oddQ: st.odd == null ? "" : st.deal.decoy, caught: r.caught, seen }),
        h("div", { class: "odd-after" + (seen ? " seen" : "") },
          oddCards(cards(), { votes: vmap, odd: st.odd }),
          noneBy.length ? h("p", { class: "muted", style: "margin:0" }, "قالوا ما فيه دخيل: " + noneBy.join("، ")) : null,
          h("div", { class: "rg-done" }, gains.length ? gains.map((x) => h("span", { class: "ok" }, x.n + " ", h("b", { dir: "ltr" }, "+" + x.g))) : h("span", {}, "محد كسب هالجولة")),
          h("div", { class: "q-row" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => (last ? G.results() : newRound()) }, last ? "شوف النتيجة" : "الجولة الجاية"))));
    }
    function render() {
      const b = body(); b.innerHTML = "";
      const w = h("div", { class: "rg-wrap" });
      const v = st.phase === "setup" ? setupView() : st.phase === "pass" || st.phase === "vpass" ? passView() : st.phase === "peek" ? peekView() : st.phase === "talk" ? talkView() : st.phase === "vote" ? voteView() : resultView();
      w.append(...[].concat(v)); b.append(w);
      const f = b.querySelector("[data-autofocus]"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 40);
    }
    G.results = () => showResults(st.players.map((p, i) => ({ name: p.name, s: p.pts, label: p.pts + " نقطة", c: tc(i % 4) })).sort((a, b) => b.s - a.s));
    render();
  }

  /* ---------- 11. تقاسم ولا تخون؟ ---------- */
  // اثنين يجمعون كنز بثلاث أسئلة مع بعض، يتفاوضون قدام الكل، وكل واحد يقرر بالسر: يقاسم ولا ياخذ الكل.
  // الباقين يتوقعون، وآخر شي الكل ضد الكل على كنز كبير. الدوال المشتركة هنا تستخدمها الغرفة بعد (online.js).
  const SPLIT_ADD = [100, 100, 200], SPLIT_BET = 100, SPLIT_FIN = 200, SPLIT_Q = 20, SPLIT_TALK = 60, SPLIT_FTALK = 75;
  const splitBase = (r) => 50 + 50 * r;  const plusTxt = (n) => "\u2066+" + n + "\u2069";   // «+200» يبقى بترتيبه وسط الكلام العربي
  // c: "s" يقاسم، "t" ياخذ الكل. النتيجة: share | t0 (الأول خان) | t1 (الثاني خان) | burn
  const splitKind = (a, b) => (a === "t" ? (b === "t" ? "burn" : "t0") : b === "t" ? "t1" : "share");
  function splitGrade(pair, a, b, pot, bets) {   // bets: [{ k: اللي توقع, v: share|t0|t1|burn }]
    const kind = splitKind(a, b), pts = {};
    pts[pair[0]] = kind === "share" ? pot / 2 : kind === "t0" ? pot : 0;
    pts[pair[1]] = kind === "share" ? pot / 2 : kind === "t1" ? pot : 0;
    bets.forEach(({ k, v }) => { pts[k] = (pts[k] || 0) + (v === kind ? SPLIT_BET : 0); });
    return { kind, pts };
  }
  // الختام: الكل قاسم = ينقسم بالتساوي، خاين واحد = ياخذ الكل، اثنين أو أكثر = يحترق
  function splitFinal(keys, ch, pot) {
    const traitors = keys.filter((k) => ch[k] === "t"), pts = {};
    keys.forEach((k) => (pts[k] = 0));
    const kind = !traitors.length ? "share" : traitors.length === 1 ? "one" : "burn";
    if (kind === "share") keys.forEach((k) => (pts[k] = Math.floor(pot / keys.length / 10) * 10));
    if (kind === "one") pts[traitors[0]] = pot;
    return { kind, traitors, pts };
  }
  // القرعة: كيس يفضى بالدور عشان الكل يواجه، ومن فريقين مختلفين لو فيه فرق (teamOf)
  function splitPair(bag, all, teamOf) {
    if (bag.length < 2) { const keep = bag.splice(0); bag.push(...shuffle(all.filter((x) => !keep.includes(x))), ...keep); }
    const a = bag.pop(), tf = teamOf || (() => 0);
    for (let k = bag.length - 1; k >= 0; k--) if (tf(bag[k]) !== tf(a)) return [a, bag.splice(k, 1)[0]];
    const other = teamOf ? shuffle(all.filter((x) => x !== a && tf(x) !== tf(a))) : [];
    if (other.length) { const i = bag.indexOf(other[0]); if (i >= 0) bag.splice(i, 1); return [a, other[0]]; }
    return [a, bag.pop()];
  }
  // سجل اللاعب: كم مرة قاسم وكم مرة خان. hist: [{ p: [k0, k1], c: [a, b], kind, r }]
  function splitRep(hist, k) {
    const r = { s: 0, t: 0 };
    hist.forEach((x) => { const i = x.p.indexOf(k); if (i >= 0) r[x.c[i] === "t" ? "t" : "s"]++; });
    return r;
  }
  // ثأر: آخر مرة تواجهوا فيها، واحد منهم خان الثاني
  function splitGrudge(hist, a, b) {
    for (let i = hist.length - 1; i >= 0; i--) {
      const x = hist[i];
      if (x.p.includes(a) && x.p.includes(b)) return x.kind === "t0" || x.kind === "t1" ? { by: x.p[x.kind === "t0" ? 0 : 1], r: x.r } : null;
    }
    return null;
  }
  const SPLIT_CHEST = '<svg viewBox="0 0 64 56" aria-hidden="true"><path d="M8 28 q0 -22 24 -22 q24 0 24 22z" class="f-gold" opacity=".75"/><rect x="6" y="26" width="52" height="26" rx="5" class="f-gold"/><rect x="6" y="26" width="52" height="6" class="f-line"/><rect x="27" y="29" width="10" height="12" rx="2" class="f-raised"/></svg>';
  function splitPotEl(pot, o) {
    o = o || {};
    return h("div", { class: "sp-pot" + (o.big ? " big" : "") + (o.bump ? " bump" : "") },
      h("span", { class: "ic", html: SPLIT_CHEST }), h("span", {}, h("small", {}, o.label || "الكنز"), h("b", { class: "num" }, pot)));
  }
  // المواجهة: اسمين، وتحت كل واحد سجله
  function splitVs(a, b) {
    const side = (x) => h("div", { class: "sp-side" }, h("b", {}, x.n), h("small", {}, x.rep && x.rep.s + x.rep.t ? "🤝 " + x.rep.s + " · 🗡️ " + x.rep.t : "أول مواجهة"));
    return h("div", { class: "sp-vs" }, side(a), h("span", { class: "x" }, "ضد"), side(b));
  }
  // زرين القرار (fin: الختام)
  function splitChoice(cur, onPick, locked, fin) {
    const L = fin ? [["s", "🤝", "أقاسم", "ينقسم لو الكل قاسم"], ["t", "🗡️", "آخذ الكل", "لك كله لو خنت لحالك"]]
      : [["s", "🤝", "أقاسم", "نص نص لو الثاني قاسم بعد"], ["t", "🗡️", "آخذ الكل", "لك كله… لو الثاني ما خان"]];
    return h("div", { class: "sp-choose" }, L.map(([c, e, t, s]) => h("button", { class: "sp-c " + (c === "s" ? "share" : "take"), type: "button", "aria-pressed": cur === c ? "true" : "false", disabled: locked || null, onclick: () => onPick(c) },
      h("span", { class: "e", "aria-hidden": "true" }, e), h("b", {}, t), h("small", {}, s))));
  }
  const splitBetOpts = (na, nb) => [["share", "🤝 يتقاسمون"], ["t0", "🗡️ خيانة من " + na], ["t1", "🗡️ خيانة من " + nb], ["burn", "🔥 الثنين يخونون"]];
  function splitBets(opts, cur, onPick, locked) {
    return h("div", { class: "sp-bets" }, opts.map(([v, t]) => h("button", { type: "button", "aria-pressed": cur === v ? "true" : "false", disabled: locked || null, onclick: () => onPick(v) }, t)));
  }
  // نتيجة التوقعات: كل خيار ومين توقعه، والصح معلّم
  function splitBetRes(opts, bets, kind, nameOf) {
    const rows = opts.map(([v, t]) => ({ v, t, who: bets.filter((x) => x.v === v).map((x) => nameOf(x.k)) })).filter((r) => r.who.length || r.v === kind);
    return h("div", { class: "sp-betres" }, h("p", { class: "rg-head" }, "التوقعات"),
      rows.map((r) => h("p", { class: r.v === kind ? "hit" : "" }, h("b", {}, r.t + (r.v === kind ? " ✓" : "")), h("span", {}, r.who.length ? r.who.join("، ") : "محد توقعها"))));
  }
  // ورق القرار: ظهر «؟» ينقلب على 🤝 أو 🗡️. together: كله ينقلب بنفس اللحظة، seen: مكشوف على طول
  function splitCards(list, o) {   // list: [{ n, c }]
    o = o || {};
    return h("div", { class: "sp-cards" + (o.seen ? " seen" : " flip") + (list.length > 2 ? " many" : "") }, list.map((x, i) => h("div", { class: "sp-card " + (x.c === "t" ? "take" : "share"), style: "--i:" + (o.together ? 0 : i) },
      h("div", { class: "in" }, h("div", { class: "face back", "aria-hidden": "true" }, "؟"),
        h("div", { class: "face front" }, h("span", { class: "e", "aria-hidden": "true" }, x.c === "t" ? "🗡️" : "🤝"), h("b", {}, x.c === "t" ? "خيانة" : "تقاسم"))),
      h("span", { class: "nm" }, x.n))));
  }
  // متى تبان النتيجة بعد ما ينقلب الورق (يطابق CSS: أول ورقة بعد 1.8 ثانية، وكل وحدة بعدها بربع ثانية)
  const splitAt = (n, together) => 1.8 + (together ? 0 : (n - 1) * 0.25) + 0.35;
  function splitVerdict(cls, big, more, at, seen) {
    return h("div", { class: "sp-verdict " + cls + (seen ? " seen" : ""), style: "--d:" + (at + 0.15).toFixed(2) + "s" }, h("p", { class: "big" }, big), more ? h("p", { class: "more" }, more) : null);
  }
  // صوت الكشف: ثلاث دقات، وبعدها النتيجة. mine "win": اللي يشوف هو الخاين الكسبان
  function splitFx(kind, mine, at, shakeEl) {
    [0, 0.6, 1.2].forEach((t) => setTimeout(() => sfx.tick(), t * 1000));
    setTimeout(() => {
      if (kind === "burn") { sfx.boom(); if (shakeEl) { shakeEl.classList.add("shake-screen"); setTimeout(() => shakeEl.classList.remove("shake-screen"), 1000); } }
      else if (kind === "share" || mine === "win") { sfx.win(); confetti(); }
      else sfx.bad();
    }, at * 1000);
  }
  const splitBoard = (rows) => h("div", { class: "rg-done sp-board" }, rows.slice().sort((a, b) => b.s - a.s).map((x) => h("span", {}, x.n + " ", h("b", { class: "num" }, x.s))));

  // شاشة وحدة: جوال واحد يتمرّر. الاثنين يجاوبون مع بعض ويقررون بالسر بالدور، والباقين يتوقعون على نفس الشاشة
  function startSplit() {
    G.noTeams = true; setTurn(null);
    const names = store.get("players", ["لاعب 1", "لاعب 2", "لاعب 3", "لاعب 4"]).slice(0, 12);
    while (names.length < 3) names.push("لاعب " + (names.length + 1));
    const ids = selectedIds(), game = G;
    const st = { players: names.map((n) => ({ name: n, pts: 0 })), total: store.get("splitRounds", 5), round: 0, phase: "setup", pair: null, pot: 0, k: 0, mc: null, lock: null, bump: false, ch: [null, null], ci: 0, sel: null, bets: {}, res: null, hist: [], bag: [], grudge: null, fi: 0, fch: [], fin: null, shown: false };
    const savePlayers = () => store.set("players", st.players.map((p) => p.name));
    const n = () => st.players.length, nm = (i) => st.players[i].name, finPot = () => SPLIT_FIN * n();
    const specs = () => st.players.map((_, i) => i).filter((i) => !st.pair.includes(i));
    const head = (txt) => h("p", { class: "rg-head" }, txt || "الجولة " + st.round + " من " + st.total);
    const vsEl = () => splitVs({ n: nm(st.pair[0]), rep: splitRep(st.hist, st.pair[0]) }, { n: nm(st.pair[1]), rep: splitRep(st.hist, st.pair[1]) });
    const grudgeEl = () => (st.grudge ? h("p", { class: "sp-grudge" }, "🔥 ثأر! آخر مرة تواجهوا: خيانة من " + nm(st.grudge.by) + ".") : null);
    const board = () => splitBoard(st.players.map((p) => ({ n: p.name, s: p.pts })));
    const gainsEl = (pts) => { const gs = Object.keys(pts).filter((k) => pts[k] > 0); return h("div", { class: "rg-done" }, gs.length ? gs.map((k) => h("span", { class: "ok" }, nm(+k) + " ", h("b", { dir: "ltr" }, "+" + pts[k]))) : h("span", {}, "محد كسب هالجولة")); };

    function newRound() {
      st.round++;
      st.pair = splitPair(st.bag, st.players.map((_, i) => i));
      st.grudge = splitGrudge(st.hist, st.pair[0], st.pair[1]);
      Object.assign(st, { pot: splitBase(st.round), k: 0, lock: null, ch: [null, null], ci: 0, sel: null, bets: {}, res: null, shown: false, phase: "vs" });
      sfx.click(); render();
    }
    function ask() { st.mc = drawMC(ids, st.k + 1, null, "split") || mathMC(); st.lock = null; st.phase = "q"; render(); }
    function answer(i) {
      if (st.lock || st.phase !== "q") return;
      stopTimers();
      const ok = i === st.mc.ci;
      if (ok) { st.pot += SPLIT_ADD[st.k]; st.bump = true; sfx.good(); } else if (i != null) sfx.bad();
      st.lock = { i, ok }; render();
      setTimeout(() => { if (G !== game || st.phase !== "q") return; st.k++; if (st.k < 3) ask(); else { st.phase = "talk"; render(); } }, 1700);
    }
    function lockChoice() {
      if (!st.sel) return;
      sfx.click();
      if (st.phase === "fchoose") {
        st.fch[st.fi] = st.sel; st.sel = null; st.fi++;
        if (st.fi < n()) st.phase = "fpass";
        else {
          st.fin = splitFinal(st.players.map((_, i) => i), st.fch, finPot());
          st.players.forEach((p, i) => (p.pts += st.fin.pts[i] || 0));
          st.shown = false; st.phase = "freveal";
        }
      } else {
        st.ch[st.ci] = st.sel; st.sel = null; st.ci++;
        st.phase = st.ci < 2 ? "cpass" : "bets";
      }
      render();
    }
    function toReveal() {
      const list = Object.keys(st.bets).map((k) => ({ k: +k, v: st.bets[k] }));
      st.res = splitGrade(st.pair, st.ch[0], st.ch[1], st.pot, list);
      st.res.bets = list;
      Object.keys(st.res.pts).forEach((k) => (st.players[+k].pts += st.res.pts[k]));
      st.hist.push({ p: st.pair.slice(), c: st.ch.slice(), kind: st.res.kind, r: st.round });
      st.shown = false; st.phase = "reveal"; render();
    }

    function setupView() {
      const plist = h("div", { class: "players" });
      st.players.forEach((p, i) => {
        const inp = h("input", { id: "sp-p-" + i, value: p.name, maxlength: "16", "aria-label": "اسم اللاعب " + (i + 1) });
        inp.oninput = () => { p.name = inp.value.trim() || "لاعب " + (i + 1); savePlayers(); };
        plist.append(h("div", { class: "player-row" }, inp,
          n() > 3 ? h("button", { class: "icon-btn", type: "button", "aria-label": "احذف " + p.name, html: ICON.trash, onclick: () => { st.players.splice(i, 1); savePlayers(); render(); } }) : null));
      });
      return [
        h("div", { class: "panel", style: "text-align:center;align-items:center" },
          h("div", { class: "art", style: "width:min(260px,70vw)", html: ART.split() }),
          h("p", { style: "margin:0;max-width:34em" }, "كل جولة يطلع اثنين بالقرعة، يجاوبون 3 أسئلة مع بعض، وكل جواب صح يكبّر الكنز."),
          h("p", { style: "margin:0;max-width:34em" }, "بعدين يتفاوضون قدام الكل، وكل واحد يقرر بالسر: 🤝 أقاسم ولا 🗡️ آخذ الكل."),
          h("ul", { class: "sp-rules" }, h("li", {}, "🤝🤝 الثنين قاسموا: نص نص"), h("li", {}, "🗡️🤝 واحد خان: ياخذ الكنز كله"), h("li", {}, "🗡️🗡️ الثنين خانوا: الكنز يحترق 🔥")),
          h("p", { style: "margin:0;max-width:34em" }, "الباقين يتوقعون وش بيصير (" + plusTxt(SPLIT_BET) + " للتوقع الصح). وآخر شي: الكل ضد الكل على كنز كبير."),
          seg("عدد الجولات", st.total, [[3, "3"], [5, "5"], [8, "8"]], (v) => { st.total = v; store.set("splitRounds", v); render(); })),
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "اللاعبين"), plist,
          n() < 12 ? h("button", { class: "add-team", type: "button", onclick: () => { st.players.push({ name: "لاعب " + (n() + 1), pts: 0 }); savePlayers(); render(); } }, "+ أضف لاعب") : null,
          h("p", { class: "muted", style: "margin:0;font-size:.88rem" }, "لكل واحد جوال؟ العبوها بالغرفة، وكل واحد يقرر من جواله.")),
        h("button", { class: "btn btn-gold", type: "button", style: "justify-self:center;min-width:220px", disabled: n() < 3 || null, onclick: newRound }, "ابدأ")
      ];
    }
    function vsView() {
      return h("div", { class: "panel sp-center" }, head(),
        h("p", { class: "muted", style: "margin:0;font-weight:700" }, "المواجهة"), vsEl(), grudgeEl(),
        splitPotEl(st.pot, { label: "الكنز يبدأ من" }),
        h("p", { style: "margin:0" }, "جاوبوا 3 أسئلة مع بعض. كل جواب صح يكبّر الكنز، وبعدين… كل واحد يقرر لحاله 😏"),
        h("button", { class: "btn btn-gold", type: "button", "data-autofocus": true, onclick: () => { sfx.click(); st.k = 0; ask(); } }, "يلا نجمع الكنز ←"));
    }
    function qView() {
      const add = SPLIT_ADD[st.k], lk = st.lock, bump = st.bump;
      st.bump = false;
      const t = lk ? null : makeTimer(SPLIT_Q, { onEnd: () => answer(null) });
      const opts = h("div", { class: "opts" }, st.mc.opts.map((o, i) => {
        let cls = "opt";
        if (lk) { if (i === st.mc.ci) cls += " correct"; else if (i === lk.i) cls += " wrong"; }
        return h("button", { class: cls, type: "button", disabled: !!lk || null, onclick: () => answer(i) }, o);
      }));
      if (t) t.start();
      return h("div", { class: "panel" }, head("الجولة " + st.round + " من " + st.total + " · " + nm(st.pair[0]) + " و" + nm(st.pair[1])),
        splitPotEl(st.pot, { bump }),
        h("p", { class: "sp-add" + (st.k === 2 ? " gold" : "") }, st.k === 2 ? "⭐ سؤال الذهب: جوابه الصح " + plusTxt(add) : "سؤال " + (st.k + 1) + " من 3 · جوابه الصح " + plusTxt(add)),
        h("p", { class: "q-text", style: "margin:0" }, st.mc.q), opts,
        lk ? h("p", { class: "feed " + (lk.ok ? "ok" : "bad") }, lk.ok ? "صح! الكنز صار " + st.pot : (lk.i == null ? "خلص الوقت. " : "غلط. ") + "الإجابة: " + st.mc.a)
          : h("div", { class: "q-row split" }, t.el, h("span", { class: "muted" }, "جاوبوا مع بعض")));
    }
    function talkView() {
      const t = makeTimer(SPLIT_TALK);
      t.start();
      return h("div", { class: "panel sp-center" }, head(), vsEl(), grudgeEl(), splitPotEl(st.pot, { big: true }),
        h("p", { style: "margin:0;font-weight:700" }, "فاوضوا قدام الكل: تقاسم؟ ولا فيه خيانة؟ 😏"),
        h("p", { class: "muted", style: "margin:0" }, "🤝🤝 نص نص · 🗡️🤝 الخاين ياخذ الكل · 🗡️🗡️ يحترق"),
        h("div", { class: "q-row split" }, t.el, h("button", { class: "btn btn-gold", type: "button", onclick: () => { stopTimers(); st.ci = 0; st.sel = null; st.phase = "cpass"; render(); } }, "خلاص، قرروا ←")));
    }
    function passView() {
      const fin = st.phase === "fpass", i = fin ? st.fi : st.pair[st.ci];
      return h("div", { class: "panel odd-pass" }, head(fin ? "الختام: الكل ضد الكل" : null),
        h("p", { class: "muted", style: "margin:0;font-weight:700" }, "القرار بالسر. مرّروا الجوال لـ"),
        h("p", { class: "who" }, nm(i)),
        h("p", { class: "muted", style: "margin:0" }, "🤫 لا تخلي أحد يشوف الشاشة."),
        h("button", { class: "btn btn-gold", type: "button", "data-autofocus": true, onclick: () => { sfx.click(); st.sel = null; st.phase = fin ? "fchoose" : "choose"; render(); } }, "أنا " + nm(i) + "، بقرر"),
        h("p", { class: "muted num", style: "margin:0;font-size:.85rem" }, fin ? st.fi + 1 + " من " + n() : st.ci + 1 + " من 2"));
    }
    function chooseView() {
      const fin = st.phase === "fchoose", i = fin ? st.fi : st.pair[st.ci];
      return h("div", { class: "panel" }, head(fin ? "الختام: الكل ضد الكل" : null),
        h("p", { class: "rg-q", style: "font-size:1.45rem" }, "وش قرارك يا " + nm(i) + "؟"),
        splitPotEl(fin ? finPot() : st.pot, { label: fin ? "الكنز الكبير" : "الكنز" }),
        fin ? null : h("p", { class: "muted", style: "margin:0" }, "ضد " + nm(st.pair[1 - st.ci])),
        splitChoice(st.sel, (c) => { st.sel = c; sfx.click(); render(); }, false, fin),
        h("button", { class: "btn btn-gold", type: "button", disabled: !st.sel || null, onclick: lockChoice }, st.sel ? "قفّل قراري 🔒" : "اختار أول"));
    }
    function betsView() {
      const opts = splitBetOpts(nm(st.pair[0]), nm(st.pair[1])), sp = specs(), done = sp.filter((i) => st.bets[i]).length;
      return h("div", { class: "panel" }, head(),
        h("p", { class: "rg-q", style: "font-size:1.45rem" }, "قرروا 🔒 الحين وقت التوقعات"),
        h("p", { class: "muted", style: "margin:0" }, "رجّعوا الجوال للكل. كل واحد يتوقع وش بيصير، والتوقع الصح " + plusTxt(SPLIT_BET) + "."),
        ...sp.map((i) => h("div", { class: "sp-bet-row" }, h("b", {}, nm(i)), splitBets(opts, st.bets[i], (v) => { st.bets[i] = v; sfx.click(); render(); }))),
        h("button", { class: "btn btn-gold", type: "button", onclick: toReveal }, done < sp.length ? "اكشفوا الورقتين (توقّعوا " + done + " من " + sp.length + ")" : "اكشفوا الورقتين ←"));
    }
    function revealView() {
      const r = st.res, seen = st.shown, last = st.round >= st.total, [a, b] = st.pair, at = splitAt(2, true);
      if (!seen) { st.shown = true; splitFx(r.kind, null, at, $("#stage")); }
      const traitor = r.kind === "t0" ? a : r.kind === "t1" ? b : null;
      const v = r.kind === "share" ? ["ok", "تقاسموا! 🤝", "كل واحد " + plusTxt(st.pot / 2)] : r.kind === "burn" ? ["burn", "الكنز احترق! 🔥", "الثنين خانوا، ومحد ياخذ شي."] : ["bad", "خيانة! 🗡️", "الكنز كله (" + st.pot + ") راح لـ" + nm(traitor)];
      return h("div", { class: "panel" }, head(),
        splitCards([{ n: nm(a), c: st.ch[0] }, { n: nm(b), c: st.ch[1] }], { seen, together: true }),
        splitVerdict(v[0], v[1], v[2], at, seen),
        h("div", { class: "sp-after" + (seen ? " seen" : ""), style: "--d2:" + (at + 0.9).toFixed(2) + "s" },
          r.bets.length ? splitBetRes(splitBetOpts(nm(a), nm(b)), r.bets, r.kind, nm) : null,
          gainsEl(r.pts), h("p", { class: "rg-head" }, "النقاط"), board(),
          h("div", { class: "q-row" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => (last ? toFinal() : newRound()) }, last ? "الختام: الكل ضد الكل ←" : "الجولة الجاية"))));
    }
    function toFinal() { Object.assign(st, { fch: [], fi: 0, sel: null, fin: null, phase: "fintro" }); sfx.click(); render(); }
    function fintroView() {
      const pot = finPot(), each = Math.floor(pot / n() / 10) * 10, t = makeTimer(SPLIT_FTALK);
      t.start();
      return h("div", { class: "panel sp-center" }, head("الختام: الكل ضد الكل"),
        splitPotEl(pot, { big: true, label: "الكنز الكبير" }),
        h("p", { style: "margin:0;font-weight:700" }, "الكل يقرر بالسر، والورق ينكشف مع بعض:"),
        h("ul", { class: "sp-rules" }, h("li", {}, "🤝 الكل قاسم: كل واحد " + plusTxt(each)), h("li", {}, "🗡️ خان واحد بس: ياخذ الكنز كله"), h("li", {}, "🔥 خان اثنين أو أكثر: يحترق، ومحد ياخذ شي")),
        h("p", { class: "rg-head" }, "النقاط قبل الختام"), board(),
        h("p", { class: "muted", style: "margin:0" }, "فاوضوا: مين يثق بمين؟ 😏"),
        h("div", { class: "q-row split" }, t.el, h("button", { class: "btn btn-gold", type: "button", onclick: () => { stopTimers(); st.fi = 0; st.sel = null; st.phase = "fpass"; render(); } }, "خلاص، كل واحد يقرر ←")));
    }
    function frevealView() {
      const f = st.fin, seen = st.shown, at = splitAt(n(), false);
      if (!seen) { st.shown = true; splitFx(f.kind === "one" ? "t0" : f.kind, null, at, $("#stage")); }
      const v = f.kind === "share" ? ["ok", "الكل قاسم! 🤝", "كل واحد " + plusTxt(f.pts[0])] : f.kind === "one" ? ["bad", "خيانة! 🗡️", "الكنز الكبير كله (" + finPot() + ") راح لـ" + nm(f.traitors[0])] : ["burn", "الكنز احترق! 🔥", "خانوا " + f.traitors.length + ": " + f.traitors.map((k) => nm(k)).join("، ")];
      return h("div", { class: "panel" }, head("الختام: الكل ضد الكل"),
        splitCards(st.players.map((p, i) => ({ n: p.name, c: st.fch[i] })), { seen }),
        splitVerdict(v[0], v[1], v[2], at, seen),
        h("div", { class: "sp-after" + (seen ? " seen" : ""), style: "--d2:" + (at + 0.9).toFixed(2) + "s" },
          h("p", { class: "rg-head" }, "النقاط النهائية"), board(),
          h("div", { class: "q-row" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => G.results() }, "شوف النتيجة"))));
    }
    const VIEWS = { setup: setupView, vs: vsView, q: qView, talk: talkView, cpass: passView, fpass: passView, choose: chooseView, fchoose: chooseView, bets: betsView, reveal: revealView, fintro: fintroView, freveal: frevealView };
    function render() {
      const b = body(); b.innerHTML = "";
      const w = h("div", { class: "rg-wrap" });
      w.append(...[].concat(VIEWS[st.phase]())); b.append(w);
      const f = b.querySelector("[data-autofocus]"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 40);
    }
    G.results = () => showResults(st.players.map((p, i) => ({ name: p.name, s: p.pts, label: p.pts + " نقطة", c: tc(i % 4) })).sort((a, b) => b.s - a.s));
    render();
  }

  // bomb overrides the results screen
  $("#endGame").onclick = () => (G.results ? G.results() : showResults());

  /* ---------- sound toggle + boot ---------- */
  function renderSound() { const b = $("#soundBtn"); b.innerHTML = S.sound ? ICON.on : ICON.off; b.setAttribute("aria-pressed", S.sound ? "true" : "false"); b.setAttribute("aria-label", S.sound ? "الصوت شغّال" : "الصوت مطفي"); }
  $("#soundBtn").onclick = () => { S.sound = !S.sound; save(); renderSound(); if (S.sound) sfx.click(); };

  renderSound(); heroHex(); renderTeams(); renderCats(); renderGames(); renderScreens(); renderSession(); renderScores();

  /* shared with online.js */
  window.J = { PLAYED_MSG, sessionBar, TTS, ttsText, WH_PTS, whereDeal, wherePic, whereMeter, SKETCH, drawWords, wordShow, wordHit, wordNear, SHOP, ITEM, shopPrice, announce, h, shuffle, pick, norm, store, sfx, ctx, toast, ICON, ART, hexLayout, confetti, tc, catName, selectedIds, drawMC, letterMC, promptPool, makeTimer, mcBlock, bombSettings, BOMB_DUR, mathMC, equationQ, latin, svStage, svSecs, svQ, SV_STAGES, pyQ, pyramidEl, catPicker, renderMinis, MIX_PLAN, MIX_PTS, mixLvl, mixTrack, storyDeal, storyBuild, storyGrade, storyPts, storyText, storyQ, storyReview, STORY_READ, MAP, ODD_TWIST, oddDeal, oddHint, oddGrade, oddCards, oddVerdict, SPLIT_ADD, SPLIT_BET, SPLIT_FIN, SPLIT_Q, SPLIT_TALK, SPLIT_FTALK, splitBase, splitGrade, splitFinal, splitPair, splitRep, splitGrudge, splitPotEl, splitVs, splitChoice, splitBetOpts, splitBets, splitBetRes, splitCards, splitAt, splitVerdict, splitFx, splitBoard, plusTxt, GAMES: GAMES.map((g) => ({ id: g.id, name: g.name, c: g.c })), sound: () => S.sound };
})();
