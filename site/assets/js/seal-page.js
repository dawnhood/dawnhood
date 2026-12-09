/* DAWNHOOD — /seal (Dawn Seal): the latest signed snapshot of $DAWNHOOD, its history, and a button that checks the signature here in
   the browser (lib/agent-key.js recovers the signer, lib/seal.js checks the format). Fills #seal-root.
   Reads GET /api/seal/key, /api/seal/latest and /api/seal/list from the engine (through the site). Nothing is sent anywhere.
   Wording: "snapshots while this site is live". Needs /vendor/noble.js + lib/agent-key.js (which carries DAWNSEAL) first. */
(() => {
  'use strict';
  const root = document.getElementById('seal-root');
  if (!root) return;
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cfg = () => window.DAWNHOOD || {};
  const EXP = () => String(cfg().explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const utc = (t) => (typeof t === 'number' ? new Date(t * 1000).toISOString() : String(t)).replace('T', ' ').replace(/(:\d\d)(\.\d+)?Z$/, '$1') + ' UTC';
  const short = (a, n = 6) => (a ? String(a).slice(0, n + 2) + '…' + String(a).slice(-4) : '');
  const nf = (v) => Number(v).toLocaleString('en-US');
  const ago = (t) => { const s = Math.max(0, Math.round(Date.now() / 1000 - t)); return s < 90 ? s + ' s ago' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 172800 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };
  const addr = (a) => `<a class="mono" href="${esc(EXP())}/address/${esc(a)}" target="_blank" rel="noopener noreferrer">${esc(a)}</a>`;
  const num = (v, f) => (v === null || v === undefined ? '<span class="seal-na">not read</span>' : f(v));
  let KEY = null;

  function verdict(seal) {
    const S = window.SK, D = window.DAWNSEAL;
    if (!S || !D) return { state: 'unknown', text: 'The checker did not load.' };
    const c = D.check(seal, { recover: (m, s) => S.recoverMessage(m, s), expected: KEY });
    if (!c.ok) return { state: 'bad', text: c.reason || 'Not valid.' };
    return c.matchesKey ? { state: 'ok', text: 'Valid · signed by the seal key' } : { state: 'bad', text: KEY ? 'Signature valid, but not the seal key.' : 'Signature valid; the seal key could not be loaded to compare.' };
  }
  const pill = (v) => `<span class="seal-v seal-v--${v.state}">${v.state === 'ok' ? '✓ ' : v.state === 'bad' ? '✕ ' : ''}${esc(v.text)}</span>`;

  function facts(P) {
    const f = (l, v) => `<div class="tk-fact"><span>${esc(l)}</span><b>${v}</b></div>`;
    return `<div class="tk-facts seal-facts">
      ${f('holders', num(P.holders, nf))}${f('top 10 wallets', num(P.top10Pct, (v) => v + '%'))}${f('curve progress', num(P.curvePct, (v) => v + '%'))}
      ${f('price', num(P.priceEth, (v) => esc(String(v)) + ' ETH'))}${f('block', num(P.block, nf))}${f('snapshot', esc(utc(P.t)))}</div>`;
  }
  function devRows(P) {
    if (!P.devWallets.length) return '<p class="k-note">No dev wallets were listed when this seal was made.</p>';
    return `<ul class="k-rows k-rows--2 seal-dev"><li class="k-rows__head" aria-hidden="true"><span>dev wallet</span><span>$DAWNHOOD balance</span></li>${P.devWallets.map((w) => `<li><span>${addr(w.address)}</span><span>${num(w.balance, (v) => esc(v))}</span></li>`).join('')}</ul>`;
  }
  function latestHtml(j) {
    const s = j.seal, P = s.payload, v = verdict(s), packed = window.DAWNSEAL ? window.DAWNSEAL.pack({ v: s.v, signer: s.signer, message: s.message, sig: s.sig, payload: s.payload }) : '';
    return `<article class="dh-card seal-latest" data-seal-latest>
      <header class="seal-latest__h"><div><p class="k-sub">latest seal</p><h2 class="seal-latest__t">${esc(utc(P.t))} <small>${esc(ago(s.at || Date.parse(P.t) / 1000))}</small></h2></div>${pill(v)}</header>
      ${facts(P)}${devRows(P)}
      <div class="seal-actions"><a class="dh-btn" href="/verify#seal=${esc(packed)}">Check at /verify</a><button class="dh-btn dh-btn--line" type="button" data-seal-dl>Download this seal</button><button class="k-chip" type="button" data-seal-copy>Copy seal json</button><a class="k-chip" href="/dawn-verify.html" download="dawn-verify.html">Offline verifier</a></div>
      <details class="seal-msg"><summary>The signed message, exactly</summary><pre class="mono">${esc(s.message)}</pre><p class="k-note">Signature <span class="mono seal-break">${esc(s.sig)}</span></p></details>
    </article>`;
  }
  function historyHtml(list) {
    if (!list || !list.length) return '';
    return `<article class="dh-card seal-hist"><p class="k-sub">history</p><ul class="k-rows k-rows--5 seal-hist__l"><li class="k-rows__head" aria-hidden="true"><span>time</span><span>block</span><span>holders</span><span>top 10</span><span>check</span></li>${list.map((s, i) => { const P = s.payload; return `<li><span>${esc(utc(P.t))}</span><span>${num(P.block, nf)}</span><span>${num(P.holders, nf)}</span><span>${num(P.top10Pct, (v) => v + '%')}</span><span data-hv="${i}">…</span></li>`; }).join('')}</ul></article>`;
  }
  function keyHtml() {
    return `<article class="dh-card seal-key"><p class="k-sub">seal address</p>${KEY ? `<p class="seal-key__a">${addr(KEY)} <button class="k-chip" type="button" data-copy-key>Copy</button></p>` : '<p class="k-note">The seal address could not be loaded right now.</p>'}
      <p class="k-note">Every seal is signed with this address (EIP-191 personal_sign over <span class="mono">"Dawnhood seal\\n"</span> + the canonical JSON of the snapshot). Snapshots while this site is live: a new one is made when this page is opened and the last is older than 10 minutes. Numbers come from Robinhood Chain (block, balances, transfer logs) and Pons (curve progress, price). A number that could not be read says “not read”.</p></article>`;
  }
  function emptyHtml(note) {
    return `<article class="dh-card seal-empty"><p class="k-sub">no seal yet</p><h2 class="seal-latest__t">${esc(note || 'first seal after the CA exists')}</h2><p class="k-note">The engine seals $DAWNHOOD only once its contract exists on Robinhood Chain. Until then there is nothing to read, and nothing is made up. The seal address is already public below, so you can check the first one the moment it appears.</p></article>`;
  }
  async function get(u) { const r = await fetch(u, { headers: { accept: 'application/json' } }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error((j && j.error && j.error.message) || 'HTTP ' + r.status); return j; }

  async function load() {
    root.setAttribute('aria-busy', 'true');
    let latest = null, list = null, err = '';
    try { KEY = (await get('/api/seal/key')).address; } catch (e) { KEY = null; }
    try { latest = await get('/api/seal/latest'); } catch (e) { err = e.message; }
    if (latest && latest.live) { try { list = (await get('/api/seal/list?limit=20')).seals; } catch (e) { /* history is optional */ } }
    if (latest && latest.signer && !KEY) KEY = latest.signer;
    const parts = [];
    if (err) parts.push(`<article class="dh-card seal-empty"><p class="k-sub">could not read</p><h2 class="seal-latest__t">The engine did not answer.</h2><p class="k-note">${esc(err)}. <button class="k-chip" type="button" data-seal-retry>Try again</button></p></article>`);
    else if (!latest.live || !latest.seal) parts.push(emptyHtml(latest.note));
    else { parts.push(latestHtml(latest)); if (latest.stale) parts.push(`<p class="k-note">The newest seal could not be refreshed just now (${esc(latest.error || 'a source did not answer')}); this is the last one that was made.</p>`); }
    parts.push(keyHtml());
    if (list && list.length > 1) parts.push(historyHtml(list.slice(0, 20)));
    root.innerHTML = parts.join('');
    root.removeAttribute('aria-busy');
    if (list) list.slice(0, 20).forEach((s, i) => { const n = root.querySelector('[data-hv="' + i + '"]'); if (n) { const v = verdict(s); n.innerHTML = pill({ state: v.state, text: v.state === 'ok' ? 'valid' : 'not valid' }); n.title = v.text; } });
    root._latest = latest && latest.seal;
  }
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const s = root._latest;
    if (b.hasAttribute('data-seal-retry')) load();
    else if (b.hasAttribute('data-copy-key') && KEY) { try { await navigator.clipboard.writeText(KEY); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); } catch (x) { /* no clipboard */ } }
    else if (b.hasAttribute('data-seal-copy') && s) { try { await navigator.clipboard.writeText(JSON.stringify({ v: s.v, signer: s.signer, message: s.message, sig: s.sig, payload: s.payload }, null, 2)); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy seal json'; }, 1500); } catch (x) { /* no clipboard */ } }
    else if (b.hasAttribute('data-seal-dl') && s) {
      const blob = new Blob([JSON.stringify({ v: s.v, signer: s.signer, message: s.message, sig: s.sig, payload: s.payload }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'dawn-seal-' + String(s.payload.t).replace(/[^0-9]/g, '').slice(0, 14) + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
  });
  const go = () => load().catch((e) => { root.innerHTML = `<article class="dh-card seal-empty"><p class="k-note">${esc(e.message)}</p></article>`; });
  if (window.SK && window.DAWNSEAL) go(); else addEventListener('load', go);
})();
