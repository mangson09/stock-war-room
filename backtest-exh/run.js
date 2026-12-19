/*
 * 京元電子（2449）「空方耗盡／多方耗盡」進場回測（不改戰情室，只在 GitHub 主機上跑）
 * ------------------------------------------------------------
 * 耗盡符號 = TradingView 公開指標「%R Trend Exhaustion [upslidedown]」的預設算法：
 *   短 %R = Williams %R(21)，長 %R = Williams %R(112)，門檻 20
 *   超賣 = 短、長 %R 都 ≤ −80；超買 = 短、長 %R 都 ≥ −20
 *   空方耗盡（▲）= 上一根還在超賣、這一根離開超賣 → 做多
 *   多方耗盡（▼）= 上一根還在超買、這一根離開超買 → 做空
 * 訊號 K 棒收完才知道，所以一律「下一根開盤」進場（沒有偷看未來）。
 *
 * 出場方式（每種都分別算）：
 *   固定持有 N 根 K 棒、反向耗盡符號出場、停損（進場前 10 根最低/最高）＋停利 2 倍風險（最多 20 根）
 * 濾網：全部訊號 vs 只做順著日線 Target Trend 的（日線多才做多、日線空才做空；1 小時用前一天的日線）
 * 對照：Target Trend 翻多翻空（同週期）、買進持有
 * 成本：買賣各 0.1425% 手續費＋賣出 0.3% 證交稅；放空另加融券手續費 0.08%
 * 資料：日線 Yahoo（2449.TW 上市以來），失敗改富果；1 小時富果 60 分 K（2023-06 起）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');

const CODE = '2449', NAME = '京元電子';
const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3, DAY = 86400e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const ymdh = ms => new Date(ms + TW).toISOString().slice(0, 16).replace('T', ' ');
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const FEE = 0.001425, TAX = 0.003, BORROW = 0.0008;

async function getJson(url, headers = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }

async function yahooDaily(sym) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}&includePrePost=false`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0];
  const bars = [];
  r.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null || o <= 0) return;
    const t = dayOf(ts * 1000);
    const p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c });
  });
  return bars;
}
let lastF = 0;
async function fugle(tf, from, to) {
  const rows = [];
  for (let a = from; a <= to;) {
    const b = Math.min(to, a + 300 * DAY);
    const u = `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${CODE}?timeframe=${tf}&from=${ymd(a)}&to=${ymd(b)}`;
    const w = lastF + 1100 - Date.now(); if (w > 0) await sleep(w); lastF = Date.now();
    try { const j = await getJson(u, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); } catch (e) { console.log('富果', tf, ymd(a), e.message); }
    a = b + DAY;
  }
  const seen = new Set();
  return rows.map(d => ({ t: tf === 'D' ? dayOf(Date.parse(d.date)) : Date.parse(d.date), o: d.open, h: d.high, l: d.low, c: d.close }))
    .filter(b => b.o > 0 && !seen.has(b.t) && seen.add(b.t)).sort((x, y) => x.t - y.t);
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
function willR(bars, n) {
  const out = new Array(bars.length).fill(null);
  for (let i = n - 1; i < bars.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - n + 1; k <= i; k++) { if (bars[k].h > hi) hi = bars[k].h; if (bars[k].l < lo) lo = bars[k].l; }
    out[i] = hi === lo ? -50 : 100 * (bars[i].c - hi) / (hi - lo);
  }
  return out;
}
// 回傳每根的訊號：+1 空方耗盡（做多）、−1 多方耗盡（做空）
function exhaustion(bars, sLen = 21, lLen = 112, th = 20) {
  const s = willR(bars, sLen), l = willR(bars, lLen);
  const ob = bars.map((_, i) => s[i] != null && l[i] != null && s[i] >= -th && l[i] >= -th);
  const os = bars.map((_, i) => s[i] != null && l[i] != null && s[i] <= -100 + th && l[i] <= -100 + th);
  return bars.map((_, i) => (i > 0 && os[i - 1] && !os[i]) ? 1 : (i > 0 && ob[i - 1] && !ob[i]) ? -1 : 0);
}

// ---------- 交易模擬 ----------
function net(dir, entry, exit) {
  if (dir > 0) return (exit * (1 - FEE - TAX)) / (entry * (1 + FEE)) - 1;
  return (entry * (1 - FEE - TAX - BORROW)) / (exit * (1 + FEE)) - 1;   // 放空：先賣後買
}
// exit: {type:'hold', n} | {type:'opp', max} | {type:'stop', look, rr, max}
function runExh(bars, sig, filt, exit, start) {
  const trades = [];
  let i = start;
  while (i < bars.length - 1) {
    const d = sig[i];
    if (!d || (filt && filt(i) !== d)) { i++; continue; }
    const e = i + 1, P = bars[e].o;
    let stop = null, tgt = null;
    if (exit.type === 'stop') {
      const w = bars.slice(Math.max(0, i - exit.look + 1), i + 1);
      stop = d > 0 ? Math.min(...w.map(b => b.l)) : Math.max(...w.map(b => b.h));
      const risk = Math.abs(P - stop);
      if (risk <= 0 || (d > 0 ? P <= stop : P >= stop)) { i++; continue; }
      tgt = P + d * exit.rr * risk;
    }
    const max = exit.type === 'hold' ? exit.n : exit.max;
    let x = null, xi = null, why = '';
    for (let k = e; k < bars.length; k++) {
      const b = bars[k];
      if (exit.type === 'stop') {
        const hitS = d > 0 ? b.l <= stop : b.h >= stop;
        const hitT = d > 0 ? b.h >= tgt : b.l <= tgt;
        if (hitS) { x = d > 0 ? Math.min(b.o, stop) : Math.max(b.o, stop); if (k === e) x = d > 0 ? Math.min(b.o, stop) : Math.max(b.o, stop); xi = k; why = '停損'; break; }
        if (hitT) { x = d > 0 ? Math.max(b.o, tgt) : Math.min(b.o, tgt); xi = k; why = '停利'; break; }
      }
      if (exit.type === 'opp' && k > e - 1 && sig[k] === -d && k + 1 < bars.length) { x = bars[k + 1].o; xi = k + 1; why = '反向'; break; }
      if (k - e + 1 >= max) { x = b.c; xi = k; why = '到期'; break; }
    }
    if (x == null) break;   // 還沒出場的最後一筆不算
    trades.push({ dir: d, t: bars[e].t, tx: bars[xi].t, P, x, r: net(d, P, x), bars: xi - e + 1, why });
    i = xi + 1;
  }
  return trades;
}
function runTT(bars, trend, start, both) {
  const trades = [];
  let pos = 0, P = 0, e = 0;
  for (let i = start; i < bars.length - 1; i++) {
    const want = trend[i];
    if (pos !== 0 && want !== pos) { const x = bars[i + 1].o; trades.push({ dir: pos, t: bars[e].t, tx: bars[i + 1].t, P, x, r: net(pos, P, x), bars: i + 1 - e }); pos = 0; }
    if (pos === 0 && want !== 0 && trend[i - 1] !== want && (both || want > 0)) { pos = want; e = i + 1; P = bars[e].o; }
  }
  return trades;
}
function stats(tr) {
  if (!tr.length) return { n: 0 };
  const w = tr.filter(t => t.r > 0), l = tr.filter(t => t.r <= 0);
  let eq = 1, pk = 1, dd = 0;
  for (const t of tr) { eq *= 1 + t.r; pk = Math.max(pk, eq); dd = Math.min(dd, eq / pk - 1); }
  const gw = w.reduce((s, t) => s + t.r, 0), gl = -l.reduce((s, t) => s + t.r, 0);
  return { n: tr.length, win: w.length / tr.length * 100, avg: tr.reduce((s, t) => s + t.r, 0) / tr.length * 100,
    pf: gl > 0 ? gw / gl : Infinity, total: (eq - 1) * 100, dd: dd * 100, hold: tr.reduce((s, t) => s + t.bars, 0) / tr.length };
}
const f1 = x => x == null || !isFinite(x) ? '-' : x.toFixed(1);
const sg = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(2);
function row(label, s) { return s.n ? `| ${label} | ${s.n} | ${f1(s.win)}% | ${sg(s.avg)}% | ${s.pf === Infinity ? '∞' : s.pf.toFixed(2)} | ${sg(s.total)}% | ${f1(s.dd)}% | ${f1(s.hold)} |` : `| ${label} | 0 | - | - | - | - | - | - |`; }
const HEAD = '| 方法 | 筆數 | 勝率 | 每筆平均(淨) | 獲利因子 | 累積報酬(複利) | 最大回落 | 平均持有K棒 |\n|---|---|---|---|---|---|---|---|';

async function main() {
  const md = [`# ${NAME}（${CODE}）耗盡訊號回測  ${new Date().toISOString().slice(0, 16)}Z`, ''];
  const res = {};
  // ---- 資料 ----
  let D = [];
  try { D = await yahooDaily('2449.TW'); md.push(`日線：Yahoo，${D.length} 根，${ymd(D[0].t)} ～ ${ymd(D[D.length - 1].t)}`); }
  catch (e) { console.log('Yahoo 失敗', e.message); }
  if (D.length < 1000 && KEY) { D = await fugle('D', Date.UTC(2010, 0, 1), Date.now()); md.push(`日線：富果，${D.length} 根，${ymd(D[0].t)} ～ ${ymd(D[D.length - 1].t)}`); }
  let H = [];
  if (KEY) H = await fugle('60', Date.UTC(2023, 5, 1), Date.now());
  // 富果 60 分 K 的時間是 K 棒開始時間；台股 13:00 那根只有半小時
  md.push(H.length ? `1 小時：富果，${H.length} 根，${ymdh(H[0].t)} ～ ${ymdh(H[H.length - 1].t)}` : '1 小時：抓不到');
  md.push('');

  const dTrend = ttTrend(D);
  const dIdx = new Map(D.map((b, i) => [b.t, i]));
  const dStart = 420;
  const sets = [
    { key: 'D', name: '日線', bars: D, start: dStart, holds: [5, 10, 20], unit: '天',
      dirAt: i => dTrend[i] },
  ];
  if (H.length > 600) {
    // 1 小時的濾網：用「前一個交易日收盤」的日線 Target Trend（不偷看當天）
    const prevDayTrend = H.map(b => { const d = dayOf(b.t); let j = dIdx.get(d); if (j == null) { j = D.findIndex(x => x.t > d); j = j < 0 ? D.length : j; } return j > 0 ? dTrend[j - 1] : 0; });
    sets.push({ key: 'H', name: '1 小時', bars: H, start: 420, holds: [5, 10, 25], unit: '小時K（約 1／2／5 天）', dirAt: i => prevDayTrend[i] });
  }

  for (const S of sets) {
    const bars = S.bars;
    const sig = exhaustion(bars);
    const trend = ttTrend(bars);
    const nUp = sig.slice(S.start).filter(x => x === 1).length, nDn = sig.slice(S.start).filter(x => x === -1).length;
    md.push(`## ${S.name}`, '', `測試期間 ${ymd(bars[S.start].t)} ～ ${ymd(bars[bars.length - 1].t)}；空方耗盡 ▲ ${nUp} 次、多方耗盡 ▼ ${nDn} 次`, '');
    const exits = [
      ...S.holds.map(n => ({ label: `持有 ${n} 根`, ex: { type: 'hold', n } })),
      { label: '反向耗盡符號出場', ex: { type: 'opp', max: S.key === 'D' ? 60 : 100 } },
      { label: '停損(前10根低點)＋停利2倍', ex: { type: 'stop', look: 10, rr: 2, max: 20 } },
    ];
    const R = {};
    for (const side of [['多', 1], ['空', -1], ['多＋空', 0]]) {
      md.push(`### 做${side[0]}`, '', HEAD);
      for (const fl of [['全部訊號', null], ['只做順日線 TT', S.dirAt]]) {
        for (const E of exits) {
          const sigS = side[1] === 0 ? sig : sig.map(x => (x === side[1] ? x : 0));
          const tr = runExh(bars, sigS, fl[1], E.ex, S.start);
          const st = stats(tr);
          R[`${side[0]}|${fl[0]}|${E.label}`] = { ...st, trades: tr };
          md.push(row(`${fl[0]}・${E.label}`, st));
        }
      }
      md.push('');
    }
    // 對照
    const ttL = runTT(bars, trend, S.start, false), ttB = runTT(bars, trend, S.start, true);
    const bh = { n: 1, ...(() => { const r = net(1, bars[S.start + 1].o, bars[bars.length - 1].c); return { win: r > 0 ? 100 : 0, avg: r * 100, pf: NaN, total: r * 100, dd: (() => { let pk = 0, dd = 0; for (let i = S.start + 1; i < bars.length; i++) { pk = Math.max(pk, bars[i].c); dd = Math.min(dd, bars[i].c / pk - 1); } return dd * 100; })(), hold: bars.length - S.start - 1 }; })() };
    md.push('### 對照組', '', HEAD, row(`${S.name} Target Trend 翻多買、翻空賣（只做多）`, stats(ttL)), row(`${S.name} Target Trend 多空都做`, stats(ttB)), row('買進持有', bh), '');
    R.ttLong = stats(ttL); R.ttBoth = stats(ttB); R.bh = bh;

    // 逐年（只看日線）
    if (S.key === 'D') {
      const pick = ['多|全部訊號|持有 10 根', '多|只做順日線 TT|持有 10 根', '空|全部訊號|持有 10 根', '多|全部訊號|停損(前10根低點)＋停利2倍'];
      const years = [...new Set(bars.slice(S.start).map(b => new Date(b.t + TW).getUTCFullYear()))];
      md.push('### 逐年（每筆平均淨報酬％／筆數）', '', '| 年 | ' + pick.join(' | ') + ' | TT 只做多 | 當年漲跌 |', '|' + '---|'.repeat(pick.length + 3));
      for (const y of years) {
        const cells = pick.map(k => { const t = R[k].trades.filter(x => new Date(x.t + TW).getUTCFullYear() === y); return t.length ? `${sg(t.reduce((s, x) => s + x.r, 0) / t.length * 100)} / ${t.length}` : '-'; });
        const tl = ttL.filter(x => new Date(x.t + TW).getUTCFullYear() === y);
        const yb = bars.filter(b => new Date(b.t + TW).getUTCFullYear() === y);
        md.push(`| ${y} | ${cells.join(' | ')} | ${tl.length ? sg(tl.reduce((s, x) => s + x.r, 0) / tl.length * 100) + ' / ' + tl.length : '-'} | ${sg((yb[yb.length - 1].c / yb[0].o - 1) * 100)}% |`);
      }
      md.push('');
      // 最近 3 年（和 1 小時同一段）
      const t3 = Date.UTC(2023, 8, 1);
      md.push('### 日線，只看 2023-09 以後（和 1 小時同期）', '', HEAD);
      for (const k of ['多|全部訊號|持有 10 根', '多|全部訊號|反向耗盡符號出場', '多|全部訊號|停損(前10根低點)＋停利2倍', '空|全部訊號|持有 10 根', '多＋空|全部訊號|反向耗盡符號出場']) md.push(row(k.replace(/\|/g, '・'), stats(R[k].trades.filter(x => x.t >= t3))));
      md.push(row('TT 只做多', stats(ttL.filter(x => x.t >= t3))), '');
    }
    if (S.key === 'H') {
      // 穩定度：每半年分開看
      const half = t => { const d = new Date(t + TW); return d.getUTCFullYear() + (d.getUTCMonth() < 6 ? ' 上半' : ' 下半'); };
      const keys = ['多|全部訊號|停損(前10根低點)＋停利2倍', '多|全部訊號|持有 5 根', '多|全部訊號|反向耗盡符號出場'];
      const hs = [...new Set(bars.slice(S.start).map(b => half(b.t)))];
      md.push('### 1 小時做多，每半年分開看（每筆平均淨報酬％／筆數）', '', '| 半年 | 停損＋停利2倍 | 持有 5 根 | 反向符號出場 | TT 只做多 | 股價漲跌 |', '|---|---|---|---|---|---|');
      for (const h of hs) {
        const c = [...keys.map(k => R[k].trades), ttL].map(tr => { const t = tr.filter(x => half(x.t) === h); return t.length ? `${sg(t.reduce((s, x) => s + x.r, 0) / t.length * 100)} / ${t.length}` : '-'; });
        const hb = bars.filter(b => half(b.t) === h);
        md.push(`| ${h} | ${c.join(' | ')} | ${sg((hb[hb.length - 1].c / hb[0].o - 1) * 100)}% |`);
      }
      md.push('');
      // 參數敏感度：門檻、停損回看根數、停利倍數換一換，結果還在不在
      md.push('### 1 小時做多「停損＋停利」參數敏感度', '', HEAD);
      for (const th of [15, 20, 25]) for (const look of [5, 10, 20]) for (const rr of [1.5, 2, 3]) {
        const sg2 = exhaustion(bars, 21, 112, th).map(x => (x === 1 ? 1 : 0));
        md.push(row(`門檻${th}・停損看${look}根・停利${rr}倍`, stats(runExh(bars, sg2, null, { type: 'stop', look, rr, max: 20 }, S.start))));
      }
      md.push('');
    }
    // 最近 12 次訊號
    const recent = [];
    for (let i = bars.length - 1; i >= S.start && recent.length < 12; i--) if (sig[i]) recent.push(`${S.key === 'D' ? ymd(bars[i].t) : ymdh(bars[i].t)} ${sig[i] > 0 ? '▲空方耗盡' : '▼多方耗盡'} 收 ${bars[i].c}（日線TT ${S.dirAt(i) > 0 ? '多' : S.dirAt(i) < 0 ? '空' : '-'}）`);
    md.push('### 最近 12 次訊號（給你和 TradingView 對照）', '', ...recent.map(x => '- ' + x), '');
    res[S.key] = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, { ...v, trades: undefined }]));
  }
  fs.writeFileSync(path.join(OUT, 'summary.md'), md.join('\n'));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(res, null, 1));
  console.log(md.join('\n'));
}
module.exports = { exhaustion, runExh, runTT, stats, ttTrend };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
