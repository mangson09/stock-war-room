/*
 * 7 檔持股的 15 分＋1 小時短線回測
 * 15 分 K：有 FUGLE_KEY（GitHub Secret）就用富果抓約 1 年；沒有就用 Yahoo（只有約 60 天）
 * 1 小時 K：Yahoo（約 2 年，跟面板一樣）
 * 輸出 backtest/output/intraday.json、intraday.md
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('./engine');

const STOCKS = [['2472', '立隆電', 'TW'], ['2449', '京元電子', 'TW'], ['2344', '華邦電', 'TW'], ['2351', '順德', 'TW'],
  ['6451', '訊芯-KY', 'TW'], ['3363', '上詮', 'TWO'], ['4991', '環宇-KY', 'TWO']];
const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const TW_OFFSET = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };

function barStart(ms, tfMin) {
  const d = new Date(ms + TW_OFFSET);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW_OFFSET;
  let m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m >= 810) m = 809;
  if (m < 540) m = 540;
  return day + (540 + Math.floor((m - 540) / tfMin) * tfMin) * 60000;
}
function push(bars, t, o, h, l, c) {
  const p = bars[bars.length - 1];
  if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; }
  else if (!p || t > p.t) bars.push({ t, o, h, l, c });
}
async function getJson(url, headers = {}) {
  let last;
  for (let k = 0; k < 3; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; await sleep(2000 * (k + 1)); }
  }
  throw last;
}
async function yahoo(sym, interval, range, tfMin) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=${interval}&range=${range}&includePrePost=false`;
  let j;
  try { j = await getJson(u); } catch (e) { j = await getJson(PROXY + '/?url=' + encodeURIComponent(u)); }
  const r = j.chart.result[0], q = r.indicators.quote[0], bars = [];
  r.timestamp.forEach((ts, i) => { if (q.close[i] == null || q.open[i] == null) return; push(bars, barStart(ts * 1000, tfMin), q.open[i], q.high[i], q.low[i], q.close[i]); });
  return bars;
}
// 富果：單次查詢要小於 1 年，所以切成半年一段
async function fugle(code, tfMin, fromDate) {
  const bars = [], rows = [];
  let a = new Date(fromDate);
  const now = new Date();
  while (a < now) {
    const b = new Date(Math.min(now, a.getTime() + 180 * 86400e3));
    const u = `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=${tfMin}&from=${a.toISOString().slice(0, 10)}&to=${b.toISOString().slice(0, 10)}`;
    try { const j = await getJson(u, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); }
    catch (e) { if (!/404/.test(String(e))) throw e; }
    a = new Date(b.getTime() + 86400e3);
    await sleep(1200);
  }
  rows.map(d => ({ ...d, ms: Date.parse(d.date) })).sort((x, y) => x.ms - y.ms)
    .forEach(d => push(bars, barStart(d.ms, tfMin), d.open, d.high, d.low, d.close));
  return bars;
}

const VARIANTS = {
  N1: { label: '1 小時「這一根」剛翻多', within: 1 },
  N3: { label: '1 小時翻多後 3 根以內', within: 3 },
  N5: { label: '1 小時翻多後 5 根以內', within: 5 },
  N10: { label: '1 小時翻多後 10 根以內（約 2 天）', within: 10 },
  N20: { label: '1 小時翻多後 20 根以內（約 4 天）', within: 20 },
  SYNC: { label: '1 小時和 15 分先後翻多（相差 20 根 15 分 K 以內，誰先翻都可以）', sync: 20 },
  ANY: { label: '1 小時只要是多就好', within: Infinity },
};

(async () => {
  const source = KEY ? '富果（約 1 年）' : 'Yahoo（約 60 天）';
  const out = { generated: new Date().toISOString(), source, variants: VARIANTS, stocks: [] };
  // 15 分要先暖機 400 根（約 23 個交易日），所以多抓 2 個月
  const from = new Date(Date.now() - (365 + 60) * 86400e3);
  for (const [code, name, ex] of STOCKS) {
    const rec = { code, name };
    try {
      const h1 = await yahoo(`${code}.${ex}`, '60m', '730d', 60);
      const m15 = KEY ? await fugle(code, 15, from) : await yahoo(`${code}.${ex}`, '15m', '60d', 15);
      rec.m15Bars = m15.length; rec.h1Bars = h1.length;
      rec.res = {};
      for (const [k, v] of Object.entries(VARIANTS)) { rec.res[k] = E.runIntraday(m15, h1, v); rec.res[k].stats = E.stats(rec.res[k].trades); }
      const r0 = rec.res.ANY;
      const f = m15.find(b => b.t >= r0.from);
      rec.bh = f ? E.netReturn(f.c, [{ px: m15[m15.length - 1].c, w: 1 }]) : null;
      console.log(code, name, source, '15分', m15.length, '根', Object.entries(rec.res).map(([k, r]) => `${k}:${r.trades.length}`).join(' '));
    } catch (e) { rec.error = String(e.message || e); console.log(code, '失敗', rec.error); }
    out.stocks.push(rec);
    await sleep(800);
  }
  const ok = out.stocks.filter(s => !s.error);
  out.summary = {};
  for (const k of Object.keys(VARIANTS)) {
    const T = ok.flatMap(s => s.res[k].trades);
    out.summary[k] = E.stats(T);
    out.summary[k].sameDayShare = T.length ? T.filter(t => t.sameDay).length / T.length : null;
    out.summary[k].avgBars = T.length ? T.reduce((a, t) => a + t.bars, 0) / T.length : null;
    const dd = ok.map(s => s.res[k].stats.maxDrawdown).sort((a, b) => a - b);
    out.summary[k].maxDrawdown = dd[Math.floor(dd.length / 2)];
  }
  const pct = v => v == null ? '—' : (v * 100).toFixed(2) + '%';
  const d = ms => new Date(ms + TW_OFFSET).toISOString().slice(0, 10);
  let md = `# 15 分＋1 小時短線回測（${out.generated}，15 分資料：${source}）\n\n| 玩法 | 交易數 | 勝率 | 平均賺 | 平均賠 | 每筆平均 | 獲利因子 | 最大回撤(中位數) | 當天出場比例 | 平均抱幾根15分K |\n|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const [k, v] of Object.entries(VARIANTS)) { const s = out.summary[k];
    md += `| ${k} ${v.label} | ${s.n} | ${pct(s.winRate)} | ${pct(s.avgWin)} | ${pct(s.avgLoss)} | ${pct(s.expectancy)} | ${s.profitFactor == null ? '—' : s.profitFactor.toFixed(2)} | ${pct(s.maxDrawdown)} | ${pct(s.sameDayShare)} | ${s.avgBars == null ? '—' : s.avgBars.toFixed(1)} |\n`; }
  for (const k of Object.keys(VARIANTS)) {
    md += `\n## 各股 ${k}\n\n| 股票 | 期間 | 交易數 | 勝率 | 每筆平均 | 獲利因子 | 累積報酬 | 最大回撤 | 同期買進持有 |\n|---|---|---|---|---|---|---|---|---|\n`;
    ok.forEach(s => { const r = s.res[k], st = r.stats;
      md += `| ${s.code} ${s.name} | ${d(r.from)}~${d(r.to)} | ${st.n} | ${pct(st.winRate)} | ${pct(st.expectancy)} | ${st.profitFactor == null ? '—' : st.profitFactor === Infinity ? '∞' : st.profitFactor.toFixed(2)} | ${pct(st.totalCompound)} | ${pct(st.maxDrawdown)} | ${pct(s.bh)} |\n`; });
  }
  const dir = path.join(__dirname, 'output');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'intraday.json'), JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(dir, 'intraday.md'), md);
  console.log('完成：intraday.md');
})();
