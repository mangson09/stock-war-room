/*
 * 當沖模擬單引擎（只負責「算」，不抓資料，可以單獨測試）
 * ------------------------------------------------------------
 * 把一檔股票「一整天的 5 分 K」一根一根重播，每根收完就問一次 dt.js 的 9:15~10:00 即時訊號（DT.anytime），
 * 第一次出現「✅ 可做多」就照當沖頁的計畫下一張模擬單，再用之後的真實 K 棒結算：
 *
 *   進場：訊號那根收完後的下一根開盤價買（看到訊號才下單，不能用已經過去的價格）
 *         - 下一根開盤已經 ≥ 進場區上緣 +1%（追太高）→ 不追，往後 3 根內拉回到進場區上緣才用上緣價買，沒拉回就放棄
 *         - 下一根開盤已經 ≤ 停損 → 訊號失效，不買
 *         - 10:00 以後不開新單（和當沖頁一樣）
 *   出場（照當沖頁的計畫，價格固定不變）：
 *         - 停損：碰到停損價就全部出（開盤就跳空在停損下面 → 用開盤價出）
 *         - 停利 1（1 倍風險）先賣一半，停利 2（2 倍風險）賣掉剩下的
 *         - 10:00 以後守均價線：5 分 K 收盤跌破均價線 → 剩下的用那根收盤價出
 *         - 13:00 還沒出完 → 用 13:00 的價格（12:55 那根收盤）全部出，不留倉
 *         - 同一根 K 棒同時碰到停損和停利：一律當作先碰停損（保守算法）
 *   成本：當沖證交稅 0.15%（減半）＋手續費買賣各 0.1425%；另外算一份「手續費 2.8 折」
 *   R：用「每股風險 = 進場價 − 停損價」當 1R。賺 1R 就是賺到原本願意賠的那麼多
 *
 * K 棒格式：{ t: K 棒開始時間(毫秒), o, h, l, c, v }
 */
(function (root) {
  'use strict';
  const DT = root.DT || (typeof require === 'function' ? require('../dt.js') : null);

  const FEE = 0.001425, TAX_DAY = 0.0015;
  const COST = { full: FEE, disc: FEE * 0.28 };
  const END = 780;          // 13:00 強制出場
  const NO_NEW = 600;       // 10:00 後不開新單
  const CHASE = 1.01;       // 超過進場區上緣 1% 不追
  const WAIT_BARS = 3;      // 追不到時最多等 3 根（15 分鐘）拉回

  // 扣掉成本後的報酬率：買 1 次、賣幾次（w = 這次賣掉的比例）
  function net(entry, legs, fee) {
    const cost = entry * (1 + fee);
    return legs.reduce((s, l) => s + l.w * l.px * (1 - fee - TAX_DAY), 0) / cost - 1;
  }

  /*
   * bars5     這一天的 5 分 K（9:00 起，照時間排好）
   * o.prevClose 昨收
   * o.prevLimitUp 昨天是不是漲停
   * 回傳 null（整天沒訊號）或一筆模擬單
   */
  function simulate(bars5, o) {
    const mo = b => DT.minOfDay(b.t);
    const bars = bars5.filter(b => mo(b) >= 540 && mo(b) < 810);
    if (bars.length < 5 || !o.prevClose) return null;

    // ① 重播：每根收完問一次訊號，第一次「可做多」就是要下的單
    let sig = null, k = -1;
    for (let i = 3; i < bars.length; i++) {
      const end = mo(bars[i]) + 5;
      if (end > NO_NEW) break;
      const seen = bars.slice(0, i + 1);
      const p = DT.anytime(seen, { prevClose: o.prevClose, prevLimitUp: !!o.prevLimitUp, price: bars[i].c, nowMin: end });
      if (p && p.state === 'go') { sig = p; k = i; break; }
    }
    if (!sig) return null;

    const tr = {
      signal: sig.name, kind: sig.kind, at: sig.at,
      entryLo: sig.entryLo, entryHi: sig.entryHi, stop: sig.stop, t1: sig.t1, t2: sig.t2,
      planRiskPct: sig.riskPct, notes: sig.notes || [],
    };

    // ② 成交：下一根開盤買；追太高就等拉回；開盤就在停損下面 → 不買
    let fillIdx = -1, entry = null;
    for (let j = k + 1; j < bars.length && j <= k + WAIT_BARS; j++) {
      const b = bars[j];
      if (mo(b) >= NO_NEW) break;
      if (j === k + 1) {
        if (b.o <= sig.stop) { tr.status = 'skip'; tr.why = '下一根開盤就跌破停損，訊號失效'; return tr; }
        if (b.o <= sig.entryHi * CHASE) { fillIdx = j; entry = b.o; break; }
      }
      if (b.l <= sig.stop) { tr.status = 'skip'; tr.why = '還沒拉回進場區就先跌破停損'; return tr; }
      if (b.l <= sig.entryHi) { fillIdx = j; entry = Math.min(b.o, sig.entryHi); break; }
    }
    if (fillIdx < 0) { tr.status = 'skip'; tr.why = '價格跑太快，15 分鐘內沒拉回進場區，不追'; return tr; }
    tr.status = 'filled';
    tr.entry = entry;
    tr.fillAt = hm(mo(bars[fillIdx]));
    const risk = entry - sig.stop;
    tr.risk = risk;
    tr.riskPct = risk / entry * 100;

    // ③ 出場
    const legs = [];
    let left = 1;
    const sell = (w, px, why, b) => { legs.push({ w, px, why, at: hm(mo(b) + (why === '13:00 出場' || why === '跌破均價線' ? 5 : 0)) }); left -= w; };
    for (let j = fillIdx; j < bars.length && left > 1e-9; j++) {
      const b = bars[j], m = mo(b);
      if (m >= END) { sell(left, bars[j - 1].c, '13:00 出場', bars[j - 1]); break; }
      const first = j === fillIdx;
      const fillAtOpen = first && entry === b.o;
      // 停損先算（保守）；成交那根只看成交後：開盤已經在上面算過
      if (!first && b.o <= sig.stop) { sell(left, b.o, '跳空跌破停損', b); break; }
      if (b.l <= sig.stop) { sell(left, sig.stop, '停損', b); break; }
      if (first && !fillAtOpen) { if (j === bars.length - 1) sell(left, b.c, '13:00 出場', b); continue; }   // 拉回成交那根：高點可能在成交前，不算停利
      if (left > 0.75 && b.h >= sig.t1) {
        if (!first && b.o >= sig.t1) sell(0.5, b.o, '停利 1（跳空）', b); else sell(0.5, sig.t1, '停利 1', b);
      }
      if (left > 1e-9 && b.h >= sig.t2) {
        if (!first && b.o >= sig.t2) sell(left, b.o, '停利 2（跳空）', b); else sell(left, sig.t2, '停利 2', b);
        break;
      }
      // 10:00 之後守均價線（看收盤）
      if (m + 5 > NO_NEW && left > 1e-9) {
        const vw = DT.vwap(bars.slice(0, j + 1));
        if (vw != null && b.c < vw) { sell(left, b.c, '跌破均價線', b); break; }
      }
      if (j === bars.length - 1 && left > 1e-9) sell(left, b.c, '13:00 出場', b);   // 資料只到這裡（例如盤中先算）
    }
    tr.legs = legs.map(l => ({ w: l.w, px: round(l.px), why: l.why, at: l.at }));
    const avgExit = legs.reduce((s, l) => s + l.w * l.px, 0);
    tr.exit = avgExit;
    tr.gross = (avgExit / entry - 1) * 100;
    tr.r = (avgExit - entry) / risk;
    tr.netFull = net(entry, legs, COST.full) * 100;
    tr.netDisc = net(entry, legs, COST.disc) * 100;
    tr.rNetFull = tr.netFull / tr.riskPct;    // 扣成本後用 R 表示（帳戶影響 = R × 每筆風險%）
    tr.rNetDisc = tr.netDisc / tr.riskPct;
    tr.result = legs.map(l => l.why).join('、');
    return tr;
  }

  // 一組模擬單的成績（只算有成交的）
  function stats(trades, key) {
    key = key || 'netFull';
    const f = trades.filter(t => t.status === 'filled');
    const n = f.length;
    if (!n) return { n: 0 };
    const v = f.map(t => t[key]);
    const rk = key === 'netDisc' ? 'rNetDisc' : 'rNetFull';
    const wins = v.filter(x => x > 0), loss = v.filter(x => x <= 0);
    const sum = a => a.reduce((s, x) => s + x, 0);
    let streak = 0, worst = 0;
    f.forEach(t => { if (t[key] <= 0) { streak++; worst = Math.max(worst, streak); } else streak = 0; });
    return {
      n, win: wins.length / n * 100, avg: sum(v) / n,
      avgWin: wins.length ? sum(wins) / wins.length : 0,
      avgLoss: loss.length ? sum(loss) / loss.length : 0,
      pf: loss.length && sum(loss) ? -sum(wins) / sum(loss) : null,
      sumR: sum(f.map(t => t[rk])), avgR: sum(f.map(t => t[rk])) / n,
      maxLossStreak: worst,
    };
  }

  function hm(m) { return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }
  function round(v) { return Math.round(v * 100) / 100; }

  const api = { simulate, stats, net, COST, TAX_DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PAPER = api;
})(typeof window !== 'undefined' ? window : globalThis);
