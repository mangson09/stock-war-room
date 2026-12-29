/*
 * 盤中參考：60 分鐘和 15 分鐘
 * ------------------------------------------------------------
 * 純函式，不連網、不讀持股、不寫任何東西、不發通知。
 * 分鐘線證明不了「這一根已經收完整」，所以這裡算出來的東西一律標「還沒確認，可能會變」。
 * 正式的日線判斷由 card.js 的 build 產生，它拿不到這裡的任何資料；這個檔案只讀它的結果，不會改它。
 * 缺一根就說資料不齊，不補、不猜。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const K = node ? require('./bars.js') : root.TBARS, C = node ? require('./card.js') : root.TCARD;
  const TAG = '還沒確認，可能會變';
  /*
   * 要有幾根才顯示。用 33 檔的真實 60 分線（2023-06 到 2026-12，99 個時點）比過「只用最近一段」和「用 300 天」：
   *   20 天 83% 同方向、8% 相反；30 天 89%、3%；40 天 96%、3%；60 天 98%、1%
   * 所以不到 100 根（60 分鐘約 20 天）不顯示；不到 200 根照樣顯示，但要寫明資料比較短、容易看錯。15 分鐘沿用同樣的根數，沒有另外比過
   */
  const MIN_BARS = 100, GOOD_BARS = 200;
  const ARROW = { up: '↑', down: '↓', flat: '→', none: '？' };

  // 引擎的狀態 → 白話方向。lean 是箭頭，firm 是「已經確立，不是剛開始或受損」
  function way(sn) {
    const up = sn.s > 0, w = (lean, word, firm) => ({ lean, word, firm: !!firm, back: !!(firm && sn.pullback), fast: sn.code === 'crash', arrow: ARROW[lean] });
    switch (sn.code) {
      case 'pending': return w('none', '資料不齊，不顯示方向');
      case 'est': return sn.pullback ? w(up ? 'up' : 'down', up ? '往上，中間拉回' : '往下，中間反彈', true) : w(up ? 'up' : 'down', up ? '往上' : '往下', true);
      case 'prelim': return w(up ? 'up' : 'down', up ? '剛開始往上' : '剛開始往下');
      case 'lost': return w(up ? 'down' : 'up', up ? '轉弱，跌破重要低點' : '轉強，站上重要高點');
      case 'crash': return w(up ? 'down' : 'up', up ? '急跌' : '急漲');
      case 'reclaimed': return w('flat', up ? '跌破後收回，還沒站穩' : '漲過後跌回，還沒站穩');
      default: return w('flat', '方向不明');
    }
  }

  /*
   * Yahoo 的 60 分、15 分回傳 → frame 要的 raw。實際看過 2026-12-29 收盤後 289 檔 60 分線的回傳，有三個習慣要處理：
   *   晚 20 分鐘  剛走完的那一根，內容其實還沒到齊，所以收棒滿 SETTLE 分鐘才拿來用
   *   尾盤        當天 13:30 的收盤撮合另外給一筆（parseYahoo 會併進最後一根）；隔天起那一筆會消失，
   *               最後一根的收盤就不是當天收盤價，所以以前的日子改用日線的收盤
   *   空白        沒有成交或漏給的那一根不補，交給 frame 從缺口後面重新算
   */
  const SETTLE = 25;
  function fromYahoo(json, tf, d1, at) {
    const p = K.parseYahoo(json, tf, at, at, null), day = new Map(), bars = [];
    if (p.odd) return null;                              // 有時間讀不懂，不知道少了哪一根
    d1.bars.forEach((v, k) => { const b = [].concat(v)[0]; if (b.c > 0) day.set(K.ymdOf(k), b.c); });
    p.bars.forEach((v, t) => {
      const y = K.ymdOf(t), slots = K.slotsOf(y, tf), tail = slots[slots.length - 1].start === t, c = tail && y < K.ymdOf(at) ? day.get(y) : null;
      [].concat(v).filter(b => !b.odd).forEach(b => bars.push(c && b.h > 0 ? { t, h: Math.max(b.h, c), l: Math.min(b.l, c), c } : { t, h: b.h, l: b.l, c: b.c }));
    });
    return { bars, at, settle: SETTLE, lag: SETTLE + 5 };
  }

  // 分鐘棒整理成 bars.js 要的樣子。raw = {bars: [{t 開始時間, h, l, c}], settle 收棒後幾分鐘內容才到齊, at 幾點抓的, lag 收棒後幾分鐘內還沒到算正常}
  function frame(tf, raw, d1, now) {
    const none = { tf, way: way({ code: 'pending' }), last: null };
    if (!raw || !Array.isArray(raw.bars) || !raw.bars.length) return none;
    const map = new Map(), got = Math.min(now, raw.at || now) - (raw.settle || 0) * K.MIN;
    for (const b of raw.bars) {
      const s = Number.isFinite(b.t) ? K.slotsOf(K.ymdOf(b.t), tf).find(x => x.start === b.t) : null;
      if (!s) return none;                               // 有一筆對不到時段，不知道少了哪一根，整份不用
      if (s.end > got) continue;                         // 內容可能還沒到齊，先不用
      map.set(b.t, (map.get(b.t) || []).concat({ h: b.h, l: b.l, c: b.c, arr: s.end, src: s.end }));
    }
    if (!map.size) return none;
    // 中間有缺，就從缺口之後的下一個完整交易日重新算，不跨過缺口；第一天只有後半天也一樣。重新算的根數太少就不顯示
    const t0 = K.ymdOf(Math.min(...map.keys())), end = Math.max(...map.keys());
    let days = d1.days.filter(d => d >= t0);
    const hole = days.filter(d => K.slotsOf(d, tf).some(s => s.start < end && !map.has(s.start))).pop();
    if (hole) days = days.filter(d => d > hole);
    if (!days.length) return none;
    [...map.keys()].forEach(k => { if (K.ymdOf(k) < days[0]) map.delete(k); });
    if (map.size < MIN_BARS) return none;
    const events = Object.fromEntries(Object.entries(d1.events || {}).filter(([d]) => d >= days[0]));
    const x = C.diagnose({ tf, days, bars: map, noTrade: {}, closed: d1.closed, cover: d1.cover, events, evCover: d1.evCover, lag: raw.lag || 0 }, now), ok = x.sn.code !== 'pending';
    return { tf, x, way: way(x.sn), last: ok ? { c: x.sn.c / 1e8, end: x.last.end } : null, since: ok && x.seq.length < GOOD_BARS ? days[0] : '' };
  }

  // 日線和 60 分鐘放在一起，用一句話講
  function together(c, d, h, hit) {
    if (c.pending) return '日線資料還沒核對好，60 分鐘的變化不能拿來代替它。';
    const go = h.fast ? { up: '急漲', down: '急跌' }[h.lean] : { up: '往上', down: '往下' }[h.lean];
    if (h.lean === 'none') return '這次沒有 60 分鐘可以對照，只看日線。';
    if (c.risk) return h.lean === 'up' ? `日線的警戒還沒解除。60 分鐘${go}，不能當成已經轉好。` : h.lean === 'down' ? `日線有警戒，60 分鐘也${go}，還沒有止穩。` : '日線的警戒還沒解除，60 分鐘也還沒有明顯方向。';
    // 60 分鐘的收盤已經碰到日線的價位：不能再說「只是拉回」
    if (hit.length) return hit[0].done ? `日線的結論還沒更新，但最新的收盤已經碰到「${hit[0].k}」的價位。` : `日線的結論還沒變，但盤中價格已經碰到「${hit[0].k}」的價位，要看收盤還在不在那裡。`;
    if (d.lean === 'flat') return go ? `日線方向還不明。60 分鐘${go}，不能當成日線的方向。` : '日線和 60 分鐘都還沒有明顯方向。';
    const big = d.lean === 'up', now = d.firm ? `大方向${big ? '往上' : '往下'}` : `日線${big ? '有轉強' : '有轉弱'}，還沒確立`;
    if (!go) return `${now}，60 分鐘還沒有明顯方向。`;
    if (h.lean === d.lean) return h.back ? `${now}，60 分鐘也${go}，只是中間正在${big ? '拉回' : '反彈'}。` : `${now}，60 分鐘也${go}，兩個同方向。`;
    return big ? `${now}，60 分鐘正在${go}。先看成中間的拉回，日線判斷沒有改變。` : `${now}，60 分鐘正在${go}。先看成反彈，不能當成日線轉好。`;
  }

  /*
   * c     card.js build 的結果（只讀）
   * inp   給 build 的同一份輸入，這裡只用它的日曆和除權息
   * raw   {h1, m15}，格式見 frame
   */
  function look(c, inp, raw, now) {
    if (!raw) return null;
    const kind = inp.kind || 'stock', d = way(c.raw.d.sn), h1 = frame('h1', raw.h1, inp.d1, now), m15 = frame('m15', raw.m15, inp.d1, now);
    const md = t => `${+K.ymdOf(t).slice(5, 7)}/${+K.ymdOf(t).slice(8)}`, at = l => `${K.ymdOf(l.end) === K.ymdOf(now) ? '' : md(l.end) + ' '}${K.hm(l.end)}`;
    const row = (f, x) => ({ ...f.way, ...(x && x.fail ? { word: '這次讀不到，不顯示方向' } : {}), tag: TAG, since: f.since ? `資料只從 ${+f.since.slice(5, 7)}/${+f.since.slice(8)} 起算，比較容易看錯` : '', at: f.last ? `${at(f.last)} 收 ${+f.last.c.toFixed(2)} 元` : '' });
    // 已經碰到日線的條件：只提醒還不算數。最後一根是 13:30 那根，就是已經收盤、等日線更新
    const done = !!h1.last && K.hm(h1.last.end) === '13:30';
    const hit = !c.pending && h1.last && h1.last.end > c.raw.d.last.end ? [['轉好', c.good], ['轉壞', c.bad]].filter(([, l]) => l && !l.miss && l.tf === 'd1' && (l.want > 0 ? h1.last.c >= l.price : h1.last.c <= l.price))
      .map(([k, l]) => ({ k, done, text: `${done ? `${md(h1.last.end)} 收盤` : `${at(h1.last)} `}是 ${+h1.last.c.toFixed(2)} 元，已經到了「${k}」的價位 ${l.price} 元。${done ? '要等這張卡的日線更新，才算正式改變。' : '現在還不算數，日線收盤也到才算。'}` })) : [];
    const own = h1.last ? [['往上要看', 1], ['往下要看', -1]].map(([k, w]) => [k, C.levelOf(h1.x, w, kind)]).filter(([, l]) => l && !l.miss).map(([k, l]) => `${k}：${l.text}。`) : [];
    return {
      tag: TAG, d1: { ...d, word: c.pending ? '待核，不顯示方向' : d.word + (c.risk && d.lean !== 'down' ? '，警戒還沒解除' : '') }, h1: row(h1, raw.h1), m15: row(m15, raw.m15), hit: hit.map(x => x.text), own,
      sum: together(c, d, h1.way, hit),
      act: c.pending ? '先不要照這張卡做決定，等日線資料核對好。' : hit.length ? `現在不用動作，但${done ? '這張卡的日線更新' : '日線收盤出來'}後，要回來看一次。` : '不用跟著 60 分鐘的變化動作。看日線收盤有沒有到下面的條件就好。',
    };
  }
  const api = { look, way, frame, fromYahoo, TAG, SETTLE, MIN_BARS };
  if (node) module.exports = api; else root.TINTRA = api;
})(typeof window !== 'undefined' ? window : this);
