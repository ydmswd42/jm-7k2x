/* الوحش: كلكم فريق واحد ضد وحش. كل لعبة تفوزون فيها ضربة عليه، وكل خسارة يروح قلب.
   window.BOSS فيه الرسمة والساحة والقواعد المشتركة، ونسخة الشاشة الوحدة. نسخة الغرفة في online.js تستخدم نفس الأجزاء. */
(() => {
  const J = window.J, { h, shuffle, pick, store, sfx, toast } = J;
  const MAX = 1000, HIT = 100;
  const NAMES = ["", "وحش الكثبان", "وحش العاصفة", "وحش الليل"], TOP = 3;
  const DEF = { id: "boss", name: "الوحش", c: "var(--gold)" };

  /* ---------- الرسمة ---------- */
  const circles = [[400, 560, 74], [470, 500, 66], [528, 430, 60], [556, 350, 54], [540, 272, 48], [486, 216, 43], [420, 198, 38]];
  const legs = [0, 1, 2].map((i) => `M${330 - i * 20} 640 L${230 - i * 46} ${590 + i * 24} L${190 - i * 50} ${690 + i * 10}`).join(" ");
  const side = `<path class="sc-leg o" d="${legs}"/><path class="sc-leg" d="${legs}"/>
    <g class="sc-claw"><path class="sc-arm o" d="M330 600 C230 600 180 560 150 500"/><path class="sc-arm" d="M330 600 C230 600 180 560 150 500"/>
      <path class="sc-b" d="M150 520 C80 510 50 430 86 350 C96 392 112 410 138 420 C140 380 160 350 190 336 C214 400 210 490 150 520Z"/></g>`;
  // الوحش عقرب بدون وجه: ذيله ومخالبه تتحرك، ولون نقوشه يبيّن مزاجه
  function art() {
    return `<svg class="bm" viewBox="36 134 728 590" aria-hidden="true"><g class="bm-all">
      ${side}<g transform="translate(800 0) scale(-1 1)">${side}</g>
      <ellipse class="sc-b" cx="400" cy="660" rx="150" ry="100"/><path class="sc-l" d="M280 620 Q400 566 520 620 M268 650 Q400 596 532 650 M256 682 Q400 628 544 682"/>
      <g class="sc-tail">${circles.map(([x, y, r], i) => `<circle class="sc-b${i % 2 ? " alt" : ""}" cx="${x}" cy="${y}" r="${r}"/><path class="sc-d" d="M${x} ${y - r * 0.42} l${r * 0.36} ${r * 0.42} ${-r * 0.36} ${r * 0.42} ${-r * 0.36} ${-r * 0.42}z"/>`).join("")}
        <path class="sc-sting" d="M430 166 C370 150 318 190 306 290 C340 262 384 250 416 236Z"/><circle class="sc-drop" cx="306" cy="306" r="11"/></g>
    </g></svg>`;
  }
  // المقدمة: كثبان تطلع قدام الوحش، ونجوم وهلال وراه
  const SKY = `<svg class="bs-sky" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="arch" d="M330 420 V250 C330 110 470 60 600 8 C730 60 870 110 870 250 V420"/><path class="arch in" d="M356 420 V256 C356 130 486 82 600 38 C714 82 844 130 844 256 V420"/><path class="moon" d="M1010 62 a44 44 0 1 0 30 76 a36 36 0 1 1 -30 -76z"/><g class="stars">${[[90, 70], [180, 150], [260, 50], [70, 230], [930, 40], [1130, 190], [980, 220], [1090, 50], [220, 260], [440, 40], [770, 46]].map(([x, y], i) => `<path style="--i:${i}" d="M${x} ${y - 8} l2.4 5.6 5.6 2.4 -5.6 2.4 -2.4 5.6 -2.4 -5.6 -5.6 -2.4 5.6 -2.4z"/>`).join("")}</g></svg>`;
  const FRONT = `<svg class="bs-front" viewBox="0 0 1200 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path class="d1" d="M0 80 C180 20 300 40 430 66 C560 92 660 88 790 58 C930 26 1060 30 1200 76 V150 H0Z"/><path class="d2" d="M0 120 C200 76 380 128 600 116 C820 104 980 70 1200 118 V150 H0Z"/><path class="ln" d="M0 80 C180 20 300 40 430 66 M790 58 C930 26 1060 30 1200 76"/></svg>`;

  /* الساحة: الوحش وشريط دمه وقلوبكم. st: { hp, hearts, maxHearts, coins, lv, shield }
     o.act: idle | roar | hit | laugh | dead | win · o.key: الحركة تشتغل مرة لكل مفتاح · o.dmg يطلع رقم الضربة */
  let lastKey = null, lastHp = MAX, prevHp = MAX;
  const mood = (st) => Math.min(2, (st.hp >= 700 ? 0 : st.hp >= 400 ? 1 : 2) + (st.lv - 1));
  function arena(st, o) {
    o = o || {};
    const fresh = o.key !== lastKey; lastKey = o.key;
    if (st.hp !== lastHp) { prevHp = lastHp; lastHp = st.hp; }
    const from = fresh ? prevHp : st.hp; if (fresh) prevHp = st.hp;
    const fill = h("i", { style: "width:" + from / MAX * 100 + "%" }), lag = h("i", { class: "lag", style: "width:" + from / MAX * 100 + "%" });
    requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = lag.style.width = st.hp / MAX * 100 + "%"; }));
    const hearts = h("div", { class: "bs-hearts", role: "img", "aria-label": "قلوبكم: " + st.hearts + " من " + st.maxHearts },
      [...Array(Math.max(st.maxHearts, st.hearts)).keys()].map((i) => h("span", { class: i < st.hearts ? "" : "gone" + (fresh && o.act === "laugh" && i === st.hearts ? " pop" : ""), "aria-hidden": "true" }, "♥")),
      st.shield ? h("em", {}, "🛡️") : null);
    return h("div", { class: "bs-arena lv" + st.lv + " md" + mood(st) + " a-" + (o.act || "idle") + (fresh ? "" : " still") + (o.small ? " small" : "") },
      h("div", { class: "bs-bg", html: SKY }),
      h("div", { class: "bs-top" },
        h("div", { class: "bs-name" }, h("b", {}, NAMES[st.lv]), h("span", { class: "num" }, "\u2066" + st.hp + " / " + MAX + "\u2069")),
        h("div", { class: "bs-hp", role: "progressbar", "aria-label": "دم الوحش", "aria-valuemin": "0", "aria-valuemax": MAX, "aria-valuenow": st.hp }, lag, fill)),
      h("div", { class: "bs-mon", html: art() }),
      h("div", { class: "bs-fr", html: FRONT }),
      o.say ? h("p", { class: "bs-say" }, o.say) : null,
      o.dmg ? h("b", { class: "bs-dmg num", "aria-hidden": "true" }, "\u2066-" + o.dmg + "\u2069") : null,
      h("div", { class: "bs-bot" }, hearts, h("span", { class: "bs-coins num" }, "🪙 " + st.coins)));
  }

  /* ---------- القواعد ---------- */
  const KINDS = {
    q: { ic: "❓", name: "سؤال", rule: "جاوبوا صح قبل يخلص الوقت.", secs: 20 },
    mini: { ic: "⚡", name: "تحدي مهارة", rule: "اغلبوا رقم الوحش.", secs: 0 },
    draw: { ic: "✏️", name: "ارسم وخمّن", rule: "واحد يرسم والباقين يخمنون.", secs: 60 },
    where: { ic: "📍", name: "وين هذا؟", rule: "اعرفوا المكان قبل تنكشف الصورة.", secs: 25 },
    fib: { ic: "🤥", name: "كذبات الوحش", rule: "الوحش حط لكم كذبات. وين الصح؟", secs: 25 },
    emoji: { ic: "😀", name: "وش الإيموجي؟", rule: "الإيموجيات تمثّل شي معروف.", secs: 20 },
    proverb: { ic: "💬", name: "كمّل المثل", rule: "وش تكملة المثل؟", secs: 15 },
    tf: { ic: "⚖️", name: "صح ولا خطأ", rule: "المعلومة صح ولا الوحش يكذب؟", secs: 12 },
    final: { ic: "🗡️", name: "الضربة الأخيرة", rule: "3 أسئلة سريعة. جاوبوا 2 صح ويطيح!", secs: 15 }
  };
  const SAY = {
    intro: ["محد طلع من هنا فايز!", "جمعتكم كلها ما تكفيني عشا!", "كثبان صحراي مليانة أبطال مثلكم..."],
    roar: ["جرّبوا هذي!", "هذي ما تعرفونها!", "ورّوني وش عندكم!", "الحين تشوفون!"],
    hit: ["آآخ!", "مين علّمكم؟!", "ضربة حظ بس!", "بتندمون!"],
    laugh: ["هاهاها! سهلين!", "هذا اللي عندكم؟", "قلب واحد راح، والباقي جاي!", "ارجعوا لبيوتكم!"],
    block: ["درعكم ما بيدوم!"],
    final: ["مستحيل... ما تقدرون!"],
    dead: ["بـ... برجع لكم أقوى..."],
    win: ["قلت لكم! محد يغلبني 🔥"]
  };
  const say = (k) => pick(SAY[k]);
  // رقم الوحش لكل تحدي: [هادي، معصّب، هايج]
  const TARGET = { reaction: [480, 420, 370], tap: [32, 38, 44], order: [28000, 24000, 20000], stroop: [9, 12, 15], simon: [4, 5, 6], whack: [10, 13, 16], math: [7, 10, 13] };
  const targetTxt = (id, t) => (id === "reaction" ? (t / 1000).toFixed(2) + " ثانية" : id === "order" ? Math.round(t / 1000) + " ثانية" : id === "tap" ? t + " ضغطة" : id === "simon" ? "ذاكرة " + t : id === "whack" ? t + " هدف" : t + " نقطة");
  const beats = (id, s, t) => window.MINI.cmp(id, s, t) >= 0;
  const SABO = { fog: "🌫️ ضباب: السؤال مغبّش أول 3 ثواني", cut: "✂️ قص الوقت: الوقت أقصر" };
  const SHOP = [
    { id: "shield", ic: "🛡️", name: "درع", cost: 2, desc: "يحميكم من خسارة جاية" },
    { id: "heart", ic: "❤️", name: "قلب", cost: 3, desc: "يزيدكم قلب" },
    { id: "half", ic: "✂️", name: "50/50", cost: 1, desc: "يحذف خيارات غلط من السؤال الجاي" },
    { id: "swap", ic: "🔀", name: "غيّر اللعبة", cost: 1, desc: "لعبة ثانية بدل الجاية" }
  ];
  const unlocked = () => Math.min(TOP, Math.max(1, store.get("bossLv", 1)));
  const newFight = (lv, hearts) => ({ hp: MAX, hearts, maxHearts: hearts, coins: 0, lv, round: 0, bag: [], next: null, shield: false, half: false });
  // كيس الألعاب: كل الأنواع تطلع قبل ما يتكرر نوع. can: يستبعد اللي ما ينفع (الرسم يبي اثنين)
  function drawKind(st, can) {
    if (st.hp <= HIT) return (st.next = "final");
    const ok = (k) => k !== "final" && k !== st.next && (!can || can(k));
    let i = st.bag.findIndex(ok);
    if (i < 0) { st.bag = shuffle(Object.keys(KINDS).filter((k) => k !== "final")); i = st.bag.findIndex(ok); }
    return (st.next = st.bag.splice(i, 1)[0]);
  }
  const sabotage = (st, kind) => (mood(st) === 0 || kind === "mini" || kind === "draw" ? null : pick(kind === "where" ? ["cut"] : ["fog", "cut"]));
  // res: strong | win | lose. ترجع { res, dmg }، والوحش ما يموت إلا بالضربة الأخيرة
  function apply(st, res, kind) {
    if (res === "lose") {
      if (st.shield) { st.shield = false; return { res: "block", dmg: 0 }; }
      st.hearts--; return { res, dmg: 0 };
    }
    const dmg = kind === "final" ? st.hp : Math.min(res === "strong" ? 2 * HIT : HIT, st.hp - HIT);
    st.hp -= dmg; st.coins += res === "strong" ? 2 : 1;
    return { res, dmg };
  }
  function buy(st, id, can) {
    const it = SHOP.find((x) => x.id === id);
    if (!it || st.coins < it.cost || (it.id === "swap" && st.next === "final") || (it.id !== "swap" && it.id !== "heart" && st[it.id])) return false;
    st.coins -= it.cost;
    if (id === "heart") st.hearts++; else if (id === "swap") drawKind(st, can); else st[id] = true;
    return true;
  }
  const win1 = () => store.set("bossLv", Math.max(unlocked(), 1));
  const beaten = (lv) => { win1(); store.set("bossLv", Math.min(TOP, Math.max(unlocked(), lv + 1))); };

  /* سؤال بخيارات من أي نوع: { kind, q, opts, ci, a, emoji?, pic?, secs } */
  const seenW = new Set(), first = (x) => String(x).split("|")[0];
  function deal(st, kind, cats, sabo) {
    const md = mood(st), S = window.SCRN;
    const others = (list, a) => shuffle([...new Set(list.map((x) => first(x[1])))].filter((x) => x !== a)).slice(0, 3);
    let c;
    if (kind === "emoji" || kind === "proverb") {
      const x = J.freshPick("sc-" + kind, S[kind]), a = first(x[1]), opts = shuffle([a, ...others(S[kind], a)]);
      c = { q: kind === "emoji" ? "وش هذا؟" : x[0], emoji: kind === "emoji" ? x[0] : null, opts, ci: opts.indexOf(a), a };
    } else if (kind === "tf") {
      const x = J.freshPick("sc-tf", S.tf); c = { q: x[0], opts: ["صح ✓", "خطأ ✗"], ci: x[1] ? 0 : 1, a: x[1] ? "صح" : "خطأ" };
    } else if (kind === "fib") {
      const x = J.freshPick("fib", window.FIB), a = first(x.a), opts = shuffle([a, ...x.d]); c = { q: x.q, opts, ci: opts.indexOf(a), a };
    } else if (kind === "where") {
      const r = J.whereDeal(seenW); c = { q: "وين هذا المكان؟", opts: r.opts, ci: r.ci, a: r.a, pic: { img: r.img, a: "", mode: r.mode, fx: r.fx, fy: r.fy, order: r.order, cr: r.cr, src: r.src } };
    } else {
      const q = J.drawMC(cats, kind === "final" ? 2 : md + 1, null, "mix") || J.drawMC(cats, 1, null, "mix"); c = { q: q.q, opts: q.opts, ci: q.ci, a: q.a };
    }
    c.kind = kind; c.sabo = sabo || null; c.secs = Math.round(KINDS[kind].secs * (sabo === "cut" ? 0.6 : 1)); c.gone = [];
    if (st.half && c.opts.length > 2) { st.half = false; c.gone = shuffle(c.opts.map((_, i) => i).filter((i) => i !== c.ci)).slice(0, c.opts.length - 2); }
    return c;
  }

  /* ---------- أجزاء العرض المشتركة ---------- */
  // o: { mine, reveal, off, stage (للصورة), extra, onPick }
  function mcView(c, o) {
    const fog = c.sabo === "fog" && !o.reveal && !o.noFog;
    const fogAt = fog ? "animation-delay:-" + (o.fogMs || 0) + "ms" : null; // التحديث ما يعيد الضباب من أوله
    const opts = h("div", { style: fogAt, class: "opts" + (c.opts.length === 3 ? " three" : "") + (fog ? " bs-fog" : "") }, c.opts.map((t, i) => {
      const gone = c.gone.includes(i) && !o.reveal;
      return h("button", { class: "opt" + (o.reveal && i === c.ci ? " correct" : o.reveal && i === o.mine ? " wrong" : "") + (o.mine === i ? " mine" : ""), type: "button", disabled: o.off || o.reveal || gone || null, style: gone ? "opacity:.25" : null, onclick: () => o.onPick(i) }, t);
    }));
    return h("div", { class: "panel bs-q" },
      h("div", { class: "bs-qh" }, h("b", {}, KINDS[c.kind].ic + " " + KINDS[c.kind].name + (o.n ? " · " + o.n : "")), o.timer || null),
      c.pic ? h("div", { class: "bs-pic" }, J.wherePic(c.pic, o.stage || 0, o.reveal)) : null,
      c.emoji ? h("p", { class: "sc-emoji", "aria-label": "إيموجي" }, c.emoji) : null,
      h("p", { style: fogAt, class: "q-text" + (fog ? " bs-fog" : "") }, c.q), opts, o.extra || null);
  }
  const roundCard = (kind, sabo, extra) => h("div", { class: "panel bs-card" },
    h("span", { class: "bs-ic", "aria-hidden": "true" }, KINDS[kind].ic), h("h2", { class: "big-msg" }, KINDS[kind].name), h("p", {}, KINDS[kind].rule),
    sabo ? h("p", { class: "bs-sabo" }, SABO[sabo]) : null, extra || null);
  const shopView = (st, onBuy) => h("div", { class: "bs-shop" }, SHOP.map((it) => {
    const have = (it.id === "shield" || it.id === "half") && st[it.id];
    return h("button", { class: "bs-item", type: "button", disabled: !onBuy || have || st.coins < it.cost || (it.id === "swap" && st.next === "final") || null, onclick: () => onBuy(it.id) },
      h("span", { "aria-hidden": "true" }, it.ic), h("b", {}, it.name), h("small", {}, have ? "عندكم ✓" : it.desc), h("em", { class: "num" }, "🪙" + it.cost));
  }));
  const RES = { win: ["ضربة! 💥", "ok"], strong: ["ضربة قوية! 🔥", "ok"], lose: ["راح قلب 💔", "bad"], block: ["الدرع صدّها 🛡️", "ok"] };
  // o: { note, who: [{n, d}], next: زر/نص, onBuy }
  const outView = (st, out, o) => h("div", { class: "panel bs-out" },
    h("h2", { class: "big-msg " + RES[out.res][1] }, RES[out.res][0]),
    o.note ? h("p", { class: "bs-note" }, o.note) : null,
    o.who && o.who.length ? h("div", { class: "bs-who" }, o.who.map((w) => h("span", {}, w.n, " ", h("b", { class: "num" }, "\u2066-" + w.d + "\u2069")))) : null,
    h("div", { class: "bs-next" }, h("span", { class: "muted" }, "الجولة الجاية"), h("b", {}, KINDS[st.next].ic + " " + KINDS[st.next].name)),
    h("p", { class: "rg-head" }, "تجهّزوا · معكم 🪙" + st.coins), shopView(st, o.onBuy), o.next);
  const endView = (st, won, o) => h("div", { class: "panel bs-out bs-end" },
    h("h2", { class: "big-msg " + (won ? "ok" : "bad") }, won ? "طاح " + NAMES[st.lv] + "! 🎉" : "غلبكم " + NAMES[st.lv]),
    h("p", {}, won ? "هزمتوه في " + st.round + " جولة، وباقي لكم " + st.hearts + " من القلوب." + (st.lv < TOP ? " وانفتح لكم " + NAMES[st.lv + 1] + "." : " خلصتوا كل الوحوش!") : "باقي من دمه " + st.hp + ". خذوا نفس وارجعوا له."),
    o.top && o.top.length ? h("div", { class: "mini-rows" }, o.top.map((x, i) => h("div", { class: "mini-row" + (i ? "" : " win") }, h("span", { class: "rk" }, i ? i + 1 : "👑"), h("span", { class: "nm" }, x.n), h("span", { class: "sc" }, x.d + " ضرر")))) : null,
    o.btns);
  function introView(cfg, o) {
    const seg = (label, val, list, fn) => h("div", { class: "field" }, h("label", {}, label), h("div", { class: "chips" }, list.map(([v, t, off]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": v === val ? "true" : "false", disabled: off || !o.onCfg || null, onclick: () => fn(v) }, t))));
    return h("div", { class: "panel bs-intro" },
      h("h2", { class: "big-msg" }, "كلكم ضد الوحش"),
      h("ul", { class: "bs-rules" }, h("li", {}, "⚔️ كل جولة لعبة من ألعاب جَمعة. فزتوا؟ تضربونه 100، ولو أبدعتوا 200."), h("li", {}, "💔 خسرتوا؟ يروح قلب من قلوبكم المشتركة."), h("li", {}, "🪙 كل ضربة تعطيكم كوين للدرع والقلوب بين الجولات."), h("li", {}, "🔥 كل ما ضعف عصّب وصعّبها عليكم.")),
      o.rule ? h("p", { class: "muted", style: "margin:0" }, o.rule) : null,
      seg("الوحش", cfg.lv, [1, 2, 3].map((l) => [l, l > cfg.max ? "🔒 " + NAMES[l] : NAMES[l], l > cfg.max]), (lv) => o.onCfg({ lv })),
      seg("قلوبكم", cfg.hearts, [[7, "7 · سهل"], [5, "5 · عادي"], [3, "3 · صعب"]], (hearts) => o.onCfg({ hearts })),
      o.start);
  }
  const wins = (share) => (share >= 0.8 ? "strong" : share >= 0.6 ? "win" : "lose");

  /* ---------- الشاشة الوحدة ---------- */
  function start() {
    const ids = J.selectedIds(), T = {}, G = J.game();
    let cfg = { lv: unlocked(), hearts: store.get("bossHearts", 5), max: unlocked() }, st = newFight(cfg.lv, cfg.hearts);
    let ph = "intro", kind = null, sabo = null, c = null, out = null, note = "", fin = null, sub = {}, line = say("intro"), key = 0;
    const later = (k, ms, fn) => { clearTimeout(T[k]); T[k] = setTimeout(fn, ms); };
    const stop = () => { Object.values(T).forEach(clearTimeout); if (sub.timer) sub.timer.stop(); if (sub.run) sub.run.stop(); sub = {}; };
    const btn = (t, fn, cls) => h("button", { class: "btn " + (cls || "btn-gold"), type: "button", "data-go": true, onclick: fn }, t);
    function go(p, l) { const top = document.getElementById("stage"); if (top) top.scrollTop = 0; ph = p; if (l) line = l; key++; render(); }
    function nextRound() {
      stop(); kind = st.next || drawKind(st); st.round++; sabo = sabotage(st, kind); fin = { ok: 0, n: 0 };
      sfx.boom(); go("roar", say(kind === "final" ? "final" : "roar"));
    }
    function begin() {
      sfx.click();
      if (kind === "mini") { sub.id = pick(window.MINI.LIST).id; sub.t = TARGET[sub.id][mood(st)]; return go("mready"); }
      if (kind === "draw") { sub.w = J.freshPick("draw", J.drawWords(mood(st) + 1)).w; return go("dready"); }
      ask();
    }
    function ask() {
      stop(); c = deal(st, kind, ids, sabo); sub.stage = 0; sub.t0 = Date.now(); sub.noFog = false;
      sub.timer = J.makeTimer(c.secs, { onEnd: () => answer(null) }).start();
      if (c.pic) for (let s = 1; s <= 4; s++) later("s" + s, c.secs * 200 * s, () => { if (ph === "ask") { sub.stage = s; const p = J.stage().querySelector(".bs-pic"); if (p) p.replaceChildren(J.wherePic(c.pic, s, false)); } });
      go("ask");
    }
    function answer(i) {
      if (ph !== "ask") return;
      const ok = i === c.ci, fast = c.pic ? sub.stage <= 1 : Date.now() - sub.t0 <= c.secs * 400;
      sub.timer.stop(); ph = "shown"; key++; sub.mine = i; if (ok) sfx.good(); else sfx.bad(); render();
      later("n", ok ? 1100 : 2200, () => {
        if (kind === "final") {
          fin.n++; if (ok) fin.ok++;
          if (fin.ok < 2 && fin.n - fin.ok < 2) return ask();
          return settle(fin.ok >= 2 ? "win" : "lose", "جاوبتوا " + fin.ok + " صح من " + fin.n);
        }
        settle(ok ? (fast ? "strong" : "win") : "lose", "الجواب: " + c.a + (ok && fast ? " · وبسرعة!" : ""));
      });
    }
    function settle(res, n) {
      stop(); out = apply(st, res, kind); note = n;
      if (st.hp <= 0) { beaten(st.lv); sfx.win(); J.confetti(); return go("won", say("dead")); }
      if (st.hearts <= 0) { sfx.boom(); return go("lost", say("win")); }
      if (out.dmg) sfx.boom(); else sfx.bad();
      st.next = null; drawKind(st);
      go("out", out.res === "lose" ? say("laugh") : out.res === "block" ? say("block") : say("hit"));
    }
    function restart(lv) { stop(); cfg.max = unlocked(); cfg.lv = lv || cfg.lv; st = newFight(cfg.lv, cfg.hearts); lastHp = prevHp = MAX; go("intro", say("intro")); }
    function render() {
      const b = J.stage(); b.innerHTML = "";
      const act = { intro: "idle", roar: "roar", out: out && out.dmg ? "hit" : "laugh", won: "dead", lost: "laugh" }[ph] || "idle";
      const talk = ["intro", "roar", "out", "won", "lost"].includes(ph);
      const wrap = h("div", { class: "bs" }, arena(st, { act, key: "s" + key, say: talk ? line : null, dmg: ph === "out" || ph === "won" ? out.dmg : 0, small: !talk }));
      if (ph === "intro") wrap.append(introView(cfg, { rule: "على شاشة وحدة تتشاورون وتجاوبون جواب واحد. وبالجوالات كل واحد يضرب من جواله.", onCfg: (v) => { Object.assign(cfg, v); store.set("bossHearts", cfg.hearts); st = newFight(cfg.lv, cfg.hearts); render(); }, start: btn("واجهوا الوحش ⚔️", nextRound) }));
      else if (ph === "roar") wrap.append(roundCard(kind, sabo, btn("يلا!", begin)));
      else if (ph === "ask" || ph === "shown") wrap.append(mcView(c, { reveal: ph === "shown", mine: sub.mine, stage: sub.stage, timer: ph === "ask" ? sub.timer.el : null, n: kind === "final" ? "سؤال " + (fin.n + 1) + " · صح " + fin.ok + " من 2" : null, onPick: answer }));
      else if (ph === "mready") {
        const d = window.MINI.get(sub.id);
        wrap.append(h("div", { class: "panel bs-card" }, h("span", { class: "bs-ic", html: window.MINI.icon(d.id, 40) }), h("h2", { class: "big-msg" }, d.name), h("p", {}, d.rule),
          h("p", { class: "bs-sabo" }, "رقم الوحش: " + targetTxt(d.id, sub.t)), h("p", { class: "muted" }, "اختاروا بطلكم يمسك الجهاز."), btn("بطلنا جاهز", () => go("mplay"))));
      } else if (ph === "mplay") {
        const box = h("div", { class: "mg-host" }); wrap.append(box); b.append(wrap);
        sub.run = window.MINI.run(sub.id, box, Date.now() | 0, (s, label) => {
          sub.run = null; const id = sub.id, t = sub.t, hard = TARGET[id][2], ok = beats(id, s, t);
          later("m", 1500, () => settle(ok ? (beats(id, s, hard) && mood(st) < 2 ? "strong" : "win") : "lose", "نتيجتكم " + label + "، ورقم الوحش " + targetTxt(id, t)));
        });
        return;
      } else if (ph === "dready") {
        wrap.append(h("div", { class: "panel bs-card" }, h("h2", { class: "big-msg" }, "واحد يجي يرسم"), h("p", {}, "والباقين لا يطالعون الشاشة 🙈"),
          sub.peek ? h("div", { class: "dw-word" }, h("small", {}, "ارسم:"), J.wordShow(sub.w)) : null,
          sub.peek ? btn("حفظتها، ابدأ (60 ثانية)", () => { sub.sk = J.SKETCH.board({ canDraw: true }); sub.timer = J.makeTimer(60, { onEnd: () => settle("lose", "الكلمة كانت: " + J.wordShow(sub.w)) }).start(); go("draw"); }) : btn("👀 شوف الكلمة", () => { sub.peek = true; render(); })));
      } else if (ph === "draw") {
        const done = (ok) => { const left = sub.timer.left, w = J.wordShow(sub.w); settle(ok ? (left >= 30 ? "strong" : "win") : "lose", "الكلمة: " + w); };
        wrap.append(h("div", { class: "dw-play" }, sub.sk.el, h("div", { class: "dw-side" }, sub.timer.el, h("p", { class: "muted", style: "margin:0" }, "عرفوها قبل نص الوقت؟ ضربة قوية."), btn("عرفوها ✓", () => done(true), "btn-good"), h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => done(false) }, "ما عرفوها"))));
      } else if (ph === "out") wrap.append(outView(st, out, { note, onBuy: (id) => { if (buy(st, id)) { sfx.good(); render(); } }, next: btn(st.next === "final" ? "الضربة الأخيرة 🗡️" : "كمّلوا ⚔️", nextRound) }));
      else wrap.append(endView(st, ph === "won", { btns: h("div", { class: "q-row", style: "justify-content:center" },
        ph === "won" && st.lv < TOP ? btn("واجهوا " + NAMES[st.lv + 1], () => restart(st.lv + 1)) : null, btn("🔁 إعادة", () => restart(st.lv), ph === "won" && st.lv < TOP ? "btn-soft" : ""), h("button", { class: "btn btn-ghost", type: "button", onclick: J.exitGame }, "الرئيسية")) }));
      b.append(wrap);
      const f = b.querySelector("[data-go]"); if (f) f.focus({ preventScroll: true });
    }
    lastHp = prevHp = MAX; lastKey = null;
    G.cleanup = () => { stop(); ph = "gone"; };
    G.results = () => { if (ph === "won" || ph === "lost" || ph === "intro") return J.exitGame(); stop(); go("lost", say("win")); };
    render();
  }

  /* لوحة الدعوة: في الصفحة الرئيسية وفي لوبي الغرفة */
  const banner = (o) => h("div", { class: "bs-banner" + (o.onGo ? "" : " ro") },
    h("div", { class: "bs-bg", html: SKY }), h("div", { class: "bs-mon", html: art() }), h("div", { class: "bs-fr", html: FRONT.replace("xMidYMax slice", "none") }),
    h("div", { class: "bs-pitch" }, h("span", { class: "bs-eyebrow" }, "لعبة جديدة · كلكم فريق واحد"), h("h3", {}, "الوحش"),
      h("p", {}, "وحش بـ1000 دم، وقلوبكم معدودة. كل لعبة تفوزون فيها ضربة عليه."), o.onGo ? h("button", { class: "btn bs-go", type: "button", onclick: o.onGo }, o.txt || "واجهوا الوحش ⚔️") : h("p", { class: "bs-wait" }, "المضيف يقدر يبدأها.")));
  Object.assign(DEF, { start });
  const home = document.getElementById("bossBanner");
  if (home) home.append(banner({ onGo: () => J.openGame(DEF) }));

  window.BOSS = { DEF, KINDS, NAMES, TARGET, targetTxt, beats, wins, mood, say, newFight, drawKind, sabotage, apply, buy, deal, beaten, unlocked, arena, mcView, roundCard, outView, endView, introView, banner, art, resetHp: () => { lastHp = prevHp = MAX; } };
})();
