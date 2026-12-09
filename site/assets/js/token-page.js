/* DAWNHOOD: the token page extras (ES module; an inline script would be blocked by the CSP).
   1. Open Book: config.js devWallets ({ address, role, rule }) → rows of [data-wallets]: role · address · rule + live balance + last moves · explorer link.
      Balances and the last transfers out are read live (GET /api/devwatch; fallback: this browser reads the node and the explorer). Default rule:
      "No lock. This wallet may sell at any time. Every move is public."
   2. Burns: config.js burns ({ tx, amount, at, from }) → rows of [data-burns], each linked to its transaction.
   3. The ca line + status rows: "ca · soon" until config.js has a contract address, then "· live on the home page" (the address itself
      is shown only in the home hero). Re-read with config.js (core.js polls it and fires hd:ca). */
const D = document;
const cfg = () => window.DAWNHOOD || {};
const ADDR = /^0x[0-9a-fA-F]{40}$/;
function cell(tag, text, cls) { const e = D.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; }
function link(href, text, cls) { const a = cell('a', text, cls); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
function head(u) { const h = u.querySelector('.k-rows__head'); u.textContent = ''; if (h) u.append(h); }
const RULE = 'No lock. This wallet may sell at any time. Every move is public.';
const nf = (v, d = 2) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d }) : String(v); };
const utc = (t) => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
function walletRows(live) {
  const c = cfg(), u = D.querySelector('[data-wallets]'), w = (c.devWallets || []).filter((x) => x && ADDR.test(x.address || ''));
  if (!u || !w.length) return;
  const ex = c.explorer || '', ca = ADDR.test(c.contractAddress || '');
  head(u);
  for (const x of w) {
    const row = live && (live.wallets || []).find((y) => String(y.address).toLowerCase() === x.address.toLowerCase());
    const li = D.createElement('li');
    const mid = D.createElement('span');
    mid.append(cell('span', x.rule || RULE, 'tk-rule'));
    if (ca) {
      const bal = D.createElement('span'); bal.className = 'tk-bal';
      bal.textContent = !live ? 'balance: reading the chain…' : row && row.balance != null ? 'balance now: ' + nf(row.balance) + ' $' + (c.ticker || 'DAWNHOOD') : 'balance: could not be read just now';
      mid.append(D.createElement('br'), bal);
      if (row && row.outs && row.outs.length) {
        const ul = D.createElement('ul'); ul.className = 'tk-moves';
        for (const m of row.outs.slice(0, 5)) { const mi = D.createElement('li'); mi.append(link(ex + '/tx/' + m.tx, 'sent ' + (m.amount != null ? nf(m.amount) : '?') + ' to ' + short(m.to) + (m.at ? ' · ' + utc(m.at) : ''), 'mono')); ul.append(mi); }
        mid.append(ul);
      } else if (row) { const none = D.createElement('span'); none.className = 'tk-moves tk-moves--none'; none.textContent = 'no transfers out seen'; mid.append(D.createElement('br'), none); }
    }
    li.append(cell('span', String(x.role || 'wallet').toLowerCase()), link(ex + '/address/' + x.address, x.address, 'mono'), mid, link(ex + '/address/' + x.address, 'blockscout ↗'));
    u.append(li);
  }
}
// live reads: the engine's cached /api/devwatch (Robinhood Chain Transfer logs + balanceOf); if the engine does not answer, this browser
// reads the node and the explorer itself (lib/devwatch.js)
async function liveRead() {
  const c = cfg();
  if (!ADDR.test(c.contractAddress || '')) return null;
  try { const r = await fetch('/api/devwatch', { headers: { accept: 'application/json' } }); const j = await r.json(); if (j && j.ok && Array.isArray(j.wallets) && j.wallets.length) return j; } catch (e) { /* below */ }
  try {
    await import('/assets/js/lib/devwatch.js');
    const rpc = async (method, params) => { const r = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error('rpc'); return j.result; };
    const getJson = async (u) => { try { const r = await fetch(u, { headers: { accept: 'application/json' } }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    return await window.DEVWATCH.read({ ca: c.contractAddress, wallets: c.devWallets, rpc, getJson, explorer: c.explorer });
  } catch (e) { return null; }
}
async function wallets() {
  walletRows(null);
  if (!(cfg().devWallets || []).length) return;
  walletRows(await liveRead());
}
function burns() {
  const c = cfg(), u = D.querySelector('[data-burns]'), list = (c.burns || []).filter((x) => x && /^0x[0-9a-fA-F]{64}$/.test(x.tx || ''));
  if (!u || !list.length) return;
  u.textContent = '';
  let total = 0;
  for (const x of list) {
    total += +x.amount || 0;
    const li = D.createElement('li');
    li.append(cell('span', 'burn'), link((c.explorer || '') + '/tx/' + x.tx, x.tx.slice(0, 10) + '…' + x.tx.slice(-6), 'mono'),
      cell('span', Number(x.amount).toLocaleString('en-US') + ' $DAWNHOOD from the ' + String(x.from || 'creator').toLowerCase() + ' wallet'),
      cell('span', String(x.at || '').replace('T', ' ').replace(/:00(\.000)?Z$/, ' UTC')));
    u.append(li);
  }
  const li = D.createElement('li');
  li.append(cell('span', 'total'), cell('span', total.toLocaleString('en-US') + ' $DAWNHOOD'), cell('span', (total / 1e7).toFixed(2) + '% of supply'), cell('span', ''));
  u.append(li);
}
function status(caNow) {
  const c = cfg(), w = (c.devWallets || []).length, n = (c.burns || []).length;
  const ca = ADDR.test(caNow != null ? caNow : c.contractAddress || '');
  const set = (sel, t) => { const el = D.querySelector(sel); if (el) el.textContent = t; };
  set('[data-tk-wallets]', w ? w + ' listed below' : 'listed here before the ca goes live');
  set('[data-tk-burns]', n ? n + ' listed below' : 'none');
  set('[data-tk-ca]', ca ? '· live on the home page' : '· soon');
}
function boot() { wallets(); burns(); status(); D.addEventListener('hd:ca', (e) => { status(e.detail || ''); wallets(); }); setInterval(() => { if (!D.hidden) wallets(); }, 90000); }
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
