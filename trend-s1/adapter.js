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
  const made = new WeakMap(), halt = why => Object.assign(new Error('資料不合規定：' + why), { halt: why });
  // 發出去的卡片整張凍結：標記和內容之後都改不了
  const freeze = v => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
  function entry(reg, synthetic) {
  const contracts = reg.filter(c => c.kind !== 'issuer'), issuers = reg.filter(c => c.kind === 'issuer');
  /*
   * opt.now：站在哪個時間。之後才得知的紀錄（商品、日曆、場次、公告、核對、證明……）在這裡就先拿掉，後面的程式根本看不到。
   * opt 的 fixedA、ticks、start、lag 只有測試入口有效，正式入口一律忽略
   */
  function assemble(all, sel, opt) {
    const now = opt && num(opt.now) ? opt.now : Infinity; opt = (synthetic && opt) || {};
    if (!Array.isArray(all) || all.some(r => !num(r.known) || !r.type)) throw new Error('紀錄缺少得知時間');
    const violations = [], flag = (r, why) => violations.push({ id: r.id, why, known: r.known });
    // 中介紀錄要有核准的發出者蓋章。人工確認類沒有章就不採用；其他的少了會讓資料看起來更正常，所以整條線停下。
    // 正式入口沒有任何發出者：核對範圍和對帳都不算數，日曆就沒有一天核對過，整張卡待核
    // 收到的資料（行情、無成交、晚到的證明、重抓收據）要有收件端的收件章，綁住內容、編號和收到時間；沒有就只是觀察，不能當證據
    const memo = new Map(), hashOf = r => { let h = memo.get(r); if (!h) memo.set(r, h = Q.contentHash(r)); return h; }, loose = new Set();
    const recs = all.filter(r => {
      if (r.known > now) return false;
      if (Q.INTAKE.includes(r.type)) { if (issuers.length && Q.stamped(r, issuers, now, hashOf(r)) === 'ok') return true; loose.add(r); return r.type === 'bars'; }
      if (!Q.FACTS.includes(r.type) && !Q.HUMAN.includes(r.type)) return true;
      const v = Q.stamped(r, issuers, now); if (v === 'ok') return true;
      if (Q.HUMAN.includes(r.type)) return false;
      if (issuers.length) flag(r, 'stamp');
      return !issuers.length && r.type !== 'check' && r.type !== 'recon';
    });
    // 商品紀錄也有版本。說法衝突就停，不取第一筆；改版不能換成另一個市場、代號或類別，那是另一檔
    const segs = recs.filter(r => r.type === 'symbol' && r.seg === sel.seg), tip = Q.chainAt(segs, Infinity), seg = tip.at;
    if (tip.none && all.some(r => r.type === 'symbol' && r.seg === sel.seg && r.known <= now)) throw halt('stamp');           // 有商品紀錄，但沒有一筆章是對的
    if (tip.why || segs.some(r => ['market', 'code', 'cls'].some(k => r[k] !== seg[k]))) throw halt('symbol');
    if (!seg || !KINDS.includes(seg.cls) || !['TWSE', 'TPEX'].includes(seg.market)) throw new Error('不支援的商品');
    // 起算日固定寫在商品紀錄裡，不隨手上資料的多寡移動
    const base = { ...seg.start, ...(opt.start || {}) }; if (TFS.some(tf => !Q.realDay(base[tf]) || base[tf] < base.d1)) throw new Error('沒有固定的起算日');
    const { market, code: symbol, cls } = seg, inSeg = d => d >= seg.from && (!seg.to || d <= seg.to);
    // 同代號要連市場一起對。沒寫市場的分不出是誰的，停下；寫了別的市場就不是這一檔
    const same = recs.filter(r => r.symbol === symbol && r.type !== 'symbol'); same.filter(r => !r.market).forEach(r => flag(r, 'market'));
    const own = same.filter(r => r.market === market), mine = own.filter(r => inSeg(r.day || seg.from)), sess = S.sessions(recs, market, symbol), cal = S.calendar(recs, market), events = V.events(own, symbol);
    const allDays = [...new Set(recs.filter(r => r.type === 'calendar' && r.market === market && r.confirmed).map(r => r.day))].filter(d => inSeg(d) && d >= base.d1).sort();
    if (!allDays.length) throw new Error('沒有日曆紀錄');
    recs.filter(r => r.type === 'contract' || r.type === 'card').forEach(r => flag(r, 'contract'));
    mine.filter(r => Q.claims(r)).forEach(r => flag(r, 'preset'));
    /*
     * 撤回：另存的一筆紀錄，用內容指紋指名。原資料不動，撤回以前的回看不變；撤回以後，同樣內容不論存了幾份、換什麼編號、之後又重送，都不能再用。
     * 指不到任何一筆的撤回，分不出少了什麼，停下。資料自己帶的 gone 只會讓它更早失效，拿掉它不會讓撤回消失
     */
    const pulled = new Map(); own.filter(r => r.type === 'withdraw').forEach(w => { if (!pulled.has(w.target) || w.known < pulled.get(w.target)) pulled.set(w.target, w.known); });
    const has = pulled.size ? new Set(own.filter(r => Q.INTAKE.includes(r.type) || Q.HUMAN.includes(r.type)).map(hashOf)) : null; own.filter(r => r.type === 'withdraw' && !has.has(r.target)).forEach(r => flag(r, 'withdraw'));
    const goneOf = r => { const w = pulled.size ? pulled.get(hashOf(r)) : null, l = [w == null ? null : Math.max(w, r.known), num(r.gone) && r.gone >= r.known ? r.gone : null].filter(num); return l.length ? Math.min(...l) : null; }, alive = r => !(goneOf(r) <= now && goneOf(r) != null);
    // 證明比行情晚到：那一刻起才算數，不倒填
    const lateProof = mine.filter(r => r.type === 'proof').map(p => { const b = mine.find(r => r.type === 'bars' && r.id === p.bars); return b && !b.proof && p.known >= b.known ? { ...b, id: `${b.id}+${p.id}`, known: p.known, got: b.known, proof: p.proof, gone: Math.max(p.known, Math.min(...[goneOf(b), goneOf(p)].map(t => (num(t) ? t : Infinity)))), late: b } : null; }).filter(Boolean);

    const sessList = recs.filter(r => r.type === 'session' && r.market === market && (r.symbol == null || r.symbol === symbol)), sessMemo = new Map();      // 每一天只找一次；紀錄在這次組裝裡不會變
    const sessTimes = day => { let l = sessMemo.get(day); if (!l) sessMemo.set(day, l = sessList.filter(r => (r.day ? r.day === day : r.from <= day && day <= r.to)).map(r => r.known)); return l; };
    // 尾棒（有價格的、無成交的都一樣）的證明綁著某一筆場次。適用的場次換了一筆（就算收盤時間一樣）、改版或收盤時間改了，都證明不了兩者相同，從那一刻起失效，等新的證明
    const movedAt = (r, v) => { const a = sess(r.day, r.known); return sessTimes(r.day).filter(t => t > r.known).filter(t => { const q = sess(r.day, t); return !(q.state === 'closed' && q.close === v.end && q.id === a.id && q.id === r.proof.closing); }); };

    // ── 收到的棒 ──
    const slotOf = (day, tf, ms) => {
      const list = K.slotsOf(day, tf), tail = list[list.length - 1];
      return { slot: list.find(s => s.start === ms) || null, tail };
    };
    const maps = { d1: new Map(), h1: new Map(), m15: new Map() }, doubts = { d1: [], h1: [], m15: [] }, used = [];
    const put = (tf, k, b) => { const v = maps[tf].get(k); maps[tf].set(k, v ? v.concat(b) : [b]); };
    const flood = Object.fromEntries(TFS.map(tf => [tf, G.countRevised(mine, symbol, tf, Infinity)]));     // 修訂過多：從超過的那一刻起不再收新版本，整個週期停住
    mine.concat(lateProof.map(({ late, ...r }) => { if (loose.has(late)) loose.add(r); memo.set(r, hashOf(late)); return r; })).filter(r => r.type === 'bars' && TFS.includes(r.tf) && !(flood[r.tf].stop && r.known > flood[r.tf].at)).forEach(r => {
      if (r.adjusted !== false) { flag(r, 'adjusted'); return; }            // 只收未還原的原始價
      const groups = new Map(), gone = goneOf(r); let badTime = false;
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
        const p0 = Q.prove(r, slot, contracts, se, market, hashOf(r)), p = p0.src && loose.has(r) ? { why: 'noproof' } : p0; if (p.violation) { flag(r, p.why); return; }
        const ends = p.src && isTail ? [gone, ...movedAt(r, slot)].filter(num) : [gone].filter(num), base = { arr: r.known, ev: r.id, ...(p.src ? { src: p.src } : { src: null, noproof: true }), ...(p.level === '甲' ? { trusted: true } : {}), ...(p.src && p.rev != null ? { rev: p.rev } : {}), ...(p.src ? { by: p.terms.publisher, basis: p.terms.basis } : {}), ...(r.snapshot != null ? { snapshot: r.snapshot } : {}), ...(ends.length ? { gone: Math.min(...ends) } : {}) };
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
    const halts = () => contracts.filter(c => c.disabled != null || c.until != null).forEach(c => TFS.forEach(tf => { const k = used.filter(u => u.tf === tf && u.contract === c.id).map(u => u.start), at = Math.min(...[c.disabled, c.until].filter(v => v != null).map(v => (num(v) ? v : 0))); if (k.length) blocks[tf].push({ from: Math.min(...k), at, why: 'contract' }); }));
    TFS.forEach(tf => { if (flood[tf].stop) blocks[tf].push({ from: K.dayMs(flood[tf].day), at: flood[tf].at, why: 'flood' }); });

    // 日曆已改為休市、但手上有行情的那天，仍要排進去才停得下來
    const clashAt = t => blocks.d1.concat(blocks.h1, blocks.m15).filter(b => b.why === 'calclash' && b.at <= t && !(num(b.until) && b.until <= t)).map(b => b.day);
    const calAt = S.byTime(cal.times.concat(blocks.d1.concat(blocks.h1, blocks.m15).flatMap(b => [b.at, b.until])), t => { const c = cal.at(t), x = new Set(clashAt(t)); return { days: [...new Set(c.days.concat([...x]))].filter(inSeg).sort(), closed: c.closed.filter(d => !x.has(d)) }; });
    const checksOf = (what, kinds, since) => V.coverage(recs, what, market, kinds, weekdays(base.d1, allDays[allDays.length - 1]), since);
    const cover = checksOf('calendar', ['calendar'], d => cal.since(d)), evCover = checksOf('events', V.TYPES);
    const times = [...new Set(cal.times.concat(events.times, recs.filter(r => r.type === 'session').map(r => r.known)))];
    // 無成交、永久缺都要重新核對條件，不能只憑一筆紀錄說了算
    const slotAt = (r, t) => { const l = K.slotsOf(r.day, r.tf), v = l.find(x => x.start === r.start), se = sess(r.day, t), tail = v && l[l.length - 1] === v; return v && { ...v, tail, end: tail && se.state === 'closed' ? se.close : v.end }; };
    // 無成交不是「確認過一次就永遠算數」。每一筆都有有效期間：證明撤回、契約停用或到期、尾棒的場次更正，從那一刻起失效；以前的回看不變
    const quiet = Object.fromEntries(TFS.map(tf => [tf, {}])), silent = Object.fromEntries(TFS.map(tf => [tf, new Map()]));      // silent：每一根的無成交是哪幾筆證明說的（編號、序號、內容、場次、有效期間），對帳要認得出換了一筆
    mine.filter(r => r.type === 'noTrade' && quiet[r.tf]).forEach(r => {
      const v = slotAt(r, r.known), p = v && Q.prove(r, v, contracts, sess(r.day, r.known), market, hashOf(r)); if (!v || !R.noTrade(v, p, r.volume, cls, r.rows).ok) return;
      const moved = v.tail ? movedAt(r, v) : [], ends = [goneOf(r), p.terms.disabled, p.terms.until, ...moved].filter(num);
      const till = ends.length ? Math.min(...ends) : null; (quiet[r.tf][r.start] = quiet[r.tf][r.start] || []).push([r.known, till]);
      silent[r.tf].set(r.start, (silent[r.tf].get(r.start) || []).concat({ from: r.known, till, say: [r.id, p.rev, hashOf(r), r.proof.seal, r.known, r.proof.closing || null] })); used.push({ tf: r.tf, start: r.start, contract: p.contract });
    });
    halts();
    /*
     * 永久缺：人工確認只是最後一步，前面要有至少三筆各自獨立、收件端蓋章的重抓收據（編號、時間、範圍、結果、當時健康、回應指紋），確認紀錄逐筆列出編號。
     * 湊數的只有列出來的那幾筆；反證看「當時全部的收據」：漏列一筆抓到資料的、最後一次是壞的，都不能成立。
     * 確認當時成立還不夠，現在也要成立：收據後來被撤回、之後又抓到資料、日曆或場次改了，從知道的那一刻起不再算永久缺。以前的回看不變
     */
    const lostAt = (r, t) => {
      const v = slotAt(r, t), said = Array.isArray(r.tries) ? r.tries : []; if (!v || new Set(said).size !== said.length || said.length < 3) return false;
      const l = mine.filter(x => x.type === 'try' && x.tf === r.tf && x.from <= v.start && x.to >= v.end && x.known <= t && !(goneOf(x) != null && goneOf(x) <= t)).map(x => ({ ...x, at: x.known })), then = l.filter(x => x.known <= r.known), ids = new Map(then.map(x => [x.id, x]));
      if (ids.size !== then.length || !said.every(id => ids.has(id) && ids.get(id).reply) || l.some(x => x.known > r.known && x.kind === 'data' && x.hit === true)) return false;
      return R.lost(v, R.lostReady(v, said.map(id => ids.get(id)), cal.at(t).days, r.known, d => { const q = sess(d, t); return q.state === 'closed' ? q.close : null; }, then), r.by, r.known).ok;
    };
    const lostOf = tf => Object.fromEntries(mine.filter(r => r.type === 'lost' && r.tf === tf && alive(r) && lostAt(r, r.known) && (now === Infinity || lostAt(r, now))).map(r => [r.start, r.known]));
    const make = tf => {
      const start = base[tf], from = K.dayMs(start), checked = {};
      mine.filter(r => r.type === 'checked' && r.tf === tf && alive(r)).forEach(r => { (checked[r.start] = checked[r.start] || []).push(r.known); });
      return {
        tf, start, days: allDays.filter(d => d >= start), closed: [], cover, evCover, events, strict: true, sess, times,
        cal: (t => { const c = calAt(t); return { days: c.days.filter(d => d >= start), closed: c.closed }; }),
        blocks: blocks[tf], doubts: doubts[tf], noTrade: quiet[tf], lost: lostOf(tf), checked,
        bars: new Map([...maps[tf]].filter(([k]) => k >= from)), lag: (opt.lag && opt.lag[tf]) || { d1: 180, h1: 5, m15: 5 }[tf], ...(opt.fixedA ? { opt: { fixedA: opt.fixedA } } : {}),
      };
    };
    // 門檻適用哪一天的升降單位：看下一根棒在哪一天
    const tickAt = (tf, last, t) => {
      const list = K.slotsOf(last.day, tf), more = list[list.length - 1].start > last.start, day = more ? last.day : cal.next(last.day, t);
      return day ? S.tickRule(market, cls, day, opt.ticks, t) : null;
    };
    const inp = { kind: cls, d1: make('d1'), h1: make('h1'), m15: make('m15'), tickAt };

    /*
     * 對帳。答案一律由站在 t 已採用的資料推出來：
     *   同口徑  看各來源契約寫的計算口徑是不是同一種
     *   獨立    60 分這一根，除了 15 分的發布者以外，還有兩個不同發布者各自證明過、數字相同
     */
    const dayCheck = (day, t, quick) => {
      const se = sess(day, t), list = tf => K.slotsOf(day, tf).map((s, i, l) => { const v = i === l.length - 1 && se.state === 'closed' ? { ...s, end: se.close } : s; return { s: v, r: K.resolve(inp[tf], v, t) }; });
      const day1 = list('d1')[0], d = day1.r, h = list('h1'), m = list('m15'), cell = (tf, s, v) => (maps[tf].get(s.start) || []).filter(b => b.arr <= t && !(b.gone <= t) && b.by && R.same(b, v));
      const rows = (l, f) => l.filter(x => x.r.bar || x.r.skip).map(x => ({ slot: x.s, skip: !!x.r.skip, ...(x.r.bar || {}), indep: !!(f && x.r.bar && f(x)) }));
      const lone = x => { const fine = new Set(m.filter(y => y.r.bar && y.s.start >= x.s.start && y.s.start < x.s.end).flatMap(y => cell('m15', y.s, y.r.bar)).map(b => b.by)); return new Set(cell('h1', x.s, x.r.bar).map(b => b.by).filter(b => !fine.has(b))).size >= 2; };
      const full = l => se.state === 'closed' && l.every(x => x.r.bar || x.r.skip), H = rows(h, lone), M = rows(m), use = [d.bar].concat(H, M).filter(b => b && b.ev), bases = new Set(use.map(b => b.basis));
      const odd = d.why === 'conflict' || (d.skip && H.concat(M).some(b => !b.skip));                                    // 官方自己矛盾，或官方說整天沒成交、分鐘卻有成交
      const o = R.day({ official: d.bar ? 'ok' : odd ? 'conflict' : d.skip ? 'quiet' : 'none', d: d.bar, h: H, m: M, scope: bases.size === 1 && !bases.has(undefined) ? 'same' : 'mixed', full: { h1: full(h), m15: full(m) } });
      if (o.status === 'official-conflict' || o.status === 'scope') { o.h1 = K.slotsOf(day, 'h1')[0].start; o.m15 = K.slotsOf(day, 'm15')[0].start; }
      // 無成交不能只記「沒成交」：同一刻撤掉舊的、換上另一筆，結論一樣、證據不同。把站在 t 有效的每一筆證明都算進去，跟到達順序無關
      const mute = (tf, s) => ['skip', (silent[tf].get(s.start) || []).filter(x => x.from <= t && !(x.till != null && x.till <= t)).map(x => Q.stable(x.say)).sort()];
      return quick ? o : { ...o, basis: Q.sha256(Q.stable([[['d1', day1], ...h.map(x => ['h1', x]), ...m.map(x => ['m15', x])].map(([tf, { s, r }]) => (r.bar ? [r.bar.ev, r.bar.h, r.bar.l, r.bar.c] : r.skip ? mute(tf, s) : r.why)), [se.state, se.close, se.id, se.known]])) };      // 每一根的答案（含是哪一筆證明說無成交、缺、矛盾）和場次的有效版本，改一樣就不是同一份證據
    };
    /*
     * 擋下來不等人：證據一到就比，看得出矛盾的那一刻就停，不管有沒有對帳紀錄。
     * 對帳紀錄 {type:'recon', v, supersedes, day, known, h1, m15, status, basis} 只是「這個時間核對過」的留痕，結論照上面重算；寫的跟算的不同就是假的，停下。
     * 解除比擋下嚴：要整天到齊、跟官方日線相符，而且有一筆對帳紀錄核對的正是現在這一份證據（basis 相同），還要是證據最後一次變動以後才核對的。
     * 數字繞一圈又回到原樣，衝突以前那筆舊紀錄不能拿來解除。結果是空的、還沒到齊、資料又變過，也不能解除。版本接不起來就整天停
     */
    const recons = new Map(), logs = S.group(mine.filter(r => r.type === 'recon'), r => r.day), dirty = new Map();
    // 每一天：有沒有分鐘資料、有沒有哪一根變過、哪些時間證據有變
    const note = (tf, k, many, at) => { const d = K.ymdOf(k), o = dirty.get(d) || { min: false, many: false, at: new Set() }; o.min = o.min || tf !== 'd1'; o.many = o.many || many; at.filter(num).forEach(t => o.at.add(t)); dirty.set(d, o); };
    TFS.forEach(tf => { maps[tf].forEach((v, k) => note(tf, k, v.length > 1 || v.some(b => b.gone != null), v.flatMap(b => [b.arr, b.gone]))); Object.entries(quiet[tf]).forEach(([k, l]) => note(tf, +k, true, l.flat())); });
    logs.forEach((l, d) => note('h1', K.dayMs(d), true, []));
    dirty.forEach((q, day) => {
      const l = logs.get(day) || []; if (!q.min && !l.length) return;
      // 每一根都只收過一個版本、現在算起來沒有矛盾：之前也不會有，不用逐刻重算
      if (!l.length && !q.many && sessTimes(day).length <= 1) { const o = dayCheck(day, now, true); if (o.h1 == null && o.m15 == null) return; }
      const open = { h1: null, m15: null }, shut = (tf, t) => { if (open[tf]) { open[tf].until = t; open[tf] = null; } }, stop = (tf, from, t) => { const f = open[tf] ? Math.min(open[tf].from, from) : from; if (open[tf] && open[tf].from === f) return; shut(tf, t); open[tf] = { from: f, at: t, why: 'recon' }; blocks[tf].push(open[tf]); };
      let seen = null, was = null, turned = -Infinity;      // turned：這一天的證據最後一次改變是幾點
      [...new Set([...q.at, ...sessTimes(day), ...l.map(r => r.known)])].filter(t => t <= now).sort((a, b) => a - b).forEach(t => {
        const c = Q.chainAt(l, t); if (c.why) { ['h1', 'm15'].forEach(tf => stop(tf, K.slotsOf(day, tf)[0].start, t)); seen = 'mismatch'; return; }
        const r = c.at, o = dayCheck(day, t, !l.length); if (o.basis !== was) { was = o.basis; turned = t; }
        if (r && r.known === t && (r.basis !== o.basis || r.status !== o.status || r.h1 !== o.h1 || r.m15 !== o.m15)) { flag(r, 'recon'); return; }
        const same = !!r && r.basis === o.basis && r.known >= turned;
        ['h1', 'm15'].forEach(tf => { if (o[tf] != null) stop(tf, o[tf], t); else if (o.clear[tf] && same) shut(tf, t); });
        seen = open.h1 || open.m15 ? (o.status === 'official-conflict' || o.status === 'scope' ? o.status : 'mismatch') : same ? o.status : null;      // 核對過之後資料又變了：回到「還沒對帳」
      });
      if (seen) recons.set(day, seen);
    });
    return { inp, violations, seg, sess, cal, events, maps, dayCheck, recons, own };
  }

  // 現在核對一次，產生一筆 recon 紀錄（要由核准的發出者蓋章才算數）。沒有這筆紀錄，畫面會寫「待對帳」
  function reconcile(recs, sel, day, now, opt) {
    const a = assemble(recs, sel, { ...opt, now }), o = a.dayCheck(day, now), c = Q.chainAt(a.own.filter(r => r.type === 'recon' && r.day === day), now), v = `RC-${day}-${now}`;
    return { type: 'recon', id: v, v, ...(c.at ? { supersedes: c.at.v } : {}), known: now, market: a.seg.market, symbol: a.seg.code, day, h1: o.h1, m15: o.m15, status: o.status, indep: !!o.indep, notes: o.notes, basis: o.basis };
  }

  /* 唯一入口：回傳診斷卡，加上來源說明。出現「呼叫的人自己填涵蓋時間」之類的違規，整條線停下 */
  const diagnose = (recs, sel, now, opt) => examine(recs, sel, now, opt).card;
  // 同一次組裝，同時給卡片和警戒用的輸入：警戒那一步不必把全部紀錄從頭再驗一次
  function examine(recs, sel, now, opt) {
    if (!num(now)) throw new Error('沒有指定時間');
    let a; try { a = assemble(recs, sel, { ...opt, now }); } catch (e) { if (e.halt) return { card: freeze({ stopped: true, violations: [{ why: e.halt, known: now }] }), inp: null }; throw e; }
    const v = a.violations; if (v.length) return { card: freeze({ stopped: true, violations: v }), inp: null };
    const card = C.build(a.inp, now), first = Math.min(...a.own.filter(r => r.type === 'bars').map(r => r.known));
    const late = num(first) && [...a.maps.d1.keys()].some(k => k < first - 5 * 86400000);
    const notes = [];
    if (late) notes.push(`${K.ymdOf(first)} 以前的行情是之後才取得的，過去的警戒無法重建，不代表當時沒有警戒。`);
    // 最近一個有 60 分鐘資料的收盤日，對過帳沒有
    const lastH = card.raw.h.last && card.raw.h.sn.code !== 'pending' ? card.raw.h.last.day : null;
    const recon = !lastH || a.sess(lastH, now).state !== 'closed' ? null : a.recons.get(lastH) || 'await';
    if (recon === 'await' || recon === 'partial') notes.push(`${+lastH.slice(5, 7)}/${+lastH.slice(8)} 的 60 分鐘還沒和官方日線對完帳。`);
    if (card.raw.h.sn.pending === 'noproof') card.more.m15 = null;
    // 畫面上的距離＝顯示的價位減顯示的最近收盤，兩個數字看得到就對得起來。「距離較遠」仍用原始門檻判斷
    [card.good, card.bad].forEach(l => { if (l && l.price != null && card.price) l.dist = Math.round(Math.abs(l.price - card.price.value) * 100) / 100; });
    const out = { ...card, notes, recon, seg: a.seg.seg, first, ...(synthetic ? { synthetic: true } : {}) }; made.set(freeze(out), synthetic ? 'synthetic' : 'official'); return { card: out, inp: a.inp };
  }
  return { assemble, diagnose, examine, reconcile };
  }
  /*
   * 正式入口：只認 Q.REGISTRY（目前是空的，所以沒有任何來源能產生終值）。
   * forTest：測試和示範頁專用，來源表由測試工具給，產生的卡片永遠帶 synthetic 標記，不能當成正式結果。
   */
  const api = { ...entry(Q.REGISTRY, false), forTest: reg => entry(Object.freeze(reg.map(c => Object.freeze({ ...c }))), true), issued: c => made.has(c), origin: c => made.get(c) || null, weekdays };
  if (node) module.exports = api; else root.S1A = api;
})(typeof window !== 'undefined' ? window : globalThis);
