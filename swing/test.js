/*
 * 減資、股票分割的測試：node swing/test.js
 * test-data/halts.json 是 Yahoo 當時真的給過的日線（中華電、台灣大減資，瑞儀減資，6949 一股拆二十股）。
 * 減資、分割的日期和比例也是 Yahoo 的紀錄（日期是停牌第一天）。
 * 每個案例都假裝「停牌前買進」，再一天一天往後算停損，檢查有沒有被假的下跌誤判。
 */
'use strict';
const assert = require('assert');
const { parseDaily, updatePos, ymd } = require('./scan.js');
const D = require('./test-data/halts.json');
const TS = d => Date.parse(d + 'T09:00:00+08:00') / 1000;

// 只給到 day 為止的資料，就像那天收盤後掃描
function yahoo(name, day, splits = []) {
  const x = D[name], n = x.t.filter(t => ymd(t * 1000) <= day).length, cut = a => a.slice(0, n);
  const ev = {};
  for (const [d, a, b] of splits) if (d <= day) ev[TS(d)] = { date: TS(d), numerator: a, denominator: b };
  return { timestamp: cut(x.t), events: { splits: ev }, indicators: { quote: [{ open: cut(x.o), high: cut(x.h), low: cut(x.l), close: cut(x.c), volume: cut(x.v) }], adjclose: [{ adjclose: cut(x.a) }] } };
}
const days = (name, from, to) => D[name].t.map(t => ymd(t * 1000)).filter(d => d >= from && d <= to);
let n = 0;
const ok = (name, f) => { f(); n++; console.log('✓', name); };

ok('中華電 2011 減資：停牌到復牌都不會誤判跌破停損', () => {
  // Yahoo 的舊價 91.375 是換算過的，當時真正的價格是 × 0.8
  const p = { id: 'a', code: '2412', date: '2011-01-04', price: 73.3, A: 1.5 };   // 這次減資每股退 2 元現金，Yahoo 沒記成股利，所以 ATR 給寬一點，只驗假跌
  for (const d of days('2412-2011', '2011-01-04', '2011-01-28')) {
    const u = updatePos(p, parseDaily(yahoo('2412-2011', d, [['2011-01-07', 0.8, 1]])));
    if (d >= '2011-01-25') assert(!u.err && u.lastDate === d, d + ' ' + JSON.stringify(u));
    assert(!u.broke, d + ' 誤判跌破 ' + JSON.stringify(u));
  }
  const u = updatePos(p, parseDaily(yahoo('2412-2011', '2011-01-28', [['2011-01-07', 0.8, 1]])));
  assert(Math.abs(u.pnlPct) < 5, '損益不該出現減資造成的假獲利：' + u.pnlPct);
});

ok('台灣大 2011 減資：停牌到復牌都不會誤判跌破停損', () => {
  const p = { id: 'b', code: '3045', date: '2011-09-26', price: 74.9, A: 1.6 };
  for (const d of days('3045-2011', '2011-09-26', '2011-10-17')) {
    const u = updatePos(p, parseDaily(yahoo('3045-2011', d, [['2011-09-27', 0.9, 1]])));
    assert(!u.broke, d + ' 誤判跌破 ' + JSON.stringify(u));
  }
});

ok('瑞儀 2026 減資：買進價、ATR、停損線一起換算', () => {
  const S = [['2026-08-13', 750, 1000]], p = { id: 'c', code: '6176', date: '2026-08-11', price: 81.7, A: 2.4 };
  const u = updatePos(p, parseDaily(yahoo('6176-2026', '2026-08-24', S)));
  assert(!u.err && Math.abs(u.adj - 4 / 3) < 0.05, JSON.stringify(u));
  const v = updatePos({ ...p, stop: 78, adj: 0.977 }, parseDaily(yahoo('6176-2026', '2026-08-24', S)));   // 減資前存的停損線 78
  assert(v.stop >= 78 * u.adj / 0.977 - 0.01 && v.stop < 78 * u.adj / 0.977 + 0.6 || v.stop === u.stop, JSON.stringify(v));
  assert(/停牌中/.test(updatePos(p, parseDaily(yahoo('6176-2026', '2026-08-20', S))).err));
  assert(Math.abs(u.initStop - (81.7 - 2.5 * 2.4) * u.adj) < 0.6, JSON.stringify(u));
});

ok('一股拆二十股、Yahoo 沒換算舊價：有分割紀錄就補換算', () => {
  const p = { id: 'd', code: '6949', date: '2026-08-26', price: 1490, A: 60 };
  const u = updatePos(p, parseDaily(yahoo('6949-2026', '2026-09-07', [['2026-08-27', 20000, 1000]])));
  assert(!u.err && Math.abs(u.adj - 0.05) < 1e-6 && u.stop < 74.5, JSON.stringify(u));
});

ok('一股拆二十股、連分割紀錄都沒有：不亂喊跌破，改成請人確認', () => {
  const p = { id: 'e', code: '6949', date: '2026-08-26', price: 1490, A: 60 };
  for (const d of days('6949-2026', '2026-08-26', '2026-09-15')) assert(!updatePos(p, parseDaily(yahoo('6949-2026', d))).broke, d);
  assert(/減資或分割/.test(updatePos(p, parseDaily(yahoo('6949-2026', '2026-09-15'))).err));
});

ok('真的跌破停損時照樣會通知', () => {
  const p = { id: 'f', code: '6176', date: '2026-08-11', price: 81.7, A: 2.4 };
  const hit = days('6176-2026', '2026-08-24', '2026-09-30').some(d => updatePos(p, parseDaily(yahoo('6176-2026', d, [['2026-08-13', 750, 1000]]))).broke);
  assert(hit);
});

console.log(`${n} 項全部通過`);
