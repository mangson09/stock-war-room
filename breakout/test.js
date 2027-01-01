/* 突破拉回單的測試：node breakout/test.js（不連網，用自己編的 K 棒檢查每一條規則） */
'use strict';
const assert = require('assert');
const R = require('./rules.js'), { update, nthDay, holidaysOf, dump } = require('./run.js');
let n = 0;
const ok = (name, f) => { f(); n++; console.log('✓', name); };
const cal = []; for (let t = Date.parse('2025-01-01T00:00:00+08:00'); cal.length < 420; t += R.DAY) if (![0, 6].includes(new Date(t + 8 * 3600e3).getUTCDay())) cal.push(t);
const bar = (t, o, h, l, c, lots = 1000) => ({ t, o, h, l, c, raw: c, val: c * lots * 1000 });
const D = 300;
// 平盤 98（每天高低差 4 元）→ 第 D 天收 100、量 3 倍：ATR = 4，跟給 Manson 的例子一樣：98 買、86 下車、122 目標
const flat = i => bar(cal[i], 98, 100, 96, 98);
function stock(after = [], o = {}) {
  const b = []; for (let i = 0; i < D; i++) b.push(flat(i));
  b.push(bar(cal[D], 98, 101, 97, o.close || 100, o.lots || 3000));
  after.forEach((x, k) => { if (x) b.push(bar(cal[D + 1 + k], ...x)); });
  return b;
}
const S = { code: '1111', name: '測試', mkt: 'tse' };
const run = (after, o = {}) => { const bars = stock(after, o), c = cal.slice(0, D + 1 + after.length), a = R.align(bars, c), sig = R.signal(a, D); if (!sig) return null; const od = R.order(S, a.b[D], sig, true); return { sig, od, t: R.track(od, a, D, bars), a, bars, c }; };
const up3 = [99, 101, 98.5, 100], dip = [99, 100, 97, 99];      // dip：碰到 98

ok('例子：收 100、震幅 4 → 98 買、86 下車、122 目標', () => { const { od, sig } = run([]); assert.equal(sig.volX, 3); assert.equal(od.atr, 4); assert.deepEqual([od.buy, od.stop, od.target], [98, 86, 122]); });
ok('量不到 2 倍、沒有創一年新高、成交金額太小、上市不滿一年，都不算突破', () => {
  assert.equal(run([], { lots: 1900 }), null); assert.equal(run([], { close: 98 }), null);
  const small = stock().map(b => ({ ...b, val: b.val / 10 })); assert.equal(R.signal(R.align(small, cal.slice(0, D + 1)), D), null);
  assert.equal(R.signal(R.align(stock().slice(100), cal.slice(0, D + 1)), D), null);
});
ok('訊號和價位只看當天以前，之後怎麼走都不會變', () => { const a = run([]).od, b = run([[50, 200, 40, 60]]).od; assert.deepEqual(a, b); });
ok('等成交：價位沒碰到就一直等，第 10 天還沒到就作廢', () => { assert.equal(run(Array(9).fill(up3)).t.status, 'wait'); assert.equal(run(Array(9).fill(up3)).t.left, 1); assert.equal(run(Array(10).fill(up3)).t.status, 'nofill'); assert.equal(run([...Array(9).fill(up3), dip]).t.status, 'open'); assert.equal(run([...Array(10).fill(up3), dip]).t.status, 'nofill'); });
ok('盤中碰到用掛的價買；開盤更低用開盤價買，下車和目標一起移同樣距離', () => { assert.equal(run([dip]).t.entry, 98); const x = run([[95, 99, 94, 96]]); assert.deepEqual([x.t.entry, x.t.stop, x.t.target], [95, 83, 119]); assert.deepEqual([x.od.stop, x.od.target], [86, 122]); const y = run([dip]).t; assert.deepEqual([y.stop, y.target], [86, 122]); });
ok('到目標：扣成本後的報酬正確', () => { const t = run([dip, [100, 123, 99, 120]]).t; assert.equal(t.status, 'target'); assert.equal(t.exit, 122); assert.equal(t.ret, 23.76); assert.equal(t.day, 2); });
ok('買到當天碰到目標不算；同一天兩個都碰到算下車', () => { assert.equal(run([[99, 123, 97, 110]]).t.status, 'open'); assert.equal(run([dip, [100, 123, 85, 100]]).t.status, 'stop'); });
ok('跌到下車價就賣；跳空跌破用開盤價，賠得更多', () => { const a = run([dip, [95, 96, 85, 90]]).t, b = run([dip, [82, 84, 80, 83]]).t; assert.equal(a.status, 'stop'); assert(a.ret < -12 && a.ret > -13.5); assert.equal(b.exit, 81.92); assert(b.ret < a.ret); });
ok('整天鎖跌停賣不掉，順延到隔天', () => { const t = run([dip, [89.2, 89.3, 89.1, 89.1], [80.2, 80.2, 80.2, 80.2], [78, 80, 77, 79]]).t; assert.equal(t.status, 'stop'); assert.equal(t.exitDate, R.ymd(cal[D + 4])); });
ok('抱滿 60 天沒到目標就收盤賣', () => { const q = Array(60).fill([99, 101, 97, 99]); assert.equal(run(q.slice(0, 59)).t.status, 'open'); const t = run(q).t; assert.equal(t.status, 'time'); assert.equal(t.day, 60); });
ok('除息不會被當成跌破，畫面另外給換算後的價位', () => {
  const x = run([dip, [99, 100, 98, 99], [89, 90, 88, 89]]), b = x.bars.map(y => ({ ...y }));      // 除息 10%：之前的還原價全部 ×0.9，原始價不變
  b.forEach(y => { if (y.t <= cal[D + 2]) for (const k of ['o', 'h', 'l', 'c']) y[k] *= 0.9; });
  const t = R.track(x.od, R.align(b, x.c), D, b); assert.equal(t.status, 'open'); assert(Math.abs(t.adj - 0.9) < 1e-3); assert(t.ret > 0);
});
ok('價格接不起來（減資、分割）就停下來請人核對', () => { const x = run([dip, dip]), b = x.bars; b.jumps = [{ t: cal[D + 2], from: 99, to: 50 }]; assert.equal(R.track(x.od, R.align(b, x.c), D, b).status, 'check'); });
ok('一天沒成交（停牌）不算碰到，也不會出錯', () => { assert.equal(run([null, dip]).t.status, 'open'); assert.equal(run([dip, null]).t.last, 99); });

const days = cal.map(R.ymd), TR = (d, v = 1) => Object.fromEntries(days.slice(0, d + 1).map((x, i) => [x, i === d ? 1000 * v : 1000]));
ok('大盤開關：站上 200 日均線才過關；當天沒數字就是不知道', () => { const w = days.slice(0, D + 1); assert.equal(R.gate(TR(D, 1.01), w).on, true); assert.equal(R.gate(TR(D, 0.99), w).on, false); const x = TR(D); delete x[days[D]]; assert.equal(R.gate(x, w), null); const y = TR(D); for (let i = 0; i < 5; i++) delete y[days[D - 50 - i]]; assert.equal(R.gate(y, w), null); });
ok('有效日：跳過週末和休市日；官方表的開始／最後交易日不當休市', () => {
  const h = holidaysOf([{ Name: '元旦', Date: '1160101', Description: '放假' }, { Name: '國曆新年開始交易日', Date: '1160104', Description: '開始交易' }]); assert.deepEqual(h, ['2027-01-01']);
  const c = ['2026-12-30', '2026-12-31'].map(d => Date.parse(d + 'T00:00:00+08:00')); assert.equal(nthDay(c, 1, 1, h), '2027-01-04'); assert.equal(nthDay(c, 1, 10, h), '2027-01-15');
});

// 起漲原因的標示
const CX = require('./context.js'), F = require('./facts.js');
const A = (f, len = 40) => { const c = cal.slice(0, len); return R.align(c.map((t, i) => bar(t, ...f(i))), c); };
ok('過熱：連漲 5 天、5 天漲 20%、離 20 日均線 20%，任一成立', () => {
  const slow = k => A(i => { const c = 100 + Math.max(0, i - 39 + k) * 0.5; return [c, c + 1, c - 1, c]; });
  assert.equal(CX.heat(slow(4), 39).streak, 4); assert.equal(CX.heat(slow(4), 39).hot, false); assert.equal(CX.heat(slow(5), 39).hot, true);
  const jump = A(i => (i < 38 ? [100, 101, 99, 100] : i === 38 ? [100, 115, 99, 115] : [115, 125, 114, 124])), h = CX.heat(jump, 39); assert.equal(h.streak, 2); assert.equal(h.r5, 24); assert.equal(h.hot, true);
});
ok('量價：收紅而且收在高點附近才算', () => { const v = x => CX.volPrice(A(i => (i < 39 ? [100, 101, 99, 100] : x)), 39).ok; assert.equal(v([100, 110, 99, 109]), true); assert.equal(v([100, 110, 99, 104]), false); assert.equal(v([110, 110, 99, 109]), false); });
ok('同類股：六成上漲、贏過全體、扣掉自己；不到 5 檔看不出來', () => {
  const up = A(i => { const c = 100 + i; return [c, c, c, c]; }), dn = A(i => { const c = 200 - i; return [c, c, c, c]; }), ind = {}, L = [];
  for (let k = 0; k < 7; k++) { ind['a' + k] = '甲'; L.push({ code: 'a' + k, a: k < 5 ? up : dn }); } for (let k = 0; k < 9; k++) { ind['b' + k] = '乙'; L.push({ code: 'b' + k, a: dn }); } ind.c0 = '丙'; L.push({ code: 'c0', a: up });
  const m = CX.market(L, 39, ind, () => true); assert.deepEqual([CX.peers(m, 'a0', ind).ok, CX.peers(m, 'a0', ind).n, CX.peers(m, 'a0', ind).up], [true, 6, 4]); assert.equal(CX.peers(m, 'b0', ind).ok, false); assert.equal(CX.peers(m, 'c0', ind).ok, false); assert.equal(CX.peers(m, 'zz', ind), null);
});
ok('體質：抓不到就是不知道，不當成好或不好', () => { assert.equal(CX.quality({ pe: 15, yoy: 3 }).ok, true); assert.equal(CX.quality({ pe: 0, yoy: 3 }).ok, false); assert.equal(CX.quality({ pe: undefined, yoy: 3 }), null); });
ok('營收 10 日起才用上個月的；三個月合計年增', () => { assert.deepEqual(F.revMonths('2027-01-08'), ['2026-11', '2026-10', '2026-09']); assert.deepEqual(F.revMonths('2027-01-11'), ['2026-12', '2026-11', '2026-10']); assert.equal(F.yoy3({ a: { 1: [110, 100] }, b: { 1: [130, 100] } }, ['a', 'b'], '1'), 20); assert.equal(F.yoy3({ a: { 1: [110, 100] } }, ['a', 'b'], '1'), undefined); assert.deepEqual(F.parseRev('<tr><td>1111</td><td>甲</td><td>1,200</td><td>1</td><td>1,000</td><td>1</td><td>20</td></tr>'), { 1111: [1200, 1000] }); });
ok('新聞只留標題有股名、14 天內、https 的', () => { const it = (t, d, u) => `<item><title><![CDATA[${t}]]></title><link>${u}</link><pubDate>${d}</pubDate></item>`, x = it('甲公司接大單', 'Wed, 30 Dec 2026 02:00:00 GMT', 'https://a.b/1') + it('大盤收黑', 'Wed, 30 Dec 2026 02:00:00 GMT', 'https://a.b/2') + it('甲公司舊聞', 'Tue, 01 Dec 2026 02:00:00 GMT', 'https://a.b/3') + it('甲公司 股價走勢與即時報價', 'Wed, 30 Dec 2026 02:00:00 GMT', 'https://a.b/4') + it('甲公司', 'Wed, 30 Dec 2026 02:00:00 GMT', 'javascript:1'); assert.deepEqual(F.parseNews(x, '甲公司', '2026-12-31'), [{ t: '甲公司接大單', u: 'https://a.b/1', d: '2026-12-30' }]); });

// 整個流程
const mk = (d, after, k = 0) => { const L = [{ s: S, bars: stock(after) }]; for (let i = 0; i < 9; i++) L.push({ s: { code: '9' + i, name: 'x', mkt: 'tse' }, bars: cal.map((t, j) => flat(j)) }); return L.map(x => ({ s: x.s, bars: x.bars.filter(b => b.t <= cal[d]) })); };
const M = d => cal.slice(0, d + 1).map(t => bar(t, 100, 100, 100, 100)), hr = (d, h) => cal[d] + h * 3600e3, cp = x => JSON.parse(JSON.stringify(x));
const path = [up3, dip, [100, 104, 99, 103], [104, 123, 103, 121]];
ok('逐日記帳：價位開出後不改，結束後定案', () => {
  let db = update(null, mk(D, path), M(D), TR(D, 1.01), hr(D, 16)); assert.equal(db.orders.length, 1); const o0 = cp({ ...db.orders[0], track: 0, until: 0 });
  assert.equal(db.orders[0].gate, true); assert.equal(db.orders[0].why.qu, null); assert.equal(db.orders[0].why.vp.ok, true); assert.equal(db.orders[0].until, days[D + 10]);
  for (let d = D + 1; d <= D + 4; d++) db = update(JSON.parse(dump(db)), mk(d, path), M(d), TR(d, 1.01), hr(d, 16));
  assert.deepEqual(cp({ ...db.orders[0], track: 0, until: 0 }), o0); assert.equal(db.orders[0].track.status, 'target'); assert.equal(R.stats(db.orders).hit, 100);
  const end = cp(db.orders); assert.deepEqual(cp(update(cp(db), mk(D + 4, []), M(D + 4), TR(D + 4, 1.01), hr(D + 4, 20)).orders), end);
});
ok('大盤沒過關只進觀察組，不混進買單成績', () => { const db = update(null, mk(D, []), M(D), TR(D, 0.9), hr(D, 16)); assert.equal(db.orders[0].gate, false); assert.equal(db.days[0].market.on, false); assert(db.days[0].market.need > 100); });
ok('含息指數還沒公布：先不算、不猜，網頁看得到原因', () => { const x = TR(D); delete x[days[D]]; const db = update(null, mk(D, []), M(D), x, hr(D, 16)); assert.equal(db.days.length, 0); assert(/含息指數/.test(db.pending.why)); const e = update(cp(db), mk(D, []), M(D), TR(D, 1.01), hr(D, 19)); assert.equal(e.days.length, 1); assert.equal(e.pending, undefined); });
ok('隔天開盤後才算出來的標成補算，不進成績', () => { let db = update(null, mk(D - 1, []), M(D - 1), TR(D - 1), hr(D - 1, 16)); db = update(cp(db), mk(D, []), M(D), TR(D, 1.01), hr(D + 1, 10)); assert.equal(db.orders[0].late, true); assert.equal(R.stats(db.orders).late, 1); assert.equal(R.stats(db.orders).wait, 0); });
ok('前一張單沒結束，不重複開單', () => { const b = mk(D + 2, [up3, [104, 106, 103, 105, 9000]]), db = update({ version: R.VERSION, start: days[D], days: [], orders: [] }, b, M(D + 2), Object.fromEntries(days.slice(0, D + 3).map((x, i) => [x, 1000 + i])), hr(D + 2, 16)); assert.equal(db.days.length, 3); assert.equal(db.orders.length, 1); });
ok('第一次在開盤後才執行：不回頭補前一天', () => { assert.equal(update(null, mk(D, []), M(D), TR(D, 1.01), hr(D + 1, 10)).days.length, 0); });
ok('一筆最多用多少資金：下車距離 12.2% → 約 2.0%', () => assert(Math.abs(R.maxPct({ buy: 98, stop: 86 }) - 2.04) < 0.01));
console.log(`全部 ${n} 項通過`);
