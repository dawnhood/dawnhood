/* DAWNHOOD — the site-wide notice bar (#dawn-notice, in the nav partial). It appears only when a dev wallet listed in config.js
   (devWallets) sent $DAWNHOOD out in the last 24 hours, with a link to the transaction. Read from GET /api/devwatch (the engine
   rebuilds it from Robinhood Chain Transfer logs; cached about a minute). Nothing is stored; no CA or no listed wallet = the bar stays hidden.
   Plain script (classic, defer). Checked again every 2 minutes while the page is open. */
(() => {
  'use strict';
  const bar = document.getElementById('dawn-notice');
  if (!bar) return;
  const cfg = () => window.DAWNHOOD || {};
  const ADDR = /^0x[0-9a-fA-F]{40}$/, TX = /^0x[0-9a-fA-F]{64}$/;
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
  const amount = (s) => { const n = Number(s); if (!isFinite(n)) return esc(s); return n >= 1e6 ? (n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'M' : n >= 1e3 ? (n / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'K' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }); };
  const utc = (t) => new Date(t * 1000).toISOString().slice(11, 16) + ' UTC';
  async function check() {
    const c = cfg();
    if (!ADDR.test(c.contractAddress || '') || !(c.devWallets || []).length) { bar.hidden = true; return; }
    try {
      const r = await fetch('/api/devwatch', { headers: { accept: 'application/json' } });
      const j = await r.json();
      const a = j && j.alert;
      if (!a || !TX.test(a.tx || '') || !ADDR.test(a.wallet || '')) { bar.hidden = true; bar.textContent = ''; return; }
      const ex = String(c.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
      bar.innerHTML = '<span><b>Dev wallet moved $' + esc(c.ticker || 'DAWNHOOD') + '.</b> ' + (a.amount != null ? amount(a.amount) + ' sent' : 'Sent') + ' from <code>' + esc(short(a.wallet)) + '</code>' + (a.at ? ' at ' + utc(a.at) : '') + '.</span> <a href="' + esc(ex) + '/tx/' + esc(a.tx) + '" target="_blank" rel="noopener noreferrer">View the tx ↗</a> <a href="/token#wallets">Open Book</a>';
      bar.hidden = false;
    } catch (e) { /* the engine is busy: keep the last state, try again later */ }
  }
  const start = () => { check(); setInterval(check, 120000); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  document.addEventListener('hd:ca', check);
})();
