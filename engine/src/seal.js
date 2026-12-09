/* DAWNHOOD engine · Dawn Seal, Dev Wallet Watch and the xray tool.
   Seal: a snapshot of the token read from Robinhood Chain (RPC), Pons and the explorer, signed with the engine's seal key (secret
   SEAL_KEY, EIP-191): message = "Dawnhood seal\n" + canonical JSON. Made on demand when the latest one is older than 10 minutes,
   at most one at a time (D1 guard). Format and checks: dawnhood/assets/js/lib/seal.js (inlined by build.py as DAWNSEAL).

   Where the numbers come from (all read by the engine itself): Robinhood Chain RPC (block, balances, contract code, Transfer logs), Pons
   (launch facts: curve progress, price, launch block). The explorer (Blockscout) refuses requests from Cloudflare Workers (HTTP 403), so the
   holder list is rebuilt from the token's own Transfer logs, from its launch block on: a small index kept in D1 (meta "idx:<ca>"),
   moved forward in 2,000-block windows. A seal only states holders / top10Pct once the index is within ~4,000 blocks (about 7 min) of the
   head; until then those two are null. */

const SEAL_EVERY = 600, PONS_API = 'https://ponsfamily.com/api/launches/', EXPLORER_URL = 'https://robinhoodchain.blockscout.com';
const NOTE_FIRST = 'first seal after the CA exists';

// ---------------- the seal key ----------------
let sealKeyMemo = null;
function sealKey(env) {
  const raw = String(env.SEAL_KEY || '').trim().replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) return null;
  if (sealKeyMemo && sealKeyMemo.raw === raw) return sealKeyMemo;
  const N = globalThis.QHNoble;
  try { N.secp256k1.ProjectivePoint.BASE._setWindowSize(4); } catch (e) { /* smaller precompute table: keeps the first signature inside the CPU budget */ }
  const priv = N.hexToBytes(raw);
  const pub = N.secp256k1.getPublicKey(priv, false);
  const address = '0x' + N.bytesToHex(N.keccak_256(pub.slice(1)).slice(-20));
  sealKeyMemo = { raw, priv, address };
  return sealKeyMemo;
}
function signMessage(k, msg) {
  const N = globalThis.QHNoble, bytes = new TextEncoder().encode(msg);
  const h = N.keccak_256(N.concatBytes(new TextEncoder().encode('\x19Ethereum Signed Message:\n' + bytes.length), bytes));
  const s = N.secp256k1.sign(h, k.priv, { lowS: true });
  return '0x' + s.toCompactHex() + (27 + s.recovery).toString(16);
}
function apiSealKey(env) {
  const k = sealKey(env);
  if (!k) throw new HErr(503, 'not_configured', 'The seal key is not set on the engine.');
  return { ok: true, address: k.address, chainId: 4663, scheme: 'EIP-191 personal_sign', prefix: 'Dawnhood seal\n', message: '"Dawnhood seal\\n" + canonical JSON (keys sorted, no spaces)',
    note: 'The engine signs a snapshot of $DAWNHOOD with this key while the site is live. Check any seal at /verify, in /seal, or offline with dawn-verify.html.' };
}

// ---------------- reads ----------------
async function getJ(url, ms = 9000) {   // → { status, json } ; status 0 = network error
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'DawnhoodEngine/1.0 (+https://dawnhood.xyz)' }, signal: ctl.signal });
    let json = null; if (r.ok) { try { json = await r.json(); } catch (e) { json = null; } }
    return { status: r.status, json };
  } catch (e) { return { status: 0, json: null }; } finally { clearTimeout(t); }
}
const r2 = (x) => Math.round(x * 100) / 100;
const numOrNull = (x) => (x == null || x === '' || !isFinite(+x) ? null : +x);
const BURN = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead']);
const TRANSFER_T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const LOG_NODES = ['https://robinhood.daybreak-rpc.network'];   // the free node that serves 2,000-block log windows
const WIN = 1999, BATCH = 16, HOLD_CAP = 6000;
const topicAddr = (t) => '0x' + String(t).slice(26).toLowerCase();

// ---------------- the token index: balances + dev wallet moves, rebuilt from Transfer logs ----------------
const idxKey = (ca) => 'idx:' + ca;
async function idxLoad(env, ca) { const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(idxKey(ca)).first(); return r ? jp(r.v, null) : null; }
async function idxSave(env, ca, st) { await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(idxKey(ca), JSON.stringify(st)).run(); }
// Moves the index forward by up to maxWindows log windows. st = null starts at `from`. Returns the new state (not saved) and the head block.
async function idxScan(st, ca, from, devSet, maxWindows) {
  const { out } = await rpcBatch([{ method: 'eth_blockNumber', params: [] }, { method: 'eth_call', params: [{ to: ca, data: '0x313ce567' }, 'latest'] }, { method: 'eth_call', params: [{ to: ca, data: '0x18160ddd' }, 'latest'] }], { partial: true });
  const head = out[0] ? Number(bigOf(out[0])) : null; if (head === null) throw new HErr(502, 'upstream', 'Robinhood Chain did not answer for the index.');
  const wl = [...devSet].sort().join(',');
  if (!st || st.wl !== wl || st.from !== from) st = { v: 1, from, block: from - 1, n: 0, wl, bal: {}, dev: {}, over: false };
  const bal = new Map(Object.entries(st.bal).map(([a, v]) => [a, BigInt(v)]));
  const dev = st.dev;
  let next = st.block + 1, wins = 0;
  while (next <= head && wins < maxWindows) {
    const calls = [], spans = [];
    for (let i = 0; i < BATCH && next <= head && wins < maxWindows; i++, wins++) { const to = Math.min(head, next + WIN - 1); calls.push({ method: 'eth_getLogs', params: [{ address: ca, topics: [TRANSFER_T], fromBlock: '0x' + next.toString(16), toBlock: '0x' + to.toString(16) }] }); spans.push(to); next = to + 1; }
    let res; try { res = (await rpcBatch(calls, { rpcs: LOG_NODES, timeout: 15000 })).out; } catch (e) { break; }   // keep what we have; the next call continues
    for (let i = 0; i < res.length; i++) {
      for (const l of res[i]) {
        if (!l.topics || l.topics.length !== 3 || l.topics[0] !== TRANSFER_T) continue;
        const f = topicAddr(l.topics[1]), t = topicAddr(l.topics[2]), v = bigOf(l.data), bn = Number(bigOf(l.blockNumber));
        st.n++;
        if (f !== '0x0000000000000000000000000000000000000000') bal.set(f, (bal.get(f) || 0n) - v);
        bal.set(t, (bal.get(t) || 0n) + v);
        if (devSet.has(f)) { const d = dev[f] || (dev[f] = { outs: [], ins: [] }); d.outs.push({ tx: l.transactionHash, to: t, raw: v.toString(), bn }); if (d.outs.length > 20) d.outs.shift(); }
        if (devSet.has(t)) { const d = dev[t] || (dev[t] = { outs: [], ins: [] }); d.ins.push({ tx: l.transactionHash, from: f, raw: v.toString(), bn }); if (d.ins.length > 20) d.ins.shift(); }
      }
      st.block = spans[i];
    }
  }
  st.bal = {}; let nz = 0;
  for (const [a, v] of bal) if (v > 0n && a !== '0x0000000000000000000000000000000000000000') { if (++nz <= HOLD_CAP) st.bal[a] = v.toString(); }
  st.over = nz > HOLD_CAP; st.count = nz;
  st.head = head; st.dec = out[1] && out[1] !== '0x' ? Number(bigOf(out[1])) : 18; st.supply = out[2] && out[2] !== '0x' ? bigOf(out[2]).toString() : '0';
  return st;
}
const idxCaught = (st) => !!st && st.head - st.block <= 2 * WIN && !st.over;
// block timestamps for dev moves that have none yet (≤ 24 reads)
async function idxStamp(st) {
  const need = []; for (const d of Object.values(st.dev)) for (const m of [...d.outs, ...d.ins]) if (m.at == null && !need.includes(m.bn)) need.push(m.bn);
  if (!need.length) return;
  const { out } = await rpcBatch(need.slice(0, 24).map((b) => ({ method: 'eth_getBlockByNumber', params: ['0x' + b.toString(16), false] })), { partial: true });
  const ts = new Map(); need.slice(0, 24).forEach((b, i) => { if (out[i] && out[i].timestamp) ts.set(b, Number(bigOf(out[i].timestamp))); });
  for (const d of Object.values(st.dev)) for (const m of [...d.outs, ...d.ins]) if (m.at == null && ts.has(m.bn)) m.at = ts.get(m.bn);
}
// one maker at a time for the index of a token (60 s lease in D1); a lost race simply reads the state the winner saved
async function idxRun(env, ca, from, devSet, maxWindows) {
  const lease = 'idxbusy:' + ca, now = nowS();
  const got = await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) < ?').bind(lease, String(now), now - 60).run();
  const st0 = await idxLoad(env, ca);
  if (!got.meta || !got.meta.changes) return st0 ? { ...st0, stale: true } : null;
  try {
    const st = await idxScan(st0, ca, from, devSet, maxWindows);
    await idxStamp(st);
    await idxSave(env, ca, st);
    return st;
  } finally { await env.DB.prepare("UPDATE meta SET v = '0' WHERE k = ?").bind(lease).run().catch(() => {}); }
}
// top-10 wallets share of the supply: the curve / pool / factory / burn addresses and contracts are left out
async function top10Of(st, L) {
  const supply = BigInt(st.supply || '0'); if (supply <= 0n) return null;
  const skip = new Set([...BURN, String((L && L.curve) || '').toLowerCase(), String((L && L.pool) || '').toLowerCase(), String((L && L.factory) || '').toLowerCase()]);
  const top = Object.entries(st.bal).filter(([a]) => !skip.has(a)).sort((x, y) => (BigInt(y[1]) > BigInt(x[1]) ? 1 : BigInt(y[1]) < BigInt(x[1]) ? -1 : 0)).slice(0, 14);
  if (!top.length) return 0;
  const { out } = await rpcBatch(top.map(([a]) => ({ method: 'eth_getCode', params: [a, 'latest'] })), { partial: true });
  let sum = 0n, n = 0;
  top.forEach(([a, v], i) => { const code = out[i]; if (n < 10 && code !== undefined && code === '0x') { sum += BigInt(v); n++; } });
  return r2(Number((sum * 1000000n) / supply) / 10000);
}

// the whole payload of a seal, or throws HErr(502) naming which source failed
async function sealPayload(env, cfg) {
  const ca = cfg.ca, wallets = (cfg.devWallets || []).map((w) => w.address);
  const [pons] = await Promise.all([getJ(PONS_API + ca)]);
  if (pons.status !== 200 && pons.status !== 404) throw new HErr(502, 'upstream', 'Pons did not answer for the seal.');
  const L = pons.status === 200 ? pons.json : null;
  const calls = [{ method: 'eth_blockNumber', params: [] }, { method: 'eth_call', params: [{ to: ca, data: '0x313ce567' }, 'latest'] }];
  for (const w of wallets) calls.push({ method: 'eth_call', params: [{ to: ca, data: '0x70a08231' + pad32(w) }, 'latest'] });
  const { out } = await rpcBatch(calls, { partial: true });
  const block = out[0] ? Number(bigOf(out[0])) : null;
  if (block === null) throw new HErr(502, 'upstream', 'Robinhood Chain did not answer for the seal.');
  const dec = out[1] && out[1] !== '0x' ? Number(bigOf(out[1])) : 18;
  let holders = null, top10Pct = null;
  const start = L && Number(L.launchedBlock || L.deployedBlock);
  if (start > 0) {
    const st = await idxRun(env, ca, start, new Set(wallets), 48);
    if (idxCaught(st)) { holders = st.count; top10Pct = await top10Of(st, L); }
  }
  const devWallets = wallets.map((w, i) => { const v = out[2 + i]; return { address: w, balance: v && /^0x[0-9a-fA-F]{1,64}$/.test(v) ? DEVWATCH.fmtUnits(BigInt(v), dec) : null }; });
  let curvePct = null, priceEth = null;
  if (L) {
    curvePct = L.stage === 'graduated' || L.graduatedAt ? 100 : L.progress != null && isFinite(+L.progress) ? r2(+L.progress * 100) : null;
    const pq = numOrNull(L.priceQuote); priceEth = L.quote && L.quote.isNative && pq !== null ? Number(pq.toPrecision(8)) : null;
  }
  return { block, ca, chain: 4663, curvePct, devWallets, holders, priceEth, t: isoOf(nowS()), top10Pct };
}

// ---------------- make + store + serve ----------------
async function makeSeal(env, cfg) {
  const k = sealKey(env); if (!k) throw new HErr(503, 'not_configured', 'The seal key is not set on the engine.');
  const payload = await sealPayload(env, cfg);
  const message = DAWNSEAL.message(payload);
  const seal = { v: 1, signer: k.address, message, sig: signMessage(k, message), payload };
  await env.DB.prepare('INSERT INTO seals (ca, t, block, json) VALUES (?, ?, ?, ?)').bind(cfg.ca, Math.floor(Date.parse(payload.t) / 1000), payload.block, JSON.stringify(seal)).run();
  return seal;
}
const sealRow = (r) => { const j = r && jp(r.json, null); return j ? { ...j, at: r.t } : null; };
async function latestSeal(env, ca) { return sealRow(await env.DB.prepare('SELECT t, json FROM seals WHERE ca = ? ORDER BY t DESC, id DESC LIMIT 1').bind(ca).first()); }
async function apiSealLatest(env) {
  const key = sealKey(env), cfg = await siteCfg(env), base = { ok: true, signer: key ? key.address : null, every: SEAL_EVERY };
  if (!cfg.ca) return { ...base, live: false, seal: null, note: NOTE_FIRST };
  let last = await latestSeal(env, cfg.ca);
  if (last && nowS() - last.at < SEAL_EVERY) return { ...base, live: true, seal: last, next: last.at + SEAL_EVERY };
  // at most one maker at a time: a busy row younger than 45 s means someone else is making it right now
  const got = await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('seal:busy', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) < ?").bind(String(nowS()), nowS() - 45).run();
  if (!got.meta || !got.meta.changes) { if (last) return { ...base, live: true, seal: last, next: last.at + SEAL_EVERY, busy: true }; throw new HErr(503, 'busy', 'A seal is being made right now. Try again in a few seconds.', { retryAfter: 5 }); }
  try {
    last = await latestSeal(env, cfg.ca);   // another worker may have finished between our two reads
    if (last && nowS() - last.at < SEAL_EVERY) return { ...base, live: true, seal: last, next: last.at + SEAL_EVERY };
    const seal = await makeSeal(env, cfg);
    return { ...base, live: true, seal: { ...seal, at: Math.floor(Date.parse(seal.payload.t) / 1000) }, next: nowS() + SEAL_EVERY, fresh: true };
  } catch (e) {
    if (last) return { ...base, live: true, seal: last, next: last.at + SEAL_EVERY, stale: true, error: e instanceof HErr ? e.message : 'The seal could not be refreshed.' };
    throw e;
  } finally { await env.DB.prepare("UPDATE meta SET v = '0' WHERE k = 'seal:busy'").run().catch(() => {}); }
}
async function apiSealList(env, limitN) {
  const key = sealKey(env), cfg = await siteCfg(env), n = Math.max(1, Math.min(100, parseInt(limitN, 10) || 20));
  if (!cfg.ca) return { ok: true, signer: key ? key.address : null, live: false, seals: [], note: NOTE_FIRST };
  const rs = await env.DB.prepare('SELECT t, json FROM seals WHERE ca = ? ORDER BY t DESC, id DESC LIMIT ?').bind(cfg.ca, n).all();
  return { ok: true, signer: key ? key.address : null, live: true, seals: (rs.results || []).map(sealRow).filter(Boolean) };
}

// ---------------- Dev Wallet Watch: same report shape as lib/devwatch.js, read from the index + the node ----------------
const DW_TTL = 45000; let dwMemo = { t: 0, key: '', v: null };
async function apiDevwatch(env) {
  const cfg = await siteCfg(env), wl = (cfg.devWallets || []), key = cfg.ca + '|' + wl.map((w) => w.address).join();
  if (dwMemo.v && dwMemo.key === key && Date.now() - dwMemo.t < DW_TTL) return dwMemo.v;
  if (!cfg.ca) return { ok: true, live: false, wallets: [], alert: null, note: 'The contract is not live yet.', rule: DEVWATCH.RULE };
  if (!wl.length) return { ok: true, live: true, ca: cfg.ca, wallets: [], alert: null, note: 'No dev wallets are listed.', rule: DEVWATCH.RULE };
  const pons = await getJ(PONS_API + cfg.ca), L = pons.status === 200 ? pons.json : null, start = L && Number(L.launchedBlock || L.deployedBlock);
  const now = nowS(), rep = { ok: true, live: true, at: now, ca: cfg.ca, wallets: [], alert: null, errors: [], rule: DEVWATCH.RULE, source: 'Robinhood Chain Transfer logs + balanceOf' };
  let st = null;
  if (start > 0) { try { st = await idxRun(env, cfg.ca, start, new Set(wl.map((w) => w.address)), 12); } catch (e) { rep.errors.push('index'); } }
  const dec = st && st.dec != null ? st.dec : 18;
  const { out } = await rpcBatch(wl.map((w) => ({ method: 'eth_call', params: [{ to: cfg.ca, data: '0x70a08231' + pad32(w.address) }, 'latest'] })), { partial: true }).catch(() => ({ out: [] }));
  rep.indexed = idxCaught(st); if (st && !rep.indexed) rep.catchingUp = true;
  wl.forEach((w, i) => {
    const d = (st && st.dev[w.address]) || { outs: [], ins: [] }, v = out[i];
    const mv = (m, k) => ({ tx: m.tx, [k]: m[k], amount: DEVWATCH.fmtUnits(BigInt(m.raw), dec), at: m.at == null ? null : m.at });
    const outs = d.outs.map((m) => mv(m, 'to')).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8), ins = d.ins.map((m) => mv(m, 'from')).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8);
    const row = { address: w.address, role: w.role || 'Wallet', rule: w.rule || DEVWATCH.RULE, balance: v && /^0x[0-9a-fA-F]{1,64}$/.test(v) ? DEVWATCH.fmtUnits(BigInt(v), dec) : null, outs, ins, lastOutAt: outs[0] ? outs[0].at : null };
    row.sent24h = !!(row.lastOutAt && now - row.lastOutAt <= 86400);
    rep.wallets.push(row);
  });
  const hot = rep.wallets.filter((w) => w.sent24h).sort((a, b) => b.lastOutAt - a.lastOutAt)[0];
  if (hot) rep.alert = { wallet: hot.address, role: hot.role, tx: hot.outs[0].tx, to: hot.outs[0].to, amount: hot.outs[0].amount, at: hot.outs[0].at };
  dwMemo = { t: Date.now(), key, v: rep };
  return rep;
}

// ---------------- xray tool (MCP): the Proof Score from Pons + the node ----------------
const XR_MEMO = new Map();
async function xrayTool(ca) {
  const hit = XR_MEMO.get(ca); if (hit && Date.now() - hit.t < 60000) return hit.v;
  const [pons, trades] = await Promise.all([getJ(PONS_API + ca), getJ(PONS_API + ca + '?view=trades')]);
  const { out } = await rpcBatch([{ method: 'eth_call', params: [{ to: ca, data: '0x8da5cb5b' }, 'latest'] }, { method: 'eth_getCode', params: [ca, 'latest'] }], { partial: true });
  const L = pons.status === 200 ? pons.json : null;
  if (out[1] === undefined) throw new HErr(502, 'upstream', 'Robinhood Chain did not answer.');
  if (out[1] === '0x' || /^0xef0100/i.test(out[1])) throw new HErr(400, 'not_token', 'That address has no contract code, so it is not a token.');
  const tf = await tokenFacts(ca);
  // holders: rebuilt from the token's own transfers, only when the launch is recent enough to replay in one call (≈ 3 h); else left out
  let top10Pct = null, creatorPct = null, holders, sender = null, creationTx = null, senderEoa = false;
  const start = L && Number(L.launchedBlock || L.deployedBlock);
  // the creation tx sender: the Pons-recorded creator (radar deployer) can differ from it when a relayer launched on someone's behalf
  if (start > 0) {
    try {
      const lg = await rpcBatch([{ method: 'eth_getLogs', params: [{ address: ca, fromBlock: '0x' + start.toString(16), toBlock: '0x' + start.toString(16), topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', '0x' + '0'.repeat(64)] }] }], { partial: true });
      const first = Array.isArray(lg.out[0]) ? lg.out[0][0] : null;
      if (first && first.transactionHash) {
        creationTx = first.transactionHash;
        const t = await rpcBatch([{ method: 'eth_getTransactionByHash', params: [creationTx] }], { partial: true });
        if (t.out[0] && t.out[0].from) {
          sender = String(t.out[0].from).toLowerCase();
          if (sender !== String((L && L.deployer) || '').toLowerCase()) { const c = await rpcBatch([{ method: 'eth_getCode', params: [sender, 'latest'] }], { partial: true }); senderEoa = c.out[0] === '0x'; }
        }
      }
    } catch (e) { /* sender stays unknown */ }
  }
  if (start > 0) {
    try {
      const st = await idxScan(null, ca, start, new Set(), 60);
      if (idxCaught(st)) {
        holders = st.count; top10Pct = await top10Of(st, L);
        const dep = String((L && L.deployer) || '').toLowerCase(), sup = BigInt(st.supply || '0');
        if (dep && sup > 0n) { let b = BigInt(st.bal[dep] || '0'); if (senderEoa && sender && sender !== dep) b += BigInt(st.bal[sender] || '0'); creatorPct = r2(Number((b * 1000000n) / sup) / 10000); }
      }
    } catch (e) { /* left out: those checks say unknown */ }
  }
  let owner = null;
  if (out[0] !== undefined) { const v = String(out[0] || ''); if (/^0x[0-9a-fA-F]{64}$/.test(v)) { const a = '0x' + v.slice(26).toLowerCase(); owner = { has: true, address: a, renounced: BURN.has(a) }; } else owner = { has: false }; }
  const code = String(out[1] || '').toLowerCase(), mint = code.length > 2 ? { has: code.includes('40c10f19') || code.includes('a0712d68') } : null;
  const tr = trades.json && Array.isArray(trades.json.items) ? trades.json.items : null;
  const sells = tr ? tr.filter((x) => x.side === 'sell') : null;
  const facts = { ca, symbol: (L && L.symbol) || tf.symbol || null, explorer: EXPLORER_URL, pons: 'https://ponsfamily.com/launchpad/' + ca,
    sells: tr ? { seen: sells.length, buys: tr.length - sells.length } : null, taxPct: L && L.creatorTaxBps != null ? L.creatorTaxBps / 100 : null,
    owner, mint, top10Pct, creatorPct, creator: L && L.deployer, stage: L && L.stage, progressPct: L ? (L.stage === 'graduated' ? 100 : L.progress != null ? r2(+L.progress * 100) : null) : null,
    curve: L && L.curve, migrated: L ? L.stage === 'graduated' || !!L.graduatedAt : null, ageSec: L && L.createdAt ? Math.max(0, nowS() - L.createdAt) : null, creationTx, verified: null };
  const sc = DAWNSCORE.score(facts);
  const v = { ca, symbol: facts.symbol, creator: (L && L.deployer) || null, creatorSource: L && L.deployer ? 'pons' : null, sender: sender && sender !== String((L && L.deployer) || '').toLowerCase() ? sender : null, name: (L && L.name) || tf.name || null, score: sc.score, grade: sc.grade, verdict: sc.verdict, coverage: sc.coverage, partial: sc.partial,
    holders, note: sc.note, fullReport: 'https://dawnhood.xyz/app#xray/' + ca, sources: { pons: PONS_API + ca, explorer: EXPLORER_URL + '/token/' + ca } };
  const c = clean(v) || { ca };
  c.checks = sc.checks.map((k) => ({ id: k.id, label: k.label, weight: k.weight, state: k.state, text: k.text, url: k.url || undefined }));
  XR_MEMO.set(ca, { t: Date.now(), v: c }); if (XR_MEMO.size > 200) XR_MEMO.delete(XR_MEMO.keys().next().value);
  return c;
}
