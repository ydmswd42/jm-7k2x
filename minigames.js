/* تحديات سريعة: 7 ألعاب مهارة قصيرة بدون أسئلة.
   MINI.run(id, hostEl, seed, done) يشغّل التحدي داخل hostEl ويرجّع { stop() }.
   done(score, label) تنادى مرة وحدة. نفس seed = نفس الترتيب للكل (عدل في وضع الجوالات). */
(() => {
  "use strict";
  const J = window.J;
  const { h, sfx } = J;

  const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const secs = (ms) => (ms / 1000).toFixed(2) + " ث";

  const ICONS = {
    reaction: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    tap: '<path d="M9 11V5a2 2 0 014 0v6"/><path d="M13 9a2 2 0 014 0v3"/><path d="M17 11a2 2 0 014 0v4a7 7 0 01-7 7h-1a7 7 0 01-6-3.4L4 15a2 2 0 013.4-2L9 15"/>',
    order: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    stroop: '<circle cx="8" cy="9" r="4.5"/><circle cx="16" cy="9" r="4.5"/><circle cx="12" cy="15.5" r="4.5"/>',
    simon: '<path d="M12 3a9 9 0 019 9h-9z"/><path d="M3 12a9 9 0 019-9v9z"/><path d="M12 21a9 9 0 01-9-9h9z"/><path d="M21 12a9 9 0 01-9 9v-9z"/>',
    whack: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    math: '<path d="M5 7h6M8 4v6M14 7h5M5 17h6M14 15l5 5M19 15l-5 5"/>'
  };
  const LIST = [
    { id: "reaction", name: "ردة الفعل", c: "#ffd166", better: "low", max: 25, rule: "الشاشة حمرا. أول ما تخضرّ اضغط بأسرع ما تقدر. 3 محاولات، وإذا ضغطت بدري تنحسب عليك ثانية كاملة.", unit: "الأسرع يفوز" },
    { id: "tap", name: "الضغط السريع", c: "#ff6b5a", better: "high", max: 9, rule: "عندك 6 ثواني. اضغط الزر أكثر عدد مرات تقدر.", unit: "الأكثر يفوز" },
    { id: "order", name: "رتّب الأرقام", c: "#2cc9b5", better: "low", max: 63, rule: "اضغط الأرقام من 1 إلى 16 بالترتيب. كل غلطة تزيد ثانية على وقتك.", unit: "الأسرع يفوز" },
    { id: "stroop", name: "الألوان المخادعة", c: "#5ba8ff", better: "high", max: 23, rule: "تطلع كلمة لون مكتوبة بلون ثاني. اختار لون الحبر مو الكلمة. 20 ثانية، الصح بنقطة والغلط ينقص نقطة.", unit: "الأعلى يفوز" },
    { id: "simon", name: "الذاكرة", c: "#3ddc84", better: "high", max: 150, rule: "المربعات تنوّر بترتيب. عيده نفسه. كل مرة يزيد مربع، وأول غلطة تنهي التحدي.", unit: "الأطول يفوز" },
    { id: "whack", name: "اصطد الهدف", c: "#ff9f43", better: "high", max: 18, rule: "الهدف يطلع ويختفي بسرعة. اصطده قبل لا يروح. 15 ثانية، والضغطة الضايعة تنقص نقطة.", unit: "الأعلى يفوز" },
    { id: "math", name: "حساب سريع", c: "#f5b53f", better: "high", max: 23, rule: "مسائل جمع وطرح وضرب سهلة. اختار الجواب الصح بسرعة. 20 ثانية، والغلط ينقص نقطة.", unit: "الأعلى يفوز" }
  ];
  const get = (id) => LIST.find((x) => x.id === id);
  const icon = (id, size) => `<svg viewBox="0 0 24 24" width="${size || 24}" height="${size || 24}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] || ""}</svg>`;

  // fire on press, not release: faster and fairer on phones
  const press = (el, fn) => { el.addEventListener("pointerdown", (e) => { e.preventDefault(); fn(e); }); return el; };

  function run(id, host, seed, done) {
    const d = get(id), rnd = rng(seed | 0);
    let dead = false, finished = false;
    const timers = [];
    const later = (ms, fn) => { const t = setTimeout(() => { if (!dead) fn(); }, ms); timers.push(t); return t; };
    const every = (ms, fn) => { const t = setInterval(() => { if (!dead) fn(); }, ms); timers.push(t); return t; };
    const stop = () => { dead = true; timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); };

    const info = h("div", { class: "mg-info" });
    const arena = h("div", { class: "mg-arena" });
    host.innerHTML = "";
    host.append(h("div", { class: "mg", style: `--mc:${d.c}` },
      h("div", { class: "mg-head" }, h("span", { class: "mg-ic", html: icon(id, 22) }), h("b", {}, d.name), info),
      arena));
    const setInfo = (t) => { info.textContent = t; };
    function end(score, label) {
      if (finished || dead) return; finished = true; stop(); sfx.good();
      arena.innerHTML = "";
      arena.append(h("div", { class: "mg-final" }, h("span", { class: "muted" }, "نتيجتك"), h("strong", {}, label)));
      setInfo("");
      done(score, label);
    }
    // countdown keeps everyone in sync
    function countdown(then) {
      let n = 3;
      const big = h("div", { class: "mg-count" }, String(n));
      arena.innerHTML = ""; arena.append(big); sfx.tick();
      every(700, () => { n--; if (n > 0) { big.textContent = String(n); big.classList.remove("pop"); void big.offsetWidth; big.classList.add("pop"); sfx.tick(); } });
      later(2100, () => { arena.innerHTML = ""; then(); });
    }
    const clock = (s, onEnd, fmt) => {
      const t0 = Date.now();
      setInfo(fmt(s));
      every(100, () => { const left = Math.max(0, s - (Date.now() - t0) / 1000); setInfo(fmt(left)); });
      later(s * 1000, onEnd);
    };

    const T = {
      reaction() {
        const pad = h("div", { class: "mg-pad wait" }, "استنى...");
        arena.append(pad);
        const times = [];
        let state = "wait", t0 = 0, armT = null;
        const arm = () => {
          state = "wait"; pad.className = "mg-pad wait"; pad.textContent = "استنى الأخضر...";
          setInfo("المحاولة " + (times.length + 1) + " من 3");
          armT = later(1200 + rnd() * 2300, () => { state = "go"; t0 = performance.now(); pad.className = "mg-pad go"; pad.textContent = "اضغط!"; });
        };
        const next = () => { if (times.length >= 3) { const avg = Math.round(times.reduce((a, b) => a + b, 0) / 3); end(avg, secs(avg)); } else later(900, arm); };
        press(pad, () => {
          if (state === "wait") { clearTimeout(armT); state = "rest"; times.push(1000); sfx.bad(); pad.className = "mg-pad bad"; pad.textContent = "بدري! +1 ث"; next(); }
          else if (state === "go") { const ms = Math.round(performance.now() - t0); state = "rest"; times.push(ms); sfx.click(); pad.className = "mg-pad done"; pad.textContent = secs(ms); next(); }
        });
        arm();
      },
      tap() {
        let n = 0;
        const num = h("div", { class: "mg-big num" }, "0");
        const btn = h("button", { class: "mg-tapbtn", type: "button" }, "اضغط!");
        arena.append(num, btn);
        press(btn, () => { n++; num.textContent = String(n); btn.classList.remove("hit"); void btn.offsetWidth; btn.classList.add("hit"); });
        clock(6, () => end(n, n + " ضغطة"), (l) => l.toFixed(1) + " ث");
      },
      order() {
        const nums = Array.from({ length: 16 }, (_, i) => i + 1);
        for (let i = nums.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [nums[i], nums[j]] = [nums[j], nums[i]]; }
        let want = 1, pen = 0;
        const t0 = performance.now();
        const grid = h("div", { class: "mg-grid g4" });
        nums.forEach((v) => grid.append(press(h("button", { class: "mg-cell num", type: "button" }, String(v)), (e) => {
          const el = e.currentTarget;
          if (v === want) { el.classList.add("ok"); el.disabled = true; sfx.click(); want++; if (want > 16) { const ms = Math.round(performance.now() - t0) + pen; end(ms, secs(ms)); } }
          else if (v > want) { pen += 1000; sfx.bad(); el.classList.remove("no"); void el.offsetWidth; el.classList.add("no"); }
        })));
        arena.append(grid);
        every(100, () => setInfo("الجاي: " + Math.min(want, 16) + " · " + ((performance.now() - t0 + pen) / 1000).toFixed(1) + " ث"));
        later(60000, () => { const ms = 60000 + pen + (17 - want) * 2000; end(ms, secs(ms)); });
      },
      stroop() {
        const C = [["أحمر", "#ff5a5f"], ["أزرق", "#5ba8ff"], ["أخضر", "#3ddc84"], ["أصفر", "#f5b53f"]];
        let ok = 0, bad = 0, ink = 0;
        const word = h("div", { class: "mg-word" });
        const score = h("div", { class: "mg-sub num" });
        const opts = h("div", { class: "mg-opts" });
        const show = () => {
          const w = Math.floor(rnd() * 4); ink = (w + 1 + Math.floor(rnd() * 3)) % 4;
          word.textContent = C[w][0]; word.style.color = C[ink][1];
          word.classList.remove("pop"); void word.offsetWidth; word.classList.add("pop");
        };
        C.forEach(([name], i) => opts.append(press(h("button", { class: "mg-opt", type: "button" }, name), () => {
          if (i === ink) { ok++; sfx.click(); } else { bad++; sfx.bad(); }
          score.textContent = "صح " + ok + " · غلط " + bad; show();
        })));
        score.textContent = "صح 0 · غلط 0";
        arena.append(word, score, opts); show();
        clock(20, () => { const s = Math.max(0, ok - bad); end(s, s + " نقطة"); }, (l) => Math.ceil(l) + " ث");
      },
      simon() {
        const seq = Array.from({ length: 30 }, () => Math.floor(rnd() * 4));
        const cols = ["#ff5a5f", "#5ba8ff", "#3ddc84", "#f5b53f"];
        const pads = cols.map((c) => h("button", { class: "mg-simon", type: "button", style: `--sc:${c}`, disabled: true }));
        const msg = h("div", { class: "mg-sub" });
        arena.append(h("div", { class: "mg-grid g2" }, pads), msg);
        let len = 3, pos = 0, input = false;
        const flash = (i, ms) => { pads[i].classList.add("lit"); J.sfx.click(); later(ms, () => pads[i].classList.remove("lit")); };
        const play = () => {
          input = false; pos = 0; pads.forEach((p) => (p.disabled = true));
          msg.textContent = "ركّز..."; setInfo("الطول " + len);
          const step = Math.max(320, 560 - len * 15);
          seq.slice(0, len).forEach((v, k) => later(500 + k * step, () => flash(v, step * 0.65)));
          later(500 + len * step, () => { input = true; pads.forEach((p) => (p.disabled = false)); msg.textContent = "دورك، عيد الترتيب"; });
        };
        pads.forEach((p, i) => press(p, () => {
          if (!input) return;
          flash(i, 180);
          if (i !== seq[pos]) { input = false; sfx.bad(); const s = len - 1; end(s, "تذكرت " + s); return; }
          pos++;
          if (pos >= len) {
            input = false;
            if (len >= seq.length) { end(len, "تذكرت " + len); return; }
            msg.textContent = "صح!"; len++; later(700, play);
          }
        }));
        play();
      },
      whack() {
        let hit = 0, miss = 0, cur = -1, hideT = null, lifetime = 950;
        const cells = Array.from({ length: 9 }, () => h("button", { class: "mg-hole", type: "button" }));
        const score = h("div", { class: "mg-sub num" }, "صادهم 0");
        arena.append(h("div", { class: "mg-grid g3" }, cells), score);
        const pop = () => {
          if (cur >= 0) cells[cur].classList.remove("up");
          let n; do { n = Math.floor(rnd() * 9); } while (n === cur);
          cur = n; cells[n].classList.add("up");
          clearTimeout(hideT);
          hideT = later(lifetime, () => { cells[cur].classList.remove("up"); cur = -1; later(150 + rnd() * 250, pop); });
          lifetime = Math.max(560, lifetime - 18);
        };
        cells.forEach((c, i) => press(c, () => {
          if (i === cur) { hit++; sfx.click(); c.classList.remove("up"); c.classList.add("got"); later(160, () => c.classList.remove("got")); cur = -1; clearTimeout(hideT); later(120 + rnd() * 200, pop); }
          else { miss++; sfx.bad(); }
          score.textContent = "صادهم " + hit + (miss ? " · ضايعة " + miss : "");
        }));
        pop();
        clock(15, () => { const s = Math.max(0, hit - miss); end(s, s + " هدف"); }, (l) => Math.ceil(l) + " ث");
      },
      math() {
        let ok = 0, bad = 0, ans = 0;
        const q = h("div", { class: "mg-word num", style: "direction:ltr" });
        const score = h("div", { class: "mg-sub num" });
        const opts = h("div", { class: "mg-opts three" });
        const R = (a, b) => a + Math.floor(rnd() * (b - a + 1));
        const show = () => {
          const op = Math.floor(rnd() * 3); let a, b;
          if (op === 0) { a = R(8, 59); b = R(6, 39); ans = a + b; q.textContent = a + " + " + b; }
          else if (op === 1) { a = R(20, 90); b = R(5, a - 3); ans = a - b; q.textContent = a + " − " + b; }
          else { a = R(3, 12); b = R(3, 9); ans = a * b; q.textContent = a + " × " + b; }
          const set = new Set([ans]);
          while (set.size < 3) { const d = (rnd() < 0.5 ? -1 : 1) * R(1, op === 2 ? Math.max(2, a) : 10); if (ans + d >= 0) set.add(ans + d); }
          const arr = [...set].sort(() => rnd() - 0.5);
          opts.innerHTML = "";
          arr.forEach((v) => opts.append(press(h("button", { class: "mg-opt num", type: "button" }, String(v)), () => {
            if (v === ans) { ok++; sfx.click(); } else { bad++; sfx.bad(); }
            score.textContent = "صح " + ok + " · غلط " + bad; show();
          })));
          q.classList.remove("pop"); void q.offsetWidth; q.classList.add("pop");
        };
        score.textContent = "صح 0 · غلط 0";
        arena.append(q, score, opts); show();
        clock(20, () => { const s = Math.max(0, ok - bad); end(s, s + " نقطة"); }, (l) => Math.ceil(l) + " ث");
      }
    };
    countdown(() => T[id]());
    return { stop };
  }

  // compare two scores for a challenge: >0 when a is better
  const cmp = (id, a, b) => (get(id).better === "low" ? b - a : a - b);

  window.MINI = { LIST, get, run, icon, cmp };
  if (J.renderMinis) J.renderMinis();
})();
