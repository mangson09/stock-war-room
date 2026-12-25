/*
 * S1 轉接層 3：公司事件的版本鏈（30w 第七節 V4）。純函式，不連網。
 * 每筆：{type:'event', event 事件編號, v, known, published?, supersedes, symbol, what 類型, status:'notice'|'official'|'fix'|'withdraw',
 *        day 生效日（減資是恢復買賣日）, prev, ref 官方原文, cancelled?, composite? [一併計入的事件編號], raw:true}
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const Q = node ? require('./contract.js') : root.S1C, S = node ? require('./sessions.js') : root.S1S;
  const OK = new Set(['dividend', 'right', 'both', 'reduction', 'split']);          // 現金增資等其他類型要人工核對
  const TYPES = ['dividend', 'reduction', 'split'];                                   // 「沒有事件」要這三種表都核對過

  function events(recs, symbol) {
    const mine = recs.filter(r => r.type === 'event' && r.symbol === symbol), notice = mine.filter(r => r.status === 'notice'), formal = mine.filter(r => r.status !== 'notice'), ids = S.group(formal, r => r.event);
    // 站在 t；cap：公告更正和撤回只看到 cap 為止（給舊警戒重算用）
    const make = (t, cap) => {
      const byDay = new Map(), put = (d, x) => { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); };
      ids.forEach((l, id) => {
        const use = l.filter(x => x.status === 'official' || x.known <= cap), c = Q.chainAt(use, t);
        if (c.none) return;
        const known = use.filter(x => x.known <= t);
        if (c.why) { new Set(known.map(x => x.day)).forEach(d => put(d, { id, unknown: true, known: Math.max(...known.map(x => x.known)) })); return; }
        const x = c.at;
        if (x.status === 'withdraw') { if (x.cancelled !== true) new Set(known.map(y => y.day)).forEach(d => put(d, { id, unknown: true, known: c.since })); return; }   // 墓碑：不退回上一版
        const p = Q.price(x.prev), r = Q.price(x.ref), bad = !Q.realDay(x.day) || !p.v || !r.v || !OK.has(x.what) || x.raw !== true;
        // 改了生效日：舊的那一天也要核對過才能當成沒有事件，這裡以新版為準
        put(x.day, bad ? { id, unknown: true, known: c.since } : { id, prev: p.v, ref: r.v, known: c.since, composite: x.composite || null });
      });
      const out = {};
      byDay.forEach((l, d) => {
        const known = Math.max(...l.map(x => x.known)), whole = l.filter(x => x.composite), one = l.length === 1 ? l[0] : whole.length === 1 && l.every(x => x === whole[0] || whole[0].composite.includes(x.id)) ? whole[0] : null;
        // 同一天多個事件，沒有官方合成的參考價就不自己連乘
        out[d] = !one || one.unknown || l.some(x => x.unknown) ? { unknown: true, known } : { prev: one.prev, ref: one.ref, known };
      });
      return out;
    };
    const times = formal.map(x => x.known), f = S.byTime(times, t => make(t, Infinity)), caps = new Map();
    f.capped = cap => { if (!caps.has(cap)) caps.set(cap, S.byTime(times, t => make(t, cap))); return caps.get(cap); };
    f.turns = formal.flatMap(x => [...new Set(formal.filter(y => y.event === x.event).map(y => y.day).filter(Q.realDay))].map(day => ({ day, at: x.known, ...(x.status !== 'official' ? { fix: true } : {}) })));
    f.notices = t => notice.filter(x => x.known <= t && !formal.some(y => y.event === x.event && y.known <= t)).map(x => ({ day: x.day, event: x.event }));
    f.times = times;
    return f;
  }

  /*
   * 核對進度 → 核心用的 [{to, at}]。每一天都要所有表格、完整分頁都查過，才算核對到；中間有一天沒查到，就停在那一天以前。
   * checks：{type:'check', what, market, kind 表格, from, to, known, pages 應有頁數, got 實得頁數, ok}
   */
  function coverage(recs, what, market, kinds, days, since) {
    const good = recs.filter(r => r.type === 'check' && r.what === what && r.market === market && r.ok === true && Number.isSafeInteger(r.pages) && r.pages > 0 && r.got === r.pages && Q.realDay(r.from) && Q.realDay(r.to));
    const by = kinds.map(k => good.filter(r => r.kind === k)), out = []; let at = -Infinity;
    for (const d of days) {
      const each = by.map(l => Math.min(...l.filter(r => d >= r.from && d <= r.to).map(r => r.known)));
      if (since) each.push(since(d));
      const t = Math.max(...each); if (!Number.isFinite(t)) break;
      at = Math.max(at, t);
      if (out.length && out[out.length - 1].at === at) out[out.length - 1].to = d; else out.push({ to: d, at });
    }
    return out;
  }
  const api = { events, coverage, TYPES };
  if (node) module.exports = api; else root.S1E = api;
})(typeof window !== 'undefined' ? window : globalThis);
