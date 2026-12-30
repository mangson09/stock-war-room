/*
 * 恐慌反彈買點：規則（只有計算，不碰網路）
 * ------------------------------------------------------------
 * 定義照 2026-12-30 回測報告「恐慌反彈，賺 5% 就走」，數字不要自己改：
 *   ① 大盤夠慘：恐慌日加權指數收盤，比近 60 個交易日最高點低 10% 以上
 *   ② 個股夠慘：恐慌日「前一天」收盤，比之前 60 個交易日最高點低 30% 以上；20 日平均成交金額在前 200 名
 *   ③ 爆量重挫：恐慌日成交量 ≥ 之前 20 日均量的 2 倍，而且 RSI(2) < 25。記下當天最高價
 *   ④ 轉強：之後 5 個交易日內，第一次收盤「高於」那個最高價；那天如果鎖漲停就算買不到，放棄
 *   同一檔 5 個交易日內重複出現的恐慌日，只算第一次
 * 日 K 格式：[{ t, o, h, l, c, val, raw }]，o/h/l/c 是還原權值，raw 是當天真正的收盤價，val 是成交金額
 */
'use strict';
const RULE = { mktDrop: 10, stockDrop: 30, look: 60, top: 200, volX: 2, volDays: 20, rsiMax: 25, wait: 5, target: 5, stop: 20, maxDays: 40, capPct: 5, slots: 10, minBars: 400 };
const TW = 8 * 3600e3;
const ymd = t => new Date(t + TW).toISOString().slice(0, 10);

// RSI(2)，Wilder 平均（跟回測程式同一個算法）
function rsi2(c) {
  let u = 0, w = 0;
  return c.map((x, i) => {
    const d = i ? x - c[i - 1] : 0;
    u = i ? (u + Math.max(d, 0)) / 2 : 0;
    w = i ? (w + Math.max(-d, 0)) / 2 : 0;
    return u + w > 0 ? 100 * u / (u + w) : 50;
  });
}
const maxH = (b, from, to) => { let m = -Infinity; for (let i = from; i < to; i++) if (b[i].h > m) m = b[i].h; return m; };

// 大盤：日期 → 比近 60 日最高點低多少（含當天，%）
function marketDrop(M) {
  const o = new Map();
  M.forEach((b, i) => { if (i >= RULE.look - 1) o.set(ymd(b.t), (b.c / maxH(M, i - RULE.look + 1, i + 1) - 1) * 100); });
  return o;
}
// 每天 20 日平均成交金額前 200 名：日期 → Set(代號)。from 之前的日子不算（省時間）
function topSets(stocks, from = '') {
  const day = new Map();
  for (const { code, bars } of stocks) {
    let s = 0;
    bars.forEach((b, i) => {
      s += b.val; if (i >= RULE.volDays) s -= bars[i - RULE.volDays].val;
      if (i < RULE.volDays - 1) return;
      const d = ymd(b.t); if (d < from) return;
      if (!day.has(d)) day.set(d, []);
      day.get(d).push([s, code]);
    });
  }
  for (const [d, L] of day) day.set(d, new Set(L.sort((a, b) => b[0] - a[0]).slice(0, RULE.top).map(x => x[1])));
  return day;
}

/*
 * 一檔股票的恐慌日與後續結果。from：從哪一天開始找
 * ahead：往後看幾天有沒有壞資料。每天實際跑的時候後面還沒有資料，只有重播歷史才有差
 * state：waiting 還在等、expired 5 天沒站上、locked 站上但鎖漲停、buy 四個條件到齊（e = 站上那根的位置）
 */
function signals(code, B, mkt, top, from = '', ahead = 61) {
  const n = B.length, out = [], c = B.map(b => b.c), r = rsi2(c), v = B.map(b => b.val / b.c);
  // 前後價格接不起來（單日超過 11%）的地方，前後 60 天都不採用，避免把減資、分割當成重挫
  const jump = [0]; for (let i = 1; i < n; i++) jump[i] = jump[i - 1] + (Math.abs(c[i] / c[i - 1] - 1) > 0.11 ? 1 : 0);
  let last = -99;
  for (let i = Math.max(RULE.minBars, RULE.look); i < n; i++) {
    const d = ymd(B[i].t);
    if (d < from || !(r[i] < RULE.rsiMax)) continue;
    const drop = (c[i - 1] / maxH(B, i - RULE.look, i) - 1) * 100;
    if (drop > -RULE.stockDrop) continue;
    let s = 0; for (let k = i - RULE.volDays; k < i; k++) s += v[k];
    const volX = v[i] / (s / RULE.volDays);
    if (!(volX >= RULE.volX)) continue;
    const m = mkt.get(d);
    if (!(m <= -RULE.mktDrop) || !(top.get(d) || new Set()).has(code)) continue;
    if (jump[Math.min(i + ahead, n - 1)] - jump[Math.max(i - RULE.look - 1, 0)] > 0) continue;
    const again = i - last <= RULE.wait; last = i;
    if (again) continue;
    let state = 'expired', e = -1;
    for (let j = i + 1; j <= i + RULE.wait; j++) {
      if (j >= n) { state = 'waiting'; break; }
      if (c[j] > B[i].h) { e = j; state = c[j] >= c[j - 1] * (ymd(B[j].t) < '2015-06-01' ? 1.065 : 1.095) ? 'locked' : 'buy'; break; }
    }
    out.push({ code, i, e, state, day: d, buyDay: e < 0 ? null : ymd(B[e].t), mkt: m, drop, volX, rsi: r[i], high: B[i].h * B[i].raw / B[i].c, close: e < 0 ? null : B[e].raw });
  }
  return out;
}
module.exports = { RULE, ymd, rsi2, marketDrop, topSets, signals };
