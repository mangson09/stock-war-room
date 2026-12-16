// 補充：網頁版「④ 掃描今天全市場強勢股」按鈕做的是同一件事；這兩支腳本是給 Claude 在雲端幫你代跑用的。
'use strict';
// 隔日衝快篩：Yahoo 今日漲幅排行（上市、上櫃各前 80）→ 富果即時報價（一檔一次）→ 漲 3%~9.5%、離高點 1% 內、站上均價
const fs = require('fs'), path = require('path');
const KEY = (process.env.FUGLE_KEY || '').trim();
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const list = [];
  for (const [ex, mkt] of [['TAI', 'tse'], ['TWO', 'otc']]) {
    const html = await (await fetch(`https://tw.stock.yahoo.com/rank/change-up?exchange=${ex}`, { headers: UA })).text();
    const re = /(\d{4})\.(TWO|TW)\b/g; const seen = []; let m;
    while ((m = re.exec(html))) if (/^[1-9]/.test(m[1]) && !seen.includes(m[1])) seen.push(m[1]);
    seen.slice(0, 85).forEach(code => list.push({ code, mkt }));
  }
  const rows = [];
  for (const s of list) {
    await sleep(1050);
    try {
      const r = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/intraday/quote/${s.code}`, { headers: { 'X-API-KEY': KEY } });
      const q = await r.json();
      const price = q.lastPrice || q.closePrice, pct = q.changePercent, hi = q.highPrice, avg = q.avgPrice;
      rows.push({ code: s.code, name: q.name, mkt: s.mkt, price, pct, hi, avg, vol: q.total && q.total.tradeVolume, ok: pct >= 3 && pct < 9.5 && price >= hi * 0.99 && price >= avg });
    } catch (e) { rows.push({ code: s.code, err: e.message }); }
  }
  const dir = path.join(__dirname, 'output'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'night.json'), JSON.stringify({ time: new Date().toISOString(), rows }, null, 1));
})();
