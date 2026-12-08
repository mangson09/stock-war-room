/*
 * 戰情室 Target Trend 計算引擎
 * ------------------------------------------------------------
 * 跟 TradingView 上的「戰情室 Target Trend 多週期通知」(複製自 Target Trend [BigBeluga]) 用同一套算法：
 *   ATR 值   = SMA( ATR(200), 200 ) × 0.8
 *   上軌     = SMA(最高價, 10) + ATR 值   → 收盤價「往上穿越」上軌 = 🟢 轉多（綠色三角形）
 *   下軌     = SMA(最低價, 10) − ATR 值   → 收盤價「往下跌破」下軌 = 🟤 轉空（棕色三角形）
 * 訊號出現時，依原版畫出：進場價 = 訊號 K 棒收盤價、停損 = 當時的下軌(多)/上軌(空)、
 *   目標 1/2/3 = 進場價 ± ATR 值 × 5 / 10 / 15
 *
 * 這個檔案只負責「算」，不負責抓資料或畫畫面，所以可以單獨測試。
 */
(function (root) {
  'use strict';

  // Pine 的 ta.sma：最近 n 根都有值才算，否則是 null
  function sma(src, n) {
    const out = new Array(src.length).fill(null);
    let sum = 0, cnt = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (v == null) { sum = 0; cnt = 0; continue; }
      sum += v; cnt++;
      if (cnt > n) { sum -= src[i - n]; cnt = n; }
      if (cnt === n) out[i] = sum / n;
    }
    return out;
  }

  // Pine 的 ta.atr(n) = ta.rma(TR, n)：前 n 根用簡單平均起頭，之後用 1/n 平滑
  function atr(bars, n) {
    const out = new Array(bars.length).fill(null);
    let prev = null, seed = 0;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const tr = i === 0 ? b.h - b.l
        : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c));
      if (i < n) {
        seed += tr;
        if (i === n - 1) { prev = seed / n; out[i] = prev; }
      } else {
        prev = (prev * (n - 1) + tr) / n;
        out[i] = prev;
      }
    }
    return out;
  }

  /**
   * bars: [{t, o, h, l, c}]，時間由舊到新
   * 回傳目前多空、最後一次訊號的進場/停損/目標，以及翻多/翻空門檻
   */
  function targetTrend(bars, len) {
    len = len || 10;
    const n = bars.length;
    const res = { ready: false, trend: 0, bars: n };
    if (n < 2) return res;

    const atrS = sma(atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
    const smaH = sma(bars.map(b => b.h), len);
    const smaL = sma(bars.map(b => b.l), len);
    const up = new Array(n).fill(null), dn = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      if (atrS[i] != null && smaH[i] != null) up[i] = smaH[i] + atrS[i];
      if (atrS[i] != null && smaL[i] != null) dn[i] = smaL[i] - atrS[i];
    }

    const trend = new Array(n).fill(0);
    const signals = [];
    for (let i = 1; i < n; i++) {
      const c = bars[i].c, pc = bars[i - 1].c;
      // ta.crossover(a, b) = a > b 而且 前一根 a <= b
      const crossUp = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
      const crossDn = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
      trend[i] = crossUp ? 1 : crossDn ? -1 : trend[i - 1];
      if (trend[i] !== trend[i - 1] && trend[i] !== 0) {
        signals.push({ idx: i, dir: trend[i], firstEver: trend[i - 1] === 0 });
      }
    }

    const last = n - 1;
    res.ready = atrS[last] != null;
    res.trend = trend[last];
    res.close = bars[last].c;
    res.atr = atrS[last];
    res.upper = up[last];   // 翻多門檻：收盤站上這裡就轉多
    res.lower = dn[last];   // 翻空門檻：收盤跌破這裡就轉空
    res.history = signals.slice(-5).map(s => ({ t: bars[s.idx].t, dir: s.dir, price: bars[s.idx].c }));

    const s = signals[signals.length - 1];
    if (s) {
      const i = s.idx, dir = s.dir, a = atrS[i];
      const entry = bars[i].c;
      const stop = dir === 1 ? dn[i] : up[i];
      const targets = [5, 10, 15].map(k => entry + dir * a * k);
      const hits = [false, false, false];
      let stopHit = false;
      for (let j = i + 1; j < n; j++) {
        const b = bars[j];
        targets.forEach((tg, k) => {
          if (dir === 1 ? b.h >= tg : b.l <= tg) hits[k] = true;
        });
        if (dir === 1 ? b.l <= stop : b.h >= stop) stopHit = true;
      }
      res.signal = {
        t: bars[i].t, dir, entry, stop, atr: a, targets, hits, stopHit,
        barsAgo: last - i, firstEver: s.firstEver,
        onLiveBar: !!bars[last].forming && i === last,
      };
    }
    return res;
  }

  // 台股升降單位（讓建議價位能直接拿去掛單）
  function tick(p) {
    if (p < 10) return 0.01;
    if (p < 50) return 0.05;
    if (p < 100) return 0.1;
    if (p < 500) return 0.5;
    if (p < 1000) return 1;
    return 5;
  }
  function roundTick(p, isIndex) {
    if (p == null || !isFinite(p)) return null;
    if (isIndex) return Math.round(p * 100) / 100;
    const t = tick(p);
    return Math.round(Math.round(p / t) * t * 100) / 100;
  }

  const api = { sma, atr, targetTrend, tick, roundTick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TT = api;
})(typeof window !== 'undefined' ? window : this);
