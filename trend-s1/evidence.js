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
        const copy = freeze(JSON.parse(JSON.stringify(r)));
        recs.push(copy); ids.add(r.id); chain.push(sha((chain[chain.length - 1] || '') + stable(copy)));
        return recs.length;
      },
      verify() { let h = ''; return recs.every((r, i) => (h = sha(h + stable(r))) === chain[i]); },
      snapshot(sel, now, code, opt) {
        if (recs.length && now < recs[recs.length - 1].known) throw new Error('快照時間早於最後一筆紀錄');
        const card = A.diagnose(recs, sel, now, opt), s = freeze({ sel: { ...sel }, now, code, opt: opt && JSON.parse(JSON.stringify(opt)), n: recs.length, head: chain[chain.length - 1], out: digest(card) });
        snaps.push(s); return { s, card };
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
   * base 是「我以為現在是第幾版」，跟實際不同就是有人先發布了，這次作廢
   */
  function ledger(sha, adapter, from) {
    const A = adapter || S1A, st = store(sha, A), hist = from ? from.hist.map(freeze) : []; let cur = hist[hist.length - 1] || null;
    if (from) from.recs.forEach(r => st.append(r));
    const no = why => ({ ok: false, why, keep: cur });
    return {
      get cur() { return cur; }, get hist() { return hist.slice(); }, get recs() { return st.recs; }, get chain() { return st.chain; },
      append: r => st.append(r),
      note(key, who, perms, now) { if (!cur) return no('none'); const o = N.note(cur.reg, key, who, perms, now); if (!o.ok) return no(o.why); cur = freeze({ ...cur, v: cur.v + 1, op: 'note', reg: o.reg }); hist.push(cur); return { ok: true, cur }; },
      publish({ sel, now, code, opt, base, alive }) {
        if (base !== (cur ? cur.v : 0)) return no('race');
        try {
          const { s, card } = st.snapshot(sel, now, code, opt); if (card.stopped) return no('stopped');
          const u = N.update(cur && cur.reg, card, A.assemble(st.recs, sel, { ...opt, now }).inp, now); if (u.vanished.length) return no('vanished');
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
        const card = A.diagnose(recs, s.sel, s.now, s.opt); if (s.head !== st.chain[n - 1] || digest(card) !== s.out || card.stopped) return stop('replay');
        const u = N.update(reg, card, A.assemble(recs, s.sel, { ...s.opt, now: s.now }).inp, s.now); if (u.vanished.length || stable(u.reg) !== stable(h.reg)) return stop('alerts');
        reg = u.reg;
      }
      reg = h.reg; last = h;
    }
    return { ok: true, reg, last };
  }
  /*
   * 重新載入：指紋、雜湊鏈、每一版重播都要對，給了錨也要對。對不上就不給現況。
   * 舊警戒照樣交出來看：核對得過的那一段，加上存檔自己寫的，兩邊取聯集，並標明還沒核實
   */
  function reopen(sha, adapter, text, code, anchor) {
    let d = null; try { d = JSON.parse(text); } catch (e) { return { ok: false, why: 'broken', history: null }; }
    const body = d && d.body, hist = body && Array.isArray(body.hist) ? body.hist : null, last = hist && hist[hist.length - 1];
    let b = null; const redo = () => { if (!b) try { b = rebuild(sha, adapter, body, code); } catch (e) { b = { ok: false, why: 'broken', reg: null }; } return b; };
    const fail = why => { let h = null; try { const good = hist && Array.isArray(body.recs) ? redo().reg : null, said = last && last.reg, live = r => Object.fromEntries(Object.entries((r && r.rounds) || {}).filter(([, x]) => x.state !== '結束')); if (good || said) h = { ...N.view({ rounds: { ...live(said), ...live(good) }, notes: [] }), unverified: true }; } catch (e) { h = null; } return { ok: false, why, history: h }; };
    if (!hist || !Array.isArray(body.recs) || sha(stable(body)) !== d.sum) return fail('broken');
    if (!redo().ok) return fail(b.why);
    let l; try { l = ledger(sha, adapter, body); } catch (e) { return fail('broken'); }
    if (stable(l.chain) !== stable(d.chain)) return fail('chain');
    if (anchor && stable(anchor) !== stable(l.anchor)) return fail('anchor');
    return { ok: true, ledger: l, anchored: !!anchor };
  }
  const api = { ledger, reopen, store, digest, stable, scrub, dirty };
  if (node) module.exports = api; else root.S1V = api;
})(typeof window !== 'undefined' ? window : globalThis);
