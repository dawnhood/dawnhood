/* DAWNHOOD home · the book engine (index.html only; HOME).
   Desktop (≥ 768px, motion allowed) = html.dh-h: 8 chapters + the footer sit on one fixed horizontal track. The wheel / trackpad /
   keys / touch move a target; the track eases toward it (one rAF loop, idle when still) and LOOPS: every panel is placed at its
   offset modulo the book length, so 007 → the navy footer → 000 again, with no clones.
   Phones and prefers-reduced-motion = html.dh-v: plain vertical sections, native scroll, no loop.
   Both modes: the fixed sky cross-fades the chapter gradients by position, and the chapter palette is written on <html>
   (--ink/--acc/--acc2/--on/--cink as "r g b", --dh-ink/--dh-acc/--dh-line for the shared top bar, data-tone + data-hour).
   Also: the bottom ruler (ticks, labels, the active pill; a top progress bar in dh-v), reveals ([data-rv], layout boxes checked on render,
   which sees CSS transforms), parallax ([data-px], via the `translate` property), the 001 cards that open one after another,
   hash links (#xray …, #scan/0x… goes to 004) and the live 3D mark (home-dawn-3d.js, loaded after first paint).
   Public: window.DAWNBOOK = { go(i | id), mode(), chapter() }; event 'dawn:chapter' on document (detail = index). */
(() => {
  'use strict';
  const D = document, W = window, R = D.documentElement;
  const book = D.querySelector('[data-book]'); if (!book) return;
  const track = book.querySelector('[data-track]');
  const chapters = [...track.querySelectorAll(':scope > .dh-ch')];
  const foot = D.getElementById('foot');
  const panels = foot ? [...chapters, foot] : chapters.slice();
  const N = chapters.length, NP = panels.length;
  const MQ_PHONE = matchMedia('(max-width: 767px)'), MQ_RED = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mod = (a, n) => ((a % n) + n) % n;
  R.classList.add('dh-js');

  /* ---------- palettes: the reference's three grounds (sky, butter, mint) + the navy footer ---------- */
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  //            ink        acc        acc2       on         cink       tone     hour
  const SKY = ['#070F36', '#070F36', '#8DC9F4', '#FFFFFF', '#070F36', 'light', 'sky'];
  const BUTTER = ['#070F36', '#92522D', '#92522D', '#FFFFFF', '#070F36', 'light', 'butter'];
  const MINT = ['#10291F', '#264B3C', '#264B3C', '#FFFFFF', '#10291F', 'light', 'mint'];
  const NAVY = ['#F0F9FE', '#8DC9F4', '#8DC9F4', '#070F36', '#070F36', 'dark', 'night'];
  const PAL = [SKY, BUTTER, MINT, SKY, BUTTER, SKY, MINT, SKY, NAVY]
    .map(([ink, acc, acc2, on, cink, tone, hour]) => ({ ink: hex(ink), acc: hex(acc), acc2: hex(acc2), on: hex(on), cink: hex(cink), tone, hour }));
  const sky = [...book.querySelectorAll('[data-sky-l]')];
  let palKey = '';
  function paint(i, j, k) {
    const a = PAL[i] || PAL[0], b = PAL[j] || PAL[0];
    const mix = (x, y) => x.map((v, n) => Math.round(v + (y[n] - v) * k));
    const key = i + ':' + j + ':' + k.toFixed(3);
    if (key === palKey) return; palKey = key;
    const ink = mix(a.ink, b.ink), acc = mix(a.acc, b.acc);
    const s = R.style;
    s.setProperty('--ink', ink.join(' ')); s.setProperty('--acc', acc.join(' ')); s.setProperty('--acc2', mix(a.acc2, b.acc2).join(' '));
    s.setProperty('--on', mix(a.on, b.on).join(' ')); s.setProperty('--cink', mix(a.cink, b.cink).join(' '));
    s.setProperty('--dh-ink', `rgb(${ink.join(',')})`); s.setProperty('--dh-acc', `rgb(${acc.join(',')})`); s.setProperty('--dh-line', `rgba(${ink.join(',')},.32)`);
    const top = k < 0.5 ? a : b;
    if (R.dataset.tone !== top.tone) R.dataset.tone = top.tone;
    if (R.dataset.hour !== top.hour) R.dataset.hour = top.hour;
    sky.forEach((el, n) => {
      const op = n === i ? 1 : n === j ? k : 0, z = n === j ? 2 : n === i ? 1 : 0;
      if (el._op !== op) { el.style.opacity = String(op); el._op = op; }
      if (el._z !== z) { el.style.zIndex = String(z); el._z = z; }
    });
  }

  /* ---------- ruler ---------- */
  const ruler = D.querySelector('[data-ruler]'), rTrack = ruler && ruler.querySelector('[data-ruler-track]'), pills = ruler ? [...ruler.querySelectorAll('[data-ruler-pill]')] : [];
  let labels = [];
  function buildRuler(ws, L) {
    if (!rTrack) return;
    rTrack.innerHTML = panels.map((p, i) => {
      const name = p.dataset.name, id = p.id;
      return `<div class="dh-ruler__seg" style="flex-basis:${(ws[i] / L * 100).toFixed(3)}%"><i class="dh-ruler__head"></i><i class="dh-ruler__body"></i>` +
        (name && id ? `<a class="dh-ruler__lab" href="#${id}" data-go="${i}">${name}</a>` : '') + '</div>';
    }).join('');
    labels = [...rTrack.querySelectorAll('.dh-ruler__lab')];
  }

  /* ---------- state ---------- */
  let mode = '', vw = 0, vh = 0, xs = [], ws = [], L = 1, C = 0, T = 0, raf = 0, last = 0, active = -1, rulerW = 0;
  let parallax = [], ys = [], hs = [];
  const four = D.querySelector('[data-four]'), fourCards = four ? [...four.children] : [];
  // the 3D mark sits in the hero's navy card and blends inside it (the card is isolated), so it simply moves with the hero panel
  function placeMark() { /* kept for setMode(); nothing to move */ }
  let fourQ = -1, fourStart = 0;

  function measure() {
    vw = W.innerWidth; vh = W.innerHeight;
    if (mode === 'h') {
      let x = 0;
      panels.forEach((p, i) => { const w = (parseFloat(p.style.getPropertyValue('--w')) || 100) / 100 * vw; p.style.width = w + 'px'; ws[i] = w; xs[i] = x; x += w; });
      L = x;
      buildRuler(ws, L);
      rulerW = rTrack ? rTrack.getBoundingClientRect().width : vw;
      pills.forEach((p) => { p.style.width = Math.max(26, vw / L * rulerW) + 'px'; });
      // parallax: centre of each element inside its panel, measured with the parallax off
      parallax = [...D.querySelectorAll('[data-px]')].map((el) => {
        el.style.translate = '';
        const pi = panels.findIndex((p) => p.contains(el)); if (pi < 0) return null;
        return { el, pi, cx: inPanel(el, panels[pi]) + el.offsetWidth / 2, f: parseFloat(el.dataset.px) || 0 };
      }).filter(Boolean);
      fourStart = four ? inPanel(four, panels[1]) : 0;
    } else {
      panels.forEach((p, i) => { p.style.width = ''; const r = p.getBoundingClientRect(); ys[i] = r.top + W.scrollY; hs[i] = r.height; });
    }
    measureReveals();
  }

  // layout x of an element inside its panel (offsetLeft chain: ignores the reveal and parallax transforms)
  function inPanel(el, panel) { let x = 0, n = el; while (n && n !== panel) { x += n.offsetLeft; n = n.offsetParent; } return x; }
  function setOn(p, on) { if (p._on === on) return; p._on = on; p.style.visibility = on ? '' : 'hidden'; p.classList.toggle('is-on', on); }

  function renderH() {
    const c = mod(C + vw / 2, L);
    for (let i = 0; i < NP; i++) {
      const p = panels[i], sx = mod(xs[i] - C + ws[i], L) - ws[i];
      const on = sx < vw + 40 && sx + ws[i] > -40;
      setOn(p, on); p._sx = sx;
      if (on) { const t = `translate3d(${sx.toFixed(2)}px,0,0)`; if (p._t !== t) { p.style.transform = t; p._t = t; } }
    }
    for (const o of parallax) {
      const p = panels[o.pi]; if (!p._on) continue;
      const v = -((p._sx + o.cx) - vw / 2) * o.f; o.el.style.translate = `${v.toFixed(1)}px 0`;
    }
    // 001: the four cards open one after another as their row crosses the screen
    if (four && panels[1]._on) {
      const r0 = fourStart + panels[1]._sx;
      const q = clamp((vw * 0.92 - r0) / (vw * 0.95), 0, 1) * 3;
      if (Math.abs(q - fourQ) > 0.004) { fourQ = q; openFour(q); }
    }
    // sky + palette: blend across each boundary, ±30% of the screen around it
    const h = vw * 0.3;
    let i = NP - 1;
    for (let n = 0; n < NP; n++) if (c >= xs[n] + h) i = n;
    if (c < xs[0] + h) i = NP - 1;
    const j = (i + 1) % NP, edge = j === 0 ? L : xs[j];
    const cc = i === NP - 1 && c < xs[0] + h ? c + L : c;
    const k = smooth(edge - h, edge + h, cc);
    paint(i, j, k);
    // ruler pill(s) + active label
    const px = mod(C, L) / L * rulerW;
    if (pills[0]) pills[0].style.transform = `translate3d(${px.toFixed(1)}px,0,0)`;
    if (pills[1]) pills[1].style.transform = `translate3d(${(px - rulerW).toFixed(1)}px,0,0)`;
    let a = 0; for (let n = 0; n < NP; n++) if (c >= xs[n]) a = n;
    setActive(a);
    checkReveals();
  }
  function openFour(q) {
    fourCards.forEach((li, i) => {
      const act = clamp(1 - Math.abs(q - i), 0, 1);
      li.style.flexGrow = (1 + 2.7 * act).toFixed(3);
      li.style.setProperty('--a', act.toFixed(3));
    });
  }

  function renderV() {
    const y = W.scrollY, c = y + vh * 0.5, h = vh * 0.25;
    let i = 0; for (let n = 0; n < NP; n++) if (c >= ys[n] + h) i = n;
    const j = Math.min(NP - 1, i + 1), edge = ys[j] || 1e9;
    const k = j === i ? 0 : smooth(edge - h, edge + h, c);
    paint(i, j, k);
    const max = Math.max(1, D.documentElement.scrollHeight - vh);
    if (ruler) ruler.style.setProperty('--prog', clamp(y / max, 0, 1).toFixed(4));
    let a = 0; for (let n = 0; n < NP; n++) if (c >= ys[n]) a = n;
    setActive(a);
    checkReveals();
  }

  function setActive(a) {
    if (a === active) return; active = a;
    labels.forEach((l) => l.classList.toggle('is-on', +l.dataset.go === a));
    D.dispatchEvent(new CustomEvent('dawn:chapter', { detail: a }));
  }

  /* ---------- motion loop (h) ---------- */
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16.7; last = now;
    const a = 1 - Math.pow(1 - 0.095, dt / 16.7);
    C += (T - C) * a;
    if (Math.abs(T - C) < 0.25) C = T;
    renderH();
    if (C !== T) raf = requestAnimationFrame(frame); else last = 0;
  }
  const kick = () => { if (!raf && mode === 'h') { last = 0; raf = requestAnimationFrame(frame); } };

  function go(target, o = {}) {
    let i = typeof target === 'number' ? target : panels.findIndex((p) => p.id === String(target).replace(/^#/, ''));
    if (i < 0) return false;
    if (mode === 'h') {
      let t = xs[i];
      if (o.forward) { while (t < C - 2) t += L; while (t - L > C + 2) t -= L; }
      else t = xs[i] + Math.round((C - xs[i]) / L) * L;
      if (o.instant) { C = T = t; renderH(); } else { T = t; kick(); }
    } else {
      const top = panels[i].getBoundingClientRect().top + W.scrollY;
      W.scrollTo({ top, behavior: o.instant || MQ_RED.matches ? 'auto' : 'smooth' });
    }
    return true;
  }
  // bring any element (focus, a scan result) into view
  function show(el) {
    if (mode !== 'h') { el.scrollIntoView({ block: 'center', behavior: MQ_RED.matches ? 'auto' : 'smooth' }); return; }
    // layout position (a panel off screen keeps a stale transform, so no getBoundingClientRect here)
    const pi = panels.findIndex((p) => p.contains(el)); if (pi < 0) return;
    const p = panels[pi], w = el.offsetWidth, ox = inPanel(el, p);
    if (p._on) { const x = p._sx + ox; if (x >= vw * 0.04 && x + w <= vw * 0.96) return; }
    let t = xs[pi] + ox - Math.max(vw * 0.06, (vw - w) / 2);
    while (t < T - L / 2) t += L; while (t > T + L / 2) t -= L;
    T = t; kick();
  }

  /* ---------- input (h) ---------- */
  const menuOpen = () => { const m = D.getElementById('menu'); return !!(m && !m.hidden); };
  const typing = (t) => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
  function scrollsInside(t, dy) {
    const el = t && t.closest && t.closest('textarea, [data-scroll]'); if (!el) return false;
    return dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0;
  }
  W.addEventListener('wheel', (e) => {
    if (mode !== 'h' || e.ctrlKey || menuOpen()) return;
    if (scrollsInside(e.target, e.deltaY)) return;
    e.preventDefault();
    let d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (e.deltaMode === 1) d *= 32; else if (e.deltaMode === 2) d *= vw;
    T += clamp(d, -vw * 0.6, vw * 0.6) * 1.15; kick();
  }, { passive: false });
  let tx = 0, ty = 0, tv = 0, tt = 0, touching = false;
  W.addEventListener('touchstart', (e) => { if (mode !== 'h' || menuOpen()) return; const p = e.touches[0]; tx = p.clientX; ty = p.clientY; tv = 0; tt = performance.now(); touching = true; }, { passive: true });
  W.addEventListener('touchmove', (e) => {
    if (mode !== 'h' || !touching || typing(e.target)) return;
    const p = e.touches[0], dx = tx - p.clientX, dy = ty - p.clientY, now = performance.now();
    const d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    e.preventDefault(); T += d * 1.4; tv = d / Math.max(1, now - tt); tx = p.clientX; ty = p.clientY; tt = now; kick();
  }, { passive: false });
  W.addEventListener('touchend', () => { if (mode !== 'h' || !touching) return; touching = false; T += clamp(tv, -4, 4) * 260; kick(); }, { passive: true });
  W.addEventListener('keydown', (e) => {
    if (mode !== 'h' || menuOpen() || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key; let d = 0;
    if (k === 'ArrowRight' || k === 'ArrowDown') d = vw * 0.3;
    else if (k === 'ArrowLeft' || k === 'ArrowUp') d = -vw * 0.3;
    else if (k === 'PageDown' || (k === ' ' && !e.shiftKey)) d = vw * 0.85;
    else if (k === 'PageUp' || (k === ' ' && e.shiftKey)) d = -vw * 0.85;
    else if (k === 'Home') { e.preventDefault(); go(0); return; }
    else if (k === 'End') { e.preventDefault(); go(N - 1); return; }
    if (!d) return;
    if (k === ' ' && e.target.closest && e.target.closest('button, a')) return;
    e.preventDefault(); T += d; kick();
  });
  D.addEventListener('focusin', (e) => { if (mode === 'h' && e.target instanceof Element && book.contains(e.target) && !e.target.closest('.dh-ruler')) show(e.target); });

  // in-page links: chapters (#xray), [data-go] buttons, the ruler
  D.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"], [data-go]'); if (!a) return;
    if (a.hasAttribute('data-link')) return;
    const href = a.getAttribute('href') || '';
    const gi = a.dataset.go != null ? +a.dataset.go : panels.findIndex((p) => '#' + p.id === href);
    if (gi >= 0 && !Number.isNaN(gi)) { e.preventDefault(); go(gi, { forward: a.dataset.go != null && !a.closest('.dh-ruler') }); try { history.replaceState(null, '', '#' + panels[gi].id); } catch (x) { /* file:// */ } return; }
    if (href.length > 1 && mode === 'h') { const t = D.getElementById(href.slice(1)); if (t && book.contains(t)) { e.preventDefault(); show(t); } }
  });

  // palette pills: click copies the colour
  D.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-hex]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.hex); b.classList.add('is-copied'); setTimeout(() => b.classList.remove('is-copied'), 1400); } catch (x) { /* no clipboard */ }
  });

  /* ---------- reveals ---------- */
  // Geometry, not IntersectionObserver: a reveal's hidden state (clip-path inset 100%, a 38vw slide) hides it from IO,
  // so the engine checks layout boxes (offset chain, no transforms) against the screen on every render.
  let rvList = [], rvReady = false;
  function rvTargets() {
    const els = [...D.querySelectorAll('[data-rv]:not(.is-in)')].filter((el) => !el.closest('[data-duo]'));
    const duos = [...D.querySelectorAll('[data-duo]')].filter((d) => d.querySelector('[data-rv]:not(.is-in)'));
    return els.concat(duos);
  }
  function rvBox(el, stop) { let x = 0, y = 0, n = el; while (n && n !== stop) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y }; }
  function measureReveals() {
    if (!rvReady) return;
    rvList = rvTargets().map((el) => {
      const pi = panels.findIndex((p) => p.contains(el));
      const b = rvBox(el, mode === 'h' && pi >= 0 ? panels[pi] : null);
      return { el, pi, x: b.x, y: b.y, w: el.offsetWidth, h: el.offsetHeight };
    });
  }
  function reveal(el, d) {
    const group = el.matches('[data-duo]') ? [...el.querySelectorAll('[data-rv]')] : [el];
    group.forEach((g) => { if (!g.style.getPropertyValue('--d')) g.style.setProperty('--d', (g.matches('[data-rv="pill"]') ? d + (+getComputedStyle(g).getPropertyValue('--i') || 0) * 70 : d) + 'ms'); g.classList.add('is-in'); });
  }
  function checkReveals() {
    if (!rvReady || !rvList.length) return;
    let n = 0;
    rvList = rvList.filter((o) => {
      let vis;
      if (mode === 'h') {
        const p = panels[o.pi];
        if (!p) vis = true; else { if (!p._on) return true; const x = p._sx + o.x; vis = x < vw * 0.96 && x + o.w > vw * 0.04; }
      } else {
        const b = rvBox(o.el, null), top = b.y - W.scrollY; o.h = o.el.offsetHeight;
        vis = top < vh * 0.94 && top + o.h > vh * 0.03;
      }
      if (!vis) return true;
      reveal(o.el, Math.min(n++, 6) * 90); return false;
    });
  }
  function watchReveals() { rvReady = true; measureReveals(); checkReveals(); }
  W.DAWNBOOK_reveal = () => { measureReveals(); checkReveals(); };

  /* ---------- modes ---------- */
  function setMode() {
    const next = MQ_PHONE.matches || MQ_RED.matches ? 'v' : 'h';
    const frac = mode === 'h' && L > 1 ? mod(C, L) / L : null;
    const was = mode; mode = next;
    R.classList.toggle('dh-h', mode === 'h'); R.classList.toggle('dh-v', mode === 'v');
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    panels.forEach((p) => { p.style.transform = ''; p.style.visibility = ''; p._t = ''; p._on = undefined; p.classList.add('is-on'); });
    D.querySelectorAll('[data-px]').forEach((el) => { el.style.translate = ''; });
    fourCards.forEach((li) => { li.style.flexGrow = ''; li.style.removeProperty('--a'); }); fourQ = -1;
    if (mode === 'h') W.scrollTo(0, 0);
    placeMark();
    measure();
    if (mode === 'h') {
      if (frac != null) C = T = frac * L;
      renderH();
    } else {
      renderV();
      if (was === 'h') { const i = Math.max(0, active); W.scrollTo(0, ys[i] || 0); }
    }
  }
  let rzT = 0;
  W.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => { const want = MQ_PHONE.matches || MQ_RED.matches ? 'v' : 'h'; if (want !== mode) setMode(); else { const frac = mode === 'h' ? mod(C, L) / L : 0; measure(); if (mode === 'h') { C = T = frac * L; renderH(); } else renderV(); } }, 120); });
  W.addEventListener('scroll', () => { if (mode === 'v' && !raf) raf = requestAnimationFrame(() => { raf = 0; renderV(); }); }, { passive: true });
  MQ_PHONE.addEventListener('change', setMode); MQ_RED.addEventListener('change', setMode);
  if ('ResizeObserver' in W) { let t = 0; new ResizeObserver(() => { if (mode !== 'v') return; clearTimeout(t); t = setTimeout(() => { measure(); renderV(); }, 150); }).observe(track); }

  /* ---------- 3D mark (after first paint) ---------- */
  function mount3d() {
    const host = D.querySelector('[data-mark3d]'); if (!host || new URLSearchParams(location.search).get('gl') === '0') return;
    const go3d = () => import('./home-dawn-3d.js?v=e878307e25').then((m) => { W.DAWNMARK = m.startMark(host, { still: MQ_RED.matches }); }).catch(() => { /* the poster stays */ });
    if (D.readyState === 'complete') requestAnimationFrame(go3d); else W.addEventListener('load', () => requestAnimationFrame(go3d), { once: true });
  }

  /* ---------- boot ---------- */
  setMode();
  // a deep link opens on its chapter: #xray, #verify … ; #scan/0x… opens 004 (home-dawn-live.js runs the scan)
  const h0 = location.hash.slice(1);
  if (h0) { const id = /^scan\//.test(h0) ? 'xray' : h0; const i = panels.findIndex((p) => p.id === id); if (i >= 0) go(i, { instant: true }); else { const t = D.getElementById(h0); if (t && book.contains(t) && mode === 'h') { const pi = panels.findIndex((p) => p.contains(t)); if (pi >= 0) go(pi, { instant: true }); } } }
  requestAnimationFrame(() => { R.classList.remove('dh-pre'); watchReveals(); });
  // fonts and photos change sizes: re-measure once they are in
  if (D.fonts && D.fonts.ready) D.fonts.ready.then(() => { const frac = mode === 'h' ? mod(C, L) / L : 0; measure(); if (mode === 'h') { C = T = frac * L; renderH(); } else renderV(); });
  W.addEventListener('load', () => { if (mode === 'v') { measure(); renderV(); } });
  W.addEventListener('hashchange', () => { const id = location.hash.slice(1).replace(/^scan\/.*/, 'xray'); const i = panels.findIndex((p) => p.id === id); if (i >= 0) go(i); });
  mount3d();

  // jump(x): place the book at x px instantly (screenshots, tests); x in viewport widths when vw: true
  const jump = (x, o = {}) => { if (mode !== 'h') return; C = T = o.vw ? x * vw : x; renderH(); };
  W.DAWNBOOK = { go, show, jump, mode: () => mode, chapter: () => active, panels, length: () => L };
})();
