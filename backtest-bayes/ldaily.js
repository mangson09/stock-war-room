/* 匯出 2004 起還原日線（含已下市）給 daily.py。R14DATA=第二包位置 node ldaily.js <研究分支> <輸出> */
const path = require('path'), fs = require('fs'); const [, , ROOT, OUT] = process.argv;
const { load, ymd } = require(path.join(ROOT, 'round12/data.js')), U = require(path.join(ROOT, 'round14/univ.js'));
const w = fs.createWriteStream(OUT); let n = 0;
for (const X of U.loadAll(load()).U.U3) { const b = X.bars.filter(b => b.t >= Date.parse('2003-06-01')); if (b.length < 300) continue; n++; w.write(JSON.stringify({ code: X.code, name: X.name, b: b.map(b => [ymd(b.t), b.o, b.h, b.l, b.c, b.val]) }) + '\n'); }
w.end(() => console.log('日線股票', n));
