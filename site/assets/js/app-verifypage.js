/* DAWNHOOD — /verify: check an agent receipt or any personal_sign message, in this browser.
   Receipt = {v:1, agent, kind, data, at, sig}; the signed text is canonical JSON of everything but sig (keys sorted, no spaces),
   signed with EIP-191 by the agent's key. We recover the signer (lib/agent-key.js), show the content in plain words, and when the
   receipt names a transaction we read it from Robinhood Chain (public RPC) and compare who/what/how much.
   Opens /verify#r=<base64url> (or #<base64url>) straight away. Nothing pasted here is sent anywhere. Needs BX + SK. */
(() => {
  'use strict';
  const go = () => {
    const X = window.BX, SK = window.SK, root = document.querySelector('[data-verify]');
    if (!root) return;
    if (!X || !SK) { root.insertAdjacentHTML('beforeend', '<p class="bx-err">The checker did not load. Reload the page.</p>'); return; }
    const { $, $$, esc, I } = X;
    const TX = /^0x[0-9a-fA-F]{64}$/;
    const KIND = { create: 'Agent born', fund: 'Funds received', send: 'Sent from the agent', withdraw: 'Withdrawn to the owner', rules: 'Spend rules signed', xray: 'Launch X-ray signed', shield: 'Rug Shield refusal' };
    const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
    let seq = 0, mode = 'r', lastCode = '';

    root.innerHTML = `<div class="kv__stage">
        <header class="dh-hero dh-hero--tool">
          <p class="dh-hero__k dh-kick">Verify · EIP-191 · checked in your browser</p>
          <h1 class="dh-hero__t"><span class="dh-hero__w">Verify</span> <span class="dh-hero__cn dh-cn dh-cn--ul">First Light</span></h1>
          <div class="dh-hero__body"><p class="dh-hero__p">Paste a receipt, a whole Dawn Log, a seal or any signed message. The check runs in this browser; nothing you paste leaves it.</p></div>
        </header>
        <div class="kv__links" role="tablist" aria-label="What to check"><button type="button" role="tab" data-mode="r" class="k-chip is-on">receipt or log</button><button type="button" role="tab" data-mode="s" class="k-chip">dawn seal</button><button type="button" role="tab" data-mode="m" class="k-chip">signed message</button><a class="k-chip" href="#how">how the check works</a><a class="k-chip" href="/dawn-verify.html" download="dawn-verify.html">offline verifier</a><a class="k-chip" href="/agents">public agents</a></div>
        <section class="kv__in" data-pane="r" aria-label="Receipt or log">
          <label class="k-vh" for="syv-r">receipt or log</label>
          <textarea class="kv__ta mono" id="syv-r" rows="6" spellcheck="false" autocomplete="off" placeholder="paste one receipt, or a whole log (a JSON list, or one receipt per line)"></textarea>
          <div class="kv__row"><button class="dh-btn" type="button" data-go>Verify</button><button class="k-chip" type="button" data-example>try an example</button><button class="k-chip" type="button" data-example-log>example log</button><button class="k-chip" type="button" data-clear>clear</button></div>
          <p class="kv__fine">A receipt (json or its code), a log of receipts, or a dawnhood.xyz/verify#r=… or #log=… link. Change any character after a check and it runs again and fails: the signature covers every character of the signed text. In a log, every receipt carries the hash of the one before it, so a removed, swapped or changed receipt shows as “broken at #n”.</p>
        </section>
        <section class="kv__in" data-pane="s" aria-label="Dawn Seal" hidden>
          <label class="k-vh" for="syv-sl">seal</label>
          <textarea class="kv__ta mono" id="syv-sl" rows="6" spellcheck="false" autocomplete="off" placeholder="paste a seal (json), or a /verify#seal=… link"></textarea>
          <div class="kv__row"><button class="dh-btn" type="button" data-gos>Verify seal</button><button class="k-chip" type="button" data-latest-seal>check the latest seal</button><button class="k-chip" type="button" data-exs>try an example</button></div>
          <p class="kv__fine">A seal is signed by the engine’s published seal key. A valid signature from any other key is shown as “not the seal key”. Seals are made while this site is live.</p>
        </section>
        <section class="kv__in" data-pane="m" aria-label="Signed message" hidden>
          <label class="k-vh" for="syv-m">message, exactly as signed</label>
          <textarea class="kv__ta mono" id="syv-m" rows="4" spellcheck="false" autocomplete="off" placeholder="the message, exactly as signed (hex 0x… is also tried as raw bytes)"></textarea>
          <label class="k-vh" for="syv-s">signature</label><input class="kv__ip mono" id="syv-s" spellcheck="false" autocomplete="off" placeholder="signature 0x… (130 hex characters)">
          <label class="k-vh" for="syv-a">expected signer (optional)</label><input class="kv__ip mono" id="syv-a" spellcheck="false" autocomplete="off" placeholder="expected signer 0x… (optional)">
          <div class="kv__row"><button class="dh-btn" type="button" data-gom>Verify signature</button><button class="k-chip" type="button" data-exm>try an example</button></div>
        </section>
        <div class="kv__out"><section data-out aria-live="polite"></section></div>
      </div>
      <section class="kv-how" aria-labelledby="how-t">
        <div class="k-sec__h"><span class="k-sec__n">01</span><h2 class="k-sec__t" id="how-t">how the <em>check works</em></h2></div>
        <ol class="kv__how" id="how" aria-label="How the check works">
          <li><b>the receipt</b><span><code>{v, agent, kind, data, at, n, prev}</code> plus <code>sig</code>. <code>agent</code> is the agent's address on Robinhood Chain.</span></li>
          <li><b>the signed text</b><span>Everything but <code>sig</code>, as canonical JSON: keys sorted, no spaces. The page shows it exactly.</span></li>
          <li><b>the signature</b><span>EIP-191 personal_sign of that text. Recovering it must give the <code>agent</code> address, or the receipt was changed.</span></li>
          <li><b>the chain</b><span><code>n</code> counts the agent’s receipts from 0 and <code>prev</code> is the keccak-256 hash of the previous receipt’s signed text (<code>0x0</code> for the first). A whole log checks as “chain intact” or “broken at #n”. Receipts made before the chain existed still verify, one by one.</span></li>
          <li><b>the seal</b><span><code>"Dawnhood seal\n"</code> plus the canonical JSON of the snapshot, signed with the published seal key. Anyone can recover the signer and compare it with the key shown on /seal.</span></li>
          <li><b>the transaction</b><span>If <code>data.tx</code> names a transaction, it is read from Robinhood Chain and compared. Nothing you paste leaves this browser.</span></li>
        </ol>
        <p class="kv__fine">No network at all? <a href="/dawn-verify.html" download="dawn-verify.html">Download the offline verifier</a>: one file that checks receipts, logs and seals without asking anything.</p>
      </section>`;

    const out = $('[data-out]', root), ta = $('#syv-r', root);
    const idle = () => { out.innerHTML = X.empty({ icon: I.shield, title: mode === 'r' ? 'paste a receipt or a log to check it' : mode === 's' ? 'paste a seal to check it' : 'paste a message and its signature', text: mode === 'r' ? 'Open a receipt from your agent (Dawn Log, the receipts list), paste one someone sent you, paste a whole log, or try the example.' : mode === 's' ? 'Paste a Dawn Seal, or check the latest one the engine signed.' : 'Any EIP-191 personal_sign signature works: from a wallet, an agent, or a library.' }); };
    const face = (addr) => `<div class="sy-av syv-face"><canvas data-vf="${esc(addr)}" width="24" height="24" aria-hidden="true"></canvas></div>`;
    const paintFaces = () => $$('[data-vf]', out).forEach((c) => SK.drawFace(c, c.dataset.vf, { awake: true }));
    const addrLink = (a) => `<a class="mono" href="${X.addrUrl(a)}" target="_blank" rel="noopener">${esc(a)}</a>`;
    function val(k, v) {
      if (typeof v === 'string' && SK.isAddr(v)) return addrLink(SK.checksum(v));
      if (typeof v === 'string' && TX.test(v)) return `<a class="mono" href="${X.txUrl(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
      if (k === 'amount' || k === 'balance') return `<code>${esc(String(v))} ETH</code>`;
      if (Array.isArray(v) && v.every((x) => typeof x === 'string' && SK.isAddr(x))) return v.length ? v.map((x) => addrLink(SK.checksum(x))).join('<br>') : '<span class="sy-dimv">none</span>';
      if (v === '' || v == null) return '<span class="sy-dimv">none</span>';
      if (typeof v === 'object') return `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      return esc(String(v));
    }
    const LABEL = { per: 'Per-action cap', daily: 'Daily cap', allowOn: 'Allow-list on', allow: 'Allowed', to: 'To', from: 'From', amount: 'Amount', tx: 'Transaction', nonce: 'Nonce', owner: 'Owner', name: 'Name', ca: 'Token', summary: 'Summary', balance: 'Balance after', seen: 'Seen by', symbol: 'Symbol', blocks: 'Blocks scanned', shield: 'Rug Shield' };

    /* ---------- Rug Shield: a refusal and the shield part of a rules receipt, in plain rows (labels from app-shield.js) ---------- */
    const SHD = () => (window.ohShield && Array.isArray(window.ohShield.DEFS) ? window.ohShield.DEFS : []);
    const shDef = (id) => SHD().find((x) => x.id === id) || { id, label: String(id), unit: '', kind: 'max' };
    function shNum(id, v) {
      if (v == null || v === '' || !Number.isFinite(Number(v))) return null;
      const F = window.ohShield && window.ohShield.fmt, u = shDef(id).unit;
      if (F && SHD().some((x) => x.id === id)) return F.value(id, Number(v));
      return esc(String(v)) + (u === '%' ? '%' : u ? ' ' + u : '');
    }
    const shLim = (id, v) => { const n = shNum(id, v); return n == null ? '–' : (shDef(id).kind === 'min' ? 'minimum ' : 'limit ') + n; };
    function shieldRows(d) {
      const out = [], done = new Set();
      const put = (k, label, html) => { done.add(k); if (html != null) out.push([label, html]); };
      put('text', 'Refused', d.text ? `<p class="sh-vtext">${esc(String(d.text))}</p>` : null);
      put('ca', 'Token', typeof d.ca === 'string' && SK.isAddr(d.ca) ? `${addrLink(SK.checksum(d.ca))} <a class="sy-dimv" href="/app#xray/${esc(d.ca)}">X-ray it</a>` : d.ca != null ? val('ca', d.ca) : null);
      put('symbol', 'Symbol', d.symbol ? esc('$' + String(d.symbol)) : null);
      if (Array.isArray(d.reasons)) put('reasons', 'Rules broken', `<ul class="sh-vlist">${d.reasons.map((x) => {
        x = x && typeof x === 'object' ? x : {}; const id = String(x.rule || '?'), m = shNum(id, x.value);
        return `<li class="is-bad"><b>${esc(shDef(id).label)}</b><span>${m == null ? 'could not be read' : 'measured ' + m} · your ${shLim(id, x.limit)}</span></li>`;
      }).join('') || '<li><span>none listed</span></li>'}</ul>`);
      const fo = (k) => { const i = SHD().findIndex((x) => x.id === k); return i < 0 ? 99 : i; };
      if (d.facts && typeof d.facts === 'object' && !Array.isArray(d.facts)) put('facts', 'Measured', `<ul class="sh-vlist">${Object.keys(d.facts).sort((a, b) => fo(a) - fo(b)).map((id) => { const m = shNum(id, d.facts[id]); return `<li${m == null ? ' class="is-off"' : ''}><b>${esc(shDef(id).label)}</b><span>${m == null ? 'not read' : m}</span></li>`; }).join('')}</ul>`);
      put('spend', 'Buy asked', d.spend ? esc(String(d.spend)) : null);
      put('source', 'Asked by', d.source ? esc({ swap: 'Swap', autopilot: 'Autopilot', watch: 'Watch', manual: 'By hand' }[d.source] || String(d.source)) : null);
      put('mode', 'Mode', d.mode ? esc(String(d.mode)) : null);
      put('unverified', 'If a fact cannot be read', d.unverified ? (d.unverified === 'allow' ? 'allow the buy' : 'refuse the buy') : null);
      put('action', 'Action', d.action ? esc(String(d.action)) + (d.verdict ? ' · ' + esc(String(d.verdict)) : '') : null); done.add('verdict');
      const rd = d.read && typeof d.read === 'object' && !Array.isArray(d.read) ? d.read : null;
      if (rd && Object.keys(rd).every((k) => ['blocks', 'holders', 'pons'].includes(k))) {
        const b = Array.isArray(rd.blocks) && rd.blocks.length === 2 && rd.blocks.every((x) => Number.isFinite(Number(x))) ? `blocks ${Number(rd.blocks[0]).toLocaleString('en-US')} to ${Number(rd.blocks[1]).toLocaleString('en-US')}` : '';
        const h = rd.holders ? 'holders from ' + ({ blockscout: 'the explorer (Blockscout)', chain: 'chain balances', replay: 'the scanned transfers' }[rd.holders] || String(rd.holders)) : '';
        put('read', 'Read from', esc([b, h, rd.pons ? 'the coin’s Pons record' : 'no Pons record'].filter(Boolean).join(' · ')));
      }
      for (const k of Object.keys(d)) if (!done.has(k)) out.push([LABEL[k] || k, val(k, d[k])]);
      return out;
    }
    function shieldRules(sh) {
      if (!sh || typeof sh !== 'object' || Array.isArray(sh)) return val('shield', sh);
      const ids = SHD().length ? SHD().map((x) => x.id) : Object.keys(sh).filter((k) => k !== 'unverified');
      const li = ids.filter((id) => sh[id] && typeof sh[id] === 'object').map((id) => {
        const r = sh[id], lim = shLim(id, r.max != null ? r.max : r.min);
        return `<li${r.on ? '' : ' class="is-off"'}><b>${esc(shDef(id).label)}</b><span>${r.on ? 'on · ' + lim : 'off'}</span></li>`;
      });
      li.push(`<li><b>Could not verify</b><span>${sh.unverified === 'allow' ? 'allow the buy' : 'refuse the buy'}</span></li>`);
      return `<ul class="sh-vlist">${li.join('')}</ul>`;
    }

    /* ---------- receipt ---------- */
    // any input, however hostile (60,000-deep nesting, huge data), ends in a verdict, never in an uncaught error
    async function check(input, o = {}) {
      try { await checkNow(input, o); }
      catch (e) { ++seq; lastCode = ''; out.innerHTML = bad('This receipt does not check out', e instanceof RangeError ? 'Its data is nested too deeply to read. A real receipt is a small JSON object.' : 'It could not be read: ' + String((e && e.message) || e).slice(0, 160)); }
    }
    async function checkNow(input, o = {}) {
      const my = ++seq;
      const v = SK.verifyReceipt(input);
      if (!v.receipt && !v.ok) { out.innerHTML = bad('Not a receipt', v.reason); return; }
      const r = v.receipt, d = v.body ? v.body.data : r && r.data;
      const head = v.ok
        ? `<div class="syv-verdict is-ok">${face(v.signer)}<div><span class="sy-lbl">${I.check} Valid signature</span><h2>Signed by agent <span class="mono">${esc(X.short(v.signer, 6))}</span></h2><p>The signer recovered from the signature is the agent this receipt names. Nothing in the signed text was changed.</p></div></div>`
        : `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${v.code === 'WRONG_SIGNER' ? 'Signed, but not by this agent' : 'This receipt does not check out'}</h2><p>${esc(v.reason)}</p></div></div>`;
      const rows = [];
      if (r && typeof r === 'object') {
        if (r.kind) rows.push(['Kind', `${esc(KIND[r.kind] || r.kind)} <span class="sy-tag sy-tag--${esc(String(r.kind).replace(/[^a-z0-9_-]/g, ''))}">${esc(String(r.kind).toUpperCase())}</span>`]);
        if (r.at) rows.push(['Time', esc(X.utc(r.at)) + (isNaN(Date.parse(r.at)) ? '' : ` <span class="sy-dimv">· ${esc(X.ago(Date.parse(r.at)))}</span>`)]);
        if (SK.isAddr(r.agent)) rows.push(['Agent', addrLink(SK.checksum(r.agent))]);
        if (v.chain) rows.push(['Chain', `<b>#${v.chain.n}</b> in this agent’s log · prev <code class="mono">${esc(v.chain.prev === '0x0' ? '0x0 (the first receipt)' : X.short(v.chain.prev, 8))}</code><br><span class="sy-dimv">hash of this receipt <code class="mono">${esc(X.short(v.chain.hash, 8))}</code>. Paste the whole log to check that the receipts link up.</span>`]);
        else if (v.ok) rows.push(['Chain', '<span class="sy-dimv">single receipt: made before the chain existed, so it has no link to the receipts around it</span>']);
        if (d && typeof d === 'object' && !Array.isArray(d) && r.kind === 'shield') rows.push(...shieldRows(d));
        else if (d && typeof d === 'object' && !Array.isArray(d)) for (const k of Object.keys(d)) rows.push([LABEL[k] || k, k === 'shield' && r.kind === 'rules' ? shieldRules(d[k]) : val(k, d[k])]);
        else if (d != null) rows.push(['Data', val('data', d)]);
      }
      const ex = o.example ? `<p class="syv-ex-banner"><b>Example</b><span>Signed just now in this page by a throwaway key. Real receipts come from your agent.</span></p>` : '';
      out.innerHTML = `${ex}${head}
        ${rows.length ? `<dl class="syv-dl">${rows.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>` : ''}
        ${v.extra && v.extra.length ? `<p class="sy-warn">${I.alert}<span>Extra fields not covered by the signature (ignored): ${esc(v.extra.join(', '))}.</span></p>` : ''}
        <div data-txbox></div>
        ${v.text ? `<div class="syv-sec"><details><summary>Signed text (canonical JSON)</summary><pre>${esc(v.text)}</pre><div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--xs" type="button" data-copy="${esc(v.text)}" data-copy-msg="Signed text copied">${I.copy}<span>Copy text</span></button></div></details>
          <details><summary>Signature</summary><pre>${esc(String(r.sig || ''))}</pre></details></div>
          <div class="sy-row">${v.ok ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-share>${I.chain}<span>Copy link to this check</span></button>` : ''}<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-copy="${esc(JSON.stringify(r, null, 2))}" data-copy-msg="Receipt JSON copied">${I.copy}<span>Copy receipt</span></button></div>` : ''}`;
      paintFaces();
      lastCode = v.ok ? SK.packReceipt(r) : '';
      if (d && typeof d === 'object' && TX.test(String(d.tx || ''))) txCheck(my, r, d);
    }
    const bad = (t, why) => `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${esc(t)}</h2><p>${esc(why)}</p></div></div>`;

    async function txCheck(my, r, d) {
      const box = () => (my === seq ? $('[data-txbox]', out) : null);
      let b = box(); if (!b) return;
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks"><li class="wait"><i><span class="bx-spin"></span></i><span>Reading transaction ${esc(X.short(d.tx, 6))}…</span></li></ul></div>`;
      let tx, rc, blk = null;
      try {
        [tx, rc] = await Promise.all([SK.rpc('eth_getTransactionByHash', [d.tx]), SK.rpc('eth_getTransactionReceipt', [d.tx])]);
        if (rc && rc.blockNumber) blk = await SK.rpc('eth_getBlockByNumber', [rc.blockNumber, false]).catch(() => null);
      } catch (e) { b = box(); if (b) b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span>${X.errorBox({ message: 'Could not read the transaction: ' + SK.explain(e), code: e.code, retryAfter: e.retryAfter }, () => txCheck(++seq, r, d))}</div>`; return; }
      b = box(); if (!b) return;
      const li = (st, html) => `<li class="${st}"><i>${st === 'ok' ? I.check : st === 'bad' ? I.x : '…'}</i><span>${html}</span></li>`;
      const L = [];
      if (!tx) L.push(li('bad', `Not found on Robinhood Chain. It was never sent, it was dropped, or this node has not seen it yet. <a href="${X.txUrl(d.tx)}" target="_blank" rel="noopener">Open the explorer ${I.ext}</a>`));
      else {
        const when = blk && blk.timestamp ? ' · ' + X.utc(Number(SK.big(blk.timestamp))) : '';
        if (!rc) L.push(li('wait', 'Pending: sent, not in a block yet.'));
        else if (rc.status === '0x1') L.push(li('ok', `Succeeded in block <a class="mono" href="${X.EXP}/block/${Number(SK.big(rc.blockNumber))}" target="_blank" rel="noopener">${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}</a>${esc(when)}`));
        else L.push(li('bad', `Failed on-chain (reverted) in block ${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}${esc(when)}. Only gas was spent.`));
        const amt = d.amount != null ? SK.parseEth(String(d.amount)) : null, value = SK.big(tx.value);
        const eq = (a, b2) => SK.isAddr(a) && SK.isAddr(b2) && SK.sameAddr(a, b2);
        if (r.kind === 'send' || r.kind === 'withdraw') {
          L.push(li(eq(tx.from, r.agent) ? 'ok' : 'bad', eq(tx.from, r.agent) ? 'Sent by the agent itself.' : `Sent by ${esc(X.short(tx.from, 6))}, not by the agent this receipt names.`));
          if (SK.isAddr(d.to)) L.push(li(eq(tx.to, d.to) ? 'ok' : 'bad', eq(tx.to, d.to) ? 'Paid the recipient named in the receipt.' : `Paid ${esc(X.short(tx.to || '', 6))}, not the recipient in the receipt.`));
        } else if (r.kind === 'fund') {
          L.push(li(eq(tx.to, r.agent) ? 'ok' : 'bad', eq(tx.to, r.agent) ? 'Paid to the agent.' : `Paid to ${esc(X.short(tx.to || '', 6))}, not to the agent.`));
          if (SK.isAddr(d.from)) L.push(li(eq(tx.from, d.from) ? 'ok' : 'bad', eq(tx.from, d.from) ? 'Sent from the wallet named in the receipt.' : `Sent from ${esc(X.short(tx.from, 6))}, not the wallet in the receipt.`));
        }
        if (amt != null) L.push(li(value === amt ? 'ok' : 'bad', value === amt ? `Moved exactly ${esc(SK.fmtEth(value))} ETH, as the receipt says.` : `Moved ${esc(SK.fmtEth(value))} ETH; the receipt says ${esc(String(d.amount))} ETH.`));
      }
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks">${L.join('')}</ul></div>`;
      const vd = $('.syv-verdict.is-ok', out);
      if (vd && L.some((x) => x.startsWith('<li class="bad"'))) { // the signature is real, the claim about the chain is not
        vd.classList.replace('is-ok', 'is-warn');
        $('.sy-lbl', vd).innerHTML = `${I.alert} Signature valid · chain disagrees`;
        $('p', vd).textContent = 'The agent really signed this, but what it says does not match the transaction on Robinhood Chain. See the checks below.';
      }
    }

    /* ---------- plain message ---------- */
    function checkMsg() {
      const m = $('#syv-m', root).value, s = $('#syv-s', root).value.trim(), want = $('#syv-a', root).value.trim();
      ++seq;
      if (!s) { out.innerHTML = bad('No signature', 'Paste the signature (0x + 130 hex characters).'); return; }
      if (want && !SK.isAddr(want)) { out.innerHTML = bad('Expected signer is not an address', 'Use 0x followed by 40 hex characters, or leave it empty.'); return; }
      const tries = [['text', m]]; if (/^0x([0-9a-fA-F]{2})+$/.test(m.trim())) tries.push(['hex bytes', { raw: m.trim() }]);
      let got = [], err = null;
      for (const [how, msg] of tries) { try { got.push([how, SK.recoverMessage(msg, s)]); } catch (e) { err = e; } }
      if (!got.length) { out.innerHTML = bad('The signature does not recover', err ? err.message : 'Unknown error.'); return; }
      const hit = want ? got.find(([, a]) => SK.sameAddr(a, want)) : null;
      if (want && !hit) { out.innerHTML = bad('Not signed by that address', `The signature is valid math, but it recovers to ${got.map(([h, a]) => a + ' (as ' + h + ')').join(' or ')}, not ${SK.checksum(want)}. The message is different from what was signed, or another key signed it.`); return; }
      const [how, addr] = hit || got[0];
      out.innerHTML = `<div class="syv-verdict is-ok">${face(addr)}<div><span class="sy-lbl">${I.check} ${want ? 'Matches' : 'Recovered'}</span><h2>Signed by <span class="mono">${esc(X.short(addr, 6))}</span></h2><p>${want ? 'The signer is the address you expected.' : 'This is the address that signed the message. Add the expected signer above to compare.'}${tries.length > 1 ? ` The message was read as ${esc(how)}.` : ''}</p></div></div>
        <dl class="syv-dl"><div><dt>Signer</dt><dd>${addrLink(addr)}</dd></div><div><dt>Message</dt><dd><pre>${esc(m.length > 2000 ? m.slice(0, 2000) + '…' : m)}</pre></dd></div><div><dt>Bytes</dt><dd class="mono">${esc(String(how === 'text' ? new TextEncoder().encode(m).length : (m.trim().length - 2) / 2))}</dd></div></dl>`;
      paintFaces();
    }

    /* ---------- a whole log: Receipt Chain ---------- */
    const CL = () => window.CHAINLOG;
    const looksLog = (x) => { const t = String(x == null ? '' : x).trim(); if (/[#&?]log=/.test(t)) return true; if (!CL() || !t) return false; const p = CL().parse(t); return !p.error && p.list.length > 1; };
    function checkLog(input) {
      ++seq;
      let rep; try { rep = SK.verifyLog(input); } catch (e) { out.innerHTML = bad('This log does not check out', 'It could not be read: ' + String((e && e.message) || e).slice(0, 160)); return; }
      lastCode = '';
      const ok = rep.ok, state = (it) => (!it.sigOk ? 'bad' : it.link === 'broken' ? 'bad' : 'ok');
      const head = ok
        ? `<div class="syv-verdict is-ok"><span class="syv-mark">${I.check}</span><div><span class="sy-lbl">${I.check} ${rep.chained ? 'Chain intact' : 'Valid signatures'}</span><h2>${esc(rep.verdict)}</h2><p>${rep.chained ? 'Every receipt is signed by the agent and points to the hash of the one before it. Nothing was removed, swapped or changed inside this log.' : 'Every signature is valid. These receipts were made before the chain existed, so they cannot show that none are missing.'}</p></div></div>`
        : `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${esc(rep.brokenAt !== null && rep.brokenAt !== undefined ? 'Broken at #' + rep.brokenAt : 'This log does not check out')}</h2><p>${esc(rep.reason || rep.verdict)}</p></div></div>`;
      const rows = (rep.items || []).slice().sort((a, b) => (a.n === null ? 1e9 + a.i : a.n) - (b.n === null ? 1e9 + b.i : b.n)).slice(0, 400).map((it) => {
        const st = state(it);
        return `<li class="${st}"><i>${st === 'ok' ? I.check : I.x}</i><span><b>${it.n !== null ? '#' + it.n : '·'}</b> ${esc(KIND[it.kind] || it.kind || 'receipt')} <span class="sy-dimv">${esc(it.at ? X.utc(it.at) : '')}</span>${it.hash ? ` <code class="mono">${esc(X.short(it.hash, 5))}</code>` : ''}${st === 'bad' && it.reason ? `<br><span class="sy-dimv">${esc(String(it.reason).slice(0, 200))}</span>` : ''}</span></li>`;
      }).join('');
      const info = [];
      if (rep.agent) info.push(['Agent', addrLink(SK.checksum(rep.agent))]);
      info.push(['Receipts', `${rep.count}${rep.chained ? ` · ${rep.chained} chained` : ''}${rep.legacy ? ` · ${rep.legacy} without a link` : ''}`]);
      if (rep.head) info.push(['Head of the chain', `#${rep.head.n} · <code class="mono">${esc(rep.head.hash)}</code>`]);
      const packed = ok && rep.list && rep.list.length <= 60 ? CL().pack(rep.list) : '';
      out.innerHTML = `${head}<dl class="syv-dl">${info.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>
        <div class="syv-sec"><span class="sy-lbl">Receipt by receipt</span><ul class="syv-checks">${rows}</ul></div>
        ${packed ? `<div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-sharelog="${esc(packed)}">${I.chain}<span>Copy link to this log</span></button></div>` : ''}`;
      paintFaces();
    }
    function exampleLog(tamper) {
      const k = SK.newKey(), kinds = ['create', 'rules', 'xray', 'send'], L = [];
      SK.setHead(SK.address(k), null);
      kinds.forEach((kd, i) => L.push(SK.makeReceipt(k, kd, kd === 'send' ? { to: LTNS, amount: '0.01', summary: 'EXAMPLE' } : { summary: 'EXAMPLE ' + kd }, new Date(Date.now() - (kinds.length - i) * 60000))));
      if (tamper) L.splice(2, 1);
      return L;
    }

    /* ---------- a Dawn Seal ---------- */
    let sealKeyMemo = null;
    async function publishedKey() { if (sealKeyMemo) return sealKeyMemo; try { const r = await fetch('/api/seal/key', { headers: { accept: 'application/json' } }); const j = await r.json(); if (j && /^0x[0-9a-fA-F]{40}$/.test(j.address || '')) sealKeyMemo = j.address; } catch (e) { /* offline: no key to compare */ } return sealKeyMemo; }
    const DS = () => window.DAWNSEAL;
    async function checkSeal(input, o = {}) {
      const my = ++seq; lastCode = '';
      if (!DS()) { out.innerHTML = bad('The seal checker did not load', 'Reload the page.'); return; }
      const key = o.expected !== undefined ? o.expected : await publishedKey(); if (my !== seq) return;
      const c = DS().check(input, { recover: (m, sg) => SK.recoverMessage(m, sg), expected: key });
      const P = c.payload, valid = c.ok && c.matchesKey;
      const head = valid
        ? `<div class="syv-verdict is-ok">${face(c.signer)}<div><span class="sy-lbl">${I.check} Signed by the published seal key</span><h2>Valid seal</h2><p>The signature recovers to <span class="mono">${esc(X.short(c.signer, 6))}</span>, the seal address the engine publishes. Nothing in the snapshot was changed.</p></div></div>`
        : c.ok ? `<div class="syv-verdict is-warn">${face(c.signer)}<div><span class="sy-lbl">${I.alert} Signature valid · not the seal key</span><h2>${key ? 'Signed by another key' : 'Signer recovered, no key to compare'}</h2><p>${esc(key ? c.reason : 'The signature is valid for ' + c.signer + '. The published seal address could not be loaded, so compare it by hand with the address on /seal.')}</p></div></div>`
        : `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>This seal does not check out</h2><p>${esc(c.reason)}</p></div></div>`;
      const num = (v, f) => (v === null || v === undefined ? '<span class="sy-dimv">not read</span>' : f(v));
      const rows = P ? [
        ['Snapshot time', esc(X.utc(P.t))], ['Block', num(P.block, (v) => v.toLocaleString('en-US'))],
        ['Contract', P.ca ? addrLink(SK.checksum(P.ca)) : 'none yet'], ['Holders', num(P.holders, (v) => v.toLocaleString('en-US'))],
        ['Top 10 wallets', num(P.top10Pct, (v) => v + '% of the supply')], ['Curve progress', num(P.curvePct, (v) => v + '%')],
        ['Price', num(P.priceEth, (v) => v + ' ETH')],
        ...P.devWallets.map((w) => ['Dev wallet', `${addrLink(SK.checksum(w.address))} · ${num(w.balance, (v) => esc(v))}`]),
      ] : [];
      out.innerHTML = `${o.example ? '<p class="syv-ex-banner"><b>Example</b><span>Signed just now in this page by a throwaway key, so it is not the published seal key. Real seals come from the engine.</span></p>' : ''}${head}
        ${rows.length ? `<dl class="syv-dl">${rows.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>` : ''}
        ${typeof input === 'object' || /^\s*\{/.test(String(input)) ? `<div class="syv-sec"><details><summary>Signed text</summary><pre>${esc(String((typeof input === 'object' ? input : (() => { try { return JSON.parse(input); } catch (e) { return {}; } })()).message || ''))}</pre></details></div>` : ''}
        ${valid ? `<div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-shareseal="${esc(DS().pack(typeof input === 'object' ? input : JSON.parse(input)))}">${I.chain}<span>Copy link to this seal</span></button></div>` : ''}`;
      paintFaces();
    }

    /* ---------- wiring ---------- */
    const setMode = (m) => { mode = m; $$('[data-mode]', root).forEach((b) => b.classList.toggle('is-on', b.dataset.mode === m)); $$('[data-pane]', root).forEach((p) => { p.hidden = p.dataset.pane !== m; }); idle(); };
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.mode) setMode(b.dataset.mode);
      else if ('go' in b.dataset) { if (!ta.value.trim()) { out.innerHTML = bad('Nothing to check', 'Paste a receipt or a log first.'); return; } runR(); }
      else if ('exampleLog' in b.dataset) { const L = exampleLog(false); ta.value = JSON.stringify(L, null, 2); checkLog(L); out.insertAdjacentHTML('afterbegin', '<p class="syv-ex-banner"><b>Example</b><span>Four receipts signed just now in this page by a throwaway key. Delete one receipt from the box and check again.</span></p>'); }
      else if ('sharelog' in b.dataset) { const u = location.origin + '/verify#log=' + b.dataset.sharelog; const ok = await X.copy(u); X.toast(ok ? 'Link copied: anyone can re-check this log.' : 'Copy failed.'); }
      else if ('shareseal' in b.dataset) { const u = location.origin + '/verify#seal=' + b.dataset.shareseal; const ok = await X.copy(u); X.toast(ok ? 'Link copied: anyone can re-check this seal.' : 'Copy failed.'); }
      else if ('gos' in b.dataset) { const v = $('#syv-sl', root).value; if (!v.trim()) { out.innerHTML = bad('Nothing to check', 'Paste a seal first.'); return; } checkSeal(v); }
      else if ('latestSeal' in b.dataset) {
        const my = seq + 1; out.innerHTML = X.empty({ icon: I.shield, title: 'reading the latest seal…', text: '' });
        try { const r = await fetch('/api/seal/latest', { headers: { accept: 'application/json' } }); const j = await r.json(); if (j && j.seal) { $('#syv-sl', root).value = JSON.stringify(j.seal, null, 2); checkSeal(j.seal); } else out.innerHTML = X.empty({ icon: I.shield, title: 'no seal yet', text: j && j.note ? 'The engine says: ' + j.note + '.' : 'The engine has not made a seal yet.' }); }
        catch (e) { if (my > seq - 1) out.innerHTML = bad('Could not read the latest seal', 'The engine did not answer. Try again in a minute.'); }
      }
      else if ('exs' in b.dataset) {
        const k = SK.newKey(), P = { block: 1234567, ca: LTNS, chain: 4663, curvePct: 12.5, devWallets: [], holders: 42, priceEth: 0.000000002, t: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), top10Pct: 18.4 };
        const msg = DS().message(P), seal = { v: 1, signer: SK.address(k), message: msg, sig: SK.signMessage(k, msg), payload: P };
        $('#syv-sl', root).value = JSON.stringify(seal, null, 2); checkSeal(seal, { example: true });
      }
      else if ('clear' in b.dataset) { ta.value = ''; idle(); if (location.hash) history.replaceState(null, '', location.pathname); }
      else if ('example' in b.dataset) {
        const k = SK.newKey(), r = SK.makeReceipt(k, 'xray', { ca: LTNS, symbol: 'LTNS', summary: 'EXAMPLE: about 241M of 1B left the launch curve in the first 2 s; first pool transfer at +187 s.' });
        ta.value = JSON.stringify(r, null, 2); check(r, { example: true });
      }
      else if ('share' in b.dataset) { if (!lastCode) return; const u = location.origin + '/verify#r=' + lastCode; const ok = await X.copy(u); X.toast(ok ? 'Link copied: anyone can re-check this receipt.' : 'Copy failed.'); }
      else if ('gom' in b.dataset) checkMsg();
      else if ('exm' in b.dataset) {
        const k = SK.newKey(), msg = 'EXAMPLE · I am the agent ' + SK.address(k) + ' and I signed this at ' + new Date().toISOString();
        $('#syv-m', root).value = msg; $('#syv-s', root).value = SK.signMessage(k, msg); $('#syv-a', root).value = SK.address(k); checkMsg();
      }
    });
    const runR = () => { const v = ta.value; if (looksLog(v)) checkLog(v); else check(v); };
    let t = null;
    ta.addEventListener('input', () => { clearTimeout(t); if (!out.querySelector('.syv-verdict')) return; t = setTimeout(() => { if (ta.value.trim()) runR(); else idle(); }, 350); });
    const sl = $('#syv-sl', root);
    sl.addEventListener('input', () => { clearTimeout(t); if (!out.querySelector('.syv-verdict')) return; t = setTimeout(() => { if (sl.value.trim()) checkSeal(sl.value); else idle(); }, 350); });

    // a receipt in the hash: #r=<code> or #<code>
    const fromHash = () => {
      const h = location.hash.replace(/^#/, '');
      if (/(?:^|&)log=[A-Za-z0-9_-]+/.test(h)) { if (mode !== 'r') setMode('r'); const p = CL() && CL().parse('#' + h); ta.value = p && !p.error ? JSON.stringify(p.list, null, 2) : ''; if (p && !p.error) checkLog(p.list); else out.innerHTML = bad('Not a log', p ? p.error : 'The log checker did not load.'); return true; }
      if (/(?:^|&)seal=[A-Za-z0-9_-]+/.test(h)) { if (mode !== 's') setMode('s'); try { const sObj = DS().read('#' + h); sl.value = JSON.stringify(sObj, null, 2); checkSeal(sObj); } catch (e) { out.innerHTML = bad('Not a seal', e.message); } return true; }
      return fromHashR(h);
    };
    const fromHashR = (h) => {
      const code = (h.match(/(?:^|&)r=([A-Za-z0-9_-]+)/) || [])[1] || (/^[A-Za-z0-9_-]{40,}$/.test(h) ? h : '');
      if (!code) return false;
      if (mode !== 'r') setMode('r');
      let r = null; try { r = SK.readReceipt(code); } catch (e) {}
      ta.value = r ? JSON.stringify(r, null, 2) : code; check(r || code); return true;
    };
    addEventListener('hashchange', fromHash);
    if (!fromHash()) idle();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
