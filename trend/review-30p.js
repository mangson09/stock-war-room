/*
 * 30p 審查問題（P1–P3）的重現腳本：同一份假資料，可以分別餵給修正前（第五稿）、修正後（第六稿）的程式。
 * 用法：node trend/review-30p.js [另一個版本的 trend 資料夾]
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
const card = (o, t) => (o.tf === 'd1' ? C.build({ kind: 'stock', d1: o, h1: feed('h1', L, at('11:00')) }, t) : C.build({ kind: 'stock', d1: feed('d1', L, y('13:30')), h1: o }, t));
const side = (o, c) => (o.tf === 'd1' ? c.raw.d : c.raw.h), main = c => JSON.stringify([c.headline, c.facts, c.chips]), all = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.price, c.tone, c.risk, c.more]);
const brief = x => `${C.chip(x.sn)[0]}，警戒${C.isRisk(x.sn) ? '亮' : '熄'}，結案 ${x.done.length} 筆`;

console.log(`版本：${dir}\n\n【P1 最新一格先收到壞終值或互相矛盾，第一個可信答案要當成補件】`);
for (const tf of ['d1', 'h1']) {
  const nm = tf === 'd1' ? '日線' : '60 分鐘';
  const mkO = first => {
    const o = feed(tf, [...L, ...mk([99, 111], 0.5)], tf === 'd1' ? y('13:30') : at('11:00')), k = [...o.bars.keys()].pop(), end = K.slotsOf(K.ymdOf(k), tf).find(s => s.start === k).end;
    const v = (c, m) => ({ c, h: c + 0.5, l: c - 0.5, arr: end, src: end, ...m });
    o.k = k; o.bars.set(k, [...first(v, end), v(111, { rev: 1, arr: at('11:10') })]); return o;
  };
  const see = (o, h) => side(o, card(o, at(h))), held = x => C.isRisk(x.sn) && x.sn.code === 'pending' && !x.done.length;
  const kinds = [['壞終值（高 111.5、低 110.5、收 1000）', v => [{ ...v(111), c: 1000 }]], ['兩筆互相矛盾（111 和 98）', v => [v(111), v(98)]], ['兩筆互相矛盾，反序', v => [v(98), v(111)]], ['壞終值，11:06 又被撤回', v => [{ ...v(111), c: 1000, gone: at('11:06') }]]];
  for (const [w, f] of kinds) {
    const o = mkO(f), a = see(o, '11:05'), b = see(o, '11:11');
    ok('P1', `${nm}：${w}：11:05 警戒亮；11:11 收到 111 仍待核、警戒亮、沒有結案`, held(a) && held(b) && /補件已到，待核對/.test(JSON.stringify(tf === 'd1' ? card(o, at('11:11')).facts : card(o, at('11:11')).more.basis.h1)), brief(b));
  }
  { const o = mkO(kinds[0][1]); o.checked = { [o.k]: at('11:12') }; const x = see(o, '11:12'); ok('P1', `${nm}：11:12 核對後：方向可以重算，舊警戒仍亮`, x.sn.code === 'est' && C.isRisk(x.sn) && !x.done.length, brief(x));
    o.bars.get(o.k).push({ c: 112, h: 112.5, l: 111.5, rev: 2, arr: at('11:15'), src: at('11:15') }); const z = see(o, '11:16'); ok('P1', `${nm}：核對後 11:15 又改成 112：重新待核，警戒亮`, held(z), brief(z)); }
  { const o = mkO(() => []), a = see(o, '11:09'), b = see(o, '11:11'); ok('P1', `${nm}：對照，之前完全沒有資料、單純晚到：正常更新`, C.isRisk(a.sn) && b.sn.code === 'est' && !C.isRisk(b.sn), brief(b)); }
  { const o = mkO(v => [v(98, { src: null })]), b = see(o, '11:11'); ok('P1', `${nm}：對照，之前只有還沒收完的片段：正常更新`, b.sn.code === 'est' && !C.isRisk(b.sn), brief(b)); }
  { const o = feed(tf, [...L, ...mk([99], 0.5)], tf === 'd1' ? y('13:30') : at('11:00')), k = [...o.bars.keys()].pop(), b0 = o.bars.get(k); o.bars.set(k, [b0, { c: 101, h: 101.5, l: 98.5, trusted: true, arr: at('11:10'), src: at('11:10') }]);
    const x = see(o, '11:11'); ok('P1', `${nm}：對照，先有可信的 99、後來被官方正式推翻：熄燈，留一筆「原失守不成立」`, !C.isRisk(x.sn) && x.done.length === 1 && x.done[0].fate.rule === 'void', brief(x)); }
}

console.log('\n【P2 還沒公告的事件，不可以改變當下的畫面】');
{
  const ev = k => ({ [T]: { prev: 101, ref: 90.9, known: k } });
  const go = (D, H, h = '11:05', o = {}) => { const d = feed('d1', L, y('13:30')), short = tf => { const x = feed(tf, mk([91, 93], 0.5), at('11:00')); x.days = [T]; return x; }, a = short('h1'), b = short('m15'); d.events = D; a.events = H; b.events = o.m || {}; [d, a, b].forEach(x => { if (o.cover) x.evCover = o.cover; }); return C.build({ kind: 'stock', d1: d, h1: a, m15: b }, at(h)); };
  const show = c => (c.bad ? c.bad.text : c.headline), late = ev(at('11:15')), none = go({}, {}), both = go(late, late);
  ok('P2', '兩端都沒有事件：列 99.7', none.bad && none.bad.price === 99.7, show(none));
  ok('P2', '兩端都是 11:15 才可知：11:05 整張卡（含展開層）跟刪掉它逐字相同', all(none) === all(both), show(both));
  ok('P2', '只有日線端 11:15 才可知：同上', all(none) === all(go(late, {})), show(go(late, {})));
  ok('P2', '只有 60 分鐘端 11:15 才可知：同上', all(none) === all(go({}, late)), show(go({}, late)));
  ok('P2', '只有 15 分鐘端 11:15 才可知：同上', all(none) === all(go({}, {}, '11:05', { m: late })), show(none));
  const now = ev(at('11:05')), c = go(now, now, '11:05', { m: now });
  ok('P2', '兩端剛好 11:05 可知：列 89.8', c.bad && c.bad.price === 89.8, show(c));
  { const x = go(now, now, '11:05', { m: late }); ok('P2', '兩端可知、15 分鐘還沒到：隱藏 15 分鐘，主卡仍是 89.8', x.more.m15 === null && x.bad && x.bad.price === 89.8, show(x)); }
  { const x = go(now, late), z = go(now, {}); ok('P2', '一端可知、另一端 11:15 才到：待核，而且跟刪掉它逐字相同', x.pending && !x.bad && all(x) === all(z), show(x)); }
  const cover = [{ to: Y, at: 0 }, { to: T, at: at('11:15') }], p = go({}, {}, '11:05', { cover }), q = go(late, late, '11:05', { cover });
  ok('P2', '事件表 11:15 才核對到今天：11:05 有沒有那筆未來事件都待核，整張卡相同', p.pending && !p.bad && all(p) === all(q), show(q));
  const r = go(late, late, '11:15', { cover, m: late }); ok('P2', '11:15 核對完、公告也可知：列 89.8', r.bad && r.bad.price === 89.8, show(r));
}

console.log('\n【P3 尾盤時間差一秒，不可以用剩下的資料當成完整尾棒】');
{
  const s = K.slotsOf(T, 'h1').pop(), sec = s.end / 1000, NOW = at('13:31'), cov = at('13:30');
  const go = (rows, before) => {
    const o = feed('h1', [...L, ...mk([101], 0.5)], at('13:30')), j = { chart: { result: [{ meta: {}, timestamp: rows.map(r => r[0]), indicators: { quote: [{ high: rows.map(r => r[1]), low: rows.map(r => r[2]), close: rows.map(r => r[3]) }] } }] } };
    o.bars.delete(s.start); const b = K.parseYahoo(j, 'h1', NOW, cov).bars.get(s.start), v = [].concat(before || [], b || []); if (v.length) o.bars.set(s.start, v); return C.diagnose(o, at('14:30'));
  };
  const M = [s.start / 1000, 99.5, 98.5, 99], z = t => [t, 101, 101, 101], show = x => `${x.sn.code}${x.sn.code === 'pending' ? '（' + x.sn.pending + '）' : ''}，最後採用 ${K.hm(x.last.end)} 收 ${x.last.c}，警戒${C.isRisk(x.sn) ? '亮' : '熄'}`;
  const wait = x => x.sn.code === 'pending' && x.sn.lastGood.code === 'est' && !C.isRisk(x.sn);
  { const x = go([M, z(sec)]); ok('P3', '13:30:00：採 101，沒有失守', x.sn.code === 'est' && x.last.c === 101, show(x)); }
  for (const [w, d] of [['13:29:59', -1], ['13:30:01', 1], ['13:30:00 加半秒', 0.5], ['13:29:30', -30], ['13:33:00', 180]]) {
    const x = go([M, z(sec + d)]), r = go([z(sec + d), M]);
    ok('P3', `${w}：待核，不新判失守`, wait(x), show(x)); ok('P3', `${w}，兩筆反序：結果相同`, wait(r), show(r));
    const t = go([M, z(sec + d)], { c: 101, h: 101, l: 98.5, arr: cov, src: cov }); ok('P3', `${w}，但 13:30 已有可信的 101：保留可信版`, t.sn.code === 'est' && t.last.c === 101, show(t));
  }
  { const x = go([M]); ok('P3', '對照，只有主筆、來源證明已涵蓋到收棒：照採 99，判失守', x.sn.code === 'lost' && x.last.c === 99, show(x)); }
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
