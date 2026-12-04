/* جَمعة أونلاين: غرف بين الجوالات عبر PeerJS. جوال صاحب الغرفة يدير اللعبة ويلعب مثل الباقين. */
(() => {
  "use strict";
  const J = window.J;
  const { h, shuffle, norm, store, sfx, toast, tc } = J;
  const $ = (s) => document.querySelector(s);
  const PREFIX = "jamaa-room-v1-";
  const TEAM_NAMES = ["الصقور", "النمور", "الذيابة", "النسور"];
  const STEPS = [100, 200, 400, 800, 1600, 3200];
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
    $("#onlineScores").innerHTML = ""; $("#onlineTitle").textContent = "العب من الجوالات";
  }

  /* ---------- entry ---------- */
  function renderEntry(msg, code) {
    const b = body(); b.innerHTML = "";
    const name = h("input", { class: "input", id: "o-name", value: myName, maxlength: "16", placeholder: "اكتب اسمك", autocomplete: "off" });
    const codeIn = h("input", { class: "input", id: "o-code", value: code || store.get("lastcode", ""), maxlength: "4", placeholder: "ABCD", autocomplete: "off", style: "direction:ltr;text-transform:uppercase;letter-spacing:.3em;font-weight:700;text-align:center;font-size:1.4rem" });
    const err = h("p", { class: "err", role: "alert" }, msg || "");
    const getName = () => { const n = name.value.trim(); if (!n) { err.textContent = "اكتب اسمك أول."; name.focus(); return null; } myName = n.slice(0, 16); store.set("oname", myName); return myName; };
    b.append(h("div", { style: "max-width:780px;margin-inline:auto;display:grid;gap:22px" },
      h("div", {}, h("h2", { class: "big-msg" }, "كل واحد يلعب من جواله"),
        h("p", { class: "muted", style: "margin-top:6px" }, "واحد يسوي غرفة ويعطي الباقين الرمز. ما يحتاج تسجيل ولا تحميل، بس الكل لازم يكون متصل بالإنترنت.")),
      h("div", { class: "field" }, h("label", { for: "o-name" }, "اسمك"), name),
      h("div", { class: "online-grid" },
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "سوّ غرفة"),
          h("p", { class: "muted", style: "font-size:.92rem" }, "تختار اللعبة والأقسام وتلعب مع الباقين. خل الصفحة مفتوحة عندك لين تخلصون."),
          h("button", { class: "btn btn-gold", type: "button", onclick: () => { if (getName()) createRoom(err); } }, "سوّ غرفة")),
        h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "ادخل غرفة"),
          h("div", { class: "field" }, h("label", { for: "o-code" }, "رمز الغرفة"), codeIn),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => {
            const n = getName(); if (!n) return;
            const c = codeIn.value.trim().toUpperCase();
            if (!/^[A-Z]{4}$/.test(c)) { err.textContent = "الرمز 4 حروف إنجليزية."; codeIn.focus(); return; }
            joinRoom(c, err);
          } }, "ادخل"))),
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
    say(err, "جاري تجهيز الغرفة...");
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
    later2(15000, () => { if (!ready) { fail(err, "ما قدرت أسوي غرفة. تأكد من الإنترنت وجرّب مرة ثانية."); teardownNet(); } });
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
    say(err, "جاري الاتصال بالغرفة...");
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
    later2(15000, () => { if (!via) { fail(err, "ما قدرت أتصل. تأكد من الرمز وإن صاحب الغرفة فاتح الصفحة."); teardownNet(); } });
  }
  function lost(code) { if (!V) return; teardown(); renderEntry("انقطع الاتصال بالغرفة. يمكن صاحب الغرفة قفل الصفحة.", code); }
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
    return { code, owner: pid, phase: "lobby", players: {}, order: [], groups: 2, gw: [0, 0, 0, 0], soloWins: {}, teamCount: 2, teams: [], gp: [], winners: [], series: null,
      cats: J.selectedIds(), chal: { pick: store.get("chalpick", ["g:board", "m:reaction", "g:move"]), rnd: true }, bomb: Object.assign({ dur: "mid", rounds: 5, elim: false }, store.get("bombcfg", {})), game: null, res: null };
  }
  function syncSides(compact) {
    const active = (i) => R.order.some((p) => R.players[p].on && !R.players[p].solo && R.players[p].g === i);
    const sides = [];
    for (let i = 0; i < R.groups; i++) if (!compact || active(i)) sides.push({ name: TEAM_NAMES[i], solo: false, key: i, score: R.gw[i] });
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
  const inGame = (t) => t >= 0 && t < R.teamCount;
  const pname = (p) => (R.players[p] ? R.players[p].name : "");
  const addScore = (t, n) => { if (R.teams[t]) R.gp[t] = (R.gp[t] || 0) + n; };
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
  function finish(rows, winners) {
    clearTimers();
    const gp = R.gp || [];
    if (!winners) {
      if (rows && rows.length && rows[0].t != null) { const top = rows[0].s; winners = [...new Set(rows.filter((r) => r.s === top).map((r) => r.t))]; }
      else { const max = Math.max(0, ...gp); winners = max > 0 ? gp.map((v, i) => (v === max ? i : -1)).filter((i) => i >= 0) : []; }
    }
    winners = winners.filter((t) => t >= 0 && R.teams[t]);
    winners.forEach(addWin);
    if (R.series) winners.forEach((t) => (R.series.wins[t] = (R.series.wins[t] || 0) + 1));
    R.winners = winners;
    R.phase = "results";
    R.res = rows || R.teams.map((t, i) => ({ name: t.name, s: gp[i] || 0, label: (gp[i] || 0) + " نقطة", c: tc(i), t: i })).sort((a, b) => b.s - a.s);
    broadcast();
  }

  /* التحدي: the owner picks how many quick challenges and how many category games;
     they are shuffled into one run, each game played in full, and every game's winner takes a point. */
  /* تحدي الحركة: لعبة الغرفة فقط. أمر حركي يطلع للكل، وأول لاعب يسويه بنفسه ياخذ لفريقه 100، وصاحب الغرفة يحكم */
  const MOVE_DEF = { id: "move", name: "تحدي الحركة", c: "var(--coral)" };
  const MOVE_ROUNDS = 5, MOVE_PTS = 100;
  const MOVE_ART = () => `<svg viewBox="0 0 320 150" aria-hidden="true"><circle cx="176" cy="30" r="13" class="f-gold"/><path d="M170 46 L150 88 L176 100 L160 138 M150 88 L122 120 M166 58 L200 74 L222 60 M166 58 L136 66 L118 52" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" class="s-muted" style="stroke:var(--coral)"/><path d="M60 128 h50 M58 106 h34 M232 120 h40" stroke-width="6" stroke-linecap="round" class="s-muted"/></svg>`;
  const OGAMES = [...J.GAMES, MOVE_DEF];
  const gameName = (id) => (OGAMES.find((x) => x.id === id) || {}).name || "";
  const SERIES_GAMES = ["board", "ten", "hex", "bomb", "auction", "ladder", "survive", "pyramid"];
  // every pickable round of the challenge: "g:<game>" (category games and تحدي الحركة) and "m:<quick challenge>"
  const chalKeys = () => [...SERIES_GAMES.map((id) => "g:" + id), "g:move", ...window.MINI.LIST.map((x) => "m:" + x.id)];
  function startSeries() {
    syncSides(true);
    const players = R.order.filter((p) => R.players[p].on && inGame(R.players[p].team));
    if (R.teamCount < 2) { syncSides(false); return toast("التحدي يحتاج طرفين على الأقل: فريقين أو فريق وفرد"); }
    const ok = (id) => (id !== "hex" || R.teamCount === 2) && (id !== "bomb" || players.length >= 2);
    const pick = (R.chal.pick || []).filter((k) => chalKeys().includes(k));
    const skipped = pick.filter((k) => k.startsWith("g:") && !ok(k.slice(2))).map((k) => OGAMES.find((x) => x.id === k.slice(2)).name);
    let items = pick.filter((k) => !k.startsWith("g:") || ok(k.slice(2))).map((k) => (k.startsWith("m:") ? { type: "mini", id: k.slice(2) } : { type: "game", id: k.slice(2) }));
    if (R.chal.rnd) items = shuffle(items);
    if (!items.length) { syncSides(false); return toast(skipped.length ? skipped.join(" و") + " ما تنفع بهالعدد، اختار غيرها" : "اختار جولة وحدة على الأقل"); }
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
      case "reset": if (owner && R.phase === "lobby") { R.gw = [0, 0, 0, 0]; R.soloWins = {}; syncSides(false); broadcast(); } return;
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
    if (id === "bomb" && players.length < 2) return back("القنبلة تحتاج لاعبين اثنين على الأقل");
    if (id === "survive" && new Set(players.map((p) => R.players[p].team)).size < 2) return back("البقاء يحتاج لاعبين من طرفين على الأقل");
    clearTimers();
    R.phase = "play"; R.res = null; R.winners = [];
    R.gp = Array(R.teamCount).fill(0);
    GI = null;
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
  const aucTopics = () => { const src = window.AUC_T || []; const t = shuffle(src.filter((x) => R.cats.includes(x.c))); return t.length >= 3 ? t : shuffle(src); };
  const tenTopics = () => { const t = shuffle(TEN.filter((x) => R.cats.includes(x.c))); return t.length >= 3 ? t : shuffle(TEN); };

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
      const topics = tenTopics(); let ti = 0, starter = 0;
      const g = { id: "ten" }; R.game = g;
      const stealer = () => (g.team + 1) % R.teamCount;
      function round() { const t = topics[ti++ % topics.length]; Object.assign(g, { topic: t.t, list: t.a, slots: [], strikes: 0, pot: 0, team: starter, turnTeam: starter, phase: "play", last: null, msg: null }); starter = (starter + 1) % R.teamCount; }
      round();
      return {
        strip(s) { if (s.phase !== "done") { s.max = s.list.length; delete s.list; } },
        act(p, a) {
          const t = teamOf(p);
          if (a.k === "next" && g.phase === "done") { round(); return broadcast(); }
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
              if (g.strikes >= 3) { g.phase = "steal"; g.turnTeam = stealer(); g.msg = { t: `3 أغلاط! ${R.teams[stealer()].name} عندهم محاولة وحدة يسرقون فيها ${g.pot + 100}`, c: stealer() }; }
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
      const g = { id: "bomb", order, names: Object.fromEntries(order.map((p) => [p, pname(p)])), booms: {}, out: {}, round: 1, rounds: cfg.rounds, elim: cfg.elim, holder: order[0], phase: "ready", heat: 0, q: null, last: null, victim: null, over: false };
      R.game = g;
      let hq = null;
      const alive = () => g.order.filter((p) => !g.out[p]);
      const nextAlive = (p) => { const i = g.order.indexOf(p); for (let k = 1; k <= g.order.length; k++) { const q = g.order[(i + k) % g.order.length]; if (!g.out[q]) return q; } return p; };
      const newQ = () => { hq = J.drawMC(R.cats, g.round < 3 ? 1 : 2, null, "bomb") || J.drawMC(R.cats, 1, null, "bomb"); g.q = { q: hq.q, opts: hq.opts, n: (g.q ? g.q.n : 0) + 1 }; };
      function explode() {
        const v = g.holder; g.booms[v] = (g.booms[v] || 0) + 1; if (g.elim) g.out[v] = true;
        g.phase = "boom"; g.victim = v; g.q = null; hq = null; g.heat = 0;
        g.over = g.elim ? alive().length <= 1 : g.round >= g.rounds;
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
            if (g.over) return finish(rows());
            g.round++; g.phase = "ready"; g.holder = nextAlive(g.victim); g.victim = null; g.last = null; broadcast();
          }
        }
      };
    },


    auction() {
      const topics = aucTopics(); let ti = 0;
      const g = { id: "auction" }; R.game = g;
      function round() { const t = topics[ti++ % topics.length]; clearTimers(); Object.assign(g, { topic: t.t, list: t.a, bid: 1, leader: null, turnTeam: null, phase: "bid", found: [], endsAt: null, msg: null, last: null }); }
      function go() { g.phase = "go"; g.endsAt = Date.now() + 60000; later(60000, lose); broadcast(); }
      function win() { clearTimers(); g.endsAt = null; addScore(g.leader, g.bid * 100); g.msg = { t: `${R.teams[g.leader].name} ثبتوا ${g.bid}! +${g.bid * 100}`, c: g.leader }; g.phase = "done"; broadcast(); }
      function lose() { if (g.phase !== "go") return; clearTimers(); g.endsAt = null; for (let i = 0; i < R.teamCount; i++) if (i !== g.leader) addScore(i, g.bid * 50); g.msg = { t: `${R.teams[g.leader].name} ما ثبتوا. كل فريق ثاني ياخذ ${g.bid * 50}`, c: "var(--bad)" }; g.phase = "done"; broadcast(); }
      round();
      return {
        strip(s) { s.max = (s.list || []).length; if (s.phase !== "done") delete s.list; },
        act(p, a) {
          const t = teamOf(p);
          if (a.k === "bid" && g.phase === "bid" && inGame(t) && t !== g.leader) {
            g.bid = Math.min(g.list.length, g.bid + (a.n === 2 ? 2 : 1)); g.leader = g.turnTeam = t;
            clearTimers(); g.endsAt = Date.now() + 10000; later(10000, go); broadcast();
          } else if (a.k === "skip" && g.phase === "bid" && g.leader == null) { round(); broadcast(); }
          else if (a.k === "guess" && g.phase === "go" && t === g.leader) {
            const m = matchIn(g.list, String(a.text || "").slice(0, 40));
            if (m && !g.found.includes(m)) { g.found.push(m); g.last = { text: m, ok: true }; if (g.found.length >= g.bid) return win(); }
            else g.last = { text: String(a.text || "").slice(0, 40), ok: false, dup: !!m };
            broadcast();
          } else if (a.k === "next" && g.phase === "done") { round(); broadcast(); }
        }
      };
    },    ladder() {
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
          else if (a.k === "next" && (g.phase === "fell" || g.phase === "done")) { g.team = g.turnTeam = (g.team + 1) % R.teamCount; g.step = 0; g.phase = "idle"; g.cur = null; g.msg = null; broadcast(); }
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
      if (fails.length && fails.length === al.length) g.msg = "كل الباقين غلطوا، ترجعون كلكم وتكملون";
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
      if (!tops.length) return done({ t: "محد وصل القمة. ولا فريق ياخذ نقاط", c: "var(--coral)" });
      if (tops.length === 1) { addScore(tops[0], 1000); return done({ t: `${R.teams[tops[0]].name} وصلوا القمة لحالهم! +1000`, c: tops[0] }); }
      const e = J.equationQ(); duelAns = e.a;
      g.phase = "duel"; g.duel = { eq: e.eq, teams: tops, endsAt: Date.now() + 15000, wrong: {} };
      later(15000, () => { if (g.phase === "duel") { g.duel.ans = duelAns; g.duel.endsAt = null; done({ t: "محد حل المعادلة. ولا فريق ياخذ نقاط", c: "var(--coral)" }); } });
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
    $("#onlineTitle").textContent = V.phase === "lobby" ? "الغرفة " + V.code : V.phase === "final" ? "نتيجة التحدي" : def ? def.name : "النتيجة";
    $("#online").style.setProperty("--c", def ? def.c : "var(--gold)");
    const sc = $("#onlineScores"); sc.innerHTML = "";
    // during a game the chips show that game's points; otherwise the wins
    const playing = V.phase === "play";
    if (!(game && game.id === "bomb" && playing)) V.teams.slice(0, V.teamCount).forEach((t, i) => sc.append(h("span", { class: "chip-score" + (game && game.turnTeam === i && playing ? " is-turn" : ""), style: `--c:${tc(i)}`, title: playing ? "نقاط اللعبة" : "مرات الفوز" },
      h("span", { class: "dot", "aria-hidden": "true" }, t.solo ? "ف" : t.name.replace(/^ال/, "").charAt(0)), t.name, h("b", { class: "num" }, playing ? ((V.gp || [])[i] || 0) : t.score + " فوز"))));
    if (V.series && V.phase !== "lobby") sc.prepend(h("span", { class: "chip-score", style: "--c:var(--gold)" }, "الجولة ", h("b", { class: "num" }, Math.min(V.series.i + 1, V.series.items.length) + "/" + V.series.items.length)));
    if (V.phase === "lobby") viewLobby(b);
    else if (V.phase === "results") viewResults(b);
    else if (V.phase === "final") viewFinal(b);
    else if (game) VIEWS[game.id](b, game);
    if (keep) { const el = document.getElementById(keep.id); if (el && !el.disabled) { el.value = keep.v; el.focus({ preventScroll: true }); } }
    sounds();
    manageTick();
  }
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
      const done = () => toast("انسخ الرابط");
      try { navigator.clipboard.writeText(link).then(done, () => toast(link)); } catch (e) { toast(link); }
    } }, "انسخ رابط الغرفة");
    b.append(h("div", { class: "panel", style: "align-items:center;text-align:center;margin-bottom:20px" },
      h("span", { class: "muted", style: "font-weight:600" }, "رمز الغرفة"),
      h("span", { class: "room-code" + (tilesShown === V.code ? "" : " anim"), "aria-label": V.code }, (tilesShown = V.code, null),[...V.code].map((ch, i) => h("i", { style: `--i:${i}` }, ch))),
      h("p", { class: "muted", style: "font-size:.92rem" }, "الباقين يفتحون الموقع ويضغطون \"العب من الجوالات\" ويكتبون الرمز، أو يفتحون الرابط مباشرة."),
      copyBtn));

    // teams and solo players side by side; everyone is in one or the other
    const meP = V.players[pid] || {}, nameOf = (p) => V.players[p].name + (p === pid ? " (أنت)" : "") + (p === V.owner ? " ★" : "");
    const teams = h("div", { class: "lobby-teams" });
    for (let i = 0; i < (V.groups || 0); i++) {
      const members = V.order.filter((p) => !V.players[p].solo && V.players[p].g === i);
      const side = V.teams.findIndex((t) => !t.solo && t.key === i), mine = !meP.solo && meP.g === i;
      teams.append(h("div", { class: "lteam" + (mine ? " mine" : ""), style: `--c:${tc(side < 0 ? i : side)}` },
        h("h4", {}, TEAM_NAMES[i], h("small", { class: "muted", style: "font-family:var(--body);font-size:.8rem;margin-inline-start:6px" }, (V.gw[i] || 0) + " فوز")),
        h("ul", {}, members.map((p) => h("li", { class: V.players[p].on ? "" : "off" }, nameOf(p)))),
        !mine ? h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "team", team: i }) }, "انضم") : h("span", { class: "muted", style: "font-size:.85rem" }, "فريقك")));
    }
    const solos = V.order.filter((p) => V.players[p].solo);
    teams.append(h("div", { class: "lteam solo" + (meP.solo ? " mine" : ""), style: "--c:var(--gold)" },
      h("h4", {}, "أفراد"),
      h("ul", {}, solos.length ? solos.map((p) => { const s = V.teams.findIndex((t) => t.solo && t.key === p); return h("li", { class: V.players[p].on ? "" : "off", style: `color:${tc(s)}` }, nameOf(p) + " · " + ((V.soloWins || {})[p] || 0) + " فوز"); }) : h("li", { class: "muted", style: "font-weight:500" }, "كل واحد هنا يلعب لحاله بنقاطه")),
      !meP.solo ? h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: () => send({ k: "team", team: "solo" }) }, "العب فرد") : h("span", { class: "muted", style: "font-size:.85rem" }, "تلعب فرد")));
    b.append(h("div", { class: "band-head", style: "margin-bottom:12px" }, h("div", {}, h("h2", { style: "font-size:1.8rem" }, "الفرق والأفراد"), h("p", {}, "انضم لفريق أو العب فرد. الكل يتنافس في نفس اللعبة، والفايز في كل لعبة ياخذ نقطة وحدة."))),
      teams, h("div", { style: "height:28px" }));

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
    const catKeys = ["board", "ten", "hex", "bomb", "auction", "ladder", "survive", "pyramid"].map((id) => ["g:" + id, id === "hex" ? "فريقين بس" : ""]);
    const miniKeys = window.MINI.LIST.map((m) => ["m:" + m.id]);
    const usesCats = pick.some((k) => k.startsWith("g:") && k !== "g:move");
    const noCats = usesCats && !(V.cats || []).length;
    const dice = () => {
      const g = shuffle(catKeys.map((k) => k[0])).slice(0, 3), m = shuffle(miniKeys.map((k) => k[0])).slice(0, 2);
      setPick(shuffle([...g, ...m, "g:move"]));
    };
    const tools = own ? h("div", { class: "q-row cd-tools" },
      h("button", { class: "btn btn-soft btn-sm", type: "button", onclick: dice }, "🎲 خلها على الحظ"),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: !pick.length || null, onclick: () => setPick([]) }, "مسح"),
      h("div", { class: "chips cd-order", role: "group", "aria-label": "ترتيب الجولات" },
        [[true, "ترتيب عشوائي"], [false, "بالترتيب اللي اخترته"]].map(([v, t]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": C.rnd === v ? "true" : "false", onclick: () => send({ k: "chal", v: { rnd: v } }) }, t))))
      : h("p", { class: "pk-ro muted", style: "margin:0" }, "★ " + V.players[V.owner].name + " يختار الجولات والأقسام، وأنتم تشوفون اختياره هنا.");
    const order = pick.length ? h("p", { class: "cd-hint", style: "margin:0" }, (C.rnd ? "الجولات (" + pick.length + "، تنخلط): " : "الترتيب: ") + pick.map((k, i) => (C.rnd ? "" : i + 1 + ". ") + keyName(k)).join(C.rnd ? "، " : " ← ")) : null;
    // التحدي بتصميم ليل الصحراء: نجوم فوق، الأقسام كلها في الوسط، والكثبان تحت
    b.append(h("div", { class: "chal-desert" },
      h("div", { class: "cd-sadu", "aria-hidden": "true" }),
      h("div", { class: "cd-body" },
        h("span", { class: "cd-eyebrow" }, "✦ جولات ورا بعض"),
        h("h3", { class: "cd-title" }, "التحدي"),
        h("p", { class: "cd-lead" }, own ? "اختار بنفسك الألعاب والتحديات اللي تجي، والفايز في كل جولة ياخذ نقطة. اللي يفوز بأكثر جولات ياخذ التحدي." : "هذي الجولات والأقسام اللي اختارها صاحب الغرفة. الفايز في كل جولة ياخذ نقطة، واللي يفوز بأكثر جولات ياخذ التحدي."),
        tools,
        h("div", { class: "cd-counts" },
          group("ألعاب الأقسام", catKeys),
          group("تحديات سريعة", miniKeys, "مهارة من الجوال، أفضل لاعب في كل فريق يمثّله"),
          group("تحدي الحركة", [["g:move", MOVE_ROUNDS + " أوامر"]], "أوامر تسوونها بأنفسكم: أول واحد يوقف، أول واحد يجيب ملعقة...")),
        order,
        h("div", { class: "cd-cats" + (usesCats ? "" : " off") },
          h("h4", { class: "cd-sub" }, "الأقسام"),
          h("p", { class: "cd-hint" }, !own ? "هذي الأقسام اللي بتنسحب منها الأسئلة." : usesCats ? "اختار الأقسام اللي تنسحب منها الأسئلة. نفس الأقسام تنستخدم لو لعبتوا لعبة لحالها تحت." : "الأقسام تشتغل لما تختار لعبة أقسام وحدة على الأقل."),
          picker()),
        own ? h("button", { class: "btn btn-gold cd-go", type: "button", disabled: (!pick.length || noCats) || null, onclick: () => send({ k: "series" }) }, !pick.length ? "اختار جولة وحدة على الأقل" : noCats ? "اختار قسم واحد على الأقل" : "ابدأ التحدي (" + pick.length + " جولات)")
          : h("div", { class: "notice" }, "استنوا " + V.players[V.owner].name + " يبدأ التحدي أو يختار لعبة.")),
      h("div", { class: "cd-dunes", html: DUNES })));
    if (!own) return;
    const seg = (label, val, opts, fn) => h("div", { class: "field" }, h("label", {}, label), h("div", { class: "chips" }, opts.map(([v, t]) => h("button", { class: "cat-chip", type: "button", "aria-pressed": v === val ? "true" : "false", onclick: () => fn(v) }, t))));
    b.append(h("div", { class: "online-grid", style: "margin-bottom:24px" },
      h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "إعدادات الغرفة"),
        seg("عدد الفرق", V.groups, [[1, "1"], [2, "2"], [3, "3"], [4, "4"]], (n) => send({ k: "teams", n })),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "reset" }) }, "صفّر الفوز")),
      h("div", { class: "panel" }, h("h3", { style: "font-size:1.4rem" }, "القنبلة"),
        seg("المدة", V.bomb.dur, [["short", "قصيرة"], ["mid", "متوسطة"], ["long", "طويلة"]], (v) => send({ k: "bombcfg", v: { dur: v } })),
        seg("الجولات", V.bomb.rounds, [[3, "3"], [5, "5"], [10, "10"]], (v) => send({ k: "bombcfg", v: { rounds: v } })),
        seg("اللي تنفجر عنده", V.bomb.elim, [[false, "يكمل"], [true, "يطلع"]], (v) => send({ k: "bombcfg", v: { elim: v } })))));
    const games = h("div", { class: "games" });
    const SUITS = [["♠", "#1f3a2c"], ["♥", "#a07a2c"], ["♦", "#a07a2c"], ["♣", "#1f3a2c"]];
    OGAMES.forEach((g, i) => games.append(h("button", { class: "game-card", type: "button", "data-s": SUITS[i % 4][0], style: `--c:${g.c};--suit:${SUITS[i % 4][1]}`, onclick: () => send({ k: "start", id: g.id }) },
      h("div", { class: "art", html: g.id === "move" ? MOVE_ART() : J.ART[g.id]() }), h("div", { class: "body" }, h("h3", {}, g.name), h("p", {}, "ابدأ اللعبة لكل اللي في الغرفة")))));
    b.append(h("h2", { style: "font-size:1.8rem;margin-bottom:14px" }, "اختر اللعبة"), games);
  }

  // the overall board: wins (or challenge wins) per side, most first
  function winsBoard(useSeries) {
    const list = V.teams.slice(0, V.teamCount).map((t, i) => ({ name: t.name, solo: t.solo, w: useSeries ? ((V.series.wins || {})[i] || 0) : t.score, c: tc(i) })).sort((a, b) => b.w - a.w);
    return h("div", { class: "standings" }, list.map((r, i) => h("div", { class: "standing", style: `--c:${r.c}` }, h("span", { class: "rank num" }, i + 1), r.name + (r.solo ? " (فرد)" : ""), h("span", { class: "s" }, r.w + " فوز"))));
  }
  function viewResults(b) {
    const rows = V.res || [], win = (V.winners || []).map((t) => tName(t)).filter(Boolean), S = V.series;
    const head = !win.length ? "ما أحد فاز هالمرة" : win.length > 1 ? "تعادل! " + win.join(" و") : "الفايز: " + win[0];
    const panel = h("div", { class: "panel results", style: "max-width:640px;margin-inline:auto" },
      S ? h("p", { class: "muted", style: "margin:0;font-weight:700" }, "الجولة " + (S.i + 1) + " من " + S.items.length) : null,
      h("h2", {}, head),
      h("p", { class: "muted", style: "margin:0" }, win.length ? (win.length > 1 ? "كل فايز ياخذ نقطة وحدة." : "ياخذ نقطة وحدة.") : "ما انحسبت نقطة لأحد."),
      h("div", { class: "standings" }, rows.map((r, i) => h("div", { class: "standing", style: `--c:${r.c}` }, h("span", { class: "rank num" }, i + 1), r.name, h("span", { class: "s" }, r.label)))),
      h("h3", { style: "font-size:1.2rem;margin-top:8px" }, S ? "ترتيب التحدي" : "مرات الفوز"),
      winsBoard(!!S));
    if (isOwner()) {
      if (S) {
        const last = S.i + 1 >= S.items.length, nx = !last && S.items[S.i + 1];
        const nxName = nx ? (nx.type === "mini" ? window.MINI.get(nx.id).name : gameName(nx.id)) : "";
        panel.append(h("div", { class: "q-row", style: "justify-content:center" },
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "snext" }) }, last ? "شوف الفايز بالتحدي" : "الجولة الجاية: " + nxName),
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "lobby" }) }, "أوقف التحدي")));
      } else panel.append(h("div", { class: "q-row", style: "justify-content:center" },
        V.game ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "start", id: V.game.id }) }, "نفس اللعبة مرة ثانية") : null,
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "lobby" }) }, "رجوع للغرفة")));
    } else panel.append(h("p", { class: "muted" }, S ? "صاحب الغرفة يبدأ الجولة الجاية." : "صاحب الغرفة يختار اللعبة الجاية."));
    b.append(panel);
  }
  function viewFinal(b) {
    const S = V.series, wins = V.teams.slice(0, V.teamCount).map((t, i) => (S.wins || {})[i] || 0), top = Math.max(0, ...wins);
    const champs = top > 0 ? V.teams.slice(0, V.teamCount).filter((_, i) => wins[i] === top).map((t) => t.name) : [];
    b.append(h("div", { class: "panel results", style: "max-width:640px;margin-inline:auto" },
      h("p", { class: "muted", style: "margin:0;font-weight:700" }, "خلص التحدي · " + S.items.length + " جولات"),
      h("h2", {}, !champs.length ? "ما أحد فاز" : champs.length > 1 ? "تعادل بين " + champs.join(" و") : "بطل التحدي: " + champs[0]),
      winsBoard(true),
      isOwner() ? h("div", { class: "q-row", style: "justify-content:center" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "lobby" }) }, "رجوع للغرفة"))
        : h("p", { class: "muted" }, "صاحب الغرفة يرجعكم للغرفة.")));
  }

  const ownerBar = () => (isOwner() ? h("div", { class: "q-row", style: "margin-top:28px" },
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "end" }) }, "إنهاء اللعبة"),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "lobby" }) }, "رجوع للغرفة")) : "");

  function qPanel(c, head) {
    const mt = myTeam(), elig = c.teams || [...Array(V.teamCount).keys()];
    const can = c.phase === "ask" && elig.includes(mt) && !c.locked.includes(mt);
    const opts = h("div", { class: "opts" });
    c.opts.forEach((o, i) => {
      let cls = "opt";
      if (c.phase === "reveal" && i === c.ci) cls += " correct";
      else if (c.wrong.includes(i)) cls += " wrong";
      if (c.picks[pid] === i) cls += " mine";
      opts.append(h("button", { class: cls, type: "button", disabled: !can || null, onclick: () => send({ k: "answer", i }) }, o));
    });
    let status;
    if (c.phase === "ask") status = !elig.includes(mt) ? "تتفرج على هذا السؤال" : c.locked.includes(mt) ? "فريقكم جاوب غلط، استنوا الباقين" : "أول فريق يجاوب صح ياخذ النقاط. لكل فريق محاولة وحدة.";
    else status = c.winner != null ? `${tName(c.winner)} جاوبوا صح${c.by ? " (" + c.by + ")" : ""}` : "محد جاوب صح. الإجابة: " + c.a;
    return h("div", { class: "panel" },
      h("div", { class: "q-head" }, h("span", {}, head || ""), c.phase === "ask" ? h("span", { class: "pts" }, leftEl(c.left)) : null),
      h("p", { class: "q-text", style: "margin:6px 0" }, c.q), opts,
      h("p", { class: "feed" + (c.phase === "reveal" ? (c.winner === mt ? " ok" : " bad") : "") }, status));
  }

  function guessForm(label, ph) {
    const inp = h("input", { class: "input", id: "o-guess", placeholder: ph || "اكتب إجابة", autocomplete: "off", maxlength: "40" });
    return h("form", { class: "field", onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim(); if (v) { send({ k: "guess", text: v }); inp.value = ""; } inp.focus(); } },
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
        g.phase === "done" ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, "الموضوع التالي") : null,
        h("p", { class: "muted", style: "font-size:.85rem" }, "الموقع يطابق الإجابة مع قائمته. كل صح بـ100، والعشرة كاملة +500."));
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
        V.teamCount > 2 ? h("p", { class: "muted", style: "font-size:.85rem" }, "الخلية للفريقين الأوليين، والباقين يتفرجون.") : null));
      b.append(h("div", { class: "hex-layout" }, board, side), ownerBar());
    },

    bomb(b, g) {
      const holder = g.names[g.holder] || "", iHold = g.holder === pid && g.phase === "live";
      const svg = `<svg class="bomb-svg${g.phase === "live" ? " ticking" + (g.heat === 2 ? " fast" : "") : ""}" viewBox="0 0 200 200" aria-hidden="true" style="max-width:${iHold ? 120 : 220}px"><circle cx="96" cy="118" r="66" class="f-raised"/><circle cx="72" cy="94" r="14" class="f-line"/><rect x="80" y="40" width="34" height="22" rx="4" class="f-line"/><path d="M97 40 C 104 18, 140 10, 156 26" fill="none" stroke-width="6" class="s-muted" stroke-linecap="round"/>${g.phase === "live" ? '<g class="spark" style="transform-box:fill-box"><circle cx="160" cy="28" r="13" class="f-coral"/><circle cx="160" cy="28" r="6" class="f-gold"/></g>' : '<circle cx="160" cy="28" r="7" class="f-line"/>'}</svg>`;
      const stage = h("div", { class: "bomb-stage" }, h("p", { class: "muted", style: "font-weight:600" }, `الجولة ${g.round}${g.elim ? "" : " من " + g.rounds}`), h("div", { html: svg }));
      if (g.phase === "ready") {
        stage.append(h("p", { class: "holder" }, "تبدأ عند", h("b", {}, holder)), h("p", { class: "muted" }, "اللي عنده القنبلة يجاوب سؤال بخيارات. الصح يمرّرها للي بعده، والغلط يخليها عنده. وقت الانفجار مخفي."),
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


    auction(b, g) {
      const mt = myTeam();
      b.append(h("p", { class: "muted", style: "font-weight:600" }, "الموضوع"), h("h2", { class: "ten-topic" }, g.topic));
      if (g.phase === "bid") {
        const can = mt >= 0 && mt < V.teamCount && mt !== g.leader;
        b.append(h("div", { class: "auction-layout" },
          h("div", { class: "panel", style: "align-items:center;text-align:center" },
            h("span", { class: "muted", style: "font-weight:600" }, "أعلى مزايدة"),
            h("span", { class: "big-num num" }, g.leader == null ? "—" : g.bid),
            h("span", { style: "font-weight:700;font-size:1.15rem" }, g.leader == null ? "محد زايد للحين" : tName(g.leader) + " يقولون يقدرون يذكرون " + g.bid),
            g.leader != null ? h("span", { class: "muted" }, "يرسى بعد ", leftEl(g.left), " ثانية إذا محد زايد") : null,
            h("span", { class: "muted", style: "font-size:.85rem" }, "الحد الأعلى " + g.max)),
          h("div", { class: "panel" },
            can ? h("div", { class: "q-row" },
              h("button", { class: "btn btn-gold", type: "button", disabled: g.bid >= g.max && g.leader != null || null, onclick: () => send({ k: "bid", n: 1 }) }, "زايد " + Math.min(g.max, g.bid + 1)),
              h("button", { class: "btn btn-soft", type: "button", disabled: g.bid + 1 >= g.max || null, onclick: () => send({ k: "bid", n: 2 }) }, "+2"))
              : h("p", { class: "muted" }, mt === g.leader ? "أنتم الأعلى. استنوا لين يرسى." : "تتفرج على المزايدة."),
            g.leader == null ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => send({ k: "skip" }) }, "موضوع ثاني") : null,
            h("p", { class: "muted", style: "font-size:.85rem" }, "اللي يرسى عليه عنده دقيقة يكتب العدد. ينجح: العدد × 100. يفشل: كل فريق ثاني ياخذ العدد × 50."))));
      } else if (g.phase === "go") {
        const mine = mt === g.leader;
        b.append(h("div", { class: "auction-layout" },
          h("div", { class: "panel", style: "align-items:center;text-align:center" }, pill(g.leader, "يكتبون الحين: "),
            h("span", { class: "big-num num" }, leftEl(g.left)),
            h("div", { class: "counter" }, h("b", { class: "num" }, g.found.length), h("span", { class: "num" }, "/ " + g.bid))),
          h("div", { class: "panel" },
            mine ? guessForm("اكتب إجابة") : h("p", { class: "muted" }, tName(g.leader) + " يكتبون..."),
            g.last ? h("p", { class: "feed " + (g.last.ok ? "ok" : "bad") }, disp(g.last.text) + (g.last.ok ? " ✓" : g.last.dup ? " (مكررة)" : " ✕")) : null,
            h("div", { class: "chips" }, g.found.map((f) => h("span", { class: "tag new", style: `--c:${tc(g.leader)}` }, disp(f)))))));
      } else {
        b.append(h("div", { class: "panel", style: "max-width:680px" },
          h("div", { class: "notice", style: `--c:${typeof g.msg.c === "number" ? tc(g.msg.c) : g.msg.c}` }, g.msg.t),
          g.list ? h("p", { class: "muted" }, "إجابات القائمة: " + g.list.map(disp).join("، ")) : null,
          h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, "الموضوع التالي")));
      }
      b.append(ownerBar());
    },    ladder(b, g) {
      const mine = myTeam() === g.team, unb = g.step > 0 ? STEPS[g.step - 1] : 0;
      const ladder = h("div", { class: "ladder", style: `--c:${tc(g.team)}` });
      STEPS.forEach((v, i) => ladder.append(h("div", { class: "rung" + (i < g.step ? " passed" : "") + (i === g.step && g.phase !== "fell" ? " cur" : "") }, h("span", {}, "الدرجة " + (i + 1)), h("b", { class: "num" }, v))));
      const panel = h("div", { style: "display:grid;gap:16px" }, h("div", { class: "turn-bar", style: "margin:0" }, pill(g.team, "الدور على "), h("span", { class: "muted", style: "font-weight:600" }, "غير محفوظ: " + unb)));
      if (g.cur && (g.phase === "ask" || g.phase === "choice" || g.phase === "fell")) panel.append(qPanel(g.cur, "الدرجة " + Math.min(6, g.step + (g.phase === "choice" ? 0 : 1))));
      if (g.phase === "idle") panel.append(h("div", { class: "panel" }, h("p", { class: "q-text", style: "font-size:1.5rem;margin:0" }, "الدرجة الجاية بـ" + STEPS[g.step] + " نقطة"),
        mine ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "draw" }) }, "اسحب سؤال") : h("p", { class: "muted" }, "استنوا " + tName(g.team) + ".")));
      if (g.phase === "choice") panel.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${tc(g.team)}` }, `صح! معكم ${unb} نقطة غير محفوظة.`),
        mine ? h("div", { class: "q-row" }, h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "draw" }) }, "كمّل (" + STEPS[g.step] + ")"), h("button", { class: "btn btn-ghost", type: "button", onclick: () => send({ k: "bank" }) }, "احفظ " + unb)) : h("p", { class: "muted" }, tName(g.team) + " يقررون: يكملون ولا يحفظون؟")));
      if (g.phase === "fell" || g.phase === "done") panel.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${typeof g.msg.c === "number" ? tc(g.msg.c) : g.msg.c}` }, g.msg.t),
        h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "next" }) }, "الدور التالي")));
      b.append(h("div", { class: "ladder-layout" }, ladder, panel), ownerBar());
    }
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
      else if (g.phase === "ask") status = answered ? "جاوبت. استنى الباقين (" + (c.answered ? c.answered.length : 0) + " جاوبوا)" : "جاوب قبل ما يخلص الوقت. الغلط يطلّعك.";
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
      else if (g.lv[mt] >= 7) right.append(h("div", { class: "panel" }, h("div", { class: "notice", style: `--c:${tc(mt)}` }, "وصلتوا القمة! استنوا لين يخلص الوقت. إذا وصل فريق ثاني بتتواجهون على معادلة.")));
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
  function miniEngine(g) {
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
    let left = shuffle(window.MOVES || []);
    const nextCmd = () => { if (!left.length) left = shuffle(window.MOVES || []); return left.pop(); };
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
        h("p", { class: "muted" }, "9 جولات: جولتين أسئلة ثم تحدي سريع. في جولة السؤال أول فريق يجاوب صح ياخذ النقاط، والأسئلة تصعب كل ما تقدمتوا."),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mixgo" }) }, "ابدأ الجولة الأولى") : h("p", { class: "muted" }, "استنوا صاحب الغرفة يبدأ.")));
    } else if (g.cur) {
      wrap.append(qPanel(g.cur, (g.cur.cat || "") + " · " + g.cur.pts));
      if (g.kind === "qdone") wrap.append(isOwner()
        ? h("button", { class: "btn btn-gold", type: "button", style: "justify-self:start", onclick: () => send({ k: "mixgo" }) }, g.r + 1 >= J.MIX_PLAN.length ? "شوف النتيجة" : "الجولة الجاية")
        : h("p", { class: "muted" }, "صاحب الغرفة يبدأ الجولة الجاية."));
    }
    b.append(wrap, ownerBar());
  };

  VIEWS.move = function (b, g) {
    const wrap = h("div", { style: "max-width:680px;margin-inline:auto;display:grid;gap:16px" });
    const head = h("p", { class: "muted", style: "margin:0;font-weight:700" }, g.round ? "الجولة " + g.round + " من " + g.total + " · أول واحد ياخذ " + MOVE_PTS : "تحدي الحركة · " + g.total + " جولات");
    const mine = g.claims.some((c) => c.p === pid), amIn = inGame(myTeam());
    if (g.stage === "intro") {
      wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" },
        h("div", { class: "art", style: "width:min(260px,70vw)", html: MOVE_ART() }),
        h("h2", { class: "big-msg", style: "margin:0" }, "تحدي الحركة"),
        h("p", { style: "font-size:1.05rem" }, "يطلع لكم أمر مثل «أول واحد يوقف» أو «أول واحد يجيب ملعقة». سووه بأنفسكم في المجلس، وأول واحد يسويه ياخذ لفريقه " + MOVE_PTS + " نقطة."),
        h("p", { class: "muted" }, "اللي يخلص يضغط «سويتها»، وصاحب الغرفة يحكم مين الأول."),
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mvnext" }) }, "ابدأ الجولة الأولى") : h("p", { class: "muted" }, "استنوا صاحب الغرفة يبدأ.")));
    } else if (g.stage === "count") {
      wrap.append(h("div", { class: "panel mv-stage", style: "text-align:center;align-items:center" }, head,
        h("p", { class: "big-msg", style: "margin:0" }, "استعدوا..."), h("b", { class: "mv-count num" }, leftEl(g.left)), h("p", { class: "muted" }, "الأمر يطلع بعد العد")));
    } else if (g.stage === "go") {
      const panel = h("div", { class: "panel mv-stage", style: "text-align:center;align-items:center" }, head,
        h("span", { class: "mv-yalla" }, "يلا!"), h("p", { class: "mv-cmd" }, g.cmd));
      if (amIn) panel.append(mine ? h("p", { class: "feed ok" }, "وصل! صاحب الغرفة يحكم.")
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
        isOwner() ? h("button", { class: "btn btn-gold", type: "button", onclick: () => send({ k: "mvnext" }) }, last ? "شوف النتيجة" : "الجولة الجاية") : h("p", { class: "muted" }, "صاحب الغرفة يبدأ الجولة الجاية.")));
    }
    b.append(wrap, ownerBar());
  };

  let miniRun = { key: null, el: null, run: null, sent: null };
  VIEWS.mini = function (b, g) {
    const M = window.MINI, d = g.ch ? M.get(g.ch) : null, mt = myTeam();
    const key = g.round + "|" + pid, amIn = g.team[pid] !== undefined;
    if (g.stage !== "play" && miniRun.run) { miniRun.run.stop(); miniRun = { key: null, el: null, run: null, sent: null }; }
    const wrap = h("div", { style: "max-width:640px;margin-inline:auto;display:grid;gap:16px" });
    if (g.stage === "pick") {
      if (isOwner()) {
        const grid = h("div", { class: "mini-grid" });
        M.LIST.forEach((m) => grid.append(h("button", { class: "mini-card", type: "button", style: `--mc:${m.c}`, onclick: () => send({ k: "mpick", id: m.id }) },
          h("span", { class: "mi", html: M.icon(m.id, 24) }), h("span", { class: "tag" }, m.unit), h("h3", {}, m.name), h("p", {}, m.rule))));
        grid.append(h("button", { class: "mini-card rand", type: "button", onclick: () => send({ k: "mpick", id: "random" }) }, h("h3", {}, "🎲 عشوائي"), h("p", {}, "خل الحظ يختار")));
        wrap.append(h("div", {}, h("h2", { style: "font-size:1.8rem" }, "اختر التحدي"), h("p", { class: "muted" }, "الكل يلعب بنفس الوقت من جواله. أفضل نتيجة في كل فريق تنحسب، والفريق الأفضل ياخذ 200.")), grid);
      } else wrap.append(h("div", { class: "panel", style: "text-align:center;align-items:center" }, h("p", { class: "big-msg" }, "استعدوا..."), h("p", { class: "muted" }, "صاحب الغرفة يختار التحدي الجاي.")));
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
          h("button", { class: "btn btn-soft", type: "button", onclick: () => send({ k: "mpick", id: g.ch }) }, "نفس التحدي"),
          h("button", { class: "btn btn-soft", type: "button", onclick: () => send({ k: "mpick", id: "random" }) }, "🎲 عشوائي")) : h("p", { class: "muted" }, "صاحب الغرفة يختار الجاي.")));
    }
    b.append(wrap, ownerBar());
  };

  /* open straight into a room from a shared link: #room-ABCD */
  const m = location.hash.match(/^#room-([A-Za-z]{4})$/);
  if (m) open(m[1].toUpperCase());
})();
