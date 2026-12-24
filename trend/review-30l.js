/*
 * 30l 審查問題（B1–B5）的重現腳本：同一份假資料，可以分別餵給修正前（第三稿）、修正後（第四稿）的程式。
 * 用法：node trend/review-30l.js [另一個版本的 trend 資料夾]
 * 不連網、只有假 K 棒。日線序列照 30l 第三節：L、99、98、缺一根（10/28）、20 根 104、L、112、114，最後一根是 12/23。
 */
'use strict';
const path = require('path');
const dir = path.resolve(process.argv[2] || __dirname), need = f => require(path.join(dir, f));
const E = need('engine.js'), K = need('bars.js'), C = need('card.js'), D = need('demo.js'), { mk, feed, at } = need('cases.js');
const L = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108, 109.5, 108.5, 107, 104, 101], 0.5);
const Y = '2026-12-23', T = '2026-12-24', NOW = at('11:05'), y = h => at(h, Y);
let bad = 0, n = 0;
const ok = (id, what, v, got) => { n++; if (!v) bad++; console.log(`${v ? '✓ 正確' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const start = (day, tf) => K.slotsOf(day, tf || 'd1')[0].start, close = day => at('13:30', day);
const PATH = [...L, ...mk([99, 98, 98, ...Array(20).fill(104)], 0.5), ...L, ...mk([112, 114], 0.5)];
// 缺口已確認補不到的日線；extra 再加改動
function gapped(extra) { const o = feed('d1', PATH, y('13:30')), g = start('2026-10-28'); o.bars.delete(g); o.lost = { [g]: at('13:31', '2026-10-28') }; if (extra) extra(o); return o; }
const card = (d1, t, h1, more) => C.build({ kind: 'stock', d1, h1: h1 || feed('h1', L, at('11:00')), ...more }, t || NOW);
const text = c => JSON.stringify([c.headline, c.facts]), all = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.more]);
const brief = c => `${c.chips.d1[0]}，警戒${c.risk ? '亮' : '熄'}；${c.facts[0] || ''}`;

console.log(`版本：${dir}\n`);
console.log('【B1 舊棒後來出現矛盾、撤回、補件，舊警戒不得靜默消失】');
{
  const base = card(gapped());
  ok('B1', '正常對照：日線待核、警戒亮、沒有主要價位，參考段不能取代', base.chips.d1[0] === '待核' && base.risk && !base.good && !base.bad && /不能解除缺口前的警戒/.test(text(base)), brief(base));
  const k = start('2026-10-26'), late = o => { const b = o.bars.get(k); o.bars.set(k, [b, { h: 111.5, l: 98.5, c: 111, arr: NOW, src: close('2026-10-26') }]); };
  // 原收 99 那一筆的高低也改成跟新的一樣，兩筆只差收盤
  const both = o => { o.bars.set(k, { c: 99, h: 111.5, l: 98.5, arr: close('2026-10-26'), src: close('2026-10-26') }); late(o); };
  const gone = o => o.bars.set(k, { ...o.bars.get(k), gone: NOW });
  for (const [name, f] of [['遲到的同級矛盾', both], ['撤回原本收 99 那一筆', gone]]) {
    const a = card(gapped(f), NOW - 1), b = card(gapped(f));
    ok('B1', `${name}：11:05 前一毫秒警戒亮`, a.risk && !/爭議/.test(text(a)), brief(a));
    ok('B1', `${name}：11:05 起警戒仍要亮，並寫出原失守資料有爭議`, b.risk && b.pending && /10\/26/.test(text(b)) && /爭議/.test(text(b)), brief(b));
  }
  const fill = o => o.bars.set(start('2026-10-28'), { c: 98, h: 98.5, l: 97.5, arr: NOW, src: close('2026-10-28') });
  const p = card(gapped(fill), NOW - 1), q = card(gapped(fill));
  ok('B1', '補件以前回看：維持原本的待核和警戒', p.risk && p.pending && !/補件/.test(text(p)));
  ok('B1', '11:05 補回 10/28：警戒保留，寫「補件已到，待核對」、何時得知、重算後哪一根依哪條規則會解除', q.risk && /補件已到，待核對/.test(text(q)) && /11:05/.test(text(q)) && /重算/.test(text(q)) && /規則/.test(text(q)), brief(q));
  const nt = card(gapped(o => { o.noTrade[start('2026-10-28')] = NOW; }));
  ok('B1', '晚到的「整根無成交」確認：同樣不可憑它消警', nt.risk && /待核對/.test(text(nt)), brief(nt));
}

console.log('\n【B2 第二個洞、60 分鐘待核時的舊失守】');
{
  const g2 = start('2026-11-04'), two = card(gapped(o => o.bars.delete(g2)));
  ok('B2', '11/4 又缺一根：主卡寫暫停累積，不可說滿 20 根就會開始', /11\/4.*暫停累積/.test(text(two)) && !/滿 20 根後/.test(all(two)), two.facts.find(t => /獨立參考/.test(t)));
  // 同樣序列放進 60 分鐘：缺口在第 21 根
  const h = feed('h1', PATH, at('11:00')), key = [...h.bars.keys()][20]; h.bars.delete(key);
  const c = card(feed('d1', L, y('13:30')), NOW, h);
  ok('B2', '60 分鐘待核、內部仍失守：主卡 60 分鐘旁要寫先前失守未解', c.chips.h1[0].startsWith('待核') && /先前失守未解/.test(c.chips.h1[0] + text(c)), c.chips.h1[0]);
  ok('B2', '日線方向不因此改變', !c.pending && !c.risk && c.chips.d1[0] === '上升中的回檔', c.chips.d1[0]);
}

console.log('\n【B3 版本可信度與撤回時間】');
{
  const run = (a, b) => [[a, b], [b, a]].map(v => { const d = feed('d1', [...L, ...mk([99, 111], 0.5)], y('13:30')); d.bars.set(start(Y), v.map(o => ({ h: 111.5, l: 98.5, arr: y('13:30'), src: y('13:30'), ...o }))); return card(d); });
  const stop = cs => cs.every(c => c.pending && c.risk), T1 = { trusted: true };
  ok('B3', '兩筆同樣可信、沒有撤回時間：待核，警戒亮', stop(run({ c: 99, ...T1 }, { c: 111, ...T1 })));
  for (const [name, v] of [['空值', null], ['0', 0], ['早於到手的時間', y('13:00')], ['文字', '1'], ['負無限大', -Infinity]]) {
    const cs = run({ c: 99, ...T1, gone: v }, { c: 111, ...T1 });
    ok('B3', `收 99 那筆的撤回時間是${name}：不算撤回，待核，警戒亮`, stop(cs), brief(cs[0]));
  }
  const big = run({ c: 99, ...T1 }, { c: 111, trusted: false, rev: 1000001 }), txt = run({ c: 99 }, { c: 111, trusted: 'false', rev: 1 });
  ok('B3', '官方值 99，非官方更正序號 1000001：序號再大也不能壓過官方', big.every(c => !c.pending && c.risk && c.chips.d1[0].startsWith('重要低點失守')), brief(big[0]));
  ok('B3', '可信欄位是文字「false」：不可當成可信，也不能靠它解警', txt.every(c => c.risk), brief(txt[0]));
}

console.log('\n【B4 短週期第一天也要核對公司事件】');
{
  const ev = { [T]: { prev: 101, ref: 90.9, known: at('09:00') } }, hot = () => { const h = feed('h1', mk([91, 93], 0.5), at('11:00')); h.days = [T]; return h; };
  const go = (d, h) => { const a = feed('d1', L, y('13:30')), b = hot(); a.events = d; b.events = h; return card(a, NOW, b); };
  const miss = go({}, ev), rev = go(ev, {}), full = go(ev, ev);
  ok('B4', '60 分鐘從今天才開始、日線漏記事件：不可列舊價 99.7，也不可說 93 已達', miss.pending && !miss.bad && !/已達這個價位/.test(all(miss)), miss.bad ? `${miss.bad.text}；${miss.bad.note || ''}` : miss.headline);
  ok('B4', '反過來，60 分鐘漏記：同樣停下', rev.pending && !rev.bad, rev.bad ? rev.bad.text : rev.headline);
  ok('B4', '兩邊齊備：日線界線 89.8，沒有誤報', full.bad && full.bad.price === 89.8 && !full.bad.note, full.bad && full.bad.text);
  const { inp, now } = D.build(D.SCENES.find(s => s.id === 'exday')), d2 = { ...inp.d1, events: {} }, h2 = { ...inp.h1, days: [T], opt: { fixedA: 2 }, bars: new Map([...inp.h1.bars].filter(([k]) => k >= K.dayMs(T))) };
  const x = C.build({ ...inp, d1: d2, h1: h2 }, now);
  ok('B4', 'exday，60 分鐘只留今天、日線漏記：不可出現舊價 108 和已達提示', x.pending && !x.bad, x.bad ? `${x.bad.text}；${x.bad.note || ''}` : x.headline);
}

console.log('\n【B5 轉型以前先驗原始高低收】');
{
  const g = '2026-10-28', json = (h, l, c) => ({ chart: { result: [{ meta: { regularMarketTime: close(g) / 1000 }, timestamp: [start(g) / 1000], indicators: { quote: [{ high: [h], low: [l], close: [c] }] } }] } });
  const via = (h, l, c, cov) => { const o = gapped(); const y = K.parseYahoo(json(h, l, c), 'd1', NOW, cov).bars.get(start(g)); if (y) o.bars.set(start(g), y); return C.diagnose(o, NOW); };
  const pre = E.run(PATH.slice(0, 20), { fixedA: 2 }).pop().code;
  for (const [name, a] of [['最高是文字「98.5」', ['98.5', 97.5, 98]], ['收盤是陣列 [98]', [98.5, 97.5, [98]]], ['最低高於收盤', [98.5, 98.2, 98]], ['最高大到不能精確計算', [1e9, 97.5, 98]]]) {
    const x = via(...a, close(g));
    ok('B5', `${name}、有涵蓋證明：缺口不可接回`, x.sn.code === 'pending' && x.seq.length === 20 && x.sn.lastGood.code === pre, `接到第 ${x.seq.length} 根`);
  }
  ok('B5', '沒有涵蓋證明：合法數值也不接回', via(98.5, 97.5, 98).seq.length === 20);
  const legal = via(98.5, 97.5, 98, close(g));
  ok('B5', '有涵蓋證明、合法數值：收下這筆補件，重算能接回整段', (legal.redo || legal).seq.length === PATH.length);
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
