/*
 * 多週期趨勢診斷：假資料功能測試。執行：node trend/test.js
 * 全部用假 K 棒，不連網、不碰真實行情、不算報酬、不是回測。
 */
'use strict';
const E = require('./engine.js'), K = require('./bars.js'), C = require('./card.js'), D = require('./demo.js');
const { CASES, LEAD, mk, flip } = require('./cases.js');
let pass = 0, fail = 0, group = '';
const G = n => { group = n; console.log('\n【' + n + '】'); };
const ok = (name, v, info) => { if (v) { pass++; if (!ok.quiet) console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info ? '　' + info : '')); } };
const U = E.toU, eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rng = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

// ── 一、30e 十個假例與四組邊界 ──
G('一、十個假例與四組邊界（波幅固定 A＝2）');
const runCase = k => E.run(k.lead.concat(k.bars), { fixedA: 2 }).slice(k.lead.length);
function checkEnd(z, e) {
  return Object.entries(e).every(([f, v]) => f === 'risk' ? (z.risks.length > 0) === v : ['PL', 'H', 'd'].includes(f) ? z[f] === U(v) : z[f] === v);
}
for (const k of CASES) {
  const r = runCase(k), codes = r.map(x => x.code);
  ok(`${k.id} ${k.name}：${k.say}`, (!k.want || eq(codes, k.want)) && (!k.at || Object.entries(k.at).every(([i, v]) => codes[i] === v)) && checkEnd(r[r.length - 1], k.end), codes.slice(-9).join());
}
{ // 例 9：只缺日線
  const sc = D.SCENES.find(s => s.id === 'nodaily'), { inp, now } = D.build(sc), c = C.build(inp, now);
  ok('例9 缺日線：日線待核、不給主方向，60 分鐘仍可列出', c.chips.d1[0] === '待核' && !c.good && !c.bad && c.headline.includes('先不給主方向') && c.facts.length > 0);
  const { inp: i2, now: n2 } = D.build({ ...sc, drop: null, ex: { back: 2, unknown: true, prev: 1, ref: 1 } }), c2 = C.build(i2, n2);
  ok('例9 補充：共用的價格尺度不明時，日線和 60 分鐘都待核', c2.chips.d1[0] === '待核' && c2.chips.h1[0] === '待核');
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
  for (const k of CASES.filter(k => !k.bars.some(b => b.adj))) {
    const a = E.run(k.lead.concat(k.bars), { fixedA: 2 }), b = E.run(flip(k.lead.concat(k.bars)), { fixedA: 2 });
    if (!a.every((x, i) => x.code === b[i].code && (x.s || 0) === -(b[i].s || 0) && x.just === b[i].just)) { bad++; console.log('    ', k.id); }
  }
  ok('十例與四組邊界全部顛倒後，結論剛好相反', bad === 0);
  bad = 0;
  paths.forEach(p => { const a = E.run(p), b = E.run(flip(p)); if (!a.every((x, i) => x.code === b[i].code && (x.s || 0) === -(b[i].s || 0) && x.just === b[i].just && (x.PL == null || x.PL === U(200) - b[i].PL))) bad++; });
  ok(`${RAND} 條隨機假走勢顛倒後，每一根都剛好相反`, bad === 0, `${bad} 條不符`);
}

// ── 四、沒有偷看未來、沒有矛盾 ──
G('四、隨機假走勢的安全檢查');
{
  let cut = 0, badCut = 0, dup = 0, long = 0, early = 0, silent = 0, met = 0, noDir = 0, badRev = 0, two = 0, loose = 0, jump = 0;
  const seen = {}, kinds = ['reversal', 'timeout', 'repair', 'est', 'prelim', 'unheld', 'lost'];
  const EV = {};
  paths.forEach((p, pi) => {
    const full = E.run(p);
    for (let n = 25; n <= LEN; n += pi < 40 ? 1 : 9) { cut++; if (!eq(key(E.run(p.slice(0, n)).pop()), key(full[n - 1]))) badCut++; }
    let revs = 0;
    full.forEach((x, i) => {
      seen[x.code] = (seen[x.code] || 0) + 1;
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
  const j = { chart: { result: [{ timestamp: ts, indicators: { quote: [{ high: [10, 11, 12, 13, 14, 14.5], low: [9, 10, 11, 12, 13, 14.5], close: [9.5, 10.5, 11.5, 12.5, 13.5, 14.5] }] } }] } };
  const y = K.parseYahoo(j, 'h1', T(day, '14:00')), z = y.bars.get(T(day, '13:00'));
  ok('13:30 收盤撮合併進尾棒，只算一次', y.bars.size === 5 && z.c === 14.5 && z.h === 14.5 && z.l === 13);
  j.chart.result[0].indicators.quote[0].close[2] = null;
  const y2 = K.parseYahoo(j, 'h1', T(day, '14:00')), a = K.asOf({ tf: 'h1', days: [day], bars: y2.bars, lag: 25 }, T(day, '15:00'));
  ok('來源回傳空值：不略過，從那一根起待核', a.pend.why === 'gap' && K.hm(a.pend.slot.start) === '11:00' && a.seq.length === 2);
  const a2 = K.asOf({ tf: 'h1', days: [day], bars: y2.bars, lag: 25, noTrade: { [T(day, '11:00')]: T(day, '14:00') } }, T(day, '15:00'));
  ok('已確認那一小時沒有成交：不造棒，也不算缺口', !a2.pend && a2.seq.length === 4);
  y.bars.get(T(day, '10:00')).l = 99;
  ok('高低收互相矛盾：待核', K.asOf({ tf: 'h1', days: [day], bars: y.bars, lag: 25 }, T(day, '15:00')).pend.why === 'bad');
}

// ── 六、缺棒與晚到 ──
G('六、缺棒、晚到的資料不改寫當時的結論');
{
  const { inp } = D.build(D.SCENES.find(s => s.id === 'reversal')), days = inp.d1.days, miss = K.slotsOf(days[days.length - 9], 'd1')[0].start;
  const bars = new Map(inp.d1.bars), arr = T(days[days.length - 4], '20:00'); bars.set(miss, { ...bars.get(miss), arr });
  const at = (b, i) => C.diagnose({ ...inp.d1, bars: b }, T(days[days.length - i], '14:30'));
  const during = at(bars, 7), before = at(bars, 10), healed = at(bars, 3), clean = at(inp.d1.bars, 3);
  ok('缺棒期間待核，並保留缺口前最後的判斷', during.sn.code === 'pending' && eq(key(during.sn.lastGood), key(before.sn)));
  ok('缺棒期間沒有新的事件', during.snaps.length === before.snaps.length);
  ok('補齊後依原順序重算，跟從沒缺過的結果一樣', eq(key(healed.sn), key(clean.sn)));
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
  ok('官方前收 100、參考價 95，序列前收 100：因子 95/100', eq(f(100, { prev: 100, ref: 95 }), { num: 950000, den: 1000000 }));
  ok('來源已完全調整過：不重複換算', eq(f(95, { prev: 100, ref: 95 }), { num: 1, den: 1 }));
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
  const w = { ...inp.d1, events: { [day]: { ...inp.d1.events[day], known: now + 1 } } };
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
  const pickBy = { up: 'up', down: 'down', none: 'unheld', pend: 'nodaily' }, h1By = { up: 'up', down: 'down', none: 'timeout', pend: 'noh1' };
  const now = src.up.now, main = c => [c.headline, c.facts, c.good, c.bad, c.time, c.chips, c.price];
  const cut15 = (inp, k) => (k === 'pend' ? { ...inp.m15, bars: new Map([...inp.m15.bars].slice(0, 300)) } : inp.m15);
  S4.forEach(d => S4.forEach(h => S4.forEach(m => {
    combos++;
    const inp = { kind: 'stock', d1: src[pickBy[d]].inp.d1, h1: src[h1By[h]].inp.h1 }, base = C.build(inp, now), c = C.build({ ...inp, m15: cut15(src[h1By[m]].inp, m) }, now);
    if (!eq(main(base), main(c))) diff++;
    if ((d === 'pend') !== (!c.good && !c.bad)) leak++;
    if (m === 'pend' && c.more.m15) leak++;
  })));
  ok(`${combos} 種日線／60 分／15 分組合：15 分鐘從不改變主卡，缺資料就不顯示`, combos === 64 && diff === 0 && leak === 0, `${diff}/${leak}`);
  Object.values(src).forEach(({ c }) => {
    const t = JSON.stringify([c.headline, c.facts, c.good && c.good.text, c.bad && c.bad.text, c.good && c.good.mean, c.time]);
    if (/ATR|PL|H反|δ|\bJ\b|undefined|NaN|null元/.test(t)) jargon++;
    if (/買進|賣出|加碼|停損|目標價|準確率|勝率|建議/.test(t)) adv++;
  });
  ok('主卡沒有專有代號，也沒有買賣指示或準確率', jargon === 0 && adv === 0, `${jargon}/${adv}`);
  const want = { pullback: '回檔', up: '上升確立', lost: '失守', crash: '急跌', reclaim: '待修復', reversal: '下降確立', prelim: '初步上升', unheld: '突破未維持', timeout: '原失守尚未修復', down: '下降中的反彈', nodaily: '待核' };
  Object.entries(want).forEach(([id, w]) => { ok.quiet = true; ok(`示範 ${id}`, src[id].c.chips.d1[0].includes(w), src[id].c.chips.d1[0]); ok.quiet = false; });
  console.log('  ✓ 示範畫面的狀態都跟名稱一致');
  ok('日線失守還沒有反彈高點時，直接說缺哪一步，不補猜價位', src.lost.c.bad.miss && !src.lost.c.bad.price && src.lost.c.bad.text.includes('還不能列出反轉確認價'));
}
// ── 十、不碰正式環境 ──
G('十、候選程式的隔離');
{
  const fs = require('fs'), path = require('path'), src = fs.readdirSync(__dirname).filter(f => /\.(js|html)$/.test(f) && f !== 'test.js').map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
  ok('沒有連線、通知、讀寫持倉或瀏覽器儲存的程式', !/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|Notification|localStorage|sessionStorage|telegram|warKey|workers\.dev/i.test(src));
  const root = path.join(__dirname, '..'), refs = ['index.html', 'holdings.html', 'swing.html', 'picks.html', 'daytrade.html', 'war.js', 'worker.js', 'data.js'].filter(f => /trend\//.test(fs.readFileSync(path.join(root, f), 'utf8')));
  ok('正式頁面和 Worker 都沒有引用這個資料夾', refs.length === 0, refs.join());
}
console.log(`\n通過 ${pass} 項，失敗 ${fail} 項`);
process.exit(fail ? 1 : 0);
