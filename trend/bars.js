/*
 * 多週期趨勢診斷：資料整理（收棒時間、缺棒、晚到、價格還原、顯示價位）
 * ------------------------------------------------------------
 * 純函式，不連網。輸入是「資料來源回傳的內容」，輸出是引擎可以吃的 K 棒順序。
 * 原則：不確定就標「待核」，不猜、不補假棒、不跳過缺口。
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.TREND;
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

  const same = (a, b) => a.h === b.h && a.l === b.l && a.c === b.c;
  const list = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const num = Number.isFinite;

  /*
   * 一筆資料的時間可不可信。三種時間用途不同，不能互相代替：
   *   trade 最後成交時間（只供參考，不拿來判斷收棒）；src 來源證明資料已完整涵蓋到幾點；arr 我們幾點收到
   * final 終值：收棒時間 ≤ src ≤ arr。partial 只是盤中快照，時間過了也不會變終值。
   * time 時間自相矛盾：沒有收到時間，或涵蓋時間比收到時間還晚。等時鐘走過去也不會變可信。
   */
  function grade(b, s) {
    if (!num(b.arr) || (b.src != null && (!num(b.src) || b.src > b.arr))) return 'time';
    return b.src != null && b.src >= s.end ? 'final' : 'partial';
  }
  const isFinal = (b, s) => grade(b, s) === 'final';
  // 優先級：官方核實過的在前；同級裡，只有來源標明是正式更正的（rev 1、2…）才能取代舊版
  const rank = b => (b.trusted ? 1e6 : 0) + (Number.isInteger(b.rev) && b.rev > 0 ? b.rev : 0);

  // 站在時間 t，這一根有沒有唯一可信的答案。結果只看內容，跟資料排列順序無關
  function resolve(o, s, t) {
    const got = list(o.bars.get(s.start)).filter(b => !(b.arr > t) && !(b.gone <= t)), nt = o.noTrade && o.noTrade[s.start];
    if (num(nt) && nt >= s.end && nt <= t) return got.length ? { why: 'trade' } : { skip: true };   // 說沒成交，卻又有成交資料
    const fin = got.filter(b => isFinal(b, s));
    if (!fin.length) return { why: got.some(b => grade(b, s) === 'time') ? 'time' : got.length ? 'partial' : 'gap' };
    const best = Math.max(...fin.map(rank)), g = fin.filter(b => rank(b) === best);
    if (!g.every(E.validBar)) return { why: 'bad' };
    return g.every(b => same(b, g[0])) ? { bar: g[0], resent: Math.max(...g.map(b => b.arr)) } : { why: 'conflict' };
  }
  // 現在這個答案，在哪些時段就已經成立。重送相同內容不會改晚；中間曾經矛盾的時段會被扣掉
  function heldSince(o, s, now, r) {
    const nt = o.noTrade && o.noTrade[s.start], at = [...new Set(list(o.bars.get(s.start)).flatMap(b => [b.arr, b.gone]).concat(nt).filter(t => num(t) && t <= now))].sort((x, y) => x - y), out = [];
    at.forEach((t, i) => {
      const q = resolve(o, s, t);
      if (r.skip ? q.skip : q.bar && same(q.bar, r.bar)) out.push([t, i + 1 < at.length ? at[i + 1] : Infinity]);
    });
    return out;
  }
  const overlap = (A, B) => A.flatMap(([a, b]) => B.map(([c, d]) => [Math.max(a, c), Math.min(b, d)])).filter(([a, b]) => a < b);

  // 核對範圍可以是一個日期，也可以是一串 {to 核對到哪天, at 幾點核對完}。回傳某一天是幾點核對好的，沒有就是 null
  function checkedAt(v, day, now) {
    if (!Array.isArray(v)) return day <= (v || '') ? -Infinity : null;
    const a = v.filter(x => num(x.at) && x.at <= now && x.to >= day).map(x => x.at);
    return a.length ? Math.min(...a) : null;
  }

  /*
   * 站在時間 now 往回看，排出引擎可用的順序。
   * days     交易日清單；closed 確認休市的平日；cover 日曆核對到哪一天
   * events   公司事件 {日期: {prev, ref, split?, known} 或 {unknown:true}}；evCover 事件核對到哪一天
   * bars     Map，鍵是棒的開始時間，值是一筆或多筆 {h,l,c, arr, src, trade?, trusted?, rev? 正式更正序號, gone? 來源撤回時間}
   * noTrade  已確認整根沒有成交 {開始時間: 確認時間}，不造棒也不算缺口；確認時間要在收棒之後
   * lost     已確認永久補不到 {開始時間: 確認時間}。原紀錄仍停在這裡待核，只允許另起獨立參考
   * clash    不同週期說法不一致的事件日
   * lag      收棒後幾分鐘內還沒到算正常
   * from     只給獨立參考用：{after 從這根之後開始, known 永久缺棒的確認時間}
   * 回傳 seq 可用的棒、pend 停在哪裡和原因、tail 已生效但還沒有完成棒可套用的換算、stale 上次價位還沒換算
   */
  function asOf(o, now, from) {
    const today = ymdOf(now), closed = new Set(o.closed || []), inDays = new Set(o.days), clash = o.clash || new Set();
    const seq = [], evDays = Object.keys(o.events || {}).concat([...clash]), done = new Set();
    let pend = null, adj = null, price = null, prevDay = '', win = [[from ? from.known : -Infinity, Infinity]];
    // 從第一個交易日到今天，每一天都要說得出是開市還是休市；超過日曆核對範圍的一律不算知道
    const all = [];
    for (let t = from ? dayMs(ymdOf(from.after)) : o.days.length ? dayMs(o.days[0]) : now; t <= now; t += 86400000) {
      const y = ymdOf(t), w = new Date(t + TW).getUTCDay(), known = checkedAt(o.cover, y, now);
      if (known != null && inDays.has(y)) all.push([y, known]);
      else if (known == null || (w && w < 6 && !closed.has(y))) all.push([y, null]);
    }
    for (const [day, calKnown] of all) {
      const first = slotsOf(day, o.tf)[0], evKnown = checkedAt(o.evCover, day, now);
      if (calKnown == null) { pend = { why: 'calendar', slot: first }; break; }
      if (evKnown == null) { pend = { why: 'events', slot: first }; break; }
      win = overlap(win, [[Math.max(calKnown, evKnown), Infinity]]);
      const e = o.events && o.events[day];
      if (price != null && clash.has(day)) { pend = { why: 'mismatch', slot: first }; break; }
      // 事件寫在沒開市的日子，不知道該算哪一天生效
      if (price != null && evDays.some(x => x > prevDay && x < day)) adj = { unknown: true };
      prevDay = day;
      if (e && (price != null || (e.unknown && !from))) {
        // 用手上序列的前收盤去核對官方公告，對不上、沒寫公告時間都待核
        const f = e.unknown || !num(e.known) || e.known > now ? { unknown: true } : factorOf(price, { prev: e.prev, ref: e.ref }, e.split);
        const next = f.unknown ? 0 : price * Number(f.num) / Number(f.den);
        if (f.unknown || !E.validPrice(Math.round(next * 1e6) / 1e6)) adj = { unknown: true };
        else if (!(adj && adj.unknown)) {
          price = next; done.add(day);
          win = overlap(win, [[e.known, Infinity]]);
          adj = { day, ...(adj ? ratio(BigInt(adj.num) * BigInt(f.num), BigInt(adj.den) * BigInt(f.den)) : f), known: Math.max(e.known, adj ? adj.known : 0) };
        }
      } else if (e && !e.unknown) done.add(day);
      for (const s of slotsOf(day, o.tf)) {
        if (from && s.start <= from.after) continue;
        if (s.end > now) break;                       // 還沒收完，不用
        const r = resolve(o, s, now);
        if (r.why) {
          const due = s.end + (o.lag || 0) * MIN, miss = r.why === 'gap' || r.why === 'partial', lost = o.lost && o.lost[s.start];
          pend = miss && due > now && !laterFinal(o, s, now) ? { why: 'wait', slot: s } : { why: r.why, slot: s };
          if (miss && pend.why !== 'wait' && num(lost) && lost >= s.end && lost <= now) pend.lost = Math.max(lost, win[0][0]);
          break;
        }
        win = overlap(win, heldSince(o, s, now, r));
        if (r.skip) continue;
        // 首次可知時間：這一根和前面每一根、日曆、事件、無成交確認「同時」都齊全的最早時刻
        const known = win[0][0];
        seq.push({ ...s, h: r.bar.h, l: r.bar.l, c: r.bar.c, known, resent: r.resent > known ? r.resent : null, late: known > s.end + (o.lag || 0) * MIN, adj: adj || undefined });
        price = r.bar.c; adj = null;
      }
      if (pend) break;
    }
    const lastDay = seq.length ? seq[seq.length - 1].day : '';
    const stale = evDays.some(d => d > lastDay && d <= today && !done.has(d));   // 上次的棒之後有過事件、又還沒換算，舊價格不能直接比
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

  // 同一檔股票，兩個週期對公司事件的說法要一致。回傳兩邊都有舊價格、說法卻不同的日子
  function eventClash(a, b) {
    const key = e => (!e ? 'none' : e.unknown ? 'unknown' : [e.prev, e.ref, e.split ? e.split.num : 1, e.split ? e.split.den : 1].map(Number).join('/'));
    const start = [a.days[0] || '', b.days[0] || ''].sort()[1], A = a.events || {}, B = b.events || {};
    return new Set(Object.keys({ ...A, ...B }).filter(d => d > start && key(A[d]) !== key(B[d])));
  }

  /*
   * Yahoo 回傳 → 棒。
   * 只收「剛好在棒的開始時間」的那筆，和 13:30 的收盤撮合（併進尾棒，只算一次）；其他時間（盤中快照、盤後）都不收。
   * 同一時間重複且內容相同只算一次，內容不同就是衝突，兩筆都留給 asOf 判成待核。
   * 空值不略過：那根沒有可信值，asOf 會看成缺口。
   * Yahoo 只給最後成交時間（trade），不能證明資料已完整涵蓋到收棒，所以 src 要由呼叫的人另外提出證明；沒有就留空，一律不當終值。
   */
  function parseYahoo(json, tf, fetchedAt, coveredTo) {
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
    const q = r.indicators.quote[0], meta = r.meta || {}, trade = meta.regularMarketTime ? meta.regularMarketTime * 1000 : null, src = coveredTo == null ? null : coveredTo;
    const px = v => (v == null ? null : Math.round(v * 1e4) / 1e4);   // Yahoo 的小數帶有尾差，取到小數四位
    const parts = new Map();
    r.timestamp.forEach((ts, i) => {
      const t = ts * 1000, slots = slotsOf(ymdOf(t), tf), tail = slots[slots.length - 1];
      const s = slots.find(x => x.start === t) || (t === tail.end ? tail : null);
      if (!s) return;
      const v = { h: px(q.high[i]), l: px(q.low[i]), c: px(q.close[i]) }, p = parts.get(s.start) || { main: [], close: [] }, to = t === s.start ? p.main : p.close;
      if (!to.some(x => same(x, v))) to.push(v);
      parts.set(s.start, p);
    });
    const out = new Map(), nulls = [];
    [...parts.keys()].sort((a, b) => a - b).forEach(k => {
      const { main, close } = parts.get(k);
      if (!main.length || main.concat(close).some(v => v.h == null || v.l == null || v.c == null)) { nulls.push(k); return; }
      const got = [];
      main.forEach(m => (close.length ? close : [m]).forEach(z => got.push({ h: Math.max(m.h, z.h), l: Math.min(m.l, z.l), c: z.c, arr: fetchedAt, src, trade })));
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

  const api = { FRAMES, LAG, MIN, dayMs, ymdOf, hm, slotsOf, asOf, parseYahoo, factorOf, legalPrice, isFinal, eventClash };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TBARS = api;
})(typeof window !== 'undefined' ? window : this);
