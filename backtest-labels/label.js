/* 用戰情室現在的 dt.js 重算歷史標籤。輸入 days.json（prep.py 產生），輸出 labels.json */
'use strict';
const fs = require('fs'), DT = require('../dt.js');
const [, , inF, outF] = process.argv, { rows, index } = JSON.parse(fs.readFileSync(inF));
const B = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] }));
const ix = {}; for (const d in index) ix[d] = { y: index[d].y, b: B(index[d].b) };
// 跟 daytrade.html 的 analyzeOne 一樣
function page(all, r, now) {
  const bars = all.filter(b => DT.minOfDay(b.t) + 5 <= now), x = ix[r.day]; if (!bars.length) return null;
  const price = bars[bars.length - 1].c, k = x && (x.b.find(b => DT.minOfDay(b.t) === 575) || x.b.filter(b => DT.minOfDay(b.t) + 5 <= now).pop());
  const o = { prevClose: r.y, prevVolLots: r.pv, indexPct: k ? (k.c / x.y - 1) * 100 : null, prevLimitUp: r.pl, misVolLots: null, nowMin: now, price };
  const a = DT.analyze(bars, o), any = DT.anytime(bars, o); let v = a.verdict, exit = !!(a.plan && a.plan.state === 'exit');
  if (any && any.state === 'go' && v !== 'long' && v !== 'short') { v = 'long'; exit = false; a.any = any.kind; }
  return { v: exit ? v + '_exit' : v, any: a.any || null, gates: a.gates || null, call: a.call || null, broke: !!a.brokeOpenLow, p: price };
}
const out = rows.map(r => {
  const all = B(r.b), o = { code: r.code, day: r.day, kind: r.kind };
  for (const now of [580, 595]) { const z = page(all, r, now); if (z) { const nx = all.find(b => DT.minOfDay(b.t) >= now); o['L' + now] = { ...z, e: nx ? nx.o : null }; } }
  const nb = all.filter(b => DT.minOfDay(b.t) + 5 <= 800); if (nb.length) { const n = DT.overnight(nb, { prevClose: r.y, price: nb[nb.length - 1].c }); o.night = n && { ok: n.ok, lu: n.limitUp }; }
  o.close = all[all.length - 1].c; return o;
});
fs.writeFileSync(outF, JSON.stringify(out));
