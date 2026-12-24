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

  // 一筆資料算不算「收棒後的終值」：到手時間和來源時間都要在收棒之後。只知道盤中快照的，時間過了也不會自動變終值
  const isFinal = (b, s) => b.arr >= s.end && b.src != null && b.src >= s.end;
  const same = (a, b) => a.h === b.h && a.l === b.l && a.c === b.c;
  const list = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

  /*
   * 站在時間 now 往回看，排出引擎可用的順序。
   * days     交易日清單；closed 確認休市的平日；cover 日曆核對到哪一天
   * events   公司事件 {日期: {prev, ref, split?, known} 或 {unknown:true}}；evCover 事件核對到哪一天
   * bars     Map，鍵是棒的開始時間，值是一筆或多筆 {h,l,c, arr 到手時間, src 來源時間, trusted?}
   * noTrade  已確認沒有成交的棒 {開始時間: 確認時間}，不造棒也不算缺口；確認時間要在收棒之後
   * lag      收棒後幾分鐘內還沒到算正常
   * 回傳 seq 可用的棒、pend 停在哪裡和原因、tail 已生效但還沒有完成棒可套用的換算
   */
  function asOf(o, now) {
    const get = k => list(o.bars.get(k)), today = ymdOf(now), closed = new Set(o.closed || []), inDays = new Set(o.days);
    const seq = [];
    let pend = null, adj = null, knownAt = 0, price = null;
    // 從第一個交易日到今天，每一天都要說得出是開市還是休市；超過日曆核對範圍的一律不算知道
    const all = [];
    for (let t = o.days.length ? dayMs(o.days[0]) : now; t <= now; t += 86400000) {
      const y = ymdOf(t), w = new Date(t + TW).getUTCDay(), covered = y <= (o.cover || '');
      if (covered && inDays.has(y)) all.push([y, true]);
      else if (!covered || (w && w < 6 && !closed.has(y))) all.push([y, false]);
    }
    for (const [day, open] of all) {
      const first = slotsOf(day, o.tf)[0];
      if (!open) { pend = { why: 'calendar', slot: first }; break; }
      if (day > (o.evCover || '')) { pend = { why: 'events', slot: first }; break; }
      const e = o.events && o.events[day];
      if (e && (price != null || e.unknown)) {
        // 用手上序列的前收盤去核對官方公告，對不上就待核
        const f = e.unknown || !(e.known <= now) ? { unknown: true } : factorOf(price, { prev: e.prev, ref: e.ref }, e.split);
        if (f.unknown) adj = { unknown: true };
        else if (!(adj && adj.unknown)) {
          price = price * Number(f.num) / Number(f.den);
          adj = { ...(adj ? ratio(BigInt(adj.num) * BigInt(f.num), BigInt(adj.den) * BigInt(f.den)) : f), known: Math.max(e.known, adj ? adj.known : 0) };
        }
      }
      for (const s of slotsOf(day, o.tf)) {
        if (s.end > now) break;                       // 還沒收完，不用
        const arrived = get(s.start).filter(b => b.arr <= now), fin = arrived.filter(b => isFinal(b, s));
        const trusted = fin.filter(b => b.trusted).sort((x, y) => y.src - x.src)[0];
        if (fin.length) {
          const b = trusted || fin.reduce((x, y) => (y.arr < x.arr ? y : x));   // 重送相同內容，只認第一次
          if (!trusted && fin.some(x => !same(x, b))) { pend = { why: 'conflict', slot: s }; break; }
          if (!(b.h >= b.l && b.c <= b.h && b.c >= b.l && b.l > 0)) { pend = { why: 'bad', slot: s }; break; }
          // 首次可知時間：收棒、到手、前面缺口補齊、無成交確認、換算比例，取最晚的
          knownAt = Math.max(knownAt, b.arr, s.end, adj && adj.known || 0);
          seq.push({ ...s, h: b.h, l: b.l, c: b.c, arr: b.arr, known: knownAt, late: knownAt > s.end + (o.lag || 0) * MIN, adj: adj || undefined });
          price = b.c; adj = null; continue;
        }
        const nt = o.noTrade && o.noTrade[s.start];
        if (nt != null && nt >= s.end && nt <= now) { knownAt = Math.max(knownAt, nt); continue; }
        const due = s.end + (o.lag || 0) * MIN;
        pend = due <= now || laterFinal(o, s, now) ? { why: arrived.length ? 'partial' : 'gap', slot: s } : { why: 'wait', slot: s };
        break;
      }
      if (pend) break;
    }
    const lastDay = seq.length ? seq[seq.length - 1].day : '';
    const stale = Object.keys(o.events || {}).some(d => d > lastDay && d <= today);   // 上次的棒之後有過事件，舊價格不能直接比
    return { seq, pend, tail: adj, stale };
  }
  function laterFinal(o, s, now) {
    for (const [k, v] of o.bars) {
      if (+k <= s.start || +k >= now) continue;
      const x = slotsOf(ymdOf(+k), o.tf).find(q => q.start === +k);
      if (x && x.end <= now && list(v).some(b => b.arr <= now && isFinal(b, x))) return true;
    }
    return false;
  }

  /*
   * Yahoo 回傳 → 棒。
   * 只收「剛好在棒的開始時間」的那筆，和 13:30 的收盤撮合（併進尾棒，只算一次）；其他時間（盤中快照、盤後）都不收。
   * 同一時間重複且內容相同只算一次，內容不同就是衝突，兩筆都留給 asOf 判成待核。
   * 空值不略過：那根沒有可信值，asOf 會看成缺口。src 用來源自己說的最新行情時間。
   */
  function parseYahoo(json, tf, fetchedAt) {
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
    const q = r.indicators.quote[0], meta = r.meta || {}, src = meta.regularMarketTime ? meta.regularMarketTime * 1000 : null;
    const parts = new Map();
    r.timestamp.forEach((ts, i) => {
      const t = ts * 1000, slots = slotsOf(ymdOf(t), tf), tail = slots[slots.length - 1];
      const s = slots.find(x => x.start === t) || (t === tail.end ? tail : null);
      if (!s) return;
      const v = { h: q.high[i], l: q.low[i], c: q.close[i] }, p = parts.get(s.start) || { main: [], close: [] }, to = t === s.start ? p.main : p.close;
      if (!to.some(x => same(x, v))) to.push(v);
      parts.set(s.start, p);
    });
    const out = new Map(), nulls = [];
    [...parts.keys()].sort((a, b) => a - b).forEach(k => {
      const { main, close } = parts.get(k);
      if (!main.length || main.concat(close).some(v => v.h == null || v.l == null || v.c == null)) { nulls.push(k); return; }
      const got = [];
      main.forEach(m => (close.length ? close : [m]).forEach(z => got.push({ h: Math.max(m.h, z.h), l: Math.min(m.l, z.l), c: z.c, arr: fetchedAt, src })));
      out.set(k, got.length > 1 ? got : got[0]);
    });
    const splits = {};
    Object.values((r.events && r.events.splits) || {}).forEach(e => { splits[ymdOf(e.date * 1000)] = { num: e.numerator, den: e.denominator }; });
    const divs = Object.values((r.events && r.events.dividends) || {}).map(e => ymdOf(e.date * 1000));
    return { bars: out, nulls, splits, divs };
  }

  // 十進位數字 → 整數比，約分。不是有限的正數就回傳 null
  function dec(x) {
    const m = typeof x === 'number' || typeof x === 'string' ? /^(\d+)(?:\.(\d+))?$/.exec(String(x)) : null;
    if (!m) return null;
    const f = m[2] || '', n = BigInt(m[1] + f);
    return n > 0n ? [n, 10n ** BigInt(f.length)] : null;
  }
  function ratio(n, d) { let a = n, b = d; while (b) [a, b] = [b, a % b]; return { num: String(n / a), den: String(d / a) }; }

  /*
   * 價格換算因子：只接受交易所公布的「前收盤價」和「參考價」。
   * seriesPrev = 我們手上序列在事件前的收盤。先核對它是哪一種尺度，對不上就待核。
   */
  function factorOf(seriesPrev, off, split) {
    const no = { unknown: true }, P = off && dec(off.prev), R = off && dec(off.ref);
    if (!P || !R || !(seriesPrev > 0) || !isFinite(seriesPrev)) return no;
    const near = (a, b) => Math.abs(a - b) <= Math.max(0.006, b * 1e-5);
    const prev = Number(off.prev), ref = Number(off.ref), base = [R[0] * P[1], R[1] * P[0]];
    if (near(seriesPrev, prev)) return ratio(...base);                               // 還沒調整過
    if (split) {                                                                      // 來源已經先除過股數
      const n = dec(split.num), d = dec(split.den);
      if (!n || !d) return no;
      if (near(seriesPrev, prev * Number(split.den) / Number(split.num))) return ratio(base[0] * n[0] * d[1], base[1] * n[1] * d[0]);
    }
    if (near(seriesPrev, ref)) return { num: '1', den: '1' };                        // 來源已經完全調整
    return no;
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

  const api = { FRAMES, LAG, MIN, dayMs, ymdOf, hm, slotsOf, asOf, parseYahoo, factorOf, legalPrice, isFinal };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TBARS = api;
})(typeof window !== 'undefined' ? window : this);
