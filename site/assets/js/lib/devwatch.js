/* DAWNHOOD — Dev Wallet Watch (window.DEVWATCH). Pure logic over injected readers: no fetch of its own, so the browser
   (/token page, the notice bar), the engine (/api/devwatch cache) and the tests share it.

   DEVWATCH.read({ ca, wallets, rpc, getJson, explorer, now, decimals }) → Promise<report>
     ca        the token contract (0x…)                 wallets  [{ address, role, rule }] from config.js devWallets
     rpc       (method, params) → result                getJson  (url) → parsed JSON | null     explorer  Blockscout base URL
   report = { at (unix s), ca, wallets: [{ address, role, rule, balance (exact decimal string | null), outs: [{ tx, to, amount, at }],
              ins: [...], sent24h: bool, lastOutAt }], alert: null | { wallet, role, tx, to, amount, at }, errors: [...] }
   "outs" are the last transfers of this token that left the wallet (newest first); the alert is the newest of them inside 24 h.
   Rule text for a wallet that gave none: DEVWATCH.RULE. */
(function (G) {
  'use strict';
  const RULE = 'No lock. This wallet may sell at any time. Every move is public.';
  const ADDR = /^0x[0-9a-fA-F]{40}$/;
  const pad32 = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  function fmtUnits(raw, dec) {   // exact decimal string of a bigint, trailing zeros trimmed
    raw = BigInt(raw); const d = 10n ** BigInt(dec), w = raw / d, f = (raw % d).toString().padStart(dec, '0').replace(/0+$/, '');
    return w.toString() + (f ? '.' + f : '');
  }
  const lc = (x) => String(x || '').toLowerCase();
  // one Blockscout v2 token-transfer item → { tx, from, to, amount, at, token } (null when it does not look like one)
  function norm(it, fallbackDec) {
    if (!it || typeof it !== 'object') return null;
    const tx = it.transaction_hash || it.tx_hash || it.hash || '';
    const from = lc(it.from && (it.from.hash || it.from)), to = lc(it.to && (it.to.hash || it.to));
    const tok = it.token ? lc(it.token.address_hash || it.token.address || '') : '';
    const t = it.total || {}, dec = Number.isFinite(Number(t.decimals)) && t.decimals !== null ? Number(t.decimals) : fallbackDec;
    let amount = null; try { if (t.value != null && /^\d+$/.test(String(t.value)) && dec != null) amount = fmtUnits(BigInt(t.value), dec); } catch (e) { /* leave null */ }
    const at = it.timestamp ? Math.floor(Date.parse(it.timestamp) / 1000) : null;
    if (!/^0x[0-9a-f]{64}$/.test(lc(tx)) || !ADDR.test(from) || !ADDR.test(to)) return null;
    return { tx: lc(tx), from, to, amount, at: Number.isFinite(at) ? at : null, token: tok };
  }
  async function read(o) {
    const now = o.now || Math.floor(Date.now() / 1000), ca = lc(o.ca), ex = String(o.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
    const out = { at: now, ca, wallets: [], alert: null, errors: [] };
    const list = (o.wallets || []).filter((w) => w && ADDR.test(w.address || '')).slice(0, 20);
    if (!ADDR.test(ca) || !list.length) return out;
    let dec = o.decimals != null ? o.decimals : null;
    if (dec == null) { try { const r = await o.rpc('eth_call', [{ to: ca, data: '0x313ce567' }, 'latest']); if (/^0x[0-9a-fA-F]+$/.test(r)) dec = Number(BigInt(r)); } catch (e) { /* below */ } }
    if (dec == null) dec = 18;
    await Promise.all(list.map(async (w) => {
      const a = lc(w.address), row = { address: a, role: w.role || 'wallet', rule: w.rule || RULE, balance: null, outs: [], ins: [], sent24h: false, lastOutAt: null };
      out.wallets.push(row);
      try { const r = await o.rpc('eth_call', [{ to: ca, data: '0x70a08231' + pad32(a) }, 'latest']); if (/^0x[0-9a-fA-F]{1,64}$/.test(r)) row.balance = fmtUnits(BigInt(r), dec); else out.errors.push('balance of ' + a); } catch (e) { out.errors.push('balance of ' + a); }
      try {
        const j = await o.getJson(ex + '/api/v2/addresses/' + a + '/token-transfers?type=ERC-20&token=' + ca);
        const items = j && Array.isArray(j.items) ? j.items : null;
        if (!items) out.errors.push('transfers of ' + a);
        else for (const it of items) {
          const n = norm(it, dec); if (!n || n.token !== ca) continue;
          if (n.from === a && n.to !== a) row.outs.push({ tx: n.tx, to: n.to, amount: n.amount, at: n.at });
          else if (n.to === a && n.from !== a) row.ins.push({ tx: n.tx, from: n.from, amount: n.amount, at: n.at });
        }
      } catch (e) { out.errors.push('transfers of ' + a); }
      row.outs = row.outs.sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 8); row.ins = row.ins.sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 8);
      row.lastOutAt = row.outs[0] ? row.outs[0].at : null;
      row.sent24h = !!(row.outs[0] && row.outs[0].at && now - row.outs[0].at <= 86400);
    }));
    out.wallets.sort((x, y) => list.findIndex((w) => lc(w.address) === x.address) - list.findIndex((w) => lc(w.address) === y.address));
    const hot = out.wallets.filter((w) => w.sent24h).sort((x, y) => y.lastOutAt - x.lastOutAt)[0];
    if (hot) out.alert = { wallet: hot.address, role: hot.role, tx: hot.outs[0].tx, to: hot.outs[0].to, amount: hot.outs[0].amount, at: hot.outs[0].at };
    return out;
  }
  G.DEVWATCH = { read, norm, fmtUnits, RULE };
})(typeof window !== 'undefined' ? window : globalThis);
