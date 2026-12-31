// 即時報價：每次問 5 檔，4 個一起問，最多 60 秒
const fs = require('fs');
const L = ['tse_t00.tw', 'otc_o00.tw', ...JSON.parse(fs.readFileSync(__dirname + '/list.json'))];
const o = { at: new Date().toISOString(), q: [], err: [] };
const save = () => { fs.writeFileSync('quotes.json', JSON.stringify(o)); console.log(o.q.length, o.err); };
(async () => {
  const B = []; for (let i = 0; i < L.length; i += 2) B.push(L.slice(i, i + 2));
  setTimeout(() => { save(); process.exit(0); }, 60000);
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (B.length) { const b = B.shift();
      for (let k = 0; k < 4; k++) try { const j = await (await fetch('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=' + b.join('|'), { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) })).json(); o.q.push(...j.msgArray); break; } catch (e) { o.err.push(b[0] + ' ' + String(e).slice(0, 80)); }
    }
  }));
  save(); process.exit(0);
})();
// 12/31 12:55
