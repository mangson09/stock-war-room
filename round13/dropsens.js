/* 敏感度：不剔除 ±11% 日線，五組會變多少（只作資料品質檢查） */
'use strict';
const L = require('./lib.js'), { prepX } = require('../round12/prep.js'), { dayOf, CUTOFF } = require('../round12/data.js');
const cut = Date.parse(CUTOFF + 'T00:00:00+08:00');
function keep(r) { const bars = []; r.t.forEach((ts, i) => { let o = r.o[i], h = r.h[i], l = r.l[i], c = r.c[i], v = r.v[i] || 0; if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return; const t = dayOf(ts * 1000); if (t > cut) return; const val = c * v, raw = c, f = r.a && r.a[i] ? r.a[i] / c : 1; o *= f; h *= f; l *= f; c *= f; h = Math.max(h, o, c); l = Math.min(l, o, c); const p = bars[bars.length - 1]; if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.val += val; } else if (!p || t > p.t) bars.push({ t, o, h, l, c, val, raw }); }); return bars; }
const stocks = snap => { const XS = []; for (const u of snap.uni) { const r = snap.px[u.code]; if (!r) continue; const B = keep(r); if (B.length > 600) { const X = prepX(u.code, u.name, B); X.dropped = []; XS.push(X); } } return { XS, stat: { dropped: 0 } }; };
const W = L.setup({ stocks }), P = L.PER['2015-2026'], rows = [];
for (const g of Object.keys(L.G)) { const R = L.simulate(W.lite, { capital: 6e5, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, from: P.from, to: P.to, ...L.G[g] }), m = L.metrics(R, P, W.mon); rows.push([g, m.ann, m.mdd, m.worst, m.ge5, m.ge10, m.lt5, m.trades]); }
L.writer(L.path.join(__dirname, '../round12/output/補充對帳'))('不剔除日線的敏感度.csv', ['代號', '年化', '每日最大回落', '最差月', '≥5%月數', '≥10%月數', '<−5%月數', '平倉筆數'], rows); console.log(rows.join('\n'));
