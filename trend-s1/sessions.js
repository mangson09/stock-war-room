/*
 * S1 轉接層 2：場次、日曆、升降單位（30w 第五節）。純函式，不連網。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const Q = node ? require('./contract.js') : root.S1C, K = node ? require('./bars.js') : root.TBARS;
  const MIN = 60000, CLOSE = 810;
  const group = (list, key) => list.reduce((m, x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map());
  // 同一個時間答案會一直被問，記住「到上一個版本時間為止」的結果
  function byTime(times, make) {
    const ts = [...new Set(times.filter(Number.isFinite))].sort((a, b) => a - b), memo = new Map();
    return t => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] <= t) lo = m + 1; else hi = m; } if (!memo.has(lo)) memo.set(lo, make(lo ? ts[lo - 1] : -Infinity)); return memo.get(lo); };
  }

  /*
   * 場次：{type:'session', id, v, known, supersedes, market, symbol?, day | from,to, state, close, complete?}
   * 個股有自己的紀錄就用自己的；整個市場的「正常收盤」要連同延後收盤名單一起核對過（complete），才能套用到個股
   */
  function sessions(recs, market, symbol) {
    const mine = recs.filter(r => r.type === 'session' && r.market === market), own = group(mine.filter(r => r.symbol === symbol), r => r.day), all = mine.filter(r => r.symbol == null);
    const lists = [...group(all, r => r.chain || r.id).values()], one = group(lists.filter(l => l.every(x => x.from === x.to && x.from === l[0].from)), l => l[0].from), many = lists.filter(l => !l.every(x => x.from === x.to && x.from === l[0].from)), memo = new Map();
    const stamps = mine.map(r => r.known).sort((a, b) => a - b), known = t => { let lo = 0, hi = stamps.length; while (lo < hi) { const m = (lo + hi) >> 1; if (stamps[m] <= t) lo = m + 1; else hi = m; } return lo; };
    return (day, t) => {
      const key = day + '|' + known(t); if (memo.has(key)) return memo.get(key);
      const pick = (list, whole) => {
        const c = Q.chainAt(list, t); if (c.none) return null; if (c.why) return !whole || list.some(y => y.known <= t && day >= y.from && day <= y.to) ? { state: 'unknown' } : null;
        if (whole && !(c.at.complete === true && day >= c.at.from && day <= c.at.to)) return null;
        const x = c.at, d0 = K.dayMs(day), end = x.state === 'closed' ? (/^\d{2}:\d{2}(:\d{2})?$/.test(x.close || '') ? Date.parse(`${day}T${x.close}+08:00`) : NaN) : null;
        if (x.state === 'closed' && !(end >= d0 + CLOSE * MIN && end <= d0 + (CLOSE + 30) * MIN && (x.known >= end) && (!whole || end === d0 + CLOSE * MIN))) return { state: 'unknown' };   // 整個市場只能說「正常 13:30 收」，延後收盤要有個股自己的紀錄
        return { state: x.state, close: end, known: c.since, id: x.v };
      };
      let r = own.has(day) ? pick(own.get(day)) : null;
      // 剛好一條適用才用。兩條都說得通就不挑，也不看排列順序
      if (!r) { const fit = (one.get(day) || []).concat(many).map(l => pick(l, true)).filter(Boolean); r = fit.length === 1 ? fit[0] : null; }
      r = r || { state: 'unknown' }; memo.set(key, r); return r;
    };
  }

  // 日曆：{type:'calendar', v, known, published?, supersedes, market, day, state:'open'|'closed', confirmed}
  function calendar(recs, market) {
    const mine = recs.filter(r => r.type === 'calendar' && r.market === market), days = group(mine, r => r.day);
    const at = byTime(mine.map(r => r.known), t => {
      const open = [], closed = [], plan = [], off = [];
      [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1)).forEach(([d, l]) => { const c = Q.chainAt(l, t); if (!c.at) return; (c.at.state === 'open' ? plan : off).push(d); if (c.at.confirmed) (c.at.state === 'open' ? open : closed).push(d); });
      return { days: open, closed, plan, off };
    });
    // 第一次有「已確認」的時間：核對範圍不能比它早
    const since = d => Math.min(...(days.get(d) || []).filter(r => r.confirmed).map(r => r.known));
    // 開市改成休市（或改回來）的時間
    const flips = [...days].map(([day, l]) => {
      const seq = [...new Set(l.map(r => r.known))].sort((a, b) => a - b).map(t => [t, Q.chainAt(l, t)]).filter(([, c]) => c.at && c.at.confirmed).map(([t, c]) => [t, c.at.state]);
      const out = []; let from = null;
      seq.forEach(([t, s], i) => { if (s === 'closed' && from == null && i) from = t; if (s === 'open' && from != null) { out.push({ day, at: from, until: t }); from = null; } });
      if (from != null) out.push({ day, at: from });
      return out;
    }).flat();
    // 下一個交易日。中間有平日還說不出開休市，就不知道下一個交易日是哪天，不能跳過去猜
    const next = (day, t) => { const c = at(t); for (let ms = K.dayMs(day) + 86400000, i = 0; i < 30; i++, ms += 86400000) { const d = K.ymdOf(ms), w = new Date(ms + 8 * 3600000).getUTCDay(); if (c.plan.includes(d)) return d; if (w && w < 6 && !c.off.includes(d)) return null; } return null; };
    return { at, since, flips, next, times: mine.map(r => r.known) };
  }

  /*
   * 升降單位（分）。依市場、商品類別、適用日查。查不到就不出價位，不套別的商品。
   * 上市股票：證交所營業細則第 62 條，2027-07-05 起 500 元以上一律 1 元；上櫃同日施行（證櫃交字第 11500810062 號）。
   * from 2026-01-01：更早的規則沒有逐條核對過，不出價位。ETF 的條文還沒核對，先不出價位。
   */
  const OLD = [[1000, 1], [5000, 5], [10000, 10], [50000, 50], [100000, 100], [Infinity, 500]], NEW = OLD.slice(0, 4).concat([[Infinity, 100]]);
  const both = (cls, from, to, bands, doc, known) => ['TWSE', 'TPEX'].map(market => ({ market, cls, from, to, bands, doc, known: known || 0 }));
  const TICKS = [
    ...both('stock', '2026-01-01', '2027-07-04', OLD, '第 62 條（修正前）'),
    ...both('stock', '2027-07-05', '9999-12-31', NEW, '第 62 條（2026-11-18 修正，2027-07-05 施行）', Date.parse('2026-12-25T04:33:21+00:00')),       // 我方核對到條文、寫進程式的時間（有提交紀錄可查），之前的畫面不能用
    ...both('index', '2026-01-01', '9999-12-31', [[Infinity, 1]], '指數顯示到小數兩位，不是升降單位'),
  ];
  function tickRule(market, cls, day, table, t) {
    const hit = (table || TICKS).filter(r => r.market === market && r.cls === cls && day >= r.from && day <= r.to && !(t != null && r.known > t));
    return hit.length === 1 ? { day, bands: hit[0].bands, doc: hit[0].doc } : null;
  }

  const api = { sessions, calendar, tickRule, TICKS, group, byTime };
  if (node) module.exports = api; else root.S1S = api;
})(typeof window !== 'undefined' ? window : globalThis);
