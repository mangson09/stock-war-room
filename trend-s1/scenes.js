/*
 * S1 示範頁的情境：全部是自編資料，走測試專用入口（來源表是假的），產生的卡片都帶 synthetic 標記。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, get = (f, g) => (node ? require(f) : root[g]);
  const K = get('./bars.js', 'TBARS'), F = get('./fake.js', 'S1F'), X = get('./demo.js', 'TDEMO'), A = get('./adapter.js', 'S1A'), N = get('./alerts.js', 'S1N'), G = get('./guard.js', 'S1G'), L = get('./cases.js', 'TCASES');
  const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), scene = (id, h) => { const m = X.build({ ...X.SCENES.find(s => s.id === id), ...(h ? { at: h } : {}) }); return { recs: F.fromInput(m.inp).concat(F.calendar('2026-12-25', 'closed', { known: 0 }), F.calendar('2026-12-28', 'open', { known: 0, confirmed: false })), now: m.now }; }, minus = (r, f) => r.filter(x => !f(x)), noDeal = r => minus(r, x => x.id === 'fake-contract');
  const mark = (r, id, f) => r.map(x => (x.id === id ? f(x) : x)), barOf = (r, tf, day, i) => { const s = K.slotsOf(day, tf)[i], t = tf === 'd1' ? day : F.iso(s.start); return r.find(x => x.type === 'bars' && x.tf === tf && x.day === day && x.rows[0].t === t); };
  const SCENES = [
    { id: 'daily', name: '只有日線', say: '分鐘線的來源沒有保證「這根已收完」，所以只用日線。先前記下的 60 分鐘警戒仍然列出來。', make() { const s = scene('lost'); return { ...s, recs: noDeal(s.recs), steps: [[s.recs, at('10:05')]] }; } },
    { id: 'ok', name: '日線＋60 分', say: '假設來源已正式保證每根棒完整（這份保證是編的），60 分鐘才會參與判斷。', make: () => scene('pullback') },
    { id: 'delay', name: '延後收盤', say: '這檔股票今天延後收盤。13:31 還沒真正收完，先等，不拿 13:30 的價格當收盤。', make() { const s = scene('pullback', '13:31'), b = barOf(s.recs, 'h1', T, 4); return { ...s, recs: minus(s.recs, x => (x.type === 'session' && x.from === T) || (x.type === 'bars' && x.day === T && x.known >= at('13:30'))).concat(F.session(T, { symbol: F.SYM, id: 'DL', state: 'delayed', known: at('13:30:10') }), F.bars('h1', T, b.rows, at('13:31'), { session: 'DL' })) }; } },
    { id: 'recon', name: '日線和 60 分對不上', say: '官方日線的最高價，比 60 分鐘拼起來的高。找不到是哪一根錯，所以今天的 60 分鐘全部先不採用。', make() { const s = scene('lost', '15:10'), d = barOf(s.recs, 'd1', T, 0), recs = s.recs.map(x => (x === d ? F.bars('d1', T, [{ ...d.rows[0], h: d.rows[0].h + 1 }], d.known) : x)); return { recs: recs.concat(F.reconcile(recs, F.sel, T, at('15:05'))), now: s.now }; } },
    { id: 'fix', name: '除息公告更正', say: '今天除息，參考價原本公告得比較高，10:20 更正。更正後雖然不算跌破，但舊警戒不會因此自動消失。', make() {
      const s = scene('up'), p = barOf(s.recs, 'd1', Y, 0).rows[0].c, k = 0.8, cut = r => ({ ...r, h: +(r.h * k).toFixed(1), l: +(r.l * k).toFixed(1), c: +(r.c * k).toFixed(1) });
      const recs = s.recs.map(x => (x.type === 'bars' && x.day === T ? F.bars(x.tf, T, x.rows.map(cut), x.known) : x)), ev = [F.event('A', 'v1', T, p, p, at('08:00')), F.event('A', 'v2', T, p, +(p * k).toFixed(2), at('10:20'), { status: 'fix', supersedes: 'v1' })];
      return { recs: recs.concat(ev), now: at('11:05'), steps: [[recs.concat(ev), at('10:05')]] };
    } },
    { id: 'cal', name: '開市日改成休市', say: '昨天原本記為開市，10:30 收到更正說是休市，手上卻有昨天的行情。兩邊矛盾，先停下來查，警戒保留。', make() { const s = scene('lost'); return { ...s, recs: s.recs.concat(F.calendar(Y, 'closed', { v: 'K2', supersedes: `K-${Y}`, known: at('10:30') })), steps: [[s.recs, at('10:05')]] }; } },
    { id: 'tick', name: '新的升降單位', say: '2027/7/5 起，500 元以上的股票一律 1 元一檔。7/2 收盤後看下一個交易日的價位，就用新規則。', make() {
      const days = A.weekdays('2027-06-07', '2027-07-05'), k = days.length - 1, bars = L.LEAD(0.5).map(v => [v.h, v.l, v.c].map(p => Math.round(p * 20.034 / 5) * 5)), use = days.slice(k - bars.length, k), end = use[use.length - 1];
      return { recs: [F.symbol({ d1: use[0], h1: end, m15: end }), F.OFFICIAL, ...F.checks(use[0], days[k], 0), ...use.flatMap((d, i) => [F.calendar(d, 'open'), F.session(d), F.bars('d1', d, [{ t: d, h: bars[i][0], l: bars[i][1], c: bars[i][2] }], at('15:00', d))]), F.calendar(days[k], 'open', { known: 0, confirmed: false })], now: at('16:00', end), opt: { fixedA: 36 } };
    } },
    { id: 'read', name: '警戒都看過了', say: '標成「看過」只是註記。方向、風險和警戒輪數都不變。', make() { const s = scene('lost'); return { ...s, read: true }; } },
    { id: 'stop', name: '來源保證停用', say: '10:30 發現來源有一根事後改變，停用它的保證。60 分鐘待核，先前的警戒保留。', make() { const s = scene('lost'); return { ...s, recs: mark(s.recs, 'fake-contract', c => ({ ...c, disabled: at('10:30') })), steps: [[s.recs, at('10:05')]] }; } },
    { id: 'sleep', name: '手機休眠後打開', say: '頁面三小時沒有更新。重新檢查以前，不把舊判斷當成現在的狀況。', make() { const s = scene('pullback'); return { ...s, fresh: G.fresh({ now: s.now + 3 * 3600000, tick: s.now, source: 'ok', due: s.now, got: true, proof: true }) }; } },
  ];
  function build(sc) {
    const { recs, now, opt, steps, read, fresh } = sc.make(), card = F.diagnose(recs, F.sel, now, opt); let reg = null;
    (steps || []).concat([[recs, now]]).forEach(([r, t]) => { reg = N.update(reg, t === now ? card : F.diagnose(r, F.sel, t, opt), F.assemble(r, F.sel, opt).inp, t).reg; });
    if (read) Object.keys(reg.rounds).forEach(k => { reg = N.note(reg, k, '示範', ['notes:write'], now).reg; });
    return { card, alerts: N.view(reg), fresh: fresh || { state: '正常', live: true } };
  }
  const api = { SCENES, build };
  if (node) module.exports = api; else root.S1D = api;
})(typeof window !== 'undefined' ? window : globalThis);
