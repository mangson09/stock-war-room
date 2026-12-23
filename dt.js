/*
 * 當沖・隔日衝 SOP 判讀引擎（只負責「算」，不抓資料、不畫畫面，可以單獨測試）
 * ------------------------------------------------------------
 * 依照「當沖第七年・開盤二十五分鐘 SOP」把每個時段的檢查自動化：
 *   9:00~9:05  只看第一盤：開高 3% 以上先標記，不動手
 *   9:05~9:15  等第一波情緒單：衝高量縮先觀察
 *   9:15~9:30  第一次拉回：量縮 → 等進場；量增 → 刪自選；破開盤低 → 刪
 *   9:30~9:35  等 5 分 K 表態：長紅＋量 1.5 倍 → 做多；長黑破低 → 做空；沒訊號 → 跳過
 *   9:35~9:40  過三關才進場：量 > 昨量 40%、比大盤強、這根量縮
 *   進場後     停損設拉回低點、停利看 9:30 前高點
 *   10:00 後   守均價線（站穩抱、跌破出）；沒進場 → 今天別追
 *   昨天漲停   一律「不要買」：回測一年，這種股票被標「可做多」後到收盤平均跌 0.92%
 * 隔日衝（初版規則，可再調整）：
 *   13:00 後挑「今天漲 3%~9.5%、收在當日高點 1% 內、站上均價線、昨天沒漲停」的股票，尾盤買、隔天早上賣
 *
 * K 棒格式：{ t: K 棒開始時間(毫秒), o, h, l, c, v }，t 用台北時間換算成「當天第幾分鐘」
 */
(function (root) {
  'use strict';

  const TW = 8 * 3600 * 1000;
  const minOfDay = t => { const d = new Date(t + TW); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const sum = a => a.reduce((s, x) => s + x, 0);
  const avg = a => a.length ? sum(a) / a.length : null;
  const pct = (a, b) => (a != null && b) ? (a / b - 1) * 100 : null;

  const T = { open: 540, w1: 545, pull: 555, k930: 570, k935: 575, gate: 580, group: 600 };

  // 5 分 K 的形狀：長紅 / 長黑 / 一般
  function candle(b) {
    if (!b) return null;
    const body = b.c - b.o, range = b.h - b.l;
    const big = range > 0 && Math.abs(body) >= range * 0.6 && Math.abs(body) / b.o >= 0.005;
    return body > 0 && big ? 'red' : body < 0 && big ? 'black' : 'flat';
  }

  // 富果的成交量單位可能是「股」或「張」：拿證交所即時累積量（張）比一比
  function volUnit(bars, misVolLots) {
    const s = sum(bars.map(b => b.v || 0));
    if (!misVolLots || !s) return 1;
    return s / misVolLots > 300 ? 1000 : 1;
  }

  // 均價線（VWAP）= Σ(典型價 × 量) ÷ Σ量
  function vwap(bars) {
    let pv = 0, v = 0;
    bars.forEach(b => { const w = b.v || 0; pv += (b.h + b.l + b.c) / 3 * w; v += w; });
    return v ? pv / v : null;
  }

  /*
   * 盤中 SOP 判讀
   * bars5      今天的 5 分 K（9:00 起）
   * o.prevClose 昨收
   * o.prevVolLots 昨天成交量（張）
   * o.indexPct 大盤 9:40 的漲跌幅（%），沒有就用現在的
   * o.misVolLots 證交所即時累積量（張），用來判斷富果量的單位
   * o.prevLimitUp 昨天有沒有漲停（有 → 一律不要買）
   * o.nowMin   現在是當天第幾分鐘（盤後或隔天看就傳 9999）
   * o.price    最新價
   */
  function analyze(bars5, o) {
    const r = judge(bars5, o);
    // 昨天漲停：不管走到哪一步都是「不要買」（已經破開盤低的維持「刪」）
    if (o.prevLimitUp && (r.verdict === 'wait' || r.verdict === 'skip')) {
      r.verdict = 'skip'; r.verdictText = '昨天漲停 → 不要買';
      r.plan = { state: 'off', text: '昨天漲停，今天容易被隔日沖倒貨 → 不要買' };
    }
    return r;
  }
  function judge(bars5, o) {
    const at = m => bars5.find(b => minOfDay(b.t) === m);
    const between = (a, z) => bars5.filter(b => { const m = minOfDay(b.t); return m >= a && m < z; });
    const now = o.nowMin == null ? 9999 : o.nowMin;
    const done = m => now >= m;             // 這個時間點之前的 K 棒都收完了
    const y = o.prevClose;
    const unit = volUnit(bars5, o.misVolLots);
    const r = { steps: [], verdict: 'wait', verdictText: '等待開盤', flags: [] };
    const price = o.price != null ? o.price : (bars5.length ? bars5[bars5.length - 1].c : null);
    r.price = price;
    r.pct = pct(price, y);
    r.vwap = vwap(bars5);
    if (!bars5.length || !y) {
      r.steps.push({ key: 'open', time: '9:00~9:05', title: '只看第一盤', state: 'todo', text: '還沒開盤或沒有資料' });
      return r;
    }

    // ① 第一盤
    const b0 = at(T.open) || bars5[0];
    r.open = b0.o; r.openPct = pct(b0.o, y); r.openLow = b0.l;
    const gapUp = r.openPct >= 3;
    if (gapUp) r.flags.push('開高 3%');
    if (o.prevLimitUp) r.flags.push('昨漲停：不要買');
    r.steps.push({
      key: 'open', time: '9:00~9:05', title: '只看第一盤，不動手',
      state: done(T.w1) ? 'done' : 'now',
      text: `開盤 ${fmt(b0.o)}（${sign(r.openPct)}）${gapUp ? '🚩 開高 3% 以上，先標記' : ''}；開盤低點 ${fmt(b0.l)}` +
        (o.prevLimitUp ? '　⚠ 昨天漲停，小心隔日沖倒貨：今天不要買' : ''),
    });
    r.plan = { state: 'wait', text: `還不能進場。先記住：跌破開盤低點 ${fmt(b0.l)} 就刪` };
    if (!done(T.w1)) { r.verdictText = '9:05 前不動手'; return r; }

    // ② 第一波情緒單
    const w1 = between(T.w1, T.pull);
    const w1High = Math.max(...between(T.open, T.pull).map(b => b.h));
    const w1Vol = avg(w1.map(b => b.v));
    r.steps.push({
      key: 'wave', time: '9:05~9:15', title: '等第一波情緒單',
      state: done(T.pull) ? 'done' : 'now',
      text: `第一波最高 ${fmt(w1High)}（${sign(pct(w1High, y))}）${w1.length > 1 && w1[w1.length - 1].v < w1[0].v ? '，衝高量縮' : ''}`,
    });

    // 破開盤低 = 刪（任何時候）
    const after = bars5.filter(b => minOfDay(b.t) >= T.w1);
    const brokeAt = after.find(b => b.l < r.openLow);
    if (brokeAt) {
      r.brokeOpenLow = true;
      r.steps.push({ key: 'broke', time: hm(minOfDay(brokeAt.t)), title: '跌破開盤低點', state: 'bad', text: `${hm(minOfDay(brokeAt.t))} 跌破開盤低 ${fmt(r.openLow)} → 刪自選` });
    }
    if (brokeAt) r.plan = { state: 'off', text: '跌破開盤低點 → 今天這檔不進場' };
    if (!done(T.pull)) { r.verdictText = brokeAt ? '破開盤低 → 刪' : '觀察第一波，還不動手'; r.verdict = brokeAt ? 'drop' : 'wait'; return r; }

    // ③ 第一次拉回
    const pull = between(T.pull, T.k930);
    const pullLow = pull.length ? Math.min(...pull.map(b => b.l)) : null;
    const pullVol = avg(pull.map(b => b.v));
    const shrink = pullVol != null && w1Vol != null && pullVol < w1Vol;
    r.pullLow = pullLow; r.high930 = Math.max(...between(T.open, T.k930).map(b => b.h));
    r.pullShrink = shrink;
    r.steps.push({
      key: 'pull', time: '9:15~9:30', title: '第一次拉回',
      state: !done(T.k930) ? 'now' : shrink ? 'good' : 'bad',
      text: pull.length
        ? `最高 ${sign(pct(w1High, y))} → 拉回到 ${sign(pct(pullLow, y))}；拉回量是第一波的 ${(pullVol / w1Vol).toFixed(1)} 倍 → ${shrink ? '量縮，等進場' : '量增，刪自選'}`
        : '等拉回',
    });
    if (!brokeAt) r.plan = { state: 'wait', text: `等 9:30 那根 K 棒表態才有進場價。預估停損 = 拉回低點 ${fmt(pullLow)}` };
    if (!done(T.k930)) { r.verdictText = brokeAt ? '破開盤低 → 刪' : '看拉回量'; r.verdict = brokeAt ? 'drop' : 'wait'; return r; }

    // ④ 9:30 那根 5 分 K 表態
    const k = at(T.k930);
    const prevVol = avg(between(T.open, T.k930).map(b => b.v));
    const shape = candle(k);
    const volX = k && prevVol ? k.v / prevVol : null;
    const morningLow = Math.min(...between(T.open, T.k930).map(b => b.l));
    let call = 'skip';
    if (k && shape === 'red' && volX >= 1.5) call = 'long';
    else if (k && shape === 'black' && k.c < morningLow) call = 'short';
    r.k930 = k; r.k930Shape = shape; r.k930VolX = volX; r.call = call;
    r.steps.push({
      key: 'k930', time: '9:30~9:35', title: '等 5 分 K 表態',
      state: !done(T.k935) ? 'now' : call === 'skip' ? 'bad' : 'good',
      text: !k ? '等 9:30 這根 K 棒'
        : `${shape === 'red' ? '長紅' : shape === 'black' ? '長黑' : '小紅小黑'}，量是前面平均的 ${volX ? volX.toFixed(1) : '—'} 倍` +
          (done(T.k935) ? ` → ${call === 'long' ? (o.prevLimitUp ? '有做多訊號，但昨天漲停，不要買' : '做多訊號') : call === 'short' ? '長黑破低，做空訊號' : '沒訊號，跳過'}` : '（還沒收完）'),
    });
    if (!done(T.k935)) { r.verdictText = brokeAt ? '破開盤低 → 刪' : '等 9:30 K 棒收完'; r.verdict = brokeAt ? 'drop' : 'wait'; return r; }
    if (!brokeAt && call !== 'skip') {
      r.plan = { state: 'ready', ...makePlan(call, k, call === 'long' ? pullLow : k.h, r.high930, price, r.vwap, now) };
      r.plan.text = '9:40 三關都過才下單';
    }

    // ⑤ 9:35~9:40 過三關
    const k2 = at(T.k935);
    const cumLots = sum(between(T.open, T.gate).map(b => b.v)) / unit;
    const volPct = o.prevVolLots ? cumLots / o.prevVolLots * 100 : null;
    const selfPct = k2 ? pct(k2.c, y) : r.pct;
    const strong = o.indexPct != null && selfPct != null && selfPct > o.indexPct;
    const k2Shrink = k2 && k ? k2.v < k.v : false;
    r.gates = { vol: volPct != null && volPct > 40, strong, shrink: k2Shrink };
    const g = r.gates;
    r.steps.push({
      key: 'gate', time: '9:35~9:40', title: '過三關才進場',
      state: !done(T.gate) ? 'now' : (g.vol && g.strong && g.shrink) ? 'good' : 'bad',
      text: [
        `${g.vol ? '✅' : '❌'} 量 > 昨量 40%（目前 ${volPct == null ? '—' : volPct.toFixed(0) + '%'}）`,
        `${g.strong ? '✅' : '❌'} 自己強（${sign(selfPct)} vs 大盤 ${o.indexPct == null ? '—' : sign(o.indexPct)}）`,
        `${g.shrink ? '✅' : '❌'} 這根量縮`,
      ].join('　'),
    });
    if (!done(T.gate)) { r.verdictText = brokeAt ? '破開盤低 → 刪' : '9:40 才進場'; r.verdict = brokeAt ? 'drop' : 'wait'; return r; }

    const allPass = g.vol && g.strong && g.shrink;
    if (brokeAt && minOfDay(brokeAt.t) < T.gate) { r.verdict = 'drop'; r.verdictText = '破開盤低 → 刪'; }
    else if (call === 'long' && allPass && shrink && !o.prevLimitUp) {
      r.verdict = 'long'; r.verdictText = '可做多';
      r.stop = pullLow; r.target = k.h;
      r.plan = { state: 'go', ...makePlan('long', k, pullLow, r.high930, price, r.vwap, now) };
      r.steps[r.steps.length - 1].text = `進場 ${fmt(r.plan.entryLo)}~${fmt(r.plan.entryHi)}／停損 ${fmt(pullLow)}（拉回低點）／停利 ${fmt(r.plan.t1)} 先賣一半、${fmt(r.plan.t2)} 全出`;
      r.steps.push({ key: 'plan', time: '進場後', title: '停損停利', state: 'good', text: `停損 ${fmt(pullLow)}（拉回低點）／停利看 ${fmt(k.h)}（9:30 那根 K 棒高點，到了先賣一半）` });
    } else if (call === 'short' && !strong) {
      r.verdict = 'short'; r.verdictText = '可做空（要有當沖資格）';
      r.stop = k.h; r.target = null;
      r.plan = { state: 'go', ...makePlan('short', k, k.h, r.high930, price, r.vwap, now) };
      r.steps.push({ key: 'plan', time: '進場後', title: '停損', state: 'good', text: `停損 ${fmt(k.h)}（9:30 長黑高點）；跌破均價線之下才續抱` });
    } else {
      r.verdict = 'skip'; r.verdictText = '沒過關 → 跳過';
    }

    if (r.verdict === 'drop' || r.verdict === 'skip') r.plan = { state: 'off', text: '今天這檔不進場' };
    if (r.plan && r.plan.state === 'go' && price != null && (r.plan.side === 'long' ? price < r.plan.stop : price > r.plan.stop)) {
      r.plan.state = 'exit'; r.plan.exitWhy = '已碰到停損價，出場'; r.verdictText += '（已碰停損，出場）';
    }

    // ⑥ 10:00 後：守均價線
    if (done(T.group)) {
      const vw = r.vwap;
      if (r.verdict === 'long' || r.verdict === 'short') {
        const hold = r.verdict === 'long' ? price >= vw : price <= vw;
        r.steps.push({ key: 'vwap', time: '10:00 後', title: '守均價線', state: hold ? 'good' : 'bad', text: `均價線 ${fmt(vw)}，現價 ${fmt(price)} → ${hold ? '站穩，抱' : '破了，出'}` });
        if (!hold) { r.verdictText += '（已破均價線，出場）'; if (r.plan) r.plan.state = 'exit'; }
      } else {
        r.steps.push({ key: 'vwap', time: '10:00 後', title: '沒進場', state: 'bad', text: '今天別追' });
        r.plan = { state: 'off', text: '10:00 後沒進場 → 今天別追' };
        r.verdictText = r.verdict === 'drop' ? '破開盤低 → 刪，今天別追' : '沒進場 → 今天別追';
      }
    }
    return r;
  }

  /*
   * 進場計畫：把 SOP 換成明確的價格
   *   做多：進場區 = 9:30 那根 K 棒「收盤價 ~ 高點」（超過高點 1% 就不追）
   *         停損 = 9:15~9:30 拉回低點；停利 1 = 9:30 前高點（太近就用 1 倍風險）、停利 2 = 2 倍風險
   *   做空：進場區 = 9:30 長黑「低點 ~ 收盤價」，停損 = 那根的高點
   *   10:00 後：停損上移到均價線（跌破均價線就出）
   */
  function makePlan(side, k, stop, high930, price, vwap, nowMin) {
    const long = side === 'long';
    const lo = long ? k.c : k.l, hi = long ? k.h : k.c;
    const entry = (lo + hi) / 2;
    const risk = Math.abs(entry - stop);
    const p = { side, entryLo: lo, entryHi: hi, stop, risk, riskPct: risk / entry * 100 };
    p.t1 = long ? (high930 > hi * 1.003 ? high930 : entry + risk) : entry - risk;
    p.t2 = long ? entry + 2 * risk : entry - 2 * risk;
    p.notes = [];
    if (p.riskPct > 3) p.notes.push(`停損距離 ${p.riskPct.toFixed(1)}%，太遠：部位減半或放棄`);
    if (price != null && (long ? price > hi * 1.01 : price < lo * 0.99)) p.notes.push('現價已經離開進場區，不追');
    if (nowMin >= 600 && vwap != null) { p.trail = vwap; p.notes.push(`10:00 後停損上移到均價線 ${fmt(vwap)}`); }
    return p;
  }

  /*
   * 9:15~10:00 即時進場訊號（只做多）：這段時間任何一根 5 分 K 收完，只要符合下面任一條件，就直接給進場價、停損、停利
   *   A. 拉回量縮後轉強：前 3 根拉回、量比第一波（9:05~9:15）小，這根紅 K 收盤突破前一根高點、收在均價線上
   *      進場區 = 前一根高點 ~ 這根收盤，停損 = 拉回最低點
   *   B. 突破當日高點帶量：紅 K 收盤突破之前的當日最高價、量 ≥ 前面平均 1.5 倍、收在均價線上
   *      進場區 = 突破的那個高點 ~ 這根收盤，停損 = 這根 K 棒低點
   *   C. 回測均價線站穩：前 3 根內碰到均價線（0.3% 內），這根紅 K 收在均價線上、量 ≥ 平均
   *      進場區 = 均價線 ~ 這根收盤，停損 = 回測那幾根的最低點
   *   一律不做：已經跌破開盤低點（SOP：破了就刪）、昨天漲停、接近漲停（+9.5%）
   *   停利 1 = 1 倍風險（先賣一半），停利 2 = 2 倍風險；訊號只算最近 3 根（15 分鐘）內的；跌破停損就失效；超過進場區 1% 不追
   */
  function anytime(bars5, o) {
    const now = o.nowMin == null ? 9999 : o.nowMin;
    const closed = bars5.filter(b => minOfDay(b.t) + 5 <= now);
    if (closed.length < 4 || !o.prevClose || o.prevLimitUp) return null;   // 昨天漲停：不給買進訊號
    const vws = closed.map((_, i) => vwap(closed.slice(0, i + 1)));
    const b0 = closed[0], openLow = b0.l;
    const w1 = closed.filter(x => { const m = minOfDay(x.t); return m >= T.w1 && m < T.pull; });
    const w1Vol = avg(w1.map(x => x.v));
    let sig = null;
    for (let i = 1; i < closed.length; i++) {
      const m = minOfDay(closed[i].t);
      if (closed[i].l < openLow) return null;               // 破開盤低 = 刪，今天不再給訊號
      if (m < T.pull || m >= T.group) continue;              // 只看 9:15~10:00 之間收完的 K 棒
      const b = closed[i], before = closed.slice(0, i), prev = closed[i - 1];
      const avgV = avg(before.slice(-6).map(x => x.v));
      const dayHi = Math.max(...before.map(x => x.h));
      const vw = vws[i];
      if (!(b.c > b.o) || b.c < vw || b.c >= o.prevClose * 1.095) continue;
      const back = closed.slice(Math.max(1, i - 3), i);
      const backLow = Math.min(...back.map(x => x.l));
      if (b.c > dayHi && b.v >= avgV * 1.5) {
        sig = { type: 'breakout', name: '突破當日高點帶量', i, bar: b, lo: dayHi, hi: b.c, stop: b.l };
      } else if (back.length && backLow < dayHi && w1Vol && avg(back.map(x => x.v)) < w1Vol && b.c > prev.h) {
        sig = { type: 'pullback', name: '拉回量縮後轉強', i, bar: b, lo: prev.h, hi: b.c, stop: Math.min(backLow, b.l) };
      } else if (back.some(x => x.l <= vws[closed.indexOf(x)] * 1.003) && b.v >= avgV) {
        sig = { type: 'vwap', name: '回測均價線站穩', i, bar: b, lo: Math.max(vw, b.l), hi: b.c, stop: Math.min(b.l, backLow) };
      }
    }
    if (!sig) return null;
    if (sig.lo > sig.hi) sig.lo = sig.hi;
    const entry = (sig.lo + sig.hi) / 2;
    const risk = entry - sig.stop;
    if (!(risk > 0)) return null;
    const price = o.price != null ? o.price : closed[closed.length - 1].c;
    const ago = closed.length - 1 - sig.i;
    const p = {
      side: 'long', kind: sig.type, name: sig.name, at: hm(minOfDay(sig.bar.t) + 5),
      entryLo: sig.lo, entryHi: sig.hi, stop: sig.stop, risk, riskPct: risk / entry * 100,
      t1: entry + risk, t2: entry + 2 * risk, notes: [],
    };
    if (p.riskPct > 3) p.notes.push(`停損距離 ${p.riskPct.toFixed(1)}%，太遠：部位減半或放棄`);
    if (price < p.stop) { p.state = 'exit'; p.exitWhy = '已跌破停損，訊號失效'; }
    else if (now >= T.group) { p.state = 'off'; p.text = `${p.at} 出過訊號；10:00 後不開新單，已進場的守停損和均價線`; }
    else if (ago > 2) { p.state = 'off'; p.text = `${p.at} 的訊號已經過了 15 分鐘，等下一次`; }
    else if (price > sig.hi * 1.01) { p.state = 'ready'; p.notes.push('現價已經離開進場區，不追，等拉回進場區'); }
    else p.state = 'go';
    return p;
  }

  /*
   * 隔日衝：今天尾盤可不可以買、明天怎麼賣（初版規則）
   */
  function overnight(bars5, o) {
    if (!bars5.length || !o.prevClose) return null;
    const price = o.price != null ? o.price : bars5[bars5.length - 1].c;
    const hi = Math.max(...bars5.map(b => b.h));
    const vw = vwap(bars5);
    const g = pct(price, o.prevClose);
    const checks = {
      gain: g >= 3 && g < 9.5,
      nearHigh: price >= hi * 0.99,
      aboveVwap: vw != null && price >= vw,
      notPrevLimit: !o.prevLimitUp,
    };
    const ok = checks.gain && checks.nearHigh && checks.aboveVwap && checks.notPrevLimit;
    return {
      price, pct: g, dayHigh: hi, vwap: vw, checks, ok,
      stop: vw, target: price * 1.03,
      limitUp: g >= 9.5,
    };
  }

  /*
   * 盤前：前一個交易日的 5 分 K 摘要（9:30 那根長紅還是長黑、比量、上影線壓力）
   * dayBars 那一天的 5 分 K；prevDaysVol 之前幾天的日成交量（同單位）
   */
  function prevDaySummary(dayBars, prevDaysVol) {
    if (!dayBars || !dayBars.length) return null;
    const at = m => dayBars.find(b => minOfDay(b.t) === m);
    const k = at(T.k930);
    const before = dayBars.filter(b => minOfDay(b.t) < T.k930);
    const pv = avg(before.map(b => b.v));
    const dayVol = sum(dayBars.map(b => b.v || 0));
    const hi = Math.max(...dayBars.map(b => b.h));
    const close = dayBars[dayBars.length - 1].c;
    const avgPrev = avg(prevDaysVol || []);
    return {
      k930Shape: candle(k), k930VolX: k && pv ? k.v / pv : null,
      volSurge: avgPrev ? dayVol / avgPrev : null,
      upperShadowPct: close ? (hi / close - 1) * 100 : null,
      dayHigh: hi, close, dayVol,
    };
  }

  // 現在是 SOP 的哪一段
  function phase(nowMin, dow) {
    if (dow === 0 || dow === 6) return { key: 'off', text: '今天休市。可以先整理下週要看的名單。' };
    const P = [
      [0, 510, 'pre', '盤前：8:30 掃昨天漲幅前 20 名（漲停 → 隔日沖、漲 5% 以上 → 小心有人倒貨、量暴增 → 有大人）'],
      [510, 525, 'scan', '8:30 掃漲幅前 20 名，挑出今天要看的自選'],
      [525, 530, 'mood', '8:45 看兩樣：台指期夜盤、美股昨晚收盤，抓情緒底色'],
      [530, 540, 'k930y', '8:50 看昨天 9:30 那根：長紅還是長黑、比量、看壓力'],
      [540, 545, 'open', '9:00~9:05 只看第一盤，不動手。開高 3% 先標記'],
      [545, 555, 'wave', '9:05~9:15 等第一波情緒單，衝高量縮先觀察'],
      [555, 570, 'pull', '9:15~9:30 第一次拉回：量縮 → 等進場、量增 → 刪自選、破開盤低 = 刪'],
      [570, 575, 'k930', '9:30~9:35 等 5 分 K 表態：長紅量 1.5 倍 → 做多；長黑破低 → 做空；沒訊號 → 跳過'],
      [575, 580, 'gate', '9:35~9:40 過三關才進場：量 > 40%、自己強、量縮'],
      [580, 600, 'group', '9:40~10:00 看族群：同族群一起動 → 可抱到 10:30；散戶盤 → 有賺就跑'],
      [600, 780, 'vwap', '10:00 之後只做兩件事：守均價線（跌破就出）、沒進場 → 今天別追'],
      [780, 810, 'night', '13:00~13:30 隔日衝：挑收在高點、站上均價線的強勢股，尾盤再決定'],
      [810, 840, 'review', '13:30~14:00 收盤後復盤 5 分鐘：拉回量？9:30 K 棒結果？漲幅前 20 名有沒有族群性？'],
      [840, 1440, 'after', '收盤了。明天開盤默念：9:05 前不動手・9:15 看拉回量・9:30 等 K 棒表態・9:40 才進場・破了開盤低點就刪'],
    ];
    const hit = P.find(p => nowMin >= p[0] && nowMin < p[1]);
    const nxt = P.find(p => p[0] === hit[1]);
    return { key: hit[2], text: hit[3], end: hit[1], next: nxt ? nxt[3].split('：')[0] : null };
  }

  function fmt(v) {
    if (v == null || !isFinite(v)) return '—';
    const t = v < 10 ? 0.01 : v < 50 ? 0.05 : v < 100 ? 0.1 : v < 500 ? 0.5 : v < 1000 ? 1 : 5;
    return String(Math.round(Math.round(v / t) * t * 100) / 100);
  }
  function sign(p) { return p == null || !isFinite(p) ? '—' : (p >= 0 ? '+' : '') + p.toFixed(1) + '%'; }

  const api = { analyze, anytime, overnight, prevDaySummary, phase, candle, vwap, minOfDay, fmt, sign, T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DT = api;
})(typeof window !== 'undefined' ? window : this);
