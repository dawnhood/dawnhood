/* DAWNHOOD — Dawn Seal format (window.DAWNSEAL). Pure: no I/O, no keys. One file for the site, the engine and the tests.

   A seal is a snapshot of $DAWNHOOD read from the chain, Pons and the explorer, signed by the engine's seal key with EIP-191:
     message = "Dawnhood seal\n" + canonical JSON of the payload   (keys sorted, no spaces)
     seal    = { v: 1, signer, message, sig, payload }              (payload is the same data as inside the message)
   payload = { t (UTC, "2026-12-09T18:00:00Z"), chain: 4663, ca, holders, top10Pct, devWallets: [{ address, balance }], curvePct, priceEth, block }
     ca        the token contract ("" while it does not exist: then there is no seal, only the note "first seal after the CA exists")
     holders   addresses holding the token now (the explorer's count)            top10Pct  % of the supply held by the 10 biggest wallets
     balance   the dev wallet's token balance, exact decimal string             curvePct  how far the launch curve has filled (100 once migrated)
     priceEth  the price of one token in ETH, when the coin is quoted in ETH     block     the Robinhood Chain block the balances were read at
   null = that number could not be read, and the seal says so instead of guessing.

   DAWNSEAL.check(seal, { recover, expected }) → { ok, signer, matchesKey, payload, reason }
     recover   (message, sig) → address (EIP-191 recover; the site passes SK.recoverMessage, the engine its own)
     expected  the published seal address (from /api/seal/key or the docs): matchesKey tells whether the seal was signed by it.
     ok means: well formed, the message is exactly the canonical payload, and the signature recovers to the signer the seal names.
     A seal signed by some other key is "ok" but matchesKey is false: always show matchesKey. */
(function (G) {
  'use strict';
  const PREFIX = 'Dawnhood seal\n';
  const ADDR = /^0x[0-9a-fA-F]{40}$/;
  const fail = (m) => Object.assign(new Error(m), { code: 'BAD_SEAL' });
  function canon(v) {
    if (v === null) return 'null';
    switch (typeof v) {
      case 'number': if (!Number.isFinite(v)) throw fail('A seal cannot hold NaN or Infinity.'); return JSON.stringify(v);
      case 'string': case 'boolean': return JSON.stringify(v);
      case 'object':
        if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined || typeof x === 'function' ? 'null' : canon(x))).join(',') + ']';
        return '{' + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function').sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
      default: throw fail('A seal cannot hold a ' + typeof v + '.');
    }
  }
  const message = (payload) => PREFIX + canon(payload);
  const isoZ = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s) && !isNaN(Date.parse(s));
  const intOrNull = (x) => x === null || (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0);
  const numOrNull = (x) => x === null || (typeof x === 'number' && Number.isFinite(x) && x >= 0);
  const PAYLOAD_KEYS = ['block', 'ca', 'chain', 'curvePct', 'devWallets', 'holders', 'priceEth', 't', 'top10Pct'];
  // the payload shape; returns '' when fine, else the reason
  function shape(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return 'The payload is not an object.';
    const keys = Object.keys(p).sort().join(',');
    if (keys !== PAYLOAD_KEYS.join(',')) return 'The payload must hold exactly: ' + PAYLOAD_KEYS.join(', ') + '.';
    if (!isoZ(p.t)) return 't must be a UTC time like 2026-12-09T18:00:00Z.';
    if (p.chain !== 4663) return 'chain must be 4663 (Robinhood Chain).';
    if (typeof p.ca !== 'string' || !(p.ca === '' || /^0x[0-9a-f]{40}$/.test(p.ca))) return 'ca must be a lowercase 0x address.';
    if (!intOrNull(p.holders) || !intOrNull(p.block)) return 'holders and block must be whole numbers or null.';
    if (!numOrNull(p.top10Pct) || !numOrNull(p.curvePct) || !numOrNull(p.priceEth)) return 'top10Pct, curvePct and priceEth must be numbers or null.';
    if (p.top10Pct !== null && p.top10Pct > 100) return 'top10Pct cannot be above 100.';
    if (!Array.isArray(p.devWallets) || p.devWallets.length > 50) return 'devWallets must be a list of at most 50 wallets.';
    for (const w of p.devWallets) {
      if (!w || typeof w !== 'object' || Object.keys(w).sort().join(',') !== 'address,balance') return 'Each dev wallet is { address, balance }.';
      if (typeof w.address !== 'string' || !/^0x[0-9a-f]{40}$/.test(w.address)) return 'A dev wallet address must be a lowercase 0x address.';
      if (w.balance !== null && !(typeof w.balance === 'string' && /^\d{1,30}(\.\d{1,18})?$/.test(w.balance))) return 'A dev wallet balance must be a decimal string or null.';
    }
    return '';
  }
  // any input: the seal object, its JSON, {message, sig} only, or a link with #seal=<base64url>
  function read(x) {
    if (x && typeof x === 'object') return x;
    let s = String(x == null ? '' : x).trim();
    if (!s) throw fail('Paste a seal first.');
    const m = s.match(/[#&?]seal=([A-Za-z0-9_-]+)/);
    if (m) { try { s = b64d(m[1]); } catch (e) { throw fail('This seal link does not decode. Was it cut short when copied?'); } }
    try { const j = JSON.parse(s); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch (e) { /* below */ }
    throw fail('This is not a seal. Paste the seal JSON.');
  }
  const b64d = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const t = G.atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new TextDecoder('utf-8', { fatal: true }).decode(b); };
  const pack = (seal) => { const b = new TextEncoder().encode(JSON.stringify(seal)); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return G.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  function check(input, o) {
    o = o || {};
    const out = { ok: false, signer: null, matchesKey: false, payload: null, reason: '' };
    let s; try { s = read(input); } catch (e) { return { ...out, reason: e.message }; }
    if (typeof s.message !== 'string' || typeof s.sig !== 'string') return { ...out, reason: 'A seal needs message and sig.' };
    if (!/^0x[0-9a-fA-F]{130}$/.test(s.sig)) return { ...out, reason: 'The signature must be 0x + 130 hex characters.' };
    if (!s.message.startsWith(PREFIX)) return { ...out, reason: 'The message does not start with "Dawnhood seal" and a line break.' };
    let payload; try { payload = JSON.parse(s.message.slice(PREFIX.length)); } catch (e) { return { ...out, reason: 'The message after the first line is not JSON.' }; }
    const bad = shape(payload); if (bad) return { ...out, reason: bad };
    let again; try { again = message(payload); } catch (e) { return { ...out, reason: e.message }; }
    if (again !== s.message) return { ...out, payload, reason: 'The message is not the canonical form (keys sorted, no spaces). It was edited or re-formatted.' };
    if (s.payload !== undefined) { let same = false; try { same = canon(s.payload) === canon(payload); } catch (e) { /* no */ } if (!same) return { ...out, payload, reason: 'The payload shown is not the payload that was signed.' }; }
    let signer; try { signer = o.recover(s.message, s.sig); } catch (e) { return { ...out, payload, reason: 'The signature could not be read: ' + String((e && e.message) || e).slice(0, 120) }; }
    out.signer = signer; out.payload = payload;
    if (s.signer !== undefined && String(s.signer).toLowerCase() !== String(signer).toLowerCase()) return { ...out, reason: 'The signature was made by ' + signer + ', not by the signer this seal names (' + s.signer + '). The seal was changed after signing.' };
    out.ok = true;
    out.matchesKey = !!(o.expected && ADDR.test(o.expected) && String(o.expected).toLowerCase() === String(signer).toLowerCase());
    if (o.expected && !out.matchesKey) out.reason = 'Signed by ' + signer + ', which is not the published seal key (' + o.expected + ').';
    return out;
  }
  G.DAWNSEAL = { PREFIX, canon, message, shape, read, check, pack, PAYLOAD_KEYS };
})(typeof window !== 'undefined' ? window : globalThis);
