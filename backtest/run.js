/*
 * 戰情室回測：抓 Yahoo 歷史 K 線 → 用 engine.js 回測 → 輸出 output/results.json 與 output/summary.md
 * 在 GitHub Actions 上執行（.github/workflows/backtest.yml），也可以在自己電腦用 `node backtest/run.js` 跑
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('./engine');

const STOCKS = [
  // 你的持股
  ['2472', '立隆電', 'TW', 'hold'], ['2449', '京元電子', 'TW', 'hold'], ['2344', '華邦電', 'TW', 'hold'],
  ['2351', '順德', 'TW', 'hold'], ['6451', '訊芯-KY', 'TW', 'hold'], ['3363', '上詮', 'TWO', 'hold'], ['4991', '環宇-KY', 'TWO', 'hold'],
  // 權值股、成交熱門股
  ['2330', '台積電', 'TW'], ['2317', '鴻海', 'TW'], ['2454', '聯發科', 'TW'], ['2382', '廣達', 'TW'], ['3231', '緯創', 'TW'],
  ['2308', '台達電', 'TW'], ['2303', '聯電', 'TW'], ['3711', '日月光投控', 'TW'], ['2357', '華碩', 'TW'], ['3008', '大立光', 'TW'],
  ['2345', '智邦', 'TW'], ['6669', '緯穎', 'TW'], ['2881', '富邦金', 'TW'], ['2891', '中信金', 'TW'], ['2412', '中華電', 'TW'],
  ['2603', '長榮', 'TW'], ['1301', '台塑', 'TW'], ['2002', '中鋼', 'TW'], ['3034', '聯詠', 'TW'], ['2379', '瑞昱', 'TW'],
  ['3017', '奇鋐', 'TW'], ['2376', '技嘉', 'TW'], ['2301', '光寶科', 'TW'], ['2408', '南亞科', 'TW'], ['2337', '旺宏', 'TW'],
  ['5274', '信驊', 'TWO'], ['3529', '力旺', 'TWO'], ['8299', '群聯', 'TWO'], ['6488', '環球晶', 'TWO'], ['3105', '穩懋', 'TWO'],
].map(([code, name, ex, tag]) => ({ code, name, yf: `${code}.${ex}`, hold: tag === 'hold' }));

const PROXY = (process.env.TT_PROXY || 'https://stock-proxy.mangshin.workers.dev').replace(/\/+$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TW_OFFSET = 8 * 3600 * 1000;

// 跟 data.js 一樣的 K 棒對齊（13:30 收盤競價併入最後一根）
function barStart(ms, tfMin) {
  const d = new Date(ms + TW_OFFSET);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW_OFFSET;
  if (!tfMin) return day;
  let m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m >= 810) m = 809;
  if (m < 540) m = 540;
  return day + (540 + Math.floor((m - 540) / tfMin) * tfMin) * 60000;
}

// 日 K 合成週 K（週一開始，跟 TradingView 週線一樣）
function toWeekly(d) {
  const out = [];
  for (const b of d) {
    const dow = new Date(b.t + TW_OFFSET).getUTCDay();
    const wk = b.t - ((dow + 6) % 7) * 86400e3;
    const p = out[out.length - 1];
    if (p && p.t === wk) { p.h = Math.max(p.h, b.h); p.l = Math.min(p.l, b.l); p.c = b.c; }
    else out.push({ t: wk, o: b.o, h: b.h, l: b.l, c: b.c });
  }
  return out;
}

async function getJson(u) {
  const tries = [u, PROXY + '/?url=' + encodeURIComponent(u)];
  let last;
  for (let k = 0; k < 3; k++) {
    for (const url of tries) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { last = e; }
    }
    await sleep(3000 * (k + 1));
  }
  throw last;
}

async function yahoo(sym, interval, range, tfMin) {
  // range='all'：用 period1=0 抓上市以來全部（range=max 會被 Yahoo 自動降成粗的週期）
  const span = range === 'all' ? `period1=0&period2=${Math.floor(Date.now() / 1000)}` : `range=${range}`;
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&${span}&includePrePost=false`;
  const j = await getJson(u);
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
  const q = r.indicators.quote[0];
  const bars = [];
  r.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) return;
    const t = barStart(ts * 1000, tfMin);
    const prev = bars[bars.length - 1];
    if (prev && prev.t === t) { prev.h = Math.max(prev.h, h); prev.l = Math.min(prev.l, l); prev.c = c; }
    else if (!prev || t > prev.t) bars.push({ t, o, h, l, c });
  });
  return bars;
}

const BASE = {
  A: { label: '日線多＋1小時翻多進場，日線翻空才出場', exit1h: false, halfT1: false },
  B: { label: '同上，但 1 小時翻空就先出場', exit1h: true, halfT1: false },
  C: { label: 'A ＋ 碰到目標 1 先賣一半', exit1h: false, halfT1: true },
  D: { label: 'B ＋ 碰到目標 1 先賣一半', exit1h: true, halfT1: true },
};
// 每一種再加「週線不是空」（W）的版本
const VARIANTS = {};
for (const [k, v] of Object.entries(BASE)) { VARIANTS[k] = v; VARIANTS[k + 'W'] = { ...v, weekly: true, label: v.label + '＋週線不是空' }; }
const DAILY = { plain: { label: '日線翻多買／翻空賣' }, halfT1: { label: '＋碰到目標1先賣一半', halfT1: true } };
for (const [k, v] of Object.entries({ ...DAILY })) DAILY[k + 'W'] = { ...v, weekly: true, label: v.label + '＋週線不是空' };

(async () => {
  const out = { generated: new Date().toISOString(), variants: VARIANTS, dailyVariants: DAILY, stocks: [] };
  for (const s of STOCKS) {
    const rec = { code: s.code, name: s.name, hold: s.hold };
    try {
      const d10 = await yahoo(s.yf, '1d', '10y', 0); await sleep(800);
      const h1 = await yahoo(s.yf, '60m', '730d', 60); await sleep(800);
      // Yahoo 的週 K 只給約 6 年，不夠算 ATR(200)+200 均線（要 400 週），所以用「全部日 K」自己合成週 K
      const dMax = await yahoo(s.yf, '1d', 'all', 0); await sleep(800);
      const w1 = toWeekly(dMax);
      const gate = E.weeklyGate(w1);
      rec.weeklyBars = w1.length;
      rec.weeklyReadyFrom = (() => { const W = E.series(w1); const i = W.atrS.findIndex(v => v != null); return i >= 0 ? w1[i].t : null; })();
      rec.weeklyNow = E.series(w1).trend[w1.length - 1];
      rec.dailyBars = d10.length; rec.h1Bars = h1.length;
      rec.bh2y = null;
      rec.hourly = {};
      for (const [k, v] of Object.entries(VARIANTS)) rec.hourly[k] = E.runHourly(h1, d10, v.weekly ? { ...v, gate } : v);
      // 同期間買進持有的報酬（比較用）
      const from = rec.hourly.A.from;
      const firstD = d10.find(b => b.t >= E.dayOf(from));
      rec.bhHourlyPeriod = firstD ? E.netReturn(firstD.c, [{ px: d10[d10.length - 1].c, w: 1 }]) : null;
      rec.daily = {};
      for (const [k, v] of Object.entries(DAILY)) rec.daily[k] = E.runDaily(d10, v.weekly ? { ...v, gate } : v);
      const fd = d10.find(b => b.t >= rec.daily.plain.from);
      rec.bhDailyPeriod = fd ? E.netReturn(fd.c, [{ px: d10[d10.length - 1].c, w: 1 }]) : null;
      console.log(`${s.code} ${s.name}: 日線 ${d10.length} 根, 1小時 ${h1.length} 根, A 交易 ${rec.hourly.A.trades.length} 筆, 日線版 ${rec.daily.plain.trades.length} 筆`);
    } catch (e) {
      rec.error = String(e.message || e);
      console.log(`${s.code} ${s.name}: 失敗 ${rec.error}`);
    }
    out.stocks.push(rec);
  }
  const ok = out.stocks.filter(s => !s.error);
  out.summary = { hourly: {}, daily: {} };
  for (const k of Object.keys(VARIANTS)) {
    out.summary.hourly[k] = { all: E.stats(ok.flatMap(s => s.hourly[k].trades)), hold: E.stats(ok.filter(s => s.hold).flatMap(s => s.hourly[k].trades)) };
    ok.forEach(s => { s.hourly[k].stats = E.stats(s.hourly[k].trades); });
  }
  for (const k of Object.keys(DAILY)) {
    out.summary.daily[k] = { all: E.stats(ok.flatMap(s => s.daily[k].trades)), hold: E.stats(ok.filter(s => s.hold).flatMap(s => s.daily[k].trades)) };
    ok.forEach(s => { s.daily[k].stats = E.stats(s.daily[k].trades); });
  }
  // 全部股票的交易混在一起算「最大回撤」沒有意義（同時持有很多檔），改用各股最大回撤的中位數
  const med = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
  for (const k of Object.keys(VARIANTS)) {
    out.summary.hourly[k].all.maxDrawdown = med(ok.map(s => s.hourly[k].stats.maxDrawdown));
    out.summary.hourly[k].hold.maxDrawdown = med(ok.filter(s => s.hold).map(s => s.hourly[k].stats.maxDrawdown));
  }
  for (const k of Object.keys(DAILY)) {
    out.summary.daily[k].all.maxDrawdown = med(ok.map(s => s.daily[k].stats.maxDrawdown));
    out.summary.daily[k].hold.maxDrawdown = med(ok.filter(s => s.hold).map(s => s.daily[k].stats.maxDrawdown));
  }
  const dir = path.join(__dirname, 'output');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(dir, 'summary.md'), require('./summary')(out));
  console.log('完成：backtest/output/results.json、summary.md');
})();
