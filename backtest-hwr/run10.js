/*
 * 第十輪：「轉強進場」vs 現行「拉回進場」（RSI2<25）
 * ------------------------------------------------------------
 * 問題（Manson 2026-12-21）：等 RSI2 跌回 25 才買，會不會錯過剛轉強、一路往上的股票？
 * 做法：只換「進場訊號」，其他全部和現行高報酬波段版一樣：
 *   選股池：當時 20 日均成交值前 200 ＋ 前三輪 73 檔
 *   濾網：訊號日 大盤（加權）日線 TT 多、個股 60 日漲幅比大盤強
 *   出場：隔天開盤買；收盤跌破 進場價−3ATR 停損；收盤跌破 最高收盤−3ATR 移動停利；最多 60 天
 *   帳戶：每筆冒 1%、最多 8 檔、單檔 15%、同天訊號多時 60 日最強先買；成本 手續費×2＋稅＋滑價每邊 0.1%
 *   樣本：2005～2014 前段（挑）、2015～2026 後段（驗證）
 *   穩健性：①相鄰參數 ②每 3 年分段 ③成本加倍
 * 進場候選：
 *   A  現行：日線 TT 多＋RSI2 收盤 < 25
 *   B  日線 TT 翻多當天
 *   C  日線 TT 多＋收盤創 20 日新高
 *   D  日線 TT 多＋RSI2 從 < 25 回升到 > 50 的第一天（跌完轉頭）
 *   E  EMA20 上穿 EMA60（第六輪的亮點），同樣出場；另附第六輪原版（死亡交叉才賣）
 *   F  A 或 C（拉回、突破都買）；F2  A 或 B
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');
const { prep, tradeRet } = require('./run4.js');

const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(1);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const FEE = 0.001425, TAX = 0.003;

async function getJson(url, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 404/.test(String(e))) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }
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
  return list;
}
async function yahooDaily(sym) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}&includePrePost=false&events=div,split`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const adj = (r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose) || null;
  const bars = [];
  (r.timestamp || []).forEach((ts, i) => {
    let o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i] || 0;
    if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return;
    const val = c * v;
    const f = adj && adj[i] ? adj[i] / c : 1;
    o *= f; h *= f; l *= f; c *= f; h = Math.max(h, o, c); l = Math.min(l, o, c);
    const t = dayOf(ts * 1000), p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.val += val; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, val, raw: q.close[i] });
  });
  return bars.filter((b, i) => i === 0 || Math.abs(b.c / bars[i - 1].c - 1) < 0.11);
}
function ttTrend(bars) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), 10), sl = TT.sma(bars.map(b => b.l), 10);
  const trend = new Int8Array(n);
  let pu = null, pd = null;
  for (let i = 0; i < n; i++) {
    const up = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null, dn = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
    if (i > 0) {
      const c = bars[i].c, pc = bars[i - 1].c;
      const cu = up != null && pu != null && c > up && pc <= pu, cd = dn != null && pd != null && c < dn && pc >= pd;
      trend[i] = cu ? 1 : cd ? -1 : trend[i - 1];
    }
    pu = up; pd = dn;
  }
  return trend;
}
function ema(a, n) { const o = new Float64Array(a.length).fill(NaN), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { e = e == null ? a[i] : a[i] * k + e * (1 - k); if (i >= n * 2) o[i] = e; } return o; }
const ELENS = [10, 20, 30, 50, 60, 100];
function prep10(code, name, bars) {
  const X = prep(code, name, bars);
  X.trend = ttTrend(bars);                  // 同 run4（prep 裡已算，這裡確保一致）
  const C = bars.map(b => b.c);
  X.E = {}; for (const n of ELENS) X.E[n] = ema(C, n);
  // 前 N 天（不含今天）最高收盤
  X.HH = {};
  for (const N of [10, 20, 55]) {
    const o = new Float64Array(bars.length).fill(Infinity);
    for (let i = N; i < bars.length; i++) { let m = -Infinity; for (let k = i - N; k < i; k++) if (C[k] > m) m = C[k]; o[i] = m; }
    X.HH[N] = o;
  }
  // 最近一次翻多是幾天前
  X.flipAgo = new Int32Array(bars.length).fill(99999);
  let lf = -99999;
  for (let i = 1; i < bars.length; i++) { if (X.trend[i] === 1 && X.trend[i - 1] !== 1) lf = i; X.flipAgo[i] = X.trend[i] === 1 ? i - lf : 99999; }
  return X;
}

// ---------- 訊號 ----------
const ok = v => isFinite(v);
const S = {
  pull: th => (X, i) => X.trend[i] === 1 && X.rsi2[i] < th,
  flip: N => (X, i) => X.flipAgo[i] < N,                   // N=1：翻多當天
  high: (N, needTT = true) => (X, i) => (!needTT || X.trend[i] === 1) && X.bars[i].c > X.HH[N][i],
  turn: (th, up) => (X, i) => X.trend[i] === 1 && X.rsi2[i - 1] < th && X.rsi2[i] > up,
  cross: (a, b) => (X, i) => ok(X.E[b][i - 1]) && X.E[a][i] > X.E[b][i] && X.E[a][i - 1] <= X.E[b][i - 1],
  or: (...fs) => (X, i) => fs.some(f => f(X, i)),
};
const crossDn = (a, b) => (X, k) => X.E[a][k] < X.E[b][k];
const EX = { init: 3, trail: 3, maxDays: 60 };
const EXHOLD = { init: 3, trail: 99, maxDays: 250, exitFn: crossDn(20, 60) };

function tradesSig(X, sig, ex) {
  const B = X.bars, out = [];
  let i = 420;
  while (i < B.length - 1) {
    if (!(X.atr[i] && sig(X, i))) { i++; continue; }
    const e = i + 1, P = B[e].o, A = X.atr[i], initDist = ex.init * A;
    let hiC = P, xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      hiC = Math.max(hiC, b.c);
      const stop = Math.max(P - initDist, hiC - ex.trail * A);
      if (b.c < stop) { xi = k; xp = b.c; why = b.c > P ? '移動停利' : '停損'; break; }
      if (ex.exitFn && k > e && ex.exitFn(X, k)) { xi = k; xp = b.c; why = '訊號出場'; break; }
      if (k - e + 1 >= ex.maxDays) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) break;
    const c0 = B[i].c;
    out.push({ code: X.code, X, si: i, e, xi, P, A, fills: [], rem: 1, xp, why, risk: initDist / P,
      t: B[e].t, ts: B[i].t, tx: B[xi].t, rs60: i >= 60 ? c0 / B[i - 60].c - 1 : 0, v20: X.v20[i], gap: B[e].o / c0 - 1 });
    i = xi + 1;
  }
  return out;
}

// ---------- 帳戶（同 run4 的 portfolio，多記「平均持股比例」） ----------
function portfolio(cands, cal, o) {
  const byDay = new Map();
  for (const T of cands) { if (T.t < o.from || T.t >= o.to) continue; if (!byDay.has(T.t)) byDay.set(T.t, []); byDay.get(T.t).push(T); }
  for (const v of byDay.values()) v.sort((a, b) => b.rs60 - a.rs60);
  let cash = 1, eq = 1, pk = 1, dd = 0, expo = 0, nd = 0;
  const pos = [], curve = [], taken = [];
  for (const d of cal) {
    if (d < o.from || d >= o.to) continue;
    for (const T of byDay.get(d) || []) {
      if (pos.length >= o.maxPos || pos.some(p => p.T.code === T.code)) continue;
      const want = Math.min(o.cap * eq, o.risk * eq / T.risk), use = Math.min(want, cash);
      if (use < 0.25 * want || use <= 0) continue;
      const sh = use / (T.P * (1 + o.slip) * (1 + FEE));
      cash -= use; pos.push({ T, sh, cost: use }); taken.push(T);
    }
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j], T = p.T;
      if (T.tx <= d) { cash += p.sh * T.xp * (1 - o.slip) * (1 - FEE - TAX); pos.splice(j, 1); }
    }
    let mv = 0;
    for (const p of pos) { const k = p.T.X.idx.get(d); const c = k != null ? p.T.X.bars[k].c : (p.last || p.T.P); p.last = c; mv += p.sh * c; }
    eq = cash + mv; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1);
    expo += mv / eq; nd++;
    curve.push([d, eq]);
  }
  const me = new Map(); for (const [d, e] of curve) me.set(ymd(d).slice(0, 7), e);
  const mr = []; let prev = 1; for (const [m, e] of me) { mr.push({ m, r: e / prev - 1 }); prev = e; }
  const yrs = curve.length / 245;
  const wins = taken.filter(T => tradeRet(T, o.slip) > 0).length;
  const sorted = mr.map(x => x.r).sort((a, b) => a - b);
  return { eq, dd: dd * 100, cagr: (Math.pow(eq, 1 / Math.max(yrs, 0.1)) - 1) * 100, mAvg: mr.reduce((s, x) => s + x.r, 0) / Math.max(1, mr.length) * 100,
    mWorst: (sorted[0] || 0) * 100, n: taken.length, win: taken.length ? wins / taken.length * 100 : 0, mr, expo: nd ? expo / nd * 100 : 0, taken };
}
function stats(tr, slip = 0.001) {
  const r = tr.map(T => tradeRet(T, slip)), n = r.length; if (!n) return { n: 0 };
  const w = r.filter(x => x > 0), l = r.filter(x => x <= 0);
  const gw = w.reduce((s, x) => s + x, 0), gl = -l.reduce((s, x) => s + x, 0);
  const holds = tr.map(T => T.xi - T.e + 1).sort((a, b) => a - b);
  const gaps = tr.map(T => T.gap).sort((a, b) => a - b);
  return { n, win: w.length / n * 100, avg: (gw - gl) / n * 100, pf: gl > 0 ? gw / gl : 99, hold: holds[holds.length >> 1], risk: tr.reduce((s, T) => s + T.risk, 0) / n * 100, gap: gaps[gaps.length >> 1] * 100 };
}

async function main() {
  const OLD73 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
    '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
  const uni = await universe();
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD73) if (!have.has(c)) uni.push({ code: c, name: c, yf: c + '.TW' });
  const M = await yahooDaily('^TWII'); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const cal = M.map(b => b.t);
  const XS = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await yahooDaily(u.yf); if (B.length > 600) XS.push(prep10(u.code, u.name, B)); } catch (e) { /* 略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log('loaded', XS.length);

  const thr = new Map();
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr.set(d, vals[Math.min(199, vals.length - 1)] || Infinity);
  }
  const old = new Set(OLD73);
  const inPool = T => T.v20 >= thr.get(T.ts) || old.has(T.code);
  const mktOk = T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; };
  const rsOk = T => T.rs60 > mRs(T.ts);
  const build = (sig, ex = EX, filt = true) => XS.flatMap(X => tradesSig(X, sig, ex)).filter(T => inPool(T) && (!filt || (mktOk(T) && rsOk(T))));

  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5, R3 = Date.UTC(2023, 8, 1);
  const SLIP = 0.001, SLIP2 = 0.001 + (2 * FEE + TAX + 2 * 0.001) / 2;
  const sizing = { risk: 0.01, maxPos: 8, cap: 0.15 };
  const run = (c, from, to, slip = SLIP) => portfolio(c, cal, { ...sizing, slip, from, to });
  if (process.env.MODE === 'r11') return r11();
  function r11() {
    // 第十一輪：拉回進場（現行 A）＋ EMA20 跌破 EMA60 才賣
    const hold = (a = 20, b = 60, o = {}) => ({ init: 3, trail: 99, maxDays: 250, exitFn: crossDn(a, b), ...o });
    const belowE = n => (X, k) => X.bars[k].c < X.E[n][k];
    const bld = (sig, ex, o = {}) => XS.flatMap(X => tradesSig(X, sig, ex)).filter(T => (o.pool200 ? T.v20 >= thr.get(T.ts) : inPool(T)) && mktOk(T) && rsOk(T) && (!o.emaUp || T.X.E[20][T.si] > T.X.E[60][T.si]));
    const runS = (c, from, to, s = {}, slip = SLIP) => portfolio(c, cal, { ...sizing, ...s, slip, from, to });
    const md = [`# 第十一輪：拉回進場＋死亡交叉出場  ${new Date().toISOString().slice(0, 16)}Z`, '',
      `抓到 ${XS.length} 檔。進場 = 現行（日線TT多＋RSI2<25、大盤日線多、60日比大盤強、當時成交值前200＋73檔、隔天開盤買）。出場 H = 收盤跌破 進場價−3ATR 停損，否則抱到 EMA20 收在 EMA60 之下（死亡交叉）當天收盤賣，最多 250 天。帳戶：每筆冒 1%、最多 8 檔、單檔 15%。`, ''];
    const A = build(S.pull(25)), H = bld(S.pull(25), hold());
    // 1. 每筆
    md.push('## 1. 每一筆交易', '', '| 版本 | 期間 | 筆數 | 勝率 | 每筆平均 | PF | 抱幾天(中位數) | 平均賺 / 平均賠 |', '|---|---|---|---|---|---|---|---|');
    const st2 = tr => { const r = tr.map(T => tradeRet(T, SLIP)); const w = r.filter(x => x > 0), l = r.filter(x => x <= 0); return `${(w.reduce((s, x) => s + x, 0) / Math.max(1, w.length) * 100).toFixed(1)}% / ${(l.reduce((s, x) => s + x, 0) / Math.max(1, l.length) * 100).toFixed(1)}%`; };
    for (const [n, c] of [['A 現行', A], ['H 拉回＋死亡交叉', H]]) for (const [pn, a, b] of [['前段', FROM, SPLIT], ['後段', SPLIT, END]]) {
      const tr = c.filter(T => T.t >= a && T.t < b), s = stats(tr);
      md.push(`| ${n} | ${pn} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${f1(s.pf)} | ${s.hold} | ${st2(tr)} |`);
    }
    const why = {}; for (const T of H.filter(T => T.t >= SPLIT)) why[T.why] = (why[T.why] || 0) + 1;
    const hs = H.filter(T => T.t >= SPLIT).map(T => T.xi - T.e + 1).sort((a, b) => a - b), pq = f => hs[Math.floor(f * (hs.length - 1))];
    const day1 = H.filter(T => T.t >= SPLIT && T.xi - T.e + 1 <= 2).length;
    md.push('', `H 後段出場原因：${Object.entries(why).map(([k, v]) => `${k} ${v}`).join('、')}；抱的天數 25%/50%/75%/90% = ${pq(0.25)}/${pq(0.5)}/${pq(0.75)}/${pq(0.9)} 天；買進 2 天內就因死亡交叉或停損出場 ${day1} 筆（進場時 EMA20 已在 EMA60 之下 ${H.filter(T => T.t >= SPLIT && !(T.X.E[20][T.si] > T.X.E[60][T.si])).length} 筆）`, '');
    // 2. 帳戶
    const H2 = '| 版本 | 前段 年化 / 回落 | 後段 年化 | 後段 回落 | 後段 每月 | 後段 賺錢月 | 後段 最差月 | 後段 勝率 | 後段 筆數 | 持股比例 | 最近 3 年 年化 / 回落 | 後段 成本加倍 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|---|---|---|';
    const row = (n, c, s = {}) => { const i = runS(c, FROM, SPLIT, s), o = runS(c, SPLIT, END, s), r3 = runS(c, R3, END, s), o2 = runS(c, SPLIT, END, s, SLIP2); const mp = o.mr.filter(x => x.r > 0).length / o.mr.length * 100;
      return { o, line: `| ${n} | ${sg(i.cagr)}% / ${f1(i.dd)}% | ${sg(o.cagr)}% | ${f1(o.dd)}% | ${sg(o.mAvg)}% | ${f1(mp)}% | ${sg(o.mWorst)}% | ${f1(o.win)}% | ${o.n} | ${f1(o.expo)}% | ${sg(r3.cagr)}% / ${f1(r3.dd)}% | ${sg(o2.cagr)}% / ${f1(o2.dd)}% |` }; };
    const rA = row('A 現行', A), rH = row('H 拉回＋死亡交叉', H);
    md.push('## 2. 帳戶主比較', '', H2, rA.line, rH.line, '');
    // 3. 相鄰參數
    const NB = [
      ['出場：EMA10/30 死亡交叉', bld(S.pull(25), hold(10, 30))], ['出場：EMA20/50', bld(S.pull(25), hold(20, 50))], ['出場：EMA20/60（H）', H], ['出場：EMA20/100', bld(S.pull(25), hold(20, 100))], ['出場：EMA30/60', bld(S.pull(25), hold(30, 60))],
      ['出場：收盤跌破 EMA60', bld(S.pull(25), { init: 3, trail: 99, maxDays: 250, exitFn: belowE(60) })], ['出場：收盤跌破 EMA100', bld(S.pull(25), { init: 3, trail: 99, maxDays: 250, exitFn: belowE(100) })],
      ['進場 RSI2<15', bld(S.pull(15), hold())], ['進場 RSI2<35', bld(S.pull(35), hold())],
      ['停損 2.5ATR', bld(S.pull(25), hold(20, 60, { init: 2.5 }))], ['停損 3.5ATR', bld(S.pull(25), hold(20, 60, { init: 3.5 }))],
      ['最多抱 120 天', bld(S.pull(25), hold(20, 60, { maxDays: 120 }))], ['最多抱 500 天', bld(S.pull(25), hold(20, 60, { maxDays: 500 }))],
      ['加保護：或跌破最高收盤−6ATR', bld(S.pull(25), hold(20, 60, { trail: 6 }))], ['加保護：或跌破最高收盤−8ATR', bld(S.pull(25), hold(20, 60, { trail: 8 }))],
      ['只買進場時 EMA20>EMA60 的', bld(S.pull(25), hold(), { emaUp: true })],
    ];
    md.push('## 3. 穩健性①：相鄰參數（一次只改一項）', '', H2);
    for (const [n, c] of NB) md.push(row(n, c).line);
    md.push('', '### 部位大小', '', H2);
    for (const [n, s] of [['每筆冒 0.5%・8 檔', { risk: 0.005 }], ['每筆冒 1%・6 檔・單檔 17%', { maxPos: 6, cap: 0.17 }], ['每筆冒 1%・10 檔・單檔 12%', { maxPos: 10, cap: 0.12 }]]) { md.push(row('A ' + n, A, s).line, row('H ' + n, H, s).line); }
    md.push('', '### 選股池：只用當時成交值前 200（拿掉事後挑的 73 檔，看倖存者偏差）', '', H2, row('A 只用前 200', build(S.pull(25)).filter(T => T.v20 >= thr.get(T.ts))).line, row('H 只用前 200', bld(S.pull(25), hold(), { pool200: true })).line, '');
    // 4. 3 年分段
    const SEG = [[2005, 2008], [2008, 2011], [2011, 2014], [2014, 2017], [2017, 2020], [2020, 2023], [2023, 2027]];
    md.push('## 4. 穩健性②：每 3 年分段（總報酬 / 最大回落）', '', '| 期間 | A 現行 | H | H 減 A |', '|---|---|---|---|');
    let w = 0;
    for (const [a, b] of SEG) { const ra = runS(A, Date.UTC(a, 0, 1), Date.UTC(b, 0, 1)), rh = runS(H, Date.UTC(a, 0, 1), Date.UTC(b, 0, 1)); const ta = (ra.eq - 1) * 100, th = (rh.eq - 1) * 100; if (th > ta) w++; md.push(`| ${a}～${b - 1} | ${sg(ta)}% / ${f1(ra.dd)}% | ${sg(th)}% / ${f1(rh.dd)}% | ${sg(th - ta)} |`); }
    md.push('', `H 贏 A：${w} / ${SEG.length} 段`, '');
    // 5. 逐年
    const yr = c => { const p = runS(c, FROM, END); const y = new Map(); for (const x of p.mr) { const k = x.m.slice(0, 4); y.set(k, (y.get(k) || 1) * (1 + x.r)); } return y; };
    const ya = yr(A), yh = yr(H);
    md.push('## 5. 逐年', '', '| 年 | A | H |', '|---|---|---|', ...[...ya.keys()].map(k => `| ${k} | ${sg(((ya.get(k) || 1) - 1) * 100)}% | ${sg(((yh.get(k) || 1) - 1) * 100)}% |`), '');
    // 6. 隨機進場對照（同樣出場、同樣濾網，只是在日線TT多的日子裡隨機挑）
    let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    let nUp = 0, nSig = 0; for (const X of XS) for (let i = 420; i < X.bars.length; i++) if (X.trend[i] === 1) { nUp++; if (X.rsi2[i] < 25) nSig++; }
    const rate = nSig / Math.max(1, nUp);   // 和 RSI2<25 一樣多的機會
    const rr = [];
    for (let k = 0; k < 30; k++) { const c = bld((X, i) => X.trend[i] === 1 && rnd() < rate, hold()); const o = runS(c, SPLIT, END); rr.push(o.cagr); }
    rr.sort((a, b) => a - b);
    const pv = (rr.filter(x => x >= rH.o.cagr).length + 1) / (rr.length + 1);
    md.push('## 6. 隨機進場對照（日線TT多的日子隨機買、同樣出場與濾網，30 次）', '', `後段年化：隨機中位數 ${sg(rr[15])}%、最好 ${sg(rr[29])}%、最差 ${sg(rr[0])}%；H ${sg(rH.o.cagr)}%；隨機贏過 H 的機率 p ≈ ${pv.toFixed(2)}`, '');
    // 7. 蒙地卡羅回落（後段月報酬，3 個月一塊重抽，12 年，2000 次）
    const mc = mr => { const r = mr.map(x => x.r), n = r.length, dds = [], bad = []; let s2 = 777; const rn = () => { s2 = (s2 * 1103515245 + 12345) % 2147483648; return s2 / 2147483648; };
      for (let t = 0; t < 2000; t++) { let e = 1, pk = 1, dd = 0, yv = 1, badY = 0; const seq = []; while (seq.length < n) { const j = Math.floor(rn() * (n - 2)); seq.push(r[j], r[j + 1], r[j + 2]); }
        seq.slice(0, n).forEach((x, m) => { e *= 1 + x; pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); yv *= 1 + x; if (m % 12 === 11) { if (yv < 0.85) badY++; yv = 1; } }); dds.push(dd); bad.push(badY / Math.floor(n / 12)); }
      dds.sort((a, b) => a - b); return { d50: dds[1000] * 100, d5: dds[100] * 100, d1: dds[20] * 100, pBad: bad.reduce((s, x) => s + x, 0) / bad.length * 100 }; };
    const ma = mc(rA.o.mr), mh = mc(rH.o.mr);
    md.push('## 7. 蒙地卡羅回落（後段月報酬重抽 2000 次）', '', '| 版本 | 回落中位數 | 最差 5% | 最差 1% | 某一年賠超過 15% 的機率 |', '|---|---|---|---|---|',
      `| A 現行 | ${f1(ma.d50)}% | ${f1(ma.d5)}% | ${f1(ma.d1)}% | ${f1(ma.pBad)}% |`, `| H | ${f1(mh.d50)}% | ${f1(mh.d5)}% | ${f1(mh.d1)}% | ${f1(mh.pBad)}% |`, '');
    // 8. 60 萬實際金額
    const C0 = 600000;
    md.push('## 8. 換成 60 萬看（後段 2015～2026 起始 60 萬）', '', `A：期末約 ${Math.round(C0 * rA.o.eq / 1e4)} 萬，最大回落 ${f1(rA.o.dd)}%；H：期末約 ${Math.round(C0 * rH.o.eq / 1e4)} 萬，最大回落 ${f1(rH.o.dd)}%。`, '');


    fs.writeFileSync(path.join(OUT, 'summary11-hold.md'), md.join('\n'));
    console.log(md.join('\n'));
  }

  const MAIN = [
    ['A 現行：TT多＋RSI2<25（拉回）', S.pull(25)],
    ['B 日線TT翻多當天', S.flip(1)],
    ['C TT多＋收盤創20日新高', S.high(20)],
    ['D TT多＋RSI2從<25回升到>50', S.turn(25, 50)],
    ['E EMA20上穿EMA60（同出場）', S.cross(20, 60)],
    ['E′ EMA20上穿EMA60（死亡交叉才賣，第六輪版）', S.cross(20, 60), EXHOLD],
    ['F A或C（拉回＋突破都買）', S.or(S.pull(25), S.high(20))],
    ['F2 A或B（拉回＋翻多都買）', S.or(S.pull(25), S.flip(1))],
  ];
  const C = MAIN.map(([n, s, ex]) => [n, build(s, ex)]);
  console.log('built');

  const md = [`# 第十輪：轉強進場 vs 拉回進場  ${new Date().toISOString().slice(0, 16)}Z`, '',
    `抓到 ${XS.length} 檔日線。只換進場訊號；選股池（當時成交值前 200＋73 檔）、大盤日線多、60 日比大盤強、停損 3ATR、移動 3ATR、最多 60 天、每筆冒 1%、最多 8 檔、單檔 15% 都和現行相同。`, ''];

  md.push('## 1. 每一筆交易（通過全部濾網，含滑價每邊 0.1%）', '', '| 進場 | 期間 | 筆數 | 勝率 | 每筆平均 | PF | 抱幾天(中位數) | 停損距離(平均) | 隔天開盤跳空(中位數) |', '|---|---|---|---|---|---|---|---|---|');
  for (const [n, c] of C) for (const [pn, a, b] of [['前段', FROM, SPLIT], ['後段', SPLIT, END]]) {
    const s = stats(c.filter(T => T.t >= a && T.t < b));
    md.push(`| ${n} | ${pn} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${f1(s.pf)} | ${s.hold} | ${f1(s.risk)}% | ${sg(s.gap)}% |`);
  }
  md.push('');

  md.push('## 2. 帳戶模擬（主比較）', '', '| 進場 | 前段 年化 / 回落 | 後段 年化 | 後段 回落 | 後段 每月 | 後段 最差月 | 後段 勝率 | 後段 筆數 | 後段 平均持股比例 | 最近 3 年 年化 / 回落 | 後段 成本加倍 年化 / 回落 |', '|---|---|---|---|---|---|---|---|---|---|---|');
  const RES = {};
  for (const [n, c] of C) {
    const i = run(c, FROM, SPLIT), o = run(c, SPLIT, END), r3 = run(c, R3, END), o2 = run(c, SPLIT, END, SLIP2);
    RES[n] = { i, o, r3, o2 };
    md.push(`| ${n} | ${sg(i.cagr)}% / ${f1(i.dd)}% | ${sg(o.cagr)}% | ${f1(o.dd)}% | ${sg(o.mAvg)}% | ${sg(o.mWorst)}% | ${f1(o.win)}% | ${o.n} | ${f1(o.expo)}% | ${sg(r3.cagr)}% / ${f1(r3.dd)}% | ${sg(o2.cagr)}% / ${f1(o2.dd)}% |`);
  }
  md.push('');

  // 3. 相鄰參數
  const NB = [
    ['A', 'RSI2<15', S.pull(15)], ['A', 'RSI2<25（現行）', S.pull(25)], ['A', 'RSI2<35', S.pull(35)],
    ['B', '翻多當天', S.flip(1)], ['B', '翻多 3 天內', S.flip(3)], ['B', '翻多 5 天內', S.flip(5)], ['B', '翻多 10 天內', S.flip(10)],
    ['C', '10 日新高', S.high(10)], ['C', '20 日新高', S.high(20)], ['C', '55 日新高', S.high(55)], ['C', '20 日新高（不看個股TT）', S.high(20, false)],
    ['D', '<15 → >50', S.turn(15, 50)], ['D', '<25 → >25', S.turn(25, 25)], ['D', '<25 → >50', S.turn(25, 50)], ['D', '<25 → >70', S.turn(25, 70)], ['D', '<35 → >50', S.turn(35, 50)],
    ['E', 'EMA10/30', S.cross(10, 30)], ['E', 'EMA20/50', S.cross(20, 50)], ['E', 'EMA20/60', S.cross(20, 60)], ['E', 'EMA30/60', S.cross(30, 60)],
    ['F', 'A 或 10 日新高', S.or(S.pull(25), S.high(10))], ['F', 'A 或 20 日新高', S.or(S.pull(25), S.high(20))], ['F', 'A 或 55 日新高', S.or(S.pull(25), S.high(55))],
  ];
  md.push('## 3. 穩健性①：相鄰參數（帳戶，年化 / 最大回落）', '', '| 組 | 參數 | 前段 | 後段 | 最近 3 年 |', '|---|---|---|---|---|');
  for (const [g, n, s] of NB) {
    const c = build(s), i = run(c, FROM, SPLIT), o = run(c, SPLIT, END), r3 = run(c, R3, END);
    md.push(`| ${g} | ${n} | ${sg(i.cagr)}% / ${f1(i.dd)}% | ${sg(o.cagr)}% / ${f1(o.dd)}% | ${sg(r3.cagr)}% / ${f1(r3.dd)}% |`);
  }
  md.push('');
  // 3b. E′（死亡交叉才賣）的相鄰參數
  const hold = (a, b, trail = 99) => ({ init: 3, trail, maxDays: 250, exitFn: crossDn(a, b) });
  const NB2 = [
    ['EMA10/30 死亡交叉才賣', S.cross(10, 30), hold(10, 30)], ['EMA20/50 死亡交叉才賣', S.cross(20, 50), hold(20, 50)],
    ['EMA20/60 死亡交叉才賣', S.cross(20, 60), hold(20, 60)], ['EMA30/60 死亡交叉才賣', S.cross(30, 60), hold(30, 60)],
    ['EMA20/60 死亡交叉或移動 4ATR', S.cross(20, 60), hold(20, 60, 4)], ['EMA20/60 死亡交叉或移動 5ATR', S.cross(20, 60), hold(20, 60, 5)],
    ['EMA20/60 死亡交叉才賣・停損 2.5ATR', S.cross(20, 60), { ...hold(20, 60), init: 2.5 }],
    ['EMA20/60 死亡交叉才賣・不看比大盤強', S.cross(20, 60), hold(20, 60), 'noRs'],
    ['EMA20/60 死亡交叉才賣・不看大盤', S.cross(20, 60), hold(20, 60), 'noMkt'],
    ['對照：B 翻多當天，但改成死亡交叉才賣', S.flip(1), hold(20, 60)],
    ['對照：A 拉回，但改成死亡交叉才賣', S.pull(25), hold(20, 60)],
  ];
  md.push('### 3b. E′（EMA 黃金交叉、死亡交叉才賣）的相鄰參數（年化 / 最大回落）', '', '| 參數 | 前段 | 後段 | 最近 3 年 | 後段 成本加倍 | 後段 最差月 | 後段 筆數 |', '|---|---|---|---|---|---|---|');
  for (const [n, s, ex, drop] of NB2) {
    const c = XS.flatMap(X => tradesSig(X, s, ex)).filter(T => inPool(T) && (drop === 'noMkt' || mktOk(T)) && (drop === 'noRs' || rsOk(T)));
    const i = run(c, FROM, SPLIT), o = run(c, SPLIT, END), r3 = run(c, R3, END), o2 = run(c, SPLIT, END, SLIP2);
    md.push(`| ${n} | ${sg(i.cagr)}% / ${f1(i.dd)}% | ${sg(o.cagr)}% / ${f1(o.dd)}% | ${sg(r3.cagr)}% / ${f1(r3.dd)}% | ${sg(o2.cagr)}% / ${f1(o2.dd)}% | ${sg(o.mWorst)}% | ${o.n} |`);
  }
  md.push('');

  // 4. 每 3 年分段
  const SEG = [[2005, 2008], [2008, 2011], [2011, 2014], [2014, 2017], [2017, 2020], [2020, 2023], [2023, 2027]];
  const A = C[0][1];
  md.push('## 4. 穩健性②：每 3 年分段（期間總報酬；括號 = 贏 A 的段數）', '', '| 期間 | ' + C.map(([n]) => n.split(' ')[0]).join(' | ') + ' |', '|---|' + C.map(() => '---').join('|') + '|');
  const segW = C.map(() => 0), segRows = [];
  for (const [a, b] of SEG) {
    const ra = (run(A, Date.UTC(a, 0, 1), Date.UTC(b, 0, 1)).eq - 1) * 100;
    const cells = C.map(([, c], k) => { const r = (run(c, Date.UTC(a, 0, 1), Date.UTC(b, 0, 1)).eq - 1) * 100; if (k > 0 && r > ra) segW[k]++; return sg(r) + '%'; });
    segRows.push(`| ${a}～${b - 1} | ${cells.join(' | ')} |`);
  }
  md.push(...segRows, `| 贏 A 的段數 | - | ${segW.slice(1).map(x => `${x} / ${SEG.length}`).join(' | ')} |`, '');

  // 5. 大盤大漲月 / 下跌月的平均月報酬（後段）
  const mm = new Map(); for (const b of M) mm.set(ymd(b.t).slice(0, 7), b.c);
  const mret = new Map(); let pv = null; for (const [m, c] of mm) { if (pv) mret.set(m, c / pv - 1); pv = c; }
  const bucket = [['大盤大漲月（> +5%）', r => r > 0.05], ['大盤小漲月（0～5%）', r => r >= 0 && r <= 0.05], ['大盤下跌月（< 0）', r => r < 0]];
  md.push('## 5. 你擔心的情況：大盤大漲的月份誰賺比較多？（後段 2015～26，帳戶每月平均報酬）', '', '| 進場 | ' + bucket.map(b => b[0]).join(' | ') + ' |', '|---|' + bucket.map(() => '---').join('|') + '|');
  for (const [n] of C) {
    const mr = RES[n].o.mr;
    const cells = bucket.map(([, f]) => { const v = mr.filter(x => mret.has(x.m) && f(mret.get(x.m))); return `${sg(v.reduce((s, x) => s + x.r, 0) / Math.max(1, v.length) * 100)}%（${v.length} 個月）`; });
    md.push(`| ${n} | ${cells.join(' | ')} |`);
  }
  md.push('');

  // 6. 逐年
  const yrMap = c => { const p = run(c, FROM, END); const y = new Map(); for (const x of p.mr) { const k = x.m.slice(0, 4); y.set(k, (y.get(k) || 1) * (1 + x.r)); } return y; };
  const YS = C.map(([, c]) => yrMap(c));
  const tw = new Map(); for (const [m, r] of mret) { const k = m.slice(0, 4); tw.set(k, (tw.get(k) || 1) * (1 + r)); }
  md.push('## 6. 逐年報酬', '', '| 年 | 加權指數 | ' + C.map(([n]) => n.split(' ')[0]).join(' | ') + ' |', '|---|---|' + C.map(() => '---').join('|') + '|');
  for (const k of YS[0].keys()) md.push(`| ${k} | ${sg(((tw.get(k) || 1) - 1) * 100)}% | ${YS.map(y => sg(((y.get(k) || 1) - 1) * 100) + '%').join(' | ')} |`);
  md.push('');

  // 7. 最近的訊號（看今天各規則會挑到什麼）
  const lastD = cal[cal.length - 1];
  md.push(`## 7. ${ymd(lastD)} 收盤後各規則的訊號（通過大盤、比大盤強、選股池）`, '');
  const mOk = mT[mT.length - 1] === 1;
  md.push(`大盤日線 TT：${mOk ? '多' : '空'}`, '');
  for (const [n, s] of MAIN.slice(0, 5)) {
    const hits = [];
    for (const X of XS) {
      const k = X.idx.get(lastD); if (k == null || k < 420) continue;
      if (!s(X, k)) continue;
      const rs = X.bars[k].c / X.bars[k - 60].c - 1;
      if (!(X.v20[k] >= thr.get(lastD) || old.has(X.code)) || !(rs > mRs(lastD))) continue;
      hits.push(`${X.code}${X.name && X.name !== X.code ? ' ' + X.name : ''}`);
    }
    md.push(`- ${n}：${hits.length} 檔${hits.length ? '（' + hits.slice(0, 25).join('、') + (hits.length > 25 ? '…' : '') + '）' : ''}`);
  }
  md.push('');

  fs.writeFileSync(path.join(OUT, 'summary10-entry.md'), md.join('\n'));
  console.log(md.join('\n'));
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
