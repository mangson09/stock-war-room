/*
 * 30x 第五節 X1–X6 的補充反例。用法：unshare -rn node trend-s1/check/test-x.js
 */
'use strict';
const path = require('path'), crypto = require('crypto');
const dir = process.env.S1DIR ? path.resolve(process.env.S1DIR) : path.join(__dirname, '..'), need = f => require(path.join(dir, f));
const K = need('bars.js'), C = need('card.js'), Q = need('contract.js'), S = need('sessions.js'), V = need('events.js'), R = need('reconcile.js'), S1A = need('adapter.js'), EV = need('evidence.js'), N = need('alerts.js'), G = need('guard.js'), F = need('fake.js'), { LEAD, mk, feed } = need('cases.js');
const SG = ({ forged, ...r }) => (forged ? r : F.sign(r.symbol && !r.market ? { market: 'TWSE', ...r } : r)), A = Object.fromEntries(['assemble', 'diagnose', 'reconcile'].map(k => [k, (r, ...a) => F[k](r.map(SG), ...a)]));
const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), sel = F.sel, sha = s => crypto.createHash('sha256').update(s).digest('hex'), OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } };
let n = 0, bad = 0; const ok = (id, what, v, got) => { n++; if (!v) bad++; if (!v || process.argv.includes('--all')) console.log(`${v ? '✓' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const D0 = LEAD(0.5), HL = D0.concat(mk([102, 103], 0.5));
const SQ = require('./square.js')(K);      // 過去的整天先改成日線和分鐘一致（見 square.js）
const make = (d, h, uh, o) => { o = o || {}; const a = feed('d1', d, at('13:30', o.dd || Y)), b = feed('h1', h, uh || at('11:00')); if (o.event) a.events = b.events = o.event; return F.fromInput((o.raw ? x => x : SQ)({ d1: a, h1: b }), o); };
const show = (r, now, o) => A.diagnose(r, sel, now, { ...OPT, ...o }), slots = (d, tf) => K.slotsOf(d, tf), H = (d, i) => slots(d, 'h1')[i], drop = (r, f) => r.filter(x => !f(x));
const hbar = (r, d, i) => r.find(x => x.type === 'bars' && x.tf === 'h1' && x.day === d && x.rows[0].t === F.iso(H(d, i).start)), base = () => make(D0, HL), why = c => (c.stopped ? 'stop' : c.raw.h.pend ? c.raw.h.pend.why : c.raw.h.sn.pending || 'ok'), P = (tf, k, z) => F.proof(tf, T, k, z);
const thr = f => { try { f(); return false; } catch (e) { return true; } }, byTime = r => r.slice().sort((a, b) => a.known - b.known);

// ── X1 證明不能偽造、移用、繞過 ──
{
  const r = base(), b = hbar(r, T, 0), b1 = hbar(r, T, 1), NOW = at('10:06'), swap = z => r.map(x => (x === b ? { ...x, ...z } : x)), pf = z => ({ proof: { ...b.proof, ...z } });
  ok('X1', '正例：有效證明可以採用，不是一律拒絕', why(show(r, NOW)) === 'ok' && show(r, NOW).raw.h.last.end === at('10:00'));
  ok('X1', '內容改了一個數字、證明沒換：指紋對不上，不採用', why(show(swap({ rows: [{ ...b.rows[0], h: 102.6 }], forged: true }), NOW)) === 'noproof');
  ok('X1', '拿別根的證明來用：不採用', why(show(r.map(x => (x === b1 ? { ...x, proof: b.proof, forged: true } : x)), at('11:06'))) === 'noproof');
  ok('X1', '拿 15 分的證明給 60 分用：不採用', why(show(swap({ proof: F.sign({ ...b, tf: 'm15' }).proof, forged: true }), NOW)) === 'noproof');
  ok('X1', '市場、商品、日期、口徑、來源、版本不同：都不採用', [{ market: 'TPEX' }, { symbol: 'FAKE2' }, { day: Y }, { scope: 'odd' }, { publisher: '別家' }, { contractVersion: '2' }, { contract: 'other' }, { dataset: 'x' }, { endpoint: 'x' }].every(z => why(show(swap(pf(z)), NOW)) === 'noproof'));
  const nop = swap({ proof: undefined }), late = k => nop.concat({ type: 'proof', id: 'PF', known: at(k), bars: b.id, symbol: F.SYM, day: T, proof: { ...b.proof, to: at('10:00') } });
  ok('X1', '證明 10:20 才到：10:15 看不能用，10:21 才能用；補看 10:15 結果不變', why(show(late('10:20'), at('10:15'))) === 'noproof' && show(late('10:20'), at('10:21')).raw.h.last.end === at('10:00') && EV.digest(show(late('10:20'), at('10:15'))) === EV.digest(show(nop, at('10:15'))));
  ok('X1', '晚到的證明宣稱涵蓋到收到行情以後：不採用', why(show(late('10:20').map(x => (x.id === 'PF' ? { ...x, proof: { ...x.proof, to: at('10:10') } } : x)), at('10:21'))) === 'noproof');
  const c13 = make(D0, D0.concat(mk([102, 103, 104, 103, 103], 0.5)), at('13:30')), tb = hbar(c13, T, 4);
  ok('X1', '證明只涵蓋到 13:29、還沒到尾棒實際終點：不採用', why(show(c13.map(x => (x === tb ? { ...x, proof: { ...x.proof, to: at('13:29') } } : x)), at('13:40'))) === 'noproof' && why(show(c13, at('13:40'))) === 'ok');
  ['src', 'trusted', 'noproof', 'verified', 'testMode', 'fakeMode', 'synthetic', 'approvedBy'].forEach(k => ok('X1', `資料自己寫 ${k}：整條線停下`, show(swap({ [k]: k === 'src' ? at('10:00') : true }), NOW).stopped && show(swap({ rows: [{ ...b.rows[0], [k]: 1 }] }), NOW).stopped));
  // 正式入口
  const [, data] = F.split(r), real = S1A.diagnose(data, sel, NOW, OPT), fake = F.diagnose(r, sel, NOW, OPT);
  ok('X1', '正式入口的來源表是空的：同一份假資料，日線和 60 分都沒有終值', Q.REGISTRY.length === 0 && Object.isFrozen(Q.REGISTRY) && real.raw.d.seq.length === 0 && real.raw.h.seq.length === 0 && !real.good && !real.bad, `${real.raw.d.sn.pending}／${real.raw.h.sn.pending}`);
  ok('X1', '把假契約夾在資料裡送進正式入口：停下', S1A.diagnose(r, sel, NOW, OPT).stopped === true && thr(() => Q.REGISTRY.push(F.CONTRACT)));
  ok('X1', '測試入口的卡片永遠帶標記，正式入口不帶；直接呼叫核心的卡片不被承認', fake.synthetic === true && !real.synthetic && S1A.issued(fake) && S1A.issued(real) && !S1A.issued(C.build(F.assemble(r, sel, OPT).inp, NOW)) && !S1A.issued({ ...fake }));
  const reg = z => r.map(x => (x.id === 'fake-contract' ? { ...x, ...z } : x));
  ok('X1', '契約到期、停用時間寫壞、同號兩份、沒有版本：不採用', [{ until: at('09:30') }, { disabled: '昨天' }, { version: undefined }].every(z => why(show(reg(z), NOW)) !== 'ok') && why(show(r.concat({ ...F.CONTRACT }), NOW)) === 'noproof');
  ok('X1', '契約到期後才收到的資料，證明本身就不成立', !!Q.prove(b, H(T, 0), F.plain([F.CONTRACT]), null, 'TWSE').src && Q.prove(b, H(T, 0), F.plain([{ ...F.CONTRACT, until: at('09:30') }]), null, 'TWSE').why === 'noproof');
  const st = EV.ledger(sha, A); byTime(r).filter(x => x.known <= at('11:00')).forEach(x => st.append(x)); st.publish({ sel, now: at('11:01'), code: 'c', opt: OPT, base: 0 });
  ok('X1', '假來源算出的存檔，用正式入口重新載入：不承認', EV.reopen(sha, S1A, st.dump(), 'c').ok === false && EV.reopen(sha, A, st.dump(), 'c').ok === true);
}

// ── X2 場次、級距 ──
{
  const four = make(D0, D0.concat(mk([102, 103, 104, 103], 0.5)), at('13:00')), S0 = H(T, 4).start, main = { t: F.iso(S0), h: '101', l: '99', c: '100' }, x = (h, p, z) => ({ t: F.iso(at(h)), h: p, l: p, c: p, ...z }), tail = (rows, known, o) => F.bars('h1', T, rows, known, o), see = (rows, o, k) => show(four.concat(tail(rows, at(k || '13:31'), o)), at('13:40'));
  let c = see([main, x('13:30', '110')]), b = c.raw.h.last;
  ok('X2', '正常收盤：13:30 獨立的收盤撮合併入尾棒一次', b.h === 110 && b.l === 99 && b.c === 110 && b.end === at('13:30') && b.start === S0);
  c = see([x('13:30', '104')]); ok('X2', '尾段只有收盤撮合：契約寫明省略就是零成交才採用；沒寫就待核', c.raw.h.last.start === S0 && c.raw.h.last.c === 104 && show(four.concat(tail([x('13:30', '104')], at('13:31'))).map(v => (v.id === 'fake-contract' ? { ...v, omitMeansNone: undefined } : v)), at('13:40')).raw.h.pend != null);
  const dl = drop(four, v => v.type === 'session' && v.from === T).concat([F.session(T, { symbol: F.SYM, id: 'DL', state: 'delayed', known: at('13:30:10') }), F.session(T, { symbol: F.SYM, id: 'DC', supersedes: 'DL', close: '13:33', known: at('13:33:20') })]), dsee = rows => show(dl.concat(tail(rows, at('13:34'), { session: 'DC' })), at('13:40')).raw.h;
  ok('X2', '13:30 試撮和 13:33 成交：價格相同或不同都不猜，待核', ['110', '105'].every(p => dsee([main, x('13:30', p, { trial: true }), x('13:33', '110')]).pend.why === 'slot' && dsee([main, x('13:30', p), x('13:33', '110')]).pend.why === 'slot'));
  ok('X2', '混進盤後定價或零股、或 13:33 以後的成交：整根待核', [{ board: 'odd-lot' }, { board: 'after-hours' }].every(z => dsee([main, x('13:33', '110', z)]).pend.why === 'slot') && dsee([main, x('13:33', '110'), x('14:30', '111')]).pend.why === 'slot');
  const nt = four.concat(F.sign({ type: 'noTrade', id: 'NT', symbol: F.SYM, tf: 'h1', day: T, start: S0, known: at('13:31'), dataset: 'fake-min', endpoint: 'candles', proof: P('h1', at('13:31')) }));
  ok('X2', '整段都沒有成交而且經確認：不造尾棒', show(nt, at('13:40')).raw.h.pend == null && show(nt, at('13:40')).raw.h.last.end === at('13:00'));
  const p = (v, d, w) => K.legalPrice(v * 1e8, w || 1, true, 'stock', S.tickRule('TWSE', 'stock', d).bands), o = '2027-07-02', w = '2027-07-05';
  ok('X2', '500、1000 元交界與新制前後', p(499.7, o) === 500 && p(499.2, o) === 499.5 && p(500.2, o) === 501 && p(999.5, o) === 1000 && p(1000.5, o) === 1005 && p(1000.5, w) === 1001 && p(500.2, w) === 501 && p(499.2, w) === 499.5 && p(1000.5, w, -1) === 1000, [p(499.7, o), p(500.2, o), p(1000.5, o), p(1000.5, w)].join());
  ok('X2', '還不知道新規則的時候，不能預先顯示新制價位', S.tickRule('TWSE', 'stock', w, null, at('12:00', '2026-12-01')) === null && S.tickRule('TWSE', 'stock', w, null, at('12:00', '2026-12-26')).bands[4][1] === 100 && S.tickRule('TWSE', 'stock', o, null, at('12:00', '2026-12-01')) !== null);
  const cal = S.calendar([F.calendar(T, 'open'), F.calendar('2026-12-28', 'open', { known: 0 })], 'TWSE'), cal2 = S.calendar([F.calendar(T, 'open'), F.calendar('2026-12-25', 'closed', { known: 0 }), F.calendar('2026-12-28', 'open', { known: 0 })], 'TWSE');
  ok('X2', '中間有一天不知道開不開市：不猜下一個交易日；知道休市才跳過', cal.next(T, at('14:00')) === null && cal2.next(T, at('14:00')) === '2026-12-28');
  ok('X2', '沒有時區、單位沒寫：不收；空白、NaN、文字：不當成 0', Q.time('2026-12-24T09:00:00', 'iso', T).why && Q.time(at('09:00'), '', T).why && Q.time(NaN, 'ms', T).why && Q.price('').none && Q.price('abc').bad && Q.price(NaN).bad);
  const one = make(D0, HL), b1 = hbar(one, T, 1); ok('X2', '時間單位錯、日期剛好對：對不上任何一根的開始時間，不採用', show(one.map(v => (v === b1 ? { ...v, unit: 'ms', rows: [{ ...v.rows[0], t: H(T, 1).start + 7 }] } : v)), at('11:06')).raw.h.pend != null);
  const shift = dl.concat(F.session(T, { symbol: F.SYM, id: 'D3', supersedes: 'DC', close: '13:35', known: at('13:50') }), tail([main, x('13:33', '110')], at('13:34'), { session: 'DC' })), t1 = show(shift, at('13:40')), t2 = show(shift, at('13:51'));
  ok('X2', '場次終點晚到更正：13:40 的畫面不變，之後原證明不再適用', t1.raw.h.last.end === at('13:33') && EV.digest(t1) === EV.digest(show(drop(shift, v => v.v === 'D3'), at('13:40'))) && t2.raw.h.last.end === at('13:00') && t2.raw.h.pend != null, why(t2));
}

// ── X3 無成交、對帳 ──
{
  const r = base(), b1 = hbar(r, T, 1), nt = { type: 'noTrade', id: 'NT', symbol: F.SYM, tf: 'h1', day: T, start: H(T, 1).start, known: at('11:01'), dataset: 'fake-min', endpoint: 'candles', proof: P('h1', at('11:01')) }, no = drop(r, v => v === b1);
  ok('X3', '契約沒寫「省略就是零成交」，或商品是指數：不能當無成交', why(show(no.concat(nt).map(v => (v.id === 'fake-contract' ? { ...v, omitMeansNone: undefined } : v)), at('11:10'))) !== 'ok' && why(show(no.concat(nt).map(v => (v.type === 'symbol' ? { ...v, cls: 'index' } : v)), at('11:10'))) !== 'ok' && why(show(no.concat(nt), at('11:10'))) === 'ok');
  ok('X3', '有可信成交又宣布無成交：不刪、不跳過，待核', why(show(r.concat(nt), at('11:10'))) === 'trade');
  const days = ['2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04'], s = { ...H(T, 1), tail: false }, tr = d => ({ kind: 'empty', healthy: true, from: s.start, to: s.end, at: at('18:00', d) });
  ok('X3', '第 5 個交易日還沒走完、同一天抓三次：都不能提請永久缺', !R.lostReady(s, days.slice(1, 4).map(tr), days, at('10:00', days[5])).ok && !R.lostReady(s, [tr(days[1]), tr(days[1]), tr(days[1])], days, at('19:00', days[5])).ok && R.lostReady(s, days.slice(1, 4).map(tr), days, at('14:00', days[5])).ok);
  const full = z => { const h = [100, 102, 101, 103, 104].map((v, i) => ({ slot: H(T, i), h: v + 1, l: v - 1, c: v, indep: true })); return R.day({ official: 'ok', d: { h: 105, l: 99, c: 104, ...z }, h, m: [], scope: 'same' }); };
  ok('X3', '每一根都說自己有證明，但官方高、低、收對不起來：整天的 60 分都待核', [{ h: 106 }, { l: 98 }, { c: 103 }].every(z => full(z).h1 === H(T, 0).start && full(z).daily === true) && full({}).h1 === null);
  const adj = show(r.map(v => (v === b1 ? { ...v, adjusted: true } : v)), at('11:06')); ok('X3', '還原價混進來：停下，不拿來比', adj.stopped);
  const other = r.map(v => (v === b1 ? { ...v, symbol: 'FAKE1A' } : v)); ok('X3', '代號相似的別檔股票：不會被拿來補', show(other, at('11:06')).raw.h.last.end === at('10:00'));
}

// ── X4 重算不能清掉警戒 ──
{
  const r = byTime(make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5], 0.5)))), cut = t => r.filter(v => v.known <= t), go = (rs, sha0, adapter) => { const l = EV.ledger(sha0 || sha, adapter || A); rs.forEach(v => l.append(v)); return l; };
  const l = go(cut(at('11:00'))), p = l.publish({ sel, now: at('11:01'), code: 'c1', opt: OPT, base: 0 }); ok('X4', '發布成功，日線和 60 分各一輪警戒', p.ok && N.view(l.cur.reg).rows.length === 2, N.view(l.cur.reg).line);
  const text = l.dump(), o = EV.reopen(sha, A, text, 'c1', l.anchor); ok('X4', '重新載入：逐欄相同，警戒都在', o.ok && EV.stable(o.ledger.cur) === EV.stable(l.cur));
  const off = r.map(v => (v.id === 'fake-contract' ? { ...v, disabled: at('11:05') } : v)), l2 = go(byTime(off).filter(v => v.known <= at('11:00'))); l2.publish({ sel, now: at('11:01'), code: 'c1', opt: OPT, base: 0 });
  const p2 = l2.publish({ sel, now: at('11:06'), code: 'c1', opt: OPT, base: 1 }), o2 = EV.reopen(sha, A, l2.dump(), 'c1', l2.anchor); ok('X4', '來源停用後重開：60 分待核，兩輪警戒還在', p2.ok && p2.card.raw.h.sn.pending === 'contract' && o2.ok && N.view(o2.ledger.cur.reg).rows.length === 2);
  // 來源整個拿掉（分鐘終值變成 0 筆），歷史紀錄仍要留著
  const none = drop(cut(at('11:00')), v => v.id === 'fake-contract'), as = A.assemble(none, sel, OPT), u = N.update(l.cur.reg, show(none, at('11:10')), as.inp, at('11:10')); ok('X4', '60 分完全沒有終值時，先前的 60 分警戒仍列出，不算消失', !u.vanished.length && N.view(u.reg).rows.length === 2 && N.view(u.reg).rows.some(v => v.tf === 'h1' && v.state === '保留'), N.view(u.reg).line);
  const short = A.assemble(r, sel, { ...OPT, start: { d1: '2026-12-21', h1: '2026-12-21', m15: T } }), sc = show(r, at('11:10'), { start: { d1: '2026-12-21', h1: '2026-12-21', m15: T } }), u2 = N.update(l.cur.reg, sc, short.inp, at('11:10')); ok('X4', '縮短歷史、改起算日：舊警戒不會因此不見', N.view(u2.reg).rows.length === 2 && u2.reg.rounds[Object.keys(l.cur.reg.rounds)[0]].state !== '結束', u2.vanished.length ? '判為違規、停止更新' : '保留');
  {
    // 15 分警戒：15 分後來不能顯示，警戒仍在
    const m = feed('m15', D0.concat(mk([99, 99, 99, 99, 98.5, 98.5, 98.5, 98.5], 0.5)), at('11:00')), rr = byTime(F.fromInput(SQ.up({ d1: feed('d1', D0, at('13:30', Y)), m15: m }))), l3 = go(rr.filter(v => v.known <= at('11:00'))); l3.publish({ sel, now: at('11:01'), code: 'c', opt: OPT, base: 0 }); const had = N.view(l3.cur.reg).rows.filter(v => v.tf === 'm15').length, q = drop(rr, v => v.id === 'fake-contract'), u3 = N.update(l3.cur.reg, show(q, at('11:10')), A.assemble(q, sel, OPT).inp, at('11:10'));
    ok('X4', '15 分不顯示時，舊的 15 分警戒仍列出', had === 1 && N.view(u3.reg).rows.some(v => v.tf === 'm15') && !u3.vanished.length, N.view(u3.reg).line);
  }
  const j = JSON.parse(text), broke = f => { const v = JSON.parse(text); f(v); return EV.reopen(sha, A, JSON.stringify(v), 'c1'); };
  ok('X4', '存檔被截斷、少一筆、改一個數字：不給現況', EV.reopen(sha, A, text.slice(0, -50), 'c1').why === 'broken' && !broke(v => v.body.recs.pop()).ok && !broke(v => { v.body.recs[5].known++; }).ok && j.body.recs.length > 5);
  ok('X4', '有人從存檔裡刪掉一輪警戒：載入時抓得到', broke(v => { const g = v.body.hist[v.body.hist.length - 1].reg.rounds; delete g[Object.keys(g)[0]]; }).why === 'broken');
  ok('X4', '存檔壞掉但讀得到舊警戒：照樣列出來', broke(v => v.body.recs.pop()).history.rows.length === 2);
  ok('X4', '程式版本不同：不直接沿用', EV.reopen(sha, A, text, 'c2').why === 'version');
  ok('X4', '沒有錨、錨對不上、少了幾筆紀錄：都沒有現況，舊警戒照列', (a => a.every(q => (!q.ledger || q.ledger.cur === null) && q.status !== 'verified' && q.history.rows.length === 2))([EV.reopen(sha, A, text, 'c1'), EV.reopen(sha, A, text, 'c1', { ...l.anchor, v: 9 }), broke(v => { v.body.recs.length -= 3; })]));
  const v0 = EV.stable(l.cur); ok('X4', '兩邊同時發布：後到的作廢，畫面維持上一份', l.publish({ sel, now: at('11:02'), code: 'c1', opt: OPT, base: 0 }).why === 'race' && EV.stable(l.cur) === v0);
  ok('X4', '寫到一半失敗：維持上一份，不是空白', (() => { const x = l.publish({ sel: { seg: '沒有這檔' }, now: at('11:02'), code: 'c1', opt: OPT, base: 1 }); return !x.ok && x.keep === l.cur && EV.stable(l.cur) === v0; })());
  ok('X4', '發布前一刻來源被停用或逾時：晚到的結果不發布', l.publish({ sel, now: at('11:02'), code: 'c1', opt: OPT, base: 1, alive: () => false }).why === 'cancelled' && EV.stable(l.cur) === v0);
  // 更正晚到：不能當成生效日就知道
  const e1 = F.event('A', 'v1', T, 101, 90.9, at('08:00')), e2 = F.event('A', 'v2', T, 101, 95.95, at('11:20'), { status: 'fix', supersedes: 'v1' }), f = V.events([e1, e2], F.SYM); ok('X4', '11:20 才到的更正，生效日早上看不到', f(at('09:00'))[T].ref === '90.9' && f(at('11:21'))[T].ref === '95.95');
  ok('X4', '版本鏈缺一段、撤回後又冒出舊版：待核', V.events([e1, F.event('A', 'v3', T, 101, 96, at('11:30'), { status: 'fix', supersedes: 'v2' })], F.SYM)(at('11:31'))[T].unknown && V.events([e1, F.event('A', 'w', T, '', '', at('10:00'), { status: 'withdraw', supersedes: 'v1' }), F.event('A', 'v1b', T, 101, 90.9, at('10:30'))], F.SYM)(at('10:31'))[T].unknown);
  ok('X4', '兩個「首次正式」互不承認：不取最後收到的，待核', V.events([e1, F.event('A', 'v9', T, 101, 96, at('09:00'))], F.SYM)(at('09:01'))[T].unknown === true);
  const ex = (p, x) => show(make(D0, D0.concat(mk([91, 93], 0.5))).concat(F.event('A', 'v1', T, p, x, at('08:00'))), at('11:06')).raw.h.sn; ok('X4', '前收盤用字串精確比：101.00 可以，101.01 不行', ex('101.00', '90.90').code !== 'pending' && ex('101.01', '90.90').pending === 'factor');
  const keepR = N.update(l.cur.reg, show(r, at('11:10')), A.assemble(r, sel, OPT).inp, at('11:10')); ok('X4', '同樣資料再算一次：不會多出新的一輪', Object.keys(keepR.reg.rounds).length === 2);
}

// ── X6 正例與界線 ──
{
  const r = base(), noD = drop(r, v => v.type === 'bars' && v.tf === 'd1'), c = show(noD, at('11:06')); ok('X6', '沒有官方日線、60 分有證明：60 分照講自己的，日線不給主方向', c.raw.d.sn.code === 'pending' && c.raw.h.sn.code !== 'pending' && !(c.good && c.good.tf === 'd1'), c.headline);
  const day = show(drop(make(D0, HL, null, { raw: true }), v => v.id === 'fake-contract'), at('11:06')); ok('X6', '只有日線：日線可用，不拿日線或昨天的 60 分頂替', day.raw.d.sn.code === 'est' && day.raw.h.sn.code === 'pending' && day.good.tf === 'd1' && !day.more.m15);
  const lr = byTime(make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5], 0.5)))), l = EV.ledger(sha, A); lr.filter(v => v.known <= at('11:00')).forEach(v => l.append(v)); l.publish({ sel, now: at('11:01'), code: 'c', opt: OPT, base: 0 }); const k = Object.keys(l.cur.reg.rounds);
  ok('X6', '沒有寫入權限的註記：拒絕，紀錄不變', l.note(k[0], 'Manson', [], at('11:02')).why === 'permission' && l.cur.reg.notes.length === 0); k.forEach(x => l.note(x, 'Manson', ['notes:write'], at('11:02')));
  ok('X6', '全部已看過：幾輪、沒有解除，都還寫著', /警戒 2 輪仍在/.test(N.view(l.cur.reg).line) && /沒有解除/.test(N.view(l.cur.reg).line));
  const ex = Object.keys({ ...S1A, ...EV, ...G, ...N }); ok('X6', '沒有啟動下一階段、排程、寫正式資料、切換契約的功能', !ex.some(x => /start|deploy|schedule|promote|enable|send|connect/i.test(x)), ex.join('、'));
}

// ── X5 隔離與資源 ──
(async () => {
  const W = [{ host: 'ok.example', path: '/data/' }], U = 'https://ok.example/data/a', dns = ips => G.allow(W, 'GET', U, false, ips);
  ok('X5', '允許的網域解析到內網、本機、或沒有結果：拒絕；公網可以', dns(['93.184.216.34']) && [['10.1.2.3'], ['127.0.0.1'], ['192.168.1.1'], ['172.20.0.1'], ['169.254.169.254'], ['100.64.0.1'], ['::1'], ['fd00::1'], ['fe80::1'], ['::ffff:10.0.0.1'], ['93.184.216.34', '10.0.0.1'], []].every(v => !dns(v)));
  const full = { store: true, display: true, keepDays: 30, readers: 'Manson', destroy: '刪除', doc: '條款' }; ok('X5', '條款不明就不准保存', G.rights(full) && !G.rights(null) && Object.keys(full).every(k => { const v = { ...full }; delete v[k]; return !G.rights(v); }));
  const b = G.budget(20), src = G.source(); let sent = 0; for (let i = 0; i < 12; i++) if (b.take(i).ok) sent++; for (let i = 0; i < 12; i++) if (b.take(100 + i).ok) sent++; ok('X5', '兩邊併發加上重試：合計不超過 20', sent === 20);
  let shown = '上一份', live = true; const wait = (ms, v) => new Promise(y => setTimeout(() => y(v), ms)), out = await G.run(() => ({ done: wait(60, '晚到的'), kill() {} }), () => 1, 20); if (out.ok) shown = out.out; await wait(80); ok('X5', '逾時後才算完：畫面仍是上一份', shown === '上一份' && !out.ok);
  const rv = await G.run(() => ({ done: wait(20, 'x').then(v => { live = false; return v; }), kill() {} }), () => live, 500); ok('X5', '計算到一半來源被停用：結果作廢', !rv.ok);
  ok('X5', '多個來源狀況分開算：一個停掉不影響另一個', (() => { const a = G.source(), c = G.source(); a.on({ status: 403 }, 0); return a.state === 'stopped' && c.on({ status: 200 }, 0).state === 'ok' && src.state === 'ok'; })());
  const { nets } = require('./net.js')(); ok('X5', '沒有禁網就不算驗證過', !!nets && !nets.length, !nets || nets.length ? '這次不是在禁網環境執行，結果無效' : '');
  console.log(`\nX 補充：${n} 項，錯誤 ${bad} 項`); process.exitCode = bad ? 1 : 0;
})();
