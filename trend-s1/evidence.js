/*
 * S1 轉接層 6：只增不改的紀錄、快照、重算（30w V4 第 10–14 點）。不連網；只在記憶體，不寫任何正式位置。
 * 雜湊鏈只能幫忙發現損壞或漏筆，不能證明沒有人整串重寫。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, S1A = node ? require('./adapter.js') : root.S1A, N = node ? require('./alerts.js') : root.S1N;
  const SECRET = /^(authorization|cookie|set-cookie|x-api-key|api[-_]?key|token|secret|password|bot_token|headers)$/i;
  // 鍵的順序不影響結果
  const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x));
  const dirty = v => !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => SECRET.test(k) || dirty(x) || (typeof x === 'string' && /[?&](api_?key|token|key|secret)=/i.test(x)));
  // 錯誤訊息留下來以前，先遮掉網址參數、授權標頭和像金鑰的長字串
  const scrub = s => String(s).replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1?〔已遮〕').replace(/((?:authorization|x-api-key|api[-_]?key|token|secret|cookie)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|(?:bearer\s+)?[^\s,;}]+)/gi, '$1〔已遮〕').replace(/\b[A-Za-z0-9_\-]{32,}\b/g, '〔已遮〕');
  const digest = c => stable(c.stopped ? c : { ...c, raw: ['d', 'h', 'm'].map(k => c.raw[k] && { code: c.raw[k].sn.code, pending: c.raw[k].sn.pending, n: c.raw[k].seq.length, held: c.raw[k].held.map(h => [h.k, h.kind, h.at]), done: c.raw[k].done.map(h => [h.k, h.doneAt, h.fate.rule]) }) });

  // adapter 沒給就用正式入口
  function store(sha, adapter) {
    const A = adapter || S1A;
    const recs = [], chain = [], ids = new Set(), snaps = [];
    const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
    return {
      get recs() { return recs.slice(); }, get chain() { return chain.slice(); }, snaps,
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
        const card = A.diagnose(recs, sel, now, opt), s = freeze({ sel, now, code, opt, n: recs.length, head: chain[chain.length - 1], out: digest(card) });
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
    const A = adapter || S1A, st = store(sha, A), hist = from ? from.hist.slice() : []; let cur = hist[hist.length - 1] || null;
    if (from) from.recs.forEach(r => st.append(r));
    const no = why => ({ ok: false, why, keep: cur });
    return {
      get cur() { return cur; }, get hist() { return hist.slice(); }, get recs() { return st.recs; },
      append: r => st.append(r),
      note(key, who, perms, now) { if (!cur) return no('none'); const o = N.note(cur.reg, key, who, perms, now); if (!o.ok) return no(o.why); cur = { ...cur, v: cur.v + 1, reg: o.reg }; hist.push(cur); return { ok: true, cur }; },
      publish({ sel, now, code, opt, base, alive }) {
        if (base !== (cur ? cur.v : 0)) return no('race');
        try {
          const { s, card } = st.snapshot(sel, now, code, opt); if (card.stopped) return no('stopped');
          const u = N.update(cur && cur.reg, card, A.assemble(st.recs, sel, opt).inp, now); if (u.vanished.length) return no('vanished');
          const r = st.replay(s, code); if (!r.ok) return no(r.why);
          if (alive && !alive()) return no('cancelled');                                    // 逾時或來源剛被停用：晚到的結果不發布
          cur = { v: (cur ? cur.v : 0) + 1, snap: s, reg: u.reg }; hist.push(cur); return { ok: true, card, cur };
        } catch (e) { return no('error'); }
      },
      dump() { const body = { recs: st.recs, hist }; return JSON.stringify({ body, chain: st.chain, sum: sha(stable(body)) }); },
    };
  }
  // 重新載入：指紋、雜湊鏈、最後一份快照重算都要對。對不上就不給現況，但讀得到的舊警戒照樣交出來看
  function reopen(sha, adapter, text, code) {
    let d = null; try { d = JSON.parse(text); } catch (e) { return { ok: false, why: 'broken', history: null }; }
    const hist = d && d.body && Array.isArray(d.body.hist) ? d.body.hist : null, last = hist && hist[hist.length - 1], fail = why => ({ ok: false, why, history: last ? N.view(last.reg) : null });
    if (!hist || !Array.isArray(d.body.recs) || sha(stable(d.body)) !== d.sum) return fail('broken');
    let l; try { l = ledger(sha, adapter, d.body); } catch (e) { return fail('broken'); }
    if (last) { const st = store(sha, adapter); try { d.body.recs.forEach(r => st.append(r)); } catch (e) { return fail('broken'); } if (stable(st.chain) !== stable(d.chain)) return fail('chain'); const r = st.replay(last.snap, code); if (!r.ok) return fail(r.why); }
    return { ok: true, ledger: l };
  }
  const api = { ledger, reopen, store, digest, stable, scrub, dirty };
  if (node) module.exports = api; else root.S1V = api;
})(typeof window !== 'undefined' ? window : globalThis);
