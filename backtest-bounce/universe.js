/*
 * 找出要抓 15 分 K 的股票：2023-09 以後，任何一天曾經排進「20 日平均成交金額前 200 名」的股票（含已下市櫃）
 * 用法：node universe.js <研究分支資料夾> <輸出 json>
 * 只印檔數，不印代號。
 */
'use strict';
const fs = require('fs'), path = require('path');
const [, , ROOT, OUT] = process.argv;
const { load } = require(path.join(ROOT, 'round12/data.js')), U = require(path.join(ROOT, 'round14/univ.js'));
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const START = Date.parse('2023-09-01T00:00:00+08:00');
const days = new Map();
for (const X of U.loadAll(load()).U.U3) {
  let sum = 0;
  X.bars.forEach((b, i) => {
    sum += b.val; if (i >= 20) sum -= X.bars[i - 20].val;
    if (i < 19 || b.t < START) return;
    const k = ymd(b.t); if (!days.has(k)) days.set(k, []);
    days.get(k).push([sum / 20, X.code]);
  });
}
const codes = new Set();
for (const a of days.values()) a.sort((x, y) => y[0] - x[0]).slice(0, 200).forEach(x => codes.add(x[1]));
fs.writeFileSync(OUT, JSON.stringify([...codes].sort()));
console.log('交易日', days.size, '股票', codes.size);
