/*
 * 第四輪：把「勝率」和「月報酬」一起往上推（照 backtest-expert 技能的流程）
 * ------------------------------------------------------------
 * 假設（先寫好再測）：
 *   H1 選股範圍變大 → 機會變多 → 資金閒置少 → 月報酬變高（勝率不變）
 *      範圍 = 每天「過去 20 日平均成交值」前 100 / 200 名（當時的排名，不偷看今天）
 *   H2 同一天多檔訊號時，先買「60 日漲幅最強」的（領頭羊）→ 每筆賺更多
 *   H3 大盤（加權指數）日線 TT 多才買 → 回落變小
 *   H4 部位更集中（每筆冒 1～2%、同時 3～8 檔）→ 月報酬變高，但回落也變大
 *   H5 不對稱分批停利（1/3 在 1ATR、1/3 在 2ATR、1/3 抱）→ 勝率變高
 * 進場規則不變：日線 TT 多＋RSI(2) 收盤 < 25 → 隔天開盤買
 * 帳戶模擬：每天用收盤價算資產（不是只在賣出時才算），只用現金、不融資
 * 驗證：2005～2014 挑組合，2015～2026 看結果；滑價加倍壓力測試；京元單獨列
 * 成本：手續費 0.1425%×2＋證交稅 0.3%＋滑價每邊 0.1%（壓力測試 0.25%）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');

const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const yearOf = ms => new Date(ms + TW).getUTCFullYear();
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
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
    const val = c * v;                 // 成交值（用原始價）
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
function rsi(bars, n) {
  const out = new Float32Array(bars.length).fill(NaN);
  let ag = 0, al = 0;
  for (let i = 1; i < bars.length; i++) {
    const ch = bars[i].c - bars[i - 1].c, g = Math.max(ch, 0), l = Math.max(-ch, 0);
    if (i <= n) { ag += g / n; al += l / n; if (i === n) out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
  }
  return out;
}
function prep(code, name, bars) {
  const X = { code, name, bars, trend: ttTrend(bars), rsi2: rsi(bars, 2), atr: TT.atr(bars, 14), idx: new Map(bars.map((b, i) => [b.t, i])) };
  const v20 = new Float64Array(bars.length); let s = 0;
  for (let i = 0; i < bars.length; i++) { s += bars[i].val; if (i >= 20) s -= bars[i - 20].val; v20[i] = i >= 19 ? s / 20 : 0; }
  X.v20 = v20;
  return X;
}

// ---------- 單檔交易（跟帳戶無關，一檔一次一筆） ----------
// ex: {init, legs:[[ATR倍數, 比例],...], trail, maxDays}
function trades(X, ex, th = 25) {
  const B = X.bars, out = [];
  let i = 420;
  while (i < B.length - 1) {
    if (!(X.trend[i] === 1 && X.rsi2[i] < th)) { i++; continue; }
    const e = i + 1, P = B[e].o, A = X.atr[i];
    if (!A) { i++; continue; }
    const fills = [], tg = ex.legs.map(([m, f]) => ({ px: P + m * A, f, done: false }));
    let hiC = P, rem = 1, xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      for (const g of tg) if (!g.done && b.h >= g.px) { g.done = true; fills.push({ k, px: Math.max(b.o, g.px), f: g.f }); rem -= g.f; }
      if (rem <= 1e-9) { xi = k; xp = b.c; why = '全部停利'; rem = 0; break; }
      hiC = Math.max(hiC, b.c);
      let stop = fills.length ? P * 1.006 : P - ex.init * A;
      if (ex.trail) stop = Math.max(stop, hiC - ex.trail * A);
      if (b.c < stop) { xi = k; xp = b.c; why = fills.length ? '移動停利' : '停損'; break; }
      if (k - e + 1 >= ex.maxDays) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) break;
    const c0 = B[i].c;
    out.push({ code: X.code, X, si: i, e, xi, P, A, fills, rem, xp, why, risk: ex.init * A / P,
      t: B[e].t, ts: B[i].t, tx: B[xi].t, rs60: i >= 60 ? c0 / B[i - 60].c - 1 : 0, v20: X.v20[i], rsi: X.rsi2[i] });
    i = xi + 1;
  }
  return out;
}
const tradeRet = (T, slip) => {
  const buy = T.P * (1 + slip) * (1 + FEE);
  let r = 0;
  for (const f of T.fills) r += f.f * (f.px * (1 - slip) * (1 - FEE - TAX) / buy - 1);
  if (T.rem > 0) r += T.rem * (T.xp * (1 - slip) * (1 - FEE - TAX) / buy - 1);
  return r;
};

// ---------- 帳戶（每天按收盤價算資產） ----------
function portfolio(cands, cal, o) {
  // cands: 已通過濾網的交易；o: {risk, maxPos, cap, slip, from, to}
  const byDay = new Map();
  for (const T of cands) { if (T.t < o.from || T.t >= o.to) continue; if (!byDay.has(T.t)) byDay.set(T.t, []); byDay.get(T.t).push(T); }
  const rk = o.rank || ((a, b) => b.rs60 - a.rs60);
  for (const v of byDay.values()) v.sort(rk);
  let cash = 1, eq = 1, pk = 1, dd = 0;
  const pos = [], curve = [], taken = [];
  let skipped = 0;
  for (const d of cal) {
    if (d < o.from || d >= o.to) continue;
    // 1) 開盤買進
    const list = byDay.get(d) || [];
    for (const T of list) {
      if (pos.length >= o.maxPos || pos.some(p => p.T.code === T.code)) { skipped++; continue; }
      const want = Math.min(o.cap * eq, o.risk * (T.m == null ? 1 : T.m) * eq / T.risk), use = Math.min(want, cash);
      if (use < 0.25 * want || use <= 0) { skipped++; continue; }
      const sh = use / (T.P * (1 + o.slip) * (1 + FEE));
      cash -= use; pos.push({ T, sh0: sh, sh, cost: use, got: 0 }); taken.push(T);
    }
    // 2) 盤中停利、收盤出場
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j], T = p.T, B = T.X.bars;
      p.fd = p.fd || new Set();
      T.fills.forEach((f, fi) => { if (!p.fd.has(fi) && B[f.k].t <= d) { p.fd.add(fi); const g = p.sh0 * f.f * f.px * (1 - o.slip) * (1 - FEE - TAX); cash += g; p.got += g; p.sh -= p.sh0 * f.f; } });
      if (T.tx <= d) { if (p.sh > 1e-12) { const g = p.sh * T.xp * (1 - o.slip) * (1 - FEE - TAX); cash += g; p.got += g; } p.r = p.got / p.cost - 1; pos.splice(j, 1); }
    }
    // 3) 收盤算資產
    let mv = 0;
    for (const p of pos) { const k = p.T.X.idx.get(d); const c = k != null ? p.T.X.bars[k].c : (p.last || p.T.P); p.last = c; mv += p.sh * c; }
    eq = cash + mv; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1);
    curve.push([d, eq]);
  }
  // 月報酬
  const me = new Map(); for (const [d, e] of curve) me.set(ymd(d).slice(0, 7), e);
  const mr = []; let prev = 1; for (const [m, e] of me) { mr.push({ m, r: e / prev - 1 }); prev = e; }
  const yrs = curve.length / 245;
  const wins = taken.filter(T => tradeRet(T, o.slip) > 0).length;
  const sorted = mr.map(x => x.r).sort((a, b) => a - b);
  return { eq, dd: dd * 100, cagr: (Math.pow(eq, 1 / Math.max(yrs, 0.1)) - 1) * 100, mAvg: mr.reduce((s, x) => s + x.r, 0) / Math.max(1, mr.length) * 100,
    mMed: (sorted[sorted.length >> 1] || 0) * 100, mPos: mr.filter(x => x.r > 0).length / Math.max(1, mr.length) * 100, mWorst: (sorted[0] || 0) * 100, mBest: (sorted[sorted.length - 1] || 0) * 100,
    takenList: taken, n: taken.length, win: taken.length ? wins / taken.length * 100 : 0, perM: taken.length / Math.max(1, mr.length), skipped, mr, curve,
    m10: mr.filter(x => x.r >= 0.1).length / Math.max(1, mr.length) * 100 };
}

const EXITS = {
  'A 一半@1.5ATR、其餘移動3ATR': { legs: [[1.5, 0.5]], trail: 3 },
  'B 1/3@1ATR、1/3@2ATR、其餘移動3ATR': { legs: [[1, 1 / 3], [2, 1 / 3]], trail: 3 },
  'C 一半@1ATR、其餘移動3ATR': { legs: [[1, 0.5]], trail: 3 },
  'D 1/3@1ATR、1/3@2.5ATR、其餘移動4ATR': { legs: [[1, 1 / 3], [2.5, 1 / 3]], trail: 4 },
  'E 不分批、移動3ATR': { legs: [], trail: 3 },
};
const SIZES = { '每筆冒1%・最多5檔・單檔20%': { risk: 0.01, maxPos: 5, cap: 0.2 }, '每筆冒1%・最多8檔・單檔15%': { risk: 0.01, maxPos: 8, cap: 0.15 },
  '每筆冒1.5%・最多4檔・單檔30%': { risk: 0.015, maxPos: 4, cap: 0.3 }, '每筆冒2%・最多3檔・單檔40%': { risk: 0.02, maxPos: 3, cap: 0.4 } };

async function main() {
  const md = [`# 第四輪：推高勝率與月報酬  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const OLD66 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
    '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
  let uni = await universe();
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD66) if (!have.has(c)) uni.push({ code: c, name: c, yf: c + '.TW' });
  md.push(`選股池：今天成交量 ≥ 300 張的上市櫃股票＋前三輪的 73 檔，共 ${uni.length} 檔（每天再用「當時」20 日均成交值排名）`, '');
  const M = await yahooDaily('^TWII'); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const cal = M.map(b => b.t);
  const XS = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await yahooDaily(u.yf); if (B.length > 600) XS.push(prep(u.code, u.name, B)); } catch (e) { /* 抓不到就略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  md.push(`抓到 ${XS.length} 檔日線`, '');
  console.log('loaded', XS.length);

  // 當時的成交值排名門檻
  const thr = { 100: new Map(), 200: new Map() };
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr[100].set(d, vals[Math.min(99, vals.length - 1)] || Infinity); thr[200].set(d, vals[Math.min(199, vals.length - 1)] || Infinity);
  }
  const old = new Set(OLD66);
  const UNIS = { '前三輪 73 檔': T => old.has(T.code), '當時成交值前 200': T => T.v20 >= thr[200].get(T.ts), '當時成交值前 100': T => T.v20 >= thr[100].get(T.ts) };
  const REG = { '不看大盤': () => true, '大盤TT多': T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; } };
  const LEAD = { '不限': () => true, '比大盤強(60日)': T => T.rs60 > mRs(T.ts) };

  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5, R3 = Date.UTC(2023, 8, 1);
  const base = { slip: 0.001 };
  const TR = {};
  for (const [en, e] of Object.entries(EXITS)) for (const init of [2.5, 3]) {
    const key = en + '|' + init;
    TR[key] = XS.flatMap(X => trades(X, { ...e, init, maxDays: 60 }));
  }
  console.log('trades built');

  if (process.env.MODE === 'fund') {
    // 第九輪：基本面品質門檻（月營收年增 > 0 且 近四季 ROE > 10%）——只加這一條，其他規則不變
    const FD = path.join(__dirname, '..', 'fund', 'data');
    const rd = (sub) => { const o = {}; const dir = path.join(FD, sub); if (!fs.existsSync(dir)) return o; for (const f of fs.readdirSync(dir)) o[f.replace('.json', '')] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return o; };
    const TWd = (y, m, d) => Date.UTC(y, m - 1, d) - TW;     // 台北時間當天 0 點
    // 月營收：Y 年 M 月的營收，下個月 11 日起才能用（法定 10 日前公布）
    const REV = new Map();   // code -> [[可用日, 年增率%]]
    for (const [k, o] of Object.entries(rd('rev'))) {
      const [, y, m] = k.split('-').map(Number); const Y = y + 1911;
      const av = m === 12 ? TWd(Y + 1, 1, 11) : TWd(Y, m + 1, 11);
      for (const [c, [cur, ly, pct]] of Object.entries(o)) { const g = ly > 0 ? (cur / ly - 1) * 100 : null; if (g == null) continue; if (!REV.has(c)) REV.set(c, []); REV.get(c).push([av, g]); }
    }
    for (const v of REV.values()) v.sort((a, b) => a[0] - b[0]);
    // 季報：累計淨利 → 近四季淨利；權益取本季與去年同季平均。可用日保守取：Q1→6/1、Q2→9/1、Q3→12/1、Q4→隔年 4/1
    const IS = rd('is'), BS = rd('bs');
    const q = (o, mk, y, s, c) => { const t = o[`${mk}-${y}-${s}`]; const r = t && t[c]; return r ? (r[0] != null ? r[0] : r[1]) : null; };
    const ROEQ = new Map();
    const QAV = (Y, s) => s === 1 ? TWd(Y, 6, 1) : s === 2 ? TWd(Y, 9, 1) : s === 3 ? TWd(Y, 12, 1) : TWd(Y + 1, 4, 1);
    for (const k of Object.keys(IS)) {
      const [mk, ys, ss] = k.split('-'); const y = +ys, s = +ss;
      for (const c of Object.keys(IS[k])) {
        const cum = q(IS, mk, y, s, c), cumLY = q(IS, mk, y - 1, s, c), annLY = q(IS, mk, y - 1, 4, c);
        const ttm = s === 4 ? cum : (cum != null && cumLY != null && annLY != null ? cum + annLY - cumLY : null);
        const e1 = q(BS, mk, y, s, c), e0 = q(BS, mk, y - 1, s, c);
        const eq = e1 != null && e0 != null ? (e1 + e0) / 2 : e1;
        if (ttm == null || !(eq > 0)) continue;
        if (!ROEQ.has(c)) ROEQ.set(c, []); ROEQ.get(c).push([QAV(y + 1911, s), ttm / eq * 100]);
      }
    }
    for (const v of ROEQ.values()) v.sort((a, b) => a[0] - b[0]);
    // 年度財務分析表的 ROE：Y 年度，隔年 5/1 起才能用
    const ROEA = new Map();
    for (const [k, o] of Object.entries(rd('ratio'))) { const [, y] = k.split('-').map(Number); const av = TWd(y + 1911 + 1, 5, 1); for (const [c, v] of Object.entries(o)) { if (v == null) continue; if (!ROEA.has(c)) ROEA.set(c, []); ROEA.get(c).push([av, v]); } }
    for (const v of ROEA.values()) v.sort((a, b) => a[0] - b[0]);
    const last = (arr, t, maxAge) => { if (!arr) return null; let r = null; for (const x of arr) { if (x[0] <= t) r = x; else break; } return r && t - r[0] <= maxAge * 864e5 ? r[1] : null; };
    const revOf = (c, t) => last(REV.get(c), t, 70);
    const roeOf = (c, t, src) => src === 'annual' ? last(ROEA.get(c), t, 430) : (last(ROEQ.get(c), t, 200) ?? last(ROEA.get(c), t, 430));

    // 抽查：台積電 2330 的累計淨利（看是不是累計數）與 ROE
    const md9 = [`# 第九輪：基本面品質門檻（月營收年增、近四季 ROE）  ${new Date().toISOString().slice(0, 16)}Z`, ''];
    const chk = [];
    for (const y of [112, 113]) for (let s = 1; s <= 4; s++) chk.push(`${y}Q${s} 淨利 ${q(IS, 'sii', y, s, '2330')} 權益 ${q(BS, 'sii', y, s, '2330')}`);
    md9.push('抽查 2330（仟元）：' + chk.join('；'), '', `2330 ROE（季）最後幾筆：${(ROEQ.get('2330') || []).slice(-4).map(x => ymd(x[0]) + ' ' + x[1].toFixed(1)).join('、')}`, `2330 ROE（年）最後幾筆：${(ROEA.get('2330') || []).slice(-4).map(x => ymd(x[0]) + ' ' + x[1].toFixed(1)).join('、')}`, `2330 月營收年增最後幾筆：${(REV.get('2330') || []).slice(-3).map(x => ymd(x[0]) + ' ' + x[1].toFixed(1)).join('、')}`, '');
    md9.push(`資料筆數：月營收 ${REV.size} 檔、季 ROE ${ROEQ.size} 檔、年 ROE ${ROEA.size} 檔`, '');

    const KEY = 'E 不分批、移動3ATR|3';
    const inUni = T => UNIS['當時成交值前 200'](T) || old.has(T.code);
    const ttOk = T => REG['大盤TT多'](T), rsOk = T => LEAD['比大盤強(60日)'](T);
    const ALL = TR[KEY].filter(inUni).map(T => ({ ...T, g: revOf(T.code, T.ts), roe: roeOf(T.code, T.ts), roeA: roeOf(T.code, T.ts, 'annual') }));
    const baseA = ALL.filter(T => ttOk(T) && rsOk(T));
    const pass = (T, gMin, rMin, miss = false, src) => { const g = T.g, r = src === 'annual' ? T.roeA : T.roe; if (g == null || r == null) return miss; return g > gMin && r > rMin; };
    const SLIP = 0.001, SLIP2 = 0.001 + (2 * FEE + TAX + 2 * 0.001) / 2;  // 成本加倍：多出一份「手續費＋稅＋滑價」平均攤到兩邊
    const sizing = { risk: 0.01, maxPos: 8, cap: 0.15 };
    const run = (c, from, to, slip = SLIP) => portfolio(c, cal, { ...sizing, slip, from, to });

    // 資料覆蓋率
    md9.push('## 0. 資料覆蓋率（基準 A 的候選訊號裡，有基本面資料的比例）', '', '| 期間 | 訊號數 | 有月營收 | 有 ROE（季優先） | 有 ROE（只用年報） | 兩項都通過（年增>0、ROE>10%） |', '|---|---|---|---|---|---|');
    for (const [pn, a, b] of [['2005～2014', FROM, SPLIT], ['2015～2026', SPLIT, END]]) {
      const s = baseA.filter(T => T.t >= a && T.t < b), pc = f => f1(s.filter(f).length / Math.max(1, s.length) * 100) + '%';
      md9.push(`| ${pn} | ${s.length} | ${pc(T => T.g != null)} | ${pc(T => T.roe != null)} | ${pc(T => T.roeA != null)} | ${pc(T => pass(T, 0, 10))} |`);
    }
    md9.push('');

    // 1. 每筆交易：通過 vs 沒通過
    md9.push('## 1. 每一筆交易：通過門檻 vs 沒通過（基準 A 的訊號，含滑價每邊 0.1%）', '', '| 期間 | 組別 | 筆數 | 勝率 | 每筆平均 | 每筆中位數 |', '|---|---|---|---|---|---|');
    const stat = arr => { const r = arr.map(T => tradeRet(T, SLIP)).sort((x, y) => x - y); return `${r.length} | ${f1(r.filter(x => x > 0).length / Math.max(1, r.length) * 100)}% | ${sg(r.reduce((s, x) => s + x, 0) / Math.max(1, r.length) * 100)}% | ${sg((r[r.length >> 1] || 0) * 100)}%`; };
    for (const [pn, a, b] of [['2005～2014', FROM, SPLIT], ['2015～2026', SPLIT, END]]) {
      const s = baseA.filter(T => T.t >= a && T.t < b);
      md9.push(`| ${pn} | 通過 | ${stat(s.filter(T => pass(T, 0, 10)))} |`, `| ${pn} | 沒通過（有資料） | ${stat(s.filter(T => T.g != null && T.roe != null && !pass(T, 0, 10)))} |`, `| ${pn} | 缺資料 | ${stat(s.filter(T => T.g == null || T.roe == null))} |`);
    }
    md9.push('');

    // 2. 帳戶：主比較
    const VARS = [
      ['A 基準（現在的高報酬波段版）', baseA],
      ['B 加門檻：年增>0 且 ROE>10%（缺資料不買）', baseA.filter(T => pass(T, 0, 10))],
      ['B2 同上，但缺資料照買', baseA.filter(T => pass(T, 0, 10, true))],
      ['只看月營收年增>0', baseA.filter(T => T.g != null && T.g > 0)],
      ['只看 ROE>10%', baseA.filter(T => T.roe != null && T.roe > 10)],
      ['B 但 ROE 只用年報（較舊）', baseA.filter(T => pass(T, 0, 10, false, 'annual'))],
      ['規則能否拿掉①：B 拿掉「比大盤強」', ALL.filter(T => ttOk(T) && pass(T, 0, 10))],
      ['規則能否拿掉②：B 拿掉「大盤日線多」', ALL.filter(T => rsOk(T) && pass(T, 0, 10))],
      ['對照：A 拿掉「比大盤強」', ALL.filter(T => ttOk(T))],
    ];
    const H9 = '| 版本 | 前段 2005～14 年化 / 回落 | 後段 2015～26 年化 | 後段回落 | 後段每月 | 後段最差月 | 後段勝率 | 後段筆數 | 後段 成本加倍 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|';
    md9.push('## 2. 帳戶模擬（60 萬、零股、每筆冒 1%、最多 8 檔、單檔 15%）', '', H9);
    for (const [n, c] of VARS) {
      const i = run(c, FROM, SPLIT), o = run(c, SPLIT, END), o2 = run(c, SPLIT, END, SLIP2);
      md9.push(`| ${n} | ${sg(i.cagr)}% / ${f1(i.dd)}% | ${sg(o.cagr)}% | ${f1(o.dd)}% | ${sg(o.mAvg)}% | ${sg(o.mWorst)}% | ${f1(o.win)}% | ${o.n} | ${sg(o2.cagr)}% / ${f1(o2.dd)}% |`);
    }
    md9.push('');

    // 3. 相鄰門檻（後段）
    const GS = [-10, 0, 10, 20, 30], RS = [5, 8, 10, 12, 15];
    md9.push('## 3. 穩健性①：相鄰門檻（後段 2015～26 年化 / 最大回落；A 基準見上表）', '', '| 年增門檻 \\ ROE 門檻 | ' + RS.map(r => `> ${r}%`).join(' | ') + ' |', '|---|' + RS.map(() => '---').join('|') + '|');
    for (const g of GS) { const cells = RS.map(r => { const o = run(baseA.filter(T => pass(T, g, r)), SPLIT, END); return `${sg(o.cagr)}% / ${f1(o.dd)}%`; }); md9.push(`| > ${g}% | ${cells.join(' | ')} |`); }
    md9.push('');

    // 4. 每 3 年分段
    const SEG = [[2005, 2008], [2008, 2011], [2011, 2014], [2014, 2017], [2017, 2020], [2020, 2023], [2023, 2027]];
    md9.push('## 4. 穩健性②：每 3 年分段（報酬 / 最大回落）', '', '| 期間 | A 基準 | B 加門檻 | B 減 A |', '|---|---|---|---|');
    let bw = 0;
    for (const [a, b] of SEG) {
      const ra = run(baseA, Date.UTC(a, 0, 1), Date.UTC(b, 0, 1)), rb = run(baseA.filter(T => pass(T, 0, 10)), Date.UTC(a, 0, 1), Date.UTC(b, 0, 1));
      const ta = (ra.eq - 1) * 100, tb = (rb.eq - 1) * 100; if (tb > ta) bw++;
      md9.push(`| ${a}～${b - 1} | ${sg(ta)}% / ${f1(ra.dd)}% | ${sg(tb)}% / ${f1(rb.dd)}% | ${sg(tb - ta)} |`);
    }
    md9.push('', `B 贏 A 的分段：${bw} / ${SEG.length}`, '');

    // 5. 逐年
    const yr = c => { const p = run(c, FROM, END); const y = new Map(); for (const x of p.mr) { const k = x.m.slice(0, 4); y.set(k, (y.get(k) || 1) * (1 + x.r)); } return y; };
    const ya = yr(baseA), yb = yr(baseA.filter(T => pass(T, 0, 10)));
    md9.push('## 5. 逐年報酬', '', '| 年 | A | B |', '|---|---|---|', ...[...ya.keys()].map(k => `| ${k} | ${sg(((ya.get(k) || 1) - 1) * 100)}% | ${sg(((yb.get(k) || 1) - 1) * 100)}% |`), '');
    fs.writeFileSync(path.join(OUT, 'summary9-fund.md'), md9.join('\n'));
    console.log(md9.join('\n'));
    return;
  }
  if (process.env.MODE === 'margin') {
    // 60 萬資金、零股 vs 融資（上市融資 6 成、上櫃 5 成；維持率 130%；年息 6.5%）
    const C0 = 600000;
    const isOTC = new Set(uni.filter(u => /\.TWO$/.test(u.yf)).map(u => u.code));
    function pm(cands, o) {
      const byDay = new Map();
      for (const T of cands) { if (T.t < o.from || T.t >= o.to) continue; if (!byDay.has(T.t)) byDay.set(T.t, []); byDay.get(T.t).push(T); }
      for (const v of byDay.values()) v.sort((a, b) => b.rs60 - a.rs60);
      let cash = C0, eq = C0, pk = C0, dd = 0, lastD = null, intPaid = 0, nTaken = 0, nSkipLot = 0, nGuard = 0, nCall = 0;
      const pos = [], me = new Map(), wins = [];
      for (const d of cal) {
        if (d < o.from || d >= o.to) continue;
        if (lastD != null) { const loan = pos.reduce((s, p) => s + p.loan, 0); const it = loan * o.rate * (d - lastD) / 864e5 / 365; cash -= it; intPaid += it; }
        lastD = d;
        for (const T of byDay.get(d) || []) {
          if (pos.length >= o.maxPos || pos.some(p => p.T.code === T.code)) continue;
          const fin = o.margin ? (isOTC.has(T.code) ? 0.5 : 0.6) : 0;
          if (o.margin && o.guard && T.risk > (1 - fin * 1.3) - 0.03) { nGuard++; if (o.guardSkip) continue; }
          const useMargin = o.margin && !(o.guard && T.risk > (1 - fin * 1.3) - 0.03);
          const f = useMargin ? fin : 0;
          let val = Math.min(o.cap * eq, o.risk * eq / T.risk);          // 部位市值
          const px = T.P * (1 + o.slip);
          let sh = val / px;
          if (useMargin || o.wholeLot) { sh = Math.floor(sh / 1000) * 1000; if (sh < 1000) { nSkipLot++; continue; } }
          const gross = sh * px, own = gross * (1 - f) + gross * FEE, loan = gross * f;
          if (own > cash) { continue; }
          cash -= own; pos.push({ T, sh0: sh, sh, loan0: loan, loan, own, got: 0, fin: f }); nTaken++;
          if (f > 0) { const B = T.X.bars; let mn = Infinity; for (let k = T.e; k <= T.xi; k++) mn = Math.min(mn, B[k].c); if (mn < T.P * f * 1.3) nCall++; }
        }
        for (let j = pos.length - 1; j >= 0; j--) {
          const p = pos[j], T = p.T, B = T.X.bars;
          p.fd = p.fd || new Set();
          T.fills.forEach((fl, fi) => { if (!p.fd.has(fi) && B[fl.k].t <= d) { p.fd.add(fi); const q = p.sh0 * fl.f; const g = q * fl.px * (1 - o.slip) * (1 - FEE - TAX); const rep = p.loan0 * fl.f; cash += g - rep; p.loan -= rep; p.got += g - rep; p.sh -= q; } });
          if (T.tx <= d) { const g = p.sh * T.xp * (1 - o.slip) * (1 - FEE - TAX); cash += g - p.loan; p.got += g - p.loan; wins.push(p.got > p.own ? 1 : 0); pos.splice(j, 1); }
        }
        let mv = 0;
        for (const p of pos) { const k = p.T.X.idx.get(d); const c = k != null ? p.T.X.bars[k].c : (p.last || p.T.P); p.last = c; mv += p.sh * c - p.loan; }
        eq = cash + mv; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1);
        me.set(ymd(d).slice(0, 7), eq);
      }
      const mr = []; let prev = C0; for (const [m, e] of me) { mr.push(e / prev - 1); prev = e; }
      const yrs = me.size / 12, srt = mr.slice().sort((a, b) => a - b);
      return { cagr: (Math.pow(eq / C0, 1 / yrs) - 1) * 100, mAvg: mr.reduce((s, x) => s + x, 0) / mr.length * 100, dd: dd * 100, worst: srt[0] * 100, n: nTaken, win: wins.reduce((s, x) => s + x, 0) / Math.max(1, wins.length) * 100,
        intPct: intPaid / C0 / yrs * 100, nSkipLot, nGuard, nCall };
    }
    const md6 = [`# 第六輪：60 萬資金，零股 vs 融資  ${new Date().toISOString().slice(0, 16)}Z`, '', '起始資金 600,000；高報酬版規則不變；最多 8 檔；年息 6.5%；上市融資 6 成、上櫃 5 成；整股 1000 股；滑價每邊 0.1%', ''];
    const H6 = '| 做法 | 期間 | 年化 | 每月平均 | 最大回落 | 最差月 | 勝率 | 買進筆數 | 因不足一張跳過 | 停損低於斷頭價(用現股) | 抱著期間曾跌破斷頭價 | 每年利息(占本金) |\n|---|---|---|---|---|---|---|---|---|---|---|---|';
    const MODES = [
      ['現股零股・冒1%・單檔15%', { risk: 0.01, cap: 0.15 }],
      ['現股零股・冒2%・單檔25%', { risk: 0.02, cap: 0.25 }],
      ['現股整張・冒1%・單檔15%', { risk: 0.01, cap: 0.15, wholeLot: true }],
      ['融資整張・冒1%・單檔15%', { risk: 0.01, cap: 0.15, margin: true }],
      ['融資整張・冒1%・單檔15%・停損太遠改現股', { risk: 0.01, cap: 0.15, margin: true, guard: true }],
      ['融資整張・冒2%・單檔40%（市值）', { risk: 0.02, cap: 0.4, margin: true, guard: true }],
      ['融資整張・冒3%・單檔60%（市值）', { risk: 0.03, cap: 0.6, margin: true, guard: true }],
    ];
    for (const [un, key] of [['前三輪 73 檔', 'E 不分批、移動3ATR|2.5'], ['當時成交值前 200', 'E 不分批、移動3ATR|3']]) {
      const c = TR[key].filter(T => UNIS[un](T) && REG['大盤TT多'](T) && LEAD['比大盤強(60日)'](T));
      md6.push(`## ${un}`, '', H6);
      for (const [mn, m] of MODES) for (const [pn, a, b] of [['2015～2026', SPLIT, END], ['最近 3 年', R3, END]]) {
        const r = pm(c, { ...m, maxPos: 8, slip: 0.001, rate: 0.065, from: a, to: b });
        md6.push(`| ${mn} | ${pn} | ${sg(r.cagr)}% | ${sg(r.mAvg)}% | ${f1(r.dd)}% | ${sg(r.worst)}% | ${f1(r.win)}% | ${r.n} | ${r.nSkipLot} | ${r.nGuard} | ${r.nCall} | ${f1(r.intPct)}% |`);
      }
      md6.push('');
      // 停損距離分布（2015～）
      const rk = c.filter(T => T.t >= SPLIT).map(T => T.risk).sort((x, y) => x - y);
      const q = f => (rk[Math.floor(f * (rk.length - 1))] * 100).toFixed(1) + '%';
      md6.push(`停損距離（2.5ATR ÷ 進場價）分布：25% ${q(0.25)}、中位數 ${q(0.5)}、75% ${q(0.75)}、90% ${q(0.9)}；超過 19%（上市融資斷頭線 22% 再留 3%）的比例 ${(rk.filter(x => x > 0.19).length / rk.length * 100).toFixed(0)}%`, '');
    }
    fs.writeFileSync(path.join(OUT, 'summary6.md'), md6.join('\n'));
    console.log(md6.join('\n'));
    return;
  }

  if (process.env.MODE === 'radar') {
    // 第七輪：總經雷達當大盤濾網（只有雷達資料的這 2 年）
    const RB = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'radar', 'output', 'backtest.json'), 'utf8')).rows;
    const RM = new Map(RB.map(r => [r.d, r]));
    const MULT = { green: 1, yellow: 0.5, orange: 0.25, red: 0 };
    const rd = T => RM.get(ymd(T.ts));
    const A = Date.UTC(2024, 11, 30) - 8 * 3600e3, Z = END;
    const md7 = [`# 第八輪：總經雷達當波段帳的大盤濾網  ${new Date().toISOString().slice(0, 16)}Z`, '',
      `期間：${RB[0].d} ～ ${RB[RB.length - 1].d}（雷達有資料的 2 年）。高報酬版規則不變（個股日線TT多＋RSI2<25、隔天開盤買、移動 3ATR、最多 60 天、60日比大盤強、當時成交值前 200＋73 檔、最多 8 檔、單檔 15%、每筆冒 1%），只換「大盤濾網」。`, '',
      '| 大盤濾網 | 總報酬 | 年化 | 最大回落 | 筆數 | 勝率 | 每月平均 | 賺錢月 | 最差月 |', '|---|---|---|---|---|---|---|---|---|'];
    const base0 = TR['E 不分批、移動3ATR|3'].filter(T => (UNIS['當時成交值前 200'](T) || old.has(T.code)) && LEAD['比大盤強(60日)'](T));
    const ttOk = T => REG['大盤TT多'](T);
    const VAR = [
      ['① 現在：大盤日線多才買', T => ttOk(T) ? 1 : 0],
      ['② 不看大盤', () => 1],
      ['③ 雷達黃燈以上才買（不管日線）', T => { const r = rd(T); return r && MULT[r.l] >= 0.5 ? 1 : 0; }],
      ['④ 雷達倍數調風險（不管日線）', T => { const r = rd(T); return r ? MULT[r.l] : 0; }],
      ['⑤ 日線多 × 雷達倍數', T => { const r = rd(T); return ttOk(T) && r ? MULT[r.l] : 0; }],
      ['⑥ 日線多，或雷達黃燈以上', T => { const r = rd(T); return ttOk(T) || (r && MULT[r.l] >= 0.5) ? 1 : 0; }],
      ['⑦ 日線多照雷達倍數；日線空但雷達黃燈以上用一半', T => { const r = rd(T); if (!r) return 0; const m = MULT[r.l]; return ttOk(T) ? m : m >= 0.5 ? 0.5 : 0; }],
    ];
    for (const [n, f] of VAR) {
      const c = base0.map(T => ({ ...T, m: f(T) })).filter(T => T.m > 0);
      const p = portfolio(c, cal, { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: A, to: Z });
      md7.push(`| ${n} | ${sg((p.eq - 1) * 100)}% | ${sg(p.cagr)}% | ${f1(p.dd)}% | ${p.n} | ${f1(p.win)}% | ${sg(p.mAvg)}% | ${f1(p.mPos)}% | ${sg(p.mWorst)}% |`);
    }
    md7.push('', '註：只有 2 年資料、樣本少，差距小於幾個百分點時當作一樣。');
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'summary8-radar.md'), md7.join('\n'));
    console.log(md7.join('\n'));
    return;
  }
  if (process.env.MODE === 'pos') {
    const md5 = [`# 第五輪：同時持股檔數、部位大小、排序方式  ${new Date().toISOString().slice(0, 16)}Z`, '',
      '高報酬版規則不變（日線TT多＋RSI2<25、隔天開盤買、收盤跌破 最高收盤−3ATR 賣、最多 60 天、大盤TT多、60日比大盤強）。只改：最多同時幾檔、每筆冒多少、單檔上限（100%÷檔數）、同一天訊號太多時先買誰。', ''];
    const RANKS = { '60日最強先買': (a, b) => b.rs60 - a.rs60, 'RSI2最低先買': (a, b) => a.rsi - b.rsi, '成交值最大先買': (a, b) => b.v20 - a.v20 };
    const H5 = '| 檔數 | 每筆風險 | 單檔上限 | 排序 | 前段年化 / 回落 | 後段年化 | 後段每月 | 後段賺錢月 | 後段回落 | 後段最差月 | 後段月賺≥10% | 最近3年 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|---|---|---|';
    for (const [un, key] of [['前三輪 73 檔', 'E 不分批、移動3ATR|2.5'], ['當時成交值前 200', 'E 不分批、移動3ATR|3']]) {
      const c = TR[key].filter(T => UNIS[un](T) && REG['大盤TT多'](T) && LEAD['比大盤強(60日)'](T));
      const res = [];
      for (const N of [2, 3, 4, 5, 6, 8, 10]) for (const [rn, risk] of [['1%', 0.01], ['2%', 0.02], ['不限(直接放滿上限)', 9]]) for (const [kn, rank] of Object.entries(RANKS)) {
        if (kn !== '60日最強先買' && rn !== '2%') continue;   // 排序只在 2% 風險下比較，避免表太長
        const o = { risk, maxPos: N, cap: Math.min(1, 1 / N), slip: 0.001, rank };
        const ins = portfolio(c, cal, { ...o, from: FROM, to: SPLIT }), oos = portfolio(c, cal, { ...o, from: SPLIT, to: END }), r3 = portfolio(c, cal, { ...o, from: R3, to: END });
        res.push({ N, rn, kn, ins, oos, r3, cap: o.cap });
      }
      md5.push(`## ${un}`, '', H5);
      for (const r of res) md5.push(`| ${r.N} | ${r.rn} | ${(r.cap * 100).toFixed(0)}% | ${r.kn} | ${sg(r.ins.cagr)}% / ${f1(r.ins.dd)}% | ${sg(r.oos.cagr)}% | ${sg(r.oos.mAvg)}% | ${f1(r.oos.mPos)}% | ${f1(r.oos.dd)}% | ${sg(r.oos.mWorst)}% | ${f1(r.oos.m10)}% | ${sg(r.r3.cagr)}% / ${f1(r.r3.dd)}% |`);
      md5.push('');
      // 逐年（2% 風險、60日最強）N=3 vs 8
      const yrs = N => { const o = { risk: 0.02, maxPos: N, cap: Math.min(1, 1 / N), slip: 0.001 }; const p = portfolio(c, cal, { ...o, from: FROM, to: END }); const y = new Map(); for (const x of p.mr) { const k = x.m.slice(0, 4); y.set(k, (y.get(k) || 1) * (1 + x.r)); } return y; };
      const y3 = yrs(3), y5 = yrs(5), y8 = yrs(8);
      md5.push(`### ${un}：逐年（每筆冒 2%）`, '', '| 年 | 3 檔 | 5 檔 | 8 檔 |', '|---|---|---|---|', ...[...y8.keys()].map(k => `| ${k} | ${sg(((y3.get(k) || 1) - 1) * 100)}% | ${sg(((y5.get(k) || 1) - 1) * 100)}% | ${sg(((y8.get(k) || 1) - 1) * 100)}% |`), '');
    }
    fs.writeFileSync(path.join(OUT, 'summary5.md'), md5.join('\n'));
    console.log(md5.join('\n'));
    return;
  }
  // ---- 1. 單筆層級：各出場法的勝率（前 200 大、不看大盤） ----
  md.push('## 1. 每一筆交易的勝率（當時成交值前 200 大，含滑價每邊 0.1%）', '', '| 出場方式 | 初始停損 | 筆數 | 勝率 | 每筆平均 | 平均賺/平均賠 | 2015～ 勝率 | 2015～ 每筆 |', '|---|---|---|---|---|---|---|---|');
  for (const key of Object.keys(TR)) {
    const tr = TR[key].filter(UNIS['當時成交值前 200']).filter(T => T.t >= FROM);
    const r = tr.map(T => tradeRet(T, 0.001)), w = r.filter(x => x > 0), l = r.filter(x => x <= 0);
    const o = tr.filter(T => T.t >= SPLIT).map(T => tradeRet(T, 0.001));
    md.push(`| ${key.split('|')[0]} | ${key.split('|')[1]}ATR | ${r.length} | ${f1(w.length / r.length * 100)}% | ${sg(r.reduce((s, x) => s + x, 0) / r.length * 100)}% | ${sg(w.reduce((s, x) => s + x, 0) / w.length * 100)} / ${sg(l.reduce((s, x) => s + x, 0) / Math.max(1, l.length) * 100)} | ${f1(o.filter(x => x > 0).length / o.length * 100)}% | ${sg(o.reduce((s, x) => s + x, 0) / o.length * 100)}% |`);
  }
  md.push('');

  // ---- 2. 帳戶網格 ----
  const rows = [];
  for (const [un, uf] of Object.entries(UNIS)) for (const [rn, rf] of Object.entries(REG)) for (const [ln, lf] of Object.entries(LEAD))
    for (const key of Object.keys(TR)) {
      const c = TR[key].filter(T => uf(T) && rf(T) && lf(T));
      for (const [sn, s] of Object.entries(SIZES)) {
        const o = { ...base, ...s };
        const ins = portfolio(c, cal, { ...o, from: FROM, to: SPLIT }), oos = portfolio(c, cal, { ...o, from: SPLIT, to: END }), r3 = portfolio(c, cal, { ...o, from: R3, to: END });
        rows.push({ un, rn, ln, key, sn, ins, oos, r3, c });
      }
    }
  console.log('grid', rows.length);
  const lab = r => `${r.un}・${r.rn}・${r.ln}・${r.key.split('|')[0].slice(0, 1)}・停損${r.key.split('|')[1]}・${r.sn}`;
  const H = '| 組合 | 前段 年化 / 回落 / 勝率 | 後段(2015～) 年化 | 後段 每月平均 | 後段 賺錢月 | 後段 最大回落 | 後段 最差月 | 後段 勝率 | 後段 每月筆數 | 最近3年 年化 / 回落 | 月賺≥10%的月份 |\n|---|---|---|---|---|---|---|---|---|---|---|';
  const R = r => `| ${lab(r)} | ${sg(r.ins.cagr)}% / ${f1(r.ins.dd)}% / ${f1(r.ins.win)}% | ${sg(r.oos.cagr)}% | ${sg(r.oos.mAvg)}% | ${f1(r.oos.mPos)}% | ${f1(r.oos.dd)}% | ${sg(r.oos.mWorst)}% | ${f1(r.oos.win)}% | ${f1(r.oos.perM)} | ${sg(r.r3.cagr)}% / ${f1(r.r3.dd)}% | ${f1(r.oos.m10)}% |`;
  // 依零件分組
  const med = a => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
  const grp = (name, keyf) => {
    const g = new Map(); for (const r of rows) { const k = keyf(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    md.push(`### 依「${name}」分組（${rows.length} 組的中位數）`, '', '| 選項 | 前段年化 | 後段年化 | 後段每月 | 後段最大回落 | 後段勝率 |', '|---|---|---|---|---|---|');
    for (const [k, v] of g) md.push(`| ${k} | ${sg(med(v.map(r => r.ins.cagr)))}% | ${sg(med(v.map(r => r.oos.cagr)))}% | ${sg(med(v.map(r => r.oos.mAvg)))}% | ${f1(med(v.map(r => r.oos.dd)))}% | ${f1(med(v.map(r => r.oos.win)))}% |`);
    md.push('');
  };
  md.push(`## 2. 帳戶網格（${rows.length} 組）`, '');
  grp('選股範圍', r => r.un); grp('大盤濾網', r => r.rn); grp('領頭羊濾網', r => r.ln); grp('出場方式', r => r.key.split('|')[0]); grp('初始停損', r => r.key.split('|')[1] + 'ATR'); grp('部位大小', r => r.sn);

  // 只用前段挑：前段 年化/回落（Calmar）最高的 10 組 → 看後段
  const calmar = s => s.cagr / Math.max(5, -s.dd);
  const pick = rows.slice().sort((a, b) => calmar(b.ins) - calmar(a.ins)).slice(0, 10);
  md.push('## 3. 只看前段（2005～2014）挑「報酬÷回落」最好的 10 組，到後段的真實表現', '', H, ...pick.map(R), '');
  const pickRet = rows.slice().sort((a, b) => b.ins.cagr - a.ins.cagr).slice(0, 5);
  md.push('### 只看前段挑「年化最高」的 5 組（最激進）', '', H, ...pickRet.map(R), '');
  const pickWin = rows.filter(r => r.ins.cagr > 0).sort((a, b) => b.ins.win - a.ins.win).slice(0, 5);
  md.push('### 只看前段挑「勝率最高」的 5 組（前段年化要為正）', '', H, ...pickWin.map(R), '');

  // 各選股範圍各自（只看前段）挑最好的 3 組 → 看後段（看倖存者偏差有多大）
  for (const un of Object.keys(UNIS)) {
    const p3 = rows.filter(r => r.un === un).sort((a, b) => calmar(b.ins) - calmar(a.ins)).slice(0, 3);
    md.push(`### 範圍「${un}」前段最好的 3 組`, '', H, ...p3.map(R), '');
  }
  // 同一組濾網、只把部位放大（看月報酬能拉多高、回落多大）
  {
    const b0 = pick[0];
    md.push('### 推薦組合的濾網不變、只改部位大小（2015～2026）', '', '| 部位 | 年化 | 每月平均 | 賺錢月 | 最大回落 | 最差月 | 月賺≥10% 的月份 |', '|---|---|---|---|---|---|---|');
    for (const [nm, s] of [['冒1%・5檔・20%', { risk: 0.01, maxPos: 5, cap: 0.2 }], ['冒1%・8檔・15%', { risk: 0.01, maxPos: 8, cap: 0.15 }], ['冒1.5%・8檔・20%', { risk: 0.015, maxPos: 8, cap: 0.2 }], ['冒2%・8檔・25%', { risk: 0.02, maxPos: 8, cap: 0.25 }], ['冒3%・5檔・40%', { risk: 0.03, maxPos: 5, cap: 0.4 }]]) {
      const p = portfolio(b0.c, cal, { ...s, slip: 0.001, from: SPLIT, to: END });
      md.push(`| ${nm} | ${sg(p.cagr)}% | ${sg(p.mAvg)}% | ${f1(p.mPos)}% | ${f1(p.dd)}% | ${sg(p.mWorst)}% | ${f1(p.m10)}% |`);
    }
    md.push('');
  }
  // 持有天數（高報酬版：E 不分批，前三輪名單與前 200 大；最多 8 檔）
  {
    md.push('### 持有天數（實際有買進的交易，交易日）', '', '| 組合 | 期間 | 筆數 | 平均 | 中位數 | 25% | 75% | 90% | 停損出場平均 | 移動停利出場平均 | 抱滿 60 天比例 |', '|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of [pick[0], ...rows.filter(x => x.un === '當時成交值前 200').sort((a, b) => calmar(b.ins) - calmar(a.ins)).slice(0, 1)]) for (const sz of [SIZES[r.sn], { risk: 0.01, maxPos: 8, cap: 0.15 }]) for (const [pn, a, b] of [['2005～2026', FROM, END], ['2015～2026', SPLIT, END]]) {
      const p = portfolio(r.c, cal, { ...sz, slip: 0.001, from: a, to: b });
      const tk = r.c.filter(T => T.t >= a && T.t < b);
      // 重跑一次拿到實際買進的清單
      const taken = p.takenList.map(T => T.xi - T.e + 1).sort((x, y) => x - y);
      const q = f => taken[Math.min(taken.length - 1, Math.floor(f * taken.length))];
      const avgBy = w => { const v = p.takenList.filter(T => T.why === w).map(T => T.xi - T.e + 1); return v.length ? (v.reduce((s, x) => s + x, 0) / v.length).toFixed(1) : '-'; };
      md.push(`| ${r.un}・${r.key.split('|')[0].slice(0, 1)}・停損${r.key.split('|')[1]}・冒${sz.risk * 100}%・${sz.maxPos}檔 | ${pn} | ${taken.length} | ${(taken.reduce((s, x) => s + x, 0) / taken.length).toFixed(1)} | ${q(0.5)} | ${q(0.25)} | ${q(0.75)} | ${q(0.9)} | ${avgBy('停損')} | ${avgBy('移動停利')} | ${(p.takenList.filter(T => T.why === '到期').length / taken.length * 100).toFixed(0)}% |`);
    }
    md.push('');
  }
  // 推薦：前段 Calmar 第一名；壓力測試＋京元
  const best = pick[0];
  md.push('## 4. 推薦組合的壓力測試', '', `推薦（前段挑出、沒看後段）：**${lab(best)}**`, '', '| 情境 | 期間 | 年化 | 每月平均 | 賺錢月 | 最大回落 | 最差月 | 勝率 | 每月筆數 |', '|---|---|---|---|---|---|---|---|---|');
  const sz = SIZES[best.sn];
  for (const [nm, slip] of [['滑價每邊 0.1%', 0.001], ['滑價加倍 0.25%', 0.0025]]) for (const [pn, a, b] of [['2005～2014', FROM, SPLIT], ['2015～2026', SPLIT, END], ['最近 3 年', R3, END], ['全期間', FROM, END]]) {
    const p = portfolio(best.c, cal, { ...sz, slip, from: a, to: b });
    md.push(`| ${nm} | ${pn} | ${sg(p.cagr)}% | ${sg(p.mAvg)}% | ${f1(p.mPos)}% | ${f1(p.dd)}% | ${sg(p.mWorst)}% | ${f1(p.win)}% | ${f1(p.perM)} |`);
  }
  md.push('');
  const full = portfolio(best.c, cal, { ...sz, slip: 0.001, from: FROM, to: END });
  const yr = new Map(); for (const x of full.mr) { const y = x.m.slice(0, 4); yr.set(y, (yr.get(y) || 1) * (1 + x.r)); }
  md.push('### 推薦組合逐年', '', '| 年 | 報酬 |', '|---|---|', ...[...yr].map(([y, v]) => `| ${y} | ${sg((v - 1) * 100)}% |`), '');

  // 京元
  const K = XS.find(X => X.code === '2449');
  md.push('## 5. 京元電子單獨做（同一套規則）', '', '| 出場 | 部位 | 期間 | 年化 | 每月平均 | 最大回落 | 勝率 | 筆數 |', '|---|---|---|---|---|---|---|---|');
  for (const key of ['A 一半@1.5ATR、其餘移動3ATR|2.5', best.key, 'B 1/3@1ATR、1/3@2ATR、其餘移動3ATR|3']) {
    const c = TR[key].filter(T => T.code === '2449');
    for (const [sn, s] of [['單檔用 100% 資金、冒 2%', { risk: 0.02, maxPos: 1, cap: 1 }], ['單檔用 100% 資金、不限風險', { risk: 9, maxPos: 1, cap: 1 }]])
      for (const [pn, a, b] of [['2005～2014', FROM, SPLIT], ['2015～2026', SPLIT, END], ['最近 3 年', R3, END]]) {
        const p = portfolio(c, cal, { ...s, slip: 0.001, from: a, to: b });
        md.push(`| ${key.split('|')[0].slice(0, 1)}・停損${key.split('|')[1]} | ${sn} | ${pn} | ${sg(p.cagr)}% | ${sg(p.mAvg)}% | ${f1(p.dd)}% | ${f1(p.win)}% | ${p.n} |`);
      }
  }
  md.push('');
  const j = K.bars.length - 1;
  md.push(`京元 ${ymd(K.bars[j].t)} 收 ${K.bars[j].raw}，日線TT ${K.trend[j] > 0 ? '多' : '空'}，RSI2 ${f1(K.rsi2[j])}`, '');
  // 今天的候選（推薦組合的濾網）
  const lastD = cal[cal.length - 1];
  const today = XS.filter(X => { const k = X.idx.get(lastD); return k != null && X.trend[k] === 1 && X.rsi2[k] < 25; })
    .map(X => { const k = X.idx.get(lastD); return { X, k, T: { code: X.code, ts: lastD, v20: X.v20[k], rs60: k >= 60 ? X.bars[k].c / X.bars[k - 60].c - 1 : 0 } }; })
    .filter(o => UNIS[best.un](o.T) && REG[best.rn](o.T) && LEAD[best.ln](o.T)).sort((a, b) => b.T.rs60 - a.T.rs60);
  md.push(`## 6. ${ymd(lastD)} 收盤後符合推薦組合的股票`, '', today.length ? today.map(o => `- ${o.X.code} ${o.X.name}：收 ${o.X.bars[o.k].raw}、RSI2 ${f1(o.X.rsi2[o.k])}、60日漲幅 ${sg(o.T.rs60 * 100)}%`).join('\n') : '沒有（大盤或個股條件不符）', '');
  md.push(`大盤 ${ymd(M[M.length - 1].t)} 日線TT ${mT[M.length - 1] > 0 ? '多' : '空'}`, '');
  fs.writeFileSync(path.join(OUT, 'summary4.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { trades, portfolio, prep, tradeRet };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
