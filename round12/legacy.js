/* 舊版流程（逐字取自 backtest-hwr/run10.js @ claude/project-thread-25gaa8），只用來重現第十一輪的數字 */
'use strict';
const FEE = 0.001425, TAX = 0.003;
const TW = 8 * 3600e3, ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const tradeRet = (T, slip) => T.xp * (1 - slip) * (1 - FEE - TAX) / (T.P * (1 + slip) * (1 + FEE)) - 1;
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
  return { eq, dd, cagr: Math.pow(eq, 1 / Math.max(yrs, 0.1)) - 1, mWorst: Math.min(...mr.map(x => x.r)), mAvg: mr.reduce((s, x) => s + x.r, 0) / mr.length,
    n: taken.length, win: wins / Math.max(1, taken.length), mr, expo: expo / nd, taken, curve };
}
module.exports = { tradesSig, portfolio, tradeRet };
