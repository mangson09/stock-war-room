/* 指標與訊號（公式同 run10.js / 實盤 swing/scan.js） */
'use strict';
const TT = require('../tt.js');
const { toBars, OLD73, patch, ymd } = require('./data.js');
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
function ema(a, n) { const o = new Float64Array(a.length).fill(NaN), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { e = e == null ? a[i] : a[i] * k + e * (1 - k); if (i >= n * 2) o[i] = e; } return o; }
function prepX(code, name, bars) {
  const C = bars.map(b => b.c);
  const X = { code, name, bars, trend: ttTrend(bars), rsi2: rsi(bars, 2), atr: TT.atr(bars, 14), idx: new Map(bars.map((b, i) => [b.t, i])), E20: ema(C, 20), E60: ema(C, 60) };
  const v20 = new Float64Array(bars.length); let s = 0;
  for (let i = 0; i < bars.length; i++) { s += bars[i].val; if (i >= 20) s -= bars[i - 20].val; v20[i] = i >= 19 ? s / 20 : 0; }
  X.v20 = v20; X.E = { 20: X.E20, 60: X.E60 };
  return X;
}
function loadStocks(snap) {
  const stat = {}, XS = [];
  for (const u of snap.uni) { const r = snap.px[u.code]; if (!r) continue; const st = {}, B = toBars(r, st); stat.dropped = (stat.dropped || 0) + (st.dropped || 0); if (B.length > 600) { const X = prepX(u.code, u.name, B); X.mkt = u.mkt; X.dropped = st.days || []; XS.push(X); } }
  return { XS, stat };
}
// fixed=true：補上 Yahoo 缺的大盤交易日、刪掉多出來的非交易日
function build(snap, fixed = true, stocks = loadStocks(snap)) {
  const { XS, stat } = stocks;
  let M = toBars(snap.px['^TWII']);
  if (fixed) { const P = patch(), ex = new Set(P.extra); M = M.filter(b => !ex.has(ymd(b.t))); for (const [d, [o, h, l, c]] of Object.entries(P.add)) M.push({ t: Date.parse(d + 'T00:00:00+08:00'), o, h, l, c, val: 1, raw: c }); M.sort((a, b) => a.t - b.t); }
  const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const cal = M.map(b => b.t), thr = new Map();
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr.set(d, vals[Math.min(199, vals.length - 1)] || Infinity);
  }
  return { M, mT, mI, XS, cal, thr, core: new Set(OLD73), stat };
}
// 每天的原始訊號（個股日線多 + RSI2<25），附上第一個被擋下的濾網
function signalMap(D, mRs) {
  const sigs = new Map(); let outPool = 0;
  for (const X of D.XS) for (let i = 420; i < X.bars.length; i++) {
    if (!(X.atr[i] && X.trend[i] === 1 && X.rsi2[i] < 25)) continue;
    const t = X.bars[i].t, j = D.mI.get(t), rs = X.bars[i].c / X.bars[i - 60].c - 1;
    if (!(X.v20[i] >= D.thr.get(t) || D.core.has(X.code))) { outPool++; continue; }
    const why = !(j != null && D.mT[j] === 1) ? '大盤日線空' : !(rs > mRs(t)) ? '沒有比大盤強' : null;
    if (!sigs.has(t)) sigs.set(t, []);
    sigs.get(t).push({ X, i, rs, why });
  }
  return { sigs, outPool };
}
module.exports = { loadStocks, ttTrend, rsi, ema, prepX, build, signalMap };
