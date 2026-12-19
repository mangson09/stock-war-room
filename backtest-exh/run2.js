/*
 * 第二輪：Manson 的規則「底部出現 %R 空方耗盡 ▲ 就買，停損 1.5%，停利 4.5%（或 1.5 倍＝2.25%）」
 * ------------------------------------------------------------
 * 照 backtest-expert 技能的流程：先寫假設和規則，再測；前段挑、後段驗；加成本、加倍滑價；參數換一圈看是不是高原
 *
 * 假設：%R 兩條線都在底部（≤ −80）、然後離開底部的那一根（▲），之後幾天上漲 4.5% 的機會比下跌 1.5% 的機會大。
 *   不賠錢需要的勝率：停利 4.5% 約 38%；停利 2.25% 約 61%（因為每次一來一回成本約 0.8%）
 *
 * 規則（沒有任何主觀判斷）：
 *   訊號：%R Trend Exhaustion「空方耗盡 ▲」＝ 上一根短、長 %R 都 ≤ −80，這一根不是
 *     參數 A＝你截圖上的設定：短 %R 21 根再做 EMA 7、長 %R 112 根再做 EMA 3、門檻 20
 *     參數 B＝指標預設不平滑（第一輪用的）
 *   進場：訊號 K 棒收完 → 下一根開盤買
 *   出場：盤中碰到 進場價×(1−1.5%) 停損；碰到 進場價×(1+4.5%) 或 ×(1+2.25%) 停利；
 *         同一根 K 棒兩個都碰到 → 當作先停損（保守）；開盤就跳空過停損 → 用開盤價；最多抱 20 根，到期用收盤賣
 *   一檔股票同時只有一筆
 * 成本：手續費 0.1425%×2＋證交稅 0.3%＋滑價每邊 0.1%（壓力測試 0.25%）
 * 選股池：第四輪同一批 825 檔（今天 ≥ 300 張的上市櫃＋73 檔），分「73 檔」「當時成交值前 200」「全部」
 * 日線：Yahoo 還原權值，2005～2014 前段、2015～2026 後段；1 小時：Yahoo 60 分 K 最近約 2 年，前一年／後一年；京元另用富果 60 分 K（2023-06 起）
 * 帳戶：跟「高報酬版」同一套部位規則（每筆冒 1%、最多 8 檔、單檔最多 15%），也同時重跑高報酬版當對照
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');
const H4 = require('./hwr4.js');

const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3, DAY = 86400e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const ymdh = ms => new Date(ms + TW).toISOString().slice(0, 16).replace('T', ' ');
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const FEE = 0.001425, TAX = 0.003;

async function getJson(url, headers = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 404/.test(String(e))) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }

const OLD73 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
  '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];

async function universe() {
  const list = [];
  try {
    const twse = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    for (const r of twse) if (/^[1-9]\d{3}$/.test(r.Code) && num(r.TradeVolume) >= 300e3 && num(r.ClosingPrice) >= 10) list.push({ code: r.Code, name: r.Name, yf: r.Code + '.TW' });
  } catch (e) { console.log('證交所清單失敗', e.message); }
  try {
    const tpex = await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    for (const r of tpex) if (/^[1-9]\d{3}$/.test(r.SecuritiesCompanyCode) && (num(r.TradingShares) || 0) >= 300e3 && num(r.Close) >= 10) list.push({ code: r.SecuritiesCompanyCode, name: r.CompanyName, yf: r.SecuritiesCompanyCode + '.TWO' });
  } catch (e) { console.log('櫃買清單失敗', e.message); }
  const have = new Set(list.map(u => u.code));
  for (const c of OLD73) if (!have.has(c)) list.push({ code: c, name: c, yf: c + '.TW' });
  return list;
}
function barStart(ms, tfMin) {
  const d = new Date(ms + TW);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW;
  if (!tfMin) return day;
  let m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m >= 810) m = 809; if (m < 540) m = 540;
  return day + (540 + Math.floor((m - 540) / tfMin) * tfMin) * 60000;
}
// 日線：和第四輪一樣用還原權值；1 小時：原始價
async function yahoo(sym, tf) {
  const span = tf ? 'range=730d' : `period1=0&period2=${Math.floor(Date.now() / 1000)}`;
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${tf ? '60m' : '1d'}&${span}&includePrePost=false`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const adj = !tf && r.indicators.adjclose && r.indicators.adjclose[0] ? r.indicators.adjclose[0].adjclose : null;
  const bars = [];
  (r.timestamp || []).forEach((ts, i) => {
    let o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i] || 0;
    if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return;
    const val = c * v, f = adj && adj[i] ? adj[i] / c : 1;
    o *= f; h *= f; l *= f; c *= f; h = Math.max(h, o, c); l = Math.min(l, o, c);
    const t = barStart(ts * 1000, tf), p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.val += val; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, val });
  });
  return tf ? bars : bars.filter((b, i) => i === 0 || Math.abs(b.c / bars[i - 1].c - 1) < 0.11);
}
let lastF = 0;
async function fugle60(code, from, to) {
  const rows = [];
  for (let a = from; a <= to;) {
    const b = Math.min(to, a + 300 * DAY);
    const w = lastF + 1100 - Date.now(); if (w > 0) await sleep(w); lastF = Date.now();
    try { const j = await getJson(`https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=60&from=${ymd(a)}&to=${ymd(b)}`, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); } catch (e) { console.log('富果', e.message); }
    a = b + DAY;
  }
  const seen = new Set();
  return rows.map(d => ({ t: Date.parse(d.date), o: d.open, h: d.high, l: d.low, c: d.close, val: 0 })).filter(b => b.o > 0 && !seen.has(b.t) && seen.add(b.t)).sort((x, y) => x.t - y.t);
}

// ---------- 指標 ----------
function willR(B, n) {
  const out = new Array(B.length).fill(null);
  for (let i = n - 1; i < B.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - n + 1; k <= i; k++) { if (B[k].h > hi) hi = B[k].h; if (B[k].l < lo) lo = B[k].l; }
    out[i] = hi === lo ? -50 : 100 * (B[i].c - hi) / (hi - lo);
  }
  return out;
}
function ema(src, n) {
  if (n <= 1) return src;
  const out = new Array(src.length).fill(null), a = 2 / (n + 1);
  let p = null;
  for (let i = 0; i < src.length; i++) { const v = src[i]; if (v == null) { p = null; continue; } p = p == null ? v : p + a * (v - p); out[i] = p; }
  return out;
}
const SET = { A: { s: 21, ss: 7, l: 112, ls: 3, th: 20 }, B: { s: 21, ss: 1, l: 112, ls: 1, th: 20 } };
function bottomSignal(B, p) {
  const s = ema(willR(B, p.s), p.ss), l = ema(willR(B, p.l), p.ls);
  const os = B.map((_, i) => s[i] != null && l[i] != null && s[i] <= -100 + p.th && l[i] <= -100 + p.th);
  const sig = B.map((_, i) => i > 0 && os[i - 1] && !os[i]);
  // 超賣方框的最低點（指標畫在圖上的藍色方框；方框在超賣結束前一根凍結）
  const box = new Array(B.length).fill(null); let lo = null;
  for (let i = 0; i < B.length; i++) { if (os[i]) lo = lo == null || !os[i - 1] ? B[i].l : Math.min(lo, B[i].l); if (sig[i]) box[i] = lo; }
  sig.box = box;
  return sig;
}
function ttTrend(B) {
  const n = B.length;
  const atrS = TT.sma(TT.atr(B, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(B.map(b => b.h), 10), sl = TT.sma(B.map(b => b.l), 10);
  const tr = new Int8Array(n); let pu = null, pd = null;
  for (let i = 0; i < n; i++) {
    const up = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null, dn = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
    if (i > 0) { const c = B[i].c, pc = B[i - 1].c; tr[i] = (up != null && pu != null && c > up && pc <= pu) ? 1 : (dn != null && pd != null && c < dn && pc >= pd) ? -1 : tr[i - 1]; }
    pu = up; pd = dn;
  }
  return tr;
}

// ---------- 單檔交易 ----------
function exhTrades(X, sig, stopPct, tpPct, maxBars, start) {
  const B = X.bars, out = [];
  let i = start;
  while (i < B.length - 1) {
    if (!sig[i]) { i++; continue; }
    const e = i + 1, P = B[e].o, S = P * (1 - stopPct), G = P * (1 + tpPct);
    let xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      if (b.l <= S) { xi = k; xp = Math.min(b.o, S); why = '停損'; break; }
      if (b.h >= G) { xi = k; xp = Math.max(b.o, G); why = '停利'; break; }
      if (k - e + 1 >= maxBars) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) break;
    out.push({ code: X.code, X, si: i, e, xi, t: B[e].t, ts: B[i].t, tx: B[xi].t, P, xp, why, risk: stopPct, fills: [], rem: 1,
      rs60: i >= 60 ? B[i].c / B[i - 60].c - 1 : 0, day: dayOf(B[i].t) });
    i = xi + 1;
  }
  return out;
}
// 設計版出場：ex = {stop:['pct',v]|['atr',v]|['box'], R: 停利倍數或 null, trail: 移動停利 ATR 倍數或 null（收盤判斷）, maxBars}
function designTrades(X, sig, ex, start) {
  const B = X.bars, out = [], A = X.atr || (X.atr = TT.atr(B, 14));
  let i = start;
  while (i < B.length - 1) {
    if (!sig[i] || !A[i]) { i++; continue; }
    const e = i + 1, P = B[e].o;
    let S = ex.stop[0] === 'pct' ? P * (1 - ex.stop[1]) : ex.stop[0] === 'atr' ? P - ex.stop[1] * A[i] : sig.box[i] != null ? sig.box[i] * 0.999 : null;
    if (S == null || S >= P) { i++; continue; }
    const risk = (P - S) / P, G = ex.R ? P + ex.R * (P - S) : Infinity;
    let hiC = P, xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      if (b.l <= S) { xi = k; xp = Math.min(b.o, S); why = '停損'; break; }
      if (b.h >= G) { xi = k; xp = Math.max(b.o, G); why = '停利'; break; }
      hiC = Math.max(hiC, b.c);
      if (ex.trail && b.c < hiC - ex.trail * A[i]) { xi = k; xp = b.c; why = '移動停利'; break; }
      if (k - e + 1 >= ex.maxBars) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) break;
    out.push({ code: X.code, X, si: i, e, xi, t: B[e].t, ts: B[i].t, tx: B[xi].t, P, xp, why, risk, fills: [], rem: 1,
      rs60: i >= 60 ? B[i].c / B[i - 60].c - 1 : 0, day: dayOf(B[i].t) });
    i = xi + 1;
  }
  return out;
}
const ret = (T, slip) => T.xp * (1 - slip) * (1 - FEE - TAX) / (T.P * (1 + slip) * (1 + FEE)) - 1;
function tstats(tr, slip = 0.001) {
  if (!tr.length) return { n: 0 };
  const r = tr.map(T => ret(T, slip)), w = r.filter(x => x > 0), l = r.filter(x => x <= 0);
  const m = r.reduce((s, x) => s + x, 0) / r.length, sd = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, r.length - 1));
  const gl = -l.reduce((s, x) => s + x, 0);
  return { n: r.length, win: w.length / r.length * 100, avg: m * 100, pf: gl > 0 ? w.reduce((s, x) => s + x, 0) / gl : Infinity, t: sd > 0 ? m / sd * Math.sqrt(r.length) : 0,
    tp: tr.filter(T => T.why === '停利').length / tr.length * 100, sl: tr.filter(T => T.why === '停損').length / tr.length * 100, hold: tr.reduce((s, T) => s + T.xi - T.e + 1, 0) / tr.length };
}
const TH = '| 項目 | 筆數 | 勝率 | 每筆平均(淨) | 獲利因子 | t 值* | 碰停利 | 碰停損 | 平均持有K棒 |\n|---|---|---|---|---|---|---|---|---|';
const trow = (lab, s) => s.n ? `| ${lab} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${s.pf === Infinity ? '∞' : s.pf.toFixed(2)} | ${f1(s.t)} | ${f1(s.tp)}% | ${f1(s.sl)}% | ${f1(s.hold)} |` : `| ${lab} | 0 | - | - | - | - | - | - | - |`;

// ---------- 帳戶：通用版（日線或 1 小時都可），開盤買、碰價或收盤賣、每根收盤算資產 ----------
function account(cands, cal, o) {
  const byT = new Map();
  for (const T of cands) { if (T.t < o.from || T.t >= o.to) continue; if (!byT.has(T.t)) byT.set(T.t, []); byT.get(T.t).push(T); }
  for (const v of byT.values()) v.sort((a, b) => b.rs60 - a.rs60);
  let cash = 1, eq = 1, pk = 1, dd = 0, n = 0, wins = 0;
  const pos = [], curve = [];
  for (const t of cal) {
    if (t < o.from || t >= o.to) continue;
    for (const T of byT.get(t) || []) {
      if (pos.length >= o.maxPos || pos.some(p => p.T.code === T.code)) continue;
      const want = Math.min(o.cap * eq, o.risk * eq / T.risk), use = Math.min(want, cash);
      if (use < 0.25 * want || use <= 0) continue;
      cash -= use; pos.push({ T, sh: use / (T.P * (1 + o.slip) * (1 + FEE)), cost: use }); n++;
    }
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j];
      if (p.T.tx <= t) { const g = p.sh * p.T.xp * (1 - o.slip) * (1 - FEE - TAX); cash += g; if (g > p.cost) wins++; pos.splice(j, 1); }
    }
    let mv = 0;
    for (const p of pos) { const k = p.T.X.idx.get(t); const c = k != null ? p.T.X.bars[k].c : (p.last || p.T.P); p.last = c; mv += p.sh * c; }
    eq = cash + mv; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1);
    curve.push([t, eq]);
  }
  const me = new Map(); for (const [t, e] of curve) me.set(ymd(t).slice(0, 7), e);
  const mr = []; let prev = 1; for (const [, e] of me) { mr.push(e / prev - 1); prev = e; }
  const yrs = curve.length ? (curve[curve.length - 1][0] - curve[0][0]) / (365.25 * DAY) : 0;
  const s = mr.slice().sort((a, b) => a - b);
  return { cagr: (Math.pow(eq, 1 / Math.max(yrs, 0.1)) - 1) * 100, dd: dd * 100, mAvg: mr.reduce((a, x) => a + x, 0) / Math.max(1, mr.length) * 100,
    mPos: mr.filter(x => x > 0).length / Math.max(1, mr.length) * 100, mWorst: (s[0] || 0) * 100, n, win: n ? wins / n * 100 : 0, perM: n / Math.max(1, mr.length) };
}
const AH = '| 項目 | 年化 | 每月平均 | 賺錢月 | 最大回落 | 最差月 | 勝率 | 每月筆數 |\n|---|---|---|---|---|---|---|---|';
const arow = (lab, a) => `| ${lab} | ${sg(a.cagr)}% | ${sg(a.mAvg)}% | ${f1(a.mPos)}% | ${f1(a.dd)}% | ${sg(a.mWorst)}% | ${f1(a.win)}% | ${f1(a.perM)} |`;

async function main() {
  const md = [`# 第二輪：▲ 空方耗盡買進、停損 1.5%、停利 4.5% / 2.25%  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const uni = await universe();
  const M = await yahoo('^TWII', 0); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const cal = M.map(b => b.t);
  const D = [], H = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await yahoo(u.yf, 0); if (B.length > 600) D.push({ code: u.code, name: u.name, bars: B, idx: new Map(B.map((b, i) => [b.t, i])) }); } catch (e) { }
      try { const B = await yahoo(u.yf, 60); if (B.length > 800) H.push({ code: u.code, name: u.name, bars: B, idx: new Map(B.map((b, i) => [b.t, i])) }); } catch (e) { }
      await sleep(100);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log('loaded', D.length, H.length);
  md.push(`選股池 ${uni.length} 檔；抓到日線 ${D.length} 檔、1 小時 ${H.length} 檔`, '');

  // 當時成交值前 200（用訊號前一天的 20 日均成交值）
  for (const X of D) { const v = new Float64Array(X.bars.length); let s = 0; X.bars.forEach((b, i) => { s += b.val; if (i >= 20) s -= X.bars[i - 20].val; v[i] = i >= 19 ? s / 20 : 0; }); X.v20 = v; }
  const thr = new Map();
  for (const d of cal) { const vals = []; for (const X of D) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); } vals.sort((a, b) => b - a); thr.set(d, vals[Math.min(199, vals.length - 1)] || Infinity); }
  const Dby = new Map(D.map(X => [X.code, X]));
  const prevDayIdx = (X, day) => { let k = X.idx.get(day); if (k == null) { k = X.bars.findIndex(b => b.t > day); if (k < 0) k = X.bars.length; } return k - 1; };
  const top200 = T => { const X = Dby.get(T.code); if (!X) return false; const k = prevDayIdx(X, T.day); return k >= 0 && X.v20[k] >= thr.get(X.bars[k].t); };
  const old = new Set(OLD73);
  const UNI = { '73 檔': T => old.has(T.code), '當時成交值前 200': top200, '全部 825 檔': () => true };
  const mktLong = T => { const j = mI.get(T.day); const jj = j != null ? j - 1 : cal.findIndex(d => d > T.day) - 1; return jj >= 0 && mT[jj] === 1; };   // 前一天大盤
  const mktLongD = T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; };   // 日線：訊號當天收盤的大盤

  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + DAY, R3 = Date.UTC(2023, 8, 1);
  const hT0 = Math.min(...H.map(X => X.bars[0].t)), hEnd = Math.max(...H.map(X => X.bars[X.bars.length - 1].t));
  const hStart = hT0 + 75 * DAY, hSplit = hStart + (hEnd - hStart) / 2;   // 1 小時：112 根暖機後，前半／後半

  // ---------- 1. 日線 單筆層級 ----------
  const sigD = {}, sigH = {};
  for (const k of Object.keys(SET)) { sigD[k] = new Map(D.map(X => [X.code, bottomSignal(X.bars, SET[k])])); sigH[k] = new Map(H.map(X => [X.code, bottomSignal(X.bars, SET[k])])); }
  const RULES = { '停利 4.5%（3 倍）': 0.045, '停利 2.25%（1.5 倍）': 0.0225 };
  const TRD = {}, TRH = {};
  for (const sk of Object.keys(SET)) for (const [rn, tp] of Object.entries(RULES)) {
    TRD[sk + '|' + rn] = D.flatMap(X => exhTrades(X, sigD[sk].get(X.code), 0.015, tp, 20, 130));
    TRH[sk + '|' + rn] = H.flatMap(X => exhTrades(X, sigH[sk].get(X.code), 0.015, tp, 20, 120));
  }
  const setName = { A: '你的設定(平滑7/3)', B: '預設(不平滑)' };
  md.push('## 1. 每一筆交易（含滑價每邊 0.1%）', '', '*t 值：大於 2 才算「不太可能是運氣」；負的代表平均是賠的。', '');
  for (const [tfn, TR, a0, a1, b1, IS, OS] of [['日線', TRD, FROM, SPLIT, END, '2005～2014', '2015～2026'], ['1 小時', TRH, hStart, hSplit, END, `${ymd(hStart)}～${ymd(hSplit)}`, `${ymd(hSplit)}～`]]) {
    md.push(`### ${tfn}`, '', TH);
    for (const key of Object.keys(TR)) {
      const [sk, rn] = key.split('|');
      for (const [un, uf] of Object.entries(UNI)) {
        const tr = TR[key].filter(uf);
        md.push(trow(`${setName[sk]}・${rn}・${un}・前段 ${IS}`, tstats(tr.filter(T => T.t >= a0 && T.t < a1))));
        md.push(trow(`${setName[sk]}・${rn}・${un}・後段 ${OS}`, tstats(tr.filter(T => T.t >= a1 && T.t < b1))));
      }
    }
    md.push('');
  }
  // 京元
  md.push('### 京元電子（2449）單獨', '', TH);
  for (const key of Object.keys(TRD)) { const [sk, rn] = key.split('|'); const tr = TRD[key].filter(T => T.code === '2449'); md.push(trow(`日線・${setName[sk]}・${rn}・2005～2014`, tstats(tr.filter(T => T.t >= FROM && T.t < SPLIT))), trow(`日線・${setName[sk]}・${rn}・2015～`, tstats(tr.filter(T => T.t >= SPLIT)))); }
  let KH = null;
  if (KEY) {
    const B = await fugle60('2449', Date.UTC(2023, 5, 1), Date.now());
    if (B.length > 800) {
      KH = { code: '2449', bars: B, idx: new Map(B.map((b, i) => [b.t, i])) };
      for (const sk of Object.keys(SET)) for (const [rn, tp] of Object.entries(RULES)) {
        const tr = exhTrades(KH, bottomSignal(B, SET[sk]), 0.015, tp, 20, 120);
        md.push(trow(`1 小時(富果 ${ymd(B[0].t)} 起)・${setName[sk]}・${rn}`, tstats(tr)));
      }
    }
  }
  md.push('');

  // ---------- 2. 參數敏感度（日線、全部 825 檔、你的設定，分前後段） ----------
  md.push('## 2. 停損、停利換一圈（日線・全部 825 檔・你的設定）：每筆平均淨報酬％（前段 / 後段）', '', '| 停損 ＼ 停利 | 1.5 倍 | 2 倍 | 3 倍 | 5 倍 |', '|---|---|---|---|---|');
  for (const st of [0.01, 0.015, 0.02, 0.03, 0.05]) {
    const cells = [1.5, 2, 3, 5].map(m => { const tr = D.flatMap(X => exhTrades(X, sigD.A.get(X.code), st, st * m, 20, 130)); const a = tstats(tr.filter(T => T.t >= FROM && T.t < SPLIT)), b = tstats(tr.filter(T => T.t >= SPLIT)); return `${sg(a.avg)} / ${sg(b.avg)}（勝 ${f1(b.win)}%）`; });
    md.push(`| ${(st * 100).toFixed(1)}% | ${cells.join(' | ')} |`);
  }
  md.push('');
  md.push('### 同樣換一圈（1 小時・全部・你的設定・整段約 2 年）', '', '| 停損 ＼ 停利 | 1.5 倍 | 2 倍 | 3 倍 | 5 倍 |', '|---|---|---|---|---|');
  for (const st of [0.01, 0.015, 0.02, 0.03]) {
    const cells = [1.5, 2, 3, 5].map(m => { const tr = H.flatMap(X => exhTrades(X, sigH.A.get(X.code), st, st * m, 20, 120)); const a = tstats(tr.filter(T => T.t >= hStart)); return `${sg(a.avg)}（勝 ${f1(a.win)}%）`; });
    md.push(`| ${(st * 100).toFixed(1)}% | ${cells.join(' | ')} |`);
  }
  md.push('');
  // 不做停損停利、只抱 N 根：▲ 本身有沒有「往上」的力道
  md.push('### ▲ 之後單純抱 N 根的平均淨報酬（看訊號本身有沒有方向性；全部 825 檔、你的設定）', '', '| 週期 | 抱 1 根 | 抱 3 根 | 抱 5 根 | 抱 10 根 | 同期「任何一天買」抱 5 根 |', '|---|---|---|---|---|---|');
  for (const [tfn, XS, sg2, st] of [['日線 2015～', D, sigD.A, SPLIT], ['1 小時 全段', H, sigH.A, hStart]]) {
    const cells = [1, 3, 5, 10].map(n => { let s = 0, c = 0; for (const X of XS) { const sig = sg2.get(X.code), B = X.bars; for (let i = 0; i < B.length - n - 1; i++) if (sig[i] && B[i].t >= st) { s += B[i + n].c / B[i + 1].o - 1 - 0.00785; c++; } } return `${sg(s / c * 100)}%（${c}）`; });
    let s = 0, c = 0; for (const X of XS) { const B = X.bars; for (let i = 0; i < B.length - 6; i += 7) if (B[i].t >= st) { s += B[i + 5].c / B[i + 1].o - 1 - 0.00785; c++; } }
    md.push(`| ${tfn} | ${cells.join(' | ')} | ${sg(s / c * 100)}% |`);
  }
  md.push('');

  // ---------- 2b. 客觀設計的停損停利：前段挑、後段驗 ----------
  const STOPS = { '固定1.5%': ['pct', 0.015], '1.5ATR': ['atr', 1.5], '2ATR': ['atr', 2], '3ATR': ['atr', 3], '方框低點': ['box'] };
  const EXS = { '停利1.5R・抱20': { R: 1.5, maxBars: 20 }, '停利2R・抱20': { R: 2, maxBars: 20 }, '停利3R・抱20': { R: 3, maxBars: 20 }, '不設停利・移動3ATR・抱60': { R: null, trail: 3, maxBars: 60 }, '不設停利・抱10根': { R: null, maxBars: 10 } };
  const DES = [];
  for (const [sn, st] of Object.entries(STOPS)) for (const [en, e] of Object.entries(EXS)) {
    const trd = D.flatMap(X => designTrades(X, sigD.A.get(X.code), { stop: st, ...e }, 130));
    const trh = H.flatMap(X => designTrades(X, sigH.A.get(X.code), { stop: st, ...e }, 120));
    DES.push({ lab: `${sn}・${en}`, trd, trh, is: tstats(trd.filter(T => T.t >= FROM && T.t < SPLIT)), os: tstats(trd.filter(T => T.t >= SPLIT)),
      his: tstats(trh.filter(T => T.t >= hStart && T.t < hSplit)), hos: tstats(trh.filter(T => T.t >= hSplit)), risk: trd.length ? trd.reduce((a, T) => a + T.risk, 0) / trd.length * 100 : 0 });
  }
  md.push('## 2b. 客觀設計：5 種停損 × 5 種出場（你的指標設定・全部 825 檔・滑價 0.1%）', '', '日線前段＝2005～2014（拿來挑），後段＝2015～2026（沒偷看）；1 小時前半／後半各約 1 年。', '',
    '| 停損・出場 | 平均停損距離 | 日線前段 每筆 / 勝率 / t | 日線後段 每筆 / 勝率 / t | 1 小時前半 每筆 / 勝率 | 1 小時後半 每筆 / 勝率 |', '|---|---|---|---|---|---|');
  for (const r of DES) md.push(`| ${r.lab} | ${f1(r.risk)}% | ${sg(r.is.avg)}% / ${f1(r.is.win)}% / ${f1(r.is.t)} | ${sg(r.os.avg)}% / ${f1(r.os.win)}% / ${f1(r.os.t)} | ${sg(r.his.avg)}% / ${f1(r.his.win)}% | ${sg(r.hos.avg)}% / ${f1(r.hos.win)}% |`);
  md.push('');
  const pickD = DES.slice().sort((a, b) => b.is.t - a.is.t).slice(0, 3), pickH = DES.slice().sort((a, b) => b.his.t - a.his.t).slice(0, 3);
  md.push(`只看前段挑 t 值最高的 3 組（日線）：${pickD.map(r => r.lab).join('；')}`, `只看前半挑 t 值最高的 3 組（1 小時）：${pickH.map(r => r.lab).join('；')}`, '');
  // ---------- 3. 帳戶：跟高報酬版同一套部位規則 ----------
  const SZ = { '高報酬版同規則：冒1%・8檔・單檔15%': { risk: 0.01, maxPos: 8, cap: 0.15 }, '集中：冒1%・3檔・單檔33%': { risk: 0.01, maxPos: 3, cap: 0.33 } };
  // 高報酬版（第四輪）重跑：73 檔・大盤TT多・比大盤強・不分批移動3ATR・停損2.5ATR
  const HX = D.filter(X => old.has(X.code)).map(X => H4.prep(X.code, X.name, X.bars));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const hr = HX.flatMap(X => H4.trades(X, { legs: [], trail: 3, init: 2.5, maxDays: 60 })).filter(T => mktLongD(T) && T.rs60 > mRs(T.ts));
  md.push('## 3. 帳戶模擬（每天收盤算資產；滑價每邊 0.1%）', '', '注意：停損只有 1.5%，照「每筆冒 1%」算出來每檔要放 67% 資金，所以都被「單檔上限」卡住，實際每筆只冒約 0.2～0.5%。', '');
  for (const [pn, a, b] of [['前段 2005～2014', FROM, SPLIT], ['後段 2015～2026', SPLIT, END], ['最近 3 年', R3, END]]) {
    md.push(`### 日線・${pn}`, '', AH);
    md.push(arow('★ 高報酬版（第四輪，冒1%・8檔・15%）', H4.portfolio(hr, cal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    md.push(arow('高報酬版（用本輪的帳戶程式重算，檢查一致）', account(hr.map(T => ({ ...T, risk: T.risk })), cal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    for (const key of Object.keys(TRD)) for (const [un, uf] of Object.entries(UNI)) for (const [fn, ff] of [['', () => true], ['・大盤TT多', mktLongD]]) {
      if (un === '當時成交值前 200' && key.startsWith('B')) continue;
      const c = TRD[key].filter(T => uf(T) && ff(T));
      for (const [sn, s] of Object.entries(SZ)) {
        if (sn.startsWith('集中') && (fn || un !== '73 檔')) continue;
        md.push(arow(`${setName[key[0]]}・${key.split('|')[1]}・${un}${fn}・${sn.split('：')[0]}`, account(c, cal, { ...s, slip: 0.001, from: a, to: b })));
      }
    }
    for (const r of pickD) for (const [fn, ff] of [['', () => true], ['・大盤TT多', mktLongD]]) md.push(arow(`設計版 ${r.lab}・全部${fn}・冒1%・8檔・15%`, account(r.trd.filter(ff), cal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    md.push('');
  }
  // 1 小時帳戶
  const hcal = [...new Set(H.flatMap(X => X.bars.map(b => b.t)))].sort((a, b) => a - b);
  for (const [pn, a, b] of [['前半 ' + ymd(hStart) + '～', hStart, hSplit], ['後半 ' + ymd(hSplit) + '～', hSplit, END]]) {
    md.push(`### 1 小時・${pn}`, '', AH);
    md.push(arow('★ 高報酬版（日線，同期間）', H4.portfolio(hr, cal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    for (const key of Object.keys(TRH)) for (const [un, uf] of Object.entries(UNI)) for (const [fn, ff] of [['', () => true], ['・大盤TT多', mktLong]]) {
      if (un === '當時成交值前 200' && key.startsWith('B')) continue;
      md.push(arow(`${setName[key[0]]}・${key.split('|')[1]}・${un}${fn}`, account(TRH[key].filter(T => uf(T) && ff(T)), hcal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    }
    for (const r of pickH) for (const [fn, ff] of [['', () => true], ['・大盤TT多', mktLong]]) md.push(arow(`設計版 ${r.lab}・全部${fn}`, account(r.trh.filter(ff), hcal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: a, to: b })));
    md.push('');
  }
  // 滑價加倍
  md.push('## 4. 滑價加倍（每邊 0.25%）：每筆平均淨報酬', '', '| 項目 | 滑價 0.1% | 滑價 0.25% |', '|---|---|---|');
  for (const [lab, tr] of [['日線・你的設定・停利4.5%・全部・2015～', TRD['A|停利 4.5%（3 倍）'].filter(T => T.t >= SPLIT)], ['日線・你的設定・停利2.25%・全部・2015～', TRD['A|停利 2.25%（1.5 倍）'].filter(T => T.t >= SPLIT)],
    ['1 小時・你的設定・停利4.5%・全部', TRH['A|停利 4.5%（3 倍）'].filter(T => T.t >= hStart)], ['1 小時・你的設定・停利2.25%・全部', TRH['A|停利 2.25%（1.5 倍）'].filter(T => T.t >= hStart)]])
    md.push(`| ${lab} | ${sg(tstats(tr, 0.001).avg)}% | ${sg(tstats(tr, 0.0025).avg)}% |`);
  md.push('');
  // 逐年（日線、全部、你的設定、4.5%）
  md.push('## 5. 逐年（日線・全部 825 檔・你的設定）每筆平均淨報酬％ / 筆數', '', '| 年 | 停利 4.5% | 停利 2.25% |', '|---|---|---|');
  for (let y = 2005; y <= 2026; y++) {
    const c = ['A|停利 4.5%（3 倍）', 'A|停利 2.25%（1.5 倍）'].map(k => { const t = TRD[k].filter(T => new Date(T.t + TW).getUTCFullYear() === y); const s = tstats(t); return s.n ? `${sg(s.avg)} / ${s.n}` : '-'; });
    md.push(`| ${y} | ${c.join(' | ')} |`);
  }
  md.push('');
  // 最近訊號，給 Manson 和 TradingView 對照（華邦電＋京元）
  for (const code of ['2344', '2449']) {
    const X = H.find(x => x.code === code), Y = Dby.get(code);
    if (X) { const s = sigH.A.get(code); const r = []; for (let i = X.bars.length - 1; i >= 0 && r.length < 6; i--) if (s[i]) r.push(`${ymdh(X.bars[i].t)} 收 ${X.bars[i].c}`); md.push(`- ${code} 1 小時 ▲（你的設定）：${r.join('、')}`); }
    if (Y) { const s = sigD.A.get(code); const r = []; for (let i = Y.bars.length - 1; i >= 0 && r.length < 6; i--) if (s[i]) r.push(ymd(Y.bars[i].t)); md.push(`- ${code} 日線 ▲（你的設定）：${r.join('、')}`); }
  }
  fs.writeFileSync(path.join(OUT, 'summary2.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { bottomSignal, exhTrades, designTrades, account, tstats, SET };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
