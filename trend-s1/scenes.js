/*
 * S1 示範頁的情境：全部是自編資料，走測試專用入口（來源表是假的），產生的卡片都帶 synthetic 標記。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, get = (f, g) => (node ? require(f) : root[g]);
  const K = get('./bars.js', 'TBARS'), F = get('./fake.js', 'S1F'), X = get('./demo.js', 'TDEMO'), A = get('./adapter.js', 'S1A'), N = get('./alerts.js', 'S1N'), G = get('./guard.js', 'S1G'), L = get('./cases.js', 'TCASES'), EV = get('./evidence.js', 'S1V'), Q = get('./contract.js', 'S1C'), S = get('./sessions.js', 'S1S');
  const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), scene = (id, h) => { const m = X.build({ ...X.SCENES.find(s => s.id === id), ...(h ? { at: h } : {}) }); return { recs: F.fromInput(m.inp).concat(F.calendar('2026-12-25', 'closed', { known: 0 }), F.calendar('2026-12-28', 'open', { known: 0, confirmed: false })), now: m.now }; }, minus = (r, f) => r.filter(x => !f(x)), noDeal = r => minus(r, x => x.id === 'fake-contract');
  const mark = (r, id, f) => r.map(x => (x.id === id ? f(x) : x)), barOf = (r, tf, day, i) => { const s = K.slotsOf(day, tf)[i], t = tf === 'd1' ? day : F.iso(s.start); return r.find(x => x.type === 'bars' && x.tf === tf && x.day === day && x.rows[0].t === t); };
  // 存檔再讀回來的情境：只有日線的小資料，真的發布、存檔、重開一次。mess 先動手腳
  const saved = mess => {
    const T0 = '2026-12-24', days = A.weekdays('2026-11-02', T0), bars = L.LEAD(0.5).concat(L.mk([99], 0.5)), use = days.slice(-bars.length), now = at('16:00');
    const recs = [F.symbol({ d1: use[0], h1: T0, m15: T0 }), F.OFFICIAL, ...F.checks(use[0], T0, 0), F.calendar('2026-12-28', 'open', { known: 0, confirmed: false }), F.calendar('2026-12-25', 'closed', { known: 0 }), ...use.flatMap((d, i) => [F.calendar(d, 'open'), F.session(d), F.bars('d1', d, [{ t: d, h: bars[i].h, l: bars[i].l, c: bars[i].c }], at('15:00', d))])].map((x, i) => (x.id ? x : { ...x, id: 'r' + i })), opt = { fixedA: 2 };
    const l = EV.ledger(Q.sha256, F); recs.forEach(r => l.append(r)); const p = l.publish({ sel: F.sel, now, code: Q.RULES, opt, base: 0 }); if (!p.ok) throw new Error(p.why);
    const d = JSON.parse(l.dump()); mess(d.body); d.sum = Q.sha256(Q.stable(d.body)); const o = EV.reopen(Q.sha256, F, JSON.stringify(d), Q.RULES);
    return { recs, now, opt, alerts: o.history, anchor: o.status, fresh: { state: o.status === 'unanchored' ? '存檔還沒核對' : '警戒歷史讀不回來', live: false } };
  };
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
    { id: 'nohist', name: '警戒歷史讀不回來', say: '存檔裡的警戒歷史被整份刪掉。這時不能寫「沒有警戒」，只能寫不知道。', make: () => saved(b => { b.hist = []; }) },
    { id: 'reopen', name: '重新載入，還沒核對', say: '存檔讀得回來，可是沒有另外存的核對碼，不知道是不是被換成舊的。警戒照列，但不當成現在的狀況。', make: () => saved(() => {}) },
  ];
  /*
   * 發布端自己的帳（book.js）：每個情境的截止時間、每一步用到的紀錄指紋、警戒清單指紋、卡片指紋、畫圖資料指紋、存檔核對狀態、能不能當現況。
   * 它代表「另外存放的錨」，不是背景這一次算出來的，所以背景第一次就交錯的東西也看得出來。由 check/make-book.js 產生，測試會核對沒有過期
   */
  const BOOK = get('./book.js', 'S1BOOK'), sign = v => Q.sha256(Q.stable(v)), KIND = { quotes: ['bars', 'noTrade', 'proof', 'try', 'lost', 'checked', 'withdraw', 'recon'], session: ['session', 'calendar', 'symbol'], events: ['event', 'check'] };
  /*
   * 一張卡依賴的每一種資料各有版本：行情、場次、公告、警戒、存檔狀態、截止時間、更新證據、契約、級距、規則。畫面用自己的帳算，背景用真正拿來算的紀錄算，全部相同才採用。
   * feed 是這一次的更新證據 {seq 第幾次取得, at 幾點取得, data 資料內容第幾版}。marks 沒給就用發布端的帳
   */
  const versions = (id, feed, marks) => { const m = marks || BOOK[id] || {}, v = k => (m[k] ? `${m[k]}#${feed.data}` : null); return { quotes: v('quotes'), session: v('session'), events: v('events'), alerts: v('alerts'), anchor: m.anchor || null, until: m.now || null, proof: `${feed.seq}@${feed.at}`, contract: sign([F.CONTRACT, F.OFFICIAL, F.ISSUERS]), ticks: sign(S.TICKS), rules: Q.RULES }; };
  /*
   * 畫圖用的資料：線上每一點的收盤價和結束時間、缺口後的參考段、換算和尾端標記、截止點。畫面的線、色塊、標籤只能從這裡來，不再直接讀診斷的原始結果。
   * sound：點要有值、時間嚴格往後、參考段在主段之後、都不晚於截止點。發布端自己產生的也要過，過不了就不發布
   */
  const line = x => x.bars.map((b, i) => ({ v: b.c / 1e8, t: x.seq[i] ? x.seq[i].end : null }));
  const plot = c => { const d = c.raw.d, r = d.ref; return { now: d.now, main: line(d), ref: r ? line(r) : [], stale: !!d.stale, refStale: !!(r && r.stale), tail: !!d.tail, pending: d.sn.code === 'pending', last: d.last ? d.last.end : 0 }; };
  const sound = p => { const l = p.main.concat(p.ref); return Number.isFinite(p.now) && l.every((x, i) => Number.isFinite(x.v) && x.v > 0 && Number.isFinite(x.t) && x.t <= p.now && (!i || x.t > l[i - 1].t)) && (p.last === 0 ? !p.main.length : p.main.length > 0 && p.last === p.main[p.main.length - 1].t); };
  // slim：畫面用得到的卡片內容，不含原始計算過程。on：卡片上亮著的每一輪
  const slim = c => { const { raw, ...rest } = c; return rest; }, lit = c => N.active(c).map(a => a.key), face = (c, on) => sign([slim(c), on]);
  // 組裝、診斷、警戒都站在同一個時間 t，用同一份紀錄；算完整份才交出去
  function build(sc) {
    F.reset();
    const { recs, now, opt, steps, read, fresh, alerts, anchor } = sc.make(), one = (r, t) => { const o = { ...opt, now: t }; const x = F.examine(r, F.sel, t, o); return [x.card, x.inp]; }, all = (steps || []).concat([[recs, now]]); let reg = null, card = null;
    all.forEach(([r, t]) => { const [c, inp] = one(r, t); card = c; reg = N.update(reg, c, inp, t).reg; });
    if (read) Object.keys(reg.rounds).forEach(k => { reg = N.note(reg, k, '示範', ['notes:write'], now).reg; });
    // 每一步真正拿來算的紀錄都算進指紋，包含先前的步驟；警戒清單和能不能當現況也各有指紋
    const list = alerts || N.view(reg), show = fresh || { state: '正常', live: true }, part = k => sign(all.map(([r, t]) => [t, r.filter(x => KIND[k].includes(x.type)).map(x => (x.stamp ? x.stamp.seal : x))]));
    const on = lit(card), draw = plot(card); if (!sound(draw)) throw new Error('畫圖資料不合規定');
    const marks = { now, quotes: part('quotes'), session: part('session'), events: part('events'), alerts: sign(list), card: face(card, on), plot: sign(draw), anchor: anchor || 'live', fresh: sign(show) };
    return { card, plot: draw, on, alerts: list, fresh: show, now, marks, print: sign(marks) };
  }
  // 背景真正送給畫面的那一包：原始計算過程不送（畫面不用，也就沒有地方可以換）
  const send = ({ card, plot: draw, on, alerts, fresh, now, print }) => ({ card: slim(card), plot: draw, on, alerts, fresh, now, print });
  // 畫面真正拿來畫的那一份：只含核對過的欄位，重新複製一份並凍結，之後原來那包怎麼改都影響不到
  const view = o => { const f = v => { if (v && typeof v === 'object') { Object.values(v).forEach(f); Object.freeze(v); } return v; }; return f(JSON.parse(Q.stable({ card: slim(o.card), plot: o.plot, alerts: o.alerts, fresh: o.fresh, now: o.now }))); };
  /*
   * 發布端驗收整包結果（畫面呼叫，不用重跑診斷）。回傳 null 可以用，否則是原因。
   * 內容由這裡重新算指紋去對自己的帳，不看結果包自己怎麼說；沒核對過的、讀不回來的，一律不能當現況
   */
  function verify(o, feed) {
    const m = BOOK[o.key], c = o.card; if (!m || !c || !o.alerts || !o.fresh || !o.plot || !Array.isArray(o.on) || !feed) return 'missing';
    if (!o.versions || Q.stable(o.versions) !== Q.stable(versions(o.key, feed))) return 'version';
    if (o.now !== m.now || o.plot.now !== m.now || (c.raw && (!c.raw.d || !c.raw.h || c.raw.d.now !== m.now || c.raw.h.now !== m.now))) return 'cutoff';
    if (sign(o.alerts) !== m.alerts) return 'alerts';
    if (sign(o.fresh) !== m.fresh || (o.fresh.live === true && (m.anchor !== 'live' || o.alerts.unknown || o.alerts.unverified))) return 'live';
    if (o.print !== sign(m)) return 'print';
    // 卡片和警戒清單要是同一次算的：卡片上亮著的每一輪清單裡都要有，清單寫「亮著」的卡片上也要有。歷史不明的那種清單本來就可能不完整
    const now = c.raw ? lit(c) : o.on, on = new Set(now), has = new Set(o.alerts.rows.map(r => r.key)); if (!o.alerts.unknown && ([...on].some(k => !has.has(k)) || o.alerts.rows.some(r => r.state === '亮著' && !on.has(r.key)))) return 'rounds';
    if (face(c, now) !== m.card || Q.stable(now) !== Q.stable(o.on)) return 'card';
    // 畫圖的每一點、時間、分段、標記，都要跟發布端的帳相同。包裡若還帶著原始結果，也要對得上
    return sign(o.plot) !== m.plot || (c.raw && sign(plot(c)) !== m.plot) ? 'plot' : null;
  }
  const api = { SCENES, build, send, view, sound, versions, verify, BOOK, pack: o => sign([face(o.card, o.on), o.plot, o.alerts, o.fresh, o.now, o.print]) };
  if (node) module.exports = api; else root.S1D = api;
})(typeof window !== 'undefined' ? window : globalThis);
