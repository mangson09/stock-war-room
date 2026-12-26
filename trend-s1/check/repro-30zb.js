/*
 * 30zb 的反例，可以拿來跑任何一版。用法：node trend-s1/check/repro-30zb.js [那一版的 trend-s1 資料夾]
 * 在修正前的 dc4d534 會列出每一個「還在」；修好以後應該全部是「已擋下」，兩個對照要維持「是」
 */
'use strict';
const path = require('path'), crypto = require('crypto'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), need = f => require(path.join(dir, f));
const F = need('fake.js'), Q = need('contract.js'), N = need('alerts.js'), K = need('bars.js'), EV = need('evidence.js'), { LEAD, mk, feed } = need('cases.js'), fs = require('fs');
const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), sel = F.sel, OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } }, D0 = LEAD(0.5), sha = s => crypto.createHash('sha256').update(s).digest('hex');
const make = (d, h, uh, o) => { o = o || {}; return F.fromInput({ d1: feed('d1', d, at('13:30', o.dd || Y)), h1: feed('h1', h, uh || at('11:00')), ...(o.m ? { m15: feed('m15', o.m, at('13:30')) } : {}) }); };
const show = (r, t) => F.diagnose(r, sel, t, OPT), inp = (r, t) => F.assemble(r, sel, { ...OPT, now: t }).inp, H = i => K.slotsOf(T, 'h1')[i], bar = (r, tf, d, i) => { const s = K.slotsOf(d, tf)[i]; return r.find(x => x.type === 'bars' && x.tf === tf && x.day === d && x.rows[0].t === (tf === 'd1' ? d : F.iso(s.start))); };
const list = [], add = (w, f, want) => { let v; try { v = f(); } catch (e) { v = '測具中斷 ' + e.message; } list.push([w, v, !!want]); };

// 30zb-3：12/22 更正長出新輪，12/24、28、29 準時收 98.5；12/29 16:00 才有三筆更正改成 104、112、113
{
  const DS = [T, '2026-12-28', '2026-12-29'], r0 = make(D0.concat(mk([101.5, 99], 0.5)), D0.concat(mk([102, 103], 0.5))), d22 = bar(r0, 'd1', '2026-12-22', 0);
  const daily = (d, p, t, z) => F.bars('d1', d, [{ t: d, h: String(p + 0.5), l: String(p - 0.5), c: String(p) }], t, z);
  const more = ps => [F.calendar('2026-12-25', 'closed', { known: at('08:00'), v: 'K25' }), ...F.checks('2026-12-25', '2026-12-30', at('08:00')).map((c, i) => F.sign({ ...c, id: 'ck' + i })), ...DS.flatMap((d, i) => (d === T ? [] : [F.calendar(d, 'open'), F.session(d)]).concat(daily(d, ps[i], at('15:00', d))))];
  const start = r0.concat(F.sign({ ...d22, id: 'D22b', rev: 1, known: at('10:30'), rows: [{ ...d22.rows[0], h: '102', l: '98', c: '99' }], proof: F.proof('d1', '2026-12-22', at('10:30')) }));
  const walk = (r, ts) => ts.reduce((g, t) => N.update(g, show(r, t), inp(r, t), t).reg, null), lit = g => Object.values(g.rounds).filter(x => x.tf === 'd1' && x.state !== '結束').length, ts = [at('10:06'), at('10:31'), ...DS.map(d => at('15:05', d))];
  const flat = start.concat(more([98.5, 98.5, 98.5])), late = [104, 112, 113].map((p, i) => daily(DS[i], p, at('16:00', DS[2]), { id: 'fix' + i, rev: 1 }));
  add('對照：三天收 98.5，12/29 15:05 兩輪警戒都還在', () => lit(walk(flat, ts)) === 2, true);
  add('30zb-3 只有遲到更正、沒有新的準時收盤，警戒就結案', () => lit(walk(flat.concat(late), ts.concat(at('16:00:01', DS[2])))) < 2);
  add('對照：準時收盤真的走到 104、112、113，兩輪照原規則結束', () => lit(walk(start.concat(more([104, 112, 113])), ts)) === 0, true);
}
// 30zb-1、2
{
  const r = make(D0, D0.concat(mk([102, 103], 0.5))), b = bar(r, 'h1', T, 0), gone = r.map(x => (x === b ? { ...x, gone: at('10:20') } : x)), W = F.withdraw ? F.withdraw(b, at('10:20')) : null, est = c => !c.stopped && c.raw.h.sn.code !== 'pending';
  const taken = W ? r.concat(W) : gone, strip = l => l.map(({ gone, ...x }) => x);      // 撤回後把 gone 欄位拿掉再載入
  add('30zb-1 撤回的資料，拿掉 gone 欄位就復活', () => est(show(strip(taken), at('11:06'))) || (!W && est(show(strip(gone), at('11:06')))));
  add('30zb-2 簽發者停用，紀錄仍通過', () => { const s = F.symbol({ d1: T, h1: T, m15: T }); return Q.stamped(s, F.ISSUERS.map(x => ({ ...x, disabled: 0 }))) === 'ok'; });
}
// 30zb-5A：整根無成交，之後撤回或契約停用
{
  const r = make(D0, D0.concat(mk([102, 103], 0.5))), b = bar(r, 'h1', T, 0), base = r.filter(x => x !== b), nt = F.sign({ type: 'noTrade', id: 'NT', market: 'TWSE', symbol: F.SYM, tf: 'h1', day: T, start: H(0).start, known: at('10:01'), dataset: 'fake-min', endpoint: 'candles', proof: F.proof('h1', T, at('10:01')) }), skip = (l, t) => !!K.resolve(inp(l, t).h1, H(0), t).skip;
  add('對照：無成交證明有效時，這一根略過', () => skip(base.concat(nt), at('10:15')), true);
  add('30zb-5A 無成交證明 10:20 撤回，11:10 仍略過', () => skip(base.concat({ ...nt, gone: at('10:20') }), at('11:10')));
  add('30zb-5A 契約 10:20 停用，11:10 仍略過', () => skip(base.concat(nt).map(x => (x.id === 'fake-contract' ? { ...x, disabled: at('10:20') } : x)), at('11:10')));
}
// 30zb-5B：官方日高 120、60 分最高 104.5，沒有任何對帳紀錄
{
  const h = D0.concat(mk([102, 103, 104, 103, 103.5], 0.5)), r = F.fromInput({ d1: feed('d1', D0.concat([{ c: 103.5, h: 120, l: 101.5 }]), at('13:30')), h1: feed('h1', h, at('13:30')) });
  add('30zb-5B 日線和 60 分明知不符，沒有對帳紀錄就照用', () => { const c = show(r, at('15:20')); return !c.stopped && c.raw.h.sn.code !== 'pending'; });
}
// 30zb-4：刪掉整份警戒歷史，總指紋重算
{
  const r = make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5], 0.5))).filter(x => x.type !== 'contract').sort((a, b) => a.known - b.known), cs = [F.CONTRACT, F.OFFICIAL], A = { diagnose: (l, ...a) => F.diagnose(l.concat(cs), ...a), assemble: (l, ...a) => F.assemble(l.concat(cs), ...a) }, l = EV.ledger(sha, A); r.filter(x => x.known <= at('10:06')).forEach(x => l.append(x));
  const p = l.publish({ sel, now: at('10:06'), code: 'c', opt: OPT, base: 0 }), v = JSON.parse(l.dump()); if (!p.ok) throw new Error(p.why);
  const wipe = () => { v.body.hist = []; v.sum = sha(EV.stable(v.body)); return EV.reopen(sha, A, JSON.stringify(v), 'c'); };
  add('30zb-4 警戒歷史整份刪掉，重開後看起來像沒有警戒', () => { const o = wipe(); return o.ok === true && (!o.status || o.status === 'verified') && !(o.history && o.history.unknown); });
}
// 30zb-6
add('30zb-6 示範頁組裝時沒有傳同一個截止時間', () => /F\.assemble\(r, F\.sel, opt\)/.test(fs.readFileSync(path.join(dir, 'scenes.js'), 'utf8')));

let bad = 0; list.forEach(([w, v, want]) => { if (v !== want) bad++; console.log(`${v === want ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}`); });
console.log(`30zb 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
