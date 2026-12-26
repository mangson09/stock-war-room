/*
 * S1 轉接層 4：四種「沒有」、同一天各週期對帳（30w 第六節 V3）。純函式，不連網。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const Q = node ? require('./contract.js') : root.S1C, K = node ? require('./bars.js') : root.TBARS;

  // 一次請求的結果分類。同樣是 404，要契約寫明「這個代碼＋這種內容＝查無資料」才算空
  function response(res, rule) {
    if (res.failed) return 'error';
    if (res.status === 200) return Array.isArray(res.rows) ? (res.rows.length ? 'data' : 'empty') : 'error';
    return rule && rule.empty && res.status === rule.empty.status && res.code != null && res.code === rule.empty.code ? 'empty' : 'error';
  }
  // 整根無成交：要有這一根的完整性證明，而且契約寫明「省略就是零成交」適用這類商品。不是只有請求成功或量對得上
  function noTrade(slot, proved, volume, cls, rows) {
    if ((rows || []).length) return { ok: false, why: 'trade' };      // 證明裡就有這一根的成交
    if (!proved || !proved.src || proved.src < slot.end) return { ok: false, why: 'noproof' };
    if (!proved.terms || !(proved.terms.omitMeansNone || []).includes(cls)) return { ok: false, why: 'terms' };
    if (volume && volume.minute !== volume.day) return { ok: false, why: 'volume' };
    return { ok: true };
  }
  /*
   * 能不能「提請」人工確認永久缺：5 個交易日的觀察期走完，期間至少 3 個不同交易日各重抓一次，範圍都蓋到、都是空、來源當時正常。
   * 達到只代表可以問，不代表資料不存在。真正成立要 Manson 確認
   * tries 是確認單列出來的，逐張都要合格（空、當時正常、範圍蓋到、在觀察期內），有一張不合格整張確認單就不成立，不能默默略過；三個不同交易日也只從這裡數。
   * all 是當時全部的收據，只用來找反證。沒列出來的好收據不能替列錯的背書；沒列出來、之後已經重抓正常的早先異常，不影響
   */
  function lostReady(slot, tries, days, now, closeOf, all) {
    const i = days.indexOf(slot.day), span = days.slice(i + 1, i + 6), win = new Set(span);
    if (i < 0) return { ok: false, n: 0 };
    const every = all || tries, cover = x => x.from <= slot.start && x.to >= slot.end && x.at > slot.end, fine = x => x.kind === 'empty' && x.healthy === true && cover(x) && win.has(K.ymdOf(x.at)), good = tries.filter(fine);
    // 最後一次重抓要是好的：之後又出錯、又異常，代表來源還有沒解決的問題。同一時間有好有壞，分不出先後，也不算（跟排列順序無關）
    const late = every.filter(cover), top = Math.max(...late.map(x => x.at)), last = late.length > 0 && late.filter(x => x.at === top).every(fine), ends = span.map(d => (closeOf ? closeOf(d) : K.dayMs(d) + 810 * 60000)), end = span.length === 5 && ends.every(Number.isFinite) ? ends[4] : null;     // 五天都要真的收盤過，不只最後一天
    const n = new Set(good.map(x => K.ymdOf(x.at))).size, bad = every.some(x => x.kind === 'data' && x.from <= slot.start && x.to >= slot.end && x.hit === true);
    return { ok: n >= 3 && good.length === tries.length && !bad && last && end != null && now >= end, n };
  }
  const lost = (slot, ready, by, at) => (ready.ok && by === 'Manson' && at >= slot.end ? { ok: true, at } : { ok: false });

  // 把細棒合成一段：最高取大、最低取小、收盤取最後一根有成交的
  const fold = l => (l.length ? { h: Math.max(...l.map(b => b.h)), l: Math.min(...l.map(b => b.l)), c: l[l.length - 1].c } : null);
  const same = (a, b) => a && b && ['h', 'l', 'c'].every(k => Q.price(a[k]).v && Q.price(a[k]).v === Q.price(b[k]).v);
  /*
   * 一天的對帳。d 官方日線（official: ok|none|conflict|quiet，quiet 是官方也確認整天沒成交）；h、m 是當天各棒 [{slot, h,l,c, scope, snapshot, indep 獨立證明, skip 無成交}]，照時間排
   * full {h1, m15}：當天每一根都有可信答案了沒，還沒齊就不拿整天去比
   * by 是資料發布者。clear：這個週期整天到齊、而且跟官方日線相符，只有這樣才能解除先前的對帳衝突
   * 回傳每個週期從哪一根起待核（null 是不用停）、以及說明。不選邊、不互相改寫
   */
  function day({ official, d, h, m, scope, full }) {
    const hs = (h || []).filter(b => !b.skip), ms = (m || []).filter(b => !b.skip), firstOpen = l => { const b = l.find(x => !x.indep); return b ? b.slot.start : null; };
    const bad = { h1: null, m15: null, notes: [] }, stop = (k, s, why) => { if (s != null && (bad[k] == null || s < bad[k])) bad[k] = s; if (!bad.notes.includes(why)) bad.notes.push(why); };
    const whole = why => { stop('h1', hs.length ? hs[0].slot.start : null, why); stop('m15', ms.length ? ms[0].slot.start : null, why); };      // 定位不到是哪一根：整天都停，就算每根都自稱獨立
    if (official === 'conflict') { whole('official'); return { ...bad, status: 'official-conflict', daily: false, clear: { h1: false, m15: false } }; }
    // 60 對 15：同一份快照合成的相等，不算獨立證明
    let indep = hs.length > 0 && ms.length > 0;
    (h || []).forEach(b => {
      const all = (m || []).filter(x => x.slot.start >= b.slot.start && x.slot.start < b.slot.end), part = all.filter(x => !x.skip);
      if (!all.length) return;
      if (part.some(x => (x.snapshot != null && x.snapshot === b.snapshot) || (x.by != null && x.by === b.by))) indep = false;
      // 15 分鐘還沒到齊，不能拿一部分去比整根；但已經超出 60 分鐘高低的，一定有一邊錯。一邊說沒成交、一邊有成交，也是矛盾
      const full15 = all.length === K.slotsOf(b.slot.day, 'm15').filter(x => x.start >= b.slot.start && x.start < b.slot.end).length, f = fold(part);
      if (b.skip ? !part.length : !f ? !full15 : full15 ? same(f, b) : f.h <= b.h && f.l >= b.l) return;
      if (!part.length) { stop('h1', b.slot.start, 'h1-m15'); stop('m15', all[0].slot.start, 'h1-m15'); return; }
      stop('m15', part[0].slot.start, 'h1-m15');
      if (!b.indep) stop('h1', b.slot.start, 'h1-m15');
    });
    if (official !== 'ok') {
      const still = (l, all) => official === 'quiet' && !bad.notes.length && !!full && !!all && l.length > 0 && l.every(b => b.skip), q = { h1: still(h || [], full && full.h1), m15: still(m || [], full && full.m15) };      // 兩邊都說整天沒成交，才算相符
      return { ...bad, status: bad.notes.length ? 'mismatch' : q.h1 ? 'match' : 'await', daily: null, indep, clear: q };
    }
    if (scope !== 'same') { whole('scope'); return { ...bad, status: 'scope', daily: true, indep, clear: { h1: false, m15: false } }; }
    // 日線對分鐘：不符時找不到是哪一根，從最早一根沒有獨立證明的起全部停
    const done = full || { h1: true, m15: true };
    const all = why => [['h1', hs], ['m15', ms]].forEach(([k, l]) => { if (l.length) stop(k, firstOpen(l) == null ? l[0].slot.start : firstOpen(l), why); });
    // 官方那天有成交，分鐘卻整天都說沒成交：一定有一邊錯，從當天第一根起停
    if (!hs.length && (h || []).length && done.h1) { stop('h1', h[0].slot.start, 'd1-h1'); if (ms.length) stop('m15', ms[0].slot.start, 'd1-h1'); }
    if (!ms.length && (m || []).length && done.m15) stop('m15', m[0].slot.start, 'd1-m15');
    if (hs.length && done.h1 && !same(fold(hs), d)) all('d1-h1');
    if (ms.length && done.m15 && !same(fold(ms), d)) stop('m15', firstOpen(ms) == null ? ms[0].slot.start : firstOpen(ms), 'd1-m15');
    return { ...bad, status: bad.notes.length ? 'mismatch' : hs.length && done.h1 ? 'match' : 'partial', daily: true, indep, clear: { h1: bad.h1 == null && hs.length > 0 && !!done.h1, m15: bad.m15 == null && ms.length > 0 && !!done.m15 } };
  }
  const api = { response, noTrade, lostReady, lost, day, fold, same };
  if (node) module.exports = api; else root.S1R = api;
})(typeof window !== 'undefined' ? window : globalThis);
