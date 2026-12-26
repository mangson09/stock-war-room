/*
 * 30zd 的反例，可以拿來跑任何一版。用法：unshare -rn node trend-s1/check/repro-30zd.js [那一版的 trend-s1 資料夾]
 * 在修正前的 ebcced8 會列出每一個「還在」；修好以後應該全部是「已擋下」，對照都要維持「是」
 */
'use strict';
const path = require('path'), crypto = require('crypto'), fs = require('fs'), vm = require('vm'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), need = f => require(path.join(dir, f));
const F = need('fake.js'), Q = need('contract.js'), N = need('alerts.js'), K = need('bars.js'), R = need('reconcile.js'), EV = need('evidence.js'), D = need('scenes.js'), { LEAD, mk, feed } = need('cases.js'), SQ = require('./square.js')(K);
const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), sel = F.sel, OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } }, D0 = LEAD(0.5), sha = s => crypto.createHash('sha256').update(s).digest('hex');
const make = (d, h, uh, o) => { o = o || {}; return F.fromInput((o.raw ? x => x : SQ)({ d1: feed('d1', d, at('13:30', o.dd || Y)), h1: feed('h1', h, uh || at('11:00')) }), o); };
const show = (r, t) => F.diagnose(r, sel, t, OPT), inp = (r, t) => F.assemble(r, sel, { ...OPT, now: t }).inp, slots = (d, tf) => K.slotsOf(d, tf), H = i => slots(T, 'h1')[i], bar = (r, tf, d, i) => { const s = slots(d, tf)[i]; return r.find(x => x.type === 'bars' && x.tf === tf && x.day === d && x.rows[0].t === (tf === 'd1' ? d : F.iso(s.start))); };
const byTime = r => r.slice().sort((a, b) => a.known - b.known), swap = (r, b, z) => r.map(x => (x === b ? z : x));
const list = [], add = (w, f, want) => { let v; try { v = f(); } catch (e) { v = '測具中斷 ' + e.message; } list.push([w, v, !!want]); };
// 帳本逐時間點發布：每一刻只放當時已知的紀錄，最後帶原錨重開
const live = (recs, ts) => { const l = EV.ledger(sha, F), r = byTime(recs); let i = 0; ts.forEach((t, k) => { while (i < r.length && r[i].known <= t) l.append(r[i++]); const p = l.publish({ sel, now: t, code: 'c', opt: OPT, base: k }); if (!p.ok) throw new Error(p.why); }); const o = EV.reopen(sha, F, l.dump(), 'c', l.anchor); if (o.status !== 'verified') throw new Error(o.status); return Object.fromEntries(Object.entries(l.cur.reg.rounds).filter(([, v]) => v.tf === 'd1').map(([k, v]) => [K.ymdOf(v.start), v.state])); };

// 30zd-3：12/23 原輪保留、12/22 新輪亮著，這時加一筆跟失守無關的公告
{
  const r0 = make(D0.concat(mk([101.5, 99], 0.5)), D0.concat(mk([102, 103], 0.5)), null, { raw: true }), d22 = bar(r0, 'd1', '2026-12-22', 0), start = r0.concat(F.sign({ ...d22, id: 'D22b', rev: 1, known: at('10:30'), rows: [{ ...d22.rows[0], h: '102', l: '98', c: '99' }], proof: F.proof('d1', '2026-12-22', at('10:30')) })), ts = [at('10:06'), at('10:31'), at('10:41')];
  add('對照：沒有新公告，10:41 兩輪都還在', () => { const g = live(start, ts); return g[Y] === '保留' && g['2026-12-22'] === '亮著'; }, true);
  add('30zd-3 下週才生效的等比例公告，讓原警戒結案', () => live(start.concat(F.event('Other', 'v1', '2026-12-30', 101, 101, at('10:40'))), ts)[Y] === '結束');
  add('30zd-3 當日的等比例公告，讓原警戒結案', () => live(start.concat(F.event('Other', 'v1', T, 99, 99, at('10:40'))), ts)[Y] === '結束');
}
// 30zd-4：兩個工作階段
{
  const r = byTime(make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5], 0.5)))), go = (l, t) => { r.slice(l.recs.length).filter(x => x.known <= t).forEach(x => l.append(x)); return l.publish({ sel, now: t, code: 'c', opt: OPT, base: l.cur ? l.cur.v : 0 }); };
  const mem = () => { const f = {}, st = { m: null }; return { files: { put(k, v) { f[k] = v; }, get: k => (f[k] == null ? null : f[k]), keys: () => Object.keys(f), del(k) { delete f[k]; } }, marks: { get: () => st.m, set(v) { st.m = v; }, swap(a, b) { if (EV.stable(st.m) !== EV.stable(a)) return false; st.m = b; return true; } } }; };
  const setup = () => { const m = mem(), v = EV.vault(sha, F, m.files, m.marks), E = v.load('c').ledger, W = v.load('c').ledger; go(W, at('10:06')); go(W, at('11:01')); if (!v.save(W).ok) throw new Error('第一次存檔失敗'); return { v, E, A: v.load('c').ledger, B: v.load('c').ledger }; };
  add('對照：讀回來、算到下一版、存檔，重開是新的一版', () => { const { v, A } = setup(); go(A, at('11:03')); return v.save(A).ok && v.load('c').ledger.cur.v === 3; }, true);
  add('30zd-4 較舊的工作階段晚存，蓋掉新的一版', () => { const { v, A, B } = setup(); go(A, at('11:03')); v.save(A); v.save(B); return v.load('c').ledger.cur.v !== 3; });
  add('30zd-4 空白的工作階段晚存，警戒變成「全新」', () => { const { v, E } = setup(); v.save(E); return v.load('c').status === 'new'; });
  add('30zd-4 發布時間倒退仍成功，之後打不開', () => { const l = EV.ledger(sha, F), l0 = [at('10:06'), at('11:01')]; l0.forEach(t => go(l, t)); const last = l.recs[l.recs.length - 1].known, p = l.publish({ sel, now: Math.max(last, at('11:00:30')), code: 'c', opt: OPT, base: 2 }); return p.ok; });
}
// 30zd-2：永久缺的收據、限定商品的發出者
{
  const ds = ['2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], L = make(D0.concat(mk(new Array(12).fill(103), 0.5)), D0.concat(mk([102, 103], 0.5)), null, { raw: true }), m = bar(L, 'd1', ds[0], 0), sl = slots(ds[0], 'd1')[0], rest = L.filter(x => x !== m), g = (i, z, dt) => F.receipt('d1', ds[0], sl.start, sl.end, at('18:00', ds[i]) + (dt || 0), z), three = [1, 2, 3].map(i => g(i)), NOW = at('11:06');
  const say = l => F.sign({ type: 'lost', id: 'LOST', market: 'TWSE', symbol: F.SYM, tf: 'd1', day: ds[0], start: sl.start, known: at('19:00', ds[5]), by: 'Manson', tries: l.map(x => x.id) }), lost = (l, t) => inp(rest.concat(l), t || NOW).d1.lost[sl.start] != null;
  add('對照：三筆合格收據加確認，永久缺成立', () => lost(three.concat(say(three))), true);
  add('30zd-2 確認單只列三筆異常收據，永久缺仍成立', () => { const sick = [1, 2, 3].map(i => g(i, { healthy: false }, -5000)); return lost(three.concat(sick, say(sick))); });
  add('30zd-2 確認以後收據被撤回，現在仍當成永久缺', () => lost(three.concat(say(three), F.withdraw(three[1], at('19:01', ds[5])))));
  add('30zd-2 同一時間一好一壞的收據，結果跟著排列順序變', () => { const s = K.slotsOf(ds[0], 'd1')[0], days = ds, row = (i, ok) => ({ kind: 'empty', healthy: ok, from: s.start, to: s.end, at: at('18:00', ds[i]) }), base = [row(1, true), row(2, true)], a = R.lostReady(s, base.concat(row(3, true), row(3, false)), days, at('19:00', ds[5])).ok, b = R.lostReady(s, base.concat(row(3, false), row(3, true)), days, at('19:00', ds[5])).ok; return a !== b || a === true; });
  const mkt = L.find(x => x.type === 'session' && x.symbol == null), who = z => F.ISSUERS.map(x => ({ ...x, ...z }));
  add('對照：有全市場權限的發出者，可以發全市場場次', () => Q.stamped(mkt, who({})) === 'ok', true);
  add('30zd-2 只能管一檔商品的發出者，可以發全市場場次', () => Q.stamped(mkt, who({ symbols: ['OTHER'] })) === 'ok');
}
// 30zd-5A：收盤時間相同，但適用的場次換了一筆
{
  const h = make(D0, D0.concat(mk([102, 103, 104, 103], 0.5)), at('13:00')), tail = H(4), nt = F.sign({ type: 'noTrade', id: 'NT4', market: 'TWSE', symbol: F.SYM, tf: 'h1', day: T, start: tail.start, known: at('13:40'), dataset: 'fake-min', endpoint: 'candles', proof: F.proof('h1', T, at('13:40')) }), l = h.concat(nt, F.session(T, { symbol: F.SYM, id: 'DL', close: '13:30', known: at('13:50') })), k = t => K.resolve(inp(l, t).h1, tail, t).skip === true;
  add('對照：場次改變以前，無成交證明有效', () => k(at('13:45')), true);
  add('30zd-5A 同時刻換成另一筆場次，舊的無成交證明仍被採用', () => k(at('13:55')));
}
// 30zd-5B
{
  const HV = D0.concat(mk([102, 103, 104, 103, 103.5], 0.5)), dz = D0.concat([{ c: 103.5, h: 104.5, l: 101.5 }]), r = F.fromInput(SQ({ d1: feed('d1', dz, at('13:30')), h1: feed('h1', HV, at('13:30')) })), d = bar(r, 'd1', T, 0), a = F.reconcile(r, sel, T, at('15:10')), fix = F.sign({ ...d, id: 'Dfix', rev: 1, known: at('16:00'), rows: [{ ...d.rows[0], h: '120' }], proof: F.proof('d1', T, at('16:00')) }), x = r.concat(a, fix, F.withdraw(fix, at('16:30'))), code = (l, t) => { const c = show(l, at(t)); return c.stopped ? 'stop' : c.raw.h.sn.pending || 'ok'; };
  add('對照：核對相符時可用；更正成不符就停', () => code(x, '15:59') === 'ok' && code(x, '16:01') === 'recon', true);
  add('30zd-5B 更正被撤回後，用衝突以前的舊核對紀錄解除', () => code(x, '16:31') === 'ok');
  const none = r.filter(v => !(v.type === 'bars' && v.tf === 'h1' && v.day === T)).concat(slots(T, 'h1').map((s, i) => F.sign({ type: 'noTrade', id: 'Q' + i, market: 'TWSE', symbol: F.SYM, tf: 'h1', day: T, start: s.start, known: at('13:41'), dataset: 'fake-min', endpoint: 'candles', proof: F.proof('h1', T, at('13:41')) })));
  add('30zd-5B 官方有成交、60 分整天說沒成交，沒有擋下', () => code(none, '15:20') !== 'recon');
}
// 30zd-6：直接拿頁面自己的驗收函式來問
{
  const src = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), body = /accept\(o\) \{\n([\s\S]*?)\n    \},/.exec(src)[1], S1A = need('adapter.js');
  const gate = () => { const box = { S1C: Q, S1D: D, S1N: N, aged: () => false, src: { feed: { seq: 1, at: 5, data: 1 } }, prints: new Map(), out: null }; vm.createContext(box); return o => { box.out = o; return vm.runInContext(`(function (o) {${body}\n})(out)`, box); }; };
  const pack = id => { const o = D.build(D.SCENES.find(s => s.id === id)); return { key: id, ...o, versions: D.versions(id, { seq: 1, at: 5, data: 1 }, o.marks), origin: S1A.origin(o.card) }; };
  add('對照：正常算完的結果，頁面會採用', () => ['ok', 'read', 'reopen'].every(id => gate()(pack(id)) === true), true);
  const none = { rows: [], line: '' }, up = o => ({ ...o, alerts: none, fresh: { state: '正常', live: true } });
  add('30zd-6 同一版把警戒 1 輪換成 0 輪、待核換成現況，仍採用', () => { const g = gate(), o = pack('reopen'); g(o); return g(up(o)) === true; });
  add('30zd-6 第一次就收到換過的結果，仍採用', () => gate()(up(pack('reopen'))) === true);
  add('30zd-6 只換掉「已看過」的註記，仍採用', () => { const o = pack('read'); return gate()({ ...o, alerts: { ...o.alerts, rows: o.alerts.rows.map(v => ({ ...v, read: false })) } }) === true; });
}
let bad = 0; list.forEach(([w, v, want]) => { if (v !== want) bad++; console.log(`${v === want ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}`); });
console.log(`30zd 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
