/*
 * 30h 審查問題的重現腳本：同一份假資料，可以分別餵給修正前、修正後的程式。
 * 用法：node trend/review-30h.js [另一個版本的 trend 資料夾]
 * 不連網、只有假 K 棒。輸入同時帶兩版的欄位，每版只讀自己認得的。
 */
'use strict';
const path = require('path');
const dir = path.resolve(process.argv[2] || __dirname), need = f => require(path.join(dir, f));
const E = need('engine.js'), K = need('bars.js'), C = need('card.js'), D = need('demo.js'), { mk } = need('cases.js');
const U = E.toU, T = (d, h) => Date.parse(`${d}T${h}:00+08:00`);
let bad = 0, n = 0;
const ok = (id, what, v, got) => { n++; if (!v) bad++; console.log(`${v ? '✓ 正確' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const safe = f => { try { return f(); } catch (e) { return { err: e.message }; } };

// 固定前置棒（跟 30h 第三節相同），不依賴各版 cases.js 的內容
const LEAD = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108, 109.5, 108.5, 107, 104, 101], 0.5), L2 = LEAD.slice(0, 11);
const flip = bars => bars.map(b => ({ c: 200 - b.c, h: 200 - b.l, l: 200 - b.h }));

// 把一串假棒放進最近的完成時槽
const allDays = D.days;
function feed(tf, bars, until, o = {}) {
  const slots = [];
  for (let i = allDays.length - 1; i >= 0 && slots.length < bars.length; i--) K.slotsOf(allDays[i], tf).slice().reverse().forEach(s => { if (s.end <= until && slots.length < bars.length) slots.unshift(s); });
  const map = new Map(); bars.forEach((b, i) => map.set(slots[i].start, { ...b, arr: slots[i].end, src: slots[i].end }));
  const days = allDays.filter(d => d >= slots[0].day), noTrade = {};
  K.slotsOf(slots[0].day, tf).forEach(s => { if (s.start < slots[0].start) noTrade[s.start] = s.end; });
  return { inp: { tf, days, closed: [], cover: allDays[allDays.length - 1], evCover: allDays[allDays.length - 1], bars: map, noTrade, lag: 2, opt: { fixedA: 2 }, events: {}, ...o }, slots };
}
const NOW = T('2026-12-24', '11:05'), prevClose = T('2026-12-23', '13:30');
const evt = (prev, ref, known) => ({ num: Math.round(ref * 1e4), den: Math.round(prev * 1e4), prev, ref, known });

console.log(`版本：${dir}\n`);
console.log('【1 多輪逾時】');
{
  const seq = [...Array(41).fill(99), 97, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 105, 99, ...Array(40).fill(99), 107, 110.2, 110.5];
  for (const [name, f, s] of [['向上', x => x, 1], ['鏡射', flip, -1]]) {
    const r = E.run(f(LEAD.concat(mk(seq, 0.5))), { fixedA: 2 }).slice(LEAD.length), L = i => r[i].risks.map(x => x.line / 1e8).join('、') || '無';
    const line = s > 0 ? 110.2 : 89.8;
    ok('1', `${name}：第 93 根第二輪逾時後，兩輪警戒都要在`, r[93].risks.length === 2, `剩下的解除線 ${L(93)}`);
    ok('1', `${name}：第 94 根收 ${s > 0 ? 107 : 93}，只解除第二輪`, r[94].risks.length === 1 && r[94].risks[0].line === U(line), L(94));
    ok('1', `${name}：剛好收 ${line} 仍保留；再越過才全部解除`, r[95].risks.length === 1 && r[96].risks.length === 0, `${L(95)}；${L(96)}`);
  }
}
{
  const LD = LEAD.slice(); LD[17] = { c: 101, h: 101.5, l: 98.5 };
  const { inp } = feed('d1', LD.concat(mk([99, 101, 102.5, 100, 97.5, 99, 100.5, ...Array(34).fill(99), 96.7], 0.5)), prevClose);
  const c = C.build({ kind: 'stock', d1: inp, h1: feed('h1', LEAD, NOW).inp }, NOW);
  ok('1', '邊界四第 41 根初步下降時，卡片的警戒旗標仍要亮', c.risk === true, `risk=${c.risk}`);
  const g = feed('d1', LEAD.concat(mk([99, 99, 99], 0.5)), prevClose); g.inp.bars.delete(g.slots[g.slots.length - 1].start);
  const p = C.build({ kind: 'stock', d1: g.inp, h1: feed('h1', LEAD, NOW).inp }, NOW);
  ok('1', '失守後資料待核，主卡要說警戒尚未確認解除', /尚無資料確認解除/.test(p.headline + p.facts.join()), p.facts[0]);
}

console.log('\n【2 未完成棒、晚到、尾棒、資料覆蓋】');
{
  const mkH = o => { const f = feed('h1', L2.concat(mk([105.5], 0.5)), NOW); const s = f.slots[11]; f.inp.bars.set(s.start, { ...f.inp.bars.get(s.start), ...o }); return { ...f, s }; };
  const at = (f, h) => C.diagnose(f.inp, T('2026-12-24', h));
  const part = mkH({ arr: T('2026-12-24', '10:15'), src: T('2026-12-24', '10:15') });
  ok('2a', '11:00 那根只有 10:15 的快照，11:05 不可當成收棒', at(part, '11:05').sn.code !== 'prelim', at(part, '11:05').sn.code);
  const nx = feed('h1', L2, T('2026-12-24', '10:00')); nx.inp.lag = 25; const s2 = K.slotsOf('2026-12-24', 'h1')[1], s3 = K.slotsOf('2026-12-24', 'h1')[2];
  nx.inp.bars.set(s3.start, { c: 105, h: 105.5, l: 104.5, arr: T('2026-12-24', '11:03'), src: T('2026-12-24', '11:03') });
  const w = K.asOf(nx.inp, T('2026-12-24', '11:05'));
  ok('2a', '後一根還沒收完，不能因此提早判前一根缺失', w.pend && w.pend.why === 'wait' && w.pend.slot.start === s2.start, w.pend && w.pend.why);
  const nt = feed('h1', L2, T('2026-12-24', '10:00')); nt.inp.noTrade[s2.start] = T('2026-12-24', '10:20');
  ok('2a', '10:20 說沒成交，不能當作整根到 11:00 都沒成交', !!K.asOf(nt.inp, T('2026-12-24', '11:05')).pend);
  const late = mkH({ arr: T('2026-12-24', '11:40'), src: T('2026-12-24', '11:00') });
  const c = C.build({ kind: 'stock', d1: feed('d1', LEAD, prevClose).inp, h1: late.inp }, T('2026-12-24', '11:45')), last = c.more.storyH1.slice(-1)[0];
  ok('2b', '11:40 才收到的棒，歷程要寫 11:40 才確認', !!last && /11:40/.test(JSON.stringify(last)), JSON.stringify(last));
  ok('2b', '回頭問 11:05，仍看不到初步上升', at(late, '11:05').sn.code !== 'prelim');
  const ex = feed('d1', LEAD.slice(0, 17).concat(mk([100], 0.5), [{ c: 95, h: 95.5, l: 94.9 }]), prevClose), day = ex.slots[18].day;
  ex.inp.events[day] = evt(100, 95, NOW);
  const q = K.asOf(ex.inp, NOW).seq;
  ok('2b', '因子 12/24 11:05 才知道，換算棒的得知時間不可寫成 12/23 13:30', q.length && q[q.length - 1].known === NOW, q.length && K.hm(q[q.length - 1].known));
}
{
  const day = '2026-12-23', J = rows => ({ chart: { result: [{ meta: { regularMarketTime: T(day, '13:30') / 1000 }, timestamp: rows.map(r => T(day, r[0]) / 1000), indicators: { quote: [{ high: rows.map(r => r[1]), low: rows.map(r => r[1]), close: rows.map(r => r[1]) }] } }] } });
  const tail = rows => { const b = K.parseYahoo(J(rows), 'h1', T(day, '15:00')).bars.get(T(day, '13:00')); return b && b.c; };
  ok('2c', '13:00 收 100、13:30 收 101、14:00 收 90：尾棒收 101', tail([['13:00', 100], ['13:30', 101], ['14:00', 90]]) === 101, tail([['13:00', 100], ['13:30', 101], ['14:00', 90]]));
  ok('2c', '同樣兩筆但順序顛倒：尾棒仍收 101', tail([['13:30', 101], ['13:00', 100]]) === 101, tail([['13:30', 101], ['13:00', 100]]));
}
{
  const { inp, now } = D.build(D.SCENES[0]), cut = { ...inp.d1, days: inp.d1.days.slice(0, -4) }, r = C.diagnose(cut, now);
  ok('2d', '交易日清單少了最後四天，日線要待核', r.sn.code === 'pending', r.sn.code);
  const f = feed('d1', LEAD, prevClose); f.inp.days.forEach((d, i) => { if (!i) f.inp.events[d] = { unknown: true }; });
  f.inp.bars.set(f.slots[0].start, f.inp.bars.get(f.slots[0].start));
  const c = C.build({ kind: 'stock', d1: { ...f.inp, bars: new Map() }, h1: feed('h1', LEAD, NOW).inp }, NOW), t = safe(() => C.build({ kind: 'stock', d1: f.inp, h1: feed('h1', LEAD, NOW).inp }, NOW));
  ok('2d', '從第一天起因子就不明，不能說「最後可信到」', !/日線最後可信到|日線只到/.test(t.time + t.headline), t.time);
  ok('2d', '完全沒有日棒時，寫明尚無可信紀錄', /尚無可信紀錄/.test(c.time + c.headline), c.time);
}

console.log('\n【3 除息日價格尺度】');
{
  // 日線走到「上升確立、保護 100」，今天除息 100 → 90；60 分鐘 11:00 收 93.5
  const d = feed('d1', LEAD.slice(0, 17).concat(mk([100], 0.5)), prevClose), h = feed('h1', mk(Array(22).fill(100), 0.5), prevClose);
  const s = K.slotsOf('2026-12-24', 'h1'); [[s[0], 93], [s[1], 93.5]].forEach(([x, c]) => h.inp.bars.set(x.start, { c, h: c + 0.5, l: c - 0.5, arr: x.end, src: x.end }));
  const go = e => { [d, h].forEach(x => { x.inp.events = { '2026-12-24': e }; }); return C.build({ kind: 'stock', d1: { ...d.inp, lag: 30 }, h1: h.inp }, NOW); };
  const c = go(evt(100, 90, T('2026-12-23', '18:00')));
  ok('3a', '除息日盤中，日線關卡要先換成新尺度（99.8 × 0.9 ＝ 89.82，顯示 89.8）', c.bad && c.bad.price === 89.8, c.bad && c.bad.text);
  ok('3a', '60 分收 93.5 沒有跌破 89.82，不可寫成已低於關卡', !(c.bad && c.bad.note), c.bad && c.bad.note || '沒有誤報');
  const u = go({ unknown: true });
  ok('3b', '因子不明時，日線不給方向和價位', u.chips.d1[0] === '待核' && !u.good && !u.bad, `${u.chips.d1[0]}／${u.bad && u.bad.text}`);
  const r = safe(() => { const f = K.factorOf(100 / 1.1, { prev: 100, ref: 88 }, { num: 1.1, den: 1 }); return f.unknown ? '待核' : E.mulFrac(U(100), f.num, f.den) / 1e8; });
  ok('3c', '配股 1.1 倍、前收 100、參考 88：因子要能換算（100 → 96.8）', r === 96.8, r.err || r);
  const z = safe(() => [[100, { prev: 100, ref: Infinity }], [100, { prev: 100, ref: NaN }], [50, { prev: 100, ref: 48 }, { num: 2, den: 0 }]].map(a => K.factorOf(...a).unknown === true));
  ok('3c', '無限大、非數字、零分母都要待核', Array.isArray(z) && z.every(Boolean), JSON.stringify(z));
}

console.log('\n【4 方向與修復的說法】');
{
  const dn = feed('d1', flip(LEAD), prevClose).inp, hc = feed('h1', LEAD.slice(0, 17).concat(mk([103, 90], 0.5)), NOW).inp;
  const c = C.build({ kind: 'stock', d1: dn, h1: hc }, NOW), m = C.build({ kind: 'stock', d1: feed('d1', LEAD, prevClose).inp, h1: feed('h1', flip(LEAD.slice(0, 17).concat(mk([103, 90], 0.5))), NOW).inp }, NOW);
  ok('4a', '日線下降、60 分急跌未確認：不可寫「同步下降」', !/同步/.test(c.headline) && /急跌/.test(c.headline), c.headline);
  ok('4a', '鏡射，日線上升、60 分急漲未確認：不可寫「同步上升」或「改善」', !/同步|改善/.test(m.headline) && /急漲/.test(m.headline), m.headline);
  const pre = C.build({ kind: 'stock', d1: feed('d1', LEAD, prevClose).inp, h1: feed('h1', L2.concat(mk([106], 0.5)), NOW).inp }, NOW);
  ok('4a', '60 分只到初步上升：要寫出仍待確認', /初步.*待確認/.test(pre.headline), pre.headline);
  const rp = C.build({ kind: 'stock', d1: feed('d1', L2.concat(mk([106, 105, 99, 107], 0.5)), prevClose).inp, h1: feed('h1', LEAD, NOW).inp }, NOW), last = rp.more.story.slice(-1)[0].text;
  ok('4b', '初步失守後修復：歷程不可寫「回到上升」', !/回到上升/.test(last) && /待確認/.test(last), last);
  // 同價的高低點：兩個低點都是 100，依據要指向真正當保護的那一個
  const twin = [102, 104, 100.5, 104, 107, 105, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106], tw = C.build({ kind: 'stock', d1: feed('d1', mk(twin, 0.5), prevClose).inp, h1: feed('h1', LEAD, NOW).inp }, NOW);
  const s13 = feed('d1', mk(twin, 0.5), prevClose).slots[12], want = `${+s13.day.slice(5, 7)}/${+s13.day.slice(8)}`;
  ok('4c', `兩個同為 100 的低點，依據要寫 ${want} 出現的那個`, tw.more.basis.d1[0].includes(`${want} 出現`), tw.more.basis.d1[0]);
  const f = feed('d1', LEAD.slice(0, 11).concat(mk([106], 0.5)), prevClose), h2 = feed('h1', L2.concat(mk([105.2], 0.5)), NOW), e = C.build({ kind: 'stock', d1: f.inp, h1: h2.inp }, NOW);
  ok('4d', '含等號的條件（105.2 或以下）恰收 105.2 時，也要提示等日線收盤', !!(e.bad && e.bad.note), e.bad && (e.bad.text + '；' + (e.bad.note || '沒有提示')));
}
console.log('\n【第七節第 5 項 保護上移不可跨受損期】');
{
  const seq = [109.5, 108.5, 107, 104, 101, 99, 102, 108, 111, 113.5, 112, 109, 106.5, 108, 110, 114.5];
  const base = [102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108];
  const z = E.run(mk(base.concat([109.5, 108.5, 107, 105, 103.5, 105, 107.5, 106.5, 105.5, 107, 110.5]), 0.5), { fixedA: 2 }).pop();
  ok('7-5', '高 110 後有低 103、高 108、低 105，收 110.5：取 103，不取 105', z.PL === U(103), z.PL / 1e8);
  const y = E.run(mk(base.concat(seq), 0.5), { fixedA: 2 });
  // 失守棒自己又高又低，不會成為轉折，舊的「高 110、低 103」就可能被拿來跨段拼接
  const w = E.run(mk(base.concat([109.5, 108.5, 107, 105, 103.5, 105, 107]), 0.5).concat([{ c: 99, h: 109, l: 98 }], mk([105, 107, 111, 112], 0.5)), { fixedA: 2 });
  ok('7-5', '中間失守過，修復後不可馬上用失守前的低 103 上移', w[23].just === 'repair' && w[24].PL === U(100), `${w[23].just}，保護 ${w[24].PL / 1e8}`);
  const rep = y.findIndex(x => x.just === 'repair'), up = y.findIndex((x, i) => i > rep && x.events.some(v => v.type === 'raise'));
  ok('7-5', '失守修復後，要用修復後的新高和新低才上移', rep > 0 && up > 0 && y[up].PL === U(106), `修復第 ${rep + 1} 根，上移第 ${up + 1} 根到 ${up > 0 ? y[up].PL / 1e8 : '-'}`);
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
