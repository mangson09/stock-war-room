// 即時報價：大盤＋成交值前 400 名，每次問 40 檔
const fs = require('fs');
const L = ['tse_t00.tw', 'otc_o00.tw', ...JSON.parse(fs.readFileSync(__dirname + '/list.json'))];
(async () => {
  const o = { at: new Date().toISOString(), q: [], err: [] };
  for (let i = 0; i < L.length; i += 40) {
    const u = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp?json=1&delay=0&ex_ch=' + encodeURIComponent(L.slice(i, i + 40).join('|'));
    for (let k = 0; k < 3; k++) try { const j = await (await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) })).json(); o.q.push(...j.msgArray); break; } catch (e) { o.err.push(i + String(e)); await new Promise(r => setTimeout(r, 1000)); }
    await new Promise(r => setTimeout(r, 500));
  }
  fs.writeFileSync('quotes.json', JSON.stringify(o)); console.log(o.q.length, o.err);
})();
