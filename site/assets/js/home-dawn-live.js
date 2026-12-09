/* DAWNHOOD home · the live chapters (index.html only; HOME). Real data only; anything from fixtures or examples carries a badge.
   - 000 ticker: newest + nearest-to-graduating Pons launches (/api/pons/radar) and the ETH price (/api/prices); a tap x-rays it.
   - 002 Receipt Chain: a throwaway key made in this browser signs 4 chained receipts (SK.makeReceipt: n + prev), the log is checked
     with SK.verifyLog (CHAINLOG); "change one character in #2" shows where the chain breaks. The key's chain head is cleared after.
   - 003 Verify: receipt #1 as editable JSON; every edit re-runs SK.verifyReceipt (recover the signer); flip one character → INVALID.
   - 004 CA X-ray: Rug Shield's default rules (window.ohShield → XRAY) + the Proof Score (XRAY.score + XRAY.scoreExtras) when present.
   - 005 Pons Radar: live list, three sorts, refreshed while on screen; a row x-rays the coin in 004.
   - 006 Open Book: config.devWallets with live balances (eth_call balanceOf via /api/rpc) and the Dawn Seal (/api/seal/latest,
     checked here with DAWNSEAL.check against /api/seal/key). Until the CA exists: "listed here before the CA goes live".
   Polls only while the tab is visible. Times in UTC. */
(() => {
  'use strict';
  const D = document, W = window, CFG = W.DAWNHOOD || {};
  const $ = (s, r = D) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EXP = (CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const PONS = 'https://ponsfamily.com/launchpad/';
  const ADDR = /0x[0-9a-fA-F]{40}/;
  const CRUDE = /p[\W_]*[e3=][\W_]*n[\W_]*[i1!][\W_]*s|f[\W_]*u[\W_]*c[\W_]*k|n[i1]gg|porn|\bsex|\bcum\b|cock|dick|puss|rape|nazi|hitler|shit|t[o0]pl[e3]ss|nud[e3]|n[a4]k[e3]d|b[o0]{2}b|\bt[i1]ts?\b|hentai|onlyfans/i;
  const clean = (x) => x && x.ca && !CRUDE.test((x.symbol || '') + ' ' + (x.name || ''));
  const sym = (s) => '$' + String(s || '?').replace(/^\$/, '').slice(0, 14);
  const short = (a, n = 6) => (a ? String(a).slice(0, n) + '…' + String(a).slice(-4) : '');
  const usd = (v) => { v = Number(v); if (!Number.isFinite(v) || v <= 0) return '–'; const f = (n, u) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') + u;
    return '$' + (v >= 1e9 ? f(v / 1e9, 'b') : v >= 1e6 ? f(v / 1e6, 'm') : v >= 1e3 ? f(v / 1e3, 'k') : f(v, '')); };
  const age = (s) => { if (!s) return '–'; const d = Math.max(0, Date.now() / 1000 - s); return d < 60 ? Math.floor(d) + 's' : d < 3600 ? Math.floor(d / 60) + 'm' : d < 86400 ? Math.floor(d / 3600) + 'h' : Math.floor(d / 86400) + 'd'; };
  const pct = (p) => (p == null || !Number.isFinite(Number(p)) ? null : Math.round(Number(p) * 1000) / 10);
  const ART_OK = /^https:\/\/(gateway\.pinata\.cloud|ipfs\.filebase\.io|ipfs\.io|[a-z0-9]+\.ipfs\.(w3s\.link|dweb\.link|nftstorage\.link))\//i;
  const artUrl = (u) => { u = String(u || ''); const m = u.match(/^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]{40,})/); if (m) return 'https://dbk-vercel.vercel.app/api/ipfs/content/' + m[1]; return ART_OK.test(u) ? u : ''; };
  const utc = (d) => new Date(d).toISOString().slice(11, 19) + ' UTC';
  const utcFull = (d) => new Date(d).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const book = () => W.DAWNBOOK;
  const toXray = () => { const b = book(); if (b) b.go('xray', { forward: false }); };

  /* ---------- shared Pons reader (10 s cache, shared calls) ---------- */
  const RC = new Map();
  async function radar(sort) {
    const hit = RC.get(sort);
    if (hit && (hit.p || Date.now() - hit.at < 10000)) { const v = hit.p ? await hit.p : hit.v; return { ...v, items: v.items.slice() }; }
    const q = sort === 'progress' ? 'sort=progress&stage=curve' : 'sort=' + sort;
    const p = (async () => {
      const r = await fetch('/api/pons/radar?' + q, { cache: 'no-store' });
      if (!r.ok) throw new Error('pons ' + r.status);
      const d = await r.json();
      return { items: (d.items || []).filter(clean), example: r.headers.get('x-dawnhood-example') === '1', at: Date.now() };
    })();
    RC.set(sort, { p });
    try { const v = await p; RC.set(sort, { v, at: Date.now() }); return { ...v, items: v.items.slice() }; } catch (e) { RC.delete(sort); throw e; }
  }
  const loopWhile = (fn, ms, cond) => { let t = 0; const run = async () => { clearTimeout(t); if (!D.hidden && cond()) { try { await fn(); } catch (e) { /* keep the last good view */ } } t = setTimeout(run, ms); }; D.addEventListener('visibilitychange', () => { if (!D.hidden) run(); }); return run; };

  /* ================= 000 · ticker ================= */
  const tickRun = $('[data-tick-run]'), tickEth = $('[data-tick-eth]');
  // the hero board: 5 coins (newest, nearest to graduation, or the visitor's own ★ list), each a tap away from a rug check (real Pons data, 30 s)
  const boardList = $('[data-board-list]'), BOARD = { tab: 'new', new: [], near: [], mine: [], example: false }, BYCA = new Map();
  // ★ list: kept in this browser only (localStorage), up to 10 coins
  const WKEY = 'dh-watch', AKEY = 'dh-alerts';
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  let WATCH = (() => { try { const v = JSON.parse(lsGet(WKEY) || '[]'); return Array.isArray(v) ? v.filter((x) => x && /^0x[0-9a-f]{40}$/.test(x.ca)).slice(0, 10) : []; } catch (e) { return []; } })();
  const isW = (ca) => WATCH.some((x) => x.ca === String(ca).toLowerCase());
  const wUi = () => { const n = $('[data-board-n]'); if (n) n.textContent = WATCH.length ? String(WATCH.length) : ''; };
  let msgT = 0;
  const boardMsg = (t) => { const m = $('[data-board-msg]'); if (!m) return; m.textContent = t; m.hidden = false; clearTimeout(msgT); msgT = setTimeout(() => { m.hidden = true; }, 4200); };
  function wToggle(ca) {
    ca = String(ca).toLowerCase(); const x = BYCA.get(ca) || { ca };
    if (isW(ca)) { WATCH = WATCH.filter((w) => w.ca !== ca); BOARD.mine = BOARD.mine.filter((m) => String(m.ca).toLowerCase() !== ca); }
    else {
      if (WATCH.length >= 10) { boardMsg('Your ★ list holds 10 coins. Remove one first.'); return; }
      WATCH = [{ ca, symbol: String(x.symbol || '').slice(0, 24) }, ...WATCH]; if (x.symbol) BOARD.mine.unshift(x);
      boardMsg('★ ' + sym(x.symbol) + ' kept in this browser. Open the ★ tab any time.');
    }
    lsSet(WKEY, JSON.stringify(WATCH)); wUi(); drawBoard();
  }
  async function fillMine() {
    if (!WATCH.length) { BOARD.mine = []; return; }
    const r = await fetch('/api/pons/coins?ca=' + WATCH.map((w) => w.ca).join(','), { cache: 'no-store' }); const j = r.ok ? await r.json() : null;
    if (j && Array.isArray(j.items)) BOARD.mine = j.items.filter((x) => x && !x.missing && x.ca);
  }
  function row(x) {
    const ca = String(x.ca).toLowerCase(), art = artUrl(x.art), p = pct(x.progress), grad = x.stage === 'graduated', on = isW(ca), known = x.symbol != null && (x.marketCapUsd != null || x.stage);
    const right = grad ? 'pool' : p == null ? '–' : p + '%';
    return `<li><button type="button" class="dh-board__row" data-ca="${esc(ca)}" style="--p:${grad ? 1 : p == null ? 0 : Math.min(1, p / 100)}" aria-label="rug check ${esc(sym(x.symbol))}">
        <span class="dh-board__av"${art ? ` style="background-image:url('${esc(art)}')"` : ''}>${art ? '' : esc(String(x.symbol || '?').replace(/^\$/, '').slice(0, 2).toUpperCase())}</span>
        <span class="dh-board__s"><b>${esc(sym(x.symbol))}</b><small>${known ? esc(age(x.createdAt)) + ' old' : 'reading…'}</small></span>
        <span class="dh-board__m">${esc(usd(x.marketCapUsd))}<small>mc</small></span>
        <span class="dh-board__g">${esc(right)}<small>${grad ? 'graduated' : 'to graduate'}</small></span></button><button type="button" class="dh-board__star${on ? ' is-on' : ''}" data-star="${esc(ca)}" aria-pressed="${on}" aria-label="${on ? 'remove ' + esc(sym(x.symbol)) + ' from' : 'add ' + esc(sym(x.symbol)) + ' to'} your list" title="${on ? 'remove from' : 'keep in'} your ★ list">${on ? '★' : '☆'}</button></li>`;
  }
  function drawBoard() {
    [...BOARD.new, ...BOARD.near, ...BOARD.mine].forEach((x) => { if (x && x.ca) BYCA.set(String(x.ca).toLowerCase(), x); });
    const items = BOARD.tab === 'mine' ? WATCH.map((w) => BOARD.mine.find((m) => String(m.ca).toLowerCase() === w.ca) || BYCA.get(w.ca) || { ca: w.ca, symbol: w.symbol }) : (BOARD[BOARD.tab] || []);
    if (!items.length) { boardList.innerHTML = `<li class="dh-board__wait">${BOARD.tab === 'mine' ? 'tap ☆ on any coin to keep it here' : 'no coins to show right now'}</li>`; return; }
    boardList.innerHTML = items.map(row).join('') + (BOARD.example && BOARD.tab !== 'mine' ? '<li class="dh-board__wait"><span class="dh-badge dh-badge--ex">example</span></li>' : '');
  }
  // alerts (browser notifications, only while this tab is open): new Pons coins, and ★ coins at 90%+ to graduate or graduated
  const bell = $('[data-board-bell]'), canN = 'Notification' in W;
  let alertsOn = canN && Notification.permission === 'granted' && lsGet(AKEY) === '1', seenNew = 0;
  const STATE = new Map();
  const bellUi = () => { if (!bell) return; if (!canN) { bell.hidden = true; return; } bell.classList.toggle('is-on', alertsOn); bell.setAttribute('aria-pressed', String(alertsOn)); $('span', bell).textContent = alertsOn ? 'alerts on' : 'alerts off'; };
  function notify(title, body, ca) {
    try { const n = new Notification(title, { body, icon: '/icon-192.png', tag: 'dh-' + ca }); n.onclick = () => { try { W.focus(); } catch (e) { /* ok */ } n.close(); toXray(); scan(ca); }; } catch (e) { /* the browser refused */ }
  }
  function checkAlerts(newest) {
    if (!alertsOn) return;
    const top = Math.max(0, ...newest.map((x) => x.createdAt || 0));
    if (!seenNew) seenNew = top;
    else {
      const fresh = newest.filter((x) => (x.createdAt || 0) > seenNew).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      if (fresh.length) { seenNew = top; const x = fresh[0]; notify(fresh.length > 1 ? fresh.length + ' new coins on Pons' : 'New on Pons: ' + sym(x.symbol), (fresh.length > 1 ? 'Newest ' + sym(x.symbol) + ' · ' : '') + 'mc ' + usd(x.marketCapUsd) + ' · tap for a rug check', x.ca); }
    }
    BOARD.mine.forEach((x) => {
      const ca = String(x.ca).toLowerCase(), p = pct(x.progress), st = x.stage === 'graduated' ? 'grad' : p != null && p >= 90 ? 'near' : 'low', was = STATE.get(ca);
      if (was && was !== st && st === 'grad') notify('★ ' + sym(x.symbol) + ' graduated', 'It trades on a pool now · mc ' + usd(x.marketCapUsd), ca);
      else if (was === 'low' && st === 'near') notify('★ ' + sym(x.symbol) + ' is ' + p + '% to graduate', 'mc ' + usd(x.marketCapUsd) + ' · tap for a rug check', ca);
      STATE.set(ca, st);
    });
  }
  if (bell) {
    bellUi();
    bell.addEventListener('click', async () => {
      if (alertsOn) { alertsOn = false; lsSet(AKEY, null); bellUi(); boardMsg('Alerts off.'); return; }
      let perm = Notification.permission; if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; } }
      if (perm !== 'granted') { boardMsg('Notifications are blocked for this site. Allow them in your browser settings, then tap again.'); return; }
      alertsOn = true; lsSet(AKEY, '1'); seenNew = 0; bellUi(); boardMsg('Alerts on: new Pons coins and your ★ coins near graduation, while this tab is open.');
    });
    // a hidden tab still checks once a minute while alerts are on (the visible loop below does it every 30 s)
    setInterval(async () => { if (!alertsOn || !D.hidden) return; try { const [a] = await Promise.all([radar('newest'), fillMine()]); checkAlerts(a.items); } catch (e) { /* next minute */ } }, 60000);
  }
  wUi();
  let tried = false;
  async function fillTick() {
    const [a, b] = await Promise.all([radar('newest'), radar('progress')]);
    const newest = a.items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8), near = b.items.slice(0, 6);
    const it = (x, k) => `<button class="dh-tick__i" type="button" data-ca="${esc(x.ca)}" title="x-ray ${esc(sym(x.symbol))}"><b>${esc(sym(x.symbol))}</b>${k === 'new' ? `<span>new ${esc(age(x.createdAt))}</span>` : `<span><em>${esc(pct(x.progress))}%</em> to graduate</span>`}<span>mc ${esc(usd(x.marketCapUsd))}</span></button>`;
    const html = newest.map((x) => it(x, 'new')).join('') + near.map((x) => it(x, 'near')).join('') + (a.example ? '<span class="dh-tick__i"><span class="dh-badge dh-badge--ex">example</span></span>' : '');
    if (html && tickRun) { tickRun.innerHTML = html + html; tickRun.removeAttribute('data-still'); tickRun.style.setProperty('--kt', Math.max(40, Math.round(tickRun.scrollWidth / 2 / 40)) + 's'); }
    if (boardList) { try { await fillMine(); } catch (e) { /* keep the last ★ data */ } BOARD.new = newest.slice(0, 5); BOARD.near = near.slice(0, 5); BOARD.example = !!a.example; drawBoard(); checkAlerts(a.items); }
    if (!tried) { tried = true; tryChips(newest, near); }
    try {
      const r = await fetch('/api/prices', { cache: 'no-store' }); const j = r.ok ? await r.json() : null, p = j && j.prices && j.prices['0x0000000000000000000000000000000000000000'];
      if (p && tickEth) tickEth.textContent = 'eth $' + Number(p).toLocaleString('en-US', { maximumFractionDigits: 0 });
    } catch (e) { /* no price, no label */ }
  }
  if (tickRun) tickRun.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); if (b) { toXray(); scan(b.dataset.ca); } });
  if (boardList) {
    boardList.addEventListener('click', (e) => { const st = e.target.closest('[data-star]'); if (st) { wToggle(st.dataset.star); return; } const b = e.target.closest('[data-ca]'); if (b) { toXray(); scan(b.dataset.ca); } });
    D.querySelectorAll('[data-board-tab]').forEach((t) => t.addEventListener('click', () => {
      BOARD.tab = t.dataset.boardTab; D.querySelectorAll('[data-board-tab]').forEach((x) => { const on = x === t; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); }); drawBoard();
    }));
  }
  if (tickRun || boardList) loopWhile(fillTick, 30000, () => true)();

  /* ================= 002 + 003 · receipts signed here, by a throwaway key ================= */
  const SK = () => W.SK;
  let LOG = null, LOG0 = null;
  function makeLog() {
    const S = SK(); if (!S || !S.newKey || !S.makeReceipt) return null;
    const k = S.newKey(), agent = S.address(k), t = Date.now() - 4 * 61000;
    const items = [
      ['rules', { dailyCapEth: '0.02', perMoveEth: '0.005', allow: 'pons launches', sample: true }],
      ['watch', { what: 'new pons launches', sample: true }],
      ['note', { text: 'a sample move, signed for this page', sample: true }],
      ['ask', { q: 'what did my agent do today?', sample: true }],
    ];
    const list = items.map(([kind, data], i) => S.makeReceipt(k, kind, data, new Date(t + i * 61000)));
    try { if (S.setHead) S.setHead(agent, null); } catch (e) { /* storage blocked */ }
    return list;
  }
  const hashOf = (r) => { const S = SK(); try { return S.receiptHash ? S.receiptHash(r) : S.hex(S.kec(S.receiptText(r))); } catch (e) { return ''; } };

  const chainBox = $('[data-chain]'), chainList = $('[data-chain-list]'), chainSt = $('[data-chain-status]'), tamperB = $('[data-chain-tamper]'), fixB = $('[data-chain-fix]');
  function drawChain(list, changedAt = -1, mark = -1) {
    const S = SK(); if (!chainList || !S) return;
    let rep = null; try { rep = S.verifyLog ? S.verifyLog(list) : null; } catch (e) { rep = null; }
    const broken = rep && rep.brokenAt != null ? rep.brokenAt : changedAt;
    chainList.innerHTML = list.map((r, i) => {
      const bad = i === broken || i === changedAt, cut = !bad && broken >= 0 && i > broken;
      const data = JSON.stringify(r.data);
      const dataHtml = i === changedAt && mark >= 0 ? esc(data.slice(0, mark)) + '<mark>' + esc(data[mark]) + '</mark>' + esc(data.slice(mark + 1)) : esc(data);
      return `<li class="dh-rc${bad ? ' is-bad' : ''}${cut ? ' is-cut' : ''}"><div class="dh-card">
        <p class="dh-rc__n"><b>#${esc(r.n)}</b><span>${esc(r.kind)}</span></p>
        <dl><div><dt>at</dt><dd>${esc(utcFull(r.at))}</dd></div>
        <div><dt>prev</dt><dd class="${i ? 'is-link' : ''}">${esc(r.prev === '0x0' ? '0x0 · the first' : short(r.prev, 10))}</dd></div>
        <div><dt>data</dt><dd>${dataHtml}</dd></div>
        <div><dt>hash</dt><dd>${esc(short(hashOf(r), 10))}</dd></div>
        <div><dt>sig</dt><dd>${esc(short(r.sig, 10))}</dd></div></dl>
        <p class="dh-rc__st">${bad ? 'signature no longer matches' : cut ? 'chain broken before this one' : 'signature ok' + (i ? ' · prev matches #' + (i - 1) : '')}</p>
      </div><i class="dh-rc__link" aria-hidden="true"></i></li>`;
    }).join('');
    if (chainSt) {
      const ok = rep ? rep.ok : broken < 0;
      chainSt.className = 'dh-pill-st ' + (ok ? 'is-ok' : 'is-bad');
      $('span', chainSt).textContent = rep && rep.verdict ? rep.verdict : ok ? 'chain intact · ' + list.length + ' receipts' : 'broken at #' + broken;
    }
  }
  function tamper() {
    if (!LOG0) return;
    const list = LOG0.map((r) => JSON.parse(JSON.stringify(r)));
    const d = list[2].data, t = String(d.text || ''), i = Math.max(0, t.indexOf('move') + 3);
    const ch = t[i] || 'e', flip = ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase();
    d.text = t.slice(0, i) + flip + t.slice(i + 1);
    const js = JSON.stringify(d), mark = js.indexOf(JSON.stringify(d.text)) + 1 + i;
    drawChain(list, 2, mark);
    tamperB.hidden = true; fixB.hidden = false;
  }
  function untamper() { drawChain(LOG0); tamperB.hidden = false; fixB.hidden = true; }
  if (tamperB) tamperB.addEventListener('click', tamper);
  if (fixB) fixB.addEventListener('click', untamper);

  // 003 · verify demo
  const vfIn = $('[data-vf-in]'), vfSt = $('[data-vf-st]'), vfAgent = $('[data-vf-agent]'), vfSigner = $('[data-vf-signer]'), vfWhy = $('[data-vf-why]');
  const vfFlip = $('[data-vf-flip]'), vfFix = $('[data-vf-fix]'), vfOpen = $('[data-vf-open]');
  let VF0 = '';
  function vfCheck() {
    const S = SK(); if (!S || !vfIn) return;
    const txt = vfIn.value;
    let v; try { v = S.verifyReceipt(txt); } catch (e) { v = { ok: false, reason: e.message }; }
    vfSt.textContent = v.ok ? 'VALID' : 'INVALID';
    vfSt.className = 'dh-vf__st ' + (v.ok ? 'is-ok' : 'is-bad');
    let named = ''; try { named = JSON.parse(txt).agent || ''; } catch (e) { named = ''; }
    vfAgent.textContent = named || '–';
    vfSigner.textContent = v.signer || '–';
    vfWhy.textContent = v.ok ? 'The signature recovers to the agent the receipt names' + (v.chain ? ' · #' + v.chain.n + ' of a chained log' : '') + '.' : (v.reason || 'This is not a valid receipt.');
    const changed = txt !== VF0; vfFix.hidden = !changed; vfFlip.hidden = changed;
  }
  function vfFlipOne() {
    if (!vfIn) return;
    const t = vfIn.value, at = t.indexOf('"watch"'), from = at > 0 ? t.indexOf('new pons', at) : -1;
    const i = from > 0 ? from + 4 : t.indexOf('"sig"') + 12;
    const c = t[i], f = /[0-9a-f]/.test(c) && from < 0 ? ((parseInt(c, 16) + 1) % 16).toString(16) : c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase();
    vfIn.value = t.slice(0, i) + f + t.slice(i + 1);
    vfCheck();
    vfWhy.textContent = 'One character changed (“' + c + '” → “' + f + '”). ' + vfWhy.textContent;
    try { vfIn.focus({ preventScroll: true }); vfIn.setSelectionRange(i, i + 1); } catch (e) { /* ignore */ }
  }
  if (vfIn) {
    vfIn.addEventListener('input', vfCheck);
    vfFlip.addEventListener('click', vfFlipOne);
    vfFix.addEventListener('click', () => { vfIn.value = VF0; vfCheck(); });
  }

  function startReceipts() {
    if (LOG0) return;
    const S = SK(); if (!S) return;
    try { LOG0 = makeLog(); } catch (e) { LOG0 = null; }
    if (!LOG0) { if (chainSt) $('span', chainSt).textContent = 'the signing library did not load'; return; }
    drawChain(LOG0); if (tamperB) tamperB.disabled = false;
    if (W.DAWNBOOK_reveal && chainBox) W.DAWNBOOK_reveal(chainBox);
    if (vfIn) {
      VF0 = JSON.stringify(LOG0[1], null, 2); vfIn.value = VF0; vfFlip.disabled = false; vfCheck();
      try { if (vfOpen && S.packReceipt) vfOpen.href = '/verify#r=' + S.packReceipt(LOG0[1]); } catch (e) { /* keep /verify */ }
    }
  }

  /* ================= 004 · CA X-ray + Proof Score ================= */
  const xrForm = $('[data-xr-form]'), xrIn = $('[data-xr-in]'), xrGo = $('[data-xr-go]'), xrTry = $('[data-xr-try]');
  const xrIdle = $('[data-xr-idle]'), xrLog = $('[data-xr-log]'), xrLines = $('[data-xr-lines]'), xrPct = $('[data-xr-pct]'), xrBar = $('[data-xr-bar]');
  const xrErr = $('[data-xr-err]'), xrOut = $('[data-xr-out]');
  let ctl = null, runId = 0, t0 = 0, lastLine = '';
  function tryChips(newest, near) {
    if (!xrTry) return;
    const pick = [newest[0] && [newest[0], 'new ' + age(newest[0].createdAt)], near[0] && [near[0], pct(near[0].progress) + '% to graduate'], near[1] && [near[1], pct(near[1].progress) + '% to graduate']].filter(Boolean);
    const chips = pick.map(([x, t]) => `<button class="dh-chip dh-chip--line" type="button" data-ca="${esc(x.ca)}"><b>${esc(sym(x.symbol))}</b> · ${esc(t)}</button>`);
    xrTry.insertAdjacentHTML('beforeend', chips.join(''));
    const ht = $('[data-hx-try]'); if (ht) { ht.insertAdjacentHTML('beforeend', chips.slice(0, 2).join('')); ht.classList.add('is-on'); }
  }
  const say = (m) => { xrErr.textContent = m; xrErr.hidden = false; };
  function line(text, phase) {
    let t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (phase && t.startsWith(phase + ' · ')) t = t.slice(phase.length + 3);
    if (!t || t === lastLine) return; lastLine = t;
    const li = D.createElement('li'); li.innerHTML = `<span>+${((performance.now() - t0) / 1000).toFixed(1)}s</span><span>${esc(phase || '')}</span><span>${esc(t.slice(0, 140))}</span>`;
    xrLines.appendChild(li); while (xrLines.children.length > 4) xrLines.firstElementChild.remove();
  }
  const setP = (p) => { if (!Number.isFinite(p)) return; p = Math.max(0.02, Math.min(1, p)); xrBar.style.setProperty('--p', String(p)); xrPct.textContent = Math.round(p * 100) + '%'; };
  async function scan(raw) {
    const S = W.ohShield, m0 = String(raw || '').match(ADDR);
    xrErr.hidden = true;
    if (!m0) { say('That is not a token address. Paste the 0x… contract of a Pons launch (42 characters).'); return; }
    const ca = m0[0].toLowerCase(); xrIn.value = m0[0];
    if (!S) { say('The X-ray did not load. Reload the page, or open the full X-ray in the app.'); return; }
    if (ctl) ctl.abort(); ctl = new AbortController(); const my = ++runId;
    try { history.replaceState(null, '', '#scan/' + ca); } catch (e) { /* file:// */ }
    t0 = performance.now(); lastLine = ''; xrLines.textContent = '';
    xrIdle.hidden = true; xrOut.hidden = true; xrLog.hidden = false; setP(0.02); xrGo.disabled = true;
    line('asking robinhood chain about ' + short(ca), 'chain');
    const X = W.XRAY;
    const exP = X && X.scoreExtras ? X.scoreExtras(ca, { signal: ctl.signal }).catch(() => null) : Promise.resolve(null);
    let m;
    try {
      m = await S.measure(ca, { signal: ctl.signal, onProgress: (p) => { if (my !== runId || !p) return; if (p.line) line(p.line, p.phase); if (Number.isFinite(p.pct)) setP(p.pct * 0.92); } });
    } catch (e) {
      if (my !== runId) return; xrGo.disabled = false; xrLog.hidden = true;
      if (e && (e.code === 'ABORTED' || e.name === 'AbortError')) return;
      xrIdle.hidden = false; say(e && e.code === 'BAD_ADDRESS' ? 'That is not a token contract address.' : 'Robinhood Chain did not answer just now. Try again in a moment.'); return;
    }
    line('reading owner, mint and source for the proof score', 'score'); setP(0.96);
    const ex = await Promise.race([exP, new Promise((r) => setTimeout(() => r(null), 9000))]);
    if (my !== runId) return;
    let sc = null; try { sc = X && typeof X.score === 'function' && m.report ? X.score(m.report, ex || {}) : null; } catch (e) { sc = null; }
    xrGo.disabled = false; xrLog.hidden = true;
    try { render(m, sc); } catch (e) { xrIdle.hidden = false; say('The result could not be drawn. Open the full X-ray in the app.'); }
  }
  // share the Proof Score: the X post is text; the 1200×675 card is a PNG (phones with Web Share send the file itself)
  const shareBox = $('[data-xr-sharebox]'); let lastShare = null;
  const host = () => (/^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname) || location.protocol === 'file:' ? 'dawnhood.xyz' : location.host);
  const postText = (r) => { const SS = W.DAWNSCORE; return (SS && SS.shareText ? SS.shareText(r.sc, r.m.symbol) : 'Proof Score ' + r.sc.score + '/100 on Robinhood Chain.') + '\n\nRug-check any Pons CA: ' + host(); };
  const cardBlob = (r) => new Promise((res) => { const SS = W.DAWNSCORE; if (!SS || !SS.drawCard) return res(null); const cv = D.createElement('canvas'); try { SS.drawCard(cv, r.sc, { symbol: r.m.symbol, ca: r.m.ca, name: r.m.name, date: new Date() }); cv.toBlob((b) => res(b), 'image/png'); } catch (e) { res(null); } });
  const fileName = (r) => 'dawnhood-proof-score-' + String(r.m.symbol || 'token').replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toLowerCase() + '.png';
  if (shareBox) shareBox.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-xr-share], [data-xr-card]'); if (!b || !lastShare) return; const r = lastShare;
    if (b.hasAttribute('data-xr-share')) {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        const blob = await cardBlob(r), file = blob && typeof File === 'function' ? new File([blob], fileName(r), { type: 'image/png' }) : null;
        try { if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: postText(r) }); return; } } catch (x) { if (x && x.name === 'AbortError') return; }
      }
      W.open('https://x.com/intent/post?text=' + encodeURIComponent(postText(r)), '_blank', 'noopener,noreferrer'); return;
    }
    const blob = await cardBlob(r); if (!blob) return;
    const a = D.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName(r); D.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    b.classList.add('is-done'); const t = b.querySelector('span'); if (t) { t.textContent = 'Card saved'; setTimeout(() => { t.textContent = 'Save the card'; b.classList.remove('is-done'); }, 2200); }
  });
  function render(m, sc) {
    const S = W.ohShield, R = S.defaults(), ev = S.evaluate(R, m.facts, m.why), F = S.fmt;
    if (m.error && Object.values(m.facts || {}).every((v) => v == null)) {
      xrIdle.hidden = false;
      say(m.error.code === 'EOA' ? 'This address is a wallet, not a token.' : m.error.code === 'NOT_TOKEN' ? 'This contract is not an ERC-20 token.' : 'The launch could not be read from Robinhood Chain just now. Try again.'); return;
    }
    $('[data-xr-name]').innerHTML = esc(sym(m.symbol)) + (m.name ? ' · ' + esc(String(m.name).slice(0, 40)) : '') + `<small>${esc(m.ca)}</small>`;
    const v = $('[data-xr-verdict]'); v.textContent = ev.ok ? 'Allow' : 'Refuse'; v.classList.toggle('is-refuse', !ev.ok);
    const broke = ev.reasons.filter((r) => !r.unverified).length, unread = ev.reasons.length - broke;
    $('[data-xr-sub]').textContent = ev.ok ? 'All ' + ev.on + ' default rules pass: with these rules our agent would let the buy through.' :
      (broke ? broke + ' of ' + ev.on + ' default rules broken' : '') + (broke && unread ? ', ' : '') + (unread ? unread + ' could not be checked' : '') + ': our agent would refuse the buy and sign the refusal.';
    $('[data-xr-full]').href = '/app#xray/' + m.ca; $('[data-xr-pons]').href = PONS + m.ca; $('[data-xr-exp]').href = EXP + '/token/' + m.ca;
    const ring = $('[data-xr-ring]'), rows = $('[data-xr-rows]');
    lastShare = sc && Number.isFinite(Number(sc.score)) ? { sc, m } : null; if (shareBox) shareBox.hidden = !lastShare;
    if (sc && Number.isFinite(Number(sc.score))) {
      const s = Math.round(Number(sc.score));
      ring.hidden = false; $('[data-xr-score]').textContent = String(s);
      ring.style.setProperty('--rc', s >= 70 ? '#19C37D' : s >= 45 ? '#E0A526' : '#F0533E');
      const arc = $('[data-xr-arc]'); arc.style.strokeDasharray = '0 100'; requestAnimationFrame(() => requestAnimationFrame(() => { arc.style.strokeDasharray = s + ' 100'; }));
      rows.innerHTML = (sc.checks || []).map((c) => {
        const st = c.state === 'pass' ? 'pass' : c.state === 'fail' ? 'fail' : c.state === 'warn' ? 'warn' : 'unknown';
        const link = c.url ? ` · <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.urlLabel || 'evidence')}</a>` : '';
        return `<li class="${st === 'fail' || st === 'warn' ? 'is-bad' : st === 'unknown' ? 'is-off' : ''}"><span>${esc(c.label)}<small>${esc(c.text || '')}${link}</small></span><span data-n>${c.points == null ? '–' : esc(String(Math.round(c.points * c.weight)))}</span><span class="lim">of ${esc(String(c.weight))}</span><b>${esc(st)}</b></li>`;
      }).join('');
    } else {
      ring.hidden = true;
      const by = new Map([...ev.passed.map((r) => [r.rule, 'pass']), ...ev.reasons.map((r) => [r.rule, r.unverified ? 'unread' : 'refuse']), ...ev.skipped.map((r) => [r.rule, 'off'])]);
      rows.innerHTML = S.DEFS.map((d) => {
        const rule = R[d.id], st = rule.on ? by.get(d.id) || 'unread' : 'off', val = m.facts ? m.facts[d.id] : null;
        return `<li class="${st === 'refuse' || st === 'unread' ? 'is-bad' : st === 'off' ? 'is-off' : ''}"><span>${esc(d.label)}<small>${esc(st === 'unread' ? (m.why && m.why[d.id]) || 'no data' : d.help)}</small></span><span data-n>${esc(F.value(d.id, val))}</span><span class="lim">${esc(rule.on ? 'limit ' + F.limit(d.id, rule[d.kind]) : 'off by default')}</span><b>${esc(st)}</b></li>`;
      }).join('');
    }
    xrOut.hidden = false;
    const b = book(); if (b && b.mode() === 'h') b.show(xrOut);
  }
  if (xrForm) {
    xrForm.addEventListener('submit', (e) => { e.preventDefault(); scan(xrIn.value); });
    xrIn.addEventListener('paste', () => setTimeout(() => { if (ADDR.test(xrIn.value)) scan(xrIn.value); }, 0));
    xrTry.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); if (b) scan(b.dataset.ca); });
    const h = location.hash.match(/^#scan\/(0x[0-9a-fA-F]{40})$/);
    if (h) W.addEventListener('load', () => setTimeout(() => scan(h[1]), 400), { once: true });
  }
  // 000 hero: the same X-ray, started from the first screen (the result opens in chapter 004)
  const hx = $('[data-hx-form]');
  if (hx && xrForm) {
    const hin = $('[data-hx-in]', hx), herr = $('[data-hx-err]'), ht = $('[data-hx-try]');
    const fire = (v) => {
      v = String(v || '').trim();
      if (!ADDR.test(v)) { herr.textContent = 'That is not a token address. Paste the 0x… contract of a Pons launch (42 characters).'; herr.hidden = false; hin.focus(); return; }
      herr.hidden = true; toXray(); scan(v);
    };
    hx.addEventListener('submit', (e) => { e.preventDefault(); fire(hin.value); });
    hin.addEventListener('paste', () => setTimeout(() => { if (ADDR.test(hin.value)) fire(hin.value); }, 0));
    hin.addEventListener('input', () => { herr.hidden = true; });
    if (ht) ht.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); if (b) { hin.value = b.dataset.ca; fire(b.dataset.ca); } });
  }

  /* ================= 005 · Pons Radar ================= */
  const rd = $('[data-rd]'), rdList = $('[data-rd-list]'), rdAt = $('[data-rd-at]');
  let rdSort = 'newest', rdOn = false, rdSeq = 0;
  async function fillRadar() {
    const my = ++rdSeq, d = await radar(rdSort); if (my !== rdSeq) return;
    let items = d.items; if (rdSort === 'newest') items = items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
    items = items.slice(0, 7);
    rdList.innerHTML = items.length ? items.map((x) => {
      const p = pct(x.progress), grad = x.stage === 'graduated', art = artUrl(x.art);
      return `<li class="dh-rd__row" style="--p:${grad ? 1 : p == null ? 0 : Math.min(1, p / 100)}"><button type="button" data-ca="${esc(x.ca)}" aria-label="x-ray ${esc(sym(x.symbol))}">
        <span class="dh-rd__av"${art ? ` style="background-image:url('${esc(art)}')"` : ''}>${art ? '' : esc(String(x.symbol || '?').replace(/^\$/, '').slice(0, 2).toUpperCase())}</span>
        <span class="dh-rd__s"><b>${esc(sym(x.symbol))}</b><small>${esc(String(x.name || '').slice(0, 28))} · ${esc(short(x.ca))}</small></span>
        <span class="dh-rd__m">${esc(usd(x.marketCapUsd))}<small>market cap</small></span>
        <span class="dh-rd__g">${grad ? 'graduated' : p == null ? '–' : esc(p) + '%'}<small>${grad ? 'on a pool' : 'to graduate'} · ${esc(age(x.createdAt))}</small></span>
        <span class="dh-rd__go">X-ray →</span></button></li>`;
    }).join('') : '<li class="dh-rd__empty">Pons returned no coins for this list right now.</li>';
    rdAt.innerHTML = 'updated ' + esc(utc(Date.now())) + ' · live from the Pons API' + (d.example ? ' <span class="dh-badge dh-badge--ex">example</span>' : '');
  }
  if (rd) {
    const run = loopWhile(fillRadar, 30000, () => rdOn);
    rd.addEventListener('click', (e) => {
      const t = e.target.closest('[data-rd-sort]');
      if (t) { rdSort = t.dataset.rdSort; rd.querySelectorAll('[data-rd-sort]').forEach((b) => b.setAttribute('aria-pressed', String(b === t))); fillRadar().catch(() => {}); return; }
      const b = e.target.closest('[data-ca]'); if (b) { toXray(); scan(b.dataset.ca); }
    });
    new IntersectionObserver(([e]) => { const was = rdOn; rdOn = e.isIntersecting; if (rdOn && !was) run(); }, { rootMargin: '0px 40% 0px 40%' }).observe(rd);
  }

  /* ================= 006 · Open Book + Dawn Seal ================= */
  const obList = $('[data-ob-list]'), obCount = $('[data-ob-count]'), sealSt = $('[data-seal-st]');
  let caLive = CFG.contractAddress || '';
  const caNow = () => { const v = caLive || (W.HD && W.HD.state && W.HD.state.ca) || ''; return /^0x[0-9a-fA-F]{40}$/.test(v) ? v.toLowerCase() : ''; };
  async function balanceOf(token, who) {
    const data = '0x70a08231' + who.toLowerCase().replace(/^0x/, '').padStart(64, '0');
    const r = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: token, data }, 'latest'] }) });
    const j = await r.json(); if (!j || !/^0x[0-9a-f]*$/i.test(j.result || '')) throw new Error('rpc');
    return Number(BigInt(j.result === '0x' ? '0x0' : j.result) / 10n ** 12n) / 1e6;   // 18 decimals (every Pons coin)
  }
  async function fillWallets(caArg) {
    const list = Array.isArray(CFG.devWallets) ? CFG.devWallets.filter((w) => w && ADDR.test(w.address || '')) : [];
    if (!obList) return;
    if (!list.length) { obCount.textContent = ''; return; }
    const ca = caArg || caNow(), supply = 1e9;
    obCount.textContent = list.length + ' listed';
    obList.innerHTML = list.map((w, i) => `<li class="dh-pill ${i % 3 === 0 ? 'dh-pill--forest' : i % 3 === 1 ? 'dh-pill--white' : 'dh-pill--mint'}" data-rv="pill" style="--i:${i}">
      <span class="dh-pill__role">${esc(w.role || 'Dev')}</span>
      <span class="dh-pill__a"><a href="${esc(EXP + '/address/' + w.address)}" target="_blank" rel="noopener noreferrer">${esc(short(w.address, 8))}</a><br><small>${esc(w.rule || 'No lock. This wallet may sell at any time. Every move is public.')}</small></span>
      <span class="dh-pill__b" data-bal="${esc(w.address)}">${ca ? 'reading…' : '–'}<small>${ca ? '$DAWNHOOD' : 'balance once the CA exists'}</small></span><i class="dh-pill__bar"></i></li>`).join('');
    if (W.DAWNBOOK_reveal) W.DAWNBOOK_reveal(obList);
    if (!ca) return;
    await Promise.all(list.map(async (w) => {
      const el = obList.querySelector(`[data-bal="${w.address}"]`); if (!el) return;
      try { const b = await balanceOf(ca, w.address); el.innerHTML = esc(b.toLocaleString('en-US', { maximumFractionDigits: 0 })) + `<small>${esc((b / supply * 100).toFixed(2))}% of supply</small>`; el.parentElement.style.setProperty('--p', String(Math.min(1, b / supply * 10))); }
      catch (e) { el.innerHTML = '–<small>could not read just now</small>'; }
    }));
  }
  async function fillSeal() {
    if (!sealSt) return;
    let j = null, key = null;
    try { const r = await fetch('/api/seal/latest', { cache: 'no-store' }); j = r.ok ? await r.json() : null; } catch (e) { j = null; }
    const seal = j && (j.seal || (j.payload ? j : null));
    const ca = caNow(), p = seal && seal.payload;
    const head = ca ? (p && p.ca && p.ca.toLowerCase() === ca ? '' : '<p class="dh-seal__big">The first seal is on its way: one is made when the latest is older than 10 minutes.</p>') : '<p class="dh-seal__big">The first $DAWNHOOD seal comes after the CA exists.</p>';
    if (!p) { sealSt.innerHTML = head || '<p class="dh-seal__big">No seal could be read just now.</p>'; return; }
    try { const r = await fetch('/api/seal/key', { cache: 'no-store' }); key = r.ok ? (await r.json()).address : null; } catch (e) { key = null; }
    let chk = null; try { chk = W.DAWNSEAL && W.SK ? W.DAWNSEAL.check(seal, { recover: W.SK.recoverMessage, expected: key }) : null; } catch (e) { chk = null; }
    const mine = ca && p.ca && p.ca.toLowerCase() === ca;
    const n = (v, d = 0) => (v == null ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
    sealSt.innerHTML = head + `${mine ? '' : '<p class="dh-note" style="margin-top:10px"><span class="dh-badge dh-badge--ex">example</span> The engine\'s latest seal, of a live Pons test token. Checked in your browser just now.</p>'}
      <dl><dt>time</dt><dd>${esc(utcFull(Date.parse(p.t)))}</dd><dt>token</dt><dd><a href="${esc(EXP + '/token/' + p.ca)}" target="_blank" rel="noopener noreferrer">${esc(short(p.ca, 8))}</a></dd>
      <dt>holders</dt><dd>${esc(n(p.holders))}</dd><dt>top 10</dt><dd>${p.top10Pct == null ? '–' : esc(n(p.top10Pct, 2)) + '%'}</dd>
      <dt>block</dt><dd>${esc(n(p.block))}</dd><dt>signature</dt><dd>${chk ? (chk.ok && chk.matchesKey ? '✓ signed by the published seal key ' + esc(short(chk.signer, 8)) : chk.ok ? 'valid, but not the published seal key' : 'INVALID · ' + esc(chk.reason || '')) : 'not checked'}</dd></dl>`;
  }
  D.addEventListener('hd:ca', (e) => { caLive = e.detail || ''; fillWallets(e.detail); fillSeal(); });

  /* ================= 000 · $DAWNHOOD live (only once the CA is published): price, 24 h change, market cap, holders, curve, spark ================= */
  const tok = $('[data-tok]');
  const fmtPrice = (v) => { v = Number(v); if (!Number.isFinite(v) || v <= 0) return '–'; if (v >= 1) return '$' + v.toFixed(2); if (v >= 0.0001) return '$' + v.toPrecision(3);
    const z = Math.floor(-Math.log10(v)), d = Math.round(v * 10 ** (z + 3)); const sub = String(z).split('').map((c) => '₀₁₂₃₄₅₆₇₈₉'[+c]).join(''); return '$0.0' + sub + String(d).replace(/0+$/, ''); };
  let tokOn = false, tokCa = '';
  async function fillTok() {
    const ca = caNow(); if (!ca || !tok) return;
    let st = null;
    try { const r = await fetch('/api/pons/stats', { cache: 'no-store' }); const j = await r.json(); if (j && j.live && j.ca && j.ca.toLowerCase() === ca) st = j; } catch (e) { /* below */ }
    if (!st) { try { const r = await fetch('/api/pons/coins?ca=' + ca, { cache: 'no-store' }); const j = await r.json(); const x = j && j.items && j.items[0]; if (x && !x.missing) st = { priceUsd: x.priceUsd, marketCapUsd: x.marketCapUsd, holders: null, progressPct: pct(x.progress), graduated: x.stage === 'graduated', launchedAt: x.createdAt }; } catch (e) { /* none */ } }
    if (!st) return;
    tok.hidden = false; const hero = $('.dh-hero'); if (hero) hero.classList.add('is-live');
    $('[data-tok-price]').textContent = fmtPrice(st.priceUsd);
    $('[data-tok-mc]').textContent = usd(st.marketCapUsd);
    $('[data-tok-h]').textContent = st.holders != null ? Number(st.holders).toLocaleString('en-US') : '–';
    $('[data-tok-prk]').textContent = st.graduated ? 'Stage' : 'To graduate';
    $('[data-tok-pr]').textContent = st.graduated ? 'graduated' : st.progressPct != null ? st.progressPct + '%' : '–';
    try {
      const r = await fetch('/api/pons/candles?ca=' + ca + '&interval=15m', { cache: 'no-store' }); const j = await r.json(); const c = (j && j.items) || [];
      const chg = $('[data-tok-chg]');
      if (c.length) {
        const now = Date.now() / 1000, from = c.find((k) => k[0] >= now - 86400) || c[0], last = c[c.length - 1];
        const ch = from[1] > 0 ? (last[4] / from[1] - 1) * 100 : null, span = now - from[0] < 86400 - 900 && from === c[0] ? 'since launch' : '24h';
        chg.textContent = ch == null ? '' : (ch >= 0 ? '+' : '') + (Math.abs(ch) >= 100 ? ch.toFixed(0) : ch.toFixed(1)) + '% · ' + span;
        chg.classList.toggle('is-up', ch != null && ch >= 0); chg.classList.toggle('is-down', ch != null && ch < 0);
        const pts = c.slice(-96).map((k) => k[4]), lo = Math.min(...pts), hi = Math.max(...pts), n = pts.length;
        const xy = pts.map((v, i) => [n === 1 ? 160 : (i / (n - 1)) * 160, hi === lo ? 20 : 36 - ((v - lo) / (hi - lo)) * 32]);
        const line = xy.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
        $('[data-tok-spark] .dh-tok__line').setAttribute('d', n === 1 ? 'M0 20 L160 20' : line);
        $('[data-tok-spark] .dh-tok__area').setAttribute('d', n === 1 ? '' : line + ' L160 40 L0 40 Z');
        $('[data-tok-spark]').classList.toggle('is-down', ch != null && ch < 0);
      }
    } catch (e) { /* keep the numbers, no spark */ }
  }
  const tokStart = () => { const ca = caNow(); if (!ca || !tok) return; if (!tokOn) { tokOn = true; tokCa = ca; loopWhile(fillTok, 20000, () => !!caNow())(); } else if (ca !== tokCa) { tokCa = ca; fillTok(); } };
  tokStart(); D.addEventListener('hd:ca', () => setTimeout(tokStart, 0));

  /* ================= offline verifier link ================= */
  (async () => {
    let ok = false; try { const r = await fetch('/dawn-verify.html', { method: 'HEAD', cache: 'no-store' }); ok = r.ok; } catch (e) { ok = false; }
    D.querySelectorAll('[data-offline]').forEach((el) => { el.hidden = !ok; });
    D.querySelectorAll('[data-offline-dl]').forEach((el) => { if (!ok) { el.removeAttribute('download'); el.href = '/docs#verify'; el.textContent = 'How to verify'; } });
  })();

  /* ================= boot: light work first, the rest when its chapter comes near ================= */
  const started = new Set();
  function near(i) {
    if ((i >= 1 && i <= 3) && !started.has('rc')) { started.add('rc'); startReceipts(); }
    if (i >= 5 && i <= 7 && !started.has('ob')) { started.add('ob'); fillWallets(); fillSeal(); }
  }
  D.addEventListener('dawn:chapter', (e) => near(e.detail));
  const idle = W.requestIdleCallback || ((f) => setTimeout(f, 1200));
  W.addEventListener('load', () => idle(() => { near(2); near(6); }), { once: true });
  if (book()) near(book().chapter());
})();
