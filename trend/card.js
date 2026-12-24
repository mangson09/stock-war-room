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
  const PEND = { gap: '中間有缺少的 K 棒', bad: '有一根 K 棒的高低收互相矛盾', factor: '除權息或減資的換算比例還沒核實', warmup: '歷史資料還不夠長', none: '沒有資料' };

  // 一個週期：排好的棒 → 引擎 → 目前狀態
  function diagnose(o, now) {
    const { seq, pend } = K.asOf(o, now);
    const en = E.create(o.opt), snaps = seq.map(b => en.step(b));
    let sn = snaps[snaps.length - 1] || { code: 'pending', pending: 'none' };
    if (pend && pend.why !== 'wait' && sn.code !== 'pending') sn = { ...sn, code: 'pending', pending: pend.why, lastGood: sn };
    const goodAt = sn.lastGood ? sn.lastGood.t : sn.t;
    return { tf: o.tf, sn, snaps, seq, pend, last: seq[goodAt != null ? goodAt : seq.length - 1] || null, bars: en.bars };
  }

  const md = ms => { const [, m, d] = K.ymdOf(ms).split('-'); return `${+m}/${+d}`; };
  const when = (x, tf) => (tf === 'd1' ? md(x.end) : `${md(x.end)} ${K.hm(x.end)}`);
  const num = (u, kind) => { const v = Math.round(E.fromU(u) * 100) / 100; return kind === 'index' ? v.toLocaleString('en-US') : String(v); };

  // ── 狀態的短標 ──
  function chip(sn) {
    const up = sn.s > 0;
    switch (sn.code) {
      case 'pending': return ['待核', 'wait'];
      case 'est': return sn.pullback ? [up ? '上升中的回檔' : '下降中的反彈', up ? 'up' : 'down'] : [up ? '上升確立' : '下降確立', up ? 'up' : 'down'];
      case 'prelim': return [up ? '初步上升' : '初步下降', up ? 'up' : 'down'];
      case 'unheld': return [up ? '未明，突破未維持' : '未明，跌破未維持', 'flat'];
      case 'lost': return [up ? '重要低點失守' : '站上重要高點，待確認', up ? 'risk' : 'watch'];
      case 'crash': return [up ? '急跌，方向待確認' : '急漲，方向待確認', up ? 'risk' : 'watch'];
      case 'reclaimed': return [up ? '已收回，待修復' : '跌回高點之下，待確認', up ? 'risk' : 'watch'];
      default: return sn.risks.some(r => r.s > 0) ? ['未明，原失守尚未修復', 'risk'] : [sn.box ? '未明，區間整理' : '未明', 'flat'];
    }
  }

  // ── 日線主句 ──
  function dailyText(sn) {
    const up = sn.s > 0;
    switch (sn.code) {
      case 'pending': return '日線資料待核，先不給主方向';
      case 'est':
        if (sn.just === 'reversal') return sn.origin === 'reversal' ? (up ? '日線已由下降反轉為上升' : '日線已由上升反轉為下降') : (up ? '日線上升條件成立' : '日線下降條件成立');
        return sn.pullback ? (up ? '日線仍在上升中的回檔' : '日線仍在下降中的反彈') : (up ? '日線上升趨勢仍在' : '日線下降趨勢仍在');
      case 'prelim': return up ? '日線剛突破，高點尚待確認' : '日線剛跌破，低點尚待確認';
      case 'unheld': return up ? '日線突破沒有守住，方向未明' : '日線跌破沒有延續，方向未明';
      case 'lost': return !sn.est ? (up ? '日線突破失敗，重要低點已失守' : '日線跌破失敗，已站回重要高點') : (up ? '日線已跌破重要低點，反彈能否站穩還不確定' : '日線已站上重要高點，下降是否結束還不確定');
      case 'crash': return up ? (sn.est ? (sn.n > 0 ? '日線急跌後還沒收回，' : '日線急跌，') + '原上升已失效，新方向待確認' : '日線突破失敗後急跌，新方向待確認') : (sn.est ? '日線急漲，原下降已失效，新方向待確認' : '日線跌破失敗後急漲，新方向待確認');
      case 'reclaimed': return up ? '日線已收回重要低點，但還沒有完全修復' : '日線又跌回重要高點之下，新方向待確認';
      default: return sn.risks.some(r => r.s > 0) ? '日線方向未明，先前跌破的風險還沒解除' : sn.box ? '日線方向未明，在區間內整理' : '日線方向未明';
    }
  }
  const isRisk = sn => ['lost', 'crash', 'reclaimed'].includes(sn.code) || sn.risks && sn.risks.some(r => r.s > 0);
  // 60 分鐘現在偏哪邊：1 偏強、-1 偏弱、0 不明、null 待核
  function lean(sn) {
    if (sn.code === 'pending') return null;
    if (sn.code === 'est' || sn.code === 'prelim') return sn.s;
    if (sn.code === 'lost' || sn.code === 'crash') return -sn.s;
    return 0;
  }
  function h1Text(d, h) {
    if (d.code === 'pending') return '';
    const x = lean(h);
    if (d.code === 'none' || d.code === 'unheld') return '';           // 日線未明，不用短週期補投票
    if (x === null) return '60 分鐘資料待核';
    const damaged = ['lost', 'crash', 'reclaimed'].includes(d.code);
    if (damaged) return d.s > 0
      ? (x > 0 ? '60 分鐘反彈，但不能解除日線的風險' : x < 0 ? '60 分鐘也偏弱' : '60 分鐘方向未明')
      : (x > 0 ? '60 分鐘同步偏強，仍要等日線確認' : x < 0 ? '60 分鐘已轉弱' : '60 分鐘方向未明');
    if (d.s > 0) return x > 0 ? (d.pullback ? '60 分鐘偏強，波段改善' : '60 分鐘同步上升') : x < 0 ? '60 分鐘波段偏弱' : h.code === 'reclaimed' && h.s > 0 ? '60 分鐘短線回升，波段還沒轉強' : '60 分鐘波段還沒轉強';
    return x > 0 ? '60 分鐘反彈，還不能說日線轉好' : x < 0 ? '60 分鐘同步下降' : '60 分鐘方向未明';
  }

  // ── 關卡代表什麼 ──
  function meaning(l, sn) {
    const up = l.want > 0;
    switch (l.kind) {
      case 'reclaim': return up ? '收回重要低點，之後仍待修復' : '跌回重要高點之下，仍待確認';
      case 'repair': return up ? '越過這輪跌破前的高點，才算完全修復' : '跌破這輪上攻前的低點，原下降恢復';
      case 'relost': return up ? '再次站上重要高點' : '再次跌破重要低點';
      case 'reversal': return up ? '確認轉為上升' : sn.est ? '確認由上升反轉為下降' : '下降條件成立';
      case 'extend': return up ? '越過最近高點，上升延續' : '跌破最近低點，下降延續';
      case 'lost': return up ? '站上重要高點，下降可能結束' : '跌破重要低點';
      case 'unheld': return up ? '跌破沒有延續，回到未明' : '突破沒有守住，回到未明';
      case 'prelim': return up ? '初步轉強，仍要等高點確認' : '初步轉弱，仍要等低點確認';
    }
    return '';
  }
  function missText(l) {
    const dn = l.want < 0, pt = dn ? '反彈高點' : '回落低點', first = dn ? '低點' : '高點';
    switch (l.miss) {
      case 'needRebound': return `要先等${pt}形成，目前還不能列出反轉確認價。`;
      case 'needLow': return `要先等${first}和${pt}依序形成，目前還不能列出反轉確認價。`;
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
    const unit = kind === 'index' ? '點' : '元', o = { tf: x.tf, want, label: LABEL[x.tf], kind: l.kind };
    if (l.miss) return { ...o, miss: l.miss, text: missText(l) };
    const price = K.legalPrice(l.thr, want, l.incl, kind), A = x.sn.A;
    const p = kind === 'index' ? price.toLocaleString('en-US') : String(price);
    return { ...o, thr: l.thr, incl: l.incl, price, far: Math.abs(l.thr - x.sn.c) > 3 * A, mean: meaning(l, x.sn),
      text: `${LABEL[x.tf]}收盤${want > 0 ? '達' : '在'} ${p} ${unit}${want > 0 ? '或以上' : '或以下'}` };
  }

  // 主卡放哪兩個關卡
  function pick(d, h, kind) {
    if (d.sn.code === 'pending') return { good: null, bad: null };
    const dG = levelOf(d, 1, kind), dB = levelOf(d, -1, kind);
    const healthy = d.sn.code === 'est' || d.sn.code === 'prelim';
    if (healthy && h.sn.code !== 'pending' && lean(h.sn) !== d.sn.s) {
      // 日線方向還在、60 分鐘不同步：順著日線方向的那一邊，先看 60 分鐘
      const x = levelOf(h, d.sn.s, kind);
      if (x && !x.miss) return d.sn.s > 0 ? { good: x, bad: dB } : { good: dG, bad: x };
    }
    return { good: dG, bad: dB };
  }

  // ── 判斷依據 ──
  function basis(x, kind) {
    const sn = x.sn.lastGood || x.sn, out = [], unit = kind === 'index' ? '點' : '元', n = u => `${num(u, kind)} ${unit}`;
    if (x.sn.code === 'pending') {
      const slot = x.pend && x.pend.slot;
      const p = x.pend && x.pend.why !== 'wait' ? x.pend.why : x.sn.pending;
      out.push(`待核原因：${PEND[p] || p}${slot && p !== 'factor' ? `（${when(slot, x.tf)} 這一根）` : ''}。`);
      if (!x.sn.lastGood) return out;
      out.push(`最後一次可信的判斷是 ${when(x.last, x.tf)}：${chip(sn)[0]}。補齊以前不更新。`);
    }
    if (sn.code === 'pending') return out;
    const at = i => (x.seq[i] ? when(x.seq[i], x.tf) : ''), kn = i => (x.seq[i] ? (x.tf === 'd1' ? md(x.seq[i].known) : `${md(x.seq[i].known)} ${K.hm(x.seq[i].known)}`) : '');
    const up = sn.s > 0;
    if (sn.PL != null) {
      const pv = sn.pivots.find(q => q.p === sn.PL && q.k === (up ? 'L' : 'H'));
      out.push(`${up ? '重要低點' : '重要高點'} ${n(sn.PL)}${pv ? `，${at(pv.i)} 出現，${kn(pv.known)} 收盤才確認` : ''}。`);
    }
    if (sn.tri && (sn.code === 'prelim' || sn.code === 'unheld')) out.push(`依據的三個點：${sn.tri.map(q => `${at(q.i)} ${q.k === 'H' ? '高' : '低'} ${num(q.p, kind)}`).join('、')}。`);
    if (sn.t0 != null) {
      out.push(`${at(sn.t0)} 收盤首次${up ? '跌破' : '站上'}，到現在第 ${sn.n} 根。第 40 根還沒有結論，就改寫成方向未明。`);
      out.push(`${up ? '這輪跌破前後的最高點' : '這輪站上前後的最低點'} ${n(sn.H)}，收盤${up ? '高於' : '低於'} ${n(sn.H + sn.s * sn.d)}才算完全修復。`);
      if (sn.crashed && sn.code !== 'crash') out.push(`這一輪曾經${up ? '急跌' : '急漲'}，目前已不在${up ? '急跌' : '急漲'}線${up ? '下' : '上'}。`);
      const pr = sn.pair;
      if (pr && pr.H) out.push(`這一輪最新的${up ? '反彈高點' : '回落低點'} ${n(pr.H.p)}（${at(pr.H.i)}）${pr.L ? `，它前面的${up ? '低點' : '高點'} ${n(pr.L.p)}（${at(pr.L.i)}）` : ''}。`);
    }
    if (sn.box) out.push(`附註：在 ${num(sn.box.lo, kind)} 到 ${n(sn.box.hi)} 之間整理。`);
    // 「先前站上」只在方向仍未明時有意義；「先前跌破」是風險，一定要列
    sn.risks.filter(r => r.s > 0 || sn.code === 'none').forEach(r => out.push(`${at(r.t0)} 那次${r.s > 0 ? '跌破' : '站上'}還沒解除，收盤${r.s > 0 ? '高於' : '低於'} ${n(r.line)}才解除。`));
    if (!out.length) out.push('有效高低點的排列還看不出方向。');
    return out;
  }

  const EV = {
    prelim: (e) => (e.s > 0 ? '初步上升' : '初步下降'), est: e => (e.s > 0 ? '上升確立' : '下降確立'), unheld: e => (e.s > 0 ? '突破沒有守住' : '跌破沒有延續'),
    lost: e => (e.s > 0 ? '跌破重要低點' : '站上重要高點'), relost: e => (e.s > 0 ? '再次跌破重要低點' : '再次站上重要高點'), reclaim: e => (e.s > 0 ? '收回重要低點，待修復' : '跌回重要高點之下，待確認'),
    crash: e => (e.s > 0 ? '急跌' : '急漲'), repair: e => (e.s > 0 ? '完全修復，回到上升' : '原下降恢復'), reversal: e => (e.est ? (e.s > 0 ? '由下降反轉為上升' : '由上升反轉為下降') : (e.s > 0 ? '上升條件成立' : '下降條件成立')),
    timeout: () => '等滿 40 根，改列方向未明', raise: e => (e.s > 0 ? '重要低點上移' : '重要高點下移'), riskCleared: e => (e.s > 0 ? '先前跌破的風險解除' : '先前站上的紀錄解除'), rescale: () => '除權息或減資，所有價位同步換算',
  };
  function story(x, max) {
    const out = [];
    x.snaps.forEach((s, i) => (s.events || []).forEach(e => { if (EV[e.type]) out.push({ at: when(x.seq[i], x.tf), text: EV[e.type](e), late: x.seq[i].known > x.seq[i].end + 6 * 3600000 }); }));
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

  /*
   * in: { d1, h1, m15?, kind:'stock'|'etf'|'index' }，每個週期是 bars.js asOf 的輸入
   */
  function build(inp, now) {
    const kind = inp.kind || 'stock';
    const d = diagnose(inp.d1, now), h = diagnose(inp.h1, now), m = inp.m15 ? diagnose(inp.m15, now) : null;
    const dt = dailyText(d.sn), ht = h1Text(d.sn, h.sn);
    const pend = d.sn.code === 'pending', { good, bad } = pick(d, h, kind);
    const facts = [];
    if (pend || ['none', 'unheld'].includes(d.sn.code)) {
      if (h.sn.code !== 'pending') facts.push(`60 分鐘目前是「${chip(h.sn)[0]}」，只供參考，不能代替日線下結論。`);
      else facts.push(pend ? '60 分鐘資料也待核。' : '60 分鐘資料待核。');
      if (pend && h.sn.code !== 'pending') [1, -1].forEach(w => { const l = levelOf(h, w, kind); if (l && !l.miss) facts.push(`${l.text}，代表${l.mean}。`); });
    }
    // 日線未明而且還背著先前跌破的風險：說清楚要到哪裡才解除
    if (!pend && d.sn.code !== 'lost') d.sn.risks.filter(r => r.s > 0).forEach(r => {
      const p = K.legalPrice(r.line, 1, false, kind);
      facts.unshift(`先前跌破的風險，要日線收盤達 ${kind === 'index' ? p.toLocaleString('en-US') + ' 點' : p + ' 元'}或以上才解除。`);
    });
    // 今天盤中已越過日線關卡：先講清楚還沒算數
    const c60 = h.sn.code !== 'pending' && h.last && d.last && h.last.end > d.last.end ? h.sn.c : null;
    [good, bad].forEach(l => {
      if (l && l.tf === 'd1' && !l.miss && c60 != null && (l.want > 0 ? c60 > l.thr : c60 < l.thr)) l.note = `60 分鐘收盤 ${num(c60, kind)} 已${l.want > 0 ? '高於' : '低於'}這個價位，但要等日線收盤才算。`;
    });
    const today = K.ymdOf(now), dayTxt = ms => (K.ymdOf(ms) === today ? `今天（${md(ms)}）` : `${md(ms)} `);
    const time = [
      pend ? `日線${d.last ? `最後可信到 ${md(d.last.end)}，之後待核` : '待核'}` : `日線採 ${dayTxt(d.last.end)}收盤`,
      h.sn.code === 'pending' ? `60 分鐘${h.last ? `最後可信到 ${dayTxt(h.last.end)}${K.hm(h.last.end)}，之後待核` : '待核'}` : `60 分鐘資料到${K.ymdOf(h.last.end) === today ? '' : ' '}${dayTxt(h.last.end)}${K.hm(h.last.end)}`,
    ].join('，') + (!pend && h.sn.code !== 'pending' ? '，兩者都已收完。' : '。');
    const m15ok = m && m.sn.code !== 'pending';
    const [dc, tone] = chip(d.sn), [hc, htone] = chip(h.sn);
    const farNote = [good, bad].filter(l => l && l.far).map(l => `${l.text}，離現在超過 3 倍平常波幅，短期內不一定碰得到。`);
    const px = h.sn.code !== 'pending' && h.last ? { u: h.sn.c, at: `${dayTxt(h.last.end)}${K.hm(h.last.end)}`, end: h.last.end } : !pend ? { u: d.sn.c, at: `${dayTxt(d.last.end)}收盤`, end: d.last.end } : null;
    if (px && !pend && d.last.end >= px.end) { px.u = d.sn.c; px.at = `${dayTxt(d.last.end)}收盤`; }
    return {
      rule: E.RULE, kind, tone, risk: !pend && isRisk(d.sn) && d.sn.s >= 0,
      headline: [dt, ht].filter(Boolean).join('，') + '。', facts, good, bad, time,
      price: px && { value: E.fromU(px.u), text: num(px.u, kind), at: px.at },
      chips: { d1: [dc, tone], h1: [hc, htone] },
      more: {
        basis: { d1: basis(d, kind), h1: basis(h, kind) }, far: farNote,
        m15: m15ok ? { chip: chip(m.sn), text: `15 分鐘目前是「${chip(m.sn)[0]}」，資料到 ${when(m.last, 'm15')}。只供提早留意，不影響上面的結論。` } : null,
        story: story(d), storyH1: story(h, 4), channel: [channel(d, kind), channel(h, kind)],
      },
      raw: { d, h, m },
    };
  }
  const api = { build, diagnose, levelOf, chip, lean, dailyText, h1Text, missText, LABEL };
  if (node) module.exports = api; else root.TCARD = api;
})(typeof window !== 'undefined' ? window : this);
