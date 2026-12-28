/*
 * S1 驗收：30w 第八節矩陣（V1-1 … V6-8），加上等價、亂序、不偷看未來、改壞測試用的檢查。
 * 用法：unshare -rn node --expose-gc trend-s1/check/test-s1.js [--quick]。不連網、只有自編資料。
 */
'use strict';
const path = require('path'), crypto = require('crypto'), fs = require('fs'), { Worker } = require('worker_threads');
const dir = process.env.S1DIR ? path.resolve(process.env.S1DIR) : path.join(__dirname, '..'), need = f => require(path.join(dir, f));
const E = need('engine.js'), K = need('bars.js'), C = need('card.js'), Q = need('contract.js'), S = need('sessions.js'), V = need('events.js'), R = need('reconcile.js'), S1A = need('adapter.js'), EV = need('evidence.js'), N = need('alerts.js'), G = need('guard.js'), F = need('fake.js'), X = need('demo.js'), { LEAD, LEAD_L2, mk, feed } = need('cases.js');
// 測試裡改過內容的紀錄要重算指紋；forged 的不重算，用來測假證明
const SG = ({ forged, ...r }) => (forged ? r : F.sign(r.symbol && !r.market ? { market: 'TWSE', ...r } : r)), A = { weekdays: S1A.weekdays, ...Object.fromEntries(['assemble', 'diagnose', 'reconcile'].map(k => [k, (r, ...a) => F[k](r.map(SG), ...a)])) };
const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), sel = F.sel, sha = s => crypto.createHash('sha256').update(s).digest('hex'), OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } };
let n = 0, bad = 0; const seen = new Set(), clone = v => JSON.parse(JSON.stringify(v));
const ok = (id, what, v, got) => { n++; seen.add(id); if (!v) bad++; if (!v || process.argv.includes('--all')) console.log(`${v ? '✓' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const D0 = LEAD(0.5);                                      // 日線：上升確立，重要低點 100，段高 110
// 日線到昨天，60 分鐘到指定時間
const SQ = require('./square.js')(K);      // 過去的整天先改成日線和分鐘一致（見 square.js）
const make = (d, h, uh, o) => { o = o || {}; const a = feed('d1', d, at('13:30', o.dd || Y)), b = feed('h1', h, uh || at('11:00')); if (o.event) a.events = b.events = o.event; return F.fromInput((o.raw ? x => x : SQ)({ d1: a, h1: b }), o); };
const show = (r, now, o) => A.diagnose(r, sel, now, { ...OPT, ...o });
const st = c => (c.stopped ? 'stop' : `${c.raw.d.sn.code}/${c.raw.h.sn.code}${c.raw.h.sn.pending ? ':' + c.raw.h.sn.pending : ''}`);
const slots = (d, tf) => K.slotsOf(d, tf), H = (d, i) => slots(d, 'h1')[i], ix = r => r.slice().sort((a, b) => a.known - b.known);
const drop = (r, f) => r.filter(x => !f(x)), hbar = (r, d, i) => r.find(x => x.type === 'bars' && x.tf === 'h1' && x.day === d && x.rows[0].t === F.iso(H(d, i).start));
const HL = D0.concat(mk([102, 103], 0.5)), base = () => make(D0, HL), lit = c => C.isRisk(c.raw.d.sn) || C.isRisk(c.raw.h.sn);
// 日線的狀態、方向、風險、關卡，整份拿來比
const dsig = c => JSON.stringify([c.raw.d.sn, C.isRisk(c.raw.d.sn), c.chips.d1, c.raw.d.last && c.raw.d.last.start]);

// ── V1 終值證明 ──
{
  const r = base(), b = hbar(r, T, 0), NOW = at('10:06');
  const swap = (p, extra) => r.map(x => (x === b ? { ...x, known: at('10:00:07'), forged: false, proof: p, observe: { quote: at('10:00:05'), sent: at('10:00:06') }, ...extra } : x));
  const full = show(r, NOW); ok('V1-0', '對照：有供應商承諾時 60 分鐘可用', full.raw.h.sn.code !== 'pending', st(full));
  let c = show(swap(undefined), NOW); ok('V1-1', '報價已更新、K 線沒有證明：不是終值', c.raw.h.sn.pending === 'noproof' || c.raw.h.pend.why === 'noproof', st(c));
  const again = swap(undefined).concat({ ...b, id: 'again', known: at('09:00', '2026-12-25'), proof: undefined }); c = show(again, at('09:01', '2026-12-25'));
  ok('V1-2', '隔日重抓相同：仍不是終值', c.raw.h.pend.why === 'noproof' && c.raw.h.pend.slot.start === H(T, 0).start, st(c));
  c = show(swap(undefined), at('11:06')); ok('V1-3', '已有下一根棒：前一根仍不是終值', c.raw.h.pend.why === 'noproof' && c.raw.h.pend.slot.start === H(T, 0).start);
  const flag = swap(undefined, { isClose: true, closePrice: '102' }); ok('V1-4', 'isClose 為真、收盤價相同：仍不是終值，日線跟沒動過的同一份資料完全相同', (z => z.raw.h.pend.why === 'noproof' && dsig(z) === dsig(show(r, at('11:06'))))(show(flag, at('11:06'))));
  c = show(swap(undefined), at('16:31')); ok('V1-5', '過了 16:30 沒有發布證據：不放行', c.raw.h.pend.why === 'noproof');
  c = show(r.map(x => (x === b ? { ...x, src: at('10:00') } : x)), NOW); ok('V1-6', '呼叫的人自己填涵蓋時間：拒收，整條線停下', c.stopped && c.violations[0].why === 'preset');
  c = show(make(D0, HL, null, { contract: false, raw: true }), at('11:06')); ok('V1-7', '契約表是空的：分鐘終值 0 筆，日線照常，15 分不顯示', c.raw.h.seq.length === 0 && c.raw.h.sn.code === 'pending' && c.raw.d.sn.code === 'est' && c.good.tf === 'd1' && c.bad.tf === 'd1' && !c.more.m15 && c.facts.some(f => /不代表波段安全/.test(f)));
  ok('V1-7', '沒有核准、沒有承諾、有反例、別的端點：都不成立', [{ approvedBy: 'Claude' }, { commitment: '' }, { counterexample: true }, { endpoint: 'other' }, { tfs: ['m15'] }].every(z => show(r.map(x => (x.id === 'fake-contract' ? { ...x, ...z } : x)), at('11:06')).raw.h.seq.length === 0));
  const lost = make(D0, D0.concat(mk([99, 98.5], 0.5))), off = lost.map(x => (x.id === 'fake-contract' ? { ...x, disabled: at('11:30') } : x)), p = show(off, at('11:20')), q = show(off, at('11:31'));
  ok('V1-8', '契約停用：先前警戒照亮、現況待核、停用以前的畫面不變', C.isRisk(p.raw.h.sn) && p.raw.h.sn.code !== 'pending' && q.raw.h.sn.pending === 'contract' && C.isRisk(q.raw.h.sn) && EV.digest(p) === EV.digest(show(lost, at('11:20'))), st(q));
  c = show(swap({ ...F.proof('d1', T, at('10:00:07')), dataset: b.dataset, endpoint: b.endpoint }), NOW); ok('V1-9', '官方日資料拿來證明 60 分鐘：拒絕', c.raw.h.pend.why === 'noproof');
  ok('V1-9', '證明缺任何一欄都不成立', Q.NEED.every(k => { const v = clone(b.proof); delete v[k]; return show(swap(v, { forged: true }), NOW).raw.h.pend.why === 'noproof'; }));
  ok('V1-9', '證明的商品、日期、範圍、時間不符都不成立', [{ symbol: 'X' }, { day: Y }, { from: H(T, 0).start + 1 }, { to: H(T, 0).end - 1 }, { to: at('10:00:08') }, { scope: 'odd-lot' }].every(z => show(swap({ ...b.proof, ...z }), NOW).raw.h.pend.why === 'noproof'));
}

// ── V2 場次、級距、日曆、時間 ──
{
  // 今天 60 分鐘走到 13:00，尾棒另外放
  const four = make(D0, D0.concat(mk([102, 103, 104, 103], 0.5)), at('13:00')), noS = drop(four, x => x.type === 'session' && x.from === T), S0 = H(T, 4).start;
  const tail = (rows, known, o) => F.bars('h1', T, rows, known, o), main = { t: F.iso(S0), h: '101', l: '99', c: '100' }, shut = (h, p) => ({ t: F.iso(at(h)), h: p, l: p, c: p });
  const delayed = F.session(T, { symbol: F.SYM, id: 'DL', state: 'delayed', known: at('13:30:10') }), closed = F.session(T, { symbol: F.SYM, id: 'DC', supersedes: 'DL', close: '13:33', known: at('13:33:20') });
  const good = noS.concat([delayed, closed, tail([main, shut('13:33', '110')], at('13:34'), { session: 'DC' })]); let c = show(good, at('13:40')), b = c.raw.h.seq[c.raw.h.seq.length - 1];
  ok('V2-1', '延後收盤 13:33：高 110、低 99、收 110，實際終點 13:33，只算一次', b.h === 110 && b.l === 99 && b.c === 110 && K.hm(b.end) === '13:33' && b.plan === at('13:30') && c.raw.h.seq.length === D0.length + 5, b && `${b.h}/${b.l}/${b.c} ${K.hm(b.end)}`);
  const m15 = noS.concat([delayed, closed, F.bars('m15', T, [{ t: F.iso(slots(T, 'm15')[17].start), h: '101', l: '99', c: '100' }, shut('13:33', '110')], at('13:34'), { session: 'DC' })]), a15 = A.assemble(m15, sel, OPT).maps.m15.get(slots(T, 'm15')[17].start);
  ok('V2-1', '15 分鐘尾棒同樣併入一次', a15.length === 1 && a15[0].h === 110 && a15[0].l === 99 && a15[0].c === 110 && a15[0].src >= at('13:33'));
  const early = noS.concat([delayed, tail([main], at('13:31'), { session: 'DL', proof: { to: at('13:30') } })]); c = show(early, at('13:31:30'));
  ok('V2-2', '暫緩收盤、13:31 宣稱涵蓋 13:30：不是終值，寫等延後收盤', c.raw.h.pend.why === 'wait' && c.raw.h.pend.delay && c.raw.h.last.end === at('13:00') && /等延後收盤/.test(c.time), c.time);
  c = show(early, at('14:01')); ok('V2-2', '延後太久沒有結果：待核，不永遠等', c.raw.h.sn.pending === 'session');
  c = show(noS.concat([delayed, closed, tail([main, shut('13:30', '105'), shut('13:33', '110')], at('13:34'), { session: 'DC' })]), at('13:40'));
  ok('V2-3', '13:30 和 13:33 都有、分不清是不是同一筆：不擇一', c.raw.h.pend.why === 'slot', c.raw.h.pend.why);
  c = show(noS.concat([delayed, closed, tail([main], at('13:34'), { session: 'DC' })]), at('13:40')); b = c.raw.h.seq[c.raw.h.seq.length - 1];
  ok('V2-4', '延後後仍沒有成交：不造價格，用棒內最後有效成交', b.c === 100 && b.h === 101 && c.raw.h.sn.code !== 'pending');
  ok('V2-5', '只有另一個市場的場次紀錄：不能套用', show(noS.concat([{ ...F.session(T), market: 'TPEX' }, tail([main], at('13:31'))]), at('13:40')).raw.h.sn.pending === 'session');
  ok('V2-5', '整個市場正常收盤、但延後名單沒查完：不能套用到個股', show(noS.concat([{ ...F.session(T), complete: false }, tail([main], at('13:31'))]), at('13:40')).raw.h.sn.pending === 'session');
  const u = 2003.4e8, p = (d, w) => K.legalPrice(u, w || 1, false, 'stock', S.tickRule('TWSE', 'stock', d).bands);
  ok('V2-6', '2003.4：7/2 是 2005，7/5 是 2004；往下 2000／2003', p('2027-07-02') === 2005 && p('2027-07-05') === 2004 && p('2027-07-02', -1) === 2000 && p('2027-07-05', -1) === 2003 && S.tickRule('TPEX', 'stock', '2027-07-05').bands[4][1] === 100);
  {
    // 7/2（五）收盤後看 7/5（一）的門檻：價格約 2000 元的假股票
    const days = A.weekdays('2027-06-07', '2027-07-05'), k = days.length - 1, bars = LEAD(0.5).map(v => ({ h: v.h * 20.034, l: v.l * 20.034, c: v.c * 20.034 })), use = days.slice(k - bars.length, k), fx = v => (Math.round(v * 1e4) / 1e4).toString();
    const mkr = cls => [F.symbol({ d1: use[0], h1: use[use.length - 1], m15: use[use.length - 1] }, { cls }), F.CONTRACT, F.OFFICIAL, ...F.checks(use[0], days[k], 0), ...use.flatMap((d, i) => [F.calendar(d, 'open', { v: 'P' + d, known: 0, confirmed: false }), F.calendar(d, 'open', { supersedes: 'P' + d }), F.session(d), F.bars('d1', d, [{ t: d, h: fx(bars[i].h), l: fx(bars[i].l), c: fx(bars[i].c) }], at('15:00', d))]), F.calendar('2027-07-05', 'open', { known: 0, confirmed: false })];
    const fri = mkr('stock'), c1 = show(fri, at('16:00', '2027-07-02'), { fixedA: 40 }), c2 = show(fri, at('16:00', '2027-07-01'), { fixedA: 40 });
    ok('V2-6', '7/2 收盤後的日線門檻用 7/5 的規則；7/1 收盤後用 7/2 的舊規則，方向相同', c1.good.ruleDay === '2027-07-05' && c1.good.price % 5 !== 0 && c2.good.ruleDay === '2027-07-02' && c2.good.price % 5 === 0 && c1.raw.d.sn.code === c2.raw.d.sn.code, `${c2.good.price} → ${c1.good.price}`);
    ok('V2-7', '新制施行後重看 7/1 的畫面：價位不變', EV.digest(c2) === EV.digest(show(fri.concat([F.session('2027-07-05'), F.bars('d1', '2027-07-05', [{ t: '2027-07-05', h: '2100', l: '2090', c: '2095' }], at('15:00', '2027-07-05'))]), at('16:00', '2027-07-01'), { fixedA: 40 })));
    const etf = show(mkr('etf'), at('16:00', '2027-07-02'), { fixedA: 40 }), idx = show(mkr('index'), at('16:00', '2027-07-02'), { fixedA: 40 });
    ok('V2-8', 'ETF 規則還沒核實：不出價位，方向照常；指數用自己的規則', etf.good.price === null && /還沒核實/.test(etf.good.text) && etf.raw.d.sn.code === 'est' && idx.good.price !== c1.good.price && idx.good.price != null, `${etf.good.text}；指數 ${idx.good.price}`);
    ok('V2-8', '沒有下一個交易日的日曆：不出價位', show(drop(fri, x => x.id === 'R-K-2027-07-05'), at('16:00', '2027-07-02'), { fixedA: 40 }).good.price === null);
  }
  {
    const r = make(D0.concat(mk([99], 0.5)), HL, null, { raw: true }), fl = F.calendar(Y, 'closed', { v: 'K2', supersedes: `K-${Y}`, known: at('11:10') }), x = r.concat(fl), a = show(x, at('11:05')), z = show(x, at('11:20'));
    ok('V2-9', '開市改休市、手上有行情與警戒：標矛盾、待核，警戒保留', C.isRisk(a.raw.d.sn) && a.raw.d.sn.code === 'lost' && z.raw.d.sn.pending === 'calclash' && C.isRisk(z.raw.d.sn) && EV.digest(a) === EV.digest(show(r, at('11:05'))), `${a.raw.d.sn.code} → ${z.raw.d.sn.pending}`);
    const back = show(x.concat(F.calendar(Y, 'open', { v: 'K3', supersedes: 'K2', known: at('11:30') })), at('11:31')); ok('V2-9', '再改回開市：恢復，警戒仍在', back.raw.d.sn.code === 'lost' && C.isRisk(back.raw.d.sn));
    ok('V2-9', '沒有行情的那天改休市：正常跳過', (q => q.raw.d.sn.code !== 'pending')(show(drop(r, v => v.type === 'bars' && v.day === Y).concat(fl), at('11:20'))));
  }
  const us = at('10:00') * 1000; ok('V2-10', '單位要由契約寫明，換算後日期不符就不收', Q.time(us, 'us', T).ms === at('10:00') && Q.time(us, 'ms', T).why === 'time' && Q.time(us, undefined, T).why === 'unit' && Q.time(at('10:00') - 86400000, 'ms', T).why === 'day' && Q.time('2026-12-24T10:00:00', 'iso', T).why === 'time');
  { const r = base(), b1 = hbar(r, T, 1), z = show(r.map(v => (v === b1 ? { ...v, unit: 'ms', rows: [{ ...v.rows[0], t: H(T, 1).start * 1000 }] } : v)), at('11:10')); ok('V2-10', '整批時間錯：不採用', z.raw.h.last.end === at('10:00') && z.raw.h.sn.code === 'pending', st(z)); }
  ok('V2-11', '成交少的股票最後成交落後 20 分鐘：不判成時鐘錯誤', Q.clock(at('10:40'), at('11:00'), 'trade').why === 'uncheckable');
  ok('V2-12', 'lastUpdated 不能當伺服器時間；真的伺服器時間差 6 秒才算偏差', Q.clock(at('11:00'), at('11:00'), 'lastUpdated').why === 'uncheckable' && Q.clock(at('11:00'), at('11:00') + 6000, 'server').why === 'skew' && Q.clock(at('11:00'), at('11:00') + 5000, 'server').ok);
  ok('V2-12', '數字格式：字串、千分位、空白、零、科學記號、全形', Q.price('90.90').v === '90.9' && Q.price('1,234.5').n === 1234.5 && ['', '--', null, '除權'].every(v => Q.price(v).none) && ['0', '1e3', '９0', '12,34', '-5', '1.23456', NaN, true, ' 90', '0x5A', '00.5'].every(v => Q.price(v).bad));
}

// ── V3 缺法、對帳、衝突 ──
{
  const rule = { empty: { status: 404, code: 'NO_DATA' } };
  ok('V3-1', '查無資料 404 是空；路徑錯誤 404、服務故障是錯誤', R.response({ status: 404, code: 'NO_DATA' }, rule) === 'empty' && R.response({ status: 404 }, rule) === 'error' && R.response({ status: 404, code: 'NO_DATA' }, null) === 'error' && R.response({ status: 503 }, rule) === 'error' && R.response({ failed: true }, rule) === 'error' && R.response({ status: 200, rows: [] }) === 'empty');
  const s = { ...H(T, 1), tail: false };
  ok('V3-2', '量剛好相等，沒有完整性證明：不能說無成交', !R.noTrade(s, null, { minute: 100, day: 100 }, 'stock').ok && R.noTrade(s, { src: s.end, level: '乙', terms: F.CONTRACT }, { minute: 100, day: 100 }, 'stock').ok && !R.noTrade(s, { src: s.end, level: '乙', terms: F.CONTRACT }, { minute: 99, day: 100 }, 'stock').ok);
  { const r = base(), b1 = hbar(r, T, 1), nt = o => drop(r, v => v === b1).concat({ type: 'noTrade', id: 'NT', symbol: F.SYM, tf: 'h1', day: T, start: s.start, known: at('11:01'), dataset: 'fake-min', endpoint: 'candles', ...o }); ok('V3-2', '無成交紀錄沒有證明：核心仍當成缺；有證明才跳過', show(nt({}), at('11:10')).raw.h.sn.pending === 'gap' && show(nt({ proof: F.proof('h1', T, at('11:01')) }), at('11:10')).raw.h.sn.code !== 'pending'); }
  const days = ['2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'], END = at('19:00', days[5]), tr = (d, o) => ({ kind: 'empty', healthy: true, from: s.start, to: s.end, at: at('18:00', d), ...o }), three = days.slice(1, 4);
  ok('V3-3', '三次請求都沒蓋到那根：不算次數', R.lostReady(s, three.map(d => tr(d, { to: s.end - 1 })), days, END).n === 0);
  ok('V3-4', '來源當時異常：不算；同一天抓三次只算一次；第 6 個交易日不算', !R.lostReady(s, three.map(d => tr(d, { healthy: false })), days, END).ok && R.lostReady(s, [1, 2, 3].map(() => tr(three[0])), days, END).n === 1 && R.lostReady(s, [days[1], days[2], days[6]].map(d => tr(d)), days, END).n === 2 && R.lostReady(s, three.map(d => tr(d)), days, END).ok && !R.lostReady(s, three.map(d => tr(d)), days, at('19:00', days[4])).ok);
  ok('V3-4', '達到次數也只能提請：不是 Manson 確認就不成立', !R.lost(s, { ok: true }, 'Claude', at('19:00', days[3])).ok && R.lost(s, { ok: true }, 'Manson', at('19:00', days[3])).ok);
  {
    // 日線缺 10/26，跌破在它之前；五日內三次重抓都空，由 Manson 確認
    const many = D0.concat(mk([99, 98, 98, 98, 98, 98], 0.5), mk(new Array(22).fill(98), 0.5)), r = make(many, HL, null, { raw: true }), ds = [...new Set(r.filter(v => v.tf === 'd1' && v.type === 'bars').map(v => v.day))], miss = ds[D0.length + 2], i = ds.indexOf(miss), sl = slots(miss, 'd1')[0];
    const got = [1, 2, 3].map(j => F.receipt('d1', miss, sl.start, sl.end, at('18:00', ds[i + j]))), tries = got.map(x => x.id), lostRec = { type: 'lost', id: 'LOST', symbol: F.SYM, tf: 'd1', day: miss, start: sl.start, known: at('19:00', ds[i + 5]), by: 'Manson', tries }, orig = r.find(v => v.tf === 'd1' && v.day === miss), g = ix(drop(r, v => v === orig).concat(got, lostRec));
    const c = show(g, at('11:05')); ok('V3-6', '缺口後另起參考，原警戒與待核都在', c.raw.d.sn.code === 'pending' && C.isRisk(c.raw.d.sn) && c.raw.d.ref && c.raw.d.ref.seq.length === ds.length - 1 - i, st(c));
    const cut = k => show(g, at('16:00', ds[i + k])).raw.d.ref; ok('V3-6', '第 20 根還不判斷，第 21 根才判斷', cut(20).seq.length === 20 && cut(20).sn.pending === 'warmup' && cut(21).seq.length === 21 && cut(21).sn.pending !== 'warmup');
    ok('V3-6', '少一次重抓、或不是 Manson 確認：不另起參考', [{ tries: tries.slice(1) }, { by: 'Claude' }].every(z => !show(g.map(v => (v.id === 'LOST' ? { ...v, ...z } : v)), at('11:05')).raw.d.ref));
    const back = g.concat({ ...orig, id: 'LATE', known: at('11:10'), proof: F.proof('d1', miss, at('11:10')) }), z = show(back, at('11:12'));
    ok('V3-5', '永久缺確認後又收到：列為補件待核對，舊警戒保留，舊紀錄還在', z.raw.d.sn.pending === 'backfill' && C.isRisk(z.raw.d.sn) && back.some(v => v.id === 'LOST') && EV.digest(show(back, at('11:05'))) === EV.digest(c), st(z));
  }
  const day = (o, f) => { const h = [100, 102, 101, 103, 104].map((v, i) => ({ slot: H(T, i), h: v + 1, l: v - 1, c: v, snapshot: 'a' + i })), m = slots(T, 'm15').map(q => { const i = h.findIndex(b => q.start >= b.slot.start && q.end <= b.slot.end); return { slot: q, h: h[i].h, l: h[i].l, c: h[i].c, snapshot: 'm' }; }), v = { official: 'ok', d: { h: 105, l: 99, c: 104 }, h, m, scope: 'same', ...o }; if (f) f(v); return R.day(v); };
  let q = day(); ok('V3-7', '對照：全部相符', q.status === 'match' && q.h1 == null && q.m15 == null && q.indep);
  q = day({ d: { h: 106, l: 99, c: 104 } }, v => { v.h[0].indep = true; }); ok('V3-7', '官方日高較大、找不到是哪根：從最早沒有獨立證明的棒起全部停，日線可用', q.h1 === H(T, 1).start && q.m15 === slots(T, 'm15')[0].start && q.daily === true);
  ok('V3-7', '每一根都說有獨立證明卻對不起來：從第一根停', day({ d: { h: 106, l: 99, c: 104 } }, v => v.h.forEach(b => { b.indep = true; })).h1 === H(T, 0).start);
  q = day({}, v => { v.m[4].h = 110; }); ok('V3-8', '60 和 15 分不同、原因不明：兩邊受影響的都停', q.h1 === H(T, 1).start && q.m15 != null && q.m15 <= H(T, 1).start && q.daily === true);
  q = day({}, v => { v.m[4].h = 110; v.h[1].indep = true; }); ok('V3-8', '獨立證明 60 分正確：只停 15 分', q.h1 == null && q.m15 != null);
  q = day({}, v => { v.h.concat(v.m).forEach(b => { b.snapshot = 'same'; }); }); ok('V3-9', '同一份快照合成而相等：不算獨立證明', q.indep === false);
  ok('V3-9', '官方自己矛盾：日線、分鐘都待核；口徑不明：不能說相符；還沒發布：待對帳', day({ official: 'conflict' }).daily === false && day({ official: 'conflict' }).h1 === H(T, 0).start && day({ scope: '?' }).status === 'scope' && day({ scope: '?' }).h1 != null && day({ official: 'none' }).status === 'await');
  const r = base(), b1 = hbar(r, T, 1), v2 = { ...b1, id: 'V2', known: at('11:04'), rows: [{ ...b1.rows[0], c: 102.8 }], proof: F.proof('h1', T, at('11:04')) }, plain = r.map(v => (v.id === 'fake-contract' ? { ...v, numbered: false } : v));
  ok('V3-10', '較晚一版、還自編序號、跟別家相同：仍是衝突，待核', show(plain.concat({ ...v2, rev: 1, sameAs: 'other-source' }), at('11:06')).raw.h.sn.pending === 'conflict');
  const z = show(r.concat({ ...v2, rev: 1 }), at('11:06')); ok('V3-11', '供應商正式修訂：採正式版，舊版保留', z.raw.h.sn.code !== 'pending' && z.raw.h.last.c === 102.8 && r.includes(b1), st(z));
  ok('V3-11', '正式修訂兩版同號、內容不同：待核', show(r.concat([{ ...v2, rev: 1 }, { ...v2, id: 'V3', rev: 1, rows: [{ ...b1.rows[0], c: 102.6 }] }]), at('11:06')).raw.h.sn.pending === 'conflict');
  {
    // 端到端：官方日高跟分鐘合成不同 → 產生對帳紀錄 → 60 分從今天第一根停，警戒保留
    const lose = D0.concat(mk([99, 98, 98.5, 98, 98.5], 0.5)), dz = D0.concat(mk([98.5], 0.5)), w = make(dz.map((v, i) => (i === dz.length - 1 ? { c: 98.5, h: 120, l: 97.5 } : v)), lose, at('13:30'), { dd: T }), rc = A.reconcile(w, sel, T, at('15:10')), a = show(w, at('15:10')), c = show(w.concat(rc), at('15:11')), z = show(w, at('13:29'));
    ok('V3-7', '端到端：對帳不符，不等對帳紀錄 60 分就待核；警戒保留、日線照常', rc.status === 'mismatch' && z.raw.h.sn.code !== 'pending' && a.raw.h.sn.pending === 'recon' && C.isRisk(a.raw.h.sn) && c.raw.h.sn.pending === 'recon' && C.isRisk(c.raw.h.sn) && c.raw.d.sn.code !== 'pending', `${rc.notes} ${st(c)}`);
  }
}

// ── V4 事件、證據、快照、身分 ──
{
  const evs = (l, o) => make(D0, D0.concat(mk([91, 93], 0.5)), null, o).concat(l), one = (prev, ref, k, o) => F.event('A', 'v1', T, prev, ref, k, o), fix = (prev, ref, k, o) => F.event('A', 'v2', T, prev, ref, k, { status: 'fix', supersedes: 'v1', ...o });
  const kEv = (r, t) => V.events(r, F.SYM)(t)[T], v1 = one(101, 90.9, at('08:00')), v2 = fix(101, 95.95, at('11:20'));
  let r = ix(evs([v1, v2])), a = show(r, at('11:16')), solo = show(ix(evs([v1])), at('11:16'));
  ok('V4-1', '11:20 才更正：11:16 仍用原版，更正到達後重查 11:16 相同', EV.digest(a) === EV.digest(solo) && kEv(r, at('11:16')).ref === '90.9' && kEv(r, at('11:21')).ref === '95.95');
  const early = V.events([fix(101, 95.95, at('08:00')), one(101, 90.9, at('09:00'))], F.SYM); ok('V4-2', '更正先到、舊正式版後到：到齊以前待核，之後用更正版', early(at('08:30'))[T].unknown && early(at('09:30'))[T].ref === '95.95');
  ok('V4-3', '正式版後又收到預告：正式版有效；只有預告不能換算', kEv([v1, F.event('A', 'n', T, 1, 1, at('09:00'), { status: 'notice' })], at('10:00')).ref === '90.9' && !kEv([F.event('A', 'n', T, 1, 1, at('09:00'), { status: 'notice' })], at('10:00')));
  const wd = o => F.event('A', 'v2', T, '', '', at('11:20'), { status: 'withdraw', supersedes: 'v1', ...o }); ok('V4-4', '撤回是墓碑：不退回上一版；原因不明待核，官方明說取消才當沒有', kEv([v1, wd()], at('11:21')).unknown && !kEv([v1, wd({ cancelled: true })], at('11:21')) && kEv([v1, wd()], at('11:19')).ref === '90.9');
  const B = F.event('B', 'v1', T, 101, 96, at('08:00'), { what: 'right' }); ok('V4-5', '同日兩件、只有分開的數字：不連乘，待核；官方合成才採用', kEv([v1, B], at('10:00')).unknown && kEv([v1, B, F.event('Z', 'v1', T, 101, 86.4, at('08:00'), { what: 'both', composite: ['A', 'B'] })], at('10:00')).ref === '86.4');
  ok('V4-5', '現金增資、非原始價、非法數字：待核', [{ what: 'cash-issue' }, { raw: false }, { prev: '0' }, { prev: '一百' }, { published: at('08:01') }].every(o => kEv([one(101, 90.9, at('08:00'), o)], at('10:00')).unknown));
  const facto = (p, ref) => show(ix(evs([one(p, ref, at('08:00'))])), at('11:06')).raw.h.sn; ok('V4-6', '官方前收差 0.005：不通過', facto(101.005, 90.9).pending === 'factor' && facto(101, 90.9).code !== 'pending');
  ok('V4-7', '手上前收等於參考價：不當成已調整而放行', facto(112, 101).pending === 'factor');
  const less = o => show(evs([], {}).map(v => (v.type === 'check' && v.what === 'events' && v.kind === 'reduction' ? { ...v, ...o } : v)), at('11:06')).raw.d.sn.pending; ok('V4-8', '少一頁、查詢失敗、少一種表、少一天：不能說沒有事件', less({ pages: 2 }) === 'events' && less({ ok: false }) === 'events' && less({ kind: 'other' }) === 'events' && less({ to: Y }) === 'events' && show(evs([]).map(v => (v.type === 'check' && v.kind === 'split' ? { ...v, to: '2026-12-22' } : v)), at('11:06')).raw.d.sn.pending === 'events');
  {
    // 原版比例算起來失守，更正後不失守：警戒保留；同時又有補件
    const w1 = one(101, 101, at('08:00')), w2 = fix(101, 90.9, at('11:20')), w = ix(evs([w1, w2])), p = show(w, at('11:16')), z = show(w, at('11:21'));
    ok('V4-9', '公告更正不能結束警戒：照亮，並說明原因', p.raw.h.sn.code !== 'pending' && C.isRisk(p.raw.h.sn) && C.isRisk(z.raw.h.sn) && z.raw.h.held[0].kind === 'fix' && !z.raw.h.done.length && z.more.basis.h1.some(t => /公告更正不能自動解除舊警戒/.test(t)), st(z));
    const b0 = hbar(w, T, 0), late = ix(drop(w, v => v === b0).concat([{ ...b0, rows: [{ ...b0.rows[0], c: '9999' }] }, { ...b0, id: 'FILL', rev: 1, known: at('11:20'), proof: F.proof('h1', T, at('11:20')) }])), y = show(late, at('11:21'));
    ok('V4-9', '更正和補件同時到：不自動結案', !y.raw.h.done.length && C.isRisk(show(late, at('11:21')).raw.h.sn) === C.isRisk(show(late, at('11:19')).raw.h.sn), st(y));
    // 更正之後照原版比例看也修復了：依既有規則自然結案
    const up = make(D0, D0.concat(mk([91, 93, 112], 0.5)), at('12:00')).concat([w1, w2]), zz = show(ix(up), at('12:01')); ok('V4-9', '更正後另有準時收盤達到修復：可以自然結案', !C.isRisk(zz.raw.h.sn), st(zz));
  }
  {
    const reg = (r, ts) => ts.reduce((s, t) => { const as = A.assemble(r, sel, OPT), u = N.update(s.reg, show(r, t), as.inp, t); return { reg: u.reg, bad: s.bad.concat(u.vanished) }; }, { reg: null, bad: [] });
    // 日線：收 101、99（失守）。12/23 那根先收到，12/22 那根後來正式更正成也失守 → 首次失守提早一根
    const r0 = make(D0.concat(mk([101.5, 99], 0.5)), HL, null, { raw: true }), d22 = r0.find(v => v.tf === 'd1' && v.day === '2026-12-22'), rr = r0.concat({ ...d22, id: 'D22b', rev: 1, known: at('10:30'), rows: [{ ...d22.rows[0], h: '102', l: '98', c: '99' }], proof: F.proof('d1', '2026-12-22', at('10:30')) }), g = reg(rr, [at('10:06'), at('10:31')]), ds = Object.values(g.reg.rounds).filter(v => v.tf === 'd1');
    ok('V4-10', '首次失守提早一根：舊輪保留、新輪另立並註明來源，身分不變', ds.length === 2 && ds.every(v => v.state !== '結束') && ds.some(v => v.heir) && ds.some(v => v.from && v.from.length === 1) && !g.bad.length, ds.map(v => v.state).join('、'));
    // R1：公告到齊而結案，之後更正又成立 → 重新亮起、第 2 代
    const w = ix(evs([one(101, 90.9, at('11:10')), fix(101, 101, at('11:20'))])), g2 = reg(w, [at('11:08'), at('11:12'), at('11:21')]), q = Object.values(g2.reg.rounds).find(v => v.tf === 'h1');
    ok('V4-11', '已結案後依更正又成立：重新亮起，第 2 代，保留結案紀錄', q.gen === 2 && q.state !== '結束' && q.log.map(v => v.state).join('、').includes('結束') && !g2.bad.length, q.log.map(v => v.state + v.gen).join('、'));
    ok('V4-11', '警戒無故消失會被抓到', (s => { const as = A.assemble(rr, sel, OPT), c = show(make(D0, HL, null, { raw: true }), at('10:31')); return N.update(s.reg, c, as.inp, at('10:31')).vanished.length === 1; })(reg(rr, [at('10:06')])));
  }
  {
    // 停牌減資：12/21、22 停牌（官方無成交），12/23 恢復買賣，前收 101 → 參考價 202
    const hv = v => ({ h: v.h, l: v.l, c: v.c }), r0 = make(D0.concat(mk([101, 101, 204], 1)), LEAD_L2, null, { raw: true }), dn = ['2026-12-21', '2026-12-22'], cut = drop(r0, v => v.type === 'bars' && v.tf === 'd1' && dn.includes(v.day)).concat(dn.map(d => ({ type: 'noTrade', id: 'NT' + d, symbol: F.SYM, tf: 'd1', day: d, start: slots(d, 'd1')[0].start, known: at('15:00', d), dataset: 'fake-day', endpoint: 'close', proof: F.proof('d1', d, at('15:00', d)) })), F.event('CR', 'v1', Y, 101, 202, at('08:00', Y), { what: 'reduction' })), c = show(ix(cut), at('08:30'));
    ok('V4-12', '停牌減資只在恢復買賣日換算一次', c.raw.d.sn.code !== 'pending' && c.raw.d.sn.PL === E.toU(200) && c.raw.d.last.c === 204 && hv(c.raw.d.last).c === 204, st(c));
    const st0 = EV.store(sha, A); ix(cut).filter(v => v.known <= at('08:30')).forEach(v => st0.append(v)); const s = st0.snapshot(sel, at('08:30'), 's1', OPT).s;
    ok('V4-12', '重新載入重算相同', st0.replay(s, 's1').ok && st0.verify() && EV.digest(show(clone(st0.recs), at('08:30'))) === s.out);
    ok('V4-12', '程式版本不同：不比對，直接停', st0.replay(s, 's2').why === 'version');
  }
  {
    const all = make(D0, HL, null, { raw: true }), K0 = at('10:00'), hist = ix(all.map(v => (v.type === 'bars' && v.known < K0 ? { ...v, known: K0, proof: { ...v.proof, to: K0 } } : v))), c = show(hist, at('10:30'));
    ok('V4-13', '今天才取得的歷史：寫明過去警戒無法重建；整批同時到不算補件', c.notes.some(t => /過去的警戒無法重建/.test(t)) && c.raw.d.sn.code === 'est' && show(hist, at('09:59')).raw.d.sn.code === 'pending', c.notes.join());
  }
  {
    const st0 = EV.store(sha, A), r1 = ix(base()).filter(v => v.known <= at('11:10')); r1.forEach(v => st0.append(v)); const s = st0.snapshot(sel, at('11:10'), 'x', OPT).s, thr = f => { try { f(); return false; } catch (e) { return true; } };
    st0.append({ ...hbar(r1, T, 0), id: 'later', rev: 1, known: at('11:20'), rows: [{ ...hbar(r1, T, 0).rows[0], c: 101.9 }], proof: F.proof('h1', T, at('11:20')) });
    ok('V4-1', '之後又收到修訂：舊快照重算仍相同', st0.replay(s, 'x').ok);
    ok('V4-12', '倒填得知時間、重複編號、改寫舊紀錄、帶金鑰：都拒絕', thr(() => st0.append({ id: 'q1', type: 'x', known: at('11:00') })) && thr(() => st0.append({ id: 'later', type: 'x', known: at('11:30') })) && thr(() => { st0.recs[0].known = 1; }) && thr(() => st0.append({ id: 'q2', type: 'x', known: at('11:30'), req: { headers: { a: 1 } } })) && thr(() => st0.append({ id: 'q3', type: 'x', known: at('11:30'), url: 'https://a.b/c?apikey=zz' })));
  }
  // V4-14：R1 原案例走完整轉接層，和凍結版核心同樣結論
  for (const [w, kd] of [['公告準時', '08:00'], ['公告晚到', '11:10']]) {
    const d = feed('d1', D0, at('13:30', Y)), h = feed('h1', D0.concat(mk([91, 93], 0.5)), at('11:00')); d.events = h.events = { [T]: { prev: 101, ref: 90.9, known: at(kd) } };
    const old = require(path.join(__dirname, '../../trend/card.js')).build({ kind: 'stock', ...SQ({ d1: d, h1: h }) }, at('11:16')), sq = SQ({ d1: d, h1: h }), c = show(F.fromInput(sq), at('11:16'), { lag: { d1: 2, h1: 2 } });
    ok('V4-14', `R1（${w}）：狀態、警戒、結案筆數與凍結版相同`, old.raw.h.sn.code === c.raw.h.sn.code && C.isRisk(old.raw.h.sn) === C.isRisk(c.raw.h.sn) && old.raw.h.done.length === c.raw.h.done.length && old.headline === c.headline, `${c.raw.h.sn.code}，結案 ${c.raw.h.done.length}`);
  }
}

// ── V6 註記與階段 ──
{
  const r = make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5], 0.5))), as = A.assemble(r, sel, OPT), t = at('11:06'), c = show(r, t), u = N.update(null, c, as.inp, t).reg, keys = Object.keys(u.rounds), P = ['notes:write'];
  let g = u; keys.forEach(k => { g = N.note(g, k, 'Manson', P, t).reg; }); const v = N.view(g);
  ok('V6-1', '全部看過並收合：仍寫出警戒、幾輪、最早時間、沒有解除', keys.length === 2 && v.rows.length === 2 && v.rows.every(x => x.read) && /警戒 2 輪仍在（日線 1、60 分鐘 1），最早 12\/18 13:30/.test(v.line) && /沒有解除/.test(v.line), v.line);
  const h0 = hbar(r, T, 0), r2 = r.concat({ ...h0, id: 'h0b', rev: 1, known: at('11:10'), rows: [{ ...h0.rows[0], c: 98.9 }], proof: F.proof('h1', T, at('11:10')) }), g2 = N.update(g, show(r2, at('11:11')), A.assemble(r2, sel, OPT).inp, at('11:11')).reg;
  ok('V6-2', '證據改變：該輪恢復未看過，另一輪不受影響', N.view(g2).rows.filter(x => !x.read).length === 1 && N.view(g2).rows.find(x => !x.read).tf === 'h1', N.view(g2).line);
  {
    // 只有日線更正（比 60 分起算日更早的一天，不牽動 60 分）：日線那輪恢復未看過，60 分那輪不受影響
    const od = r.filter(x => x.type === 'bars' && x.tf === 'd1').map(x => x.day).sort()[3], o0 = r.find(x => x.type === 'bars' && x.tf === 'd1' && x.day === od), r4 = r.concat({ ...o0, id: 'o0b', rev: 1, known: at('11:10'), rows: [{ ...o0.rows[0], h: Number(o0.rows[0].h) + 0.1 }], proof: F.proof('d1', od, at('11:10')) }), g4 = N.update(g, show(r4, at('11:11')), A.assemble(r4, sel, { ...OPT, now: at('11:11') }).inp, at('11:11')).reg, w = N.view(g4).rows;
    ok('V6-2', '只有日線更正：日線那輪恢復未看過，60 分那輪不受影響', w.length === 2 && w.find(x => x.tf === 'd1').read === false && w.find(x => x.tf === 'h1').read === true && w.every(x => x.state !== '結束'), N.view(g4).line);
  }
  const r3 = make(D0.concat(mk([99], 0.5)), D0.concat(mk([99, 98.5, 98.6], 0.5)), at('12:00')); ok('V6-2', '只有無關的新棒：維持已看過', N.view(N.update(g, show(r3, at('12:01')), A.assemble(r3, sel, OPT).inp, at('12:01')).reg).rows.every(x => x.read));
  ok('V6-3', '看過前後：方向、風險、卡片都相同', EV.digest(show(r, t)) === EV.digest(c) && C.isRisk(c.raw.d.sn) && Object.values(g.rounds).every((x, i) => x.state === Object.values(u.rounds)[i].state));
  ok('V6-4', '沒有寫入權限：拒絕；重複按只算一次', !N.note(u, keys[0], 'Manson', ['read'], t).ok && !N.note(u, keys[0], '', P, t).ok && N.note(g, keys[0], 'Manson', P, t).reg.notes.length === g.notes.length);
  ok('V6-5', '沒有「解除」功能', !Object.keys(N).some(k => /clear|dismiss|release|解除/i.test(k)));
  const b = hbar(r, T, 0), same = drop(r, x => x.type === 'contract').concat({ ...b, id: 'next', known: at('09:00', '2026-12-25') }); ok('V6-6', '隔日都沒變、但沒有承諾：分鐘終值仍是 0', show(same, at('09:01', '2026-12-25')).raw.h.seq.length === 0);
  const ce = r.map(x => (x.id === 'fake-contract' ? { ...x, counterexample: false, disabled: at('11:30') } : x)); ok('V6-7', '出現反例而停用：60 分停用，日線可用，警戒保留', (z => z.raw.h.sn.pending === 'contract' && dsig(z) === dsig(show(r, at('11:31'))) && C.isRisk(z.raw.d.sn) && C.isRisk(z.raw.h.sn))(show(ce, at('11:31'))));
  const src = fs.readdirSync(dir).filter(f => f.endsWith('.js') && !/^(test|review)/.test(f)).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
  ok('V6-8', '沒有排程、通知、寫檔、連線的程式碼', src.every(([, s]) => !/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|require\(['"](?:node:)?(?:https?|net|tls|dgram|dns|fs|child_process|http2)['"]\)|setInterval|localStorage|indexedDB|telegram\.org|api\.fugle|query1\.finance/i.test(s)), src.length + ' 個檔');
}

// ── 等價：每個假行情場景，走轉接層和直接進核心，整張卡相同 ──
for (const sc of X.SCENES) {
  if (sc.late || sc.dup || sc.lost || sc.part || sc.noEv || sc.evAt || sc.evOk || sc.evPrev || sc.short || sc.empty || (sc.ex && sc.ex.unknown)) continue;
  const m = X.build(sc), a = C.build(m.inp, m.now), b = A.diagnose(F.fromInput(m.inp), sel, m.now, { lag: { d1: 30, h1: 2, m15: 2 } }), p = c => JSON.stringify([c.chips, c.headline, c.good && c.good.text, c.bad && c.bad.text, c.facts, c.time, c.price, c.risk, c.more.basis, c.more.story, c.more.m15 && c.more.m15.text]);
  ok('EQ', `${sc.name}：走轉接層的卡片相同`, p(a) === p(b));
}
for (const sc of X.SCENES.slice(0, 12)) { const m = X.build(sc), c = A.diagnose(F.fromInput(m.inp), sel, m.now), act = N.active(c); ok('EQ', `${sc.name}：警戒清單和畫面上的風險一致`, [['d1', c.raw.d], ['h1', c.raw.h]].every(([tf, x]) => (act.some(a => a.tf === tf && a.part === 'main')) === C.isRisk(x.sn)), [C.isRisk(c.raw.d.sn), C.isRisk(c.raw.h.sn), act.length].join()); }
// ── 距離口徑 ──
for (const sc of X.SCENES.slice(0, 6)) { const m = X.build(sc), c = A.diagnose(F.fromInput(m.inp), sel, m.now), l = [c.good, c.bad].filter(x => x && !x.miss && x.price != null); ok('DIST', `${sc.name}：距離＝顯示價位減顯示收盤`, l.every(x => Math.abs(x.dist - Math.abs(x.price - Number(c.price.text))) < 1e-6), l.map(x => `${x.price}−${c.price.text}=${x.dist}`).join('；')); }

// ── 亂序、不偷看未來、警戒不無故消失 ──
{
  const rnd = X.build && (s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; })(20261225), pick = a => a[Math.floor(rnd() * a.length)], rounds = process.argv.includes('--quick') ? 25 : 200; let order = 0, future = 0, gone = 0, litN = 0, checks = 0, diff = 0, loose = 0;
  for (let i = 0; i < rounds; i++) {
    const path1 = [pick([99, 98, 101]), pick([99, 97.5, 103]), pick([98, 101, 111])], r = make(D0.concat(mk([pick([99, 101])], 0.5)), D0.concat(mk(path1, 0.5)), at('12:00')), hb = [0, 1, 2].map(k => hbar(r, T, k)), extra = [];
    if (rnd() < 0.6) { const b = pick(hb), k = pick(['12:02', '12:05', '12:08']), c = pick([97.5, 101.5, 112]); extra.push({ ...b, id: 'm1', known: at(k), ...(rnd() < 0.7 ? { rev: 1 } : {}), rows: [{ ...b.rows[0], h: c + 0.5, l: c - 0.5, c }], proof: rnd() < 0.8 ? F.proof('h1', T, at(k)) : undefined }); }
    if (rnd() < 0.5) extra.push(F.event('A', 'v1', T, 101, pick([90.9, 101, 95.95]), at(pick(['08:00', '10:30', '12:03']))));
    if (extra.some(e => e.event) && rnd() < 0.6) extra.push(F.event('A', 'v2', T, 101, pick([90.9, 101]), at(pick(['12:04', '12:06'])), { status: pick(['fix', 'withdraw']), supersedes: 'v1' }));
    if (rnd() < 0.2) extra.push(F.calendar(Y, 'closed', { v: 'K2', supersedes: `K-${Y}`, known: at('12:07') }));
    if (rnd() < 0.2) r.forEach((x, j) => { if (x.type === 'contract') r[j] = { ...x, disabled: at('12:08') }; });
    const full = r.concat(extra), mix = full.slice(); for (let j = mix.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [mix[j], mix[k]] = [mix[k], mix[j]]; }
    let reg = null, reg2 = null;
    ['10:01', '11:01', '12:01', '12:03', '12:06', '12:09'].forEach(h => {
      const t = at(h), a = show(full, t); checks++;
      if (EV.digest(a) !== EV.digest(show(mix, t))) order++;
      if (EV.digest(a) !== EV.digest(show(full.filter(x => x.known <= t || (x.type === 'contract')).map(x => (x.type === 'contract' && x.disabled > t ? { ...x, disabled: undefined } : x)), t))) { future++; }
      // 每一刻只用當時的紀錄組裝；換個到達順序再走一次，每一輪的身分、世代、狀態、理由都要相同。結案一定要說得出依據
      const o = { ...OPT, now: t }, u = N.update(reg, a, A.assemble(full, sel, o).inp, t), u2 = N.update(reg2, show(mix, t), A.assemble(mix, sel, o).inp, t); reg = u.reg; reg2 = u2.reg; gone += u.vanished.length; litN += lit(a);
      if (EV.stable(u.reg) !== EV.stable(u2.reg)) diff++; Object.values(u.reg.rounds).forEach(v => { const e = v.log[v.log.length - 1]; if (v.state === '結束' && !(e.by && (e.by.bar || (e.by.event && e.by.event.length)))) loose++; });
    });
  }
  ok('RND', '亂序：與到達排列無關', order === 0, `${checks} 次，不同 ${order}`); ok('RND', '拿掉未來紀錄：整張卡相同', future === 0, `${checks} 次，不同 ${future}`); ok('RND', '警戒亮著：沒有無故消失；逐輪對照身分、世代、狀態、理由都相同；結案都寫得出依據', gone === 0 && diff === 0 && loose === 0 && litN > checks / 4, `亮著 ${litN} 次，${[gone, diff, loose].join()}`);
}

// ── 暖機：三個起算日，目前狀態相同 ──
{ const m = X.build({ ...X.SCENES[0] }), r = F.fromInput(m.inp), ds = m.inp.d1.days, sig = i => { const c = A.diagnose(r, sel, m.now, { start: { d1: ds[i], h1: m.inp.h1.days[0], m15: m.inp.m15.days[0] } }); return JSON.stringify([c.headline, c.good && c.good.text, c.bad && c.bad.text, c.risk]); }, s = [0, 40, 80].map(sig); ok('WARM', '起算日往後移 40、80 天：分類、關卡、警戒相同', s[0] === s[1] && s[1] === s[2]); }

// ── V5 隔離、上限、逾時（要等計時器）──
(async () => {
  let blocked = false; try { await fetch('https://example.com', { signal: AbortSignal.timeout(4000) }); } catch (e) { blocked = true; }
  ok('V5-1', '故意對外連線：被環境擋下', blocked && (z => !!z.nets && !z.nets.length)(require('./net.js')()), blocked ? '' : '要用 unshare -rn 執行');
  const W = [{ host: 'ok.example', path: '/data/' }]; ok('V5-2', '跳轉、內網、正式 Worker、寫入方法、路徑變形：都拒絕；S1 名單是空的', G.allow(W, 'GET', 'https://ok.example/data/a') && !G.allow(W, 'GET', 'https://ok.example/data/a', true) && ['https://10.0.0.1/data/a', 'https://localhost/data/a', 'https://stock-proxy.example.workers.dev/data/a', 'http://ok.example/data/a', 'https://ok.example/data/%2e%2e/x', 'https://ok.example/data/../secret', 'https://ok.example:8443/data/a', 'https://u:p@ok.example/data/a'].every(u => !G.allow(W, 'GET', u)) && !G.allow(W, 'POST', 'https://ok.example/data/a') && !G.allow([], 'GET', 'https://ok.example/data/a'));
  ok('V5-3', '發現正式憑證：啟動前就看得出來，只報名稱', G.creds({ BOT_TOKEN: 'zz', MAKE_WEBHOOK_URL: 'a', PATH: '/bin' }).join() === 'BOT_TOKEN,MAKE_WEBHOOK_URL' && !G.creds({ PATH: '/bin' }).length);
  const key = 'FAKEKEY_abcdefghijklmnopqrstuvwxyz0123456789', msg = EV.scrub(`GET https://x.example/a?apikey=${key}&s=1 x-api-key: ${key} Authorization: Bearer ${key} body ${key}`); ok('V5-4', '錯誤訊息裡找不到假金鑰與參數', !msg.includes('FAKEKEY') && !/s=1/.test(msg), msg);
  { const g = G.revisions(); let hit = 0; for (let i = 1; i <= 101; i++) { const o = g.add('X', 'h1', i, at('10:00') + Math.floor(i / 21) * 3600000); if (o.stop && !hit) hit = i; g.add('X', 'h1', i, at('10:00') + Math.floor(i / 21) * 3600000); } ok('V5-5', '分 5 批共 101 根：第 101 根停；重複改同一根不多算；24 小時前的不算', hit === 101 && g.stopped('X', 'h1') && !g.stopped('X', 'd1') && (h => { for (let i = 0; i < 100; i++) h.add('X', 'h1', i, 0); return !h.add('X', 'h1', 999, 25 * 3600000).stop; })(G.revisions())); }
  const wait = (ms, v) => new Promise(r => setTimeout(() => r(v), ms)); let ver = 1; const late = await G.run(() => ({ done: wait(20, 'old').then(x => { ver = 2; return x; }), kill() {} }), () => ver, 500); ok('V5-6', '計算途中有新證據：舊結果丟棄', !late.ok && late.out === undefined);
  let killed = 0; const slow = await G.run(() => ({ done: wait(400, 'x'), kill() { killed++; } }), () => 1, 30); ok('V5-7', '逾時：中止，沒有半成品', !slow.ok && killed === 1 && slow.out === undefined && /待核/.test(slow.why));
  {
    const m = X.build(X.SCENES.find(s => s.id === 'lost')), r = F.fromInput(m.inp), hs = r.filter(x => x.type === 'bars' && x.tf === 'h1').slice(-260, -5), more = []; for (let i = 0; i < 200; i++) { const b = hs[i]; more.push({ ...b, id: 'rv' + i, rev: 1, known: at('11:00') + i * 100, rows: [{ ...b.rows[0], c: b.rows[0].l }], proof: F.proof('h1', b.day, at('11:00') + i * 100) }); }
    const job = lim => { const w = new Worker(path.join(__dirname, 'test-job.js'), { workerData: { fake: path.join(dir, 'fake.js'), recs: r.concat(more), sel, now: at('11:05') } }); return { done: new Promise((y, z) => { w.once('message', v => { w.terminate(); y(v); }); w.once('error', z); }), kill: () => w.terminate() }; }, t0 = Date.now(), a = await G.run(job, () => 1, 60000), ms = Date.now() - t0;
    ok('V5-7', '200 根交錯修訂：60 分停下查來源，日線照常', a.ok && a.out.raw.h.sn.pending === 'flood' && a.out.raw.d.sn.code !== 'pending', `${ms} 毫秒`);
    const b = await G.run(job, () => 1, 25); ok('V5-7', '背景計算真的可以中止', !b.ok);
  }
  { const b = G.budget(), a = []; for (let i = 0; i < 25; i++) a.push(b.take(1000 + i).ok); ok('V5-8', '兩個程序共用一個計數器：一分鐘最多 20 次，之後恢復；總數上限有效', a.filter(Boolean).length === 20 && b.take(1000 + 60001).ok && (q => q.take(0).ok && q.take(0).ok && q.take(999999).why === 'total')(G.budget(20, 2))); }
  ok('V5-9', '401、403、429、格式改變：停，不重試，恢復正常也不自動復活', [401, 403, 429].every(s => { const x = G.source(), o = x.on({ status: s }, 0); return o.state === 'stopped' && o.retry == null && x.on({ status: 200 }, 1).state === 'stopped'; }) && G.source().on({ status: 200, badFormat: true }, 0).state === 'stopped');
  { const x = G.source(), o = [0, 1, 2, 3, 4].map(() => x.on({ failed: true }, 0)); ok('V5-9', '暫時斷線：1、2、5、15 分鐘後各重試一次，之後不再重試；恢復後歸零', o.map(v => v.retry && v.retry / 60000).join() === '1,2,5,15,' && o[2].state === 'lost' && x.on({ status: 200 }, 9).state === 'ok' && x.on({ failed: true }, 0).retry === 60000, o.map(v => v.retry && v.retry / 60000).join()); }
  const f0 = { now: at('12:00'), tick: at('11:59'), source: 'ok', due: at('12:05'), got: true, proof: true }, fr = o => G.fresh({ ...f0, ...o }).state;
  ok('V5-10', '休眠 3 小時醒來先待檢查；五種狀態分得開；失聯不當現況', fr({ tick: at('09:00') }) === '待檢查' && fr({ tick: at('12:01') }) === '待檢查' && fr({}) === '正常' && fr({ source: 'lost' }) === '來源不健康' && fr({ delayed: true, got: false, due: at('11:00') }) === '場次延後' && fr({ got: false, due: at('11:58') }) === '更新落後' && fr({ got: false, due: at('11:54') }) === '已過期' && fr({ proof: false }) === '尚無終值證明' && !G.fresh({ ...f0, tick: at('09:00') }).live);
  if (!process.argv.includes('--quick')) {
    const m = X.build(X.SCENES[0]), r = F.fromInput(m.inp), ds = m.inp.d1.days, gapDays = new Set(ds.slice(-80, -20)), hole = drop(r, x => x.type === 'bars' && x.tf === 'd1' && gapDays.has(x.day)), ts = [], one = q => { const t = process.hrtime.bigint(); A.diagnose(q, sel, m.now); return Number(process.hrtime.bigint() - t) / 1e6; };
    for (let i = 0; i < 30; i++) ts.push(one(hole)); const p95 = ts.sort((a, b) => a - b)[28], c = A.diagnose(hole, sel, m.now), nm = []; for (let i = 0; i < 30; i++) nm.push(one(r)); const n95 = nm.sort((a, b) => a - b)[28];
    ok('V5-11', '連缺 60 個交易日：停在缺口、不跳過', c.raw.d.sn.pending === 'gap' && c.raw.d.pend.slot.day === ds[ds.length - 80], `30 次 P95 ${p95.toFixed(0)} 毫秒；平常 P95 ${n95.toFixed(0)} 毫秒（雲端環境，不是手機）`);
    global.gc && global.gc(); const mem = []; for (let i = 0; i < 480; i++) { A.diagnose(r, sel, m.now + i * 1000); if (i % 60 === 59) { global.gc && global.gc(); mem.push(process.memoryUsage().heapUsed / 1048576); } }
    ok('V5-11', '連續算 480 次（模擬時間每次加 1 秒，不是真的跑 8 小時）：記憶體沒有持續上升', mem[7] < mem[1] * 1.25 + 5, mem.map(v => v.toFixed(0)).join('、') + ' MB' + (global.gc ? '' : '（沒開 --expose-gc，只能當參考）'));
    console.log(`量測：平常 P95 ${n95.toFixed(0)} 毫秒，連缺 60 日 P95 ${p95.toFixed(0)} 毫秒，記憶體 ${mem.map(v => v.toFixed(0)).join('、')} MB`);
  }
  const want = [['V1', 9], ['V2', 12], ['V3', 11], ['V4', 14], ['V5', 11], ['V6', 8]].flatMap(([v, k]) => Array.from({ length: k }, (_, i) => `${v}-${i + 1}`)), skip = process.argv.includes('--quick') ? ['V5-11'] : [], miss = want.filter(x => !seen.has(x) && !skip.includes(x));
  ok('矩陣', `30w 第八節 ${want.length} 個編號，除了明列跳過的都有測到`, !miss.length && want.length === 65 && skip.every(x => !seen.has(x)), miss.join() || String(want.length - skip.length));
  console.log(skip.length ? `快速組：矩陣 ${want.length - skip.length - miss.length} 列有測，跳過 ${skip.length} 列（${skip.join('、')}，重負載的量測）。不能當成完整驗收` : `完整組：矩陣 ${want.length - miss.length} 列有測，沒有跳過`);
  console.log(`\nS1：${n} 項，錯誤 ${bad} 項`); process.exitCode = bad ? 1 : 0;
})();
