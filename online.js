/* جَمعة أونلاين: غرف بين الجوالات عبر PeerJS. جوال صاحب الغرفة يدير اللعبة ويلعب مثل الباقين. */
(() => {
  "use strict";
  const J = window.J;
  // أرقام الواجهة الأولى من البيانات نفسها، قبل ما يعدّها fx.js
  (() => {
    const set = (id, n) => { const el = document.getElementById(id); if (el) { el.dataset.to = n; el.textContent = (el.dataset.plus ? "+" : "") + n; } };
    set("factQuick", ((window.MINI && MINI.LIST.length) || 0) + ((window.SCRN && SCRN.LIST.length) || 0));
    set("factCats", (window.CATS || []).length);
    set("factQs", Math.floor(Object.values(window.QB || {}).reduce((a, l) => a + l.length, 0) / 100) * 100);
  })();
  const { h, shuffle, norm, store, sfx, toast, tc } = J;
  const $ = (s) => document.querySelector(s);
  const PREFIX = "jamaa-room-v1-";
  const STEPS = [100, 200, 400, 800, 1600, 3200];
  // «جولة وحدة / جولتين / 3 جولات / 11 جولة»
  const roundsTxt = (n) => (n === 1 ? "جولة وحدة" : n === 2 ? "جولتين" : n <= 10 ? n + " جولات" : n + " جولة");
  const pid = store.get("pid", null) || (() => { const p = Math.random().toString(36).slice(2, 10); store.set("pid", p); return p; })();
  let myName = store.get("oname", "");

  let peer = null, conn = null, isHost = false;
  const conns = new Map();
  let R = null;        // host: full state
  let GI = null;       // host: running game logic
  let V = null;        // everyone: last public state
  let recvAt = 0;
  let timers = [];
  const body = () => $("#onlineBody");

  /* ---------- open / close ---------- */
  function open(code) {
    $("#online").hidden = false; document.body.style.overflow = "hidden"; J.ctx();
    V ? render() : renderEntry("", code);
  }
  $("#openOnline").onclick = () => open();
  $("#leaveOnline").onclick = () => {
    teardown(); $("#online").hidden = true; document.body.style.overflow = "";
    if (location.hash.startsWith("#room-")) history.replaceState(null, "", location.pathname);
  };
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
  function teardown() {
    clearTimers(); stopTick(); teardownNet();
    conns.clear(); isHost = false; R = null; GI = null; V = null;
    $("#onlineScores").innerHTML = ""; $("#onlineTitle").textContent = "غرفة الجوالات";
  }

  /* ---------- entry ---------- */
  function renderEntry(msg, code) {
    const b = body(); b.innerHTML = "";
    const name = h("input", { class: "input", id: "o-name", value: myName, maxlength: "16", placeholder: "اكتب اسمك", autocomplete: "off" });
    const codeIn = h("input", { class: "input", id: "o-code", value: code || store.get("lastcode", ""), maxlength: "4", placeholder: "ABCD", autocomplete: "off", style: "direction:ltr;text-transform:uppercase;letter-spacing:.3em;font-weight:700;text-align:center;font-size:1.4rem" });
    const err = h("p", { class: "err", role: "alert" }, msg || "");
    const getName = () => { const n = name.value.trim(); if (!n) { err.textContent = "اكتب اسمك أول."; name.focus(); return null; } myName = n.slice(0, 16); store.set("oname", myName); return myName; };
    b.append(h("div", { style: "max-width:780px;margin-inline:auto;display:grid;gap:22px" },
      h("div", {}, h("h2", { class: "big-msg" }, "غرفة الجوالات"),
        h("p", { class: "muted", style: "margin-top:6px" }, "واحد يسوي غرفة، والباقين يدخلون برمزها من جوالاتهم. ما تحتاجون غير إنترنت.")),
      h("div", { class: "field" }, h("label", { for: "o-name" }, "اسمك"), name),
      h("div", { class: "online-grid" },
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "أنا المضيف"),
          h("p", { class: "muted", style: "font-size:.92rem" }, "تختار الألعاب وتلعب معهم. خل الصفحة مفتوحة لين تخلصون، لو قفلتها تنقفل الغرفة."),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => { if (getName()) createRoom(err); } }, "سوّ غرفة جديدة")),
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "معي رمز غرفة"),
          h("div", { class: "field" }, h("label", { for: "o-code" }, "رمز الغرفة"), codeIn),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => {
            const n = getName(); if (!n) return;
            const c = codeIn.value.trim().toUpperCase();
            if (!/^[A-Z]{4}$/.test(c)) { err.textContent = "الرمز 4 حروف إنجليزية، مثل ABCD."; codeIn.focus(); return; }
            joinRoom(c, err);
          } }, "ادخل الغرفة"))),
      err));
    if (!name.value) name.focus();
  }
  const say = (el, t) => { if (el) { el.textContent = t; el.style.color = "var(--muted)"; } };
  const fail = (el, t) => { if (el) { el.textContent = t; el.style.color = ""; } };

  /* ---------- network ---------- */
  // PeerJS loads only when phones mode is used, with a second CDN as fallback.
  let peerLoading = null;
  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    if (peerLoading) return peerLoading;
    const srcs = ["https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js", "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js"];
    const tryOne = (i) => new Promise((ok, no) => {
      if (i >= srcs.length) return no();
      const s = document.createElement("script"); s.src = srcs[i]; s.async = true;
      const t = setTimeout(() => { s.onload = s.onerror = null; tryOne(i + 1).then(ok, no); }, 8000);
      s.onload = () => { clearTimeout(t); window.Peer ? ok() : tryOne(i + 1).then(ok, no); };
      s.onerror = () => { clearTimeout(t); tryOne(i + 1).then(ok, no); };
      document.head.append(s);
    });
    peerLoading = tryOne(0).catch(() => { peerLoading = null; throw new Error("peer"); });
    return peerLoading;
  }
  /* Relay fallback: a tiny MQTT 3.1.1 client over WebSocket to free public brokers.
     Direct P2P (PeerJS) fails on some mobile networks; the relay works anywhere WebSocket does. */
  const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081/mqtt"];
  const TOPIC = (code, dir) => "jm7k2x/jamaa/v2/" + code + "/" + dir;
  function MiniMQTT(url) {
    const ev = {}, enc = new TextEncoder(), dec = new TextDecoder();
    let ws = null, buf = new Uint8Array(0), ping = null, alive = false, idN = 1, dead = false;
    const emit = (k, a, b) => { if (ev[k]) ev[k](a, b); };
    const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
    const vlen = (n) => { const o = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; o.push(d); } while (n > 0); return o; };
    const raw = (u8) => { if (ws && ws.readyState === 1) ws.send(u8); };
    const pkt = (hd, body) => raw(new Uint8Array([hd, ...vlen(body.length), ...body]));
    function handle(type, flags, body) {
      if (type === 2) {
        if (body[1] === 0) { alive = true; ping = setInterval(() => raw(new Uint8Array([0xC0, 0])), 25000); emit("open"); }
        else { try { ws.close(); } catch (e) { /* */ } }
      } else if (type === 3) {
        const tl = (body[0] << 8) | body[1];
        let p = 2 + tl; if ((flags >> 1) & 3) p += 2;
        emit("message", dec.decode(body.subarray(2, 2 + tl)), dec.decode(body.subarray(p)));
      }
    }
    function parse() {
      for (;;) {
        if (buf.length < 2) return;
        let m = 1, v = 0, i = 1, c;
        do { if (i >= buf.length) return; c = buf[i++]; v += (c & 127) * m; m *= 128; } while (c & 128);
        if (buf.length < i + v) return;
        const hd = buf[0], body = buf.slice(i, i + v); buf = buf.slice(i + v);
        handle(hd >> 4, hd & 15, body);
      }
    }
    const api = {
      on(k, f) { ev[k] = f; return api; },
      connect() {
        if (dead) return;
        try { ws = new WebSocket(url, "mqtt"); } catch (e) { return emit("down"); }
        ws.binaryType = "arraybuffer";
        ws.onopen = () => pkt(0x10, [...str("MQTT"), 4, 2, 0, 60, ...str("jm" + Math.random().toString(36).slice(2, 12))]);
        ws.onmessage = (e) => { const d = new Uint8Array(e.data), b = new Uint8Array(buf.length + d.length); b.set(buf); b.set(d, buf.length); buf = b; parse(); };
        ws.onclose = ws.onerror = () => { if (ping) clearInterval(ping); ping = null; alive = false; ws.onclose = ws.onerror = null; buf = new Uint8Array(0); emit("down"); };
      },
      sub(topic) { const id = idN++; pkt(0x82, [id >> 8, id & 255, ...str(topic), 0]); },
      pub(topic, text) {
        const t = enc.encode(topic), p = enc.encode(text), rl = 2 + t.length + p.length, L = vlen(rl);
        const out = new Uint8Array(1 + L.length + rl); out[0] = 0x30; out.set(L, 1);
        let o = 1 + L.length; out[o++] = t.length >> 8; out[o++] = t.length & 255; out.set(t, o); out.set(p, o + t.length);
        raw(out);
      },
      close() { dead = true; alive = false; if (ping) clearInterval(ping); try { if (ws) { ws.onclose = ws.onerror = null; ws.close(); } } catch (e) { /* */ } },
      get ok() { return alive; }
    };
    return api;
  }
  let relays = [], relayCode = "", beat = null;
  function startRelays(code, dir, onOpen, onMsg) {
    relayCode = code;
    relays = BROKERS.map((u) => {
      const m = MiniMQTT(u);
      m.on("open", () => { m.sub(TOPIC(code, dir)); onOpen(m); })
        .on("message", (t, txt) => { let o; try { o = JSON.parse(txt); } catch (e) { return; } if (o && typeof o === "object") onMsg(m, o); })
        .on("down", () => { if (relays.includes(m)) later2(4000, () => relays.includes(m) && m.connect()); });
      m.connect();
      return m;
    });
  }
  function stopRelays(keep) { relays.forEach((m) => { if (m !== keep) m.close(); }); relays = keep ? [keep] : []; }
  const pubAll = (dir, o) => { const txt = JSON.stringify(o); relays.forEach((m) => { if (m.ok) m.pub(TOPIC(relayCode, dir), txt); }); };
  // timers that survive clearTimers() (game timers) but die on teardown
  let netTimers = [];
  const later2 = (ms, fn) => netTimers.push(setTimeout(fn, ms));

  /* ---------- host ---------- */
  function createRoom(err, tries) {
    tries = tries || 0;
    const code = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[(Math.random() * 24) | 0]).join("");
    say(err, "نجهّز الغرفة...");
    let ready = false;
    const go = () => {
      if (ready) return; ready = true;
      isHost = true; R = newRoom(code); addPlayer(pid, myName);
      store.set("lastcode", code); history.replaceState(null, "", "#room-" + code);
      broadcast();
      beat = setInterval(hostBeat, 5000);
    };
    // relay path
    startRelays(code, "up", () => go(), (m, o) => {
      if (!R || typeof o.pid !== "string") return;
      const p = o.pid.slice(0, 16);
      let c = conns.get(p);
      if (c && c.kind === "p2p" && c.open) return;           // already connected directly
      if (!c || c.kind !== "relay" || !c.open) {
        if (o.t !== "join" && !R.players[p]) return;
        c = { kind: "relay", open: true, pid: p, seen: Date.now(), send() {}, close() { this.open = false; } };
        conns.set(p, c);
      }
      c.seen = Date.now();
      if (o.t === "ping") { if (R.players[p] && !R.players[p].on) { R.players[p].on = true; broadcast(); } return; }
      onMsg(c, o);
    });
    // direct path (optional)
    loadPeer().then(() => {
      if (!relays.length && !ready) return;                 // torn down meanwhile
      peer = new Peer(PREFIX + code, { debug: 0 });
      peer.on("open", go);
      peer.on("connection", (c) => {
        c.kind = "p2p";
        c.on("data", (m) => onMsg(c, m));
        c.on("close", () => { if (c.pid && R && R.players[c.pid] && conns.get(c.pid) === c) { R.players[c.pid].on = false; conns.delete(c.pid); broadcast(); } });
      });
      peer.on("error", () => { /* relay still works */ });
      peer.on("disconnected", () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
    }, () => { /* no PeerJS: relay only */ });
    later2(15000, () => { if (!ready) { fail(err, "ما انسوت الغرفة. تأكد من الإنترنت وجرّب مرة ثانية."); teardownNet(); } });
  }
  function hostBeat() {
    if (!R) return;
    let changed = false;
    conns.forEach((c, p) => {
      if (c.kind === "relay" && c.open && Date.now() - c.seen > 20000 && R.players[p] && R.players[p].on) { R.players[p].on = false; changed = true; }
    });
    if ([...conns.values()].some((c) => c.kind === "relay" && c.open)) pubAll("down", { t: "hb" });
    if (changed) broadcast();
  }
  const lastN = {};
  function onMsg(c, m) {
    if (!m || !R) return;
    if (m.t === "join" && typeof m.pid === "string") {
      const p = m.pid.slice(0, 16);
      const old = conns.get(p); if (old && old !== c) try { old.close(); } catch (e) { /* */ }
      c.pid = p; conns.set(p, c);
      addPlayer(p, String(m.name || "لاعب").slice(0, 16)); broadcast();
    } else if (m.t === "act" && c.pid && m.a && typeof m.a === "object") {
      if (typeof m.n === "number") { if (m.n <= (lastN[c.pid] || 0)) return; lastN[c.pid] = m.n; }
      act(c.pid, m.a);
    }
  }

  /* ---------- player ---------- */
  let via = null, lastSent = 0, lastHeard = 0;
  function joinRoom(code, err) {
    say(err, "ندخلك الغرفة...");
    via = null;
    const gotState = (src, s) => {
      lastHeard = Date.now();
      if (!via) {
        via = src;
        if (src === "p2p") stopRelays(); else { stopRelays(src); try { if (peer) peer.destroy(); } catch (e) { /* */ } peer = null; conn = null; }
        store.set("lastcode", code);
        if (location.hash !== "#room-" + code) history.replaceState(null, "", "#room-" + code);
        beat = setInterval(() => {
          if (via !== "p2p") via.pub(TOPIC(code, "up"), JSON.stringify({ t: "ping", pid }));
          if (via !== "p2p" && Date.now() - lastHeard > 25000) lost(code);
        }, 5000);
      }
      if (src !== via) return;
      V = s; recvAt = Date.now(); render();
    };
    const hello = JSON.stringify({ t: "join", pid, name: myName });
    // relay path: say hello on every broker until the host answers
    startRelays(code, "down", (m) => {
      const up = TOPIC(code, "up");
      m.pub(up, hello);
      const retry = () => { if (!via && relays.includes(m) && m.ok) { m.pub(up, hello); later2(3000, retry); } };
      later2(3000, retry);
    }, (m, o) => {
      if (o.t === "state" && o.s) gotState(m, o.s);
      else if (o.t === "hb" && via === m) lastHeard = Date.now();
    });
    // direct path
    loadPeer().then(() => {
      if (via) return;
      peer = new Peer({ debug: 0 });
      peer.on("open", () => {
        if (via) return;
        conn = peer.connect(PREFIX + code, { reliable: true });
        conn.on("open", () => conn.send({ t: "join", pid, name: myName }));
        conn.on("data", (m) => { if (m && m.t === "state") gotState("p2p", m.s); });
        conn.on("close", () => { if (via === "p2p") lost(code); });
      });
      peer.on("error", () => { /* relay may still work */ });
    }, () => { /* relay only */ });
    later2(15000, () => { if (!via) { fail(err, "ما قدرنا ندخلك. تأكد من الرمز، وإن المضيف للحين فاتح الصفحة."); teardownNet(); } });
  }
  function lost(code) { if (!V) return; teardown(); renderEntry("انقطع الاتصال. يمكن المضيف قفل الصفحة.", code); }
  const send = (a) => {
    if (isHost) return act(pid, a);
    const msg = { t: "act", a, pid, n: (lastSent = Math.max(Date.now(), lastSent + 1)) };
    if (via === "p2p") { if (conn && conn.open) conn.send(msg); }
    else if (via) via.pub(TOPIC(relayCode, "up"), JSON.stringify(msg));
  };
  function teardownNet() {
    netTimers.forEach(clearTimeout); netTimers = [];
    if (beat) clearInterval(beat); beat = null;
    stopRelays(); via = null;
    try { if (peer) peer.destroy(); } catch (e) { /* already closed */ }
    peer = null; conn = null;
  }

  /* ---------- host state ---------- */
  /* Sides: R.teams holds every competing side in one list, group teams first, then solo players.
     Games only see side indexes (0..teamCount-1), so a solo player is simply a one-person team.
     teams[i].score = wins (one per game won). Points inside a game live in R.gp and reset each game. */
  function newRoom(code) {
    return { code, owner: pid, phase: "lobby", players: {}, order: [], groups: 2, gw: [0, 0, 0, 0], soloWins: {}, tnames: ["", "", "", ""], teamCount: 2, teams: [], gp: [], winners: [], series: null, coins: {}, fx: {}, afx: [], shopMsg: null, bought: {}, deal: null, lastWin: null, ann: null,
      cats: J.selectedIds(), chal: { pick: store.get("chalpick", ["g:board", "m:reaction", "g:move"]), rnd: true }, bomb: Object.assign({ dur: "mid", rounds: 5, elim: false }, store.get("bombcfg", {})), game: null, res: null };
  }
  // أسماء الفرق يكتبها اللاعبين في اللوبي، وما تبدأ لعبة لين كل فريق فيه لاعبين يتسمّى
  const tnameOf = (S, i) => ((S.tnames || [])[i] || "").trim();
  const unnamedSides = () => R.teams.filter((s) => !s.solo && !s.name);
  const NEED_NAMES = "كل فريق لازم يكتب اسمه في اللوبي قبل ما تبدأون";
  function syncSides(compact) {
    const active = (i) => R.order.some((p) => R.players[p].on && !R.players[p].solo && R.players[p].g === i);
    const sides = [];
    for (let i = 0; i < R.groups; i++) if (!compact || active(i)) sides.push({ name: tnameOf(R, i), solo: false, key: i, score: R.gw[i] });
    R.order.filter((p) => R.players[p].solo && (!compact || R.players[p].on)).forEach((p) => sides.push({ name: R.players[p].name, solo: true, key: p, score: R.soloWins[p] || 0 }));
    R.teams = sides; R.teamCount = sides.length;
    Object.keys(R.players).forEach((p) => { const pl = R.players[p]; pl.team = sides.findIndex((s) => (pl.solo ? s.solo && s.key === p : !s.solo && s.key === pl.g)); });
  }
  function addPlayer(p, name) {
    if (R.players[p]) { R.players[p].name = name; R.players[p].on = true; if (R.phase === "lobby") syncSides(false); return; }
    const counts = Array.from({ length: R.groups }, (_, i) => Object.values(R.players).filter((x) => !x.solo && x.g === i).length);
    R.players[p] = { name, g: counts.indexOf(Math.min(...counts)), solo: false, team: -1, on: true };
    R.order.push(p);
    if (R.phase === "lobby") syncSides(false);
  }
  const teamOf = (p) => (R.players[p] ? R.players[p].team : -1);
  const inGame = (t) => t >= 0 && t < (R || V).teamCount;
  const pname = (p) => (R.players[p] ? R.players[p].name : "");
  /* سوق الغرفة: نفس كتالوج الشاشة (J.SHOP). 🪙 كوين غير النقاط: فايز اللعبة الوحيد ياخذ كوين.
     الكوين والأغراض تنحفظ لكل طرف (فريق أو لاعب لحاله) بمفتاح ثابت في R.coins و R.fx.
     أغراض «الجاية» تنتقل لـ R.afx[t] أول ما تبدأ لعبة. الأدوات داخل السؤال (50/50، تلميح، فرصة ثانية،
     قص الوقت) تشتغل على السؤال المشترك askMC/answerMC، والضباب واللخبطة تنرسم عند الطرف نفسه. */
  const COIN_TOP = 1;
  const SHOP = J.SHOP, ITEM = J.ITEM, NEXT = SHOP.filter((x) => x.kind === "next").map((x) => x.id);
  const iName = (it) => it.rname || it.name, iDesc = (it) => it.rdesc || it.desc;
  const sideKey = (S, t) => { const x = S.teams[t]; return x ? (x.solo ? "p" : "t") + x.key : ""; };
  const coinsOf = (S, t) => ((S.coins || {})[sideKey(S, t)] || 0);
  const fxRaw = (S, t) => ((S.fx || {})[sideKey(S, t)] || {});
  // أغراض الطرف: داخل اللعبة اللي شغالة (afx) + اللي تبقى (درع، مرآة، أدوات الأسئلة، تجسس)
  function fxList(S, t) {
    const p = fxRaw(S, t), a = S.phase === "play" ? (S.afx || [])[t] || {} : p, o = {};
    NEXT.forEach((k) => { if (a[k] != null && a[k] !== false) o[k] = a[k]; });
    ["shield", "mirror", "spy", "half", "hint", "retry"].forEach((k) => { if (p[k]) o[k] = p[k]; });
    return o;
  }
  // اللي يشوف أغراض الطرف: هو نفسه، أو اللي معه تجسس. الهجمات تنعلن للكل أصلاً
  const canSee = (S, t) => { const me = ((S.players || {})[pid] || {}).team; return me === t || !!fxRaw(S, me).spy; };
  const fxIcons = (S, t) => {
    const o = fxList(S, t), ks = Object.keys(o);
    if (!ks.length) return "";
    if (!canSee(S, t)) return "🔒" + ks.length;
    return ks.map((k) => ITEM[k].ic + (["half", "hint", "retry"].includes(k) && o[k] > 1 ? o[k] : "")).join("");
  };
  const priceOf = (S, it) => J.shopPrice(it, S.bought, S.deal);
  const addCoins = (t, n) => { const k = sideKey(R, t); if (k) { R.coins = R.coins || {}; R.coins[k] = Math.max(0, (R.coins[k] || 0) + n); } };
  const tfx = (t) => { R.fx = R.fx || {}; const k = sideKey(R, t); return (R.fx[k] = R.fx[k] || {}); };
  const ann = (msg) => { R.ann = { n: ((R.ann && R.ann.n) || 0) + 1, msg }; R.shopMsg = msg; };
  const winsOf = (t) => (R.series ? (R.series.wins[t] || 0) : R.teams[t].score);
  function moveWin(from, to) {
    if (winsOf(from) < 1) return false;
    if (R.series) { R.series.wins[from]--; R.series.wins[to] = (R.series.wins[to] || 0) + 1; return true; }
    [[from, -1], [to, 1]].forEach(([x, d]) => { const sd = R.teams[x]; sd.score += d; if (sd.solo) R.soloWins[sd.key] = (R.soloWins[sd.key] || 0) + d; else R.gw[sd.key] += d; });
    return true;
  }
  const addScore = (t, n) => {
    if (!R.teams[t]) return;
    const fx = n > 0 && R.afx && R.afx[t];
    if (fx && fx.dbl && !fx.frz) n *= 2;
    else if (fx && fx.frz && !fx.dbl) n = Math.round(n / 20) * 10;
    if (fx && fx.mute) { fx.mute = false; n = 0; ann("🙊 " + R.teams[t].name + " مسكّتين: هالنقاط ما تنحسب!"); }
    R.gp[t] = (R.gp[t] || 0) + n;
  };
  // هجمة: المرآة ترجعها، والدرع يصدها. ترجع الطرف اللي انصاب (أو null)
  function attack(from, to, it) {
    const f = tfx(to);
    if (f.mirror) { delete f.mirror; ann("🪞 مرآة " + R.teams[to].name + " رجّعت " + iName(it) + " على " + R.teams[from].name + "!"); return from; }
    if (f.shield) { delete f.shield; ann("🛡️ درع " + R.teams[to].name + " صد " + iName(it) + " " + R.teams[from].name + "!"); return null; }
    return to;
  }
  function leaderSide() {
    const n = R.teamCount, w = [...Array(n).keys()].map(winsOf), top = Math.max(...w), L = w.map((v, i) => i).filter((i) => w[i] === top);
    return L.length === 1 ? L[0] : null;
  }
  function shopBuy(t, id, j) {
    const it = ITEM[id], k = sideKey(R, t);
    if (!it || !k) return;
    const price = priceOf(R, it), f = tfx(t), me = R.teams[t].name;
    if (coinsOf(R, t) < price) return;
    if ((it.kind === "keep" || (it.kind === "next" && !it.target)) && f[id]) return;
    if (it.mine && f[id] != null) return;
    if (it.target && !(typeof j === "number" && R.teams[j] && j !== t && j < R.teamCount)) return;
    if (id === "steal" && winsOf(j) < 1) return;
    if (id === "tax") { const L = leaderSide(); if (L == null || L === t) return; }
    if (id === "pick") { const S = R.series; if (!S || R.phase !== "results" || typeof j !== "number" || j <= S.i + 1 || j >= S.items.length) return; }
    R.coins[k] -= price;
    R.bought = R.bought || {}; R.bought[id] = (R.bought[id] || 0) + 1;
    if (id === "luck") {
      const r = Math.random();
      if (r < 0.3) { addCoins(t, 2); ann("🎰 " + me + " طلع لهم 🪙2!"); }
      else if (r < 0.55) { f.dbl = true; ann("🎰 " + me + " طلع لهم ⚡ مضاعف!"); }
      else if (r < 0.75) { f.shield = true; ann("🎰 " + me + " طلع لهم 🛡️ درع!"); }
      else { f.frz = true; ann("🎰 " + me + " طلع لهم 🧊 تجميد على أنفسهم 😅"); }
    } else if (id === "tax") {
      const hit = attack(t, leaderSide(), it);
      if (hit != null) { let paid = 0; for (let x = 0; x < R.teamCount; x++) if (x !== hit && coinsOf(R, hit) > 0) { addCoins(hit, -1); addCoins(x, 1); paid++; } ann("💸 " + R.teams[hit].name + " دفعوا ضريبة: 🪙" + paid); }
    } else if (id === "pick") {
      const S = R.series, [nx] = S.items.splice(j, 1); S.items.splice(S.i + 1, 0, nx);
      ann("🎲 " + me + " اختاروا اللعبة الجاية: " + (nx.type === "mini" ? window.MINI.get(nx.id).name : gameName(nx.id)));
    } else if (it.atk && it.target) {
      const hit = attack(t, j, it);
      if (hit != null) {
        const other = hit === t ? j : t;
        if (id === "steal") { moveWin(hit, other); ann("🧲 " + R.teams[other].name + " سرقوا فوز من " + R.teams[hit].name + "!"); }
        else if (id === "swap") { tfx(other).swap = hit; ann("🔄 " + R.teams[other].name + " بيتبادلون نقاط اللعبة الجاية مع " + R.teams[hit].name); }
        else { tfx(hit)[id] = true; ann(it.ic + " " + R.teams[hit].name + ": " + it.name + " في اللعبة الجاية!"); }
      }
    } else if (it.target) { f[id] = j; ann(it.ic + " " + me + " تحدّوا " + R.teams[j].name + "!"); }
    else if (it.kind === "count") { f[id] = (f[id] || 0) + 1; R.shopMsg = it.ic + " " + me + " اشتروا شي 🤫"; }
    else { f[id] = true; R.shopMsg = it.ic === "👀" ? "👀 " + me + " صاروا يشوفون أغراض الكل" : "🤫 " + me + " اشتروا شي"; }
    broadcast();
  }
  // أدوات السؤال المشترك (askMC): 50/50 وتلميح، تنصرف من رصيد الطرف وتنحفظ على السؤال
  function useTool(p, k) {
    const g = R.game, c = g && g.cur, t = teamOf(p);
    if (!c || c.phase !== "ask" || !inGame(t) || c.ci == null) return;
    const f = tfx(t); if (!f[k]) return;
    c.tools = c.tools || {}; const mine = (c.tools[t] = c.tools[t] || {});
    if (k === "half" && !mine.half && c.opts.length > 2) mine.half = shuffle(c.opts.map((_, i) => i).filter((i) => i !== c.ci && !c.wrong.includes(i))).slice(0, 2);
    else if (k === "hint" && !mine.hint) mine.hint = String(c.a || "").trim().charAt(0);
    else return;
    f[k]--; if (!f[k]) delete f[k];
    broadcast();
  }
  function addWin(t) {
    const s = R.teams[t]; if (!s) return;
    s.score++;
    if (s.solo) R.soloWins[s.key] = (R.soloWins[s.key] || 0) + 1; else R.gw[s.key]++;
  }
  function publicState() {
    const s = JSON.parse(JSON.stringify(R));
    const now = Date.now();
    if (s.game) {
      if (R.game.endsAt) s.game.left = R.game.endsAt - now;
      if (R.game.cur && R.game.cur.endsAt) s.game.cur.left = R.game.cur.endsAt - now;
      if (R.game.duel && R.game.duel.endsAt) s.game.duel.left = R.game.duel.endsAt - now;
      if (R.game.sub && R.game.sub.endsAt) s.game.sub.left = R.game.sub.endsAt - now;
      if (GI && GI.strip) GI.strip(s.game);
    }
    return s;
  }
  function broadcast() {
    if (!R) return;
    const s = publicState();
    let relayed = false;
    conns.forEach((c) => {
      if (c.kind === "relay") { relayed = relayed || c.open; return; }
      if (c.open) try { c.send({ t: "state", s }); } catch (e) { /* dropped */ }
    });
    if (relayed) pubAll("down", { t: "state", s });
    V = s; recvAt = Date.now(); render();
  }
  /* A game ends: its winners (highest game points, or the game's own ranking rows, or named
     outright) each take one win. In a challenge the win also counts toward the challenge. */
  // نقاط الطرف في اللعبة: من R.gp، أو أعلى صف له في ترتيب اللعبة
  const sideGot = (rows, t) => (rows && rows.length && rows[0].t != null ? Math.max(0, ...rows.filter((r) => r.t === t).map((r) => r.s)) : (R.gp || [])[t] || 0);
  // 🔄 تبديل: قبل ما ينحسب الفايز، الطرفين يتبادلون نقاط اللعبة
  function shopSwap(rows) {
    const notes = [];
    (R.afx || []).forEach((f, i) => {
      if (f.swap == null || !R.teams[f.swap]) return;
      const j = f.swap;
      if (rows && rows.length && rows[0].t != null) rows.forEach((r) => { if (r.t === i) r.t = j; else if (r.t === j) r.t = i; });
      else { const gp = R.gp || []; [gp[i], gp[j]] = [gp[j] || 0, gp[i] || 0]; }
      notes.push("🔄 " + R.teams[i].name + " و" + R.teams[j].name + " تبادلوا نقاط اللعبة");
    });
    if (rows && rows.length && rows[0].t != null) rows.sort((a, b) => b.s - a.s);
    return notes;
  }
  // بعد الفايز: التحدي، الكوين (التاج والسلسلة)، التأمين، التجسس، وعرض جديد
  function shopEnd(rows, winners) {
    const fx = R.afx || [], notes = R.swapNotes || [];
    fx.forEach((f, i) => {
      const j = f.duel; if (j == null || !R.teams[j]) return;
      const a = sideGot(rows, i), b = sideGot(rows, j); if (a === b) return;
      const w = a > b ? i : j, l = w === i ? j : i;
      if (moveWin(l, w)) notes.push("🎯 " + R.teams[w].name + " كسبوا التحدي وأخذوا فوز من " + R.teams[l].name);
    });
    const win = winners.length === 1 ? winners[0] : null, wk = win != null ? sideKey(R, win) : null;
    if (win != null) {
      let c = COIN_TOP;
      if (fx[win] && fx[win].crown) { c = 3; addWin(win); if (R.series) R.series.wins[win]++; notes.push("👑 التاج: " + R.teams[win].name + " ياخذون فوزين و🪙3"); }
      if (R.lastWin && R.lastWin === wk) { c++; notes.push("🔥 " + R.teams[win].name + " فازوا مرتين ورا بعض: 🪙 زيادة"); }
      addCoins(win, c); notes.unshift("🪙 " + R.teams[win].name + " فازوا باللعبة: +" + c);
    }
    R.lastWin = wk;
    fx.forEach((f, i) => { if (f.ins && i !== win) { addCoins(i, 2); notes.push("🧾 تأمين " + R.teams[i].name + ": رجعت لهم 🪙2"); } if (f.spyOn) delete tfx(i).spy; });
    R.deal = SHOP[Math.floor(Math.random() * SHOP.length)].id;
    R.afx = []; R.swapNotes = null;
    R.shopNotes = notes;
    if (notes.length) ann(notes.join(" · "));
  }
  function finish(rows, winners) {
    clearTimers();
    R.swapNotes = shopSwap(rows);
    const gp = R.gp || [];
    if (!winners) {
      if (rows && rows.length && rows[0].t != null) { const top = rows[0].s; winners = [...new Set(rows.filter((r) => r.s === top).map((r) => r.t))]; }
      else { const max = Math.max(0, ...gp); winners = max > 0 ? gp.map((v, i) => (v === max ? i : -1)).filter((i) => i >= 0) : []; }
    }
    winners = winners.filter((t) => t >= 0 && R.teams[t]);
    winners.forEach(addWin);
    if (R.series) winners.forEach((t) => (R.series.wins[t] = (R.series.wins[t] || 0) + 1));
    shopEnd(rows, winners);
    R.winners = winners;
    R.phase = "results";
    R.res = rows || R.teams.map((t, i) => ({ name: t.name, s: gp[i] || 0, label: (gp[i] || 0) + " نقطة", c: tc(i), t: i })).sort((a, b) => b.s - a.s);
    broadcast();
  }

  /* التحدي: the owner picks how many quick challenges and how many category games;
     they are shuffled into one run, each game played in full, and every game's winner takes a point. */
  /* تحدي الحركة: لعبة الغرفة فقط. أمر حركي يطلع للكل، وأول لاعب يسويه بنفسه ياخذ لفريقه 100، والمضيف يحكم */
  const MOVE_DEF = { id: "move", name: "تحدي الحركة", c: "var(--coral)" };
  const MOVE_ROUNDS = 1, MOVE_PTS = 100;
  const MOVE_ART = () => `<svg viewBox="0 0 320 150" aria-hidden="true"><circle cx="176" cy="30" r="13" class="f-gold"/><path d="M170 46 L150 88 L176 100 L160 138 M150 88 L122 120 M166 58 L200 74 L222 60 M166 58 L136 66 L118 52" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" class="s-muted" style="stroke:var(--coral)"/><path d="M60 128 h50 M58 106 h34 M232 120 h40" stroke-width="6" stroke-linecap="round" class="s-muted"/></svg>`;
  /* ألعاب الغرفة الجديدة: تحتاج كل واحد بجواله */
  const FIB_DEF = { id: "fib", name: "فخ الإجابة", c: "var(--coral)", roomOnly: true, short: "اكتب كذبة مقنعة، وصوّت على الجواب الصح.", desc: "سؤال جوابه غريب. كل واحد يكتب كذبة مقنعة، وبعدين الكل يصوّت على الصح. تكسب لو عرفت الصح، أو لو انخدع أحد بكذبتك." };
  const RANK_DEF = { id: "rank", name: "الترتيب السري", c: "var(--teal)", roomOnly: true, short: "واحد يرتب حسب معيار سري، والباقين يخمنون.", desc: "واحد يرتب 5 أشياء حسب معيار سري مثل «الأغلى»، والباقين يخمنون المعيار من 4 خيارات." };
  const CASE_DEF = { id: "case", name: "قضية جَمعة", c: "var(--sky)", roomOnly: true, short: "قصة غامضة وأدلة. مين المذنب؟", desc: "4 مشتبهين وأدلة تنكشف على 3 مراحل. تتهم مرة وحدة، وكل ما بدّرت وصدقت زادت نقاطك." };
  const ABOUT_DEF = { id: "about", name: "عنّي", c: "var(--gold)", roomOnly: true, short: "3 جمل عنك، وحدة كذب. مين كاتبها؟", desc: "كل واحد يكتب 3 جمل عن نفسه، وحدة منها كذب. تطلع بدون اسم: خمّنوا صاحبها ووش الكذبة." };
  const ROOM_GAMES = [FIB_DEF, RANK_DEF, CASE_DEF, ABOUT_DEF];
  MOVE_DEF.roomOnly = true; MOVE_DEF.short = "أوامر حركية: أول واحد يسويها ياخذ النقطة.";
  MOVE_DEF.desc = "يطلع أمر مثل «أول واحد يوقف». سووه، والمضيف يحكم مين الأول.";
  const ROOM_ART = {
    move: MOVE_ART,
    fib: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><rect x="70" y="30" width="110" height="56" rx="14" class="f-raised"/><rect x="140" y="64" width="110" height="56" rx="14" class="f-gold"/><path d="M180 86 l-14 18 4 -18z" class="f-raised"/><text x="125" y="66" text-anchor="middle" font-size="26" class="f-muted svg-t">؟</text><text x="195" y="100" text-anchor="middle" font-size="22" class="svg-t" style="fill:var(--gold-ink)">صح</text></svg>`,
    rank: () => `<svg viewBox="0 0 320 150" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<rect x="${90 + i * 8}" y="${22 + i * 28}" width="${150 - i * 16}" height="20" rx="8" class="${i === 0 ? "f-gold" : "f-raised"}"/><text x="${80}" y="${37 + i * 28}" text-anchor="middle" font-size="15" class="f-muted svg-t">${i + 1}</text>`).join("")}<text x="262" y="66" font-size="40" text-anchor="middle" class="f-gold svg-t">؟</text></svg>`,
    about: () => `<svg viewBox="0 0 320 150" aria-hidden="true">${[0, 1, 2].map((i) => `<rect x="70" y="${24 + i * 36}" width="170" height="24" rx="10" class="${i === 1 ? "f-gold" : "f-raised"}"/><text x="56" y="${42 + i * 36}" text-anchor="middle" font-size="16" class="f-muted svg-t">${i + 1}</text>`).join("")}<text x="268" y="92" font-size="40" text-anchor="middle" class="svg-t">🤥</text></svg>`,
    case: () => `<svg viewBox="0 0 320 150" aria-hidden="true"><circle cx="150" cy="68" r="38" fill="none" stroke-width="10" class="s-muted" style="stroke:var(--gold)"/><path d="M178 96 L222 136" stroke-width="14" stroke-linecap="round" class="s-muted" style="stroke:var(--gold)"/><path d="M134 58 q16 -14 32 0" fill="none" stroke-width="5" stroke-linecap="round" class="s-muted"/><circle cx="150" cy="80" r="5" class="f-muted"/></svg>`
  };
  const OGAMES = [...J.GAMES, MOVE_DEF, ...ROOM_GAMES, window.BOSS.DEF];
  const gameName = (id) => (OGAMES.find((x) => x.id === id) || {}).name || "";
  const SERIES_GAMES = ["board", "ten", "hex", "bomb", "ladder", "survive", "pyramid", "map"];
  // every pickable round of the challenge: "g:<game>" (category games, room games) and "m:<quick challenge>"
  const chalKeys = () => [...SERIES_GAMES.map((id) => "g:" + id), "g:move", "g:fib", "g:rank", "g:case", "g:about", "g:draw", "g:where", "g:story", "g:odd", "g:split", ...window.MINI.LIST.map((x) => "m:" + x.id)];

  // الصفحة الرئيسية: بطاقات ألعاب الغرفة، تفتح الغرفة
  (function renderRoomGames() {
    const box = $("#roomGamesList"); if (!box) return;
    [...ROOM_GAMES, MOVE_DEF].forEach((g) => box.append(h("button", { class: "game-card", type: "button", style: `--c:${g.c}`, onclick: () => open() },
      h("div", { class: "art", html: ROOM_ART[g.id]() }),
      h("div", { class: "body" }, h("h3", {}, g.name), h("p", {}, g.desc), h("div", { class: "meta" }, h("span", { class: "tag new" }, g.id === "move" ? "حركة" : "جديدة"), h("span", { class: "tag" }, "كل واحد بجواله"))))));
    const b2 = $("#openOnline2"); if (b2) b2.onclick = () => open();
    const b3 = $("#openOnline3"); if (b3) b3.onclick = () => open();
  })();
  function startSeries() {
    syncSides(true);
    const players = R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
    if (R.teamCount < 2) { syncSides(false); return toast("البطولة تحتاج طرفين على الأقل: فريقين، أو فريق ولاعب لحاله"); }
    if (unnamedSides().length) { syncSides(false); return toast(NEED_NAMES); }
    const ok = (id) => (id !== "hex" || R.teamCount === 2) && (id !== "bomb" || players.length >= 2) && (id !== "odd" || players.length >= 3) && (id !== "split" || players.length >= 3) && (id !== "about" || players.length >= 3) && (id !== "draw" || players.length >= 2);
    const pick = (R.chal.pick || []).filter((k) => chalKeys().includes(k));
    const skipped = pick.filter((k) => k.startsWith("g:") && !ok(k.slice(2))).map((k) => OGAMES.find((x) => x.id === k.slice(2)).name);
    let items = pick.filter((k) => !k.startsWith("g:") || ok(k.slice(2))).map((k) => (k.startsWith("m:") ? { type: "mini", id: k.slice(2) } : { type: "game", id: k.slice(2) }));
    if (R.chal.rnd) items = shuffle(items);
    if (!items.length) { syncSides(false); return toast(skipped.length ? skipped.join(" و") + " ما تنفع بهالعدد، اختاروا غيرها" : "اختاروا جولة وحدة على الأقل"); }
    if (skipped.length) toast("انشالت " + skipped.join(" و") + ": ما تنفع بعدد الفرق الحالي");
    R.series = { items, i: 0, wins: {} };
    startItem();
  }
  function startItem() {
    const it = R.series.items[R.series.i];
    if (it.type === "mini") startGame("mini", { ch: it.id, single: true }); else startGame(it.id);
  }
  function act(p, a) {
    const pl = R.players[p]; if (!pl) return;
    const owner = p === R.owner;
    switch (a.k) {
      case "team": if (R.phase === "lobby") {
        if (a.team === "solo") pl.solo = true;
        else if (typeof a.team === "number" && a.team >= 0 && a.team < R.groups) { pl.solo = false; pl.g = a.team; }
        else return;
        syncSides(false); broadcast();
      } return;
      case "teams": if (owner && R.phase === "lobby") { R.groups = Math.max(1, Math.min(4, a.n | 0)); Object.values(R.players).forEach((x, i) => { if (x.g >= R.groups) x.g = i % R.groups; }); syncSides(false); broadcast(); } return;
      case "series": if (owner && R.phase === "lobby") startSeries(); return;
      case "tname": if (R.phase === "lobby" && typeof a.team === "number" && a.team >= 0 && a.team < R.groups && (owner || (!pl.solo && pl.g === a.team))) {
        R.tnames = R.tnames || ["", "", "", ""]; R.tnames[a.team] = String(a.name || "").trim().slice(0, 16); syncSides(false); broadcast();
      } return;
      case "buy": if ((R.phase === "lobby" || R.phase === "results") && inGame(pl.team)) shopBuy(pl.team, a.id, a.target); return;
      case "tool": if (R.phase === "play" && (a.id === "half" || a.id === "hint")) useTool(p, a.id); return;
      case "chal": if (owner && R.phase === "lobby" && a.v) {
        if (Array.isArray(a.v.pick)) { const keys = chalKeys(); R.chal.pick = [...new Set(a.v.pick.filter((k) => keys.includes(k)))]; store.set("chalpick", R.chal.pick); }
        if (typeof a.v.rnd === "boolean") R.chal.rnd = a.v.rnd;
        broadcast();
      } return;
      case "snext": if (owner && R.series && R.phase === "results") {
        R.series.i++;
        if (R.series.i >= R.series.items.length) { clearTimers(); R.phase = "final"; R.game = null; GI = null; broadcast(); } else startItem();
      } return;
      case "cat": if (owner && R.phase === "lobby") { const i = R.cats.indexOf(a.id); i >= 0 ? R.cats.splice(i, 1) : R.cats.push(a.id); broadcast(); } return;
      case "cats": if (owner && R.phase === "lobby" && Array.isArray(a.ids)) { R.cats = CATS.filter((c) => a.ids.includes(c.id)).map((c) => c.id); broadcast(); } return;
      case "bombcfg": if (owner) { Object.assign(R.bomb, a.v); store.set("bombcfg", R.bomb); broadcast(); } return;
      case "reset": if (owner && R.phase === "lobby") { R.gw = [0, 0, 0, 0]; R.soloWins = {}; R.coins = {}; R.fx = {}; R.shopMsg = null; R.bought = {}; R.deal = null; R.lastWin = null; syncSides(false); broadcast(); } return;
      case "lobby": if (owner) { clearTimers(); R.phase = "lobby"; R.game = null; GI = null; R.series = null; R.gp = []; syncSides(false); broadcast(); } return;
      case "end": if (owner && R.phase === "play") { if (GI && GI.results) GI.results(); else finish(); } return;
      case "start": if (owner && (R.phase === "lobby" || (R.phase === "results" && !R.series))) startGame(a.id); return;
      default: if (R.phase === "play" && GI) GI.act(p, a);
    }
  }
  function startGame(id, opts) {
    if (!R.cats.length) R.cats = J.selectedIds();
    if (!R.series) syncSides(true);            // empty teams sit out; sides stay fixed during a challenge
    const players = R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
    const back = (msg) => { if (!R.series) syncSides(false); toast(msg); };
    if (R.teamCount < 1 || !players.length) return back("ما فيه لاعبين في الغرفة");
    if (!R.series && id !== "boss" && unnamedSides().length) return back(NEED_NAMES);
    if (id === "bomb" && players.length < 2) return back("القنبلة تبي لاعبين على الأقل");
    if (id === "odd" && players.length < 3) return back("مين الدخيل يبي 3 لاعبين على الأقل");
    if (id === "draw" && players.length < 2) return back("ارسم وخمّن يبي لاعبين على الأقل");
    if (id === "about" && players.length < 3) return back("عنّي يبي 3 لاعبين على الأقل");
    if (id === "split" && players.length < 3) return back("تقاسم ولا تخون يبي 3 لاعبين على الأقل");
    if (id === "survive" && new Set(players.map((p) => R.players[p].team)).size < 2) return back("البقاء يبي لاعبين من طرفين على الأقل");
    clearTimers();
    R.phase = "play"; R.res = null; R.winners = [];
    R.gp = Array(R.teamCount).fill(0);
    R.fx = R.fx || {};
    R.afx = R.teams.map((_, t) => { const f = R.fx[sideKey(R, t)] || {}, a = {}; if (id !== "boss") NEXT.forEach((k) => { if (f[k] != null && f[k] !== false) { a[k] = f[k]; delete f[k]; } }); if (f.spy) a.spyOn = true; return a; });
    R.shopMsg = null; R.shopNotes = null;
    GI = null;
    R.gid = Date.now().toString(36); // مفتاح كل لعبة، عشان الإعادة ما تلقط إجابات اللي قبلها
    GI = MAKERS[id](opts || {});
    broadcast();
  }

  /* ---------- shared multiple-choice round ---------- */
  function askMC(g, q, secs, teams) {
    g.cur = Object.assign(g.cur || {}, { q: q.q, opts: q.opts, ci: q.ci, a: q.a, locked: [], picks: {}, wrong: [], phase: "ask", endsAt: Date.now() + secs * 1000, winner: null, teams: teams || null });
  }
  function answerMC(g, p, i, resolve) {
    const c = g.cur; if (!c || c.phase !== "ask") return;
    const t = teamOf(p), elig = c.teams || [...Array(R.teamCount).keys()];
    if (!elig.includes(t) || c.locked.includes(t) || typeof i !== "number") return;
    const af = (R.afx || [])[t] || {};
    if (af.cut && Date.now() > c.endsAt - 5000) return; // ⏱️ قص الوقت: وقتهم خلص قبل الباقين
    if (i !== c.ci && tfx(t).retry && !(c.retried || []).includes(t)) {
      // ⏩ فرصة ثانية: الغلطة الأولى ما تقفلهم
      const f = tfx(t); f.retry--; if (!f.retry) delete f.retry;
      c.retried = [...(c.retried || []), t]; c.wrong.push(i); broadcast(); return;
    }
    c.picks[p] = i;
    if (i === c.ci) { c.phase = "reveal"; c.winner = t; c.by = pname(p); clearTimers(); resolve(t); }
    else { c.locked.push(t); c.wrong.push(i); if (c.locked.length >= elig.length) { c.phase = "reveal"; c.winner = null; clearTimers(); resolve(null); } else broadcast(); }
  }
  function timeoutMC(g, resolve) { return () => { if (g.cur && g.cur.phase === "ask") { g.cur.phase = "reveal"; g.cur.winner = null; resolve(null); } }; }
  function stripMC(g) { if (g.cur && g.cur.phase === "ask") { delete g.cur.ci; delete g.cur.a; } }
  function findPath(owner, team, R5, C5) {
    const nb = (r, c) => (r % 2 === 0 ? [[r - 1, c - 1], [r - 1, c], [r, c - 1], [r, c + 1], [r + 1, c - 1], [r + 1, c]] : [[r - 1, c], [r - 1, c + 1], [r, c - 1], [r, c + 1], [r + 1, c], [r + 1, c + 1]]).filter(([y, x]) => y >= 0 && y < R5 && x >= 0 && x < C5);
    const starts = [], isEnd = team === 0 ? (r, c) => c === C5 - 1 : (r) => r === R5 - 1;
    for (let i = 0; i < R5; i++) { const [r, c] = team === 0 ? [i, 0] : [0, i]; if (owner[r * C5 + c] === team) starts.push([r, c]); }
    const prev = new Map(), q = [...starts]; starts.forEach(([r, c]) => prev.set(r * C5 + c, -1));
    while (q.length) {
      const [r, c] = q.shift();
      if (isEnd(r, c)) { const path = []; let k = r * C5 + c; while (k !== -1) { path.push(k); k = prev.get(k); } return path; }
      for (const [y, x] of nb(r, c)) { const k = y * C5 + x; if (owner[k] === team && !prev.has(k)) { prev.set(k, r * C5 + c); q.push([y, x]); } }
    }
    return null;
  }
  const matchIn = (list, txt) => { const v = norm(txt); if (!v) return null; return list.find((x) => String(x).split("|").some((al) => { const n = norm(al); return n === v || (v.length >= 3 && n.length >= 3 && (n.includes(v) || v.includes(n))); })) || null; };
  const disp = (x) => String(x || "").split("|")[0];
  const tenTopics = () => { const t = TEN.filter((x) => R.cats.includes(x.c)); return t.length >= 3 ? t : TEN; };

  /* ---------- game logic (host) ---------- */
  const MAKERS = {
    board() {
      const ids = shuffle(R.cats).slice(0, 6), PTS = { 1: 200, 2: 400, 3: 600 }, hq = {};
      const g = { id: "board", turn: 0, turnTeam: 0, cur: null, cols: ids.map((id, ci) => {
        const seen = new Set();
        return { name: J.catName(id), tiles: [1, 1, 2, 2, 3, 3].map((l, ti) => { const q = J.drawMC([id], l); if (q) hq[ci + "-" + ti] = q; return { pts: PTS[l], done: !q, by: null }; }) };
      }) };
      R.game = g;
      function resolve(team) {
        const c = g.cur, t = g.cols[c.c].tiles[c.t];
        t.done = true; t.by = team; if (team != null) addScore(team, c.pts);
        broadcast();
        later(3800, () => { g.cur = null; g.turn = g.turnTeam = (g.turn + 1) % R.teamCount; if (g.cols.every((col) => col.tiles.every((x) => x.done))) finish(); else broadcast(); });
      }
      return {
        strip: stripMC,
        act(p, a) {
          if (a.k === "pick") {
            if (g.cur || teamOf(p) !== g.turn) return;
            const t = g.cols[a.c] && g.cols[a.c].tiles[a.t]; if (!t || t.done) return;
            g.cur = { c: a.c, t: a.t, pts: t.pts, cat: g.cols[a.c].name };
            askMC(g, hq[a.c + "-" + a.t], 30); later(30000, timeoutMC(g, resolve)); broadcast();
          } else if (a.k === "answer") answerMC(g, p, a.i, resolve);
        }
      };
    },

    ten() {
      // موضوع واحد في اللعبة، ومع كل إعادة يبدأ الطرف اللي بعده
      const starter = (R.tenStart = (R.tenStart == null ? 0 : R.tenStart + 1)) % R.teamCount;
      const g = { id: "ten" }; R.game = g;
      const stealer = () => (g.team + 1) % R.teamCount;
      function round() { const t = J.freshPick("ten", tenTopics()); Object.assign(g, { topic: t.t, list: t.a, slots: [], strikes: 0, pot: 0, team: starter, turnTeam: starter, phase: "play", last: null, msg: null }); }
      round();
      return {
        strip(s) { if (s.phase !== "done") { s.max = s.list.length; delete s.list; } },
        act(p, a) {
          const t = teamOf(p);
          if (a.k === "next" && g.phase === "done") return finish();
          if (a.k !== "guess") return;
          const txt = String(a.text || "").trim().slice(0, 40); if (!txt) return;
          if (!((g.phase === "play" && t === g.team) || (g.phase === "steal" && t === stealer()))) return;
          const m = matchIn(g.list, txt);
          if (m && g.slots.some((s) => s.text === m)) { g.last = { text: m, ok: false, dup: true, by: pname(p) }; return broadcast(); }
          if (g.phase === "play") {
            if (m) {
              g.slots.push({ text: m, team: t }); g.pot += 100; g.last = { text: m, ok: true, by: pname(p) };
              if (g.slots.length >= 10) { addScore(t, g.pot + 500); g.msg = { t: `${R.teams[t].name} كمّلوا العشرة! +${g.pot + 500}`, c: t }; g.phase = "done"; }
            } else {
              g.strikes++; g.last = { text: txt, ok: false, by: pname(p) };
              if (g.strikes >= 3) { g.phase = "steal"; g.turnTeam = stealer(); g.msg = { t: `3 أغلاط! ${R.teams[stealer()].name} يسرقون بمحاولة وحدة (${g.pot + 100})`, c: stealer() }; }
            }
          } else {
            const s = stealer();
            if (m) { g.slots.push({ text: m, team: s }); addScore(s, g.pot + 100); g.msg = { t: `${R.teams[s].name} سرقوا الجولة! +${g.pot + 100}`, c: s }; g.last = { text: m, ok: true, by: pname(p) }; }
            else { addScore(g.team, g.pot); g.msg = { t: `السرقة فشلت. ${R.teams[g.team].name} ياخذون ${g.pot}`, c: g.team }; g.last = { text: txt, ok: false, by: pname(p) }; }
            g.phase = "done";
          }
          broadcast();
        }
      };
    },

    hex() {
      const N = 5, letters = shuffle(Object.keys(LETTERS)).slice(0, N * N), hq = letters.map((L) => J.letterMC(L, Math.floor(Math.random() * LETTERS[L].length)));
      const g = { id: "hex", letters, owner: Array(N * N).fill(null), picker: 0, turnTeam: 0, cur: null, win: null };
      R.game = g;
      function resolve(team) {
        const k = g.cur.k;
        if (team != null) {
          g.owner[k] = team; addScore(team, 100);
          const path = findPath(g.owner, team, N, N);
          if (path) { g.win = { team, path }; addScore(team, 500); broadcast(); later(3500, () => finish(null, [team])); return; }
          g.picker = team;
        } else g.picker = 1 - g.picker;
        g.turnTeam = g.picker; broadcast();
        later(3000, () => { g.cur = null; broadcast(); });
      }
      return {
        strip: stripMC,
        act(p, a) {
          if (a.k === "pick") {
            if (g.cur || g.win || teamOf(p) !== g.picker || g.owner[a.k2] !== null || a.k2 == null) return;
            g.cur = { k: a.k2, L: letters[a.k2] };
            askMC(g, hq[a.k2], 20, [0, 1]); later(20000, timeoutMC(g, resolve)); broadcast();
          } else if (a.k === "answer") answerMC(g, p, a.i, resolve);
        }
      };
    },

    bomb() {
      const cfg = Object.assign({}, R.bomb);
      const order = shuffle(R.order.filter((p) => R.players[p].on && inGame(R.players[p].team)));
      const g = { id: "bomb", order, names: Object.fromEntries(order.map((p) => [p, pname(p)])), booms: {}, out: {}, round: 1, elim: cfg.elim, holder: order[0], phase: "ready", heat: 0, q: null, last: null, victim: null, over: false };
      R.game = g;
      let hq = null;
      const alive = () => g.order.filter((p) => !g.out[p]);
      const nextAlive = (p) => { const i = g.order.indexOf(p); for (let k = 1; k <= g.order.length; k++) { const q = g.order[(i + k) % g.order.length]; if (!g.out[q]) return q; } return p; };
      const newQ = () => { hq = J.drawMC(R.cats, g.round < 3 ? 1 : 2, null, "bomb") || J.drawMC(R.cats, 1, null, "bomb"); g.q = { q: hq.q, opts: hq.opts, n: (g.q ? g.q.n : 0) + 1 }; };
      function explode() {
        const v = g.holder; g.booms[v] = (g.booms[v] || 0) + 1; if (g.elim) g.out[v] = true;
        g.phase = "boom"; g.victim = v; g.q = null; hq = null; g.heat = 0;
        g.over = !g.elim || alive().length <= 1;
        broadcast();
      }
      const rows = () => g.order.map((p) => ({ t: teamOf(p), name: g.names[p] + (R.teams[teamOf(p)] && !R.teams[teamOf(p)].solo ? " · " + R.teams[teamOf(p)].name : ""), s: (g.out[p] ? -100 : 0) - (g.booms[p] || 0), label: g.out[p] ? "طلع · " + (g.booms[p] || 0) + " انفجار" : (g.booms[p] || 0) + " انفجار", c: g.booms[p] ? "var(--coral)" : "var(--teal)" })).sort((a, b) => b.s - a.s);
      return {
        results: () => finish(rows()),
        act(p, a) {
          if (a.k === "light" && g.phase === "ready") {
            const [lo, hi] = J.BOMB_DUR[cfg.dur] || J.BOMB_DUR.mid, dur = (lo + Math.random() * (hi - lo)) * 1000;
            g.phase = "live"; g.last = null; newQ();
            later(dur, explode); later(dur * 0.45, () => { g.heat = 1; broadcast(); }); later(dur * 0.75, () => { g.heat = 2; broadcast(); });
            broadcast();
          } else if (a.k === "answer" && g.phase === "live" && p === g.holder && hq) {
            if (a.i === hq.ci) { g.last = { ok: true, by: g.names[p] }; g.holder = nextAlive(p); }
            else g.last = { ok: false, by: g.names[p] };
            newQ(); broadcast();
          } else if (a.k === "next" && g.phase === "boom") {
            if (g.over) {
              // جولة وحدة: اللي انفجرت عنده يخسر طرفه، والباقين يفوزون
              const lost = teamOf(g.victim), won = R.teams.map((_, t) => t).filter((t) => t !== lost && g.order.some((x) => teamOf(x) === t));
              return finish(rows(), g.elim ? null : won);
            }
            g.round++; g.phase = "ready"; g.holder = nextAlive(g.victim); g.victim = null; g.last = null; broadcast();
          }
        }
      };
    },


    ladder() {
      const g = { id: "ladder", team: 0, turnTeam: 0, step: 0, phase: "idle", cur: null, msg: null };
      R.game = g;
      const unbanked = () => (g.step > 0 ? STEPS[g.step - 1] : 0);
      function resolve(team) {
        if (team != null) {
          g.step++;
          if (g.step >= STEPS.length) { addScore(g.team, STEPS[STEPS.length - 1]); g.msg = { t: `${R.teams[g.team].name} وصلوا القمة! +${STEPS[STEPS.length - 1]}`, c: g.team }; g.phase = "done"; }
          else g.phase = "choice";
        } else { g.msg = { t: `طحتوا! راحت ${unbanked()} نقطة.`, c: "var(--coral)" }; g.step = 0; g.phase = "fell"; }
        broadcast();
      }
      return {
        strip: stripMC,
        act(p, a) {
          const t = teamOf(p);
          if (a.k === "draw" && t === g.team && (g.phase === "idle" || g.phase === "choice")) {
            const q = J.drawMC(R.cats, g.step < 2 ? 1 : g.step < 4 ? 2 : 3, null, "ladder"); g.cur = {};
            askMC(g, q, 25, [g.team]); g.phase = "ask"; later(25000, timeoutMC(g, resolve)); broadcast();
          } else if (a.k === "answer" && g.phase === "ask") answerMC(g, p, a.i, resolve);
          else if (a.k === "bank" && t === g.team && g.phase === "choice") { const v = unbanked(); addScore(g.team, v); g.msg = { t: `${R.teams[g.team].name} حفظوا ${v} نقطة.`, c: g.team }; g.phase = "done"; broadcast(); }
          else if (a.k === "next" && (g.phase === "fell" || g.phase === "done")) { if (g.team + 1 >= R.teamCount) return finish(); g.team = g.turnTeam = (g.team + 1) % R.teamCount; g.step = 0; g.phase = "idle"; g.cur = null; g.msg = null; broadcast(); }
        }
      };
    }
  };

  MAKERS.survive = function () {
    const parts = R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
    const g = { id: "survive", round: 0, stage: 0, names: {}, team: {}, alive: {}, phase: "ask", cur: null, msg: null, outNow: [], winner: null, turnTeam: null };
    parts.forEach((p) => { g.names[p] = pname(p); g.team[p] = teamOf(p); g.alive[p] = true; });
    R.game = g;
    let hq = null;
    const aliveList = () => parts.filter((p) => g.alive[p]);
    function ask() {
      g.stage = J.svStage(g.round);
      const secs = J.svSecs(g.round);
      hq = J.svQ(R.cats, g.stage);
      g.cur = { q: hq.q, opts: hq.opts, picks: {}, endsAt: Date.now() + secs * 1000 };
      g.phase = "ask"; g.outNow = []; g.msg = null;
      later(secs * 1000, resolve); broadcast();
    }
    function resolve() {
      if (g.phase !== "ask") return;
      clearTimers();
      const al = aliveList(), fails = al.filter((p) => g.cur.picks[p] !== hq.ci);
      g.cur.ci = hq.ci; g.cur.a = hq.a; g.cur.endsAt = null; g.phase = "reveal";
      if (fails.length && fails.length === al.length) g.msg = "كلكم غلطتوا، فتكملون كلكم";
      else { fails.forEach((p) => (g.alive[p] = false)); g.outNow = fails.map((p) => g.names[p]); }
      const teams = new Set(aliveList().map((p) => g.team[p]));
      if (teams.size <= 1) { const w = [...teams][0]; g.winner = w == null ? null : w; if (w != null) addScore(w, 1000); g.phase = "done"; broadcast(); later(4500, () => finish()); return; }
      broadcast(); g.round++; later(4000, ask);
    }
    setTimeout(ask, 0);
    return {
      strip(s) { if (s.phase === "ask" && s.cur) { s.cur.answered = Object.keys(s.cur.picks); delete s.cur.picks; } },
      act(p, a) {
        if (a.k === "answer" && g.phase === "ask" && g.alive[p] && g.cur.picks[p] == null && typeof a.i === "number") {
          g.cur.picks[p] = a.i;
          if (aliveList().every((q) => g.cur.picks[q] != null)) resolve(); else broadcast();
        }
      }
    };
  };

  MAKERS.pyramid = function () {
    const teams = [...Array(R.teamCount).keys()], hq = {};
    const g = { id: "pyramid", lv: teams.map(() => 0), qs: {}, last: {}, phase: "climb", endsAt: Date.now() + 240000, duel: null, msg: null, turnTeam: null };
    R.game = g;
    let duelAns = null;
    function newQ(t) { if (g.lv[t] >= 7) { delete g.qs[t]; hq[t] = null; return; } const q = J.pyQ(R.cats, g.lv[t]); hq[t] = q; g.qs[t] = { q: q.q, opts: q.opts, n: (g.qs[t] ? g.qs[t].n : 0) + 1 }; }
    teams.forEach(newQ);
    const done = (msg) => { clearTimers(); g.phase = "done"; g.endsAt = null; g.msg = msg; broadcast(); later(5000, () => finish()); };
    function endClimb() {
      if (g.phase !== "climb") return;
      clearTimers(); g.endsAt = null;
      const tops = teams.filter((t) => g.lv[t] >= 7);
      if (!tops.length) return done({ t: "محد وصل القمة، ولا أحد ياخذ نقاط", c: "var(--coral)" });
      if (tops.length === 1) { addScore(tops[0], 1000); return done({ t: `${R.teams[tops[0]].name} وصلوا القمة لحالهم! +1000`, c: tops[0] }); }
      const e = J.equationQ(); duelAns = e.a;
      g.phase = "duel"; g.duel = { eq: e.eq, teams: tops, endsAt: Date.now() + 15000, wrong: {} };
      later(15000, () => { if (g.phase === "duel") { g.duel.ans = duelAns; g.duel.endsAt = null; done({ t: "محد حل المعادلة، ولا أحد ياخذ نقاط", c: "var(--coral)" }); } });
      broadcast();
    }
    later(240000, endClimb);
    return {
      act(p, a) {
        const t = teamOf(p);
        if (a.k === "answer" && g.phase === "climb" && inGame(t) && hq[t] && g.qs[t] && a.n === g.qs[t].n) {
          const ok = a.i === hq[t].ci, before = g.lv[t];
          g.lv[t] = ok ? Math.min(7, g.lv[t] + 1) : Math.max(0, g.lv[t] - 1);
          g.last[t] = { ok, by: pname(p), a: hq[t].a, top: g.lv[t] >= 7, down: before > 0 };
          newQ(t);
          if (teams.every((x) => g.lv[x] >= 7)) return endClimb();
          broadcast();
        } else if (a.k === "duel" && g.phase === "duel" && g.duel.teams.includes(t)) {
          const v = parseInt(J.latin(a.text), 10);
          if (v === duelAns) { addScore(t, 1000); g.duel.ans = duelAns; g.duel.endsAt = null; done({ t: `${R.teams[t].name} حلوا المعادلة أول (${pname(p)})! +1000`, c: t }); }
          else { g.duel.wrong[t] = (g.duel.wrong[t] || 0) + 1; g.duel.lastWrong = { team: t, v: String(a.text).slice(0, 8) }; broadcast(); }
        }
      }
    };
  };

  /* ---------- views (everyone) ---------- */
  const me = () => (V && V.players[pid]) || { team: -1, name: myName };
  const myTeam = () => me().team;
  const isOwner = () => V && V.owner === pid;
  const tName = (i) => (V.teams[i] ? V.teams[i].name : "");
  const pill = (i, label) => h("span", { class: "turn-pill", style: `--c:${tc(i)}` }, h("i", { "aria-hidden": "true" }), (label || "") + tName(i));
  const fmtS = (s, mm) => (mm ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : String(s));
  const leftEl = (ms, mm) => h("b", { class: "num", "data-left": ms, "data-at": recvAt, "data-mm": mm ? "1" : null }, fmtS(Math.max(0, Math.ceil(ms / 1000)), mm));
  let svPick = { key: "", i: null };
  let prevKey = "";

  function render() {
    if (!V) return renderEntry();
    // keep a half-typed answer across updates
    const ae = document.activeElement, keep = ae && ae.id && body().contains(ae) ? { id: ae.id, v: ae.value } : null;
    const b = body(); b.innerHTML = "";
    const game = V.game, def = game && OGAMES.find((x) => x.id === game.id);
    $("#onlineTitle").textContent = V.phase === "lobby" ? "الغرفة " + V.code : V.phase === "final" ? "نتيجة البطولة" : def ? def.name : "النتيجة";
    $("#online").style.setProperty("--c", def ? def.c : "var(--gold)");
    const sc = $("#onlineScores"); sc.innerHTML = "";
    // during a game the chips show that game's points; otherwise the wins
    const playing = V.phase === "play";
    if (!(game && (game.id === "bomb" || game.id === "boss") && playing)) V.teams.slice(0, V.teamCount).forEach((t, i) => sc.append(h("span", { class: "chip-score" + (game && game.turnTeam === i && playing ? " is-turn" : ""), style: `--c:${tc(i)}`, title: playing ? "نقاط اللعبة" : "مرات الفوز" },
      h("span", { class: "dot", "aria-hidden": "true" }, t.solo ? "ف" : t.name.replace(/^ال/, "").charAt(0)), t.name, h("b", { class: "num" }, playing ? ((V.gp || [])[i] || 0) : t.score + " فوز"), h("span", { class: "coin num", title: "جَمعة كوين" }, "🪙" + coinsOf(V, i)), fxIcons(V, i) ? h("span", { class: "fx-ic" }, fxIcons(V, i)) : null)));
    if (V.series && V.phase !== "lobby") sc.prepend(h("span", { class: "chip-score", style: "--c:var(--gold)" }, "الجولة ", h("b", { class: "num" }, Math.min(V.series.i + 1, V.series.items.length) + "/" + V.series.items.length)));
    if (V.ann && V.ann.n !== annSeen) { const first = annSeen === null; annSeen = V.ann.n; if (!first) J.announce(V.ann.msg); }
    if (V.phase === "lobby") viewLobby(b);
    else if (V.phase === "results") viewResults(b);
    else if (V.phase === "final") viewFinal(b);
    else if (game) VIEWS[game.id](b, game);
    if (keep) { const el = document.getElementById(keep.id); if (el && !el.disabled) { el.value = keep.v; el.focus({ preventScroll: true }); } }
    sounds();
    manageTick();
  }
  let annSeen = null;
  function sounds() {
    const g = V.game, c = g && g.cur;
    const key = [V.phase, g && g.id, c && c.phase, c && c.winner, g && g.phase, g && g.last && JSON.stringify(g.last), g && g.q && g.q.n].join("|");
    if (key === prevKey) return;
    const old = prevKey; prevKey = key;
    if (!old) return;
    if (V.phase === "results" && !old.startsWith("results")) { sfx.win(); J.confetti(); return; }
    if (c && c.phase === "reveal" && !old.includes("|reveal|")) { c.winner === myTeam() ? sfx.good() : sfx.bad(); return; }
    if (g && g.id === "bomb" && g.phase === "boom") { sfx.boom(); return; }
    if (g && g.last && !old.includes(JSON.stringify(g.last))) g.last.ok ? sfx.good() : sfx.bad();
  }
  let tickT = null;
  function stopTick() { clearTimeout(tickT); tickT = null; }
  function manageTick() {
    const g = V && V.game;
    const live = V && V.phase === "play" && g && g.id === "bomb" && g.phase === "live";
    if (!live) return stopTick();
    if (tickT) return;
    const loop = () => { const gg = V && V.game; if (!(V && V.phase === "play" && gg && gg.id === "bomb" && gg.phase === "live")) return stopTick(); sfx.tick(); tickT = setTimeout(loop, [700, 420, 200][gg.heat || 0]); };
    loop();
  }
  setInterval(() => {
    document.querySelectorAll("#onlineBody [data-left]").forEach((el) => {
      const s = fmtS(Math.max(0, Math.ceil((+el.dataset.left - (Date.now() - +el.dataset.at)) / 1000)), el.dataset.mm);
      if (el.textContent !== s) el.textContent = s;
    });
  }, 250);

  let tilesShown = "";
  // رسمة الكثبان نفس الواجهة الأولى، تنحط تحت لوحة التحدي
  const DUNES = '<svg viewBox="0 0 1200 110" preserveAspectRatio="xMidYMax meet" aria-hidden="true" fill="none" stroke-linecap="round"><path d="M0 90 C150 90 200 40 330 50 C460 60 480 100 600 100 C720 100 740 60 870 50 C1000 40 1050 90 1200 90" stroke="#1f5f45" stroke-width="3"/><g fill="#1f5f45"><path d="M330 50 q-10 -30 20 -38 q6 30 -20 38z"/><path d="M870 50 q10 -30 -20 -38 q-6 30 20 38z"/><path d="M600 100 q-24 -18 -6 -42 q20 20 6 42z"/></g><g fill="#a07a2c"><circle cx="200" cy="62" r="6"/><circle cx="1000" cy="62" r="6"/><circle cx="600" cy="50" r="8"/></g></svg>';
  function viewLobby(b) {
    const link = location.origin + location.pathname + "#room-" + V.code;
    const copyBtn = h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => {
      const done = () => toast("انتسخ الرابط ✓");
      try { navigator.clipboard.writeText(link).then(done, () => toast(link)); } catch (e) { toast(link); }
    } }, "انسخ رابط الغرفة");
    b.append(h("div", { class: "panel", style: "align-items:center;text-align:center;margin-bottom:20px" },
      h("span", { class: "muted", style: "font-weight:600" }, "رمز الغرفة"),
      h("span", { class: "room-code" + (tilesShown === V.code ? "" : " anim"), "aria-label": V.code }, (tilesShown = V.code, null),[...V.code].map((ch, i) => h("i", { style: `--i:${i}` }, ch))),
      h("p", { class: "muted", style: "font-size:.92rem" }, "خل الباقين يفتحون الموقع ويضغطون «كل واحد بجواله» ويكتبون الرمز، أو أرسل لهم الرابط."),
      copyBtn));

    // teams and solo players side by side; everyone is in one or the other
    const meP = V.players[pid] || {}, nameOf = (p) => V.players[p].name + (p === pid ? " (أنت)" : "") + (p === V.owner ? " ★" : "");
    const teams = h("div", { class: "lobby-teams" });
    for (let i = 0; i < (V.groups || 0); i++) {
      const members = V.order.filter((p) => !V.players[p].solo && V.players[p].g === i);
      const side = V.teams.findIndex((t) => !t.solo && t.key === i), mine = !meP.solo && meP.g === i;
      const tn = tnameOf(V, i), canName = mine || isOwner();
      const tInp = canName ? h("input", { class: "input", id: "o-tname-" + i, value: tn, maxlength: "16", placeholder: "اكتبوا اسم فريقكم", autocomplete: "off", "aria-label": "اسم الفريق " + (i + 1) }) : null;
      const tForm = canName ? h("form", { class: "tname", onsubmit: (e) => { e.preventDefault(); send({ k: "tname", team: i, name: tInp.value }); tInp.blur(); } },
        tInp, h("button", { class: "btn btn-soft btn-sm", type: "submit" }, "حفظ")) : null;
      if (tInp) tInp.addEventListener("change", () => send({ k: "tname", team: i, name: tInp.value }));
      teams.append(h("div", { class: "lteam" + (mine ? " mine" : "") + (tn ? "" : " empty"), style: `--c:${tc(side < 0 ? i : side)}` },
        h("h4", {}, tn || h("span", { class: "unnamed" }, "فريق بدون اسم"), h("small", { class: "muted", style: "font-family:var(--body);font-size:.8rem;margin-inline-start:6px" }, (V.gw[i] || 0) + " فوز")),
        tForm,
        h("ul", {}, members.map((p) => h("li", { class: V.players[p].on ? "" : "off" }, nameOf(p)))),
        !mine ? h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "team", team: i }) }, "انضم للفريق") : h("span", { class: "muted", style: "font-size:.85rem" }, "فريقك")));
    }
    const solos = V.order.filter((p) => V.players[p].solo);
    teams.append(h("div", { class: "lteam solo" + (meP.solo ? " mine" : ""), style: "--c:var(--gold)" },
      h("h4", {}, "لحالهم"),
      h("ul", {}, solos.length ? solos.map((p) => { const s = V.teams.findIndex((t) => t.solo && t.key === p); return h("li", { class: V.players[p].on ? "" : "off", style: `color:${tc(s)}` }, nameOf(p) + " · " + ((V.soloWins || {})[p] || 0) + " فوز"); }) : h("li", { class: "muted", style: "font-weight:500" }, "اللي هنا يلعب لحاله وياخذ نقاطه لنفسه")),
      !meP.solo ? h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "team", team: "solo" }) }, "العب لحالك") : h("span", { class: "muted", style: "font-size:.85rem" }, "تلعب لحالك")));
    b.append(h("div", { class: "band-head", style: "margin-bottom:12px" }, h("div", {}, h("h2", { style: "font-size:1.8rem" }, "الفرق"), h("p", {}, "انضم لفريق أو العب لحالك. اللي يفوز بأي لعبة ياخذ نقطة."))),
      teams, h("div", { style: "height:28px" }), shopPanel());

    const own = isOwner();
    const picker = () => J.catPicker({ sel: V.cats, cats: CATS, readonly: !own, onChange: (s) => send({ k: "cats", ids: [...s] }) });
    // التحدي: الكل يشوفه، وصاحب الغرفة بس يختار الألعاب والأقسام ويبدأ
    const C = V.chal || { pick: [], rnd: true }, pick = C.pick || [];
    const setPick = (next) => send({ k: "chal", v: { pick: next } });
    const toggle = (k) => setPick(pick.includes(k) ? pick.filter((x) => x !== k) : [...pick, k]);
    const keyName = (k) => (k.startsWith("m:") ? window.MINI.get(k.slice(2)).name : gameName(k.slice(2)));
    const chip = (k, extra) => h("button", { class: "cat-chip", type: "button", "aria-pressed": pick.includes(k) ? "true" : "false", disabled: !own || null, onclick: () => toggle(k) },
      pick.includes(k) && !C.rnd ? h("b", { class: "num cd-ord" }, pick.indexOf(k) + 1) : null, keyName(k), extra ? h("small", { class: "muted" }, extra) : null);
    const group = (label, keys, hint) => h("div", { class: "field" }, h("label", {}, label), hint ? h("span", { class: "cd-hint" }, hint) : null, h("div", { class: "chips" }, keys.map((k) => chip(k[0], k[1]))));
    const catKeys = ["board", "ten", "hex", "bomb", "ladder", "survive", "pyramid", "map"].map((id) => ["g:" + id, id === "hex" ? "فريقين بس" : ""]);
    const miniKeys = window.MINI.LIST.map((m) => ["m:" + m.id]);
    const NOCAT = ["g:move", "g:fib", "g:rank", "g:case", "g:about", "g:draw", "g:where", "g:draw", "g:story", "g:odd", "g:split"];
    const usesCats = pick.some((k) => k.startsWith("g:") && !NOCAT.includes(k));
    const noCats = usesCats && !(V.cats || []).length;
    const dice = () => {
      const g = shuffle(catKeys.map((k) => k[0])).slice(0, 3), m = shuffle(miniKeys.map((k) => k[0])).slice(0, 2);
      setPick(shuffle([...g, ...m, "g:move"]));
    };
    const tools = own ? h("div", { class: "q-row cd-tools" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: dice }, "🎲 اختار لي"),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: !pick.length || null, onclick: () => setPick([]) }, "امسح الكل"),
      h("div", { class: "chips cd-order", role: "group", "aria-label": "ترتيب الجولات" },
        [[true, "رتّبها عشوائي"], [false, "بنفس ترتيب اختياري"]].map(([v, t]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": C.rnd === v ? "true" : "false", onclick: () => send({ k: "chal", v: { rnd: v } }) }, t))))
      : h("p", { class: "pk-ro muted", style: "margin:0" }, "★ " + V.players[V.owner].name + " (المضيف) يختار الألعاب والأقسام.");
    const order = pick.length ? h("p", { class: "cd-hint", style: "margin:0" }, (C.rnd ? "ألعاب البطولة (بترتيب عشوائي): " : "ترتيب اللعب: ") + pick.map((k, i) => (C.rnd ? "" : i + 1 + ". ") + keyName(k)).join(C.rnd ? "، " : " ← ")) : null;
    // التحدي بتصميم ليل الصحراء: نجوم فوق، الأقسام كلها في الوسط، والكثبان تحت
    b.append(window.BOSS.banner({ onGo: own ? () => send({ k: "start", id: "boss" }) : null }));
    b.append(h("div", { class: "chal-desert" },
      h("div", { class: "cd-sadu", "aria-hidden": "true" }),
      h("div", { class: "cd-body" },
        h("span", { class: "cd-eyebrow" }, "✦ كذا لعبة ورا بعض"),
        h("h3", { class: "cd-title" }, "البطولة"),
        h("p", { class: "cd-lead" }, (own ? "اختار الألعاب اللي بتلعبونها ورا بعض. " : V.players[V.owner].name + " يختار ألعاب البطولة. ") + "كل لعبة جولة، والفايز فيها ياخذ نقطة، واللي يجمع أكثر نقاط يفوز بالبطولة."),
        tools,
        h("div", { class: "cd-counts" },
          group("ألعاب أسئلة", catKeys, "تحتاج تختارون أقسام الأسئلة تحت"),
          group("تحديات سريعة", miniKeys, "بدون أسئلة. أحسن نتيجة في كل فريق هي اللي تنحسب"),
          group("ألعاب جماعية", [["g:fib", "كذب واكشف"], ["g:rank", "خمّن المعيار"], ["g:case", "لغز"], ["g:story", "قصة و3 أسئلة"], ["g:odd", "اكشف الدخيل"], ["g:split", "ثقة وخيانة"], ["g:move", "أمر حركي"]], "كل واحد يلعب من جواله، وما تحتاج أقسام")),
        order,
        h("div", { class: "cd-cats" + (usesCats ? "" : " off") },
          h("h4", { class: "cd-sub" }, "أقسام الأسئلة"),
          h("p", { class: "cd-hint" }, !own ? "الأسئلة بتجي من هالأقسام." : usesCats ? "اختار مواضيع الأسئلة. تنطبق على البطولة وعلى الألعاب اللي تحت." : "تظهر لما تختار لعبة فيها أسئلة."),
          picker()),
        own ? h("button", { class: "btn btn-gold cd-go", type: "button", disabled: (!pick.length || noCats) || null, onclick: () => send({ k: "series" }) }, !pick.length ? "اختار لعبة وحدة على الأقل" : noCats ? "اختار قسم أسئلة واحد على الأقل" : "ابدأ البطولة (" + roundsTxt(pick.length) + ")")
          : h("div", { class: "notice" }, "استنوا " + V.players[V.owner].name + " يبدأ البطولة أو يختار لعبة.")),
      h("div", { class: "cd-dunes", html: DUNES })));
    // الكل يشوف الإعدادات والألعاب، وصاحب الغرفة بس يقدر يغيّر
    const seg = (label, val, opts, fn) => h("div", { class: "field" }, h("label", {}, label), h("div", { class: "chips" }, opts.map(([v, t]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": v === val ? "true" : "false", disabled: !own || null, onclick: () => fn(v) }, t))));
    b.append(h("div", { class: "online-grid", style: "margin-bottom:24px" },
      h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "إعدادات الغرفة"),
        seg("عدد الفرق", V.groups, [[1, "1"], [2, "2"], [3, "3"], [4, "4"]], (n) => send({ k: "teams", n })),
        own ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "reset" }) }, "صفّر النتائج") : null),
      h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "القنبلة"),
        seg("المدة", V.bomb.dur, [["short", "قصيرة"], ["mid", "متوسطة"], ["long", "طويلة"]], (v) => send({ k: "bombcfg", v: { dur: v } })),
        seg("اللي تنفجر عنده", V.bomb.elim, [[false, "يخسر وتخلص"], [true, "يطلع والباقين يكملون"]], (v) => send({ k: "bombcfg", v: { elim: v } })))));
    const games = h("div", { class: "games" });
    const SUITS = [["♠", "#1f3a2c"], ["♥", "#a07a2c"], ["♦", "#a07a2c"], ["♣", "#1f3a2c"]];
    OGAMES.filter((g) => g.id !== "boss").forEach((g, i) => games.append(h("button", { class: "game-card" + (own ? "" : " ro"), type: "button", "data-s": SUITS[i % 4][0], style: `--c:${g.c};--suit:${SUITS[i % 4][1]}`, disabled: !own || null, onclick: () => send({ k: "start", id: g.id }) },
      h("div", { class: "art", html: ROOM_ART[g.id] ? ROOM_ART[g.id]() : J.ART[g.id]() }), h("div", { class: "body" }, h("h3", {}, g.name), h("p", {}, g.short || (own ? "اضغط وتبدأ عند الكل" : "")),
        g.roomOnly ? h("div", { class: "meta" }, h("span", { class: "tag new" }, "جديدة")) : null))));
    b.append(h("h2", { style: "font-size:1.8rem;margin-bottom:6px" }, own ? "أو العبوا لعبة وحدة بس" : "الألعاب"),
      h("p", { class: "muted", style: "margin-bottom:14px" }, own ? "اضغط أي لعبة وتبدأ عند الكل على طول." : "المضيف يختار اللعبة، وتبدأ عندك تلقائي."), games);
  }

  // السوق: كل لاعب يشتري لطرفه بكوينز طرفه. الهدف ينختار من أزرار تحت الغرض.
  let shopAim = null;
  function shopPanel() {
    const me = (V.players[pid] || {}).team, mine = me >= 0 && me < V.teamCount, my = mine ? fxRaw(V, me) : {};
    const S = V.series, wins = (x) => (S ? ((S.wins || {})[x] || 0) : V.teams[x].score);
    const sides = V.teams.slice(0, V.teamCount).map((_, j) => j);
    const lead = (() => { const w = sides.map(wins), top = Math.max(...w), L = sides.filter((x) => w[x] === top); return L.length === 1 ? L[0] : null; })();
    const pickable = S && V.phase === "results" ? S.items.map((x, k) => k).filter((k) => k > S.i + 1) : [];
    const avail = (it) => {
      if (it.id === "pick") return pickable.length > 0;
      if (it.id === "tax") return lead != null && lead !== me;
      if (it.target) return targets(it.id).length > 0;
      return true;
    };
    const targets = (id) => sides.filter((j) => j !== me && (id !== "steal" || wins(j) > 0));
    const items = SHOP.map((it) => {
      const price = priceOf(V, it), owned = (it.kind === "keep" || (it.kind === "next" && !it.target)) ? !!my[it.id] : it.mine ? my[it.id] != null : false;
      const ok = mine && coinsOf(V, me) >= price && !owned && avail(it);
      return h("button", { class: "shop-item" + (shopAim === it.id ? " on" : "") + (V.deal === it.id ? " deal" : ""), type: "button", disabled: !ok || null, title: iDesc(it), style: mine ? `--c:${tc(me)}` : "",
        onclick: () => { if (it.target || it.id === "pick") { shopAim = shopAim === it.id ? null : it.id; render(); } else send({ k: "buy", id: it.id }); } },
        h("span", { class: "si-ic", "aria-hidden": "true" }, it.ic), h("b", {}, iName(it)), h("span", { class: "num si-cost" }, "🪙" + price), owned ? h("small", { class: "muted" }, "عندكم") : null);
    });
    const aimIt = shopAim && ITEM[shopAim];
    const itemName = (x) => (x.type === "mini" ? window.MINI.get(x.id).name : gameName(x.id));
    const aimRow = !aimIt || !mine ? null : aimIt.id === "pick"
      ? h("div", { class: "shop-aim" }, h("span", { class: "muted" }, "🎲 وش اللعبة الجاية؟"), pickable.map((k) => h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => { shopAim = null; send({ k: "buy", id: "pick", target: k }); } }, itemName(S.items[k]))))
      : h("div", { class: "shop-aim" }, h("span", { class: "muted" }, aimIt.ic + " " + iName(aimIt) + " على مين؟"),
        targets(aimIt.id).map((j) => h("button", { class: "btn btn-soft btn-sm", type: "button", style: `color:${tc(j)}`, onclick: () => { shopAim = null; send({ k: "buy", id: aimIt.id, target: j }); } }, V.teams[j].name)));
    const deal = V.deal && ITEM[V.deal];
    return h("div", { class: "panel shop", style: "margin-bottom:24px" },
      h("div", { class: "shop-head" }, h("h3", { style: "font-size:1.4rem;margin:0" }, "🛒 السوق"), mine ? h("span", { class: "num shop-bal" }, V.teams[me].name + ": 🪙" + coinsOf(V, me)) : null),
      h("p", { class: "muted", style: "margin:0" }, "فايز كل لعبة ياخذ 🪙. اصرفوها بين الألعاب، وانتصاراتكم ما تنقص. الأسعار تغلى كل ما انشرى الغرض."),
      deal ? h("p", { class: "notice", style: "margin:0" }, "🎁 عرض اليوم: " + deal.ic + " " + iName(deal) + " بـ🪙" + priceOf(V, deal)) : null,
      h("div", { class: "shop-items" }, items),
      aimRow, aimIt && mine ? h("p", { class: "muted", style: "margin:0;font-size:.9rem" }, iDesc(aimIt)) : null,
      V.shopMsg ? h("div", { class: "notice", style: "margin:0" }, V.shopMsg) : null,
      h("details", { class: "shop-help" }, h("summary", {}, "وش يسوي كل غرض؟"), h("ul", {}, SHOP.map((x) => h("li", {}, x.ic + " ", h("b", {}, iName(x)), ": " + iDesc(x) + (x.room ? "" : ""))))));
  }

  // the overall board: wins (or challenge wins) per side, most first
  function winsBoard(useSeries) {
    const list = V.teams.slice(0, V.teamCount).map((t, i) => ({ name: t.name, solo: t.solo, w: useSeries ? ((V.series.wins || {})[i] || 0) : t.score, c: tc(i) })).sort((a, b) => b.w - a.w);
    return h("div", { class: "standings" }, list.map((r, i) => h("div", { class: "standing", style: `--c:${r.c}` }, h("span", { class: "rank num" }, i + 1), r.name + (r.solo ? " (فرد)" : ""), h("span", { class: "s" }, r.w + " فوز"))));
  }
  function viewResults(b) {
    const rows = V.res || [], win = (V.winners || []).map((t) => tName(t)).filter(Boolean), S = V.series;
    const head = !win.length ? "ما فاز أحد هالمرة" : win.length > 1 ? "تعادل! " + win.join(" و") : "الفايز: " + win[0];
    const panel = h("div", { class: "panel results", style: "max-width:640px;margin-inline:auto" },
      S ? h("p", { class: "muted", style: "margin:0;font-weight:700" }, "الجولة " + (S.i + 1) + " من " + S.items.length) : null,
      h("h2", {}, head),
      (V.shopNotes || []).length ? h("div", { class: "notice", style: "margin:0;display:grid;gap:4px;text-align:start" }, V.shopNotes.map((n) => h("span", {}, n))) : null,
      h("p", { class: "muted", style: "margin:0" }, win.length ? (win.length > 1 ? "كل فايز ياخذ نقطة وحدة." : "ياخذ نقطة وحدة.") : "ما أحد أخذ نقطة."),
      h("div", { class: "standings" }, rows.map((r, i) => h("div", { class: "standing", style: `--c:${r.c}` }, h("span", { class: "rank num" }, i + 1), r.name, h("span", { class: "s" }, r.label)))),
      h("h3", { style: "font-size:1.2rem;margin-top:8px" }, S ? "ترتيب البطولة" : "مرات الفوز"),
      winsBoard(!!S));
    if (isOwner()) {
      if (S) {
        const last = S.i + 1 >= S.items.length, nx = !last && S.items[S.i + 1];
        const nxName = nx ? (nx.type === "mini" ? window.MINI.get(nx.id).name : gameName(nx.id)) : "";
        panel.append(h("div", { class: "q-row", style: "justify-content:center" },
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "snext" }) }, last ? "شوف بطل البطولة 🏆" : "الجولة الجاية: " + nxName),
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "lobby" }) }, "أوقف البطولة")));
      } else panel.append(h("div", { class: "q-row", style: "justify-content:center" },
        V.game ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "start", id: V.game.id }) }, "🔁 إعادة") : null,
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "lobby" }) }, "ارجع للغرفة")));
    } else panel.append(h("p", { class: "muted" }, S ? "المضيف يبدأ الجولة الجاية." : "المضيف يختار اللعبة الجاية."));
    b.append(panel);
    if (V.teamCount > 1) { const sp = shopPanel(); sp.style.cssText = "max-width:640px;margin:20px auto 0"; b.append(sp); }
  }
  function viewFinal(b) {
    const S = V.series, wins = V.teams.slice(0, V.teamCount).map((t, i) => (S.wins || {})[i] || 0), top = Math.max(0, ...wins);
    const champs = top > 0 ? V.teams.slice(0, V.teamCount).filter((_, i) => wins[i] === top).map((t) => t.name) : [];
    b.append(h("div", { class: "panel results", style: "max-width:640px;margin-inline:auto" },
      h("p", { class: "muted", style: "margin:0;font-weight:700" }, "خلصت البطولة · " + roundsTxt(S.items.length)),
      h("h2", {}, !champs.length ? "ما أحد فاز" : champs.length > 1 ? "تعادل بين " + champs.join(" و") : "بطل البطولة: " + champs[0] + " 🏆"),
      winsBoard(true),
      isOwner() ? h("div", { class: "q-row", style: "justify-content:center" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "lobby" }) }, "ارجع للغرفة"))
        : h("p", { class: "muted" }, "المضيف بيرجعكم للغرفة.")));
  }

  const ownerBar = () => (isOwner() ? h("div", { class: "q-row", style: "margin-top:28px" },
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "end" }) }, "إنهاء اللعبة"),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "lobby" }) }, "ارجع للغرفة")) : "");

  let fogSeen = null, fogUntil = 0, mixT = null;
  function qPanel(c, head) {
    const mt = myTeam(), elig = c.teams || [...Array(V.teamCount).keys()];
    const af = (V.afx || [])[mt] || {}, mf = fxRaw(V, mt), tools = ((c.tools || {})[mt]) || {};
    const late = af.cut && c.phase === "ask" && c.left != null && c.left - (Date.now() - recvAt) < 5000;
    const can = c.phase === "ask" && elig.includes(mt) && !c.locked.includes(mt) && !late;
    const opts = h("div", { class: "opts" });
    c.opts.forEach((o, i) => {
      let cls = "opt";
      if (c.phase === "reveal" && i === c.ci) cls += " correct";
      else if (c.wrong.includes(i)) cls += " wrong";
      if (c.picks[pid] === i) cls += " mine";
      const gone = c.phase === "ask" && (tools.half || []).includes(i);
      opts.append(h("button", { class: cls, type: "button", disabled: !can || gone || c.wrong.includes(i) || null, style: gone ? "visibility:hidden" : "", onclick: () => send({ k: "answer", i }) }, o));
    });
    // أدوات السوق عند طرفي: ضباب ولخبطة (عليّ)، و50/50 وتلميح (أصرفها)
    const qkey = c.q + "|" + c.endsAt, qText = h("p", { class: "q-text", style: "margin:6px 0" }, c.q);
    const fx = h("div", { class: "q-row qfx" });
    if (c.phase === "ask" && elig.includes(mt)) {
      if (af.fog && fogSeen !== qkey) { fogSeen = qkey; fogUntil = Date.now() + 3000; setTimeout(() => { if (V && V.phase === "play") render(); }, 3100); }
      if (af.fog && Date.now() < fogUntil) { qText.classList.add("fog"); opts.classList.add("fog"); fx.append(h("span", { class: "tag" }, "🌫️ ضباب")); }
      if (af.mix) { const order = shuffle(c.opts.map((_, i) => i)); [...opts.children].forEach((b, i) => (b.style.order = order[i])); fx.append(h("span", { class: "tag" }, "🔀 لخبطة")); clearTimeout(mixT); mixT = setTimeout(() => { if (opts.isConnected) { const o2 = shuffle(c.opts.map((_, i) => i)); [...opts.children].forEach((b, i) => (b.style.order = o2[i])); } }, 1300); }
      if (af.cut) fx.append(h("span", { class: "tag" }, late ? "⏱️ وقتكم خلص" : "⏱️ وقتكم أقل بـ5 ثواني"));
      if (tools.hint) fx.append(h("span", { class: "tag" }, "🔍 أول حرف: " + tools.hint));
      else if (mf.hint && can) fx.append(h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "tool", id: "hint" }) }, "🔍 تلميح (" + mf.hint + ")"));
      if (!tools.half && mf.half && can && c.opts.length > 2) fx.append(h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "tool", id: "half" }) }, "✂️ 50/50 (" + mf.half + ")"));
      if (mf.retry) fx.append(h("span", { class: "tag" }, "⏩ معكم فرصة ثانية"));
    }
    if (c.phase === "ask" && J.TTS) J.TTS.auto("room|" + qkey, J.ttsText(c.q, c.opts));
    let status;
    if (c.phase === "ask") status = !elig.includes(mt) ? "تتفرج على هالسؤال" : c.locked.includes(mt) ? "غلطتوا، استنوا الباقين" : "أسرع فريق يجاوب صح ياخذ النقاط. لكل فريق محاولة وحدة.";
    else status = c.winner != null ? `${tName(c.winner)} جاوبوا صح${c.by ? " (" + c.by + ")" : ""}` : "محد جاوب صح. الإجابة: " + c.a;
    return h("div", { class: "panel" },
      h("div", { class: "q-head" }, h("span", {}, head || ""), c.phase === "ask" ? h("span", { class: "pts" }, leftEl(af.cut && c.left != null ? Math.max(0, c.left - 5000) : c.left)) : null),
      h("div", { class: "q-line" }, qText, J.TTS ? J.TTS.btn(() => J.ttsText(c.q, c.opts)) : null), opts, fx.children.length ? fx : null,
      h("p", { class: "feed" + (c.phase === "reveal" ? (c.winner === mt ? " ok" : " bad") : "") }, status));
  }

  function guessForm(label, ph) {
    const inp = h("input", { class: "input", id: "o-guess", placeholder: ph || "اكتب إجابة", autocomplete: "off", maxlength: "40" });
    return h("form", { class: "field", onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); inp.value = ""; if (v) send({ k: "guess", text: v }); const el = document.getElementById("o-guess"); if (el) el.focus(); } },
      h("label", { for: "o-guess" }, label), h("div", { class: "q-row", style: "flex-wrap:nowrap" }, inp, h("button", { class: "btn btn-gold", type: "submit" }, "أرسل")));
  }

  const VIEWS = {
    board(b, g) {
      if (g.cur) { b.append(qPanel(g.cur, g.cur.cat + " · " + g.cur.pts), ownerBar()); return; }
      const mine = myTeam() === g.turn;
      b.append(h("div", { class: "turn-bar" }, pill(g.turn, "الدور على "), h("span", { class: "muted", style: "font-weight:600" }, mine ? "دوركم! اختاروا سؤال" : "ينتظرون " + tName(g.turn) + " يختارون")));
      const board = h("div", { class: "board", style: `--n:${g.cols.length}` });
      g.cols.forEach((col, ci) => {
        const c = h("div", { class: "bcol" }, h("h3", {}, col.name));
        for (let r = 0; r < 3; r++) {
          const row = h("div", { class: "brow" });
          [r * 2, r * 2 + 1].forEach((ti) => { const t = col.tiles[ti]; row.append(h("button", { class: "tile num" + (t.done ? " done" + (t.by == null ? " none" : "") : ""), type: "button", style: t.done && t.by != null ? `--c:${tc(t.by)}` : null, disabled: t.done || !mine || null, "aria-label": col.name + " " + t.pts, onclick: () => send({ k: "pick", c: ci, t: ti }) }, t.done ? (t.by == null ? "—" : tName(t.by).replace(/^ال/, "").charAt(0)) : t.pts)); });
          c.append(row);
        }
        board.append(c);
      });
      b.append(board, ownerBar());
    },

    ten(b, g) {
      const st = g.phase === "steal" ? (g.team + 1) % V.teamCount : g.team;
      const mine = myTeam() === st && g.phase !== "done";
      const slots = h("div", { class: "slots" });
      const rest = g.list ? g.list.filter((x) => !g.slots.some((s) => s.text === x)) : [];
      let rk = 0;
      for (let i = 0; i < 10; i++) {
        const s = g.slots[i];
        if (s) slots.append(h("div", { class: "slot filled", style: `--c:${tc(s.team)}` }, h("i", {}, i + 1), disp(s.text)));
        else if (g.phase === "done" && rest[rk]) slots.append(h("div", { class: "slot revealed" }, h("i", {}, i + 1), disp(rest[rk++])));
        else slots.append(h("div", { class: "slot" }, h("i", {}, i + 1)));
      }
      const strikes = h("div", { class: "strikes" }); for (let i = 0; i < 3; i++) strikes.append(h("span", { class: i < g.strikes ? "on" : "" }, "✕"));
      const panel = h("div", { class: "panel" },
        g.phase === "done" ? h("span", { class: "muted", style: "font-weight:700" }, "انتهت الجولة") : pill(st, g.phase === "steal" ? "فرصة سرقة: " : "الدور على "),
        h("div", { class: "pot" }, strikes, h("div", { style: "text-align:end" }, h("span", { class: "muted", style: "font-size:.85rem;display:block" }, "نقاط الجولة"), h("b", { class: "num" }, g.pot))),
        g.last ? h("p", { class: "feed " + (g.last.ok ? "ok" : "bad") }, `${g.last.by ? g.last.by + ": " : ""}${disp(g.last.text)} ${g.last.ok ? "✓" : g.last.dup ? "(مكررة)" : "✕"}`) : null,
        g.msg ? h("div", { class: "notice", style: `--c:${typeof g.msg.c === "number" ? tc(g.msg.c) : g.msg.c}` }, g.msg.t) : null,
        mine ? guessForm(g.phase === "steal" ? "إجابة السرقة (محاولة وحدة)" : "اكتب إجابة") : g.phase !== "done" ? h("p", { class: "muted" }, tName(st) + " يكتبون...") : null,
        g.phase === "done" ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, "شوف النتيجة") : null,
        h("p", { class: "muted", style: "font-size:.85rem" }, "كل صح بـ100، والعشرة كاملة +500."));
      b.append(h("div", { class: "ten-layout" }, h("div", {}, h("p", { class: "muted", style: "font-weight:600" }, "اذكروا 10 من:"), h("h2", { class: "ten-topic" }, g.topic), slots), panel), ownerBar());
    },

    hex(b, g) {
      const mine = myTeam() === g.picker && !g.cur && !g.win;
      const board = h("div", { class: "hex-board", style: `--ca:${tc(0)};--cb:${tc(1)}` }, h("span", { class: "edge l" }), h("span", { class: "edge r" }), h("span", { class: "edge t" }), h("span", { class: "edge b" }));
      const grid = h("div", { class: "hexgrid" });
      J.hexLayout(grid, 5, 5, (r, c, el) => {
        const k = r * 5 + c, o = g.owner[k];
        el.className = "cell-btn" + (o === 0 ? " a" : o === 1 ? " b" : "") + (g.win && g.win.path.includes(k) ? " win" : "") + (g.cur && g.cur.k === k ? " win" : "");
        el.type = "button"; el.setAttribute("aria-label", "حرف " + g.letters[k]);
        if (o != null || !mine) el.disabled = true;
        el.append(h("span", {}, g.letters[k]));
        el.onclick = () => send({ k: "pick", k2: k });
      }, "button");
      board.append(grid);
      const side = h("div", { style: "display:grid;gap:16px" });
      if (g.cur) side.append(qPanel(g.cur, "حرف " + g.cur.L));
      else side.append(h("div", { class: "panel" },
        g.win ? h("div", { class: "notice", style: `--c:${tc(g.win.team)}` }, tName(g.win.team) + " وصّلوا وفازوا!") : pill(g.picker, "يختار الحرف: "),
        h("p", { class: "muted" }, mine ? "اختاروا حرف من الخلية." : "استنوا " + tName(g.picker) + " يختارون."),
        h("div", { class: "legend" }, h("div", { style: `--c:${tc(0)}` }, h("i"), tName(0) + ": يمين ↔ يسار"), h("div", { style: `--c:${tc(1)}` }, h("i"), tName(1) + ": فوق ↕ تحت")),
        V.teamCount > 2 ? h("p", { class: "muted", style: "font-size:.85rem" }, "الخلية لأول فريقين، والباقين يتفرجون.") : null));
      b.append(h("div", { class: "hex-layout" }, board, side), ownerBar());
    },

    bomb(b, g) {
      const holder = g.names[g.holder] || "", iHold = g.holder === pid && g.phase === "live";
      const svg = `<svg class="bomb-svg${g.phase === "live" ? " ticking" + (g.heat === 2 ? " fast" : "") : ""}" viewBox="0 0 200 200" aria-hidden="true" style="max-width:${iHold ? 120 : 220}px"><circle cx="96" cy="118" r="66" class="f-raised"/><circle cx="72" cy="94" r="14" class="f-line"/><rect x="80" y="40" width="34" height="22" rx="4" class="f-line"/><path d="M97 40 C 104 18, 140 10, 156 26" fill="none" stroke-width="6" class="s-muted" stroke-linecap="round"/>${g.phase === "live" ? '<g class="spark" style="transform-box:fill-box"><circle cx="160" cy="28" r="13" class="f-coral"/><circle cx="160" cy="28" r="6" class="f-gold"/></g>' : '<circle cx="160" cy="28" r="7" class="f-line"/>'}</svg>`;
      const stage = h("div", { class: "bomb-stage" }, g.elim ? h("p", { class: "muted", style: "font-weight:600" }, `باقي ${g.order.filter((p) => !g.out[p]).length} لاعبين`) : null, h("div", { html: svg }));
      if (g.phase === "ready") {
        stage.append(h("p", { class: "holder" }, "تبدأ عند", h("b", {}, holder)), h("p", { class: "muted" }, "جاوب صح وتمرّر القنبلة للي بعدك. الغلط يخليها عندك، ومحد يدري متى تنفجر."),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "light" }) }, "شغّل القنبلة"));
      } else if (g.phase === "live") {
        if (iHold) {
          stage.append(h("p", { class: "big-msg", style: "color:var(--coral)" }, "القنبلة عندك!"), h("p", { class: "q-text", style: "margin:0;font-size:clamp(1.3rem,4vw,1.8rem)" }, g.q.q));
          const box = h("div", { class: "opts" });
          g.q.opts.forEach((o, i) => box.append(h("button", { class: "opt", type: "button", onclick: (e) => { box.querySelectorAll("button").forEach((x) => (x.disabled = true)); e.currentTarget.classList.add("mine"); send({ k: "answer", i }); } }, o)));
          stage.append(box);
        } else stage.append(h("p", { class: "holder", "aria-live": "polite" }, "القنبلة عند", h("b", {}, holder)));
        if (g.last) stage.append(h("p", { class: "feed " + (g.last.ok ? "ok" : "bad") }, g.last.by + (g.last.ok ? " جاوب صح ومرّرها" : " غلط، القنبلة باقية عنده")));
      } else {
        stage.append(h("h2", { class: "big-msg", style: "color:var(--coral)" }, "بووووم!"), h("p", { style: "font-size:1.3rem;font-weight:700" }, "انفجرت عند " + (g.names[g.victim] || "") + (g.elim ? " وطلع" : "")),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, g.over ? "شوف النتيجة" : "الجولة التالية"));
      }
      const list = h("div", { class: "players" });
      g.order.forEach((p) => list.append(h("div", { class: "player-row" + (p === g.holder && g.phase === "live" ? " cur" : ""), style: g.out[p] ? "opacity:.45" : null },
        h("span", { style: "flex:1;font-weight:700;padding:6px 4px" }, g.names[p] + (p === pid ? " (أنت)" : "")), h("span", { class: "booms" }, g.out[p] ? "طلع" : g.booms[p] ? "💥 " + g.booms[p] : ""))));
      b.append(h("div", { class: "bomb-layout" }, stage, h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "اللاعبين"), list)), ownerBar());
    },


    ladder(b, g) {
      const mine = myTeam() === g.team, unb = g.step > 0 ? STEPS[g.step - 1] : 0;
      const ladder = h("div", { class: "ladder", style: `--c:${tc(g.team)}` });
      STEPS.forEach((v, i) => ladder.append(h("div", { class: "rung" + (i < g.step ? " passed" : "") + (i === g.step && g.phase !== "fell" ? " cur" : "") }, h("span", {}, "الدرجة " + (i + 1)), h("b", { class: "num" }, v))));
      const panel = h("div", { style: "display:grid;gap:16px" }, h("div", { class: "turn-bar", style: "margin:0" }, pill(g.team, "الدور على "), h("span", { class: "muted", style: "font-weight:600" }, "غير محفوظ: " + unb)));
      if (g.cur && (g.phase === "ask" || g.phase === "choice" || g.phase === "fell")) panel.append(qPanel(g.cur, "الدرجة " + Math.min(6, g.step + (g.phase === "choice" ? 0 : 1))));
      if (g.phase === "idle") panel.append(h("div", { class: "panel" }, h("p", { class: "q-text", style: "font-size:1.5rem;margin:0" }, "الدرجة الجاية بـ" + STEPS[g.step] + " نقطة"),
        mine ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "draw" }) }, "اسحب سؤال") : h("p", { class: "muted" }, "استنوا " + tName(g.team) + ".")));
      if (g.phase === "choice") panel.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${tc(g.team)}` }, `صح! معكم ${unb} نقطة. تحفظون ولا تكملون؟`),
        mine ? h("div", { class: "q-row" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "draw" }) }, "كمّل (" + STEPS[g.step] + ")"), h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "bank" }) }, "احفظ " + unb)) : h("p", { class: "muted" }, tName(g.team) + " يقررون: يكملون ولا يحفظون؟")));
      if (g.phase === "fell" || g.phase === "done") panel.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${typeof g.msg.c === "number" ? tc(g.msg.c) : g.msg.c}` }, g.msg.t),
        h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, g.team + 1 >= V.teamCount ? "شوف النتيجة" : "الدور التالي")));
      b.append(h("div", { class: "ladder-layout" }, ladder, panel), ownerBar());
    }
  };

  /* سيطر على الخريطة: الفريق اللي عليه الدور يختار منطقة. الفاضية سؤال له لحاله، وأرض الخصم مواجهة بين الاثنين */
  MAKERS.map = function () {
    const M = J.MAP, n = R.teamCount, own = Array(12).fill(null);
    (M.HOMES[n] || [0]).forEach((k, t) => (own[k] = t));
    const g = { id: "map", own, turnTeam: 0, left: (M.TURNS[n] || 4) * n, target: null, cur: null, msg: null, extra: false };
    R.game = g;
    const tn = (t) => R.teams[t].name;
    function next() {
      g.cur = null; g.target = null;
      g.left--;
      if (g.left <= 0 || own.every((o) => o != null && o === own[0])) return done();
      if (g.extra) g.extra = false; else g.turnTeam = (g.turnTeam + 1) % n;
      broadcast();
    }
    function resolve(team) {
      const k = g.target, reg = M.regions[k], att = g.turnTeam, def = g.cur.def;
      if (team === att) {
        own[k] = att; if (reg.sp === "gem") g.extra = true;
        g.msg = { t: tn(att) + (def != null ? " انتزعوا " + reg.name + " من " + tn(def) : " أخذوا " + reg.name) + "!" + (reg.sp === "gem" ? " ولهم دور إضافي 🎁" : reg.sp === "cap" ? " (تحسب منطقتين)" : ""), c: att };
      } else if (def != null) g.msg = { t: tn(def) + " دافعوا عن " + reg.name + ".", c: def };
      else g.msg = { t: reg.name + " تبقى فاضية.", c: null };
      broadcast();
      later(3500, next);
    }
    function rows() { const sc = M.tally(own, n); return R.teams.slice(0, n).map((t, i) => ({ name: t.name, s: sc[i], label: sc[i] + " مناطق", c: tc(i), t: i })).sort((a, b) => b.s - a.s); }
    function done() { const sc = M.tally(own, n); sc.forEach((v, i) => addScore(i, v * 100)); finish(rows()); }
    return {
      strip: stripMC,
      results: done,
      act(p, a) {
        if (g.cur) { if (a.k === "answer") answerMC(g, p, a.i, resolve); return; }
        if (teamOf(p) !== g.turnTeam && !(p === R.owner && a.k === "skip")) return;
        if (a.k === "skip") { if (!M.targets(own, g.turnTeam).length) { g.msg = null; next(); } return; }
        if (a.k !== "pick" || !M.targets(own, g.turnTeam).includes(a.r)) return;
        const reg = M.regions[a.r], def = own[a.r];
        g.target = a.r; g.msg = null;
        const q = J.drawMC(R.cats, reg.sp === "fort" && def == null ? 3 : 2) || J.mathMC();
        const secs = def == null ? (reg.sp === "fort" ? 25 : 20) : 20;
        askMC(g, q, secs, def == null ? [g.turnTeam] : [g.turnTeam, def]);
        g.cur.def = def; g.cur.region = reg.name;
        later(secs * 1000, timeoutMC(g, resolve));
        broadcast();
      }
    };
  };
  VIEWS.map = function (b, g) {
    const M = J.MAP, mt = myTeam(), mine = mt === g.turnTeam && !g.cur;
    const can = mine ? M.targets(g.own, g.turnTeam) : [];
    const box = h("div", { class: "map-box", html: M.svg(g.own, { can, hot: g.target }) });
    box.querySelectorAll(".map-reg.can").forEach((el) => { const go = () => send({ k: "pick", r: +el.dataset.k }); el.addEventListener("click", go); el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }); });
    const panel = h("div", { style: "display:grid;gap:16px;align-content:start" });
    if (g.cur) {
      const att = g.turnTeam, def = g.cur.def;
      panel.append(qPanel(g.cur, (def != null ? "⚔️ " + tName(att) + " ضد " + tName(def) + " · " : "") + g.cur.region));
    } else {
      const none = !M.targets(g.own, g.turnTeam).length;
      panel.append(h("div", { class: "panel" }, pill(g.turnTeam, "الدور على "),
        h("p", {}, mine ? (none ? "ما فيه منطقة متاحة هالدور." : "اختاروا منطقة مضيئة. الفاضية سؤال لكم، وأرض الخصم مواجهة.") : "استنوا " + tName(g.turnTeam) + " يختارون منطقة."),
        none && (mine || isOwner()) ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "skip" }) }, "الدور اللي بعده") : null,
        g.extra ? h("span", { class: "tag new" }, "🎁 دور إضافي") : null));
    }
    if (g.msg) panel.append(h("div", { class: "notice", style: `--c:${g.msg.c == null ? "var(--coral)" : tc(g.msg.c)}` }, g.msg.t));
    const sc = M.tally(g.own, V.teamCount);
    panel.append(h("div", { class: "panel map-side" }, h("h3", { style: "font-size:1.3rem" }, "المناطق"),
      h("div", { class: "mini-rows" }, V.teams.slice(0, V.teamCount).map((t, i) => h("div", { class: "mini-row" + (g.turnTeam === i ? " win" : ""), style: `--c:${tc(i)}` }, h("span", { class: "rk" }, t.name.replace(/^ال/, "").charAt(0)), h("span", { class: "nm" }, t.name), h("span", { class: "sc num" }, sc[i])))),
      h("p", { class: "muted", style: "font-size:.88rem;margin:0" }, "باقي " + g.left + " دور"),
      h("ul", { class: "map-legend" }, Object.values(M.SP).map(([i, t]) => h("li", {}, i + " " + t)))));
    b.append(h("div", { class: "map-layout" }, box, panel), ownerBar());
  };

  VIEWS.survive = function (b, g) {
    const amIn = g.alive[pid] !== undefined, alive = !!g.alive[pid];
    const side = h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "الباقين"));
    for (let i = 0; i < V.teamCount; i++) {
      const ps = Object.keys(g.team).filter((p) => g.team[p] === i);
      if (!ps.length) continue;
      side.append(h("div", { class: "lteam", style: `--c:${tc(i)};min-height:0` }, h("h4", {}, tName(i) + " · " + ps.filter((p) => g.alive[p]).length),
        h("ul", {}, ps.map((p) => h("li", { class: g.alive[p] ? "" : "off" }, g.alive[p] ? g.names[p] + (p === pid ? " (أنت)" : "") : h("s", {}, g.names[p]))))));
    }
    const main = h("div", { class: "panel" });
    const c = g.cur;
    if (!c) main.append(h("p", { class: "big-msg" }, "استعدوا..."));
    else {
      const key = g.round + "|" + c.q;
      if (svPick.key !== key) svPick = { key, i: null };
      const answered = c.answered ? c.answered.includes(pid) : c.picks && c.picks[pid] != null;
      const myI = svPick.i != null ? svPick.i : c.picks ? c.picks[pid] : null;
      const can = g.phase === "ask" && alive && !answered;
      const opts = h("div", { class: "opts" });
      c.opts.forEach((o, i) => {
        let cls = "opt";
        if (g.phase !== "ask" && i === c.ci) cls += " correct";
        else if (g.phase !== "ask" && myI === i) cls += " wrong";
        if (myI === i) cls += " mine";
        opts.append(h("button", { class: cls, type: "button", disabled: !can || null, onclick: () => { svPick.i = i; send({ k: "answer", i }); render(); } }, o));
      });
      main.append(
        h("div", { class: "q-head" }, h("span", {}, `السؤال ${g.round + 1} · ${J.SV_STAGES[g.stage]}`), g.phase === "ask" ? h("span", { class: "pts" }, leftEl(c.left)) : null),
        h("p", { class: "q-text", style: "margin:6px 0" }, c.q), opts);
      let status = "";
      if (!amIn) status = "تتفرج على هذي اللعبة";
      else if (!alive && g.phase === "ask") status = "طلعت، تتفرج على الباقين";
      else if (g.phase === "ask") status = answered ? "جاوبت. استنى الباقين (" + (c.answered ? c.answered.length : 0) + " جاوبوا)" : "جاوب قبل الوقت. الغلط يطلّعك.";
      main.append(h("p", { class: "feed" }, status));
      if (g.phase !== "ask") {
        if (g.msg) main.append(h("div", { class: "notice" }, g.msg));
        else if (g.outNow.length) main.append(h("div", { class: "notice", style: "--c:var(--coral)" }, "طلع: " + g.outNow.join("، ")));
        else main.append(h("div", { class: "notice", style: "--c:var(--good)" }, "كلكم صح! السؤال الجاي أصعب."));
        if (g.phase === "done") main.append(h("div", { class: "notice", style: `--c:${g.winner != null ? tc(g.winner) : "var(--muted)"}` }, g.winner != null ? tName(g.winner) + " آخر فريق باقي. فازوا بـ1000!" : "انتهت اللعبة"));
      }
    }
    b.append(h("div", { class: "bomb-layout" }, main, side), ownerBar());
  };

  VIEWS.pyramid = function (b, g) {
    const mt = myTeam(), names = V.teams.slice(0, V.teamCount).map((t) => t.name);
    const top = h("div", { class: "turn-bar" });
    if (g.phase === "climb") top.append(h("span", { class: "big-msg" }, leftEl(g.left, true)), h("span", { class: "muted", style: "font-weight:600" }, "الوقت الباقي للعبة كلها"));
    else top.append(h("span", { class: "big-msg" }, g.phase === "duel" ? "مواجهة المعادلة" : "انتهى الوقت"));
    const right = h("div", { style: "display:grid;gap:16px" });
    if (g.phase === "climb") {
      if (!(mt >= 0 && mt < V.teamCount)) right.append(h("div", { class: "panel" }, h("p", { class: "muted" }, "تتفرج على السباق.")));
      else if (g.lv[mt] >= 7) right.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${tc(mt)}` }, "وصلتوا القمة! استنوا آخر الوقت. لو وصل فريق ثاني، تتواجهون على معادلة.")));
      else {
        const q = g.qs[mt], opts = h("div", { class: "opts" });
        q.opts.forEach((o, i) => opts.append(h("button", { class: "opt", type: "button", onclick: (e) => { opts.querySelectorAll("button").forEach((x) => (x.disabled = true)); e.currentTarget.classList.add("mine"); send({ k: "answer", i, n: q.n }); } }, o)));
        const last = g.last[mt];
        right.append(h("div", { class: "panel" },
          h("div", { class: "turn-bar", style: "margin:0" }, pill(mt, ""), h("span", { class: "muted", style: "font-weight:600" }, "المرحلة " + (g.lv[mt] + 1) + " من 7")),
          h("p", { class: "q-text", style: "margin:6px 0" }, q.q), opts,
          last ? h("p", { class: "feed " + (last.ok ? "ok" : "bad") }, last.by + (last.ok ? " جاوب صح، طلعتوا مرحلة" : (last.down ? " غلط، نزلتوا مرحلة" : " غلط") + ". الإجابة كانت: " + last.a)) : null,
          h("p", { class: "muted", style: "font-size:.85rem" }, "أي واحد من فريقك يقدر يجاوب. الصح يطلّعكم، والغلط ينزّلكم.")));
      }
    } else if (g.phase === "duel") {
      const d = g.duel, inDuel = d.teams.includes(mt);
      const inp = h("input", { class: "input", id: "o-duel", inputmode: "numeric", autocomplete: "off", placeholder: "قيمة س", style: "direction:ltr;text-align:center;font-size:1.4rem;font-weight:700" });
      right.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
        h("p", { class: "muted", style: "font-weight:600" }, d.teams.map(tName).join(" ضد ") + " · أول فريق يحل ياخذ 1000"),
        h("span", { class: "eq" }, d.eq), h("span", { class: "big-num num", style: "font-size:3rem" }, leftEl(d.left)),
        inDuel ? h("form", { class: "q-row", style: "flex-wrap:nowrap;width:100%", onsubmit: (e) => { e.preventDefault(); if (inp.value.trim()) { send({ k: "duel", text: inp.value.trim() }); inp.value = ""; } } }, inp, h("button", { class: "btn btn-gold", type: "submit" }, "أرسل")) : h("p", { class: "muted" }, "تتفرج على المواجهة"),
        d.lastWrong ? h("p", { class: "feed bad" }, tName(d.lastWrong.team) + " كتبوا " + d.lastWrong.v + " ✕") : null));
    } else {
      right.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${typeof g.msg.c === "number" ? tc(g.msg.c) : g.msg.c}` }, g.msg.t),
        g.duel && g.duel.ans != null ? h("p", { class: "muted" }, "حل المعادلة: س = " + g.duel.ans) : null));
    }
    b.append(top, h("div", { class: "ladder-layout", style: "grid-template-columns:1fr 1fr" }, J.pyramidEl(g.lv, names), right), ownerBar());
  };

  /* ---------- تحديات سريعة: الكل يلعب بنفس الوقت من جواله، وأفضل نتيجة في الفريق تنحسب ---------- */
  // shared challenge engine: used by "تحديات سريعة" and by the challenge rounds of "الخلطة"
  function miniEngine(g, onClose) {
    let parts = [];
    function begin(id) {
      const M = window.MINI;
      if (id === "random") id = shuffle(M.LIST.filter((x) => x.id !== g.ch))[0].id;
      const d = M.get(id); if (!d) return;
      clearTimers();
      parts = R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
      g.ch = id; g.round++; g.seed = (Math.random() * 2147483647) | 0; g.scores = {}; g.labels = {}; g.rows = null;
      g.names = {}; g.team = {};
      parts.forEach((p) => { g.names[p] = pname(p); g.team[p] = teamOf(p); });
      g.stage = "intro"; g.endsAt = Date.now() + 6000;
      later(6000, () => { g.stage = "play"; g.endsAt = Date.now() + (d.max + 20) * 1000; later((d.max + 20) * 1000, close); broadcast(); });
      broadcast();
    }
    function close() {
      if (g.stage !== "play") return;
      clearTimers();
      if (onClose) return onClose(parts);
      const best = {};
      parts.forEach((p) => {
        if (!(p in g.scores)) return;
        const t = g.team[p], s = g.scores[p];
        if (!best[t] || window.MINI.cmp(g.ch, s, best[t].s) > 0) best[t] = { s, label: g.labels[p], by: g.names[p] };
      });
      const rows = Object.keys(best).map((t) => Object.assign({ t: +t }, best[t])).sort((a, b) => window.MINI.cmp(g.ch, b.s, a.s));
      const top = rows.length ? rows[0].s : null;
      rows.forEach((r) => { r.win = r.s === top; if (r.win) addScore(r.t, 200); });
      g.rows = rows; g.stage = "round"; g.endsAt = null;
      broadcast();
      if (g.single) later(4500, () => finish(null, rows.filter((r) => r.win).map((r) => r.t)));
    }
    function score(p, a) {
      if (g.stage === "play" && parts.includes(p) && !(p in g.scores) && typeof a.s === "number" && isFinite(a.s)) {
        g.scores[p] = a.s; g.labels[p] = String(a.label || "").slice(0, 24);
        if (parts.every((x) => x in g.scores || !R.players[x].on)) close(); else broadcast();
      }
    }
    return { begin, score };
  }

  MAKERS.mini = function (opts) {
    const g = { id: "mini", stage: "pick", ch: null, seed: 0, round: 0, names: {}, team: {}, scores: {}, labels: {}, rows: null, endsAt: null, turnTeam: null, single: !!(opts && opts.single) };
    R.game = g;
    const m = miniEngine(g);
    if (opts && opts.ch) m.begin(opts.ch);   // inside a challenge: one round of a set challenge
    return {
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "mpick" && owner && (g.stage === "pick" || g.stage === "round") && typeof a.id === "string") m.begin(a.id);
        else if (a.k === "mback" && owner && g.stage === "round") { g.stage = "pick"; broadcast(); }
        else if (a.k === "mscore") m.score(p, a);
      }
    };
  };

  MAKERS.move = function () {
    const g = { id: "move", stage: "intro", round: 0, total: MOVE_ROUNDS, cmd: null, claims: [], winner: null, endsAt: null, turnTeam: null };
    R.game = g;
    const nextCmd = () => J.freshPick("move", window.MOVES || []);
    function round() {
      clearTimers();
      g.round++; g.cmd = nextCmd(); g.claims = []; g.winner = null;
      g.stage = "count"; g.endsAt = Date.now() + 3000;
      later(3000, () => { g.stage = "go"; g.endsAt = null; broadcast(); });
      broadcast();
    }
    function award(p) {
      const t = p ? teamOf(p) : -1;
      g.winner = inGame(t) ? { t, name: pname(p) } : null;
      if (g.winner) addScore(t, MOVE_PTS);
      g.stage = "won"; broadcast();
    }
    return {
      // الأمر ما يبان قبل العد عشان محد يتحرك بدري
      strip(sg) { if (sg.stage === "count") sg.cmd = null; },
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "mvnext" && owner && (g.stage === "intro" || g.stage === "won")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "mvclaim" && g.stage === "go" && inGame(teamOf(p)) && !g.claims.some((c) => c.p === p)) { g.claims.push({ p, name: pname(p), t: teamOf(p) }); broadcast(); }
        else if (a.k === "mvwin" && owner && g.stage === "go" && (a.p === null || R.players[a.p])) award(a.p);
        else if (a.k === "mvswap" && owner && g.stage === "go") { g.cmd = nextCmd(); g.claims = []; broadcast(); }
      }
    };
  };

  /* الخلطة: جولتين أسئلة ثم تحدي سريع. في جولة السؤال أول فريق يجاوب صح ياخذ النقاط */
  MAKERS.mix = function () {
    const g = { id: "mix", mix: true, r: 0, kind: "intro", cur: null, stage: null, ch: null, seed: 0, round: 0, names: {}, team: {}, scores: {}, labels: {}, rows: null, endsAt: null, turnTeam: null };
    R.game = g;
    const m = miniEngine(g);
    const lvl = () => J.mixLvl(g.r);
    function resolve(team) { if (team != null) addScore(team, J.MIX_PTS[lvl()]); g.kind = "qdone"; broadcast(); }
    function startRound() {
      clearTimers();
      if (J.MIX_PLAN[g.r] === "q") {
        const q = J.drawMC(R.cats, lvl(), null, "mix");
        g.cur = {}; askMC(g, q, 25, null); g.cur.cat = J.catName(q.cat); g.cur.pts = J.MIX_PTS[lvl()];
        g.kind = "q"; g.stage = null; later(25000, timeoutMC(g, resolve)); broadcast();
      } else { g.kind = "m"; g.cur = null; m.begin("random"); }
    }
    return {
      strip: stripMC,
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "mixgo" && owner && (g.kind === "intro" || g.kind === "qdone" || (g.kind === "m" && g.stage === "round"))) {
          if (g.kind !== "intro") g.r++;
          if (g.r >= J.MIX_PLAN.length) return finish();
          startRound();
        } else if (a.k === "answer" && g.kind === "q") answerMC(g, p, a.i, resolve);
        else if (a.k === "mscore" && g.kind === "m") m.score(p, a);
      }
    };
  };

  VIEWS.mix = function (b, g) {
    const isQ = J.MIX_PLAN[g.r] === "q";
    const head = h("div", { class: "mix-head" },
      h("div", {}, h("b", {}, "الجولة " + (g.r + 1) + " من " + J.MIX_PLAN.length),
        h("span", { class: "muted" }, isQ ? " · سؤال للكل بـ" + J.MIX_PTS[J.mixLvl(g.r)] + " نقطة" : " · تحدي سريع، الفايز ياخذ 200")),
      J.mixTrack(g.r));
    b.append(head);
    if (g.kind === "m") return VIEWS.mini(b, g);
    const wrap = h("div", { style: "max-width:780px;margin-inline:auto;display:grid;gap:16px" });
    if (g.kind === "intro") {
      wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
        h("p", { class: "big-msg", style: "margin:0" }, "الخلطة"),
        h("p", { class: "muted" }, "جولتين أسئلة وبعدها تحدي سريع. أسرع فريق يجاوب صح ياخذ النقاط."),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mixgo" }) }, "ابدأ") : h("p", { class: "muted" }, "استنوا المضيف يبدأ.")));
    } else if (g.cur) {
      wrap.append(qPanel(g.cur, (g.cur.cat || "") + " · " + g.cur.pts));
      if (g.kind === "qdone") wrap.append(isOwner()
        ? h("button", { class: "btn btn-gold", type: "button", style: "justify-self:start", onclick: () => send({ k: "mixgo" }) }, g.r + 1 >= J.MIX_PLAN.length ? "شوف النتيجة" : "الجولة الجاية")
        : h("p", { class: "muted" }, "المضيف يبدأ الجولة الجاية."));
    }
    b.append(wrap, ownerBar());
  };

  VIEWS.move = function (b, g) {
    const wrap = h("div", { style: "max-width:680px;margin-inline:auto;display:grid;gap:16px" });
    const head = h("p", { class: "muted", style: "margin:0;font-weight:700" }, "أول واحد ياخذ " + MOVE_PTS);
    const mine = g.claims.some((c) => c.p === pid), amIn = inGame(myTeam());
    if (g.stage === "intro") {
      wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
        h("div", { class: "art", style: "width:min(260px,70vw)", html: MOVE_ART() }),
        h("h2", { class: "big-msg", style: "margin:0" }, "تحدي الحركة"),
        h("p", { style: "font-size:1.05rem" }, "يطلع أمر مثل «أول واحد يجيب ملعقة». أول واحد يسويه ياخذ لفريقه" + MOVE_PTS + " نقطة."),
        h("p", { class: "muted" }, "اضغط «سويتها» إذا خلصت، والمضيف يحكم."),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mvnext" }) }, "ابدأ") : h("p", { class: "muted" }, "استنوا المضيف يبدأ.")));
    } else if (g.stage === "count") {
      wrap.append(h("div", { class: "panel mv-stage", style: "text-align:center;align-items:center" }, head,
        h("p", { class: "big-msg", style: "margin:0" }, "استعدوا..."), h("b", { class: "mv-count num" }, leftEl(g.left)), h("p", { class: "muted" }, "الأمر يطلع بعد العد")));
    } else if (g.stage === "go") {
      const panel = h("div", { class: "panel mv-stage", style: "text-align:center;align-items:center" }, head,
        h("span", { class: "mv-yalla" }, "يلا!"), h("p", { class: "mv-cmd" }, g.cmd));
      if (amIn) panel.append(mine ? h("p", { class: "feed ok" }, "وصل! المضيف يحكم.")
        : h("button", { class: "btn btn-gold mv-done", type: "button", onclick: () => send({ k: "mvclaim" }) }, "سويتها!"));
      wrap.append(panel);
      if (isOwner()) {
        const claimed = new Set(g.claims.map((c) => c.p));
        const others = V.order.filter((p) => V.players[p].on && inGame(V.players[p].team) && !claimed.has(p));
        const row = (p, name, t, k) => h("button", { class: "mini-row mv-pick" + (k === 0 ? " win" : ""), type: "button", style: `--c:${tc(t)}`, onclick: () => send({ k: "mvwin", p }) },
          h("span", { class: "rk" }, k == null ? "" : k === 0 ? "👑" : k + 1), h("span", { class: "nm" }, name, h("span", { class: "by" }, tName(t))), h("span", { class: "sc" }, "أعطه النقطة"));
        wrap.append(h("div", { class: "panel" },
          h("h3", { style: "font-size:1.2rem;margin:0" }, "أنت الحكم: مين سواها أول؟"),
          g.claims.length ? h("div", { class: "mini-rows" }, g.claims.map((c, k) => row(c.p, c.name, c.t, k))) : h("p", { class: "muted", style: "margin:0" }, "محد ضغط «سويتها» للحين. تقدر تختار اللاعب من تحت."),
          others.length ? h("details", { class: "mv-more" }, h("summary", {}, "اختار لاعب ثاني"), h("div", { class: "mini-rows" }, others.map((p) => row(p, V.players[p].name, V.players[p].team, null)))) : null,
          h("div", { class: "q-row" },
            h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "mvswap" }) }, "غيّر الأمر"),
            h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "mvwin", p: null }) }, "محد سواها"))));
      }
    } else if (g.stage === "won") {
      const w = g.winner, last = g.round >= g.total;
      wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" }, head,
        h("p", { class: "muted", style: "margin:0" }, g.cmd),
        h("h2", { class: "big-msg", style: "margin:0" + (w ? `;color:${tc(w.t)}` : "") }, w ? w.name + " سواها أول!" : "محد ياخذ هالجولة"),
        w ? h("p", { style: "font-weight:700" }, "+" + MOVE_PTS + " لـ" + tName(w.t)) : null,
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mvnext" }) }, last ? "شوف النتيجة" : "الجولة الجاية") : h("p", { class: "muted" }, "المضيف يبدأ الجولة الجاية.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ================= ألعاب الغرفة الجديدة ================= */
  const roomPlayers = () => R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
  const pidCode = (p) => [...String(p)].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const introPanel = (def, rules, btnTxt, k) => h("div", { class: "panel", style: "text-align:center;align-items:center" },
    h("div", { class: "art", style: "width:min(260px,70vw)", html: (ROOM_ART[def.id] || J.ART[def.id])() }),
    h("h2", { class: "big-msg", style: "margin:0" }, def.name),
    ...rules.map((r) => h("p", { style: "margin:0;max-width:34em" }, r)),
    isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k }) }, btnTxt) : h("p", { class: "muted" }, "استنوا المضيف يبدأ."));
  const nameChips = (list, okSet) => h("div", { class: "rg-done" }, list.map((p) => h("span", { class: okSet && okSet.has(p) ? "ok" : "" }, (V.players[p] || {}).name || "")));
  const timerLine = (txt, left, mm) => h("p", { class: "muted", style: "margin:0;font-weight:700" }, txt, left != null ? h("span", {}, " · باقي ", leftEl(left, mm), mm ? "" : " ثانية") : null);

  /* ---------- فخ الإجابة ---------- */
  const FIB_ROUNDS = 1, FIB_WRITE = 60000, FIB_VOTE = 30000;
  MAKERS.fib = function () {
    const g = { id: "fib", stage: "intro", round: 0, total: FIB_ROUNDS, q: null, wrote: [], voted: [], opts: null, reveal: null, bad: {}, endsAt: null, turnTeam: null };
    R.game = g;
    let cur = null, fakes = {}, votes = {}, full = [];
    const truthHit = (txt) => cur.a.split("|").some((al) => norm(al) === norm(txt));
    function round() {
      clearTimers();
      cur = J.freshPick("fib", window.FIB); fakes = {}; votes = {}; full = [];
      g.round++; g.q = cur.q; g.wrote = []; g.voted = []; g.opts = null; g.reveal = null; g.bad = {};
      g.stage = "write"; g.endsAt = Date.now() + FIB_WRITE; later(FIB_WRITE, toVote); broadcast();
    }
    function toVote() {
      if (g.stage !== "write") return; clearTimers();
      const seen = new Map();
      Object.entries(fakes).forEach(([p, t]) => { const k = norm(t); if (!seen.has(k)) seen.set(k, { t, by: [] }); seen.get(k).by.push(p); });
      full = [...seen.values()].map((o) => ({ t: o.t, by: o.by, truth: false }));
      let di = 0;
      while (full.length < 3 && di < cur.d.length) { const t = cur.d[di++]; if (!seen.has(norm(t))) full.push({ t, by: [], truth: false }); }
      full.push({ t: cur.a.split("|")[0], by: [], truth: true });
      full = shuffle(full);
      g.opts = full.map((o) => o.t); g.stage = "vote"; g.endsAt = Date.now() + FIB_VOTE; later(FIB_VOTE, reveal); broadcast();
    }
    function reveal() {
      if (g.stage !== "vote") return; clearTimers();
      const rows = full.map((o) => ({ t: o.t, truth: o.truth, by: o.by.map(pname), votes: [] }));
      Object.entries(votes).forEach(([p, i]) => {
        const o = full[i]; if (!o) return;
        rows[i].votes.push(pname(p));
        const t = teamOf(p);
        if (o.truth) addScore(t, 100);
        else o.by.forEach((f) => { const ft = teamOf(f); if (ft !== t && inGame(ft)) addScore(ft, 50); });
      });
      g.reveal = rows; g.stage = "reveal"; g.endsAt = null; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner, t = teamOf(p);
        if (a.k === "fbnext" && owner && (g.stage === "intro" || g.stage === "reveal")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "fbwrite" && g.stage === "write" && inGame(t)) {
          const txt = String(a.text || "").trim().slice(0, 40); if (!txt) return;
          if (truthHit(txt)) { g.bad[p] = 1; broadcast(); return; }
          delete g.bad[p]; fakes[p] = txt; if (!g.wrote.includes(p)) g.wrote.push(p);
          if (roomPlayers().every((x) => fakes[x])) toVote(); else broadcast();
        } else if (a.k === "fbvote" && g.stage === "vote" && inGame(t) && typeof a.i === "number" && full[a.i] && !full[a.i].by.includes(p) && votes[p] === undefined) {
          votes[p] = a.i; g.voted.push(p);
          if (roomPlayers().every((x) => votes[x] !== undefined)) reveal(); else broadcast();
        } else if (a.k === "fbskip" && owner) { if (g.stage === "write") toVote(); else if (g.stage === "vote") reveal(); }
      }
    };
  };
  let fibMine = { r: -1, t: "" }, fibVote = { r: -1, i: null };
  VIEWS.fib = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), amIn = inGame(myTeam()), rk = V.gid + ":" + g.round;
    const head = FIB_DEF.name;
    if (g.stage === "intro") {
      wrap.append(introPanel(FIB_DEF, ["يطلع سؤال جوابه غريب، وكل واحد يكتب بالسر كذبة مقنعة.", "بعدين تطلع الأجوبة كلها مع الصح، وتصوّتون.", "عرفت الصح: +100. وكل واحد ينخدع بكذبتك: +50."], "ابدأ", "fbnext"));
    } else if (g.stage === "write") {
      const mine = fibMine.r === rk ? fibMine.t : "";
      const inp = h("input", { class: "input", id: "fb-in", placeholder: "اكتب جواب كذب مقنع", autocomplete: "off", maxlength: "40" });
      const panel = h("div", { class: "panel" }, timerLine(head, g.left), h("p", { class: "rg-q" }, g.q));
      if (amIn) {
        panel.append(h("form", { class: "field", onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; fibMine = { r: rk, t: v }; send({ k: "fbwrite", text: v }); inp.value = ""; } },
          h("label", { for: "fb-in" }, mine && g.wrote.includes(pid) ? "تقدر تغيّر كذبتك" : "كذبتك (محد يشوفها غيرك)"),
          h("div", { class: "q-row", style: "flex-wrap:nowrap" }, inp, h("button", { class: "btn btn-gold", type: "submit" }, "أرسل"))));
        if (g.bad[pid]) panel.append(h("p", { class: "feed bad" }, "هذا الجواب الصح أو قريب منه! اكتب كذبة ثانية."));
        else if (mine && g.wrote.includes(pid)) panel.append(h("p", { class: "feed ok" }, "وصلت كذبتك: «" + mine + "»"));
      } else panel.append(h("p", { class: "muted" }, "تتفرج على هالجولة."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "كتبوا: " + g.wrote.length + " من " + V.order.filter((p) => V.players[p].on && inGame(V.players[p].team)).length), nameChips(g.wrote));
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "fbskip" }) }, "كفاية، روحوا للتصويت"));
    } else if (g.stage === "vote") {
      const myV = fibVote.r === rk ? fibVote.i : null, voted = g.voted.includes(pid), mine = fibMine.r === rk ? norm(fibMine.t) : "";
      const panel = h("div", { class: "panel" }, timerLine(head + " · وش الجواب الصح؟", g.left), h("p", { class: "rg-q" }, g.q));
      panel.append(h("div", { class: "rg-opts" }, g.opts.map((t, i) => {
        const own = mine && norm(t) === mine;
        return h("button", { class: "rg-opt", type: "button", "aria-pressed": myV === i ? "true" : "false", disabled: !amIn || voted || own || null, onclick: () => { fibVote = { r: rk, i }; send({ k: "fbvote", i }); } },
          t, own ? h("span", { class: "who" }, "كذبتك") : null);
      })));
      panel.append(h("p", { class: "muted", style: "margin:0" }, voted ? "وصل صوتك. استنوا الباقين." : amIn ? "اختار الجواب اللي تظنه الصح." : "تتفرج على التصويت."), nameChips(g.voted));
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "fbskip" }) }, "اكشف الجواب"));
    } else if (g.stage === "reveal") {
      const last = g.round >= g.total;
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head + " · الحقيقة"), h("p", { class: "rg-q" }, g.q),
        h("div", { class: "rg-opts" }, g.reveal.map((o) => h("div", { class: "rg-opt" + (o.truth ? " truth" : "") },
          h("span", {}, (o.truth ? "✓ " : "") + o.t),
          h("span", { class: "who" }, o.truth ? "الجواب الصح" : o.by.length ? "كذبة " + o.by.join(" و") : "جواب من الموقع",
            o.votes.length ? h("span", { style: "display:block" }, "صوّت له: " + o.votes.join("، ")) : null)))),
        h("p", { class: "muted", style: "margin:0" }, "عرفت الصح: +100 · كل واحد انخدع بكذبتك: +50"),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "fbnext" }) }, last ? "شوف النتيجة" : "السؤال الجاي") : h("p", { class: "muted" }, "المضيف يبدأ الجولة الجاية.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- عنّي: 3 جمل عنك، وحدة كذب (أو كلها صح) ---------- */
  const ABOUT_WRITE = 150000, ABOUT_GUESS = 45000, ABOUT_MAX = 8;
  MAKERS.about = function () {
    const g = { id: "about", stage: "intro", round: 0, total: 0, lines: null, wrote: [], guessed: [], reveal: null, endsAt: null, turnTeam: null, cand: null };
    R.game = g;
    let cards = {}, queue = [], cur = null, guesses = {};
    function toGuess() {
      if (g.stage !== "write") return; clearTimers();
      queue = shuffle(Object.keys(cards)).slice(0, ABOUT_MAX);
      g.total = queue.length; g.round = 0;
      if (!queue.length) return finish();
      next();
    }
    function next() {
      clearTimers();
      cur = queue.shift(); guesses = {};
      g.round++; g.lines = cards[cur].lines.slice(); g.guessed = []; g.reveal = null;
      g.cand = roomPlayers().filter((p) => cards[p]);           // اللي كتبوا: منهم صاحب الجمل
      g.stage = "guess"; g.endsAt = Date.now() + ABOUT_GUESS; later(ABOUT_GUESS, reveal); broadcast();
    }
    const guessers = () => roomPlayers().filter((p) => p !== cur);
    function reveal() {
      if (g.stage !== "guess") return; clearTimers();
      const lie = cards[cur].lie, at = teamOf(cur), rows = [];
      let fooled = 0;
      guessers().forEach((p) => {
        const t = teamOf(p), x = guesses[p], other = t !== at;
        if (!x) { if (other) fooled++; return; }
        const lieOk = x.lie === lie, whoOk = x.who === cur;
        let pts = (lieOk ? (lie < 0 ? 150 : 100) : 0) + (whoOk ? 50 : 0);
        if (lieOk && whoOk) pts *= 2;
        if (!lieOk && other) fooled++;
        if (pts && other) addScore(t, pts);
        rows.push({ n: pname(p), lie: x.lie, who: pname(x.who), lieOk, whoOk, pts: other ? pts : 0 });
      });
      const ap = fooled * 50;
      if (ap && inGame(at)) addScore(at, ap);
      g.reveal = { author: pname(cur), lie, rows, ap };
      g.stage = "reveal"; g.endsAt = null; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner, t = teamOf(p);
        if (a.k === "abnext" && owner) {
          if (g.stage === "intro") { g.stage = "write"; g.endsAt = Date.now() + ABOUT_WRITE; later(ABOUT_WRITE, toGuess); broadcast(); }
          else if (g.stage === "reveal") { if (!queue.length) finish(); else next(); }
        } else if (a.k === "abwrite" && g.stage === "write" && inGame(t) && Array.isArray(a.lines)) {
          const lines = a.lines.slice(0, 3).map((x) => String(x || "").trim().slice(0, 90));
          const lie = [-1, 0, 1, 2].includes(a.lie) ? a.lie : null;
          if (lines.some((x) => !x) || lie === null) return;
          cards[p] = { lines, lie }; if (!g.wrote.includes(p)) g.wrote.push(p);
          if (roomPlayers().every((x) => cards[x])) toGuess(); else broadcast();
        } else if (a.k === "abguess" && g.stage === "guess" && p !== cur && inGame(t) && !guesses[p]) {
          const lie = [-1, 0, 1, 2].includes(a.lie) ? a.lie : null;
          if (lie === null || !g.cand.includes(a.who) || a.who === p) return;
          guesses[p] = { lie, who: a.who }; g.guessed.push(p);
          if (guessers().every((x) => guesses[x])) reveal(); else broadcast();
        } else if (a.k === "abskip" && owner) { if (g.stage === "write") toGuess(); else if (g.stage === "guess") reveal(); }
      }
    };
  };
  // اللي كتبته أنا (يبقى عندي بس)، ومسودة الكتابة وتخميني
  let abDraft = { code: null, lines: ["", "", ""], lie: null, sent: null }, abPick = { r: null, lie: null, who: null, sent: false };
  const abMine = () => abDraft.code === V.code && abDraft.sent;
  const abIsMine = (g) => abMine() && g.lines && g.lines.every((l, i) => l === abDraft.sent.lines[i]);
  const lieLabel = (lie) => (lie < 0 ? "ما فيه كذبة، كلها صح 😏" : "الجملة " + (lie + 1));
  VIEWS.about = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), amIn = inGame(myTeam());
    if (g.stage === "intro") {
      if (abDraft.code !== V.code) abDraft = { code: V.code, lines: ["", "", ""], lie: null, sent: null };
      wrap.append(introPanel(ABOUT_DEF, ["كل واحد يكتب بالسر 3 جمل عن نفسه: ثنتين صح ووحدة كذب. ولو تبي تخدعهم: خلها كلها صح.", "تطلع جمل كل واحد بدون اسمه. خمّنوا مين صاحبها، ووش الكذبة فيها.", "عرفت الكذبة: +100 (ولو كانت كلها صح وعرفت: +150). عرفت صاحبها: +50. الثنتين صح: النقاط ×2.", "وصاحب الجمل ياخذ +50 عن كل واحد ما عرف كذبته."], "ابدأ الكتابة", "abnext"));
    } else if (g.stage === "write") {
      if (abDraft.code !== V.code) abDraft = { code: V.code, lines: ["", "", ""], lie: null, sent: null };
      const panel = h("div", { class: "panel" }, timerLine("اكتب جملك بالسر", g.left));
      if (amIn) {
        const lieBtn = (v, txt) => h("button", { class: "ab-lie", type: "button", "aria-pressed": abDraft.lie === v ? "true" : "false", onclick: () => { abDraft.lie = v; render(); } }, txt);
        abDraft.lines.forEach((v, i) => {
          const inp = h("input", { class: "input", id: "ab-in-" + i, value: v, maxlength: "90", autocomplete: "off", placeholder: ["مثلاً: عمري ما ركبت طيارة", "مثلاً: أكلت ضب مرة", "مثلاً: أعرف أطبخ كبسة"][i], "aria-label": "الجملة " + (i + 1), oninput: (e) => { abDraft.lines[i] = e.target.value; } });
          panel.append(h("div", { class: "ab-row" }, h("span", { class: "ab-n num" }, i + 1), inp, lieBtn(i, "🤥 كذبة")));
        });
        panel.append(h("div", { class: "q-row" }, lieBtn(-1, "😏 كلها صح (مفاجأة)")));
        const ready = abDraft.lines.every((x) => x.trim()) && abDraft.lie !== null;
        panel.append(h("button", { class: "btn btn-gold", type: "button", onclick: () => {
          const lines = abDraft.lines.map((x) => x.trim());
          if (!lines.every(Boolean)) return toast("اكتب الثلاث جمل");
          if (abDraft.lie === null) return toast("حدد وش الكذبة، أو اختر «كلها صح»");
          abDraft.sent = { lines, lie: abDraft.lie }; send({ k: "abwrite", lines, lie: abDraft.lie }); render();
        } }, g.wrote.includes(pid) ? "عدّل جملي" : "أرسل جملي"));
        if (g.wrote.includes(pid)) panel.append(h("p", { class: "feed ok" }, "وصلت جملك 🤫 تقدر تعدلها لين يخلص الوقت."));
        else if (!ready) panel.append(h("p", { class: "muted", style: "margin:0" }, "اكتب الثلاث، وعلّم الكذبة."));
      } else panel.append(h("p", { class: "muted" }, "تتفرج على هالجولة."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "كتبوا: " + g.wrote.length + " من " + V.order.filter((p) => V.players[p].on && inGame(V.players[p].team)).length), nameChips(g.wrote));
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "abskip" }) }, "كفاية، نبدأ التخمين"));
    } else if (g.stage === "guess") {
      const rk = V.gid + ":" + g.round;
      if (abPick.r !== rk) abPick = { r: rk, lie: null, who: null, sent: false };
      const mineCard = abIsMine(g), done = g.guessed.includes(pid) || abPick.sent;
      const panel = h("div", { class: "panel" }, timerLine("جمل " + g.round + " من " + g.total + " · مين صاحبها؟ ووش الكذبة؟", g.left));
      const pickable = amIn && !mineCard && !done;
      panel.append(h("div", { class: "rg-opts" }, g.lines.map((l, i) => h("button", { class: "rg-opt", type: "button", "aria-pressed": abPick.lie === i ? "true" : "false", disabled: !pickable || null, onclick: () => { abPick.lie = i; render(); } }, h("span", { class: "ab-n num" }, i + 1), l, abPick.lie === i ? h("span", { class: "who" }, "🤥 الكذبة") : null)),
        h("button", { class: "rg-opt", type: "button", "aria-pressed": abPick.lie === -1 ? "true" : "false", disabled: !pickable || null, onclick: () => { abPick.lie = -1; render(); } }, "😏 ما فيه كذبة، كلها صح")));
      if (mineCard) panel.append(h("p", { class: "feed ok" }, "هذي جملك 🤫 لا تفضح نفسك."));
      else if (pickable) {
        panel.append(h("p", { style: "margin:0;font-weight:700" }, "مين كاتبها؟"),
          h("div", { class: "rg-done ab-who" }, g.cand.filter((p) => p !== pid).map((p) => h("button", { type: "button", "aria-pressed": abPick.who === p ? "true" : "false", onclick: () => { abPick.who = p; render(); } }, (V.players[p] || {}).name || ""))),
          h("button", { class: "btn btn-gold", type: "button", disabled: abPick.lie === null || !abPick.who || null, onclick: () => { abPick.sent = true; send({ k: "abguess", lie: abPick.lie, who: abPick.who }); render(); } }, "ثبّت تخميني"));
      } else panel.append(h("p", { class: "muted", style: "margin:0" }, done ? "وصل تخمينك. استنوا الباقين." : "تتفرج على هالجولة."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "خمّنوا: " + g.guessed.length), nameChips(g.guessed));
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "abskip" }) }, "اكشف الحين"));
    } else if (g.stage === "reveal") {
      const r = g.reveal, last = g.round >= g.total;
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, "جمل " + g.round + " من " + g.total + " · الحقيقة"),
        h("p", { class: "rg-q" }, "هذي جمل " + r.author + (r.lie < 0 ? "، وكلها صح! 😏" : "")),
        h("div", { class: "rg-opts" }, g.lines.map((l, i) => h("div", { class: "rg-opt" + (i === r.lie ? " ab-liar" : " truth") }, h("span", {}, (i === r.lie ? "🤥 " : "✓ ") + l), h("span", { class: "who" }, i === r.lie ? "كذب" : "صح")))),
        r.rows.length ? h("div", { class: "rg-done" }, r.rows.map((x) => h("span", { class: x.lieOk && x.whoOk ? "ok" : "" }, x.n + ": " + (x.lieOk ? "✓" : "✗") + " الكذبة، " + (x.whoOk ? "✓" : "✗") + " " + x.who + (x.pts ? " · +" + x.pts : "")))) : null,
        r.ap ? h("p", { class: "feed ok", style: "margin:0" }, r.author + " خدع " + (r.ap / 50) + " ياخذ +" + r.ap) : null,
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "abnext" }) }, last ? "شوف النتيجة" : "الجمل الجاية") : h("p", { class: "muted" }, "المضيف يكمل.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- ارسم وخمّن (الغرفة): الرسمة تطلع عند الكل على طول، والباقين يكتبون تخمينهم ---------- */
  const DRAW_ROOM_SECS = 75000;
  const dwKey = (p) => (pidCode(p) % 40) + 3;
  const dwEnc = (w, p) => [...w].map((ch) => String.fromCharCode(ch.charCodeAt(0) + dwKey(p))).join("");
  const dwDec = (s, p) => [...String(s || "")].map((ch) => String.fromCharCode(ch.charCodeAt(0) - dwKey(p))).join("");
  const dwHint = (w, shown) => [...w].map((ch, i) => (ch === " " ? "  " : shown.includes(i) ? ch : "_")).join(" ");
  // o (للوحش): { lvl, onEnd } يعني رسمة وحدة بدون نقاط، والنتيجة ترجع لـ onEnd
  function drawEngine(o) {
    // رسمة لكل طرف (فريق أو لاعب لحاله)، والرسّام من الطرف بالقرعة
    const sides = new Set(), ps = shuffle(roomPlayers()).filter((p) => !sides.has(teamOf(p)) && sides.add(teamOf(p)));
    const total = o ? 1 : ps.length, lvl = o ? o.lvl : shuffle([1, 2, 3])[0];
    const g = { id: "draw", gid: o ? Date.now().toString(36) : "", stage: "intro", round: 0, total, drawer: null, wenc: null, hint: "", strokes: [], feed: [], got: [], word: null, swapped: false, endsAt: null, turnTeam: null };
    if (!o) R.game = g;
    let word = null, shown = [];
    const guessers = () => roomPlayers().filter((p) => p !== g.drawer);
    function pickWord() {
      word = J.freshPick("draw", J.drawWords(lvl)).w; shown = [];
      const disp = J.wordShow(word);
      g.wenc = dwEnc(disp, g.drawer); g.hint = dwHint(disp, shown);
    }
    function round() {
      clearTimers();
      g.round++; g.drawer = ps[(g.round - 1) % ps.length];
      if (!R.players[g.drawer] || !R.players[g.drawer].on) { const on = roomPlayers(); if (!on.length) return finish(); g.drawer = on[(g.round - 1) % on.length]; }
      g.turnTeam = teamOf(g.drawer);
      g.strokes = []; g.feed = []; g.got = []; g.word = null; g.swapped = false;
      pickWord();
      g.stage = "draw"; g.endsAt = Date.now() + DRAW_ROOM_SECS;
      later(DRAW_ROOM_SECS / 2, () => { if (g.stage !== "draw") return; const disp = J.wordShow(word), idx = [...disp].map((c, i) => i).filter((i) => disp[i] !== " " && !shown.includes(i)); if (idx.length > 2) { shown.push(idx[Math.floor(Math.random() * idx.length)]); g.hint = dwHint(disp, shown); broadcast(); } });
      later(DRAW_ROOM_SECS, reveal);
      broadcast();
    }
    function reveal() {
      if (g.stage !== "draw") return; clearTimers();
      g.word = J.wordShow(word); g.wenc = null; if (o) return o.onEnd(g); g.stage = "reveal"; g.endsAt = null; broadcast();
    }
    return {
      g, round,
      act(p, a) {
        const owner = p === R.owner, t = teamOf(p), drawer = p === g.drawer && g.stage === "draw";
        if (a.k === "dwnext" && !o && owner && (g.stage === "intro" || g.stage === "reveal")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "dws" && drawer && a.s && Array.isArray(a.s.p)) {
          const s = { i: String(a.s.i || "").slice(0, 16), c: Math.max(0, Math.min(5, a.s.c | 0)), w: Math.max(0, Math.min(2, a.s.w | 0)), p: a.s.p.slice(0, 800).map((v) => Math.max(0, Math.min(1000, v | 0))) };
          const k = g.strokes.findIndex((x) => x.i === s.i);
          if (k >= 0) g.strokes[k] = s; else if (g.strokes.length < 300) g.strokes.push(s);
          broadcast();
        } else if (a.k === "dwundo" && drawer) { g.strokes.pop(); broadcast(); }
        else if (a.k === "dwclr" && drawer) { g.strokes = []; broadcast(); }
        else if (a.k === "dwnew" && drawer && !g.swapped && !g.strokes.length) { g.swapped = true; pickWord(); broadcast(); }
        else if (a.k === "dwg" && g.stage === "draw" && p !== g.drawer && inGame(t) && !g.got.includes(p)) {
          const txt = String(a.text || "").trim().slice(0, 30); if (!txt) return;
          if (J.wordHit(word, txt)) {
            const pts = Math.max(100, 300 - g.got.length * 50);
            g.got.push(p); if (!o) addScore(t, pts);
            if (!o && inGame(teamOf(g.drawer))) addScore(teamOf(g.drawer), 50);
            g.feed.push({ n: pname(p), ok: 1, pts });
            if (guessers().every((x) => g.got.includes(x))) { g.feed = g.feed.slice(-12); return reveal(); }
          } else g.feed.push({ n: pname(p), t: J.wordNear(word, txt) ? null : txt, near: J.wordNear(word, txt) ? 1 : 0 });
          g.feed = g.feed.slice(-12);
          broadcast();
        } else if (a.k === "dwskip" && owner && g.stage === "draw") reveal();
      }
    };
  }
  MAKERS.draw = () => drawEngine();
  // لوحة الجولة: نفسها بين التحديثات عشان الخط ما ينقطع
  let dwB = { rk: null, board: null, me: false }, dwSendT = null;
  VIEWS.draw = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), amIn = inGame(myTeam());
    if (g.stage === "intro") {
      wrap.append(introPanel({ id: "draw", name: "ارسم وخمّن" }, ["من كل فريق واحد يرسم كلمة سرية، والرسمة تطلع عند الكل وهو يرسم.", "الباقين يكتبون تخمينهم. أول واحد يعرفها: +300، وبعده أقل (أقل شي 100).", "والرسّام ياخذ +50 عن كل واحد يعرفها. ممنوع الحروف والأرقام!"], "ابدأ أول رسمة", "dwnext"));
      return b.append(wrap, ownerBar());
    }
    const rk = V.gid + "|" + (g.gid || "") + g.round, me = g.drawer === pid && g.stage === "draw";
    if (dwB.rk !== rk || dwB.me !== me) {
      const send1 = (s) => send({ k: "dws", s: { i: s.i, c: s.c, w: s.w, p: s.p.slice() } });
      dwB = { rk, me, board: J.SKETCH.board({ canDraw: me, strokes: me ? [] : (g.strokes || []).slice(),
        onLive: (s, first) => { if (first) return send1(s); if (!dwSendT) dwSendT = setTimeout(() => { dwSendT = null; send1(s); }, 160); },
        onEnd: (s) => { clearTimeout(dwSendT); dwSendT = null; send1(s); },
        onUndo: () => send({ k: "dwundo" }), onClear: () => send({ k: "dwclr" }) }) };
    }
    const board = dwB.board;
    if (!me) board.set((g.strokes || []).slice());
    else if (g.stage !== "draw") board.setCan(false);
    const head = "الرسمة " + g.round + " من " + g.total + " · يرسم " + ((V.players[g.drawer] || {}).name || "");
    const side = h("div", { class: "dw-side" });
    if (g.stage === "draw") {
      side.append(timerLine(head, g.left));
      if (me) {
        side.append(h("div", { class: "dw-word" }, h("small", {}, "ارسم (لا تقولها!):"), dwDec(g.wenc, pid)));
        if (!g.swapped && !(g.strokes || []).length) side.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "dwnew" }) }, "كلمة ثانية (مرة وحدة)"));
        side.append(h("p", { class: "muted", style: "margin:0" }, "عرفوها: " + g.got.length + " من " + V.order.filter((p) => p !== g.drawer && V.players[p].on && inGame(V.players[p].team)).length));
      } else {
        side.append(h("p", { class: "dw-hint", "aria-label": "تلميح: عدد الحروف" }, g.hint));
        if (g.got.includes(pid)) side.append(h("p", { class: "feed ok", style: "margin:0" }, "✓ عرفتها! استنى الباقين."));
        else if (amIn) {
          const inp = h("input", { class: "input", id: "dw-in", placeholder: "وش هذي؟", autocomplete: "off", maxlength: "30" });
          side.append(h("form", { class: "field", style: "width:100%", onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); inp.value = ""; if (v) send({ k: "dwg", text: v }); const el = document.getElementById("dw-in"); if (el) el.focus(); } },
            h("label", { for: "dw-in" }, "تخمينك"), h("div", { class: "q-row", style: "flex-wrap:nowrap" }, inp, h("button", { class: "btn btn-gold", type: "submit" }, "أرسل"))));
        } else side.append(h("p", { class: "muted" }, "تتفرج على هالرسمة."));
      }
    } else {
      side.append(h("p", { class: "rg-head", style: "margin:0" }, head),
        h("div", { class: "dw-word" }, h("small", {}, "الكلمة كانت:"), g.word || ""),
        h("p", { class: "muted", style: "margin:0" }, g.got.length ? "عرفوها: " + g.got.map((p) => (V.players[p] || {}).name).join("، ") : "محد عرفها 😅"),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "dwnext" }) }, g.round >= g.total ? "شوف النتيجة" : "الرسمة الجاية") : h("p", { class: "muted", style: "margin:0" }, "المضيف يكمل."));
    }
    if (g.feed.length) side.append(h("ul", { class: "dw-feed", "aria-live": "polite" }, g.feed.slice().reverse().map((f) => h("li", { class: f.ok ? "ok" : f.near ? "near" : "" }, f.n + ": " + (f.ok ? "عرفها ✓ +" + f.pts : f.near ? "قريب 🔥" : f.t)))));
    wrap.append(h("div", { class: "dw-play" }, board.el, side));
    if (isOwner() && g.stage === "draw") wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "dwskip" }) }, "اكشف الكلمة"));
    b.append(wrap, ownerBar());
  };

  /* ---------- وين هذا؟ (الغرفة): الصورة تنكشف عند الكل، وكل فريق له محاولة وحدة ---------- */
  const WH_STEP = 6000, WH_ROUNDS = 1;
  const whereSeen = new Set(); // ما تتكرر الصورة مع الإعادة
  MAKERS.where = function () {
    const g = { id: "where", stage: "intro", round: 0, total: WH_ROUNDS, cur: null, endsAt: null, turnTeam: null };
    R.game = g;
    let ci = -1;
    function round() {
      clearTimers();
      const r = J.whereDeal(whereSeen); if (!r) return finish();
      ci = r.ci; g.round++;
      g.cur = { img: r.img, opts: r.opts, mode: r.mode, fx: r.fx, fy: r.fy, order: r.order, cr: r.cr, src: r.src, a: null, ci: null, st: 0, locked: [], wrong: [], picks: {}, phase: "ask", winner: null, by: null, ans: r.a };
      g.stage = "play"; g.endsAt = Date.now() + WH_STEP * 5;
      for (let s = 1; s <= 4; s++) later(WH_STEP * s, () => { if (g.cur && g.cur.phase === "ask") { g.cur.st = s; broadcast(); } });
      later(WH_STEP * 5, () => done(null));
      broadcast();
    }
    function done(t) {
      const c = g.cur; if (!c || c.phase !== "ask") return; clearTimers();
      c.phase = "reveal"; c.winner = t; c.a = c.ans; c.ci = ci; g.endsAt = null; broadcast();
    }
    return {
      strip(sg) { if (sg.cur && sg.cur.phase === "ask") { delete sg.cur.ans; } },
      act(p, a) {
        const owner = p === R.owner, t = teamOf(p), c = g.cur;
        if (a.k === "whnext" && owner && (g.stage === "intro" || (c && c.phase === "reveal"))) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "whans" && c && c.phase === "ask" && inGame(t) && !c.locked.includes(t) && typeof a.i === "number" && c.opts[a.i] != null) {
          c.picks[p] = a.i;
          if (a.i === ci) { const pts = J.WH_PTS[c.st]; addScore(t, pts); c.by = pname(p); c.pts = pts; done(t); }
          else { c.locked.push(t); if (!c.wrong.includes(a.i)) c.wrong.push(a.i); if (c.locked.length >= R.teamCount) done(null); else broadcast(); }
        } else if (a.k === "whskip" && owner && c && c.phase === "ask") done(null);
      }
    };
  };
  VIEWS.where = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" });
    if (g.stage === "intro") {
      wrap.append(introPanel({ id: "where", name: "وين هذا؟" }, ["تطلع صورة مكان مشهور مخفية: مقرّبة، أو مغبّشة، أو مغطاة بمربعات.", "كل 6 ثواني تنكشف أكثر، والنقاط تنزل: 500، 400، 300، 200، 100.", "كل فريق له محاولة وحدة. أول فريق يعرف ياخذ النقاط."], "ابدأ", "whnext"));
      return b.append(wrap, ownerBar());
    }
    const c = g.cur, mt = myTeam(), can = c.phase === "ask" && inGame(mt) && !c.locked.includes(mt);
    const side = h("div", { class: "wh-side" }, timerLine("وين هذا المكان؟", c.phase === "ask" ? g.left : null), J.whereMeter(c.st));
    side.append(h("p", { class: "q-text", style: "margin:0" }, "وين هذا المكان؟"));
    side.append(h("div", { class: "opts" }, c.opts.map((o, i) => {
      let cls = "opt";
      if (c.phase === "reveal" && i === c.ci) cls += " correct"; else if (c.wrong.includes(i)) cls += " wrong";
      if (c.picks[pid] === i) cls += " mine";
      return h("button", { class: cls, type: "button", disabled: !can || c.wrong.includes(i) || null, onclick: () => send({ k: "whans", i }) }, o);
    })));
    if (c.phase === "ask") side.append(h("p", { class: "feed" }, !inGame(mt) ? "تتفرج على هالصورة" : c.locked.includes(mt) ? "غلطتوا، استنوا الباقين" : "لكل فريق محاولة وحدة. بدري = نقاط أكثر."));
    else {
      side.append(h("p", { class: "feed" + (c.winner === mt ? " ok" : " bad") }, c.winner != null ? tName(c.winner) + " عرفوها" + (c.by ? " (" + c.by + ")" : "") + " +" + c.pts : "محد عرفها. هذا " + c.a));
      side.append(isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "whnext" }) }, g.round >= g.total ? "شوف النتيجة" : "الصورة الجاية") : h("p", { class: "muted", style: "margin:0" }, "المضيف يكمل."));
    }
    wrap.append(h("div", { class: "wh-layout" }, J.wherePic(c, c.st, c.phase !== "ask"), side));
    if (isOwner() && c.phase === "ask") wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "whskip" }) }, "اكشف الحين"));
    b.append(wrap, ownerBar());
  };

  /* ---------- الترتيب السري ---------- */
  MAKERS.rank = function () {
    const ps = shuffle(roomPlayers());
    const g = { id: "rank", stage: "intro", round: 0, total: 1, ranker: null, items: null, crits: null, sec: null, order: null, guessed: [], reveal: null, endsAt: null, turnTeam: null };
    R.game = g;
    let secret = 0, guesses = {};
    function round() {
      clearTimers();
      const set = J.freshPick("rank", window.RANK), live = roomPlayers();
      g.round++;
      let rk = ps[(g.round - 1) % ps.length];
      if (!live.includes(rk)) rk = live[(g.round - 1) % live.length];
      secret = Math.floor(Math.random() * set.crits.length);
      Object.assign(g, { ranker: rk, turnTeam: teamOf(rk), items: shuffle(set.items.slice()), crits: set.crits.slice(), order: null, guessed: [], reveal: null });
      g.sec = (secret + pidCode(rk)) % g.crits.length;   // ما ينقرا إلا عند المرتّب
      guesses = {};
      g.stage = "sort"; g.endsAt = Date.now() + 75000;
      later(75000, () => { if (g.stage === "sort") { g.order = g.items.map((_, i) => i); toGuess(); } });
      broadcast();
    }
    function toGuess() { clearTimers(); g.stage = "guess"; g.endsAt = Date.now() + 30000; later(30000, reveal); broadcast(); }
    function reveal() {
      if (g.stage !== "guess") return; clearTimers();
      const rt = teamOf(g.ranker), right = [];
      Object.entries(guesses).forEach(([p, i]) => { if (i === secret) { right.push(pname(p)); const t = teamOf(p); addScore(t, 100); if (t !== rt && inGame(rt)) addScore(rt, 50); } });
      g.reveal = { secret, right, picks: Object.entries(guesses).map(([p, i]) => ({ n: pname(p), i })) };
      g.stage = "reveal"; g.endsAt = null; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "rknext" && owner && (g.stage === "intro" || g.stage === "reveal")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "rkorder" && p === g.ranker && g.stage === "sort" && Array.isArray(a.order) && a.order.length === g.items.length && new Set(a.order).size === g.items.length && a.order.every((i) => Number.isInteger(i) && i >= 0 && i < g.items.length)) { g.order = a.order; toGuess(); }
        else if (a.k === "rkguess" && g.stage === "guess" && p !== g.ranker && inGame(teamOf(p)) && guesses[p] === undefined && Number.isInteger(a.i) && a.i >= 0 && a.i < g.crits.length) {
          guesses[p] = a.i; g.guessed.push(p);
          if (roomPlayers().filter((x) => x !== g.ranker).every((x) => guesses[x] !== undefined)) reveal(); else broadcast();
        } else if (a.k === "rkskip" && owner) {
          if (g.stage === "sort") { g.order = g.items.map((_, i) => i); toGuess(); } else if (g.stage === "guess") reveal();
        }
      }
    };
  };
  let rkSel = { r: "", list: [] }, rkPick = { r: "", i: null };
  VIEWS.rank = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), rk = V.gid + ":" + g.round, meR = g.ranker === pid, rName = g.ranker && V.players[g.ranker] ? V.players[g.ranker].name : "";
    const head = RANK_DEF.name;
    const ordered = (order) => h("div", { class: "rg-items" }, order.map((i, k) => h("div", { class: "rg-item" }, h("b", {}, k + 1), g.items[i])));
    if (g.stage === "intro") {
      wrap.append(introPanel(RANK_DEF, ["واحد يرتب 5 أشياء حسب معيار سري، مثل «الأغلى».", "الباقين يخمنون المعيار من 4 خيارات.", "خمّنت صح: +100. وفريق المرتّب ياخذ +50 عن كل خصم عرفه."], "ابدأ", "rknext"));
    } else if (g.stage === "sort") {
      if (meR) {
        if (rkSel.r !== rk) rkSel = { r: rk, list: [] };
        const crit = g.crits[((g.sec - pidCode(pid)) % g.crits.length + g.crits.length) % g.crits.length];
        const left = g.items.map((_, i) => i).filter((i) => !rkSel.list.includes(i));
        wrap.append(h("div", { class: "panel" }, timerLine(head + " · دورك ترتب", g.left),
          h("div", { class: "rg-secret" }, "رتّب حسب: ", h("strong", {}, crit), h("span", { class: "muted", style: "display:block;font-weight:500;font-size:.9rem" }, "لا تقوله لأحد! اضغط الأشياء بالترتيب، الأول هو الأكثر.")),
          rkSel.list.length ? ordered(rkSel.list) : null,
          left.length ? h("div", { class: "rg-items" }, left.map((i) => h("button", { class: "rg-item wait", type: "button", onclick: () => { rkSel.list.push(i); render(); } }, h("b", {}, "+"), g.items[i]))) : null,
          h("div", { class: "q-row" },
            h("button", { class: "btn btn-gold", type: "button", disabled: left.length ? true : null, onclick: () => send({ k: "rkorder", order: rkSel.list.slice() }) }, left.length ? "رتّب الكل أول (" + left.length + " باقي)" : "أرسل الترتيب"),
            rkSel.list.length ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => { rkSel.list = []; render(); } }, "من جديد") : null)));
      } else {
        wrap.append(h("div", { class: "panel" }, timerLine(head, g.left), h("p", { class: "rg-q" }, rName + " يرتّب الحين بالسر..."),
          h("div", { class: "rg-items" }, g.items.map((t) => h("div", { class: "rg-item wait" }, h("b", {}, "؟"), t))),
          h("p", { class: "muted", style: "margin:0" }, "جهزوا أنفسكم تخمنون المعيار.")));
      }
      if (isOwner() && !meR) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "rkskip" }) }, "تخطَّ الترتيب"));
    } else if (g.stage === "guess") {
      const amIn = inGame(myTeam()) && !meR, mineI = rkPick.r === rk ? rkPick.i : null, done = g.guessed.includes(pid);
      wrap.append(h("div", { class: "panel" }, timerLine(head + " · ترتيب " + rName, g.left),
        h("p", { class: "muted", style: "margin:0" }, "الأول هو الأكثر:"), ordered(g.order || []),
        h("p", { class: "rg-q", style: "font-size:1.4rem" }, "وش المعيار؟"),
        h("div", { class: "rg-opts" }, g.crits.map((c, i) => h("button", { class: "rg-opt", type: "button", "aria-pressed": mineI === i ? "true" : "false", disabled: !amIn || done || null, onclick: () => { rkPick = { r: rk, i }; send({ k: "rkguess", i }); } }, c))),
        h("p", { class: "muted", style: "margin:0" }, meR ? "أنت المرتّب. استنى تخميناتهم." : done ? "وصل تخمينك." : amIn ? "اختار المعيار اللي تظنه." : "تتفرج."), nameChips(g.guessed)));
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "rkskip" }) }, "اكشف المعيار"));
    } else if (g.stage === "reveal") {
      const R2 = g.reveal, last = g.round >= g.total;
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head),
        h("div", { class: "rg-secret" }, rName + " رتّب حسب: ", h("strong", {}, g.crits[R2.secret])),
        ordered(g.order || []),
        h("p", { style: "margin:0;font-weight:700" }, R2.right.length ? "عرفوه: " + R2.right.join("، ") : "محد عرفه!"),
        R2.picks.length ? h("div", { class: "rg-done" }, R2.picks.map((x) => h("span", { class: x.i === R2.secret ? "ok" : "" }, x.n + ": " + g.crits[x.i]))) : null,
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "rknext" }) }, last ? "شوف النتيجة" : "الجولة الجاية") : h("p", { class: "muted" }, "المضيف يبدأ الجولة الجاية.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- مين الدخيل؟ ---------- */
  // كلهم نفس السؤال إلا واحد ما يدري إنه الدخيل. سؤال كل لاعب مخفي بشفرة على رقمه (مثل الترتيب السري)،
  // والأجوبة والأصوات ومين الدخيل تبقى عند صاحب الغرفة لين تنكشف.
  const ODD_DEF = { id: "odd", name: "مين الدخيل؟" };
  const ODD_ANS = 75000, ODD_TALK = 90000, ODD_VOTE = 35000;
  MAKERS.odd = function () {
    const g = { id: "odd", stage: "intro", round: 0, total: 1, pair: null, t: "", mask: {}, ps: [], q: null, answered: [], cards: null, voted: [], reveal: null, endsAt: null, turnTeam: null };
    R.game = g;
    let main = 0, odd = null, ans = {}, votes = {}, bag = [], twist = false;
    const live = () => g.ps.filter((p) => R.players[p] && R.players[p].on);
    function round() {
      clearTimers();
      const ps = roomPlayers(), deal = J.oddDeal();
      g.round++;
      const none = !twist && Math.random() < J.ODD_TWIST;
      if (none) twist = true;
      bag = bag.filter((p) => ps.includes(p));
      if (!bag.length) bag = shuffle(ps);
      odd = none ? null : bag.pop();
      main = Math.random() < 0.5 ? 0 : 1;
      g.pair = main === 0 ? [deal.main, deal.decoy] : [deal.decoy, deal.main];
      g.t = deal.t; g.ps = ps; g.mask = {};
      ps.forEach((p) => { g.mask[p] = ((p === odd ? 1 - main : main) + pidCode(p)) % 2; });   // ما ينقرا إلا عند صاحبه
      ans = {}; votes = {};
      Object.assign(g, { q: null, answered: [], cards: null, voted: [], reveal: null, stage: "answer", endsAt: Date.now() + ODD_ANS });
      later(ODD_ANS, toTalk); broadcast();
    }
    function toTalk() {
      if (g.stage !== "answer") return; clearTimers();
      g.q = g.pair[main];
      g.cards = shuffle(g.ps).map((p) => ({ p, n: pname(p), a: ans[p] || "" }));
      g.stage = "talk"; g.endsAt = Date.now() + ODD_TALK; later(ODD_TALK, toVote); broadcast();
    }
    function toVote() { if (g.stage !== "talk") return; clearTimers(); g.stage = "vote"; g.endsAt = Date.now() + ODD_VOTE; later(ODD_VOTE, reveal); broadcast(); }
    function reveal() {
      if (g.stage !== "vote") return; clearTimers();
      const list = Object.entries(votes).map(([v, to]) => ({ v, to }));
      const r = J.oddGrade(g.ps, odd, list);
      Object.entries(r.pts).forEach(([p, n]) => { if (n) addScore(teamOf(p), n); });
      g.reveal = { odd, oddQ: odd == null ? "" : g.pair[1 - main], caught: r.caught, pts: r.pts, votes: list };
      g.stage = "reveal"; g.endsAt = null; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "odnext" && owner && (g.stage === "intro" || g.stage === "reveal")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "odans" && g.stage === "answer" && g.ps.includes(p)) {
          const txt = String(a.text || "").trim().slice(0, 40); if (!txt) return;
          ans[p] = txt; if (!g.answered.includes(p)) g.answered.push(p);
          if (live().every((x) => ans[x])) toTalk(); else broadcast();
        } else if (a.k === "odvote" && g.stage === "vote" && g.ps.includes(p) && votes[p] === undefined) {
          const to = a.to === "none" ? null : a.to;
          if (to !== null && (to === p || !g.ps.includes(to))) return;
          votes[p] = to; g.voted.push(p);
          if (live().every((x) => votes[x] !== undefined)) reveal(); else broadcast();
        } else if (a.k === "odskip" && owner) { if (g.stage === "answer") toTalk(); else if (g.stage === "talk") toVote(); else if (g.stage === "vote") reveal(); }
      }
    };
  };
  let oddMine = { r: "", t: "" }, oddPick = { r: "", to: undefined }, oddFx = { deal: "", shown: "" };
  VIEWS.odd = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), rk = V.gid + ":" + g.round, head = ODD_DEF.name;
    const inR = (g.ps || []).includes(pid);
    const myQ = inR && g.pair && g.mask[pid] != null ? g.pair[((g.mask[pid] - pidCode(pid)) % 2 + 2) % 2] : null;
    const nameOf = (p) => { const c = (g.cards || []).find((x) => x.p === p); return c ? c.n : (V.players[p] || {}).name || ""; };
    const rows = () => (g.cards || []).map((c) => ({ k: c.p, n: c.n + (c.p === pid ? " (أنت)" : ""), a: c.a }));
    const skip = (txt) => (isOwner() ? h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "odskip" }) }, txt) : "");
    if (g.stage === "intro") {
      wrap.append(introPanel(ODD_DEF, ["كلكم يجيكم نفس السؤال، إلا واحد يجيه سؤال ثاني قريب منه. وهو نفسه ما يدري!", "كل واحد يكتب جوابه بالسر، وبعدين تنكشف الأجوبة مع السؤال الأصلي.", "ناقشوا وصوّتوا مين الدخيل. وأحياناً… ما فيه دخيل أصلاً 😏", "كشفته: +100 · الدخيل: +100 عن كل صوت راح لغيره، و+100 لو فلت."], "ابدأ", "odnext"));
    } else if (g.stage === "answer") {
      const mine = oddMine.r === rk ? oddMine.t : "";
      const panel = h("div", { class: "panel" }, timerLine(head, g.left));
      if (myQ) {
        const inp = h("input", { class: "input", id: "od-in", placeholder: J.oddHint(g.t), autocomplete: "off", maxlength: "40" });
        panel.append(h("div", { class: "odd-secret" }, h("small", {}, "🤫 سؤالك، لا تقوله لأحد"), h("p", { class: "rg-q" }, myQ)),
          h("form", { class: "field", onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; oddMine = { r: rk, t: v }; send({ k: "odans", text: v }); inp.value = ""; } },
            h("label", { for: "od-in" }, mine ? "تقدر تغيّر جوابك" : "جوابك (محد يشوفه لين تنكشف الأجوبة)"),
            h("div", { class: "q-row", style: "flex-wrap:nowrap" }, inp, h("button", { class: "btn btn-gold", type: "submit" }, "أرسل"))));
        if (mine && g.answered.includes(pid)) panel.append(h("p", { class: "feed ok" }, "وصل جوابك: «" + mine + "»"));
      } else panel.append(h("p", { class: "muted" }, "تتفرج هالجولة، وتدخل معهم الجولة الجاية."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "جاوبوا: " + g.answered.length + " من " + g.ps.length), nameChips(g.answered));
      wrap.append(panel, skip("كفاية، اكشفوا الأجوبة"));
    } else if (g.stage === "talk") {
      const meOdd = myQ != null && myQ !== g.q, deal = oddFx.deal !== rk;
      oddFx.deal = rk;
      wrap.append(h("div", { class: "panel" }, timerLine(head + " · ناقشوا", g.left),
        h("p", { class: "rg-head" }, "السؤال الأصلي كان:"), h("p", { class: "rg-q" }, g.q),
        myQ != null ? h("p", { class: "odd-me" + (meOdd ? " bad" : "") }, meOdd ? "😈 سؤالك كان غير: «" + myQ + "». أنت الدخيل! دافع عن جوابك." : "👍 سؤالك نفسه. دوّر على اللي جوابه ما يركب.") : null,
        J.oddCards(rows(), { deal }),
        h("p", { class: "muted", style: "margin:0" }, "يمكن فيه دخيل… ويمكن ما فيه!")), skip("خلاص، صوّتوا"));
    } else if (g.stage === "vote") {
      const myV = oddPick.r === rk ? oddPick.to : undefined, done = g.voted.includes(pid) || myV !== undefined, can = inR && !done;
      const cast = (to) => { oddPick = { r: rk, to }; send({ k: "odvote", to: to == null ? "none" : to }); render(); };
      wrap.append(h("div", { class: "panel" }, timerLine(head + " · مين الدخيل؟", g.left),
        h("p", { class: "muted", style: "margin:0" }, "السؤال الأصلي: " + g.q),
        J.oddCards(rows(), { pick: myV, self: pid, locked: !can, onPick: cast }),
        h("button", { class: "odd-none", type: "button", "aria-pressed": myV === null ? "true" : "false", disabled: !can || null, onclick: () => cast(null) }, "🤷 ما فيه دخيل، كلنا نفس السؤال"),
        h("p", { class: "muted", style: "margin:0" }, done ? "وصل صوتك. استنوا الباقين." : inR ? "اضغط على اللي تشك فيه." : "تتفرج على التصويت."), nameChips(g.voted)), skip("اكشفوا الدخيل"));
    } else if (g.stage === "reveal") {
      const R2 = g.reveal, last = g.round >= g.total, seen = oddFx.shown === rk;
      const vmap = new Map(), noneBy = [];
      R2.votes.forEach(({ v, to }) => { if (to == null) noneBy.push(nameOf(v)); else { if (!vmap.has(to)) vmap.set(to, []); vmap.get(to).push(nameOf(v)); } });
      const gains = Object.entries(R2.pts).filter(([, n]) => n > 0).map(([p, n]) => ({ n: nameOf(p), g: n }));
      if (!seen) {
        oddFx.shown = rk;
        const my = R2.pts[pid] || 0;
        setTimeout(() => { if (my >= 200) { sfx.win(); J.confetti(); } else if (my > 0) sfx.good(); else if (inR) sfx.bad(); }, 1500);
      }
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head),
        J.oddVerdict({ name: R2.odd == null ? null : nameOf(R2.odd), oddQ: R2.oddQ, caught: R2.caught, seen }),
        h("div", { class: "odd-after" + (seen ? " seen" : "") },
          J.oddCards(rows(), { votes: vmap, odd: R2.odd }),
          noneBy.length ? h("p", { class: "muted", style: "margin:0" }, "قالوا ما فيه دخيل: " + noneBy.join("، ")) : null,
          h("div", { class: "rg-done" }, gains.length ? gains.map((x) => h("span", { class: "ok" }, x.n + " ", h("b", { dir: "ltr" }, "+" + x.g))) : h("span", {}, "محد كسب هالجولة")),
          isOwner() ? h("button", { class: "btn btn-gold", type: "button", style: "justify-self:start", onclick: () => send({ k: "odnext" }) }, last ? "شوف النتيجة" : "الجولة الجاية") : h("p", { class: "muted" }, "المضيف يبدأ الجولة الجاية."))));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- تقاسم ولا تخون؟ ---------- */
  // قرار كل واحد وتوقع كل واحد يبقون عند صاحب الغرفة لين الكشف. الكل يشوف بس مين قفّل قراره ومين توقع.
  const SPLIT_DEF = { id: "split", name: "تقاسم ولا تخون؟" };
  const SP_Q = J.SPLIT_Q * 1000, SP_TALK = J.SPLIT_TALK * 1000, SP_LAST = 20000, SP_FIN = J.SPLIT_FTALK * 1000, SP_VS = 4500;
  MAKERS.split = function () {
    const ids = R.cats.length ? R.cats : J.selectedIds(), ps0 = roomPlayers();
    const g = { id: "split", gid: Date.now().toString(36), stage: "intro", round: 0, total: 1, pair: null, names: {}, rep: null, grudge: null, pot: 0, q: null, qlock: null, picked: [], bet: [], reveal: null, tot: {}, fps: [], fpot: 0, fin: null, endsAt: null, turnTeam: null };
    R.game = g;
    let mc = null, qn = 0, ch = {}, bets = {}, fch = {}, bag = [];
    const hist = [];
    const nameOf = (p) => { if (!g.names[p]) g.names[p] = pname(p); return g.names[p]; };
    const live = (p) => R.players[p] && R.players[p].on;
    const gain = (p, n) => { if (!n) return; g.tot[p] = (g.tot[p] || 0) + n; addScore(teamOf(p), n); };
    const deciding = () => g.stage === "talk" || g.stage === "last";
    const pairDone = () => g.pair.every((p) => ch[p] || !live(p));
    ps0.forEach((p) => { nameOf(p); g.tot[p] = 0; });
    function round() {
      clearTimers();
      const ps = roomPlayers();
      if (ps.length < 2) return finish();
      g.round++;
      bag = bag.filter((p) => ps.includes(p));
      g.pair = J.splitPair(bag, ps, teamOf);
      ps.forEach((p) => { nameOf(p); if (g.tot[p] == null) g.tot[p] = 0; });
      g.rep = g.pair.map((p) => J.splitRep(hist, p));
      g.grudge = J.splitGrudge(hist, g.pair[0], g.pair[1]);
      ch = {}; bets = {};
      Object.assign(g, { pot: J.splitBase(g.round), q: null, qlock: null, picked: [], bet: [], reveal: null, stage: "vs", endsAt: null });
      later(SP_VS, () => ask(0)); broadcast();
    }
    function ask(k) {
      clearTimers();
      mc = J.drawMC(ids, k + 1, null, "split") || J.mathMC();
      qn++;
      g.q = { q: mc.q, opts: mc.opts, k, add: J.SPLIT_ADD[k], n: qn };
      Object.assign(g, { qlock: null, stage: "build", endsAt: Date.now() + SP_Q });
      later(SP_Q, () => lockQ(null, null)); broadcast();
    }
    function lockQ(i, by) {
      if (g.stage !== "build" || g.qlock) return;
      clearTimers();
      const ok = i === mc.ci;
      if (ok) g.pot += g.q.add;
      g.qlock = { i, ok, ci: mc.ci, a: mc.a, by: by ? nameOf(by) : "" };
      g.endsAt = null; broadcast();
      later(1900, () => (g.q.k < 2 ? ask(g.q.k + 1) : toTalk()));
    }
    function toTalk() { clearTimers(); Object.assign(g, { q: null, qlock: null, stage: "talk", endsAt: Date.now() + SP_TALK }); later(SP_TALK, toLast); broadcast(); }
    function toLast() {
      if (g.stage !== "talk") return;
      clearTimers();
      if (pairDone()) return reveal();
      Object.assign(g, { stage: "last", endsAt: Date.now() + SP_LAST }); later(SP_LAST, reveal); broadcast();
    }
    function check() { if (pairDone() && roomPlayers().filter((p) => !g.pair.includes(p)).every((p) => bets[p])) reveal(); else broadcast(); }
    function reveal() {
      if (!deciding()) return;
      clearTimers();
      const a = ch[g.pair[0]] || "s", b = ch[g.pair[1]] || "s";
      const list = Object.keys(bets).map((k) => ({ k, v: bets[k] }));
      const r = J.splitGrade(g.pair, a, b, g.pot, list);
      Object.keys(r.pts).forEach((p) => gain(p, r.pts[p]));
      hist.push({ p: g.pair.slice(), c: [a, b], kind: r.kind, r: g.round });
      g.reveal = { a, b, kind: r.kind, pts: r.pts, bets: list, auto: g.pair.filter((p) => !ch[p]) };
      Object.assign(g, { stage: "reveal", endsAt: null }); broadcast();
    }
    function toFinal() {
      clearTimers();
      const ps = roomPlayers();
      if (ps.length < 2) return finish();
      ps.forEach(nameOf); fch = {};
      Object.assign(g, { stage: "final", fps: ps, pair: null, picked: [], fin: null, fpot: J.SPLIT_FIN * ps.length, endsAt: Date.now() + SP_FIN });
      later(SP_FIN, finReveal); broadcast();
    }
    function finReveal() {
      if (g.stage !== "final") return;
      clearTimers();
      const c = {};
      g.fps.forEach((p) => (c[p] = fch[p] || "s"));
      const r = J.splitFinal(g.fps, c, g.fpot);
      Object.keys(r.pts).forEach((p) => gain(p, r.pts[p]));
      g.fin = { ch: c, kind: r.kind, traitors: r.traitors, pts: r.pts, auto: g.fps.filter((p) => !fch[p]) };
      Object.assign(g, { stage: "freveal", endsAt: null }); broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "spnext" && owner) {
          if (g.stage === "intro") round();
          else if (g.stage === "reveal") { if (g.round >= g.total) toFinal(); else round(); }
          else if (g.stage === "freveal") finish();
        } else if (a.k === "spans" && g.stage === "build" && !g.qlock && g.pair.includes(p) && a.n === g.q.n && Number.isInteger(a.i) && a.i >= 0 && a.i < g.q.opts.length) lockQ(a.i, p);
        else if (a.k === "spc" && deciding() && g.pair.includes(p) && !ch[p] && (a.c === "s" || a.c === "t")) { ch[p] = a.c; g.picked.push(p); check(); }
        else if (a.k === "spb" && deciding() && !g.pair.includes(p) && inGame(teamOf(p)) && ["share", "t0", "t1", "burn"].includes(a.v)) { bets[p] = a.v; if (!g.bet.includes(p)) g.bet.push(p); check(); }
        else if (a.k === "spf" && g.stage === "final" && g.fps.includes(p) && !fch[p] && (a.c === "s" || a.c === "t")) {
          fch[p] = a.c; g.picked.push(p);
          if (g.fps.every((x) => fch[x] || !live(x))) finReveal(); else broadcast();
        } else if (a.k === "spskip" && owner) { if (g.stage === "talk") toLast(); else if (g.stage === "last") reveal(); else if (g.stage === "final") finReveal(); }
      }
    };
  };
  let spSel = { k: "", c: null }, spMine = { k: "", c: null }, spBet = { k: "", v: null }, spFx = { q: "", shown: "", fin: "" };
  VIEWS.split = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), rk = g.gid + ":" + g.round, fk = g.gid + ":fin";
    const nm = (p) => g.names[p] || (V.players[p] || {}).name || "";
    const you = (p) => nm(p) + (p === pid ? " (أنت)" : "");
    const amIn = inGame(myTeam()), inPair = !!g.pair && g.pair.includes(pid);
    const head = g.stage === "final" || g.stage === "freveal" ? "الختام: الكل ضد الكل" : "المواجهة";
    const skip = (txt) => (isOwner() ? h("button", { class: "btn btn-soft btn-sm", type: "button", style: "align-self:flex-start", onclick: () => send({ k: "spskip" }) }, txt) : "");
    const vs = () => J.splitVs({ n: you(g.pair[0]), rep: g.rep[0] }, { n: you(g.pair[1]), rep: g.rep[1] });
    const grudge = () => (g.grudge ? h("p", { class: "sp-grudge" }, "🔥 ثأر! آخر مرة تواجهوا: خيانة من " + nm(g.grudge.by) + ".") : null);
    const board = () => J.splitBoard(Object.keys(g.tot).map((p) => ({ n: you(p), s: g.tot[p] })));
    const gainsEl = (pts) => { const gs = Object.keys(pts).filter((p) => pts[p] > 0); return h("div", { class: "rg-done" }, gs.length ? gs.map((p) => h("span", { class: "ok" }, nm(p) + " ", h("b", { dir: "ltr" }, "+" + pts[p]))) : h("span", {}, "محد كسب هالجولة")); };
    const nextBtn = (txt) => (isOwner() ? h("button", { class: "btn btn-gold", type: "button", style: "justify-self:start", onclick: () => send({ k: "spnext" }) }, txt) : h("p", { class: "muted", style: "margin:0" }, "المضيف يكمل."));
    const lockBtn = (sel, k, key) => h("button", { class: "btn btn-gold", type: "button", disabled: !sel || null, onclick: () => { spMine = { k: key, c: sel }; send({ k, c: sel }); } }, sel ? "قفّل قراري 🔒" : "اختار أول");
    if (g.stage === "intro") {
      wrap.append(introPanel(SPLIT_DEF, ["يطلع اثنين بالقرعة، يجاوبون 3 أسئلة مع بعض، وكل جواب صح يكبّر الكنز.", "بعدين يتفاوضون قدام الكل، وكل واحد يقرر من جواله بالسر: 🤝 أقاسم ولا 🗡️ آخذ الكل.", "🤝🤝 نص نص · 🗡️🤝 الخاين ياخذ الكل · 🗡️🗡️ الكنز يحترق 🔥", "الباقين يتوقعون وش بيصير (" + J.plusTxt(J.SPLIT_BET) + " للتوقع الصح). وآخر شي: الكل ضد الكل على كنز كبير."], "ابدأ", "spnext"));
    } else if (g.stage === "vs") {
      wrap.append(h("div", { class: "panel sp-center" }, h("p", { class: "rg-head" }, head),
        h("p", { class: "muted", style: "margin:0;font-weight:700" }, "المواجهة"), vs(), grudge(),
        J.splitPotEl(g.pot, { label: "الكنز يبدأ من" }),
        h("p", { style: "margin:0" }, inPair ? "جاوبوا 3 أسئلة مع بعض، وأول ضغطة منكم تنحسب. وبعدين… كل واحد يقرر لحاله 😏" : "يجاوبون 3 أسئلة مع بعض عشان يكبّرون الكنز، وبعدين تتوقعون وش بيصير.")));
    } else if (g.stage === "build") {
      const q = g.q, lk = g.qlock, can = inPair && !lk, qk = g.gid + ":" + q.n, fresh = lk && spFx.q !== qk;
      if (fresh) { spFx.q = qk; lk.ok ? sfx.good() : sfx.bad(); }
      const opts = h("div", { class: "opts" }, q.opts.map((o, i) => {
        let cls = "opt";
        if (lk) { if (i === lk.ci) cls += " correct"; else if (i === lk.i) cls += " wrong"; }
        return h("button", { class: cls, type: "button", disabled: !can || null, onclick: () => send({ k: "spans", i, n: q.n }) }, o);
      }));
      const by = lk && lk.by ? " (" + lk.by + ")" : "";
      wrap.append(h("div", { class: "panel" }, timerLine(head + " · " + nm(g.pair[0]) + " و" + nm(g.pair[1]), lk ? null : g.left),
        J.splitPotEl(g.pot, { bump: fresh && lk.ok }),
        h("p", { class: "sp-add" + (q.k === 2 ? " gold" : "") }, q.k === 2 ? "⭐ سؤال الذهب: جوابه الصح " + J.plusTxt(q.add) : "سؤال " + (q.k + 1) + " من 3 · جوابه الصح " + J.plusTxt(q.add)),
        h("p", { class: "q-text", style: "margin:0" }, q.q), opts,
        h("p", { class: "feed" + (lk ? (lk.ok ? " ok" : " bad") : "") }, lk ? (lk.ok ? "صح" + by + "! الكنز صار " + g.pot : (lk.i == null ? "خلص الوقت. " : "غلط" + by + ". ") + "الإجابة: " + lk.a)
          : inPair ? "جاوبوا مع بعض. أول ضغطة منكم تنحسب!" : "تتفرج: يجمعون الكنز.")));
    } else if (g.stage === "talk" || g.stage === "last") {
      const locked = g.picked.includes(pid), sel = spSel.k === rk ? spSel.c : null, mine = spMine.k === rk ? spMine.c : null;
      const panel = h("div", { class: "panel" }, timerLine(head + (g.stage === "last" ? " · آخر فرصة للقرار!" : " · فاوضوا"), g.left), vs(), grudge(), J.splitPotEl(g.pot, { big: true }));
      if (inPair) {
        panel.append(h("p", { class: "odd-me" }, locked ? "🔒 قفلت قرارك. محد يدري وش اخترت." : "قرارك بالسر. فاوض براحتك، وقفّل قرارك قبل يخلص الوقت."),
          J.splitChoice(locked ? mine : sel, (c) => { spSel = { k: rk, c }; render(); }, locked));
        if (!locked) panel.append(lockBtn(sel, "spc", rk));
      } else if (amIn) {
        const myBet = spBet.k === rk ? spBet.v : null;
        panel.append(h("p", { class: "rg-head" }, "وش تتوقع بيصير؟ (" + J.plusTxt(J.SPLIT_BET) + " لو صاب توقعك، وتقدر تغيّره)"),
          J.splitBets(J.splitBetOpts(nm(g.pair[0]), nm(g.pair[1])), myBet, (v) => { spBet = { k: rk, v }; send({ k: "spb", v }); render(); }));
      } else panel.append(h("p", { class: "muted" }, "تتفرج على المواجهة."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "قفّلوا قرارهم: " + g.picked.length + " من 2"), g.picked.length ? nameChips(g.picked) : null,
        h("p", { class: "muted", style: "margin:0" }, "توقّعوا: " + g.bet.length), g.bet.length ? nameChips(g.bet) : null);
      wrap.append(panel, skip(g.stage === "last" ? "اكشفوا الحين" : "خلاص، قرروا"));
    } else if (g.stage === "reveal") {
      const R2 = g.reveal, seen = spFx.shown === rk, at = J.splitAt(2, true), [a, b2] = g.pair;
      const traitor = R2.kind === "t0" ? a : R2.kind === "t1" ? b2 : null;
      if (!seen) { spFx.shown = rk; J.splitFx(R2.kind, traitor === pid ? "win" : null, at, body()); }
      const v = R2.kind === "share" ? ["ok", "تقاسموا! 🤝", "كل واحد " + J.plusTxt(R2.pts[a])] : R2.kind === "burn" ? ["burn", "الكنز احترق! 🔥", "الثنين خانوا، ومحد ياخذ شي."] : ["bad", "خيانة! 🗡️", "الكنز كله (" + R2.pts[traitor] + ") راح لـ" + nm(traitor)];
      let me = null;
      if (inPair) {
        const myC = pid === a ? R2.a : R2.b, oC = pid === a ? R2.b : R2.a;
        me = myC === "s" && oC === "s" ? ["", "🤝 قاسمت وقاسمك. " + J.plusTxt(R2.pts[pid])] : myC === "t" && oC === "s" ? ["", "😈 أخذت الكنز كله! " + J.plusTxt(R2.pts[pid])] : myC === "s" ? ["bad", "💔 قاسمت… وانطعنت. ولا شي."] : ["bad", "🔥 خنت، بس ما كنت لحالك. احترق الكنز."];
      } else {
        const mb = R2.bets.find((x) => x.k === pid);
        if (mb) me = mb.v === R2.kind ? ["", "🎯 صاب توقعك! " + J.plusTxt(J.SPLIT_BET)] : ["bad", "توقعك ما صاب."];
      }
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head),
        J.splitCards([{ n: you(a), c: R2.a }, { n: you(b2), c: R2.b }], { seen, together: true }),
        J.splitVerdict(v[0], v[1], v[2], at, seen),
        h("div", { class: "sp-after" + (seen ? " seen" : ""), style: "--d2:" + (at + 0.9).toFixed(2) + "s" },
          me ? h("p", { class: "odd-me" + (me[0] ? " bad" : "") }, me[1]) : null,
          R2.auto.length ? h("p", { class: "muted", style: "margin:0" }, "بدون قرار (انحسب تقاسم): " + R2.auto.map(nm).join("، ")) : null,
          R2.bets.length ? J.splitBetRes(J.splitBetOpts(nm(a), nm(b2)), R2.bets, R2.kind, nm) : null,
          gainsEl(R2.pts), h("p", { class: "rg-head" }, "النقاط"), board(),
          nextBtn(g.round >= g.total ? "الختام: الكل ضد الكل ←" : "الجولة الجاية"))));
    } else if (g.stage === "final") {
      const inF = g.fps.includes(pid), locked = g.picked.includes(pid), sel = spSel.k === fk ? spSel.c : null, mine = spMine.k === fk ? spMine.c : null;
      const each = Math.floor(g.fpot / g.fps.length / 10) * 10;
      const panel = h("div", { class: "panel" }, timerLine(head, g.left), J.splitPotEl(g.fpot, { big: true, label: "الكنز الكبير" }),
        h("ul", { class: "sp-rules" }, h("li", {}, "🤝 الكل قاسم: كل واحد " + J.plusTxt(each)), h("li", {}, "🗡️ خان واحد بس: ياخذ الكنز كله"), h("li", {}, "🔥 خان اثنين أو أكثر: يحترق، ومحد ياخذ شي")),
        h("p", { class: "rg-head" }, "النقاط قبل الختام"), board());
      if (inF) {
        panel.append(h("p", { class: "odd-me" }, locked ? "🔒 قفلت قرارك. استنوا الباقين." : "فاوضوا: مين يثق بمين؟ وقفّل قرارك بالسر."),
          J.splitChoice(locked ? mine : sel, (c) => { spSel = { k: fk, c }; render(); }, locked, true));
        if (!locked) panel.append(lockBtn(sel, "spf", fk));
      } else panel.append(h("p", { class: "muted" }, "تتفرج على الختام."));
      panel.append(h("p", { class: "muted", style: "margin:0" }, "قفّلوا: " + g.picked.length + " من " + g.fps.length), g.picked.length ? nameChips(g.picked) : null);
      wrap.append(panel, skip("اكشفوا الحين"));
    } else if (g.stage === "freveal") {
      const F = g.fin, seen = spFx.fin === fk, at = J.splitAt(g.fps.length, false);
      if (!seen) { spFx.fin = fk; J.splitFx(F.kind === "one" ? "t0" : F.kind, F.kind === "one" && F.traitors[0] === pid ? "win" : null, at, body()); }
      const v = F.kind === "share" ? ["ok", "الكل قاسم! 🤝", "كل واحد " + J.plusTxt(F.pts[g.fps[0]])] : F.kind === "one" ? ["bad", "خيانة! 🗡️", "الكنز الكبير كله (" + g.fpot + ") راح لـ" + nm(F.traitors[0])] : ["burn", "الكنز احترق! 🔥", "خانوا " + F.traitors.length + ": " + F.traitors.map(nm).join("، ")];
      let me = null;
      if (g.fps.includes(pid)) {
        const c = F.ch[pid];
        me = F.kind === "share" ? ["", "🤝 الكل وفى. " + J.plusTxt(F.pts[pid])] : F.kind === "one" ? (c === "t" ? ["", "😈 خنت لحالك وأخذت الكنز كله! " + J.plusTxt(F.pts[pid])] : ["bad", "💔 انطعنت."]) : c === "t" ? ["bad", "🔥 خنت… بس ما كنت لحالك."] : ["bad", "🔥 قاسمت، بس غيرك خانوا واحترق الكنز."];
      }
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head),
        J.splitCards(g.fps.map((p) => ({ n: you(p), c: F.ch[p] })), { seen }),
        J.splitVerdict(v[0], v[1], v[2], at, seen),
        h("div", { class: "sp-after" + (seen ? " seen" : ""), style: "--d2:" + (at + 0.9).toFixed(2) + "s" },
          me ? h("p", { class: "odd-me" + (me[0] ? " bad" : "") }, me[1]) : null,
          F.auto.length ? h("p", { class: "muted", style: "margin:0" }, "بدون قرار (انحسب تقاسم): " + F.auto.map(nm).join("، ")) : null,
          h("p", { class: "rg-head" }, "النقاط النهائية"), board(), nextBtn("شوف النتيجة"))));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- قضية جَمعة ---------- */
  const CASE_PTS = [300, 200, 100];
  MAKERS.case = function () {
    const all = window.CASES || [];
    let left = all.map((_, i) => i).filter((i) => !store.get("casesPlayed", []).includes(i));
    if (!left.length) { left = all.map((_, i) => i); store.set("casesPlayed", []); }
    const ci = left[Math.floor(Math.random() * left.length)];
    store.set("casesPlayed", [...store.get("casesPlayed", []), ci]);
    const C = all[ci];
    const g = { id: "case", stage: "intro", title: C.title, intro: C.intro, suspects: C.suspects, clues: [], level: 0, accused: [], reveal: null, endsAt: null, turnTeam: null };
    R.game = g;
    const acc = {};
    function reveal() {
      clearTimers();
      const rows = Object.entries(acc).map(([p, o]) => { const ok = o.s === C.culprit; if (ok) addScore(teamOf(p), CASE_PTS[o.lv - 1]); return { n: pname(p), s: o.s, lv: o.lv, ok }; });
      g.reveal = { culprit: C.culprit, why: C.why, rows }; g.stage = "reveal"; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner;
        if (a.k === "csnext" && owner) {
          if (g.stage === "intro" || (g.stage === "clues" && g.level < C.clues.length)) { g.level++; g.clues = C.clues.slice(0, g.level); g.stage = "clues"; broadcast(); }
          else if (g.stage === "clues") reveal();
          else if (g.stage === "reveal") finish();
        } else if (a.k === "csacc" && g.stage === "clues" && inGame(teamOf(p)) && !acc[p] && Number.isInteger(a.s) && a.s >= 0 && a.s < C.suspects.length) {
          acc[p] = { s: a.s, lv: g.level }; g.accused.push(p); broadcast();
        }
      }
    };
  };
  let caseSel = { k: "", s: null }, caseMine = { k: "", s: null };
  VIEWS.case = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), ck = V.code + g.title, amIn = inGame(myTeam());
    if (caseSel.k !== ck) caseSel = { k: ck, s: null };
    const did = g.accused.includes(pid), mineS = caseMine.k === ck ? caseMine.s : null;
    const stageBar = h("span", { class: "case-stage", "aria-label": "المرحلة " + g.level + " من 3" }, [1, 2, 3].map((i) => h("i", { class: i <= g.level ? "on" : "" })));
    const sus = (onPick) => h("div", { class: "case-sus" }, g.suspects.map((s, i) => {
      let cls = "";
      if (g.stage === "reveal" && i === g.reveal.culprit) cls = "culprit"; else if (mineS === i || caseSel.s === i) cls = "mine";
      return h("button", { class: cls, type: "button", disabled: !onPick || null, onclick: onPick ? () => onPick(i) : null }, h("b", {}, s.n), h("small", {}, s.d));
    }));
    if (g.stage === "intro") {
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, "قضية جَمعة"), h("h2", { class: "big-msg", style: "margin:0" }, g.title),
        h("p", { class: "case-intro" }, g.intro), h("h3", { style: "font-size:1.2rem" }, "المشتبهين"), sus(null),
        h("p", { class: "muted", style: "margin:0" }, "الأدلة تنكشف على 3 مراحل، وتتهم مرة وحدة بس. الاتهام الصح: +300 بالمرحلة الأولى، +200 بالثانية، +100 بالثالثة."),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "csnext" }) }, "اكشف أول الأدلة") : h("p", { class: "muted" }, "استنوا المضيف يكشف الأدلة.")));
    } else if (g.stage === "clues") {
      const clueList = h("ul", { class: "case-clues" });
      g.clues.forEach((st, si) => st.forEach((c) => clueList.append(h("li", { class: si === g.level - 1 ? "new" : "" }, c))));
      const canAcc = amIn && !did;
      const panel = h("div", { class: "panel" }, h("div", { class: "q-row", style: "justify-content:space-between;align-items:center" }, h("p", { class: "rg-head" }, g.title + " · المرحلة " + g.level + " من 3"), stageBar),
        h("details", {}, h("summary", { class: "muted", style: "cursor:pointer;font-weight:700" }, "القصة"), h("p", { class: "case-intro" }, g.intro)),
        h("h3", { style: "font-size:1.2rem" }, "الأدلة"), clueList,
        h("h3", { style: "font-size:1.2rem" }, did ? "اتهامك" : canAcc ? "مين المذنب؟" : "المشتبهين"),
        sus(canAcc ? (i) => { caseSel.s = i; render(); } : null));
      if (canAcc && caseSel.s != null) panel.append(h("button", { class: "btn btn-gold", type: "button", onclick: () => { caseMine = { k: ck, s: caseSel.s }; send({ k: "csacc", s: caseSel.s }); } }, "أتهم " + g.suspects[caseSel.s].n + " (+" + CASE_PTS[g.level - 1] + " لو صح)"));
      panel.append(h("p", { class: "muted", style: "margin:0" }, did ? "اتهمت" + (mineS != null ? " " + g.suspects[mineS].n : "") + ". الحقيقة تنكشف آخر شي." : canAcc ? "اتهم الحين، أو استنَ أدلة أكثر ونقاط أقل." : "تتفرج على القضية."),
        h("p", { class: "muted", style: "margin:0" }, "اتهموا: " + g.accused.length), nameChips(g.accused));
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft", type: "button", style: "justify-self:start", onclick: () => send({ k: "csnext" }) }, g.level < 3 ? "اكشف المرحلة " + (g.level + 1) : "اكشف المذنب"));
    } else if (g.stage === "reveal") {
      const R2 = g.reveal;
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, g.title + " · الحقيقة"),
        h("h2", { class: "big-msg", style: "margin:0" }, "المذنب: " + g.suspects[R2.culprit].n), sus(null),
        h("p", { class: "case-intro" }, R2.why),
        R2.rows.length ? h("div", { class: "rg-done" }, R2.rows.map((r) => h("span", { class: r.ok ? "ok" : "" }, r.n + ": " + g.suspects[r.s].n + (r.ok ? " +" + CASE_PTS[r.lv - 1] : "")))) : h("p", { class: "muted" }, "محد اتهم أحد!"),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "csnext" }) }, "شوف النتيجة") : h("p", { class: "muted" }, "المضيف يكمل.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- ركّز معي ---------- */
  const ST_READ = J.STORY_READ * 1000, ST_ANS = 90000, ST_ROUNDS = 1;
  MAKERS.story = function () {
    const g = { id: "story", stage: "intro", round: 0, total: ST_ROUNDS, pub: null, ready: [], done: [], reveal: null, endsAt: null, turnTeam: null };
    R.game = g;
    let key = null, ans = {};
    function round() {
      clearTimers();
      const b = J.storyBuild(J.storyDeal()); key = b.key; ans = {};
      g.round++; Object.assign(g, { pub: b.pub, ready: [], done: [], reveal: null, stage: "play", endsAt: Date.now() + ST_READ + ST_ANS });
      later(ST_READ + ST_ANS, reveal); broadcast();
    }
    function reveal() {
      if (g.stage !== "play") return; clearTimers();
      const rows = roomPlayers().map((p) => {
        const ok = J.storyGrade(key, ans[p]), pts = ans[p] ? J.storyPts(ok) : 0;
        if (pts) addScore(teamOf(p), pts);
        return { p, n: pname(p), ok, pts, did: !!ans[p] };
      });
      g.reveal = { key, rows, ans }; g.stage = "review"; g.endsAt = null; broadcast();
    }
    return {
      act(p, a) {
        const owner = p === R.owner, inT = inGame(teamOf(p));
        if (a.k === "stnext" && owner && (g.stage === "intro" || g.stage === "review")) { if (g.round >= g.total) finish(); else round(); }
        else if (a.k === "stready" && g.stage === "play" && inT && !g.ready.includes(p)) { g.ready.push(p); broadcast(); }
        else if (a.k === "stans" && g.stage === "play" && inT && !ans[p] && Array.isArray(a.a) && a.a.length === 3) {
          ans[p] = [a.a[0], a.a[1], Array.isArray(a.a[2]) ? a.a[2].slice(0, 4) : null];
          if (!g.ready.includes(p)) g.ready.push(p);
          g.done.push(p);
          if (roomPlayers().every((x) => ans[x])) reveal(); else broadcast();
        } else if (a.k === "stskip" && owner && g.stage === "play") reveal();
      }
    };
  };
  let stLocal = { k: "", q: false, sent: false, ls: null, tm: 0 };
  VIEWS.story = function (b, g) {
    const wrap = h("div", { class: "rg-wrap" }), amIn = inGame(myTeam()), rk = V.gid + ":" + g.round;
    const head = "ركّز معي";
    if (stLocal.k !== rk) { clearTimeout(stLocal.tm); stLocal = { k: rk, q: false, sent: false, ls: { i: 0, ans: [], ord: [] }, tm: 0 }; }
    const chips = () => h("div", { class: "rg-done" }, V.order.filter((p) => V.players[p].on && inGame(V.players[p].team)).map((p) =>
      h("span", { class: g.done.includes(p) ? "ok" : "" }, V.players[p].name + (g.done.includes(p) ? " ✓" : g.ready.includes(p) ? " · يجاوب" : " · يقرأ"))));
    if (g.stage === "intro") {
      wrap.append(introPanel({ id: "story", name: "ركّز معي" }, ["قصة من كتب التراث، وعندكم 3 دقائق تقرونها.", "بعدها تختفي وتجي 3 أسئلة: تفصيلة، وش اللي ما صار، ورتّب الأحداث.", "كل صح +100، والثلاثة كلها +50."], "ورّونا القصة", "stnext"));
    } else if (g.stage === "play") {
      const forced = g.left <= ST_ANS, done = stLocal.sent || g.done.includes(pid);
      const panel = h("div", { class: "panel" });
      if (amIn && !done && !stLocal.q && !forced) {
        clearTimeout(stLocal.tm); stLocal.tm = setTimeout(render, Math.max(0, g.left - ST_ANS) + 60);
        panel.append(timerLine(head + " · وقت القراءة", g.left - ST_ANS, true),
          h("div", {}, h("p", { class: "rg-head" }, g.pub.g), h("h2", { class: "big-msg", style: "margin:0" }, g.pub.t)),
          J.storyText(g.pub, false),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => { stLocal.q = true; send({ k: "stready" }); render(); } }, "خلصت، ودّني للأسئلة ←"),
          h("p", { class: "muted", style: "margin:0" }, "إذا رحت للأسئلة ما تقدر ترجع للقصة."));
      } else if (amIn && !done) {
        if (!stLocal.q) { stLocal.q = true; send({ k: "stready" }); }
        panel.append(timerLine(head + " · الأسئلة", g.left, true),
          J.storyQ(g.pub, stLocal.ls, render, (a) => { stLocal.sent = true; send({ k: "stans", a }); render(); }));
      } else {
        panel.append(timerLine(head, g.left, true), h("p", { class: "rg-q", style: "font-size:1.4rem" }, amIn ? "وصلت إجاباتك. استنوا الباقين." : "تتفرج على هالقصة."));
        if (!amIn) panel.append(J.storyText(g.pub, false));
      }
      panel.append(chips());
      wrap.append(panel);
      if (isOwner()) wrap.append(h("button", { class: "btn btn-soft btn-sm", type: "button", style: "justify-self:start", onclick: () => send({ k: "stskip" }) }, "كفاية، اكشفوا الأجوبة"));
    } else if (g.stage === "review") {
      const R2 = g.reveal, last = g.round >= g.total, mine = R2.ans[pid] || null;
      const myRow = R2.rows.find((r) => r.p === pid);
      wrap.append(h("div", { class: "panel" }, h("p", { class: "rg-head" }, head + " · الأجوبة"),
        myRow ? h("p", { class: "big-msg", style: "margin:0;font-size:1.5rem" }, myRow.did ? (myRow.ok.filter(Boolean).length + " من 3 صح · +" + myRow.pts) : "ما لحقت تجاوب") : null,
        J.storyReview(g.pub, R2.key, mine),
        h("div", { class: "rg-done" }, R2.rows.map((r) => h("span", { class: r.pts ? "ok" : "" }, r.n + ": " + (r.did ? r.ok.map((x) => (x ? "✓" : "✕")).join("") + " +" + r.pts : "ما جاوب")))),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "stnext" }) }, last ? "شوف النتيجة" : "القصة الجاية") : h("p", { class: "muted" }, "المضيف يبدأ القصة الجاية.")));
    }
    b.append(wrap, ownerBar());
  };

  let miniRun = { key: null, el: null, run: null, sent: null };
  VIEWS.mini = function (b, g) {
    const M = window.MINI, d = g.ch ? M.get(g.ch) : null, mt = myTeam();
    const key = V.gid + g.round + "|" + pid, amIn = g.team[pid] !== undefined;
    if (g.stage !== "play" && miniRun.run) { miniRun.run.stop(); miniRun = { key: null, el: null, run: null, sent: null }; }
    const wrap = h("div", { style: "max-width:640px;margin-inline:auto;display:grid;gap:16px" });
    if (g.stage === "pick") {
      if (isOwner()) {
        const grid = h("div", { class: "mini-grid" });
        M.LIST.forEach((m) => grid.append(h("button", { class: "mini-card", type: "button", style: `--mc:${m.c}`, onclick: () => send({ k: "mpick", id: m.id }) },
          h("span", { class: "mi", html: M.icon(m.id, 24) }), h("span", { class: "tag" }, m.unit), h("h3", {}, m.name), h("p", {}, m.rule))));
        grid.append(h("button", { class: "mini-card rand", type: "button", onclick: () => send({ k: "mpick", id: "random" }) }, h("h3", {}, "🎲 عشوائي"), h("p", {}, "خل الحظ يختار")));
        wrap.append(h("div", {}, h("h2", { style: "font-size:1.8rem" }, "اختر التحدي"), h("p", { class: "muted" }, "الكل يلعب بنفس الوقت. أفضل نتيجة بكل فريق تنحسب، والأفضل ياخذ 200.")), grid);
      } else wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" }, h("p", { class: "big-msg" }, "استعدوا..."), h("p", { class: "muted" }, "المضيف يختار التحدي الجاي.")));
    } else if (g.stage === "intro") {
      wrap.append(h("div", { class: "panel", style: `text-align:center;align-items:center;--c:${d.c}` },
        h("span", { class: "g-ic", style: `--c:${d.c};width:64px;height:64px`, html: M.icon(d.id, 34) }),
        h("h2", { class: "big-msg", style: "margin:0" }, d.name),
        h("p", { style: "font-size:1.05rem" }, d.rule),
        h("p", { class: "muted" }, d.unit + " · أفضل لاعب في كل فريق يمثّله"),
        h("p", { style: "font-weight:700" }, "يبدأ بعد ", leftEl(g.left)),
        amIn ? null : h("p", { class: "muted" }, "أنت تتفرج هالجولة.")));
    } else if (g.stage === "play") {
      const mineDone = g.scores[pid] !== undefined || (miniRun.key === key && miniRun.sent);
      if (amIn && !mineDone) {
        if (miniRun.key !== key) {
          const el = h("div", { class: "mg-host" });
          miniRun = { key, el, run: null, sent: null };
          miniRun.run = M.run(g.ch, el, g.seed, (s, label) => { miniRun.sent = { s, label }; send({ k: "mscore", s, label }); });
        }
        wrap.append(miniRun.el);
      } else {
        const done = Object.keys(g.team).filter((p) => g.scores[p] !== undefined).length;
        const mine = g.labels[pid] || (miniRun.sent && miniRun.sent.label);
        const list = h("div", { class: "mini-rows" });
        for (let i = 0; i < V.teamCount; i++) {
          const ps = Object.keys(g.team).filter((p) => g.team[p] === i);
          if (!ps.length) continue;
          list.append(h("div", { class: "mini-row", style: `--c:${tc(i)}` }, h("span", { class: "rk" }, ps.filter((p) => g.scores[p] !== undefined).length + "/" + ps.length),
            h("span", { class: "nm" }, tName(i), h("span", { class: "by" }, ps.map((p) => g.names[p] + (g.scores[p] !== undefined ? " ✓" : "")).join("، "))), h("span", {})));
        }
        wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
          mine ? h("div", { class: "mg-final", style: `--mc:${d.c}` }, h("span", { class: "muted" }, "نتيجتك"), h("strong", {}, mine)) : h("p", { class: "big-msg" }, d.name),
          h("p", { class: "muted" }, "خلّص " + done + " من " + Object.keys(g.team).length + ". ننتظر الباقين..."),
          h("p", { class: "muted", style: "font-size:.85rem" }, "ينتهي خلال ", leftEl(g.left))), list);
      }
    } else if (g.stage === "round") {
      const rows = g.rows || [];
      const ties = rows.filter((r) => r.win).length > 1;
      wrap.append(h("div", { class: "panel" },
        h("h2", { class: "big-msg", style: "margin:0" }, !rows.length ? "ما أحد لعب" : ties ? "تعادل!" : "الجولة لـ" + tName(rows[0].t)),
        h("p", { class: "muted" }, d.name + " · " + d.unit + " · الفايز ياخذ 200"),
        h("div", { class: "mini-rows" }, rows.map((r, k) => h("div", { class: "mini-row" + (r.win ? " win" : ""), style: `--c:${tc(r.t)}` },
          h("span", { class: "rk" }, r.win ? "👑" : k + 1), h("span", { class: "nm" }, tName(r.t), h("span", { class: "by" }, "أفضل نتيجة: " + r.by)), h("span", { class: "sc" }, r.label)))),
        g.single ? h("p", { class: "muted" }, "النتيجة النهائية بعد ثواني...") :
        isOwner() && g.mix ? h("button", { class: "btn btn-gold", type: "button", style: "justify-self:start", onclick: () => send({ k: "mixgo" }) }, g.r + 1 >= J.MIX_PLAN.length ? "شوف النتيجة" : "الجولة الجاية") :
        isOwner() ? h("div", { class: "q-row" },
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mback" }) }, "تحدي ثاني"),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => send({ k: "mpick", id: g.ch }) }, "🔁 إعادة"),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => send({ k: "mpick", id: "random" }) }, "🎲 عشوائي")) : h("p", { class: "muted" }, "المضيف يختار التحدي الجاي.")));
    }
    b.append(wrap, ownerBar());
  };

  /* ---------- الوحش: الغرفة كلها ضد وحش واحد. الرسمة والقواعد في boss.js ----------
     g.st حالة المعركة، g.c سؤال الجولة، g.sub الرسمة أو التحدي السريع (بنفس محركاتهم) */
  const B = window.BOSS;
  MAKERS.boss = function () {
    const max = B.unlocked();
    const g = { id: "boss", stage: "intro", cfg: { lv: max, hearts: store.get("bossHearts", 5), max }, st: null, kind: null, sabo: null, c: null, sub: null, fin: null, out: null, note: "", who: [], top: [], line: B.say("intro"), n: 0, endsAt: null, turnTeam: null };
    g.st = B.newFight(g.cfg.lv, g.cfg.hearts); R.game = g;
    let eng = null, picks = {}, t0 = 0, dmgOf = {};
    const can = (k) => k !== "draw" || roomPlayers().length >= 2;
    const go = (stage, line) => { g.stage = stage; g.n++; if (line) g.line = line; broadcast(); };
    function nextRound() {
      clearTimers(); eng = null; g.sub = null; g.c = null; g.out = null; g.endsAt = null;
      g.kind = can(g.st.next) && g.st.next ? g.st.next : B.drawKind(g.st, can);
      g.st.round++; g.sabo = B.sabotage(g.st, g.kind); g.fin = { ok: 0, n: 0 }; picks = {};
      later(4500, begin); go("roar", B.say(g.kind === "final" ? "final" : "roar"));
    }
    function begin() {
      if (g.kind === "mini") {
        const id = shuffle(window.MINI.LIST)[0].id;
        g.sub = { id: "mini", stage: "pick", ch: null, seed: 0, round: g.st.round, names: {}, team: {}, scores: {}, labels: {}, rows: null, endsAt: null };
        g.target = B.TARGET[id][B.mood(g.st)];
        g.stage = "mini"; g.n++;
        eng = miniEngine(g.sub, (parts) => {
          const right = parts.filter((p) => p in g.sub.scores && B.beats(id, g.sub.scores[p], g.target));
          settle(B.wins(right.length / Math.max(1, parts.length)), right, right.length + " من " + parts.length + " غلبوا رقم الوحش (" + B.targetTxt(id, g.target) + ")");
        });
        return eng.begin(id);
      }
      if (g.kind === "draw") {
        if (!can("draw")) { g.kind = "q"; return begin(); }
        t0 = Date.now();
        eng = drawEngine({ lvl: B.mood(g.st) + 1, onEnd(d) {
          const all = roomPlayers().filter((p) => p !== d.drawer).length, share = d.got.length / Math.max(1, all);
          settle(share >= 0.5 ? (share === 1 && Date.now() - t0 <= 35000 ? "strong" : "win") : "lose", d.got.length ? [d.drawer, ...d.got] : [], "الكلمة: " + d.word + " · عرفوها " + d.got.length + " من " + all);
        } });
        g.sub = eng.g; g.stage = "draw"; g.n++; return eng.round();
      }
      ask();
    }
    function ask() {
      clearTimers(); picks = {};
      g.c = B.deal(g.st, g.kind, R.cats, g.sabo); Object.assign(g.c, { done: [], st: 0, picks: null });
      const ms = g.c.secs * 1000; g.endsAt = Date.now() + ms;
      if (g.c.pic) for (let s = 1; s <= 4; s++) later(ms / 5 * s, () => { if (g.stage === "ask") { g.c.st = s; broadcast(); } });
      later(ms, close); go("ask");
    }
    function close() {
      if (g.stage !== "ask") return; clearTimers();
      const all = roomPlayers(), right = all.filter((p) => picks[p] === g.c.ci), res = B.wins(right.length / Math.max(1, all.length));
      g.c.picks = Object.assign({}, picks); g.endsAt = null;
      const note = "الجواب: " + g.c.a + " · صح " + right.length + " من " + all.length;
      if (g.kind === "final") {
        g.fin.n++; if (res !== "lose") g.fin.ok++;
        g.fin.right = [...(g.fin.right || []), ...right];
        const more = g.fin.ok < 2 && g.fin.n - g.fin.ok < 2;
        later(2800, () => (more ? ask() : settle(g.fin.ok >= 2 ? "win" : "lose", [...new Set(g.fin.right)], "جاوبتوا " + g.fin.ok + " صح من " + g.fin.n)));
      } else later(2800, () => settle(res, right, note));
      go("shown");
    }
    function settle(res, right, note) {
      clearTimers(); const st = g.st; g.endsAt = null; g.sub = null; eng = null;
      g.out = B.apply(st, res, g.kind); g.note = note; g.who = [];
      if (g.out.dmg && right.length) {
        const d = Math.round(g.out.dmg / right.length);
        g.who = right.map((p) => ({ n: pname(p), d })); right.forEach((p) => { dmgOf[p] = (dmgOf[p] || 0) + d; });
      }
      if (st.hp <= 0 || st.hearts <= 0) return end(st.hp <= 0);
      st.next = null; B.drawKind(st, can);
      go("out", B.say(g.out.res === "lose" ? "laugh" : g.out.res === "block" ? "block" : "hit"));
    }
    function end(won) {
      clearTimers(); g.endsAt = null; g.sub = null; eng = null;
      if (won) B.beaten(g.st.lv);
      g.top = Object.entries(dmgOf).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, d]) => ({ n: pname(p), d }));
      go(won ? "won" : "lost", B.say(won ? "dead" : "win"));
    }
    function reset(lv) {
      clearTimers(); dmgOf = {}; g.cfg.max = B.unlocked(); g.cfg.lv = Math.max(1, Math.min(g.cfg.max, lv || g.cfg.lv));
      g.st = B.newFight(g.cfg.lv, g.cfg.hearts); g.out = null; g.top = []; go("intro", B.say("intro"));
    }
    return {
      // «إنهاء اللعبة»: تنتهي المعركة بدون نقاط ولا فايز
      results() { if (["won", "lost", "intro"].includes(g.stage)) act(R.owner, { k: "lobby" }); else end(false); },
      strip(s) { if (s.stage === "ask") { delete s.c.ci; delete s.c.a; } },
      act(p, a) {
        const owner = p === R.owner, playing = inGame(teamOf(p));
        if (a.k === "bsgo" && owner && (g.stage === "intro" || g.stage === "out")) nextRound();
        else if (a.k === "bscfg" && owner && g.stage === "intro" && a.v) {
          if ([3, 5, 7].includes(a.v.hearts)) { g.cfg.hearts = a.v.hearts; store.set("bossHearts", a.v.hearts); }
          reset(typeof a.v.lv === "number" ? a.v.lv : 0);
        } else if (a.k === "bsre" && owner && (g.stage === "won" || g.stage === "lost")) reset(typeof a.lv === "number" ? a.lv : 0);
        else if (a.k === "bsans" && g.stage === "ask" && playing && !(p in picks) && Number.isInteger(a.i) && a.i >= 0 && a.i < g.c.opts.length && !g.c.gone.includes(a.i)) {
          picks[p] = a.i; g.c.done.push(p);
          if (roomPlayers().every((x) => x in picks)) close(); else broadcast();
        } else if (a.k === "bsbuy" && g.stage === "out" && playing) { if (B.buy(g.st, a.id, can)) broadcast(); }
        else if (a.k === "mscore" && g.stage === "mini" && eng) eng.score(p, a);
        else if (g.stage === "draw" && eng) eng.act(p, a);
      }
    };
  };
  let bsPick = { n: null, i: null }, bsBeat = null;
  VIEWS.boss = function (b, g) {
    const own = isOwner(), amIn = inGame(myTeam()), st = g.st, talk = ["intro", "roar", "out", "won", "lost"].includes(g.stage);
    if (g.stage !== "mini" && miniRun.run) { miniRun.run.stop(); miniRun = { key: null, el: null, run: null, sent: null }; }
    const act = { intro: "idle", roar: "roar", out: g.out && g.out.dmg ? "hit" : "laugh", won: "dead", lost: "laugh" }[g.stage] || "idle";
    const beat = V.code + g.n;
    if (beat !== bsBeat) { bsBeat = beat; if (talk) setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0); if (g.stage === "intro") B.resetHp(); if (g.stage === "roar" || (talk && g.out && g.out.dmg)) sfx.boom(); else if (g.stage === "out") sfx.bad(); if (g.stage === "won") { sfx.win(); J.confetti(); } }
    const wrap = h("div", { class: "bs" }, B.arena(st, { act, key: "r" + beat, say: talk ? g.line : null, dmg: g.stage === "out" || g.stage === "won" ? g.out.dmg : 0, small: !talk }));
    const wait = (t) => h("p", { class: "muted", style: "margin:0;text-align:center" }, t);
    const btn = (t, fn, cls) => h("button", { class: "btn " + (cls || "btn-gold"), type: "button", onclick: fn }, t);
    const inner = { append: (el) => wrap.append(el) }; // يستقبل عرض الرسم والتحدي بدون أزرار المضيف المكررة
    if (g.stage === "intro") wrap.append(B.introView(g.cfg, { rule: "كل واحد يجاوب من جواله. لو 60% منكم صح تضربونه، ولو 80% ضربة قوية.", onCfg: own ? (v) => send({ k: "bscfg", v }) : null, start: own ? btn("واجهوا الوحش ⚔️", () => send({ k: "bsgo" })) : wait("استنوا المضيف يبدأ.") }));
    else if (g.stage === "roar") wrap.append(B.roundCard(g.kind, g.sabo, wait("تجهّزوا...")));
    else if (g.stage === "ask" || g.stage === "shown") {
      const c = g.c, key = V.code + g.st.round + "|" + c.q, reveal = g.stage === "shown";
      if (bsPick.n !== key) bsPick = { n: key, i: null, at: Date.now(), fog: Date.now() + 3200 };
      const mine = reveal ? (c.picks || {})[pid] : bsPick.i;
      wrap.append(B.mcView(c, { reveal, mine, stage: c.st, noFog: Date.now() > bsPick.fog, fogMs: Date.now() - bsPick.at, off: !amIn || bsPick.i != null || c.done.includes(pid),
        n: g.kind === "final" ? "سؤال " + (g.fin.n + (reveal ? 0 : 1)) + " · صح " + g.fin.ok + " من 2" : null, timer: reveal ? null : h("span", { class: "pts" }, leftEl(g.left)),
        onPick: (i) => { bsPick.i = i; sfx.click(); send({ k: "bsans", i }); render(); },
        extra: reveal ? null : wait(!amIn ? "تتفرج على هالجولة." : "جاوب " + c.done.length + " من " + V.order.filter((p) => V.players[p].on && inGame(V.players[p].team)).length) }));
    } else if (g.stage === "mini") {
      if (g.sub.stage === "intro") wrap.append(h("p", { class: "bs-sabo", style: "margin:0;justify-self:center" }, "رقم الوحش: " + B.targetTxt(g.sub.ch, g.target)));
      VIEWS.mini(inner, g.sub);
    } else if (g.stage === "draw") VIEWS.draw(inner, g.sub);
    else if (g.stage === "out") wrap.append(B.outView(st, g.out, { note: g.note, who: g.who, onBuy: amIn ? (id) => send({ k: "bsbuy", id }) : null, next: own ? btn(st.next === "final" ? "الضربة الأخيرة 🗡️" : "كمّلوا ⚔️", () => send({ k: "bsgo" })) : wait("المضيف يكمّل. اشتروا قبل يبدأ!") }));
    else wrap.append(B.endView(st, g.stage === "won", { top: g.top, btns: own ? h("div", { class: "q-row", style: "justify-content:center" },
      g.stage === "won" && st.lv < 3 ? btn("واجهوا " + B.NAMES[st.lv + 1], () => send({ k: "bsre", lv: st.lv + 1 })) : null,
      btn("🔁 إعادة", () => send({ k: "bsre", lv: st.lv }), g.stage === "won" && st.lv < 3 ? "btn-soft" : ""), btn("ارجع للغرفة", () => send({ k: "lobby" }), "btn-ghost")) : wait("المضيف يقدر يعيدها.") }));
    b.append(wrap); if (g.stage !== "won" && g.stage !== "lost") b.append(ownerBar());
  };

  /* open straight into a room from a shared link: #room-ABCD */
  const m = location.hash.match(/^#room-([A-Za-z]{4})$/);
  if (m) open(m[1].toUpperCase());
})();
