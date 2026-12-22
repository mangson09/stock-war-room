/* 第十四輪新增功能的測試：終止買賣、等權重、還原價、Shapley 恆等 */
'use strict';
const { simulate } = require('./engine.js'), old = require('../round13/engine.js').simulate, { adjBars } = require('./univ.js');
const D0 = Date.UTC(2020, 0, 1) - 8 * 3600e3, DAY = 864e5, N = 40, cal = Array.from({ length: N }, (_, i) => D0 + i * DAY);
const stock = (code, close, n = N) => { const bars = close.slice(0, n).map((c, i) => ({ t: cal[i], o: i ? close[i - 1] : c, c, h: Math.max(c, i ? close[i - 1] : c), l: Math.min(c, i ? close[i - 1] : c), val: 1e8, raw: c })); return { code, name: code, bars, idx: new Map(bars.map((b, i) => [b.t, i])), atr: bars.map(() => 4), E20: bars.map(() => 2), E60: bars.map(() => 1), v20: bars.map(() => 1) }; };
const flat = Array(N).fill(100), sig = (...a) => { const m = new Map(); for (const [X, d, rs] of a) { const t = cal[d]; if (!m.has(t)) m.set(t, []); m.get(t).push({ X, i: X.idx.get(t), rs: rs || .1, why: null }); } return m; };
const cfg = { capital: 1e6, risk: .005, maxPos: 8, cap: .15, init: 2.5, trail: 3, maxDays: 60, from: cal[1], to: cal[N - 1] + 1 }, got = (r, c, d) => (r.signals.find(s => s.X.code === c && s.d === cal[d]) || {}).r;
let bad = 0; const t = (id, name, e, a) => { const ok = JSON.stringify(e) === JSON.stringify(a); bad += !ok; console.log(ok ? '通過' : '失敗', id, name, ok ? '' : JSON.stringify(e) + ' ≠ ' + JSON.stringify(a)); };
const dead = rec => { const X = stock('X', flat, 10); X.term = { last: cal[9], pay: cal[29], rec, raw: 100 }; return X; }, K = Array.from({ length: 7 }, (_, i) => stock('K' + i, flat)), B = stock('B', flat);
{ const X = dead(1), r = simulate({ cal, sigs: sig([X, 2, .9], ...K.map(k => [k, 2, .5]), [B, 15], [B, 28], [B, 29]) }, cfg), T = r.trades[0]; t('P1', '終止買賣後 20 個交易日才收款，期間一直占名額，收款隔天才買得到', ['終止買賣', cal[29], '額滿', '額滿', '成交'], [T.why, T.tx, got(r, 'B', 15), got(r, 'B', 28), got(r, 'B', 29)]); t('P2', '對帳平衡', true, Math.abs(r.checks.reconcile) < 1e-6); }
{ const X = dead(0), r = simulate({ cal, sigs: sig([X, 2]) }, cfg); t('P3', '回收 0：損失全部買進支出', [-1, true], [r.trades[0].ret, Math.abs(r.eq - (1e6 - r.trades[0].cost)) < 1e-6]); const r2 = simulate({ cal, sigs: sig([X, 2]) }, { ...cfg, recover: 1 }); t('P4', '敏感度參數可覆蓋回收比例', true, r2.trades[0].ret > -.01); }
{ const r = simulate({ cal, sigs: sig([B, 2]) }, { ...cfg, eqW: .1 }), u = 103 * 1.001 * 1.001425; t('P5', '等權重：股數＝比例×淨值÷限價（含費用），捨去小數', Math.floor(.1 * 1e6 / u), r.open[0].shares); }
{ const s = sig([B, 2], ...K.map(k => [k, 3, .5])), a = simulate({ cal, sigs: s }, cfg), b = old({ cal, sigs: s }, cfg); t('P6', '不開新功能時和第十三輪引擎逐日相同', true, a.days.every((x, i) => x.eq === b.days[i].eq)); }
{ const d = i => new Date(D0 + i * DAY + 8 * 3600e3).toISOString().slice(0, 10), log = [], R = [100, 100, 95, 95, 40, 40, 41].map((c, i) => [d(i), c, c, c, c, 1000, c * 1000]); R.push([d(7), 0, 0, 0, 41, 0, 0]);
  const b = adjBars(R, [{ d: d(2), f: .95, kind: '除權息' }], log, 'Z'); t('P7', '除息用官方參考價還原；無公告的 -58% 歸零並記錄；原始價保留；無量日成交額 0', [true, true, 1, 95, 0], [Math.abs(b[1].c - b[2].c) < 1e-9, Math.abs(b[3].c - b[4].c) < 1e-9, log.length, b[2].raw, b[7].val]); }
if (bad) process.exit(1);
