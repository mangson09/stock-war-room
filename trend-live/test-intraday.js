/* 盤中參考的測試。全部假資料，不連網。node trend-live/test-intraday.js */
'use strict';
const fs = require('fs'), path = require('path'), L = require('./live.js'), C = require('./card.js'), K = require('./bars.js'), D = require('./data.js'), M = require('./demo.js'), I = require('./intraday.js');
let n = 0, bad = 0; const ok = (name, v) => { n++; if (!v) { bad++; console.log('✗ ' + name); } };
const plain = v => JSON.stringify(v, (k, x) => (x instanceof Map ? [...x] : x)), copy = v => JSON.parse(JSON.stringify(v));
function run(id, edit, pre) {
  const code = String(id);
  const r = L.assemble({ yahoo: M.yahoo(code), list: M.list(), ahead: L.readAhead(M.ahead()), code, mkt: 'tse', data: D, now: M.NOW }); if (pre) pre(r.inp);
  const raw = copy(M.all[code].minute); if (edit) edit(raw);
  const c = C.build(r.inp, M.NOW), before = plain([c, r.inp]), i = I.look(c, r.inp, raw, M.NOW);
  return { c, i, same: before === plain([c, r.inp]) };
}
const T = hm => Date.parse(`2026-12-29T${hm}:00+08:00`), base = {};
for (const code of M.CODES) {
  const { c, i, same } = base[code] = run(code), text = JSON.stringify(i);
  ok(`${code} 正式判斷和輸入都沒有被改到`, same);
  ok(`${code} 60 分鐘、15 分鐘都標還沒確認`, [i.h1, i.m15].every(x => x.tag === '還沒確認，可能會變') && !i.d1.tag);
  ok(`${code} 沒有買賣字眼`, !/買|賣|進場|出場|加碼|停損|停利|做多|做空/.test(text));
  ok(`${code} 15 分鐘換成任何內容，其他結論都不變`, [r => { r.m15 = null; }, r => { r.m15 = { ...r.m15, bars: r.m15.bars.map(b => ({ ...b, h: 300 - b.l, l: 300 - b.h, c: 300 - b.c })) }; }].every(f => { const x = run(code, f).i; return plain({ ...x, m15: 0 }) === plain({ ...i, m15: 0 }); }));
  ok(`${code} 60 分鐘換成任何內容，日線那排和正式判斷都不變`, (() => { const x = run(code, r => { r.h1 = null; }); return plain(x.c) === plain(c) && plain(x.i.d1) === plain(i.d1); })());
}
const g = k => base[k].i;
ok('日線往上、60 分往下：說成拉回', g(1001).d1.lean === 'up' && g(1001).h1.lean === 'down' && /拉回，日線判斷沒有改變/.test(g(1001).sum));
ok('都往上：兩個同方向', /兩個同方向/.test(g(1002).sum));
ok('日線往下、60 分往上：說成反彈，不算轉好', g(1003).d1.lean === 'down' && g(1003).h1.lean === 'up' && /不能當成日線轉好/.test(g(1003).sum));
ok('日線有警戒：盤中往上不能解除', base[1004].c.risk && g(1004).h1.lean === 'up' && /警戒還沒解除/.test(g(1004).sum));
ok('盤中碰到日線轉壞價位：提醒還不算數，不再說成拉回', g(1005).hit.length === 1 && /轉壞/.test(g(1005).hit[0]) && /還不算數/.test(g(1005).hit[0]) && !/拉回/.test(g(1005).sum) && !/不用跟著/.test(g(1005).act));
ok('日線待核：不拿盤中代替，也沒有價位提醒', base[1006].c.pending && /不能拿來代替/.test(g(1006).sum) && !g(1006).hit.length && g(1006).d1.lean === 'none');
ok('60 分鐘中間少一根：不顯示方向', g(1007).h1.lean === 'none' && !g(1007).h1.at && !g(1007).own.length);
const none = f => run(1001, r => { f(r.h1.bars, r.h1); }).i.h1.lean === 'none';
ok('正常時有方向', !none(() => {}));
ok('還沒走完的那一小時不採用', (() => { const x = run(1001, r => r.h1.bars.push({ t: T('11:00'), h: 900, l: 1, c: 1 })).i; return plain(x) === plain(g(1001)); })());
ok('時間對不到時段：整份不用', none(b => { b[50].t += 60000; })); ok('時間不是數字：整份不用', none(b => { b[50].t = null; }));
ok('同一根兩個不同的收盤：不顯示', none(b => { b.push({ ...b[b.length - 2], c: b[b.length - 2].l, l: b[b.length - 2].l - 1 }); }));
ok('同一根重複、內容相同：不影響', plain(run(1001, r => r.h1.bars.push({ ...r.h1.bars[9] })).i) === plain(g(1001)));
ok('高低收不合理：不顯示', none(b => { b[b.length - 1].h = b[b.length - 1].l - 1; })); ok('空的、沒有資料：不顯示', none((b, h) => { h.bars = []; }) && none((b, h) => { h.bars = null; }));
ok('只有幾根，還看不出來：不顯示', none((b, h) => { h.bars = b.slice(-8); }));
ok('最後一根逾時沒到：不顯示；還在等的時間內照用上一根', none(b => { b.pop(); }) && (() => { const x = run(1001, r => { r.h1.bars.pop(); r.h1.lag = 20; }).i.h1; return x.lean === 'down' && /^10:00/.test(x.at); })());
ok('第一天只有後半天：從下一個完整的日子開始', (() => { const x = run(1001, r => { r.h1.bars.splice(0, 2); }).i; return x.h1.lean === 'down'; })());
ok('今天除權息、還沒有參考價：盤中也不顯示', (() => { const x = run(1001, null, inp => { inp.d1.events = { '2026-12-29': { unknown: true, known: T('00:00') } }; }).i; return x.h1.lean === 'none' && x.m15.lean === 'none'; })());
ok('日曆沒核對到今天：不顯示', run(1001, null, inp => { inp.d1.cover = '2026-12-28'; }).i.h1.lean === 'none');
ok('沒有分鐘線來源：整塊不出現', I.look(base[1001].c, {}, null, M.NOW) === null);
const file = f => fs.readFileSync(path.join(__dirname, f), 'utf8'), html = file('index.html'), demo = file('demo.html'), app = file('app.js');
ok('正式頁沒有載入假資料，也沒有接分鐘線來源', !/demo\.js/.test(html) && ['index.html', 'app.js', 'live.js', 'intraday.js'].every(f => !/TMINUTE\s*=[^=]/.test(file(f))) && !/interval=(60m|1h|15m)/.test(app));
ok('盤中參考的程式不連網、不存東西、不發通知', !/fetch|XMLHttp|localStorage|Notification|https?:/.test(file('intraday.js')));
const strip = s => s.replace(/<title>.*<\/title>|<h1>.*<\/h1>|<div class="fake">.*<\/div>|<p class="foot">.*<\/p>|<script src="demo\.js"><\/script>\n/g, '');
ok('假資料頁除了標題、說明和假資料，跟正式頁一樣', strip(demo) === strip(html) && demo !== html);
console.log(`${n} 項，錯 ${bad}`); process.exit(bad ? 1 : 0);
