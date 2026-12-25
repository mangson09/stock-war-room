/*
 * 30r 審查問題（R1、R2）的重現腳本：同一份假資料，可以分別餵給修正前（第六稿）、修正後（第七稿）的程式。
 * 用法：node trend/review-30r.js [另一個版本的 trend 資料夾]
 * 不連網、只有假 K 棒。L 是 18 根前置棒：上升確立、重要低點 100、段高 110。
 */
'use strict';
const path = require('path');
const dir = path.resolve(process.argv[2] || __dirname), need = f => require(path.join(dir, f));
const K = need('bars.js'), C = need('card.js'), { mk, feed, at } = need('cases.js');
const L = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108, 109.5, 108.5, 107, 104, 101], 0.5);
const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y);
let bad = 0, n = 0;
const ok = (id, what, v, got) => { n++; if (!v) bad++; console.log(`${v ? '✓ 正確' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const brief = x => `${C.chip(x.sn)[0]}${x.sn.code === 'pending' ? '（' + x.sn.pending + '）' : ''}，警戒${C.isRisk(x.sn) ? '亮' : '熄'}，結案 ${x.done.length} 筆`;

console.log(`版本：${dir}\n\n【R1 公告兩端相同、換算卻無法核實，不可以結案】`);
{
  const go = (cs, prev, ref, h = '11:16', o = {}) => {
    const d = feed('d1', L, y('13:30')), q = feed('h1', [...L, ...mk(cs, 0.5)], at('11:00')), ev = k => ({ [T]: { prev, ref, known: at(k) } });
    d.events = ev(o.d || '11:10'); q.events = ev(o.h || '11:15'); if (o.more) o.more(q);
    const c = C.build({ kind: 'stock', d1: d, h1: q }, at(h)); return { c, x: c.raw.h, txt: c.more.basis.h1.join() };
  };
  const invalid = [[102, 91.8], [103, 90.9], [101, 0], [101, null], [101, '九十'], [null, 90.9]];
  for (const [p, r] of invalid) for (const [w, o] of [['日線先到', {}], ['60 分鐘先到', { d: '11:15', h: '11:10' }], ['同時到', { d: '11:15' }]]) {
    const a = go([91, 93], p, r, '11:08', o), z = go([91, 93], p, r, '11:16', o);
    ok('R1', `公告 ${p}／${r}，${w}：11:08 警戒亮；11:16 待核、警戒亮、不結案`, C.isRisk(a.x.sn) && z.x.sn.code === 'pending' && C.isRisk(z.x.sn) && !z.x.done.length && !/原失守不成立/.test(z.txt), brief(z.x));
  }
  for (const [w, o] of [['日線先到', {}], ['60 分鐘先到', { d: '11:15', h: '11:10' }]]) {
    const m = go([91, 93], 101, 90.9, '11:12', o), z = go([91, 93], 101, 90.9, '11:16', o);
    ok('R1', `對照，公告 101／90.9，${w}：一端時待核且亮，兩端齊才結案一筆`, m.x.sn.code === 'pending' && C.isRisk(m.x.sn) && !m.x.done.length && !C.isRisk(z.x.sn) && z.x.done.length === 1, brief(z.x));
  }
  { const z = go([91, 93], 101, 101); ok('R1', '對照，公告 101／101：舊尺度仍失守，警戒亮，不結案', z.x.sn.code !== 'pending' && C.isRisk(z.x.sn) && !z.x.done.length, brief(z.x)); }
  { const z = go([88, 88.5], 101, 90.9); ok('R1', '對照，收 88、88.5：換算後仍失守，不結案', C.isRisk(z.x.sn) && !z.x.done.length, brief(z.x)); }
  { const z = go([91, 88], 101, 90.9); ok('R1', '對照，收 91、88：第一輪結案，11:00 那根的新失守要亮', z.x.done.length === 1 && C.isRisk(z.x.sn) && K.hm(z.x.seq[z.x.sn.t0].end) === '11:00', brief(z.x)); }
  const worse = q => { const k = [...q.bars.keys()].pop(), b = q.bars.get(k); q.bars.set(k, [{ ...b, c: 1000 }, { ...b, rev: 1, arr: at('11:10') }]); };
  { const z = go([88, 93], 101, 90.9, '11:16', { more: worse }); ok('R1', '對照，第一根收 88、第二根先壞後補：公告到齊仍保留舊警戒', C.isRisk(z.x.sn) && z.x.sn.pending === 'backfill' && !z.x.done.length, brief(z.x)); }
  { const z = go([91, 93], 101, 90.9, '11:16', { more: q => q.bars.set([...q.bars.keys()].pop(), []) }); ok('R1', '對照，第二根根本沒來：已經算得到第一根，照樣可以結案', !C.isRisk(z.x.sn) && z.x.done.length === 1, brief(z.x)); }
  { const o = { more: q => { q.events[T] = { prev: 102, ref: 91.8, known: at('11:15') }; } }, z = go([91, 93], 101, 90.9, '11:16', o); ok('R1', '兩端內容不同：待核，警戒亮', z.x.sn.code === 'pending' && C.isRisk(z.x.sn) && !z.x.done.length, brief(z.x)); }
}

console.log('\n【R2 尾棒時間異常、又沒有可用的主筆，異常不可以消失】');
{
  const s = K.slotsOf(T, 'h1').pop(), a = s.start / 1000, z = s.end / 1000;
  const parse = (rows, src = at('13:30'), arr = at('13:31')) => K.parseYahoo({ chart: { result: [{ meta: {}, timestamp: rows.map(r => r[0]), indicators: { quote: [{ high: rows.map(r => r[1]), low: rows.map(r => r[1]), close: rows.map(r => r[1]) }] } }] } }, 'h1', arr, src, { from: s.start, to: s.end });
  const go = (rows, o = {}) => {
    const q = feed('h1', [...L, ...mk([99, 111], 0.5)], at('13:30')), r = parse(rows, o.src, o.arr), first = [].concat(r.bars.get(s.start) || []);
    if (r.doubt) q.doubts = [r.doubt];
    q.bars.set(s.start, [...(o.before || []), ...first, { c: 111, h: 111.5, l: 110.5, rev: 1, arr: at('13:35'), src: at('13:35') }]);
    const see = h => C.diagnose(q, at(h)), x = [see('13:32'), see('13:36')]; q.checked = { [s.start]: at('13:38') }; return [...x, see('13:39')];
  };
  const held = ([p, q, r]) => C.isRisk(p.sn) && q.sn.pending === 'backfill' && C.isRisk(q.sn) && !q.done.length && r.sn.code !== 'pending' && C.isRisk(r.sn);
  const P = 111, O = null;
  for (const [w, rows] of [
    ['只有 13:30:01', [[z + 1, P]]], ['13:00 主筆加 13:30:01', [[a, P], [z + 1, P]]],
    ['13:30:00 撮合加 13:30:01，缺主筆', [[z, P], [z + 1, P]]], ['同上，反序', [[z + 1, P], [z, P]]],
    ['13:30:00 撮合加 13:29:59，缺主筆', [[z - 1, P], [z, P]]],
    ['主筆全空加 13:30:01', [[a, O], [z + 1, P]]], ['主筆全空、撮合正常，加 13:30:01', [[a, O], [z, P], [z + 1, P]]],
    ['主筆全空，偏時那筆也全空', [[a, O], [z + 1, O]]],
    ['主筆全空，加一筆文字時間', [[a, O], [String(z), P]]], ['撮合正常、缺主筆，加一筆文字時間', [[z, P], [String(z), P]]],
    ['只有一筆文字時間，請求範圍就是尾格', [[String(z), P]]],
  ]) { const x = go(rows); ok('R2', `${w}：13:32 警戒亮；13:36 補正後待核、警戒亮；13:38 核對後警戒仍亮`, held(x), x.map(brief).join('｜')); }
  const free = x => C.isRisk(x[0].sn) && x[1].sn.code === 'est' && !C.isRisk(x[1].sn);
  for (const [w, rows, o] of [['主筆全空、沒有任何異常（正常空回）', [[a, O]]], ['盤中 13:10 取得、涵蓋到 13:10 的片段，時間偏一秒', [[a, P], [a + 601, P]], { src: at('13:10'), arr: at('13:10') }], ['盤中取得、有一筆文字時間', [[a, P], ['x', P]], { src: at('13:10'), arr: at('13:10') }]]) { const x = go(rows, o); ok('R2', `對照，${w}：照一般首次更新`, free(x), brief(x[1])); }
  { const x = go([[z, P], [z + 1, P]], { before: [{ c: 98, h: 98.5, l: 97.5, arr: at('13:30'), src: at('13:30') }] }); ok('R2', '對照，13:30 已有可信的 98：異常批次不影響，13:32 仍採 98', x[0].sn.code !== 'pending' && x[0].last.c === 98, brief(x[0])); }
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
