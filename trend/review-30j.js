/*
 * 30j 審查問題的重現腳本：同一份假資料，可以分別餵給修正前（第二稿）、修正後（第三稿）的程式。
 * 用法：node trend/review-30j.js [另一個版本的 trend 資料夾]
 * 不連網、只有假 K 棒。L 是 18 根前置棒：上升確立、重要低點 100、段高 110；L2 是 L 的前 11 根。
 */
'use strict';
const path = require('path');
const dir = path.resolve(process.argv[2] || __dirname), need = f => require(path.join(dir, f));
const E = need('engine.js'), K = need('bars.js'), C = need('card.js'), D = need('demo.js'), { mk, feed, at } = need('cases.js');
const L = mk([102, 100, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 106, 108, 109.5, 108.5, 107, 104, 101], 0.5), L2 = L.slice(0, 11);
const Y = '2026-12-23', T = '2026-12-24', y = h => at(h, Y);
let bad = 0, n = 0;
const ok = (id, what, v, got) => { n++; if (!v) bad++; console.log(`${v ? '✓ 正確' : '✗ 錯誤'}　${id}　${what}${got == null ? '' : '　→ ' + got}`); };
const daily = cs => feed('d1', L.concat(mk(cs, 0.5)), y('13:30')), hourly = cs => feed('h1', (cs ? L2.concat(mk(cs, 0.5)) : L), at('11:00'));
const lastKey = o => [...o.bars.keys()].pop(), card = (d1, h1, h, more) => C.build({ kind: 'stock', d1, h1: h1 || hourly(), ...more }, at(h || '11:05'));
const put = (o, v) => { o.bars.set(lastKey(o), v); return o; };
const all = c => JSON.stringify([c.headline, c.facts, c.good, c.bad, c.time, c.price, c.more]);
const brief = c => `${c.chips.d1[0]}，警戒${c.risk ? '亮' : '熄'}`;

console.log(`版本：${dir}\n`);
console.log('【1 同一根輸入換順序、成交與無成交矛盾】');
{
  const v = c => ({ h: 111.5, l: 98.5, c, arr: y('13:30'), src: y('13:30'), trusted: true });
  const a = card(put(daily([99, 111]), [v(99), v(111)])), b = card(put(daily([99, 111]), [v(111), v(99)]));
  ok('1a', '兩筆同樣可信、收 99 和 111：先放 99，應待核並保留警戒', a.chips.d1[0] === '待核' && a.risk, brief(a));
  ok('1a', '先放 111：應待核並保留警戒', b.chips.d1[0] === '待核' && b.risk, brief(b));
  ok('1a', '兩種順序的整張卡片要一模一樣', all(a) === all(b));
  const t = daily([99, 111]); t.noTrade[lastKey(t)] = y('13:40');
  const c = card(t);
  ok('1b', '同一根有終值 111、又確認無成交：應待核並保留警戒', c.chips.d1[0] === '待核' && c.risk, brief(c));
}

console.log('\n【2 未來時間、重送】');
{
  const bar = (c, arr, src, o) => ({ c, h: c + 0.5, l: c - 0.5, arr, src, ...o });
  for (const h of ['11:05', '11:41']) {
    const c = card(put(daily([99, 111]), bar(111, at('11:01'), at('11:40'))), null, h);
    ok('2a', `日線 11:01 收到、來源卻寫 11:40，${h} 查詢：應待核並保留警戒`, c.chips.d1[0] === '待核' && c.risk, brief(c));
  }
  const h = put(feed('h1', L.concat(mk([99, 111], 0.5)), at('11:00')), bar(111, at('11:01'), at('11:40'))), x = C.diagnose(h, at('11:05'));
  ok('2a', '同樣安排放在 60 分鐘：應待核', x.sn.code === 'pending', x.sn.code);
  const r = put(hourly([105.5]), [bar(105.5, at('11:00'), at('11:00'), { trusted: true }), bar(105.5, at('11:33'), at('11:32'), { trusted: true })]);
  const e = C.diagnose(r, at('11:05')), l = C.diagnose(r, at('11:35')), k = l.seq[l.seq.length - 1].known;
  ok('2b', '11:00 已收到，11:33 重送相同內容：11:35 回看，得知時間仍是 11:00', e.sn.code === 'prelim' && k === at('11:00'), K.hm(k));
  const q = put(hourly([105.5]), bar(105.5, at('11:01'), at('10:52'))), w = put(hourly([105.5]), bar(105.5, at('11:01'), at('11:00')));
  ok('2c', '只知道最後成交 10:52：11:05 待核；有涵蓋到 11:00 的證明：初步上升', C.diagnose(q, at('11:05')).sn.code === 'pending' && C.diagnose(w, at('11:05')).sn.code === 'prelim');
}

console.log('\n【3 公司事件跨週期一致、只有一種尺度】');
{
  const ex = () => D.build(D.SCENES.find(s => s.id === 'exday')), A = ex(), a = C.build(A.inp, A.now);
  ok('3a', '正常除息日：日線下限 97.4，沒有誤報', a.bad.price === 97.4 && !a.bad.note, a.bad.text);
  const B = ex(); B.inp.d1 = { ...B.inp.d1, events: {} };
  const b = C.build(B.inp, B.now);
  ok('3a', '日線漏掉事件、60 分鐘有：不可出現跌破提示，日線應待核', b.pending && !(b.bad && b.bad.note), b.bad ? `${b.bad.text}；${b.bad.note || ''}` : b.headline);
  const F = ex(); F.inp.h1 = { ...F.inp.h1, events: {} };
  const f = C.build(F.inp, F.now);
  ok('3a', '反過來，60 分鐘漏掉事件：也不可拿來跟日線比', f.pending && f.chips.h1[0] === '待核', `${f.chips.d1[0]}／${f.chips.h1[0]}`);
  const ev = known => { const o = daily([]); o.events[T] = { prev: 101, ref: 90.9, known }; const h = hourly(); h.events[T] = { prev: 101, ref: 90.9, known }; if (known) o.evCover = h.evCover = [{ to: Y, at: 0 }, { to: T, at: known }]; return [o, h]; };   // 30p 起：還沒公告時會不會待核，看事件表核對完了沒有
  const z = card(...ev(null));
  ok('3b', '公告時間空白：應待核，不可採用新保護 90', z.chips.d1[0] === '待核' && !z.bad, z.bad && z.bad.text);
  const g = card(...ev(at('10:30')), '10:29'), i = card(...ev(at('10:30')), '10:31');
  ok('3b', '公告 10:30 才取得：10:29 待核，10:30 起換算，並寫出 10:30 才取得換算依據', g.pending && !i.pending && i.bad.price === 89.8 && /10:30 才取得換算依據/.test(all(i)), i.facts.join());
  const G = ex(); G.inp.d1.bars.delete(K.slotsOf(T, 'd1')[0].start);
  const j = C.build(G.inp, at('14:10')), txt = all(j);
  ok('3c', '除息當天日線缺收盤：不可同時說「舊尺度」和「已換算」', !(/舊價格|舊尺度/.test(txt) && /換成今天的尺度|換算至今天/.test(txt)), j.facts.join());
  ok('3c', '要說上次結構已換算、尚未確認今天是否失守', /已換算/.test(txt) && /尚未確認今天是否失守/.test(txt));
}

console.log('\n【4 不合法的高低收】');
for (const [name, o] of [['最高是無限大', { h: Infinity }], ['最低是非數字', { l: NaN }], ['收盤是 0', { c: 0, l: 0 }], ['最高大到不能精確計算', { h: 1e9 }], ['最高是文字', { h: '99.5' }]]) {
  const d = daily([99]); put(d, { c: 99, h: 99.5, l: 98.5, arr: y('13:30'), src: y('13:30'), ...o });
  let c; try { c = card(d); } catch (e) { ok('4', `${name}：應待核`, false, e.message); continue; }
  ok('4', `${name}：應待核，畫面不可出現 null、NaN、Infinity`, c.chips.d1[0] === '待核' && !/null ?元|NaN|Infinity/.test(all(c)), c.chips.d1[0] + '；' + (c.more.basis.d1.find(t => /null|NaN|Infinity/.test(t)) || ''));
}

console.log('\n【5 解警說明、15 分鐘等待更新】');
{
  const seq = [...Array(41).fill(99), 97, 95.5, 98, 101, 104.5, 103, 101.5, 100.5, 102, 104, 107.5, 107, 106.5], r = E.run(L.concat(mk(seq, 0.5)), { fixedA: 2 }), z = r[r.length - 1];
  ok('5a', '新上升確立可接管 110.2 的舊警戒，全程沒收過 110.2（引擎原本就對）', z.just === 'est' && z.risks.length === 0 && z.events.some(e => e.why === 'takeover'));
  const c = card(daily(Array(41).fill(99))), t = c.facts.concat(c.more.basis.d1).filter(x => /警戒/.test(x) && /解除/.test(x));
  ok('5a', '主卡和依據都要寫：新的上升確立也可解除，初步轉強不算', c.risk && t.length >= 2 && t.every(x => /確立/.test(x)) && t.some(x => /初步轉強(仍|還)?不算/.test(x)), t[0]);
  const m = feed('m15', L, at('10:45')); m.lag = 2;
  const w = card(daily([]), null, '11:01', { m15: m }), wt = JSON.stringify(w.more.m15) || '';
  ok('5b', '15 分鐘 11:00 那根還沒到：不顯示方向，只寫等更新', !/目前是/.test(wt) && /等更新/.test(wt), wt);
  const v = card(daily([]), null, '11:05', { m15: m });
  ok('5b', '逾期後繼續隱藏方向', !/目前是/.test(JSON.stringify(v.more.m15) || ''));
}
console.log(`\n${n} 項中，錯誤 ${bad} 項`);
process.exitCode = bad ? 1 : 0;
