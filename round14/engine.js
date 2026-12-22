/*
 * 第十四輪用的引擎：複製自 round13/engine.js，只加兩個可選功能：終止買賣的處理（X.term）、等權重（eqW）。不開時結果完全相同。
 * 第十三輪用的引擎：複製自 round12/engine.js，只加「可選」功能（排序、額外折減、最低手續費、每日明細）。
 * 不開選項時，每日淨值必須和第十二輪完全相同（supplement.js 會逐日核對）。
 * ---- 以下為第十二輪原說明 ----
 * 第十二輪：逐日帳戶引擎（修正「沒買到的訊號會鎖住同一檔」的錯誤）
 * ------------------------------------------------------------
 * 舊版：先替每檔股票排好不重疊的交易，再檢查濾網、位子、現金 → 沒買到也當作抱著，後面的訊號被略過
 * 新版：每天照帳戶「實際」狀態決定。只有真的成交才有持倉；沒成交不占位子過夜，也不影響下一個訊號
 *
 * 每個交易日的順序：
 *   開盤 ① 送出昨天收盤決定的買單（用昨天收盤後的現金和空位；今天開盤才賣的錢不能用）
 *        ② 執行待賣單（賣不掉就留著，明天再賣）
 *   收盤 ③ 檢查出場條件 ④ 用收盤價算淨值 ⑤ 掃描今天的訊號，排成明天的買單
 * 價格一律用還原價（含股利）算報酬；股數用原始價換算
 */
'use strict';
const FEE = 0.001425, TAX = 0.003, SLIP = 0.001;

const REASONS = ['資料不足', '不在股票池', '大盤日線空', '沒有比大盤強', 'EMA20未高於EMA60', '已持有', '額滿', '資金不足', '開盤超過限價', '開盤無法成交', '成交'];

// 跌停鎖住：整天都在跌停價，沒有打開過（2015-06-01 起 10%，之前 7%）
const LIM10 = Date.UTC(2015, 5, 1) - 8 * 3600e3;
function lockedDown(B, k) {
  if (k < 1) return false;
  const b = B[k], lim = b.t >= LIM10 ? 0.10 : 0.07;
  return b.h <= b.l * 1.0001 && b.c / B[k - 1].c - 1 <= -(lim - 0.006);
}

/**
 * ctx: { cal:[t], sigs: Map(t → [{X,i,rs,why}]) }   why = null 表示通過全部濾網，否則是濾網淘汰原因
 * cfg: { capital, risk, maxPos, cap, init, trail|null, emaExit, maxDays, needEma,
 *        exitMode:'close'|'next', limitPct|null, sellHair, costMult, intShares, orderSlots,
 *        from, to, whitelist, ban, buyFill, sellFill, legacy }
 */
function simulate(ctx, cfg) {
  const c = { capital: 600000, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, trail: 3, emaExit: false, maxDays: 60, needEma: false,
    exitMode: 'next', limitPct: 0.03, sellHair: 0, costMult: 1, intShares: true, orderSlots: true, legacy: false, ...cfg };
  const fee = FEE * c.costMult, tax = TAX * c.costMult, slip = SLIP * c.costMult;
  const sSlip = c.extraHair > 0 ? slip + c.extraHair : c.sellHair > 0 ? c.sellHair : slip;      // 有額外折減時取代一般滑價，避免重複扣
  let cash = c.capital, eq = c.capital, seq = 0;
  const pos = [], trades = [], days = [], signals = [], checks = { maxGap: 0, negCash: 0 };
  let orders = [], dayCost = 0;
  const legacyQ = new Map();
  const cal = ctx.cal.filter(d => d >= c.from && d < c.to);
  const val = (p, k) => p.sh * p.rawP * p.X.bars[k].c / p.P;

  const buy = (o, d, ledger) => {     // 回傳結果字串
    const { X, i } = o, B = X.bars, e = X.idx.get(d);
    if (e == null || !(B[e].val > 0 || c.legacy)) return '開盤無法成交';
    const P = B[e].o, A = X.atr[i], gi = B[i].raw / B[i].c, ge = B[e].raw / B[e].c;
    if (c.limitPct != null && P > B[i].c * (1 + c.limitPct) * (1 + 1e-9)) return '開盤超過限價';
    const rawP = P * ge;
    let sh;
    if (c.legacy) {                   // 舊版算法：用開盤價算金額、可買小數股
      const want = Math.min(c.cap * eq, c.risk * eq / (c.init * A / P)), use = Math.min(want, cash);
      if (use < 0.25 * want || use <= 0) return '資金不足';
      sh = use / (rawP * (1 + slip) * (1 + fee));
    } else sh = o.sh;
    const frac = c.buyFill ? c.buyFill(o, d) : 1;
    sh = c.intShares && !c.legacy ? Math.floor(sh * frac) : sh * frac;
    if (!(sh > 0)) return '開盤無法成交';
    const gross = sh * rawP, sl = gross * slip, fe = Math.max((gross + sl) * fee, c.minFee || 0);
    cash -= gross + sl + fe;
    pos.push({ id: ++seq, X, i, e, P, rawP, A, sh, sh0: sh, ts: B[i].t, t: d, cost: gross + sl + fe, hiC: P, got: 0, fees: fe, tax: 0, slip: sl, fills: [], pend: null, lastK: e, lastV: gross, want: o.want || sh });
    ledger.bought++; ledger.cost += fe + sl;
    return '成交';
  };
  const sell = (p, k, d, price, why) => {    // price = 還原價
    const frac = c.sellFill ? c.sellFill(p, d) : 1;
    let q = p.sh * frac; if (c.intShares && !c.legacy) q = Math.floor(q);
    if (!(q > 0)) return false;
    const gross = q * p.rawP * price / p.P, sl = gross * sSlip, fe = Math.max((gross - sl) * fee, c.minFee || 0), tx = (gross - sl) * tax;
    const net = gross - sl - fe - tx;
    cash += net; p.got += net; p.fees += fe; p.tax += tx; p.slip += sl; p.sh -= q; p.fills.push({ d, q, price }); dayCost += fe + sl + tx;
    if (p.sh > 1e-9) return false;
    const B = p.X.bars;
    trades.push({ id: p.id, code: p.X.code, name: p.X.name, ts: p.ts, t: p.t, tSig: p.pend ? p.pend.t : d, tx: d, why: p.pend ? p.pend.why : why, P: p.P, A: p.A, xAdj: price, net: p.got, shares: p.sh0, rawIn: p.rawP, rawOut: price * B[k].raw / B[k].c,
      ret: p.got / p.cost - 1, pnl: p.got - p.cost, cost: p.cost, fees: p.fees, tax: p.tax, slip: p.slip, days: k - p.e + 1, i: p.i, emaBelow: !(p.X.E20[p.i] > p.X.E60[p.i]) });
    return true;
  };

  // 期初前一天的訊號也要能在第一天買（跟舊版一樣，以買進日判斷期間）
  const i0 = ctx.cal.indexOf(cal[0]);
  const scan = (d, heldAtClose) => {
    const L = ctx.sigs.get(d) || [], next = [];
    const cnt = { raw: 0, elig: 0, held: 0 };
    for (const s of L) {
      if (c.whitelist && !c.whitelist.has(s.X.code + '|' + s.i)) continue;
      if (c.ban && c.ban.has(s.X.code + '|' + s.i)) continue;
      cnt.raw++;
      let why = s.why;
      if (!why && c.needEma && !(s.X.E20[s.i] > s.X.E60[s.i])) why = 'EMA20未高於EMA60';
      if (!why && heldAtClose.has(s.X.code)) { why = '已持有'; cnt.held++; }
      if (why) { if (!c.light) signals.push({ d, X: s.X, i: s.i, r: why }); continue; }
      cnt.elig++;
      const g = { X: s.X, i: s.i, rs: s.rs, d };
      if (c.legacy) { const n = s.X.bars[s.i + 1]; if (n) { if (!legacyQ.has(n.t)) legacyQ.set(n.t, []); legacyQ.get(n.t).push(g); } }
      else next.push(g);
    }
    if (!c.legacy) orders = next;
    return cnt;
  };
  if (i0 > 0) scan(ctx.cal[i0 - 1], new Set());

  for (const d of cal) {
    const ledger = { bought: 0, sold: 0, cost: 0, reasons: {} }; dayCost = 0;
    // ① 買進
    if (c.legacy) { orders = legacyQ.get(d) || []; legacyQ.delete(d); }
    if (c.rnd) orders.forEach(o => { o.rs = c.rnd(); });      // 雜訊檢查：不照強度，隨機排順序
    if (c.rank) orders.forEach(o => { o.rk = c.rank(o.X, o.i); });
    orders.sort((a, b) => (c.rank ? b.rk - a.rk : b.rs - a.rs) || (a.X.code < b.X.code ? -1 : 1));
    const slots0 = c.maxPos - pos.length, cand = orders.length;
    if (c.onOrders && cand) c.onOrders(d, slots0, orders, eq);
    let rkNo = 0;
    let slots = c.maxPos - pos.length, avail = cash, ordered = 0;
    for (const o of orders) {
      let r; rkNo++;
      const B = o.X.bars, gi = B[o.i].raw / B[o.i].c;
      if (pos.some(p => p.X.code === o.X.code)) r = '已持有';
      else if (slots <= 0) r = '額滿';
      else if (c.legacy) { r = buy(o, d, ledger); if (r === '成交') slots--; }
      else {
        const lim = B[o.i].raw * (1 + (c.limitPct == null ? 0.1 : c.limitPct)), unit = lim * (1 + slip) * (1 + fee);
        const want = Math.floor(c.eqW ? c.eqW * eq / unit : Math.min(c.risk * eq / (c.init * o.X.atr[o.i] * gi), c.cap * eq / unit)), sh = Math.min(want, Math.floor(avail / unit));
        if (want < 1 || sh < 0.25 * want || sh < 1) r = '資金不足';
        else { o.sh = sh; o.want = want; ordered++; r = buy(o, d, ledger); if (c.orderSlots || r === '成交') { slots--; avail -= sh * unit; } }
      }
      ledger.reasons[r] = (ledger.reasons[r] || 0) + 1;
      if (!c.light) signals.push({ d: o.d, X: o.X, i: o.i, r, sh: r === '成交' ? pos[pos.length - 1].sh0 : 0, want: o.want, osh: o.sh, id: r === '成交' ? seq : null, od: d, rank: rkNo, cand, slots0, rs: o.rs });
    }
    // ②之前：終止買賣的股票，最後交易日後第 20 個交易日收到款項（價格＝最後收盤 × 可回收比例），在那之前一直占名額
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j], T = p.X.term; if (!T || d < T.pay) continue;
      const k = p.X.bars.length - 1, rec = c.recover != null ? c.recover : T.rec;
      p.pend = { t: p.X.bars[k].t, why: '終止買賣' };
      if (sell(p, k, d, p.X.bars[k].c * rec)) { trades[trades.length - 1].delay = p.delay || 0; pos.splice(j, 1); ledger.sold++; }
    }
    // ② 開盤賣出待賣單
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j]; if (!p.pend) continue;
      const k = p.X.idx.get(d); if (k == null || !(p.X.bars[k].val > 0) || lockedDown(p.X.bars, k)) { p.delay = (p.delay || 0) + 1; continue; }
      if (sell(p, k, d, p.X.bars[k].o)) { trades[trades.length - 1].delay = p.delay || 0; pos.splice(j, 1); ledger.sold++; }
    }
    // 開盤交易後的持股比例（給「依已知持股比例調整的大盤」用）
    let mvO = 0; if (!c.light) for (const p of pos) { const k = p.X.idx.get(d); mvO += k != null ? p.sh * p.rawP * p.X.bars[k].o / p.P : p.lastV; }
    const wOpen = c.light ? 0 : mvO / (cash + mvO);
    // ③ 收盤檢查出場
    const heldAtClose = new Set(pos.map(p => p.X.code));
    for (let j = pos.length - 1; j >= 0; j--) {
      const p = pos[j], k = p.X.idx.get(d);
      if (k == null || (p.pend && c.exitMode !== 'close')) continue;
      const b = p.X.bars[k];
      if (!p.pend) {
        p.hiC = Math.max(p.hiC, b.c);
        const stop0 = p.P - c.init * p.A, stop1 = c.trail != null ? p.hiC - c.trail * p.A : -Infinity;
        let why = null;
        if (b.c < Math.max(stop0, stop1)) why = stop1 > stop0 ? '移動停利停損' : '初始停損';
        else if (c.emaExit && k > p.e && p.X.E20[k] < p.X.E60[k]) why = 'EMA20低於EMA60';
        else if (k - p.e + 1 >= c.maxDays) why = '到期';
        if (!why) continue;
        p.pend = { t: d, why };
      }
      if (c.exitMode === 'close') {
        if (!c.legacy && lockedDown(p.X.bars, k)) { p.delay = (p.delay || 0) + 1; continue; }
        if (sell(p, k, d, b.c)) { trades[trades.length - 1].delay = p.delay || 0; pos.splice(j, 1); ledger.sold++; }
      }
    }
    // ④ 淨值（停牌沒有收盤價時沿用最後一個收盤價）
    let mv = 0;
    for (const p of pos) { const k = p.X.idx.get(d); if (k != null) p.lastK = k; p.lastV = val(p, p.lastK); mv += p.lastV; }
    eq = cash + mv;
    if (cash < -0.01) checks.negCash++;
    // ⑤ 掃描
    const cnt = scan(d, heldAtClose);
    if (c.onClose) for (const p of pos) c.onClose(d, p, p.lastK);
    days.push({ d, eq, cash, mv, n: pos.length, ...ledger, cost: ledger.cost + dayCost, wOpen, slots0, cand, raw: cnt.raw, elig: cnt.elig, heldSig: cnt.held, ordered });
  }
  // 對帳：期初資金 + 已實現損益 + 未平倉（已收 − 成本） + 市值 = 期末淨值
  const real = trades.reduce((s, t) => s + t.pnl, 0), openCF = pos.reduce((s, p) => s + p.got - p.cost, 0), mvEnd = pos.reduce((s, p) => s + p.lastV, 0);
  checks.reconcile = c.capital + real + openCF + mvEnd - eq;
  const open = pos.map(p => ({ id: p.id, code: p.X.code, name: p.X.name, ts: p.ts, t: p.t, i: p.i, P: p.P, A: p.A, shares: p.sh, rawIn: p.rawP, cost: p.cost, value: p.lastV, pnl: p.got + p.lastV - p.cost, ret: (p.got + p.lastV) / p.cost - 1, pend: p.pend && p.pend.why }));
  return { cfg: c, days, trades, open, signals, checks, eq, pending: orders.map(o => ({ d: o.d, X: o.X, i: o.i, rs: o.rs })) };
}

module.exports = { simulate, lockedDown, FEE, TAX, SLIP, REASONS };
