/* DAWNHOOD — Launch X-ray (window.XRAY). Reads how a token on Robinhood Chain launched, straight from the chain, read-only:
   name/symbol/decimals/supply (eth_call), creation block + time (k-ary search on eth_getCode at past blocks, drpc archive),
   the first mint (the launch curve), the first seconds of buying, the creator's own buy, the first transfer into a pool, the
   first hour, holders now and the creator's share now. Plain script, no dependencies, raw JSON-RPC over fetch. Runs in the
   browser (window.XRAY) and in Node 22 (globalThis.XRAY) for tests.

   API
     XRAY.run(ca, { onProgress, signal, blocks = 40000, fresh, memo, rpc, fetch, blockscout }) → Promise<report>
       onProgress({ phase: 'check'|'creation'|'scan'|'holders'|'done', pct: 0..1, line, tone?: 'ok'|'warn'|'err', i?, n?, done?, from?, to?, count? })
       signal      AbortSignal: stops between requests, throws XRAY.Err code 'ABORTED' (name 'AbortError').
       blocks      how many blocks to scan from the creation block (≈0.1 s per block: 40,000 ≈ 69 min). Scan deeper = a bigger
                   number: windows already read in this page are reused.
       fresh       skip the 10-minute report cache (localStorage, browser only).
       memo        { get(key) → value|undefined, set(key, value) } for immutable reads (log windows below the safe head, getCode at
                   a past block, headers, txs). Tests pass a file-backed one so reruns do not hit the nodes.
       rpc         { logs, chain, archive, state } URL lists to override the defaults.
       blockscout  read the top holders from Blockscout v2 (browser only; default true in a browser, false in Node).
     XRAY.cached(ca, blocks) → report|null · XRAY.clear(ca) · XRAY.isAddress(s) · XRAY.compact(report) (no timeline: for AI
     context and receipts) · XRAY.EXAMPLE = { ca, symbol } · XRAY.net (the throttled RPC client, reused by #watch) · XRAY.Err
     XRAY.last = the report #xray showed last (set by app-xray.js; it also fires BX.emit('xray', report))
     Errors (XRAY.Err, .code): BAD_ADDRESS · EOA (a wallet, not a contract) · NOT_TOKEN (a contract that is not an ERC-20) ·
     ABORTED · RPC (nodes not answering) · NO_CREATION.

   Report (plain JSON, no BigInt). Token amounts are floats in whole tokens; pct = % of the supply minted at launch (holder pct:
   % of totalSupply now); times are unix seconds UTC; dt = seconds after the creation block's timestamp (1-second resolution).
   {
     v: 1, ca, chainId: 4663, at (ms), took (ms), cached: bool, blocksAsked,
     token:    { name, symbol, decimals, supply (now), supplyRaw, minted (in scan), mints },
     creation: { block, time, iso, tx, creator (the launchpad's recorded creator, else tx.from), sender (tx.from), creatorSource, via (tx.to: the launchpad/factory contract), launchpad: 'Pons'|null },
     scan:     { from, to, latest, blocks, windows, failed: [{ from, to, error }], partial, transfers, toTime, seconds,
                 reachedLatest, exactTimes, perWindow: [transfers per 2,000-block window | null when it failed] },
     launcher: { address, kind: 'curve'|'contract'|'wallet', minted, pct } | null      // receiver of the first mint
                                                       // (curve = a contract that got ≥50% of the mint; Pons makes one per token)
     sameBlock:  { transfers, wallets, buyers, tokens, pct }                          // launcher → others in the creation block
     creatorBuy: { tokens, pct, transfers } | null                                    // creator's own buy in the creation block
     first2s / first60s / firstHour: { transfers, wallets, buyers, tokens, pct, sells, sold, net, netPct, complete }
                 wallets = unique direct receivers from the launcher; buyers = after following same-tx router hops
     firstHour also: { allTransfers, addresses, poolBuys, poolSells, poolBought, poolSold }
     migration: { found: false } | { found: true, pool, poolSends, firstIn: { block, time, dt, from, tokens, tx },
                 before: { transfers, wallets, buyers, tokens, pct, sells, sold, net, netPct }, // launcher flows before firstIn
                 liquidity: { block, dt, tokens, pct, tx, from } | null,               // largest single move into the pool
                 handoff: { block, dt, tokens, pct, tx, to } | null }                  // launcher → migrator (graduation)
     holders:  { source: 'blockscout'|'chain'|'replay', note, count|null, checked,
                 top: [{ address, tokens, pct, tag: 'curve'|'pool'|'creator'|'burn'|'migrator'|'migration'|null, contract }],
                 top10Pct, top10WalletsPct (curve/pool/burn/migrator left out), topWallet: { address, pct, tokens, tag, contract } | null }
     creatorNow: { tokens, pct } | null,
     creatorMoves: { received, sent, burned, toLauncher, toPool } | null,
     timeline: [{ t: dt, b, k: 'buy'|'sell', via: 'curve'|'pool', v: tokens, p: pct, a: wallet, x: tx }]   // first hour, ≤ 1500
     lines: [string], summary: string                                                  // plain words, no verdicts
   } */
(function (G) {
  'use strict';
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const ZERO = '0x0000000000000000000000000000000000000000';
  const DEAD = '0x000000000000000000000000000000000000dead';
  const MC3 = '0xca11bde05977b3631167028862be2a173976ca11';
  const PONS_FACTORY = '0x6319141dcc29e7dceaab6c4563cca1fb58e8cce2';   // tx.to of newer Pons launches: its creation event carries the recorded creator
  const CREATED_TOPIC = '0x01937e4cd42e9b7187e05b387d1e47c08cd90a82522fdaa889731e4bf52c462d';
  const PONS_ROUTER = '0xe33e9e479df8802cb0866d5d05258bec4cf62948'; // tx.to of every Pons launch seen
  const WIN = 2000, DEF_BLOCKS = 40000, TTL = 600000, SAFE = 300, TL_MAX = 1500;
  const BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
  const CFG = (BROWSER && window.DAWNHOOD) || {};
  const EXP = String(CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const DAYBREAK = 'https://robinhood.daybreak-rpc.network', DRPC = 'https://robinhood.drpc.org', PUBLIC = 'https://robinhood-rpc.publicnode.com';
  const RELAY = BROWSER && /^https?:$/.test(location.protocol) ? '/api/rpc' : null;
  const POOLS = {
    logs: [DAYBREAK],                                   // eth_getLogs: 2,000 blocks per call, old blocks OK
    chain: [DAYBREAK, PUBLIC, DRPC],                    // blocks, txs, receipts (no state)
    archive: [DRPC].concat(RELAY ? [RELAY] : []),       // state at a past block (retry: some drpc nodes are pruned)
    state: [PUBLIC, DRPC].concat(RELAY ? [RELAY] : []), // latest state; the official host is DNS-blocked in some countries
  };
  // per-host limits: parallel cap (adaptive), gap between request starts, max calls per JSON-RPC batch
  const HOSTCFG = { [DAYBREAK]: [6, 4, 40, 10], [DRPC]: [2, 2, 90, 3], [PUBLIC]: [3, 3, 60, 10], '/api/rpc': [2, 2, 120, 10] };

  /* ---------- small utils ---------- */
  class XErr extends Error { constructor(code, message, extra) { super(message); this.code = code; if (code === 'ABORTED') this.name = 'AbortError'; Object.assign(this, extra || {}); } }
  const isAddress = (s) => /^0x[0-9a-fA-F]{40}$/.test(String(s == null ? '' : s).trim());
  const hex = (n) => '0x' + Math.max(0, Math.floor(n)).toString(16);
  const big = (h) => { try { return h == null || h === '0x' || h === '' ? 0n : BigInt(h); } catch (e) { return 0n; } };
  const topicAddr = (t) => '0x' + String(t).slice(-40).toLowerCase();
  const pad32 = (a) => String(a).replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  const toF = (v, dec) => Number(v) / Math.pow(10, dec);
  const pctOf = (v, base) => (base > 0n ? Number((v * 1000000n) / base) / 10000 : 0);
  const aborted = (s) => { if (s && s.aborted) throw new XErr('ABORTED', 'Scan stopped.'); };
  const sleep = (ms, s) => new Promise((res, rej) => {
    if (s && s.aborted) return rej(new XErr('ABORTED', 'Scan stopped.'));
    const t = setTimeout(() => { if (s) s.removeEventListener('abort', on); res(); }, ms);
    const on = () => { clearTimeout(t); rej(new XErr('ABORTED', 'Scan stopped.')); };
    if (s) s.addEventListener('abort', on, { once: true });
  });
  const LS = (() => { try { return typeof localStorage !== 'undefined' && localStorage ? localStorage : null; } catch (e) { return null; } })();
  const lsGet = (k) => { if (!LS) return null; try { const v = LS.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } };
  const lsSet = (k, v) => { if (!LS) return false; try { LS.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const lsDel = (k) => { if (LS) try { LS.removeItem(k); } catch (e) {} };
  const commas = (n) => Number(n).toLocaleString('en-US');
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const fmtT = (v) => { v = Number(v) || 0; const a = Math.abs(v); if (a >= 1e9) return (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B'; if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'; if (a >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'K'; if (a >= 1) return v.toFixed(1).replace(/\.0$/, ''); if (a >= 0.01) return v.toFixed(2); return a ? '<0.01' : '0'; };
  const fmtP = (p) => { p = Number(p) || 0; return (p >= 10 ? p.toFixed(1) : p >= 1 ? p.toFixed(1) : p >= 0.1 ? p.toFixed(2) : p > 0 ? '<0.1' : '0').replace(/\.0$/, '') + '%'; };
  const fmtDur = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h ? `${h} h ${m} min` : m ? (r ? `${m} min ${r} s` : `${m} min`) : `${r} s`; };
  const isoUtc = (t) => { const d = new Date(t * 1000); return isNaN(d) ? '' : d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC'); };

  /* ---------- throttled JSON-RPC client ---------- */
  const HOSTS = new Map();
  function host(url) {
    let h = HOSTS.get(url); if (h) return h;
    const c = HOSTCFG[url] || [3, 3, 60, 10];
    h = { url, cap: c[0], max: c[1], gap: c[2], bmax: c[3], active: 0, q: [], next: 0, ok: 0 };
    HOSTS.set(url, h); return h;
  }
  function acquire(h, signal) {
    return new Promise((res, rej) => {
      if (h.active < h.max) { h.active++; return res(); }
      const it = { go: () => { h.active++; res(); } }; h.q.push(it);
      if (signal) signal.addEventListener('abort', () => { const i = h.q.indexOf(it); if (i >= 0) { h.q.splice(i, 1); rej(new XErr('ABORTED', 'Scan stopped.')); } }, { once: true });
    });
  }
  function release(h) { h.active--; while (h.active < h.max && h.q.length) h.q.shift().go(); }
  const RATE = /concurren|rate.?limit|too many requests|request limit|capacity|throttl|429/i;
  const TRANSIENT = /concurren|rate|too many requests|limit exceeded|busy|timeout|timed out|temporar|unavailable|historical state|unknown state|first available state|missing trie|header not found|not found for block|try again|overload|capacity|internal error|bad gateway|upstream|no answer|ECONN|fetch failed|network/i;
  const SPLIT = /more than \d+|too many (logs|results)|response (is )?too (big|large)|response size|result(s)? (limit|exceed)|block range|range (is )?too (large|big|wide)|max(imum)? .*range|exceed(s|ed)? (the )?(max|limit) .*(log|result|block)/i;
  let rid = 0, FETCH = null;
  async function post(url, body, signal, timeout) {
    const f = FETCH || G.fetch; if (!f) throw new XErr('RPC', 'No fetch in this environment.');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout || 20000);
    const on = () => ctl.abort(); if (signal) signal.addEventListener('abort', on, { once: true });
    try {
      const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      if (r.status === 429) { const e = new Error('rate limited (429)'); e.rate = true; e.wait = (Number(r.headers.get('retry-after')) || 2) * 1000; throw e; }
      if (!r.ok) { const e = new Error('node error ' + r.status); e.status = r.status; throw e; }
      return await r.json();
    } catch (e) {
      if (signal && signal.aborted) throw new XErr('ABORTED', 'Scan stopped.');
      if (e && e.name === 'AbortError') { const x = new Error('timeout'); throw x; }
      throw e;
    } finally { clearTimeout(t); if (signal) signal.removeEventListener('abort', on); }
  }
  async function send(url, calls, signal, timeout) {
    const h = host(url); await acquire(h, signal);
    try {
      const wait = h.next - Date.now(); h.next = Math.max(Date.now(), h.next) + h.gap;
      if (wait > 0) await sleep(wait, signal);
      const body = calls.map((c) => ({ jsonrpc: '2.0', id: ++rid, method: c.method, params: c.params || [] }));
      const j = await post(url, body.length === 1 ? body[0] : body, signal, timeout);
      const arr = Array.isArray(j) ? j : [j], by = new Map(arr.map((x) => [x && x.id, x]));
      const out = body.map((b) => by.get(b.id) || (arr.length === 1 && body.length === 1 ? arr[0] : { error: { message: 'no answer' } }));
      if (out.some((x) => x && x.error && RATE.test(String(x.error.message)))) { h.max = Math.max(1, h.max - 1); h.ok = 0; }
      else if (++h.ok >= 8 && h.max < h.cap) { h.max++; h.ok = 0; }
      return out;
    } catch (e) {
      if (e && e.rate) { h.max = Math.max(1, h.max - 1); h.ok = 0; }
      throw e;
    } finally { release(h); }
  }
  // batch(pool, [{method, params}], { signal, tries, timeout }) → [{ result } | { error }] (transient errors retried, then reported)
  async function batch(pool, calls, o = {}) {
    const urls = Array.isArray(pool) ? pool : POOLS[pool] || POOLS.state;
    const out = new Array(calls.length); let todo = calls.map((c, i) => i), lastErr = null;
    const tries = o.tries || 5;
    for (let a = 0; a < tries && todo.length; a++) {
      aborted(o.signal);
      const url = urls[a % urls.length], h = host(url), chunks = [];
      for (let i = 0; i < todo.length; i += h.bmax) chunks.push(todo.slice(i, i + h.bmax));
      const next = []; let wait = 0;
      await Promise.all(chunks.map(async (ix) => {
        try {
          const res = await send(url, ix.map((i) => calls[i]), o.signal, o.timeout);
          res.forEach((x, k) => {
            const i = ix[k];
            if (x && 'result' in x && !x.error) out[i] = { result: x.result };
            else { const m = String((x && x.error && x.error.message) || 'no answer'); lastErr = { message: m, code: x && x.error && x.error.code };
              if (TRANSIENT.test(m) && !(o.noSplitRetry && SPLIT.test(m) && !RATE.test(m))) next.push(i); else out[i] = { error: lastErr }; }
          });
        } catch (e) {
          if (e && e.code === 'ABORTED') throw e;
          lastErr = { message: String((e && e.message) || e) }; if (e && e.wait) wait = Math.max(wait, Math.min(8000, e.wait));
          next.push(...ix);
        }
      }));
      todo = next.sort((x, y) => x - y);
      if (todo.length && a < tries - 1) await sleep(Math.max(wait, Math.min(4000, 260 * Math.pow(2, a)) + Math.random() * 200), o.signal);
    }
    for (const i of todo) out[i] = { error: lastErr || { message: 'no answer' }, transient: true };
    return out;
  }
  async function call(pool, method, params, o = {}) {
    const [x] = await batch(pool, [{ method, params }], o);
    if (x.error) throw new XErr('RPC', x.error.message, { rpc: x.error, transient: !!x.transient, split: SPLIT.test(x.error.message) && !RATE.test(x.error.message) });
    return x.result;
  }
  // memoized read for immutable answers
  async function mcall(memo, key, pool, method, params, o) {
    if (memo) { const v = await memo.get(key); if (v !== undefined && v !== null) return v; }
    const r = await call(pool, method, params, o);
    if (memo && r != null) await memo.set(key, r);
    return r;
  }

  /* ---------- ABI bits ---------- */
  const SEL = { name: '0x06fdde03', symbol: '0x95d89b41', decimals: '0x313ce567', totalSupply: '0x18160ddd', balanceOf: '0x70a08231' };
  function decStr(h) {
    const s = String(h || '').replace(/^0x/, ''); if (!s) return '';
    const bytes = (x) => { const b = new Uint8Array(x.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(x.substr(i * 2, 2), 16); return b; };
    const txt = (b) => { try { return new TextDecoder().decode(b).replace(/\0+$/g, '').replace(/[\u0000-\u001f]/g, '').trim(); } catch (e) { return ''; } };
    if (s.length >= 128) { const off = Number(big('0x' + s.slice(0, 64))) * 2, len = Number(big('0x' + s.slice(off, off + 64))); if (off + 64 + len * 2 <= s.length && len < 200) return txt(bytes(s.slice(off + 64, off + 64 + len * 2))); }
    if (s.length === 64) return txt(bytes(s));
    return '';
  }
  function encAggregate3(calls) {
    const w = (v) => BigInt(v).toString(16).padStart(64, '0');
    const n = calls.length, heads = [], tails = []; let off = n * 32;
    for (const c of calls) {
      const d = c.data.replace(/^0x/, ''), len = d.length / 2, padded = d.padEnd(Math.ceil(len / 32) * 64, '0');
      const t = pad32(c.target) + w(1) + w(96) + w(len) + padded; heads.push(w(off)); tails.push(t); off += t.length / 2;
    }
    return '0x82ad56cb' + w(32) + w(n) + heads.join('') + tails.join('');
  }
  function decAggregate3(ret) {
    const h = String(ret).replace(/^0x/, ''), word = (i) => h.slice(i * 2, i * 2 + 64), at = (i) => Number(BigInt('0x' + (word(i) || '0')));
    const base = at(0), n = at(base), out = [];
    for (let k = 0; k < n; k++) { const p = base + 32 + at(base + 32 + k * 32), ok = BigInt('0x' + word(p)) === 1n, bo = p + at(p + 32), len = at(bo); out.push({ ok, data: '0x' + h.slice((bo + 32) * 2, (bo + 32 + len) * 2) }); }
    return out;
  }
  // balanceOf(token, owners) at latest → Map(owner → bigint) (owners that failed are left out)
  async function balancesOf(token, owners, o = {}) {
    const res = new Map(), CH = 250, parts = [];
    for (let i = 0; i < owners.length; i += CH) parts.push(owners.slice(i, i + CH));
    const calls = parts.map((p) => ({ method: 'eth_call', params: [{ to: MC3, data: encAggregate3(p.map((a) => ({ target: token, data: SEL.balanceOf + pad32(a) }))) }, 'latest'] }));
    const out = await batch('state', calls, { signal: o.signal, tries: 4, timeout: 25000 });
    out.forEach((x, k) => { if (!x.result) return; let d; try { d = decAggregate3(x.result); } catch (e) { return; } d.forEach((r, j) => { if (r.ok && r.data.length >= 66) res.set(parts[k][j], big(r.data.slice(0, 66))); }); });
    return res;
  }

  /* ---------- reading the chain ---------- */
  const WCACHE = new Map(); // ca → Map(from → compact logs) (this page only, for Scan deeper)
  const pack = (l) => [l.b, l.t, l.i, l.x, l.f, l.to, '0x' + l.v.toString(16)];
  const unpack = (r) => ({ b: r[0], t: r[1], i: r[2], x: r[3], f: r[4], to: r[5], v: big(r[6]) });
  async function logsRange(ca, from, to, ctx) {
    const key = `L:${ca}:${from}:${to}`;
    if (ctx.memo) { const v = await ctx.memo.get(key); if (Array.isArray(v)) return v.map(unpack); }
    let res;
    try { res = await call('logs', 'eth_getLogs', [{ address: ca, topics: [TRANSFER], fromBlock: hex(from), toBlock: hex(to) }], { signal: ctx.signal, tries: 6, timeout: 30000, noSplitRetry: true }); }
    catch (e) {
      if (e.code !== 'ABORTED' && e.split && to - from >= 40) { const mid = Math.floor((from + to) / 2); const a = await logsRange(ca, from, mid, ctx), b = await logsRange(ca, mid + 1, to, ctx); return a.concat(b); }
      throw e;
    }
    const out = [];
    for (const l of res || []) {
      if (!l || l.removed || !l.topics || l.topics.length !== 3 || String(l.topics[0]).toLowerCase() !== TRANSFER) continue; // ERC-721 has 4 topics
      out.push({ b: Number(big(l.blockNumber)), t: l.blockTimestamp ? Number(big(l.blockTimestamp)) : null, i: Number(big(l.logIndex)), x: String(l.transactionHash).toLowerCase(), f: topicAddr(l.topics[1]), to: topicAddr(l.topics[2]), v: big(String(l.data).slice(0, 66)) });
    }
    if (ctx.memo && to <= ctx.latest - SAFE && out.every((l) => l.t != null)) await ctx.memo.set(key, out.map(pack));
    return out;
  }
  async function header(n, ctx) {
    const r = await mcall(ctx.memo, 'H:' + n, 'chain', 'eth_getBlockByNumber', [hex(n), false], { signal: ctx.signal, tries: 5 });
    if (!r) throw new XErr('RPC', 'Block ' + n + ' was not found.');
    return { number: Number(big(r.number)), time: Number(big(r.timestamp)) };
  }
  // first block where the contract has code: k-ary search (6 probes a round, drpc batches of 3, failed probes just skipped)
  async function findCreation(ca, latest, ctx, prog) {
    let lo = 0, hi = latest, round = 0, bad = 0;
    while (hi - lo > 1) {
      aborted(ctx.signal);
      const span = hi - lo; let probes;
      if (round === 0 && span > 3e6) probes = [70e6, 30e6, 8e6, 2e6, 4e5, 4e4].map((d) => hi - d).filter((b) => b > lo);
      else { const k = Math.min(6, span - 1); probes = []; for (let j = 1; j <= k; j++) probes.push(lo + Math.round((span * j) / (k + 1))); }
      probes = [...new Set(probes)].filter((b) => b > lo && b < hi).sort((a, b) => a - b);
      if (!probes.length) break;
      const keyd = probes.map((b) => 'C:' + ca + ':' + b);
      const known = ctx.memo ? await Promise.all(keyd.map((k) => ctx.memo.get(k))) : probes.map(() => undefined);
      const need = probes.map((b, j) => (known[j] === undefined || known[j] === null ? j : -1)).filter((j) => j >= 0);
      const res = need.length ? await batch('archive', need.map((j) => ({ method: 'eth_getCode', params: [ca, hex(probes[j])] })), { signal: ctx.signal, tries: 7 }) : [];
      const has = probes.map((b, j) => { if (known[j] !== undefined && known[j] !== null) return known[j]; const r = res[need.indexOf(j)]; return r && r.result != null ? (r.result && r.result !== '0x' ? 1 : 0) : null; });
      if (ctx.memo) for (let j = 0; j < probes.length; j++) if (has[j] != null && known[j] == null) await ctx.memo.set(keyd[j], has[j]);
      let nlo = lo, nhi = hi;
      probes.forEach((b, j) => { if (has[j] === 0 && b > nlo) nlo = b; if (has[j] === 1 && b < nhi) nhi = b; });
      if (nlo >= nhi) { nlo = lo; } // inconsistent answers (a node lagging): keep the old floor
      if (nlo === lo && nhi === hi) { if (++bad >= 3) throw new XErr('RPC', 'The archive node (drpc) keeps failing to answer for past blocks. Try again in a minute.'); }
      else bad = 0;
      lo = nlo; hi = nhi; round++;
      prog(`creation · round ${round} · code first appears in blocks ${commas(lo + 1)}–${commas(hi)}`, Math.min(0.24, 0.06 + round * 0.018));
    }
    return hi;
  }
  async function readMeta(ca, ctx) {
    const c = (data) => ({ method: 'eth_call', params: [{ to: ca, data }, 'latest'] });
    const res = await batch('state', [{ method: 'eth_blockNumber', params: [] }, { method: 'eth_getCode', params: [ca, 'latest'] }, c(SEL.name), c(SEL.symbol), c(SEL.decimals), c(SEL.totalSupply)], { signal: ctx.signal, tries: 5 });
    if (res[0].error || res[1].error) throw new XErr('RPC', 'The Robinhood Chain nodes are not answering right now (' + ((res[0].error || res[1].error).message || 'no answer') + '). Try again in a minute.');
    const latest = Number(big(res[0].result)), code = res[1].result;
    // a wallet: no code, or only an EIP-7702 delegation marker (0xef0100 + the delegate's address) on an ordinary account
    if (!code || code === '0x' || /^0xef0100[0-9a-f]{40}$/i.test(code)) throw new XErr('EOA', 'This address is a wallet, not a token contract. X-ray reads token launches; add the wallet to Watch to follow it.');
    const dOk = res[4].result && res[4].result.length >= 66, sOk = res[5].result && res[5].result.length >= 66;
    if (!dOk || !sOk) throw new XErr('NOT_TOKEN', 'This contract does not answer like an ERC-20 token (no decimals or totalSupply), so there is no launch to read.');
    const decimals = Number(big(res[4].result.slice(0, 66)));
    if (!(decimals >= 0 && decimals <= 36)) throw new XErr('NOT_TOKEN', 'This contract reports ' + decimals + ' decimals, which is not an ERC-20 token.');
    return { latest, name: decStr(res[2].result) || 'Unnamed token', symbol: decStr(res[3].result) || '?', decimals, supplyRaw: big(res[5].result.slice(0, 66)) };
  }

  /* ---------- analysis (pure: same logs → same numbers) ---------- */
  function analyze(I) {
    const { ca, token, creation, logs, latestSupply } = I;
    const dec = token.decimals, t0 = creation.time, b0 = creation.block;
    const F = (v) => toF(v, dec);
    const A = new Map(), TX = new Map();
    const acc = (a) => { let o = A.get(a); if (!o) { o = { s: 0, r: 0, bal: 0n, max: 0n, outTo: new Set() }; A.set(a, o); } return o; };
    let curTx = null; const touched = new Set();
    const flush = () => { for (const a of touched) { const o = A.get(a); if (o.bal > o.max) o.max = o.bal; } touched.clear(); };
    let minted = 0n, mints = 0, launcher = null, toLauncher = 0n;
    logs.forEach((l, k) => {
      l.k = k; l.dt = l.t - t0;
      if (l.x !== curTx) { flush(); curTx = l.x; }
      const f = acc(l.f), o = acc(l.to);
      f.s++; o.r++; f.bal -= l.v; o.bal += l.v; touched.add(l.f); touched.add(l.to);
      if (f.outTo.size < 64) f.outTo.add(l.to);
      if (l.f === ZERO) { minted += l.v; mints++; if (!launcher) launcher = l.to; if (l.to === launcher) toLauncher += l.v; }
      let arr = TX.get(l.x); if (!arr) TX.set(l.x, (arr = [])); arr.push(l);
    });
    flush();
    const base = minted > 0n ? minted : latestSupply; // launch % are of the supply minted at launch
    const P = (v) => pctOf(v, base);
    // follow a launcher outflow through same-tx router hops to the wallet that ended up with it
    const endOf = (l) => {
      if (l.end) return l.end;
      let cur = l, hops = 0;
      while (hops++ < 3) {
        const arr = TX.get(cur.x), nx = arr.filter((m) => m.k > cur.k && m.f === cur.to && m.to !== cur.f && m.to !== ZERO).sort((x, y) => (y.v > x.v ? 1 : y.v < x.v ? -1 : 0))[0];
        if (!nx || nx.v * 100n < cur.v * 90n) break; cur = nx;
      }
      return (l.end = cur.to);
    };
    // pool: a contract (checked later) other than the launcher, sending to many addresses, holding ≥1% at a tx boundary
    const cands = [...A].filter(([a, o]) => a !== ZERO && a !== DEAD && a !== launcher && o.s >= 5 && o.r >= 2 && o.outTo.size >= 5 && base > 0n && o.max * 100n >= base)
      .sort((x, y) => y[1].s - x[1].s).slice(0, 3).map(([a]) => a);
    return { A, TX, logs, minted, mints, launcher, toLauncher, base, P, F, endOf, cands, t0, b0, ca, token, creation, latestSupply };
  }
  function windowStats(S, pred, exclude) {
    const outs = S.logs.filter((l) => l.f === S.launcher && l.to !== ZERO && !exclude.has(l.x + ':' + l.k) && pred(l));
    const ins = S.logs.filter((l) => l.to === S.launcher && l.f !== ZERO && !exclude.has(l.x + ':' + l.k) && pred(l));
    let tokens = 0n, sold = 0n; for (const l of outs) tokens += l.v; for (const l of ins) sold += l.v;
    return { transfers: outs.length, wallets: new Set(outs.map((l) => l.to)).size, buyers: new Set(outs.map(S.endOf)).size, tokens: S.F(tokens), pct: S.P(tokens), sells: ins.length, sold: S.F(sold), net: S.F(tokens - sold), netPct: S.P(tokens - sold) };
  }
  function finish(S, net) {
    const { logs, launcher, F, P, t0, b0, A } = S;
    const creator = S.creation.creator;
    const sender = S.creation.sender && S.creation.sender !== creator && S.creation.senderEoa ? S.creation.sender : null;   // the tx sender, when it is a plain wallet other than the creator
    const own = (a) => a === creator || (sender && a === sender);
    const isC = (a) => net.code.get(a) === true;
    const pool = S.cands.find((a) => isC(a)) || null;
    // migration
    let migration = { found: false };
    const exclude = new Set(), helpers = new Set(), migRecv = new Set();
    if (pool) {
      const firstIn = logs.find((l) => l.to === pool);
      let liq = null, hand = null; for (const l of logs) if (l.to === pool && (!liq || l.v > liq.v)) liq = l;
      // a move of ≥5% of supply into the pool is the liquidity add: its tx and the launcher → migrator hand-off are not trades
      if (liq && liq.v * 20n >= S.base) {
        for (const m of S.TX.get(liq.x)) { exclude.add(m.x + ':' + m.k); if (m.f !== launcher && m.f !== ZERO && m.f !== pool) helpers.add(m.f); if (m.to !== pool && m.to !== ZERO && m.to !== DEAD) migRecv.add(m.to); }
        for (const l of logs) if (l.f === launcher && helpers.has(l.to) && l.v * 10n >= S.base && (!hand || l.v > hand.v)) hand = l;
        if (hand) exclude.add(hand.x + ':' + hand.k);
      }
      const before = firstIn ? windowStats(S, (l) => l.k < firstIn.k, exclude) : null;
      migration = {
        found: true, pool, poolSends: A.get(pool).s,
        firstIn: firstIn ? { block: firstIn.b, time: firstIn.t, dt: firstIn.dt, from: firstIn.f, tokens: F(firstIn.v), tx: firstIn.x } : null,
        before: before && { transfers: before.transfers, wallets: before.wallets, buyers: before.buyers, tokens: before.tokens, pct: before.pct, sells: before.sells, sold: before.sold, net: before.net, netPct: before.netPct },
        liquidity: liq ? { block: liq.b, dt: liq.dt, tokens: F(liq.v), pct: P(liq.v), tx: liq.x, from: liq.f } : null,
        handoff: hand ? { block: hand.b, dt: hand.dt, tokens: F(hand.v), pct: P(hand.v), tx: hand.x, to: hand.to } : null,
      };
    }
    const scanSec = S.scan.seconds;
    const w = (T) => Object.assign(windowStats(S, (l) => l.dt < T, exclude), { complete: scanSec >= T });
    const first2s = w(2), first60s = w(60), firstHour = w(3600);
    const hourLogs = logs.filter((l) => l.dt < 3600);
    firstHour.allTransfers = hourLogs.length;
    firstHour.addresses = new Set(hourLogs.flatMap((l) => [l.f, l.to]).filter((a) => a !== ZERO)).size;
    if (pool) {
      const pb = hourLogs.filter((l) => l.f === pool && !exclude.has(l.x + ':' + l.k)), ps = hourLogs.filter((l) => l.to === pool && !exclude.has(l.x + ':' + l.k));
      firstHour.poolBuys = pb.length; firstHour.poolSells = ps.length; firstHour.poolBought = F(pb.reduce((s, l) => s + l.v, 0n)); firstHour.poolSold = F(ps.reduce((s, l) => s + l.v, 0n));
    }
    // creation block
    const sb = logs.filter((l) => l.b === b0 && l.f === launcher && l.to !== ZERO);
    let sbT = 0n; for (const l of sb) sbT += l.v;
    const sameBlock = { transfers: sb.length, wallets: new Set(sb.map((l) => l.to)).size, buyers: new Set(sb.map(S.endOf)).size, tokens: F(sbT), pct: P(sbT) };
    let creatorBuy = null, creatorMoves = null;
    if (creator && launcher) {
      const cb = sb.filter((l) => own(l.to) || own(S.endOf(l))); let v = 0n; for (const l of cb) v += l.v;
      creatorBuy = { tokens: F(v), pct: P(v), transfers: cb.length };
      const m = { received: 0n, sent: 0n, burned: 0n, toLauncher: 0n, toPool: 0n };
      for (const l of logs) { if (own(l.to)) m.received += l.v; if (own(l.f)) { m.sent += l.v; if (l.to === ZERO || l.to === DEAD) m.burned += l.v; if (l.to === launcher) m.toLauncher += l.v; if (pool && l.to === pool) m.toPool += l.v; } }
      creatorMoves = { received: F(m.received), sent: F(m.sent), burned: F(m.burned), toLauncher: F(m.toLauncher), toPool: F(m.toPool) };
    }
    // holders now
    const supplyNow = S.latestSupply;
    const tagOf = (a) => (a === launcher ? 'curve' : a === pool ? 'pool' : own(a) ? 'creator' : a === DEAD || a === ZERO ? 'burn' : helpers.has(a) ? 'migrator' : migRecv.has(a) ? 'migration' : null);
    let top = [], source = net.holders && net.holders.top && net.holders.top.length ? 'blockscout' : net.bal ? 'chain' : 'replay';
    let ranked;
    if (source === 'blockscout') ranked = net.holders.top.map((h) => ({ address: h.address, raw: h.raw, contract: h.contract }));
    else if (source === 'chain') ranked = [...net.bal].map(([a, v]) => ({ address: a, raw: v })).filter((h) => h.raw > 0n && h.address !== ZERO).sort((x, y) => (y.raw > x.raw ? 1 : y.raw < x.raw ? -1 : 0));
    else ranked = [...A].filter(([a, o]) => a !== ZERO && o.bal > 0n).map(([a, o]) => ({ address: a, raw: o.bal })).sort((x, y) => (y.raw > x.raw ? 1 : y.raw < x.raw ? -1 : 0));
    const hp = (v) => pctOf(v, source === 'replay' ? S.base : supplyNow);
    top = ranked.slice(0, 10).map((h) => ({ address: h.address, tokens: F(h.raw), pct: hp(h.raw), tag: tagOf(h.address), contract: h.contract != null ? h.contract : net.code.has(h.address) ? net.code.get(h.address) : null }));
    const wallets = ranked.filter((h) => !['curve', 'pool', 'burn', 'migrator'].includes(tagOf(h.address)));
    let t10 = 0n, t10w = 0n; ranked.slice(0, 10).forEach((h) => { t10 += h.raw; }); wallets.slice(0, 10).forEach((h) => { t10w += h.raw; });
    const holders = {
      source, count: net.holders && net.holders.count != null ? net.holders.count : null, held: source === 'chain' ? ranked.length : null, checked: source === 'chain' ? net.bal.size : source === 'replay' ? A.size : ranked.length,
      note: source === 'blockscout' ? 'Top holders now, from Blockscout.' : source === 'chain' ? `Balances read now, for the ${commas(net.bal.size)} addresses seen in the scanned blocks. Holders who arrived later are not counted.` : 'Balances at the end of the scanned blocks (current balances could not be read).',
      top, top10Pct: hp(t10), top10WalletsPct: hp(t10w), topWallet: wallets[0] ? { address: wallets[0].address, pct: hp(wallets[0].raw), tokens: F(wallets[0].raw), tag: tagOf(wallets[0].address), contract: top.find((h) => h.address === wallets[0].address) ? top.find((h) => h.address === wallets[0].address).contract : null } : null,
    };
    let cn = creator ? (net.creatorBal != null ? net.creatorBal : null) : null;
    if (cn != null && sender && net.senderBal != null) cn += net.senderBal;   // a wallet that sent the launch transaction counts with the creator
    const creatorNow = cn != null ? { tokens: F(cn), pct: pctOf(cn, supplyNow), includesSender: !!(sender && net.senderBal != null) } : null;
    // timeline (first hour, launcher + pool flows, migration moves left out)
    const timeline = [];
    for (const l of hourLogs) {
      if (timeline.length >= TL_MAX) break;
      if (exclude.has(l.x + ':' + l.k) || l.f === ZERO || l.to === ZERO) continue;
      const fromL = l.f === launcher, toL = l.to === launcher, fromP = pool && l.f === pool, toP = pool && l.to === pool;
      if ((fromL || fromP) && !(toL || toP)) timeline.push({ t: l.dt, b: l.b, k: 'buy', via: fromL ? 'curve' : 'pool', v: F(l.v), p: P(l.v), a: S.endOf(l), x: l.x });
      else if ((toL || toP) && !(fromL || fromP)) timeline.push({ t: l.dt, b: l.b, k: 'sell', via: toL ? 'curve' : 'pool', v: F(l.v), p: P(l.v), a: l.f, x: l.x });
    }
    const lp = launcher ? P(S.toLauncher) : 0;
    const lk = launcher ? (net.code.has(launcher) && !isC(launcher) ? 'wallet' : lp >= 50 ? 'curve' : 'contract') : null;
    const rep = {
      v: 1, ca: S.ca, chainId: 4663,
      token: { name: S.token.name, symbol: S.token.symbol, decimals: S.token.decimals, supply: F(supplyNow), supplyRaw: supplyNow.toString(), minted: F(S.minted), mints: S.mints },
      creation: { block: b0, time: t0, iso: isoUtc(t0), tx: S.creation.tx || null, creator: creator || null, sender: S.creation.sender || null, creatorSource: S.creation.creatorSource || null, via: S.creation.via || null, launchpad: S.creation.via === PONS_ROUTER || S.creation.via === PONS_FACTORY ? 'Pons' : null },
      scan: S.scan,
      launcher: launcher ? { address: launcher, kind: lk, minted: F(S.toLauncher), pct: lp } : null,
      sameBlock, creatorBuy, first2s, first60s, firstHour, migration, holders, creatorNow, creatorMoves, timeline,
    };
    const txt = words(rep);
    rep.lines = txt.lines; rep.summary = txt.summary;
    return rep;
  }

  /* ---------- plain words (no verdicts: the numbers speak) ---------- */
  function words(r) {
    const L = [], sym = '$' + r.token.symbol, lname = r.launcher ? (r.launcher.kind === 'wallet' ? 'the mint wallet' : 'the launch curve') : null;
    L.push(`${sym} was created on ${r.creation.iso} (block ${commas(r.creation.block)})${r.creation.creator ? ' by ' + short(r.creation.creator) : ''}${r.creation.sender && r.creation.sender !== r.creation.creator ? ' (launched via ' + short(r.creation.sender) + ', the transaction sender)' : ''}.`);
    if (r.launcher) L.push(`${fmtT(r.launcher.minted)} tokens (${fmtP(r.launcher.pct)} of supply) were minted to ${lname} ${short(r.launcher.address)}.`);
    else L.push('No mint was found in the scanned blocks, so there is no launch curve to follow.');
    if (r.launcher) {
      const a = r.first2s;
      L.push(a.transfers ? `In the first 2 seconds, ${a.wallets} address${a.wallets === 1 ? '' : 'es'} took ${fmtT(a.tokens)} tokens (${fmtP(a.pct)}) from ${lname} in ${a.transfers} transfer${a.transfers === 1 ? '' : 's'}.` : `Nothing left ${lname} in the first 2 seconds.`);
      if (r.creatorBuy && r.creatorBuy.tokens > 0) L.push(`The creator bought ${fmtT(r.creatorBuy.tokens)} (${fmtP(r.creatorBuy.pct)}) in the creation block itself.`);
      else if (r.creation.creator) L.push('The creator did not buy in the creation block.');
      if (r.sameBlock.wallets > (r.creatorBuy && r.creatorBuy.transfers ? 1 : 0)) L.push(`${r.sameBlock.transfers} transfer${r.sameBlock.transfers === 1 ? '' : 's'} left ${lname} in the creation block (${fmtP(r.sameBlock.pct)} of supply).`);
      const m = r.first60s; if (m.transfers > a.transfers) L.push(`By the end of the first minute, ${m.wallets} addresses had taken ${fmtT(m.tokens)} (${fmtP(m.pct)}).`);
    }
    const g = r.migration;
    if (g.found && g.firstIn) {
      const b = g.before;
      L.push(`The first transfer into the pool ${short(g.pool)} came ${fmtDur(g.firstIn.dt)} after creation${b && b.transfers ? `; before it, ${b.wallets} address${b.wallets === 1 ? '' : 'es'} received ${fmtT(b.tokens)} (${fmtP(b.pct)}) in ${b.transfers} transfer${b.transfers === 1 ? '' : 's'} from ${lname}${b.sells ? `, ${fmtT(Math.max(0, b.net))} net of sells` : ''}` : ''}.`);
      if (g.liquidity && g.liquidity.pct >= 1) L.push(`The largest single move into the pool, ${fmtT(g.liquidity.tokens)} (${fmtP(g.liquidity.pct)}), came at +${fmtDur(g.liquidity.dt)}.`);
    } else if (r.launcher) L.push(`No pool showed up in the scanned blocks: trading stayed on ${lname}.`);
    const h = r.firstHour;
    if (h.transfers && r.launcher) L.push(`${h.complete ? 'In the first hour' : 'In the scanned ' + fmtDur(r.scan.seconds)}, ${h.wallets} address${h.wallets === 1 ? '' : 'es'} made ${h.transfers} buy${h.transfers === 1 ? '' : 's'} from ${lname} and ${h.sells} sell${h.sells === 1 ? '' : 's'} went back to it; ${Math.abs(h.netPct) < 0.01 ? 'net, almost nothing left it' : h.net >= 0 ? 'net, ' + fmtT(h.net) + ' (' + fmtP(h.netPct) + ') left it' : 'net, ' + fmtT(-h.net) + ' more came back than left'}.`);
    if (r.creatorNow) L.push(`The creator holds ${r.creatorNow.pct >= 0.001 ? fmtT(r.creatorNow.tokens) + ' (' + fmtP(r.creatorNow.pct) + ')' : r.creatorNow.tokens > 0 ? 'almost none of the supply (dust)' : 'none of the supply'} now${r.creatorMoves && r.creatorMoves.burned > 0 ? ', after sending ' + fmtT(r.creatorMoves.burned) + ' to the zero address' : ''}.`);
    const tw = r.holders.topWallet;
    if (tw && r.holders.top10WalletsPct >= 0.01) L.push(`Leaving out the curve, the pool and burns, the 10 biggest holders ${r.holders.source === 'replay' ? 'held' : 'hold'} ${fmtP(r.holders.top10WalletsPct)}; the biggest, ${short(tw.address)}, ${r.holders.source === 'replay' ? 'held' : 'holds'} ${fmtP(tw.pct)}${tw.tag === 'migration' ? ' (it received its tokens in the migration transaction)' : tw.tag === 'creator' ? ' (the creator)' : ''}.`);
    if (r.scan.partial) L.push(`${r.scan.failed.length} block window${r.scan.failed.length === 1 ? '' : 's'} could not be read, so some numbers may be low.`);
    return { lines: L, summary: L.join(' ') };
  }

  /* ---------- run ---------- */
  const rkey = (ca, blocks) => `dawnhood:xray:v1:${ca}:${blocks}`;
  function cached(ca, blocks = DEF_BLOCKS) { ca = String(ca || '').trim().toLowerCase(); const c = lsGet(rkey(ca, blocks)); return c && c.at && Date.now() - c.at < TTL ? Object.assign(c, { cached: true }) : null; }
  function clear(ca) { ca = String(ca || '').trim().toLowerCase(); if (!LS) return; try { for (let i = LS.length - 1; i >= 0; i--) { const k = LS.key(i); if (k && k.startsWith('dawnhood:xray:') && k.includes(ca)) LS.removeItem(k); } } catch (e) {} WCACHE.delete(ca); }
  async function run(caIn, o = {}) {
    const T0 = Date.now();
    const raw = String(caIn == null ? '' : caIn).trim();
    if (!isAddress(raw)) throw new XErr('BAD_ADDRESS', 'That is not a Robinhood Chain address. Paste a token contract: 0x followed by 40 letters and numbers.');
    const ca = raw.toLowerCase(), blocks = Math.max(WIN, Math.min(2000000, Math.round(o.blocks || DEF_BLOCKS)));
    const say = (phase, pct, line, extra) => { if (o.onProgress) try { o.onProgress(Object.assign({ phase, pct, line }, extra || {})); } catch (e) {} };
    if (!o.fresh) { const c = cached(ca, blocks); if (c) { say('done', 1, `cached report from ${Math.round((Date.now() - c.at) / 1000)} s ago`, { tone: 'ok' }); return c; } }
    if (o.fetch) FETCH = o.fetch;
    if (o.rpc) for (const k of Object.keys(o.rpc)) if (Array.isArray(o.rpc[k]) && o.rpc[k].length) POOLS[k] = o.rpc[k];
    const ctx = { memo: o.memo || null, signal: o.signal || null, latest: 0 };
    aborted(ctx.signal);
    say('check', 0.02, `target ${ca} · reading the contract`);
    const meta = await readMeta(ca, ctx); ctx.latest = meta.latest;
    say('check', 0.05, `${meta.name} ($${meta.symbol}) · ${meta.decimals} decimals · supply ${fmtT(toF(meta.supplyRaw, meta.decimals))} · head block ${commas(meta.latest)}`, { tone: 'ok' });
    // creation (cached forever: it never changes)
    const ck = 'dawnhood:xray:c:' + ca; let cr = lsGet(ck) || (ctx.memo ? await ctx.memo.get('CR:' + ca) : null);
    if (!cr || !cr.block) {
      say('creation', 0.06, 'creation · searching the archive for the first block with this contract’s code');
      const block = await findCreation(ca, meta.latest, ctx, (line, p) => say('creation', p, line));
      const hd = await header(block, ctx);
      cr = { block, time: hd.time, tx: null, creator: null, via: null };
    }
    say('creation', 0.25, `created in block ${commas(cr.block)} · ${isoUtc(cr.time)}`, { tone: 'ok' });
    // windows
    const to = Math.min(cr.block + blocks - 1, meta.latest);
    const wins = []; for (let a = cr.block; a <= to; a += WIN) wins.push([a, Math.min(a + WIN - 1, to)]);
    let wc = WCACHE.get(ca); if (!wc) WCACHE.set(ca, (wc = new Map()));
    const failed = [], got = new Array(wins.length); let done = 0, idx = 0, total = 0;
    say('scan', 0.26, `scan · ${wins.length} windows of ${commas(WIN)} blocks · ${commas(cr.block)}–${commas(to)} · up to 6 in parallel`);
    const worker = async () => {
      while (idx < wins.length) {
        const i = idx++, [a, b] = wins[i], k = a + ':' + b;
        aborted(ctx.signal);
        try {
          let L = wc.get(k); if (!L) { L = await logsRange(ca, a, b, ctx); if (b <= meta.latest - SAFE) wc.set(k, L); }
          got[i] = L; total += L.length; done++;
          say('scan', 0.26 + 0.6 * (done / wins.length), `window ${i + 1}/${wins.length} · blocks ${commas(a)}–${commas(b)} · ${L.length} transfer${L.length === 1 ? '' : 's'}`, { i: i + 1, n: wins.length, done, from: a, to: b, count: L.length });
        } catch (e) {
          if (e && e.code === 'ABORTED') throw e;
          failed.push({ from: a, to: b, error: String((e && e.message) || e).slice(0, 160) }); done++;
          say('scan', 0.26 + 0.6 * (done / wins.length), `window ${i + 1}/${wins.length} · blocks ${commas(a)}–${commas(b)} · failed: ${String((e && e.message) || e).slice(0, 80)}`, { tone: 'err', i: i + 1, n: wins.length, done, from: a, to: b, count: 0 });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, wins.length) }, worker));
    aborted(ctx.signal);
    if (failed.length === wins.length) throw new XErr('RPC', 'The log node (daybreak) did not answer for any block window. Try again in a minute.');
    const logs = got.filter(Boolean).flat().sort((x, y) => x.b - y.b || x.i - y.i);
    // times: daybreak puts blockTimestamp on logs; otherwise interpolate between window-edge headers
    let exact = logs.every((l) => l.t != null);
    if (!exact) {
      const edges = new Map(); for (const [a, b] of wins) { edges.set(a, null); edges.set(b, null); }
      for (const n of edges.keys()) { try { edges.set(n, (await header(n, ctx)).time); } catch (e) {} }
      const pts = [...edges].filter(([, t]) => t != null).sort((x, y) => x[0] - y[0]);
      for (const l of logs) if (l.t == null) { let p = pts[0], q = pts[pts.length - 1]; for (let j = 0; j < pts.length - 1; j++) if (pts[j][0] <= l.b && pts[j + 1][0] >= l.b) { p = pts[j]; q = pts[j + 1]; break; } l.t = q[0] === p[0] ? p[1] : Math.round(p[1] + ((l.b - p[0]) * (q[1] - p[1])) / (q[0] - p[0])); }
    }
    // creator + factory: the tx of the first log in the creation block (else the block's receipts)
    if (!cr.tx || cr.sender === undefined) {   // (older cached entries have no sender: read the transaction again)
      try {
        const first = logs.find((l) => l.b === cr.block);
        let txh = cr.tx || (first ? first.x : null);
        if (!txh) { const rcs = await mcall(ctx.memo, 'R:' + cr.block, 'chain', 'eth_getBlockReceipts', [hex(cr.block)], { signal: ctx.signal, tries: 3 }); const hit = (rcs || []).find((r) => String(r.contractAddress || '').toLowerCase() === ca || (r.logs || []).some((l) => String(l.address).toLowerCase() === ca)); if (hit) txh = hit.transactionHash; }
        if (txh) { const tx = await mcall(ctx.memo, 'T:' + txh, 'chain', 'eth_getTransactionByHash', [txh], { signal: ctx.signal, tries: 4 }); if (tx) { cr.tx = txh; cr.sender = String(tx.from).toLowerCase(); cr.creator = cr.sender; cr.via = tx.to ? String(tx.to).toLowerCase() : null; cr.creatorSource = 'tx.from'; cr.senderEoa = null;
          // the launchpad records the creator itself: its creation event (indexed tx sender, then the creator address) is emitted by the contract the tx called
          try { const rc = await mcall(ctx.memo, 'RC:' + txh, 'chain', 'eth_getTransactionReceipt', [txh], { signal: ctx.signal, tries: 3 }); const ev = rc && (rc.logs || []).find((g) => String(g.address).toLowerCase() === cr.via && g.topics && g.topics.length === 2 && String(g.topics[0]).toLowerCase() === CREATED_TOPIC && ('0x' + String(g.topics[1]).slice(-40)).toLowerCase() === cr.sender && /^0x[0-9a-f]{64}/i.test(g.data || '')); if (ev) { const rec = ('0x' + ev.data.slice(26, 66)).toLowerCase(); if (rec !== ZERO && rec !== cr.sender) { cr.creator = rec; cr.creatorSource = 'launchpad event'; } } } catch (e) { if (e && e.code === 'ABORTED') throw e; }
          if (cr.creator !== cr.sender) { try { const cd = await mcall(ctx.memo, 'K:' + cr.sender, 'chain', 'eth_getCode', [cr.sender, 'latest'], { signal: ctx.signal, tries: 3 }); cr.senderEoa = !cd || cd === '0x'; } catch (e) { if (e && e.code === 'ABORTED') throw e; } } } }
      } catch (e) { if (e && e.code === 'ABORTED') throw e; }
    }
    if (cr.tx || !lsGet(ck)) { lsSet(ck, cr); if (ctx.memo) await ctx.memo.set('CR:' + ca, cr); }
    let toTime = logs.length ? logs[logs.length - 1].t : cr.time;
    try { toTime = (await header(to, ctx)).time; } catch (e) { if (e && e.code === 'ABORTED') throw e; }
    const scan = { from: cr.block, to, latest: meta.latest, blocks: to - cr.block + 1, windows: wins.length, failed, partial: failed.length > 0, transfers: logs.length, toTime, seconds: toTime - cr.time, reachedLatest: to >= meta.latest, exactTimes: exact, perWindow: got.map((L) => (L ? L.length : null)) };
    say('scan', 0.87, `scan done · ${commas(logs.length)} transfers over ${commas(scan.blocks)} blocks (${fmtDur(scan.seconds)})${failed.length ? ' · ' + failed.length + ' window(s) failed' : ''}`, { tone: failed.length ? 'warn' : 'ok' });
    const S = analyze({ ca, token: meta, creation: cr, logs, latestSupply: meta.supplyRaw });
    S.scan = scan;
    // latest-state reads: which candidates are contracts, balances now, Blockscout holders (browser)
    say('holders', 0.9, 'holders · reading balances now' + (S.cands.length ? ` · checking ${S.cands.length} pool candidate${S.cands.length === 1 ? '' : 's'}` : ''));
    const net = { code: new Map(), bal: null, holders: null, creatorBal: null, senderBal: null };
    const codeFor = [...new Set([S.launcher, ...S.cands].filter(Boolean))];
    const bsOn = o.blockscout != null ? o.blockscout : BROWSER;
    const bsP = bsOn ? blockscoutHolders(ca, ctx.signal).catch(() => null) : Promise.resolve(null);
    if (codeFor.length) { const r = await batch('state', codeFor.map((a) => ({ method: 'eth_getCode', params: [a, 'latest'] })), { signal: ctx.signal, tries: 4 }); r.forEach((x, j) => { if (x.result != null) net.code.set(codeFor[j], !!(x.result && x.result !== '0x')); }); }
    const owners = [...S.A].filter(([a, v]) => a !== ZERO && v.r > 0).sort((x, y) => (y[1].max > x[1].max ? 1 : y[1].max < x[1].max ? -1 : 0)).slice(0, 1500).map(([a]) => a);
    if (S.creation.creator && !owners.includes(S.creation.creator)) owners.push(S.creation.creator);
    const snd = S.creation.sender && S.creation.sender !== S.creation.creator && S.creation.senderEoa ? S.creation.sender : null;
    if (snd && !owners.includes(snd)) owners.push(snd);
    try { if (owners.length) { const m = await balancesOf(ca, owners, { signal: ctx.signal }); if (m.size >= owners.length * 0.9) net.bal = m; if (S.creation.creator && m.has(S.creation.creator)) net.creatorBal = m.get(S.creation.creator); if (snd && m.has(snd)) net.senderBal = m.get(snd); } } catch (e) { if (e && e.code === 'ABORTED') throw e; }
    if (net.creatorBal == null && S.creation.creator) { try { net.creatorBal = big((await call('state', 'eth_call', [{ to: ca, data: SEL.balanceOf + pad32(S.creation.creator) }, 'latest'], { signal: ctx.signal })).slice(0, 66)); } catch (e) { if (e && e.code === 'ABORTED') throw e; } }
    if (snd && net.senderBal == null) { try { net.senderBal = big((await call('state', 'eth_call', [{ to: ca, data: SEL.balanceOf + pad32(snd) }, 'latest'], { signal: ctx.signal })).slice(0, 66)); } catch (e) { if (e && e.code === 'ABORTED') throw e; } }
    net.holders = await bsP;
    // contract flags for the shown top 10 (one batch)
    const preTop = net.holders && net.holders.top ? [] : net.bal ? [...net.bal].sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0)).slice(0, 10).map(([a]) => a).filter((a) => !net.code.has(a)) : [];
    if (preTop.length) { try { const r = await batch('state', preTop.map((a) => ({ method: 'eth_getCode', params: [a, 'latest'] })), { signal: ctx.signal, tries: 3 }); r.forEach((x, j) => { if (x.result != null) net.code.set(preTop[j], !!(x.result && x.result !== '0x')); }); } catch (e) { if (e && e.code === 'ABORTED') throw e; } }
    aborted(ctx.signal);
    const rep = finish(S, net);
    rep.at = Date.now(); rep.took = rep.at - T0; rep.cached = false; rep.blocksAsked = blocks;
    if (!scan.partial) lsSet(rkey(ca, blocks), rep);
    say('done', 1, `report ready in ${(rep.took / 1000).toFixed(1)} s`, { tone: 'ok' });
    return rep;
  }
  async function blockscoutHolders(ca, signal) {
    const f = FETCH || G.fetch, ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
    const on = () => ctl.abort(); if (signal) signal.addEventListener('abort', on, { once: true });
    try {
      const [h, i] = await Promise.all([f(`${EXP}/api/v2/tokens/${ca}/holders`, { signal: ctl.signal, headers: { accept: 'application/json' } }), f(`${EXP}/api/v2/tokens/${ca}`, { signal: ctl.signal, headers: { accept: 'application/json' } }).catch(() => null)]);
      if (!h.ok) return null;
      const j = await h.json(), info = i && i.ok ? await i.json().catch(() => null) : null;
      const top = (j.items || []).slice(0, 25).map((x) => ({ address: String((x.address && x.address.hash) || '').toLowerCase(), raw: big(x.value), contract: x.address && typeof x.address.is_contract === 'boolean' ? x.address.is_contract : null })).filter((x) => isAddress(x.address) && x.raw > 0n);
      let cnt = info && (info.holders_count != null ? info.holders_count : info.holders);
      if ((cnt == null || cnt === '') && top.length) {   // second source: the token counters endpoint
        const c = await f(`${EXP}/api/v2/tokens/${ca}/counters`, { signal: ctl.signal, headers: { accept: 'application/json' } }).catch(() => null);
        const cj = c && c.ok ? await c.json().catch(() => null) : null;
        if (cj && cj.token_holders_count != null) cnt = cj.token_holders_count;
      }
      return top.length ? { top, count: cnt != null && cnt !== '' ? Number(cnt) : null } : null;
    } finally { clearTimeout(t); if (signal) signal.removeEventListener('abort', on); }
  }
  function compact(r) {
    if (!r) return null;
    const o = JSON.parse(JSON.stringify(r)); delete o.timeline;
    if (o.holders && o.holders.top) o.holders.top = o.holders.top.slice(0, 5);
    return o;
  }


  /* ---------- Proof Score (lib/score.js): the report + a few extra reads → 0–100 with a checklist, every line linked to its evidence ----------
     XRAY.score(report, extras?)       → { score, grade, verdict, coverage, checks: [{ id, label, weight, state, text, url }] }   (pure, sync)
     XRAY.scoreFacts(report, extras?)  → the facts DAWNSCORE.score() reads
     XRAY.scoreExtras(ca, { signal, fetch }) → Promise<extras>: owner(), mint in the bytecode, verified source (explorer), the coin's Pons
                                         record (tax, curve stage). Each read that fails is left out and its check says "unknown".
     extras = { owner: { has, address, renounced }, mint: { has }, verified, pons: { taxPct, stage, progressPct, curve, createdAt } } */
  function scoreFacts(r, ex) {
    ex = ex || {}; r = r || {};
    const h = (r.firstHour || {}), pons = ex.pons || {};
    const sells = h.sells != null || h.poolSells != null ? { seen: (h.sells || 0) + (h.poolSells || 0), buys: h.transfers != null ? h.transfers : null } : null;
    const created = r.creation && r.creation.time ? r.creation.time : pons.createdAt || null;
    const hs = r.holders || {};
    return {
      ca: r.ca, symbol: r.token && r.token.symbol, explorer: EXP,
      sells, taxPct: pons.taxPct != null ? pons.taxPct : null,
      owner: ex.owner || null, mint: ex.mint || null,
      top10Pct: hs.top10WalletsPct != null ? hs.top10WalletsPct : hs.top10Pct != null ? hs.top10Pct : null,
      creatorPct: r.creatorNow && r.creatorNow.pct != null ? r.creatorNow.pct : null, creator: r.creation && r.creation.creator,
      stage: pons.stage || (r.migration && r.migration.found ? 'graduated' : null), progressPct: pons.progressPct != null ? pons.progressPct : null,
      curve: pons.curve || (r.launcher && r.launcher.kind === 'curve' ? r.launcher.address : null), migrated: r.migration ? !!r.migration.found : null,
      ageSec: created ? Math.max(0, Math.floor(Date.now() / 1000 - created)) : null, creationTx: r.creation && r.creation.tx,
      verified: ex.verified != null ? ex.verified : null,
    };
  }
  function score(r, ex) {
    const S = G.DAWNSCORE; if (!S) throw new XErr('NO_SCORE', 'lib/score.js did not load.');
    const out = S.score(scoreFacts(r, ex)); out.ca = r && r.ca; out.symbol = r && r.token && r.token.symbol; out.at = Date.now(); return out;
  }
  async function scoreExtras(ca, o = {}) {
    ca = String(ca || '').toLowerCase(); const f = o.fetch || FETCH || G.fetch, out = {};
    const J = async (u) => { try { const c = new AbortController(), t = setTimeout(() => c.abort(), 8000); const r = await f(u, { signal: o.signal || c.signal, headers: { accept: 'application/json' } }); clearTimeout(t); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    const [own, code, info, coin] = await Promise.all([
      call('state', 'eth_call', [{ to: ca, data: '0x8da5cb5b' }, 'latest'], { signal: o.signal }).then((x) => ({ x }), (e) => ({ e })),
      call('state', 'eth_getCode', [ca, 'latest'], { signal: o.signal }).catch(() => null),
      J(EXP + '/api/v2/addresses/' + ca),
      BROWSER ? J('/api/pons/coins?ca=' + ca) : Promise.resolve(null),
    ]);
    if (own.x !== undefined) { const v = String(own.x || ''); if (/^0x[0-9a-fA-F]{64}$/.test(v)) { const a = '0x' + v.slice(26).toLowerCase(); out.owner = { has: true, address: a, renounced: a === ZERO || a === DEAD }; } else if (v === '0x' || v === '') out.owner = { has: false }; }
    else if (own.e && /revert|execution|invalid|not.*(exist|implement)/i.test(String(own.e.message || ''))) out.owner = { has: false };
    if (typeof code === 'string' && code.length > 2) { const c = code.toLowerCase(); out.mint = { has: c.includes('40c10f19') || c.includes('a0712d68') }; }
    if (info && typeof info.is_verified === 'boolean') out.verified = info.is_verified;
    const c0 = coin && Array.isArray(coin.items) ? coin.items[0] : null;
    if (c0 && !c0.missing) out.pons = { taxPct: c0.creatorTaxBps != null ? c0.creatorTaxBps / 100 : null, stage: c0.stage || null, progressPct: c0.stage === 'graduated' ? 100 : c0.progress != null ? Math.round(c0.progress * 10000) / 100 : null, curve: c0.curve || null, createdAt: c0.createdAt || null };
    return out;
  }

  const net = { call, batch, pools: POOLS, host: (u) => host(u), decStr, balancesOf, TRANSFER, pad32, topicAddr, big, hex };
  G.XRAY = { run, cached, clear, isAddress, compact, analyze, finish, words, net, score, scoreFacts, scoreExtras, Err: XErr, EXAMPLE: { ca: '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9', symbol: 'LTNS', name: 'Example: $LTNS' }, PONS_ROUTER, WIN, DEF_BLOCKS, fmt: { tokens: fmtT, pct: fmtP, dur: fmtDur, utc: isoUtc, short, commas } };
})(typeof window !== 'undefined' ? window : globalThis);

/* @inline:score.js (generated by dawnhood-tools/sync_lib.py from lib/score.js: edit that file, not this block) */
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
/* @/inline:score.js */
