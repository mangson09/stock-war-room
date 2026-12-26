/*
 * 30e 第四節十個假例、第三節四組邊界的假 K 棒與預期結果（依 30h 第三節修正過說明和順序）。
 * 全部是假價格，波幅固定 A = 2（跟 30e 手算相同）。test.js 和唯讀頁面共用同一份。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('./engine.js') : root.TREND, K = node ? require('./bars.js') : root.TBARS, C = node ? require('./card.js') : root.TCARD;
  const mk = (cs, w) => cs.map(c => ({ c, h: r(c + w), l: r(c - w) }));
  const r = x => Math.round(x * 1e6) / 1e6;
  // 前置棒：真的讓引擎從頭走出「上升確立，保護 100，段高 110」
  const LEAD = w => mk([102, 100, 95 + w, 98, 101, 105 - w, 103, 101.5, 100 + w, 102, 104, 106, 108, 110 - w, 108.5, 107, 104, 101], w);
  const LEAD_L2 = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104], 0.5);   // 只到「低 95、高 105、低 100 已知」
  const flip = bars => bars.map(b => ({ ...b, c: r(200 - b.c), h: r(200 - b.l), l: r(200 - b.h) }));
  const c1 = [99, 97, 95, 98, 95.5, 91];
  const L3 = LEAD(0.3); L3[8] = { c: 100.5, h: 100.8, l: 100.2 };                             // 例 3 的保護是 100.2
  const at103 = LEAD(0.5).slice(0, -1).concat(mk([103], 0.5)), at100 = LEAD(0.5).slice(0, -1).concat(mk([100], 0.5));
  const c5 = LEAD(0.5).concat([{ c: 99, h: 112, l: 98.5 }]);

  // 15 根以後 99 走平；逾時例 (d) 另外安排失守後的高 103、低 97、高 101
  // 失守前一根低點先做到 98.5，讓失守棒自己不是轉折低點，這樣 103 之前沒有可配對的低點
  const LEAD_D = LEAD(0.5); LEAD_D[17] = { c: 101, h: 101.5, l: 98.5 };
  const dHead = [99, 101, 102.5, 100, 97.5, 99, 100.5];
  const dPath = dHead.concat(new Array(41 - dHead.length).fill(99));

  const CASES = [
    { id: '例1', name: '階梯下跌', lead: LEAD(0.5), bars: mk(c1, 0.5), show: '收 99、97、95、98、95.5、91', want: ['lost', 'lost', 'crash', 'lost', 'crash', 'est'], end: { just: 'reversal', s: -1, PL: 98.5 }, say: '第 6 根確認反轉，新的保護高點 98.5' },
    { id: '例2', name: '收回後又破低', lead: LEAD(0.5), bars: mk([99, 97, 96.5, 98, 100.6, 101, 99.5, 97.5, 95.5], 0.5), show: '收 99、97、96.5、98、100.6、101、99.5、97.5、95.5', want: ['lost', 'lost', 'lost', 'lost', 'reclaimed', 'reclaimed', 'lost', 'lost', 'est'], end: { just: 'reversal', s: -1, PL: 101.5 }, say: '第 9 根確認反轉，收回過一次不會洗掉證據' },
    { id: '例3', name: '反彈太小', lead: L3, bars: mk([99, 97, 96.5, 96.7, 96.8, 96.6, 96.5, 95.6], 0.3), show: '收 99、97、96.5、96.7、96.8、96.6、96.5、95.6', want: ['lost', 'lost', 'lost', 'lost', 'lost', 'lost', 'lost', 'crash'], end: { s: 1 }, say: '反彈只有 0.9，不夠 1，只標急跌，不說反轉' },
    { id: '例4', name: '單根急跌', lead: at103, bars: mk([90], 0.5), show: '103 一根收到 90', want: ['crash'], end: { s: 1 }, say: '第一根就標急跌，不宣告反轉' },
    { id: '例4b', name: '剛好收在急跌線', lead: at103, bars: mk([96], 0.5), show: '103 一根收到 96', want: ['lost'], end: { s: 1 }, say: '100 減 2 倍波幅是 96，剛好等於只算失守' },
    { id: '例5', name: '失守棒創新高', lead: LEAD(0.5), bars: c5.slice(-1), show: '那一根最高 112、最低 98.5、收 99', want: ['lost'], end: { s: 1, H: 112 }, say: '還沒有失守後的低點和反彈，只是失守；段高取 112，要收高於 112.2 才算修復' },
    { id: '例6', name: '突破後直漲', lead: LEAD_L2, bars: mk([106, 112, 118, 124, 130, 134.5, 133, 132], 0.5), show: '收 106、112、118、124、130、134.5、133、132', want: ['prelim', 'prelim', 'prelim', 'prelim', 'prelim', 'prelim', 'prelim', 'est'], end: { just: 'est', s: 1 }, say: '收 132 時才知道 135 是高點，才寫上升確立' },
    { id: '例7', name: '橫盤 40 根', lead: LEAD(0.5), bars: mk(new Array(42).fill(99), 0.5), show: '失守後每根都收 99', want: new Array(40).fill('lost').concat(['none', 'none']), end: { risk: true }, say: '第 39 根仍失守；第 40 根轉未明，風險保留' },
    { id: '例8', name: '除息', lead: at100, bars: [{ c: 95, h: 95.5, l: 94.9 }], event: { prev: 100, ref: 95 }, show: '前一天收 100，除息參考價 95，收 95', want: ['est'], end: { s: 1, PL: 95, d: 0.19 }, say: '先核對前收盤，再換算：保護變成 95，界線 94.81，沒有失守' },
    { id: '例8b', name: '除息但因子不明', lead: at100, bars: [{ c: 95, h: 95.5, l: 94.9 }], event: { unknown: true }, show: '只知道除息 5 元，沒有參考價', want: ['pending'], end: {}, say: '待核，不猜' },
    { id: '例10', name: '例1 上下顛倒', lead: flip(LEAD(0.5)), bars: flip(mk(c1, 0.5)), show: '收 101、103、105、102、104.5、109', want: ['lost', 'lost', 'crash', 'lost', 'crash', 'est'], end: { just: 'reversal', s: 1, PL: 101.5 }, say: '第 6 根確認向上，保護低點 101.5' },
    { id: '邊界1', name: '初步上升失敗', lead: LEAD_L2, bars: mk([106, 105, 99], 0.5), show: '收 106、105、99', want: ['prelim', 'unheld', 'lost'], end: { s: 1, est: false }, say: '初步 → 突破未維持 → 重要低點失守，沒有任何一步說反轉' },
    { id: '邊界2', name: '收回後多次失守', lead: LEAD(0.5), bars: mk([99, 100.6, 99.5, 100.3, 99.7], 0.5), show: '收 99、100.6、99.5、100.3、99.7', want: ['lost', 'reclaimed', 'lost', 'reclaimed', 'lost'], end: { s: 1, n: 4 }, say: '同一輪，第 4 根時鐘就是 4' },
    { id: '邊界3', name: '連續多個反彈高點', lead: LEAD(0.5), bars: mk([99, 97, 96.5, 98, 100.6, 101, 99.5, 98.5, 101.8, 100, 97.5, 99.5, 101, 102.5, 101, 99, 96.4, 95.7], 0.5), show: '收 99、97、96.5、98、100.6、101、99.5、98.5、101.8、100、97.5、99.5、101、102.5、101、99、96.4、95.7', want: ['lost', 'lost', 'lost', 'lost', 'reclaimed', 'reclaimed', 'lost', 'lost', 'reclaimed', 'reclaimed', 'lost', 'lost', 'reclaimed', 'reclaimed', 'reclaimed', 'lost', 'lost', 'est'], end: { just: 'reversal', s: -1, PL: 103 }, say: '收 101.8 時，第一個反彈高點 101.5 作廢；最後配對是低 96、高 103，收 96.4 還沒跌破，95.7 才確認反轉' },
    { id: '邊界4', name: '逾時與重建', lead: LEAD_D, bars: mk(dPath.concat([96.7]), 0.5), show: '第 40 根仍收 99；第 41 根收 96.7', want: null, at: { 39: 'lost', 40: 'none', 41: 'prelim' }, end: { just: 'prelim', s: -1, risk: true }, say: '第 40 根有配對、但沒有達到確認價，所以逾時改列未明並保留風險；第 41 根初步下降，不倒填，風險仍在' },
  ];

  // 把一串假棒放進最近、已經收完的時槽。event 是最後一根那天的除權息公告
  const LAST = '2026-12-24', at = (h, d) => Date.parse(`${d || LAST}T${h}:00+08:00`);
  function feed(tf, bars, until, event) {
    const slots = [], days = [];
    for (let t = K.dayMs(LAST); slots.length < bars.length; t -= 86400000) {
      const w = new Date(t + 288e5).getUTCDay(), day = K.ymdOf(t);
      if (!w || w > 5) continue;
      days.unshift(day);
      K.slotsOf(day, tf).reverse().forEach(s => { if (s.end <= until) slots.unshift(s); });
    }
    const use = slots.slice(-bars.length), noTrade = {}, map = new Map(bars.map((b, i) => [use[i].start, { ...b, arr: use[i].end, src: use[i].end }]));
    slots.slice(0, -bars.length).forEach(s => { noTrade[s.start] = s.end; });
    const end = use[use.length - 1];
    return { tf, days, closed: [], cover: LAST, evCover: LAST, bars: map, noTrade, lag: 2, opt: { fixedA: 2 }, events: event ? { [end.day]: { known: end.start, ...event } } : {} };
  }
  // 有除權息的例子走完整流程：核對前收盤 → 算換算比例 → 排棒 → 引擎；其他例子直接進引擎
  function runCase(k) {
    const all = k.lead.concat(k.bars);
    return (k.event ? C.diagnose(feed('d1', all, at('13:30'), k.event), at('14:30')).snaps : E.run(all, { fixedA: 2 })).slice(k.lead.length);
  }
  function passed(k, r) {
    const z = r[r.length - 1], codes = r.map(x => x.code);
    return (!k.want || String(codes) === String(k.want)) && (!k.at || Object.entries(k.at).every(([i, v]) => codes[i] === v))
      && Object.entries(k.end).every(([f, v]) => (f === 'risk' ? (z.risks.length > 0) === v : ['PL', 'H', 'd'].includes(f) ? z[f] === E.toU(v) : z[f] === v));
  }
  // 例 9：日線缺最近一天；60 分鐘最近 12 根走到「初步上升」（低 95、高 105、低 100，再收 105.5）
  function case9(event) {
    const now = at('11:05'), d1 = feed('d1', LEAD(0.5), at('13:30', '2026-12-23')), h1 = feed('h1', LEAD_L2.concat(mk([105.5], 0.5)), at('11:00'));
    if (event) d1.events[LAST] = h1.events[LAST] = event; else d1.bars.delete([...d1.bars.keys()].pop());
    return C.build({ kind: 'stock', d1, h1 }, now);
  }
  const ok9 = c => c.chips.d1[0] === '待核' && !c.good && !c.bad && c.chips.h1[0] === '初步上升' && c.facts.some(f => f.includes('11:00 收 105.5 元，已越過 105.2 元，只代表波段初步轉強'));
  const api = { CASES, LEAD, LEAD_L2, mk, flip, feed, at, runCase, passed, case9, ok9 };
  if (node) module.exports = api; else root.TCASES = api;
})(typeof window !== 'undefined' ? window : this);
