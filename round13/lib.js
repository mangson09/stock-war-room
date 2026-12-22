/* 共用：資料、績效、輸出 */
'use strict';
const fs = require('fs'), path = require('path');
const { load, ymd, CUTOFF } = require('../round12/data.js');
const { build, loadStocks, signalMap } = require('../round12/prep.js');
const { simulate, lockedDown, FEE, TAX, SLIP } = require('./engine.js');
const SNAP_SHA = '4f47d0b8c7660a27206309619455a3ab689cb4c8a810d5b3dbb177f65daf0244';
const tw = (y, m, d) => Date.UTC(y, m - 1, d) - 8 * 3600e3, DAY = 864e5;
const A05 = tw(2005, 1, 1), A15 = tw(2015, 1, 1), END = tw(2026, 12, 21) + 1;
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
const Q = (v, p) => { const s = [...v].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
const med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
const writer = OUT => (f, head, rows) => { fs.mkdirSync(OUT, { recursive: true }); const esc = v => { const s = v == null || (typeof v === 'number' && !isFinite(v)) ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const w = fs.openSync(path.join(OUT, f), 'w'); fs.writeSync(w, '\ufeff' + head.map(esc).join(',') + '\n'); let b = []; for (const r of rows) { b.push(r.map(esc).join(',')); if (b.length > 5000) { fs.writeSync(w, b.join('\n') + '\n'); b = []; } } if (b.length) fs.writeSync(w, b.join('\n') + '\n'); fs.closeSync(w); };
const G = { A60: { trail: 3, maxDays: 60 }, A250: { trail: 3, maxDays: 250 }, H60: { trail: null, emaExit: true, maxDays: 60 }, H250: { trail: null, emaExit: true, maxDays: 250 }, 'H250+': { trail: null, emaExit: true, maxDays: 250, needEma: true } };
const PER = { '2005-2014': { from: A05, to: A15, m0: '2005-01', m1: '2014-12' }, '2015-2026': { from: A15, to: END, m0: '2015-01', m1: '2026-11' } };
function setup(opt = {}) {
  const snap = load(); if (snap.sha256 !== SNAP_SHA) throw new Error('快照不同，停止：' + snap.sha256);
  const STK = opt.stocks ? opt.stocks(snap) : loadStocks(snap), D = build(snap, true, STK);
  const mRs = t => { const j = D.mI.get(t); return j != null && j >= 60 ? D.M[j].c / D.M[j - 60].c - 1 : 0; };
  const SG = signalMap(D, mRs), ctx = { cal: D.cal, sigs: SG.sigs };
  const pass = new Map(); for (const [t, l] of SG.sigs) { const p = l.filter(s => !s.why); if (p.length) pass.set(t, p); }
  const tr = new Map(); { let last = null; for (const d of D.cal) { const v = snap.tr[ymd(d)]; if (v) last = v; if (last) tr.set(d, last); } }
  const mon = new Map(D.cal.map(d => [d, ymd(d).slice(0, 7)]));
  return { snap, D, SG, ctx, lite: { cal: D.cal, sigs: pass }, tr, mon, mRs };
}
function dd(eqs) { let pk = -Infinity, pkD = null, w = 0, longest = 0, longCal = 0, from = null, to = null, cur = 0, mddD = null; const last = eqs.length - 1;
  eqs.forEach(([d, e], i) => { if (e >= pk) { if (cur > longest) { longest = cur; longCal = Math.round((d - pkD) / DAY); from = pkD; to = d; } pk = e; pkD = d; cur = 0; } else { cur++; if (e / pk - 1 < w) { w = e / pk - 1; mddD = d; } } });
  return { mdd: w, mddD, longest, longCal, from, to, openDays: cur, openCal: cur ? Math.round((eqs[last][0] - pkD) / DAY) : 0, openFrom: cur ? pkD : null, openDD: eqs[last][1] / pk - 1 }; }
// days: [[d, eq]]；期初 e0
function series(days, e0, mon, m0, m1) { const me = new Map(); for (const [d, e] of days) me.set(mon.get(d), e); const all = []; let p = e0; for (const [m, e] of me) { all.push({ m, r: e / p - 1 }); p = e; }
  const ms = all.filter(x => x.m >= m0 && x.m <= m1), r = ms.map(x => x.r), n = r.length, prod = r.reduce((s, x) => s * (1 + x), 1);
  let a = 0, miss = 0, b = 0, loss = 0; for (const x of r) { if (x < 0.05) { a++; miss = Math.max(miss, a); } else a = 0; if (x < 0) { b++; loss = Math.max(loss, b); } else b = 0; }
  const dl = days.filter(x => { const m = mon.get(x[0]); return m >= m0 && m <= m1; });
  return { all, ms, n, ann: Math.pow(prod, 12 / n) - 1, avg: avg(r), med: med(r), worst: Math.min(...r), best: Math.max(...r), ge5: r.filter(x => x >= 0.05).length, ge10: r.filter(x => x >= 0.1).length, lt5: r.filter(x => x < -0.05).length, missRun: miss, lossRun: loss, ...dd([[dl[0][0] - DAY, e0], ...dl]) }; }
function metrics(R, P, mon) { const s = series(R.days.map(x => [x.d, x.eq]), R.cfg.capital, mon, P.m0, P.m1), days = R.days.filter(x => mon.get(x.d) <= P.m1), T = R.trades, sum = k => T.reduce((a, t) => a + t[k], 0), w = T.filter(t => t.pnl > 0);
  return { ...s, expo: avg(days.map(x => x.mv / x.eq)), pos: avg(days.map(x => x.n)), trades: T.length, open: R.open.length, win: w.length / T.length, pf: w.reduce((a, t) => a + t.pnl, 0) / -T.filter(t => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0), fees: sum('fees'), tax: sum('tax'), slip: sum('slip'), cost: days.reduce((a, x) => a + x.cost, 0), costPct: avg(days.map(x => x.cost / x.eq)) * 245, end: days[days.length - 1].eq, reasons: days.reduce((a, x) => { for (const k in x.reasons) a[k] = (a[k] || 0) + x.reasons[k]; return a; }, {}) }; }
const mk = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// 6 個月區塊重抽樣：平均差的 95% 區間
function boot(x, NB = 10000, BL = 6, seed = 20261222) { const n = x.length, rnd = mk(seed), v = []; for (let k = 0; k < NB; k++) { let s = 0, m = 0; while (m < n) { const j = Math.floor(rnd() * (n - BL + 1)); for (let q = 0; q < BL && m < n; q++, m++) s += x[j + q]; } v.push(s / n); } return [avg(x), Q(v, .025), Q(v, .975)]; }
// 配對亂數：FNV-1a("YYYY-MM-DD|代號") → 加上 種子×2654435761 → murmur3 fmix32 → 0～1
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
function hash01(h0, seed) { let h = (h0 + Math.imul(seed, 2654435761)) >>> 0; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const rndRank = seed => (X, i) => { if (!X.H0) X.H0 = new Map(); let h = X.H0.get(i); if (h == null) { h = fnv(ymd(X.bars[i].t) + '|' + X.code); X.H0.set(i, h); } return hash01(h, seed); };
const rs60 = (X, i) => X.bars[i].c / X.bars[i - 60].c - 1;
const v20 = (X, i) => X.v20[i];
module.exports = { fs, path, ymd, CUTOFF, SNAP_SHA, tw, DAY, A05, A15, END, avg, med, Q, writer, G, PER, setup, dd, series, metrics, mk, boot, fnv, hash01, rndRank, rs60, v20, simulate, lockedDown, FEE, TAX, SLIP };
