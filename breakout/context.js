/*
 * 起漲原因的綜合說明：過熱、量價、體質、同類股（只負責「算」，任何一份名單都能用：給日 K 和當天位置就好）
 * ------------------------------------------------------------
 * 條件在看結果之前就寫死，2007～2026 測過（/breakout-filters/）：四項都沒有明顯讓突破拉回單變好，
 * 所以只當標示，不影響買價、下車價、目標價，也不影響記帳。題材新聞沒有歷史資料可測，只附來源和日期。
 *   過熱：連漲 ≥ 5 天，或 5 日漲 ≥ 20%，或收盤高於 20 日均線 ≥ 20%
 *   量價：當天收紅，而且收在當天高低區間的上面三成
 *   體質：本益比 > 0（有賺錢），而且近三個月營收合計年增
 *   同類股：同產業（扣掉自己、20 日均成交值 ≥ 2,000 萬，至少 5 檔）六成以上 5 日上漲，而且漲幅中位數贏過全體
 */
(function (root) {
  'use strict';
  const RULE = { streak: 5, r5: 20, over20: 20, top: 0.7, peerMin: 5, peerUp: 0.6 };
  // 回測結果：符合、不符合的平均每筆（%），[2007～2018, 2019～2026]。t 要到 2.24 才算明顯
  const TEST = { hot: { name: '沒有過熱', yes: [0.52, 1.65], no: [-0.14, 1.49], t: 1.20 }, vp: { name: '量價配合', yes: [0.32, 1.72], no: [0.41, 1.34], t: 1.29 }, qu: { name: '體質好', yes: [0.46, 1.28], no: [0.18, 2.08], t: 1.47 }, pe: { name: '同類股一起漲', yes: [0.59, 1.81], no: [0.17, 1.40], t: -1.01 } };
  const r1 = x => Math.round(x * 10) / 10, med = L => { const s = L.slice().sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const gain5 = (a, i) => (i >= 5 && a.cf[i - 5] > 0 ? a.cf[i] / a.cf[i - 5] - 1 : NaN);

  // a = rules.js 的 align() 結果
  function heat(a, i) {
    let streak = 0;
    for (let k = i; k > 0; k--) { if (!a.b[k]) continue; if (a.cf[k] > a.cf[k - 1]) streak++; else break; }
    let s = 0; for (let k = i - 19; k <= i; k++) s += a.cf[k];
    const r5 = gain5(a, i) * 100, over = (a.cf[i] / (s / 20) - 1) * 100;
    return { hot: streak >= RULE.streak || r5 >= RULE.r5 || over >= RULE.over20, streak, r5: r1(r5), over20: r1(over) };
  }
  function volPrice(a, i) { const x = a.b[i], red = x.c > x.o, high = x.c - x.l >= RULE.top * (x.h - x.l); return { ok: red && high, red, high }; }

  // 全體當天的 5 日漲幅；L = [{ code, a }]，ind = { 代號: 產業 }，inPool(a, i) 決定誰算進來
  function market(L, i, ind, inPool) {
    const by = {}, all = [];
    for (const { code, a } of L) {
      const r = gain5(a, i);
      if (!isFinite(r) || !inPool(a, i)) continue;
      all.push(r); if (ind[code]) (by[ind[code]] = by[ind[code]] || []).push([code, r]);
    }
    return { by, mid: all.length ? med(all) : NaN };
  }
  function peers(mk, code, ind) {
    const name = ind[code]; if (!name) return null;
    const r = (mk.by[name] || []).filter(x => x[0] !== code).map(x => x[1]), up = r.filter(x => x > 0).length;
    if (r.length < RULE.peerMin) return { ok: false, name, n: r.length };
    const m = med(r); return { ok: up / r.length >= RULE.peerUp && m > mk.mid, name, n: r.length, up, mid: r1(m * 100), all: r1(mk.mid * 100) };
  }
  // f = { pe: 本益比（虧損是 0、抓不到是 undefined）, yoy: 近三月營收年增 %（抓不到是 undefined） }
  function quality(f) {
    if (!f || f.pe === undefined || f.yoy === undefined) return null;
    return { ok: f.pe > 0 && f.yoy > 0, pe: f.pe, yoy: f.yoy };
  }

  const pct = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(v > 99 ? 0 : 1) + '%';
  // 變成白話：[{ k, ok: true / false / null（不知道）, t }]
  function words(c) {
    const h = c.hot, v = c.vp, q = c.qu, p = c.pe;
    return [
      { k: 'hot', ok: !h.hot, t: h.hot ? `短線過熱：${[h.streak >= RULE.streak && `連漲 ${h.streak} 天`, h.r5 >= RULE.r5 && `5 天漲 ${h.r5}%`, h.over20 >= RULE.over20 && `比 20 日均線高 ${h.over20}%`].filter(Boolean).join('、')}` : `沒有過熱：連漲 ${h.streak} 天，5 天 ${pct(h.r5)}` },
      { k: 'vp', ok: v.ok, t: v.ok ? '量價配合：量放大、收紅、收在當天高點附近' : `量價沒配合：量有放大，但${!v.red ? '收黑' : '收盤離當天高點遠'}` },
      q ? { k: 'qu', ok: q.ok, t: `體質${q.ok ? '好' : '普通'}：${q.pe > 0 ? `本益比 ${r1(q.pe)}` : '目前沒有獲利'}，近三月營收年增 ${pct(q.yoy)}` } : { k: 'qu', ok: null, t: '體質：這次抓不到資料' },
      !p ? { k: 'pe', ok: null, t: '同類股：沒有產業資料' } : p.up == null ? { k: 'pe', ok: false, t: `同類股：${p.name}可比的只有 ${p.n} 檔，看不出來` } : { k: 'pe', ok: p.ok, t: `${p.ok ? '同類股一起漲' : '同類股沒有一起漲'}：${p.name} ${p.n} 檔有 ${p.up} 檔 5 天上漲` },
    ];
  }
  const api = { RULE, TEST, heat, volPrice, market, peers, quality, words };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CONTEXT = api;
})(typeof window !== 'undefined' ? window : this);
