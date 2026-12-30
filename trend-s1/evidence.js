/*
 * S1 轉接層 6：只增不改的紀錄、快照、重算（30w V4 第 10–14 點）。不連網；只在記憶體，不寫任何正式位置。
 * 雜湊鏈只能幫忙發現損壞或漏筆，不能證明沒有人整串重寫。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, S1A = node ? require('./adapter.js') : root.S1A, N = node ? require('./alerts.js') : root.S1N, { stable } = node ? require('./contract.js') : root.S1C;
  const freeze = v => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
  const SECRET = /^(authorization|cookie|set-cookie|x-api-key|api[-_]?key|token|secret|password|bot_token|headers)$/i;
  const dirty = v => !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => SECRET.test(k) || dirty(x) || (typeof x === 'string' && /[?&](api_?key|token|key|secret)=/i.test(x)));
  // 錯誤訊息留下來以前，先遮掉網址參數、授權標頭和像金鑰的長字串
  const scrub = s => String(s).replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1?〔已遮〕').replace(/((?:authorization|x-api-key|api[-_]?key|token|secret|cookie)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|(?:bearer\s+)?[^\s,;}]+)/gi, '$1〔已遮〕').replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '〔已遮〕');
  const digest = c => stable(c.stopped ? c : { ...c, raw: ['d', 'h', 'm'].map(k => c.raw[k] && { code: c.raw[k].sn.code, pending: c.raw[k].sn.pending, n: c.raw[k].seq.length, held: c.raw[k].held.map(h => [h.k, h.kind, h.at]), done: c.raw[k].done.map(h => [h.k, h.doneAt, h.fate.rule]) }) });

  // adapter 沒給就用正式入口
  // 卡片和警戒輸入來自同一次組裝。只給得出兩個分開入口的，就分開算，結果相同
  const look = A => A.examine || ((r, sel, now, opt) => { const card = A.diagnose(r, sel, now, opt); return { card, inp: card.stopped ? null : A.assemble(r, sel, { ...opt, now }).inp }; });
  function store(sha, adapter) {
    const A = adapter || S1A;
    const recs = [], chain = [], ids = new Set(), snaps = [];
    return {
      get recs() { return recs.slice(); }, get chain() { return chain.slice(); }, get snaps() { return snaps.slice(); },
      append(r) {
        if (!r || !r.id || ids.has(r.id)) throw new Error('紀錄編號重複或空白');
        if (!Number.isFinite(r.known)) throw new Error('沒有得知時間');
        if (recs.length && r.known < recs[recs.length - 1].known) throw new Error('得知時間不能倒填');
        if (dirty(r)) throw new Error('紀錄裡有金鑰或私人參數');
        if (r.gone !== undefined) throw new Error('撤回要另存一筆，不能寫在原紀錄上');      // 寫在原紀錄上，拿掉就看不出來
        const copy = freeze(JSON.parse(JSON.stringify(r)));
        recs.push(copy); ids.add(r.id); chain.push(sha((chain[chain.length - 1] || '') + stable(copy)));
        return recs.length;
      },
      verify() { let h = ''; return recs.every((r, i) => (h = sha(h + stable(r))) === chain[i]); },
      snapshot(sel, now, code, opt) {
        if (recs.length && now < recs[recs.length - 1].known) throw new Error('快照時間早於最後一筆紀錄');
        const { card, inp } = look(A)(recs, sel, now, opt), s = freeze({ sel: { ...sel }, now, code, opt: opt && JSON.parse(JSON.stringify(opt)), n: recs.length, head: chain[chain.length - 1], out: digest(card) });
        snaps.push(s); return { s, card, inp };
      },
      // 重算兩次：只用當時的紀錄；用現在全部的紀錄、站在當時。兩個都要跟快照逐欄相同
      replay(s, code) {
        if (code !== s.code) return { ok: false, why: 'version' };
        const a = digest(A.diagnose(recs.slice(0, s.n), s.sel, s.now, s.opt)), b = digest(A.diagnose(recs, s.sel, s.now, s.opt));
        return a !== s.out ? { ok: false, why: 'replay' } : b !== s.out ? { ok: false, why: 'travel' } : { ok: true };
      },
    };
  }
  /*
   * 整批發布：證據、快照、警戒紀錄全部算好、重算相同，才一次換上去。任何一步失敗，畫面維持上一份並標待核，不會先清空再寫。
   * base 是「我以為現在是第幾版」，跟實際不同就是有人先發布了，這次作廢。
   * locked：從存檔讀回來、但沒有錨可以核對的。只能拿來查，不能當現況（cur 是 null），也不能再發布，免得蓋掉真正的警戒
   */
  const ledger = (sha, adapter) => open(sha, adapter, null, null);
  function open(sha, adapter, from, locked) {
    const A = adapter || S1A, st = store(sha, A), hist = from ? from.hist.map(freeze) : []; let cur = hist[hist.length - 1] || null;
    if (from) from.recs.forEach(r => st.append(r));
    const no = why => ({ ok: false, why, keep: cur }), clock = () => (cur ? Math.max(cur.snap.now, ...cur.reg.notes.map(x => x.at)) : -Infinity);      // 帳本最後一個動作的時間，之後的動作不能比它早
    return {
      locked, get cur() { return locked ? null : cur; }, get hist() { return hist.slice(); }, get recs() { return st.recs; }, get chain() { return st.chain; },
      append: r => st.append(r),
      note(key, who, perms, now) { if (locked) return { ok: false, why: locked, keep: null }; if (!cur) return no('none'); if (!(now >= clock())) return no('time'); const o = N.note(cur.reg, key, who, perms, now); if (!o.ok) return no(o.why); cur = freeze({ ...cur, v: cur.v + 1, op: 'note', reg: o.reg }); hist.push(cur); return { ok: true, cur }; },
      publish({ sel, now, code, opt, base, alive }) {
        if (locked) return { ok: false, why: locked, keep: null };
        if (base !== (cur ? cur.v : 0)) return no('race'); if (!(now >= clock())) return no('time');
        try {
          const { s, card, inp } = st.snapshot(sel, now, code, opt); if (card.stopped) return no('stopped');
          const u = N.update(cur && cur.reg, card, inp, now); if (u.vanished.length) return no('vanished');
          const r = st.replay(s, code); if (!r.ok) return no(r.why);
          if (alive && !alive()) return no('cancelled');                                    // 逾時或來源剛被停用：晚到的結果不發布
          cur = freeze({ v: (cur ? cur.v : 0) + 1, op: 'publish', snap: s, reg: u.reg }); hist.push(cur); return { ok: true, card, cur };
        } catch (e) { return no('error'); }
      },
      // 錨：另外存在別處的最後版號和指紋。整份存檔被換成比較舊的一份，只有靠它才看得出來
      get anchor() { return { v: cur ? cur.v : 0, n: st.recs.length, head: st.chain[st.chain.length - 1] || null, reg: sha(stable(cur && cur.reg)) }; },
      dump() { const body = { recs: st.recs, hist }; return JSON.stringify({ body, chain: st.chain, sum: sha(stable(body)) }); },
    };
  }
  /*
   * 從頭重播：每一版都用當時那幾筆紀錄重算卡片，再一步步重建警戒紀錄，跟存檔逐欄比。
   * 只算一次總指紋不夠：指紋沒有密鑰，改的人可以自己重算。回傳重播到哪一版、為什麼停
   */
  function rebuild(sha, adapter, body, code) {
    const A = adapter || S1A, st = store(sha, A), recs = [], hist = body.hist; let reg = null, n = 0, last = null;
    const stop = why => ({ ok: false, why, reg, last });
    for (const h of hist) {
      if (!h || !h.snap || h.v !== (last ? last.v : 0) + 1) return stop('history');
      if (h.op === 'note') {
        const x = h.reg.notes[h.reg.notes.length - 1], old = reg && reg.notes.length, o = last && x ? (h.reg.notes.length === old + 1 ? N.note(reg, x.key, x.who, ['notes:write'], x.at) : { ok: h.reg.notes.length === old, reg }) : { ok: false };
        if (!o.ok || stable(h.snap) !== stable(last.snap) || stable(o.reg) !== stable(h.reg)) return stop('history');
      } else {
        const s = h.snap; if (h.op !== 'publish' || s.n < n || s.n > body.recs.length || (last && s.now < last.snap.now)) return stop('history');
        if (s.code !== code) return stop('version');
        while (n < s.n) { st.append(body.recs[n]); recs.push(st.recs[n]); n++; }
        const { card, inp } = look(A)(recs, s.sel, s.now, s.opt); if (s.head !== st.chain[n - 1] || digest(card) !== s.out || card.stopped) return stop('replay');
        const u = N.update(reg, card, inp, s.now); if (u.vanished.length || stable(u.reg) !== stable(h.reg)) return stop('alerts');
        reg = u.reg;
      }
      reg = h.reg; last = h;
    }
    return { ok: true, reg, last };
  }
  // 還原不出來的時候，不能寫「沒有警戒」。看得到的舊警戒照列；一輪都看不到，就明說不知道
  const LOST = '警戒未知：歷史不可重建，不代表沒有警戒';
  const unsure = rounds => { const v = N.view({ rounds, notes: [] }); return { ...v, unknown: true, unverified: true, line: v.rows.length ? `${v.line}（從存檔讀回，還沒核實，可能不完整）` : LOST }; };
  const live = r => Object.fromEntries(Object.entries((r && r.rounds) || {}).filter(([, x]) => x.state !== '結束'));
  /*
   * 重新載入。指紋、雜湊鏈、每一版重播都要對，再跟另外存放的錨對。status 分五種，不能混在一起：
   *   new         全新：沒有紀錄、沒有歷史，也沒有錨。可以開始用
   *   verified    重播相同，而且跟錨一致：現況可用，可以接著發布
   *   unanchored  重播相同，但沒有錨可以對：可能是整份換成舊的。只供查核，現況是 null，不能發布
   *   truncated   有紀錄卻沒有警戒歷史、存檔是空的卻有錨、或跟錨對不上：被截斷、換過，或寫到一半
   *   broken      讀不出來、指紋不對、重播不同（含程式版本不同）
   * 後三種都附上 history：核對得過的那一段、存檔自己寫的、錨旁邊另外留的最後可信警戒，三邊取聯集
   */
  function reopen(sha, adapter, text, code, anchor, trusted) {
    let d = null; try { d = JSON.parse(text); } catch (e) { d = null; }
    const body = d && d.body, hist = body && Array.isArray(body.hist) ? body.hist : null, last = hist && hist[hist.length - 1], recs = body && Array.isArray(body.recs) ? body.recs : null;
    let b = null; const redo = () => { if (!b) try { b = rebuild(sha, adapter, body, code); } catch (e) { b = { ok: false, why: 'broken', reg: null }; } return b; };
    const old = () => { let r = {}; [() => last && last.reg, () => (hist && recs ? redo().reg : null), () => trusted].forEach(f => { try { const x = live(f()); N.view({ rounds: x, notes: [] }); r = { ...r, ...x }; } catch (e) { /* 這一份讀不懂，看下一份 */ } }); return unsure(r); };
    const fail = (status, why) => ({ ok: false, status, why, history: old() });
    if (!hist || !recs || !Array.isArray(d.chain) || sha(stable(body)) !== d.sum) return fail('broken', 'broken');
    if (!hist.length) {
      if (recs.length || d.chain.length || (anchor && (anchor.v || anchor.n))) return fail('truncated', 'no-history');
      const l = open(sha, adapter, null, null); return { ok: true, status: 'new', ledger: l, anchored: false };
    }
    if (!redo().ok) return fail('broken', b.why);
    let l; try { l = open(sha, adapter, body, anchor ? null : 'unanchored'); } catch (e) { return fail('broken', 'broken'); }
    if (stable(l.chain) !== stable(d.chain)) return fail('broken', 'chain');
    if (anchor && stable(anchor) !== stable(l.anchor)) return fail('truncated', 'anchor');
    return anchor ? { ok: true, status: 'verified', ledger: l, anchored: true } : { ok: true, status: 'unanchored', ledger: l, anchored: false, history: old() };
  }
  /*
   * 存檔模型（只在記憶體試做，沒有寫任何正式位置）。files 放大份存檔 {put, get, keys, del}；marks 是另一個地方，只放一小筆：用哪一份、錨、最後可信的警戒。
   * 每次都寫一份全新的檔名、讀回來核對，最後才一次換掉 marks。不會動到現用的那一份；中途斷掉，marks 還指著舊的，舊的現況完整可用。
   * 換 marks 是「比對後才換」（marks.swap(我讀到的那一筆, 新的)，要由儲存端保證一次完成）：讀回來以後別人已經存過，這次就作廢，要重新載入。
   * 所以較舊的、空白的、同一版各自往下算的工作階段，都蓋不掉已經存好的警戒。沒有舊存檔、也沒有 marks，才算第一次。
   * marks 也跟著被換成舊的，這裡看不出來：要靠它放在存檔的人改不到的地方
   */
  function vault(sha, adapter, files, marks) {
    const from = new WeakMap(), own = new Set(), eq = (a, b) => stable(a || null) === stable(b || null), tag = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;      // from：每個工作階段讀到的那一筆 marks；own：這個工作階段寫壞、沒換上去的檔
    const drop = k => { try { files.del(k); } catch (e) { /* 清不掉只是多佔空間 */ } };
    return {
      save(l) {
        if (l.locked) return { ok: false, why: l.locked };
        const base = from.get(l) || null, text = l.dump(); let slot = null, done = false;
        try {
          const m = marks.get() || null; if (!eq(m, base)) return { ok: false, why: 'stale' };
          if (!m && files.keys().some(k => !own.has(k))) return { ok: false, why: 'no-anchor' };      // 有存檔、錨卻不見：不能當成第一次
          if (m && files.get(m.slot) === text) return { ok: true, slot: m.slot };                       // 內容沒變，不用再寫
          slot = `${l.anchor.v}-${tag()}`; own.add(slot); files.put(slot, text); if (files.get(slot) !== text) return { ok: false, why: 'write' };
          const next = { slot, anchor: l.anchor, alerts: JSON.parse(JSON.stringify({ rounds: live(l.cur && l.cur.reg), notes: [] })) };
          if (marks.swap(m, next) !== true) { drop(slot); return { ok: false, why: 'stale' }; }
          done = true; own.delete(slot); from.set(l, next);
        } catch (e) { if (!done) return { ok: false, why: 'write' }; }
        try { files.keys().filter(k => parseInt(k, 10) < l.anchor.v && !(base && k === base.slot)).forEach(drop); } catch (e) { /* 同上 */ }      // 只留現用和上一份。版號不比自己舊的不碰：可能是別人正要換上去的
        return { ok: true, slot };
      },
      load(code) {
        const m = marks.get() || null, any = files.keys().map(k => files.get(k)).filter(x => x != null), mine = o => { if (o.ledger) from.set(o.ledger, m); return o; };
        if (!m && any.length) { const r = reopen(sha, adapter, any[any.length - 1], code); return { ok: false, status: r.status === 'new' ? 'truncated' : r.status, why: 'no-anchor', history: r.history || unsure({}) }; }      // 有存檔、錨卻不見：不能當成全新
        if (!m) return mine({ ok: true, status: 'new', ledger: ledger(sha, adapter), anchored: false });
        return mine(reopen(sha, adapter, files.get(m.slot) == null ? '' : files.get(m.slot), code, m.anchor, m.alerts));
      },
    };
  }
  const api = { ledger, reopen, vault, LOST, store, digest, stable, scrub, dirty };
  if (node) module.exports = api; else root.S1V = api;
})(typeof window !== 'undefined' ? window : globalThis);
