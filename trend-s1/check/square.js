/*
 * 測試資料整理：舊測試的日線和分鐘線是各自編的，過去幾天加總起來本來就對不上。
 * 30zb-5B 之後，看得出矛盾就會立刻擋下，所以先把「過去的整天」改成一致：日線＝當天 60 分合成；15 分照 60 分填。
 * 只動五根都有答案的日子；最後一天（測試真正要看的那天）一個數字都不動。
 */
'use strict';
const fold = l => ({ h: Math.max(...l.map(b => b.h)), l: Math.min(...l.map(b => b.l)), c: l[l.length - 1].c });
const square = K => inp => {
  const h = inp.h1, d = inp.d1, m = inp.m15; if (!h || !h.bars.size) return inp;
  const day = k => K.ymdOf(k), last = day(Math.max(...h.bars.keys())), days = new Set([...h.bars.keys()].map(day).filter(x => x < last)), D = new Map(d.bars), M = m && new Map(m.bars);
  days.forEach(x => {
    const want = K.slotsOf(x, 'h1'), l = want.map(s => [s, h.bars.get(s.start)]).filter(([, b]) => b); if (want.some(s => !h.bars.get(s.start) && (h.noTrade || {})[s.start] == null) || !l.length || l.some(([, b]) => Array.isArray(b))) return;      // 只動五根都有答案（有成交，或確認沒成交）的日子；缺棒、有矛盾的原樣留著
    const k = K.slotsOf(x, 'd1')[0].start, b = D.get(k), v = l.map(([, q]) => q); if (b && !Array.isArray(b)) D.set(k, { ...b, ...fold(v) });
    if (M) l.forEach(([s, q]) => K.slotsOf(x, 'm15').filter(z => z.start >= s.start && z.end <= s.end && M.has(z.start)).forEach(z => M.set(z.start, { ...M.get(z.start), h: q.h, l: q.l, c: q.c })));
  });
  return { ...inp, d1: { ...d, bars: D }, ...(M ? { m15: { ...m, bars: M } } : {}) };
};
// 反過來：由 15 分合成 60 分，再把那幾天的日線改成一致
const up = K => inp => {
  const m = inp.m15, h = new Map(), noTrade = {}; m.days.forEach(d => K.slotsOf(d, 'h1').forEach(s => { const z = K.slotsOf(d, 'm15').filter(x => x.start >= s.start && x.end <= s.end), l = z.map(x => m.bars.get(x.start)).filter(Boolean); if (l.length === z.length) h.set(s.start, { ...fold(l), arr: s.end, src: s.end }); }));
  return { ...square(K)({ d1: inp.d1, h1: { ...m, tf: 'h1', bars: h, noTrade } }), m15: m };
};
module.exports = K => Object.assign(square(K), { up: up(K) });
