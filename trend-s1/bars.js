/*
 * 多週期趨勢診斷：資料整理（收棒時間、缺棒、晚到、價格還原、顯示價位）
 * ------------------------------------------------------------
 * 純函式，不連網。輸入是「資料來源回傳的內容」，輸出是引擎可以吃的 K 棒順序。
 * 原則：不確定就標「待核」，不猜、不補假棒、不跳過缺口。
 */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.TREND;
  const MIN = 60000, TW = 8 * 3600000;
  const OPEN = 540, CLOSE = 810;                 // 09:00、13:30
  const FRAMES = { d1: { min: 0, label: '日線' }, h1: { min: 60, label: '60 分鐘' }, m15: { min: 15, label: '15 分鐘' } };
  // 收棒後多久應該拿得到資料（沿用正式版現有的等待時間）。超過還沒有就是缺資料
  const LAG = { yahoo: { d1: 30, h1: 25, m15: 25 }, fugle: { d1: 30, h1: 2, m15: 2 }, fake: { d1: 0, h1: 0, m15: 0 } };

  const dayMs = ymd => Date.parse(ymd + 'T00:00:00+08:00');
  const ymdOf = ms => new Date(ms + TW).toISOString().slice(0, 10);
  const hm = ms => new Date(ms + TW).toISOString().slice(11, 16);

  // 一天應該有哪些棒。60 分尾棒是 13:00–13:30，13:30 的收盤撮合算在這一根裡
  function slotsOf(ymd, tf) {
    const d0 = dayMs(ymd), m = FRAMES[tf].min;
    if (!m) return [{ day: ymd, start: d0 + OPEN * MIN, end: d0 + CLOSE * MIN }];
    const out = [];
    for (let a = OPEN; a < CLOSE; a += m) out.push({ day: ymd, start: d0 + a * MIN, end: d0 + Math.min(a + m, CLOSE) * MIN });
    return out;
  }

  const same = (a, b) => a.h === b.h && a.l === b.l && a.c === b.c;
  const list = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const num = Number.isFinite;

  /*
   * 一筆資料的時間可不可信。三種時間用途不同，不能互相代替：
   *   trade 最後成交時間（只供參考，不拿來判斷收棒）；src 來源證明資料已完整涵蓋到幾點；arr 我們幾點收到
   * final 終值：收棒時間 ≤ src ≤ arr。partial 只是盤中快照，時間過了也不會變終值。
   * stamp 同一批回傳裡有一筆的時間無法辨識，不知道少了哪一根，整批都不能證明完整。
   * slot  有一筆時間讀得懂、卻對不到棒的開始或收盤，可能就是這一根少掉的那筆，只隔離這一根。
   * part  來源說已經收完，這一根卻只有部分價格（例如有收盤撮合、沒有主筆），湊不出終值。
   * time 時間自相矛盾：沒有收到時間，或涵蓋時間比收到時間還晚。等時鐘走過去也不會變可信。
   */
  function grade(b, s) {
    if (b.odd) return b.odd === 'slot' || b.odd === 'part' ? b.odd : 'stamp';
    if (b.noproof) return 'noproof';                // S1：有收到資料，但來源沒有證明這一根已收完
    if (!num(b.arr) || (b.src != null && (!num(b.src) || b.src > b.arr))) return 'time';
    return b.src != null && b.src >= s.end ? 'final' : 'partial';
  }
  const isFinal = (b, s) => grade(b, s) === 'final';
  // 優先級分兩層，不能相加：先比官方核實過沒有，同一層裡才比正式更正序號（rev 1、2…）。
  // trusted 只認真正的 true／false；填成文字之類的，這一筆的可信標記和更正序號都不採用
  const tier = b => (b.trusted === true ? 1 : 0);
  const revNo = b => ((b.trusted == null || typeof b.trusted === 'boolean') && Number.isSafeInteger(b.rev) && b.rev > 0 ? b.rev : 0);
  // 撤回時間要是有限的數字，而且不早於到手時間；空白、文字、過早的都當成沒有撤回
  const goneBy = (b, t) => num(b.gone) && num(b.arr) && b.gone >= b.arr && b.gone <= t;

  // S1：無成交確認可以有結束時間（證明被撤回、契約停用、場次更正）。noTrade 的值是一個時間，或一串 [從幾點, 到幾點]
  const spans = v => (v == null ? [] : Array.isArray(v) ? v : [[v, null]]);
  const ntAt = (o, k, t, end) => spans(o.noTrade && o.noTrade[k]).some(([a, b]) => num(a) && a <= t && !(end != null && a < end) && !(num(b) && b <= t));
  const ntTimes = (o, k) => spans(o.noTrade && o.noTrade[k]).flat().filter(num);

  // 站在時間 t，這一根有沒有唯一可信的答案。結果只看內容，跟資料排列順序無關
  function resolve(o, s, t) {
    const got = list(o.bars.get(s.start)).filter(b => !(b.arr > t) && !goneBy(b, t));
    if (ntAt(o, s.start, t, s.end)) return got.some(b => !b.hole) ? { why: 'trade' } : { skip: true };   // 說沒成交，卻又有成交資料。佔位紀錄沒有價格，不算成交
    const fin = got.filter(b => isFinal(b, s));
    if (!fin.length) return { why: ['time', 'stamp', 'slot', 'part', 'noproof'].find(w => got.some(b => grade(b, s) === w)) || (got.length ? 'partial' : 'gap') };
    const top = Math.max(...fin.map(tier)), lv = fin.filter(b => tier(b) === top), best = Math.max(...lv.map(revNo)), g = lv.filter(b => revNo(b) === best);
    if (!g.every(E.validBar)) return { why: 'bad' };
    return g.every(b => same(b, g[0])) ? { bar: g[0], resent: Math.max(...g.map(b => b.arr)) } : { why: 'conflict' };
  }
  // 站在時間 t，這一根是不是已經收到「號稱收完、卻不能採用」的資料：高低收不合理、互相矛盾、時間有問題。
  // 完全沒有回覆、整筆空值、或只有還沒收完的片段，不算
  function troubled(o, s, t) {
    return ['bad', 'conflict', 'trade'].includes(resolve(o, s, t).why) || list(o.bars.get(s.start)).some(b => !(b.arr > t) && num(b.src) && b.src >= s.end && ['time', 'stamp', 'slot', 'part'].includes(grade(b, s))) || doubted(o, s, t);
  }
  // 整批回傳裡有時間無法辨識的資料，連哪一根都定不出來：只記得「這次請求的範圍、涵蓋到幾點」。
  // 範圍內、來源說已經收完的每一根都有疑問；沒寫範圍，就當成全部都可能
  const doubted = (o, s, t) => (o.doubts || []).some(d => num(d.arr) && d.arr <= t && num(d.src) && d.src >= s.end && !(num(d.from) && s.end <= d.from) && !(num(d.to) && s.start >= d.to));
  // 現在這個答案，在哪些時段就已經成立。重送相同內容不會改晚；中間曾經矛盾的時段會被扣掉
  function heldSince(o, s, now, r) {
    const at = [...new Set(list(o.bars.get(s.start)).flatMap(b => [b.arr, b.gone]).concat(ntTimes(o, s.start)).filter(t => num(t) && t <= now))].sort((x, y) => x - y), out = [];
    at.forEach((t, i) => {
      const q = resolve(o, s, t);
      if (r.skip ? q.skip : q.bar && same(q.bar, r.bar)) out.push([t, i + 1 < at.length ? at[i + 1] : Infinity]);
    });
    return out;
  }
  /*
   * 哪些時候，已經說過的話被後來的資料動到了。回傳 [{at 幾點, slot 哪一根, kind, why, skip}]，照時間排
   *   fill    這一根從來沒有過可信答案，而且後面的棒已經有結果、已確認補不到、或這一根自己先收過不能採用的終值，之後才確定
   *           （含晚到的無成交確認）。先壞後好的第一個可信答案，來歷已經有疑問，不能當成一般更新
   *   dispute 其他的改變：出現矛盾、被撤回、更正、矛盾排除
   *   event   那一天的棒已經有結果之後，才知道當天或更早有除權息：先前的價格尺度要重算
   * 後面的棒「有結果」包含收到終值，也包含當時有效的整根無成交確認。
   * 按順序準時到、或後面還沒有任何結果時只是晚一點到，都不算
   */
  function revisions(o, now, from) {
    const keys = [...new Set([...o.bars.keys(), ...Object.keys(o.noTrade || {}).map(Number)])].sort((a, b) => b - a), out = [], behind = [];
    let first = Infinity;                                 // 更後面的棒，最早幾點有任何消息
    const settled = t => first < t && behind.some(([s, all]) => all.some(b => b.arr < t && isFinal(b, s)) || !!resolve(o, s, t - 0.01).skip);
    for (const k of keys) {
      const s = slotsOf(ymdOf(k), o.tf).find(x => x.start === k);
      if (!s || (from && k <= from.after)) continue;
      const nt = ntTimes(o, k), all = list(o.bars.get(k)), lost = o.lost && o.lost[k];
      const at = [...new Set(all.flatMap(b => [b.arr, b.gone]).concat(nt, (o.doubts || []).map(d => d.arr)).filter(t => num(t) && t <= now))].sort((a, b) => a - b);
      let prev = null, had = false, hurt = false;     // hurt：還沒有可信答案以前，收過不能採用的終值
      for (const t of at) {
        const r = resolve(o, s, t), sure = !!(r.bar || r.skip);
        const moved = prev && (r.why !== prev.why || !!r.skip !== !!prev.skip || (r.bar && !same(r.bar, prev.bar)));
        if (!had && sure && (hurt || (num(lost) && lost <= t) || settled(t))) out.push({ at: t, slot: s, kind: 'fill', skip: r.skip, hurt });
        else if (moved && (had || hurt)) out.push({ at: t, slot: s, kind: 'dispute', why: r.why, skip: r.skip });
        had = had || sure; hurt = hurt || troubled(o, s, t); prev = r;
      }
      if (all.length || nt.length) { first = Math.min(first, at.length ? at[0] : Infinity); behind.push([s, all]); }
    }
    // S1：對帳不符、日曆改版、來源契約停用。開始和結束那一刻，都可能動到已經說過的話
    (o.blocks || []).forEach(k => {
      if (from && k.from <= from.after) return;
      const s = slotsOf(ymdOf(k.from), o.tf).find(x => x.start >= k.from) || slotsOf(ymdOf(k.from), o.tf)[0];
      [k.at, k.until].forEach(t => { if (num(t) && t <= now) out.push({ at: t, slot: s, kind: 'block', why: t === k.at ? k.why : undefined }); });
    });
    // 兩個週期的公告都算：任何一邊晚到，都會改變當天要不要停下來核對
    (o.turns || turnsOf([o])).forEach(({ day, at, fix }) => {
      if (at > now || (from && day <= ymdOf(from.after))) return;
      const d0 = dayMs(day);
      if ([...o.bars].some(([k, v]) => k >= d0 && (!from || k > from.after) && list(v).some(b => b.arr < at))) out.push({ at, slot: slotsOf(day, o.tf)[0], kind: 'event', day, ...(fix ? { fix } : {}) });
    });
    return (from ? out.filter(m => m.at > from.known) : out).sort((a, b) => a.at - b.at);
  }
  // 每一則公告是幾點知道的
  // S1：events 也可以是函式（給時間，回傳那一刻有效的版本），版本時間放在 events.turns
  const turnsOf = all => all.flatMap(o => typeof (o && o.events) === 'function' ? o.events.turns : Object.entries((o && o.events) || {}).filter(([, e]) => num(e.known)).map(([day, e]) => ({ day, at: e.known })));
  // 站在時間 t 還不知道的公告，一律當成不存在：畫面不能因為未來的紀錄而改變。
  // 「今天到底有沒有除權息」由 evCover（事件表核對到哪一天、幾點核對完）決定，沒核對完就待核。
  // 沒寫公告時間的，分不出當時知不知道，仍算內容不明
  const seenAt = (events, t) => typeof events === 'function' ? events(t) : Object.fromEntries(Object.entries(events || {}).filter(([, e]) => !(num(e.known) && e.known > t)));
  // 那一根在時間 t 有沒有唯一可信的答案
  const known = (o, s, t) => { const r = resolve(o, s, t); return !!(r.bar || r.skip); };
  // 假裝某幾根的補件還沒到：拿掉 at 以後才到的資料，其他不動
  function without(o, cuts) {
    const bars = new Map(o.bars), noTrade = { ...o.noTrade };
    cuts.forEach(({ k, at }) => {
      const v = list(bars.get(k)).filter(b => b.arr < at);
      if (v.length) bars.set(k, v); else bars.delete(k);
      const w = spans(noTrade[k]).filter(([a]) => a < at).map(([a, b]) => [a, b >= at ? null : b]); if (!w.length) delete noTrade[k]; else noTrade[k] = w;
    });
    return { ...o, bars, noTrade };
  }
  const overlap = (A, B) => A.flatMap(([a, b]) => B.map(([c, d]) => [Math.max(a, c), Math.min(b, d)])).filter(([a, b]) => a < b);

  // 核對範圍可以是一個日期，也可以是一串 {to 核對到哪天, at 幾點核對完}。回傳某一天是幾點核對好的，沒有就是 null
  function checkedAt(v, day, now) {
    if (!Array.isArray(v)) return day <= (v || '') ? -Infinity : null;
    const a = v.filter(x => num(x.at) && x.at <= now && x.to >= day).map(x => x.at);
    return a.length ? Math.min(...a) : null;
  }

  /*
   * 站在時間 now 往回看，排出引擎可用的順序。
   * days     交易日清單；closed 確認休市的平日；cover 日曆核對到哪一天
   * events   公司事件 {日期: {prev, ref, split?, known} 或 {unknown:true}}；evCover 事件核對到哪一天
   * bars     Map，鍵是棒的開始時間，值是一筆或多筆 {h,l,c, arr, src, trade?, trusted?, rev? 正式更正序號, gone? 來源撤回時間}。trusted 只認 true
   * noTrade  已確認整根沒有成交 {開始時間: 確認時間}，不造棒也不算缺口；確認時間要在收棒之後
   * checked  補件已人工核對 {開始時間: 核對時間，可以是一串}；只對當時的內容有效，之後改值要重新核對。只恢復方向判斷，不解除舊警戒
   * lost     已確認永久補不到 {開始時間: 確認時間}。原紀錄仍停在這裡待核，只允許另起獨立參考
   * doubts   整批時間異常的紀錄 [{from, to 請求範圍, src 涵蓋到幾點, arr 幾點收到}]，由 parseYahoo 的 doubt 提供
   * clash    不同週期說法不一致的事件日；可以是函式，傳入時間，回傳那一刻看得到的不一致
   * turns    所有相關週期的公告時間 [{day, at}]，沒給就只看自己的
   * lag      收棒後幾分鐘內還沒到算正常
   * 以下是 S1 新增，都沒給時跟凍結版完全相同：
   * cal      有版本的日曆，函式(時間) → {days, closed}
   * sess     場次紀錄，函式(日, 時間) → {state:'closed'|'delayed', close 實際收盤, known}
   * blocks   [{from 從哪一根起, at 幾點開始, until? 幾點結束, why}] 對帳不符、日曆矛盾、契約停用
   * start    固定的起算日；那天起每一天都要說得出是開市還是休市
   * strict   true 時事件前收盤要完全相同
   * from     只給獨立參考用：{after 從這根之後開始, known 永久缺棒的確認時間}
   * 回傳 seq 可用的棒、pend 停在哪裡和原因、tail 已生效但還沒有完成棒可套用的換算、stale 上次價位還沒換算
   */
  function asOf(o, now, from) {
    // S1：cal 是有版本的日曆，給時間回傳那一刻知道的開休市
    const cal = o.cal ? o.cal(now) : o, blocks = (o.blocks || []).filter(k => k.at <= now && !(num(k.until) && k.until <= now));
    const today = ymdOf(now), closed = new Set(cal.closed || []), inDays = new Set(cal.days), clash = (typeof o.clash === 'function' ? o.clash(now) : o.clash) || new Set(), events = seenAt(o.events, now);
    const seq = [], evDays = Object.keys(events).concat([...clash]), done = new Set();
    let pend = null, adj = null, price = null, prevDay = '', win = [[from ? from.known : -Infinity, Infinity]];
    // 從第一個交易日到今天，每一天都要說得出是開市還是休市；超過日曆核對範圍的一律不算知道
    const all = [];
    for (let t = from ? dayMs(ymdOf(from.after)) : o.start ? dayMs(o.start) : cal.days.length ? dayMs(cal.days[0]) : now; t <= now; t += 86400000) {
      const y = ymdOf(t), w = new Date(t + TW).getUTCDay(), known = checkedAt(o.cover, y, now);
      if (known != null && inDays.has(y)) all.push([y, known]);
      else if (known == null || (w && w < 6 && !closed.has(y))) all.push([y, null]);
    }
    for (const [day, calKnown] of all) {
      const first = slotsOf(day, o.tf)[0], evKnown = checkedAt(o.evCover, day, now);
      if (calKnown == null) { pend = { why: 'calendar', slot: first }; break; }
      if (evKnown == null) { pend = { why: 'events', slot: first }; break; }
      win = overlap(win, [[Math.max(calKnown, evKnown), Infinity]]);
      const e = events[day];
      if (price != null && clash.has(day)) { pend = { why: 'mismatch', slot: first }; break; }
      // 事件寫在沒開市的日子，不知道該算哪一天生效
      if (price != null && evDays.some(x => x > prevDay && x < day)) adj = { unknown: true };
      prevDay = day;
      if (e && (price != null || (e.unknown && !from))) {
        // 用手上序列的前收盤去核對官方公告，對不上、沒寫公告時間都待核
        const f = e.unknown || !num(e.known) ? { unknown: true } : factorOf(price, { prev: e.prev, ref: e.ref }, e.split, o.strict);
        const next = f.unknown ? 0 : price * Number(f.num) / Number(f.den);
        if (f.unknown || !E.validPrice(Math.round(next * 1e6) / 1e6)) adj = { unknown: true };
        else if (!(adj && adj.unknown)) {
          price = next; done.add(day);
          win = overlap(win, [[e.known, Infinity]]);
          adj = { day, ...(adj ? ratio(BigInt(adj.num) * BigInt(f.num), BigInt(adj.den) * BigInt(f.den)) : f), known: Math.max(e.known, adj ? adj.known : 0) };
        }
      } else if (e && !e.unknown && num(e.known)) done.add(day);
      for (const s0 of slotsOf(day, o.tf)) {
        let s = s0;
        if (from && s.start <= from.after) continue;
        if (s.end > now) break;                       // 還沒收完，不用
        // S1：尾棒要有這檔股票「真的收盤了」的場次紀錄，才知道實際幾點收。延後收盤是 13:33，不改寫成 13:30
        if (o.sess && s0.end === dayMs(day) + CLOSE * MIN) {
          const q = o.sess(day, now), late = (o.lag || 0) * MIN;
          if (!q || q.state !== 'closed') { pend = { why: now < s0.end + (q && q.state === 'delayed' ? Math.max(late, 30 * MIN) : late) ? 'wait' : 'session', slot: s0, ...(q && q.state === 'delayed' ? { delay: true } : {}) }; break; }
          s = { ...s0, end: q.close, plan: s0.end };
          if (s.end > now) break;
          win = overlap(win, [[q.known, Infinity]]);
        }
        const blk = blocks.find(k => s.start >= k.from);
        if (blk) { pend = { why: blk.why, slot: s }; break; }
        const r = resolve(o, s, now);
        if (r.why) {
          // S1：連第一根可用的都沒有，而手上的都是「沒有收完證明」：真正的原因是沒有證明
          if (o.strict && r.why === 'gap' && !seq.length && !laterFinal(o, s, now) && [...o.bars.values()].some(v => list(v).some(b => b.noproof && b.arr <= now))) r.why = 'noproof';
          // 只有佔位紀錄（異常留痕、沒有可用的價格）的那一根，跟缺棒一樣可以另外確認永久補不到
          const got = list(o.bars.get(s.start)).filter(b => !(b.arr > now)), due = s.end + (o.lag || 0) * MIN, bare = r.why === 'gap' || r.why === 'partial', none = bare || r.why === 'noproof', miss = bare || (got.length > 0 && got.every(b => b.hole)), lost = o.lost && o.lost[s.start];
          pend = none && doubted(o, s, now) ? { why: 'stamp', slot: s } : none && due > now && !laterFinal(o, s, now) && !list(o.bars.get(s.start)).some(b => goneBy(b, now)) ? { why: 'wait', slot: s } : { why: r.why, slot: s };
          if (miss && pend.why !== 'wait' && num(lost) && lost >= s.end && lost <= now) Object.assign(pend, { lost: Math.max(lost, win[0][0]), lostAt: lost });
          break;
        }
        win = overlap(win, heldSince(o, s, now, r));
        if (r.skip) continue;
        // 首次可知時間：這一根和前面每一根、日曆、事件、無成交確認「同時」都齊全的最早時刻
        const known = win[0][0];
        seq.push({ ...s, h: r.bar.h, l: r.bar.l, c: r.bar.c, ...(r.bar.ev ? { ev: r.bar.ev } : {}), known, resent: r.resent > known ? r.resent : null, late: known > s.end + (o.lag || 0) * MIN, adj: adj || undefined });
        price = r.bar.c; adj = null;
      }
      if (pend) break;
    }
    const lastDay = seq.length ? seq[seq.length - 1].day : '';
    const stale = evDays.some(d => d > lastDay && d <= today && !done.has(d));   // 上次的棒之後有過事件、又還沒換算，舊價格不能直接比
    return { seq, pend, tail: adj, stale };
  }
  function laterFinal(o, s, now) {
    if (Object.keys(o.noTrade || {}).some(k => +k > s.start && ntAt(o, k, now))) return true;
    for (const [k, v] of o.bars) {
      if (+k <= s.start || +k >= now) continue;
      const x = slotsOf(ymdOf(+k), o.tf).find(q => q.start === +k);
      if (x && x.end <= now && list(v).some(b => b.arr <= now && isFinal(b, x))) return true;
    }
    return false;
  }

  // 同一檔股票，兩個週期對公司事件的說法要一致。只要有一邊在那天以前有舊價格就要比，包含較短週期的第一天。
  // 較短週期開始以前的事件，它沒有記是正常的；有記卻跟另一邊不同，仍算不一致
  // 查詢當下還不知道的，當成沒有這一筆；沒寫公告時間的，當成內容不明，不能因為數字相同就算一致
  function eventClash(a, b, now) {
    const key = e => (!e ? 'none' : e.unknown || !num(e.known) ? 'unknown' : [e.prev, e.ref, e.split ? e.split.num : 1, e.split ? e.split.den : 1].map(Number).join('/'));
    const A = seenAt(a.events, now), B = seenAt(b.events, now), sa = a.days[0] || '', sb = b.days[0] || '', first = sa < sb ? sa : sb;
    const absent = (e, start, d) => !e && d < start;
    return new Set(Object.keys({ ...A, ...B }).filter(d => d > first && key(A[d]) !== key(B[d]) && !absent(A[d], sa, d) && !absent(B[d], sb, d)));
  }

  /*
   * Yahoo 回傳 → 棒。
   * 只收「剛好在棒的開始時間」的那筆，和 13:30 的收盤撮合（併進尾棒，只算一次）。
   * 其他時間的（例如 13:29:59、13:30:01）一律不併，也不猜它是哪一筆：沒有來源文件能證明它無關，所以它可能屬於的那一根（時間落在裡面的、
   * 開始或收盤離它最近的）標成 odd:'slot'，不能當終值。只影響來源說已經涵蓋到收棒的棒；盤中還沒收完的棒本來就不是終值。
   * 同一時間重複且內容相同只算一次，內容不同就是衝突，兩筆都留給 asOf 判成待核。
   * 高低收先驗原始型別、範圍和大小關係，才取小數、併尾棒；不合格的留一筆無效紀錄，asOf 會判成高低收不合理，不會被換算成合法數字。
   * 空值不略過：那根沒有可信值，asOf 會看成缺口。
   * 「沒有可用的終值」和「收到有疑問的資料」是兩件事，可以同時成立：nulls 記前者，後者另外在 bars 留一筆不能採用的佔位紀錄（hole），
   * 之後的第一個可信答案才知道要核對。整筆空值、又沒有任何異常，是正常的空回，不留。
   * range 是這次請求的範圍 {from, to}。整批有異常、又定不出是哪一根時，跟 doubt 一起回傳，不猜。
   * Yahoo 只給最後成交時間（trade），不能證明資料已完整涵蓋到收棒，所以 src 要由呼叫的人另外提出證明；沒有就留空，一律不當終值。
   */
  function parseYahoo(json, tf, fetchedAt, coveredTo, range) {
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
    const q = r.indicators.quote[0], meta = r.meta || {}, trade = num(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : null, src = coveredTo == null ? null : coveredTo;
    const px = v => Math.round(v * 1e4) / 1e4;            // Yahoo 的小數帶有尾差，取到小數四位
    const raw = (h, l, c) => [h, l, c].every(v => num(v) && v > 0) && h >= l && c <= h && c >= l;
    const read = (h, l, c) => ([h, l, c].some(v => v == null) ? { none: true, some: [h, l, c].some(v => v != null) } : raw(h, l, c) ? { h: px(h), l: px(l), c: px(c) } : { h: NaN, l: NaN, c: NaN });   // 併尾棒後仍是 NaN，不會變合法
    // 時間要是合理範圍內的整數秒（1970–2100）。有一筆無法辨識，就不知道它屬於哪一根，整批都標記 odd，不能當終值
    const okTs = ts => Number.isSafeInteger(ts) && ts > 0 && ts < 4102444800, odd = r.timestamp.filter(ts => !okTs(ts)).length;
    const parts = new Map(), stray = new Set(); let off = 0;
    r.timestamp.forEach((ts, i) => {
      if (!okTs(ts)) return;
      const t = ts * 1000, slots = slotsOf(ymdOf(t), tf), tail = slots[slots.length - 1];
      const s = slots.find(x => x.start === t) || (t === tail.end ? tail : null);
      if (!s) {
        const near = slots.map(x => [Math.abs(x.start - t), x]).concat([[Math.abs(tail.end - t), tail]]).sort((a, b) => a[0] - b[0])[0][1], hit = slots.filter(x => x === near || (x.start < t && t < x.end)).filter(x => num(src) && src >= x.end);
        off++; hit.forEach(x => stray.add(x.start)); return;
      }
      const v = read(q.high[i], q.low[i], q.close[i]), p = parts.get(s.start) || { main: [], close: [] }, to = t === s.start ? p.main : p.close;
      if (!to.some(x => same(x, v))) to.push(v);
      parts.set(s.start, p);
    });
    const out = new Map(), nulls = [], covers = k => { const s = slotsOf(ymdOf(k), tf).find(x => x.start === k); return num(src) && src >= s.end; };
    const hole = (k, why) => out.set(k, { h: NaN, l: NaN, c: NaN, arr: fetchedAt, src, trade, odd: why, hole: true });
    [...parts.keys()].sort((a, b) => a - b).forEach(k => {
      const { main, close } = parts.get(k);
      if (!main.length || main.concat(close).some(v => v.none)) {
        nulls.push(k);
        const some = main.concat(close).some(v => !v.none || v.some);       // 有收到價格，只是湊不齊
        if (covers(k) && (odd || some)) hole(k, odd ? true : stray.has(k) ? 'slot' : 'part');
        return;
      }
      const got = [];
      main.forEach(m => (close.length ? close : [m]).forEach(z => got.push({ h: Math.max(m.h, z.h), l: Math.min(m.l, z.l), c: z.c, arr: fetchedAt, src, trade, ...(odd ? { odd: true } : stray.has(k) ? { odd: 'slot' } : {}) })));
      out.set(k, got.length > 1 ? got : got[0]);
    });
    // 對不到時槽的那筆，不論主筆是沒有還是空值，都要留下紀錄，不能看成完全沒回覆
    stray.forEach(k => { if (!out.has(k)) hole(k, odd ? true : 'slot'); });
    const doubt = odd ? { from: range && num(range.from) ? range.from : null, to: range && num(range.to) ? range.to : null, src, arr: fetchedAt } : null;
    const splits = {};
    Object.values((r.events && r.events.splits) || {}).forEach(e => { splits[ymdOf(e.date * 1000)] = { num: e.numerator, den: e.denominator }; });
    const divs = Object.values((r.events && r.events.dividends) || {}).map(e => ymdOf(e.date * 1000));
    return { bars: out, nulls, splits, divs, odd, off, doubt };
  }

  // 十進位數字 → 整數比，約分。不是有限的正數就回傳 null
  function dec(x) {
    const m = typeof x === 'number' || typeof x === 'string' ? /^(\d+)(?:\.(\d+))?$/.exec(String(x)) : null;
    if (!m) return null;
    const f = m[2] || '', n = BigInt(m[1] + f);
    return n > 0n ? [n, 10n ** BigInt(f.length)] : null;
  }
  function ratio(n, d) { let a = n, b = d; while (b) [a, b] = [b, a % b]; return { num: String(n / a), den: String(d / a) }; }

  /*
   * 價格換算因子：只接受交易所公布的「前收盤價」和「參考價」。
   * seriesPrev = 我們手上序列在事件前的收盤。先核對它是哪一種尺度，對不上就待核。
   */
  function factorOf(seriesPrev, off, split, strict) {
    const no = { unknown: true }, P = off && dec(off.prev), R = off && dec(off.ref);
    if (!P || !R || !(seriesPrev > 0) || !isFinite(seriesPrev)) return no;
    const near = (a, b) => Math.abs(a - b) <= Math.max(0.006, b * 1e-5);
    const prev = Number(off.prev), ref = Number(off.ref), base = [R[0] * P[1], R[1] * P[0]];
    // S1：只收未還原的原始價，前收盤要跟官方完全相同；不接受「差一點點」，也不猜來源是不是已經調整過
    if (strict) return Math.abs(seriesPrev - prev) < 1e-6 ? ratio(...base) : no;
    if (near(seriesPrev, prev)) return ratio(...base);                               // 還沒調整過
    if (split) {                                                                      // 來源已經先除過股數
      const n = dec(split.num), d = dec(split.den);
      if (!n || !d) return no;
      if (near(seriesPrev, prev * Number(split.den) / Number(split.num))) return ratio(base[0] * n[0] * d[1], base[1] * n[1] * d[0]);
    }
    if (near(seriesPrev, ref)) return { num: '1', den: '1' };                        // 來源已經完全調整
    return no;
  }

  // 台灣的升降單位。每一段給「上限」和「單位」（單位：分）
  const BANDS = {
    stock: [[1000, 1], [5000, 5], [10000, 10], [50000, 50], [100000, 100], [Infinity, 500]],
    etf: [[5000, 1], [Infinity, 5]],
    index: [[Infinity, 1]],
  };
  /*
   * 符合條件的第一個合法收盤價（回傳元）。thr 是引擎的整數單位（1 元 = 1e8）。
   * want 1：嚴格高於；want -1：嚴格低於；incl 為 true 時剛好等於也算
   */
  // rule 是 S1 依適用日查到的級距；沒給就用原本的表
  function legalPrice(thr, want, incl, kind, rule) {
    const C = 1e6;                                      // 一分錢 = 1e6 單位
    const bands = rule || BANDS[kind || 'stock'];
    let floor = 0;
    for (const [cap, tick] of bands) {
      const inBand = want > 0 ? thr < cap * C : thr <= cap * C;
      if (inBand) {
        const t = tick * C, k = thr / t;
        let n = want > 0 ? Math.ceil(k) : Math.floor(k);
        if (!incl && n * t === thr) n += want;
        const v = Math.max(n * tick, 0);
        return Math.min(Math.max(v, floor), cap) / 100;
      }
      floor = cap;
    }
    return null;
  }

  const api = { FRAMES, LAG, MIN, dayMs, ymdOf, hm, slotsOf, asOf, parseYahoo, factorOf, legalPrice, isFinal, eventClash, turnsOf, revisions, without, known, resolve, spans };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TBARS = api;
})(typeof window !== 'undefined' ? window : this);
