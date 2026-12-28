/*
 * 盤中參考版的假資料頁專用（demo.html）。所有價格都是程式編的，沒有任何真實股票。
 * 把讀取行情的動作整個換成假資料，畫面走的還是正式那一套程式。正式頁（index.html）不載入這個檔案。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, K = node ? require('./bars.js') : root.TBARS, D = node ? require('./data.js') : root.TDATA;
  const NOW = Date.parse('2026-12-29T11:07:00+08:00'), LAST = '2026-12-28', TODAY = '2026-12-29', N = 320;
  const days = (() => { const o = [TODAY], shut = new Set(D.closed); let t = Date.parse(TODAY); while (o.length < N) { t -= 864e5; const y = new Date(t).toISOString().slice(0, 10), w = new Date(t).getUTCDay(); if (w % 6 && !shut.has(y)) o.unshift(y); } return o; })();
  const rnd = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const snap = p => { const t = p < 50 ? 0.05 : p < 100 ? 0.1 : 0.5; return Math.round(Math.round(p / t) * t * 100) / 100; };
  const UP = [[70, 84], [62, 80], [52, 92], [44, 86], [30, 106], [23, 99.5]], DOWN = UP.map(([d, p]) => [d, 200 - p]);
  // way：[距離今天收盤幾天, 價格]，中間用直線加小雜訊
  const SCENES = {
    1001: { name: '假股甲', seed: 10, noise: 0.002, way: UP.concat([[14, 112], [11, 107.5], [7, 122.5], [5.8, 117.1], [4.8, 120.5], [3.4, 114.1], [2.4, 117.8], [0, 109.7]]) },
    1002: { name: '假股乙', seed: 1, noise: 0.002, way: UP.concat([[12, 114], [7, 109], [0, 121]]) },
    1003: { name: '假股丙', seed: 3, noise: 0.002, way: DOWN.concat([[14, 88.0], [11, 92.5], [7, 79.9], [5.8, 84.2], [4.8, 82.4], [3.4, 86.8], [2.4, 86.0], [0, 90.4]]) },
    1004: { name: '假股丁', seed: 2, noise: 0.002, way: UP.concat([[10, 114], [4.6, 95.5], [3.4, 98], [2.6, 96.5], [1.4, 98.5], [1, 97.8], [0, 101]]) },
    1005: { name: '假股戊', seed: 3, noise: 0.002, way: UP.concat([[12, 114], [7, 109], [1, 118], [0, 94.5]]) },
    1006: { name: '假股己', seed: 5, noise: 0.002, way: UP.concat([[12, 114], [7, 109], [0, 121]]), drop: true },
    1007: { name: '假股庚', seed: 7, noise: 0.002, way: UP.concat([[12, 114], [7, 109], [0, 118]]), hole: true },
  };
  function make(sc) {
    const r = rnd(sc.seed), way = sc.way, m15 = [], h1 = [], d1 = []; let prev = null, drift = 0;
    const at = x => { if (x >= way[0][0]) return way[0][1] + Math.sin((x - way[0][0]) / 9) * 3 + Math.sin((x - way[0][0]) / 31) * 2.5; for (let i = 1; i < way.length; i++) if (x >= way[i][0]) { const [a, p] = way[i - 1], [b, q] = way[i]; return p + (q - p) * (a - x) / (a - b); } return way[way.length - 1][1]; };
    days.forEach((day, i) => {
      const s15 = K.slotsOf(day, 'm15'), got = s15.map((s, j) => {
        drift = drift * 0.9 + (r() - 0.5) * sc.noise * 2;
        const c = snap(at(N - i - (j + 1) / s15.length) * (1 + drift)), o = prev == null ? c : prev, h = snap(Math.max(o, c) * (1 + r() * sc.noise)), l = snap(Math.min(o, c) * (1 - r() * sc.noise)); prev = c;
        return { t: s.start, end: s.end, h: Math.max(h, o, c), l: Math.min(l, o, c), c };
      });
      const roll = tf => K.slotsOf(day, tf).map(s => { const g = got.filter(b => b.t >= s.start && b.end <= s.end); return { t: s.start, end: s.end, h: Math.max(...g.map(b => b.h)), l: Math.min(...g.map(b => b.l)), c: g[g.length - 1].c }; });
      m15.push(...got); h1.push(...roll('h1')); d1.push(...roll('d1'));
    });
    const done = a => a.filter(b => b.end <= NOW).map(({ t, h, l, c }) => ({ t, h, l, c })), cut = (a, n) => a.filter(b => b.t >= K.dayMs(days[N - n]));
    const minute = { h1: { lag: 5, bars: done(cut(h1, 240)) }, m15: { lag: 5, bars: done(cut(m15, 60)) } };
    if (sc.hole) minute.h1.bars.splice(-3, 1);           // 60 分鐘中間少一根
    return { d1: d1.filter(b => b.end <= NOW), minute };
  }
  const all = Object.fromEntries(Object.entries(SCENES).map(([k, v]) => [k, { ...v, ...make(v) }])), roc = y => `${+y.slice(0, 4) - 1911}${y.slice(5, 7)}${y.slice(8)}`;
  function yahoo(code) {
    const s = all[code], a = s.d1.map((b, i) => (s.drop && i === s.d1.length - 6 ? { ...b, h: null, l: null, c: null } : b));   // 日線中間少一天
    return { chart: { result: [{ timestamp: a.map(b => b.t / 1000), meta: {}, events: {}, indicators: { quote: [{ high: a.map(b => b.h), low: a.map(b => b.l), close: a.map(b => b.c), volume: a.map(() => 1000) }] } }] } };
  }
  const list = () => Object.entries(all).map(([Code, s]) => { const b = s.d1[s.d1.length - 1]; return { Date: roc(LAST), Code, Name: s.name, TradeVolume: '1000', HighestPrice: String(b.h), LowestPrice: String(b.l), ClosingPrice: String(b.c) }; });
  const ahead = () => [{ Date: roc('2027-01-05'), Code: '1999' }];
  const answer = url => { const m = /chart\/(\d+)\./.exec(url); return m ? yahoo(m[1]) : /TWT48U/.test(url) ? ahead() : /STOCK_DAY_ALL/.test(url) ? list() : []; };
  const api = { NOW, CODES: Object.keys(SCENES), all, yahoo, list, ahead };
  if (node) { module.exports = api; return; }
  root.TDEMO = api; Date.now = () => NOW;
  root.fetch = async u => ({ ok: true, status: 200, json: async () => answer(decodeURIComponent(String(u))) });   // 這一頁完全不連網
  root.TMINUTE = async code => all[code].minute;
})(typeof window !== 'undefined' ? window : this);
