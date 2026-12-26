/*
 * 30n 審查問題（N1–N5、第五節第 3 項）的重現腳本：同一份假資料，可以分別餵給修正前（第四稿）、修正後（第五稿）的程式。
 * 用法：node trend/review-30n.js [另一個版本的 trend 資料夾]
 * 不連網、只有假 K 棒。基準 G 照 30n 第三節：日線 L、99、98、缺一根（10/28，13:31 確認補不到）、20 根 104、L、112、114。
 */
'use strict';
const path = require('path');
const dir = path.resolve(process.argv[2] || __dirname), need = f => require(path.join(dir, f));
const K = need('bars.js'), C = need('card.js'), { mk, feed, at } = need('cases.js');
const L = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108, 109.5, 108.5, 107, 104, 101], 0.5);
const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y);
let bad = 0, n = 0;
const ok = (id, what, v, got) => { n++; if (!v) bad++; console.log(`${v ? '✓ 正確' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const PATH = tail => [...L, ...mk([99, 98, 98, ...Array(20).fill(104)], 0.5), ...L, ...mk(tail || [112, 114], 0.5)];
// 基準 G。tf 可以是日線或 60 分鐘，G.k 依序是原失守棒、缺口棒的鍵；end 是某一根的收棒時間
function G(tf, tail) {
  const o = feed(tf, PATH(tail), tf === 'd1' ? y('13:30') : at('11:00')), ks = [...o.bars.keys()], end = k => K.slotsOf(K.ymdOf(k), tf).find(s => s.start === k).end;
  o.k = [ks[18], ks[20]]; o.end = end; o.bars.delete(ks[20]); o.lost = { [ks[20]]: end(ks[20]) + 60000 };
  return o;
}
const v99 = (o, more) => ({ c: 99, h: 99.5, l: 98.5, arr: o.end(o.k[0]), src: o.end(o.k[0]), ...more });
const v111 = (o, t, more) => ({ c: 111, h: 111.5, l: 98.5, arr: t, src: o.end(o.k[0]), ...more });
const v98 = (o, t, more) => ({ c: 98, h: 98.5, l: 97.5, arr: t, src: o.end(o.k[1]), ...more });
const card = (o, t, more) => (o.tf === 'd1' ? C.build({ kind: 'stock', d1: o, h1: feed('h1', L, at('11:00')), ...more }, t) : C.build({ kind: 'stock', d1: feed('d1', L, y('13:30')), h1: o, ...more }, t));
const main = c => JSON.stringify([c.headline, c.facts, c.chips]), all = c => JSON.stringify([c.headline, c.facts, c.chips, c.good, c.bad, c.time, c.more]);
const lit = (o, c) => C.isRisk((o.tf === 'd1' ? c.raw.d : c.raw.h).sn);
const brief = c => `${c.chips.d1[0]}／${c.chips.h1[0]}，警戒${c.risk ? '亮' : '熄'}；${c.facts[0] || ''}`;

console.log(`版本：${dir}\n\n【N1 爭議結束時，不可以把另一筆沒核對的補件一起放行】`);
for (const tf of ['d1', 'h1']) {
  const nm = tf === 'd1' ? '日線' : '60 分鐘', id = 'N1';
  const go = (f, h = '11:16') => { const o = G(tf); f(o); return [o, card(o, at(h))]; };
  const keep = (what, f, h) => { const [o, c] = go(f, h), x = o.tf === 'd1' ? c.raw.d : c.raw.h; ok(id, `${nm}：${what}`, lit(o, c) && x.sn.code === 'pending' && !/警戒，已在[^。]*解除/.test(main(c)), brief(c)); };
  const conf = (o, more) => o.bars.set(o.k[0], [v99(o), v111(o, at('11:05'), { gone: at('11:15'), ...more })]), fill = (o, h = '11:10') => o.bars.set(o.k[1], v98(o, at(h)));
  keep('對照，沒有補件：矛盾排除後警戒仍亮', o => conf(o));
  keep('11:10 補件，11:15 撤回新來的 111', o => { conf(o); fill(o); });
  keep('同上，兩筆反序', o => { o.bars.set(o.k[0], [v111(o, at('11:05'), { gone: at('11:15') }), v99(o)]); fill(o); });
  keep('補件換成整根無成交的確認', o => { conf(o); o.noTrade[o.k[1]] = at('11:10'); });
  keep('補件和撤回同時在 11:15 到', o => { conf(o); fill(o, '11:15'); });
  { const [o, c] = go(o => { conf(o); fill(o); o.checked = { [o.k[1]]: at('11:12') }; }); ok(id, `${nm}：11:12 先核對補件，11:15 矛盾排除：方向可以恢復，舊警戒仍要亮`, lit(o, c) && !/警戒，已在[^。]*解除/.test(main(c)), brief(c)); }
  keep('11:07 補件，11:10 用官方 99 定案', o => { o.bars.set(o.k[0], [v99(o), v111(o, at('11:05')), v99(o, { trusted: true, arr: at('11:10') })]); fill(o, '11:07'); });
  keep('11:07 補件，11:10 用同層 rev 1 的 99 定案', o => { o.bars.set(o.k[0], [v99(o), v111(o, at('11:05')), v99(o, { rev: 1, arr: at('11:10') })]); fill(o, '11:07'); });
  keep('缺口先收到收 1000 的壞棒，11:10 才收到 rev 1 合法 98', o => o.bars.set(o.k[1], [v98(o, at('11:05'), { c: 1000 }), v98(o, at('11:10'), { rev: 1 })]));
}
{ // 真的推翻：完整歷史、沒有補件
  const o = feed('d1', [...L, ...mk([99, 100.2, 100.3], 0.5)], y('13:30')), k = [...o.bars.keys()][18];
  o.bars.set(k, [o.bars.get(k), { c: 101, h: 101.5, l: 98.5, trusted: true, arr: at('11:05'), src: at('11:05') }]);
  const c = card(o, at('11:06')); ok('N1', '對照，官方正式更正真的推翻 99、不靠補件：熄燈，寫「原失守不成立」，不可說成價格修復', !c.risk && /原失守不成立/.test(main(c)) && !/修復價/.test(main(c)), brief(c));
}

console.log('\n【N2 後一格已確認無成交，前一格晚到也算補件】');
{
  const go = f => { const o = feed('d1', [...L, ...mk([99, 111, 112], 0.5)], y('13:30')), ks = [...o.bars.keys()], [, b, c] = ks.slice(18); o.bars.get(b).arr = at('11:05'); if (f !== 'keep') { o.bars.delete(c); if (f !== 'none') o.noTrade[c] = y('13:30'); } if (f === 'lost') o.lost = { [b]: at('13:31', '2026-12-22') }; return [card(o, at('11:04')), card(o, at('11:05'))]; };
  const hold = ([a, b]) => a.risk && b.risk && b.pending && /補件已到，待核對/.test(main(b)), z = go('trade');
  ok('N2', '12/22 晚到、12/23 已確認整根無成交：警戒亮，主卡寫補件待核對', hold(z), brief(z[1]));
  ok('N2', '對照：12/23 有成交收 112', hold(go('keep')));
  ok('N2', '對照：12/22 先確認補不到', hold(go('lost')));
  { const o = feed('d1', [...L, ...mk([99, 111], 0.5)], y('13:30')); o.bars.get([...o.bars.keys()].pop()).arr = at('08:00'); const c = card(o, at('11:05')); ok('N2', '對照：後面還沒有任何結果，最新一根單純晚到，照規則正常更新', !c.pending && !c.risk, brief(c)); }
}

console.log('\n【N3 核對後又改值；60 分鐘舊失守不可收進展開層】');
{
  const o = G('d1'); o.bars.set(o.k[1], [v98(o, at('11:10')), { c: 110, h: 111, l: 97.5, rev: 1, arr: at('11:15'), src: o.end(o.k[1]) }]); o.checked = { [o.k[1]]: at('11:12') };
  const a = card(o, at('11:12')), b = card(o, at('11:15'));
  ok('N3', '11:12 核對的當下：方向恢復，舊警戒亮', !a.pending && a.risk, brief(a));
  ok('N3', '11:15 同一格改成 110：舊核對失效，重新待核，警戒亮', b.pending && b.risk && /待核對/.test(main(b)), brief(b));
  const s = G('d1'); s.bars.set(s.k[1], [v98(s, at('11:10')), v98(s, at('11:15'))]); s.checked = { [s.k[1]]: at('11:12') };
  const c = card(s, at('11:16')); ok('N3', '對照：相同內容重送，不必重新核對', !c.pending && c.risk, brief(c));
  const h = G('h1'); h.bars.set(h.k[1], v98(h, at('11:05'))); h.checked = { [h.k[1]]: at('11:10') };
  const p = card(h, at('11:09')), q = card(h, at('11:10'));
  ok('N3', '60 分鐘核對前：主卡寫先前失守未解', /先前失守未解/.test(main(p)), p.chips.h1[0]);
  ok('N3', '60 分鐘核對後：標籤同時寫方向和先前失守未解，日線警戒不受影響', /上升.*先前失守未解/.test(q.chips.h1[0]) && /先前失守未解/.test(q.headline) && !q.risk && !q.pending, `${q.chips.h1[0]}；${q.headline}`);
}

console.log('\n【N4 查詢當下還不知道的公告，不可以當成已知】');
{
  const ev = k => ({ [T]: { prev: 101, ref: 90.9, known: k } }), known = at('09:00');
  const go = (h, m) => { const d = feed('d1', L, y('13:30')), short = tf => { const x = feed(tf, mk([91, 93], 0.5), at('11:00')); x.days = [T]; return x; }, a = short('h1'), b = short('m15'); d.events = ev(known); a.events = h; b.events = m || ev(known); return C.build({ kind: 'stock', d1: d, h1: a, m15: b }, at('11:05')); };
  const stop = c => c.pending && !c.good && !c.bad && !/89\.8/.test(main(c)), none = go({}), late = go(ev(at('11:15')));
  ok('N4', '60 分鐘完全沒記：待核', stop(none), brief(none));
  ok('N4', '60 分鐘同值，但 11:15 才可知：11:05 待核', stop(late), late.bad ? late.bad.text : brief(late));
  ok('N4', '60 分鐘同值，但沒寫公告時間：待核', stop(go(ev(null))));
  ok('N4', '移除未來才知道的事件，當下整張卡逐字相同', all(none) === all(late));
  const full = go(ev(at('11:05')));
  ok('N4', '對照：60 分鐘剛好 11:05 可知，列 89.8', full.bad && full.bad.price === 89.8, full.bad && full.bad.text);
  for (const [w, e] of [['缺席', {}], ['11:15 才可知', ev(at('11:15'))], ['沒寫公告時間', ev(null)]]) { const c = go(ev(known), e); ok('N4', `只有 15 分鐘的事件${w}：隱藏 15 分鐘，主卡仍是 89.8`, c.more.m15 === null && c.bad && c.bad.price === 89.8, c.more.m15 && c.more.m15.text); }
}

console.log('\n【N5 尾盤時間欄異常，不可以用剩下的資料當成完整尾棒】');
{
  const s = K.slotsOf(T, 'h1').pop(), sec = s.end / 1000, NOW = at('13:30');
  const go = ts => {
    const o = feed('h1', [...L, ...mk([101], 0.5)], NOW), json = { chart: { result: [{ meta: {}, timestamp: [s.start / 1000, ts], indicators: { quote: [{ high: [99.5, 101], low: [98.5, 101], close: [99, 101] }] } }] } };
    try { o.bars.delete(s.start); const b = K.parseYahoo(json, 'h1', NOW, NOW).bars.get(s.start); if (b) o.bars.set(s.start, b); return C.diagnose(o, NOW + 60 * 60000); } catch (e) { return { err: String(e.message) }; }
  };
  const good = go(sec), show = x => x.err || `${x.sn.code}，最後採用 ${x.last && K.hm(x.last.end)} 收 ${x.last && x.last.c}`;
  ok('N5', '對照：兩筆都是數字秒，尾棒收 101，沒有失守', !good.err && good.sn.code === 'est' && good.last.c === 101, show(good));
  for (const [w, t] of [['同秒數的文字', String(sec)], ['10 的 14 次方', 1e14], ['空值', null], ['NaN', NaN], ['負數', -sec], ['誤用毫秒', s.end]]) { const x = go(t); ok('N5', `收盤撮合的時間是${w}：待核，保留上一根，不新判失守`, !x.err && x.sn.code === 'pending' && x.sn.lastGood.code === 'est' && !C.isRisk(x.sn), show(x)); }
}

console.log('\n【第五節第 3 項 主缺口補件待核時，參考段的失守紀錄不可整段消失】');
{
  const o = G('d1', [99, 98]); o.bars.set(o.k[1], v98(o, at('11:10')));
  const a = card(o, at('11:04')), b = card(o, at('11:10')), r = a.raw.d.ref;
  ok('R3', '11:04 對照：參考段 40 根，自己也失守', r && r.seq.length === 40 && C.isRisk(r.sn), r && `${r.seq.length} 根，${C.chip(r.sn)[0]}`);
  ok('R3', '11:10 補件待核：展開層留一行「補件前參考段曾失守，現暫停採用」，不併進主卡', b.risk && b.pending && /補件前參考段[^"]*12\/22[^"]*曾失守[^"]*暫停採用/.test(all(b)) && !/補件前參考段/.test(main(b)), (JSON.stringify(b.more).match(/補件前參考段[^"]*/) || ['沒有'])[0]);
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
