/*
 * 唯讀頁面用的假行情。所有價格都是程式編的，沒有任何真實股票。
 * 先編 15 分鐘的走勢，再合成 60 分鐘和日線，所以三個週期的價格一定對得起來。
 */
(function (root) {
  'use strict';
  const K = typeof module !== 'undefined' && module.exports ? require('./bars.js') : root.TBARS;
  const rnd = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const tick = p => (p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : 1);
  const snap = p => { const t = tick(p); return Math.round(Math.round(p / t) * t * 100) / 100; };
  const LAST = '2026-12-24', DAYS = 440;
  // 假日曆：只跳過週末
  const days = (() => { const o = []; let t = Date.parse(LAST + 'T00:00:00Z'); while (o.length < DAYS) { const w = new Date(t).getUTCDay(); if (w && w < 6) o.unshift(new Date(t).toISOString().slice(0, 10)); t -= 86400000; } return o; })();

  // way：[距離最後一天幾天, 價格]，中間用直線加上小雜訊
  function build(sc) {
    const r = rnd(sc.seed || 1), way = sc.way, first = way[0][0], base = way[0][1];
    const at = x => { // x = 距離最後一天幾天（可以有小數）
      if (x >= first) return base + Math.sin((x - first) / 9) * base * 0.035 + Math.sin((x - first) / 31) * base * 0.03;
      for (let i = 1; i < way.length; i++) if (x >= way[i][0]) { const [a, p] = way[i - 1], [b, q] = way[i]; return p + (q - p) * (a - x) / (a - b); }
      return way[way.length - 1][1];
    };
    const m15 = new Map(), h1 = new Map(), d1 = new Map(), nz = sc.noise || 0.0035;
    let prev = at(DAYS), drift = 0;
    days.forEach((day, i) => {
      const back = DAYS - 1 - i, k = sc.ex && back > sc.ex.back ? 1 / sc.ex.ratio : 1;   // 除息前的原始價格較高
      const s15 = K.slotsOf(day, 'm15');
      s15.forEach((s, j) => {
        drift = drift * 0.9 + (r() - 0.5) * nz * 2;
        const x = back + 1 - (j + 1) / s15.length, c0 = at(x) * (1 + drift), o0 = prev, w = nz * 0.7;
        const c = snap(c0 * k), o = snap(o0 * k), h = snap(Math.max(c, o) * (1 + r() * w)), l = snap(Math.min(c, o) * (1 - r() * w));
        prev = c0;
        m15.set(s.start, { o, h: Math.max(h, c, o), l: Math.min(l, c, o), c, arr: s.end, src: s.end });
      });
      const roll = (tf, out) => K.slotsOf(day, tf).forEach(s => {
        const g = s15.filter(x => x.start >= s.start && x.end <= s.end).map(x => m15.get(x.start));
        out.set(s.start, { o: g[0].o, h: Math.max(...g.map(b => b.h)), l: Math.min(...g.map(b => b.l)), c: g[g.length - 1].c, arr: s.end, src: s.end });
      });
      roll('h1', h1); roll('d1', d1);
    });
    const ev = {};
    if (sc.ex) {   // 官方公告：前收盤價就是假行情真正的前收，參考價照比例算，前一天傍晚公布
      const i = DAYS - 1 - sc.ex.back, prev = d1.get(K.slotsOf(days[i - 1], 'd1')[0].start).c;
      ev[days[i]] = sc.ex.unknown ? { unknown: true } : { prev, ref: Math.round(prev * sc.ex.ratio * 100) / 100, known: K.dayMs(days[i - 1]) + 18 * 3600000 };
    }
    // 假日曆：開市日就是 days，平日沒有休市；日曆和除權息都核對到最後一天
    const cal = { closed: [], cover: LAST, events: ev, evCover: LAST };
    const cut = (map, n) => { const from = K.dayMs(days[DAYS - n]); return new Map([...map].filter(([k]) => k >= from)); };
    const inp = {
      kind: 'stock',
      d1: { tf: 'd1', days, bars: d1, ...cal, lag: 30 },
      h1: { tf: 'h1', days: days.slice(-240), bars: cut(h1, 240), ...cal, lag: 2 },
      m15: { tf: 'm15', days: days.slice(-60), bars: cut(m15, 60), ...cal, lag: 2 },
    };
    if (sc.drop) sc.drop.forEach(([tf, back, slot]) => inp[tf].bars.delete(K.slotsOf(days[DAYS - 1 - back], tf)[slot || 0].start));
    // 確認永久補不到：缺棒隔天 18:00 才確認
    if (sc.lost) sc.lost.forEach(([tf, back]) => { const s = K.slotsOf(days[DAYS - 1 - back], tf)[0]; inp[tf].bars.delete(s.start); inp[tf].lost = { ...inp[tf].lost, [s.start]: s.end + 28.5 * 3600000 }; });
    // 同一根收到兩個同樣可信、收盤不同的版本
    if (sc.dup) sc.dup.forEach(([tf, back, c]) => { const k = K.slotsOf(days[DAYS - 1 - back], tf)[0].start, b = inp[tf].bars.get(k), v = { ...b, h: Math.max(b.h, c), l: Math.min(b.l, c), trusted: true }; inp[tf].bars.set(k, [v, { ...v, c }]); });
    // 舊棒的資料在最後一天才有變化：conflict 收到不同版本（可再撤回）；fill 補到原本確認補不到的那根（可再核對）；odd 整批時間無法辨識；slot 有一筆時間對不到這根；bad 收棒時先收到不合理的收盤，後來才更正；hole 收棒時只有對不到時槽的資料、沒有主筆，後來才補齊
    if (sc.late) sc.late.forEach(([tf, back, what, q = {}]) => {
      const T = h => Date.parse(`${LAST}T${h}:00+08:00`), s = K.slotsOf(days[DAYS - 1 - back], tf)[q.slot || 0], b = inp[tf].bars.get(s.start), t = T(q.at || '11:05');
      if (what === 'conflict') { const v = { ...b, h: Math.max(b.h, q.c), l: Math.min(b.l, q.c) }; inp[tf].bars.set(s.start, [v, { ...v, c: q.c, arr: t, ...(q.gone ? { gone: T(q.gone) } : {}) }]); }
      else if (what === 'odd') inp[tf].bars.set(s.start, { ...b, odd: true });
      else if (what === 'slot') inp[tf].bars.set(s.start, { ...b, odd: 'slot' });
      else if (what === 'hole') inp[tf].bars.set(s.start, [{ h: NaN, l: NaN, c: NaN, arr: s.end, src: s.end, odd: 'slot', hole: true }, { ...b, rev: 1, arr: t }]);
      else if (what === 'bad') inp[tf].bars.set(s.start, [{ ...b, c: b.c * 10 }, { ...b, rev: 1, arr: t }]);
      else { inp[tf].bars.set(s.start, { ...b, arr: t }); inp[tf].lost = { [s.start]: s.end + 28.5 * 3600000 }; if (q.ok) inp[tf].checked = { [s.start]: T(q.ok) }; }
    });
    const T1 = h => Date.parse(`${LAST}T${h}:00+08:00`);
    if (sc.evAt) (sc.evAt[0] === 'all' ? ['d1', 'h1', 'm15'] : [sc.evAt[0]]).forEach(tf => { inp[tf].events = { [LAST]: { ...ev[LAST], known: T1(sc.evAt[1]) } }; });
    if (sc.evD) inp.d1.events = { [LAST]: { ...ev[LAST], known: T1(sc.evD) } };
    if (sc.evPrev) ['d1', 'h1', 'm15'].forEach(tf => { const e = inp[tf].events[LAST]; inp[tf].events = { [LAST]: { ...e, prev: e.prev + sc.evPrev } }; });   // 公告的前收盤價跟手上的收盤對不上
    if (sc.evOk) ['d1', 'h1', 'm15'].forEach(tf => { inp[tf].evCover = [{ to: days[DAYS - 2], at: 0 }, { to: LAST, at: T1(sc.evOk) }]; });   // 事件表幾點才核對到今天
    if (sc.short) { inp[sc.short].days = [LAST]; inp[sc.short].bars = cut(inp[sc.short].bars, 1); inp[sc.short].opt = { fixedA: 2 }; }   // 這個週期從最後一天才開始有資料
    if (sc.noEv) inp[sc.noEv] = { ...inp[sc.noEv], events: {} };
    if (sc.empty) inp[sc.empty].bars = new Map();
    if (sc.part) sc.part.forEach(([tf, slot, h]) => { const k = K.slotsOf(LAST, tf)[slot].start, b = inp[tf].bars.get(k), t = Date.parse(`${LAST}T${h}:00+08:00`); inp[tf].bars.set(k, { ...b, arr: t, src: t }); });
    return { inp, now: Date.parse(`${LAST}T${sc.at || '11:05'}:00+08:00`) };
  }

  const UP = [[70, 84], [62, 80], [52, 92], [44, 86], [30, 106], [23, 99.5]];
  const SCENES = [
    { id: 'pullback', name: '上升中的回檔', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]) },
    { id: 'up', name: '上升延續', seed: 1, way: UP.concat([[12, 114], [7, 109], [0, 121]]) },
    { id: 'lost', name: '跌破重要低點', seed: 2, way: UP.concat([[10, 114], [2.5, 98.5], [0, 97.8]]) },
    { id: 'crash', name: '急跌', seed: 1, way: UP.concat([[7, 114], [2, 101], [1, 92], [0, 91]]) },
    { id: 'reclaim', name: '收回後待修復', seed: 1, way: UP.concat([[14, 114], [6, 96.5], [1, 102.5], [0, 103.5]]) },
    { id: 'reversal', name: '反轉為下降', seed: 1, way: UP.concat([[20, 112], [13, 95], [5.5, 102], [1.2, 93], [0, 92.5]]) },
    { id: 'prelim', name: '剛突破', seed: 1, way: [[60, 92], [45, 80], [32, 94], [20, 85], [1, 97], [0, 97.5]] },
    { id: 'unheld', name: '突破沒守住', seed: 1, way: [[60, 92], [45, 80], [32, 94], [20, 85], [5, 98], [1, 91.5], [0, 91]] },
    { id: 'timeout', name: '拖太久，方向未明', seed: 1, way: [[110, 84], [102, 80], [92, 92], [84, 86], [70, 106], [63, 99.5], [52, 114], [44, 97], [0, 97.5]] },
    { id: 'down', name: '下降中的反彈', seed: 1, way: [[70, 116], [62, 120], [52, 108], [44, 114], [30, 94], [23, 101], [9, 84], [3, 91], [0, 92]] },
    { id: 'nodaily', name: '日線缺資料', seed: 1, way: UP.concat([[9, 116], [3, 108.5], [1, 107], [0, 109.5]]), drop: [['d1', 4]] },
    { id: 'noh1', name: '60 分缺資料', seed: 1, way: UP.concat([[9, 116], [3, 108.5], [1, 107], [0, 109.5]]), drop: [['h1', 1, 2]] },
    { id: 'exdiv', name: '剛除息', seed: 1, way: UP.concat([[9, 116], [3, 108.5], [1, 107], [0, 109.5]]), ex: { back: 1, ratio: 0.95 } },
    { id: 'twice', name: '兩輪跌破都沒解除', seed: 8, way: [[174, 84], [166, 80], [156, 92], [148, 86], [134, 106], [127, 99.5], [116, 114], [110, 96], [66, 96], [63, 91], [58, 101], [53, 95.5], [48, 104], [44, 94], [0, 94]] },
    { id: 'exday', name: '除息日盤中', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 } },
    { id: 'exunknown', name: '除息比例未核實', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9, unknown: true } },
    { id: 'wait', name: '60 分等更新', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), part: [['h1', 1, '10:15']], at: '11:01' },
    { id: 'nobars', name: '完全沒有日線', seed: 1, way: UP.concat([[9, 116], [3, 108.5], [1, 107], [0, 109.5]]), empty: 'd1' },
    { id: 'conflict', name: '同一天兩種收盤', seed: 2, way: UP.concat([[10, 114], [2.5, 98.5], [0, 97.8]]), dup: [['d1', 1, 116]] },
    { id: 'clash', name: '除息資料不一致', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 }, noEv: 'd1' },
    { id: 'exgap', name: '除息日缺日線收盤', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 }, drop: [['d1', 0]], at: '14:10' },
    { id: 'm15wait', name: '15 分等更新', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), part: [['m15', 7, '10:55']], at: '11:01' },
    { id: 'before', name: '舊資料起爭議以前', seed: 2, way: UP.concat([[10, 114], [2.5, 98.5], [0, 97.8]]), late: [['d1', 2, 'conflict', { c: 112 }]], at: '11:04' },
    { id: 'dispute', name: '舊資料起爭議以後', seed: 2, way: UP.concat([[10, 114], [2.5, 98.5], [0, 97.8]]), late: [['d1', 2, 'conflict', { c: 112 }]] },
    { id: 'backfill', name: '補件剛到', seed: 1, way: [[112, 84], [104, 80], [94, 92], [86, 86], [72, 106], [65, 99.5], [54, 114], [46, 97], [38, 92], [30, 96], [20, 88], [13, 97], [8, 93], [1, 100], [0, 100.5]], late: [['d1', 42, 'fill']] },
    { id: 'gaptwo', name: '缺口後又缺一根', seed: 2, way: UP.concat([[17, 114], [13, 98], [9, 96], [4, 101], [0, 99]]), lost: [['d1', 9]], drop: [['d1', 4]] },
    { id: 'h1risk', name: '60 分失守後缺資料', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), drop: [['h1', 2, 2]] },
    { id: 'exfirst', name: '60 分第一天就除息', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 }, noEv: 'd1', short: 'h1' },
    { id: 'settled', name: '爭議結束，補件未核', seed: 1, way: [[112, 84], [104, 80], [94, 92], [86, 86], [72, 106], [65, 99.5], [54, 114], [46, 97], [38, 92], [30, 96], [20, 88], [13, 97], [8, 93], [1, 100], [0, 100.5]], late: [['d1', 47, 'conflict', { c: 113, gone: '11:15' }], ['d1', 42, 'fill', { at: '11:10' }]], at: '11:20' },
    { id: 'refpause', name: '補件前參考段也失守', seed: 1, way: [[112, 84], [104, 80], [94, 92], [86, 86], [72, 106], [65, 99.5], [54, 114], [46, 97], [36, 90], [23, 95], [19, 84], [15, 94], [12, 88], [7, 104], [3, 86], [0, 84]], late: [['d1', 42, 'fill']] },
    { id: 'h1check', name: '60 分補件已核對', seed: 4, way: UP.concat([[12, 114], [7, 107], [5, 111], [4, 105], [0, 121]]), late: [['h1', 3, 'fill', { slot: 0, at: '11:01', ok: '11:03' }]] },
    { id: 'exlate', name: '60 分公告還沒到', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 }, evAt: ['h1', '11:15'], short: 'h1' },
    { id: 'oddts', name: '60 分時間欄異常', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), late: [['h1', 0, 'odd', { slot: 1 }]] },
    { id: 'firstbad', name: '先收到壞資料再更正', seed: 2, way: UP.concat([[10, 114], [2.5, 98.5], [2, 98], [1, 118], [0, 118]]), late: [['d1', 1, 'bad', { at: '11:05' }]], at: '11:10' },
    { id: 'evwait', name: '今天公告還沒核對完', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), ex: { back: 0, ratio: 0.9 }, evAt: ['all', '11:15'], evOk: '11:15' },
    { id: 'evlate', name: '一邊先收到公告', seed: 4, way: UP.concat([[12, 114], [7, 107], [5, 111], [4, 105], [1, 116], [0, 113]]), ex: { back: 0, ratio: 0.9 }, evAt: ['h1', '11:15'], evD: '10:30' },
    { id: 'offsec', name: '60 分尾盤差一秒', seed: 4, noise: 0.005, way: UP.concat([[12, 112], [5, 103], [2, 105.5], [1, 103.5], [0, 104.5]]), late: [['h1', 0, 'slot', { slot: 4 }]], at: '13:35' },
    { id: 'evbad', name: '公告前收對不上', seed: 4, way: UP.concat([[12, 114], [7, 107], [5, 111], [4, 105], [1, 116], [0, 113]]), ex: { back: 0, ratio: 0.9 }, evAt: ['all', '10:30'], evPrev: 1 },
    { id: 'notail', name: '60 分尾盤缺主筆再補', seed: 4, way: UP.concat([[12, 114], [7, 107], [5, 111], [4, 105], [1, 116], [0.21, 103], [0.2, 103], [0, 122]]), late: [['h1', 0, 'hole', { slot: 4, at: '13:35' }]], at: '13:36' },
    { id: 'gapwarm', name: '缺口後累積中', seed: 2, way: UP.concat([[17, 114], [13, 98], [9, 96], [4, 101], [0, 99]]), lost: [['d1', 9]] },
    { id: 'gapref', name: '缺口後獨立參考', seed: 1, way: [[112, 84], [104, 80], [94, 92], [86, 86], [72, 106], [65, 99.5], [54, 114], [46, 97], [38, 92], [30, 96], [20, 88], [13, 97], [8, 93], [1, 100], [0, 100.5]], lost: [['d1', 42]] },
  ];
  const api = { SCENES, build, days };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TDEMO = api;
})(typeof window !== 'undefined' ? window : this);
