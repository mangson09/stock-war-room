/*
 * 第二輪：第一輪發現「短抱 1～5 天的回檔買」在台股扣完成本（一來一回約 0.585%）後沒有優勢，
 * 而日線 Target Trend 抱趨勢的方法在 32 檔都有優勢、只是勝率低（37%）。
 * 所以第二輪改成「用回檔當進場點、用分批停利把勝率拉高、剩下的抱趨勢」：
 *   進場：日線 TT 多的時候，等短線回檔（RSI2、連跌、%R）才買，或 TT 剛翻多就買（對照）
 *   第一批（一半）：漲到 進場價＋N×ATR 就賣（掛限價，通常 1～3 天內）→ 這是拉高勝率的關鍵
 *   第二批（另一半）：第一批賣掉後停損拉到成本；之後收盤跌破「最高收盤−M×ATR」或日線 TT 翻空就賣
 *   還沒賣第一批前：收盤跌破 進場價−2.5×ATR 就全部賣（收盤判斷，不看盤中）
 * 評分方式：33 檔一起算（京元＋32 檔），前段 2004～2014 vs 後段 2015～2026，再看京元單檔。
 * 成本：手續費 0.1425%×2＋證交稅 0.3%；另算手續費 2.8 折的情況。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R1 = require('./run.js');
const { yahooDaily, prep, ymd, yearOf, sleep, f1, sg, BASKET, ttTrend } = R1;
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

function mkNet(feeMul) {
  const FEE = 0.001425 * feeMul, TAX = 0.003;
  return (P, x) => (x * (1 - FEE - TAX)) / (P * (1 + FEE)) - 1;
}
const ENTRIES = {
  'TT剛翻多': (X, i) => X.trend[i] === 1 && X.trend[i - 1] !== 1,
  'TT多中RSI2<10': (X, i) => X.trend[i] === 1 && X.rsi2[i] < 10,
  'TT多中RSI2<25': (X, i) => X.trend[i] === 1 && X.rsi2[i] < 25,
  'TT多中連跌3天': (X, i) => X.trend[i] === 1 && X.bars[i].c < X.bars[i - 1].c && X.bars[i - 1].c < X.bars[i - 2].c && X.bars[i - 2].c < X.bars[i - 3].c,
  'TT多中%R10<-90': (X, i) => X.trend[i] === 1 && X.wr10[i] < -90,
};
/**
 * cfg: {entry, timing:'open'|'close', mkt:bool, t1:ATR倍數(0=不分批), trail:ATR倍數(0=不用), ttExit:bool, init:2.5, maxDays}
 */
function entryFn(cfg) {
  if (ENTRIES[cfg.entry]) return ENTRIES[cfg.entry];
  const m = /^(TT多|200日線上|不過濾)中RSI2<(\d+)$/.exec(cfg.entry);
  if (!m) throw new Error('unknown entry ' + cfg.entry);
  const th = +m[2], f = m[1];
  return (X, i) => (f === 'TT多' ? X.trend[i] === 1 : f === '200日線上' ? X.sma200[i] != null && X.bars[i].c > X.sma200[i] : true) && X.rsi2[i] < th;
}
function sim(X, cfg, start, net) {
  const B = X.bars, tr = [], E = entryFn(cfg);
  let i = start;
  while (i < B.length - 1) {
    if (!(E(X, i) && (!cfg.mkt || X.mkt(i) === 1))) { i++; continue; }
    const e = cfg.timing === 'close' ? i : i + 1;
    const P = cfg.timing === 'close' ? B[i].c : B[i + 1].o;
    const A = X.atr14[i];
    if (!A) { i++; continue; }
    const init = P - cfg.init * A, T1 = cfg.t1 ? P + cfg.t1 * A : Infinity;
    let half = false, r1 = 0, hiC = P, done = false, xi = null, why = '', d1 = null;
    for (let k = e + (cfg.timing === 'close' ? 1 : 0); k < B.length; k++) {
      const b = B[k];
      // 第一批：限價單，盤中碰到就成交（跳空開高就用開盤價）
      if (!half && cfg.t1 && b.h >= T1 && !(k === e && cfg.timing === 'open' && false)) { half = true; r1 = net(P, Math.max(b.o, T1)); d1 = k - e + (cfg.timing === 'open' ? 1 : 0); }
      hiC = Math.max(hiC, b.c);
      let stop = half ? P * 1.006 : init;
      if (cfg.trail) stop = Math.max(stop, hiC - cfg.trail * A);
      const days = k - e + (cfg.timing === 'open' ? 1 : 0);
      if (b.c < stop) why = half ? '移動停利' : '停損';
      else if (!half && cfg.t1Days && days >= cfg.t1Days) why = '第一批逾時全賣';
      else if (cfg.ttExit && X.trend[k] !== 1) why = 'TT翻空';
      else if (days >= cfg.maxDays) why = '到期';
      if (why) { xi = k; done = true; break; }
    }
    if (!done) break;
    const r2 = net(P, B[xi].c);
    const r = cfg.t1 ? (half ? 0.5 * r1 + 0.5 * r2 : r2) : r2;
    tr.push({ t: B[e].t, tx: B[xi].t, P, x: B[xi].c, r, half, d1, days: xi - e + (cfg.timing === 'open' ? 1 : 0), why, risk: Math.min(cfg.init, 2.5) * A / P, code: X.code });
    i = xi + 1;
  }
  return tr;
}
function stats(tr) {
  if (!tr.length) return { n: 0 };
  const w = tr.filter(t => t.r > 0), l = tr.filter(t => t.r <= 0);
  const gw = w.reduce((s, t) => s + t.r, 0), gl = -l.reduce((s, t) => s + t.r, 0);
  const avg = tr.reduce((s, t) => s + t.r, 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, t) => s + (t.r - avg) ** 2, 0) / Math.max(1, tr.length - 1));
  const h = tr.filter(t => t.half);
  return { n: tr.length, win: w.length / tr.length * 100, avg: avg * 100, pf: gl > 0 ? gw / gl : Infinity,
    aw: w.length ? gw / w.length * 100 : 0, al: l.length ? -gl / l.length * 100 : 0, worst: Math.min(...tr.map(t => t.r)) * 100,
    hold: tr.reduce((s, t) => s + t.days, 0) / tr.length, t: sd > 0 ? avg / (sd / Math.sqrt(tr.length)) : 0,
    t1hit: h.length / tr.length * 100, d1: h.length ? h.reduce((s, t) => s + t.d1, 0) / h.length : null,
    avgR: tr.reduce((s, t) => s + t.r / t.risk, 0) / tr.length };
}
// 帳戶：每筆冒 1% 風險、單筆最多 20% 資金，依時間順序；同時持有多檔時資金不足就跳過
function account(tr, riskPct = 0.01, cap = 0.2, maxPos = 99) {
  const ev = [];
  // 同一天：先處理之前買的出場、再進場、最後處理當天買當天賣的出場
  tr.forEach((t, j) => { ev.push({ t: t.t, k: 0, o: 1, j }); ev.push({ t: t.tx, k: 1, o: t.tx === t.t ? 2 : 0, j }); });
  ev.sort((a, b) => a.t - b.t || a.o - b.o);
  let eq = 1, used = 0, pk = 1, dd = 0, taken = 0, skipped = 0;
  const open = new Map();
  const months = new Map();
  for (const v of ev) {
    const t = tr[v.j];
    if (v.k === 0) {
      const w = Math.min(cap, riskPct / t.risk);
      if (used + w > 1 || open.size >= maxPos) { skipped++; continue; }
      used += w; open.set(v.j, { w, eq0: eq }); taken++;
    } else if (open.has(v.j)) {
      const o = open.get(v.j); open.delete(v.j); used -= o.w;
      const pnl = o.w * o.eq0 * t.r; const before = eq; eq += pnl;
      const m = ymd(t.tx).slice(0, 7); months.set(m, (months.get(m) || 0) + pnl / before);   // 當月報酬（以當時資產為分母）
      pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1);
    }
  }
  return { eq, dd: dd * 100, taken, skipped, months };
}
const pfs = s => s.pf === Infinity ? '∞' : s.pf.toFixed(2);
const HEAD = '| 方法 | 筆數 | 勝率 | 每筆平均(淨) | 獲利因子 | 平均賺/平均賠 | 最慘一筆 | 平均抱(天) | 第一批達成率 | 平均幾天達成 | t值 |\n|---|---|---|---|---|---|---|---|---|---|---|';
const row = (lab, s) => s.n ? `| ${lab} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${pfs(s)} | ${sg(s.aw)} / ${sg(s.al)} | ${sg(s.worst)}% | ${f1(s.hold)} | ${f1(s.t1hit)}% | ${s.d1 == null ? '-' : f1(s.d1)} | ${s.t.toFixed(1)} |` : `| ${lab} | 0 |||||||||| `;
const name = c => `${c.mkt ? '大盤TT多・' : ''}${c.entry}・${c.timing === 'open' ? '隔天開盤買' : '收盤買'}・${c.t1 ? '一半在+' + c.t1 + 'ATR賣' : '不分批'}・${c.trail ? '移動停利' + c.trail + 'ATR' : ''}${c.ttExit ? '・TT翻空出' : ''}`;

// 看結果前就決定好的第二輪主規則
const PRIMARY = { entry: 'TT多中RSI2<10', timing: 'open', mkt: false, t1: 1.5, trail: 3, ttExit: true, init: 2.5, maxDays: 60 };

async function main() {
  const md = [`# 第二輪：回檔進場＋分批停利＋抱趨勢  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const M = await yahooDaily('^TWII'); const mT = ttTrend(M), mI = new Map(M.map((b, i) => [b.t, i]));
  const all = [['2449', '京元電子'], ...R1.BASKET];
  const XS = [];
  for (const [code, nm] of all) {
    try { const B = await yahooDaily(code + '.TW'); if (B.length < 1500) continue; const X = prep(B); X.code = code; X.name = nm; X.mkt = i => { const j = mI.get(B[i].t); return j == null ? 0 : mT[j]; }; X.start = Math.max(420, B.findIndex(b => yearOf(b.t) >= 2004)); XS.push(X); }
    catch (e) { console.log(code, e.message); }
    await sleep(250);
  }
  md.push(`股票 ${XS.length} 檔，日線 2004 起；分界 2015-01-01`, '');
  const SPLIT = Date.UTC(2015, 0, 1), R3 = Date.UTC(2023, 8, 1);
  const runAll = (cfg, net, only) => XS.filter(X => !only || X.code === only).flatMap(X => sim(X, cfg, X.start, net));
  const N1 = mkNet(1), N28 = mkNet(0.28);

  // ---- 主規則 ----
  const P = runAll(PRIMARY, N1), K = P.filter(t => t.code === '2449');
  md.push('## 1. 第二輪主規則（看結果前就決定）', '', '`' + name(PRIMARY) + '`；還沒賣第一批前，收盤跌破 進場價−2.5ATR 全賣；第一批賣掉後，剩下一半停損拉到成本', '', HEAD,
    row('33 檔合計 全期間', stats(P)), row('33 檔 前段 2004～2014', stats(P.filter(t => t.t < SPLIT))), row('33 檔 後段 2015～2026', stats(P.filter(t => t.t >= SPLIT))),
    row('33 檔 最近 3 年', stats(P.filter(t => t.t >= R3))), row('33 檔 手續費 2.8 折', stats(runAll(PRIMARY, N28))),
    row('京元 全期間', stats(K)), row('京元 前段', stats(K.filter(t => t.t < SPLIT))), row('京元 後段', stats(K.filter(t => t.t >= SPLIT))), row('京元 最近 3 年', stats(K.filter(t => t.t >= R3))), '');
  const perPos = XS.map(X => stats(P.filter(t => t.code === X.code))).filter(s => s.n);
  md.push(`各檔每筆平均為正：${perPos.filter(s => s.avg > 0).length} / ${perPos.length} 檔；勝率中位數 ${f1(perPos.map(s => s.win).sort((a, b) => a - b)[perPos.length >> 1])}%`, '');

  // ---- 網格 ----
  const G = [];
  for (const entry of Object.keys(ENTRIES)) for (const timing of ['open', 'close']) for (const mkt of [false, true])
    for (const t1 of [0, 1, 1.5, 2.5]) for (const [trail, ttExit] of [[0, true], [3, true], [3, false], [5, true]])
      G.push({ entry, timing, mkt, t1, trail, ttExit, init: 2.5, maxDays: 60 });
  const rows = G.map(c => { const tr = runAll(c, N1); return { c, a: stats(tr), i: stats(tr.filter(t => t.t < SPLIT)), o: stats(tr.filter(t => t.t >= SPLIT)), r3: stats(tr.filter(t => t.t >= R3)), k: stats(tr.filter(t => t.code === '2449')) }; });
  const pct = (a, f) => (a.filter(f).length / Math.max(1, a.length) * 100).toFixed(0) + '%';
  md.push(`## 2. 參數地圖（${G.length} 組，33 檔合計）`, '',
    `- 每筆平均為正：${pct(rows, r => r.a.avg > 0)}；前段、後段都為正：${pct(rows, r => r.i.avg > 0 && r.o.avg > 0)}；勝率 ≥ 55% 且每筆 > +0.5%：${pct(rows, r => r.a.win >= 55 && r.a.avg > 0.5)}`, '');
  const group = (key, vals, lab) => {
    md.push(`### 依「${lab}」分組（中位數）`, '', '| 選項 | 勝率 | 每筆平均 | 後段每筆 | 最近3年每筆 | 京元每筆 | 第一批達成率 |', '|---|---|---|---|---|---|---|');
    const med = a => { const v = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); return v[v.length >> 1]; };
    for (const v of vals) { const s = rows.filter(r => JSON.stringify(key(r.c)) === JSON.stringify(v)); md.push(`| ${String(v)} | ${f1(med(s.map(r => r.a.win)))}% | ${sg(med(s.map(r => r.a.avg)))}% | ${sg(med(s.map(r => r.o.avg)))}% | ${sg(med(s.map(r => r.r3.avg)))}% | ${sg(med(s.map(r => r.k.avg)))}% | ${f1(med(s.map(r => r.a.t1hit)))}% |`); }
    md.push('');
  };
  group(c => c.entry, Object.keys(ENTRIES), '進場');
  group(c => c.timing, ['open', 'close'], '進場時間');
  group(c => c.mkt, [false, true], '大盤 TT 多才做');
  group(c => c.t1, [0, 1, 1.5, 2.5], '第一批停利(ATR倍數，0=不分批)');
  group(c => [c.trail, c.ttExit], [[0, true], [3, true], [3, false], [5, true]], '剩下那批怎麼出（移動停利倍數, TT翻空出）');
  // 全部列出前 25（依後段 t 值排序；前段也要為正）
  const best = rows.filter(r => r.i.avg > 0 && r.o.avg > 0).sort((a, b) => (b.o.t + b.i.t) - (a.o.t + a.i.t)).slice(0, 25);
  md.push('### 前段和後段都賺錢、t 值最高的 25 組', '', '| 組合 | 全期 筆數/勝率/每筆/PF | 後段 每筆 | 最近3年 每筆 | 京元 筆數/勝率/每筆 |', '|---|---|---|---|---|');
  for (const r of best) md.push(`| ${name(r.c)} | ${r.a.n} / ${f1(r.a.win)}% / ${sg(r.a.avg)}% / ${pfs(r.a)} | ${sg(r.o.avg)}% | ${sg(r.r3.avg)}% | ${r.k.n} / ${f1(r.k.win)}% / ${sg(r.k.avg)}% |`);
  md.push('');

  // ---- 帳戶模擬（主規則與幾個重要變化） ----
  md.push('## 3. 帳戶模擬（每筆冒 1% 風險、單筆最多 20% 資金、33 檔一起做，資金不夠就不接）', '', '| 方法 | 期間 | 接的筆數 | 跳過 | 期末資產倍數 | 最大回落 | 每月平均 | 賺錢月份比例 | 年化 |', '|---|---|---|---|---|---|---|---|---|');
  const accRow = (lab, tr, from, to) => {
    const t = tr.filter(x => x.t >= from && x.t < to).sort((a, b) => a.t - b.t);
    const a = account(t); const m = [...a.months.values()];
    const yrs = (to - from) / (365.25 * 86400e3);
    md.push(`| ${lab} | ${ymd(from).slice(0, 4)}～${ymd(Math.min(to, Date.now())).slice(0, 4)} | ${a.taken} | ${a.skipped} | ${a.eq.toFixed(2)} | ${f1(a.dd)}% | ${sg(m.reduce((s, x) => s + x, 0) / Math.max(1, yrs * 12) * 100)}% | ${pct(m, x => x > 0)} | ${sg((Math.pow(a.eq, 1 / yrs) - 1) * 100)}% |`);
  };
  const NOW = Date.now() + 86400e3;
  const ttOnly = { entry: 'TT剛翻多', timing: 'open', mkt: false, t1: 0, trail: 0, ttExit: true, init: 2.5, maxDays: 9999 };
  const ttPlain = runAll({ ...ttOnly, init: 99 }, N1);
  for (const [lab, tr] of [['第二輪主規則', P], ['主規則＋大盤TT多', runAll({ ...PRIMARY, mkt: true }, N1)], ['對照：純 TT 翻多買翻空賣', ttPlain]]) {
    accRow(lab, tr, Date.UTC(2004, 0, 1), NOW); accRow(lab, tr, SPLIT, NOW); accRow(lab, tr, R3, NOW);
  }
  md.push('');
  // 主規則逐年（33 檔）
  const yrs = [...new Set(P.map(t => yearOf(t.t)))].sort();
  md.push('### 主規則逐年（33 檔合計）', '', '| 年 | 筆數 | 勝率 | 每筆平均 | 第一批達成率 |', '|---|---|---|---|---|');
  for (const y of yrs) { const s = stats(P.filter(t => yearOf(t.t) === y)); md.push(`| ${y} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${f1(s.t1hit)}% |`); }
  md.push('');
  // 各檔
  md.push('### 主規則各檔', '', '| 股票 | 筆數 | 勝率 | 每筆平均 | 獲利因子 | 後段每筆 |', '|---|---|---|---|---|---|');
  for (const X of XS) { const t = P.filter(x => x.code === X.code), s = stats(t), o = stats(t.filter(x => x.t >= SPLIT)); md.push(`| ${X.name} | ${s.n || 0} | ${s.n ? f1(s.win) + '%' : '-'} | ${s.n ? sg(s.avg) + '%' : '-'} | ${s.n ? pfs(s) : '-'} | ${o.n ? sg(o.avg) + '%' : '-'} |`); }
  md.push('');
  // 京元交易明細（最近 15 筆）＋目前狀態
  md.push('## 4. 京元最近 15 筆（主規則）', '', '| 進場日 | 進場價(還原) | 出場日 | 淨報酬 | 第一批 | 天數 | 出場原因 |', '|---|---|---|---|---|---|---|');
  for (const t of K.slice(-15)) md.push(`| ${ymd(t.t)} | ${t.P.toFixed(1)} | ${ymd(t.tx)} | ${sg(t.r * 100)}% | ${t.half ? '第 ' + t.d1 + ' 天賣' : '沒到'} | ${t.days} | ${t.why} |`);
  const KX = XS.find(X => X.code === '2449'), L = KX.bars.length - 1;
  md.push('', `京元 ${ymd(KX.bars[L].t)}：收 ${KX.bars[L].rawC}、日線TT ${KX.trend[L] > 0 ? '多' : '空'}、RSI2 ${f1(KX.rsi2[L])}、ATR14 ${f1(KX.atr14[L])}`, '');
  const now = XS.map(X => { const j = X.bars.length - 1; return `${X.name} TT${X.trend[j] > 0 ? '多' : '空'} RSI2 ${f1(X.rsi2[j])}${entryFn(PRIMARY)(X, j) ? ' ← 有訊號' : ''}`; });
  md.push('今天各檔狀態：' + now.join('；'), '');
  fs.writeFileSync(path.join(OUT, 'summary2.md'), md.join('\n'));
  console.log(md.join('\n'));
}
module.exports = { sim, stats, ENTRIES, account, mkNet, row, HEAD, name, pfs };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
