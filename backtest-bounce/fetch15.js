/*
 * 抓富果歷史 15 分 K（2023-05 起，原始價），一檔存一個檔案；已經有的不重抓。
 * 用法：FUGLE_KEY=... node fetch15.js <代號 json> <輸出資料夾>
 * 富果資料只能個人使用：只存到不公開的草稿版本，不放進分支；記錄檔只印檔數，不印代號。
 */
'use strict';
const fs = require('fs'), path = require('path');
const [, , LIST, DIR] = process.argv, KEY = (process.env.FUGLE_KEY || '').trim();
// 每次查詢不能超過 1 年
const SPANS = [['2023-05-01', '2024-04-20'], ['2024-04-21', '2025-04-10'], ['2025-04-11', '2026-03-31'], ['2026-04-01', '2026-12-22']];
const GAP = 1050; // 每分鐘上限 60 次
const sleep = ms => new Promise(r => setTimeout(r, ms));
let next = 0;
async function span(code, [a, b]) {
  let last;
  for (let k = 0; k < 4; k++) {
    await sleep(Math.max(0, next - Date.now())); next = Date.now() + GAP;
    try {
      const r = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=15&from=${a}&to=${b}`, { headers: { 'X-API-KEY': KEY }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return [];
      if (r.status === 429) { await sleep(20000); throw new Error('HTTP 429'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()).data || [];
    } catch (e) { last = e; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const codes = JSON.parse(fs.readFileSync(LIST, 'utf8')), errs = {};
  let ok = 0, empty = 0, fail = 0, bars = 0;
  for (const [i, c] of codes.entries()) {
    const f = path.join(DIR, c + '.json');
    if (fs.existsSync(f)) { ok++; continue; }
    try {
      const rows = []; for (const s of SPANS) rows.push(...await span(c, s));
      const out = rows.map(d => [Date.parse(d.date), d.open, d.high, d.low, d.close, d.volume || 0]).sort((x, y) => x[0] - y[0]);
      if (out.length) { ok++; bars += out.length; fs.writeFileSync(f, JSON.stringify(out)); } else empty++;
    } catch (e) { fail++; errs[e.message] = (errs[e.message] || 0) + 1; if (fail > 20 && fail > ok) throw new Error('失敗太多，停止：' + JSON.stringify(errs)); }
    if (i % 25 === 0) console.log(i + 1, '/', codes.length, 'ok', ok, '沒資料', empty, '失敗', fail, 'K 棒', bars);
  }
  console.log('完成', { ok, empty, fail, bars, errs });
})().catch(e => { console.error(e.message); process.exit(1); });
