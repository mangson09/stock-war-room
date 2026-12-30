/* 測試：node panic/test.js。全部是編出來的假股票，不碰網路、不送通知 */
'use strict';
const A = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const R = require('./rules.js'), { check, unsent } = require('./run.js'), { message, px, up, down } = require('./message.js');
let n = 0; const ok = (name, f) => { f(); n++; console.log('✓', name); };
// 450 個工作天，最後一天 2026-12-17
const D = []; for (let t = Date.parse('2026-12-17T00:00:00+08:00'); D.length < 450; t -= 864e5) if (![0, 6].includes(new Date(t + 8 * 3600e3).getUTCDay())) D.unshift(t);
const N = D.length, P = N - 2;      // P = 恐慌日，最後一天 = 轉強
const bar = (t, o, h, l, c, v) => ({ t, o, h, l, c, raw: c, val: c * v });
// 先在 100，最後 25 天慢慢跌到 60 附近，恐慌日爆量，隔天站上
function stock(o = {}) {
  const { depth = 0.62, vol = 2.5, last = 61, hi = 58, crash = 56, len = N, lead = 0 } = o, B = [], p0 = P - lead - 25;
  for (let i = 0; i < len; i++) { const c = i < p0 ? 100 : 100 - (100 - 100 * depth) * Math.min(1, (i - p0) / 24); B.push(bar(D[i], c, c + .5, c - .5, c, 1e6)); }
  const p = P - lead; if (p < len) B[p] = bar(D[p], 57.5, hi, 55, crash, 1e6 * vol);
  for (let i = p + 1; i < Math.min(len, N); i++) { const c = i === N - 1 ? last : 57; B[i] = bar(D[i], 57, Math.max(c, 57.5), 56, c, 1e6); }
  return B;
}
const mk = drop => D.map((t, i) => { const c = i < N - 10 ? 40000 : 40000 * (1 - drop); return bar(t, c, c, c, c, 1); });
const run = (o, drop = .2, top) => { const B = stock(o), T = top || new Map(D.map(t => [R.ymd(t), new Set(['9999'])])); return R.signals('9999', B, R.marketDrop(mk(drop)), T, '2026-11-01'); };
ok('四個條件到齊 → 買點', () => { const g = run(); A.equal(g.length, 1); A.equal(g[0].state, 'buy'); A.equal(g[0].buyDay, '2026-12-17'); A.equal(g[0].high, 58); });
ok('大盤只跌 9% → 沒有', () => A.equal(run({}, .09).length, 0));
ok('大盤跌 10.1% → 算', () => A.equal(run({}, .101).length, 1));
ok('個股跌不夠深 → 沒有', () => A.equal(run({ depth: .75 }).length, 0));
ok('量只有 1.9 倍 → 沒有', () => A.equal(run({ vol: 1.9 }).length, 0));
ok('量剛好 2 倍 → 算', () => A.equal(run({ vol: 2 }).length, 1));
ok('不在前 200 名 → 沒有', () => A.equal(run({}, .2, new Map()).length, 0));
ok('收盤剛好等於最高價不算站上', () => A.equal(run({ last: 58 })[0].state, 'waiting'));
ok('站上但鎖漲停 → 不通知', () => A.equal(run({ last: 61.6 })[0].state, 'locked'));
ok('第 5 天站上算、第 6 天就放棄', () => { A.equal(run({ lead: 4 })[0].state, 'buy'); A.equal(run({ lead: 5 })[0].state, 'expired'); });
ok('5 天內重複的恐慌日只算第一次', () => { const B = stock({ lead: 3 }); B[N - 2] = bar(D[N - 2], 56, 56.5, 52, 53, 5e6); B[N - 1] = bar(D[N - 1], 54, 57, 54, 57, 1e6); const g = R.signals('9999', B, R.marketDrop(mk(.2)), new Map(D.map(t => [R.ymd(t), new Set(['9999'])])), '2026-11-01'); A.equal(g.length, 1); A.equal(g[0].state, 'waiting'); });
ok('上市不到 400 個交易日 → 不採用', () => A.equal(R.signals('9999', stock().slice(60), R.marketDrop(mk(.2)), new Map(D.map(t => [R.ymd(t), new Set(['9999'])])), '2026-11-01').length, 0));
const NOW = Date.parse('2026-12-17T15:10:00+08:00');
const many = (k = 30, cut = 0) => [{ code: '9999', name: '測試', bars: stock() }, ...Array.from({ length: k }, (_, i) => ({ code: String(1000 + i), name: '假' + i, bars: D.slice(0, i < cut ? N - 1 : N).map(t => bar(t, 50, 51, 49, 50, 1e6)) }))];
ok('整個流程抓到今天的買點', () => { const r = check(many(), mk(.2), 31, NOW); A.equal(r.day, '2026-12-17'); A.deepEqual(r.hits.map(g => g.code), ['9999']); });
ok('隔天清晨補跑也抓得到', () => A.equal(check(many(), mk(.2), 31, Date.parse('2026-12-18T05:00:00+08:00')).hits.length, 1));
ok('盤中不檢查', () => { A.throws(() => check(many(), mk(.2), 31, Date.parse('2026-12-17T11:00:00+08:00')), /盤中/); A.throws(() => check(many(), mk(.2), 31, Date.parse('2026-12-18T09:05:00+08:00')), /盤中/); });
ok('資料不齊就停，不會說「今天沒有」', () => { A.throws(() => check(many(), mk(.2), 40, NOW), /資料不齊/); A.throws(() => check(many(), mk(.2).slice(0, -1), 31, NOW), /加權指數沒有/); A.throws(() => check(many(30, 6), mk(.2), 31, NOW), /不一致/); A.throws(() => check(many(100, 6), mk(.2), 101, NOW), /前 200 名有 6 檔/); });
const G = { code: '9999', name: '測試', day: '2026-12-16', buyDay: '2026-12-17', close: 231, high: 214.5, mkt: -26.2, drop: -63.9, volX: 2.5, rsi: 11 };
ok('沒有買點 → 沒有訊息', () => A.equal(message([]), null));
ok('通知內容齊全', () => { const t = message([G]); for (const w of ['觀察提醒，不是叫你買', '暫時不加新的', '測試 9999', '收盤 231', '停利約 243', '收盤低於 184.5', '下一個交易日開盤買', '總資金的 5%', '93 次賺', '賠一次', '最終決策由你自己負責']) A.ok(t.includes(w), w); });
ok('同一天很多檔：只列 10 檔，長度在 Telegram 上限內', () => { const t = message(Array.from({ length: 45 }, () => G)); A.ok(t.includes('另外還有 35 檔')); A.ok(t.length < 4096, String(t.length)); });
ok('價格照台股跳動單位', () => { A.equal(up(242.55), 243); A.equal(down(184.8), 184.5); A.equal(up(1832.25), 1835); A.equal(px(1835), '1,835'); A.equal(px(28.6125), '28.61'); A.equal(px(1234.5), '1,234.5'); });
ok('送過的不重送', () => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), 's.json'); A.equal(unsent([G], f).L.length, 1); fs.writeFileSync(f, JSON.stringify(['9999 2026-12-17'])); A.equal(unsent([G], f).L.length, 0); });
console.log(n, '項全部通過');
