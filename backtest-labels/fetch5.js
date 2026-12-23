/* 抓缺少的富果 5 分 K。刻意放慢（每 2.2 秒一次），避免吃掉戰情室盤中即時報價的額度。
 * 用法：node fetch5.js need.json cand|risk 輸出資料夾 ；cand 會多抓加權指數與 0050 整年 */
'use strict';
const fs = require('fs'), path = require('path');
const [, , needF, kind, out] = process.argv, KEY = (process.env.FUGLE_KEY || '').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const need = JSON.parse(fs.readFileSync(needF))[kind], jobs = [];
  if (kind === 'cand') for (const c of ['IX0001', '0050']) for (let a = '2025-12-15'; a < '2026-12-22'; a = add(a, 171)) jobs.push([c, a, [add(a, 170), '2026-12-22'].sort()[0]]);
  for (const [c, l] of Object.entries(need)) for (let i = 0; i < l.length;) { const a = l[i]; let j = i; while (j + 1 < l.length && l[j + 1] <= add(a, 165)) j++; jobs.push([c, a, l[j]]); i = j + 1; }
  console.log(kind, '要抓', jobs.length, '次'); let ok = 0, bad = 0, done = 0;
  for (const [c, a, b] of jobs) {
    const f = path.join(out, `${c}_${a}_${b}.json`); done++; if (fs.existsSync(f)) continue;
    let err;
    for (let k = 0; k < 4; k++) {
      await sleep(2200);
      try {
        const r = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${c}?timeframe=5&from=${a}&to=${b}`, { headers: { 'X-API-KEY': KEY }, signal: AbortSignal.timeout(30000) });
        if (r.status === 404) { fs.writeFileSync(f, '[]'); err = null; bad++; break; }
        if (!r.ok) { if (r.status === 429) await sleep(30000); throw new Error('HTTP ' + r.status); }
        const j = await r.json();
        fs.writeFileSync(f, JSON.stringify((j.data || []).map(d => [Date.parse(d.date), d.open, d.high, d.low, d.close, d.volume || 0]).sort((x, y) => x[0] - y[0]))); err = null; ok++; break;
      } catch (e) { err = e; }
    }
    if (err) { bad++; console.log('失敗', err.message); }
    if (done % 100 === 0) console.log(done, '/', jobs.length);
  }
  console.log('完成', ok, '沒資料或失敗', bad);
})();
