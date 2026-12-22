/* 補充測試：對應 ChatGPT 05 第 4.1 節的事件，以及第十三輪的排序與亂數 */
'use strict';
const { simulate } = require('./engine.js');
const { rndRank, fnv, hash01 } = require('./lib.js');
const D0 = Date.UTC(2020, 0, 1) - 8 * 3600e3, DAY = 864e5, N = 30, cal = Array.from({ length: N }, (_, i) => D0 + i * DAY);
function stock(code, close, o = {}) { const bars = close.map((c, i) => { const op = (o.open && o.open[i]) || (i ? close[i - 1] : c), lk = o.lock && o.lock.includes(i); return { t: cal[i], o: lk ? c : op, c, h: lk ? c : Math.max(op, c), l: lk ? c : Math.min(op, c), val: o.noVal && o.noVal.includes(i) ? 0 : 1e8, raw: o.raw ? o.raw[i] : c }; }).filter((b, i) => !(o.miss && o.miss.includes(i)));
  return { code, name: code, bars, idx: new Map(bars.map((b, i) => [b.t, i])), atr: bars.map(() => 4), E20: bars.map(() => o.e20 || 2), E60: bars.map(() => 1), v20: bars.map(() => o.v || 1) }; }
const flat = (v = 100) => Array(N).fill(v), drop = (d, v = 85) => { const a = flat(); for (let i = d; i < N; i++) a[i] = v; return a; };
const sig = (...a) => { const m = new Map(); for (const [X, day, rs] of a) { const t = cal[day]; if (!m.has(t)) m.set(t, []); m.get(t).push({ X, i: X.idx.get(t), rs: rs || 0.1, why: null }); } return m; };
const run = (s, o = {}) => simulate({ cal, sigs: s }, { capital: 1e6, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, trail: 3, maxDays: 60, from: cal[1], to: cal[N - 1] + 1, ...o });
const got = (r, c, day) => (r.signals.find(s => s.X.code === c && s.d === cal[day]) || {}).r;
const T = [], t = (id, name, e, a) => T.push({ id, name, expect: JSON.stringify(e), actual: JSON.stringify(a), pass: JSON.stringify(e) === JSON.stringify(a) });
const seven = () => Array.from({ length: 7 }, (_, i) => stock('K' + i, flat()));
{ const a = drop(6); a[7] = 76.5; for (let i = 8; i < N; i++) a[i] = 76.5; const S = stock('S', a, { lock: [7] }), K = seven(), B = stock('B', flat());
  const r = run(sig(...[S, ...K].map(x => [x, 2, 0.5]), [B, 6, 0.2], [B, 7, 0.2], [B, 8, 0.2]));
  t('N1', '滿 8 檔，待賣股隔天跌停鎖住：名額保留，當天不能補買；真的賣掉的隔天才買得到', ['額滿', '額滿', '成交', cal[8]], [got(r, 'B', 6), got(r, 'B', 7), got(r, 'B', 8), r.trades[0].tx]); }
{ const S = stock('S', drop(6)), K = seven(), B = stock('B', flat()); let n = 0;
  const r = run(sig(...[S, ...K].map(x => [x, 2, 0.5]), [B, 6, 0.2], [B, 7, 0.2], [B, 8, 0.2]), { sellFill: () => (n++ === 0 ? 0.5 : 1) });
  t('N2', '滿 8 檔，待賣股只成交一半：剩餘部分仍占名額，全部賣完的隔天才空出', ['額滿', '額滿', '成交'], [got(r, 'B', 6), got(r, 'B', 7), got(r, 'B', 8)]); }
{ const S = stock('S', drop(6)), K = seven(), B = stock('B', flat()); const r = run(sig(...[S, ...K].map(x => [x, 2, 0.5]), [B, 6, 0.2]));
  t('N3', '同一開盤賣出成功：賣款和名額當天都不能用來買（股數與名單在開盤前已定）', ['額滿', 7], [got(r, 'B', 6), r.days.find(d => d.d === cal[7]).n]); }
{ const K = seven(), A = stock('A', flat(), { open: { 6: 104 } }), B = stock('B', flat()); const r = run(sig(...K.map(x => [x, 2, 0.5]), [A, 5, 0.3], [B, 5, 0.2]));
  t('N4', '剩 1 個名額，第一名開盤超過 +3%：第二名沒有掛單，不能事後用開盤價補位', ['開盤超過限價', '額滿', 7], [got(r, 'A', 5), got(r, 'B', 5), r.days[r.days.length - 1].n]); }
{ const K = seven(), A = stock('A', flat(), { noVal: [6] }), B = stock('B', flat()); const r = run(sig(...K.map(x => [x, 2, 0.5]), [A, 5, 0.3], [B, 5, 0.2]));
  t('N5', '剩 1 個名額，第一名沒有成交量：第二名同樣不補位', ['開盤無法成交', '額滿'], [got(r, 'A', 5), got(r, 'B', 5)]); }
{ const a = drop(7); const A = stock('A', a, { miss: [8] }); const r = run(sig([A, 2]), { maxDays: 5 });
  t('N6', '到期日同一天跌破停損，隔天又停牌：只出場一次，復牌開盤賣，原因記第一個成立的停損', [1, '初始停損', cal[9], 0], [r.trades.length, r.trades[0].why, r.trades[0].tx, r.open.length]); }
{ // 除息 5 元：原始價 100→95，還原價序列為 95/95
  const adj = flat(95), raw = Array.from({ length: N }, (_, i) => i < 5 ? 100 : 95); const A = stock('A', adj, { raw }); const r = run(sig([A, 2]), { costMult: 0 }), x = r.open[0];
  t('N7', '除息當天不誤觸停損；股數用除息前真實價計算；股利計入淨值（不扣稅）', [100, 100 * x.shares, 0], [x.rawIn, Math.round(x.value * 100) / 100, r.trades.length]); }
{ const A = stock('A', flat(110)); A.bars.slice(0, 4).forEach(b => { b.c = b.o = b.h = b.l = 100; b.raw = 100; }); A.bars[3].o = 100; const r = run(sig([A, 2]), { costMult: 0 }), x = r.open[0], e = r.days[r.days.length - 1];
  t('N8', '期末未平倉：用最後收盤估值並計入淨值', [110 * x.shares, true], [Math.round(x.value * 100) / 100, Math.abs(e.eq - e.cash - x.value) < 1e-6]); }
{ const X = [stock('A', flat(), { v: 1 }), stock('B', flat(), { v: 9 }), stock('C', flat(), { v: 5 })], s = sig([X[0], 2, 0.3], [X[1], 2, 0.1], [X[2], 2, 0.2]), pick = o => X.map(x => x.code).filter(c => got(run(s, { maxPos: 1, ...o }), c, 2) === '成交').join();
  t('N9', '排序選項：不設＝漲幅最高；成交值排序＝成交值最高', ['A', 'B'], [pick({}), pick({ rank: (Y, i) => Y.v20[i] })]);
  const all = o => X.map(x => got(run(s, o), x.code, 2)).join();
  t('N10', '名額夠時（無競爭日），三種排序買到的股票相同', [all({}), all({})], [all({ rank: (Y, i) => Y.v20[i] }), all({ rank: rndRank(7) })]);
  t('N11', '配對亂數：同種子重跑相同，且與出場規則無關', [pick({ rank: rndRank(3) }), pick({ rank: rndRank(3) })], [pick({ rank: rndRank(3) }), pick({ rank: rndRank(3), emaExit: true, trail: null })]); }
{ let s = 0, n = 0; const c = [0, 0, 0, 0, 0]; for (let k = 1; k <= 1000; k++) for (let j = 0; j < 100; j++) { const u = hash01(fnv('2020-01-02|' + (1000 + j)), k); s += u; n++; c[Math.floor(u * 5)]++; } t('N12', '亂數分布平均：10 萬個值平均約 0.5，五等分各約 20%', true, Math.abs(s / n - 0.5) < 0.01 && c.every(x => Math.abs(x / n - 0.2) < 0.01)); }
{ const A = stock('A', flat()), f = o => { const x = run(sig([A, 2]), { maxDays: 5, ...o }).trades[0]; return x; }, g = f({}).shares * 100, net = h => g * (1 - h) * (1 - 0.001425 - 0.003);
  t('N13', '總折減 0.5% 與「一般滑價＋額外 0.5%」分開計算', [net(0.005), net(0.006)].map(x => Math.round(x * 100)), [f({ sellHair: 0.005 }).net, f({ extraHair: 0.005 }).net].map(x => Math.round(x * 100))); 
  const m = run(sig([A, 2]), { capital: 5e4, maxDays: 5, minFee: 20 }).trades[0]; t('N14', '最低手續費 20 元：買賣各至少 20 元', 40, m.fees); }
for (const x of T) console.log(x.pass ? '通過' : '失敗', x.id, x.name, x.pass ? '' : `預期 ${x.expect} 實際 ${x.actual}`);
const bad = T.filter(x => !x.pass).length; console.log(`${T.length - bad} / ${T.length} 通過`); module.exports = T; if (require.main === module) process.exit(bad ? 1 : 0);
