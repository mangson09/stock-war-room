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
      const back = DAYS - 1 - i, k = sc.ex && back >= sc.ex.back ? sc.ex.prev / sc.ex.ref : 1;   // 除息前的原始價格較高
      const s15 = K.slotsOf(day, 'm15');
      s15.forEach((s, j) => {
        drift = drift * 0.9 + (r() - 0.5) * nz * 2;
        const x = back + 1 - (j + 1) / s15.length, c0 = at(x) * (1 + drift), o0 = prev, w = nz * 0.7;
        const c = snap(c0 * k), o = snap(o0 * k), h = snap(Math.max(c, o) * (1 + r() * w)), l = snap(Math.min(c, o) * (1 - r() * w));
        prev = c0;
        m15.set(s.start, { o, h: Math.max(h, c, o), l: Math.min(l, c, o), c, arr: s.end });
      });
      const roll = (tf, out) => K.slotsOf(day, tf).forEach(s => {
        const g = s15.filter(x => x.start >= s.start && x.end <= s.end).map(x => m15.get(x.start));
        out.set(s.start, { o: g[0].o, h: Math.max(...g.map(b => b.h)), l: Math.min(...g.map(b => b.l)), c: g[g.length - 1].c, arr: s.end });
      });
      roll('h1', h1); roll('d1', d1);
    });
    const ev = {};
    if (sc.ex) ev[days[DAYS - sc.ex.back]] = sc.ex.unknown ? { unknown: true } : { num: Math.round(sc.ex.ref * 1e4), den: Math.round(sc.ex.prev * 1e4) };
    const cut = (map, n) => { const from = K.dayMs(days[DAYS - n]); return new Map([...map].filter(([k]) => k >= from)); };
    const inp = {
      kind: 'stock',
      d1: { tf: 'd1', days, bars: d1, events: ev, lag: 30 },
      h1: { tf: 'h1', days: days.slice(-240), bars: cut(h1, 240), events: ev, lag: 2 },
      m15: { tf: 'm15', days: days.slice(-60), bars: cut(m15, 60), events: ev, lag: 2 },
    };
    if (sc.drop) sc.drop.forEach(([tf, back, slot]) => inp[tf].bars.delete(K.slotsOf(days[DAYS - 1 - back], tf)[slot || 0].start));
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
    { id: 'exdiv', name: '剛除息', seed: 1, way: UP.concat([[9, 116], [3, 108.5], [1, 107], [0, 109.5]]), ex: { back: 2, prev: 114, ref: 108.3 } },
  ];
  const api = { SCENES, build, days };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TDEMO = api;
})(typeof window !== 'undefined' ? window : this);
