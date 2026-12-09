/*
 * 戰情室 Target Trend 回測引擎
 * 指標計算直接用面板的 tt.js（sma、atr），轉多/轉空判斷跟 tt.js 的 targetTrend 一模一樣，
 * 所以回測裡的每一個訊號都會跟面板、TradingView 上的三角形同一根 K 棒。
 */
'use strict';
const TT = require('../tt.js');

const FEE = 0.001425;   // 手續費（買、賣各一次）
const TAX = 0.003;      // 證交稅（賣出時）
const TW_OFFSET = 8 * 3600 * 1000;
const dayOf = ms => { const d = new Date(ms + TW_OFFSET); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW_OFFSET; };

// 每根 K 棒的多空狀態（同 tt.js targetTrend 迴圈）
function series(bars, len = 10) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const smaH = TT.sma(bars.map(b => b.h), len), smaL = TT.sma(bars.map(b => b.l), len);
  const up = new Array(n).fill(null), dn = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (atrS[i] != null && smaH[i] != null) up[i] = smaH[i] + atrS[i];
    if (atrS[i] != null && smaL[i] != null) dn[i] = smaL[i] - atrS[i];
  }
  const trend = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const c = bars[i].c, pc = bars[i - 1].c;
    const crossUp = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
    const crossDn = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
    trend[i] = crossUp ? 1 : crossDn ? -1 : trend[i - 1];
  }
  const flipUp = i => i > 0 && trend[i] === 1 && trend[i - 1] !== 1;
  const flipDn = i => i > 0 && trend[i] === -1 && trend[i - 1] !== -1;
  return { atrS, up, dn, trend, flipUp, flipDn };
}

// 一筆交易的淨報酬（含手續費、證交稅）；legs = [{px, w}] 賣出價與比例
function netReturn(entry, legs) {
  const cost = entry * (1 + FEE);
  const back = legs.reduce((s, l) => s + l.w * l.px * (1 - FEE - TAX), 0);
  return back / cost - 1;
}

/*
 * 1 小時 + 日線策略
 *   進場：前一個交易日收盤時日線是「多」，而且某根 1 小時 K 收盤翻多 → 用那根 1 小時收盤價買
 *   variant.exit1h  ：1 小時翻空就全部賣（1 小時收盤價）
 *   variant.halfT1  ：碰到 1 小時訊號的目標 1（進場價 + ATR值×5）先賣一半
 *   不論哪一種，日線收盤翻空 → 當天收盤價全部出清
 */
function runHourly(h1, d1, variant) {
  const H = series(h1), D = series(d1);
  const trades = [];
  let dk = -1;            // 已收盤的日線指標
  let dailyKnown = 0;     // 「昨天收盤」的日線多空
  let pos = null;
  const close = (px, t, why) => {
    pos.legs.push({ px, w: pos.rem }); pos.rem = 0;
    trades.push({ entryT: pos.t, entry: pos.px, exitT: t, exitPx: px, why, half: pos.half,
      ret: netReturn(pos.px, pos.legs), days: Math.max(1, Math.round((dayOf(t) - dayOf(pos.t)) / 86400000)) });
    pos = null;
  };
  for (let j = 1; j < h1.length; j++) {
    const day = dayOf(h1[j].t);
    // 先把「今天以前」已經收盤的日線 K 處理掉
    while (dk + 1 < d1.length && dayOf(d1[dk + 1].t) < day) {
      dk++;
      if (pos && D.flipDn(dk)) close(d1[dk].c, d1[dk].t + 13.5 * 3600e3, '日線翻空');
      dailyKnown = D.trend[dk];
    }
    if (H.atrS[j] == null || dk < 0) continue;
    const b = h1[j];
    if (pos) {
      if (variant.halfT1 && !pos.half && b.h >= pos.t1) {
        const px = b.o >= pos.t1 ? b.o : pos.t1;
        pos.legs.push({ px, w: 0.5 }); pos.rem = 0.5; pos.half = true;
      }
      if (variant.exit1h && H.flipDn(j)) close(b.c, b.t, '1小時翻空');
    } else if (dailyKnown === 1 && H.flipUp(j) && (!variant.gate || variant.gate(b.t))) {
      pos = { t: b.t, px: b.c, t1: b.c + H.atrS[j] * 5, legs: [], rem: 1, half: false };
    }
  }
  // 最後一天的日線（若資料已含今天收盤）
  while (dk + 1 < d1.length && dayOf(d1[dk + 1].t) <= dayOf(h1[h1.length - 1].t)) {
    dk++;
    if (pos && D.flipDn(dk)) close(d1[dk].c, d1[dk].t, '日線翻空');
  }
  let open = null;
  if (pos) {
    const last = h1[h1.length - 1];
    open = { entryT: pos.t, entry: pos.px, last: last.c, half: pos.half,
      ret: netReturn(pos.px, pos.legs.concat([{ px: last.c, w: pos.rem }])) };
  }
  const startIdx = H.atrS.findIndex(v => v != null);
  return { trades, open, from: h1[Math.max(0, startIdx)].t, to: h1[h1.length - 1].t };
}

// 只看日線：日線翻多收盤買、日線翻空收盤賣（halfT1：碰到日線目標 1 先賣一半）
function runDaily(d1, variant = {}) {
  const D = series(d1);
  const trades = [];
  let pos = null;
  for (let i = 1; i < d1.length; i++) {
    if (D.atrS[i] == null) continue;
    const b = d1[i];
    if (pos) {
      if (variant.halfT1 && !pos.half && b.h >= pos.t1) {
        pos.legs.push({ px: b.o >= pos.t1 ? b.o : pos.t1, w: 0.5 }); pos.rem = 0.5; pos.half = true;
      }
      if (D.flipDn(i)) {
        pos.legs.push({ px: b.c, w: pos.rem });
        trades.push({ entryT: pos.t, entry: pos.px, exitT: b.t, exitPx: b.c, why: '日線翻空', half: pos.half,
          ret: netReturn(pos.px, pos.legs), days: Math.round((b.t - pos.t) / 86400000) });
        pos = null;
      }
    } else if (D.flipUp(i) && (!variant.gate || variant.gate(b.t))) {
      pos = { t: b.t, px: b.c, t1: b.c + D.atrS[i] * 5, legs: [], rem: 1, half: false };
    }
  }
  let open = null;
  if (pos) {
    const last = d1[d1.length - 1];
    open = { entryT: pos.t, entry: pos.px, last: last.c, half: pos.half,
      ret: netReturn(pos.px, pos.legs.concat([{ px: last.c, w: pos.rem }])) };
  }
  const startIdx = D.atrS.findIndex(v => v != null);
  return { trades, open, from: d1[Math.max(0, startIdx)].t, to: d1[d1.length - 1].t };
}

/*
 * 週線濾網：回傳 gate(t)，t 那天「上一個已收完的週 K」週線不是空（-1）才放行
 * w1 = 週 K（t = 該週第一天 00:00 台北時間）。週線資料不夠算指標時（趨勢 0）視為放行
 */
function weeklyGate(w1, mode = 'notShort') {
  const W = series(w1);
  return t => {
    const day = dayOf(t);
    let k = -1;
    for (let i = w1.length - 1; i >= 0; i--) if (w1[i].t + 7 * 86400e3 <= day) { k = i; break; }
    if (k < 0) return mode !== 'long';
    return mode === 'long' ? W.trend[k] === 1 : W.trend[k] !== -1;
  };
}

// 統計
function stats(trades) {
  const n = trades.length;
  const r = trades.map(t => t.ret);
  const wins = r.filter(x => x > 0), losses = r.filter(x => x <= 0);
  const sum = a => a.reduce((s, x) => s + x, 0);
  let eq = 1, peak = 1, mdd = 0, streak = 0, maxStreak = 0;
  [...trades].sort((a, b) => a.exitT - b.exitT).forEach(t => {
    eq *= 1 + t.ret; peak = Math.max(peak, eq); mdd = Math.min(mdd, eq / peak - 1);
    streak = t.ret <= 0 ? streak + 1 : 0; maxStreak = Math.max(maxStreak, streak);
  });
  return {
    n, winRate: n ? wins.length / n : null,
    avgWin: wins.length ? sum(wins) / wins.length : null,
    avgLoss: losses.length ? sum(losses) / losses.length : null,
    expectancy: n ? sum(r) / n : null,
    profitFactor: losses.length && sum(losses) < 0 ? sum(wins) / -sum(losses) : (wins.length ? Infinity : null),
    totalCompound: eq - 1, maxDrawdown: mdd, worst: n ? Math.min(...r) : null, best: n ? Math.max(...r) : null,
    maxLosingStreak: maxStreak, avgDays: n ? sum(trades.map(t => t.days)) / n : null,
  };
}

module.exports = { series, weeklyGate, runHourly, runDaily, stats, netReturn, dayOf, FEE, TAX };

/*
 * 15 分＋1 小時短線
 *   進場：15 分 K 收盤翻多，而且這時「已收完的 1 小時 K」是多，且 1 小時翻多發生在最近 v.within 根以內
 *         （v.within = Infinity 代表 1 小時只要是多就好）→ 用那根 15 分收盤價買
 *   出場：15 分 K 收盤翻空 → 用收盤價賣；可反覆進出
 *   當天買當天賣用當沖稅 0.15%，隔天以後賣用 0.3%
 */
function runIntraday(m15, h1, v = {}) {
  const within = v.within == null ? Infinity : v.within;
  const M = series(m15), H = series(h1);
  const end = (b, min) => Math.min(b.t + min * 60000, dayOf(b.t) + 810 * 60000);
  const trades = [];
  let hk = -1, pos = null;
  let lastFlip = -1;   // 最近一次 1 小時翻多的 index
  let hFlipNow = false, lastMFlip = -1, lastHFlipJ = -1;
  for (let j = 1; j < m15.length; j++) {
    const b = m15[j], bEnd = end(b, 15);
    hFlipNow = false;
    while (hk + 1 < h1.length && end(h1[hk + 1], 60) <= bEnd) { hk++; if (H.flipUp(hk)) { lastFlip = hk; hFlipNow = true; lastHFlipJ = j; } }
    if (M.flipUp(j)) lastMFlip = j;
    if (M.atrS[j] == null || hk < 0) continue;
    if (pos) {
      if (M.flipDn(j)) {
        const same = dayOf(b.t) === dayOf(pos.t);
        const tax = same ? 0.0015 : TAX;
        const ret = (b.c * (1 - FEE - tax)) / (pos.px * (1 + FEE)) - 1;
        trades.push({ entryT: pos.t, entry: pos.px, exitT: b.t, exitPx: b.c, ret, sameDay: same,
          days: Math.max(0, Math.round((dayOf(b.t) - dayOf(pos.t)) / 86400000)), bars: j - pos.j });
        pos = null;
      }
    } else if (v.sync != null) {
      // 兩個都翻多、先後相差不超過 v.sync 根 15 分 K：在「後翻的那一根」收盤進場
      const bothLong = M.trend[j] === 1 && H.trend[hk] === 1;
      const ok = bothLong && ((M.flipUp(j) && lastHFlipJ >= 0 && j - lastHFlipJ <= v.sync) || (hFlipNow && lastMFlip >= 0 && j - lastMFlip <= v.sync));
      if (ok) pos = { t: b.t, px: b.c, j };
    } else if (M.flipUp(j) && H.trend[hk] === 1 && lastFlip >= 0 && hk - lastFlip < within) {
      pos = { t: b.t, px: b.c, j };
    }
  }
  let open = null;
  if (pos) { const last = m15[m15.length - 1]; open = { entryT: pos.t, entry: pos.px, last: last.c, ret: netReturn(pos.px, [{ px: last.c, w: 1 }]) }; }
  const startIdx = M.atrS.findIndex(x => x != null);
  return { trades, open, from: m15[Math.max(0, startIdx)].t, to: m15[m15.length - 1].t };
}
module.exports.runIntraday = runIntraday;
