/*
 * 第六輪：①底部訊號當「觀察名單」，等高報酬版拉回訊號才買 ②EMA 策略（單獨用、當濾網）
 * ------------------------------------------------------------
 * 先寫好假設（照 backtest-expert 技能）：
 *   H1 只買「最近 N 天內出現過底部起漲訊號（S1～S4）」的高報酬版拉回 → 每筆賺更多（剛醒來的股票上漲空間大）
 *   H2 高報酬版再加 EMA 趨勢濾網（EMA20>EMA60 等）→ 少買假多頭，回落變小
 *   H3 EMA 單獨當進場：
 *      M1 EMA20 上穿 EMA60（黃金交叉）
 *      M2 多頭排列（EMA20>EMA60、EMA60 往上）中，盤中跌到 EMA20、收盤站回 EMA20（拉回 EMA）
 *      M3 RSI(2)<25 拉回，但趨勢改用「收盤>EMA200 且 EMA20>EMA60」判斷（取代 Target Trend）
 * 出場：同高報酬版（停損 2.5/3 ATR、收盤跌破最高收盤−3ATR、最多 60 天）；EMA 交叉另測「EMA20 跌破 EMA60 才賣」
 * 濾網：大盤 TT 多 / 不看；60 日比大盤強 / 不限；選股池 73 檔 / 當時成交值前 200 / 前 400
 * 部位：每筆冒 1%、最多 8 檔、單檔 15%（高報酬版設定）
 * 只用 2005～2014 挑，2015～2026 驗證；滑價加倍；EMA 長度敏感度；京元單獨列
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R4 = require('./run4.js');
const R5 = require('./run5.js');
const { portfolio, tradeRet } = R4;
const { tradesSig, stats } = R5;

const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

function ema(a, n) { const o = new Float64Array(a.length).fill(NaN), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { e = e == null ? a[i] : a[i] * k + e * (1 - k); if (i >= n * 2) o[i] = e; } return o; }
const LENS = [10, 12, 20, 26, 30, 50, 60, 120, 200];
function prep6(code, name, bars) {
  const X = R5.prep5(code, name, bars);
  const C = bars.map(b => b.c);
  X.E = {}; for (const n of LENS) X.E[n] = ema(C, n);
  // 最近一次底部訊號（S1～S4）出現在哪一天
  const S = R5.sigSet(R5.BASEP);
  X.lastBottom = new Int32Array(bars.length).fill(-99999);
  let last = -99999;
  for (let i = 0; i < bars.length; i++) {
    if (i >= 260 && isFinite(X.hh250[i]) && isFinite(X.vAvg100[i - 20] || NaN) && isFinite(X.s200[i]) && X.atr[i] && (S.S1(X, i) || S.S2(X, i) || S.S3(X, i) || S.S4(X, i))) last = i;
    X.lastBottom[i] = last;
  }
  return X;
}
const hr = (X, i) => X.trend[i] === 1 && X.rsi2[i] < 25;
const ok = v => isFinite(v);
const EF = {
  'EMA20>60': (X, i) => X.E[20][i] > X.E[60][i],
  '收>EMA60且EMA60上升': (X, i) => X.bars[i].c > X.E[60][i] && X.E[60][i] > X.E[60][i - 10],
  'EMA20>60>120': (X, i) => X.E[20][i] > X.E[60][i] && X.E[60][i] > X.E[120][i],
};
const crossUp = (a, b) => (X, i) => ok(X.E[a][i - 1]) && X.E[a][i] > X.E[b][i] && X.E[a][i - 1] <= X.E[b][i - 1];
const crossDn = (a, b) => (X, k) => X.E[a][k] < X.E[b][k];
const pullback = (a, b) => (X, i) => ok(X.E[b][i - 10]) && X.E[a][i] > X.E[b][i] && X.E[b][i] > X.E[b][i - 10] && X.bars[i].l <= X.E[a][i] && X.bars[i].c > X.E[a][i];
const emaRsi = (X, i) => ok(X.E[200][i]) && X.bars[i].c > X.E[200][i] && X.E[20][i] > X.E[60][i] && X.rsi2[i] < 25;

const EXE = i => ({ init: i, trail: 3, maxDays: 60, start: 420 });
function families() {
  const F = {};
  for (const init of [2.5, 3]) {
    F[`F0 高報酬版|${init}`] = { sig: hr, ex: EXE(init) };
    for (const N of [60, 120, 250]) F[`F1 觀察名單${N}天→拉回|${init}`] = { sig: (X, i) => hr(X, i) && i - X.lastBottom[i] <= N, ex: EXE(init) };
    for (const [en, ef] of Object.entries(EF)) {
      F[`F2 高報酬版＋${en}|${init}`] = { sig: (X, i) => hr(X, i) && ef(X, i), ex: EXE(init) };
      F[`F3 觀察名單120天＋${en}|${init}`] = { sig: (X, i) => hr(X, i) && i - X.lastBottom[i] <= 120 && ef(X, i), ex: EXE(init) };
    }
    F[`M2 拉回EMA20|${init}`] = { sig: pullback(20, 60), ex: EXE(init) };
    F[`M3 RSI2拉回(EMA趨勢)|${init}`] = { sig: emaRsi, ex: EXE(init) };
    F[`M1 EMA20上穿60・移動3ATR|${init}`] = { sig: crossUp(20, 60), ex: EXE(init) };
  }
  F['M1 EMA20上穿60・跌破才賣|3'] = { sig: crossUp(20, 60), ex: { init: 3, trail: 99, maxDays: 250, start: 420, exitFn: crossDn(20, 60) } };
  F['M1 EMA20上穿60・跌破或移動4ATR|3'] = { sig: crossUp(20, 60), ex: { init: 3, trail: 4, maxDays: 250, start: 420, exitFn: crossDn(20, 60) } };
  return F;
}

async function main() {
  const md = [`# 第六輪：底部觀察名單＋拉回、EMA 策略  ${new Date().toISOString().slice(0, 16)}Z`, ''];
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
      try { const B = await R5.yahooDaily(u.yf); if (B.length > 600) XS.push(prep6(u.code, u.name, B)); } catch (e) { /* 略過 */ }
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  md.push(`選股池 ${uni.length} 檔，抓到 ${XS.length} 檔日線`, '');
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
  const REG = { '不看大盤': () => true, '大盤TT多': T => { const j = mI.get(T.ts); return j != null && mT[j] === 1; } };
  const LEAD = { '不限': () => true, '強勢股': T => T.rs60 > mRs(T.ts) };
  const SZ = { risk: 0.01, maxPos: 8, cap: 0.15 };
  const FROM = Date.UTC(2005, 0, 1), SPLIT = Date.UTC(2015, 0, 1), END = Date.now() + 864e5, R3 = Date.UTC(2023, 8, 1);
  const inP = (T, a, b) => T.t >= a && T.t < b;

  const F = families();
  const TR = {};
  for (const [k, f] of Object.entries(F)) TR[k] = XS.flatMap(X => tradesSig(X, f.sig, f.ex));
  console.log('trades built');

  // ---- 1. 單筆層級（前 200、大盤TT多、強勢股 = 高報酬版的濾網） ----
  const hrFilt = T => UNIS['前200'](T) && REG['大盤TT多'](T) && LEAD['強勢股'](T);
  md.push('## 1. 每一筆交易（當時成交值前 200・大盤TT多・強勢股，含滑價每邊 0.1%）', '',
    '| 方法 | 停損 | 筆數 | 勝率 | 每筆平均 | 平均賺/賠 | PF | t值 | 持有中位數 | 前段 每筆 / PF | 後段 每筆 / PF / 勝率 | 後段筆數 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  const row1 = (k, filt) => {
    const tr = TR[k].filter(T => filt(T) && T.t >= FROM), a = stats(tr), i1 = stats(tr.filter(T => inP(T, FROM, SPLIT))), o1 = stats(tr.filter(T => inP(T, SPLIT, END)));
    if (!a.n || !i1.n || !o1.n) return `| ${k.split('|')[0]} | ${k.split('|')[1]} | ${a.n || 0} | 樣本太少 |`;
    return `| ${k.split('|')[0]} | ${k.split('|')[1]} | ${a.n} | ${f1(a.win)}% | ${sg(a.avg)}% | ${sg(a.aw)} / ${sg(a.al)} | ${a.pf.toFixed(2)} | ${a.t.toFixed(1)} | ${a.hold} | ${sg(i1.avg)}% / ${i1.pf.toFixed(2)} | ${sg(o1.avg)}% / ${o1.pf.toFixed(2)} / ${f1(o1.win)}% | ${o1.n} |`;
  };
  for (const k of Object.keys(TR)) md.push(row1(k, hrFilt));
  md.push('', '### 同樣的表，但不加任何濾網（前 400 大）', '', '| 方法 | 停損 | 筆數 | 勝率 | 每筆平均 | 平均賺/賠 | PF | t值 | 持有中位數 | 前段 每筆 / PF | 後段 每筆 / PF / 勝率 | 後段筆數 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const k of Object.keys(TR)) md.push(row1(k, UNIS['前400']));
  md.push('');

  // ---- 2. EMA 長度敏感度（前 400、不加濾網、後段單筆） ----
  md.push('## 2. EMA 長度改一改會不會崩（前 400、不加濾網、停損 3ATR、2015～2026 單筆）', '', '| 方法 | 快線/慢線 | 每筆平均 | PF | 勝率 | 筆數 |', '|---|---|---|---|---|---|');
  for (const [a, b] of [[10, 30], [12, 26], [20, 50], [20, 60], [30, 120], [50, 200]]) {
    for (const [nm, sig, ex] of [['黃金交叉・移動3ATR', crossUp(a, b), EXE(3)], ['黃金交叉・跌破才賣', crossUp(a, b), { init: 3, trail: 99, maxDays: 250, start: 420, exitFn: crossDn(a, b) }], ['拉回快線', pullback(a, b), EXE(3)], ['高報酬版＋快>慢', (X, i) => hr(X, i) && X.E[a][i] > X.E[b][i], EXE(3)]]) {
      const tr = XS.flatMap(X => tradesSig(X, sig, ex)).filter(T => UNIS['前400'](T) && inP(T, SPLIT, END)), s = stats(tr);
      md.push(`| ${nm} | ${a}/${b} | ${sg(s.avg)}% | ${(s.pf || 0).toFixed(2)} | ${f1(s.win)}% | ${s.n} |`);
    }
  }
  md.push('');
  console.log('sens done');

  // ---- 3. 帳戶網格 ----
  const rows = [];
  for (const [un, uf] of Object.entries(UNIS)) for (const [rn, rf] of Object.entries(REG)) for (const [ln, lf] of Object.entries(LEAD)) for (const key of Object.keys(TR)) {
    const c = TR[key].filter(T => uf(T) && rf(T) && lf(T));
    const o = { slip: 0.001, ...SZ };
    rows.push({ un, rn, ln, key, c, ins: portfolio(c, cal, { ...o, from: FROM, to: SPLIT }), oos: portfolio(c, cal, { ...o, from: SPLIT, to: END }), r3: portfolio(c, cal, { ...o, from: R3, to: END }) });
  }
  console.log('grid', rows.length);
  const lab = r => `${r.key.split('|')[0]}・停損${r.key.split('|')[1]}・${r.un}・${r.rn}・${r.ln}`;
  const H = '| 組合 | 前段 年化 / 回落 / 勝率 | 後段 年化 | 後段 每月 | 後段 賺錢月 | 後段 最大回落 | 後段 最差月 | 後段 勝率 | 後段 每月筆數 | 最近3年 年化 / 回落 |\n|---|---|---|---|---|---|---|---|---|---|';
  const R = (r, nm) => `| ${nm || lab(r)} | ${sg(r.ins.cagr)}% / ${f1(r.ins.dd)}% / ${f1(r.ins.win)}% | ${sg(r.oos.cagr)}% | ${sg(r.oos.mAvg)}% | ${f1(r.oos.mPos)}% | ${f1(r.oos.dd)}% | ${sg(r.oos.mWorst)}% | ${f1(r.oos.win)}% | ${f1(r.oos.perM)} | ${sg(r.r3.cagr)}% / ${f1(r.r3.dd)}% |`;
  const med = a => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
  const fam = k => k.split('|')[0];
  const grp = (name, keyf) => {
    const g = new Map(); for (const r of rows) { const k = keyf(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    md.push(`### 依「${name}」分組（中位數）`, '', '| 選項 | 前段年化 | 後段年化 | 後段每月 | 後段最大回落 | 後段勝率 |', '|---|---|---|---|---|---|');
    for (const [k, v] of g) md.push(`| ${k} | ${sg(med(v.map(r => r.ins.cagr)))}% | ${sg(med(v.map(r => r.oos.cagr)))}% | ${sg(med(v.map(r => r.oos.mAvg)))}% | ${f1(med(v.map(r => r.oos.dd)))}% | ${f1(med(v.map(r => r.oos.win)))}% |`);
    md.push('');
  };
  md.push(`## 3. 帳戶模擬（${rows.length} 組，每筆冒 1%・最多 8 檔・單檔 15%）`, '');
  grp('方法', r => fam(r.key)); grp('選股池', r => r.un); grp('大盤濾網', r => r.rn); grp('強勢股濾網', r => r.ln);

  // 固定高報酬版的濾網（73 / 前200、大盤TT多、強勢股），每種方法並排
  for (const un of ['73檔', '前200']) {
    md.push(`## 4. 固定用高報酬版的濾網（${un}・大盤TT多・強勢股），每種方法並排`, '', H);
    for (const r of rows.filter(r => r.un === un && r.rn === '大盤TT多' && r.ln === '強勢股')) md.push(R(r));
    md.push('');
  }
  const calmar = s => s.cagr / Math.max(5, -s.dd);
  md.push('## 5. 每種方法只看前段挑最好的一組（不含 73 檔名單，避免倖存者偏差）', '', H);
  const bestBy = {};
  for (const fk of [...new Set(Object.keys(TR).map(fam))]) {
    const b = rows.filter(r => fam(r.key) === fk && r.un !== '73檔' && r.ins.n >= 20).sort((a, b2) => calmar(b2.ins) - calmar(a.ins))[0];
    if (b) { bestBy[fk] = b; md.push(R(b)); }
  }
  md.push('');
  const top = rows.filter(r => r.un !== '73檔' && r.ins.n >= 20).sort((a, b) => calmar(b.ins) - calmar(a.ins)).slice(0, 10);
  md.push('### 全部（前 200/400）只看前段挑最好的 10 組', '', H, ...top.map(r => R(r)), '');

  // ---- 6. 壓力測試：前段第一名 + 高報酬版前200 對照 ----
  const best = top[0];
  const base = rows.find(r => r.key === 'F0 高報酬版|3' && r.un === '前200' && r.rn === '大盤TT多' && r.ln === '強勢股');
  md.push('## 6. 壓力測試（滑價加倍）', '', '| 組合 | 滑價 | 2005～2014 年化 / 回落 | 2015～2026 年化 / 回落 | 最近3年 年化 / 回落 |', '|---|---|---|---|---|');
  for (const r of [best, base]) for (const slip of [0.001, 0.0025]) {
    const p = (a, b) => portfolio(r.c, cal, { ...SZ, slip, from: a, to: b });
    const x = p(FROM, SPLIT), y = p(SPLIT, END), z = p(R3, END);
    md.push(`| ${lab(r)} | ${slip * 100}% | ${sg(x.cagr)}% / ${f1(x.dd)}% | ${sg(y.cagr)}% / ${f1(y.dd)}% | ${sg(z.cagr)}% / ${f1(z.dd)}% |`);
  }
  md.push('');
  const yrOf = c => { const p = portfolio(c, cal, { slip: 0.001, ...SZ, from: FROM, to: END }); const yr = new Map(); for (const x of p.mr) { const y = x.m.slice(0, 4); yr.set(y, (yr.get(y) || 1) * (1 + x.r)); } return yr; };
  const picks = [['高報酬版(前200)', base], ...['F1 觀察名單120天→拉回', 'F2 高報酬版＋EMA20>60', 'M2 拉回EMA20', 'M1 EMA20上穿60・跌破才賣'].filter(k => bestBy[k]).map(k => [k, bestBy[k]])];
  const yrs = picks.map(([n, r]) => [n, yrOf(r.c)]);
  md.push('### 逐年（各方法前段最好的組合）', '', '| 年 | ' + yrs.map(x => x[0]).join(' | ') + ' |', '|---|' + yrs.map(() => '---').join('|') + '|');
  for (const y of [...yrs[0][1].keys()]) md.push(`| ${y} | ` + yrs.map(([, m]) => sg(((m.get(y) || 1) - 1) * 100) + '%').join(' | ') + ' |');
  md.push('');

  // ---- 7. 京元 ----
  md.push('## 7. 京元電子（2449）單獨看（不加濾網）', '', '| 方法 | 停損 | 全期 筆數 / 勝率 / 每筆 | 2015～ 筆數 / 勝率 / 每筆 | 最近3年 筆數 / 勝率 / 每筆 |', '|---|---|---|---|---|');
  const s = x => x.n ? `${x.n} / ${f1(x.win)}% / ${sg(x.avg)}%` : '0';
  for (const k of Object.keys(TR).filter(k => !k.endsWith('|2.5') || k.startsWith('F0'))) {
    const tr = TR[k].filter(T => T.code === '2449' && T.t >= FROM);
    md.push(`| ${k.split('|')[0]} | ${k.split('|')[1]} | ${s(stats(tr))} | ${s(stats(tr.filter(T => T.t >= SPLIT)))} | ${s(stats(tr.filter(T => T.t >= R3)))} |`);
  }
  const K = XS.find(X => X.code === '2449');
  if (K) {
    const j = K.bars.length - 1;
    md.push('', `京元 ${ymd(K.bars[j].t)} 收 ${K.bars[j].raw}：日線TT ${K.trend[j] > 0 ? '多' : '空'}、RSI2 ${f1(K.rsi2[j])}、EMA20 ${f1(K.E[20][j] * K.bars[j].raw / K.bars[j].c)} / EMA60 ${f1(K.E[60][j] * K.bars[j].raw / K.bars[j].c)}、最近一次底部訊號 ${K.lastBottom[j] >= 0 ? ymd(K.bars[K.lastBottom[j]].t) : '無'}`, '');
  }

  // ---- 8. 目前的觀察名單：近 120 天出現過底部訊號、成交值前 400 ----
  const lastD = cal[cal.length - 1];
  const wl = XS.map(X => ({ X, k: X.idx.get(lastD) })).filter(o => o.k != null && o.k - o.X.lastBottom[o.k] <= 120 && o.X.v20[o.k] >= thr[400].get(lastD))
    .sort((a, b) => (b.X.trend[b.k] - a.X.trend[a.k]) || (a.X.rsi2[a.k] - b.X.rsi2[b.k]));
  md.push(`## 8. ${ymd(lastD)} 觀察名單（近 120 天出現過底部訊號、成交值前 400，共 ${wl.length} 檔）`, '', '| 股票 | 底部訊號日 | 收盤 | 日線TT | RSI2 | EMA20>60 | 今天符合拉回進場 |', '|---|---|---|---|---|---|---|');
  for (const o of wl.slice(0, 80)) { const X = o.X, k = o.k; md.push(`| ${X.code} ${X.name} | ${ymd(X.bars[X.lastBottom[k]].t)} | ${X.bars[k].raw.toFixed(2)} | ${X.trend[k] > 0 ? '多' : '空'} | ${f1(X.rsi2[k])} | ${X.E[20][k] > X.E[60][k] ? '是' : '否'} | ${hr(X, k) ? '是' : ''} |`); }
  md.push('', `大盤 ${ymd(M[M.length - 1].t)} 日線TT ${mT[M.length - 1] > 0 ? '多' : '空'}`, '');
  fs.writeFileSync(path.join(OUT, 'summary6.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { prep6, families };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
