/*
 * 第七輪：兩本帳一起跑 —— 高報酬版（TT 多＋RSI2 拉回）＋ EMA20/60 黃金交叉（跌破才賣）
 * ------------------------------------------------------------
 * 假設：兩種方法進場時機、抱的時間不同，合在一起月報酬更平穩、回落更小
 * 合法：
 *   A 共用一個帳戶、共用 8 個位子（同一天先買 60 日最強的）
 *   B 資金分開：高報酬版 / EMA 各拿 50/50、70/30、30/70，各自照規則做（不再平衡）
 *   C 共用帳戶但保留位子：高報酬版最多 5 檔、EMA 最多 3 檔（或 4+4）
 * 濾網：大盤 TT 多＋強勢股（兩本都加）；EMA 帳另測不加大盤濾網
 * 選股：73 檔 / 當時成交值前 200 / 前 400；每筆冒 1%、單檔 15%
 * 2005～2014 挑、2015～2026 驗證；滑價加倍；逐年
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R4 = require('./run4.js');
const R5 = require('./run5.js');
const R6 = require('./run6.js');
const { portfolio, tradeRet } = R4;

const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

// 從每日資產曲線算指標
function curveStats(curve) {
  let pk = curve.length ? curve[0][1] : 1, dd = 0;
  for (const [, e] of curve) { pk = Math.max(pk, e); dd = Math.min(dd, e / pk - 1); }
  const me = new Map(); for (const [d, e] of curve) me.set(ymd(d).slice(0, 7), e);
  const mr = []; let prev = 1; for (const [m, e] of me) { mr.push({ m, r: e / prev - 1 }); prev = e; }
  const s = mr.map(x => x.r).sort((a, b) => a - b), yrs = curve.length / 245, eq = curve.length ? curve[curve.length - 1][1] : 1;
  return { eq, dd: dd * 100, cagr: (Math.pow(eq, 1 / Math.max(yrs, 0.1)) - 1) * 100, mAvg: mr.reduce((a, x) => a + x.r, 0) / Math.max(1, mr.length) * 100,
    mPos: mr.filter(x => x.r > 0).length / Math.max(1, mr.length) * 100, mWorst: (s[0] || 0) * 100, mr,
    sd: Math.sqrt(mr.reduce((a, x) => a + x.r * x.r, 0) / Math.max(1, mr.length) - (mr.reduce((a, x) => a + x.r, 0) / Math.max(1, mr.length)) ** 2) * 100 };
}
const blend = (ca, cb, w) => ca.map(([d, e], i) => [d, w * e + (1 - w) * cb[i][1]]);
// 保留位子：兩個帳戶各自只用自己的位子，但共用現金 → 用一個帳戶、兩組候選各自上限
function portfolioSlots(cA, cB, cal, o) {
  const tag = (c, b) => c.map(T => Object.assign(Object.create(T), { book: b }));
  const all = tag(cA, 'A').concat(tag(cB, 'B'));
  // 用 portfolio 的邏輯，但多一個「每本上限」：先把候選依日期排好，在買進時檢查
  const byDay = new Map();
  for (const T of all) { if (T.t < o.from || T.t >= o.to) continue; if (!byDay.has(T.t)) byDay.set(T.t, []); byDay.get(T.t).push(T); }
  for (const v of byDay.values()) v.sort((a, b) => b.rs60 - a.rs60);
  let cash = 1, eq = 1;
  const pos = [], curve = [], taken = [];
  for (const d of cal) {
    if (d < o.from || d >= o.to) continue;
    for (const T of byDay.get(d) || []) {
      const nb = pos.filter(p => p.T.book === T.book).length;
      if (nb >= (T.book === 'A' ? o.slotsA : o.slotsB) || pos.some(p => p.T.code === T.code)) continue;
      const want = Math.min(o.cap * eq, o.risk * eq / T.risk), use = Math.min(want, cash);
      if (use < 0.25 * want || use <= 0) continue;
      const sh = use / (T.P * (1 + o.slip) * (1 + R4FEE));
      cash -= use; pos.push({ T, sh, cost: use }); taken.push(T);
    }
    for (let j = pos.length - 1; j >= 0; j--) { const p = pos[j]; if (p.T.tx <= d) { cash += p.sh * p.T.xp * (1 - o.slip) * (1 - R4FEE - 0.003); pos.splice(j, 1); } }
    let mv = 0;
    for (const p of pos) { const k = p.T.X.idx.get(d); const c = k != null ? p.T.X.bars[k].c : (p.last || p.T.P); p.last = c; mv += p.sh * c; }
    eq = cash + mv; curve.push([d, eq]);
  }
  const st = curveStats(curve);
  st.n = taken.length; st.win = taken.length ? taken.filter(T => tradeRet(T, o.slip) > 0).length / taken.length * 100 : 0; st.perM = taken.length / Math.max(1, st.mr.length);
  st.nA = taken.filter(T => T.book === 'A').length; st.nB = taken.filter(T => T.book === 'B').length;
  return st;
}
const R4FEE = 0.001425;

async function main() {
  const md = [`# 第七輪：高報酬版 ＋ EMA 黃金交叉 兩本帳一起跑  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const OLD66 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
    '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
  let uni = await R5.universe();
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD66) if (!have.has(c)) uni.push({ code: c, name: c, yf: c + '.TW' });
  const M = await R5.yahooDaily('^TWII'); const mT = R4.prep('^TWII', '', M).trend, mI = new Map(M.map((b, i) => [b.t, i]));
  const mRs = t => { const j = mI.get(t); return j != null && j >= 60 ? M[j].c / M[j - 60].c - 1 : 0; };
  const cal = M.map(b => b.t);
  const XS = [];
  let q = 0;
  async function worker() {
    while (q < uni.length) {
      const u = uni[q++];
      try { const B = await R5.yahooDaily(u.yf); if (B.length > 600) XS.push(R6.prep6(u.code, u.name, B)); } catch (e) { /* 略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  md.push(`抓到 ${XS.length} 檔日線`, '');
  console.log('loaded', XS.length);
  const thr = { 200: new Map(), 400: new Map() };
  for (const d of cal) {
    const vals = [];
    for (const X of XS) { const k = X.idx.get(d); if (k != null && k >= 420 && X.v20[k] > 0) vals.push(X.v20[k]); }
    vals.sort((a, b) => b - a);
    thr[200].set(d, vals[Math.min(199, vals.length - 1)] || Infinity); thr[400].set(d, vals[Math.min(399, vals.length - 1)] || Infinity);
  }
  const old = new Set(OLD66);
  const UNIS = { '73檔': T => old.has(T.code), '前200': T => T.v20 >= thr[200].get(T.ts), '前400': T => T.v20 >= thr[400].get(T.ts) };
  const mkt = T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; };
  const lead = T => T.rs60 > mRs(T.ts);
  const F = R6.families();
  const trA = { 2.5: XS.flatMap(X => R5.tradesSig(X, F['F0 高報酬版|2.5'].sig, F['F0 高報酬版|2.5'].ex)), 3: XS.flatMap(X => R5.tradesSig(X, F['F0 高報酬版|3'].sig, F['F0 高報酬版|3'].ex)) };
  const fB = F['M1 EMA20上穿60・跌破才賣|3'];
  const trB = XS.flatMap(X => R5.tradesSig(X, fB.sig, fB.ex));
  console.log('trades', trA[2.5].length, trB.length);

  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5, R3 = Date.UTC(2023, 8, 1);
  const PER = [['前段', FROM, SPLIT], ['後段', SPLIT, END], ['最近3年', R3, END]];
  const base = { risk: 0.01, cap: 0.15 };
  const rows = [];
  const H = '| 組合 | 前段 年化 / 回落 | 後段 年化 | 後段 每月 | 後段 月波動 | 後段 賺錢月 | 後段 最大回落 | 後段 最差月 | 後段 勝率 | 後段 每月筆數 | 最近3年 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|---|---|';
  const R = r => `| ${r.name} | ${sg(r.s.前段.cagr)}% / ${f1(r.s.前段.dd)}% | ${sg(r.s.後段.cagr)}% | ${sg(r.s.後段.mAvg)}% | ${f1(r.s.後段.sd)}% | ${f1(r.s.後段.mPos)}% | ${f1(r.s.後段.dd)}% | ${sg(r.s.後段.mWorst)}% | ${r.s.後段.win != null ? f1(r.s.後段.win) + '%' : '-'} | ${r.s.後段.perM != null ? f1(r.s.後段.perM) : '-'} | ${sg(r.s.最近3年.cagr)}% / ${f1(r.s.最近3年.dd)}% |`;
  const corr = (a, b) => { const mb = new Map(b.map(x => [x.m, x.r])), p = a.filter(x => mb.has(x.m)).map(x => [x.r, mb.get(x.m)]); const mx = p.reduce((s, v) => s + v[0], 0) / p.length, my = p.reduce((s, v) => s + v[1], 0) / p.length; let c = 0, vx = 0, vy = 0; for (const [x, y] of p) { c += (x - mx) * (y - my); vx += (x - mx) ** 2; vy += (y - my) ** 2; } return c / Math.sqrt(vx * vy); };

  for (const [un, uf] of Object.entries(UNIS)) for (const stopA of [2.5, 3]) for (const bMkt of [true, false]) for (const slip of [0.001]) {
    const cA = trA[stopA].filter(T => uf(T) && mkt(T) && lead(T));
    const cB = trB.filter(T => uf(T) && (!bMkt || mkt(T)) && lead(T));
    const tagN = `${un}・高報酬停損${stopA}・EMA帳${bMkt ? '看大盤' : '不看大盤'}`;
    const run = (c, mp, a, b) => portfolio(c, cal, { ...base, slip, maxPos: mp, from: a, to: b });
    const S = {}; const add = (name, f) => { const s = {}; for (const [pn, a, b] of PER) s[pn] = f(a, b); rows.push({ name: `${name}・${tagN}`, kind: name, un, stopA, bMkt, s }); return s; };
    const onlyA = add('只有高報酬版(8檔)', (a, b) => run(cA, 8, a, b));
    const onlyB = add('只有EMA黃金交叉(8檔)', (a, b) => run(cB, 8, a, b));
    add('A 共用8個位子', (a, b) => run(cA.concat(cB), 8, a, b));
    add('A2 共用10個位子', (a, b) => run(cA.concat(cB), 10, a, b));
    for (const w of [0.5, 0.7, 0.3]) add(`B 資金分開 ${w * 100}/${100 - w * 100}`, (a, b) => { const x = run(cA, 8, a, b), y = run(cB, 8, a, b); const s = curveStats(blend(x.curve, y.curve, w)); s.n = x.n * w + y.n * (1 - w); s.win = (x.win * x.n + y.win * y.n) / Math.max(1, x.n + y.n); s.perM = (x.n + y.n) / Math.max(1, s.mr.length); return s; });
    for (const [sa, sb] of [[5, 3], [4, 4], [6, 4]]) add(`C 保留位子 ${sa}+${sb}`, (a, b) => portfolioSlots(cA, cB, cal, { ...base, slip, slotsA: sa, slotsB: sb, from: a, to: b }));
    rows[rows.length - 1].corr = corr(onlyA.後段.mr, onlyB.後段.mr);
  }
  console.log('rows', rows.length);

  // 1. 主表：73 / 前200、停損 2.5、EMA 看大盤
  for (const un of ['73檔', '前200', '前400']) {
    md.push(`## 1. ${un}（高報酬版停損 2.5ATR、EMA 帳也看大盤）`, '', H, ...rows.filter(r => r.un === un && r.stopA === 2.5 && r.bMkt).map(R), '');
    const c = rows.find(r => r.un === un && r.stopA === 2.5 && r.bMkt && r.corr != null);
    if (c) md.push(`兩本帳 2015～ 月報酬相關係數：${c.corr.toFixed(2)}`, '');
  }
  // 2. 各合法中位數
  const med = a => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
  const g = new Map(); for (const r of rows) { if (!g.has(r.kind)) g.set(r.kind, []); g.get(r.kind).push(r); }
  md.push(`## 2. 各種合法的中位數（${rows.length / g.size} 種設定）`, '', '| 合法 | 前段年化 | 後段年化 | 後段每月 | 後段月波動 | 後段最大回落 | 後段最差月 | 最近3年 |', '|---|---|---|---|---|---|---|---|');
  for (const [k, v] of g) md.push(`| ${k} | ${sg(med(v.map(r => r.s.前段.cagr)))}% | ${sg(med(v.map(r => r.s.後段.cagr)))}% | ${sg(med(v.map(r => r.s.後段.mAvg)))}% | ${f1(med(v.map(r => r.s.後段.sd)))}% | ${f1(med(v.map(r => r.s.後段.dd)))}% | ${sg(med(v.map(r => r.s.後段.mWorst)))}% | ${sg(med(v.map(r => r.s.最近3年.cagr)))}% |`);
  md.push('');
  // 每種設定下：合併版贏「只有高報酬版」的比例
  md.push('### 在同一種設定下，合併版的「後段 年化÷回落」贏過「只有高報酬版」的次數', '', '| 合法 | 贏的次數 / 設定數 | 年化較高的次數 | 回落較小的次數 |', '|---|---|---|---|');
  const keyOf = r => `${r.un}|${r.stopA}|${r.bMkt}`;
  const baseMap = new Map(rows.filter(r => r.kind === '只有高報酬版(8檔)').map(r => [keyOf(r), r]));
  const cal2 = s => s.cagr / Math.max(5, -s.dd);
  for (const [k, v] of g) {
    if (k.startsWith('只有高報酬版')) continue;
    let w = 0, wr = 0, wd = 0; for (const r of v) { const b = baseMap.get(keyOf(r)); if (cal2(r.s.後段) > cal2(b.s.後段)) w++; if (r.s.後段.cagr > b.s.後段.cagr) wr++; if (r.s.後段.dd > b.s.後段.dd) wd++; }
    md.push(`| ${k} | ${w} / ${v.length} | ${wr} | ${wd} |`);
  }
  md.push('');
  // 3. 只看前段挑最好（排除 73 檔）
  const pick = rows.filter(r => r.un !== '73檔').sort((a, b) => cal2(b.s.前段) - cal2(a.s.前段)).slice(0, 8);
  md.push('## 3. 只看前段（2005～2014）挑「年化÷回落」最好的 8 組（前 200 / 400）', '', H, ...pick.map(R), '');
  // 4. 壓力測試 + 逐年：前200、停損2.5、看大盤 的 只A / B50 / C5+3
  const un = '前200';
  const cA = trA[2.5].filter(T => UNIS[un](T) && mkt(T) && lead(T)), cB = trB.filter(T => UNIS[un](T) && mkt(T) && lead(T));
  md.push('## 4. 滑價加倍（前 200、停損 2.5、EMA 帳看大盤）', '', '| 組合 | 滑價 | 前段 年化 / 回落 | 後段 年化 / 回落 | 最近3年 年化 / 回落 |', '|---|---|---|---|---|');
  const vers = {
    '只有高報酬版': (a, b, slip) => portfolio(cA, cal, { ...base, slip, maxPos: 8, from: a, to: b }),
    'B 資金分開 50/50': (a, b, slip) => curveStats(blend(portfolio(cA, cal, { ...base, slip, maxPos: 8, from: a, to: b }).curve, portfolio(cB, cal, { ...base, slip, maxPos: 8, from: a, to: b }).curve, 0.5)),
    'C 保留位子 5+3': (a, b, slip) => portfolioSlots(cA, cB, cal, { ...base, slip, slotsA: 5, slotsB: 3, from: a, to: b }),
    'A 共用8個位子': (a, b, slip) => portfolio(cA.concat(cB), cal, { ...base, slip, maxPos: 8, from: a, to: b }),
  };
  for (const [n, f] of Object.entries(vers)) for (const slip of [0.001, 0.0025]) { const s = PER.map(([, a, b]) => f(a, b, slip)); md.push(`| ${n} | ${slip * 100}% | ${sg(s[0].cagr)}% / ${f1(s[0].dd)}% | ${sg(s[1].cagr)}% / ${f1(s[1].dd)}% | ${sg(s[2].cagr)}% / ${f1(s[2].dd)}% |`); }
  md.push('');
  const yrOf = st => { const yr = new Map(); for (const x of st.mr) { const y = x.m.slice(0, 4); yr.set(y, (yr.get(y) || 1) * (1 + x.r)); } return yr; };
  const full = Object.fromEntries(Object.entries(vers).map(([n, f]) => [n, yrOf(f(FROM, END, 0.001))]));
  const onlyB = yrOf(portfolio(cB, cal, { ...base, slip: 0.001, maxPos: 8, from: FROM, to: END }));
  md.push('### 逐年（前 200、停損 2.5）', '', '| 年 | 只有高報酬版 | 只有EMA黃金交叉 | B 資金分開 50/50 | C 保留位子 5+3 | A 共用8個位子 |', '|---|---|---|---|---|---|');
  for (const y of full['只有高報酬版'].keys()) md.push(`| ${y} | ${sg((full['只有高報酬版'].get(y) - 1) * 100)}% | ${sg(((onlyB.get(y) || 1) - 1) * 100)}% | ${sg(((full['B 資金分開 50/50'].get(y) || 1) - 1) * 100)}% | ${sg(((full['C 保留位子 5+3'].get(y) || 1) - 1) * 100)}% | ${sg(((full['A 共用8個位子'].get(y) || 1) - 1) * 100)}% |`);
  md.push('');
  // 5. 目前 EMA 帳的狀態：最近 20 天出現黃金交叉、還沒跌破的（前 400）
  const lastD = cal[cal.length - 1];
  const live = [];
  for (const X of XS) {
    const k = X.idx.get(lastD); if (k == null || X.v20[k] < thr[400].get(lastD)) continue;
    for (let i = k; i > k - 20 && i > 420; i--) if (fB.sig(X, i)) { if (X.E[20][k] > X.E[60][k]) live.push({ X, i, k }); break; }
  }
  md.push(`## 5. ${ymd(lastD)} 最近 20 個交易日出現 EMA20 上穿 EMA60、目前還在 EMA60 上面的股票（成交值前 400，共 ${live.length} 檔）`, '', '| 股票 | 交叉日 | 當天收盤 | 12/18 收盤 | 60日比大盤強 | 日線TT |', '|---|---|---|---|---|---|');
  for (const o of live.sort((a, b) => b.i - a.i).slice(0, 40)) { const X = o.X, k = o.k; md.push(`| ${X.code} ${X.name} | ${ymd(X.bars[o.i].t)} | ${X.bars[o.i].raw.toFixed(2)} | ${X.bars[k].raw.toFixed(2)} | ${(X.bars[o.i].c / X.bars[o.i - 60].c - 1) > mRs(X.bars[o.i].t) ? '是' : '否'} | ${X.trend[k] > 0 ? '多' : '空'} |`); }
  md.push('', `大盤 ${ymd(M[M.length - 1].t)} 日線TT ${mT[M.length - 1] > 0 ? '多' : '空'}`, '');
  fs.writeFileSync(path.join(OUT, 'summary7.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { portfolioSlots, curveStats, blend };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
