/* DAWNHOOD — Receipt Chain (window.CHAINLOG): the check of a whole log of receipts. Pure: no I/O, no keys, no dependencies.
   One file, three users: the site (/verify, via SK), the engine (published agent profiles) and the tests.

   A chained receipt carries two extra signed fields: n (its index, 0 for the first) and prev (the keccak-256 of the previous
   receipt's signed text, or "0x0" for the first). Both sit inside the signed text, so they cannot be edited without breaking the
   signature, and a receipt cannot be moved, dropped or swapped without breaking the next one's prev. Receipts made before the chain
   existed have neither field: they still verify, on their own, as "single receipt".

   CHAINLOG.check(list, { verify, hash }) → report
     list    array of receipt objects (any order)
     verify  (receipt) → { ok, agent (lowercase address), text (the signed text), n?: integer, prev?: string, reason?: string }
             ok = the signature is valid and signed by the agent the receipt names (and the fields are well formed)
     hash    (text) → "0x" + 64 hex (keccak-256 of the UTF-8 text)
   report = { ok, intact, verdict, count, chained, legacy, agent, brokenAt: null | number, reason, startsAt: null | number, head: { n, hash } | null, items: [...] }
     ok      every signature is valid AND the chain is intact (what "valid log" means)
     verdict "chain intact · 12 receipts" | "broken at #4: …" | "single receipt" | "3 receipts, no chain (made before the chain existed)"
   CHAINLOG.parse(input) → array of receipt objects: a JSON array, {receipts:[…]}, JSON lines, or a /verify#log=<base64url> link. */
(function (G) {
  'use strict';
  const HASH = /^0x[0-9a-f]{64}$/;
  const isN = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // the shape of the chain fields, shared by every verifier: both or neither; n = 0 exactly when prev = "0x0"
  function linkFields(r) {
    const hasP = r.prev !== undefined, hasN = r.n !== undefined;
    if (!hasP && !hasN) return { ok: true, chained: false };
    if (!hasP || !hasN) return { ok: false, reason: 'A chained receipt needs both n and prev.' };
    if (!isN(r.n)) return { ok: false, reason: 'n must be a whole number from 0.' };
    if (typeof r.prev !== 'string' || !(r.prev === '0x0' || HASH.test(r.prev))) return { ok: false, reason: 'prev must be "0x0" or a 32-byte hash (0x + 64 lowercase hex characters).' };
    if ((r.n === 0) !== (r.prev === '0x0')) return { ok: false, reason: r.n === 0 ? 'The first receipt (n = 0) must have prev "0x0".' : 'Only the first receipt (n = 0) may have prev "0x0".' };
    return { ok: true, chained: true, n: r.n, prev: r.prev };
  }

  function check(list, o) {
    const verify = o && o.verify, hash = o && o.hash;
    if (typeof verify !== 'function' || typeof hash !== 'function') throw new Error('CHAINLOG.check needs verify and hash.');
    const base = { ok: false, intact: false, count: 0, chained: 0, legacy: 0, agent: null, brokenAt: null, startsAt: null, head: null, items: [] };
    if (!Array.isArray(list) || !list.length) return { ...base, verdict: 'No receipts to check.', reason: 'The log is empty.' };
    const seen = new Set();   // the same receipt pasted twice is one receipt (same signature); a changed copy is not a duplicate
    list = list.filter((r) => { const k = r && typeof r === 'object' && typeof r.sig === 'string' ? JSON.stringify(r) : null; if (k === null) return true; if (seen.has(k)) return false; seen.add(k); return true; });
    if (list.length > 5000) return { ...base, count: list.length, verdict: 'Too many receipts.', reason: 'A log can hold at most 5,000 receipts.' };
    const items = list.map((r, i) => {
      let v; try { v = verify(r) || {}; } catch (e) { v = { ok: false, reason: String((e && e.message) || e) }; }
      return { i, receipt: r, sigOk: !!v.ok, reason: v.ok ? '' : v.reason || 'The signature does not check out.', agent: v.agent || null, text: v.text || null,
        n: isN(v.n) ? v.n : null, prev: typeof v.prev === 'string' ? v.prev : null, kind: r && r.kind, at: r && r.at, hash: null, link: 'legacy' };
    });
    const out = { ...base, count: items.length };
    out.items = items;
    const agents = new Set(items.map((x) => x.agent).filter(Boolean));
    out.agent = items.find((x) => x.agent) ? items.find((x) => x.agent).agent : null;
    for (const x of items) if (x.sigOk && x.text) x.hash = hash(x.text);
    const chained = items.filter((x) => x.n !== null).sort((a, b) => a.n - b.n || a.i - b.i);
    out.chained = chained.length; out.legacy = items.length - chained.length;
    const fail = (at, why, item) => { out.brokenAt = at; out.reason = why; out.verdict = at === null ? why : 'broken at #' + at + ': ' + why; if (item) item.link = 'broken'; return out; };

    // 1. every signature
    const bad = items.filter((x) => !x.sigOk).sort((a, b) => (a.n === null ? 1e15 + a.i : a.n) - (b.n === null ? 1e15 + b.i : b.n))[0];
    if (bad) {
      const pos = bad.n !== null ? bad.n : bad.i + 1;
      return fail(pos, (bad.n === null ? 'receipt ' + (bad.i + 1) + ' of the log: ' : '') + bad.reason, bad);
    }
    // 2. one agent
    if (agents.size > 1) { const first = items[0].agent, other = items.find((x) => x.agent !== first); return fail(other.n !== null ? other.n : other.i + 1, 'receipts from two different agents are mixed in this log.', other); }
    if (!chained.length) {
      out.ok = true; out.intact = true; out.verdict = items.length === 1 ? 'single receipt' : plural(items.length, 'receipt') + ', no chain (made before the chain existed)';
      out.reason = ''; return out;
    }
    // 3. the chain, in index order
    for (let k = 0; k < chained.length; k++) {
      const cur = chained[k];
      if (k === 0) { cur.link = cur.n === 0 ? 'start' : 'tail'; continue; }
      const prv = chained[k - 1];
      if (cur.n === prv.n) return fail(cur.n, 'two different receipts claim #' + cur.n + ' (the log forks).', cur);
      if (cur.n !== prv.n + 1) return fail(prv.n + 1, 'receipt #' + (prv.n + 1) + ' is missing (the log jumps from #' + prv.n + ' to #' + cur.n + ').', cur);
      if (cur.prev !== prv.hash) return fail(cur.n, 'it does not point to the hash of #' + prv.n + '. The log was reordered, or a receipt was swapped.', cur);
      cur.link = 'ok';
    }
    out.startsAt = chained[0].n > 0 ? chained[0].n : null;
    const last = chained[chained.length - 1];
    out.head = { n: last.n, hash: last.hash };
    out.ok = true; out.intact = true; out.reason = '';
    if (chained.length === 1 && out.legacy === 0) out.verdict = chained[0].n === 0 ? 'chain intact · 1 receipt' : 'single receipt · #' + chained[0].n + ' of a chain (alone, so its link to the one before cannot be checked)';
    else out.verdict = 'chain intact · ' + plural(chained.length, 'receipt') + (out.startsAt !== null ? ' (from #' + out.startsAt + ': the earlier ones are not in this log)' : '') + (out.legacy ? ' · ' + plural(out.legacy, 'earlier receipt') + ' without a link' : '');
    return out;
  }

  // a log in any of the forms people paste. Never throws on bad text: returns { list, error }.
  const b64d = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''); while (s.length % 4) s += '='; const t = G.atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new TextDecoder('utf-8', { fatal: true }).decode(b); };
  function parse(input) {
    if (Array.isArray(input)) return { list: input };
    if (input && typeof input === 'object') return { list: Array.isArray(input.receipts) ? input.receipts : [input] };
    let s = String(input == null ? '' : input).trim();
    if (!s) return { list: [], error: 'Paste a receipt log first.' };
    const m = s.match(/[#&?]log=([A-Za-z0-9_-]+)/);
    if (m) { try { s = b64d(m[1]).trim(); } catch (e) { return { list: [], error: 'This log link does not decode. Was it cut short when copied?' }; } }
    else if (/^[A-Za-z0-9_-]{40,}$/.test(s)) { try { const t = b64d(s).trim(); if (t[0] === '{' || t[0] === '[') s = t; } catch (e) { /* not a code: fall through to the JSON error */ } }
    if (s[0] === '[' || s[0] === '{') {
      try { const j = JSON.parse(s); return parse(j); } catch (e) { /* maybe JSON lines: below */ }
    }
    const lines = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean), list = [];
    for (let i = 0; i < lines.length; i++) {
      try { const j = JSON.parse(lines[i]); if (j && typeof j === 'object' && !Array.isArray(j)) list.push(j); else return { list: [], error: 'Line ' + (i + 1) + ' is not a receipt.' }; }
      catch (e) { return { list: [], error: lines.length > 1 ? 'Line ' + (i + 1) + ' is not valid JSON.' : 'This does not parse as JSON.' }; }
    }
    return { list };
  }
  const pack = (list) => { const t = JSON.stringify(list), b = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return G.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

  G.CHAINLOG = { check, parse, pack, linkFields, HASH };
})(typeof window !== 'undefined' ? window : globalThis);
