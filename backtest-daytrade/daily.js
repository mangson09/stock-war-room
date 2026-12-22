/* 產生 prep.py 要的 daily.json（還原日線、每日成交金額前 200 名）和 twii.json。
 * 用法：node daily.js <研究分支資料夾> <15 分 K 資料夾> <輸出資料夾>，環境變數 R14DATA = 第二包解開的位置 */
'use strict';
const fs = require('fs'), path = require('path');
const [, , ROOT, M15, OUT] = process.argv;
const { load, toBars, patch } = require(path.join(ROOT, 'round12/data.js')), U = require(path.join(ROOT, 'round14/univ.js'));
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10), T0 = Date.parse('2022-06-01T00:00:00+08:00'), T1 = Date.parse('2023-08-15T00:00:00+08:00');
const want = new Set(fs.readdirSync(M15).map(f => f.slice(0, 4))), snap = load(), days = {}, codes = {};
for (const X of U.loadAll(snap).U.U3) {
  let s = 0;
  X.bars.forEach((b, i) => { s += b.val; if (i >= 20) s -= X.bars[i - 20].val; if (i >= 19 && b.t >= T1) (days[ymd(b.t)] ||= []).push([s / 20, X.code]); });
  if (want.has(X.code)) codes[X.code] = { name: X.name, bars: X.bars.filter(b => b.t >= T0 - 500 * 864e5).map(b => [ymd(b.t), b.o, b.h, b.l, b.c]) };
}
const top = {}; for (const d in days) top[d] = days[d].sort((a, b) => b[0] - a[0]).slice(0, 200).map(x => x[1]);
fs.writeFileSync(OUT + '/daily.json', JSON.stringify({ codes, top }));
const P = patch(), ex = new Set(P.extra), m = {}; for (const b of toBars(snap.px['^TWII'])) if (!ex.has(ymd(b.t))) m[ymd(b.t)] = [b.o, b.h, b.l, b.c];
for (const d in P.add) m[d] = P.add[d];
fs.writeFileSync(OUT + '/twii.json', JSON.stringify(Object.keys(m).sort().filter(d => d >= '2018').map(d => [d, ...m[d]])));
console.log('股票', Object.keys(codes).length, '交易日', Object.keys(top).length);
