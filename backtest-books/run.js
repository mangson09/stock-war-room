/*
 * 波段＋當沖 一起回測（不改戰情室，只在 GitHub 主機上跑）
 * ------------------------------------------------------------
 * 期間：最近約 1 年。輸出 backtest-books/output/report.md、results.json
 *
 * 【當沖】照當沖頁的規則：
 *   每天盤前候選 = 前一天漲 3%~8%、收在當日高點 1.5% 內、量 ≥ 1,000 張，取成交金額前 25 名，再留「量 ≥ 前 4 天平均 1.5 倍」
 *   盤中 9:15~10:00 每根 5 分 K 收完跑一次 dt.js 的即時訊號（拉回量縮轉強／突破當日高點帶量／回測均價線站穩），
 *   第一次「可做多」就照 paper.js 的規則下模擬單：下一根開盤買、停損＝訊號停損、1 倍風險賣一半、2 倍風險全出、
 *   10:00 後跌破均價線出、13:00 一定出完。成本：當沖稅 0.15% ＋ 手續費。
 *   價格一律用富果歷史 5 分 K（原始成交價）。
 *
 * 【波段】照優質候選頁＋Worker 買進下單票：
 *   選股池 = 成交金額前 200 名（今天的名單）
 *   進場訊號（1 小時 K 收完時）：日線多（昨天收盤為準）＋ 1 小時多、1 小時翻多 10 根內、T1 還沒到、
 *     報酬風險比 ≥ 1.5（以 1 小時翻空價算）、離 20 日高點不在 2% 內、日線高點沒有連 3 天下降、加權 1 小時不是空
 *   下單：限價 ≤ (T1 + 1.5 × 日線翻空價) ÷ 2.5，有效到下一個交易日收盤；盤勢燈號紅燈不下單、黃燈風險減半
 *   出場：T1（1 小時訊號的第一目標）賣一半；日線收盤跌破日線翻空價全出；10 個交易日沒到 T1 → 第 10 天收盤出
 *   成本：手續費買賣各 0.1425% ＋ 證交稅 0.3%。價格用富果歷史日 K、60 分 K（原始成交價）。
 *
 * 帳戶模擬：每筆用固定風險（波段 1% × 燈號倍數、當沖 0.3%），把每筆的 R 換成帳戶 % 加起來；不設同時持股上限，另外列出最多同時幾檔。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');
const DT = require('../dt.js');
const PAPER = require('./paper.js');

const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const DAY = 86400e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const minOf = ms => { const d = new Date(ms + TW); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const OUT = path.join(__dirname, 'output');
const CACHE = path.join(__dirname, '.cache');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });
const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(x) ? x : null; };
const pct = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
const f2 = x => x == null || !isFinite(x) ? '-' : x.toFixed(2);

const TEST_DAYS = parseInt(process.env.TEST_DAYS, 10) || 250;
const SWING_N = parseInt(process.env.SWING_N, 10) || 200;
const SWING_FEE = 0.001425, SWING_TAX = 0.003;
const RISK = { swing: 1, day: 0.3 };

async function getJson(url, headers = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 4(0[0-4])/.test(String(e))) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) {
  try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); }
}

// ── 選股池（今天的名單） ──
async function universe() {
  const list = [];
  try {
    const twse = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    for (const r of twse) if (/^[1-9]\d{3}$/.test(r.Code) && num(r.TradeVolume) >= 500e3 && num(r.ClosingPrice) >= 10)
      list.push({ code: r.Code, name: r.Name, yf: r.Code + '.TW', mkt: 'tse', value: num(r.TradeValue) || 0 });
  } catch (e) { console.log('證交所清單失敗', e.message); }
  try {
    const tpex = await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    for (const r of tpex) {
      const vol = num(r.TradingShares) || 0;
      if (/^[1-9]\d{3}$/.test(r.SecuritiesCompanyCode) && vol >= 500e3 && num(r.Close) >= 10)
        list.push({ code: r.SecuritiesCompanyCode, name: r.CompanyName, yf: r.SecuritiesCompanyCode + '.TWO', mkt: 'otc', value: num(r.TransactionAmount) || 0 });
    }
  } catch (e) { console.log('櫃買清單失敗', e.message); }
  return list;
}

// ── Yahoo（選股用日 K、加權指數） ──
async function yahoo(yf, interval, range) {
  const f = path.join(CACHE, `y_${yf}_${interval}_${range}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?interval=${interval}&range=${range}&includePrePost=false`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0], bars = [];
  (r.timestamp || []).forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) return;
    const t = interval === '1d' ? dayOf(ts * 1000) : ts * 1000;
    const p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.v += q.volume[i] || 0; }
    else bars.push({ t, o, h, l, c, v: q.volume[i] || 0 });
  });
  fs.writeFileSync(f, JSON.stringify(bars));
  return bars;
}

// ── 富果歷史 K 線（原始成交價，快取） ──
let lastF = 0, fugleCalls = 0;
async function fugleHist(code, tf, from, to) {
  const f = path.join(CACHE, `f_${code}_${tf}_${ymd(from)}_${ymd(to)}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const rows = [];
  let a = from;
  while (a <= to) {
    const b = Math.min(to, a + 300 * DAY);
    const u = `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=${tf}&from=${ymd(a)}&to=${ymd(b)}`;
    const wait = lastF + 1050 - Date.now(); if (wait > 0) await sleep(wait); lastF = Date.now(); fugleCalls++;
    try { const j = await getJson(u, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); }
    catch (e) { if (!/404/.test(String(e))) console.log('富果', code, tf, e.message); }
    a = b + DAY;
  }
  const seen = new Set();
  const bars = rows.map(d => ({ t: tf === 'D' ? dayOf(Date.parse(d.date)) : Date.parse(d.date), o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume || 0 }))
    .filter(b => b.o > 0 && !seen.has(b.t) && seen.add(b.t)).sort((x, y) => x.t - y.t);
  fs.writeFileSync(f, JSON.stringify(bars));
  return bars;
}

// Target Trend 整條序列（一次算完，不用每根重算）
function ttSeries(bars, len = 10) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), len), sl = TT.sma(bars.map(b => b.l), len);
  const up = [], dn = [], trend = new Array(n).fill(0), sigIdx = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    up[i] = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null;
    dn[i] = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
  }
  let last = -1;
  for (let i = 1; i < n; i++) {
    const c = bars[i].c, pc = bars[i - 1].c;
    const cu = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
    const cd = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
    trend[i] = cu ? 1 : cd ? -1 : trend[i - 1];
    if (trend[i] !== trend[i - 1] && trend[i] !== 0) last = i;
    sigIdx[i] = last;
  }
  return { up, dn, trend, sigIdx, atr: atrS, ready: i => atrS[i] != null };
}

function statsOf(trades, key = 'net', rKey = 'rNet') {
  const v = trades.map(t => t[key]);
  const n = v.length;
  if (!n) return { n: 0 };
  const wins = v.filter(x => x > 0), loss = v.filter(x => x <= 0);
  const gw = wins.reduce((a, b) => a + b, 0), gl = -loss.reduce((a, b) => a + b, 0);
  let s = 0, worst = 0;
  for (const x of v) { s = x <= 0 ? s + 1 : 0; worst = Math.max(worst, s); }
  const sorted = [...v].sort((a, b) => a - b);
  return { n, win: wins.length / n * 100, avg: v.reduce((a, b) => a + b, 0) / n, med: sorted[Math.floor(n / 2)],
    avgWin: wins.length ? gw / wins.length : 0, avgLoss: loss.length ? -gl / loss.length : 0, pf: gl ? gw / gl : Infinity,
    maxLossStreak: worst, sumR: trades.reduce((a, t) => a + (t[rKey] || 0), 0) };
}
// 帳戶曲線：每筆在出場日把「R × 每筆風險%」加進帳戶（複利），算總報酬、最大回撤、每月
function equity(trades, riskOf) {
  const byDay = [...trades].sort((a, b) => a.exitDay - b.exitDay);
  let eq = 1, peak = 1, mdd = 0;
  const months = {};
  for (const t of byDay) {
    const g = t.rNet * riskOf(t) / 100;
    eq *= 1 + g; peak = Math.max(peak, eq); mdd = Math.max(mdd, 1 - eq / peak);
    const m = ymd(t.exitDay).slice(0, 7);
    months[m] = (months[m] || 1) * (1 + g);
  }
  return { total: (eq - 1) * 100, mdd: mdd * 100, months: Object.fromEntries(Object.entries(months).map(([m, x]) => [m, (x - 1) * 100])) };
}

(async () => {
  if (!KEY) { console.log('沒有 FUGLE_KEY，無法抓富果資料'); process.exit(1); }
  const uni = await universe();
  console.log('選股池', uni.length, '（上櫃', uni.filter(s => s.mkt === 'otc').length, '）');

  // 加權指數：日 K（燈號）＋ 60 分 K（1 小時濾網）
  const txD = await yahoo('^TWII', '1d', '5y');
  const tx60 = await yahoo('^TWII', '60m', '730d');
  const txDs = ttSeries(txD), txHs = ttSeries(tx60);
  const ma60 = TT.sma(txD.map(b => b.c), 60);
  const allDays = txD.map(b => b.t);
  const testDays = allDays.slice(-TEST_DAYS);
  const start = testDays[0], end = testDays[testDays.length - 1];
  const dIdx = new Map(allDays.map((t, i) => [t, i]));
  // 某一天開盤前（用前一天收盤）的盤勢燈號：綠 1、黃 0.5、紅 0
  const regime = day => {
    const i = dIdx.get(day) - 1;
    if (!(i >= 0) || ma60[i] == null || !txDs.trend[i]) return 0.5;
    const above = txD[i].c >= ma60[i], tr = txDs.trend[i];
    return tr === 1 && above ? 1 : tr === -1 && !above ? 0 : 0.5;
  };
  // 某個時間點「已收完」的加權 1 小時多空
  const tx60End = tx60.map(b => Math.min(b.t + 3600e3, dayOf(b.t) + 810 * 60e3));
  const idxH = ms => { let k = -1; for (let i = 0; i < tx60.length && tx60End[i] <= ms; i++) k = i; return k >= 0 ? txHs.trend[k] : 0; };
  console.log('測試期間', ymd(start), '～', ymd(end), '共', testDays.length, '天');

  // ═════════════ 當沖 ═════════════
  const daily = {};
  for (const s of uni) { try { daily[s.code] = await yahoo(s.yf, '1d', '2y'); } catch (e) { /* 略過 */ } await sleep(80); }
  const candByDay = {};
  for (const day of testDays) {
    const list = [];
    for (const s of uni) {
      const b = daily[s.code]; if (!b) continue;
      let i = -1; for (let k = b.length - 1; k >= 0; k--) if (b[k].t < day) { i = k; break; }
      if (i < 5) continue;
      const P = b[i], pc = b[i - 1].c, chg = (P.c / pc - 1) * 100;
      if (chg < 3 || chg >= 8 || P.c < P.h * 0.985 || P.v < 1e6 || P.c < 10) continue;
      const avg4 = b.slice(i - 4, i).reduce((a, x) => a + x.v, 0) / 4;
      list.push({ code: s.code, name: s.name, mkt: s.mkt, day, prevDay: P.t, chg, value: P.c * P.v, surge: avg4 ? P.v / avg4 : 0, yPrevClose: P.c });
    }
    candByDay[day] = list.sort((a, b) => b.value - a.value).slice(0, 25).filter(c => c.surge >= 1.5);
  }
  const need = new Map();
  for (const list of Object.values(candByDay)) for (const c of list) {
    const r = need.get(c.code) || { from: c.prevDay, to: c.day };
    r.from = Math.min(r.from, c.prevDay); r.to = Math.max(r.to, c.day); need.set(c.code, r);
  }
  console.log('當沖候選', Object.values(candByDay).reduce((a, l) => a + l.length, 0), '筆，要抓 5 分 K', need.size, '檔');
  const m5 = {};
  for (const [code, r] of need) {
    // 分段抓：候選日之間可能隔很久，只抓有需要的月份
    const days = [...new Set(Object.values(candByDay).flat().filter(c => c.code === code).flatMap(c => [c.prevDay, c.day]))].sort((a, b) => a - b);
    const out = [];
    let i = 0;
    while (i < days.length) {
      let j = i; while (j + 1 < days.length && days[j + 1] - days[i] < 25 * DAY) j++;
      out.push(...await fugleHist(code, 5, days[i], days[j]));
      i = j + 1;
    }
    m5[code] = out;
  }
  const first = Object.values(m5).find(b => b.length);
  if (first) console.log('5 分 K 第一根時間（檢查是不是 9:00 開始）', first.slice(0, 2).map(b => new Date(b.t + TW).toISOString()));
  const barsOn = (code, day) => (m5[code] || []).filter(b => dayOf(b.t) === day);

  const dayTrades = [], daySkips = [];
  let noBars = 0, signals = 0;
  for (const day of testDays) for (const c of candByDay[day] || []) {
    const bars = barsOn(c.code, day);
    if (bars.length < 20) { noBars++; continue; }
    const pb = barsOn(c.code, c.prevDay);
    const prevClose = pb.length ? pb[pb.length - 1].c : c.yPrevClose;
    const tr = PAPER.simulate(bars, { prevClose, prevLimitUp: false });
    if (!tr) continue;
    signals++;
    if (tr.status !== 'filled') { daySkips.push({ ...c, why: tr.why }); continue; }
    if (Math.abs(tr.gross) > 10.5) continue;   // 資料錯誤
    dayTrades.push({ code: c.code, name: c.name, day, exitDay: day, date: ymd(day), signal: tr.signal, kind: tr.kind, at: tr.at, fillAt: tr.fillAt,
      entry: tr.entry, stop: tr.stop, t1: tr.t1, t2: tr.t2, riskPct: tr.riskPct, exit: tr.exit, result: tr.result,
      gross: tr.gross, net: tr.netFull, netDisc: tr.netDisc, r: tr.r, rNet: tr.rNetFull, rNetDisc: tr.rNetDisc });
  }
  // 一天最多做幾筆（照訊號出現的先後）
  const capDay = (ts, k) => {
    const by = {}; ts.forEach(t => (by[t.day] = by[t.day] || []).push(t));
    return Object.values(by).flatMap(l => l.sort((a, b) => a.fillAt.localeCompare(b.fillAt, 'en', { numeric: true })).slice(0, k));
  };
  const dayRes = {
    candidates: Object.values(candByDay).reduce((a, l) => a + l.length, 0), noBars, signals, skipped: daySkips.length,
    skipWhy: daySkips.reduce((m, s) => (m[s.why] = (m[s.why] || 0) + 1, m), {}),
    all: statsOf(dayTrades), allDisc: statsOf(dayTrades, 'netDisc', 'rNetDisc'),
    cap1: statsOf(capDay(dayTrades, 1)), cap2: statsOf(capDay(dayTrades, 2)),
    byKind: Object.fromEntries(['breakout', 'pullback', 'vwap'].map(k => [k, statsOf(dayTrades.filter(t => t.kind === k))])),
    exits: dayTrades.reduce((m, t) => { t.result.split('、').forEach(x => { m[x] = (m[x] || 0) + 1; }); return m; }, {}),
    eqAll: equity(dayTrades, () => RISK.day), eqCap1: equity(capDay(dayTrades, 1), () => RISK.day),
    eqDisc: equity(dayTrades.map(t => ({ ...t, rNet: t.rNetDisc })), () => RISK.day),
    tradeDays: new Set(dayTrades.map(t => t.day)).size,
  };
  const half = testDays[Math.floor(testDays.length / 2)];
  dayRes.h1 = statsOf(dayTrades.filter(t => t.day < half)); dayRes.h2 = statsOf(dayTrades.filter(t => t.day >= half));
  console.log('當沖完成', dayTrades.length, '筆');

  // ═════════════ 波段 ═════════════
  const swingUni = [...uni].sort((a, b) => b.value - a.value).slice(0, SWING_N);
  const dFrom = allDays[Math.max(0, allDays.indexOf(start) - 430)];
  const hFrom = allDays[Math.max(0, allDays.indexOf(start) - 90)];
  const swingTrades = [];
  let swingSignals = 0, swingNoFill = 0, swingRed = 0;
  const swingFilt = { resist: 0, idx: 0, rr: 0 };
  for (const s of swingUni) {
    const db = await fugleHist(s.code, 'D', dFrom, end);
    const hb = await fugleHist(s.code, 60, hFrom, end);
    if (db.length < 420 || hb.length < 450) continue;
    const ds = ttSeries(db), hs = ttSeries(hb);
    const dI = new Map(db.map((b, i) => [b.t, i]));
    const hEnd = hb.map(b => Math.min(b.t + 3600e3, dayOf(b.t) + 810 * 60e3));
    let busyUntil = 0;           // 持有中（同一檔不重複進場）
    const usedSig = new Set();
    for (let j = 1; j < hb.length - 1; j++) {
      const day = dayOf(hb[j].t);
      if (day < start || hEnd[j] <= busyUntil) continue;
      const di = (() => { let k = dI.get(day); if (k == null) { k = db.findIndex(b => b.t > day); if (k < 0) return -1; } return k - 1; })();   // 昨天
      if (di < 20 || !ds.ready(di) || !hs.ready(j)) continue;
      const si = hs.sigIdx[j];
      if (ds.trend[di] !== 1 || hs.trend[j] !== 1 || si < 0 || usedSig.has(si)) continue;
      const price = hb[j].c, hLow = hs.dn[j], dLow = ds.dn[di];
      const t1 = hb[si].c + hs.atr[si] * 5;
      if (j - si > 10 || !(price > hLow)) continue;
      let hit = false; for (let k = si + 1; k <= j; k++) if (hb[k].h >= t1) { hit = true; break; }
      if (hit) continue;
      if ((t1 - price) / (price - hLow) < 1.5) { continue; }
      usedSig.add(si); swingSignals++;
      // 濾網：壓力、加權 1 小時
      const d20 = db.slice(Math.max(0, di - 19), di + 1), hi20 = Math.max(...d20.map(b => b.h));
      const h3 = db.slice(di - 2, di + 1).map(b => b.h);
      if ((price < hi20 && (hi20 - price) / price < 0.02) || (h3[0] > h3[1] && h3[1] > h3[2])) { swingFilt.resist++; continue; }
      if (idxH(hEnd[j]) === -1) { swingFilt.idx++; continue; }
      const mult = regime(day);
      if (mult === 0) { swingRed++; continue; }
      if (!(dLow < price)) { swingFilt.rr++; continue; }
      const cap = (t1 + 1.5 * dLow) / 2.5;
      // 成交：下一根開盤 ≤ 上限就買；否則有效到下一個交易日收盤，碰到上限價才買
      const validTo = (() => { const k = db.findIndex(b => b.t > day); return k >= 0 ? db[k].t + 810 * 60e3 : day + 810 * 60e3; })();
      let fi = -1, entry = null;
      for (let k = j + 1; k < hb.length && hb[k].t < validTo; k++) {
        if (hb[k].o <= cap) { fi = k; entry = hb[k].o; break; }
        if (hb[k].l <= cap) { fi = k; entry = cap; break; }
      }
      if (fi < 0) { swingNoFill++; continue; }
      if (entry <= dLow) { swingNoFill++; continue; }
      // 出場
      const stop0 = dLow, risk = entry - stop0;
      const legs = [];
      let left = 1, halfDone = false, exitT = null;
      const fillDay = dayOf(hb[fi].t);
      let fdi = dI.get(fillDay); if (fdi == null) continue;
      let tradeDays = 0;
      for (let k = fi; k < hb.length && left > 0; k++) {
        const b = hb[k];
        if (!halfDone && b.h >= t1 && !(k === fi && entry !== b.o)) { legs.push({ w: 0.5, px: Math.max(t1, k === fi ? 0 : b.o) }); left = 0.5; halfDone = true; }
        // 一天最後一根（13:00）收完 → 看日線
        const isLast = k === hb.length - 1 || dayOf(hb[k + 1].t) !== dayOf(b.t);
        if (!isLast) continue;
        const dd = dI.get(dayOf(b.t)); if (dd == null) continue;
        tradeDays++;
        const dc = db[dd].c;
        const flip = ds.trend[dd] === -1 || dc < stop0;
        if (flip) { legs.push({ w: left, px: dc, why: '日線翻空' }); left = 0; exitT = db[dd].t; break; }
        if (!halfDone && tradeDays >= 10) { legs.push({ w: left, px: dc, why: '10 天沒到 T1' }); left = 0; exitT = db[dd].t; break; }
      }
      if (left > 0) { const lb = hb[hb.length - 1]; legs.push({ w: left, px: lb.c, why: '還在持有（用最新價計）' }); exitT = dayOf(lb.t); }
      const avgExit = legs.reduce((a, l) => a + l.w * l.px, 0);
      const net = (legs.reduce((a, l) => a + l.w * l.px * (1 - SWING_FEE - SWING_TAX), 0) / (entry * (1 + SWING_FEE)) - 1) * 100;
      const riskPct = risk / entry * 100;
      if (Math.abs(avgExit / entry - 1) > 0.6) continue;   // 資料錯誤（減資等）
      swingTrades.push({ code: s.code, name: s.name, day: fillDay, date: ymd(fillDay), exitDay: exitT, exitDate: ymd(exitT), entry, stop: stop0, t1, cap,
        exit: avgExit, gross: (avgExit / entry - 1) * 100, net, riskPct, rNet: net / riskPct, mult, halfT1: halfDone,
        why: legs.map(l => l.why || 'T1 賣一半').join('、'), hold: tradeDays, open: legs.some(l => /持有/.test(l.why || '')) });
      busyUntil = exitT + 810 * 60e3;
    }
  }
  const swingRes = {
    universe: swingUni.length, signals: swingSignals, filt: swingFilt, red: swingRed, noFill: swingNoFill,
    all: statsOf(swingTrades), h1: statsOf(swingTrades.filter(t => t.day < half)), h2: statsOf(swingTrades.filter(t => t.day >= half)),
    eq: equity(swingTrades, t => RISK.swing * t.mult),
    avgHold: swingTrades.length ? swingTrades.reduce((a, t) => a + t.hold, 0) / swingTrades.length : 0,
    t1Rate: swingTrades.length ? swingTrades.filter(t => t.halfT1).length / swingTrades.length * 100 : 0,
    exits: swingTrades.reduce((m, t) => { t.why.split('、').forEach(x => { m[x] = (m[x] || 0) + 1; }); return m; }, {}),
  };
  // 最多同時持有幾檔
  let maxOpen = 0;
  for (const d of testDays) maxOpen = Math.max(maxOpen, swingTrades.filter(t => t.day <= d && t.exitDay >= d).length);
  swingRes.maxOpen = maxOpen;
  console.log('波段完成', swingTrades.length, '筆，富果呼叫', fugleCalls, '次');

  // 合併帳戶
  const combo = equity([...swingTrades.map(t => ({ ...t, _r: RISK.swing * t.mult })), ...dayTrades.map(t => ({ ...t, _r: RISK.day }))], t => t._r);

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generated: new Date().toISOString(), period: [ymd(start), ymd(end)], universe: uni.length,
    day: dayRes, swing: swingRes, combo, dayTrades, swingTrades, daySkips: daySkips.slice(-50) }, null, 1));

  // ── 報告 ──
  const L = [];
  const row = (label, a) => a.n ? `| ${label} | ${a.n} | ${a.win.toFixed(1)}% | ${pct(a.avg)} | ${pct(a.med)} | ${pct(a.avgWin)} | ${pct(a.avgLoss)} | ${a.pf === Infinity ? '∞' : a.pf.toFixed(2)} | ${a.maxLossStreak} | ${f2(a.sumR)} |` : `| ${label} | 0 | | | | | | | | |`;
  const head = ['| 版本 | 筆數 | 勝率 | 每筆平均（扣成本） | 中位數 | 平均賺 | 平均賠 | 獲利因子 | 最多連賠 | 累計 R |', '|---|---|---|---|---|---|---|---|---|---|'];
  L.push(`# 波段＋當沖 回測（${ymd(start)} ～ ${ymd(end)}，${testDays.length} 個交易日）`, '');
  L.push(`選股池：今天成交量 ≥ 500 張的普通股 ${uni.length} 檔（上櫃 ${uni.filter(s => s.mkt === 'otc').length} 檔）。波段取其中成交金額前 ${swingUni.length} 名。`, '');
  L.push('## 當沖（當沖頁 9:15~10:00 即時訊號）', '');
  L.push(`盤前候選 ${dayRes.candidates} 筆（缺 5 分 K ${noBars}），出現進場訊號 ${signals} 次，沒成交 ${dayRes.skipped} 次，成交 ${dayTrades.length} 筆，有交易的天數 ${dayRes.tradeDays}/${testDays.length}。`, '');
  L.push('沒成交原因：' + Object.entries(dayRes.skipWhy).map(([k, v]) => `${k} ${v}`).join('；'), '');
  L.push(...head, row('全部訊號（手續費原價）', dayRes.all), row('全部訊號（手續費 2.8 折）', dayRes.allDisc), row('一天只做第一筆', dayRes.cap1), row('一天最多 2 筆', dayRes.cap2),
    row('前半年', dayRes.h1), row('後半年', dayRes.h2), ...Object.entries(dayRes.byKind).map(([k, a]) => row({ breakout: '只算「突破當日高點帶量」', pullback: '只算「拉回量縮後轉強」', vwap: '只算「回測均價線站穩」' }[k], a)), '');
  L.push('出場分布：' + Object.entries(dayRes.exits).map(([k, v]) => `${k} ${v}`).join('；'), '');
  L.push(`帳戶模擬（每筆風險 0.3%）：全部訊號 ${pct(dayRes.eqAll.total)}（最大回撤 ${dayRes.eqAll.mdd.toFixed(1)}%）；手續費 2.8 折 ${pct(dayRes.eqDisc.total)}；一天只做第一筆 ${pct(dayRes.eqCap1.total)}（最大回撤 ${dayRes.eqCap1.mdd.toFixed(1)}%）`, '');
  L.push('## 波段（優質候選＋買進下單票規則）', '');
  L.push(`1 小時翻多訊號（日線多、R/R ≥ 1.5）${swingSignals} 次 → 壓力濾掉 ${swingFilt.resist}、加權 1 小時空濾掉 ${swingFilt.idx}、紅燈不下單 ${swingRed}、日線翻空價不在下方 ${swingFilt.rr}、沒買到 ${swingNoFill} → 成交 ${swingTrades.length} 筆（還在持有 ${swingTrades.filter(t => t.open).length} 筆，用最新價計）。`, '');
  L.push(...head, row('全部', swingRes.all), row('前半年', swingRes.h1), row('後半年', swingRes.h2), '');
  L.push(`平均持有 ${swingRes.avgHold.toFixed(1)} 個交易日，到 T1 的比例 ${swingRes.t1Rate.toFixed(0)}%，最多同時持有 ${maxOpen} 檔。出場：` + Object.entries(swingRes.exits).map(([k, v]) => `${k} ${v}`).join('；'), '');
  L.push(`帳戶模擬（每筆風險 1% × 燈號倍數）：${pct(swingRes.eq.total)}（最大回撤 ${swingRes.eq.mdd.toFixed(1)}%）`, '');
  L.push('## 合併帳戶（波段 1% × 燈號、當沖 0.3%）', '', `總報酬 ${pct(combo.total)}，最大回撤 ${combo.mdd.toFixed(1)}%`, '', '| 月份 | 當沖 | 波段 | 合併 |', '|---|---|---|---|');
  const ms = [...new Set([...Object.keys(dayRes.eqAll.months), ...Object.keys(swingRes.eq.months)])].sort();
  for (const m of ms) L.push(`| ${m} | ${pct(dayRes.eqAll.months[m] || 0)} | ${pct(swingRes.eq.months[m] || 0)} | ${pct(combo.months[m] || 0)} |`);
  L.push('', '## 最近 15 筆當沖', '', '| 日期 | 股票 | 訊號 | 進場 | 停損 | 出場 | 結果 | 扣成本 |', '|---|---|---|---|---|---|---|---|');
  dayTrades.slice(-15).forEach(t => L.push(`| ${t.date} ${t.fillAt} | ${t.name} ${t.code} | ${t.signal} | ${f2(t.entry)} | ${f2(t.stop)} | ${f2(t.exit)} | ${t.result} | ${pct(t.net)} |`));
  L.push('', '## 最近 15 筆波段', '', '| 買進 | 賣出 | 股票 | 進場 | 停損 | T1 | 出場 | 結果 | 扣成本 |', '|---|---|---|---|---|---|---|---|---|');
  swingTrades.sort((a, b) => a.day - b.day).slice(-15).forEach(t => L.push(`| ${t.date} | ${t.exitDate} | ${t.name} ${t.code} | ${f2(t.entry)} | ${f2(t.stop)} | ${f2(t.t1)} | ${f2(t.exit)} | ${t.why} | ${pct(t.net)} |`));
  fs.writeFileSync(path.join(OUT, 'report.md'), L.join('\n'));
  console.log(L.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
