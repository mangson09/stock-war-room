/* 長期日線（含已下市櫃）輸出成二進位檔。先刪掉沒有成交的日子，避免減資停牌期間的假跌。
 * 用法：R14DATA=<第二包> node longdaily.js <研究分支資料夾> <輸出資料夾>
 * 每檔一段 Float64：t(天), o, h, l, c（還原）, val（成交金額）, raw（來源價格）；另存 index.json、official.json（每半年官方收盤價） */
'use strict';
const fs = require('fs'), path = require('path'), [, , ROOT, OUT] = process.argv;
const { load, dayOf } = require(path.join(ROOT, 'round12/data.js')), U = require(path.join(ROOT, 'round14/univ.js')), snap = load();
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; }, D = t => Math.round((t + 8 * 3600e3) / 864e5);
const clean = r => { const m = new Map(); (r.t || []).forEach((ts, i) => { const o = r.o[i], h = r.h[i], l = r.l[i], c = r.c[i], v = r.v[i]; if (!(o > 0) || !(h > 0) || !(l > 0) || !(c > 0) || !(v > 0)) return; const f = r.a && r.a[i] ? r.a[i] / c : 1, t = D(dayOf(ts * 1000)); m.set(t, [t, o * f, Math.max(h, o, c) * f, Math.min(l, o, c) * f, c * f, c * v, c]); }); return [...m.values()].sort((a, b) => a[0] - b[0]); };
const I = [], fd = fs.openSync(OUT + '/long.bin', 'w'); let pos = 0;
for (const X of U.loadAll(snap).U.U3) {
  const dead = X.src === '已下市櫃', src = dead ? null : snap.px[X.code] || U.rd('yf/' + X.code);
  const B = dead ? X.bars.filter(b => b.val > 0).map(b => [D(b.t), b.o, b.h, b.l, b.c, b.val, b.raw]) : clean(src);
  const a = new Float64Array(B.length * 7); B.forEach((b, i) => a.set(b, i * 7)); fs.writeSync(fd, Buffer.from(a.buffer)); I.push({ code: X.code, name: X.name, dead, pos, n: B.length }); pos += B.length;
}
const O = {}; for (const f of fs.readdirSync(U.DIR + '/off')) { const m = f.match(/^(twse|tpex)_day_(\d{4}-\d\d-\d\d)/); if (!m) continue; const j = U.rd('off/' + f.replace('.json.gz', '')), o = O[m[2]] ||= {}; if (!j) continue; if (m[1] === 'twse') for (const r of j.data) o[String(r[0]).trim()] = num(r[8]); else for (const t of j) for (const r of t.data || []) o[String(r[0]).trim()] = num(r[2]); }
fs.writeFileSync(OUT + '/index.json', JSON.stringify(I)); fs.writeFileSync(OUT + '/official.json', JSON.stringify(O)); console.log('股票', I.length, '下市櫃', I.filter(x => x.dead).length, '日線', pos);
