/*
 * 每日前三名：選股規則、5 天追蹤、成績統計（只負責「算」，網頁和 GitHub 的程式共用這一份）
 * ------------------------------------------------------------
 * 選股＝當沖頁「① 8:30 盤前掃描」同一套條件（用前一個交易日收盤資料，所以收盤後就能先算好），再加「有大人」：
 *   A 組「有大人、沒隔日沖賣壓」：漲 3%~8%（沒漲停）、收在當日最高 1.5% 內、量 ≥ 1,000 張、股價 ≥ 10 元，
 *        取成交金額前 25 名，再留下成交量 ≥ 前 4 天平均 2 倍的（掃描頁標「有大人」的標準）
 *   B 組「有大人、但昨天漲停」：漲 9.5% 以上、量 ≥ 500 張、股價 ≥ 10 元、成交量 ≥ 前 4 天平均 2 倍
 *        （掃描頁標「漲停 → 今天有隔日沖賣壓」的那種，拿來對照）
 *   兩組各自照「量比」（當天成交量 ÷ 前 4 天平均）由大到小，取前三名
 *   日線 Target Trend 多空只記錄、不當條件，之後可以比較「多方的有沒有比較準」
 * 追蹤：
 *   買進價 = 隔天開盤價（隔天整天鎖漲停就算買不到）。買進那天是第 1 天，看到第 5 天收盤
 *   停損價 = 選出來那天的最低價；壓力價 = 上方最近的一個前波高點，上方沒有就用收盤 + 2×ATR(14)
 *   同一天兩個價都碰到時，當作先碰到停損（保守）
 *   報酬都扣掉買賣成本 0.585%（手續費 0.1425%×2 + 證交稅 0.3%，沒算折扣）
 *
 * 規則一改，前後的成績就不能混在一起算：要改規則請換 VERSION，重新累積。
 */
(function (root) {
  'use strict';
  const TT = typeof module !== 'undefined' && module.exports ? require('../tt.js') : root.TT;
  const VERSION = 'v2';
  const RULE = { volX: 2, avgDays: 4, minPrice: 10, a: { minPct: 3, maxPct: 8, nearHigh: 0.985, minLots: 1000, topValue: 25 }, b: { minPct: 9.5, maxPct: 10.5, minLots: 500 }, top: 3, days: 5, cost: 0.585, minBars: 60, look: 120, minRoom: 2 };
  const GROUPS = { a: '有大人、沒隔日沖賣壓', b: '有大人、但昨天漲停' };
  const DAY = 86400000, TW = 8 * 3600e3;
  const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
  const r2 = x => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
  const lots = b => b.val / b.raw / 1000;
  const floorTick = p => { const t = TT.tick(p); return r2(Math.floor(p / t + 1e-9) * t); };

  // 每一根日 K 的 Target Trend 方向（1 多、-1 空、0 還沒有訊號）
  function trends(bars) {
    const a = TT.sma(TT.atr(bars, 200), 200), sh = TT.sma(bars.map(b => b.h), 10), sl = TT.sma(bars.map(b => b.l), 10);
    const out = new Int8Array(bars.length);
    let pu = null, pd = null;
    for (let i = 0; i < bars.length; i++) {
      const ok = a[i] != null && sh[i] != null, up = ok ? sh[i] + a[i] * 0.8 : null, dn = ok ? sl[i] - a[i] * 0.8 : null;
      if (i) {
        const c = bars[i].c, pc = bars[i - 1].c;
        out[i] = up != null && pu != null && c > up && pc <= pu ? 1 : dn != null && pd != null && c < dn && pc >= pd ? -1 : out[i - 1];
      }
      pu = up; pd = dn;
    }
    return out;
  }

  // 第 i 根日 K 符合哪一組（還沒看成交金額排名）；都不符合回傳 null
  function shape(bars, i) {
    if (i + 1 < RULE.minBars) return null;
    const b = bars[i], pct = (b.c / bars[i - 1].c - 1) * 100, v = lots(b), { a, b: L } = RULE;
    if (b.raw < RULE.minPrice) return null;
    const g = pct >= a.minPct && pct < a.maxPct && b.c >= b.h * a.nearHigh && v >= a.minLots ? 'a' : pct >= L.minPct && pct < L.maxPct && v >= L.minLots ? 'b' : null;
    if (!g) return null;
    let s = 0;
    for (let k = i - RULE.avgDays; k < i; k++) s += lots(bars[k]);
    return { g, pct: r2(pct), lots: Math.round(v), val: b.val, volX: s > 0 ? v / (s / RULE.avgDays) : 0 };
  }

  // 上方最近的壓力：過去 120 天裡「左右各 3 天都比它低」的高點，挑離收盤最近、而且至少高 2% 的
  function levels(bars, i) {
    const b = bars[i], g = b.raw / b.c;
    let hi = null;
    for (let k = Math.max(3, i - RULE.look); k <= i - 3; k++) {
      const h = bars[k].h;
      if (h < b.c * (1 + RULE.minRoom / 100) || (hi != null && h >= hi)) continue;
      let top = true;
      for (let j = k - 3; j <= k + 3 && top; j++) if (j !== k && bars[j].h > h) top = false;
      if (top) hi = h;
    }
    const atr = TT.atr(bars.slice(Math.max(0, i - 200), i + 1), 14).pop();
    return { stop: r2(b.l * g), target: floorTick((hi != null ? hi : b.c + 2 * atr) * g), targetFrom: hi != null ? '前波高點' : '上方沒有前波高點，用收盤＋2×ATR', atr: r2(atr * g) };
  }

  // stocks: [{ s:{code,name,mkt}, bars }]，t = 要選的那一天。回傳兩組各自的前三名和符合檔數
  function pick(stocks, t) {
    const hit = { a: [], b: [] };
    for (const { s, bars, trend } of stocks) {
      let i = bars.length - 1;
      while (i >= 0 && bars[i].t > t) i--;
      if (i < 0 || bars[i].t !== t) continue;
      const x = shape(bars, i);
      if (x) hit[x.g].push({ s, bars, trend, i, x });
    }
    hit.a = hit.a.sort((p, q) => q.x.val - p.x.val).slice(0, RULE.a.topValue);
    const matched = {}, picks = [];
    for (const g of ['a', 'b']) {
      const L = hit[g].filter(z => z.x.volX >= RULE.volX).sort((p, q) => q.x.volX - p.x.volX || (p.s.code < q.s.code ? -1 : 1));
      matched[g] = L.length;
      L.slice(0, RULE.top).forEach(({ s, bars, trend, i, x }, k) => picks.push({
        id: ymd(t) + '-' + s.code, date: ymd(t), group: g, rank: k + 1, code: s.code, name: s.name, mkt: s.mkt,
        close: r2(bars[i].raw), pct: x.pct, lots: x.lots, volX: r2(x.volX), tt: (trend || trends(bars.slice(0, i + 1)))[i], ...levels(bars, i),
      }));
    }
    return { matched, picks };
  }

  /*
   * 追蹤一檔。cal = 交易日（毫秒，由舊到新）；idx = Map(交易日 → 加權指數 {o,c})
   * 除權息：全部用還原價算漲跌，停損、壓力價用「離選出日收盤幾 %」換算，所以不會被除息誤判
   */
  function track(p, bars, cal, idx) {
    const t0 = Date.parse(p.date + 'T00:00:00+08:00'), c0 = cal.indexOf(t0), by = new Map(bars.map(b => [b.t, b]));
    const b0 = by.get(t0), lastT = bars.length ? bars[bars.length - 1].t : 0, wait = { status: 'wait', days: [] };
    if (c0 < 0 || !b0 || c0 + 1 >= cal.length) return wait;
    const e = by.get(cal[c0 + 1]);
    if (!e) return lastT > cal[c0 + 1] ? { status: 'nofill', why: '隔天停牌，沒有成交', days: [] } : wait;
    if (e.fromMeta) return wait;                       // 補回來的日 K 沒有真正的開盤價，等資料補齊再算
    if (e.h === e.l && e.o / b0.c - 1 > 0.09) return { status: 'nofill', why: '隔天整天鎖漲停，買不到', days: [] };
    const k = b0.c / p.close, stop = p.stop * k, target = p.target * k, entry = e.o, net = x => (x / entry - 1) * 100 - RULE.cost;
    // 還原價換算有極小的誤差，留萬分之一的空間（比一個跳動單位小），剛好碰到才不會漏算
    const hitT = x => x >= target * 0.9999, hitS = x => x < stop * 0.9999;
    const i0 = idx.get(cal[c0 + 1]), days = [];
    let first = hitT(entry) ? 'gapup' : hitS(entry) ? 'gapdown' : null, firstDay = first ? 1 : null, plan = null, last = entry, lastI = i0 ? i0.o : null;
    if (first) plan = 'close';                          // 開盤就超出計畫範圍：照計畫也只能看第 5 天收盤
    for (let d = 1; d <= RULE.days; d++) {
      const t = cal[c0 + d];
      if (t == null) break;
      const b = by.get(t);
      if (!b && lastT < t) break;                       // 這天的資料還沒到
      const h = b ? b.h : last, l = b ? b.l : last, c = b ? b.c : last, ix = idx.get(t);
      if (ix) lastI = ix.c;
      if (!first && hitS(l)) { first = 'stop'; firstDay = d; plan = r2(net(d > 1 && b && b.o < stop ? b.o : stop)); }
      else if (!first && hitT(h)) { first = 'target'; firstDay = d; plan = r2(net(d > 1 && b && b.o > target ? b.o : target)); }
      days.push({ d, date: ymd(t), ret: r2(net(c)), hi: r2((h / entry - 1) * 100), lo: r2((l / entry - 1) * 100), idx: i0 && lastI ? r2((lastI / i0.o - 1) * 100) : null });
      last = c;
    }
    if (!days.length) return wait;
    const done = days.length === RULE.days;
    return {
      status: done ? 'done' : 'open', entryDate: days[0].date, entry: r2(entry / k), days,
      first: first || (done ? 'none' : null), firstDay, plan: typeof plan === 'number' ? plan : done ? days[RULE.days - 1].ret : null,
    };
  }

  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  function one(rets) {
    const w = rets.filter(x => x > 0), l = rets.filter(x => x <= 0);
    return { n: rets.length, win: rets.length ? w.length / rets.length * 100 : null, avg: mean(rets), avgWin: mean(w), avgLoss: mean(l) };
  }
  // 成績：只算追蹤滿 5 天的，漲的跌的都算；買不到的另外列出，不算進勝率
  function stats(picks) {
    const P = picks.filter(p => p.track && p.track.status === 'done').map(p => p.track);
    const by = d => one(P.map(t => t.days[d - 1].ret)), F = k => P.filter(t => t.first === k).length;
    const days = []; for (let d = 1; d <= RULE.days; d++) {
      const I = P.filter(t => t.days[d - 1].idx != null);
      days.push({ d, ...by(d), idx: mean(I.map(t => t.days[d - 1].idx)), beat: I.length ? I.filter(t => t.days[d - 1].ret > t.days[d - 1].idx).length / I.length * 100 : null });
    }
    return {
      n: P.length, dates: new Set(picks.filter(p => p.track && p.track.status === 'done').map(p => p.date)).size,
      nofill: picks.filter(p => p.track && p.track.status === 'nofill').length, days, plan: one(P.map(t => t.plan)),
      target: F('target'), stop: F('stop'), none: F('none'), gap: F('gapup') + F('gapdown'),
      maxHi: mean(P.map(t => Math.max(...t.days.map(x => x.hi)))), maxLo: mean(P.map(t => Math.min(...t.days.map(x => x.lo)))),
      later: P.length ? P.filter(t => t.days[RULE.days - 1].ret > t.days[0].ret).length / P.length * 100 : null,   // 第 5 天比第 1 天賣更好的比例
    };
  }

  const api = { VERSION, RULE, GROUPS, trends, shape, levels, pick, track, stats, ymd, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PICKS = api;
})(typeof window !== 'undefined' ? window : this);
