// 抓當天收盤後的日線（全市場昨天量 300 張以上），再替今天漲 3%~8.5% 的股票抓 1 小時線
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const [dir, out] = process.argv.slice(2);
const files = fs.readdirSync(dir).sort();
const list = [];
for (const [k, sfx] of [['tse', '.TW'], ['otc', '.TWO']]) {
  const f = files.filter(x => x.endsWith(`-${k}.csv.gz`)).pop();
  for (const line of zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString().trim().split('\n').slice(1)) {
    const c = line.split(',');
    if (/^[1-9]\d{3}$/.test(c[0]) && +c[6] >= 300000) list.push({ code: c[0], name: c[1], yf: c[0] + sfx });
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(yf, interval, range) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?interval=${interval}&range=${range}&includePrePost=false`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      const j = await r.json(), x = j.chart.result[0], q = x.indicators.quote[0];
      return { meta: { p: x.meta.regularMarketPrice, t: x.meta.regularMarketTime, v: x.meta.regularMarketVolume, h: x.meta.regularMarketDayHigh, l: x.meta.regularMarketDayLow },
        bars: x.timestamp.map((t, n) => [t * 1000, q.open[n], q.high[n], q.low[n], q.close[n], q.volume[n]]).filter(b => b[4] != null) };
    } catch (e) { await sleep(1500 * (i + 1)); }
  }
  return null;
}
async function pool(a, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < a.length) await fn(a[i++]); })); }
(async () => {
  const D = {}, H = {}, miss = [];
  await pool(list, 8, async s => { const d = await get(s.yf, '1d', '2y'); d ? D[s.code] = { ...s, ...d } : miss.push(s.code); });
  const near = Object.values(D).filter(s => { const b = s.bars, n = b.length; const g = n > 1 ? b[n - 1][4] / b[n - 2][4] - 1 : 0; const u = b.slice(-20).reduce((z, x) => z + x[4] * x[5], 0) / 20; return n > 60 && u > 3e8; });
  await pool(near, 6, async s => { const h = await get(s.yf, '60m', '6mo'); h ? H[s.code] = h : miss.push(s.code + '/60m'); });
  for (const y of ['^TWII', '^TWOII', '^SOX', '^IXIC']) { D[y] = await get(y, '1d', '2y'); H[y] = await get(y, '60m', '1y'); }
  fs.writeFileSync(out, zlib.gzipSync(JSON.stringify({ at: new Date().toISOString(), miss, D, H })));
  console.log('日線', Object.keys(D).length, '1 小時', Object.keys(H).length, '缺', miss.length);
})();
