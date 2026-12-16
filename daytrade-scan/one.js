'use strict';
// 單檔快速分析：富果即時報價＋今天 5 分 K（隔日衝判讀）＋ Yahoo 日線/1 小時 Target Trend
const fs = require('fs'), path = require('path');
const DT = require('../dt.js'), TT = require('../tt.js');
const KEY = (process.env.FUGLE_KEY || '').trim(), CODE = process.env.CODE || '6277';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const fj = async p => (await fetch('https://api.fugle.tw/marketdata/v1.0/stock/' + p, { headers: { 'X-API-KEY': KEY } })).json();
async function yahoo(sym, interval, range) {
  const j = await (await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}`, { headers: UA })).json();
  const r = j.chart.result[0], q = r.indicators.quote[0];
  return r.timestamp.map((t, i) => ({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] })).filter(b => b.c != null);
}
(async () => {
  const out = {};
  const q = await fj(`intraday/quote/${CODE}`);
  out.quote = { name: q.name, prev: q.previousClose, open: q.openPrice, high: q.highPrice, low: q.lowPrice, last: q.lastPrice || q.closePrice, pct: q.changePercent, avg: q.avgPrice, vol: q.total && q.total.tradeVolume, market: q.market, at: q.lastUpdated };
  const c = await fj(`intraday/candles/${CODE}?timeframe=5`);
  out.m5 = (c.data || []).map(d => [d.date.slice(11, 16), d.open, d.high, d.low, d.close, d.volume]);
  const sfx = q.market === 'TPEx' || q.market === 'OTC' ? 'TWO' : 'TW';
  for (const [k, iv, rg] of [['d1', '1d', '5y'], ['h1', '60m', '1y']]) {
    try {
      const b = await yahoo(`${CODE}.${sfx}`, iv, rg);
      const r = TT.targetTrend(b);
      out[k] = { last: b.slice(-6).map(x => [new Date(x.t + 8 * 3600e3).toISOString().slice(0, 16), x.o, x.h, x.l, x.c, x.v]), tt: JSON.parse(JSON.stringify(r, (kk, v) => Array.isArray(v) && v.length > 50 ? v.slice(-3) : v)) };
    } catch (e) { out[k] = { err: e.message }; }
  }
  try { const d = await yahoo(`${CODE}.${sfx}`, '1d', '3mo'); out.vol20 = d.slice(-21, -1).reduce((s, x) => s + x.v, 0) / 20 / 1000; out.hi60 = Math.max(...d.slice(-61, -1).map(x => x.h)); } catch (e) {}
  const dir = path.join(__dirname, 'output'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'one.json'), JSON.stringify(out, null, 1));
})();
