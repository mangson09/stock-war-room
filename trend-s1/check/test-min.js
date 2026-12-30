/*
 * 單獨核對。有幾處改壞會讓原本那支測試準備資料時就中斷，這裡把那一處的斷言拆成跑得完的最小正反例。
 * 用法：unshare -rn node trend-s1/check/test-min.js ZFS|ZD5A|ZD5B [--all]。原本的測試照留，這裡只多一份獨立證據
 */
'use strict';
const path = require('path'), crypto = require('crypto'), dir = process.env.S1DIR ? path.resolve(process.env.S1DIR) : path.join(__dirname, '..'), need = f => require(path.join(dir, f)), part = process.argv[2], sha = s => crypto.createHash('sha256').update(s).digest('hex');
let n = 0, bad = 0, crash = 0; const ok = (what, f) => { n++; let v, e; try { v = f(); } catch (x) { e = x; } if (e) { crash++; console.log(`！ 測具中斷　${part}　${what}　→ ${process.env.STACK ? e.stack : e.message}`); } else if (v !== true) { bad++; console.log(`✗ 錯誤　${part}　${what}　→ ${JSON.stringify(v)}`); } else if (process.argv.includes('--all')) console.log(`✓　${part}　${what}`); };
const all = o => { const l = Object.entries(o).filter(([, v]) => v !== true); return l.length ? l : true; };
// 股票、日期、紀錄都是自編的。只準備這一處要用到的東西
const world = () => { const K = need('bars.js'), F = need('fake.js'), { LEAD, mk, feed } = need('cases.js'), SQ = require('./square.js')(K), T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } }, D0 = LEAD(0.5); return { K, F, mk, feed, SQ, T, Y, at, OPT, D0 }; };
if (part === 'ZFS') {
  const Q = need('contract.js');
  ok('正例：一開始算第一段文字，結果正確', () => Q.sha256('b') === sha('b'));
  ok('連續算不同長度：跟系統內建的逐字相同', () => { for (let i = 0; i < 300; i++) { const s = 'a'.repeat(i) + i; if (Q.sha256(s) !== sha(s)) return i; } return true; });
  ok('先算長的再算短的：短的不受影響', () => { Q.sha256('警'.repeat(900)); return Q.sha256('a') === sha('a'); });
} else if (part === 'ZD5A') {
  const { K, F, mk, feed, SQ, T, Y, at, OPT, D0 } = world(), tail = K.slotsOf(T, 'h1')[4], h = F.fromInput(SQ({ d1: feed('d1', D0, at('13:30', Y)), h1: feed('h1', D0.concat(mk([102, 103, 104, 103], 0.5)), at('13:00')) }));
  const nt = F.sign({ type: 'noTrade', id: 'NT4', market: 'TWSE', symbol: F.SYM, tf: 'h1', day: T, start: tail.start, known: at('13:40'), dataset: 'fake-min', endpoint: 'candles', proof: F.proof('h1', T, at('13:40')) }), dl = F.session(T, { symbol: F.SYM, id: 'DL', close: '13:30', known: at('13:50') }), skip = (l, t) => { const e = F.assemble(l, F.sel, { ...OPT, now: at(t) }), s = e.sess(T, at(t)); return K.resolve(e.inp.h1, { ...tail, end: s.close || tail.end }, at(t)).skip === true; };
  ok('正例：場次沒有換，無成交的證明照用', () => skip(h.concat(nt), '13:55'));
  ok('正例：換場次以前的回看，照舊可以略過', () => skip(h.concat(nt, dl), '13:49'));
  ok('反例：換了一筆收盤時間相同的場次，舊證明就不能再用', () => all({ 換的那一刻: !skip(h.concat(nt, dl), '13:50'), 之後: !skip(h.concat(nt, dl), '13:55') }));
} else if (part === 'ZD5B') {
  const { F, mk, feed, SQ, T, at, OPT, D0 } = world(), r = F.fromInput(SQ({ d1: feed('d1', D0.concat([{ c: 103.5, h: 104.5, l: 101.5 }]), at('13:30')), h1: feed('h1', D0.concat(mk([102, 103, 104, 103, 103.5], 0.5)), at('13:30')) })), l = r.concat(F.reconcile(r, F.sel, T, at('15:10'))), dl = F.session(T, { symbol: F.SYM, id: 'DL', close: '13:30', known: at('15:30') }), say = (x, t) => F.diagnose(x, F.sel, at(t), OPT).recon;
  ok('正例：場次沒有換，核對過就是相符', () => say(l, '15:31') === 'match' || say(l, '15:31'));
  ok('正例：換場次以前的回看仍是相符', () => say(l.concat(dl), '15:29') === 'match' || say(l.concat(dl), '15:29'));
  ok('反例：核對以後換了場次，原來的相符不算現在的', () => say(l.concat(dl), '15:31') !== 'match' || '還寫相符');
} else { console.log('請給 ZFS、ZD5A 或 ZD5B'); process.exit(2); }
console.log(`\n單獨核對 ${part}：${n} 項，錯誤 ${bad} 項，測具中斷 ${crash} 項`); process.exitCode = bad || crash ? 1 : 0;
