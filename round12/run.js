/* 第十二輪主程式：重現舊結果 → 新舊配對 → 五組比較 → 成本與賣出時間 → 風險 → 穩健性，全部輸出 CSV */
'use strict';
const fs = require('fs'), path = require('path');
const { load, ymd, CUTOFF } = require('./data.js');
const { build, loadStocks, signalMap } = require('./prep.js');
const { simulate } = require('./engine.js');
const L = require('./legacy.js');
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const tw = (y, m, d) => Date.UTC(y, m - 1, d) - 8 * 3600e3, DAY = 864e5;
const r4 = x => x == null || !isFinite(x) ? '' : Math.round(x * 1e4) / 1e4, r2 = x => x == null || !isFinite(x) ? '' : Math.round(x * 100) / 100;
const pc = x => x == null || !isFinite(x) ? '' : Math.round(x * 1e6) / 1e4;       // → %（4 位小數）
const csv = (f, head, rows) => fs.writeFileSync(path.join(OUT, f), '\ufeff' + [head, ...rows].map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n');
const med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;

const snap = load();
const STK = loadStocks(snap), D = build(snap, true, STK), DO = build(snap, false, STK);   // D = 補齊交易日（主表）；DO = 原始 Yahoo 日曆（重現舊結果）
const S = {};       // 給摘要用的 JSON
const END = tw(2026, 12, 21) + 1, A15 = tw(2015, 1, 1), A05 = tw(2005, 1, 1), M0 = '2015-01', M1 = '2026-11';
console.log('股票', D.XS.length, '大盤', ymd(D.cal[0]), ymd(D.cal[D.cal.length - 1]));

// ---- 大盤 60 日漲幅：價格指數（原口徑） / 報酬指數（含息同口徑） ----
const mRs = t => { const j = D.mI.get(t); return j != null && j >= 60 ? D.M[j].c / D.M[j - 60].c - 1 : 0; };
const trAt = new Map(); { let last = null; for (const d of D.cal) { const v = snap.tr[ymd(d)]; if (v) last = v; if (last) trAt.set(d, last); } }
const mRsTR = t => { const j = D.mI.get(t); if (j == null || j < 60) return 0; const a = trAt.get(t), b = trAt.get(D.cal[j - 60]); return a && b ? a / b - 1 : mRs(t); };
const SG = signalMap(D, mRs), SGtr = signalMap(D, mRsTR);
const ctx = { cal: D.cal, sigs: SG.sigs }, CTX = ctx, ctxTR = { cal: D.cal, sigs: SGtr.sigs };

// ---- 績效 ----
const mret = res => { const me = new Map(); for (const x of res.days) me.set(ymd(x.d).slice(0, 7), x.eq); const o = []; let p = res.cfg.capital; for (const [m, e] of me) { o.push({ m, r: e / p - 1, e0: p, e1: e }); p = e; } return o; };
const benchM = map => { const me = new Map(); for (const d of D.cal) if (map.has(d)) me.set(ymd(d).slice(0, 7), map.get(d)); const o = new Map(); let p = null; for (const [m, e] of me) { if (p) o.set(m, e / p - 1); p = e; } return o; };
const BTR = benchM(trAt), BPX = benchM(new Map(D.M.map(b => [b.t, b.c])));
const regime = new Map(); { let prev = null; const last = new Map(); D.cal.forEach((d, i) => last.set(ymd(d).slice(0, 7), D.mT[i])); for (const [m, t] of last) { if (prev != null) regime.set(m, prev); prev = t; } }  // 前月底的大盤日線 TT
function dd(eqs) { let pk = -Infinity, pkD = null, w = 0, longest = 0, longCal = 0, from = null, to = null, cur = 0, mddD = null; const last = eqs.length - 1;
  eqs.forEach(([d, e], i) => { if (e >= pk) { if (cur > longest) { longest = cur; longCal = Math.round((d - pkD) / DAY); from = pkD; to = d; } pk = e; pkD = d; cur = 0; } else { cur++; if (e / pk - 1 < w) { w = e / pk - 1; mddD = d; } } });
  const openDays = cur, openCal = cur ? Math.round((eqs[last][0] - pkD) / DAY) : 0;
  return { mdd: w, mddD, longest, longCal, from, to, openDays, openCal, openFrom: cur ? pkD : null, openDD: eqs[last][1] / pk - 1 }; }
function monthsStat(ms) { const r = ms.map(x => x.r), n = r.length; let run = 0, mx = 0; for (const x of r) { if (x < 0) { run++; mx = Math.max(mx, run); } else run = 0; }
  const prod = r.reduce((s, x) => s * (1 + x), 1);
  return { n, b: [r.filter(x => x >= 0.1).length, r.filter(x => x >= 0.05 && x < 0.1).length, r.filter(x => x >= 0 && x < 0.05).length, r.filter(x => x >= -0.05 && x < 0).length, r.filter(x => x < -0.05).length],
    ge5: r.filter(x => x >= 0.05).length, ge10: r.filter(x => x >= 0.1).length, lt5: r.filter(x => x < -0.05).length, avg: avg(r), med: med(r), worst: n ? Math.min(...r) : NaN, best: n ? Math.max(...r) : NaN, lossRun: mx, prod, ann: Math.pow(prod, 12 / n) - 1 }; }
function metrics(res, m0 = M0, m1 = M1) {
  const all = mret(res), full = all.filter(x => x.m >= m0 && x.m <= m1), s = monthsStat(full);
  const days = res.days.filter(x => { const m = ymd(x.d).slice(0, 7); return m >= m0 && m <= m1; }), q = dd([[days[0].d - DAY, full[0].e0], ...days.map(x => [x.d, x.eq])]);
  const ex = days.map(x => x.mv / x.eq), y = res.days.length / 245;
  const tb = monthsStat(full.map(x => ({ r: BTR.get(x.m) }))), tr = res.trades, win = tr.filter(t => t.pnl > 0), gw = win.reduce((a, t) => a + t.pnl, 0), gl = -tr.filter(t => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0);
  const sum = k => tr.reduce((a, t) => a + t[k], 0);
  return { ...s, ...q, checkProd: s.prod - full[full.length - 1].e1 / full[0].e0, annFull: Math.pow(res.eq / res.cfg.capital, 1 / y) - 1, expo: avg(ex), expoMed: med(ex), expoMax: Math.max(...ex), pos: avg(days.map(x => x.n)), flat: days.filter(x => x.n === 0).length, nd: days.length,
    trades: tr.length, open: res.open.length, win: win.length / tr.length, pf: gw / gl, avgWin: avg(win.map(t => t.ret)), avgLoss: avg(tr.filter(t => t.pnl <= 0).map(t => t.ret)), hold: med(tr.map(t => t.days)), fees: sum('fees'), tax: sum('tax'), slip: sum('slip'), delays: tr.filter(t => t.delay > 0).length, tr: tb.ann, excess: s.ann - tb.ann, trDD: null, end: res.eq };
}
const G = { A60: { trail: 3, maxDays: 60 }, A250: { trail: 3, maxDays: 250 }, H60: { trail: null, emaExit: true, maxDays: 60 }, H250: { trail: null, emaExit: true, maxDays: 250 }, 'H250+': { trail: null, emaExit: true, maxDays: 250, needEma: true } };
const NAMES = Object.keys(G);
const sim = (g, o = {}, c = ctx) => simulate(c, { capital: 600000, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, from: A15, to: END, ...G[g], ...o });
const FULLT = ['獲利≥10%', '5%～10%', '0%～5%', '−5%～0%', '虧損超過5%'];

// ========== 12.1 重現舊結果與新舊配對 ==========
{
  const D = DO, mRs = t => { const j = D.mI.get(t); return j != null && j >= 60 ? D.M[j].c / D.M[j - 60].c - 1 : 0; }, SG = signalMap(D, mRs), ctx = { cal: D.cal, sigs: SG.sigs };
  const allCal = [...new Set([...D.cal, ...D.XS.flatMap(X => X.bars.map(b => b.t))])].filter(t => t >= D.cal[0]).sort((x, y) => x - y);
  const old = { risk: 0.01, maxPos: 8, cap: 0.15, slip: 0.001, from: Date.UTC(2015, 0, 1), to: Date.now() + DAY };
  const sigf = (X, i) => X.trend[i] === 1 && X.rsi2[i] < 25;
  const EXA = { init: 3, trail: 3, maxDays: 60 }, EXH = { init: 3, trail: 99, maxDays: 250, exitFn: (X, k) => X.E20[k] < X.E60[k] };
  const REF = { A: { cagr: 0.106, dd: -0.277, n: 582, expo: 0.530, win: 0.414, w: -0.086 }, H: { cagr: 0.176, dd: -0.347, n: 435, expo: 0.703, win: 0.349, w: -0.135 } };
  const rows = [], eqv = [];
  S.pair = {}; const bridge = [];
  for (const [k, ex, cfg] of [['A', EXA, { trail: 3, maxDays: 60 }], ['H', EXH, { trail: 99, emaExit: true, maxDays: 250 }]]) {
    const virt = D.XS.flatMap(X => L.tradesSig(X, sigf, ex));
    const pass = T => (T.v20 >= D.thr.get(T.ts) || D.core.has(T.code)) && D.mI.get(T.ts) != null && D.mT[D.mI.get(T.ts)] === 1 && T.rs60 > mRs(T.ts);
    const cands = virt.filter(pass), O = L.portfolio(cands, D.cal, old);
    const base = { capital: 600000, risk: 0.01, maxPos: 8, cap: 0.15, init: 3, ...cfg, exitMode: 'close', limitPct: null, legacy: true, from: old.from, to: old.to };
    // 等價測試：新引擎只餵舊版候選，結果必須和舊版一模一樣
    const E = simulate(ctx, { ...base, whitelist: new Set(cands.map(T => T.code + '|' + T.si)) });
    const diff = Math.max(...E.days.map((x, i) => Math.abs(x.eq / 600000 / O.curve[i][1] - 1)));
    eqv.push([k + '（原始日曆）', O.n, E.trades.length + E.open.length, O.eq, E.eq / 600000, diff]);
    { // 差異來源：舊版在「大盤日曆沒有、但個股有」的日子也會出場。把日曆補成聯集後應完全相同
      const O3 = L.portfolio(cands, allCal, old), E3 = simulate({ cal: allCal, sigs: SG.sigs }, { ...base, whitelist: new Set(cands.map(T => T.code + '|' + T.si)) });
      eqv.push([k + '（日曆補成聯集）', O3.n, E3.trades.length + E3.open.length, O3.eq, E3.eq / 600000, Math.max(...E3.days.map((x, i) => Math.abs(x.eq / 600000 / O3.curve[i][1] - 1)))]); }
    const N = simulate(ctx, base), nm = mret(N), nq = dd(N.days.map(x => [x.d, x.eq])), all = [...N.trades, ...N.open];
    const y = N.days.length / 245, nw = N.trades.filter(t => t.pnl > 0).length / N.trades.length;
    const ne = avg(N.days.map(x => x.mv / x.eq)), nc = Math.pow(N.eq / 600000, 1 / y) - 1;
    const R = REF[k];
    rows.push([k, '第十一輪報告', R.n, pc(R.expo), pc(R.cagr), pc(R.dd), pc(R.w), pc(R.win)], [k, '舊版流程・本快照重跑', O.n, pc(O.expo), pc(O.cagr), pc(O.dd), pc(O.mWorst), pc(O.win)], [k, '只換逐日帳戶判斷', all.length, pc(ne), pc(nc), pc(nq.mdd), pc(Math.min(...nm.map(x => x.r))), pc(nw)]);
    // 漏訊號清單：通過濾網的訊號中，舊版因「虛擬持有」而沒有產生候選的
    const takenKey = new Set(O.taken.map(T => T.code + '|' + T.si)), candKey = new Set(cands.map(T => T.code + '|' + T.si)), byCode = new Map();
    for (const T of virt) { if (!byCode.has(T.code)) byCode.set(T.code, []); byCode.get(T.code).push(T); }
    const nById = new Map(all.map(t => [t.code + '|' + t.i, t])), openIds = new Set(N.open.map(t => t.id)), res = new Map(N.signals.map(s => [s.X.code + '|' + s.i, s]));
    const list = []; const c = { total: 0, byOld: {}, outcome: {}, win: 0, winPnl: 0, loss: 0, lossPnl: 0, open: 0, openPnl: 0, actuallyHeld: 0 };
    const O2 = new Set(); // 舊帳戶拒絕原因
    const inSlots = T => takenKey.has(T.code + '|' + T.si) ? '舊版有買' : !(T.v20 >= D.thr.get(T.ts) || D.core.has(T.code)) ? '不在股票池' : !(D.mT[D.mI.get(T.ts)] === 1) ? '大盤日線空' : !(T.rs60 > mRs(T.ts)) ? '沒有比大盤強' : T.t < old.from ? '期間開始前' : '額滿或資金不足';
    for (const [t, Ls] of SG.sigs) { if (t < A15 - 5 * DAY || t >= END) continue;
      for (const s of Ls) { if (s.why) continue; const key = s.X.code + '|' + s.i; if (candKey.has(key)) continue;
        const V = (byCode.get(s.X.code) || []).find(T => T.si < s.i && T.xi >= s.i);
        const why = V ? inSlots(V) : '資料期末未平倉的虛擬交易';
        if (why === '舊版有買') { c.actuallyHeld++; continue; }      // 舊版真的抱著，不算漏掉
        c.total++; c.byOld[why] = (c.byOld[why] || 0) + 1;
        const nr = res.get(key), tr = nById.get(key), oc = nr ? nr.r : '期間外'; c.outcome[oc] = (c.outcome[oc] || 0) + 1;
        const isOpen = tr && openIds.has(tr.id);
        if (tr) { if (isOpen) { c.open++; c.openPnl += tr.pnl; } else if (tr.pnl > 0) { c.win++; c.winPnl += tr.pnl; } else { c.loss++; c.lossPnl += tr.pnl; } }
        list.push([s.X.code, s.X.name, ymd(t), V ? ymd(V.ts) : '', why, V ? ymd(V.tx) : '', oc, tr ? r2(tr.sh0 || tr.shares) : '', tr ? pc(tr.ret) : '', tr ? r2(tr.pnl) : '', tr ? (isOpen ? '期末未平倉' : tr.pnl > 0 ? '獲利' : '虧損') : '']);
      } }
    void O2;
    list.sort((a, b) => a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : a[0] < b[0] ? -1 : 1);
    csv(`漏訊號清單_${k}.csv`, ['股票', '名稱', '漏掉的訊號日', '鎖住它的虛擬交易訊號日', '那筆虛擬交易沒買的原因', '舊版鎖定至', '新版結果', '新版模擬成交股數', '新版報酬%', '新版損益(元)', '狀態'], list);
    { // 逐步拆解：從舊設定走到主表
      const o5 = { ...old, risk: 0.005 }, OB = L.portfolio(cands, D.cal, o5), b5 = { ...base, risk: 0.005 }, q = (n, R) => { const m = metrics(R); bridge.push([k, n, pc(m.ann), pc(m.mdd), m.ge5, m.ge10, pc(m.expo), R.trades.length + R.open.length]); };
      const om = monthsStat(OB.mr.filter(x => x.m >= M0 && x.m <= M1)); bridge.push([k, '0 舊版流程（風險 0.5%）', pc(om.ann), pc(OB.dd), om.ge5, om.ge10, pc(OB.expo), OB.n]);
      const oc = { capital: 600000, maxPos: 8, cap: 0.15, risk: 0.005, ...(k === 'A' ? G.A60 : G.H250), from: A15, to: END };
      q('1 修正漏訊號', simulate(ctx, b5)); q('2 補齊大盤交易日', simulate(CTX, b5)); q('3 初始停損 3→2.5ATR', simulate(CTX, { ...b5, init: 2.5 }));
      q('4 開盤前決定股數、整股、限價 +3%', simulate(CTX, { ...oc, exitMode: 'close' })); q('5 改成隔天開盤賣（＝主表）', simulate(CTX, oc)); }
    S.pair[k] = { leak: c, old: { n: O.n, cagr: O.cagr, dd: O.dd, expo: O.expo, w: O.mWorst, eq: O.eq }, neu: { n: all.length, cagr: nc, dd: nq.mdd, expo: ne, w: Math.min(...nm.map(x => x.r)), eq: N.eq / 6e5 }, ref: R };
  }
  csv('新舊版對照.csv', ['版本', '來源', '交易筆數', '平均持股比例%', '年化%', '最大回落%', '最差月%', '勝率%'], rows);
  csv('引擎等價測試.csv', ['版本', '舊版筆數', '新引擎筆數(只餵舊候選)', '舊版期末倍數', '新引擎期末倍數', '每日淨值最大相對差'], eqv);
  csv('逐步拆解.csv', ['版本', '步驟', '年化%', '每日最大回落%', '≥5%月數', '≥10%月數', '平均持股比例%', '筆數'], bridge); S.bridge = bridge; S.eqv = eqv; console.log(rows.map(r => r.join(' ')).join('\n')); console.log(eqv.join('\n'), JSON.stringify(S.pair.A.leak), JSON.stringify(S.pair.H.leak));
}

// ========== 12.2～12.4 五組主表（隔天開盤賣、正常成本、每筆 0.5%） ==========
const MAIN = {}, MET = {};
const HEAD = ['代號', '年化%', '月平均%', '月中位數%', '最差月%', '最佳月%', '每日淨值最大回落%', '最大回落日', '最長回本(交易日)', '最長回本(日曆日)', '最長回本起', '最長回本迄', '期末未回本(交易日)', '期末未回本起', '期末距高點%', '最長連虧月數', '≥5%月數', '≥10%月數', '低於-5%月數', '完整月數', '平均持股比例%', '持股比例中位數%', '持股比例最高%', '平均檔數', '空手日', '交易日', '已平倉筆數', '期末未平倉', '勝率%', '獲利因子', '平均賺%', '平均賠%', '持有天數中位數', '手續費(元)', '證交稅(元)', '滑價(元)', '延後賣出筆數', '含息大盤年化%', '年化超額%', '月報酬連乘對帳差', '帳戶對帳差(元)', '期末淨值(2026-12-21)'];
const mrow = (n, m, res) => [n, pc(m.ann), pc(m.avg), pc(m.med), pc(m.worst), pc(m.best), pc(m.mdd), m.mddD ? ymd(m.mddD) : '', m.longest, m.longCal, m.from ? ymd(m.from) : '', m.to ? ymd(m.to) : '', m.openDays, m.openFrom ? ymd(m.openFrom) : '', pc(m.openDD), m.lossRun, m.ge5, m.ge10, m.lt5, m.n, pc(m.expo), pc(m.expoMed), pc(m.expoMax), r2(m.pos), m.flat, m.nd, m.trades, m.open, pc(m.win), r2(m.pf), pc(m.avgWin), pc(m.avgLoss), m.hold, Math.round(m.fees), Math.round(m.tax), Math.round(m.slip), m.delays, pc(m.tr), pc(m.excess), m.checkProd.toExponential(1), r4(res.checks.reconcile), Math.round(res.eq)];
for (const g of NAMES) { MAIN[g] = sim(g); MET[g] = metrics(MAIN[g]); }
csv('五組主表.csv', HEAD, NAMES.map(g => mrow(g, MET[g], MAIN[g])));
const MM = {}; for (const g of NAMES) MM[g] = mret(MAIN[g]);
csv('逐月報酬.csv', ['月份', '完整月', '前月底大盤日線', ...NAMES.map(g => g + '%'), '含息大盤%', '加權指數%'], MM.A60.map((x, i) => [x.m, x.m <= M1 ? '是' : '否(至' + ymd(D.cal[D.cal.length - 1]) + ')', regime.get(x.m) === 1 ? '多' : '空', ...NAMES.map(g => pc(MM[g][i].r)), pc(BTR.get(x.m)), pc(BPX.get(x.m))]));
const inM = x => x.m >= M0 && x.m <= M1, L36 = MM.A60.filter(inM).slice(-36)[0].m;
const CUTS = [['全期 2015-01～2026-11', inM], [`最近 36 個月 ${L36}～${M1}`, x => inM(x) && x.m >= L36], ['前月底大盤日線多', x => inM(x) && regime.get(x.m) === 1], ['前月底大盤日線空', x => inM(x) && regime.get(x.m) !== 1]];
const dist = []; S.dist = {};
for (const [cn, f] of CUTS) { const ss = NAMES.map(g => monthsStat(MM[g].filter(f))); const bs = monthsStat(MM.A60.filter(f).map(x => ({ r: BTR.get(x.m) }))); const all = [...ss, bs], c = (k, n) => `${k} (${(k / n * 100).toFixed(1)}%)`;
  S.dist[cn] = Object.fromEntries([...NAMES, 'TR'].map((g, i) => [g, all[i]]));
  FULLT.forEach((t, b) => dist.push([cn, t, ...all.map(s => c(s.b[b], s.n))])); dist.push([cn, '合計月數', ...all.map(s => s.b.reduce((a, x) => a + x, 0))], [cn, '≥5%', ...all.map(s => c(s.ge5, s.n))], [cn, '≥10%', ...all.map(s => c(s.ge10, s.n))], [cn, '低於−5%', ...all.map(s => c(s.lt5, s.n))], [cn, '年化%', ...all.map(s => pc(s.ann))], [cn, '月平均%', ...all.map(s => pc(s.avg))]); }
csv('月報酬分布.csv', ['期間', '區間', ...NAMES, '含息大盤'], dist);
{ const e = D.cal.filter(d => d >= A15 - 40 * DAY && ymd(d) <= '2026-11-30' && trAt.has(d)).map(d => [d, trAt.get(d)]); const st = e.findIndex(x => x[0] >= A15) - 1; S.trDD = dd(e.slice(st)); }
for (const g of NAMES) {
  const R = MAIN[g], fn = g.replace('+', 'plus');
  csv(`每日淨值_${fn}.csv`, ['日期', '淨值', '現金', '持股市值', '持股比例%', '檔數', '當天買進檔數', '當天賣出檔數', '池內原始訊號', '通過濾網且未持有', '含息大盤'], R.days.map(x => [ymd(x.d), r2(x.eq), r2(x.cash), r2(x.mv), pc(x.mv / x.eq), x.n, x.bought, x.sold, x.raw, x.elig, r2(trAt.get(x.d))]));
  csv(`逐筆成交_${fn}.csv`, ['編號', '股票', '名稱', '訊號日', '買進日', '買進價(原始)', '股數', '投入金額', '出場訊號日', '賣出日', '賣出價(原始)', '出場原因', '持有交易日', '淨報酬%', '淨損益', '手續費', '證交稅', '滑價', '延後天數', '進場時EMA20低於EMA60'],
    [...R.trades.map(t => [t.id, t.code, t.name, ymd(t.ts), ymd(t.t), r2(t.rawIn), t.shares, r2(t.cost), ymd(t.tSig), ymd(t.tx), r2(t.rawOut), t.why, t.days, pc(t.ret), r2(t.pnl), r2(t.fees), r2(t.tax), r2(t.slip), t.delay || 0, t.emaBelow ? '是' : '']), ...R.open.map(t => [t.id, t.code, t.name, ymd(t.ts), ymd(t.t), r2(t.rawIn), t.shares, r2(t.cost), '', '', '', '期末未平倉', '', pc(t.ret), r2(t.pnl), '', '', '', '', ''])]);
}
csv('訊號結果_A60.csv', ['訊號日', '股票', '名稱', '結果', '想買股數', '成交股數'], MAIN.A60.signals.filter(s => !['不在股票池', '大盤日線空', '沒有比大盤強'].includes(s.r)).map(s => [ymd(s.d), s.X.code, s.X.name, s.r, s.want || '', s.sh || '']));
// H 進場時已在均線下方
S.below = {}; csv('H組_進場時已低於均線.csv', ['代號', '筆數', '進場時EMA20≤EMA60', '其中 5 天內出場', '這些筆的淨損益(元)', '這些筆的成本合計(元)'], ['H60', 'H250'].map(g => { const b = MAIN[g].trades.filter(t => t.emaBelow), s = f => b.reduce((a, t) => a + f(t), 0); S.below[g] = [MAIN[g].trades.length, b.length, b.filter(t => t.days <= 5).length, s(t => t.pnl), s(t => t.fees + t.tax + t.slip)]; return [g, ...S.below[g].map(r2)]; }));
// 強度口徑
{ const rows = [], n = (sg) => { let a = 0; for (const [t, l] of sg) if (t >= A15) a += l.filter(s => !s.why).length; return a; };
  const k1 = new Set(), k2 = new Set(); for (const [t, l] of SG.sigs) if (t >= A15) l.forEach(s => { if (!s.why) k1.add(s.X.code + s.i); }); for (const [t, l] of SGtr.sigs) if (t >= A15) l.forEach(s => { if (!s.why) k2.add(s.X.code + s.i); });
  S.rsBias = { orig: n(SG.sigs), tr: n(SGtr.sigs), removed: [...k1].filter(x => !k2.has(x)).length, added: [...k2].filter(x => !k1.has(x)).length, m: {} };
  for (const g of NAMES) { const R = sim(g, {}, ctxTR), m = metrics(R); S.rsBias.m[g] = m.ann; rows.push(['個股含息 vs 大盤含息', ...mrow(g, m, R)]); }
  csv('強度同口徑對照.csv', ['口徑', ...HEAD], [...NAMES.map(g => ['原口徑：個股含息 vs 大盤不含息', ...mrow(g, MET[g], MAIN[g])]), ...rows]); }

// ========== 12.3 賣出時間 × 成本 ==========
{ const rows = []; S.exec = {};
  const EX = [['隔天開盤（主要）', {}], ['訊號當日收盤', { exitMode: 'close' }], ['隔天開盤再折 0.5%', { sellHair: 0.005 }], ['隔天開盤再折 1%', { sellHair: 0.01 }]];
  for (const [en, e] of EX) for (const [cn, cm] of [['正常', 1], ['加倍', 2]]) for (const g of NAMES) { const R = !Object.keys(e).length && cm === 1 ? MAIN[g] : sim(g, { ...e, costMult: cm }), m = metrics(R); (S.exec[en + '|' + cn] = S.exec[en + '|' + cn] || {})[g] = [m.ann, m.mdd, m.ge5, m.ge10, m.worst]; rows.push([en, cn, ...mrow(g, m, R)]); }
  csv('賣出時間與成本.csv', ['賣出情境', '成本', ...HEAD], rows);
  const z = {}; for (const g of NAMES) { const m = metrics(sim(g, { costMult: 0 })); z[g] = m.ann; } S.zeroCost = z; }

// ========== 12.5 風險與資金效率 ==========
{ const rows = [], rs = []; S.risk = {}; S.reason = {};
  const RN = ['大盤日線空', '沒有比大盤強', 'EMA20未高於EMA60', '已持有', '額滿', '資金不足', '開盤超過限價', '開盤無法成交', '成交'];
  for (const g of ['A60', 'H250+']) for (const k of [0.0025, 0.005, 0.007, 0.01]) { const R = k === 0.005 ? MAIN[g] : sim(g, { risk: k }), m = metrics(R);
    const cnt = {}; R.signals.forEach(s => { cnt[s.r] = (cnt[s.r] || 0) + 1; });
    const ord = (cnt['成交'] || 0) + (cnt['開盤超過限價'] || 0) + (cnt['開盤無法成交'] || 0);
    const noSig = R.days.filter(x => x.raw === 0).length, filt = R.days.filter(x => x.raw > 0 && x.elig === 0).length, el = R.days.filter(x => x.elig > 0).length;
    S.risk[g + '|' + k] = { ann: m.ann, mdd: m.mdd, worst: m.worst, ge5: m.ge5, ge10: m.ge10, lt5: m.lt5, expo: m.expo, expoMed: m.expoMed, expoMax: m.expoMax, pos: m.pos, flat: m.flat, nd: m.nd, fill: cnt['成交'] / ord, longest: m.longest, cnt, noSig, filt, el, end: m.end };
    rows.push([pc(k), ...mrow(g, m, R), pc(cnt['成交'] / ord)]);
    rs.push([g, pc(k), ...RN.map(r => cnt[r] || 0), Object.values(cnt).reduce((a, x) => a + x, 0), noSig, filt, el]); }
  csv('風險敏感度.csv', ['每筆風險%', ...HEAD, '委託成交率%'], rows);
  csv('未買原因.csv', ['代號', '每筆風險%', ...RN, '池內原始訊號合計', '池內沒有訊號的天數', '有訊號但全被濾掉或已持有的天數', '有可買訊號的天數'], rs);
  // 現金的影響（用「前一天持股比例」近似）
  const cr = []; S.cash = {};
  for (const g of NAMES) { const dl = MAIN[g].days; let up = 0, dn = 0, nu = 0, nd = 0, eu = 0, ed = 0; const mm = MM[g].filter(inM);
    for (let i = 1; i < dl.length; i++) { const a = trAt.get(dl[i - 1].d), b = trAt.get(dl[i].d); if (!a || !b || ymd(dl[i].d) > '2026-11-30') continue; const r = b / a - 1, cs = 1 - dl[i - 1].mv / dl[i - 1].eq; if (r >= 0) { up += cs * r; nu++; eu += 1 - cs; } else { dn += cs * r; nd++; ed += 1 - cs; } }
    const u = mm.filter(x => BTR.get(x.m) >= 0), w = mm.filter(x => BTR.get(x.m) < 0);
    S.cash[g] = { up, dn, eu: eu / nu, ed: ed / nd, um: avg(u.map(x => x.r)), wm: avg(w.map(x => x.r)), ub: avg(u.map(x => BTR.get(x.m))), wb: avg(w.map(x => BTR.get(x.m))), nu: u.length, nw: w.length };
    const q = S.cash[g]; cr.push([g, q.nu, pc(q.ub), pc(q.um), q.nw, pc(q.wb), pc(q.wm), pc(q.eu), pc(q.ed), pc(up), pc(dn)]); }
  csv('現金影響.csv', ['代號', '大盤漲月數', '漲月大盤平均%', '漲月帳戶平均%', '大盤跌月數', '跌月大盤平均%', '跌月帳戶平均%', '大盤漲日前一天持股比例%', '大盤跌日前一天持股比例%', '現金部分若放大盤：漲日合計%(簡單加總)', '現金部分若放大盤：跌日合計%(簡單加總)'], cr); }

// ========== 前五大獲利 ==========
{ const rows = []; S.top5 = {};
  for (const g of NAMES) { const R = MAIN[g], all = [...R.trades, ...R.open].sort((a, b) => b.pnl - a.pnl), t5 = all.slice(0, 5), sum = t5.reduce((s, t) => s + t.pnl, 0), net = R.eq - 6e5;
    const R2 = sim(g, { ban: new Set(t5.map(t => t.code + '|' + t.i)) }), m = metrics(R2);
    S.top5[g] = { share: sum / net, ann: m.ann, mdd: m.mdd, list: t5.map(t => [t.code, t.name, t.ret, t.pnl]), stat: Math.pow((R.eq - sum) / 6e5, 1 / (R.days.length / 245)) - 1 };
    rows.push([g, t5.map(t => `${t.code}${t.name} ${(t.ret * 100).toFixed(0)}%`).join('；'), Math.round(sum), Math.round(net), pc(sum / net), pc(MET[g].ann), pc(S.top5[g].stat), pc(m.ann), pc(m.mdd)]); }
  csv('剔除前五大獲利.csv', ['代號', '前五筆', '前五筆淨損益(元)', '全部淨損益(元)', '占比%', '原年化%', '直接扣掉損益後年化%', '當作沒買並重跑後年化%', '重跑後最大回落%'], rows); }

// ========== 12.6 穩健性 ==========
{ const seg = [], loyo = [], bt = []; S.seg = {}; S.loyo = {}; S.boot = {}; S.year = {};
  const E = {}; for (const g of NAMES) E[g] = sim(g, { from: A05, to: tw(2015, 1, 1) });
  const E2 = {}; for (const g of NAMES) E2[g] = sim(g, { from: A05, to: tw(2015, 1, 1), costMult: 2 });
  const M2 = {}; for (const g of NAMES) M2[g] = sim(g, { costMult: 2 });
  for (const [n, a, b] of [['2005～2014（另起帳戶）', '2005-01', '2014-12'], ['2015～2019', '2015-01', '2019-12'], ['2020～2022', '2020-01', '2022-12'], ['2023～2026-11', '2023-01', '2026-11']])
    for (const g of NAMES) { const early = a < '2015', m = metrics(early ? E[g] : MAIN[g], a, b), c2 = metrics(early ? E2[g] : M2[g], a, b); (S.seg[n] = S.seg[n] || {})[g] = [m.ann, m.mdd, m.ge5, m.ge10, m.n, m.worst, c2.ann, m.tr]; seg.push([n, g, pc(m.ann), pc(m.mdd), pc(m.worst), m.ge5, m.ge10, m.lt5, m.n, pc(m.expo), pc(m.tr), pc(c2.ann), pc(c2.mdd)]); }
  csv('分年代.csv', ['期間', '代號', '年化%', '每日最大回落%', '最差月%', '≥5%月數', '≥10%月數', '低於-5%月數', '月數', '平均持股比例%', '含息大盤年化%', '成本加倍年化%', '成本加倍最大回落%'], seg);
  const ys = [...new Set(MM.A60.filter(inM).map(x => x.m.slice(0, 4)))];
  const yr = (g, y) => MM[g].filter(x => inM(x) && x.m.startsWith(y)).reduce((s, x) => s * (1 + x.r), 1) - 1;
  csv('逐年報酬.csv', ['年', ...NAMES.map(g => g + '%'), '含息大盤%'], ys.map(y => { S.year[y] = NAMES.map(g => yr(g, y)); const b = MM.A60.filter(x => inM(x) && x.m.startsWith(y)).reduce((s, x) => s * (1 + BTR.get(x.m)), 1) - 1; S.year[y].push(b); return [y, ...S.year[y].map(pc)]; }));
  for (const y of ys) for (const g of NAMES) { const s = monthsStat(MM[g].filter(x => inM(x) && !x.m.startsWith(y))); (S.loyo[g] = S.loyo[g] || {})[y] = s.ann; loyo.push([y, g, pc(s.ann), s.ge5, s.ge10, s.n, pc(s.ge5 / s.n), pc(s.ge10 / s.n)]); }
  csv('逐年排除.csv', ['排除年份', '代號', '年化%', '≥5%月數', '≥10%月數', '月數', '≥5%比例%', '≥10%比例%'], loyo);
  const BL = 6, NB = 10000, SEED = 20261222;
  for (const g of NAMES) { let s = SEED; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const r = MM[g].filter(inM).map(x => x.r), n = r.length, an = [], dds = [], c5 = [], c10 = [];
    for (let k = 0; k < NB; k++) { let e = 1, pk = 1, w = 0, m = 0, a = 0, b = 0; while (m < n) { const j = Math.floor(rnd() * (n - BL + 1)); for (let q = 0; q < BL && m < n; q++, m++) { const x = r[j + q]; e *= 1 + x; pk = Math.max(pk, e); w = Math.min(w, e / pk - 1); if (x >= 0.05) a++; if (x >= 0.1) b++; } } an.push(Math.pow(e, 12 / n) - 1); dds.push(w); c5.push(a); c10.push(b); }
    const Q = (v, p) => [...v].sort((x, y) => x - y)[Math.floor(p * (NB - 1))]; let e = 1, pk = 1, hist = 0; r.forEach(x => { e *= 1 + x; pk = Math.max(pk, e); hist = Math.min(hist, e / pk - 1); });
    S.boot[g] = { a5: Q(an, .05), a50: Q(an, .5), a95: Q(an, .95), neg: an.filter(x => x < 0).length / NB, d50: Q(dds, .5), d5: Q(dds, .05), d1: Q(dds, .01), hist, c5: [Q(c5, .05), Q(c5, .5), Q(c5, .95)], c10: [Q(c10, .05), Q(c10, .5), Q(c10, .95)] };
    const b = S.boot[g]; bt.push([g, BL, NB, SEED, pc(b.a5), pc(b.a50), pc(b.a95), pc(b.neg), pc(b.d50), pc(b.d5), pc(b.d1), pc(hist), pc(MET[g].mdd), ...b.c5, ...b.c10]); }
  csv('區塊重抽樣.csv', ['代號', '區塊長度(月)', '次數', '亂數種子', '年化 5% 分位%', '年化中位數%', '年化 95% 分位%', '年化為負的比例%', '月底回落中位數%', '月底回落最差 5%%', '月底回落最差 1%%', '歷史月底回落%', '歷史每日回落%', '≥5%月數 5%分位', '中位', '95%分位', '≥10%月數 5%分位', '中位', '95%分位'], bt); }

// ========== 補充：差距是真的還是運氣？ ==========
{ const mk = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const NR = 200, rows = [], Q = (v, p) => [...v].sort((x, y) => x - y)[Math.floor(p * (v.length - 1))]; S.noise = {}; const RA = {};
  for (const g of NAMES) { const an = [], a5 = [], a10 = [], md = []; for (let k = 0; k < NR; k++) { const m = metrics(sim(g, { rnd: mk(1000 + k), light: true })); an.push(m.ann); a5.push(m.ge5); a10.push(m.ge10); md.push(m.mdd); } RA[g] = an;
    S.noise[g] = { a5: Q(an, .05), a50: Q(an, .5), a95: Q(an, .95), beat: an.filter(x => x >= MET[g].ann).length / NR, g5: [Q(a5, .05), Q(a5, .5), Q(a5, .95)], g10: [Q(a10, .05), Q(a10, .5), Q(a10, .95)], md: Q(md, .5) };
    const n = S.noise[g]; rows.push([g, NR, pc(MET[g].ann), pc(n.a5), pc(n.a50), pc(n.a95), pc(n.beat), ...n.g5, ...n.g10, pc(n.md)]); }
  csv('選股順序雜訊檢查.csv', ['代號', '次數', '照強度排序年化%', '隨機排序年化 5%分位%', '中位數%', '95%分位%', '隨機≥照強度的比例%', '≥5%月數 5%分位', '中位', '95%分位', '≥10%月數 5%分位', '中位', '95%分位', '最大回落中位數%'], rows);
  const dr = []; S.diff = {};
  for (const [a, b] of [['A250', 'A60'], ['H60', 'A60'], ['H250', 'A60'], ['H250', 'A250'], ['H250', 'H60'], ['H250+', 'H250'], ['H250+', 'A60']]) { const x = MM[a].filter(inM).map((q, i) => q.r - MM[b].filter(inM)[i].r), n = x.length, rnd = mk(20261222), v = [];
    for (let k = 0; k < 10000; k++) { let s = 0, m = 0; while (m < n) { const j = Math.floor(rnd() * (n - 5)); for (let q = 0; q < 6 && m < n; q++, m++) s += x[j + q]; } v.push(s / n); }
    S.diff[a + '-' + b] = [avg(x), Q(v, .025), Q(v, .975), RA[a].filter((q, i) => q > RA[b][i]).length / NR]; dr.push([a + ' 減 ' + b, pc(avg(x)), pc(Q(v, .025)), pc(Q(v, .975)), Q(v, .025) > 0 || Q(v, .975) < 0 ? '是' : '否', pc(S.diff[a + '-' + b][3])]); }
  csv('兩組差距檢定.csv', ['比較', '每月平均差%', '95% 區間下限%', '95% 區間上限%', '區間不含 0', '隨機排序時前者較好的比例%'], dr);
  // 同樣持股比例、只買大盤（含息、每日調回固定比例、不計成本）
  const mx = []; S.mix = {};
  for (const g of [...NAMES, '100%']) { const w = g === '100%' ? 1 : MET[g].expo; let e = 1; const c = [[A15 - DAY, 1]]; const dl = MAIN.A60.days.filter(x => ymd(x.d) <= '2026-11-30'); let p = trAt.get(D.cal[D.cal.indexOf(dl[0].d) - 1]); for (const x of dl) { const v = trAt.get(x.d); e *= 1 + w * (v / p - 1); p = v; c.push([x.d, e]); }
    const q = dd(c), me = new Map(); c.slice(1).forEach(([d, v]) => me.set(ymd(d).slice(0, 7), v)); let pp = 1; const ms = [...me].map(([m, v]) => { const o = { m, r: v / pp - 1 }; pp = v; return o; }), st = monthsStat(ms); S.mix[g] = [w, st.ann, q.mdd, st.ge5, st.ge10, st.worst]; mx.push([g, pc(w), pc(st.ann), pc(q.mdd), st.ge5, st.ge10, pc(st.worst), g === '100%' ? '' : pc(MET[g].ann)]); }
  csv('同持股比例只買大盤.csv', ['對照組', '固定持股比例%', '年化%', '每日最大回落%', '≥5%月數', '≥10%月數', '最差月%', '策略年化%'], mx);
  // 持有期間遇到被剔除的 K 棒（單日 ±11% 以上）
  const byC = new Map(D.XS.map(X => [X.code, X])); S.dropHit = Object.fromEntries(NAMES.map(g => [g, MAIN[g].trades.filter(t => byC.get(t.code).dropped.some(d => d >= t.t && d <= t.tx)).length])); }

// ========== 驗收與資料版本 ==========
const T = require('./test.js');
csv('帳戶測試.csv', ['案例', '預期', '實際', '結果'], T.map(t => [t.name, t.expect, t.actual, t.pass ? '通過' : '失敗']));
const lastCov = D.XS.filter(X => ymd(X.bars[X.bars.length - 1].t) === CUTOFF).length;
// 大盤交易日與證交所報酬指數日期核對
const trD = new Set(Object.keys(snap.tr).filter(d => d >= '2015-01-01' && d <= CUTOFF)), yD = new Set(D.cal.map(ymd).filter(d => d >= '2015-01-01'));
S.data = { cutoff: CUTOFF, snapMade: snap.made, sha256: snap.sha256, uni: snap.uni.length, tse: snap.uni.filter(u => u.mkt === 'tse').length, otc: snap.uni.filter(u => u.mkt === 'otc').length, used: D.XS.length, fails: snap.fails, lastCov, droppedBars: D.stat.dropped, log: snap.log, dayRows: [snap.dayAll.tse.length, snap.dayAll.otc.length], stockRows: [snap.dayAll.tse.filter(x => /^[1-9]\d{3}$/.test(x.Code)).length, snap.dayAll.otc.filter(x => /^[1-9]\d{3}$/.test(x.SecuritiesCompanyCode)).length], srcDate: [snap.dayAll.tse[0] && snap.dayAll.tse[0].Date, snap.dayAll.otc[0] && snap.dayAll.otc[0].Date], patch: require('./data.js').patch(),
  calMissing: [...trD].filter(d => !yD.has(d)), calExtra: [...yD].filter(d => !trD.has(d)), firstYear: Object.fromEntries(['2005', '2010', '2015', '2020', '2026'].map(y => [y, D.XS.filter(X => ymd(X.bars[0].t).slice(0, 4) < y).length])), gitSha: process.env.GITHUB_SHA || '', node: process.version, outPool: SG.outPool };
S.met = Object.fromEntries(NAMES.map(g => [g, MET[g]])); S.checks = Object.fromEntries(NAMES.map(g => [g, MAIN[g].checks])); S.tests = [T.filter(t => t.pass).length, T.length];
S.smallFee = Object.fromEntries(NAMES.map(g => [g, MAIN[g].trades.filter(t => t.cost * 0.001425 < 20).length]));
S.outYahooDec = NAMES.map(g => MM[g][MM[g].length - 1]);
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(S, null, 1));
console.log(JSON.stringify(S.met, null, 0)); console.log(JSON.stringify(S.data));
