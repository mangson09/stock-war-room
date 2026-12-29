'use strict';
const A = require('assert'), L = require('./lib.js'), T = '2026-12-28';
const mk = (n, d = '1151228', f = x => x) => Array.from({ length: n }, (_, i) => f({ Date: d, Code: String(1101 + i), TradeVolume: '310000', ClosingPrice: '60.00' }, i));
let D = L.digest('tse', mk(900)); A.deepEqual([D.a.n, D.a.elig, D.a.dup], [900, 900, 0]); A.equal(L.listState('tse', D, T, 905).st, 'full');
A.equal(L.listState('tse', L.digest('tse', mk(900, '1151224')), T, 900).st, 'old');
A.equal(L.listState('tse', L.digest('tse', mk(850)), T, 900).st, 'part');            // 過 700 但比前一日少
A.equal(L.listState('tse', L.digest('tse', mk(900, '1151228', (r, i) => i ? r : { ...r, Date: '1151224' })), T).st, 'part');   // 日期混雜
D = L.digest('tse', mk(900, '1151228', (r, i) => i === 1 ? { ...r, Code: 1101 } : r)); A.deepEqual([D.a.n, D.a.dup, D.a.badType], [899, 1, 1]);   // 58-B2-3 的反例
D = L.digest('tse', mk(900, '1151228', (r, i) => i === 1 ? { ...r, Code: '1101', ClosingPrice: '61' } : r)); A.equal(D.a.conflict, 1);
A.equal(L.digest('tse', mk(900, '1151228', (r, i) => i ? r : { ...r, TradeVolume: [0] })).a.odd, 1);
A.equal(L.digest('tse', mk(900, '1151228', (r, i) => i ? r : { ...r, TradeVolume: '0', ClosingPrice: '' })).a.lowVol, 1);      // 停牌、沒成交不算看不懂
D = L.digest('tse', mk(900, '1151228', (r, i) => i ? r : { ...r, TradeVolume: '', ClosingPrice: '' })); A.deepEqual([D.a.blank, D.a.odd, L.listState('tse', D, T, 900).st], [1, 0, 'full']);      // 整列空白另外計
A.equal(L.digest('tse', mk(900, '1151228', (r, i) => i ? r : { ...r, TradeVolume: '' })).a.odd, 1);
A.throws(() => L.digest('tse', { stat: 'x' }));
A.deepEqual(L.diff(new Map([['1', { v: 1, c: 1 }], ['2', { v: 1, c: 1 }]]), new Map([['1', { v: 2, c: 1 }], ['3', { v: 1, c: 1 }]])), { add: 1, gone: 1, chg: 1, chgClose: 0 });
A.equal(L.diff(new Map([['1', { v: 1, c: 1 }]]), new Map([['1', { v: 1, c: 2 }]])).chgClose, 1);
const R = new Map([['1101', { v: 1e6, c: 20 }], ['1102', { v: 1e6, c: 30 }], ['1103', { v: 1e6, c: 40 }], ['1104', { v: 1, c: 40 }]]);
A.deepEqual(L.match({ '1101.TW': { d: T, c: 20, v: 1e6 }, '1102.TW': { d: '2026-12-24', c: 30, v: 1e6 }, '1103.TW': { d: T, c: 39.5, v: 9e5 } }, R, '.TW', T), { cmp: 3, sameDay: 2, closeOk: 1, volOk: 1, noBar: 0 });
const rs = [['a', false], ['b', null], ['c', true]].map(([at, v]) => ({ at, v }));
A.deepEqual(L.firstSeen(rs, r => r.v), { from: 'a', to: 'c', unknownBetween: ['b'] });
A.deepEqual(L.firstSeen(rs.slice(0, 2), r => r.v), { from: 'a', to: null, unknownBetween: ['b'] });
// 網站查詢頁
const wt = L.webRows('tse', { stat: 'OK', date: '20261228', tables: [{ title: '指數', fields: ['指數'], data: [['1']] }, { fields: ['證券代號', '證券名稱', '成交股數', '成交筆數', '收盤價'], data: [['1101', 'x', '1,310,000', '5', '60.00'], ['1102', 'y', '0', '0', '--']] }] });
D = L.digest('tse', wt); A.deepEqual([D.a.n, D.a.elig, D.a.lowVol, D.a.odd, Object.keys(D.dates)], [2, 1, 1, 0, ['2026-12-28']]);
D = L.digest('otc', L.webRows('otc', { date: '20261228', tables: [{ fields: ['代號', '名稱', '收盤 ', '成交股數  '], data: [['6101', 'x', '20.5', '310,000']] }] })); A.deepEqual([D.a.n, D.a.elig], [1, 1]);
A.deepEqual(L.webRows('tse', { stat: '很抱歉，沒有符合條件的資料!' }), []); A.equal(L.listState('tse', L.digest('tse', []), T).st, 'old');
A.throws(() => L.webRows('tse', { stat: 'OK', tables: [{ fields: ['別的'], data: [['1']] }] }));
// 保護網：Worker、POST、其他網站都擋
const g = require('./guard.js');
(async () => {
  for (const [u, o] of [['https://stock-proxy.mangshin.workers.dev/?url=x'], ['https://api.telegram.org/x'], ['https://openapi.twse.com.tw/x', { method: 'POST' }], ['http://openapi.twse.com.tw/x']]) await A.rejects(() => fetch(u, o), /觀測模式/);
  A.equal(g.sum(g.log).blocked.req, 4); console.log('觀測程式測試通過');
})().catch(e => { console.error(e); process.exit(1); });
