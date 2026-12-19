/*
 * 第五輪：底部起漲型（專找從底部醒來的股票），跟第四輪「高報酬版趨勢回檔」比較
 * ------------------------------------------------------------
 * 先寫好假設（照 backtest-expert 技能）：
 *   S1 長底突破：跌深（近 60 日低點比 250 日高點低 ≥35%）＋近 40 日在 25% 內盤整＋收盤突破盤整高點＋量 ≥ 20 日均量 2 倍
 *   S2 量縮後爆量：跌深＋前 20 日均量 ≤ 再前 100 日均量 7 成（量縮）＋今天量 ≥ 3 倍＋漲 ≥4%＋站上 20 日線
 *   S3 TT 底部翻多：日線 Target Trend 今天由空翻多、空頭至少走了 60 天、而且跌深
 *   S4 站上年線：跌深＋前 120 天至少 100 天在 200 日線下＋今天收盤站上 200 日線＋量 ≥1.5 倍
 *   S5 = S3 再加量 ≥1.5 倍
 *   S6 = S1～S4 任一（綜合）
 * 出場三種：X1 同高報酬版（停損 2.5ATR、移動 3ATR、最多 60 天）
 *           X2 放寬（停損 3ATR、移動 4ATR、最多 120 天，底部股走得慢）
 *           X3 停損放在 20 日低點（1.5～4ATR 之間）、移動 4ATR、最多 120 天
 * 濾網：大盤 TT 多 / 不看大盤；選股池：前三輪 73 檔 / 當時成交值前 200 / 前 400
 * 只用 2005～2014 挑組合，看 2015～2026；滑價加倍壓力測試；鄰近參數敏感度；京元單獨列
 * 成本：手續費 0.1425%×2＋證交稅 0.3%＋滑價每邊 0.1%
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');
const R4 = require('./run4.js');
const { portfolio, tradeRet } = R4;

const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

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
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.val += val; p.vol += v; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, val, vol: v, raw: q.close[i] });
  });
  return bars.filter((b, i) => i === 0 || Math.abs(b.c / bars[i - 1].c - 1) < 0.11);
}

// ---------- 指標 ----------
const smaArr = (a, n) => { const o = new Float64Array(a.length).fill(NaN); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
// 視窗 [i-n, i-1] 的最大/最小（不含今天）
function rollPrev(a, n, isMax) {
  const o = new Float64Array(a.length).fill(NaN), dq = [];
  for (let i = 0; i < a.length; i++) {
    if (i >= n) o[i] = a[dq[0]];
    // 把 a[i] 放進去，給 i+1 用
    while (dq.length && (isMax ? a[dq[dq.length - 1]] <= a[i] : a[dq[dq.length - 1]] >= a[i])) dq.pop();
    dq.push(i);
    while (dq[0] <= i - n) dq.shift();
  }
  return o;
}
function prep5(code, name, bars) {
  const X = R4.prep(code, name, bars);
  const C = bars.map(b => b.c), Hh = bars.map(b => b.h), L = bars.map(b => b.l), V = bars.map(b => b.vol);
  X.s20 = smaArr(C, 20); X.s200 = smaArr(C, 200);
  X.vAvg20 = rollMean(V, 20); X.vAvg100 = rollMean(V, 100);
  X.hh250 = rollPrev(Hh, 250, true); X.ll250 = rollPrev(L, 250, false);
  X.H = { 30: rollPrev(Hh, 30, true), 40: rollPrev(Hh, 40, true), 60: rollPrev(Hh, 60, true) };
  X.Lo = { 20: rollPrev(L, 20, false), 30: rollPrev(L, 30, false), 40: rollPrev(L, 40, false), 60: rollPrev(L, 60, false) };
  X.below = new Int16Array(bars.length); // 前 120 天收在 200 日線下的天數（不含今天）
  let cnt = 0; const bl = C.map((c, i) => (isFinite(X.s200[i]) && c < X.s200[i] ? 1 : 0));
  for (let i = 0; i < bars.length; i++) { X.below[i] = cnt; cnt += bl[i]; if (i >= 120) cnt -= bl[i - 120]; }
  X.shortRun = new Int16Array(bars.length); // 翻多前空頭走了幾天
  let run = 0; for (let i = 0; i < bars.length; i++) { X.shortRun[i] = run; run = X.trend[i] === -1 ? run + 1 : 0; }
  return X;
}
// [i-n, i-1] 平均（不含今天）
function rollMean(a, n) { const o = new Float64Array(a.length).fill(NaN); let s = 0; for (let i = 0; i < a.length; i++) { if (i >= n) o[i] = s / n; s += a[i]; if (i >= n) s -= a[i - n]; } return o; }

// 跌深：近 60 日低點（含今天前）比 250 日高點低多少
const depth = (X, i) => X.Lo[60][i] / X.hh250[i] - 1;
const volX = (X, i) => X.bars[i].vol / X.vAvg20[i];
function makeSig(p) {
  // p: {dd, base, rng, vm}
  return {
    S1: (X, i) => depth(X, i) <= -p.dd && X.H[p.base][i] / X.Lo[p.base][i] - 1 <= p.rng && X.bars[i].c > X.H[p.base][i] && volX(X, i) >= p.vm,
    S2: (X, i) => depth(X, i) <= -p.dd && X.vAvg20[i] <= 0.7 * X.vAvg100[i - 20] && volX(X, i) >= p.vm + 1 && X.bars[i].c / X.bars[i - 1].c - 1 >= 0.04 && X.bars[i].c > X.s20[i],
    S3: (X, i) => X.trend[i] === 1 && X.trend[i - 1] === -1 && X.shortRun[i] >= 60 && depth(X, i) <= -p.dd,
    S4: (X, i) => depth(X, i) <= -(p.dd - 0.05) && X.below[i] >= 100 && X.bars[i].c > X.s200[i] && X.bars[i - 1].c <= X.s200[i - 1] && volX(X, i) >= p.vm - 0.5,
  };
}
const BASEP = { dd: 0.35, base: 40, rng: 0.25, vm: 2 };
function sigSet(p) {
  const s = makeSig(p);
  return { ...s, S5: (X, i) => s.S3(X, i) && volX(X, i) >= 1.5, S6: (X, i) => s.S1(X, i) || s.S2(X, i) || s.S3(X, i) || s.S4(X, i) };
}
const SIGN = { S1: 'S1 長底突破', S2: 'S2 量縮後爆量', S3: 'S3 TT底部翻多', S4: 'S4 站上年線', S5: 'S5 TT底部翻多＋量', S6: 'S6 綜合(S1～S4任一)' };

const EXITS = {
  X1: { name: 'X1 停損2.5ATR・移動3ATR・60天', init: 2.5, trail: 3, maxDays: 60 },
  X2: { name: 'X2 停損3ATR・移動4ATR・120天', init: 3, trail: 4, maxDays: 120 },
  X3: { name: 'X3 停損20日低點・移動4ATR・120天', init: 'low20', trail: 4, maxDays: 120 },
};
function tradesSig(X, sig, ex) {
  const B = X.bars, out = [];
  let i = ex.start || 260;
  while (i < B.length - 1) {
    if (!(isFinite(X.hh250[i]) && isFinite(X.vAvg100[i - 20] || NaN) && isFinite(X.s200[i]) && X.atr[i] && sig(X, i))) { i++; continue; }
    const e = i + 1, P = B[e].o, A = X.atr[i];
    let initDist = ex.init === 'low20' ? Math.min(4 * A, Math.max(1.5 * A, P - Math.min(X.Lo[20][i], B[i].l))) : ex.init * A;
    let hiC = P, xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      hiC = Math.max(hiC, b.c);
      const stop = Math.max(P - initDist, hiC - ex.trail * A);
      if (b.c < stop) { xi = k; xp = b.c; why = b.c > P ? '移動停利' : '停損'; break; }
      if (ex.exitFn && k > e && ex.exitFn(X, k)) { xi = k; xp = b.c; why = '訊號出場'; break; }
      if (k - e + 1 >= ex.maxDays) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) { out.open = { si: i, P, A }; break; }
    const c0 = B[i].c;
    out.push({ code: X.code, X, si: i, e, xi, P, A, fills: [], rem: 1, xp, why, risk: initDist / P,
      t: B[e].t, ts: B[i].t, tx: B[xi].t, rs60: i >= 60 ? c0 / B[i - 60].c - 1 : 0, v20: X.v20[i], hold: xi - e + 1 });
    i = xi + 1;
  }
  return out;
}

function stats(tr, slip = 0.001) {
  const r = tr.map(T => tradeRet(T, slip)), w = r.filter(x => x > 0), l = r.filter(x => x <= 0);
  const n = r.length; if (!n) return { n: 0 };
  const avg = r.reduce((s, x) => s + x, 0) / n, sd = Math.sqrt(r.reduce((s, x) => s + (x - avg) ** 2, 0) / Math.max(1, n - 1));
  const gw = w.reduce((s, x) => s + x, 0), gl = -l.reduce((s, x) => s + x, 0);
  const holds = tr.map(T => T.xi - T.e + 1).sort((a, b) => a - b);
  return { n, win: w.length / n * 100, avg: avg * 100, pf: gl > 0 ? gw / gl : 99, t: avg / (sd / Math.sqrt(n)), aw: w.length ? gw / w.length * 100 : 0, al: l.length ? -gl / l.length * 100 : 0, hold: holds[holds.length >> 1] };
}

async function main() {
  const md = [`# 第五輪：底部起漲型 vs 高報酬版趨勢回檔  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const OLD66 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
    '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
  let uni = await universe();
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD66) if (!have.has(c)) uni.push({ code: c, name: c, yf: c + '.TW' });
  const M = await yahooDaily('^TWII'); const mT = (() => { const X = R4.prep('^TWII', '', M); return X.trend; })(), mI = new Map(M.map((b, i) => [b.t, i]));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const cal = M.map(b => b.t);
  const XS = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await yahooDaily(u.yf); if (B.length > 600) XS.push(prep5(u.code, u.name, B)); } catch (e) { /* 略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  md.push(`選股池 ${uni.length} 檔，抓到 ${XS.length} 檔日線（Yahoo 還原權值）`, '');
  console.log('loaded', XS.length);

  const thr = { 200: new Map(), 400: new Map() };
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 260 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr[200].set(d, vals[Math.min(199, vals.length - 1)] || Infinity); thr[400].set(d, vals[Math.min(399, vals.length - 1)] || Infinity);
  }
  const old = new Set(OLD66);
  const UNIS = { '73檔': T => old.has(T.code), '前200': T => T.v20 >= thr[200].get(T.ts), '前400': T => T.v20 >= thr[400].get(T.ts) };
  const REG = { '不看大盤': () => true, '大盤TT多': T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; } };
  const SIZES = { '冒1%・8檔・15%': { risk: 0.01, maxPos: 8, cap: 0.15 }, '冒1%・5檔・20%': { risk: 0.01, maxPos: 5, cap: 0.2 } };
  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5, R3 = Date.UTC(2023, 8, 1);
  const inP = (T, a, b) => T.t >= a && T.t < b;

  const SIG = sigSet(BASEP);
  const TR = {};
  for (const sk of Object.keys(SIG)) for (const xk of Object.keys(EXITS)) TR[sk + '|' + xk] = XS.flatMap(X => tradesSig(X, SIG[sk], EXITS[xk]));
  // 對照：第四輪高報酬版（趨勢回檔，E 不分批、移動 3ATR）
  const HR = {};
  for (const init of [2.5, 3]) HR[init] = XS.flatMap(X => R4.trades(X, { legs: [], trail: 3, init, maxDays: 60 }));
  const hrC73 = HR[2.5].filter(T => old.has(T.code) && REG['大盤TT多'](T) && T.rs60 > mRs(T.ts));
  const hrC200 = HR[3].filter(T => UNIS['前200'](T) && REG['大盤TT多'](T) && T.rs60 > mRs(T.ts));
  console.log('trades built');

  // ---- 1. 單筆層級 ----
  md.push('## 1. 每一筆交易（當時成交值前 400 大、不看大盤、含滑價每邊 0.1%）', '',
    '| 規則 | 出場 | 筆數 | 勝率 | 每筆平均 | 平均賺/賠 | PF | t值 | 持有中位數(天) | 前段 每筆 / PF | 後段 每筆 / PF / 勝率 | 後段筆數 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const key of Object.keys(TR)) {
    const tr = TR[key].filter(T => UNIS['前400'](T) && T.t >= FROM);
    const a = stats(tr), i1 = stats(tr.filter(T => inP(T, FROM, SPLIT))), o1 = stats(tr.filter(T => inP(T, SPLIT, END)));
    if (!a.n) { md.push(`| ${SIGN[key.split('|')[0]]} | ${key.split('|')[1]} | 0 |`); continue; }
    md.push(`| ${SIGN[key.split('|')[0]]} | ${key.split('|')[1]} | ${a.n} | ${f1(a.win)}% | ${sg(a.avg)}% | ${sg(a.aw)} / ${sg(a.al)} | ${a.pf.toFixed(2)} | ${a.t.toFixed(1)} | ${a.hold} | ${sg(i1.avg)}% / ${(i1.pf || 0).toFixed(2)} | ${sg(o1.avg)}% / ${(o1.pf || 0).toFixed(2)} / ${f1(o1.win)}% | ${o1.n} |`);
  }
  {
    const tr = HR[3].filter(T => UNIS['前400'](T) && T.t >= FROM), a = stats(tr), o1 = stats(tr.filter(T => inP(T, SPLIT, END))), i1 = stats(tr.filter(T => inP(T, FROM, SPLIT)));
    md.push(`| 對照：趨勢回檔(不加濾網) | E停損3 | ${a.n} | ${f1(a.win)}% | ${sg(a.avg)}% | ${sg(a.aw)} / ${sg(a.al)} | ${a.pf.toFixed(2)} | ${a.t.toFixed(1)} | ${a.hold} | ${sg(i1.avg)}% / ${i1.pf.toFixed(2)} | ${sg(o1.avg)}% / ${o1.pf.toFixed(2)} / ${f1(o1.win)}% | ${o1.n} |`);
  }
  md.push('');
  // 大盤濾網對單筆的影響
  md.push('### 大盤 TT 多才買 vs 不看大盤（前 400、X2 出場，後段 2015～）', '', '| 規則 | 不看大盤 每筆 / 勝率 / 筆數 | 大盤TT多 每筆 / 勝率 / 筆數 | 大盤TT空時買 每筆 / 勝率 / 筆數 |', '|---|---|---|---|');
  for (const sk of Object.keys(SIG)) {
    const tr = TR[sk + '|X2'].filter(T => UNIS['前400'](T) && inP(T, SPLIT, END));
    const a = stats(tr), b = stats(tr.filter(REG['大盤TT多'])), c = stats(tr.filter(T => !REG['大盤TT多'](T)));
    md.push(`| ${SIGN[sk]} | ${sg(a.avg)}% / ${f1(a.win)}% / ${a.n} | ${sg(b.avg)}% / ${f1(b.win)}% / ${b.n} | ${sg(c.avg)}% / ${f1(c.win)}% / ${c.n} |`);
  }
  md.push('');

  // ---- 2. 鄰近參數敏感度（單筆、前 400、X2、後段） ----
  md.push('## 2. 參數改一點點，結果會不會崩（前 400、X2 出場、2015～2026 每筆平均 / PF / 筆數）', '');
  const grid = [];
  for (const dd of [0.25, 0.35, 0.45]) for (const vm of [1.5, 2, 3]) for (const base of [30, 40, 60]) for (const rng of [0.2, 0.25, 0.35]) grid.push({ dd, vm, base, rng });
  const sens = {};
  for (const p of grid) {
    const s = sigSet(p);
    for (const sk of ['S1', 'S2', 'S3', 'S4']) {
      if ((sk === 'S3' || sk === 'S4') && (p.base !== 40 || p.rng !== 0.25)) continue;
      if (sk === 'S3' && p.vm !== 2) continue;
      if (sk === 'S2' && (p.base !== 40 || p.rng !== 0.25)) continue;
      const tr = XS.flatMap(X => tradesSig(X, s[sk], EXITS.X2)).filter(T => UNIS['前400'](T) && inP(T, SPLIT, END));
      const st = stats(tr);
      (sens[sk] = sens[sk] || []).push({ p, st });
    }
  }
  for (const sk of Object.keys(sens)) {
    const v = sens[sk].filter(x => x.st.n >= 30), pos = v.filter(x => x.st.avg > 0).length;
    md.push(`### ${SIGN[sk]}：${v.length} 組參數裡 ${pos} 組每筆平均為正`, '', '| 跌深 | 量倍數 | 盤整天數 | 盤整幅度 | 每筆平均 | PF | 勝率 | 筆數 |', '|---|---|---|---|---|---|---|---|');
    for (const x of sens[sk]) md.push(`| ${x.p.dd * 100}% | ${sk === 'S2' ? x.p.vm + 1 : sk === 'S4' ? x.p.vm - 0.5 : x.p.vm} | ${x.p.base} | ${x.p.rng * 100}% | ${sg(x.st.avg)}% | ${(x.st.pf || 0).toFixed(2)} | ${f1(x.st.win)}% | ${x.st.n} |`);
    md.push('');
  }
  console.log('sens done');

  // ---- 3. 帳戶網格 ----
  const rows = [];
  for (const [un, uf] of Object.entries(UNIS)) for (const [rn, rf] of Object.entries(REG)) for (const key of Object.keys(TR)) {
    const c = TR[key].filter(T => uf(T) && rf(T));
    for (const [sn, s] of Object.entries(SIZES)) {
      const o = { slip: 0.001, ...s };
      rows.push({ un, rn, key, sn, c, ins: portfolio(c, cal, { ...o, from: FROM, to: SPLIT }), oos: portfolio(c, cal, { ...o, from: SPLIT, to: END }), r3: portfolio(c, cal, { ...o, from: R3, to: END }) });
    }
  }
  console.log('grid', rows.length);
  const lab = r => `${SIGN[r.key.split('|')[0]]}・${r.key.split('|')[1]}・${r.un}・${r.rn}・${r.sn}`;
  const H = '| 組合 | 前段 年化 / 回落 / 勝率 | 後段 年化 | 後段 每月 | 後段 賺錢月 | 後段 最大回落 | 後段 最差月 | 後段 勝率 | 後段 每月筆數 | 最近3年 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|---|';
  const R = (r, nm) => `| ${nm || lab(r)} | ${sg(r.ins.cagr)}% / ${f1(r.ins.dd)}% / ${f1(r.ins.win)}% | ${sg(r.oos.cagr)}% | ${sg(r.oos.mAvg)}% | ${f1(r.oos.mPos)}% | ${f1(r.oos.dd)}% | ${sg(r.oos.mWorst)}% | ${f1(r.oos.win)}% | ${f1(r.oos.perM)} | ${sg(r.r3.cagr)}% / ${f1(r.r3.dd)}% |`;
  const med = a => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
  const grp = (name, keyf) => {
    const g = new Map(); for (const r of rows) { const k = keyf(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    md.push(`### 依「${name}」分組（中位數）`, '', '| 選項 | 前段年化 | 後段年化 | 後段每月 | 後段最大回落 | 後段勝率 |', '|---|---|---|---|---|---|');
    for (const [k, v] of g) md.push(`| ${k} | ${sg(med(v.map(r => r.ins.cagr)))}% | ${sg(med(v.map(r => r.oos.cagr)))}% | ${sg(med(v.map(r => r.oos.mAvg)))}% | ${f1(med(v.map(r => r.oos.dd)))}% | ${f1(med(v.map(r => r.oos.win)))}% |`);
    md.push('');
  };
  md.push(`## 3. 帳戶模擬（${rows.length} 組，每天按收盤價算資產）`, '');
  grp('規則', r => SIGN[r.key.split('|')[0]]); grp('出場', r => r.key.split('|')[1]); grp('選股池', r => r.un); grp('大盤濾網', r => r.rn); grp('部位', r => r.sn);

  const calmar = s => s.cagr / Math.max(5, -s.dd);
  // 對照組
  const base73 = { ins: portfolio(hrC73, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: FROM, to: SPLIT }), oos: portfolio(hrC73, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: SPLIT, to: END }), r3: portfolio(hrC73, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: R3, to: END }) };
  const base200 = { ins: portfolio(hrC200, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: FROM, to: SPLIT }), oos: portfolio(hrC200, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: SPLIT, to: END }), r3: portfolio(hrC200, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: R3, to: END }) };
  md.push('## 4. 每種規則只看前段（2005～2014）挑最好的一組，到後段的表現，跟高報酬版並排', '', H,
    R(base73, '**對照：高報酬版趨勢回檔（73 檔・大盤TT多・強勢股・冒1%・8檔）**'), R(base200, '**對照：高報酬版趨勢回檔（前200）**'));
  const bestBy = {};
  for (const sk of Object.keys(SIG)) {
    const b = rows.filter(r => r.key.startsWith(sk + '|') && r.ins.n >= 20).sort((a, b2) => calmar(b2.ins) - calmar(a.ins))[0];
    if (b) { bestBy[sk] = b; md.push(R(b)); }
  }
  md.push('');
  // 誠實版：只在前 200 / 前 400 裡挑
  md.push('### 只在「當時成交值前 200 / 前 400」裡挑（較沒倖存者偏差）', '', H);
  const bestHonest = {};
  for (const sk of Object.keys(SIG)) {
    const b = rows.filter(r => r.key.startsWith(sk + '|') && r.un !== '73檔' && r.ins.n >= 20).sort((a, b2) => calmar(b2.ins) - calmar(a.ins))[0];
    if (b) { bestHonest[sk] = b; md.push(R(b)); }
  }
  md.push('');
  const top = rows.filter(r => r.ins.n >= 20).sort((a, b) => calmar(b.ins) - calmar(a.ins)).slice(0, 8);
  md.push('### 全部組合只看前段挑最好的 8 組', '', H, ...top.map(r => R(r)), '');

  // ---- 5. 壓力測試 + 逐年：誠實版裡前段最好的那一組 ----
  const best = rows.filter(r => r.un !== '73檔' && r.ins.n >= 20).sort((a, b) => calmar(b.ins) - calmar(a.ins))[0];
  md.push('## 5. 底部起漲推薦組合（前 200/400 裡前段最好）壓力測試', '', `**${lab(best)}**`, '', '| 情境 | 期間 | 年化 | 每月 | 賺錢月 | 最大回落 | 最差月 | 勝率 | 每月筆數 |', '|---|---|---|---|---|---|---|---|---|');
  const sz = SIZES[best.sn];
  for (const [nm, slip] of [['滑價 0.1%', 0.001], ['滑價加倍 0.25%', 0.0025]]) for (const [pn, a, b] of [['2005～2014', FROM, SPLIT], ['2015～2026', SPLIT, END], ['最近3年', R3, END]]) {
    const p = portfolio(best.c, cal, { ...sz, slip, from: a, to: b });
    md.push(`| ${nm} | ${pn} | ${sg(p.cagr)}% | ${sg(p.mAvg)}% | ${f1(p.mPos)}% | ${f1(p.dd)}% | ${sg(p.mWorst)}% | ${f1(p.win)}% | ${f1(p.perM)} |`);
  }
  md.push('');
  const yrOf = c => { const p = portfolio(c, cal, { slip: 0.001, ...SIZES['冒1%・8檔・15%'], from: FROM, to: END }); const yr = new Map(); for (const x of p.mr) { const y = x.m.slice(0, 4); yr.set(y, (yr.get(y) || 1) * (1 + x.r)); } return yr; };
  const yB = yrOf(best.c), yH = yrOf(hrC200), yH73 = yrOf(hrC73);
  // 合併：趨勢回檔(前200) + 底部推薦，一起排隊搶 8 個位子
  const comb = hrC200.concat(best.c);
  const yC = yrOf(comb);
  md.push('### 逐年（冒1%・8檔・15%）', '', '| 年 | 底部起漲推薦 | 高報酬版(前200) | 高報酬版(73檔) | 兩者合併 |', '|---|---|---|---|---|', ...[...yH].map(([y, v]) => `| ${y} | ${sg(((yB.get(y) || 1) - 1) * 100)}% | ${sg((v - 1) * 100)}% | ${sg(((yH73.get(y) || 1) - 1) * 100)}% | ${sg(((yC.get(y) || 1) - 1) * 100)}% |`), '');
  {
    const o = { slip: 0.001, ...SIZES['冒1%・8檔・15%'] };
    const c = { ins: portfolio(comb, cal, { ...o, from: FROM, to: SPLIT }), oos: portfolio(comb, cal, { ...o, from: SPLIT, to: END }), r3: portfolio(comb, cal, { ...o, from: R3, to: END }) };
    md.push('### 合併成一個帳戶（趨勢回檔前200 ＋ 底部推薦，共用 8 個位子）', '', H, R(base200, '只有趨勢回檔(前200)'), R(best, '只有底部起漲推薦'), R(c, '合併'), '');
    // 月報酬相關性
    const mB = new Map(portfolio(best.c, cal, { ...o, from: SPLIT, to: END }).mr.map(x => [x.m, x.r])), mH = portfolio(hrC200, cal, { ...o, from: SPLIT, to: END }).mr;
    const pairs = mH.filter(x => mB.has(x.m)).map(x => [x.r, mB.get(x.m)]);
    const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length, my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
    const cov = pairs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), vx = pairs.reduce((s, p) => s + (p[0] - mx) ** 2, 0), vy = pairs.reduce((s, p) => s + (p[1] - my) ** 2, 0);
    md.push(`兩種方法 2015～ 月報酬相關係數：${(cov / Math.sqrt(vx * vy)).toFixed(2)}（越低越能互補）`, '');
  }

  // ---- 6. 京元 ----
  const K = XS.find(X => X.code === '2449');
  md.push('## 6. 京元電子（2449）單獨看', '', '| 規則 | 出場 | 全期 筆數 / 勝率 / 每筆 | 2015～ 筆數 / 勝率 / 每筆 | 最近3年 筆數 / 勝率 / 每筆 |', '|---|---|---|---|---|');
  for (const sk of Object.keys(SIG)) for (const xk of ['X1', 'X2']) {
    const tr = XS.filter(X => X.code === '2449').flatMap(X => tradesSig(X, SIG[sk], EXITS[xk])).filter(T => T.t >= FROM);
    const a = stats(tr), o = stats(tr.filter(T => T.t >= SPLIT)), r3 = stats(tr.filter(T => T.t >= R3));
    const s = x => x.n ? `${x.n} / ${f1(x.win)}% / ${sg(x.avg)}%` : '0';
    md.push(`| ${SIGN[sk]} | ${xk} | ${s(a)} | ${s(o)} | ${s(r3)} |`);
  }
  { const tr = HR[2.5].filter(T => T.code === '2449' && T.t >= FROM), a = stats(tr), o = stats(tr.filter(T => T.t >= SPLIT)), r3 = stats(tr.filter(T => T.t >= R3)); const s = x => x.n ? `${x.n} / ${f1(x.win)}% / ${sg(x.avg)}%` : '0'; md.push(`| 對照：高報酬版趨勢回檔 | E停損2.5 | ${s(a)} | ${s(o)} | ${s(r3)} |`); }
  md.push('');
  if (K) {
    const all = Object.keys(SIG).filter(k => k !== 'S6').flatMap(sk => tradesSig(K, SIG[sk], EXITS.X2).map(T => ({ sk, T }))).filter(o => o.T.t >= Date.UTC(2015, 0, 1)).sort((a, b) => a.T.t - b.T.t);
    md.push('### 京元 2015 年以來每一次底部訊號（X2 出場）', '', '| 規則 | 訊號日 | 買進(還原價) | 出場日 | 原因 | 報酬 | 天數 |', '|---|---|---|---|---|---|---|');
    for (const { sk, T } of all) md.push(`| ${SIGN[sk]} | ${ymd(T.ts)} | ${T.P.toFixed(1)} | ${ymd(T.tx)} | ${T.why} | ${sg(tradeRet(T, 0.001) * 100)}% | ${T.hold} |`);
    const j = K.bars.length - 1;
    md.push('', `京元 ${ymd(K.bars[j].t)} 收 ${K.bars[j].raw}，日線TT ${K.trend[j] > 0 ? '多' : '空'}，離 250 日高點 ${sg((K.bars[j].c / K.hh250[j] - 1) * 100)}%，近 60 日低點離 250 日高點 ${sg(depth(K, j) * 100)}%`, '');
  }

  // ---- 7. 最近 20 個交易日出現的底部訊號（前 400） ----
  const lastD = cal[cal.length - 1], recentFrom = cal[Math.max(0, cal.length - 20)];
  const rec = [];
  for (const X of XS) for (const sk of ['S1', 'S2', 'S3', 'S4']) {
    for (let k = X.bars.length - 1; k >= 260 && X.bars[k].t >= recentFrom; k--) {
      if (!(isFinite(X.hh250[k]) && isFinite(X.s200[k]) && X.atr[k])) continue;
      if (SIG[sk](X, k) && X.v20[k] >= thr[400].get(X.bars[k].t)) rec.push({ X, k, sk });
    }
  }
  rec.sort((a, b) => b.X.bars[b.k].t - a.X.bars[a.k].t);
  md.push(`## 7. 最近 20 個交易日（到 ${ymd(lastD)}）出現的底部訊號（成交值前 400）`, '', rec.length ? '| 日期 | 股票 | 規則 | 當天收盤 | 現在收盤 | 日線TT |\n|---|---|---|---|---|---|' : '沒有', ...rec.slice(0, 60).map(o => `| ${ymd(o.X.bars[o.k].t)} | ${o.X.code} ${o.X.name} | ${SIGN[o.sk]} | ${o.X.bars[o.k].raw} | ${o.X.bars[o.X.bars.length - 1].raw} | ${o.X.trend[o.X.bars.length - 1] > 0 ? '多' : '空'} |`), '');
  md.push(`大盤 ${ymd(M[M.length - 1].t)} 日線TT ${mT[M.length - 1] > 0 ? '多' : '空'}`, '');
  fs.writeFileSync(path.join(OUT, 'summary5.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { universe, yahooDaily, depth, prep5, tradesSig, sigSet, BASEP, EXITS, stats };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
