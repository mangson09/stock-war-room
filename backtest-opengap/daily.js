/* 用法：node daily.js <研究分支資料夾> <15分線資料夾> <輸出json>：日線還原價、每日 20 日均額前 200 名、加權指數 */
'use strict';
const fs = require('fs'), path = require('path');
const [, , ROOT, SRC, OUT] = process.argv;
const { load, toBars } = require(path.join(ROOT, 'round12/data.js')), U = require(path.join(ROOT, 'round14/univ.js'));
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const snap = load(), want = new Set(fs.readdirSync(SRC).map(f => f.slice(0, 4))), days = {}, codes = {};
for (const X of U.loadAll(snap).U.U3) {
  let sum = 0;
  X.bars.forEach((b, i) => { sum += b.val; if (i >= 20) sum -= X.bars[i - 20].val; const k = ymd(b.t); if (i >= 19 && k >= '2023-08-20') (days[k] ||= []).push([sum / 20, X.code]); });
  if (want.has(X.code)) codes[X.code] = { name: X.name, bars: X.bars.filter(b => ymd(b.t) >= '2021-06-01').map(b => [ymd(b.t), b.o, b.h, b.l, b.c, b.val]) };
}
const top = {}; for (const k in days) top[k] = days[k].sort((x, y) => y[0] - x[0]).slice(0, 200).map(x => x[1]);
fs.writeFileSync(OUT, JSON.stringify({ codes, top, twii: toBars(snap.px['^TWII']).map(b => [ymd(b.t), b.o, b.h, b.l, b.c]).filter(b => b[0] >= '2021-06-01') }));
console.log(Object.keys(codes).length, want.size, Object.keys(top).length);
