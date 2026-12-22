/* 放空帳戶引擎：逐日決定，順序同做多引擎（開盤成交 → 收盤檢查 → 掃描）。價格用還原價，金額用原始價。 */
'use strict';
const FEE = 0.001425, TAX = 0.003, SLIP = 0.001, LEND = 0.0008, tw = (y, m, d) => Date.UTC(y, m - 1, d) - 8 * 3600e3;
const LIM10 = tw(2015, 6, 1), T = { all13: tw(2013, 9, 23), b0: tw(2008, 10, 1), b1: tw(2008, 11, 28) };
const lockedUp = (B, k) => { if (k < 1) return false; const b = B[k], lim = b.t >= LIM10 ? 0.10 : 0.07; return b.h <= b.l * 1.0001 && b.c / B[k - 1].c - 1 >= lim - 0.006; };
const inR = (t, L) => L.some(([a, b]) => t >= a && t < b);
const FULL = [[tw(2015, 8, 24), tw(2015, 9, 21)], [tw(2026, 11, 23), Infinity]], COND = [[tw(2020, 3, 20), tw(2020, 6, 9)], [tw(2022, 10, 21), tw(2023, 2, 24)], [tw(2026, 11, 20), tw(2026, 11, 23)]];
// 回傳：'禁止'、'平盤'（只能平盤以上）、''（不限）
function rule(t, B, e, mode) { if (mode === '無限制') return ''; if (mode === '現行') return '平盤'; if (t >= T.b0 && t < T.b1) return '禁止'; if (t < T.all13 || inR(t, FULL)) return '平盤'; if (inR(t, COND) && e > 1 && B[e - 1].c / B[e - 2].c - 1 <= -0.035) return '平盤'; return ''; }
const MG = [[tw(2015, 8, 13), tw(2015, 10, 16), 1.2], [tw(2022, 10, 1), tw(2022, 10, 12), 1], [tw(2022, 10, 12), tw(2023, 2, 24), 1.2], [tw(2025, 4, 7), tw(2025, 5, 26), 1.3], [tw(2026, 11, 9), tw(2026, 11, 23), 1.3], [tw(2026, 11, 23), Infinity, 1.5]];
const margin = t => { for (const [a, b, m] of MG) if (t >= a && t < b) return m; return 0.9; };
/* X.cover: Map(日 → 原因) 當天開盤必須補完；X.noShort: Set(日) 不能新空；c.agm=false 時略過股東會 */
function simulateShort(ctx, cfg) {
  const c = { capital: 600000, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, trail: null, emaExit: false, maxDays: 60, needEma: false, limitPct: 0.03, costMult: 1, borrow: 0, mode: '歷史', agm: true, intShares: true, ...cfg };
  const fee = FEE * c.costMult, tax = TAX * c.costMult, slip = SLIP * c.costMult, lend = LEND * c.costMult;
  let cash = c.capital, eq = c.capital, seq = 0, orders = []; const pos = [], trades = [], days = [], checks = { reconcile: 0 };
  const cal = ctx.cal.filter(d => d >= c.from && d < c.to), i0 = ctx.cal.indexOf(cal[0]), calI = ctx.calI || (ctx.calI = new Map(ctx.cal.map((d, i) => [d, i])));
  const val = (p, x) => p.sh * p.rawP * x / p.P, forced = (X, d) => { const w = X.cover && X.cover.get(d); return w && (c.agm || w !== '股東會') ? w : null; }, noShort = (X, d) => { const w = X.noShort && X.noShort.get(d); return w && (c.agm || w !== '股東會'); };
  const scan = (d, held) => { orders = []; for (const s of ctx.sigs.get(d) || []) if (!held.has(s.X.code) && (!c.needEma || s.X.E20[s.i] < s.X.E60[s.i])) orders.push({ X: s.X, i: s.i }); };
  const cover = (p, k, d, x, why) => { const v = val(p, x), sl = v * slip, fe = (v + sl) * fee, days_ = calI.get(d) - calI.get(p.t), bo = c.borrow * p.gross * days_ / 245, net = p.gross - p.c0 - v - sl - fe - bo; cash += net; const cost = p.c0 + sl + fe + bo; dayCost += sl + fe + bo;
    trades.push({ id: p.id, code: p.X.code, name: p.X.name, src: p.X.src, tSig: p.ts, t: p.t, tx: d, why, P: p.P, x, A: p.A, rawIn: p.rawP, shares: p.sh, gross: p.gross, cost, pnl: net, ret: net / p.gross, days: days_ + 1, delay: p.delay || 0, w: p.w }); };
  let dayCost = 0; if (i0 > 0) scan(ctx.cal[i0 - 1], new Set());
  for (const d of cal) { dayCost = 0; const reasons = {}, R = r => { reasons[r] = (reasons[r] || 0) + 1; }; const mg = margin(d);
    orders.forEach(o => { o.rk = c.rank(o.X, o.i); }); orders.sort((a, b) => b.rk - a.rk || (a.X.code < b.X.code ? -1 : 1));
    let slots = c.maxPos - pos.length, avail = eq - pos.reduce((s, p) => s + p.mg * p.lastV, 0); const slots0 = slots; let bought = 0;
    for (const o of orders) { const { X, i } = o, B = X.bars, e = X.idx.get(d);
      if (slots <= 0) { R('額滿'); continue; } if (noShort(X, d)) { R('停止融券期間'); continue; } if (B[i].raw < 10) { R('股價低於10元'); continue; }
      const gi = B[i].raw / B[i].c, ref = B[i].raw, want = (c.eqW ? c.eqW * eq / ref : Math.min(c.risk * eq / (c.init * X.atr[i] * gi), c.cap * eq / ref)); let sh = Math.min(want, avail / (mg * ref * 1.1)); if (c.intShares) sh = Math.floor(sh); if (!(sh > 0) || sh < 0.25 * want) { R('保證金不足'); continue; }
      slots--; avail -= sh * ref * mg; // 掛單先占名額與保證金
      if (e == null || !(B[e].val > 0)) { R('開盤無法成交'); continue; }
      const rl = rule(d, B, e, c.mode); if (rl === '禁止') { R('全面禁空'); continue; }
      const pc = B[e - 1].c; let P = B[e].o; if (rl === '平盤' && P < pc * (1 - 1e-9)) { if (B[e].h > pc * 1.001) P = pc; else { R('平盤以下不得放空'); continue; } }
      if (P < B[i].c * (1 - c.limitPct) * (1 - 1e-9)) { R('開盤低於限價'); continue; }
      const rawP = P * B[e].raw / B[e].c, gross = sh * rawP, c0 = gross * (slip + fee + tax + lend); dayCost += c0; bought++; R('成交');
      pos.push({ id: ++seq, X, e, P, rawP, A: X.atr[i], sh, gross, c0, mg, loC: P, ts: B[i].t, t: d, lastV: gross, lastX: P, pend: null, w: gross / eq }); }
    for (let j = pos.length - 1; j >= 0; j--) { const p = pos[j], X = p.X, k = X.idx.get(d), f = forced(X, d); if (f && !p.pend) p.pend = f; if (p.t === d) continue;
      if (X.term && d > X.term.last) { cover(p, null, d, X.bars[X.bars.length - 1].c, '終止買賣'); pos.splice(j, 1); continue; }
      if (!p.pend) continue; if (k == null || !(X.bars[k].val > 0) || lockedUp(X.bars, k)) { p.delay = (p.delay || 0) + 1; continue; } cover(p, k, d, X.bars[k].o, p.pend); pos.splice(j, 1); }
    const held = new Set(pos.map(p => p.X.code)); let un = 0, mv = 0;
    for (const p of pos) { const k = p.X.idx.get(d); if (k != null) { const x = p.X.bars[k].c; p.lastX = x; p.lastV = val(p, x); p.loC = Math.min(p.loC, x);
      if (!p.pend) { const s0 = p.P + c.init * p.A, s1 = c.trail != null ? p.loC + c.trail * p.A : Infinity; if (x > Math.min(s0, s1)) p.pend = s1 < s0 ? '移動停損' : '初始停損'; else if (p.gross * (1 + p.mg) / p.lastV < 1.3) p.pend = '維持率不足'; else if (c.emaExit && k > p.e && p.X.E20[k] > p.X.E60[k]) p.pend = 'EMA20高於EMA60'; else if (k - p.e + 1 >= c.maxDays) p.pend = '到期'; } }
      mv += p.lastV; un += p.gross - p.c0 - p.lastV; }
    eq = cash + un; days.push({ d, eq, mv, n: pos.length, cost: dayCost, bought, cand: orders.length, slots0, reasons }); if (eq <= 0) break; scan(d, held); }
  const open = pos.map(p => ({ id: p.id, code: p.X.code, name: p.X.name, src: p.X.src, tSig: p.ts, t: p.t, P: p.P, x: p.lastX, A: p.A, rawIn: p.rawP, shares: p.sh, gross: p.gross, cost: p.c0, pnl: p.gross - p.c0 - p.lastV, ret: (p.gross - p.c0 - p.lastV) / p.gross, w: p.w, isOpen: true }));
  checks.reconcile = c.capital + trades.reduce((s, t) => s + t.pnl, 0) + open.reduce((s, t) => s + t.pnl, 0) - eq; return { cfg: c, days, trades, open, checks, eq };
}
module.exports = { simulateShort, lockedUp, rule, margin, FEE, TAX, SLIP, LEND, tw };
