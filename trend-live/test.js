/* 診斷卡試用版：資料整理的測試。全部自編資料，不連網。node trend-live/test.js */
'use strict';
const L = require('./live.js'), C = require('./card.js'), K = require('./bars.js');
let n = 0, bad = 0; const ok = (name, v) => { n++; if (!v) { bad++; console.log('✗ ' + name); } };
const T = (y, h = 9) => Date.parse(`${y}T${String(h).padStart(2, '0')}:00:00+08:00`), roc = y => `${+y.slice(0, 4) - 1911}${y.slice(5, 7)}${y.slice(8)}`;
const closed = ['2026-05-01', '2026-06-19'], days = [];
for (let t = Date.parse('2026-01-05'); days.length < 150; t += 864e5) { const y = new Date(t).toISOString().slice(0, 10), w = new Date(t).getUTCDay(); if (w % 6 && !closed.includes(y)) days.push(y); }
const D = days[149], next = (() => { let t = Date.parse(D) + 864e5; while (new Date(t).getUTCDay() % 6 === 0) t += 864e5; return new Date(t).toISOString().slice(0, 10); })();
const px = i => Math.round((100 + 12 * Math.sin(i / 9) + i * 0.1) * 10) / 10;
function make(o = {}) {
  const f = i => (o.scale && i < o.scale.at ? o.scale.k : 1), t = days.map(y => T(y) / 1000), q = { high: days.map((_, i) => px(i) * f(i) + 1), low: days.map((_, i) => px(i) * f(i) - 1), close: days.map((_, i) => px(i) * f(i)), volume: days.map(() => 1000) };
  const y = { chart: { result: [{ timestamp: t, meta: {}, events: { dividends: o.div ? { a: { date: T(o.div) / 1000 } } : {}, splits: o.split || {} }, indicators: { quote: [q] } }] } };
  const list = [{ Date: roc(o.D || D), Code: '1111', Name: '自編', TradeVolume: '5000', HighestPrice: String(px(149) + 1), LowestPrice: String(px(149) - 1), ClosingPrice: String(px(149)) }, { Date: roc(o.D || D), Code: '2222' }];
  const a = { yahoo: y, list, ahead: [['2222', next]], code: '1111', mkt: 'tse', data: { from: '2026-01-05', to: days[140], calTo: '2027-12-31', closed, ev: {} }, now: T(next, 8), ...o.over };
  if (o.edit) o.edit(a, q); return a;
}
const run = o => { const a = make(o), r = L.assemble(a); return { r, c: C.build(r.inp, a.now) }; };
let x = run(); ok('資料齊全：出得了日線', !x.c.pending && x.c.price.at === `${+D.slice(5, 7)}/${+D.slice(8)}`); ok('官方跟 Yahoo 相同', x.r.match === true); ok('60 分一律待核', x.c.chips.h1[0] === '待核');
ok('除權息預告讀不到：待核', run({ over: { ahead: null } }).c.pending);
ok('預告清單有一列讀不懂：整份不用', L.readAhead([{ Date: '1160105', Code: '1' }, { Date: 'x', Code: '2' }]) === null && L.readAhead([]) === null && L.readAhead({}) === null);
ok('上櫃欄位也讀得懂', L.readAhead([{ ExRrightsExDividendDate: '1160105', SecuritiesCompanyCode: '6488' }])[0][1] === '2027-01-05');
ok('核對日以後除息、沒有官方參考價：待核', run({ div: days[145] }).c.pending); ok('今天除息（預告表）：待核', run({ over: { ahead: [['1111', next]] } }).c.pending);
ok('以後才除息：不影響', !run({ over: { ahead: [['1111', '2027-11-01']] } }).c.pending);
ok('中間少一天：待核', run({ edit: (a, q) => { q.close[60] = null; } }).c.pending); ok('官方清單停在前一天：用前一天的結果，最新一天只等更新', (() => { const r = run({ D: days[148] }); return !r.c.pending && r.c.raw.d.last.day === days[148] && r.r.wait.day === D && r.r.wait.c === px(149); })()); ok('官方清單停在兩天前：待核', run({ D: days[147] }).c.pending);
const off = run({ edit: a => { a.list[0].ClosingPrice = String(px(149) + 0.5); } }); ok('官方跟 Yahoo 不同：用官方', off.r.match === false && off.c.price.value === px(149) + 0.5);
ok('整份清單兩個日期：不用', (() => { try { run({ edit: a => { a.list[1].Date = roc(days[100]); } }); } catch (e) { return true; } })());
ok('清單日期比今天晚：不用', (() => { try { run({ D: '2027-06-01' }); } catch (e) { return true; } })());
ok('清單裡沒有這一檔：不用', (() => { try { run({ over: { code: '3333' } }); } catch (e) { return true; } })());
const idle = run({ edit: (a, q) => { q.volume[70] = 0; q.high[70] = q.low[70] = q.close[70]; } }); ok('整天沒成交：不造棒、不算缺', !idle.c.pending && idle.c.raw.d.seq.length === 149);
const ev = (prev, ref, kind = 'ex') => ({ 1111: [[days[100], String(prev), String(ref), kind]] });
ok('除息有官方參考價：換算後照常', !run({ edit: a => { a.data.ev = ev(px(99), px(99) - 2); } }).c.pending); ok('官方前收盤對不上：待核', run({ edit: a => { a.data.ev = ev(px(99) + 3, px(99) - 2); } }).c.pending);
ok('一天差超過一成又沒有事件：待核', (() => { const r = run({ scale: { at: 80, k: 10 } }); return r.c.pending && r.r.jumps.length === 1; })());
ok('生效日臨時休市：順延到下一個開市日', !run({ edit: a => { const i = days.findIndex(y => y > '2026-06-19'); a.data.ev = { 1111: [['2026-06-19', String(px(i - 1)), String(px(i - 1) - 2), 'ex']] }; } }).c.pending);
const hole = (v, o) => run({ edit: (a, q) => { if (v) q.close[148] = null; a.data.off = { [days[148]]: { 1111: o } }; } }), p8 = px(148); ok('Yahoo 空值：用存好的官方收盤補', !hole(true, [p8 + 1, p8 - 1, p8]).c.pending); ok('Yahoo 有值：不蓋掉', hole(false, [p8 + 9, p8 + 7, p8 + 8]).c.raw.d.bars[148].c === Math.round(p8 * 1e8));
const sp = { a: { date: T(days[97]) / 1000, numerator: 5, denominator: 10 } }; ok('減資：Yahoo 已先換股數，照官方參考價接得上', !run({ scale: { at: 100, k: 2 }, split: sp, edit: a => { a.data.ev = ev(px(99), px(99) * 2 - 1, 'red'); } }).c.pending);
ok('盤中：今天那根不採用，仍用昨天', (() => { const r = run({ over: { now: T(next, 11) } }); return !r.c.pending && r.c.raw.d.last.day === D; })());
ok('剛收盤、官方還沒公布：等更新，不改方向', (() => { const r = run({ over: { now: T(next, 15) } }); return !r.c.pending && /等更新/.test(r.c.time); })()); ok('當天晚上官方還沒公布：照樣顯示前一個交易日', (() => { const r = run({ over: { now: T(next, 23) } }); return !r.c.pending && r.c.raw.d.last.day === D && r.r.wait.day === next && r.r.wait.c === null; })());
const more = (y, k = 1) => { let t = Date.parse(y), i = 0; while (i < k) { t += 864e5; if (new Date(t).getUTCDay() % 6) i++; } return new Date(t).toISOString().slice(0, 10); }, n2 = more(next);
const addY = (c, d = next) => (a, q) => { a.yahoo.chart.result[0].timestamp.push(T(d) / 1000); q.high.push(c + 1); q.low.push(c - 1); q.close.push(c); q.volume.push(1000); };
ok('隔天凌晨、早上還沒公布：照樣顯示', [0, 8, 13].every(h => { const r = run({ over: { now: T(n2, h) } }); return !r.c.pending && r.c.raw.d.last.day === D; }));
ok('差到兩個交易日：待核', run({ over: { now: T(n2, 14) } }).c.pending);
ok('還沒公布的這天或隔天有除權息：照舊待核', run({ over: { now: T(next, 23), ahead: [['1111', next]] } }).c.pending && run({ over: { now: T(n2, 0), ahead: [['1111', n2]] } }).c.pending);
ok('等公布時預告讀不到：待核', run({ over: { now: T(next, 23), ahead: null } }).c.pending);
{ const a = run({ over: { now: T(next, 23) } }), z = run({ over: { now: T(next, 23) }, edit: addY(px(149) + 1) });
  ok('還沒公布那天的 Yahoo 收盤只當提醒，不改判斷', z.r.wait.c === px(149) + 1 && z.c.headline === a.c.headline && z.c.price.value === a.c.price.value && z.c.raw.d.seq.length === a.c.raw.d.seq.length);
  const now = T(next, 23), prev = C.build(z.r.draft, now), down = run({ over: { now }, edit: addY(Math.round(px(149) * 0.91 * 10) / 10) }), td = C.build(down.r.draft, now);
  ok('先試算：另外算一張，用到 Yahoo 那天，正式那張不動', !prev.pending && prev.raw.d.last.day === next && z.c.raw.d.last.day === D && a.r.draft === null);
  ok('先試算：跟官方公布同一個收盤的結果一樣', (() => { const o = run({ D: next, over: { now }, edit: (b, q) => { addY(px(149) + 1)(b, q); Object.assign(b.list[0], { HighestPrice: String(px(149) + 2), LowestPrice: String(px(149)), ClosingPrice: String(px(149) + 1) }); } }); return !o.c.pending && o.c.headline === prev.headline && o.c.chips.d1[0] === prev.chips.d1[0]; })());
  ok('先試算：大跌時正式那張不變、試算那張看得到新收盤', down.c.headline === a.c.headline && !td.pending && td.price.value < down.c.price.value); }
ok('還沒公布那天 Yahoo 跳超過一成：待核', run({ over: { now: T(next, 23) }, edit: addY(Math.round(px(149) * 1.3)) }).c.pending);
ok('日期格式', L.roc('1151221') === '2026-12-21' && L.roc('115/12/21') === '2026-12-21' && L.roc('20261221') === '');
const d = require('./data.js'); ok('休市日都是平日、有排序', d.closed.every((y, i) => new Date(y).getUTCDay() % 6 && (!i || y > d.closed[i - 1])));
const fs = require('fs'), app = fs.readFileSync(__dirname + '/app.js', 'utf8'); ok('頁面不讀密碼、持股，也不寫遠端', !/warKey|X-Key|\/swing|\/orders|\/radar|method:|POST/.test(app));
console.log(`診斷卡試用版：${n} 項，錯誤 ${bad} 項`); process.exitCode = bad ? 1 : 0;
