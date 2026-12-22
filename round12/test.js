/* 帳戶引擎最小測試：每例列預期、實際、是否通過 */
'use strict';
const fs = require('fs'), path = require('path');
const { simulate } = require('./engine.js');
const D0 = Date.UTC(2020, 0, 1) - 8 * 3600e3, DAY = 864e5, N = 30, cal = Array.from({ length: N }, (_, i) => D0 + i * DAY);
// 造股票：px[i] = 收盤（開盤預設等於前一天收盤）；ATR 固定
function stock(code, close, o = {}) {
  const bars = []; close.forEach((c, i) => { if (o.miss && o.miss.includes(i)) return; const op = (o.open && o.open[i]) || (i ? close[i - 1] : c); bars.push({ t: cal[i], o: op, c, h: (o.lock && o.lock.includes(i)) ? c : Math.max(op, c), l: (o.lock && o.lock.includes(i)) ? c : Math.min(op, c), val: 1e8, raw: c }); });
  if (o.lock) for (const i of o.lock) { const b = bars.find(x => x.t === cal[i]); b.o = b.c; }
  return { code, name: code, bars, idx: new Map(bars.map((b, i) => [b.t, i])), atr: bars.map(() => o.atr || 4), E20: bars.map(() => o.e20 || 2), E60: bars.map(() => 1) };
}
const flat = (v = 100) => Array(N).fill(v);
const sig = (...a) => { const m = new Map(); for (const [X, day, rs, why] of a) { const t = cal[day]; if (!m.has(t)) m.set(t, []); m.get(t).push({ X, i: X.idx.get(t), rs: rs || 0.1, why: why || null }); } return m; };
const base = { capital: 100000, risk: 0.02, maxPos: 1, cap: 0.5, init: 2.5, trail: 3, maxDays: 60, from: cal[1], to: cal[N - 1] + 1 };
const run = (sigs, o = {}) => simulate({ cal, sigs }, { ...base, ...o });
const got = (r, code, day) => (r.signals.find(s => s.X.code === code && s.d === cal[day]) || {}).r;
const T = [];
const t = (name, expect, actual) => T.push({ name, expect: JSON.stringify(expect), actual: JSON.stringify(actual), pass: JSON.stringify(expect) === JSON.stringify(actual) });

{ // 1 核心案例
  const a = flat(); for (let i = 6; i < N; i++) a[i] = 85;            // A 第 6 天跌破停損
  const A = stock('A', a), B = stock('B', flat());
  const s = sig([A, 2, 0.3], [B, 2, 0.2], [B, 10, 0.2]);
  const r = run(s);
  t('第一個訊號因額滿沒買，空出位子後同檔第二個訊號可以買', ['額滿', '成交'], [got(r, 'B', 2), got(r, 'B', 10)]);
  const L = require('./legacy.js'); B.trendSig = new Set([2, 10]);
  const pad = 420, mk = X => { const pre = Array.from({ length: pad }, (_, i) => ({ ...X.bars[0], t: X.bars[0].t - (pad - i) * DAY })); const bars = [...pre, ...X.bars]; return { ...X, bars, atr: bars.map(() => 4), v20: bars.map(() => 1), idx: new Map(bars.map((b, i) => [b.t, i])) }; };
  const A2 = mk(A), B2 = mk(B); const f = set => (X, i) => set.has(i - pad);
  // 舊版要有出場才算一筆：最多抱 15 天
  const c = [...L.tradesSig(A2, f(new Set([2])), { init: 2.5, trail: 3, maxDays: 15 }), ...L.tradesSig(B2, f(new Set([2, 10])), { init: 2.5, trail: 3, maxDays: 15 })];
  c.forEach(x => { x.rs60 = x.code === 'A' ? 0.3 : 0.2; });
  const o = L.portfolio(c, cal, { maxPos: 1, cap: 0.5, risk: 0.02, slip: 0.001, from: cal[1], to: cal[N - 1] + 1 });
  t('同一情境用舊版：B 兩個訊號都沒買到（重現錯誤）', 0, o.taken.filter(x => x.code === 'B').length);
}
{ const A = stock('A', flat()), B = stock('B', flat()); const r = run(sig([A, 2, 0.3], [B, 2, 0.2]), { maxPos: 5, cap: 0.95, risk: 0.5 });
  t('現金不足：第一檔用掉 95%，第二檔不到想買的 25% 就跳過', ['成交', '資金不足'], [got(r, 'A', 2), got(r, 'B', 2)]); }
{ const A = stock('A', flat()); const r = run(sig([A, 2, 0.3, '大盤日線空'], [A, 5, 0.3]));
  t('沒通過濾網：不占位子、不鎖住之後的訊號', ['大盤日線空', '成交'], [got(r, 'A', 2), got(r, 'A', 5)]); }
{ const A = stock('A', flat(), { open: { 3: 104 } }); const r = run(sig([A, 2], [A, 5]));
  t('開盤高於昨收 +3%：放棄，之後的訊號仍可買', ['開盤超過限價', '成交'], [got(r, 'A', 2), got(r, 'A', 5)]);
  const C = stock('C', flat(), { open: { 3: 103 } }); t('開盤剛好等於昨收 +3%：成交', '成交', got(run(sig([C, 2])), 'C', 2)); }
{ const A = stock('A', flat()); const r = run(sig([A, 2]), { buyFill: () => 0.4, risk: 0.01 });
  const full = run(sig([A, 2]), { risk: 0.01 });
  t('部分成交 40%：只持有實際成交股數', Math.floor(full.open[0].shares * 0.4), r.open[0].shares);
  t('部分成交：帳戶對得起來（差額小於 0.01 元）', true, Math.abs(r.checks.reconcile) < 0.01); }
{ const A = stock('A', flat()); const r = run(sig([A, 2], [A, 5])); t('已持有：同檔不重複買', ['成交', '已持有'], [got(r, 'A', 2), got(r, 'A', 5)]); }
{ const a = flat(); for (let i = 6; i < N; i++) a[i] = 85; a[7] = 76.5; for (let i = 8; i < N; i++) a[i] = 76.5; const A = stock('A', a, { lock: [7] }); const r = run(sig([A, 2]));
  t('跌停鎖住賣不掉：順延到下一個可成交開盤', [cal[6], cal[8], 1], [r.trades[0].tSig, r.trades[0].tx, r.trades[0].delay]); }
{ const a = flat(); for (let i = 6; i < N; i++) a[i] = 85; const A = stock('A', a, { miss: [7, 8] }); const r = run(sig([A, 2]));
  t('停牌兩天：復牌第一個開盤才賣', [cal[9], 2], [r.trades[0].tx, r.trades[0].delay]);
  t('停牌期間淨值沿用最後收盤價', true, r.days[7].mv > 0 && Math.abs(r.days[7].mv - r.days[5].mv) < 1e-6); }
{ const a = flat(); for (let i = 6; i < N; i++) a[i] = 85; const A = stock('A', a); let n = 0; const r = run(sig([A, 2], [A, 7]), { sellFill: () => (n++ === 0 ? 0.5 : 1) });
  t('賣出只成交一半：剩下的隔天再賣，期間仍算持有', [cal[8], '已持有'], [r.trades[0].tx, got(r, 'A', 7)]); }
{ const X = ['A', 'B', 'C'].map(c => stock(c, flat())); const r = run(sig([X[0], 2, 0.1], [X[1], 2, 0.3], [X[2], 2, 0.3]));
  t('三檔搶最後一個位子：60 日漲幅最高的先買，同分用代號小的', ['額滿', '成交', '額滿'], ['A', 'B', 'C'].map(c => got(r, c, 2))); }
{ const a = flat(); for (let i = 6; i < N; i++) a[i] = 85; const A = stock('A', a), B = stock('B', flat()); const s = () => sig([A, 2, 0.3], [B, 6, 0.2], [B, 7, 0.2]);
  const r = run(s()); t('隔天開盤賣：當天開盤賣的錢和位子不能同一個開盤拿來買', ['額滿', '成交'], [got(r, 'B', 6), got(r, 'B', 7)]);
  const s2 = sig([A, 2, 0.3], [B, 5, 0.2], [B, 6, 0.2]); const r2 = run(s2, { exitMode: 'close' });
  t('當天收盤賣：收盤才賣的錢不能回填當天開盤，隔天才能買', ['額滿', '成交'], [got(r2, 'B', 5), got(r2, 'B', 6)]); }
{ const A = stock('A', flat()); const r = run(sig([A, 2]), { maxDays: 5 }); t('持有天數：買進日算第 1 天，第 5 天收盤到期、第 6 天開盤賣', [cal[7], cal[8]], [r.trades[0].tSig, r.trades[0].tx]); }
{ const A = stock('A', flat(), { e20: 0.5 }); const r = run(sig([A, 2]), { emaExit: true, trail: null }); t('H 採「已低於」：買進隔天收盤就出場訊號，再隔天開盤賣', [cal[4], cal[5]], [r.trades[0].tSig, r.trades[0].tx]);
  t('H250+：EMA20 沒有高於 EMA60 不買', 'EMA20未高於EMA60', got(run(sig([A, 2]), { emaExit: true, trail: null, needEma: true }), 'A', 2)); }
{ const A = stock('A', flat()); const r = run(sig([A, 2]), { maxDays: 5 }), x = r.trades[0], g = x.shares * 100;
  const buy = g * 1.001 * 1.001425, sellv = g * 0.999 * (1 - 0.001425 - 0.003); t('成本：平盤來回的損益等於手續費＋稅＋滑價', Math.round((sellv - buy) * 100), Math.round(x.pnl * 100));
  const h = run(sig([A, 2]), { maxDays: 5, sellHair: 0.01 }).trades[0]; t('賣出折減 1%：取代賣方一般滑價，不重複扣', Math.round((g * 0.99 * (1 - 0.004425) - buy) * 100), Math.round(h.pnl * 100)); }
{ const A = stock('A', flat()); const r = run(sig([A, 2], [A, 12]), { maxDays: 5 }); t('對帳：每日淨值=現金+市值、期末差額 < 0.01 元、現金不為負', [true, true, 0], [r.days.every(d => Math.abs(d.eq - d.cash - d.mv) < 1e-6), Math.abs(r.checks.reconcile) < 0.01, r.checks.negCash]); }

for (const x of T) console.log(x.pass ? '通過' : '失敗', x.name, x.pass ? '' : `預期 ${x.expect} 實際 ${x.actual}`);
const bad = T.filter(x => !x.pass).length; console.log(`${T.length - bad} / ${T.length} 通過`);
module.exports = T;
if (require.main === module) process.exit(bad ? 1 : 0);
