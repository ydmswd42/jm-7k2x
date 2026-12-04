/* طبقة الحركة لهوية "سمرة البر": سماء ونجوم، تمرير ناعم (Lenis)، حركات GSAP.
   كل شي هنا اختياري: إذا ما انحملت المكتبات، الموقع يشتغل عادي. */
(() => {
  "use strict";
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const G = typeof window.gsap !== "undefined";
  const ST = G && typeof window.ScrollTrigger !== "undefined";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const overlayOpen = () => document.body.style.overflow === "hidden";
  if (ST) gsap.registerPlugin(ScrollTrigger);

  /* ---------- sky: stars + Suhail ---------- */
  (() => {
    const c = $("#sky"); if (!c || c.hidden) return;
    const x = c.getContext("2d"); let w, h, stars = [], dpr = Math.min(devicePixelRatio || 1, 2);
    const size = () => {
      w = c.width = innerWidth * dpr; h = c.height = innerHeight * dpr;
      const n = innerWidth < 600 ? 90 : 200;
      stars = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.3 + .3, p: Math.random() * 6 }));
    };
    size(); addEventListener("resize", size);
    const frame = (t) => {
      x.clearRect(0, 0, w, h);
      stars.forEach((s) => { x.globalAlpha = .3 + .7 * Math.abs(Math.sin(t / 1000 + s.p)); x.fillStyle = "#fff"; x.beginPath(); x.arc(s.x, s.y, s.r * dpr, 0, 7); x.fill(); });
      // Suhail belongs to the opening: it fades out as the page scrolls
      const fade = Math.max(0, 1 - scrollY / (innerHeight * .6));
      if (fade <= 0) return;
      const sx = w * .18, sy = h * .3 - scrollY * dpr * .5, R = 30 * dpr, g = x.createRadialGradient(sx, sy, 0, sx, sy, R);
      x.globalAlpha = (.85 + .15 * Math.sin(t / 520)) * fade; g.addColorStop(0, "#fff8de"); g.addColorStop(.25, "#ffd98a"); g.addColorStop(1, "#ffd98a00");
      x.fillStyle = g; x.beginPath(); x.arc(sx, sy, R, 0, 7); x.fill(); x.globalAlpha = 1;
    };
    if (RM) { frame(0); return; }
    const loop = (t) => { if (!document.hidden && !overlayOpen()) frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  })();

  /* ---------- smooth scroll ---------- */
  // Only on a mouse/trackpad: phones already scroll smoothly, and Lenis would swallow
  // touch scrolling inside the game windows. Those windows scroll on their own, so Lenis ignores them.
  // Lenis is fully destroyed while any game window is open (not just paused): a paused Lenis
  // still swallows the wheel and touch, which left only the scrollbar working inside games.
  let lenis = null;
  ["stage", "online", "modal"].forEach((id) => { const el = document.getElementById(id); if (el) el.setAttribute("data-lenis-prevent", ""); });
  const canSmooth = !RM && G && typeof window.Lenis !== "undefined" && matchMedia("(pointer: fine)").matches && !navigator.maxTouchPoints;
  const makeLenis = () => {
    if (lenis || !canSmooth || overlayOpen()) return;
    try {
      lenis = new Lenis({ duration: 1.1, smoothWheel: true, prevent: (node) => !!(node.closest && node.closest("#stage, #online, #modal")) });
      if (ST) lenis.on("scroll", ScrollTrigger.update);
    } catch (e) { lenis = null; }
  };
  const killLenis = () => { if (!lenis) return; try { lenis.destroy(); } catch (e) { /* */ } lenis = null; document.documentElement.classList.remove("lenis", "lenis-smooth", "lenis-stopped", "lenis-scrolling"); };
  if (canSmooth) {
    try {
      makeLenis();
      gsap.ticker.add((t) => { if (lenis) lenis.raf(t * 1000); }); gsap.ticker.lagSmoothing(0);
      new MutationObserver(() => (overlayOpen() ? killLenis() : makeLenis())).observe(document.body, { attributes: true, attributeFilter: ["style"] });
      document.addEventListener("click", (e) => {
        if (!lenis) return;
        const a = e.target.closest && e.target.closest('a[href^="#"]');
        if (!a || a.getAttribute("href").length < 2 || overlayOpen()) return;
        const t = document.querySelector(a.getAttribute("href")); if (!t) return;
        e.preventDefault(); lenis.scrollTo(t, { offset: -70 });
      });
    } catch (e) { lenis = null; }
  }

  /* ---------- headings enter word by word (Arabic letters stay joined) ---------- */
  const splitWords = (el) => {
    if (el.dataset.split) return; el.dataset.split = "1";
    const walk = (node) => [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const f = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((w) => { if (!w) return; if (/^\s+$/.test(w)) f.append(w); else { const s = document.createElement("span"); s.className = "w"; s.style.display = "inline-block"; s.textContent = w; f.append(s); } });
        n.replaceWith(f);
      } else if (n.nodeType === 1) walk(n);
    });
    walk(el);
  };
  const heads = [...$$(".hero h1"), ...$$(".band-head h2")];
  heads.forEach(splitWords);
  if (G && !RM) {
    // the hero plays once on load
    const h1 = $(".hero h1");
    if (h1) gsap.from($$(".w", h1), { yPercent: 110, rotate: 4, opacity: 0, duration: .9, ease: "back.out(1.5)", stagger: .09, delay: .15 });
    if (ST) heads.slice(1).forEach((h) => ScrollTrigger.create({ trigger: h, start: "top 88%", once: true,
      onEnter: () => gsap.from($$(".w", h), { yPercent: 100, opacity: 0, duration: .8, ease: "back.out(1.4)", stagger: .08 }) }));
  }

  /* ---------- hero facts count up ---------- */
  if (G && !RM) $$(".count").forEach((el) => {
    const to = +el.dataset.to, plus = el.dataset.plus ? "+" : "", o = { v: 0 };
    gsap.to(o, { v: to, duration: 1.8, ease: "power3.out", delay: .5, onUpdate: () => (el.textContent = plus + Math.round(o.v)) });
  });

  /* ---------- magnetic main button ---------- */
  if (G && !RM && matchMedia("(pointer: fine)").matches) $$(".mag").forEach((b) => {
    const area = b.closest(".actions") || b.parentElement;
    area.addEventListener("pointermove", (e) => {
      const r = b.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy);
      gsap.to(b, { x: d < 120 ? dx * .3 : 0, y: d < 120 ? dy * .3 : 0, duration: .4, ease: "power3.out" });
    });
    area.addEventListener("pointerleave", () => gsap.to(b, { x: 0, y: 0, duration: .7, ease: "elastic.out(1,.4)" }));
  });

  /* ---------- dunes follow the pointer ---------- */
  if (G && !RM) {
    const hero = $("#hero");
    if (hero) hero.addEventListener("pointermove", (e) => {
      const k = e.clientX / innerWidth - .5;
      $$(".dunes svg", hero).forEach((s) => gsap.to(s, { x: -k * +s.dataset.depth, duration: .9, ease: "power3.out" }));
    });
  }

  /* ---------- game cards are dealt onto the table ---------- */
  if (G && ST && !RM) {
    const list = $("#gamesList");
    if (list) ScrollTrigger.create({ trigger: list, start: "top 82%", once: true, onEnter: () => {
      const cards = $$(".game-card", list);
      gsap.from(cards, { y: -140, rotate: () => (Math.random() - .5) * 30, opacity: 0, duration: .75, ease: "power3.out", stagger: .07, clearProps: "transform,opacity" });
    } });
  }

  /* ---------- gold spark on every press ---------- */
  if (!RM) {
    const cv = document.createElement("canvas"); cv.id = "spark"; cv.setAttribute("aria-hidden", "true"); document.body.append(cv);
    const x = cv.getContext("2d"); let sp = [], running = false;
    const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
    const tick = () => {
      x.clearRect(0, 0, cv.width, cv.height);
      sp = sp.filter((s) => s.t < 1);
      sp.forEach((s) => {
        s.t += .06; const d = 6 + s.t * 26, e = 1 - s.t;
        x.strokeStyle = `rgba(245,198,107,${e})`; x.lineWidth = 2; x.beginPath();
        x.moveTo(s.x + Math.cos(s.a) * d, s.y + Math.sin(s.a) * d);
        x.lineTo(s.x + Math.cos(s.a) * (d + 9 * e), s.y + Math.sin(s.a) * (d + 9 * e)); x.stroke();
      });
      if (sp.length) requestAnimationFrame(tick); else running = false;
    };
    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest || !e.target.closest(".btn, .opt, .tile, .game-card, .mini-card, .cat-chip, .cell-btn")) return;
      for (let i = 0; i < 8; i++) sp.push({ x: e.clientX, y: e.clientY, a: (i / 8) * Math.PI * 2, t: 0 });
      if (!running) { running = true; tick(); }
    }, { passive: true });
  }
})();
