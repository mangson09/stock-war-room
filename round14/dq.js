/* 只檢查資料品質，不跑任何回測：還原價紀錄、涵蓋率 */
'use strict';
const V = require('./univ.js'), { load, ymd } = require('../round12/data.js'); const A = V.loadAll(load()); console.log(JSON.stringify({ ...A.S, deadNoData: A.S.deadNoData.join(' ') }));
const g = {}; for (const [c, d, k, f, ch] of A.log) { const q = k + '|' + d.slice(0, 4); g[q] = (g[q] || 0) + 1; } console.log(JSON.stringify(g)); const code = {}; A.log.forEach(x => { code[x[0]] = (code[x[0]] || 0) + 1; }); console.log('最多紀錄', JSON.stringify(Object.entries(code).sort((a, b) => b[1] - a[1]).slice(0, 25)));
for (const k of new Set(A.log.map(x => x[2]))) { const l = A.log.filter(x => x[2] === k); console.log('##', k, l.length); for (let i = 0; i < l.length; i += Math.ceil(l.length / 30)) console.log(l[i].map(x => typeof x === 'number' ? x.toFixed(4) : x).join(' ')); }
const c = V.coverage(A.U.U3); c.rows.forEach(r => console.log(r.map(x => typeof x === 'number' && !Number.isInteger(x) ? x.toFixed(3) : x).join(' '))); console.log('缺少', c.miss.length, c.miss.sort((a, b) => b[2] - a[2]).slice(0, 80).map(x => x.join(':')).join(' '));
console.log('終止', A.dead.filter(X => X.term).length, '低於5元', A.dead.filter(X => X.term && !X.term.rec).length, '無終止但在名單', A.dead.filter(X => !X.term).map(X => X.code + X.name).join(' '));
const gap = A.dead.filter(X => X.term && X.term.official && Math.abs(Date.parse(X.term.official) - X.term.last) > 60 * 864e5).map(X => [X.code, X.name, ymd(X.term.last), X.term.official].join(':')); console.log('最後交易日與公告差 60 天以上', gap.length, gap.join(' '));

const nk = {}; A.note.forEach(x => { nk[x[1]] = (nk[x[1]] || 0) + 1; }); console.log('裁切', A.note.length, JSON.stringify(nk)); A.note.slice(0, 60).forEach(x => console.log(x.join(' ')));
