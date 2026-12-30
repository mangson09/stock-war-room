/*
 * 用歷史資料重播，核對抓到的買點和回測報告一致。用法：
 *   node --max-old-space-size=12000 panic/replay.js <日線.jsonl> <加權指數.json>
 * 日線每行 {code,name,b:[[日期,開,高,低,收,金額,原始收盤]]}；加權指數 [[日期,開,高,低,收]]。檔案不放進公開的 repo
 */
'use strict';
const fs = require('fs'), R = require('./rules.js');
const [, , LD, TW] = process.argv, T = d => Date.parse(d + 'T00:00:00+08:00');
const A = require('assert');
const M = JSON.parse(fs.readFileSync(TW)).map(x => ({ t: T(x[0]), h: x[2], c: x[4] }));
const S = [], dec = new (require('util').TextDecoder)();
{ const buf = fs.readFileSync(LD); let p = 0; for (let k = 0; k < buf.length; k++) if (buf[k] === 10) { const X = JSON.parse(dec.decode(buf.subarray(p, k))); p = k + 1; S.push({ code: X.code, name: X.name, bars: X.b.map(b => ({ t: T(b[0]), o: b[1], h: b[2], l: b[3], c: b[4], val: b[5], raw: b[6] })) }); } }
const mkt = R.marketDrop(M), top = R.topSets(S), COST = 0.0041, all = [];
// 報告的出場：+5% 全賣；收盤跌破 −20% 隔天開盤賣；最多 40 個交易日。mode 0 = 站上那天收盤買，1 = 隔天開盤買
function exit(B, e, mode) {
  const s = e + 1, b = mode ? (B[s] || {}).o : B[e].c; if (!b) return null;
  let pend = false;
  for (let j = s; j < B.length; j++) {
    if (pend) return B[j].o / b - 1 - COST;
    if (B[j].h > b * 1.05) return Math.max(b * 1.05, mode && j === s ? 0 : B[j].o) / b - 1 - COST;
    if (j - (mode ? s : e) >= 40 || j === B.length - 1) return B[j].c / b - 1 - COST;
    pend = B[j].c < b * 0.8;
  }
  return null;
}
for (const X of S) for (const g of R.signals(X.code, X.bars, mkt, top, '2005-01-01')) all.push({ ...g, name: X.name, X });
const buy = all.filter(g => g.state === 'buy').map(g => ({ ...g, r: exit(g.X.bars, g.e, 0), r1: exit(g.X.bars, g.e, 1) })).filter(g => g.r != null);
const st = L => `${L.length} 次，收盤買勝率 ${(L.filter(g => g.r > 0).length / L.length * 100).toFixed(1)}% 平均 ${(L.reduce((a, g) => a + g.r, 0) / L.length * 100).toFixed(2)}%；隔天開盤買勝率 ${(L.filter(g => g.r1 > 0).length / L.length * 100).toFixed(1)}% 平均 ${(L.reduce((a, g) => a + g.r1, 0) / L.length * 100).toFixed(2)}%`;
console.log('恐慌日', all.length, '買點', buy.length);
console.log('2005–2014', st(buy.filter(g => g.day < '2015'))); console.log('2015–2026', st(buy.filter(g => g.day >= '2015')));
const yr = {}; buy.forEach(g => { yr[g.day.slice(0, 4)] = (yr[g.day.slice(0, 4)] || 0) + 1; }); console.log(JSON.stringify(yr));
for (const g of buy.filter(g => g.day >= '2025').sort((a, b) => a.buyDay + a.code < b.buyDay + b.code ? -1 : 1)) console.log(g.day, g.buyDay, g.code, g.name, '收', +g.X.bars[g.e].c.toFixed(2), '淨', (g.r * 100).toFixed(1) + '%');
// 每天只看得到當天以前的資料時，會不會抓到一樣的買點（不能偷看未來）
let same = 0, late = 0; for (const g of buy) { const cut = R.signals(g.code, g.X.bars.slice(0, g.e + 1), mkt, top, '2005-01-01').find(x => x.i === g.i); (cut && cut.state === 'buy' && cut.e === g.e) ? same++ : late++; }
console.log('只用當天以前的資料，買點相同', same, '不同', late); A.equal(late, 0);
// 回測事後排除了「之後 61 天內出現壞資料」的股票，當時不會知道，所以實際會多通知幾次
const ex = []; for (const X of S) { const f = new Set(buf_(X.code)); for (const g of R.signals(X.code, X.bars, mkt, top, '2005-01-01', 5)) if (g.state === 'buy' && !f.has(g.e)) ex.push(`${X.code} ${X.name} ${g.buyDay}`); }
function buf_(c) { return buy.filter(g => g.code === c).map(g => g.e); }
console.log('當時會多通知', ex.length, ex.join('、'));
