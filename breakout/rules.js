/*
 * 突破拉回單：訊號、掛單、逐日記帳、成績（只負責「算」，網頁和 GitHub 的程式共用這一份）
 * ------------------------------------------------------------
 * 規則＝2026-12-31 回測的「掛單型 K」，一個參數都沒有改：
 *   （2026-12-31 用 2019～2026 抽 400 檔、2,325 筆訊號逐筆比對，跟回測程式全部對上；正式版另外取到掛得出去的價位）
 *   股票池：20 日平均成交金額 ≥ 2,000 萬、股價 ≥ 10 元、最近 250 個交易日至少成交 200 天
 *   突破：收盤（含息還原）高過前 250 個交易日所有收盤，而且成交股數 ≥ 前 20 天平均的 2 倍
 *   大盤：突破當天，加權「含息報酬指數」要在自己的 200 日均線上，才算買單；不然只記在觀察組
 *   買價＝突破日收盤 − 0.5 × 震幅（震幅＝ATR14，最近 14 天平均一天的高低差），掛 10 個交易日，沒買到就作廢，不追
 *   下車價＝買價 − 3 × 震幅；目標價＝買價 ＋ 6 × 震幅（賺賠比 2:1）；買到後第 60 個交易日還沒到就收盤賣
 * 記帳（全部往不利的方向算）：
 *   最低價碰到買價才算買到，開盤更低就用開盤價，下車和目標一起往下移同樣的距離（只在買到那一刻移一次，之後不再改）；同一天碰到下車和目標算下車；買到當天除非是開盤就買到，不算到目標
 *   跳空跌破用開盤價賣；整天鎖跌停賣不掉就順延。手續費 0.1425%×2、證交稅 0.3%、市價單另扣 0.1% 價差
 * 規則一改，前後的成績就不能混在一起：要改請換 VERSION，重新累積。
 */
(function (root) {
  'use strict';
  const TT = typeof module !== 'undefined' && module.exports ? require('../tt.js') : root.TT;
  const VERSION = 'k1';
  const RULE = { look: 250, minDays: 200, minValue: 2e7, minPrice: 10, volX: 2, volDays: 20, atr: 14, atrMin: 10, below: 0.5, stop: 3, target: 6, wait: 10, hold: 60, maDays: 200, risk: 0.25, lock: 0.095 };
  const COST = { buy: 0.001425, sell: 0.004425, slip: 0.001 };
  // 回測成績（/breakout-vs-pullback 報告，買到的逐筆），給網頁對照用
  const HIST = [{ label: '2019～2026', hit: 35.6, need: 30.1, avg: 1.59 }, { label: '2007～2018', hit: 31.9, need: 29.3, avg: 0.35 }];
  const TW = 8 * 3600e3, DAY = 86400000;
  const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
  const r2 = x => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
  const r4 = x => Math.round(x * 1e4) / 1e4;
  const down = p => { const t = TT.tick(p); return r2(Math.floor(p / t + 1e-6) * t); };
  const up = p => { const t = TT.tick(p); return r2(Math.ceil(p / t - 1e-6) * t); };
  // 掛得出去的價位：買價往下取（比較難買到）、下車和目標往上取（比較早下車、比較難到目標）
  const levels = (buy, atr) => ({ buy, stop: up(buy - RULE.stop * atr), target: up(buy + RULE.target * atr) });

  // 把一檔的日 K 對齊交易日曆：沒成交的日子 b = null，cf 沿用前一天的還原收盤
  function align(bars, cal) {
    const by = new Map(bars.filter(b => b.val > 0).map(b => [b.t, b])), b = cal.map(t => by.get(t) || null), cf = [];
    let last = NaN;
    for (const x of b) { if (x) last = x.c; cf.push(last); }
    const n = [0], val = [0], sh = [0];
    b.forEach((x, i) => { n.push(n[i] + (x ? 1 : 0)); val.push(val[i] + (x ? x.val : 0)); sh.push(sh[i] + (x ? x.val / x.raw : 0)); });
    return { b, cf, n, val, sh };
  }

  // 股票池：流動性、股價、上市夠久
  function inPool(a, i) {
    const x = a.b[i], R = RULE;
    return !!x && i >= R.look && x.raw >= R.minPrice && (a.val[i + 1] - a.val[i - 19]) / 20 >= R.minValue && a.n[i + 1] - a.n[i + 1 - R.look] >= R.minDays;
  }
  // 第 i 天收盤後有沒有突破訊號。只看第 i 天以前的資料
  function signal(a, i) {
    const x = a.b[i], R = RULE;
    if (!inPool(a, i)) return null;
    const avg = (a.sh[i] - a.sh[i - R.volDays]) / R.volDays, volX = avg > 0 ? x.val / x.raw / avg : 0;
    if (!(volX >= R.volX)) return null;
    for (let k = i - R.look; k < i; k++) if (!(x.c > a.cf[k])) return null;      // 前 250 天有缺（上市不滿一年）也不算
    let s = 0, m = 0;
    for (let k = i - R.atr + 1; k <= i; k++) {
      const d = a.b[k], pc = a.cf[k - 1];
      if (d) { s += Math.max(d.h, pc) - Math.min(d.l, pc); m++; }
    }
    if (m < R.atrMin) return null;
    return { volX: r2(volX), atr: s / m * (x.raw / x.c) };      // 震幅換回看盤軟體上的原始價格
  }

  // 開一張單（價位在突破當天就定死）
  function order(s, bar, sig, gate) {
    const close = r2(bar.raw), v = levels(down(close - RULE.below * sig.atr), sig.atr);
    return v.stop > 0 ? { id: ymd(bar.t) + '-' + s.code, date: ymd(bar.t), code: s.code, name: s.name, mkt: s.mkt, gate, close, atr: r4(sig.atr), volX: sig.volX, ...v } : null;
  }

  /*
   * 記帳到目前為止。cal = 已收盤的交易日；i0 = 突破那天在 cal 的位置
   * 除權息：全部換成還原價比較，所以不會被除息誤判；adj 是「現在的價格 ÷ 開單時的價格」，網頁用它換算目前要掛的價位
   * 回傳 status：wait 等成交、nofill 沒買到、open 抱著、target 到目標、stop 下車、time 滿 60 天、check 價格要人工核對
   */
  function track(o, a, i0, bars) {
    const N = a.b.length, b0 = a.b[i0], C = COST;
    if (!b0) return { status: 'check', why: '找不到突破那天的日線' };
    const jump = ((bars && bars.jumps) || []).filter(x => x.t > b0.t).pop();
    const k = b0.c / o.close, lim = o.buy * k, eps = 1e-6;      // k：開單時的價格 → 還原價
    let e = -1, p = 0, atOpen = false, i;
    const g = () => { const L = a.b[Math.min(i, N - 1)] || a.b.slice(0, i + 1).filter(Boolean).pop(), f = L.raw / L.c * k; return Math.abs(f - 1) < 1e-3 ? 1 : r4(f); };
    const bad = j => (jump && jump.t <= j ? { status: 'check', why: `${ymd(jump.t)} 股價接不起來，可能是減資或分割，要人工核對` } : null);
    for (i = i0 + 1; i < N && i <= i0 + RULE.wait; i++) {
      const b = a.b[i];
      if (!b) continue;
      if (bad(b.t)) return bad(b.t);
      if (b.fromMeta) { i--; break; }                       // 補回來的日 K 沒有真正的開盤價，等資料補齊再算
      if (b.o <= lim * (1 + eps)) { e = i; p = b.o; atOpen = true; break; }
      if (b.l <= lim * (1 + eps)) { e = i; p = lim; break; }
    }
    if (e < 0) {
      if (i > i0 + RULE.wait) return { status: 'nofill', endDate: null };
      i = N - 1;
      return { status: 'wait', left: RULE.wait - (N - 1 - i0), adj: g() };
    }
    const entry = r2(p / k), v = p < lim ? levels(entry, o.atr) : o, st = v.stop * k, tg = v.target * k;
    const cost = p * (1 + C.buy + (atOpen ? C.slip : 0)), net = x => r2((x * (1 - C.sell) / cost - 1) * 100);
    const base = { entryDate: ymd(a.b[e].t), entry, stop: v.stop, target: v.target };
    const end = (status, j, x) => ({ status, ...base, exitDate: ymd(a.b[j].t), exit: r2(x / k), day: j - e + 1, ret: net(x) });
    let sell = false;
    for (i = e; i < N; i++) {
      const b = a.b[i], first = i === e, late = i - e + 1 >= RULE.hold;
      if (!b) { if (late) sell = true; continue; }
      if (bad(b.t)) return { ...base, ...bad(b.t) };
      if (b.fromMeta) break;
      const dn = b.o / a.cf[i - 1] - 1 <= -RULE.lock, locked = dn && b.h <= b.o * 1.0001;
      if (!first && sell && !dn) return end('time', i, b.o * (1 - C.slip));
      if (!first && b.o <= st * (1 + eps) && !locked) return end('stop', i, b.o * (1 - C.slip));
      if (!first && b.o >= tg * (1 - eps)) return end('target', i, b.o);
      if (b.l <= st * (1 + eps) && !locked) return end('stop', i, st * (1 - C.slip));
      if (b.h >= tg * (1 - eps) && (atOpen || !first)) return end('target', i, tg);
      if (late) { if (!sell && !dn) return end('time', i, b.c * (1 - C.slip)); sell = true; }
    }
    i = Math.min(i, N) - 1;
    return { status: 'open', ...base, day: i - e + 1, last: r2(a.cf[i] / k), ret: net(a.cf[i]), adj: g() };
  }

  // 大盤開關。tr = { 日期: 含息報酬指數 }，days = 到當天為止的交易日（由舊到新）
  // 當天沒有數字、或 200 天裡缺超過 2 天，回傳 null（不知道），不會當成過關
  function gate(tr, days) {
    const w = days.slice(-RULE.maDays), d = w[w.length - 1], L = Object.keys(tr).filter(x => x <= d && tr[x] > 0).sort().slice(-RULE.maDays).map(x => tr[x]);
    if (w.length < RULE.maDays || L.length < RULE.maDays || !(tr[d] > 0) || w.filter(x => !(tr[x] > 0)).length > 2) return null;
    const ma = L.reduce((s, x) => s + x, 0) / L.length, x = L[L.length - 1];
    return { on: x > ma, tr: r2(x), ma: r2(ma), gap: r2((x / ma - 1) * 100) };
  }

  const mean = L => (L.length ? L.reduce((s, x) => s + x, 0) / L.length : null);
  // 成績：開盤前就算好的單才算；買到而且已經結束的，賺的賠的都算
  function stats(orders) {
    const O = orders.filter(o => !o.late), T = O.map(o => o.track || {}), D = T.filter(t => ['target', 'stop', 'time'].includes(t.status)), hit = D.filter(t => t.status === 'target');
    const w = mean(hit.map(t => t.ret)), l = mean(D.filter(t => t.status !== 'target').map(t => t.ret));
    return {
      n: D.length, hit: D.length ? hit.length / D.length * 100 : null, avg: mean(D.map(t => t.ret)), win: D.length ? D.filter(t => t.ret > 0).length / D.length * 100 : null,
      need: w > 0 && l < 0 ? -l / (w - l) * 100 : null, target: hit.length, stop: D.filter(t => t.status === 'stop').length, time: D.filter(t => t.status === 'time').length,
      nofill: T.filter(t => t.status === 'nofill').length, open: T.filter(t => t.status === 'open').length, wait: T.filter(t => t.status === 'wait').length, check: T.filter(t => t.status === 'check').length, late: orders.length - O.length,
    };
  }
  // 一筆最多賠總資金 0.25% 時，這檔最多用總資金的幾 %（只跟下車距離有關，不需要知道資金多少）
  const maxPct = o => Math.min(10, RULE.risk / (1 - o.stop / o.buy));

  const api = { VERSION, RULE, HIST, ymd, DAY, align, inPool, signal, order, track, gate, stats, maxPct, levels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BREAKOUT = api;
})(typeof window !== 'undefined' ? window : this);
