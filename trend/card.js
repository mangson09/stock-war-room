/*
 * 多週期趨勢診斷：把引擎的狀態翻成白話診斷卡
 * ------------------------------------------------------------
 * 日線決定主方向，60 分鐘只說明波段變化，15 分鐘只在展開層。三個週期不投票。
 * 這裡只產生文字和數字，不改判斷，也不給買賣指示。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('./engine.js') : root.TREND;
  const K = node ? require('./bars.js') : root.TBARS;
  const TT = node ? require('../tt.js') : root.TT;

  const LABEL = { d1: '日線', h1: '60 分鐘', m15: '15 分鐘' };
  const PEND = { gap: '中間有缺少的 K 棒', partial: '只收到還沒收完的版本，沒有收棒後的確認', conflict: '同一根收到兩個不同的版本', bad: '有一根 K 棒的高低收不合理', time: '資料的時間互相矛盾', trade: '一份資料說有成交，另一份說沒有成交', mismatch: '日線和 60 分鐘的除權息資料不一致', factor: '除權息或減資的換算比例還沒核實', calendar: '交易日曆還沒核對到這一天', events: '除權息資料還沒核對到這一天', warmup: '歷史資料還不夠長', none: '沒有資料', backfill: '補件已到，還沒有核對' };

  // 站在時間 now、只看當時已到手的資料，算出那一刻的狀態。不管更早說過什麼
  function view(o, now, from) {
    const { seq, pend, tail, stale } = K.asOf(o, now, from);
    const en = E.create(from ? { ...o.opt, warm: 20 } : o.opt), snaps = seq.map(b => en.step(b));
    let sn = snaps[snaps.length - 1] || { code: 'pending', pending: 'none' };
    // 今天的除權息已生效、但還沒有收完的棒：先把舊關卡換到今天的尺度，狀態和資料時間不變
    if (tail) sn = en.rebase(tail);
    if (pend && pend.why !== 'wait' && sn.pending === 'none') sn = { ...sn, pending: pend.why };
    if (pend && pend.why !== 'wait' && sn.code !== 'pending') sn = { ...sn, code: 'pending', pending: pend.why, lastGood: sn };
    const good = sn.code === 'pending' ? sn.lastGood : sn;
    return { tf: o.tf, now, sn, snaps, seq, pend, tail, stale: sn.code === 'pending' && (stale || sn.pending === 'factor'), last: good ? seq[good.t] : null, bars: en.bars, ref: null };
  }

  // 那一刻亮著的下跌警戒，一輪一筆，用首次跌破的那一根來認
  function alerts(x) {
    const sn = x.sn.code === 'pending' ? x.sn.lastGood : x.sn, out = new Map();
    if (sn) [...(DAMAGED.includes(sn.code) && sn.s > 0 ? [sn.t0] : []), ...oldRisk(sn).map(r => r.t0)].forEach(t => out.set(x.seq[t].start, { bar: x.seq[t], until: x.last }));
    return out;
  }
  // 重算之後，那一輪警戒是哪一根、依哪條規則結束的。根本沒有那一輪就是 void
  function fate(x, k) {
    const t0 = x.seq.findIndex(b => b.start === k), ev = i => x.snaps[i].events || [];
    if (t0 < 0 || !ev(t0).some(e => e.type === 'lost' && e.s > 0)) return { rule: 'void' };
    let open = true;                                      // 還在這一輪裡；逾時後改由 riskCleared 認
    for (let i = t0 + 1; i < x.seq.length; i++) for (const e of ev(i)) {
      if (open && e.type === 'repair') return { rule: 'repair', bar: x.seq[i] };
      if (open && e.type === 'reversal') {                // 變成確認下降，不是修復；之後有沒有再轉為上升要一起講
        const up = x.snaps.findIndex((s, j) => j > i && s.code === 'est' && s.s > 0);
        return { rule: 'reversal', bar: x.seq[i], up: up < 0 ? null : x.seq[up] };
      }
      if (e.type === 'timeout') open = false;
      if (e.type === 'riskCleared' && e.t0 === t0) return { rule: e.why, bar: x.seq[i] };
    }
    return { rule: 'void' };
  }
  /*
   * 警戒的記憶：回到每一次「說過的話被後來的資料動到」的時刻，比較前一刻和那一刻。
   * 警戒如果是因為資料改變才不見，不是新的收盤把它解除，就留在 held。
   *   dispute 等資料確定、能重算到那一輪，才結案放進 done（更正，或依規則解除），保留原因和時間
   *   fill    補件本身不能解除警戒，一直留著
   * 每一刻都只用當時已到手的資料，所以回看更早的時間，結果不會被改寫
   */
  function recall(o, now, from) {
    const marks = K.revisions(o, now, from), held = new Map();
    let done = [];
    if (!marks.length) return { held: [], done };
    const more = [].concat(Array.isArray(o.cover) ? o.cover.map(v => v.at) : [], Array.isArray(o.evCover) ? o.evCover.map(v => v.at) : [], Object.values(o.events || {}).map(e => e.known)).filter(t => t > marks[0].at && t <= now);
    [...new Set(marks.map(m => m.at).concat(more))].sort((a, b) => a - b).forEach(at => {
      const here = marks.filter(m => m.at === at), after = view(o, at, from), is = alerts(after), end = after.seq.length ? after.seq[after.seq.length - 1].start : -1;
      if (here.length) alerts(view(o, at - 0.01, from)).forEach((a, k) => {
        const fill = here.filter(m => m.kind === 'fill');
        if (!is.has(k) && !held.has(k)) held.set(k, { ...a, k, at, kind: fill.length ? 'fill' : 'dispute', marks: fill.length ? fill : here });
      });
      done = done.filter(h => !is.has(h.k));
      held.forEach((h, k) => {
        if (is.has(k)) held.delete(k);
        else if (h.kind === 'dispute' && end >= k) { held.delete(k); done.push({ ...h, doneAt: at, fate: fate(after, k) }); }
      });
    });
    return { held: [...held.values()], done };
  }

  // 一個週期：排好的棒 → 引擎 → 目前狀態，再加上不該消失的舊警戒。from 有值時，是缺口後的獨立參考段
  function diagnose(o, now, from) {
    const { held, done } = recall(o, now, from), okAt = m => { const t = o.checked && o.checked[m.slot.start]; return Number.isFinite(t) && t >= m.at && t <= now ? t : null; };
    held.forEach(h => { if (h.kind === 'fill') h.checked = h.marks.every(m => okAt(m) != null) ? Math.max(...h.marks.map(okAt)) : null; });
    let x = view(o, now, from);
    const wait = held.filter(h => h.kind === 'fill' && !h.checked);
    if (wait.length) {
      // 補件還沒核對：維持補件以前的紀錄，重算結果只拿來說明
      const redo = x;
      wait.forEach(h => { h.fate = fate(redo, h.k); });
      x = view(K.without(o, wait.flatMap(h => h.marks.map(m => ({ k: m.slot.start, at: m.at })))), now, from);
      const good = x.sn.code === 'pending' ? x.sn.lastGood : x.sn;
      x = { ...x, sn: { ...x.sn, code: 'pending', pending: 'backfill', lastGood: good }, pend: null, redo };
    }
    held.forEach(h => { if (h.checked) h.fate = fate(x, h.k); });
    if (held.length) x.sn = { ...x.sn, held };
    return { ...x, held, done, ref: from ? null : reference(o, now, x.pend) };
  }
  // 已確認永久補不到的缺棒：從缺口後面另起一段，只供參考。原紀錄照樣待核，兩段的狀態、時計、警戒完全不相通。
  // 參考段自己又遇到永久缺棒，就再從那之後重新累積；前一段參考裡沒解除的警戒也留著說明
  function reference(o, now, pend) {
    let ref = null; const prior = [];
    while (pend && pend.lost != null) {
      if (ref && isRisk(ref.sn)) prior.push(ref);
      const slot = pend.slot;
      ref = diagnose(o, now, { after: slot.start, known: pend.lost });
      Object.assign(ref, { slot, lostAt: pend.lostAt, prior });
      pend = ref.pend;
    }
    return ref;
  }

  const md = ms => { const [, m, d] = K.ymdOf(ms).split('-'); return `${+m}/${+d}`; };
  // 跟目前不同年的日期要寫出年份，免得去年的紀錄看起來像今年的
  const when = (x, tf, now) => { const y = K.ymdOf(x.end).slice(0, 4), d = (now && y !== K.ymdOf(now).slice(0, 4) ? y + '/' : '') + md(x.end); return tf === 'd1' ? d : `${d} ${K.hm(x.end)}`; };
  const num = (u, kind) => { const v = Math.round(E.fromU(u) * 100) / 100; return kind === 'index' ? v.toLocaleString('en-US') : String(v); };
  const unitOf = kind => (kind === 'index' ? '點' : '元');
  // 所有「收盤達／在多少」都由這裡產生，跟引擎的嚴格大於、小於一致
  function reach(thr, want, incl, kind) {
    const price = K.legalPrice(thr, want, incl, kind), p = kind === 'index' ? price.toLocaleString('en-US') : String(price);
    return { price, text: `${want > 0 ? '達' : '在'} ${p} ${unitOf(kind)}${want > 0 ? '或以上' : '或以下'}` };
  }
  const met = (l, c) => (l.want > 0 ? (l.incl ? c >= l.thr : c > l.thr) : (l.incl ? c <= l.thr : c < l.thr));

  // ── 狀態的短標 ──
  const DAMAGED = ['lost', 'crash', 'reclaimed'];
  const oldRisk = sn => (sn.risks || []).filter(r => r.s > 0);
  function chip(sn) {
    const up = sn.s > 0;
    switch (sn.code) {
      case 'pending': return ['待核', 'wait'];
      case 'est': return sn.pullback ? [up ? '上升中的回檔' : '下降中的反彈', up ? 'up' : 'down'] : [up ? '上升確立' : '下降確立', up ? 'up' : 'down'];
      case 'prelim': return [up ? '初步上升' : '初步下降', up ? 'up' : 'down'];
      case 'unheld': return [up ? '未明，突破未維持' : '未明，跌破未維持', 'flat'];
      case 'lost': return [(up ? '重要低點失守' : '站上重要高點，待確認') + (sn.crashed ? (up ? '（曾急跌）' : '（曾急漲）') : ''), up ? 'risk' : 'watch'];
      case 'crash': return [up ? '急跌，方向待確認' : '急漲，方向待確認', up ? 'risk' : 'watch'];
      case 'reclaimed': return [up ? '已收回，待修復' : '跌回高點之下，待確認', up ? 'risk' : 'watch'];
      default: return oldRisk(sn).length ? ['未明，原失守尚未修復', 'risk'] : [sn.box ? '未明，區間整理' : '未明', 'flat'];
    }
  }

  // ── 日線主句 ──
  function dailyText(sn, last, today) {
    const up = sn.s > 0;
    switch (sn.code) {
      case 'pending':
        if (sn.pending === 'factor') return '除權息或減資的換算比例還沒核實，日線主方向待核';
        if (sn.pending === 'calendar') return '交易日曆還沒核對到今天，日線主方向待核';
        if (sn.pending === 'events') return '除權息資料還沒核對到今天，日線主方向待核';
        if (sn.pending === 'warmup') return '日線資料還不夠長，主方向待核';
        if (sn.pending === 'backfill') return '日線補件已到，待核對，主方向待核';
        if (sn.pending === 'mismatch') return '日線和 60 分鐘的除權息資料不一致，日線主方向待核';
        if (sn.lastGood && sn.lastGood.rebased && today) return '日線缺收盤，主方向待核';
        return last ? `日線只到 ${md(last.end)}，今天主方向待核` : '沒有可信的日線資料，主方向待核';
      case 'est':
        if (sn.just === 'reversal') return sn.origin === 'reversal' ? (up ? '日線已由下降反轉為上升' : '日線已由上升反轉為下降') : (up ? '日線上升條件成立' : '日線下降條件成立');
        return sn.pullback ? (up ? '日線上升中有回檔' : '日線下降中有反彈') : (up ? '日線上升趨勢仍在' : '日線下降趨勢仍在');
      case 'prelim': return up ? '日線剛突破，高點尚待確認' : '日線剛跌破，低點尚待確認';
      case 'unheld': return up ? '日線突破沒有守住，方向未明' : '日線跌破沒有延續，方向未明';
      case 'lost':
        if (!sn.est) return up ? '日線突破失敗，重要低點已失守' : '日線跌破失敗，已站回重要高點';
        if (sn.crashed) return up ? '日線曾急跌，重要低點還沒收回' : '日線曾急漲，還站在重要高點之上，待確認';
        return up ? '日線已跌破重要低點，反彈能否站穩還不確定' : '日線已站上重要高點，下降是否結束還不確定';
      case 'crash': return up ? (sn.est ? (sn.n > 0 ? '日線急跌後還沒收回，' : '日線急跌，') + '原上升已失效，新方向待確認' : '日線突破失敗後急跌，新方向待確認') : (sn.est ? '日線急漲，原下降已失效，新方向待確認' : '日線跌破失敗後急漲，新方向待確認');
      case 'reclaimed': return up ? '日線已收回重要低點，但還沒有完全修復' : '日線又跌回重要高點之下，新方向待確認';
      default: return oldRisk(sn).length ? '日線方向未明，先前跌破的警戒還沒解除' : sn.box ? '日線方向未明，在區間內整理' : '日線方向未明';
    }
  }
  // 有沒有還沒解除的下跌警戒。跟方向分開看：初步下降、初步上升也可能還背著舊警戒；待核時看最後可信紀錄
  function isRisk(sn) {
    const x = sn.code === 'pending' ? sn.lastGood : sn;
    if (sn.held && sn.held.length) return true;             // 因資料爭議或補件才不見的舊警戒，仍算亮著
    return !!x && ((DAMAGED.includes(x.code) && x.s > 0) || oldRisk(x).length > 0);
  }

  // ── 60 分鐘的說法：只照它自己的狀態講，初步、失守、急跌都不能說成確立 ──
  function h1Text(d, h) {
    if (['pending', 'none', 'unheld'].includes(d.code)) return '';     // 日線待核或未明，不用短週期補投票
    const up = h.s > 0, sameWay = h.s === d.s, broken = DAMAGED.includes(d.code);
    let t = '';
    switch (h.code) {
      case 'pending': return `60 分鐘資料待核${isRisk(h) ? '，先前失守未解' : ''}`;
      case 'est':
        if (d.code === 'est' && sameWay) return d.pullback ? (up ? '60 分鐘上升，波段改善' : '60 分鐘下降，波段轉弱') : (up ? '60 分鐘同步上升' : '60 分鐘同步下降');
        t = up ? '60 分鐘上升' : '60 分鐘下降'; break;
      case 'prelim': t = up ? '60 分鐘初步轉強，仍待確認' : '60 分鐘初步轉弱，仍待確認'; break;
      case 'unheld': t = up ? '60 分鐘突破沒有守住' : '60 分鐘跌破沒有延續'; break;
      case 'lost': t = up ? '60 分鐘跌破重要低點，尚未確認轉向' : '60 分鐘站上重要高點，尚未確認轉向'; break;
      case 'crash': t = up ? '60 分鐘急跌，尚未確認轉向' : '60 分鐘急漲，尚未確認轉向'; break;
      case 'reclaimed': t = up ? '60 分鐘已收回重要低點，仍待修復' : '60 分鐘跌回重要高點之下，仍待確認'; break;
      default: t = d.code === 'est' && d.s > 0 ? '60 分鐘波段還沒轉強' : '60 分鐘方向未明';
    }
    // 兩個週期往同一邊受損：日線那句已經寫了待確認，這裡不重複
    if (broken && sameWay && h.code === 'crash') t = up ? '60 分鐘也急跌' : '60 分鐘也急漲';
    if (broken && sameWay && h.code === 'lost') t = up ? '60 分鐘也跌破重要低點' : '60 分鐘也站上重要高點';
    const strong = (h.code === 'est' || h.code === 'prelim') && up;
    if (strong && broken && d.s > 0) t += '，但不能解除日線的風險';
    else if (strong && !broken && d.s < 0) t += '，還不能說日線轉好';
    else if (strong && broken && d.s < 0) t += '，仍要等日線確認';
    return t;
  }

  // ── 關卡代表什麼 ──
  function meaning(l, sn) {
    const up = l.want > 0;
    switch (l.kind) {
      case 'reclaim': return up ? '只算收回重要低點，還不算完全修復' : '跌回重要高點之下，仍待確認';
      case 'repair': return up ? '越過這輪跌破前的高點，才算完全修復' : '跌破這輪上攻前的低點，原下降恢復';
      case 'relost': return up ? '再次站上重要高點' : '再次跌破重要低點';
      case 'reversal': return up ? '確認轉為上升' : sn.est ? '確認由上升反轉為下降' : '下降條件成立';
      case 'extend': return up ? '越過最近高點，上升延續' : '跌破最近低點，下降延續';
      case 'lost': return up ? '站上重要高點，下降可能結束' : '跌破重要低點';
      case 'unheld': return up ? '跌破沒有延續，回到未明' : '突破沒有守住，回到未明';
      case 'prelim': return up ? `${sn.tfLabel || ''}初步轉強，仍要等高點確認` : `${sn.tfLabel || ''}初步轉弱，仍要等低點確認`;
    }
    return '';
  }
  function missText(l) {
    const dn = l.want < 0, pt = dn ? '反彈高點' : '回落低點';
    switch (l.miss) {
      case 'needRebound': return dn ? '低點已出現，還缺反彈高點，才能算出再跌破多少會確認轉弱。' : '高點已出現，還缺回落低點，才能算出再站上多少會確認轉強。';
      case 'needLow': return dn ? '還要看跌到哪裡、反彈到哪裡，才能算出再跌破多少會確認轉弱。' : '還要看漲到哪裡、回落到哪裡，才能算出再站上多少會確認轉強。';
      case 'voided': return `前一個${pt}已被越過，不再採用。要等下一個${pt}形成。`;
      case 'tooHigh': return dn ? '這次反彈已接近跌破前的高點，不能當確認依據。要等下一個反彈高點。' : '這次回落已接近上攻前的低點，不能當確認依據。要等下一個回落低點。';
      case 'tooSmall': return `這次${dn ? '反彈' : '回落'}太小，不能當確認依據。要等下一個${pt}。`;
      case 'needHigh': return dn ? '已在最近低點之下，要等新的低點形成，才有下一個關卡。' : '已在最近高點之上，要等新的高點形成，才有下一個關卡。';
      case 'needHigh2': return dn ? '價格已跌破，要等跌破後的低點形成且沒有收回，才算確立。' : '價格已突破，要等突破後的高點形成且沒有跌回，才算確立。';
      case 'nextBar': return '條件剛到，但這一輪才結算完，要等下一根收盤才重新判斷。';
      case 'needHigherLow': return dn ? '要先等高點降低，才能列出轉弱的價位。' : '要先等低點墊高，才能列出轉強的價位。';
      default: return dn ? '高低點還不夠，要先等「高、低、較低的高」依序形成。' : '高低點還不夠，要先等「低、高、較高的低」依序形成。';
    }
  }
  function levelOf(x, want, kind) {
    const l = (x.sn.levels || []).find(v => v.want === want);
    if (!l) return null;
    const o = { tf: x.tf, want, label: LABEL[x.tf], kind: l.kind };
    if (l.miss) return { ...o, miss: l.miss, text: missText(l) };
    const { price, text } = reach(l.thr, want, l.incl, kind), gap = Math.abs(l.thr - x.sn.c);
    return { ...o, thr: l.thr, incl: l.incl, price, far: gap > 3 * x.sn.A, gap, mean: meaning(l, { ...x.sn, tfLabel: x.tf === 'h1' ? '波段' : '' }), reach: text, text: `${LABEL[x.tf]}收盤${text}` };
  }

  // 主卡放哪兩個關卡
  function pick(d, h, kind) {
    if (d.sn.code === 'pending') return { good: null, bad: null };
    const dG = levelOf(d, 1, kind), dB = levelOf(d, -1, kind);
    const healthy = d.sn.code === 'est' || d.sn.code === 'prelim', aligned = h.sn.code === 'est' && h.sn.s === d.sn.s;
    if (healthy && h.sn.code !== 'pending' && !aligned) {
      // 日線方向還在、60 分鐘還沒同向確立：順著日線方向的那一邊，先看 60 分鐘
      const x = levelOf(h, d.sn.s, kind);
      if (x && !x.miss) return d.sn.s > 0 ? { good: x, bad: dB } : { good: dG, bad: x };
    }
    return { good: dG, bad: dB };
  }

  // 某根棒是什麼時候才確認的；跟收棒時間不同才寫
  const confirmed = b => (b.known > b.end ? `${K.ymdOf(b.known) === K.ymdOf(b.end) ? '' : md(b.known) + ' '}${K.hm(b.known)} 才確認` : '');

  const exDay = x => (!x.tail || x.tail.day === K.ymdOf(x.now) ? '今天' : ` ${md(K.dayMs(x.tail.day))} `);
  // 換算依據開盤後才拿到的，寫出幾點拿到
  const tailAt = x => (x.tail && x.tail.known > K.dayMs(x.tail.day) + 9 * 3600000 ? `（${K.hm(x.tail.known)} 才取得換算依據）` : '');
  // 舊警戒有兩種解除方式，兩種都要講
  const takeoverTxt = s => (s > 0 ? '新的上升趨勢先確立，也可以解除；初步轉強仍不算' : '新的下降趨勢先確立，也可以解除；初步轉弱仍不算');

  // ── 因資料改變而保留的舊警戒 ──
  const stamp = ms => `${md(ms)} ${K.hm(ms)}`;
  const RULES = { price: '收盤越過那一輪的修復價', repair: '收盤越過那一輪的修復價', takeover: '新的上升趨勢確立' };
  const slotNames = (h, x) => [...new Set(h.marks.map(m => when(m.slot, x.tf, x.now)))].join('、');
  function fateText(f, x, kind) {
    if (f.rule === 'void') return '這一輪失守不成立';
    const at = b => `${when(b, x.tf, x.now)} 收 ${+b.c.toFixed(2)} ${unitOf(kind)}那根`;
    if (f.rule === 'reversal') return `這一輪會在 ${at(f.bar)}，依「確認反轉為下降」的規則結束，不是修復${f.up ? `；之後 ${at(f.up)}確認轉為上升` : ''}`;
    return `這一輪會在 ${at(f.bar)}，依「${RULES[f.rule]}」的規則解除`;
  }
  function heldText(x, kind) {
    const out = [];
    x.held.forEach(h => {
      const a = `${when(h.bar, x.tf, x.now)} 跌破重要低點的警戒`, s = slotNames(h, x), skip = h.marks.every(m => m.skip), what = `${s} ${skip ? '整根無成交的確認' : '的資料'}`;
      if (h.kind === 'dispute') {
        const y = h.marks.map(m => m.why), why = y.includes('conflict') ? '收到兩個不同的版本' : y.includes('trade') ? PEND.trade : y.includes('bad') ? '新版本的高低收不合理' : y.some(Boolean) ? '原本採用的資料被撤回' : '後來的資料改變了先前的排列';
        out.push(`${a}仍保留。原失守資料有爭議，仍待核：${stamp(h.at)} 起，${s} 那根${why}。`);
      } else if (h.checked) out.push(`${a}仍保留。${stamp(h.at)} 補到的 ${what}已在 ${stamp(h.checked)} 核對，方向改用重算結果，但補件不能自動解除舊警戒。`);
      else out.push(`補件已到，待核對：${stamp(h.at)} 收到 ${what}。${a}先保留，不能只因補件就解除。`, `如果採用補件重算，${LABEL[x.tf]}會是「${chip(x.redo.sn)[0]}」，${fateText(h.fate, x.redo, kind)}。核對以前不採用。`);
    });
    return out;
  }
  const doneText = (x, kind) => x.done.map(h => `${when(h.bar, x.tf, x.now)} 跌破重要低點的警戒，已在 ${stamp(h.doneAt)} ${h.fate.rule === 'void' ? '更正' : '解除'}：${slotNames(h, x)} 那根的資料已經確定，重算後${fateText(h.fate, x, kind).replace('會在', '在')}。`);

  // ── 判斷依據 ──
  function basis(x, kind) {
    const sn = x.sn.code === 'pending' ? x.sn.lastGood : x.sn, out = [], n = u => `${num(u, kind)} ${unitOf(kind)}`, name = x.tf === 'd1' ? '日線' : LABEL[x.tf];
    if (x.sn.code === 'pending') {
      const p = x.sn.pending, slot = x.pend && x.pend.why === p && x.pend.slot;
      out.push(`待核原因：${PEND[p] || p}${slot ? `（${when(slot, x.tf)}）` : ''}。`);
      if (!sn) { out.push('尚無可信紀錄。'); return out; }
      out.push(`最後可信紀錄是 ${when(x.last, x.tf, x.now)}：${chip(sn)[0]}。${p === 'backfill' ? '核對' : '補齊'}以前不更新。`);
      out.push(...heldText(x, kind), ...doneText(x, kind));
      if (x.stale) out.push('之後有除權息或減資，以下價位是換算前的舊尺度，不能跟現在的價格比。');
    }
    if (x.sn.code !== 'pending') out.push(...heldText(x, kind), ...doneText(x, kind));
    if (sn.rebased) out.push(x.sn.code === 'pending' ? `${exDay(x)}除權息或減資。以下是上次的紀錄，價位已換算至${exDay(x)}，尚未確認${exDay(x)}是否失守。` : `${exDay(x)}除權息或減資，以下價位都已換成${exDay(x)}的尺度${tailAt(x)}。`);
    const at = i => (x.seq[i] ? when(x.seq[i], x.tf, x.now) : ''), kn = i => { const b = x.seq[i]; if (!b) return ''; const c = confirmed(b); return `${when(b, x.tf, x.now)} 收盤${c ? `、${c}` : '才確認'}`; };
    const up = sn.s > 0;
    if (sn.PL != null) out.push(`${up ? '重要低點' : '重要高點'} ${n(sn.PL)}，${at(sn.PLpv.i)} 出現，${kn(sn.PLpv.known)}。`);
    if (sn.tri && (sn.code === 'prelim' || sn.code === 'unheld')) out.push(`依據的三個點：${sn.tri.map(q => `${at(q.i)} ${q.k === 'H' ? '高' : '低'} ${num(q.p, kind)}`).join('、')}。`);
    if (sn.t0 != null) {
      out.push(`${at(sn.t0)} 首次${up ? '跌破' : '站上'}${sn.n ? `，之後已過 ${sn.n} ${x.tf === 'd1' ? '個交易日' : '根 K 棒'}` : ''}。滿 40 ${x.tf === 'd1' ? '個交易日' : '根'}還沒有結論，就改列方向未明。`);
      if (sn.code !== 'reclaimed') out.push(`${up ? '收回' : '跌回'}要看${x.tf === 'd1' ? '' : ' '}${name}收盤${reach(sn.PL + sn.s * sn.d, sn.s, false, kind).text}。`);
      out.push(`${up ? '完全修復' : '原下降恢復'}要看${x.tf === 'd1' ? '' : ' '}${name}收盤${reach(sn.H + sn.s * sn.d, sn.s, false, kind).text}，也就是越過這輪${up ? '跌破前後的最高點' : '站上前後的最低點'} ${n(sn.H)}。`);
      if (sn.crashed && sn.code !== 'crash') out.push(`這一輪曾經${up ? '急跌' : '急漲'}，${sn.code === 'reclaimed' ? '已收回但還沒完全修復' : '還沒收回'}。`);
      const pr = sn.pair;
      if (pr && pr.H) out.push(`這一輪最新的${up ? '反彈高點' : '回落低點'} ${n(pr.H.p)}（${at(pr.H.i)}）${pr.L ? `，它前面的${up ? '低點' : '高點'} ${n(pr.L.p)}（${at(pr.L.i)}）` : ''}。`);
    }
    if (sn.box) out.push(`附註：在 ${num(sn.box.lo, kind)} 到 ${n(sn.box.hi)} 之間整理。`);
    // 舊警戒一輪一行。「先前站上」只在還沒確立上升時才有意義；「先前跌破」是風險，一定要列
    sn.risks.filter(r => r.s > 0 || !(sn.code === 'est' && sn.s > 0)).forEach(r => out.push(`${at(r.t0)} 那輪${r.s > 0 ? '跌破的警戒' : '站上的紀錄'}還沒解除。按價格解除要${x.tf === 'd1' ? '' : ' '}${name}收盤${reach(r.line, r.s, false, kind).text}；${takeoverTxt(r.s)}。`));
    if (!out.length) out.push('有效高低點的排列還看不出方向。');
    return out;
  }

  const EV = {
    prelim: (e) => (e.s > 0 ? '初步上升' : '初步下降'), est: e => (e.s > 0 ? '上升確立' : '下降確立'), unheld: e => (e.s > 0 ? '突破沒有守住' : '跌破沒有延續'),
    lost: e => (e.s > 0 ? '跌破重要低點' : '站上重要高點'), relost: e => (e.s > 0 ? '再次跌破重要低點' : '再次站上重要高點'), reclaim: e => (e.s > 0 ? '收回重要低點，待修復' : '跌回重要高點之下，待確認'),
    crash: e => (e.s > 0 ? '急跌' : '急漲'),
    repair: e => (e.s > 0 ? { est: '這次失守已解除，回到上升', prelim: '這次失守已解除，高點仍待確認', unheld: '這次失守已解除，但還沒站回突破價' } : { est: '這次站上已解除，回到下降', prelim: '這次站上已解除，低點仍待確認', unheld: '這次站上已解除，但還沒跌回跌破價' })[e.to],
    reversal: e => (e.est ? (e.s > 0 ? '由下降反轉為上升' : '由上升反轉為下降') : (e.s > 0 ? '上升條件成立' : '下降條件成立')),
    timeout: () => '等滿 40 根，改列方向未明，警戒保留', raise: e => (e.s > 0 ? '重要低點上移' : '重要高點下移'),
    riskCleared: (e, at) => `${at(e.t0)} 那輪${e.s > 0 ? '跌破的警戒' : '站上的紀錄'}解除（${e.why === 'price' ? '收盤越過那輪的修復價' : e.s > 0 ? '新的上升確立' : '新的下降確立'}）`,
    rescale: () => '除權息或減資，所有價位同步換算',
  };
  // 每一筆寫收棒時間；比收棒晚才知道的，另外寫什麼時候確認
  function story(x, max) {
    const out = [], at = i => (x.seq[i] ? when(x.seq[i], x.tf, x.now) : '');
    x.snaps.forEach((s, i) => (s.events || []).forEach(e => { if (EV[e.type]) out.push({ at: at(i), text: EV[e.type](e, at), late: confirmed(x.seq[i]) }); }));
    return out.slice(-(max || 6));
  }

  // 原版 Target Trend：只當「通道方向」對照，不參與上面的判斷
  function channel(x, kind) {
    if (x.sn.code === 'pending') return `${LABEL[x.tf]}：資料待核`;
    if (x.bars.length < 400) return `${LABEL[x.tf]}：歷史資料不足 400 根，不顯示`;
    const r = TT.targetTrend(x.bars.map(b => ({ h: E.fromU(b.h), l: E.fromU(b.l), c: E.fromU(b.c) })));
    if (!r.ready || !r.trend) return `${LABEL[x.tf]}：還沒有方向`;
    return `${LABEL[x.tf]}：通道${r.trend > 0 ? '向上' : '向下'}，上次收盤參考 ${num(E.toU(r.trend > 0 ? r.lower : r.upper), kind)}`;
  }

  // ── 缺口後獨立參考 ──
  const refSpan = x => `${x.seq.length ? `從 ${when(x.seq[0], x.tf, x.now)} 起，` : ''}已累積 ${x.seq.length} 根完整 K 棒`;
  const refState = x => (x.sn.code !== 'pending' ? chip(x.sn)[0] : '滿 20 根後，從下一根開始判斷');
  // 參考段自己又停下來：先講停在哪一根、已暫停累積，不能讓人以為會自己繼續
  function refStop(x) {
    if (x.sn.code !== 'pending') return '';
    if (x.sn.pending === 'backfill') return '補件已到，待核對，暫停累積。';
    if (!x.pend || x.pend.why === 'wait') return '';
    return `${when(x.pend.slot, x.tf, x.now)} ${['gap', 'partial'].includes(x.pend.why) ? '又缺棒' : `停下（${PEND[x.pend.why]}）`}，暫停累積。`;
  }
  const refText = (x, kind) => refStop(x) ? `缺口後獨立參考｜${refStop(x)}${x.seq.length ? `停下以前，${refSpan(x)}` : '這一段還沒有完整 K 棒'}，不會自動接著算${isRisk(x.sn) ? '；這一段先前失守未解' : ''}。只供參考，不是${LABEL[x.tf]}主方向，也不能解除缺口前的警戒。` : `缺口後獨立參考｜${refSpan(x)}：${refState(x)}${x.sn.code !== 'pending' ? `，${when(x.last, x.tf, x.now)} 收 ${num(x.sn.c, kind)} ${unitOf(kind)}` : ''}。只供參考，不是${LABEL[x.tf]}主方向，也不能解除缺口前的警戒。`;
  function refBasis(x, kind) {
    const out = [`${when(x.slot, x.tf, x.now)} 那根已在 ${md(x.lostAt)} ${K.hm(x.lostAt)} 確認補不到。這一段跟缺口前的紀錄分開計算。`, refText(x, kind).replace('缺口後獨立參考｜', '')];
    if (x.sn.code !== 'pending') {
      out.push(...basis(x, kind));
      [1, -1].forEach(w => { const l = levelOf(x, w, kind); if (l && !l.miss) out.push(`${l.text}，這一段代表${l.mean}。`); });
    }
    x.prior.forEach(p => out.push(`更早一段參考（到 ${when(p.last, p.tf, p.now)}）還有警戒沒解除：${chip(p.sn.lastGood || p.sn)[0]}。`));
    return out;
  }

  /*
   * in: { d1, h1, m15?, kind:'stock'|'etf'|'index' }，每個週期是 bars.js asOf 的輸入
   */
  function build(inp, now) {
    const kind = inp.kind || 'stock';
    // 日線和 60 分鐘的公司事件先互相核對，說法不一致的日子兩邊都停下。15 分鐘對不上只影響它自己
    const clash = K.eventClash(inp.d1, inp.h1);
    const d = diagnose({ ...inp.d1, clash }, now), h = diagnose({ ...inp.h1, clash }, now), clash15 = inp.m15 ? K.eventClash(inp.d1, inp.m15) : null, m = inp.m15 ? diagnose({ ...inp.m15, clash: clash15 }, now) : null;
    const pend = d.sn.code === 'pending', hp = h.sn.code === 'pending', { good, bad } = pick(d, h, kind), unit = unitOf(kind);
    const today = K.ymdOf(now), dayTxt = ms => (K.ymdOf(ms) === today ? `今天（${md(ms)}）` : `${md(ms)} `);
    const facts = [], refLevels = [], base = pend ? d.sn.lastGood : d.sn;

    // 警戒跟方向分開講
    facts.push(...heldText(d, kind));
    if (pend && base && isRisk(base) && !d.redo) facts.push(`${md(d.last.end)} 的紀錄還在警戒中（${DAMAGED.includes(base.code) ? chip(base)[0] : '先前跌破的警戒'}），尚無資料確認解除。`);
    // 結案的更正只在當天寫在主卡，之後留在展開層
    facts.push(...doneText({ ...d, done: d.done.filter(h => K.ymdOf(h.doneAt) === today) }, kind));
    if (!pend && oldRisk(d.sn).length) {
      const r = oldRisk(d.sn), top = Math.max(...r.map(v => v.line));
      facts.push(`先前${r.length > 1 ? `有 ${r.length} 輪` : ''}跌破的警戒還沒解除。按價格${r.length > 1 ? '全部' : ''}解除要日線收盤${reach(top, 1, false, kind).text}。若${takeoverTxt(1)}。`);
    }
    if (d.stale && base) facts.push('上次的日線價位是換算前的舊價格，不能跟現在的價格比。');
    if (d.sn.rebased) facts.push(pend ? `上次結構已換算至${exDay(d)}的除權息尺度，尚未確認${exDay(d)}是否失守。` : `${exDay(d)}除權息或減資，日線價位已換成${exDay(d)}的尺度${tailAt(d)}。`);
    if (pend && ['conflict', 'trade', 'time', 'bad', 'partial'].includes(d.sn.pending) && !d.held.some(h => h.kind === 'dispute' && d.pend && h.marks.some(m => m.slot.start === d.pend.slot.start && m.why === d.sn.pending))) facts.push(`待核原因：${d.pend && d.pend.slot ? `${md(d.pend.slot.end)} ` : ''}${PEND[d.sn.pending]}。`);
    if (pend && d.ref) facts.push(refText(d.ref, kind));

    if (pend || ['none', 'unheld'].includes(d.sn.code)) {
      if (!hp) {
        const p = h.sn.code === 'prelim' ? `，已越過 ${num(h.sn.tri[1].p + h.sn.s * h.sn.d, kind)} ${unit}，只代表波段${h.sn.s > 0 ? '初步轉強' : '初步轉弱'}` : '';
        facts.push(`僅供參考｜60 分鐘${chip(h.sn)[0]}，${K.ymdOf(h.last.end) === today ? '' : md(h.last.end) + ' '}${K.hm(h.last.end)} 收 ${num(h.sn.c, kind)} ${unit}${p}。不能代替日線下結論。`);
        [1, -1].forEach(w => { const l = levelOf(h, w, kind); if (l && !l.miss) refLevels.push(`${l.text}，代表${l.mean}。`); });
      } else facts.push(`60 分鐘資料${pend ? '也' : ''}待核${isRisk(h.sn) ? '，先前失守未解' : ''}。`);
    }
    // 60 分鐘已先達到日線關卡：講清楚還沒算數
    const c60 = !hp && h.last && d.last && !pend && h.last.end > d.last.end ? h.sn.c : null;
    [good, bad].forEach(l => {
      if (l && l.want > 0 && !l.miss && l.kind === 'prelim' && l.tf === 'd1' && oldRisk(d.sn).length) l.mean += '，舊警戒仍在';
      if (l && l.tf === 'd1' && !l.miss && c60 != null && met(l, c60)) l.note = `60 分鐘收盤 ${num(c60, kind)} 已達這個價位，但要等日線收盤才算。`;
    });

    const waitTxt = x => (x.pend && x.pend.why === 'wait' ? `，${x.tf === 'd1' ? '今天的日線' : `${K.hm(x.pend.slot.end)} 那根`}等更新` : '');
    const lateTxt = x => (x.last && x.last.late ? `（${confirmed(x.last)}）` : '');
    const none = x => (x.sn.pending === 'warmup' ? '還在累積資料，尚無可信紀錄' : '尚無可信紀錄');
    const time = [
      pend ? (d.last ? `日線最後可信到 ${md(d.last.end)}，之後待核` : `日線${none(d)}`) : `日線採 ${dayTxt(d.last.end)}收盤${lateTxt(d)}${waitTxt(d)}`,
      hp ? (h.last ? `60 分鐘最後可信到${K.ymdOf(h.last.end) === today ? '' : ' '}${dayTxt(h.last.end)}${K.hm(h.last.end)}，之後待核` : `60 分鐘${none(h)}`) : `60 分鐘資料到${K.ymdOf(h.last.end) === today ? '' : ' '}${dayTxt(h.last.end)}${K.hm(h.last.end)}${lateTxt(h)}${waitTxt(h)}`,
    ].join('，') + (!pend && !hp ? (/等更新/.test(waitTxt(d) + waitTxt(h)) ? '。目前採用的都已收完。' : '，兩者都已收完。') : '。');

    // 15 分鐘要資料完整才顯示方向；等更新時只寫在等哪一根
    const m15use = m && !clash15.size, m15wait = m15use && m.sn.code !== 'pending' && m.pend, m15ok = m15use && m.sn.code !== 'pending' && !m.pend;
    const chips = { d1: chip(d.sn), h1: chip(h.sn) };
    if (hp && isRisk(h.sn)) chips.h1 = ['待核，先前失守未解', 'wait'];
    const farNote = [good, bad].filter(l => l && l.far).map(l => { const x = l.tf === 'd1' ? d : h; return `${l.text}：離 ${when(x.last, x.tf)} 的${LABEL[x.tf]}收盤 ${num(x.sn.c, kind)}${x.sn.rebased ? '（已換算）' : ''} 差 ${num(l.gap, kind)}，超過平常波幅 ${num(x.sn.A, kind)} 的 3 倍。`; });
    // 最近一筆「已收完」的價格，一定標明是哪個週期、幾點收的
    const useH = !hp && h.last && (pend || h.last.end > d.last.end);
    const px = useH ? { u: h.sn.c, end: h.last.end, tf: 'h1' } : !pend ? { u: d.sn.c, end: d.last.end, tf: 'd1' } : null;
    const at = px && `${md(px.end)}${px.tf === 'h1' ? ' ' + K.hm(px.end) : ''}`;
    return {
      rule: E.RULE, kind, tone: chips.d1[1], risk: isRisk(d.sn), pending: pend,
      headline: [dailyText(d.sn, d.last, d.tail && d.tail.day === today && d.pend && d.pend.slot.day === today), h1Text(d.sn, h.sn)].filter(Boolean).join('，') + '。', facts, good, bad, time,
      price: px && { value: E.fromU(px.u), text: num(px.u, kind), tf: px.tf, at, note: px.tf === 'h1' ? `${at} 的 60 分鐘收盤，不是即時價` : `${at} 的日線收盤${d.sn.rebased ? '，已換算除權息' : ''}` },
      chips,
      more: {
        basis: { d1: basis(d, kind), h1: basis(h, kind) }, far: farNote, refLevels,
        m15: m15ok ? { chip: chip(m.sn), text: `15 分鐘目前是「${chip(m.sn)[0]}」，資料到 ${when(m.last, 'm15')}。只供提早留意，不影響上面的結論。` } : m15wait ? { text: `15 分鐘 ${K.hm(m.pend.slot.end)} 那根等更新，先不顯示方向。` } : null,
        ref: [d, h].filter(x => x.ref).map(x => ({ tf: x.tf, title: `${LABEL[x.tf]}缺口後獨立參考`, lines: refBasis(x.ref, kind) })),
        story: story(d), storyH1: story(h, 4), channel: [channel(d, kind), channel(h, kind)],
      },
      raw: { d, h, m },
    };
  }
  const api = { build, diagnose, levelOf, chip, isRisk, dailyText, h1Text, missText, LABEL };
  if (node) module.exports = api; else root.TCARD = api;
})(typeof window !== 'undefined' ? window : this);
