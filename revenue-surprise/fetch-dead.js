/* 公開資訊觀測站 2013 年以後的月營收彙總表會把已下市公司拿掉，這裡用 FinMind 補回來。
 * FinMind 不登入每小時上限 300 次，這裡總共不到 200 次。另抓 12 檔現存股當核對。 */
'use strict';
const fs = require('fs'), path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dead = fs.readFileSync(path.join(__dirname, 'dead-codes.txt'), 'utf8').trim().split(/\s+/);
const check = ['1101', '1301', '2002', '2303', '2317', '2330', '2603', '2881', '3008', '5347', '6488', '8069'];
(async () => {
  const out = {}, fail = [];
  for (const c of [...dead, ...check]) {
    let ok = false;
    for (let k = 0; k < 4 && !ok; k++) {
      try {
        const r = await fetch(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=${c}&start_date=2010-01-01`, { signal: AbortSignal.timeout(30000) });
        const j = await r.json();
        if (r.status !== 200 || !Array.isArray(j.data)) throw new Error(r.status + ' ' + j.msg);
        out[c] = j.data.map(x => [x.revenue_year, x.revenue_month, x.revenue]); ok = true;
      } catch (e) { console.log(c, e.message); await sleep(20000 * (k + 1)); }
    }
    if (!ok) fail.push(c);
    await sleep(1500);
  }
  fs.writeFileSync(path.join(__dirname, 'dead-rev.json'), JSON.stringify({ made: new Date().toISOString(), fail, out }));
  console.log('完成', Object.keys(out).length, '空的', Object.entries(out).filter(x => !x[1].length).length, '失敗', fail.join(' '));
})();
