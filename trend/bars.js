/*
 * 多週期趨勢診斷：資料整理（收棒時間、缺棒、晚到、價格還原、顯示價位）
 * ------------------------------------------------------------
 * 純函式，不連網。輸入是「資料來源回傳的內容」，輸出是引擎可以吃的 K 棒順序。
 * 原則：不確定就標「待核」，不猜、不補假棒、不跳過缺口。
 */
(function (root) {
  'use strict';
  const MIN = 60000, TW = 8 * 3600000;
  const OPEN = 540, CLOSE = 810;                 // 09:00、13:30
  const FRAMES = { d1: { min: 0, label: '日線' }, h1: { min: 60, label: '60 分鐘' }, m15: { min: 15, label: '15 分鐘' } };
  // 收棒後多久應該拿得到資料（沿用正式版現有的等待時間）。超過還沒有就是缺資料
  const LAG = { yahoo: { d1: 30, h1: 25, m15: 25 }, fugle: { d1: 30, h1: 2, m15: 2 }, fake: { d1: 0, h1: 0, m15: 0 } };

  const dayMs = ymd => Date.parse(ymd + 'T00:00:00+08:00');
  const ymdOf = ms => new Date(ms + TW).toISOString().slice(0, 10);
  const hm = ms => new Date(ms + TW).toISOString().slice(11, 16);

  // 一天應該有哪些棒。60 分尾棒是 13:00–13:30，13:30 的收盤撮合算在這一根裡
  function slotsOf(ymd, tf) {
    const d0 = dayMs(ymd), m = FRAMES[tf].min;
    if (!m) return [{ day: ymd, start: d0 + OPEN * MIN, end: d0 + CLOSE * MIN }];
    const out = [];
    for (let a = OPEN; a < CLOSE; a += m) out.push({ day: ymd, start: d0 + a * MIN, end: d0 + Math.min(a + m, CLOSE) * MIN });
    return out;
  }

  /*
   * 站在時間 now 往回看，排出引擎可用的順序。
   * days    ：交易日清單（休市日不在裡面）
   * bars    ：Map 或物件，鍵是棒的開始時間，值 {h,l,c,arr}；arr = 這筆資料到手的時間
   * noTrade ：已確認沒有成交的棒 {開始時間: 確認時間}，不造棒也不算缺口
   * events  ：公司事件 {日期: {num,den,known} 或 {unknown:true}}
   * lag     ：收棒後幾分鐘內還沒到算正常
   */
  function asOf(o, now) {
    const get = k => (o.bars instanceof Map ? o.bars.get(k) : o.bars[k]);
    const seq = [];
    let pend = null, adj = null, knownAt = 0;
    for (const day of o.days) {
      if (dayMs(day) > now) break;
      const e = o.events && o.events[day];
      if (e) {
        const f = e.unknown || (e.known != null && e.known > now) ? { unknown: true } : { num: e.num, den: e.den };
        // 同一根棒之前若有兩個事件（例如停牌期間），因子相乘
        adj = !adj ? f : adj.unknown || f.unknown ? { unknown: true } : { num: String(BigInt(adj.num) * BigInt(f.num)), den: String(BigInt(adj.den) * BigInt(f.den)) };
      }
      for (const s of slotsOf(day, o.tf)) {
        if (s.end > now) break;                       // 還沒收完，不用
        const b = get(s.start), has = b && b.arr <= now;
        if (has && !(b.h >= b.l && b.c <= b.h && b.c >= b.l && b.l > 0)) { pend = { why: 'bad', slot: s }; break; }
        if (has) { knownAt = Math.max(knownAt, b.arr, s.end); seq.push({ ...s, h: b.h, l: b.l, c: b.c, arr: b.arr, known: knownAt, adj: adj || undefined }); adj = null; continue; }
        const nt = o.noTrade && o.noTrade[s.start];
        if (nt != null && nt <= now) { knownAt = Math.max(knownAt, nt); continue; }
        const due = s.end + (o.lag || 0) * MIN;
        const later = laterArrived(o, s, now);
        if (due <= now || later) { pend = { why: 'gap', slot: s }; }
        else pend = { why: 'wait', slot: s };          // 剛收完、還在正常等待時間內
        break;
      }
      if (pend) break;
    }
    return { seq, pend, from: seq.length ? seq[0].start : null };
  }
  function laterArrived(o, s, now) {
    for (const [k, b] of (o.bars instanceof Map ? o.bars : Object.entries(o.bars))) if (+k > s.start && +k < now && b.arr <= now) return true;
    return false;
  }

  // Yahoo 回傳 → 棒。空值不略過：該有的棒沒有值，asOf 會看成缺口
  // 同一格出現兩筆（例如 13:30 收盤撮合單獨一筆）併成一根，只算一次
  function parseYahoo(json, tf, fetchedAt) {
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
    const q = r.indicators.quote[0], out = new Map(), nulls = [];
    r.timestamp.forEach((ts, i) => {
      const t = ts * 1000, day = ymdOf(t), slots = slotsOf(day, tf);
      const s = slots.length === 1 ? slots[0] : slots.find(x => t >= x.start && t < x.end) || (t >= slots[slots.length - 1].start ? slots[slots.length - 1] : null);
      if (!s) return;
      if ([q.high[i], q.low[i], q.close[i]].some(v => v == null)) { nulls.push(s.start); return; }
      const p = out.get(s.start);
      if (p) { p.h = Math.max(p.h, q.high[i]); p.l = Math.min(p.l, q.low[i]); p.c = q.close[i]; }
      else out.set(s.start, { h: q.high[i], l: q.low[i], c: q.close[i], arr: fetchedAt });
    });
    nulls.forEach(k => out.delete(k));                 // 同一格有一筆是空值，整根不可信
    const splits = {};
    Object.values((r.events && r.events.splits) || {}).forEach(e => { splits[ymdOf(e.date * 1000)] = { num: e.numerator, den: e.denominator }; });
    const divs = Object.values((r.events && r.events.dividends) || {}).map(e => ymdOf(e.date * 1000));
    return { bars: out, nulls, splits, divs };
  }

  /*
   * 價格換算因子：只接受交易所公布的「前收盤價」和「參考價」。
   * seriesPrev = 我們手上序列在事件前的收盤。先核對它是哪一種尺度，對不上就待核。
   */
  function factorOf(seriesPrev, off, split) {
    if (!off || !(off.prev > 0) || !(off.ref > 0) || !(seriesPrev > 0)) return { unknown: true };
    const near = (a, b) => Math.abs(a - b) <= Math.max(0.006, b * 1e-5);
    const i = x => Math.round(x * 1e4);
    if (near(seriesPrev, off.prev)) return { num: i(off.ref), den: i(off.prev) };   // 還沒調整過
    if (split && split.num > 0 && split.den > 0) {                                   // 來源已經先除過股數
      const pre = off.prev * split.den / split.num;
      if (near(seriesPrev, pre)) return { num: i(off.ref) * split.num, den: i(off.prev) * split.den };
    }
    if (near(seriesPrev, off.ref)) return { num: 1, den: 1 };                        // 來源已經完全調整
    return { unknown: true };
  }

  // 台灣的升降單位。每一段給「上限」和「單位」（單位：分）
  const BANDS = {
    stock: [[1000, 1], [5000, 5], [10000, 10], [50000, 50], [100000, 100], [Infinity, 500]],
    etf: [[5000, 1], [Infinity, 5]],
    index: [[Infinity, 1]],
  };
  /*
   * 符合條件的第一個合法收盤價（回傳元）。thr 是引擎的整數單位（1 元 = 1e8）。
   * want 1：嚴格高於；want -1：嚴格低於；incl 為 true 時剛好等於也算
   */
  function legalPrice(thr, want, incl, kind) {
    const C = 1e6;                                      // 一分錢 = 1e6 單位
    const bands = BANDS[kind || 'stock'];
    let floor = 0;
    for (const [cap, tick] of bands) {
      const inBand = want > 0 ? thr < cap * C : thr <= cap * C;
      if (inBand) {
        const t = tick * C, k = thr / t;
        let n = want > 0 ? Math.ceil(k) : Math.floor(k);
        if (!incl && n * t === thr) n += want;
        const v = Math.max(n * tick, 0);
        return Math.min(Math.max(v, floor), cap) / 100;
      }
      floor = cap;
    }
    return null;
  }

  const api = { FRAMES, LAG, MIN, dayMs, ymdOf, hm, slotsOf, asOf, parseYahoo, factorOf, legalPrice };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TBARS = api;
})(typeof window !== 'undefined' ? window : this);
