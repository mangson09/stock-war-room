/*
 * 多週期趨勢診斷：假資料功能測試。執行：node trend/test.js
 * 全部用假 K 棒，不連網、不碰真實行情、不算報酬、不是回測。
 */
'use strict';
const E = require('./engine.js'), K = require('./bars.js'), C = require('./card.js'), D = require('./demo.js');
const { CASES, LEAD, LEAD_L2, mk, flip, feed, at, runCase, passed, case9, ok9 } = require('./cases.js');
let pass = 0, fail = 0, group = '';
const G = n => { group = n; console.log('\n【' + n + '】'); };
const ok = (name, v, info) => { if (v) { pass++; if (!ok.quiet) console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info ? '　' + info : '')); } };
const U = E.toU, eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rng = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

// ── 一、30e 十個假例與四組邊界 ──
G('一、十個假例與四組邊界（波幅固定 A＝2）');
for (const k of CASES) { const x = runCase(k); ok(`${k.id} ${k.name}：${k.say}`, passed(k, x), x.map(v => v.code).slice(-9).join()); }
ok('例9 缺日線：日線待核、不給主方向和主要價位；60 分鐘越過 105.2 只寫波段初步轉強', ok9(case9()), case9().facts.join());
{
  const c = case9({ unknown: true });
  ok('例9 補充：盤中共用的換算比例不明時，日線和 60 分鐘都待核', c.chips.d1[0] === '待核' && c.chips.h1[0] === '待核' && !c.good && !c.bad && !c.more.refLevels.length);
}
{ // 每個例子裡，反轉只能宣布一次；邊界1 完全不能出現反轉
  const n = k => runCase(k).flatMap(x => x.events).filter(e => e.type === 'reversal').length;
  ok('每個例子最多宣布一次反轉', CASES.every(k => n(k) <= 1));
  ok('邊界1、例3、例4、例7 完全沒有宣布反轉', ['邊界1', '例3', '例4', '例4b', '例7'].every(id => n(CASES.find(k => k.id === id)) === 0));
}
{ // 邊界3 的反面：第二個高點還沒得知，不能拿第一個頂替
  const r = E.run(LEAD(0.5).concat(mk([99, 97, 96.5, 98, 100.6, 101, 99.5, 98.5, 97.5, 99.5, 101.8, 102.5, 95.7], 0.5)), { fixedA: 2 });
  ok('邊界3 反面：第二高點未得知就跌破，不確認反轉', r[r.length - 1].code === 'crash' || r[r.length - 1].code === 'lost', r[r.length - 1].code);
}
{ // 邊界4 的反面：第 40 根剛好跌破有效配對，確認優先於逾時
  const k = CASES.find(x => x.id === '邊界4'), b = k.bars.slice(0, 40).concat(mk([96.7], 0.5));
  const z = E.run(k.lead.concat(b), { fixedA: 2 }).pop();
  ok('邊界4 反面：第 40 根同時成立時，反轉優先於逾時', z.just === 'reversal' && z.s === -1 && z.PL === U(101), z.just);
}
{ // 反彈高點的合格範圍：必須低於 109.5，且反彈至少 1
  const hb = (hi2, c) => [...mk([99, 97, 96.5, 104], 0.5), { c: hi2 - 0.5, h: hi2, l: hi2 - 1 }, ...mk([107, 105, c], 0.5)];
  const z = h => E.run(LEAD(0.5).concat(hb(h, 95.5)), { fixedA: 2 }).pop();
  ok('反彈高點 109.4 合格，跌破 95.8 就確認反轉', z(109.4).just === 'reversal' && z(109.4).PL === U(109.4));
  ok('反彈高點剛好 109.5 或更高，不能當確認依據', z(109.5).code === 'crash' && z(109.5).pair.why === 'tooHigh' && z(109.9).code === 'crash');
  const sm = h => E.run(LEAD(0.5).concat(mk([99], 0.5), [{ c: 96.6, h: 96.8, l: 96.4 }, { c: 96.5, h: 96.7, l: 96 }, { c: 96.6, h, l: 96.2 }, { c: 96.5, h: h - 0.2, l: 96.2 }, { c: 96.4, h: h - 0.3, l: 96.1 }, { c: 95.7, h: 96.5, l: 95.6 }]), { fixedA: 2 }).pop();
  ok('反彈剛好 1 算數，0.99 不算', sm(97).just === 'reversal' && sm(96.99).just !== 'reversal', sm(97).code + sm(96.99).code);
}
{ // 逾時後不能拿失守以前的舊轉折重新啟動
  const r = E.run(LEAD(0.5).concat(mk(new Array(41).fill(99).concat([105.5]), 0.5)), { fixedA: 2 }), z = r.pop();
  ok('逾時後收 105.5 越過失守前的舊高點 105.2：仍是未明，風險保留', z.code === 'none' && z.risks.length === 1, z.code);
}

// ── 二、剛好等於 ──
G('二、剛好等於界線時不算越過');
const after = cs => E.run(LEAD(0.5).concat(mk(cs, 0.5)), { fixedA: 2 }).pop();
ok('剛好收 99.8（保護 100 減緩衝 0.2）不算失守', after([99.8]).code === 'est');
ok('收 99.79 才算失守', after([99.79]).code === 'lost');
ok('失守後剛好收 100.2 不算收回', after([99, 100.2]).code === 'lost');
ok('失守後收 100.21 算收回', after([99, 100.21]).code === 'reclaimed');
ok('收回後剛好收 99.8 仍算收回', after([99, 100.6, 99.8]).code === 'reclaimed');
ok('剛好收 110.2 不算修復', after([99, 105, 110.2]).code === 'reclaimed');
ok('收 110.21 算修復，回到上升確立，保護仍是 100', (z => z.just === 'repair' && z.code === 'est' && z.PL === U(100))(after([99, 105, 110.21])));

// ── 三、上下對稱 ──
G('三、上下顛倒後結果也要剛好顛倒');
const RAND = 400, LEN = 250;
function randBars(seed) {
  const r = rng(seed * 7919 + 13), out = []; let c = 10000, v = 60 + r() * 120;
  for (let i = 0; i < LEN; i++) {
    if (r() < 0.02) c += Math.round((r() - 0.5) * v * 10);
    const o = c; c = Math.max(3000, Math.min(17000, c + Math.round((r() - 0.5) * 2 * v)));
    out.push({ c: c / 100, h: (Math.max(o, c) + Math.round(r() * v / 2)) / 100, l: (Math.min(o, c) - Math.round(r() * v / 2)) / 100 });
  }
  return out;
}
const paths = Array.from({ length: RAND }, (_, i) => randBars(i + 1));
const key = x => [x.code, x.s, x.just, x.PL, x.H, x.n, (x.risks || []).map(r => [r.s, r.t0]), (x.levels || []).map(l => [l.want, l.kind, l.miss, l.thr])];
{
  let bad = 0;
  for (const k of CASES.filter(k => !k.event)) {
    const a = E.run(k.lead.concat(k.bars), { fixedA: 2 }), b = E.run(flip(k.lead.concat(k.bars)), { fixedA: 2 });
    if (!a.every((x, i) => x.code === b[i].code && (x.s || 0) === -(b[i].s || 0) && x.just === b[i].just)) { bad++; console.log('    ', k.id); }
  }
  ok('不含除息的每個假例（例 1–7、4b、10 和四組邊界）顛倒後，結論剛好相反', bad === 0);
  bad = 0;
  paths.forEach(p => { const a = E.run(p), b = E.run(flip(p)); if (!a.every((x, i) => x.code === b[i].code && (x.s || 0) === -(b[i].s || 0) && x.just === b[i].just && (x.PL == null || x.PL === U(200) - b[i].PL))) bad++; });
  ok(`${RAND} 條隨機假走勢顛倒後，每一根都剛好相反`, bad === 0, `${bad} 條不符`);
}

// ── 四、沒有偷看未來、沒有矛盾 ──
G('四、隨機假走勢的安全檢查');
{
  let cut = 0, badCut = 0, dup = 0, long = 0, early = 0, silent = 0, met = 0, noDir = 0, badRev = 0, two = 0, loose = 0, jump = 0;
  let wrongRisk = 0, maxRounds = 0;
  const seen = {}, kinds = ['reversal', 'timeout', 'repair', 'est', 'prelim', 'unheld', 'lost'];
  const EV = {};
  paths.forEach((p, pi) => {
    const full = E.run(p);
    for (let n = 25; n <= LEN; n += pi < 40 ? 1 : 9) { cut++; if (!eq(key(E.run(p.slice(0, n)).pop()), key(full[n - 1]))) badCut++; }
    let revs = 0, book = [];
    full.forEach((x, i) => {
      seen[x.code] = (seen[x.code] || 0) + 1;
      // 另外記一本帳：逾時加一筆；收盤越過那筆的修復價、或同方向新的確立，才能減一筆
      if (x.code !== 'pending') {
        const y = full[i - 1];
        book = book.filter(q => !(q.s * x.c > q.s * q.line));
        x.events.forEach(e => { if (e.type === 'est' || e.type === 'reversal') book = book.filter(q => q.s !== e.s); if (e.type === 'timeout') book.push({ s: e.s, t0: y.t0, line: Math.max(...full.slice(i, i + 1).flatMap(z => z.risks.filter(q => q.t0 === y.t0).map(q => q.line)), 0) }); });
        const id = a => a.map(q => q.s + ':' + q.t0).sort().join();
        if (id(book) !== id(x.risks)) wrongRisk++;
        maxRounds = Math.max(maxRounds, x.risks.length);
      }
      const types = x.events.map(e => e.type); types.forEach(t => (EV[t] = (EV[t] || 0) + 1));
      if (types.filter(t => kinds.includes(t)).length > 1) two++;
      if (x.n != null && x.n >= 40) long++;
      if (i < 20 && x.code !== 'pending') early++;
      const y = full[i - 1];
      if (y && y.code !== 'pending' && x.code !== 'pending') {
        // 失守狀態只能經由修復、反轉或逾時離開
        if (['lost', 'crash', 'reclaimed'].includes(y.code) && !['lost', 'crash', 'reclaimed'].includes(x.code) && !['repair', 'reversal', 'timeout'].includes(x.just)) silent++;
        if (types.includes('reversal') && !['lost', 'crash', 'reclaimed'].includes(y.code)) dup++;
        // 方向相反的「確立」只能來自反轉確認，不能由初步候選直接推翻
        if (y.code === 'est' && ['est', 'prelim'].includes(x.code) && x.s === -y.s) jump++;
        if (y.code === 'est' && x.code === 'est' && x.s === y.s && x.s * x.PL - x.d < x.s * y.PL - y.d) loose++;
        // 逾時留下的風險不能無聲消失
        y.risks.forEach(r => { if (!x.risks.some(q => q.s === r.s && q.t0 === r.t0) && !types.some(t => ['riskCleared', 'est', 'reversal', 'timeout'].includes(t))) silent++; });
      }
      if (types.includes('reversal')) {
        revs++;
        const e = x.events.find(v => v.type === 'reversal'), s = -e.s;
        if (!(s * x.c < s * e.L) || !(s * e.PH > s * e.L)) badRev++;
      }
      // 卡片列出的關卡，一定是目前收盤還沒達到的
      (x.levels || []).forEach(l => { if (!l.miss && (l.want > 0 ? x.c > l.thr : x.c < l.thr)) met++; });
      if (x.code !== 'pending' && (x.levels || []).filter(l => l.want > 0).length !== 1) noDir++;
    });
  });
  console.log('    各狀態出現次數', JSON.stringify(seen)); console.log('    各事件出現次數', JSON.stringify(EV));
  ok(`切掉後面的棒重算 ${cut} 次，當下結論都不變（沒有偷看未來）`, badCut === 0, `${badCut} 次不符`);
  ok('歷史不足 20 根時一律待核，不給方向', early === 0);
  ok('警戒最長到第 39 根，第 40 根一定結算', long === 0);
  ok('失守只能靠修復、反轉或逾時結束；殘留風險不會無聲消失', silent === 0, silent + '');
  ok(`每一輪警戒各自保留、各自解除，跟獨立記的帳完全一致（最多同時 ${maxRounds} 輪）`, wrongRisk === 0 && maxRounds >= 2, `${wrongRisk} 次不符，最多 ${maxRounds} 輪`);
  ok('反轉只會從失守狀態宣布，不重複宣布', dup === 0);
  ok('每次反轉的收盤都真的跌破（站上）那個低點（高點）', badRev === 0);
  ok('已確立的方向不會被相反的初步候選直接推翻', jump === 0);
  ok('保護線只會收緊，不會放寬', loose === 0, loose + '');
  ok('同一根最多一個主結論', two === 0, two + '');
  ok('列出的關卡都是目前還沒達到的，好壞兩邊各一個', met === 0 && noDir === 0, `${met}/${noDir}`);
}

// ── 五、收棒時間 ──
G('五、收棒時間與資料到齊');
const T = (d, h) => Date.parse(`${d}T${h}:00+08:00`);
{
  const s = K.slotsOf('2026-12-24', 'h1');
  ok('60 分鐘一天 5 根，尾棒是 13:00–13:30', s.length === 5 && K.hm(s[4].start) === '13:00' && K.hm(s[4].end) === '13:30');
  ok('15 分鐘一天 18 根，尾棒 13:15–13:30', (q => q.length === 18 && K.hm(q[17].start) === '13:15')(K.slotsOf('2026-12-24', 'm15')));
  const sc = D.SCENES[0], { inp } = D.build(sc);
  const ends = (tf, h) => { const a = K.asOf(inp[tf], T('2026-12-24', h)); return `${K.ymdOf(a.seq[a.seq.length - 1].end)} ${K.hm(a.seq[a.seq.length - 1].end)}`; };
  ok('盤中 10:59 時，60 分鐘只用到 10:00 那根', ends('h1', '10:59') === '2026-12-24 10:00', ends('h1', '10:59'));
  ok('11:00 整收完才用 11:00 那根', ends('h1', '11:00') === '2026-12-24 11:00');
  ok('盤中日線用前一個交易日，不用今天', ends('d1', '13:29') === '2026-12-23 13:30');
  ok('收盤後日線才換成今天', ends('d1', '13:30') === '2026-12-24 13:30');
  // 60 分鐘資料晚到：正常等待時間內沿用上一根，超過就待核
  const late = new Map(inp.h1.bars), k11 = T('2026-12-24', '10:00'); late.set(k11, { ...late.get(k11), arr: T('2026-12-24', '11:40') });
  const st = m => { const x = K.asOf({ ...inp.h1, bars: late, lag: 25 }, T('2026-12-24', m)); return x.pend && x.pend.why; };
  ok('剛收棒、資料還在正常等待時間：沿用上一根，不當缺口', st('11:10') === 'wait');
  ok('超過等待時間還沒到：待核', st('11:26') === 'gap');
  ok('補到以後恢復', st('11:41') === null || st('11:41') === undefined, st('11:41') + '');
}
{ // 收盤撮合
  const day = '2026-12-23', ts = ['09:00', '10:00', '11:00', '12:00', '13:00', '13:30'].map(h => T(day, h) / 1000);
  const j = { chart: { result: [{ meta: { regularMarketTime: T(day, '13:30') / 1000 }, timestamp: ts, indicators: { quote: [{ high: [10, 11, 12, 13, 14, 14.5], low: [9, 10, 11, 12, 13, 14.5], close: [9.5, 10.5, 11.5, 12.5, 13.5, 14.5] }] } }] } };
  const y = K.parseYahoo(j, 'h1', T(day, '14:00'), T(day, '13:30')), z = y.bars.get(T(day, '13:00'));
  ok('13:30 收盤撮合併進尾棒，只算一次', y.bars.size === 5 && z.c === 14.5 && z.h === 14.5 && z.l === 13);
  j.chart.result[0].indicators.quote[0].close[2] = null;
  const part = K.asOf({ tf: 'h1', days: [day], cover: day, evCover: day, bars: K.parseYahoo(j, 'h1', T(day, '14:00'), T(day, '13:30')).bars, lag: 25 }, T(day, '15:00')).pend;
  ok('說已收完、卻只缺收盤價：不說成完全沒資料，待核原因是只有部分價格', part.why === 'part' && K.hm(part.slot.start) === '11:00');
  j.chart.result[0].indicators.quote[0].high[2] = j.chart.result[0].indicators.quote[0].low[2] = null;
  const y2 = K.parseYahoo(j, 'h1', T(day, '14:00'), T(day, '13:30')), a = K.asOf({ tf: 'h1', days: [day], cover: day, evCover: day, bars: y2.bars, lag: 25 }, T(day, '15:00'));
  ok('來源回傳空值：不略過，從那一根起待核', a.pend.why === 'gap' && K.hm(a.pend.slot.start) === '11:00' && a.seq.length === 2);
  const a2 = K.asOf({ tf: 'h1', days: [day], cover: day, evCover: day, bars: y2.bars, lag: 25, noTrade: { [T(day, '11:00')]: T(day, '14:00') } }, T(day, '15:00'));
  ok('已確認那一小時沒有成交：不造棒，也不算缺口', !a2.pend && a2.seq.length === 4);
  y.bars.get(T(day, '10:00')).l = 99;
  ok('高低收互相矛盾：待核', K.asOf({ tf: 'h1', days: [day], cover: day, evCover: day, bars: y.bars, lag: 25 }, T(day, '15:00')).pend.why === 'bad');
}

// ── 六、缺棒與晚到 ──
G('六、缺棒、晚到的資料不改寫當時的結論');
{
  const { inp } = D.build(D.SCENES.find(s => s.id === 'reversal')), days = inp.d1.days, miss = K.slotsOf(days[days.length - 9], 'd1')[0].start;
  const bars = new Map(inp.d1.bars), arr = T(days[days.length - 4], '20:00'); bars.set(miss, { ...bars.get(miss), arr });
  const at = (b, i, checked = { [miss]: arr }) => C.diagnose({ ...inp.d1, bars: b, checked }, T(days[days.length - i], '14:30'));
  const during = at(bars, 7), before = at(bars, 10), healed = at(bars, 3), clean = at(inp.d1.bars, 3);
  ok('缺棒期間待核，並保留缺口前最後的判斷', during.sn.code === 'pending' && eq(key(during.sn.lastGood), key(before.sn)));
  ok('缺棒期間沒有新的事件', during.snaps.length === before.snaps.length);
  ok('補齊並核對後依原順序重算，跟從沒缺過的結果一樣；沒有核對就仍待核', eq(key(healed.sn), key(clean.sn)) && at(bars, 3, {}).sn.pending === 'backfill');
  ok('補齊後回頭問「當時」的結論，仍然是待核', at(bars, 7).sn.code === 'pending');
  const i = healed.seq.findIndex(x => x.start === miss);
  ok('補到的棒和它後面的棒，得知時間都標成補到的時間', healed.seq[i].known === arr && healed.seq[i + 1].known === arr && healed.seq[i - 1].known < arr);
  const never = new Map(inp.d1.bars); never.delete(miss);
  ok('從來沒補到：之後一直待核，不跳過缺口硬算', at(never, 1).sn.code === 'pending');
}

// ── 七、價格還原 ──
G('七、除權息、減資、分割');
{
  const f = K.factorOf;
  ok('官方前收 100、參考價 95，序列前收 100：因子 95/100', eq(f(100, { prev: 100, ref: 95 }), { num: '19', den: '20' }));
  ok('來源已完全調整過：不重複換算', eq(f(95, { prev: 100, ref: 95 }), { num: '1', den: '1' }));
  const g = f(50, { prev: 100, ref: 48 }, { num: 2, den: 1 });
  ok('來源只先除過股數（1 股變 2 股）：只換算剩下的部分', Math.abs(g.num / g.den - 0.96) < 1e-9);
  ok('序列前收跟官方對不起來：待核，不猜', f(97, { prev: 100, ref: 95 }).unknown === true);
  ok('沒有官方參考價：待核，不猜', f(100, null).unknown === true && f(100, { prev: 100, ref: 0 }).unknown === true);
  // 邊走邊換算，跟一開始就把舊價格換好，結論必須一樣
  let bad = 0;
  paths.slice(0, 100).forEach((p, i) => {
    const at = 60 + i, k = [[95, 100], [1, 2], [391, 100], [881, 1000]][i % 4];
    const scale = x => Number(E.mulFrac(E.toU(x), k[0], k[1])) / E.UNIT;
    const live = p.map((b, j) => (j < at ? b : { ...b, h: scale(b.h), l: scale(b.l), c: scale(b.c), adj: j === at ? { num: k[0], den: k[1] } : undefined }));
    const plain = E.run(p), a = E.run(live);
    if (!a.every((x, j) => x.code === plain[j].code && x.s === plain[j].s && x.just === plain[j].just)) bad++;
  });
  ok('100 條假走勢在中途換算（除息、分割、減資、減資退款），前後結論都跟沒有事件時一樣', bad === 0, bad + ' 條不符');
  const { inp, now } = D.build(D.SCENES.find(s => s.id === 'exdiv')), day = Object.keys(inp.d1.events)[0];
  const w = { ...inp.d1, events: { [day]: { ...inp.d1.events[day], known: now + 1 } }, evCover: [{ to: K.ymdOf(K.dayMs(day) - 1), at: 0 }, { to: K.ymdOf(now), at: now + 1 }] };
  ok('因子還沒核實前待核，核實後才恢復', C.diagnose(w, now).sn.code === 'pending' && C.diagnose(w, now + 1).sn.code !== 'pending');
}

// ── 八、顯示價位 ──
G('八、顯示的收盤價是第一個符合條件的合法價位');
{
  const L = (v, w, inc, k) => K.legalPrice(U(v), w, inc, k);
  const list = [[105.2, 1, 0, 105.5], [99.8, -1, 0, 99.7], [105.5, 1, 0, 106], [100.2, 1, 0, 100.5], [100, -1, 0, 99.9], [100, 1, 0, 100.5], [99.97, 1, 0, 100], [100.3, -1, 0, 100], [105.2, -1, 1, 105], [105.5, -1, 1, 105.5], [49.98, 1, 0, 50], [50, -1, 0, 49.95], [499.8, 1, 0, 500], [500, 1, 0, 501], [1000, -1, 0, 999], [1000, 1, 0, 1005], [9.995, 1, 0, 10], [10, -1, 0, 9.99]];
  list.forEach(([v, w, i, e]) => { ok.quiet = true; ok(`${v} ${w > 0 ? '以上' : '以下'}`, L(v, w, !!i) === e, `得到 ${L(v, w, !!i)}，應為 ${e}`); ok.quiet = false; });
  console.log(`  ✓ 共 ${list.length} 個手算價位，含跨越 10、50、100、500、1000 元的情況`);
  ok('ETF 用自己的單位：50 元以上一跳 0.05', L(105.2, 1, false, 'etf') === 105.25);
  ok('指數不用股票的升降單位', L(23456.78, 1, false, 'index') === 23456.79);
  let bad = 0; const r = rng(5);
  for (let i = 0; i < 20000; i++) { const v = Math.round(r() * 150000 * 10000) / 1000000, w = r() < 0.5 ? 1 : -1, p = U(L(v, w)); if (v > 0.05 && (w > 0 ? p <= U(v) : p >= U(v))) bad++; }
  ok('兩萬個隨機界線，顯示價位都真的越過界線', bad === 0, bad + '');
}

// ── 九、診斷卡 ──
G('九、診斷卡的權限與文字');
{
  const SN = {
    up: { code: 'est', s: 1, risks: [] }, down: { code: 'est', s: -1, risks: [] }, none: { code: 'none', s: 0, risks: [] }, pend: { code: 'pending', s: 0 },
    pull: { code: 'est', s: 1, pullback: true, risks: [] }, lost: { code: 'lost', s: 1, est: true, risks: [] }, crash: { code: 'crash', s: 1, est: true, n: 0, risks: [] }, back: { code: 'reclaimed', s: 1, est: true, risks: [] },
  };
  const S4 = ['up', 'down', 'none', 'pend'];
  ok('日線待核或未明時，60 分鐘是什麼都不會進主句', ['none', 'pend'].every(d => S4.every(h => C.h1Text(SN[d], SN[h]) === '')));
  ok('日線失守、急跌、待修復時，60 分鐘再強也寫明不能解除風險', ['lost', 'crash', 'back'].every(d => C.h1Text(SN[d], SN.up).includes('不能解除日線的風險')));
  ok('日線回檔而 60 分鐘轉強，最多寫波段改善', C.h1Text(SN.pull, SN.up).includes('波段改善'));
  ok('日線下降而 60 分鐘反彈，寫明不能說日線轉好', C.h1Text(SN.down, SN.up).includes('還不能說日線轉好'));
  // 64 種組合：用真的卡片跑，拿掉 15 分鐘後主卡必須一字不差
  const src = {}; let combos = 0, diff = 0, leak = 0, jargon = 0, adv = 0;
  D.SCENES.forEach(s => { const { inp, now } = D.build(s); const c = C.build(inp, now); src[s.id] = { inp, now, c }; });
  // 真正的 64 種：四種狀態都用固定假棒做出來，先核對狀態真的是那一種，再比對主卡
  const now = at('11:05'), none = mk(new Array(22).fill(99), 0.5), STATE = { up: LEAD(0.5), down: flip(LEAD(0.5)), none, pend: null }, NAME = { up: '上升確立', down: '下降確立', none: '未明', pend: '待核' };
  const input = (tf, st) => { const x = feed(tf, STATE[st] || none, tf === 'd1' ? at('13:30', '2026-12-23') : at('11:00')); if (!STATE[st]) x.bars = new Map(); return x; };
  const main = c => [c.headline, c.facts, c.good, c.bad, c.time, c.chips, c.price, c.risk];
  let state = 0, sync = 0; const table = {};
  S4.forEach(d => S4.forEach(h => S4.forEach(m => {
    combos++;
    const inp = { kind: 'stock', d1: input('d1', d), h1: input('h1', h) }, base = C.build(inp, now), c = C.build({ ...inp, m15: input('m15', m) }, now);
    if (!eq(main(base), main(c))) diff++;
    if (![[c.chips.d1[0], d], [c.chips.h1[0], h], [c.more.m15 ? c.more.m15.chip[0] : '待核', m]].every(([t, w]) => t.replace('上升中的回檔', '上升確立').replace('下降中的反彈', '下降確立').startsWith(NAME[w]))) state++;
    if ((d === 'pend') !== (!c.good && !c.bad)) leak++;
    if (m === 'pend' && c.more.m15) leak++;
    if (/同步|波段改善|波段轉弱/.test(c.headline) !== (d === h && (d === 'up' || d === 'down'))) sync++;
    table[`${d}/${h}`] = c.headline;
  })));
  ok(`${combos} 種日線／60 分／15 分組合（上升、下降、未明、待核），每一種的狀態都核對過`, combos === 64 && state === 0, state + '');
  ok('64 種組合裡，15 分鐘從不改變主卡；缺資料就不顯示；日線待核一定沒有主要價位', diff === 0 && leak === 0, `${diff}/${leak}`);
  ok('只有日線和 60 分鐘同方向都確立，才會寫同步、改善或轉弱', sync === 0, sync + '');
  if (process.argv.includes('--table')) console.log(table);
  // 60 分鐘每一種狀態乘上日線每一種狀態，逐格檢查說法
  {
    const mkS = (code, s, x) => ({ code, s, est: true, n: 1, risks: [], ...x }), all = [];
    ['est', 'prelim', 'unheld', 'lost', 'crash', 'reclaimed'].forEach(k => [1, -1].forEach(q => all.push(mkS(k, q))));
    let wrong = 0, mir = 0; const sw = t => t.replace(/./g, ch => ({ 上: '下', 下: '上' }[ch] || ch));
    all.forEach(d => all.forEach(h => {
      const t = C.h1Text(d, h);
      if (/同步/.test(t) !== (d.code === 'est' && h.code === 'est' && d.s === h.s)) wrong++;
      if (h.code === 'prelim' && t && !/初步.*待確認/.test(t)) wrong++;
      if (h.code === 'crash' && t && !(h.s > 0 ? /急跌/ : /急漲/).test(t)) wrong++;
      if (['lost', 'crash', 'reclaimed'].includes(d.code) && d.s > 0 && h.s > 0 && ['est', 'prelim'].includes(h.code) && !/不能解除日線的風險/.test(t)) wrong++;
      if (!!t !== !!C.h1Text({ ...d, s: -d.s }, { ...h, s: -h.s })) mir++;
    }));
    ok(`日線 12 種 × 60 分鐘 12 種狀態，共 ${all.length ** 2} 格：急跌、初步都不會寫成同步或確立`, wrong === 0 && mir === 0, `${wrong}/${mir}`);
  }
  Object.values(src).forEach(({ c }) => {
    const t = JSON.stringify([c.headline, c.facts, c.good && c.good.text, c.bad && c.bad.text, c.good && c.good.mean, c.time]);
    if (/ATR|PL|H反|δ|\bJ\b|undefined|NaN|null元/.test(t)) jargon++;
    if (/買進|賣出|加碼|停損|目標價|準確率|勝率|建議/.test(t)) adv++;
  });
  ok('主卡沒有專有代號，也沒有買賣指示或準確率', jargon === 0 && adv === 0, `${jargon}/${adv}`);
  const want = { pullback: '回檔', up: '上升確立', lost: '失守', crash: '急跌', reclaim: '待修復', reversal: '下降確立', prelim: '初步上升', unheld: '突破未維持', timeout: '原失守尚未修復', down: '下降中的反彈', nodaily: '待核', twice: '原失守尚未修復', exday: '回檔', exunknown: '待核', wait: '回檔', nobars: '待核', conflict: '待核', clash: '待核', exgap: '待核', m15wait: '回檔', gapwarm: '待核', gapref: '待核' };
  Object.entries(want).forEach(([id, w]) => { ok.quiet = true; ok(`示範 ${id}`, src[id].c.chips.d1[0].includes(w), src[id].c.chips.d1[0]); ok.quiet = false; });
  console.log('  ✓ 示範畫面的狀態都跟名稱一致');
  ok('日線失守還沒有反彈高點時，直接說缺哪一步，不補猜價位', src.lost.c.bad.miss && !src.lost.c.bad.price && src.lost.c.bad.text.includes('才能算出再跌破多少會確認轉弱'));
}
// ── 十、30h 必修項目 ──
G('十、30h 必修項目的補充檢查');
{
  const h11 = K.slotsOf('2026-12-24', 'h1')[1], base = () => feed('h1', LEAD_L2.concat(mk([105.5], 0.5)), at('11:00')), put = (...v) => { const x = base(); x.bars.set(h11.start, v.map(o => ({ c: 105.5, h: 106, l: 105, arr: h11.end, src: h11.end, ...o }))); return x; };
  const ask = (x, h) => C.diagnose(x, at(h));
  const snap10 = { arr: at('10:15'), src: at('10:15') };
  ok('只有盤中快照：等待時間內寫等更新，過了等待時間轉待核，永遠不會自動變成收棒', ask(put(snap10), '11:01').pend.why === 'wait' && ask(put(snap10), '11:01').sn.code !== 'pending' && ask(put(snap10), '11:05').sn.pending === 'partial' && ask(put(snap10), '15:00').sn.code === 'pending');
  ok('收棒後才到手、但來源時間還在收棒前：不算終值', ask(put({ arr: at('11:03'), src: at('10:58') }), '11:05').sn.pending === 'partial');
  ok('來源沒有寫時間：不算終值', ask(put({ src: null }), '11:05').sn.pending === 'partial');
  ok('先收到快照、後收到終值：用終值', ask(put(snap10, {}), '11:05').sn.code === 'prelim');
  ok('同一根重送相同內容：只算一次，得知時間用第一次', (x => x.seq.length === 12 && x.seq[11].known === h11.end)(ask(put({}, { arr: at('12:00') }), '12:01')));
  const con = put({}, { c: 105, arr: at('11:20') });
  ok('同一根收到不同內容：待核；衝突出現以前的結論不變', ask(con, '11:10').sn.code === 'prelim' && ask(con, '11:21').sn.pending === 'conflict');
  const nt = base(); nt.bars.delete(h11.start); nt.noTrade[h11.start] = at('11:40');
  ok('無成交在 11:40 才確認：11:30 仍待核，11:40 起才放行', ask(nt, '11:30').sn.code === 'pending' && ask(nt, '11:40').sn.code !== 'pending');
  const lag = put({ arr: at('11:40') }), c = C.build({ kind: 'stock', d1: feed('d1', LEAD(0.5), at('13:30', '2026-12-23')), h1: lag }, at('11:45'));
  ok('晚到的棒：時間列和歷程都寫「11:40 才確認」', /11:00（11:40 才確認）/.test(c.time) && c.more.storyH1.slice(-1)[0].late === '11:40 才確認', c.time);
  const w = C.build({ kind: 'stock', d1: feed('d1', LEAD(0.5), at('13:30', '2026-12-23')), h1: put(snap10) }, at('11:01'));
  ok('等待更新時，寫出哪一根在等，並沿用上一根的時間', /10:00，11:00 那根等更新/.test(w.time), w.time);
}
{
  const d = feed('d1', LEAD(0.5), at('13:30', '2026-12-23')), q = o => C.diagnose({ ...d, ...o }, at('11:05')).sn.pending;
  ok('交易日曆或除權息資料沒有核對到今天：待核', q({ cover: '2026-12-23' }) === 'calendar' && q({ evCover: '2026-12-23' }) === 'events' && q({ cover: undefined }) === 'calendar');
  ok('平日不在交易日清單、也沒確認休市：待核；確認休市後恢復', q({ days: d.days.filter(x => x !== '2026-12-18') }) === 'calendar' && q({ days: d.days.filter(x => x !== '2026-12-24'), closed: ['2026-12-24'] }) === undefined);
}
{ // 除息日盤中：先換尺度，之後第一根完成棒不能再換一次
  const ev = { prev: 101, ref: 90.9, known: at('18:00', '2026-12-23') }, d = feed('d1', LEAD(0.5), at('13:30', '2026-12-23')); d.events['2026-12-24'] = ev; d.evCover = '2026-12-24';
  const x = C.diagnose(d, at('09:01')), y = C.diagnose(d, at('11:05'));
  ok('除息日開盤後就換成新尺度（保護 100 → 90），結構時間不變，沒有多算一根', x.sn.PL === U(90) && y.sn.PL === U(90) && x.sn.PLpv.i === C.diagnose({ ...d, events: {} }, at('09:01')).sn.PLpv.i && x.seq.length === 18);
  const s = K.slotsOf('2026-12-24', 'd1')[0]; d.bars.set(s.start, { c: 91, h: 91.5, l: 90.5, arr: s.end, src: s.end });
  const z = C.diagnose(d, at('13:40'));
  ok('收盤後日線完成，換算只做一次，保護仍是 90', z.sn.PL === U(90) && z.seq.length === 19 && !z.tail);
  const un = C.build({ kind: 'stock', d1: { ...d, events: { '2026-12-24': { ...ev, known: null } } }, h1: { ...feed('h1', LEAD(0.5), at('11:00')), events: { '2026-12-24': { ...ev, known: null } } } }, at('11:05'));
  ok('公告沒寫幾點知道：不給方向和價位，舊價格標明是換算前的尺度', un.chips.d1[0] === '待核' && !un.good && !un.bad && un.facts.some(t => t.includes('換算前的舊價格')));
  const big = K.factorOf(100, { prev: 100, ref: 0.0000001 }), str = K.factorOf(100, { prev: '100.00', ref: '96.80' });
  ok('小數一律轉成整數比：100.00 → 96.80 是 121/125', str.num === '121' && str.den === '125' && (big.unknown || Number.isInteger(+big.num)));
}
{ // 警戒旗標跟方向分開
  const LD = CASES.find(k => k.id === '邊界4'), go = b => C.build({ kind: 'stock', d1: feed('d1', b, at('13:30', '2026-12-23')), h1: feed('h1', LEAD(0.5), at('11:00')) }, at('11:05')), c = go(LD.lead.concat(LD.bars));
  ok('舊警戒未解除時轉成初步下降：旗標仍亮，主卡寫出解除價', c.chips.d1[0] === '初步下降' && c.risk && c.facts.some(t => /先前跌破的警戒還沒解除/.test(t)), c.facts.join());
  const two = C.build(...(({ inp, now }) => [inp, now])(D.build(D.SCENES.find(s => s.id === 'twice'))));
  ok('兩輪警戒：主卡寫有 2 輪，並列最嚴的解除價；展開層一輪一行', two.risk && /有 2 輪跌破/.test(two.facts[0]) && two.more.basis.d1.filter(t => /那輪跌破的警戒還沒解除/.test(t)).length === 2, two.facts[0]);
}
// ── 十一、30j 必修項目 ──
G('十一、30j 必修項目的補充檢查');
{
  const s11 = K.slotsOf('2026-12-24', 'h1')[1], bar = o => ({ c: 105.5, h: 106, l: 105, arr: at('11:00'), src: at('11:00'), ...o });
  const mkH = v => { const x = feed('h1', LEAD_L2.concat(mk([105.5], 0.5)), at('11:00')); x.bars.set(s11.start, v); return x; };
  const ask = (v, h) => C.diagnose(mkH(v), at(h)), known = x => K.hm(x.seq[x.seq.length - 1].known);
  const A = bar({ c: 105, trusted: true }), B = bar({ trusted: true }), fix = bar({ trusted: true, rev: 1, arr: at('11:20'), src: at('11:15') });
  ok('正式更正（rev 1）11:20 到手才取代舊版；更正前回看仍是當時的結果，得知時間寫 11:20', [[A, fix], [fix, A]].every(v => ask(v, '11:19').sn.code === 'none' && ask(v, '11:20').sn.code === 'prelim' && known(ask(v, '11:20')) === '11:20'));
  const off = { ...A, gone: at('11:30') };
  ok('矛盾的那一筆 11:30 被撤回：11:29 待核，11:30 恢復，得知時間寫 11:30', [[off, B], [B, off]].every(v => ask(v, '11:29').sn.pending === 'conflict' && ask(v, '11:30').sn.code === 'prelim' && known(ask(v, '11:30')) === '11:30'));
  { // 前一根中途出現矛盾、後來撤回：後一根雖然準時到，也要等矛盾排除才算齊全
    const x = mkH([B]), s10 = K.slotsOf('2026-12-24', 'h1')[0], b0 = x.bars.get(s10.start); x.bars.set(s10.start, [b0, { ...b0, c: b0.l, arr: at('10:50'), src: at('10:50'), gone: at('11:20') }]);
    ok('10:00 那根在 10:50 出現矛盾、11:20 撤回：11:00 那根的得知時間是 11:20', known(C.diagnose(x, at('11:25'))) === '11:20', known(C.diagnose(x, at('11:25'))));
  }
  ok('未核實的說法不能推翻官方核實過的', ask([B, bar({ c: 105 })], '11:05').sn.code === 'prelim');
  ok('重送相同內容：得知時間不變，另外記下最後重送時間', (x => known(x) === '11:00' && x.seq[11].resent === at('11:33'))(ask([B, bar({ arr: at('11:33'), src: at('11:32') , trusted: true })], '11:35')));
  ok('只有時間矛盾的資料：標明時間矛盾；同時有正常資料就用正常的', ask(bar({ src: at('11:40') }), '11:45').sn.pending === 'time' && ask(bar({ arr: NaN }), '11:05').sn.pending === 'time' && ask([bar({ c: 105, src: at('11:40') }), B], '11:05').sn.code === 'prelim');
  // 冷門股四種情況
  const nt = o => { const x = mkH([]); x.noTrade[s11.start] = at('11:01'); if (o) x.bars.set(s11.start, o); return C.diagnose(x, at('11:05')); }, trade = at('10:52');
  ok('冷門股：10:52 最後成交，有涵蓋到 11:00 的證明就採用', ask(bar({ trade, arr: at('11:01') }), '11:01').sn.code === 'prelim');
  ok('冷門股：只有最後成交時間，時限內等更新、超時待核；11:40 補到證明才判定，不回填', (v => ask(v, '11:01').pend.why === 'wait' && ask(v, '11:05').sn.pending === 'partial' && ask(v, '11:40').sn.code === 'prelim' && known(ask(v, '11:40')) === '11:40' && ask(v, '11:39').sn.code === 'pending')([bar({ trade, src: null, arr: at('11:01') }), bar({ trade, arr: at('11:40') })]));
  ok('冷門股：整根零成交不造棒；同時有成交紀錄就停下核對', nt().seq.length === 11 && nt().sn.code !== 'pending' && nt(bar({ src: null, trade })).sn.pending === 'trade');
  const y = K.parseYahoo({ chart: { result: [{ meta: { regularMarketTime: at('10:52') / 1000 }, timestamp: [s11.start / 1000], indicators: { quote: [{ high: [106], low: [105], close: [105.5] }] } }] } }, 'h1', at('11:01')).bars.get(s11.start);
  ok('Yahoo 的最新成交時間只記成 trade，不會自動當成涵蓋時間', y.trade === at('10:52') && y.src === null);
}
{ // 任意排列、任意版本：結論跟順序無關；「首次得知」用一分鐘一分鐘重播來核對
  const r = rng(77), slots = [0, 1].map(i => K.slotsOf('2026-12-24', 'h1')[i]), base = feed('h1', LEAD_L2, at('13:30', '2026-12-23')); let order = 0, first = 0, seen = 0, blocked = 0;
  const pickOf = a => a[Math.floor(r() * a.length)], sig = x => JSON.stringify([x.seq.map(b => [b.start, b.h, b.l, b.c, b.known, b.resent]), x.pend && x.pend.why]);
  for (let k = 0; k < 250; k++) {
    const o = { ...base, bars: new Map(base.bars), noTrade: { ...base.noTrade } };
    slots.forEach((s, i) => {
      const v = Array.from({ length: 1 + Math.floor(r() * 3) }, () => { const c = pickOf([104, 104, 105.5]), arr = s.end + Math.floor(r() * 80) * 60000; return { c, h: 106, l: 103, arr, src: pickOf([s.end, s.end, arr, s.end - 60000, arr + 60000]), trusted: r() < 0.3, rev: pickOf([0, 0, 1]), gone: r() < 0.25 ? arr + 60000 * (1 + Math.floor(r() * 40)) : undefined }; });
      o.bars.set(s.start, v); if (r() < 0.1) o.noTrade[s.start] = s.end + 300000;
    });
    const now = at('11:50'), x = K.asOf(o, now);
    for (let j = 0; j < 4; j++) { const p = { ...o, bars: new Map(o.bars) }; slots.forEach(s => p.bars.set(s.start, o.bars.get(s.start).slice().sort(() => r() - 0.5))); if (sig(K.asOf(p, now)) !== sig(x)) order++; }
    const pre = q => JSON.stringify(q.map(b => [b.start, b.c]));
    if (x.pend && x.pend.why !== 'wait') blocked++;
    slots.forEach(s => {
      const i = x.seq.findIndex(b => b.start === s.start); if (i < 0) return;
      seen++;
      let t = s.end; while (pre(K.asOf(o, t).seq.slice(0, i + 1)) !== pre(x.seq.slice(0, i + 1))) t += 60000;
      if (t !== x.seq[i].known) first++;
    });
  }
  ok(`250 組隨機版本各洗牌 4 次，結論、時間、原因都不變（其中 ${blocked} 組停在待核）`, order === 0 && blocked > 30, `${order}`);
  ok(`首次得知時間跟逐分鐘重播的結果一致（核對 ${seen} 根）`, first === 0 && seen > 100, `${first}/${seen}`);
}
{ // 日曆、事件的核對時間
  const d = feed('d1', LEAD(0.5), at('13:30', '2026-12-23')), v = o => C.diagnose({ ...d, ...o }, at('11:05')), t = at('10:30');
  ok('日曆 10:30 才核對到今天：10:29 待核，10:30 起可用', C.diagnose({ ...d, cover: [{ to: '2026-12-23', at: 0 }, { to: '2026-12-24', at: t }] }, t - 1).sn.pending === 'calendar' && v({ cover: [{ to: '2026-12-23', at: 0 }, { to: '2026-12-24', at: t }] }).sn.code === 'est');
  ok('最近一根的事件核對晚到：得知時間跟著往後', K.hm(v({ evCover: [{ to: '2026-12-22', at: 0 }, { to: '2026-12-24', at: t }] }).seq.slice(-1)[0].known) === '10:30');
  ok('事件寫在沒開市的日子：不能無聲略過，待核', v({ events: { '2026-12-20': { prev: 104, ref: 100, known: 0 } } }).sn.pending === 'factor');
  const h = feed('h1', LEAD(0.5), at('11:00')), e = { '2026-12-24': { prev: 101, ref: 90.9, known: 0 } }, m = feed('m15', LEAD(0.5), at('11:00')), go = (a, b, c) => C.build({ kind: 'stock', d1: { ...d, events: a }, h1: { ...h, events: b }, m15: { ...m, events: c } }, at('11:05'));
  const same = go(e, e, {}), bad = go(e, { '2026-12-24': { prev: 101, ref: 95, known: 0 } }, {});
  ok('15 分鐘的事件對不上：只隱藏 15 分鐘，主卡照常', !same.pending && same.more.m15 === null && same.bad.price === 89.8);
  ok('參考價兩邊不同：日線和 60 分鐘都待核，不列主要價位', bad.pending && bad.chips.h1[0] === '待核' && !bad.good && !bad.bad && /不一致/.test(bad.headline));
}
{ // 價格檢查：引擎入口自己也擋
  const e = [Infinity, NaN, -1, 0, 1e9, '99', null, 0.0000000001, 100.1234567891].map(x => E.run(LEAD(0.5).concat([{ c: 99, h: x, l: 98 }]), { fixedA: 2 }).pop());
  ok('無限大、非數字、負數、零、過大、文字、空值、過小、小數太多：引擎一律待核並保留上次紀錄', e.every(x => x.code === 'pending' && x.pending === 'bad' && x.lastGood && x.lastGood.code === 'est'));
}
{ // 語意：方向、確立程度、警戒，成對列出期望句
  const S = (code, s, o) => ({ code, s, est: true, n: 1, risks: [], ...o }), up = S('est', 1), dn = S('est', -1);
  const want = [
    [up, S('est', 1), '60 分鐘同步上升'], [dn, S('est', -1), '60 分鐘同步下降'],
    [up, S('prelim', -1), '60 分鐘初步轉弱，仍待確認'], [dn, S('prelim', 1), '60 分鐘初步轉強，仍待確認，還不能說日線轉好'],
    [up, S('lost', 1), '60 分鐘跌破重要低點，尚未確認轉向'], [dn, S('lost', -1), '60 分鐘站上重要高點，尚未確認轉向'],
    [up, S('crash', -1), '60 分鐘急漲，尚未確認轉向'], [dn, S('crash', 1), '60 分鐘急跌，尚未確認轉向'],
    [S('lost', 1), S('crash', 1), '60 分鐘也急跌'], [S('lost', -1), S('crash', -1), '60 分鐘也急漲'],
    [S('lost', 1), S('est', 1), '60 分鐘上升，但不能解除日線的風險'], [S('lost', -1), S('est', -1), '60 分鐘下降'],
    [S('lost', 1), S('prelim', 1), '60 分鐘初步轉強，仍待確認，但不能解除日線的風險'], [S('lost', -1), S('prelim', 1), '60 分鐘初步轉強，仍待確認，仍要等日線確認'],
  ], bad = want.filter(([d, h, t]) => C.h1Text(d, h) !== t);
  ok(`${want.length} 句日線配 60 分鐘的說法，逐字符合期望`, bad.length === 0, bad.map(([d, h]) => C.h1Text(d, h)).join('；'));
  // 逾時接管：上下兩個方向，警戒由新確立解除，全程沒有收過修復價
  const seq = [...Array(41).fill(99), 97, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 107.5, 107, 106.5], path = LEAD(0.5).concat(mk(seq, 0.5));
  const u = E.run(path, { fixedA: 2 }), f = E.run(flip(path), { fixedA: 2 });
  ok('逾時接管：確立前一根警戒仍在，確立那根才解除，上下對稱', [u, f].every(x => x[x.length - 2].risks.length === 1 && x[x.length - 2].code === 'prelim' && x[x.length - 1].risks.length === 0 && x[x.length - 1].events.some(e => e.type === 'riskCleared' && e.why === 'takeover')));
  // 30j 第四節：三輪警戒、兩輪未解除時除息、確認後再破低
  const two = [...Array(41).fill(99), 97, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 105, 99, ...Array(40).fill(99)].slice(0, 94);
  const three = LEAD(0.5).concat(mk([...two, 97, 95.5, 98, 101, 103.5, 103, 101.5, 100.5, 102, 103, 105, 104, 99, ...Array(40).fill(99), 106, 107, 110.2, 110.5], 0.5));
  ok('三輪同時未解除：接 106、107、110.2、110.5，剩餘輪數 3、2、1、1、0，上下對稱', [three, flip(three)].every(q => eq(E.run(q, { fixedA: 2 }).slice(-5).map(x => x.risks.length), [3, 2, 1, 1, 0])), E.run(three, { fixedA: 2 }).slice(-5).map(x => x.risks.length).join());
  const exd = c => E.run(LEAD(0.5).concat(mk(two, 0.5), [{ ...mk([c], 0.45)[0], adj: { num: 9, den: 10 } }]), { fixedA: 2 }).pop().risks.map(q => q.line / 1e8);
  ok('兩輪未解除時除息 99 → 89.1：界線變成 99.18 和 96.03；收 96.3、99.18 剩一輪，收 99.2 全解', eq(exd(89.1), [99.18, 96.03]) && eq(exd(96.3), [99.18]) && eq(exd(99.18), [99.18]) && exd(99.2).length === 0, JSON.stringify(exd(89.1)));
  const e2 = CASES.find(k => k.id === '例2');
  ok('例 2 確認下降後再收 95、94、93：不重複宣告反轉', E.run(e2.lead.concat(e2.bars, mk([95, 94, 93], 0.5)), { fixedA: 2 }).flatMap(x => x.events).filter(e => e.type === 'reversal' && e.s < 0).length === 1);
  const rz = E.run(LEAD(0.5).concat(mk([99, 111, 109, 108, 106.5, 108, 109, 112, 105], 0.5)), { fixedA: 2 }).slice(18);
  ok('保護上移可從修復棒起算：收 112 才升到 106，修復當根和之前都不升，下一根 105 失守', rz.slice(1, 7).every(x => x.PL === U(100)) && rz[7].PL === U(106) && rz[8].code === 'lost', rz.map(x => x.PL / 1e8).join());
}
// ── 十二、永久缺棒：缺口後獨立參考 ──
G('十二、永久缺棒後的獨立參考（Manson 12/24 裁示）');
{
  const NOW = at('14:30'), dead = LEAD(0.5).concat(mk([99, 98], 0.5));   // 缺口前：上升後失守，警戒亮
  const setup = (after, conf) => { const o = feed('d1', dead.concat(mk([98], 0.5), after), at('13:30')), keys = [...o.bars.keys()], k = keys[dead.length]; o.bars.delete(k); if (conf !== null) o.lost = { [k]: conf || k + 28 * 3600000 }; return { o, k, keys }; };
  const fresh = LEAD(0.5), post = mk(new Array(20).fill(103), 0.5).concat(fresh);
  const x = C.diagnose(setup(post).o, NOW), none = C.diagnose(setup(post, null).o, NOW), old = E.run(dead, { fixedA: 2 }).pop();
  ok('沒有確認補不到：維持待核，不會自己重啟', none.sn.code === 'pending' && none.ref === null);
  ok('確認補不到：原紀錄仍待核，最後可信狀態一字不變，警戒仍亮', x.sn.code === 'pending' && eq(key(x.sn.lastGood), key(old)) && C.isRisk(x.sn));
  const n = post.length, at20 = [19, 20, 21].map(m => C.diagnose(setup(post.slice(0, m)).o, NOW).ref);
  ok('缺口後第 1 到 20 根不判斷，第 21 根才開始', at20[0].sn.code === 'pending' && at20[1].sn.code === 'pending' && at20[2].sn.code !== 'pending');
  ok('參考段走到上升確立，也不能解除缺口前的警戒', x.ref.sn.code === 'est' && x.ref.sn.s === 1 && C.isRisk(x.sn), x.ref.sn.code);
  const c = C.build({ kind: 'stock', d1: setup(post).o, h1: feed('h1', LEAD(0.5), at('13:30')) }, NOW);
  ok('主卡：日線待核、沒有主要價位、警戒亮，參考段另外列出並寫明不能解除警戒', c.chips.d1[0] === '待核' && !c.good && !c.bad && c.risk && c.facts.some(t => /尚無資料確認解除/.test(t)) && c.facts.some(t => /缺口後獨立參考.*上升.*不能解除缺口前的警戒/.test(t)) && !/上升/.test(c.headline), c.headline);
  const { o, k } = setup(post, setup(post).k + 60 * 24 * 3600000 / 2), before = C.diagnose(o, o.lost[k] - 1), later = C.diagnose(o, o.lost[k]);
  ok('確認補不到以前回看：沒有參考段；確認以後，參考段每一根的得知時間都不早於確認時間', before.ref === null && later.ref !== null && C.diagnose(o, NOW).ref.seq.every(b => b.known >= o.lost[k]));
  const back = setup(post); back.o.bars.set(back.k, { c: 98, h: 98.5, l: 97.5, arr: NOW - 60000, src: NOW - 60000 });
  const b1 = C.diagnose(back.o, NOW - 120000), b2 = C.diagnose(back.o, NOW);
  ok('後來居然補到了：補到以前回看不變；補到後等待核對，參考段收起，重算結果照順序接回整段', b1.sn.pending === 'gap' && b1.ref !== null && b2.ref === null && b2.sn.pending === 'backfill' && C.isRisk(b2.sn) && b2.redo.seq.length === dead.length + 1 + n);
  // 兩個永久缺口
  const two = setup(post.concat(mk([97, 96, 95], 0.5), post)), k2 = two.keys[dead.length + 1 + n + 2]; two.o.bars.delete(k2);
  ok('參考段又缺一根、還沒確認：參考段自己也待核', C.diagnose(two.o, NOW).ref.sn.code === 'pending');
  two.o.lost[k2] = k2 + 28 * 3600000;
  const w = C.diagnose(two.o, NOW);
  ok('第二個缺口也確認後，從那之後重新累積；前一段沒解除的警戒留著說明', w.ref.slot.start === k2 && w.ref.seq.length === post.length && w.ref.prior.length === 1 && C.isRisk(w.sn), `${w.ref.seq.length}/${w.ref.prior.length}`);
  const con = setup(post, null); con.o.bars.set(con.k, [{ c: 98, h: 111, l: 97, arr: con.k + 864e5, src: con.k + 864e5 }, { c: 110, h: 111, l: 97, arr: con.k + 864e5, src: con.k + 864e5 }]); con.o.lost = { [con.k]: con.k + 28 * 3600000 };
  ok('資料互相矛盾不是缺棒，不能用「補不到」跳過去', C.diagnose(con.o, NOW).ref === null);
  // 隨機：參考段 = 只拿缺口後的棒從零算；上下對稱
  let diff = 0, leak = 0, mir = 0;
  paths.slice(0, 120).forEach((p, i) => {
    const cut = 60 + i, run = ps => { const o = feed('d1', ps, at('13:30')), k = [...o.bars.keys()][cut]; delete o.opt; o.bars.delete(k); o.lost = { [k]: k + 28 * 3600000 }; return C.diagnose(o, NOW); };
    const a = run(p), z = run(flip(p)), pure = E.run(p.slice(cut + 1)).pop(), head = E.run(p.slice(0, cut)).pop();
    if (!eq(key(a.ref.sn), key(pure))) diff++;
    if (a.sn.code !== 'pending' || !eq(key(a.sn.lastGood), key(head))) leak++;
    if (a.ref.sn.code !== z.ref.sn.code || (a.ref.sn.s || 0) !== -(z.ref.sn.s || 0)) mir++;
  });
  ok('120 條隨機假走勢：參考段跟「只拿缺口後的棒從零算」完全相同，缺口前紀錄完全不受影響，上下對稱', !diff && !leak && !mir, `${diff}/${leak}/${mir}`);
}
// ── 十三、30l 必修項目 ──
G('十三、30l 必修項目的補充檢查');
{
  const Y = '2026-12-23', NOW = at('11:05'), y = h => at(h, Y), st = d => K.slotsOf(d, 'd1')[0].start, cl = d => at('13:30', d), k26 = st('2026-10-26'), k28 = st('2026-10-28'), k4 = st('2026-11-04');
  const PATH = [...LEAD(0.5), ...mk([99, 98, 98, ...Array(20).fill(104)], 0.5), ...LEAD(0.5), ...mk([112, 114], 0.5)];
  const make = f => { const o = feed('d1', PATH, y('13:30')); o.bars.delete(k28); o.lost = { [k28]: at('13:31', '2026-10-28') }; if (f) f(o); return o; };
  const card = (o, t, h) => C.build({ kind: 'stock', d1: o, h1: h || feed('h1', LEAD(0.5), at('11:00')) }, t || NOW), text = c => c.facts.join('\n'), dg = (f, t) => C.diagnose(make(f), t || NOW);
  const v1 = { c: 99, h: 111.5, l: 98.5, arr: cl('2026-10-26'), src: cl('2026-10-26') }, v2 = { ...v1, c: 111, arr: NOW }, both = (a, b) => o => o.bars.set(k26, [{ ...v1, ...a }, { ...v2, ...b }]);
  // 參考段長度
  ok('正常對照：缺口後 0、19、20 根不判斷，21、38、40 根才判斷；舊警戒都亮、主要價位都空白', [0, 19, 20, 21, 38, 40].every(n => { const o = make(), ks = [...o.bars.keys()].slice(20 + n); ks.forEach(k => { o.bars.delete(k); }); const t = n ? [...o.bars.keys()].pop() + 270 * 60000 : cl('2026-10-28') + 5 * 60000, x = C.diagnose(o, t); return C.isRisk(x.sn) && x.ref && x.ref.seq.length === n && (x.ref.sn.code !== 'pending') === (n >= 21); }));
  // 爭議 → 三種結局
  const q = dg(both({}, {}));
  ok('同級矛盾：警戒保留，記下哪一根、幾點開始有爭議，主要價位空白', C.isRisk(q.sn) && q.held.length === 1 && q.held[0].kind === 'dispute' && q.held[0].k === k26 && q.held[0].at === NOW && !card(make(both({}, {}))).good);
  ok('矛盾裡新的那筆被撤回：11:20 起恢復原警戒，不留爭議字樣', (f => dg(f, at('11:20') - 1).held.length === 1 && dg(f, at('11:20')).held.length === 0 && C.isRisk(dg(f, at('11:20')).sn) && dg(f, at('11:20')).done.length === 0)(both({}, { gone: at('11:20') })));
  const fixed = both({ gone: at('11:20') }, {}), c1 = card(make(fixed), at('11:25'));
  ok('矛盾裡原本那筆被撤回：11:20 標示更正，寫出原因和時間；更正以前回看仍是爭議中', c1.raw.d.done.length === 1 && /10\/26 跌破重要低點的警戒，已在 12\/24 11:20 更正/.test(text(c1)) && card(make(fixed), at('11:19')).risk && /爭議/.test(text(card(make(fixed), at('11:19')))), text(c1));
  { // 完整歷史：官方更正後真的沒有失守，才熄燈；理由留在展開層
    const o = feed('d1', [...LEAD(0.5), ...mk([99, 111, 112], 0.5)], y('13:30')), k = [...o.bars.keys()][18], b = o.bars.get(k), one = feed('d1', [...LEAD(0.5), ...mk([99, 100.2, 100.3], 0.5)], y('13:30'));
    ok('已依正常收盤修復的警戒，後來只更正別的數字，不會重新亮起', !C.isRisk(C.diagnose({ ...o, bars: new Map(o.bars).set(k, [b, { ...b, l: 98.4, rev: 1, arr: NOW }]) }, NOW).sn));
    one.bars.set(k, [one.bars.get(k), { c: 101, h: 101.5, l: 98.5, trusted: true, arr: NOW, src: NOW }]);
    const x = C.diagnose(one, NOW), z = card(one);
    ok('官方版本推翻原失守：前一毫秒亮；到手後熄燈、標示更正，展開層留下原因和時間', C.isRisk(C.diagnose(one, NOW - 1).sn) && !z.risk && x.done[0].fate.rule === 'void' && z.more.basis.d1.some(t => /11:05 更正/.test(t)), text(z));
  }
  { // 最新一根剛收完就被撤回：不能當成「等更新」把警戒吃掉
    const o = feed('d1', [...LEAD(0.5), ...mk([99], 0.5)], y('13:30')), k = st(Y); o.lag = 30; o.bars.get(k).gone = y('13:40');
    const x = C.diagnose(o, y('13:41')); ok('最新一根收棒 10 分鐘後被撤回：待核、警戒仍亮', x.sn.code === 'pending' && C.isRisk(x.sn));
  }
  // 補件
  const fill = (o, a) => o.bars.set(k28, { c: 98, h: 98.5, l: 97.5, arr: NOW, src: cl('2026-10-28'), ...a }), p = dg(fill);
  ok('補件：狀態停在補件以前，另附重算結果；重算結果跟整段準時到齊完全相同', p.sn.pending === 'backfill' && p.sn.lastGood.code === 'lost' && p.redo.seq.length === PATH.length && eq(key(p.redo.sn), key(E.run(PATH, { fixedA: 2 }).pop())));
  ok('補件說明寫出：哪一根、幾點得知、重算後哪一根依哪條規則結束', /12\/24 11:05 收到 10\/28 的資料/.test(text(card(make(fill)))) && /如果採用補件重算.*收 [\d.]+ 元那根.*確認反轉為下降.*收 [\d.]+ 元那根確認轉為上升/.test(card(make(fill)).more.basis.d1.join('\n')), text(card(make(fill))));
  const chk = o => { fill(o); o.checked = { [k28]: at('11:10') }; };
  ok('補件核對完成：方向改用重算結果，舊警戒仍不自動解除；核對以前回看不變', dg(chk, at('11:10') - 1).sn.pending === 'backfill' && dg(chk, at('11:10')).sn.code === 'est' && C.isRisk(dg(chk, at('11:10')).sn));
  ok('核對時間寫錯（早於到手、文字）：不算核對', [NOW - 1, '1', null].every(t => dg(o => { fill(o); o.checked = { [k28]: t }; }).sn.pending === 'backfill'));
  ok('補件後來又被撤回：回到補件以前的樣子', (x => x.held.length === 0 && x.sn.pending === 'gap' && x.sn.lastGood.code === 'lost' && x.ref !== null)(dg(o => fill(o, { gone: at('11:20') }), at('11:21'))));
  ok('補件只到盤中快照：不算補到，警戒照舊', (x => x.held.length === 0 && x.sn.pending === 'partial' && C.isRisk(x.sn))(dg(o => fill(o, { src: null }))));
  ok('最新一根只是晚一點到，之後的收盤照規則修復：正常解除，不當成補件', (o => { const k = st(Y); o.bars.get(k).arr = y('14:40'); const x = C.diagnose(o, NOW); return x.held.length === 0 && x.sn.code === 'est'; })(feed('d1', [...LEAD(0.5), ...mk([99, 111], 0.5)], y('13:30'))));
  // 第二個洞、60 分鐘
  const two = o => { o.bars.delete(k4); }, dead2 = o => { two(o); o.lost[k4] = at('14:00', '2026-11-04'); }, t2 = card(make(two)), t3 = card(make(dead2));
  ok('第二個洞未確認：先寫 11/4 又缺棒、暫停累積；確認後從 11/5 起從零計；兩種都保留缺口前警戒', /獨立參考｜11\/4 又缺棒，暫停累積/.test(text(t2)) && t2.risk && /從 11\/5 起，已累積 35 根/.test(text(t3)) && t3.risk, text(t2));
  {
    const h = f => { const o = feed('h1', PATH, at('11:00')), ks = [...o.bars.keys()], k = ks[20]; o.bars.delete(k); if (f) f(o, k, ks); return o; }, d = feed('d1', LEAD(0.5), y('13:30')), base = card(d), go = f => card(d, NOW, h(f));
    const a = go(), b = go((o, k) => { o.lost = { [k]: k + 4e6 }; }), z = go((o, k, ks) => { o.lost = { [k]: k + 4e6 }; o.bars.delete(ks[25]); }), e = go((o, k) => o.bars.set(k, { c: 98, h: 98.5, l: 97.5, arr: NOW, src: k + 36e5 }));
    ok('60 分鐘待核、另起參考、再缺一根、補件剛到：都寫先前失守未解，日線方向和主警戒不變', [a, b, z, e].every(c => c.chips.h1[0] === '待核，先前失守未解' && /60 分鐘資料待核，先前失守未解/.test(c.headline) && c.chips.d1[0] === base.chips.d1[0] && !c.risk && !c.pending));
    ok('60 分鐘展開層：再缺一根寫暫停累積，補件寫待核對', z.more.ref[0].lines.some(t => /又缺棒，暫停累積/.test(t)) && e.more.basis.h1.some(t => /補件已到，待核對/.test(t)));
    ok('60 分鐘待核、先前沒有失守：不多寫', card(d, NOW, (o => { o.bars.delete([...o.bars.keys()].pop()); return o; })(feed('h1', LEAD(0.5), at('11:00')))).chips.h1[0] === '待核');
  }
  { // 版本：正反序全查
    const run = (a, b, t) => [[a, b], [b, a]].map(v => { const d = feed('d1', [...LEAD(0.5), ...mk([99, 111], 0.5)], y('13:30')); d.bars.set(st(Y), v.map(o => ({ h: 111.5, l: 98.5, arr: y('13:30'), src: y('13:30'), ...o }))); return C.diagnose(d, t || NOW); });
    const all = (r, f) => r.every(f), conflict = x => x.sn.pending === 'conflict' && C.isRisk(x.sn), T = { trusted: true }, late = { c: 99, ...T, gone: y('14:00') };
    ok('撤回時間空值、省略、過早、無限大、文字、日期物件：都不算撤回', [null, undefined, y('13:29'), Infinity, NaN, String(NOW), new Date(0)].every(g => all(run({ c: 99, ...T, gone: g }, { c: 111, ...T }), conflict)));
    ok('真的撤回：前一毫秒矛盾，當下恢復；剛好等於到手時間也算撤回', all(run(late, { c: 111, ...T }, y('14:00') - 1), conflict) && all(run(late, { c: 111, ...T }, y('14:00')), x => x.sn.code === 'est') && all(run({ c: 99, ...T, gone: y('13:30') }, { c: 111, ...T }), x => x.sn.code === 'est'));
    ok('先比可信層級：非官方序號再大都輸；同為官方才比序號', [1, 1e6, 1000001, Number.MAX_SAFE_INTEGER].every(rev => all(run({ c: 99, ...T }, { c: 111, rev }), x => x.sn.code === 'lost')) && all(run({ c: 99, ...T }, { c: 111, ...T, rev: 1 }), x => x.sn.code === 'est'));
    ok('可信欄位不是 true：文字、數字 1、物件都不當成官方，也不能靠更正序號解警', ['true', 'false', 1, {}].every(tr => all(run({ c: 99 }, { c: 111, trusted: tr, rev: 5 }), conflict) && all(run({ c: 99, ...T }, { c: 111, trusted: tr, rev: 5 }), x => x.sn.code === 'lost')));
    ok('更正序號不合法（小數、負數、無限大、文字）：不採用', [1.5, -1, Infinity, '2'].every(rev => all(run({ c: 99, ...T }, { c: 111, ...T, rev }), conflict)));
  }
  { // 公司事件：首日、次日、較早
    const T = '2026-12-24', ev = { [T]: { prev: 101, ref: 90.9, known: at('09:00') } }, m = feed('m15', mk([91, 93], 0.5), at('11:00')); m.days = [T];
    const go = (a, b, c, days) => { const d = feed('d1', LEAD(0.5), y('13:30')), h = feed('h1', mk([91, 93], 0.5), at('11:00')); h.days = days || [T]; if (days) h.noTrade = Object.fromEntries(K.slotsOf(Y, 'h1').map(s => [s.start, s.end])); d.events = a; h.events = b; return C.build({ kind: 'stock', d1: d, h1: h, m15: { ...m, events: c } }, NOW); };
    const stop = c => c.pending && !c.good && !c.bad && !/已達這個價位/.test(JSON.stringify(c)), full = go(ev, ev, ev);
    ok('60 分鐘第一天就是事件日：任一邊漏記都停下；兩邊齊備界線 89.8', stop(go({}, ev, ev)) && stop(go(ev, {}, ev)) && full.bad.price === 89.8 && !full.bad.note);
    ok('60 分鐘前一天就開始：任一邊漏記一樣停下', stop(go({}, ev, ev, [Y, T])) && stop(go(ev, {}, ev, [Y, T])));
    const no15 = go(ev, ev, {}); ok('只有 15 分鐘漏記：15 分鐘停下，主卡一字不變', no15.more.m15 === null && eq([no15.headline, no15.facts, no15.good, no15.bad, no15.chips], [full.headline, full.facts, full.good, full.bad, full.chips]));
    const D = a => ({ days: a[0], events: a[1] }), e = (r) => ({ [Y]: { prev: 100, ref: r, known: 0 } }), cl2 = (a, b) => K.eventClash(D(a), D(b), NOW).size, L1 = ['2026-12-01', T];
    ok('較短週期開始以前的事件：它沒記是正常的；有記卻不同就是不一致；換邊結果相同', [[[L1, e(90)], [[T], {}], 0], [[L1, e(90)], [[T], e(95)], 1], [[L1, {}], [[T], e(95)], 1], [[[Y, T], e(90)], [[Y, T], {}], 0]].every(([a, b, n]) => cl2(a, b) === n && cl2(b, a) === n));
  }
  { // Yahoo 入口：原始值先驗
    const s = K.slotsOf('2026-10-28', 'd1')[0], jsonOf = (rows, ts) => ({ chart: { result: [{ meta: {}, timestamp: ts || rows.map((_, i) => (i ? s.end : s.start) / 1000), indicators: { quote: [{ high: rows.map(r => r[0]), low: rows.map(r => r[1]), close: rows.map(r => r[2]) }] } }] } });
    const via = (rows, cov, ts) => dg(o => { const b = K.parseYahoo(jsonOf(rows, ts), 'd1', NOW, cov).bars.get(k28); if (b) o.bars.set(k28, b); }), good = [98.5, 97.5, 98];
    const evil = [['98.5', 97.5, 98], [98.5, '97.5', 98], [98.5, 97.5, '98'], [[98.5], 97.5, 98], [true, 0.5, 1], [Infinity, 97.5, 98], [98.5, -1, 98], [98.5, 0, 98], [97.5, 98.5, 98], [98.5, 97.5, 98.6], [98.5, 97.5, 97.4], [1e9, 97.5, 98]];
    ok(`有涵蓋證明、原始值不合格（${evil.length} 種）：缺口都不接回，寫高低收不合理，警戒仍亮`, evil.every(r => (x => x.sn.pending === 'bad' && x.sn.lastGood.code === 'lost' && C.isRisk(x.sn))(via([r], s.end))));
    ok('尾盤那一筆不合格：不能跟正常的主棒併成合法數字；反過來也一樣', [[good, ['98', 98, 98]], [['98.5', 97.5, 98], [98, 98, 98]], [[97.5, 98.5, 98], [98.6, 98.6, 98.6]]].every(r => via(r, s.end).sn.pending === 'bad'));
    ok('時間是文字：那一筆不收', K.parseYahoo(jsonOf([good], [String(s.start / 1000)]), 'd1', NOW, s.end).bars.size === 0);
    ok('合法數值：沒有證明不接回；有證明才收下，並等核對；小數尾差照舊取到四位', via([good]).sn.pending === 'partial' && via([good], s.end).sn.pending === 'backfill' && K.parseYahoo(jsonOf([[98.30000305, 97.5, 98.30000305]]), 'd1', NOW, s.end).bars.get(k28).c === 98.3);
  }
  { // 隨機擾動：警戒只能因為新的收盤、或留下紀錄的更正而消失；回看不受之後的資料影響
    const r = rng(2024), pickOf = a => a[Math.floor(r() * a.length)]; let lost = 0, back = 0, held = 0, done = 0, off = 0;
    for (let k = 0; k < 150; k++) {
      const o = feed('d1', LEAD(0.5).concat(mk(Array.from({ length: 24 }, (_, i) => 99 + Math.round((r() - 0.5) * 16 + (i > 12 ? 6 : 0)) + 0.2), 0.5)), y('13:30')), ks = [...o.bars.keys()], T0 = at('09:00'); o.lost = {};
      for (let j = 0; j < 3; j++) {
        const i = 12 + Math.floor(r() * 30), kk = ks[i], b = o.bars.get(kk), t = T0 + Math.floor(r() * 100) * 60000, w = pickOf(['gone', 'conflict', 'fix', 'fill', 'fill']);
        if (!b || Array.isArray(b)) continue;
        if (w === 'gone') b.gone = t; else if (w === 'fill') { b.arr = t; if (r() < 0.5) o.lost[kk] = kk + 864e5; } else { const c = pickOf([96, 104, 112]); o.bars.set(kk, [b, { ...b, c, h: Math.max(b.h, c), l: Math.min(b.l, c), arr: t, src: t, rev: w === 'fix' ? 1 : undefined, gone: r() < 0.3 ? t + 6e5 : undefined }]); }
      }
      const ts = [...new Set([...o.bars.values()].flat().flatMap(b => [b.arr, b.gone]).filter(t => t >= T0))].sort((a, b) => a - b);
      for (const t of ts) {
        const a = C.diagnose(o, t - 1), z = C.diagnose(o, t);
        if (z.held.length) held++;
        if (z.done.length > 0) done++;
        if (C.isRisk(a.sn) && !C.isRisk(z.sn)) { off++; if (!z.done.some(h => h.doneAt === t)) lost++; }
        const cut = { ...o, bars: new Map([...o.bars].map(([q, v]) => [q, [].concat(v).filter(b => b.arr <= t).map(b => (b.gone > t ? { ...b, gone: undefined } : b))])) };
        if (!eq([key(C.diagnose(cut, t).sn), C.diagnose(cut, t).held.length], [key(z.sn), z.held.length])) back++;
      }
    }
    ok(`150 組隨機爭議、撤回、更正、補件：沒有一次警戒無聲消失（熄燈 ${off} 次，全部留有更正或解除紀錄）`, lost === 0 && held > 50 && done > 5, `${lost}/${held}/${done}`);
    ok('同一批：把之後才到的資料整個拿掉，當時的畫面完全相同', back === 0, `${back}`);
  }
}
// ── 十四、30n 必修項目 ──
G('十四、30n 必修項目的補充檢查');
{
  const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y), text = c => c.facts.join('\n'), whole = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.price, c.risk, c.more]);
  const PATH = [...LEAD(0.5), ...mk([99, 98, 98, ...Array(20).fill(104)], 0.5), ...LEAD(0.5), ...mk([112, 114], 0.5)];
  const make = f => { const o = feed('d1', PATH, y('13:30')), ks = [...o.bars.keys()]; o.a = ks[18]; o.b = ks[20]; o.bars.delete(o.b); o.lost = { [o.b]: o.b + 280 * 60000 }; f(o); return o; };
  const end = k => k + 270 * 60000, A = (o, c, m) => ({ c, h: Math.max(99.5, c + 0.5), l: 98.5, arr: end(o.a), src: end(o.a), ...m }), Bk = (o, t, m) => ({ c: 98, h: 98.5, l: 97.5, arr: at(t), src: end(o.b), ...m });
  const card = (o, h) => C.build({ kind: 'stock', d1: o, h1: feed('h1', LEAD(0.5), at('11:00')) }, at(h)), dg = (f, h) => C.diagnose(make(f), at(h));
  // 爭議和補件的先後順序全部排列：警戒身分、未核清單、依據、文字一起驗
  const orders = [];
  for (const c of ['11:05', '11:07', '11:10']) for (const f of ['11:04', '11:05', '11:07', '11:12', '11:15', '11:18']) for (const kind of ['bar', 'skip', 'badfirst']) orders.push([c, f, kind]);
  const wrong = orders.filter(([c, f, kind]) => {
    const o = make(o => {
      o.bars.set(o.a, [A(o, 99), A(o, 111, { arr: at(c), gone: at('11:15') })]);
      if (kind === 'skip') o.noTrade[o.b] = at(f); else o.bars.set(o.b, kind === 'bar' ? Bk(o, f) : [Bk(o, '11:01', { c: 1000 }), Bk(o, f, { rev: 1 })]);
    }), z = card(o, '11:20'), d = z.raw.d;
    return !(z.risk && z.pending && !z.good && !z.bad && d.held.length === 1 && d.held[0].k === o.a && d.held[0].kind === 'fill' && eq(d.held[0].marks.map(m => m.slot.start), [o.b]) && d.held[0].marks[0].at === at(f) && d.done.length === 0 && /補件已到，待核對：12\/24/.test(text(z)) && /10\/26 跌破重要低點的警戒先保留/.test(text(z)));
  });
  ok(`爭議、補件、壞棒更正、無成交確認交錯 ${orders.length} 種時間：都只剩同一輪 10/26 警戒、同一筆 10/28 未核補件，沒有任何結案`, wrong.length === 0, JSON.stringify(wrong.slice(0, 3)));
  {
    const f = o => { o.bars.set(o.a, [A(o, 99), A(o, 111, { arr: at('11:05'), gone: at('11:15') })]); o.bars.set(o.b, Bk(o, '11:10')); }, mid = card(make(f), '11:12');
    ok('爭議還沒結束、補件已到：兩件事都寫在主卡', /原失守資料有爭議/.test(text(mid)) && /補件已到，待核對：12\/24 11:10 收到 10\/28/.test(text(mid)), text(mid));
    // 官方改成 111，真的推翻 10/26；但 10/27 收 98 仍是失守，而且不能趁機被補件蓋掉
    const over = dg(o => { o.bars.set(o.a, [A(o, 99), A(o, 111, { trusted: true, arr: at('11:15') })]); o.bars.set(o.b, Bk(o, '11:10')); }, '11:20');
    ok('官方推翻 10/26 的同時有未核補件：10/26 標示更正，改由 10/27 那根接著亮警戒，補件仍不採用', over.done.length === 1 && over.done[0].fate.rule === 'void' && over.done[0].k !== over.held[0].k && K.ymdOf(over.held[0].k) === '2026-10-27' && over.sn.pending === 'backfill');
    const over2 = dg(o => { o.bars.set(o.a, [A(o, 99), A(o, 111, { trusted: true, arr: at('11:15') })]); o.bars.set(o.b, Bk(o, '11:10')); o.checked = { [o.b]: at('11:12') }; }, '11:20');
    ok('同上但補件先核對過：方向恢復，10/27 的警戒仍亮', over2.sn.code !== 'pending' && over2.held.length === 1 && K.ymdOf(over2.held[0].k) === '2026-10-27');
  }
  { // 核對綁定內容
    const f = (v, c) => o => { o.bars.set(o.b, [Bk(o, '11:10'), ...v(o)]); o.checked = { [o.b]: c }; }, rev = o => [Bk(o, '11:15', { c: 110, h: 111, rev: 1 })], N = at('11:12');
    ok('核對後改值：重開待核，寫明要重新核對；11:18 再核一次才恢復；11:14 回看不變', (g => dg(g, '11:14').sn.code === 'est' && dg(g, '11:15').sn.pending === 'backfill' && dg(g, '11:17').held[0].marks[0].again && dg(g, '11:18').sn.code !== 'pending' && C.isRisk(dg(g, '11:18').sn))(f(rev, [N, at('11:18')])) && /跟先前核對的內容不同，要重新核對/.test(text(card(make(f(rev, N)), '11:20'))));
    ok('核對後補件被撤回：退回補件以前；換成矛盾：待核，警戒都亮', (x => x.sn.pending === 'gap' && C.isRisk(x.sn))(dg(o => { o.bars.set(o.b, Bk(o, '11:10', { gone: at('11:15') })); o.checked = { [o.b]: N }; }, '11:16')) && (x => x.sn.code === 'pending' && C.isRisk(x.sn))(dg(f(o => [Bk(o, '11:15', { c: 97.8 })], N), '11:16')));
  }
  {
    const { inp, now } = D.build(D.SCENES.find(s => s.id === 'h1check')), c = C.build(inp, now), s = c.more.storyH1.map(e => e.text);
    ok('補件核對後：變化紀錄也寫舊警戒仍保留，不會另外寫成已解除', c.raw.h.held.length === 1 && s.some(v => /補件重算後達到解除條件，但舊警戒仍保留/.test(v)) && !s.some(v => /失守已解除/.test(v)), s.join('；'));
  }
  { // 無成交時槽
    const go = (nt, trade) => { const o = feed('d1', [...LEAD(0.5), ...mk([99, 111, 112], 0.5)], y('13:30')), [, b, c] = [...o.bars.keys()].slice(18); o.bars.get(b).arr = at('11:05'); if (trade) o.bars.get(c).arr = at('11:04'), o.bars.get(c).src = null; else o.bars.delete(c); o.noTrade[c] = nt; return C.diagnose(o, at('11:06')); };
    ok('後一格的無成交確認比補件早到才算數；同時或更晚到、或收棒前就確認，都不算', go(y('13:30')).held.length === 1 && go(at('11:05')).held.length === 0 && go(at('11:06')).held.length === 0 && go(y('13:29')).held.length === 0);
  }
  { // 主缺口補件與參考段
    const tail = v => { const o = feed('d1', [...PATH.slice(0, -2), ...mk(v, 0.5)], y('13:30')), k = [...o.bars.keys()][20]; o.lost = { [k]: end(k) + 600000 }; o.bars.set(k, { c: 98, h: 98.5, l: 97.5, arr: at('11:10'), src: end(k) }); return o; };
    const a = card(tail([99, 98]), '11:10'), b = card(tail([112, 114]), '11:10');
    ok('參考段失守紀錄：有失守才留一行，只在展開層；沒有失守就不寫', a.more.basis.d1.some(t => /補件前參考段 12\/22 曾失守，現暫停採用/.test(t)) && !/補件前參考段/.test(text(a)) && !/補件前參考段/.test(whole(b)));
  }
  { // 事件可知時間，兩個方向
    const ev = k => ({ [T]: { prev: 101, ref: 90.9, known: k } }), go = (a, b) => { const d = feed('d1', LEAD(0.5), y('13:30')), h = feed('h1', mk([91, 93], 0.5), at('11:00')); h.days = [T]; d.events = a; h.events = b; return C.build({ kind: 'stock', d1: d, h1: h }, at('11:05')); }, k = at('09:00');
    ok('任一邊的公告 11:05 還不知道、空白、文字：都待核；剛好 11:05 才知道就可用', [at('11:05') + 1, null, undefined, '1', NaN].every(v => [go(ev(k), ev(v)), go(ev(v), ev(k))].every(c => c.pending && !c.bad)) && [go(ev(k), ev(at('11:05'))), go(ev(at('11:05')), ev(k))].every(c => c.bad.price === 89.8));
    ok('60 分鐘端拿掉未來才知道的事件，整張卡逐字相同', whole(go(ev(k), {})) === whole(go(ev(k), ev(at('11:15')))));
  }
  { // Yahoo 時間欄
    const s = K.slotsOf(T, 'h1').pop(), js = ts => ({ chart: { result: [{ meta: {}, timestamp: ts, indicators: { quote: [{ high: [99.5, 101], low: [98.5, 101], close: [99, 101] }] } }] } }), N = at('13:30'), a = s.start / 1000, b = s.end / 1000;
    ok('時間欄型別或範圍不對：整批標記，不丟例外，也不能當終值', [String(b), 1e14, null, undefined, NaN, Infinity, -b, b + 0.5, 0, {}, true].every(t => { const r = K.parseYahoo(js([a, t]), 'h1', N, N); return r.odd === 1 && [...r.bars.values()].every(v => v.odd); }) && K.parseYahoo(js([a, b]), 'h1', N, N).odd === 0);
    const o = feed('h1', LEAD(0.5).concat(mk([101], 0.5)), N), good = o.bars.get(s.start), bad = K.parseYahoo(js([a, 'x']), 'h1', N, N).bars.get(s.start);
    ok('同一格原本已有可信版本：異常批次不影響它', C.diagnose({ ...o, bars: new Map(o.bars).set(s.start, [good, bad]) }, N).sn.code === 'est');
    const c = C.build({ kind: 'stock', d1: feed('d1', LEAD(0.5), y('13:30')), h1: { ...o, bars: new Map(o.bars).set(s.start, bad) } }, N + 60000);
    ok('異常批次：60 分鐘待核，展開層寫出原因', c.chips.h1[0] === '待核' && c.more.basis.h1.some(t => /時間無法辨識，整批先不採用/.test(t)), c.more.basis.h1[0]);
  }
  { // 隨機交錯：每一輪警戒逐一認人。出題的人自己知道哪幾筆是補件，所以可以獨立算出「完全不用補件」的答案
    const r = rng(777), pickOf = a => a[Math.floor(r() * a.length)], T0 = at('09:00'); let gone = 0, base = 0, back = 0, risky = 0, closed = 0, open = 0;
    const ids = x => { const q = x.sn.code === 'pending' ? x.sn.lastGood : x.sn, v = new Set((x.held || []).map(h => h.k)); if (q) { if (['lost', 'crash', 'reclaimed'].includes(q.code) && q.s > 0) v.add(x.seq[q.t0].start); q.risks.filter(z => z.s > 0).forEach(z => v.add(x.seq[z.t0].start)); } return v; };
    for (let n = 0; n < 200; n++) {
      const o = feed('d1', LEAD(0.5).concat(mk([...Array.from({ length: 28 }, (_, i) => 99 + Math.round((r() - 0.5) * 14 + (i > 12 ? 8 : 0)) + 0.2)], 0.5)), y('13:30')), ks = [...o.bars.keys()], fills = []; o.lost = {}; o.checked = {};
      for (let j = 0; j < 4; j++) {
        const k = ks[14 + Math.floor(r() * 30)], b = o.bars.get(k), t = T0 + Math.floor(r() * 60) * 60000, w = pickOf(['gone', 'conflict', 'conflict', 'fix', 'fill', 'fill', 'skip']);
        if (!b || Array.isArray(b) || b.arr >= T0) continue;
        if (w === 'fill') { b.arr = t; fills.push(k); if (r() < 0.5) o.checked[k] = t + Math.floor(r() * 40) * 60000; }
        else if (w === 'skip') { o.bars.delete(k); o.noTrade[k] = t; fills.push(k); }
        else if (w === 'gone') o.bars.set(k, [{ ...b, gone: t }, { ...b, arr: t + 3e5 * Math.floor(r() * 6) }]);
        else { const c = pickOf([96, 104, 112]); o.bars.set(k, [b, { ...b, c, h: Math.max(b.h, c), l: Math.min(b.l, c), arr: t, src: t, rev: w === 'fix' ? 1 : undefined, gone: r() < 0.6 ? t + 3e5 * Math.floor(1 + r() * 8) : undefined }]); }
      }
      const pure = { ...o, checked: {}, bars: new Map([...o.bars].filter(([k]) => !fills.includes(k))), noTrade: Object.fromEntries(Object.entries(o.noTrade).filter(([k]) => !fills.includes(+k))) };
      const ts = [...new Set([...o.bars.values()].flat().flatMap(b => [b.arr, b.gone]).concat(Object.values(o.noTrade), Object.values(o.checked)).filter(t => t >= T0))].sort((a, b) => a - b);
      for (const t of ts) {
        const a = C.diagnose(o, t - 1), z = C.diagnose(o, t), ia = ids(a), iz = ids(z), ip = ids(C.diagnose(pure, t));
        if (iz.size) risky++; if (z.held.length) open++;
        ia.forEach(k => { if (!iz.has(k)) { closed++; if (!z.done.some(h => h.k === k && h.doneAt === t)) gone++; } });
        ip.forEach(k => { if (!iz.has(k)) base++; });    // 不用補件時還亮著的，一定也要亮著
        if (z.held.some(h => h.kind === 'fill' && !h.checked) !== (z.sn.pending === 'backfill')) base++;
        const cutd = { ...o, checked: Object.fromEntries(Object.entries(o.checked).filter(([, v]) => v <= t)), noTrade: Object.fromEntries(Object.entries(o.noTrade).filter(([, v]) => v <= t)), bars: new Map([...o.bars].map(([k, v]) => [k, [].concat(v).filter(b => b.arr <= t).map(b => (b.gone > t ? { ...b, gone: undefined } : b))])) };
        if (whole(C.build({ kind: 'stock', d1: cutd, h1: feed('h1', LEAD(0.5), at('09:00')) }, t)) !== whole(C.build({ kind: 'stock', d1: o, h1: feed('h1', LEAD(0.5), at('09:00')) }, t))) back++;
      }
    }
    ok(`200 組隨機交錯：每一輪警戒消失時都有它自己的結案紀錄（結案 ${closed} 輪，保留中 ${open} 次）`, gone === 0 && closed > 10 && open > 50, `${gone}/${closed}/${open}`);
    ok(`同一批：完全不用補件時仍亮著的警戒，一輪都沒有少（核對 ${risky} 個時刻）`, base === 0 && risky > 200, `${base}/${risky}`);
    ok('同一批：把之後才到的資料、撤回、確認、核對全部拿掉，當時整張卡逐字相同', back === 0, `${back}`);
  }
}
// ── 十五、30p 必修項目 ──
G('十五、30p 必修項目的補充檢查');
{
  const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y), NOW = at('11:05'), whole = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.price, c.tone, c.risk, c.more]);
  const lit = x => C.isRisk(x.sn), basis = x => C.build({ kind: 'stock', d1: feed('d1', LEAD(0.5), y('13:30')), h1: x }, NOW).more.basis.h1.join();
  { // 最新一根先收過不能採用的終值
    const E0 = y('13:30'), v = (c, m) => ({ c, h: c + 0.5, l: c - 0.5, arr: E0, src: E0, ...m }), t = at('11:00');
    const go = (first, then, more) => { const o = feed('d1', LEAD(0.5).concat(mk([99, 111], 0.5)), E0), k = [...o.bars.keys()].pop(); o.bars.set(k, first.concat(then || v(111, { arr: t, rev: 1 }))); if (more) more(o, k); return [C.diagnose(o, t - 1), C.diagnose(o, t), C.diagnose({ ...o, checked: { [k]: t } }, t)]; };
    const kept = ([a, b, c]) => lit(a) && b.sn.pending === 'backfill' && lit(b) && !b.done.length && c.sn.code !== 'pending' && lit(c);
    const kinds = { 高低收不合理: [{ ...v(111), c: 1000 }], 互相矛盾: [v(111), v(98)], 涵蓋時間晚於收到時間: [v(98, { src: E0 + 60000 })], 整批時間無法辨識: [v(98, { odd: true })], 有一筆對不到時槽: [v(98, { odd: 'slot' })], 壞終值後來撤回: [{ ...v(111), c: 1000, gone: t - 6e5 }] };
    ok(`先收過不能採用的終值（${Object.keys(kinds).join('、')}）：第一個可信答案要核對，核對後舊警戒仍亮`, Object.values(kinds).every(f => kept(go(f))), Object.entries(kinds).filter(([, f]) => !kept(go(f))).map(([n]) => n).join());
    ok('先是有成交和無成交矛盾，後來撤回成交：無成交的確認也要核對', kept(go([v(98, { gone: t })], [], (o, k) => { o.noTrade[k] = E0; })));
    const free = f => { const [a, b] = go(f); return lit(a) && b.sn.code === 'est' && !lit(b); };
    ok('對照：沒有回覆、還沒收完的片段、盤中片段的時間有問題：都照一般的首次更新', free([]) && free([v(98, { src: null })]) && free([v(98, { arr: y('11:00'), src: y('11:00') })]) && free([v(98, { arr: y('11:00'), src: y('11:01') })]) && free([v(98, { arr: y('11:00'), src: y('11:00'), odd: true })]));
    const [, p] = go([{ ...v(111), c: 1000 }], [v(111, { arr: t, rev: 1 }), v(99, { arr: t, trusted: true })]);
    ok('同時收到兩個版本、官方核實過的優先：仍要核對', p.sn.pending === 'backfill' && lit(p));
  }
  { // 公告晚到
    const ev = k => ({ [T]: { prev: 101, ref: 90.9, known: k } }), H = (cs, e) => { const h = feed('h1', LEAD(0.5).concat(mk(cs, 0.5)), at('11:00')); h.events = e; return h; };
    // 日線 12/23 和 60 分鐘 12/23 尾棒都收 101，今天兩根 60 分棒收 cs
    const see = (cs, a, b, h) => { const d = feed('d1', LEAD(0.5), y('13:30')); d.events = a; return C.build({ kind: 'stock', d1: d, h1: H(cs, b) }, at(h)).raw.h; };
    const e = ev(at('10:30')), a = see([91, 93], e, e, '10:05'), b = see([91, 93], e, e, '10:30');
    ok('公告 10:30 才知道，10:00 那根已照舊尺度判失守：到齊後熄燈，留一筆結案，寫明是公告造成', lit(a) && !lit(b) && b.done.length === 1 && b.done[0].fate.rule === 'void' && b.done[0].doneAt === at('10:30'), JSON.stringify([lit(a), lit(b), b.done.length]));
    ok('結案那一行寫除權息公告到齊，不說資料更正', /12\/24 的除權息公告這時才到齊，原失守不成立/.test(basis(H([91, 93], e)).replace(/.*/, x => C.build({ kind: 'stock', d1: Object.assign(feed('d1', LEAD(0.5), y('13:30')), { events: e }), h1: H([91, 93], e) }, NOW).more.basis.h1.join())));
    const one = see([91, 93], ev(at('10:20')), e, '10:25'), w = C.build({ kind: 'stock', d1: Object.assign(feed('d1', LEAD(0.5), y('13:30')), { events: ev(at('10:20')) }), h1: H([91, 93], e) }, at('10:25'));
    ok('只有一邊先收到公告：兩邊待核，10:00 那根的警戒不能無聲消失', one.sn.code === 'pending' && lit(one) && one.held.length === 1 && w.more.basis.h1.some(x => /10:20 才收到 12\/24 的除權息公告，價格尺度要重新核對，仍待核/.test(x)), w.more.basis.h1.join());
    const real = see([88, 88.5], e, e, '10:30'); ok('換算後仍然跌破：警戒繼續亮，不結案', lit(real) && !real.done.length && real.sn.code !== 'pending');
    const early = see([91, 93], ev(at('09:00')), ev(at('09:00')), '11:05'); ok('對照：開盤前就知道的公告，不產生任何保留或結案紀錄', !lit(early) && !early.done.length && !early.held.length);
    const none = K.eventClash({ days: [Y, T], events: e }, { days: [Y, T], events: {} }, at('10:29')).size, some = K.eventClash({ days: [Y, T], events: e }, { days: [Y, T], events: {} }, at('10:30')).size;
    ok('兩邊比對：還不知道的公告當成沒有，剛好知道的那一刻才開始比', none === 0 && some === 1);
  }
  { // 對不到時槽的時間
    const px = (tf, rows, src) => K.parseYahoo({ chart: { result: [{ meta: {}, timestamp: rows, indicators: { quote: [{ high: rows.map(() => 101), low: rows.map(() => 99), close: rows.map(() => 100) }] } }] } }, tf, src + 60000, src);
    const slots = K.slotsOf(T, 'h1'), main = slots.map(s => s.start / 1000), marked = (r, tf) => [...r.bars].filter(([, b]) => [].concat(b).some(v => v.odd === 'slot')).map(([k]) => K.hm(k)).join();
    const on = (h, sec) => marked(px('h1', [...main, at(h) / 1000 + sec], at('13:30')));
    ok('隔離範圍：13:29:59、13:30:01、14:00 影響尾棒；08:59:59 影響第一根；10:59:59 影響前後兩根；10:20 只影響 10 點那根', on('13:30', -1) === '13:00' && on('13:30', 1) === '13:00' && on('14:00', 0) === '13:00' && on('09:00', -1) === '09:00' && on('11:00', -1) === '10:00,11:00' && on('10:20', 0) === '10:00', [on('13:30', -1), on('13:30', 1), on('14:00', 0), on('09:00', -1), on('11:00', -1), on('10:20', 0)].join('｜'));
    const live = px('h1', [...main.slice(0, 3), at('11:01') / 1000 + 45], at('11:00')); ok('盤中快照落在還沒收完的那一根：不影響前面已收完的棒', marked(live) === '' && K.isFinal(live.bars.get(slots[1].start), slots[1]) && live.off === 1);
    const only = px('h1', [...main.slice(0, 4), at('13:30') / 1000 + 1], at('13:30')); ok('只有對不到時槽的那筆、沒有主筆：寫成時間對不到，不說成完全沒資料', only.bars.get(slots[4].start).odd === 'slot');
    const day = px('d1', [at('09:00') / 1000, at('13:30') / 1000 + 1], at('13:30')); ok('日線尾端差一秒：同樣隔離', marked(day) === '09:00');
    const o = feed('h1', LEAD(0.5).concat(mk([101], 0.5)), at('13:30')); o.bars.set(slots[4].start, { ...o.bars.get(slots[4].start), odd: 'slot' });
    const c = C.build({ kind: 'stock', d1: feed('d1', LEAD(0.5), y('13:30')), h1: o }, at('13:31')); ok('展開層寫出原因', c.more.basis.h1.some(t => /時間對不到這根 K 棒，可能少了收盤/.test(t)), c.more.basis.h1[0]);
  }
  { // 隨機：最新幾根先壞後好、公告隨機晚到。未來的東西全部拿掉，當時整張卡要逐字相同；警戒消失一定有自己的結案紀錄
    const r = rng(3030), pickOf = a => a[Math.floor(r() * a.length)], T0 = at('09:00'), late = () => T0 + Math.floor(r() * 24) * 5 * 60000;
    const ids = x => { const q = x.sn.code === 'pending' ? x.sn.lastGood : x.sn, v = new Set((x.held || []).map(h => h.k)); if (q) { if (['lost', 'crash', 'reclaimed'].includes(q.code) && q.s > 0) v.add(x.seq[q.t0].start); q.risks.filter(z => z.s > 0).forEach(z => v.add(x.seq[z.t0].start)); } return v; };
    let back = 0, gone = 0, closed = 0, hurt = 0, lost = 0, ts = 0, wrong = 0, sure = 0, order = 0, pairs = 0;
    for (let n = 0; n < 200; n++) {
      const mkO = (tf, until) => {
        const o = feed(tf, LEAD(0.5).concat(mk(Array.from({ length: 6 }, () => 100 + Math.round((r() - 0.5) * 16) + 0.2), 0.5)), until), ks = [...o.bars.keys()]; o.checked = {};
        ks.slice(-3).forEach(k => {
          const b = o.bars.get(k), t = Math.max(late(), b.arr + 60000), w = pickOf(['', '', 'bad', 'two', 'odd', 'part', 'none']);
          if (!w) return;
          const first = { bad: [{ ...b, c: 1000 }], two: [b, { ...b, c: b.l }], odd: [{ ...b, odd: pickOf([true, 'slot']) }], part: [{ ...b, src: null }], none: [] }[w];
          o.bars.set(k, first.concat({ ...b, arr: t, rev: 1 })); if (r() < 0.4) o.checked[k] = t + 6e5;
        });
        return o;
      };
      const d = mkO('d1', y('13:30')), h = mkO('h1', at('11:00')), evs = {};
      // 60 分鐘的昨日收盤跟日線一致，公告的前收才有機會兩邊都對得上；另外三成故意給對不上的前收
      { const dk = [...d.bars.keys()].pop(), hk = [...h.bars.keys()].filter(k => K.ymdOf(k) === Y).pop(), c = [].concat(d.bars.get(dk)).pop().c; h.bars.set(hk, { ...[].concat(h.bars.get(hk)).pop(), c, h: c + 0.5, l: c - 0.5, arr: y('13:30'), rev: undefined }); delete h.checked[hk]; }
      if (r() < 0.7) { const day = pickOf([Y, T]), prevK = [...d.bars.keys()].filter(k => K.ymdOf(k) < day).pop(), p = [].concat(d.bars.get(prevK)).pop().c; evs[day] = { prev: r() < 0.3 ? p + 1 : p, ref: Math.round(p * 90) / 100 }; }
      [d, h].forEach(o => { o.events = Object.fromEntries(Object.entries(evs).filter(() => r() < 0.9).map(([k, e]) => [k, { ...e, known: late() }])); });
      const cut = (o, t) => ({ ...o, events: Object.fromEntries(Object.entries(o.events).filter(([, e]) => e.known <= t)), checked: Object.fromEntries(Object.entries(o.checked).filter(([, v]) => v <= t)), bars: new Map([...o.bars].map(([k, v]) => [k, [].concat(v).filter(b => b.arr <= t)]).filter(([, v]) => v.length)) });
      const times = [...new Set([d, h].flatMap(o => [...o.bars.values()].flat().map(b => b.arr).concat(Object.values(o.checked), Object.values(o.events).map(e => e.known))).filter(t => t >= T0))].sort((a, b) => a - b);
      for (const t of times) {
        const a = C.build({ kind: 'stock', d1: d, h1: h }, t - 1), z = C.build({ kind: 'stock', d1: d, h1: h }, t); ts++;
        if (whole(z) !== whole(C.build({ kind: 'stock', d1: cut(d, t), h1: cut(h, t) }, t))) back++;
        ['d', 'h'].forEach(q => {
          const o = q === 'd' ? d : h, ia = ids(a.raw[q]), iz = ids(z.raw[q]);
          ia.forEach(k => { if (iz.has(k)) return; closed++;
            // 沒有任何疑問的新收盤本來就能解除；其他時候都要有同一輪、同一刻的結案紀錄
            const clean = [...o.bars].some(([, v]) => [].concat(v).length === 1 && [].concat(v)[0].arr === t) || [...o.bars].some(([, v]) => [].concat(v).length === 2 && [].concat(v)[1].arr === t && [].concat(v)[0].src == null) || [...o.bars].some(([, v]) => Array.isArray(v) && v.length === 1 && v[0].arr === t);
            if (z.raw[q].done.some(x => x.k === k && x.doneAt === t)) lost++; else if (!clean) gone++; });
          // 有結案，就一定要有可信的計算真的走過那一輪；換算停住以後的棒不算數
          z.raw[q].done.filter(x => x.doneAt === t).forEach(x => { sure++; if (!(z.raw[q].last && z.raw[q].last.start >= x.k)) wrong++; });
          // 沒採用的補件，一定比它保留的那一輪警戒晚：所以公告跟未採用補件同一格時，公告不可能是那一輪的結案原因
          z.raw[q].held.filter(x => x.kind === 'fill' && !x.checked).forEach(x => x.marks.forEach(m => { pairs++; if (m.slot.start <= x.k) order++; }));
          if (z.raw[q].sn.pending === 'backfill') hurt++;
        });
      }
    }
    ok(`200 組隨機「先壞後好」加公告晚到（${ts} 個時刻，待核補件 ${hurt} 次）：拿掉未來的資料，整張卡逐字相同`, back === 0 && hurt > 50, `${back}/${hurt}`);
    ok(`同一批：每一筆結案（${sure} 筆），可信計算都真的算到了那一輪`, wrong === 0 && sure > 5, `${wrong}/${sure}`);
    ok(`同一批：未採用的補件都晚於它保留的那一輪警戒（${pairs} 組）`, order === 0 && pairs > 50, `${order}/${pairs}`);
    ok(`同一批：警戒消失 ${closed} 輪，除了乾淨的新收盤，都有自己的結案紀錄（${lost} 筆）`, gone === 0 && lost > 5, `${gone}/${closed}/${lost}`);
  }
}
// ── 十六、30r 必修項目 ──
G('十六、30r 必修項目的補充檢查');
{
  const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y), lit = x => C.isRisk(x.sn), whole = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.price, c.tone, c.risk, c.more]);
  const v = (c, t, m) => ({ c, h: c + 0.5, l: c - 0.5, arr: t, src: t, ...m });
  { // 公告換算無效
    const day = (prev, ref, more) => { const d = feed('d1', LEAD(0.5).concat(mk([91], 0.5)), y('13:30')), h = feed('h1', LEAD(0.5), at('09:00')); d.events = h.events = { [Y]: { prev, ref, known: at('11:05') } }; if (more) more(d); return [at('11:04'), at('11:05')].map(t => C.build({ kind: 'stock', d1: d, h1: h }, t)); };
    const [a, b] = day(102, 91.8), [, g] = day(101, 90.9);
    ok('日線，昨天的公告今天才到、前收對不上：主卡警戒仍亮、待核、不結案，寫出原因', a.risk && b.risk && b.pending && !b.raw.d.done.length && !/原失守不成立/.test(whole(b)) && b.facts.some(t => /仍保留/.test(t)) && /公告的前收盤價跟手上的收盤對不上/.test(b.more.basis.d1.join()), b.facts.join());
    ok('對照，前收對得上：結案一筆，寫公告到齊', !g.risk && g.raw.d.done.length === 1 && /除權息公告這時才到齊，原失守不成立/.test(g.facts.join()), g.facts.join());
    const [, f] = day(102, 91.8, d => { const k = [...d.bars.keys()][17]; d.bars.set(k, [d.bars.get(k), v(102, at('11:05'), { l: 100.5, trusted: true })]); });
    ok('昨收後來被官方更正成 102、跟公告對得上：可以結案', !f.risk && f.raw.d.done.length === 1, f.facts.join());
  }
  { // 換算無效又有補件：假設重算算不到那一輪時，不可以寫「原失守不成立」
    const o = feed('d1', LEAD(0.5).concat(mk([99, 98, 98], 0.5)), y('13:30')), ks = [...o.bars.keys()], k = ks[19], e = b => K.slotsOf(K.ymdOf(b), 'd1')[0].end;
    o.lost = { [k]: e(k) + 60000 }; o.bars.set(k, v(98, at('11:05'), { src: e(k) })); o.events = { [K.ymdOf(ks[18])]: { prev: 150, ref: 140, known: at('11:05') } };
    const h = feed('h1', LEAD(0.5), at('09:00')); h.events = o.events; const c = C.build({ kind: 'stock', d1: o, h1: h }, at('11:06'));
    ok('補件和無效公告同時到：警戒亮、不結案，也不說原失守不成立', c.risk && !c.raw.d.done.length && !/原失守不成立/.test(whole(c)), c.facts.join());
  }
  { // 公告跟未採用的補件在同一格
    const go = (known, ref, checked) => { const d = feed('d1', LEAD(0.5), y('13:30')), h = feed('h1', LEAD(0.5).concat(mk([99, 112, 113], 0.5)), at('11:00')), ks = [...h.bars.keys()], k = ks[19], b = h.bars.get(k); h.bars.set(k, [{ ...b, c: 1000 }, { ...b, rev: 1, arr: at('10:30') }]); if (checked) h.checked = { [k]: at('10:50') };
      d.events = h.events = { [T]: { prev: 99, ref, known: at(known) } }; return [h, k, t => C.build({ kind: 'stock', d1: d, h1: h }, at(t)).raw.h]; };
    const good = known => { const [h, k, see] = go(known, 90), a = see('10:29'), b = see('10:45'), c = go(known, 90, true)[2]('10:55'); return K.revisions(h, at('10:45')).filter(m => m.slot.start === k).map(m => m.kind).sort().join() .includes('event') && lit(a) && lit(b) && b.sn.pending === 'backfill' && !b.done.length && b.held[0].kind === 'fill' && lit(c) && !c.done.length; };
    ok('公告和未採用補件同一格（公告早到、同時到、晚到）：保留原因是補件待核，公告不會變成結案原因，核對後警戒仍亮', ['10:20', '10:30', '10:40'].every(good), ['10:20', '10:30', '10:40'].map(t => good(t)).join());
  }
  { // 異常留痕
    const s = K.slotsOf(T, 'h1').pop(), js = rows => ({ chart: { result: [{ meta: {}, timestamp: rows.map(r => r[0]), indicators: { quote: [{ high: rows.map(r => r[1]), low: rows.map(r => r[1]), close: rows.map(r => r[1]) }] } }] } }), p = (rows, src, rg) => K.parseYahoo(js(rows), 'h1', at('13:31'), src || at('13:30'), rg), a = s.start / 1000, z = s.end / 1000;
    const r = p([[a, null], [z + 1, 111]]); ok('「沒有可用終值」和「收到有疑問的資料」同時記下', r.nulls.includes(s.start) && r.bars.get(s.start).odd === 'slot' && r.bars.get(s.start).hole === true);
    ok('正常空回、來源沒說收完：都不留疑問', p([[a, null]]).bars.size === 0 && p([[a, null], [z, null]]).bars.size === 0 && p([[z, 111]], at('13:10')).bars.size === 0 && p([[a, null]]).doubt === null);
    ok('整批異常、尾格又是空值或只有撮合：不靠請求範圍，這一格自己也留痕', [[[a, null], ['x', 111]], [[z, 111], ['x', 111]]].every(w => { const b = p(w).bars.get(s.start); return b && b.odd === true && b.hole === true; }));
    const only = p([[z, 111]]); ok('只有收盤撮合、沒有主筆：留下「只有部分價格」', only.bars.get(s.start).odd === 'part');
    const base = more => { const o = feed('h1', LEAD(0.5).concat(mk([99, 111], 0.5)), at('13:30')); o.bars.set(s.start, v(111, at('13:35'))); return Object.assign(o, more); }, see = (o, t) => C.diagnose(o, at(t)), D = (from, to, arr = '13:31', src = '13:30') => ({ from, to, arr: at(arr), src: at(src) });
    const kept = o => { const x = see(o, '13:32'), w = see(o, '13:36'); return x.sn.pending === 'stamp' && lit(x) && w.sn.pending === 'backfill' && lit(w); }, free = o => { const w = see(o, '13:36'); return w.sn.code === 'est' && !lit(w); };
    ok('整批異常、定不出是哪一根：請求範圍蓋到尾格、或沒寫範圍，補正後要核對', [D(s.start, s.end), D(at('09:00'), s.end), D(null, null)].every(d => kept(base({ doubts: [d] }))));
    ok('對照：範圍在別的時段、來源沒說收完、異常在可信答案之後才到：照一般首次更新', [D(at('09:00'), at('12:00')), D(null, null, '13:31', '13:10'), D(null, null, '13:36')].every(d => free(base({ doubts: [d] }))));
    const cut = base({ doubts: [D(null, null, '13:33')] }); ok('還沒收到的整批異常，不影響當下', JSON.stringify(see(cut, '13:32').sn) === JSON.stringify(see(base(), '13:32').sn));
    const nt = base({ noTrade: { [s.start]: at('13:35') } }); nt.bars.set(s.start, r.bars.get(s.start)); const q = see(nt, '13:36'); ok('異常留痕之後才確認整根無成交：不算「有成交又無成交」的矛盾，但要核對', q.sn.pending === 'backfill' && lit(q), q.sn.pending);
    const lo = base({ lost: { [s.start]: at('13:40') } }); lo.bars.set(s.start, r.bars.get(s.start)); ok('只有異常留痕、後來確認永久補不到：照缺棒處理，可以另起參考段，原警戒仍亮', see(lo, '13:39').ref === null && see(lo, '13:41').ref !== null && lit(see(lo, '13:41')));
  }
}
// ── 十七、不碰正式環境 ──
G('十七、候選程式的隔離');
{
  const fs = require('fs'), path = require('path'), src = fs.readdirSync(__dirname).filter(f => /\.(js|html)$/.test(f) && f !== 'test.js').map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  ok('沒有連線、通知、讀寫持倉或瀏覽器儲存的程式', !/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|Notification|localStorage|sessionStorage|telegram|warKey|workers\.dev/i.test(src));
  const root = path.join(__dirname, '..'), refs = ['index.html', 'holdings.html', 'swing.html', 'picks.html', 'daytrade.html', 'war.js', 'worker.js', 'data.js'].filter(f => /trend\//.test(fs.readFileSync(path.join(root, f), 'utf8')));
  ok('正式頁面和 Worker 都沒有引用這個資料夾', refs.length === 0, refs.join());
}
console.log(`\n通過 ${pass} 項，失敗 ${fail} 項`);
process.exit(fail ? 1 : 0);
