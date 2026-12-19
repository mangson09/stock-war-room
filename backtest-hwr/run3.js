/*
 * 第三輪：定案規則的最後檢查
 *   定案規則（從第二輪 320 組裡「整片都穩」的區域挑出來，不是挑最高分那組）：
 *     日線 TT 多 + RSI(2) 收盤 < 25 → 隔天開盤買
 *     一半在「進場價 + 1.5×ATR(14)」掛限價賣（拉高勝率的關鍵）
 *     另一半：收盤跌破「最高收盤 − 3×ATR」才賣（第一批賣掉後最低拉到成本）
 *     第一批還沒賣前：收盤跌破「進場價 − 2.5×ATR」全部停損
 *   因為是看過第二輪結果才挑的，第二輪那 33 檔已經不算「沒看過的資料」。
 *   所以這裡另外拿 一批第一、二輪都沒碰過的股票（保留組）來驗證，這才是真正的樣本外。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./run.js');
const R = require('./run2.js');
const TT = require('../tt.js');
const { yahooDaily, prep, ymd, yearOf, sleep, f1, sg, BASKET, ttTrend } = L;
const { sim, stats, account, mkNet, row, HEAD, pfs } = R;
const OUT = path.join(__dirname, 'output');

const FINAL = { entry: 'TT多中RSI2<25', timing: 'open', mkt: false, t1: 1.5, trail: 3, ttExit: false, init: 2.5, maxDays: 60 };
const HOLDOUT = [
  ['6257', '矽格'], ['2360', '致茂'], ['3017', '奇鋐'], ['2368', '金像電'], ['2383', '台光電'], ['3044', '健鼎'], ['2345', '智邦'],
  ['2395', '研華'], ['4938', '和碩'], ['2352', '佳世達'], ['2353', '宏碁'], ['2409', '友達'], ['3481', '群創'], ['2615', '萬海'],
  ['2609', '陽明'], ['2207', '和泰車'], ['1216', '統一'], ['1303', '南亞'], ['1326', '台化'], ['2105', '正新'], ['2886', '兆豐金'],
  ['2884', '玉山金'], ['2892', '第一金'], ['2801', '彰銀'], ['9910', '豐泰'], ['2049', '上銀'], ['2404', '漢唐'], ['3533', '嘉澤'],
  ['2059', '川湖'], ['3661', '世芯-KY'], ['2313', '華通'], ['2367', '燿華'], ['3706', '神達'], ['2385', '群光'], ['2347', '聯強'],
  ['2451', '創見'], ['3005', '神基'], ['2439', '美律'], ['8046', '南電'], ['6176', '瑞儀'],
];

async function load(list, mI, mT) {
  const XS = [];
  for (const [code, nm] of list) {
    try {
      const B = await yahooDaily(code + '.TW'); if (B.length < 1500) continue;
      const X = prep(B); X.code = code; X.name = nm; X.mkt = i => { const j = mI.get(B[i].t); return j == null ? 0 : mT[j]; };
      X.start = Math.max(420, B.findIndex(b => yearOf(b.t) >= 2004)); XS.push(X);
    } catch (e) { console.log(code, e.message); }
    await sleep(250);
  }
  return XS;
}

async function main() {
  const md = [`# 第三輪：定案規則檢查  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const M = await yahooDaily('^TWII'); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const A = await load([['2449', '京元電子'], ...BASKET], mI, mT);
  const H = await load(HOLDOUT, mI, mT);
  md.push(`第二輪用過的 ${A.length} 檔（含京元）；保留組（沒碰過）${H.length} 檔：${H.map(x => x.name).join('、')}`, '');
  const N1 = mkNet(1), N28 = mkNet(0.28);
  const SPLIT = Date.UTC(2015, 0, 1), R3 = Date.UTC(2023, 8, 1);
  const run = (XS, cfg, net = N1) => XS.flatMap(X => sim(X, cfg, X.start, net));
  const block = (lab, tr) => [row(`${lab} 全期間`, stats(tr)), row(`${lab} 2004～2014`, stats(tr.filter(t => t.t < SPLIT))), row(`${lab} 2015～2026`, stats(tr.filter(t => t.t >= SPLIT))), row(`${lab} 最近 3 年`, stats(tr.filter(t => t.t >= R3)))];
  const F = run(A, FINAL), FH = run(H, FINAL), FK = F.filter(t => t.code === '2449');
  md.push('## 1. 定案規則', '', HEAD, ...block('京元', FK), ...block('第二輪 33 檔', F), ...block('保留組（真正樣本外）', FH),
    row('保留組 手續費 2.8 折', stats(run(H, FINAL, N28))), row('京元 手續費 2.8 折', stats(run(A.filter(x => x.code === '2449'), FINAL, N28))), '');
  const per = H.map(X => stats(FH.filter(t => t.code === X.code))).filter(s => s.n);
  md.push(`保留組各檔每筆為正：${per.filter(s => s.avg > 0).length} / ${per.length}；勝率 ≥ 60%：${per.filter(s => s.win >= 60).length} / ${per.length}`, '');
  const why = tr => ['停損', '移動停利', '到期', '第一批逾時全賣'].map(w => { const t = tr.filter(x => x.why === w); return t.length ? `${w} ${t.length} 筆（平均 ${sg(t.reduce((s, x) => s + x.r, 0) / t.length * 100)}%）` : null; }).filter(Boolean).join('、');
  md.push('出場原因（保留組）：' + why(FH), '', '出場原因（京元）：' + why(FK), '');
  const d1 = FH.filter(t => t.half).map(t => t.d1).sort((a, b) => a - b);
  md.push(`保留組第一批達成天數：1 天內 ${(d1.filter(x => x <= 1).length / FH.length * 100).toFixed(0)}%、3 天內 ${(d1.filter(x => x <= 3).length / FH.length * 100).toFixed(0)}%、5 天內 ${(d1.filter(x => x <= 5).length / FH.length * 100).toFixed(0)}%、全部 ${(d1.length / FH.length * 100).toFixed(0)}%（中位數 ${d1[d1.length >> 1]} 天）`, '');

  // ---- 2. 每個零件換一換（保留組＋33 檔一起） ----
  const ALL = [...A, ...H];
  md.push('## 2. 一次改一個零件（66 檔合計；看定案規則是不是剛好在高點）', '', HEAD);
  const vars = [['定案規則', {}],
    ['RSI2<15', { entry: 'TT多中RSI2<15' }], ['RSI2<20', { entry: 'TT多中RSI2<20' }], ['RSI2<30', { entry: 'TT多中RSI2<30' }], ['RSI2<40', { entry: 'TT多中RSI2<40' }],
    ['濾網改 200日線上', { entry: '200日線上中RSI2<25' }], ['不要 TT 濾網', { entry: '不過濾中RSI2<25' }], ['只在 TT 剛翻多買', { entry: 'TT剛翻多' }],
    ['加 大盤TT多', { mkt: true }], ['收盤買', { timing: 'close' }],
    ['第一批 +1ATR', { t1: 1 }], ['第一批 +2ATR', { t1: 2 }], ['不分批', { t1: 0 }],
    ['移動停利 2.5ATR', { trail: 2.5 }], ['移動停利 4ATR', { trail: 4 }], ['加 TT翻空就出', { ttExit: true }],
    ['初始停損 2ATR', { init: 2 }], ['初始停損 3ATR', { init: 3 }], ['最多 20 天', { maxDays: 20 }], ['最多 120 天', { maxDays: 120 }],
    ['第一批 3 天沒到就全賣', { t1Days: 3 }], ['第一批 5 天沒到就全賣', { t1Days: 5 }]];
  for (const [lab, ch] of vars) md.push(row(lab, stats(run(ALL, { ...FINAL, ...ch }))));
  md.push('');

  // ---- 3. 帳戶模擬 ----
  md.push('## 3. 帳戶模擬（每筆冒 1% 風險＝停損距離 2.5ATR、單筆最多 20% 資金、資金用完就不接）', '', '| 範圍 | 期間 | 接的筆數 | 跳過 | 期末資產倍數 | 最大回落 | 每月平均 | 每月中位數 | 最好月 | 最差月 | 賺錢月份 | 年化 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  const accRow = (lab, tr, from, risk = 0.01, maxPos = 99) => {
    const t = tr.filter(x => x.t >= from).sort((a, b) => a.t - b.t);
    const a = account(t, risk, 0.2, maxPos), m = [...a.months.values()].sort((x, y) => x - y);
    const yrs = (Date.now() - from) / (365.25 * 86400e3);
    md.push(`| ${lab} | ${ymd(from).slice(0, 4)}～ | ${a.taken} | ${a.skipped} | ${a.eq.toFixed(2)} | ${f1(a.dd)}% | ${sg(m.reduce((s, x) => s + x, 0) / (yrs * 12) * 100)}% | ${sg((m[m.length >> 1] || 0) * 100)}% | ${sg(m[m.length - 1] * 100)}% | ${sg(m[0] * 100)}% | ${(m.filter(x => x > 0).length / Math.max(1, m.length) * 100).toFixed(0)}% | ${sg((Math.pow(a.eq, 1 / yrs) - 1) * 100)}% |`);
    return a;
  };
  const MK = [...run(A, { ...FINAL, mkt: true }), ...run(H, { ...FINAL, mkt: true })];
  const ALLF = [...F, ...FH];
  for (const from of [Date.UTC(2004, 0, 1), SPLIT, R3]) {
    accRow('只做京元', FK, from); accRow('保留組 40 檔', FH, from); accRow('66 檔', ALLF, from); accRow('66 檔・每筆冒 0.5%', ALLF, from, 0.005);
    accRow('66 檔・最多同時 5 檔', ALLF, from, 0.01, 5);
    accRow('66 檔＋大盤TT多才買', MK, from); accRow('66 檔＋大盤TT多・最多 5 檔', MK, from, 0.01, 5); accRow('66 檔＋大盤TT多・冒 0.5%', MK, from, 0.005);
  }
  md.push('');
  // 66 檔逐年（帳戶 1%）
  const yearly = tr => { const a = account(tr.slice().sort((x, y) => x.t - y.t), 0.01, 0.2, 5); const yr = new Map(); for (const [m, v] of a.months) { const y = m.slice(0, 4); yr.set(y, (yr.get(y) || 1) * (1 + v)); } return yr; };
  const y1 = yearly(ALLF), y2 = yearly(MK), yk = yearly(FK);
  const ys = [...new Set([...y1.keys(), ...y2.keys()])].sort();
  md.push('### 帳戶逐年（每筆冒 1%、最多同時 5 檔；各月報酬連乘）', '', '| 年 | 66 檔 | 66 檔＋大盤TT多 | 只做京元 |', '|---|---|---|---|', ...ys.map(y => `| ${y} | ${sg(((y1.get(y) || 1) - 1) * 100)}% | ${sg(((y2.get(y) || 1) - 1) * 100)}% | ${sg(((yk.get(y) || 1) - 1) * 100)}% |`), '');

  // ---- 4. 京元明細＋明天要看的價位 ----
  md.push('## 4. 京元最近 20 筆（定案規則，價格為還原權值）', '', '| 進場日 | 進場價 | 出場日 | 出場價 | 淨報酬 | 第一批 | 天數 | 原因 |', '|---|---|---|---|---|---|---|---|');
  for (const t of FK.slice(-20)) md.push(`| ${ymd(t.t)} | ${t.P.toFixed(1)} | ${ymd(t.tx)} | ${t.x.toFixed(1)} | ${sg(t.r * 100)}% | ${t.half ? '第 ' + t.d1 + ' 天' : '沒到'} | ${t.days} | ${t.why} |`);
  const K = A.find(x => x.code === '2449'), B = K.bars, j = B.length - 1;
  const atrS = TT.sma(TT.atr(B, 200), 200).map(v => v == null ? null : v * 0.8);
  const up = TT.sma(B.map(b => b.h), 10)[j] + atrS[j], dn = TT.sma(B.map(b => b.l), 10)[j] - atrS[j];
  const f = B[j].rawC / B[j].c;
  md.push('', `京元 ${ymd(B[j].t)}：收 ${B[j].rawC}，日線 TT ${K.trend[j] > 0 ? '多' : '空'}，TT 翻多線約 ${(up * f).toFixed(1)}、翻空線約 ${(dn * f).toFixed(1)}，RSI2 ${f1(K.rsi2[j])}，ATR14 ${(K.atr14[j] * f).toFixed(1)}`, '');
  const now = [...A, ...H].filter(X => { const i = X.bars.length - 1; return X.trend[i] === 1 && X.rsi2[i] < 25; }).map(X => { const i = X.bars.length - 1, g = X.bars[i].rawC / X.bars[i].c; return `${X.name}（收 ${X.bars[i].rawC}、RSI2 ${f1(X.rsi2[i])}、ATR ${(X.atr14[i] * g).toFixed(1)}）`; });
  md.push('12/18 收盤後 66 檔裡符合進場條件的：' + (now.length ? now.join('、') : '沒有'), '');
  fs.writeFileSync(path.join(OUT, 'summary3.md'), md.join('\n'));
  console.log(md.join('\n'));
}
main().catch(e => { console.error(e); process.exit(1); });
