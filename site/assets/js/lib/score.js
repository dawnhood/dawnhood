/* DAWNHOOD — Proof Score (window.DAWNSCORE). Pure: no I/O. One file for the browser (X-ray view, home chapter 004, share card),
   the engine (the MCP "xray" tool) and the tests, so the same facts always give the same number.

   DAWNSCORE.score(facts) → { v: 1, score: 0..100, grade, verdict, coverage: 0..1, partial, known, checks: [...] }
   facts (every field optional; a missing field makes that check "unknown", which is left out of the score, never guessed):
     ca, symbol, explorer (base URL), pons (launchpad page URL)
     sells:   { seen: n }                    sells of the token seen in the scanned window (a sell that went through = it can be sold)
              buys: n                        buys seen in the same window
     taxPct:  creator tax in % (Pons creatorTaxBps / 100)
     owner:   { has: bool, address: 0x…|null, renounced: bool }      from owner() on the token contract
     mint:    { has: bool }                                           mint(address,uint256) / mint(uint256) in the bytecode
     top10Pct, creatorPct, creator (address)                          holders now, % of the supply
     stage: 'curve'|'graduated', progressPct, curve (address), migrated: bool
     ageSec: seconds since the token was created, creationTx
     verified: bool                          the contract source is verified on the explorer
   Each check: { id, label, weight, state: 'pass'|'warn'|'fail'|'unknown', points: 1|0.5|0|null, text, url, urlLabel }
   score = round(100 × Σ weight × points ÷ Σ weight of the known checks). coverage = known weight ÷ 100.
   Weights: honeypot 20 · sell tax 10 · owner 12 · mint 12 · top holders 14 · dev share 12 · liquidity 8 · age 4 · verified source 8. */
(function (G) {
  'use strict';
  const EXP = 'https://robinhoodchain.blockscout.com';
  const PTS = { pass: 1, warn: 0.5, fail: 0 };
  const num = (x) => (x == null || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? null : Number(x));
  const p1 = (v) => { v = Number(v); const t = Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2); return t.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') + '%'; };
  const dur = (s) => (s < 120 ? Math.max(0, Math.round(s)) + ' s' : s < 7200 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' days');
  const short = (a) => (a ? String(a).slice(0, 6) + '…' + String(a).slice(-4) : '');
  const ADDR = /^0x[0-9a-fA-F]{40}$/;

  function checks(f) {
    f = f || {};
    const ex = String(f.explorer || EXP).replace(/\/$/, ''), ca = ADDR.test(f.ca || '') ? f.ca : '';
    const A = (p) => (ca ? ex + '/' + p.replace('{ca}', ca) : '');
    const L = [];
    const add = (id, label, weight, state, text, url, urlLabel) => L.push({ id, label, weight, state, points: state === 'unknown' ? null : PTS[state], text, url: url || '', urlLabel: urlLabel || '' });

    // honeypot: has a sell of this token gone through?
    const s = f.sells && num(f.sells.seen), b = f.sells && num(f.sells.buys);
    if (s == null) add('honeypot', 'Can it be sold?', 20, 'unknown', 'Sells were not read for this token.', A('token/{ca}?tab=token_transfers'), 'token transfers');
    else if (s > 0) add('honeypot', 'Can it be sold?', 20, 'pass', s + ' sell' + (s === 1 ? '' : 's') + ' went through in the scanned window.', A('token/{ca}?tab=token_transfers'), 'token transfers');
    else if (b != null && b >= 5) add('honeypot', 'Can it be sold?', 20, 'warn', b + ' buys and no sell in the scanned window. A sell has not been shown to work yet.', A('token/{ca}?tab=token_transfers'), 'token transfers');
    else add('honeypot', 'Can it be sold?', 20, 'unknown', 'Too little trading in the scanned window to tell.', A('token/{ca}?tab=token_transfers'), 'token transfers');

    // creator tax
    const tax = num(f.taxPct);
    const taxUrl = f.pons || (ca ? 'https://ponsfamily.com/launchpad/' + ca : '');
    if (tax == null) add('tax', 'Creator tax', 10, 'unknown', 'The tax was not read.', taxUrl, 'Pons page');
    else add('tax', 'Creator tax', 10, tax <= 1 ? 'pass' : tax <= 5 ? 'warn' : 'fail', 'The creator takes ' + p1(tax) + ' of every trade' + (tax === 0 ? ' (none)' : '') + '.', taxUrl, 'Pons page');

    // owner / renounce
    const o = f.owner;
    if (!o || o.has == null) add('owner', 'Owner rights', 12, 'unknown', 'The contract owner was not read.', A('address/{ca}?tab=read_contract'), 'read contract');
    else if (!o.has) add('owner', 'Owner rights', 12, 'pass', 'The token contract has no owner() function: nobody holds owner rights.', A('address/{ca}?tab=read_contract'), 'read contract');
    else if (o.renounced) add('owner', 'Owner rights', 12, 'pass', 'Ownership is renounced (owner is the zero address).', A('address/{ca}?tab=read_contract'), 'read contract');
    else add('owner', 'Owner rights', 12, 'fail', 'An owner still exists' + (o.address ? ': ' + short(o.address) : '') + '. It keeps whatever rights the contract gives it.', o.address ? ex + '/address/' + o.address : A('address/{ca}?tab=read_contract'), 'owner');

    // mint
    const mt = f.mint, ownerActive = !!(o && o.has && !o.renounced);
    if (!mt || mt.has == null) add('mint', 'Can more be minted?', 12, 'unknown', 'The bytecode was not read.', A('address/{ca}?tab=contract'), 'contract code');
    else if (!mt.has) add('mint', 'Can more be minted?', 12, 'pass', 'No mint function in the contract code.', A('address/{ca}?tab=contract'), 'contract code');
    else if (ownerActive) add('mint', 'Can more be minted?', 12, 'fail', 'A mint function is in the code and an owner still exists.', A('address/{ca}?tab=contract'), 'contract code');
    else add('mint', 'Can more be minted?', 12, 'warn', 'A mint function is in the code; there is no active owner to call it, but check who can.', A('address/{ca}?tab=contract'), 'contract code');

    // top holders
    const t10 = num(f.top10Pct);
    if (t10 == null) add('top10', 'Top 10 holders', 14, 'unknown', 'The holder list was not read.', A('token/{ca}?tab=holders'), 'holders');
    else add('top10', 'Top 10 holders', 14, t10 <= 25 ? 'pass' : t10 <= 45 ? 'warn' : 'fail', 'The 10 biggest wallets hold ' + p1(t10) + ' of the supply (curve, pool and burn addresses left out).', A('token/{ca}?tab=holders'), 'holders');

    // dev share
    const cp = num(f.creatorPct);
    if (cp == null) add('dev', 'Creator share', 12, 'unknown', 'The creator\'s balance was not read.', f.creator ? ex + '/address/' + f.creator : '', 'creator');
    else add('dev', 'Creator share', 12, cp <= 5 ? 'pass' : cp <= 15 ? 'warn' : 'fail', 'The creator wallet holds ' + p1(cp) + ' of the supply now.', f.creator ? ex + '/address/' + f.creator : '', 'creator wallet');

    // liquidity / curve
    const pr = num(f.progressPct), grad = f.stage === 'graduated' || f.migrated === true;
    const liqUrl = f.curve ? ex + '/address/' + f.curve : taxUrl;
    if (grad) add('liquidity', 'Liquidity', 8, 'pass', 'The coin finished its launch curve and trades in a pool.', liqUrl, f.curve ? 'launch curve' : 'Pons page');
    else if (f.stage === 'curve' && pr != null) add('liquidity', 'Liquidity', 8, pr >= 25 ? 'pass' : 'warn', 'On the launch curve, ' + p1(pr) + ' of the way to migration' + (pr < 25 ? ' (thin so far)' : '') + '.', liqUrl, 'launch curve');
    else add('liquidity', 'Liquidity', 8, 'unknown', 'The curve or pool was not read.', liqUrl, 'Pons page');

    // age
    const age = num(f.ageSec);
    if (age == null) add('age', 'Age', 4, 'unknown', 'The creation time was not read.', f.creationTx ? ex + '/tx/' + f.creationTx : '', 'creation');
    else add('age', 'Age', 4, age >= 86400 ? 'pass' : age >= 3600 ? 'warn' : 'fail', 'Created ' + dur(age) + ' ago.', f.creationTx ? ex + '/tx/' + f.creationTx : '', 'creation transaction');

    // verified source
    if (f.verified == null) add('verified', 'Verified source', 8, 'unknown', 'Not read.', A('address/{ca}?tab=contract'), 'contract');
    else add('verified', 'Verified source', 8, f.verified ? 'pass' : 'fail', f.verified ? 'The contract source is verified on the explorer.' : 'The contract source is not verified, so its code cannot be read as source.', A('address/{ca}?tab=contract'), 'contract');
    return L;
  }

  function score(f) {
    const L = checks(f), known = L.filter((x) => x.state !== 'unknown');
    const kw = known.reduce((a, x) => a + x.weight, 0), got = known.reduce((a, x) => a + x.weight * x.points, 0);
    const sc = kw ? Math.round((100 * got) / kw) : 0, coverage = Math.round(kw) / 100;
    const verdict = !kw ? 'Not enough read' : sc >= 80 ? 'Reads clean' : sc >= 60 ? 'Mixed' : sc >= 40 ? 'Careful' : 'High risk';
    const grade = !kw ? '–' : sc >= 90 ? 'A' : sc >= 80 ? 'B' : sc >= 60 ? 'C' : sc >= 40 ? 'D' : 'E';
    return { v: 1, score: sc, grade, verdict, coverage, partial: coverage < 0.6, known: known.length, total: L.length, checks: L,
      note: 'Weighted checks read from the chain, Pons and the explorer. Unread checks are left out, not guessed. It reads facts and predicts nothing.' };
  }

  /* ---------- browser drawing: the ring (SVG string) and the 1200×675 share card (canvas) ---------- */
  const COL = { pass: '#19C37D', warn: '#E8A33C', fail: '#F0533E', unknown: '#7C88A8', ink: '#070F36', deep: '#0B1747', light: '#8DC9F4', paper: '#F0F9FE' };
  const tone = (sc) => (sc >= 80 ? COL.pass : sc >= 60 ? '#7FD6A8' : sc >= 40 ? COL.warn : COL.fail);
  function ring(res, size) {   // <svg> string: the score in a ring, coloured by the verdict
    size = size || 132; const r = size / 2 - 9, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, res.score)) / 100, col = tone(res.score);
    return '<svg class="xs-ring" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="Proof Score ' + res.score + ' of 100">'
      + '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="9"/>'
      + '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (c * v).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>'
      + '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" font-size="' + Math.round(size * 0.36) + '" font-weight="600" fill="currentColor" font-family="Instrument Serif, Georgia, serif">' + res.score + '</text></svg>';
  }
  const shareText = (res, sym) => 'Proof Score ' + res.score + '/100 for ' + (sym ? '$' + sym + ' ' : '') + 'on Robinhood Chain: ' + res.verdict.toLowerCase() + '. ' + res.known + ' of ' + res.total + ' checks read from the chain.';
  const intentUrl = (res, sym) => 'https://x.com/intent/post?text=' + encodeURIComponent(shareText(res, sym));   // text only: no link, no image
  // draws on a canvas (sets it to 1200×675); returns the canvas. meta = { symbol, ca, name, date (Date) }
  function drawCard(cv, res, meta) {
    meta = meta || {}; const W = 1200, H = 675; cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), serif = '"Instrument Serif", Georgia, serif', sans = '"Inter Tight", "Helvetica Neue", Arial, sans-serif', hand = 'Caveat, "Segoe Script", cursive', mono = '"JetBrains Mono", Menlo, monospace';
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#070F36'); bg.addColorStop(0.62, '#0B1747'); bg.addColorStop(1, '#16296B'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const sun = g.createRadialGradient(W * 0.78, H * 1.02, 10, W * 0.78, H * 1.02, 520); sun.addColorStop(0, 'rgba(141,201,244,.55)'); sun.addColorStop(1, 'rgba(141,201,244,0)'); g.fillStyle = sun; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(141,201,244,.22)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 590); g.lineTo(W, 590); g.stroke();
    // ring
    const cx = 270, cy = 330, R = 170, col = tone(res.score);
    g.lineCap = 'round'; g.lineWidth = 26; g.strokeStyle = 'rgba(240,249,254,.14)'; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = col; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (res.score / 100)); g.stroke();
    g.fillStyle = COL.paper; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '220px ' + serif; g.fillText(String(res.score), cx, cy + 6);
    g.font = '30px ' + sans; g.fillStyle = 'rgba(240,249,254,.62)'; g.fillText('out of 100', cx, cy + 118);
    const MAXW = W - 60 - 520;   // text column: nothing may pass the right margin
    const fit = (txt, size, wt, fam, y) => { let z = size; do { g.font = wt + z + 'px ' + fam; z -= 2; } while (g.measureText(txt).width > MAXW && z > 14); g.fillText(txt, 520, y); };
    // text
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = COL.light; fit('Proof Score · Clear Sky', 46, '', hand, 130);
    g.fillStyle = COL.paper; fit(meta.symbol ? '$' + String(meta.symbol).slice(0, 12) : 'Token', 104, '', serif, 235);
    g.font = '26px ' + mono; g.fillStyle = 'rgba(240,249,254,.6)'; if (meta.ca) fit(String(meta.ca).slice(0, 6) + '…' + String(meta.ca).slice(-4) + ' · Robinhood Chain', 26, '', mono, 282);
    g.fillStyle = col; g.font = '600 50px ' + sans;
    if (g.measureText(String(res.verdict)).width <= MAXW) g.fillText(String(res.verdict), 520, 360);
    else {   // long verdict: two lines at 38px, ellipsis if it still does not fit
      g.font = '600 38px ' + sans; const words = String(res.verdict).split(/\s+/), lines = ['']; 
      words.forEach((w) => { const t = (lines[lines.length - 1] + ' ' + w).trim(); if (g.measureText(t).width <= MAXW || !lines[lines.length - 1]) lines[lines.length - 1] = t; else if (lines.length < 2) lines.push(w); else lines[1] = (lines[1] + ' ' + w).trim(); });
      lines.slice(0, 2).forEach((ln, i) => { while (g.measureText(ln).width > MAXW && ln.length > 1) ln = ln.slice(0, -2).trimEnd() + '…'; g.fillText(ln, 520, 346 + i * 44); });
    }
    // the nine checks as dots
    const cs = res.checks, step = Math.min(70, Math.floor((MAXW - 28) / Math.max(1, cs.length))); let x = 520; g.font = '22px ' + sans;
    cs.forEach((c) => { g.fillStyle = COL[c.state]; g.beginPath(); g.arc(x + 14, 432, 14, 0, Math.PI * 2); g.fill(); x += step; });
    g.fillStyle = 'rgba(240,249,254,.7)'; g.font = '24px ' + sans;
    fit(res.known + ' of ' + res.total + ' checks read from the chain', 24, '', sans, 486);
    fit('green pass, amber look closer, red fail, grey not read', 22, '', sans, 516);
    const d = meta.date || new Date(); g.fillStyle = 'rgba(240,249,254,.5)'; g.font = '24px ' + mono;
    g.fillText(d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC', 520, 556);
    // footer
    g.fillStyle = COL.paper; g.font = '600 34px ' + sans; g.fillText('DAWNHOOD', 60, 640);
    g.textAlign = 'right'; g.fillStyle = 'rgba(240,249,254,.55)'; g.font = '26px ' + sans; g.fillText('Facts from the chain. It predicts nothing.', W - 60, 640);
    return cv;
  }
  const DRAW = { ring, drawCard, shareText, intentUrl, tone, COL };

  G.DAWNSCORE = { score, checks, EXP, ...DRAW, WEIGHTS: { honeypot: 20, tax: 10, owner: 12, mint: 12, top10: 14, dev: 12, liquidity: 8, age: 4, verified: 8 } };
})(typeof window !== 'undefined' ? window : globalThis);
