/*
 * S1 轉接層 5：把「只增不改的紀錄」組成核心看得懂的輸入（30w 第四到七節）。純函式，不連網。
 * 紀錄 recs 的每一筆都有 known（我方得知時間）。時間 t 的答案只看 known ≤ t 的紀錄，所以加入未來的紀錄不會改寫過去。
 * 核心需要的表少一張就丟出錯誤，不會退回凍結版的寬鬆行為。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, need = (f, g) => (node ? require(f) : root[g]);
  const K = need('./bars.js', 'TBARS'), C = need('./card.js', 'TCARD'), Q = need('./contract.js', 'S1C'), S = need('./sessions.js', 'S1S'), V = need('./events.js', 'S1E'), R = need('./reconcile.js', 'S1R'), G = need('./guard.js', 'S1G');
  const num = Number.isFinite, TFS = ['d1', 'h1', 'm15'], KINDS = ['stock', 'etf', 'index'];

  function weekdays(a, b) { const o = []; for (let t = K.dayMs(a); t <= K.dayMs(b); t += 86400000) { const w = new Date(t + 8 * 3600000).getUTCDay(); if (w && w < 6) o.push(K.ymdOf(t)); } return o; }
  // 只有下面兩個入口能產生卡片，畫面拿 issued() 檢查。reg 是核准過的來源表，資料裡夾帶的契約不算
  const made = new WeakSet();
  function entry(reg, synthetic) {
  function assemble(recs, sel, opt) {
    opt = opt || {};
    if (!Array.isArray(recs) || recs.some(r => !num(r.known) || !r.type)) throw new Error('紀錄缺少得知時間');
    const seg = recs.find(r => r.type === 'symbol' && r.seg === sel.seg);
    if (!seg || !KINDS.includes(seg.cls) || !['TWSE', 'TPEX'].includes(seg.market)) throw new Error('不支援的商品');
    // 起算日固定寫在商品紀錄裡，不隨手上資料的多寡移動
    const base = { ...seg.start, ...(opt.start || {}) }; if (TFS.some(tf => !Q.realDay(base[tf]) || base[tf] < base.d1)) throw new Error('沒有固定的起算日');
    const { market, code: symbol, cls } = seg, contracts = reg, inSeg = d => d >= seg.from && (!seg.to || d <= seg.to);
    const mine = recs.filter(r => r.symbol === symbol && inSeg(r.day || seg.from)), sess = S.sessions(recs, market, symbol), cal = S.calendar(recs, market), events = V.events(recs, symbol);
    const allDays = [...new Set(recs.filter(r => r.type === 'calendar' && r.market === market && r.confirmed).map(r => r.day))].filter(d => inSeg(d) && d >= base.d1).sort();
    if (!allDays.length) throw new Error('沒有日曆紀錄');
    const violations = [];
    recs.filter(r => r.type === 'contract' || r.type === 'card').forEach(r => violations.push({ id: r.id, why: 'contract' }));
    mine.filter(r => Q.claims(r)).forEach(r => violations.push({ id: r.id, why: 'preset' }));
    // 證明比行情晚到：那一刻起才算數，不倒填
    const lateProof = mine.filter(r => r.type === 'proof').map(p => { const b = mine.find(r => r.type === 'bars' && r.id === p.bars); return b && !b.proof && p.known >= b.known ? { ...b, id: `${b.id}+${p.id}`, known: p.known, got: b.known, proof: p.proof } : null; }).filter(Boolean);

    // ── 收到的棒 ──
    const slotOf = (day, tf, ms) => {
      const list = K.slotsOf(day, tf), tail = list[list.length - 1];
      return { slot: list.find(s => s.start === ms) || null, tail };
    };
    const maps = { d1: new Map(), h1: new Map(), m15: new Map() }, doubts = { d1: [], h1: [], m15: [] }, used = [];
    const put = (tf, k, b) => { const v = maps[tf].get(k); maps[tf].set(k, v ? v.concat(b) : [b]); };
    const formalRev = r => { const c = contracts.find(x => r.proof && x.id === r.proof.contract); return (r.proof && r.proof.kind === 'official') || (c && c.numbered) ? r.rev : undefined; };   // 自己編的序號不算
    const flood = Object.fromEntries(TFS.map(tf => [tf, G.countRevised(mine, symbol, tf, Infinity)]));     // 修訂過多：從超過的那一刻起不再收新版本，整個週期停住
    mine.concat(lateProof).filter(r => r.type === 'bars' && TFS.includes(r.tf) && !(flood[r.tf].stop && r.known > flood[r.tf].at)).forEach(r => {
      if (r.adjusted !== false) { violations.push({ id: r.id, why: 'adjusted' }); return; }            // 只收未還原的原始價
      const groups = new Map(); let badTime = false;
      (r.rows || []).forEach(x => {
        const t = r.tf === 'd1' ? (Q.realDay(x.t) && x.t === r.day ? { ms: K.slotsOf(x.t, 'd1')[0].start } : { why: 'time' }) : Q.time(x.t, r.unit, r.day);
        if (t.why) { badTime = true; return; }
        const { slot, tail } = slotOf(r.day, r.tf, t.ms), se = sess(r.day, r.known), closing = !slot && r.tf !== 'd1' && t.ms >= tail.end && se.state === 'closed' && t.ms <= se.close;
        const s = slot || (closing ? tail : null);
        if (!s) { K.slotsOf(r.day, r.tf).filter(v => (v.start < t.ms && t.ms < v.end) || (v.start === tail.start && t.ms >= tail.end)).forEach(v => { const g = groups.get(v.start) || { s: v, main: [], close: [] }; g.stray = true; groups.set(v.start, g); }); return; }
        const g = groups.get(s.start) || { s, main: [], close: [] }; (closing ? g.close : g.main).push({ x, ms: t.ms }); groups.set(s.start, g);
      });
      groups.forEach(g => {
        const day = r.day, tails = K.slotsOf(day, r.tf), isTail = tails[tails.length - 1].start === g.s.start, se = sess(day, r.known), slot = { ...g.s, tail: isTail, end: isTail && se.state === 'closed' ? se.close : g.s.end };
        const p = Q.prove(r, slot, contracts, se, market); if (p.violation) { violations.push({ id: r.id, why: p.why }); return; }
        const base = { arr: r.known, ev: r.id, ...(p.src ? { src: p.src } : { src: null, noproof: true }), ...(p.level === '甲' ? { trusted: true } : {}), ...(Number.isSafeInteger(formalRev(r)) ? { rev: r.rev } : {}), ...(num(r.gone) ? { gone: r.gone } : {}) };
        const cell = y => { const v = ['h', 'l', 'c'].map(k => Q.price(y[k])); return v.some(q => q.bad) ? { h: NaN, l: NaN, c: NaN } : v.some(q => q.none) ? null : { h: v[0].n, l: v[1].n, c: v[2].n }; };
        // 收盤撮合有兩個不同時間，分不出是不是同一筆：不擇一
        const times = new Set(g.close.map(z => z.ms)), odd = badTime ? true : g.stray || times.size > 1 ? 'slot' : null;
        // 試撮、零股、盤後定價不是一般成交，混進來就整根待核
        if (g.main.concat(g.close).some(z => z.x.trial || (z.x.board != null && z.x.board !== 'regular'))) { put(r.tf, g.s.start, { ...base, h: NaN, l: NaN, c: NaN, odd: 'slot' }); return; }
        let main = g.main.map(z => cell(z.x)), shut = g.close.map(z => cell(z.x));
        // 最後一段盤中沒有成交、只有收盤撮合：契約寫明省略就是零成交，才能只用收盤那一筆
        if (!main.length && shut.length && p.src && (p.terms.omitMeansNone || []).includes(cls)) { main = shut; shut = []; }
        if (!main.length || main.concat(shut).some(z => !z)) { if (odd || main.concat(shut).some(Boolean)) put(r.tf, g.s.start, { ...base, h: NaN, l: NaN, c: NaN, odd: odd || 'part', hole: true }); return; }
        main.forEach(a => (shut.length ? shut : [null]).forEach(z => put(r.tf, g.s.start, { ...base, ...(z ? { h: Math.max(a.h, z.h), l: Math.min(a.l, z.l), c: z.c } : a), ...(odd ? { odd } : {}) })));
        if (p.contract) used.push({ tf: r.tf, start: g.s.start, contract: p.contract });
      });
      if (badTime) doubts[r.tf].push({ from: num(r.from) ? r.from : null, to: num(r.to) ? r.to : null, arr: r.known, src: r.known });
    });

    // ── 各種「停在這裡」 ──
    const blocks = { d1: [], h1: [], m15: [] };
    cal.flips.filter(f => inSeg(f.day)).forEach(f => TFS.forEach(tf => {
      const s = K.slotsOf(f.day, tf), arr = s.flatMap(x => (maps[tf].get(x.start) || []).map(b => b.arr));
      if (arr.length) blocks[tf].push({ from: s[0].start, at: Math.max(f.at, Math.min(...arr)), ...(f.until ? { until: f.until } : {}), why: 'calclash', day: f.day });
    }));
    contracts.filter(c => c.disabled != null || c.until != null).forEach(c => TFS.forEach(tf => { const k = used.filter(u => u.tf === tf && u.contract === c.id).map(u => u.start), at = Math.min(...[c.disabled, c.until].filter(v => v != null).map(v => (num(v) ? v : 0))); if (k.length) blocks[tf].push({ from: Math.min(...k), at, why: 'contract' }); }));
    TFS.forEach(tf => { if (flood[tf].stop) blocks[tf].push({ from: K.dayMs(flood[tf].day), at: flood[tf].at, why: 'flood' }); });
    // 對帳結果也是紀錄：{type:'recon', day, known, h1 從哪一根起, m15, supersedes…}，新的對帳取代舊的
    [...S.group(mine.filter(r => r.type === 'recon'), r => r.day)].forEach(([, l]) => {
      const seq = l.slice().sort((a, b) => a.known - b.known);
      ['h1', 'm15'].forEach(tf => seq.forEach((r, i) => { if (r[tf] != null) blocks[tf].push({ from: r[tf], at: r.known, ...(seq[i + 1] ? { until: seq[i + 1].known } : {}), why: 'recon' }); }));
    });

    // 日曆已改為休市、但手上有行情的那天，仍要排進去才停得下來
    const clashAt = t => blocks.d1.concat(blocks.h1, blocks.m15).filter(b => b.why === 'calclash' && b.at <= t && !(num(b.until) && b.until <= t)).map(b => b.day);
    const calAt = S.byTime(cal.times.concat(blocks.d1.concat(blocks.h1, blocks.m15).flatMap(b => [b.at, b.until])), t => { const c = cal.at(t), x = new Set(clashAt(t)); return { days: [...new Set(c.days.concat([...x]))].filter(inSeg).sort(), closed: c.closed.filter(d => !x.has(d)) }; });
    const checksOf = (what, kinds, since) => V.coverage(recs, what, market, kinds, weekdays(base.d1, allDays[allDays.length - 1]), since);
    const cover = checksOf('calendar', ['calendar'], d => cal.since(d)), evCover = checksOf('events', V.TYPES);
    const times = [...new Set(cal.times.concat(events.times, recs.filter(r => r.type === 'session').map(r => r.known)))];
    // 無成交、永久缺都要重新核對條件，不能只憑一筆紀錄說了算
    const slotAt = (r, t) => { const l = K.slotsOf(r.day, r.tf), v = l.find(x => x.start === r.start), se = sess(r.day, t), tail = v && l[l.length - 1] === v; return v && { ...v, tail, end: tail && se.state === 'closed' ? se.close : v.end }; };
    const noTradeOf = tf => Object.fromEntries(mine.filter(r => r.type === 'noTrade' && r.tf === tf).filter(r => { const v = slotAt(r, r.known), p = v && Q.prove(r, v, contracts, sess(r.day, r.known), market); return v && R.noTrade(v, p, r.volume, cls).ok; }).map(r => [r.start, r.known]));
    const lostOf = tf => Object.fromEntries(mine.filter(r => r.type === 'lost' && r.tf === tf).filter(r => { const v = slotAt(r, r.known); return v && R.lost(v, R.lostReady(v, (r.tries || []).filter(x => x.at <= r.known), cal.at(r.known).days, r.known), r.by, r.known).ok; }).map(r => [r.start, r.known]));
    const make = tf => {
      const start = base[tf], from = K.dayMs(start), checked = {};
      mine.filter(r => r.type === 'checked' && r.tf === tf).forEach(r => { (checked[r.start] = checked[r.start] || []).push(r.known); });
      return {
        tf, start, days: allDays.filter(d => d >= start), closed: [], cover, evCover, events, strict: true, sess, times,
        cal: (t => { const c = calAt(t); return { days: c.days.filter(d => d >= start), closed: c.closed }; }),
        blocks: blocks[tf], doubts: doubts[tf], noTrade: noTradeOf(tf), lost: lostOf(tf), checked,
        bars: new Map([...maps[tf]].filter(([k]) => k >= from)), lag: (opt.lag && opt.lag[tf]) || { d1: 180, h1: 5, m15: 5 }[tf], ...(opt.fixedA ? { opt: { fixedA: opt.fixedA } } : {}),
      };
    };
    // 門檻適用哪一天的升降單位：看下一根棒在哪一天
    const tickAt = (tf, last, t) => {
      const list = K.slotsOf(last.day, tf), more = list[list.length - 1].start > last.start, day = more ? last.day : cal.next(last.day, t);
      return day ? S.tickRule(market, cls, day, opt.ticks, t) : null;
    };
    const inp = { kind: cls, d1: make('d1'), h1: make('h1'), m15: make('m15'), tickAt };
    return { inp, violations, seg, sess, cal, events, maps };
  }

  /*
   * 對帳：用站在 now 已採用的資料比，產生一筆 recon 紀錄。沒有這筆紀錄，畫面會寫「待對帳」。
   * indep：有另外獨立證明的棒 {h1:Set, m15:Set}，預設沒有
   */
  function reconcile(recs, sel, day, now, indep) {
    const a = assemble(recs.filter(r => r.known <= now), sel), se = a.sess(day, now), list = tf => K.slotsOf(day, tf).map((s, i, l) => ({ s: i === l.length - 1 && se.state === 'closed' ? { ...s, end: se.close } : s, r: K.resolve(a.inp[tf], i === l.length - 1 && se.state === 'closed' ? { ...s, end: se.close } : s, now) }));
    const rows = tf => list(tf).filter(x => x.r.bar || x.r.skip).map(x => ({ slot: x.s, skip: !!x.r.skip, ...(x.r.bar || {}), snapshot: (recs.find(r => x.r.bar && r.id === x.r.bar.ev) || {}).snapshot, indep: !!(indep && indep[tf] && indep[tf].has(x.s.start)) }));
    const d = list('d1')[0].r, full = tf => se.state === 'closed' && list(tf).every(x => x.r.bar || x.r.skip);
    const out = R.day({ official: d.bar ? 'ok' : d.why === 'conflict' ? 'conflict' : 'none', d: d.bar, h: rows('h1'), m: rows('m15'), scope: 'same', full: { h1: full('h1'), m15: full('m15') } });
    return { type: 'recon', id: `RC-${day}-${now}`, known: now, symbol: a.seg.code, day, h1: out.h1, m15: out.m15, status: out.status, indep: !!out.indep, notes: out.notes };
  }

  /* 唯一入口：回傳診斷卡，加上來源說明。出現「呼叫的人自己填涵蓋時間」之類的違規，整條線停下 */
  function diagnose(recs, sel, now, opt) {
    const a = assemble(recs, sel, opt), v = a.violations.filter(x => (recs.find(r => r.id === x.id) || {}).known <= now);
    if (v.length) return { stopped: true, violations: v };
    const card = C.build(a.inp, now), first = Math.min(...recs.filter(r => r.type === 'bars' && r.symbol === a.seg.code && r.known <= now).map(r => r.known));
    const late = num(first) && [...a.maps.d1.keys()].some(k => k < first - 5 * 86400000);
    const notes = [];
    if (late) notes.push(`${K.ymdOf(first)} 以前的行情是之後才取得的，過去的警戒無法重建，不代表當時沒有警戒。`);
    // 最近一個有 60 分鐘資料的收盤日，對過帳沒有
    const lastH = card.raw.h.last && card.raw.h.sn.code !== 'pending' ? card.raw.h.last.day : null, rc = lastH && recs.filter(r => r.type === 'recon' && r.symbol === a.seg.code && r.day === lastH && r.known <= now).sort((x, y) => x.known - y.known).pop();
    const recon = !lastH || a.sess(lastH, now).state !== 'closed' ? null : rc ? rc.status : 'await';
    if (recon === 'await' || recon === 'partial') notes.push(`${+lastH.slice(5, 7)}/${+lastH.slice(8)} 的 60 分鐘還沒和官方日線對完帳。`);
    if (card.raw.h.sn.pending === 'noproof') card.more.m15 = null;
    // 畫面上的距離＝顯示的價位減顯示的最近收盤，兩個數字看得到就對得起來。「距離較遠」仍用原始門檻判斷
    [card.good, card.bad].forEach(l => { if (l && l.price != null && card.price) l.dist = Math.round(Math.abs(l.price - card.price.value) * 100) / 100; });
    const out = { ...card, notes, recon, seg: a.seg.seg, first, ...(synthetic ? { synthetic: true } : {}) }; made.add(out); return out;
  }
  return { assemble, diagnose, reconcile };
  }
  /*
   * 正式入口：只認 Q.REGISTRY（目前是空的，所以沒有任何來源能產生終值）。
   * forTest：測試和示範頁專用，來源表由測試工具給，產生的卡片永遠帶 synthetic 標記，不能當成正式結果。
   */
  const api = { ...entry(Q.REGISTRY, false), forTest: reg => entry(Object.freeze(reg.map(c => Object.freeze({ ...c }))), true), issued: c => made.has(c), weekdays };
  if (node) module.exports = api; else root.S1A = api;
})(typeof window !== 'undefined' ? window : globalThis);
