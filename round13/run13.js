/* 第二階段：第十三輪，候選多於名額時的排序比較。規則見 規則凍結.md */
'use strict';
const L = require('./lib.js'); const { fs, path, ymd, avg, med, Q, PER, FEE, TAX, SLIP } = L;
const OUT = path.join(__dirname, 'output'), csv = L.writer(OUT); fs.rmSync(OUT, { recursive: true, force: true });
const NS = +process.env.NSEED || 1000, W = L.setup(), { D, ctx, lite, tr, mon } = W, S = {}, GS = ['A60', 'H250+'], PS = Object.keys(PER), CM = [1, 2], cn = c => c === 1 ? '正常' : '加倍';
const base = { capital: 600000, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5 }, RK = { A: null, C: L.v20 }, NM = { A: 'A 60日漲幅', B: 'B 隨機', C: 'C 20日成交值' };
const sim = (g, p, c, rank, o = {}, x = lite) => L.simulate(x, { ...base, ...L.G[g], from: PER[p].from, to: PER[p].to, costMult: c, rank, ...o });
// 產業（今天的分類，不是當時的）
const IN = { '01': '水泥', '02': '食品', '03': '塑膠', '04': '紡織', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷', '09': '造紙', '10': '鋼鐵', '11': '橡膠', '12': '汽車', '14': '建材營造', '15': '航運', '16': '觀光餐旅', '17': '金融保險', '18': '貿易百貨', '20': '其他', '21': '化學', '22': '生技醫療', '23': '油電燃氣', '24': '半導體', '25': '電腦及週邊', '26': '光電', '27': '通信網路', '28': '電子零組件', '29': '電子通路', '30': '資訊服務', '31': '其他電子', '32': '文化創意', '33': '農業科技', '35': '綠能環保', '36': '數位雲端', '37': '運動休閒', '38': '居家生活' };
const ind = new Map(); for (const r of [...(W.snap.ind.tse || []), ...(W.snap.ind.otc || [])]) { const c = r['公司代號'] || r.SecuritiesCompanyCode, k = String(r['產業別'] || r.SecuritiesIndustryCode || '').padStart(2, '0'); if (c) ind.set(String(c).trim(), IN[k] || k); }
S.indMissing = D.XS.filter(X => !ind.get(X.code)).length; const indOf = c => ind.get(c) || '不明';

// ---- 完整帳戶：A、C ----
const R = {}, M = {}, key = (...a) => a.join('|');
for (const p of PS) for (const g of GS) for (const c of CM) for (const k of ['A', 'C']) { const r = R[key(p, g, c, k)] = sim(g, p, c, RK[k], {}, ctx); M[key(p, g, c, k)] = L.metrics(r, PER[p], mon); }
{ const s = JSON.parse(fs.readFileSync(path.join(__dirname, '../round12/output/summary.json'))); for (const g of GS) if (Math.abs(s.met[g].ann - M[key('2015-2026', g, 1, 'A')].ann) > 1e-12) throw new Error('A 排序和第十二輪不同 ' + g); S.sameAsR12 = true; }
// ---- 隨機 ----
const RND = {}, rr = [], RM = {}; const KS = ['ann', 'avg', 'mdd', 'worst', 'longCal', 'expo', 'pf', 'costPct', 'ge5', 'ge10', 'lt5', 'missRun', 'trades'];
for (const p of PS) for (const g of GS) for (const c of CM) { const q = key(p, g, c), a = []; let sumM = null; const t0 = Date.now();
  for (let s = 1; s <= NS; s++) { const x = sim(g, p, c, L.rndRank(s), { light: true }), m = L.metrics(x, PER[p], mon), o = Object.fromEntries(KS.map(k => [k, m[k]])); a.push(o); rr.push([p, g, cn(c), s, ...KS.map(k => m[k]), m.openDays, m.end]); if (!sumM) sumM = m.ms.map(() => 0); m.ms.forEach((y, i) => { sumM[i] += y.r; }); }
  RND[q] = a; RM[q] = sumM.map(x => x / NS); console.log(q, 'ann med', med(a.map(x => x.ann)).toFixed(4), 'A', M[key(q, 'A')].ann.toFixed(4), 'C', M[key(q, 'C')].ann.toFixed(4), Date.now() - t0, 'ms'); }
csv('隨機排序_每次結果.csv', ['期間', '策略', '成本', '種子', '年化', '月平均', '每日最大回落', '最差月', '最長回本(日曆日)', '平均持股比例', '獲利因子', '年平均成本占淨值', '≥5%月數', '≥10%月數', '<−5%月數', '最長連續未達5%(月)', '平倉筆數', '期末未回本(交易日)', '期末淨值'], rr);

// ---- 大盤三層 ----
const open = new Map(D.M.map(b => [b.t, b.o])), close = new Map(D.M.map(b => [b.t, b.c])), WFIX = {}; for (const g of GS) WFIX[g] = M[key('2005-2014', g, 1, 'A')].expo; S.wfix = WFIX;
const BEN = {}, dec = [];
const ser = (days, p) => L.series(days, 1, mon, PER[p].m0, PER[p].m1);
for (const p of PS) { const dl = R[key(p, 'A60', 1, 'A')].days.map(x => x.d), prev0 = D.cal[D.cal.indexOf(dl[0]) - 1]; let e = 1, pv = prev0; BEN[key(p, 'full')] = ser(dl.map(d => { e *= tr.get(d) / tr.get(pv); pv = d; return [d, e]; }), p);
  for (const g of GS) for (const c of CM) { // 固定比例：每月第一個交易日收盤調回
    const w = WFIX[g], bc = (FEE + SLIP) * c, sc = (FEE + SLIP + TAX) * c; let st = 0, ca = 1, last = '', pv = prev0, cost = 0; const o = [];
    for (const d of dl) { const m = mon.get(d); if (m !== last) { const eq = st + ca, tg = w * eq, x = tg - st, k = x > 0 ? x * bc : -x * sc; st = tg; ca = eq - tg - k; cost += k / eq; last = m; } st *= tr.get(d) / tr.get(pv); pv = d; o.push([d, st + ca]); }
    BEN[key(p, g, c, 'fix')] = Object.assign(ser(o, p), { w, costPct: cost / (dl.length / 245) }); }
  for (const g of GS) for (const c of CM) for (const k of ['A', 'C']) { // 依已知持股比例
    const r = R[key(p, g, c, k)]; let e = 1, pv = prev0, wc = 0, pe = 6e5; const o = [], T = { stat: 0, dyn: 0, gross: 0, net: 0, cost: 0, n: 0 }, wb = M[key(p, g, c, k)].expo;
    for (const x of r.days) { const t1 = tr.get(x.d) / tr.get(pv) - 1, idr = close.get(x.d) / open.get(x.d) - 1, on = (1 + t1) / (1 + idr) - 1, y = (1 + wc * on) * (1 + x.wOpen * idr) - 1, nr = x.eq / pe - 1; e *= 1 + y; o.push([x.d, e]); if (mon.get(x.d) <= PER[p].m1) { T.stat += wb * t1; T.dyn += y; T.net += nr; T.cost += x.cost / pe; T.n++; } wc = x.mv / x.eq; pe = x.eq; pv = x.d; }
    BEN[key(p, g, c, k, 'dyn')] = ser(o, p); const f = 245 / T.n; dec.push([p, g, cn(c), NM[k], wb, T.stat * f, (T.dyn - T.stat) * f, (T.net + T.cost - T.dyn) * f, -T.cost * f, T.net * f]); (S.dec = S.dec || {})[key(p, g, c, k)] = dec[dec.length - 1].slice(4); } }
csv('大盤對照拆解.csv', ['期間', '策略', '成本', '排序', '平均持股比例', '①平均比例買大盤(年)', '②進出時機(年)', '③選股與進出價(年)', '④交易成本(年)', '合計＝策略日報酬加總(年)'], dec);

// ---- 主表 ----
const H = ['年化', '月平均', '每日最大回落', '最差月', '最長回本(日曆日)', '期末未回本(交易日)', '平均持股比例', '獲利因子', '年平均成本占淨值', '≥5%月數', '≥10%月數', '<−5%月數', '月數', '≥5%比例', '≥10%比例', '<−5%比例', '最長連續未達5%(月)', '平倉筆數', '年化在隨機中的百分位', '期末淨值'], rows = [], pass = []; S.main = {}; S.pass = {};
const line = (m, pct) => [m.ann, m.avg, m.mdd, m.worst, m.longCal, m.openDays, m.expo, m.pf, m.costPct, m.ge5, m.ge10, m.lt5, m.n, m.ge5 / m.n, m.ge10 / m.n, m.lt5 / m.n, m.missRun, m.trades, pct, m.end];
for (const p of PS) for (const g of GS) for (const c of CM) { const q = key(p, g, c), a = RND[q], an = a.map(x => x.ann), pct = v => (an.filter(x => x < v).length + an.filter(x => x === v).length / 2) / NS, n = M[key(q, 'A')].n;
  const rm = Object.fromEntries(KS.map(k => [k, [.05, .5, .95].map(z => Q(a.map(x => x[k]), z))]));
  for (const k of ['A', 'C']) { const m = M[key(q, k)]; rows.push([p, g, cn(c), NM[k], ...line(m, pct(m.ann))]); S.main[key(q, k)] = { ...Object.fromEntries([...KS, 'openDays', 'n', 'end', 'med', 'lossRun', 'win', 'cost', 'reasons'].map(z => [z, m[z]])), pct: pct(m.ann) };
    const f = BEN[key(q, 'fix')].ann, dy = BEN[key(q, k, 'dyn')].ann, md = rm.ann[1], ok = [m.ann > md, m.ann > f, m.ann > dy]; pass.push([p, g, cn(c), NM[k], m.ann, md, f, dy, ...ok.map(x => x ? '是' : '否'), ok.every(Boolean) ? '通過' : '未通過', pct(m.ann)]); S.pass[key(q, k)] = [...ok, pct(m.ann)]; }
  [['5%', 0], ['中位', 1], ['95%', 2]].forEach(([nn, i]) => rows.push([p, g, cn(c), `B 隨機（各欄 ${nn}分位）`, rm.ann[i], rm.avg[i], rm.mdd[i], rm.worst[i], rm.longCal[i], '', rm.expo[i], rm.pf[i], rm.costPct[i], rm.ge5[i], rm.ge10[i], rm.lt5[i], n, rm.ge5[i] / n, rm.ge10[i] / n, rm.lt5[i] / n, rm.missRun[i], rm.trades[i], '', '']));
  S.main[key(q, 'B')] = rm;
  const bl = (nm, m, w) => { rows.push([p, g, cn(c), nm, m.ann, m.avg, m.mdd, m.worst, m.longCal, m.openDays, w, '', m.costPct, m.ge5, m.ge10, m.lt5, m.n, m.ge5 / m.n, m.ge10 / m.n, m.lt5 / m.n, m.missRun]); S.main[key(q, nm)] = { ann: m.ann, avg: m.avg, mdd: m.mdd, worst: m.worst, longCal: m.longCal, ge5: m.ge5, ge10: m.ge10, lt5: m.lt5, missRun: m.missRun, w }; };
  bl('大盤 全額', BEN[key(p, 'full')], 1); bl('大盤 固定比例', BEN[key(q, 'fix')], WFIX[g]); bl('大盤 依A的已知持股比例', BEN[key(q, 'A', 'dyn')], M[key(q, 'A')].expo); bl('大盤 依C的已知持股比例', BEN[key(q, 'C', 'dyn')], M[key(q, 'C')].expo); }
csv('排序主表.csv', ['期間', '策略', '成本', '排序或對照', ...H], rows); csv('初篩結果.csv', ['期間', '策略', '成本', '排序', '年化', '隨機中位數', '固定比例大盤', '已知持股比例大盤', '贏隨機中位數', '贏固定比例', '贏已知持股比例', '這一格', '在隨機中的百分位'], pass);

// ---- 配對差異 ----
{ const o = []; S.diff = {}; for (const p of PS) for (const g of GS) for (const c of CM) { const q = key(p, g, c), a = M[key(q, 'A')].ms.map(x => x.r), cc = M[key(q, 'C')].ms.map(x => x.r), b = RM[q], X = [['A 減 隨機平均', a, b], ['C 減 隨機平均', cc, b], ['C 減 A', cc, a], ['A 減 固定比例大盤', a, BEN[key(q, 'fix')].ms.map(x => x.r)], ['C 減 固定比例大盤', cc, BEN[key(q, 'fix')].ms.map(x => x.r)], ['A 減 已知持股比例大盤', a, BEN[key(q, 'A', 'dyn')].ms.map(x => x.r)], ['C 減 已知持股比例大盤', cc, BEN[key(q, 'C', 'dyn')].ms.map(x => x.r)], ['隨機平均 減 固定比例大盤', b, BEN[key(q, 'fix')].ms.map(x => x.r)]];
  for (const [n, x, y] of X) { const v = L.boot(x.map((z, i) => z - y[i])); S.diff[key(q, n)] = v; o.push([p, g, cn(c), n, ...v, v[1] > 0 || v[2] < 0 ? '是' : '否']); } } csv('配對差異.csv', ['期間', '策略', '成本', '比較', '每月平均差', '95%下限', '95%上限', '區間不含0'], o); }

// ---- 單日比較 ----
// 單一候選「假如買了」：隔天開盤買、同一套出場與賣出規則；期間結束仍未賣則用最後收盤估值
function outcome(X, i, g, end, c) { const cf = { trail: null, emaExit: false, maxDays: 60, ...L.G[g] }, B = X.bars, j0 = D.mI.get(B[i].t), d0 = D.cal[j0 + 1]; if (d0 == null || d0 >= end) return null; const e = X.idx.get(d0); if (e == null || !(B[e].val > 0)) return { r: 0, st: '開盤無法成交' }; const Pp = B[e].o; if (Pp > B[i].c * 1.03 * (1 + 1e-9)) return { r: 0, st: '開盤超過限價' };
  const A = X.atr[i], f = FEE * c, s = SLIP * c, t = TAX * c, buy = Pp * (1 + s) * (1 + f), sell = x => x * (1 - s) * (1 - f - t); let hi = Pp, pend = false, lk = e;
  for (let j = j0 + 1; j < D.cal.length && D.cal[j] < end; j++) { const d = D.cal[j], k = X.idx.get(d); if (k == null) continue; if (pend) { if (B[k].val > 0 && !L.lockedDown(B, k)) return { r: sell(B[k].o) / buy - 1, st: '已平倉', tx: d, days: k - e + 1 }; lk = k; continue; } lk = k; hi = Math.max(hi, B[k].c); const st = Math.max(Pp - 2.5 * A, cf.trail != null ? hi - cf.trail * A : -Infinity); if (B[k].c < st || (cf.emaExit && k > e && X.E20[k] < X.E60[k]) || k - e + 1 >= cf.maxDays) pend = true; }
  return { r: B[lk].c / buy - 1, st: '期末估值' }; }
const wgt = (X, i) => { const B = X.bars[i], u = 1.03 * (1 + SLIP) * (1 + FEE); return Math.min(0.005 * B.c / (2.5 * X.atr[i]), 0.15 / u); };   // 投入金額占淨值（用收盤價近似）
{ // 驗證：單獨重算的報酬要和帳戶引擎逐筆一致
  let mx = 0, n = 0; const by = new Map(D.XS.map(X => [X.code, X])); for (const p of PS) for (const g of GS) for (const c of CM) for (const t of R[key(p, g, c, 'A')].trades) { const o = outcome(by.get(t.code), t.i, g, PER[p].to, c); mx = Math.max(mx, Math.abs(o.r - t.ret)); n++; } S.outChk = [n, mx]; console.log('單筆重算核對', n, mx); if (mx > 1e-9) throw new Error('單筆重算不一致'); }
const cand = [], dayS = [], typ = []; S.day = {}; S.types = {};
for (const p of PS) for (const g of GS) for (const path0 of ['A', 'C']) { const Ds = []; const cnt = { '沒有候選': [0, 0, 0], '沒有空位': [0, 0, 0], '有空位且候選超額': [0, 0, 0], '無須競爭': [0, 0, 0] }; let same = 0, free = 0;
  const r = sim(g, p, 1, RK[path0], { onOrders: (d, s, o) => { const l = o.map(x => ({ X: x.X, i: x.i })); if (s > 0 && o.length > s) Ds.push([d, s, l]); else if (s > 0) { free++; const z = f => l.slice().sort((a, b) => f(b.X, b.i) - f(a.X, a.i) || (a.X.code < b.X.code ? -1 : 1)).slice(0, s).map(x => x.X.code).sort().join(); if (z(L.rs60) === z(L.v20) && z(L.rs60) === z(L.rndRank(1))) same++; } } }, ctx);
  for (const x of r.days) { const k = !x.cand ? '沒有候選' : x.slots0 <= 0 ? '沒有空位' : x.cand > x.slots0 ? '有空位且候選超額' : '無須競爭'; cnt[k][0]++; cnt[k][1] += Math.max(0, x.slots0); cnt[k][2] += x.cand; }
  S.types[key(p, g, path0)] = { cnt, same, free, bought: r.days.reduce((a, x) => a + x.bought, 0), boughtC: r.days.filter(x => x.slots0 > 0 && x.cand > x.slots0).reduce((a, x) => a + x.bought, 0) }; for (const k in cnt) typ.push([p, g, NM[path0], k, cnt[k][0], cnt[k][0] / r.days.length, cnt[k][1], cnt[k][2], k === '無須競爭' ? `${same}/${free} 天三種排序結果相同` : '']);
  for (const c of CM) { const per = [], seedSum = new Float64Array(NS); let nPick = 0;
    for (const [d, s, l] of Ds) { const u = l.map(x => { const o = outcome(x.X, x.i, g, PER[p].to, c); return { ...x, o, w: wgt(x.X, x.i), rs: L.rs60(x.X, x.i), v: x.X.v20[x.i] }; }); const srt = f => u.slice().sort((a, b) => f(b) - f(a) || (a.X.code < b.X.code ? -1 : 1)), a = srt(x => x.rs), cc = srt(x => x.v), top = z => z.slice(0, s), con = z => avg(z.map(x => x.o.r * x.w)), ret = z => avg(z.map(x => x.o.r));
      if (c === 1) u.forEach(x => { cand.push([p, g, NM[path0], ymd(x.X.bars[x.i].t), ymd(d), s, l.length, x.X.code, x.X.name, x.rs, a.indexOf(x) + 1, Math.round(x.v), cc.indexOf(x) + 1, x.w, x.o.r, x.o.r * x.w, x.o.st, x.o.tx ? ymd(x.o.tx) : '']); });
      const A = top(a), C = top(cc); per.push({ m: mon.get(d), d, s, n: l.length, A: con(A) * s, C: con(C) * s, B: con(u) * s, rA: ret(A) * s, rC: ret(C) * s, rB: ret(u) * s, ov: A.filter(x => C.includes(x)).length }); nPick += s;
      if (path0 === 'A') for (let k = 0; k < NS; k++) { const f = L.rndRank(k + 1); seedSum[k] += u.map(x => [f(x.X, x.i), x.o.r * x.w]).sort((x, y) => y[0] - x[0]).slice(0, s).reduce((q, x) => q + x[1], 0); } }
    const T = k => per.reduce((q, x) => q + x[k], 0), ms = [...new Set(D.cal.filter(d => d >= PER[p].from && d < PER[p].to).map(d => mon.get(d)))], mm = new Map(ms.map(m => [m, [0, 0, 0, 0]])); per.forEach(x => { const q = mm.get(x.m); q[0] += x.A; q[1] += x.C; q[2] += x.B; q[3] += x.s; });
    // 區塊重抽樣（比值：貢獻差合計／名額合計）
    const V = ms.map(m => mm.get(m)), bt = (f) => { const rnd = L.mk(20261222), v = [], n = V.length; for (let k = 0; k < 10000; k++) { let q = 0, z = 0, m = 0; while (m < n) { const j = Math.floor(rnd() * (n - 5)); for (let i = 0; i < 6 && m < n; i++, m++) { q += f(V[j + i]); z += V[j + i][3]; } } v.push(z ? q / z : 0); } return [Q(v, .025), Q(v, .975)]; };
    const o = { days: per.length, picks: nPick, A: T('A') / nPick, C: T('C') / nPick, B: T('B') / nPick, rA: T('rA') / nPick, rC: T('rC') / nPick, rB: T('rB') / nPick, ov: T('ov') / nPick, AB: bt(x => x[0] - x[2]), CB: bt(x => x[1] - x[2]), CA: bt(x => x[1] - x[0]) }; if (path0 === 'A') { o.pA = seedSum.filter(x => x < T('A')).length / NS; o.pC = seedSum.filter(x => x < T('C')).length / NS; }
    S.day[key(p, g, path0, c)] = o; dayS.push([p, g, NM[path0], cn(c), o.days, o.picks, o.rA, o.rC, o.rB, o.A, o.C, o.B, o.A - o.B, ...o.AB, o.C - o.B, ...o.CB, o.C - o.A, ...o.CA, o.pA, o.pC, o.ov]); } }
csv('單日比較_候選明細.csv', ['期間', '策略', '帳戶路徑', '訊號日', '買進日', '空位', '候選檔數', '股票', '名稱', '60日漲幅', 'A名次', '20日平均成交值', 'C名次', '投入占淨值', '假如買了的淨報酬', '對帳戶貢獻', '結果', '賣出日'], cand);
csv('單日比較_摘要.csv', ['期間', '策略', '帳戶路徑', '成本', '競爭日數', '名額合計', 'A每筆淨報酬', 'C每筆淨報酬', '隨機期望每筆淨報酬', 'A每筆對帳戶貢獻', 'C每筆對帳戶貢獻', '隨機期望每筆貢獻', 'A減隨機', '95%下限', '95%上限', 'C減隨機', '95%下限', '95%上限', 'C減A', '95%下限', '95%上限', 'A在1000次隨機的百分位', 'C在1000次隨機的百分位', 'A與C選到相同股票的比例'], dayS);
csv('交易日分類.csv', ['期間', '策略', '帳戶路徑', '類型', '天數', '占比', '空位合計', '候選合計', '一致性檢查'], typ);

// ---- 不看帳戶名額：全部候選日的排序相關 ----
{ const o = []; S.ic = {}; const rk = a => { const s = a.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]), r = []; for (let i = 0; i < s.length;) { let j = i; while (j < s.length && s[j][0] === s[i][0]) j++; for (let k = i; k < j; k++) r[s[k][1]] = (i + j - 1) / 2; i = j; } return r; }, cor = (a, b) => { const x = rk(a), y = rk(b), mx = avg(x), my = avg(y); let u = 0, v = 0, w = 0; x.forEach((q, i) => { u += (q - mx) * (y[i] - my); v += (q - mx) ** 2; w += (y[i] - my) ** 2; }); return v && w ? u / Math.sqrt(v * w) : null; };
  for (const p of PS) for (const g of GS) { const m = new Map(D.cal.filter(d => d >= PER[p].from && d < PER[p].to).map(d => [mon.get(d), []])), all = [];
    for (const [t, l0] of lite.sigs) { if (t < PER[p].from || t >= PER[p].to) continue; const l = l0.filter(s => g !== 'H250+' || s.X.E20[s.i] > s.X.E60[s.i]).map(s => ({ rs: s.rs, v: s.X.v20[s.i], o: outcome(s.X, s.i, g, PER[p].to, 1) })).filter(x => x.o && !x.o.st.startsWith('開盤')); if (l.length < 5) continue; const y = l.map(x => x.o.r), a = cor(l.map(x => x.rs), y), c = cor(l.map(x => x.v), y); if (a == null || c == null) continue; m.get(mon.get(t)).push([a, c]); all.push([a, c]); }
    const ms = [...m.values()], bt = i => { const rnd = L.mk(20261222), v = [], n = ms.length; for (let k = 0; k < 10000; k++) { let s = 0, z = 0, q = 0; while (q < n) { const j = Math.floor(rnd() * (n - 5)); for (let b = 0; b < 6 && q < n; b++, q++) for (const x of ms[j + b]) { s += x[i]; z++; } } v.push(s / z); } return [Q(v, .025), Q(v, .975)]; };
    [['A 60日漲幅', 0], ['C 20日成交值', 1]].forEach(([n, i]) => { const r = [avg(all.map(x => x[i])), ...bt(i)]; S.ic[key(p, g, n)] = [all.length, ...r]; o.push([p, g, n, all.length, ...r]); }); }
  csv('全部候選日_排序相關.csv', ['期間', '策略', '排序', '候選至少5檔的日數', '平均排序相關(−1～1)', '95%下限', '95%上限'], o); }

// ---- 集中度 ----
{ const o = [], yr = [], ly = []; S.conc = {}; for (const p of PS) for (const g of GS) for (const k of ['A', 'C']) { const q = key(p, g, 1, k), r = R[q], T = [...r.trades, ...r.open], net = r.eq - 6e5, grp = f => { const m = new Map(); T.forEach(t => m.set(f(t), (m.get(f(t)) || 0) + t.pnl)); return [...m].sort((a, b) => b[1] - a[1]); };
    const st = grp(t => t.code + ' ' + t.name), id = grp(t => indOf(t.code)), t5 = T.slice().sort((a, b) => b.pnl - a.pnl).slice(0, 5), cnt = new Map(); T.forEach(t => cnt.set(indOf(t.code), (cnt.get(indOf(t.code)) || 0) + 1));
    const b5 = L.metrics(sim(g, p, 1, RK[k], { ban: new Set(t5.map(t => t.code + '|' + t.i)) }), PER[p], mon).ann, top = id[0][0], bi = L.metrics(sim(g, p, 1, RK[k], {}, { cal: D.cal, sigs: new Map([...lite.sigs].map(([t, l]) => [t, l.filter(s => indOf(s.X.code) !== top)])) }), PER[p], mon).ann;
    const m = M[q], ys = [...new Set(m.ms.map(x => x.m.slice(0, 4)))], ex = ys.map(y => { const z = m.ms.filter(x => !x.m.startsWith(y)); return [y, Math.pow(z.reduce((a, x) => a * (1 + x.r), 1), 12 / z.length) - 1]; }), rmM = RM[key(p, g, 1)];
    ys.forEach(y => { const f = a => a.reduce((s, x) => s * (1 + x), 1) - 1, ix = m.ms.map((x, i) => x.m.startsWith(y) ? i : -1).filter(i => i >= 0); yr.push([p, g, NM[k], y, f(ix.map(i => m.ms[i].r)), f(ix.map(i => rmM[i])), f(ix.map(i => BEN[key(p, 'full')].ms[i].r))]); });
    ex.forEach(([y, a]) => ly.push([p, g, NM[k], y, a]));
    S.conc[key(p, g, k)] = { net, t5: t5.map(t => [t.code, t.name, ymd(t.t), t.ret, t.pnl]), share5: t5.reduce((a, t) => a + t.pnl, 0) / net, ban5: b5, st: st.slice(0, 3), id: id.slice(0, 3), idShare: id[0][1] / net, idCnt: cnt.get(top) / T.length, banInd: bi, loyo: [Math.min(...ex.map(x => x[1])), Math.max(...ex.map(x => x[1]))], beatYears: ys.filter(y => { const f = a => a.reduce((s, x) => s * (1 + x), 1), ix = m.ms.map((x, i) => x.m.startsWith(y) ? i : -1).filter(i => i >= 0); return f(ix.map(i => m.ms[i].r)) > f(ix.map(i => rmM[i])); }).length + '/' + ys.length, ann: m.ann };
    st.forEach(x => o.push([p, g, NM[k], '個股', x[0], x[1], x[1] / net])); id.forEach(x => o.push([p, g, NM[k], '產業（今日分類）', x[0], x[1], x[1] / net])); }
  csv('獲利來源.csv', ['期間', '策略', '排序', '分類方式', '名稱', '淨損益(元)', '占淨獲利'], o); csv('逐年比較.csv', ['期間', '策略', '排序', '年', '該年報酬', '隨機平均', '含息大盤'], yr); csv('逐年排除.csv', ['期間', '策略', '排序', '排除年', '其餘年化'], ly);
  csv('集中度摘要.csv', ['期間', '策略', '排序', '年化', '前五筆占淨獲利', '前五筆', '前五筆當作沒買重跑年化', '獲利最多產業', '占淨獲利', '占筆數', '拿掉該產業重跑年化', '逐年排除最低', '最高', '贏隨機平均的年數'], Object.entries(S.conc).map(([k, x]) => [...k.split('|'), x.ann, x.share5, x.t5.map(t => `${t[0]}${t[1]} ${(t[3] * 100).toFixed(0)}%`).join('；'), x.ban5, x.id[0][0], x.idShare, x.idCnt, x.banInd, ...x.loyo, x.beatYears])); }

// ---- 逐日、逐月、逐筆 ----
{ const col = [], hd = []; for (const p of PS) { const o = []; const ks = []; for (const g of GS) for (const c of CM) for (const k of ['A', 'C']) ks.push(key(p, g, c, k)); const ds = R[ks[0]].days;
    csv(`每日淨值_${p}.csv`, ['日期', ...ks.flatMap(k => { const [, g, c, r] = k.split('|'), n = `${g}_${cn(+c)}_${r}`; return [n + '_淨值', n + '_現金', n + '_檔數', n + '_開盤後持股比例', n + '_當天成本']; }), '加權指數開盤', '加權指數收盤', '含息大盤指數'], ds.map((x, i) => [ymd(x.d), ...ks.flatMap(k => { const y = R[k].days[i]; return [y.eq, y.cash, y.n, y.wOpen, y.cost]; }), open.get(x.d), close.get(x.d), tr.get(x.d)]));
    const bk = [['大盤全額', BEN[key(p, 'full')]]]; for (const g of GS) for (const c of CM) { bk.push([`${g}_${cn(c)}_隨機平均`, { ms: RM[key(p, g, c)].map(r => ({ r })) }], [`${g}_${cn(c)}_固定比例大盤`, BEN[key(p, g, c, 'fix')]], [`${g}_${cn(c)}_已知比例大盤A`, BEN[key(p, g, c, 'A', 'dyn')]], [`${g}_${cn(c)}_已知比例大盤C`, BEN[key(p, g, c, 'C', 'dyn')]]); }
    csv(`逐月報酬_${p}.csv`, ['月份', ...ks.map(k => { const [, g, c, r] = k.split('|'); return `${g}_${cn(+c)}_${r}`; }), ...bk.map(x => x[0])], M[ks[0]].ms.map((x, i) => [x.m, ...ks.map(k => M[k].ms[i].r), ...bk.map(b => b[1].ms[i].r)])); void o; void col; void hd; }
  const t = []; for (const k in R) { const [p, g, c, r] = k.split('|'); for (const x of [...R[k].trades, ...R[k].open]) t.push([p, g, cn(+c), r, x.id, x.code, x.name, indOf(x.code), ymd(x.ts), ymd(x.t), x.rawIn, x.P, x.shares, x.cost, x.tSig ? ymd(x.tSig) : '', x.tx ? ymd(x.tx) : '', x.rawOut, x.xAdj, x.net, x.why || '期末未平倉', x.ret, x.pnl, x.fees, x.tax, x.slip]); }
  csv('逐筆成交_A與C.csv', ['期間', '策略', '成本', '排序', '編號', '股票', '名稱', '產業(今日分類)', '訊號日', '買進日', '買進原始價', '買進還原價', '股數', '買進總支出', '出場訊號日', '賣出日', '賣出原始價', '賣出還原價', '賣出淨收入', '出場原因', '淨報酬', '淨損益', '手續費', '證交稅', '滑價'], t); }
S.ver = { snapshotSha256: W.snap.sha256, cutoff: L.CUTOFF, seeds: [1, NS], code: process.env.GITHUB_SHA || '', node: process.version };
fs.writeFileSync(path.join(OUT, '摘要.json'), JSON.stringify(S, null, 1)); console.log('完成');
