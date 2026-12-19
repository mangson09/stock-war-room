/*
 * 第七輪：照 Threads 貼文（yunis_y.algo「跨越量化死亡谷」）補驗證
 * ------------------------------------------------------------
 * 對象：高報酬版（日線TT多＋RSI(2)<25 → 隔天開盤買；收盤跌破 max(進場−初始停損, 最高收盤−3ATR) 賣；
 *       最多 60 天；大盤TT多；60日比大盤強；每筆冒 1%、最多 8 檔、單檔 15%；滑價每邊 0.1%）
 *   V73 ：前三輪 73 檔，初始停損 2.5ATR
 *   V200：當時成交值前 200 大，初始停損 3ATR
 * 測試：
 *   1. 蒙地卡羅排列檢定（MCPT）：把進場日換成隨機日，出場、濾網、部位都不變，跑 1000 次
 *      虛無 A＝全隨機進場；虛無 B＝只在 TT 多的日子裡隨機（檢查 RSI2 回檔有沒有用）
 *   2. 多重檢定校正：重跑第四輪的 480 組，算 Deflated Sharpe Ratio（Bailey & López de Prado 2014）
 *   3. 參數高原：RSI 門檻 × 初始停損 × 移動停利 共 45 組
 *   4. 滾動前進分析（Walk-Forward）：每次只用之前的資料從 45 組挑最好的，測後面 2 年
 *   5. 蒙地卡羅回落：用 2015～ 的月報酬做區塊重抽 10000 次
 *   6. TradingView 對帳清單：最近 30 筆實際買進的交易（原始價格，不是還原權值價）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R4 = require('./run4.js');
const TT = require('../tt.js');
const { trades, portfolio, prep, tradeRet, universe, yahooDaily, ttTrend } = R4;

const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const f2 = x => x == null || !isFinite(x) ? '-' : x.toFixed(2);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(1);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

// 可重現的亂數
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 標準常態
const Phi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const PhiInv = p => { let lo = -10, hi = 10; for (let k = 0; k < 100; k++) { const m = (lo + hi) / 2; if (Phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
const mean = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const pct = (a, q) => { const v = a.slice().sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.max(0, Math.floor(q * (v.length - 1))))]; };

// 跟 run4 trades() 一樣的出場（不分批），但進場訊號換成 sig(i)
function tradesSig(X, sig, ex) {
  const B = X.bars, out = [];
  let i = 420;
  while (i < B.length - 1) {
    if (!sig(i)) { i++; continue; }
    const e = i + 1, P = B[e].o, A = X.atr[i];
    if (!A) { i++; continue; }
    let hiC = P, xi = null, xp = null, why = '';
    for (let k = e; k < B.length; k++) {
      const b = B[k];
      hiC = Math.max(hiC, b.c);
      const stop = Math.max(P - ex.init * A, hiC - ex.trail * A);
      if (b.c < stop) { xi = k; xp = b.c; why = hiC - ex.trail * A > P - ex.init * A ? '移動停利' : '停損'; break; }
      if (k - e + 1 >= ex.maxDays) { xi = k; xp = b.c; why = '到期'; break; }
    }
    if (xi == null) break;
    const c0 = B[i].c;
    out.push({ code: X.code, X, si: i, e, xi, P, A, fills: [], rem: 1, xp, why, risk: ex.init * A / P,
      t: B[e].t, ts: B[i].t, tx: B[xi].t, rs60: i >= 60 ? c0 / B[i - 60].c - 1 : 0, v20: X.v20[i], rsi: X.rsi2[i] });
    i = xi + 1;
  }
  return out;
}
// 日報酬的年化夏普、月報酬夏普
function sharpeD(curve) { const r = []; for (let k = 1; k < curve.length; k++) r.push(curve[k][1] / curve[k - 1][1] - 1); return mean(r) / (sd(r) || 1) * Math.sqrt(245); }
function sharpeM(mr) { const r = mr.map(x => x.r); return mean(r) / (sd(r) || 1); }
function winStats(curve, a, b) {
  let e0 = null, e1 = null, pk = 0, dd = 0, n = 0;
  for (const [d, e] of curve) { if (d < a || d >= b) continue; if (e0 == null) e0 = e; e1 = e; pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); n++; }
  if (e0 == null || n < 20) return null;
  return { cagr: (Math.pow(e1 / e0, 245 / n) - 1) * 100, dd: dd * 100 };
}
const calmar = s => s.cagr / Math.max(5, -s.dd);

async function main() {
  const t0 = Date.now();
  const md = [`# 第七輪：Threads 貼文的驗證紀律  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const OLD66 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
    '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
  let uni = await universe();
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD66) if (!have.has(c)) uni.push({ code: c, name: c, yf: c + '.TW' });
  const M = await yahooDaily('^TWII'); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const cal = M.map(b => b.t);
  const XS = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await yahooDaily(u.yf); if (B.length > 600) XS.push(prep(u.code, u.name, B)); } catch (e) { /* 略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log('loaded', XS.length, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  md.push(`資料：Yahoo 日線（還原權值），${XS.length} 檔；成本含手續費、證交稅、滑價每邊 0.1%。`, '');

  const thr200 = new Map(), thr100 = new Map();
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr200.set(d, vals[Math.min(199, vals.length - 1)] || Infinity); thr100.set(d, vals[Math.min(99, vals.length - 1)] || Infinity);
  }
  const old = new Set(OLD66);
  const mkt = T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; };
  const lead = T => T.rs60 > mRs(T.ts);
  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5;
  const SIZE = { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001 };
  const V = {
    V73: { name: '73 檔・初始停損 2.5ATR', uni: T => old.has(T.code), init: 2.5, XS: XS.filter(X => old.has(X.code)) },
    V200: { name: '當時成交值前 200 大・初始停損 3ATR', uni: T => T.v20 >= thr200.get(T.ts), init: 3, XS },
  };
  const run = (v, tr, a, b) => portfolio(tr.filter(T => v.uni(T) && mkt(T) && lead(T)), cal, { ...SIZE, from: a, to: b });

  // ---------- 0. 基準 ----------
  const base = {};
  md.push('## 0. 基準（真實規則）', '', '| 版本 | 期間 | 年化 | 最大回落 | 夏普(年化) | 勝率 | 筆數 |', '|---|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(V)) {
    const tr = v.XS.flatMap(X => trades(X, { legs: [], trail: 3, init: v.init, maxDays: 60 }, 25));
    const chk = v.XS.flatMap(X => tradesSig(X, i => X.trend[i] === 1 && X.rsi2[i] < 25, { trail: 3, init: v.init, maxDays: 60 }));
    if (chk.length !== tr.length) console.log('WARN tradesSig mismatch', k, chk.length, tr.length);
    base[k] = { tr, full: run(v, tr, FROM, END), oos: run(v, tr, SPLIT, END), ins: run(v, tr, FROM, SPLIT) };
    for (const [pn, r] of [['2005～2014', base[k].ins], ['2015～2026', base[k].oos], ['2005～2026', base[k].full]])
      md.push(`| ${v.name} | ${pn} | ${sg(r.cagr)}% | ${f1(r.dd)}% | ${f2(sharpeD(r.curve))} | ${f1(r.win)}% | ${r.n} |`);
  }
  md.push('');
  console.log('base done');

  // ---------- 1. MCPT ----------
  const NP = +(process.env.NPERM || 1000);
  md.push(`## 1. 蒙地卡羅排列檢定（${NP} 次隨機進場）`, '',
    '做法：每一檔股票的進場日換成隨機的日子（隨機機率＝那檔真實訊號出現的頻率），出場規則、大盤濾網、強勢股濾網、部位大小全部不變。',
    'p 值＝隨機版本績效 ≥ 真實版本的比例。p < 0.05 才算「不是運氣」。', '',
    '| 版本 | 虛無假設 | 期間 | 真實年化 | 隨機年化 中位數 (5%～95%) | p(年化) | 真實夏普 | 隨機夏普 中位數 (95%) | p(夏普) | z(夏普) |', '|---|---|---|---|---|---|---|---|---|---|');
  const mcpt = {};
  for (const [k, v] of Object.entries(V)) {
    const pA = new Map(), pB = new Map();
    for (const X of v.XS) {
      let n = 0, s = 0, nt = 0;
      for (let i = 420; i < X.bars.length - 1; i++) { n++; if (X.trend[i] === 1) { nt++; if (X.rsi2[i] < 25) s++; } }
      pA.set(X.code, s / Math.max(1, n)); pB.set(X.code, s / Math.max(1, nt));
    }
    for (const [nn, mk] of [['A 全隨機進場', X => { const p = pA.get(X.code); return r => i => r() < p; }], ['B 只在TT多的日子隨機（測RSI2）', X => { const p = pB.get(X.code); return r => i => X.trend[i] === 1 && r() < p; }]]) {
      const res = { full: [], oos: [] };
      for (let s = 1; s <= NP; s++) {
        const r = rng(s * 7919 + (k === 'V73' ? 1 : 2) + (nn[0] === 'A' ? 0 : 100000));
        const tr = v.XS.flatMap(X => tradesSig(X, mk(X)(r), { trail: 3, init: v.init, maxDays: 60 }));
        const f = run(v, tr, FROM, END), o = run(v, tr, SPLIT, END);
        res.full.push({ c: f.cagr, s: sharpeD(f.curve) }); res.oos.push({ c: o.cagr, s: sharpeD(o.curve) });
      }
      mcpt[k + nn[0]] = res;
      for (const [pn, real, arr] of [['2005～2026', base[k].full, res.full], ['2015～2026', base[k].oos, res.oos]]) {
        const rc = real.cagr, rs = sharpeD(real.curve), cs = arr.map(x => x.c), ss = arr.map(x => x.s);
        const pc = (1 + cs.filter(x => x >= rc).length) / (1 + NP), ps = (1 + ss.filter(x => x >= rs).length) / (1 + NP);
        md.push(`| ${v.name} | ${nn} | ${pn} | ${sg(rc)}% | ${sg(pct(cs, 0.5))}% (${sg(pct(cs, 0.05))}～${sg(pct(cs, 0.95))}) | ${pc.toFixed(3)} | ${f2(rs)} | ${f2(pct(ss, 0.5))} (${f2(pct(ss, 0.95))}) | ${ps.toFixed(3)} | ${f1((rs - mean(ss)) / (sd(ss) || 1))} |`);
      }
      console.log('mcpt', k, nn[0], ((Date.now() - t0) / 1000).toFixed(0) + 's');
    }
  }
  md.push('', 'z(夏普)＝真實夏普比隨機平均高幾個標準差。要做 480 組的 Bonferroni 校正，單尾 p 要 < 0.05/480 ≈ 0.0001，大約等於 z > 3.7。', '');

  // ---------- 2. Deflated Sharpe（重跑第四輪 480 組） ----------
  {
    const EXITS = { A: { legs: [[1.5, 0.5]], trail: 3 }, B: { legs: [[1, 1 / 3], [2, 1 / 3]], trail: 3 }, C: { legs: [[1, 0.5]], trail: 3 }, D: { legs: [[1, 1 / 3], [2.5, 1 / 3]], trail: 4 }, E: { legs: [], trail: 3 } };
    const SIZES = [{ risk: 0.01, maxPos: 5, cap: 0.2 }, { risk: 0.01, maxPos: 8, cap: 0.15 }, { risk: 0.015, maxPos: 4, cap: 0.3 }, { risk: 0.02, maxPos: 3, cap: 0.4 }];
    const UNIS = [T => old.has(T.code), T => T.v20 >= thr200.get(T.ts), T => T.v20 >= thr100.get(T.ts)];
    const srIS = [], srOOS = [], srFull = [];
    for (const e of Object.values(EXITS)) for (const init of [2.5, 3]) {
      const tr = XS.flatMap(X => trades(X, { ...e, init, maxDays: 60 }, 25));
      for (const uf of UNIS) for (const rf of [() => true, mkt]) for (const lf of [() => true, lead]) {
        const c = tr.filter(T => uf(T) && rf(T) && lf(T));
        for (const s of SIZES) {
          const o = { ...s, slip: 0.001 };
          srIS.push(sharpeM(portfolio(c, cal, { ...o, from: FROM, to: SPLIT }).mr));
          srOOS.push(sharpeM(portfolio(c, cal, { ...o, from: SPLIT, to: END }).mr));
          srFull.push(sharpeM(portfolio(c, cal, { ...o, from: FROM, to: END }).mr));
        }
      }
    }
    console.log('grid', srIS.length, ((Date.now() - t0) / 1000).toFixed(0) + 's');
    const g = 0.5772156649;
    const dsr = (mr, trials, N) => {
      const r = mr.map(x => x.r), T = r.length, m = mean(r), s = sd(r), SR = m / s;
      const sk = mean(r.map(x => ((x - m) / s) ** 3)), ku = mean(r.map(x => ((x - m) / s) ** 4));
      const vs = sd(trials) ** 2;
      const SR0 = Math.sqrt(vs) * ((1 - g) * PhiInv(1 - 1 / N) + g * PhiInv(1 - 1 / (N * Math.E)));
      const z = (SR - SR0) * Math.sqrt(T - 1) / Math.sqrt(Math.max(1e-9, 1 - sk * SR + (ku - 1) / 4 * SR * SR));
      const zPSR = SR * Math.sqrt(T - 1) / Math.sqrt(Math.max(1e-9, 1 - sk * SR + (ku - 1) / 4 * SR * SR));
      return { SR, SR0, dsr: Phi(z), psr: Phi(zPSR), T, sk, ku };
    };
    md.push('## 2. 多重檢定校正：Deflated Sharpe Ratio', '',
      `第四輪一共試了 ${srIS.length} 組。DSR＝「扣掉試很多組的運氣之後，真實夏普 > 0 的機率」，要 ≥ 0.95 才算過。`,
      '試驗次數 N 用 480（第四輪）和 1500（把第一～六輪全部算進去的保守估計）。夏普是月報酬算的（沒有年化）。', '',
      '| 版本 | 期間 | 月夏普 | 未校正 PSR | 480 組夏普的標準差 | N=480 門檻 SR0 | DSR(N=480) | N=1500 門檻 | DSR(N=1500) | 月數 | 偏態 | 峰態 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const [k, v] of Object.entries(V)) for (const [pn, r, trials] of [['2005～2014（挑選期）', base[k].ins, srIS], ['2015～2026', base[k].oos, srOOS], ['2005～2026', base[k].full, srFull]]) {
      const a = dsr(r.mr, trials, 480), b = dsr(r.mr, trials, 1500);
      md.push(`| ${v.name} | ${pn} | ${f2(a.SR)} | ${f2(a.psr)} | ${f2(sd(trials))} | ${f2(a.SR0)} | **${f2(a.dsr)}** | ${f2(b.SR0)} | **${f2(b.dsr)}** | ${a.T} | ${f2(a.sk)} | ${f2(a.ku)} |`);
    }
    md.push('');
  }

  // ---------- 3. 參數高原 + 4. Walk-Forward ----------
  const TH = [20, 22.5, 25, 27.5, 30], TRL = [2.7, 3, 3.3];
  for (const [k, v] of Object.entries(V)) {
    const INITS = [v.init * 0.9, v.init, v.init * 1.1];
    const grid = [];
    for (const th of TH) for (const init of INITS) for (const trail of TRL) {
      const tr = v.XS.flatMap(X => trades(X, { legs: [], trail, init, maxDays: 60 }, th));
      const full = run(v, tr, FROM, END), oos = run(v, tr, SPLIT, END), ins = run(v, tr, FROM, SPLIT);
      grid.push({ th, init, trail, full, oos, ins, isBase: th === 25 && init === v.init && trail === 3 });
    }
    console.log('plateau', k, ((Date.now() - t0) / 1000).toFixed(0) + 's');
    const oc = grid.map(x => x.oos.cagr), ic = grid.map(x => x.ins.cagr), b = grid.find(x => x.isBase);
    md.push(`## 3. 參數高原：${v.name}（${grid.length} 組，每個參數前後約 ±10%）`, '',
      `- 2015～2026 年化：最差 ${sg(Math.min(...oc))}%、中位數 ${sg(pct(oc, 0.5))}%、最好 ${sg(Math.max(...oc))}%；基準 ${sg(b.oos.cagr)}%；賺錢的組數 ${oc.filter(x => x > 0).length}/${grid.length}`,
      `- 2005～2014 年化：最差 ${sg(Math.min(...ic))}%、中位數 ${sg(pct(ic, 0.5))}%、最好 ${sg(Math.max(...ic))}%；基準 ${sg(b.ins.cagr)}%；賺錢的組數 ${ic.filter(x => x > 0).length}/${grid.length}`,
      `- 基準在 45 組裡的排名（2015～）：第 ${grid.slice().sort((x, y) => y.oos.cagr - x.oos.cagr).indexOf(b) + 1} 名`, '',
      '2015～2026 年化（列＝RSI(2) 門檻，欄＝初始停損 × 移動停利）', '',
      '| RSI門檻 | ' + INITS.flatMap(i => TRL.map(t => `${f2(i)}/${t}`)).join(' | ') + ' |', '|---|' + INITS.flatMap(() => TRL.map(() => '---')).join('|') + '|');
    for (const th of TH) md.push(`| ${th} | ` + INITS.flatMap(i => TRL.map(t => { const x = grid.find(z => z.th === th && z.init === i && z.trail === t); return (x.isBase ? '**' : '') + sg(x.oos.cagr) + '%' + (x.isBase ? '**' : ''); })).join(' | ') + ' |');
    md.push('', '2015～2026 最大回落', '', '| RSI門檻 | ' + INITS.flatMap(i => TRL.map(t => `${f2(i)}/${t}`)).join(' | ') + ' |', '|---|' + INITS.flatMap(() => TRL.map(() => '---')).join('|') + '|');
    for (const th of TH) md.push(`| ${th} | ` + INITS.flatMap(i => TRL.map(t => f1(grid.find(z => z.th === th && z.init === i && z.trail === t).oos.dd) + '%')).join(' | ') + ' |');
    md.push('');

    // Walk-Forward：每次用 2005～Y 挑 Calmar 最好的一組，測 Y～Y+2
    md.push(`## 4. 滾動前進分析：${v.name}`, '', '每一段只用「之前」的資料，從 45 組裡挑「年化÷回落」最好的一組，再看它在接下來 2 年的表現。資產曲線取自 2005 起連續跑的帳戶。', '',
      '| 挑選期 | 測試期 | 挑到的參數 (RSI/停損/移動) | 挑選期年化 | 測試期年化 | 基準參數的測試期年化 | 測試期回落 |', '|---|---|---|---|---|---|---|');
    const isA = [], ooA = [], bA = [];
    for (let Y = 2011; Y <= 2025; Y += 2) {
      const a = Date.UTC(Y, 0, 1), e = Y === 2025 ? END : Date.UTC(Y + 2, 0, 1);
      let best = null;
      for (const x of grid) { const s = winStats(x.full.curve, FROM, a); if (s && (!best || calmar(s) > calmar(best.s))) best = { x, s }; }
      const t = winStats(best.x.full.curve, a, e), tb = winStats(b.full.curve, a, e);
      if (!t) continue;
      isA.push(best.s.cagr); ooA.push(t.cagr); bA.push(tb.cagr);
      md.push(`| 2005～${Y - 1} | ${Y}～${Y === 2025 ? '2026' : Y + 1} | ${best.x.th}/${f2(best.x.init)}/${best.x.trail} | ${sg(best.s.cagr)}% | ${sg(t.cagr)}% | ${sg(tb.cagr)}% | ${f1(t.dd)}% |`);
    }
    const decay = (1 - mean(ooA) / mean(isA)) * 100;
    md.push('', `平均：挑選期 ${sg(mean(isA))}%/年 → 測試期 ${sg(mean(ooA))}%/年，**衰退 ${f1(decay)}%**（貼文門檻 < 30%）；同期間基準參數 ${sg(mean(bA))}%/年。`, '');
  }

  // ---------- 5. 蒙地卡羅回落（月報酬區塊重抽） ----------
  md.push('## 5. 蒙地卡羅回落（2015～2026 月報酬，每次抽 6 個月一段，接成 12 年，10000 次）', '',
    '| 版本 | 年化 中位數 | 年化 最差5% | 最大回落 中位數 | 最大回落 最差5% | 最大回落 最差1% | 回落超過 30% 的機率 | 超過 40% | 任一年虧損超過 15% 的機率 |', '|---|---|---|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(V)) {
    const m = base[k].oos.mr.map(x => x.r), L = m.length, r = rng(42 + (k === 'V73' ? 0 : 1));
    const cg = [], dds = []; let d30 = 0, d40 = 0, y15 = 0;
    for (let s = 0; s < 10000; s++) {
      const path = [];
      while (path.length < 144) { const st = Math.floor(r() * (L - 6)); for (let j = 0; j < 6 && path.length < 144; j++) path.push(m[st + j]); }
      let e = 1, pk = 1, dd = 0, badYear = false;
      for (let j = 0; j < 144; j++) { e *= 1 + path[j]; pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); if (j % 12 === 11) { let y = 1; for (let u = j - 11; u <= j; u++) y *= 1 + path[u]; if (y < 0.85) badYear = true; } }
      cg.push((Math.pow(e, 1 / 12) - 1) * 100); dds.push(dd * 100); if (dd < -0.3) d30++; if (dd < -0.4) d40++; if (badYear) y15++;
    }
    md.push(`| ${v.name} | ${sg(pct(cg, 0.5))}% | ${sg(pct(cg, 0.05))}% | ${f1(pct(dds, 0.5))}% | ${f1(pct(dds, 0.05))}% | ${f1(pct(dds, 0.01))}% | ${f1(d30 / 100)}% | ${f1(d40 / 100)}% | ${f1(y15 / 100)}% |`);
  }
  md.push('', '注意：用月底資產算回落，會比用每天資產算的少一點（每天算的歷史最大回落約 −22%～−26%）。', '');

  // ---------- 6. 實盤門檻 ----------
  md.push('## 6. 之後實盤要對照的數字（貼文第 4、5 條）', '', '| 版本 | 回測夏普(2015～，年化) | 實盤夏普底線（×0.5） | 回測勝率 | 回測每月筆數 | 湊滿 30 筆大約要 |', '|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(V)) { const o = base[k].oos, s = sharpeD(o.curve); md.push(`| ${v.name} | ${f2(s)} | ${f2(s * 0.5)} | ${f1(o.win)}% | ${f1(o.perM)} | ${f1(30 / o.perM)} 個月 |`); }
  md.push('');

  // ---------- 7. TV 對帳清單 ----------
  const tv = [`# TradingView 對帳清單（最近 30 筆回測裡實際買進的交易）  ${new Date().toISOString().slice(0, 16)}Z`, '',
    '價格已換回「原始價格」（跟 TradingView 預設一樣，沒有還原權值）。請在 TV 日線上，對每一筆看「訊號日」那根 K 棒：',
    '1. Target Trend 是不是多方（綠色）？ 2. RSI(2)（長度 2、收盤價）是不是 < 25？ 3. 隔天開盤價是不是跟「進場價」差不多？', '',
    '| # | 版本 | 股票 | 訊號日 | 訊號日 RSI(2) | 進場日 | 進場價(開盤) | ATR(14) | 初始停損價 | 出場日 | 出場價(收盤) | 出場原因 | 報酬(含成本) |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  const rows = [];
  for (const [k, v] of Object.entries(V)) for (const T of base[k].full.takenList) rows.push({ k, v, T });
  rows.sort((a, b) => b.T.t - a.T.t);
  const seen = new Set(); let n = 0;
  for (const { k, v, T } of rows) {
    const key = T.code + T.t; if (seen.has(key)) continue; seen.add(key);
    const B = T.X.bars, fe = B[T.e].raw / B[T.e].c, fs = B[T.si].raw / B[T.si].c, fx = B[T.xi].raw / B[T.xi].c;
    const why = T.why === '停損' || T.why === '移動停利' ? (T.X.bars.slice(T.e, T.xi + 1).reduce((m, b) => Math.max(m, b.c), T.P) - 3 * T.A > T.P - v.init * T.A ? '移動停利' : '停損') : T.why;
    tv.push(`| ${++n} | ${k} | ${T.code} ${T.X.name} | ${ymd(T.ts)} | ${f1(T.rsi)} | ${ymd(T.t)} | ${f2(T.P * fe)} | ${f2(T.A * fs)} | ${f2((T.P - v.init * T.A) * fe)} | ${ymd(T.tx)} | ${f2(T.xp * fx)} | ${why} | ${sg(tradeRet(T, 0.001) * 100)}% |`);
    if (n >= 30) break;
  }
  tv.push('', '只列已經出場的交易；還抱著的不在清單裡。若 TV 上 TT 顏色或 RSI(2) 跟這裡不一致，請把股票代號和日期告訴 Claude。');
  fs.writeFileSync(path.join(OUT, 'tv-check7.md'), tv.join('\n'));
  md.push(`執行時間 ${((Date.now() - t0) / 60000).toFixed(1)} 分鐘`);
  fs.writeFileSync(path.join(OUT, 'summary7.md'), md.join('\n'));
  console.log(md.join('\n'));
  console.log(tv.join('\n'));
}
main().catch(e => { console.error(e); process.exit(1); });
