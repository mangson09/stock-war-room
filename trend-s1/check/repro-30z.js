/*
 * 30z 的五個最小反例，可以拿來跑任何一版。用法：node trend-s1/check/repro-30z.js [那一版的 trend-s1 資料夾]
 * 在修正前的 a90dad7 會列出五個「還在」；修好以後應該全部是「已擋下」
 */
'use strict';
const path = require('path'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), need = f => require(path.join(dir, f)), F = need('fake.js'), Q = need('contract.js'), N = need('alerts.js'), R = need('reconcile.js'), K = need('bars.js');
const T = '2026-12-24', s = K.slotsOf(T, 'h1')[0], b = F.bars('h1', T, [{ t: F.iso(s.start), h: 104, l: 100, c: 103 }], F.at(T, '10:01')), reg = F.plain([F.CONTRACT]), good = x => !!Q.prove(x, s, reg, null, 'TWSE').src, seal = x => F.sign(x);
const old = { id: 'a', gen: 1, tf: 'h1', part: 'main', start: 1, end: 1, state: '保留', heir: 'S|h1|main|2', log: [{ at: 1, why: '' }], ver: '' }, u = N.update({ notes: [], rounds: { 'S|h1|main|1': old, 'S|h1|main|2': { ...old, id: 'b', gen: 2, start: 2, state: '結束', heir: undefined } } }, { seg: 'S', raw: { d: null, h: null, m: null } }, {}, 3);
const list = [['對照：正確的證明可用', good(b), true], ['30z-1 場次寫錯仍通過', !good(b) || good(seal({ ...b, proof: { ...b.proof, session: 'wrong' } })), false], ['30z-1 多了修訂、試撮、零股，指紋相同', Q.contentHash(b) === Q.contentHash({ ...b, rev: 999, rows: b.rows.map(x => ({ ...x, trial: true, board: 'odd' })) }), false], ['30z-3 原輪隨承接輪熄滅', u.reg.rounds['S|h1|main|1'].state === '結束', false], ['30z-4 不連通的循環沒被抓到', !Q.chainAt([{ v: 'a', known: 1 }, { v: 'b', known: 2, supersedes: 'c' }, { v: 'c', known: 3, supersedes: 'b' }], 9).why, false], ['30z-5 官方矛盾卻沒有停用範圍', R.day({ official: 'conflict', d: null, h: [{ slot: s, h: 104, l: 100, c: 103, indep: true }], m: [], scope: 'same', full: { h1: true } }).h1 == null, false]];
let bad = 0; list.forEach(([w, v, want]) => { if (v !== want) bad++; console.log(`${v === want ? '✓' : '✗'}　${w}　→ ${want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}`); }); console.log(`30z 反例：${bad} 個不符`); process.exitCode = bad ? 1 : 0;
