/*
 * 高勝率「趨勢中回檔、短抱 1～5 天」方法研究（只在 GitHub 主機上跑，不改戰情室）
 * ------------------------------------------------------------
 * 想法：日線 Target Trend 是多的時候（大方向向上），等股價短線被殺到超賣（RSI(2) 很低）
 *       才進場，等它彈回 5 日均線上方就走。這類「順勢買回檔」的方法，勝率通常比追突破高。
 *
 * 為了避免「挑參數挑到剛好賺錢」（過度擬合）：
 *   1. 先寫死一個「主規則」（看結果之前就決定），結果照實報。
 *   2. 京元電子分成前段（2004～2014，訓練）和後段（2015～2026，驗證）。
 *   3. 換幾千組參數看結果是不是一大片都賺（穩健），還是只有少數幾組賺（運氣）。
 *   4. 逐年前推（walk-forward）：每年只用「之前的資料」挑最好的參數，拿去做下一年。
 *   5. 規則凍結後，拿去跑其他 30 檔沒調過參數的股票。
 * 成本：買賣各 0.1425% 手續費＋賣出 0.3% 證交稅（一來一回約 0.585%）
 * 資料：Yahoo 日線（用還原權值收盤把開高低收一起還原，避免除權息假跌）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');

const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const yearOf = ms => new Date(ms + TW).getUTCFullYear();
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const FEE = 0.001425, TAX = 0.003;
const net = (P, x) => (x * (1 - FEE - TAX)) / (P * (1 + FEE)) - 1;

async function getJson(url, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }
async function yahooDaily(sym) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}&includePrePost=false&events=div,split`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const adj = (r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose) || null;
  const bars = [];
  r.timestamp.forEach((ts, i) => {
    let o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return;
    const f = adj && adj[i] ? adj[i] / c : 1;
    o *= f; h *= f; l *= f; c *= f;
    h = Math.max(h, o, c); l = Math.min(l, o, c);
    const t = dayOf(ts * 1000);
    const p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, rawC: q.close[i] });
  });
  // 拿掉明顯壞掉的 K 棒（一天漲跌超過 ±11%，台股有 10% 漲跌幅限制；2015-06 前是 7%）
  return bars.filter((b, i) => i === 0 || Math.abs(b.c / bars[i - 1].c - 1) < 0.11);
}

// ---------- 指標 ----------
function ttTrend(bars) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), 10), sl = TT.sma(bars.map(b => b.l), 10);
  const up = [], dn = [], trend = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    up[i] = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null;
    dn[i] = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
  }
  for (let i = 1; i < n; i++) {
    const c = bars[i].c, pc = bars[i - 1].c;
    const cu = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
    const cd = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
    trend[i] = cu ? 1 : cd ? -1 : trend[i - 1];
  }
  return trend;
}
function rsi(bars, n) {
  const out = new Array(bars.length).fill(null);
  let ag = 0, al = 0;
  for (let i = 1; i < bars.length; i++) {
    const ch = bars[i].c - bars[i - 1].c, g = Math.max(ch, 0), l = Math.max(-ch, 0);
    if (i <= n) { ag += g / n; al += l / n; if (i === n) out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
  }
  return out;
}
function willR(bars, n) {
  const out = new Array(bars.length).fill(null);
  for (let i = n - 1; i < bars.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - n + 1; k <= i; k++) { if (bars[k].h > hi) hi = bars[k].h; if (bars[k].l < lo) lo = bars[k].l; }
    out[i] = hi === lo ? -50 : 100 * (bars[i].c - hi) / (hi - lo);
  }
  return out;
}
function prep(bars) {
  const c = bars.map(b => b.c);
  return {
    bars, trend: ttTrend(bars), rsi2: rsi(bars, 2), rsi3: rsi(bars, 3), wr10: willR(bars, 10), wr21: willR(bars, 21),
    sma5: TT.sma(c, 5), sma10: TT.sma(c, 10), sma60: TT.sma(c, 60), sma200: TT.sma(c, 200), atr14: TT.atr(bars, 14),
  };
}

// ---------- 規則零件 ----------
const SETUPS = {};
for (const th of [5, 10, 15, 20, 25]) SETUPS[`RSI2<${th}`] = (X, i) => X.rsi2[i] != null && X.rsi2[i] < th;
for (const th of [10, 20]) SETUPS[`RSI3<${th}`] = (X, i) => X.rsi3[i] != null && X.rsi3[i] < th;
for (const n of [2, 3, 4]) SETUPS[`連跌${n}天`] = (X, i) => { if (i < n) return false; for (let k = 0; k < n; k++) if (!(X.bars[i - k].c < X.bars[i - k - 1].c)) return false; return true; };
for (const th of [80, 90, 95]) SETUPS[`%R10<-${th}`] = (X, i) => X.wr10[i] != null && X.wr10[i] < -th;
SETUPS['%R21離開超賣(耗盡▲)'] = (X, i) => X.wr21[i] != null && X.wr21[i - 1] != null && X.wr21[i - 1] <= -80 && X.wr21[i] > -80;

const FILTERS = {
  '不過濾': () => true,
  '日線TT多': (X, i) => X.trend[i] === 1,
  '收盤>200日線': (X, i) => X.sma200[i] != null && X.bars[i].c > X.sma200[i],
  '60日線上揚且價在上': (X, i) => X.sma60[i] != null && X.sma60[i - 5] != null && X.sma60[i] > X.sma60[i - 5] && X.bars[i].c > X.sma60[i],
  '日線TT多＋大盤TT多': (X, i) => X.trend[i] === 1 && X.mkt && X.mkt(i) === 1,
};
const EXITS = {
  '收盤站上5日線': (X, k, P) => X.bars[k].c > X.sma5[k],
  '收盤高過前一天最高': (X, k, P) => X.bars[k].c > X.bars[k - 1].h,
  '第一個賺錢的收盤': (X, k, P) => net(P, X.bars[k].c) > 0,
  'RSI2>70': (X, k, P) => X.rsi2[k] > 70,
  '只看天數': () => false,
};

/**
 * 只做多，一次最多一筆
 * cfg: {setup, filter, entry:'open'|'close', exit, maxDays, stopATR (0=不設), exitAt:'close'|'open'}
 * 停損用「收盤價」判斷（照 exit-rules：不看盤中碰到），出場價＝當天收盤（或隔天開盤）
 */
function simulate(X, cfg, start, end) {
  const B = X.bars, tr = [];
  const S = SETUPS[cfg.setup], F = FILTERS[cfg.filter], E = EXITS[cfg.exit];
  end = end == null ? B.length : end;
  let i = start;
  while (i < end - 1) {
    if (!(S(X, i) && F(X, i))) { i++; continue; }
    const e = cfg.entry === 'close' ? i : i + 1;
    const P = cfg.entry === 'close' ? B[i].c : B[i + 1].o;
    const atr = X.atr14[i];
    const stop = cfg.stopATR ? P - cfg.stopATR * atr : -Infinity;
    let xi = null, x = null, why = '';
    for (let k = cfg.entry === 'close' ? i + 1 : i + 1; k < B.length; k++) {
      const days = k - e + (cfg.entry === 'close' ? 0 : 1);
      let hit = null;
      if (B[k].c < stop) hit = '停損';
      else if (E(X, k, P)) hit = '達標';
      else if (days >= cfg.maxDays) hit = '到期';
      if (hit) {
        if (cfg.exitAt === 'open') { if (k + 1 >= B.length) break; xi = k + 1; x = B[k + 1].o; } else { xi = k; x = B[k].c; }
        why = hit; break;
      }
    }
    if (xi == null) break;   // 最後一筆還沒出場，不算
    tr.push({ t: B[e].t, tx: B[xi].t, P, x, r: net(P, x), days: xi - e + (cfg.entry === 'close' ? 0 : 1), why, risk: cfg.stopATR ? cfg.stopATR * atr / P : 2.5 * atr / P });
    i = xi + (cfg.exitAt === 'open' ? 0 : 1);
  }
  return tr;
}
function stats(tr) {
  if (!tr.length) return { n: 0 };
  const w = tr.filter(t => t.r > 0), l = tr.filter(t => t.r <= 0);
  let eq = 1, pk = 1, dd = 0;
  for (const t of tr) { eq *= 1 + t.r; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1); }
  const gw = w.reduce((s, t) => s + t.r, 0), gl = -l.reduce((s, t) => s + t.r, 0);
  const avg = tr.reduce((s, t) => s + t.r, 0) / tr.length;
  const sd = Math.sqrt(tr.reduce((s, t) => s + (t.r - avg) ** 2, 0) / Math.max(1, tr.length - 1));
  return { n: tr.length, win: w.length / tr.length * 100, avg: avg * 100, pf: gl > 0 ? gw / gl : Infinity, total: (eq - 1) * 100, dd: dd * 100,
    hold: tr.reduce((s, t) => s + t.days, 0) / tr.length, aw: w.length ? gw / w.length * 100 : 0, al: l.length ? -gl / l.length * 100 : 0,
    worst: Math.min(...tr.map(t => t.r)) * 100, t: sd > 0 ? avg / (sd / Math.sqrt(tr.length)) : 0 };
}
// 帳戶模擬：每筆冒 1% 風險（停損距離＝risk），單筆最多用 25% 資金
function account(tr, riskPct = 0.01, cap = 0.25) {
  let eq = 1, pk = 1, dd = 0;
  for (const t of tr) { const w = Math.min(cap, riskPct / Math.max(t.risk, 1e-4)); eq *= 1 + w * t.r; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1); }
  return { total: (eq - 1) * 100, dd: dd * 100 };
}
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
const pfs = s => s.pf === Infinity ? '∞' : s.pf.toFixed(2);
const HEAD = '| 方法 | 筆數 | 勝率 | 每筆平均(淨) | 獲利因子 | 平均賺/平均賠 | 最慘一筆 | 累積(複利) | 最大回落 | 平均抱(天) | t值 |\n|---|---|---|---|---|---|---|---|---|---|---|';
const row = (label, s) => s.n ? `| ${label} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${pfs(s)} | ${sg(s.aw)} / ${sg(s.al)} | ${sg(s.worst)}% | ${sg(s.total)}% | ${f1(s.dd)}% | ${f1(s.hold)} | ${s.t.toFixed(1)} |` : `| ${label} | 0 | - | - | - | - | - | - | - | - | - |`;

// 看結果前就決定好的主規則
const PRIMARY = { setup: 'RSI2<10', filter: '日線TT多', entry: 'open', exit: '收盤站上5日線', maxDays: 5, stopATR: 2.5, exitAt: 'close' };
const cfgName = c => `${c.filter}・${c.setup}・${c.entry === 'open' ? '隔天開盤買' : '當天收盤買'}・${c.exit}・最多${c.maxDays}天・${c.stopATR ? '收盤破' + c.stopATR + 'ATR停損' : '不設停損'}${c.exitAt === 'open' ? '・隔天開盤賣' : ''}`;

function grid() {
  const out = [];
  for (const setup of Object.keys(SETUPS)) for (const filter of Object.keys(FILTERS)) for (const entry of ['open', 'close'])
    for (const exit of Object.keys(EXITS)) for (const maxDays of [3, 5, 8]) for (const stopATR of [0, 2, 3])
      out.push({ setup, filter, entry, exit, maxDays, stopATR, exitAt: 'close' });
  return out;
}

const BASKET = [
  ['2330', '台積電'], ['2317', '鴻海'], ['2454', '聯發科'], ['2303', '聯電'], ['2308', '台達電'], ['2382', '廣達'], ['2412', '中華電'],
  ['2881', '富邦金'], ['2882', '國泰金'], ['2891', '中信金'], ['2344', '華邦電'], ['2408', '南亞科'], ['3037', '欣興'], ['2327', '國巨'],
  ['2379', '瑞昱'], ['3034', '聯詠'], ['2357', '華碩'], ['2376', '技嘉'], ['3231', '緯創'], ['2603', '長榮'], ['1301', '台塑'],
  ['2002', '中鋼'], ['2337', '旺宏'], ['6239', '力成'], ['3008', '大立光'], ['2474', '可成'], ['2472', '立隆電'], ['2301', '光寶科'],
  ['2356', '英業達'], ['3711', '日月光投控'], ['2324', '仁寶'], ['1101', '台泥'],
];

async function main() {
  const md = [`# 高勝率方法研究：京元電子（2449）  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const res = {};
  const D = await yahooDaily('2449.TW');
  let M = [];
  try { M = await yahooDaily('^TWII'); } catch (e) { console.log('加權指數抓不到', e.message); }
  const mTrend = ttTrend(M), mIdx = new Map(M.map((b, i) => [b.t, i]));
  const attach = X => { X.mkt = i => { const j = mIdx.get(X.bars[i].t); return j == null ? 0 : mTrend[j]; }; return X; };
  const X = attach(prep(D));
  const start = Math.max(420, D.findIndex(b => yearOf(b.t) >= 2004));
  const split = D.findIndex(b => yearOf(b.t) >= 2015);
  md.push(`資料：Yahoo 日線 ${D.length} 根（${ymd(D[0].t)} ～ ${ymd(D[D.length - 1].t)}），測試從 ${ymd(D[start].t)} 開始；加權指數 ${M.length} 根`, '');
  md.push(`最後一根：${ymd(D[D.length - 1].t)} 收 ${D[D.length - 1].rawC}，RSI2 ${f1(X.rsi2[D.length - 1])}，5日線 ${f1(X.sma5[D.length - 1])}，日線TT ${X.trend[D.length - 1] > 0 ? '多' : '空'}`, '');

  // ---- 1. 主規則 ----
  const P = simulate(X, PRIMARY, start);
  const Pin = P.filter(t => t.t < D[split].t), Pout = P.filter(t => t.t >= D[split].t);
  md.push('## 1. 主規則（看結果前就決定）', '', '`' + cfgName(PRIMARY) + '`', '', HEAD,
    row('全期間 2004～2026', stats(P)), row('前段 2004～2014（訓練）', stats(Pin)), row('後段 2015～2026（驗證）', stats(Pout)),
    row('最近 3 年 2023-09～', stats(P.filter(t => t.t >= Date.UTC(2023, 8, 1)))), '');
  const acc = account(P);
  md.push(`帳戶模擬（每筆冒 1% 風險、單筆最多 25% 資金、只做京元一檔）：累積 ${sg(acc.total)}%，最大回落 ${f1(acc.dd)}%`, '');
  md.push('出場原因：' + ['達標', '停損', '到期'].map(w => { const t = P.filter(x => x.why === w); return `${w} ${t.length} 筆（平均 ${sg(t.reduce((s, x) => s + x.r, 0) / Math.max(1, t.length) * 100)}%）`; }).join('、'), '');
  // 逐年
  const years = [...new Set(D.slice(start).map(b => yearOf(b.t)))];
  md.push('### 主規則逐年', '', '| 年 | 筆數 | 勝率 | 每筆平均 | 當年京元漲跌 |', '|---|---|---|---|---|');
  for (const y of years) {
    const t = P.filter(x => yearOf(x.t) === y), s = stats(t), yb = D.filter(b => yearOf(b.t) === y);
    md.push(`| ${y} | ${s.n || 0} | ${s.n ? f1(s.win) + '%' : '-'} | ${s.n ? sg(s.avg) + '%' : '-'} | ${sg((yb[yb.length - 1].c / yb[0].o - 1) * 100)}% |`);
  }
  md.push('');
  // 主規則的變化（一次只改一個零件）
  md.push('### 主規則一次改一個零件（看是不是剛好挑到最好的）', '', HEAD);
  const variants = [
    ['主規則', {}], ['改成當天收盤買', { entry: 'close' }], ['改成隔天開盤賣', { exitAt: 'open' }],
    ['濾網改 收盤>200日線', { filter: '收盤>200日線' }], ['濾網改 60日線上揚', { filter: '60日線上揚且價在上' }], ['不過濾', { filter: '不過濾' }],
    ['濾網加 大盤TT多', { filter: '日線TT多＋大盤TT多' }],
    ['RSI2<5', { setup: 'RSI2<5' }], ['RSI2<15', { setup: 'RSI2<15' }], ['RSI2<20', { setup: 'RSI2<20' }], ['連跌3天', { setup: '連跌3天' }], ['%R10<-90', { setup: '%R10<-90' }],
    ['你的耗盡▲(%R21離開超賣)', { setup: '%R21離開超賣(耗盡▲)' }],
    ['出場改 收盤高過前天高', { exit: '收盤高過前一天最高' }], ['出場改 第一個賺錢收盤', { exit: '第一個賺錢的收盤' }], ['出場改 RSI2>70', { exit: 'RSI2>70' }],
    ['最多 3 天', { maxDays: 3 }], ['最多 8 天', { maxDays: 8 }], ['不設停損', { stopATR: 0 }], ['停損 2ATR', { stopATR: 2 }], ['停損 3ATR', { stopATR: 3 }],
  ];
  res.variants = {};
  for (const [lab, ch] of variants) { const s = stats(simulate(X, { ...PRIMARY, ...ch }, start)); res.variants[lab] = s; md.push(row(lab, s)); }
  md.push('');

  // ---- 2. 對照組 ----
  const ttTr = []; { let pos = 0, Pp = 0, e = 0; for (let i = start; i < D.length - 1; i++) { if (pos && X.trend[i] !== 1) { ttTr.push({ t: D[e].t, r: net(Pp, D[i + 1].o), days: i + 1 - e }); pos = 0; } if (!pos && X.trend[i] === 1 && X.trend[i - 1] !== 1) { pos = 1; e = i + 1; Pp = D[e].o; } } }
  // 你現在的習慣：日線 TT 多時，任何一天收紅 K 就買，抱 3 天（用來對照「隨便買」）
  const anyDay = simulate(X, { setup: 'RSI2<25', filter: '日線TT多', entry: 'open', exit: '只看天數', maxDays: 3, stopATR: 0, exitAt: 'close' }, start);
  md.push('## 2. 對照組', '', HEAD, row('日線 TT 翻多買、翻空賣', stats(ttTr)), row('日線TT多＋RSI2<25・固定抱3天（不挑出場）', stats(anyDay)),
    `| 買進持有 2004～ | 1 | - | ${sg(net(D[start + 1].o, D[D.length - 1].c) * 100)}% | - | - | - | - | - | - | - |`, '');

  // ---- 3. 參數地圖 ----
  const G = grid();
  const gIn = [], gOut = [], gAll = [];
  for (const c of G) {
    const tr = simulate(X, c, start);
    const a = stats(tr), si = stats(tr.filter(t => t.t < D[split].t)), so = stats(tr.filter(t => t.t >= D[split].t));
    gAll.push({ c, a, si, so });
  }
  const ok = gAll.filter(g => g.a.n >= 30);
  const pct = (arr, f) => (arr.filter(f).length / Math.max(1, arr.length) * 100).toFixed(0) + '%';
  md.push('## 3. 參數地圖（' + G.length + ' 組，至少 30 筆的有 ' + ok.length + ' 組）', '',
    `- 每筆平均是正的：${pct(ok, g => g.a.avg > 0)}；勝率 ≥ 60%：${pct(ok, g => g.a.win >= 60)}；獲利因子 ≥ 1.3：${pct(ok, g => g.a.pf >= 1.3)}`,
    `- 前段賺錢的組合裡，後段也賺錢的比例：${pct(ok.filter(g => g.si.n >= 15 && g.si.avg > 0), g => g.so.n >= 10 && g.so.avg > 0)}（前段虧的組合，後段賺的比例 ${pct(ok.filter(g => g.si.n >= 15 && g.si.avg <= 0), g => g.so.n >= 10 && g.so.avg > 0)}）`, '');
  // 依各零件平均
  const byPart = (key, names) => {
    md.push(`### 依「${key}」分組（至少 30 筆的組合，中位數）`, '', '| 選項 | 組合數 | 勝率中位數 | 每筆平均中位數 | 後段每筆平均中位數 | 每筆為正比例 |', '|---|---|---|---|---|---|');
    for (const nm of names) {
      const s = ok.filter(g => String(g.c[key]) === String(nm)); if (!s.length) continue;
      const med = a => { const v = a.slice().sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
      md.push(`| ${nm} | ${s.length} | ${f1(med(s.map(g => g.a.win)))}% | ${sg(med(s.map(g => g.a.avg)))}% | ${sg(med(s.filter(g => g.so.n).map(g => g.so.avg)))}% | ${pct(s, g => g.a.avg > 0)} |`);
    }
    md.push('');
  };
  byPart('filter', Object.keys(FILTERS)); byPart('setup', Object.keys(SETUPS)); byPart('exit', Object.keys(EXITS));
  byPart('entry', ['open', 'close']); byPart('maxDays', [3, 5, 8]); byPart('stopATR', [0, 2, 3]);
  // 前段挑最好的 10 組，後段表現
  const score = s => s.n >= 15 ? s.avg * Math.sqrt(s.n) : -1e9;
  const top = gAll.filter(g => g.si.n >= 15).sort((a, b) => score(b.si) - score(a.si)).slice(0, 10);
  md.push('### 只看前段挑出的最好 10 組，到後段的表現', '', '| 組合 | 前段 筆數/勝率/每筆 | 後段 筆數/勝率/每筆 |', '|---|---|---|');
  for (const g of top) md.push(`| ${cfgName(g.c)} | ${g.si.n} / ${f1(g.si.win)}% / ${sg(g.si.avg)}% | ${g.so.n || 0} / ${g.so.n ? f1(g.so.win) + '%' : '-'} / ${g.so.n ? sg(g.so.avg) + '%' : '-'} |`);
  md.push('');

  // ---- 4. 逐年前推 ----
  const wf = [];
  const wfRows = [];
  for (const y of years.filter(y => y >= 2010)) {
    const yStart = D.findIndex(b => yearOf(b.t) >= y), yEnd = D.findIndex(b => yearOf(b.t) > y);
    let best = null, bs = -1e9;
    for (const c of G) { const s = stats(simulate(X, c, start, yStart)); const sc = score(s); if (sc > bs) { bs = sc; best = c; } }
    const tr = simulate(X, best, yStart, yEnd < 0 ? D.length : yEnd);
    wf.push(...tr);
    const s = stats(tr);
    wfRows.push(`| ${y} | ${cfgName(best)} | ${s.n || 0} | ${s.n ? f1(s.win) + '%' : '-'} | ${s.n ? sg(s.avg) + '%' : '-'} |`);
  }
  md.push('## 4. 逐年前推（每年只用以前的資料挑參數，再拿去做那一年）', '', HEAD, row('前推合計 2010～2026', stats(wf)), row('同期主規則', stats(P.filter(t => yearOf(t.t) >= 2010))), '',
    '| 年 | 當年用的組合 | 筆數 | 勝率 | 每筆 |', '|---|---|---|---|---|', ...wfRows, '');

  // ---- 5. 其他股票 ----
  md.push('## 5. 主規則凍結後，拿去跑其他股票（完全沒調參數）', '', '| 股票 | 筆數 | 勝率 | 每筆平均 | 獲利因子 | 後段(2015~)每筆 | 同期 TT 翻多每筆 |', '|---|---|---|---|---|---|---|');
  const pooled = [], pooledOut = [], pooledTT = [];
  let posCnt = 0, cnt = 0;
  const altPool = { '當天收盤買': [], '不過濾': [], '收盤>200日線': [], '不設停損': [], '你的耗盡▲': [] };
  for (const [code, name] of BASKET) {
    let B;
    try { B = await yahooDaily(code + '.TW'); } catch (e) { md.push(`| ${name} | 抓不到 | | | | | |`); continue; }
    if (B.length < 1500) continue;
    const Y = attach(prep(B));
    const st = Math.max(420, B.findIndex(b => yearOf(b.t) >= 2004));
    const tr = simulate(Y, PRIMARY, st);
    const sp = B.findIndex(b => yearOf(b.t) >= 2015);
    const s = stats(tr), so = stats(tr.filter(t => t.t >= B[sp].t));
    const tt = []; { let pos = 0, Pp = 0, e = 0; for (let i = st; i < B.length - 1; i++) { if (pos && Y.trend[i] !== 1) { tt.push({ t: B[e].t, r: net(Pp, B[i + 1].o), days: i + 1 - e }); pos = 0; } if (!pos && Y.trend[i] === 1 && Y.trend[i - 1] !== 1) { pos = 1; e = i + 1; Pp = B[e].o; } } }
    pooled.push(...tr); pooledOut.push(...tr.filter(t => t.t >= B[sp].t)); pooledTT.push(...tt);
    altPool['當天收盤買'].push(...simulate(Y, { ...PRIMARY, entry: 'close' }, st));
    altPool['不過濾'].push(...simulate(Y, { ...PRIMARY, filter: '不過濾' }, st));
    altPool['收盤>200日線'].push(...simulate(Y, { ...PRIMARY, filter: '收盤>200日線' }, st));
    altPool['不設停損'].push(...simulate(Y, { ...PRIMARY, stopATR: 0 }, st));
    altPool['你的耗盡▲'].push(...simulate(Y, { ...PRIMARY, setup: '%R21離開超賣(耗盡▲)' }, st));
    cnt++; if (s.n && s.avg > 0) posCnt++;
    const stt = stats(tt);
    md.push(`| ${name} | ${s.n || 0} | ${s.n ? f1(s.win) + '%' : '-'} | ${s.n ? sg(s.avg) + '%' : '-'} | ${s.n ? pfs(s) : '-'} | ${so.n ? sg(so.avg) + '%' : '-'} | ${stt.n ? sg(stt.avg) + '%' : '-'} |`);
    await sleep(300);
  }
  md.push('', `${cnt} 檔裡，主規則每筆平均為正的有 ${posCnt} 檔`, '', HEAD, row('全部合計', stats(pooled)), row('全部合計，只看 2015～', stats(pooledOut)),
    row('全部合計，最近 3 年 2023-09～', stats(pooled.filter(t => t.t >= Date.UTC(2023, 8, 1)))), row('對照：同一批 TT 翻多買翻空賣', stats(pooledTT)), '');
  md.push('### 其他股票合計：主規則改一個零件', '', HEAD, ...Object.entries(altPool).map(([k, v]) => row(k, stats(v))), '');
  res.primary = stats(P); res.pooled = stats(pooled);

  // ---- 6. 最近的訊號 ----
  md.push('## 6. 京元最近 12 筆主規則交易', '', '| 進場日 | 進場價 | 出場日 | 出場價 | 淨報酬 | 天數 | 原因 |', '|---|---|---|---|---|---|---|');
  for (const t of P.slice(-12)) md.push(`| ${ymd(t.t)} | ${t.P.toFixed(1)} | ${ymd(t.tx)} | ${t.x.toFixed(1)} | ${sg(t.r * 100)}% | ${t.days} | ${t.why} |`);
  const L = D.length - 1;
  md.push('', `今天（${ymd(D[L].t)}）有沒有訊號：RSI2 ${f1(X.rsi2[L])}、日線TT ${X.trend[L] > 0 ? '多' : '空'} → ${PRIMARY && SETUPS[PRIMARY.setup](X, L) && FILTERS[PRIMARY.filter](X, L) ? '有，明天開盤買' : '沒有'}`, '');

  fs.writeFileSync(path.join(OUT, 'summary.md'), md.join('\n'));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(res, null, 1));
  console.log(md.join('\n'));
}
module.exports = { yahooDaily, prep, ymd, yearOf, sleep, f1, sg, BASKET, ttTrend };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
