// 上線演練：線上主程式的 Worker（main）→ 維護 → 第十三稿 → 恢復 → 安全版 → 再換回。全部假資料、假時間、假 Telegram
'use strict';
const T = require('/tmp/iso/swing/fake.js'), { mk, go, P } = T, at = (d, hm) => Date.parse(`${d}T${hm}:00+08:00`);
(async () => {
  const O = await T.load([], '/tmp/oldmain/worker.js'), N = await T.load([], '/tmp/iso/worker.js'), S = await T.load([], '/tmp/iso/worker-safe.js'), c = { O: T.caller(O), N: T.caller(N), S: T.caller(S) };
  const SAT = '2026-12-26', MON = '2026-12-28', E = mk({}, { WATCH_LIST: undefined }); E.autoBeat = false; delete E.env.WATCH_LIST;
  const tick = async (W, d, hm) => go(E, at(d, hm), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(d, hm) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p.catch(e => 0); });
  const say = (s, x) => console.log(s + '\n    ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 700)), ver = async (w, hm, d = SAT) => (await c[w](E, '/version', {}, at(d, hm))).t, msgs = () => { const m = E.sent.splice(0); return m.length ? m : '沒有訊息'; };
  let r;
  for (const [code, name, tm] of [['9999', '測試甲', '15:00'], ['9998', '測試乙', '15:01']]) { r = await c.O(E, '/swing/buy', { body: { code, name, mkt: 'tse', date: '2026-12-15', price: 100, shares: 10 } }, at('2026-12-24', tm)); if (r.status !== 200) say('舊版補登', r.t); }
  const id = E.kv.swing.positions[0].id; r = await c.O(E, '/swing/sell', { body: { id, price: 110, date: '2026-12-22', why: '其他' } }, at('2026-12-24', '15:05')); say('舊版記賣出 HTTP ' + r.status, r.t.slice(0, 80));
  r = await c.O(E, '/orders', { body: { date: '2026-12-24', rows: [{ code: '9998', name: '測試乙', b1: 105, b2: 108, keep: null, stop: 95, stopBy: '1h' }] } }, at('2026-12-24', '15:06')); say('舊版存掛單表 HTTP ' + r.status, r.t.slice(0, 120));
  say('線上舊版存的 swing 欄位', Object.keys(E.kv.swing)); const before = JSON.stringify([E.kv.swing, E.kv.orders]); msgs();
  say('0 舊版開 /version', await ver('O', '10:00'));
  E.env.WATCH_LIST = '9998 測試乙 上市'; E.env.MAINT = '維護中'; say('1 加了兩個變數，還是舊版：/version', await ver('O', '10:02'));
  await tick(N, SAT, '10:05'); say('2 貼上第十三稿：/version', await ver('N', '10:06')); say('  這時的 KV 名稱', Object.keys(E.kv)); say('  safeMode', E.kv.safeMode || '沒有'); say('  Telegram', msgs());
  r = await c.N(E, '/swing/state', {}, at(SAT, '10:07')); say('3 維護中看持倉 HTTP ' + r.status, { 持倉: r.j.positions.length, 已賣: r.j.closed.length, 名單: r.j.watch, locked: r.j.locked, why: r.j.why }); r = await c.N(E, '/swing/buy', { body: { code: '9997', name: 'x', mkt: 'tse', date: SAT, price: 1, shares: 1 } }, at(SAT, '10:07')); say('  維護中想修改 HTTP ' + r.status, r.t);
  const b = await c.N(E, '/backup/export', {}, at(SAT, '10:08')); say('4 維護中下載備份 HTTP ' + b.status, b.j.data ? { 持倉: b.j.data.positions.length, 已賣: b.j.data.closed.length, 掛單: b.j.data.orders.rows.length } : b.t); r = await c.N(E, '/backup/restore', { body: { backup: b.j } }, at(SAT, '10:09')); say('  選回來比對', r.j.status);
  r = await c.N(E, '/test', { method: 'POST' }, at(SAT, '10:09')); say('  維護中按測試推播 HTTP ' + r.status, r.t); say('  Telegram', msgs());
  for (const hm of ['10:10', '10:11', '10:20']) await tick(N, SAT, hm); say('  維護中排程：Telegram', msgs()); say('  資料還是原樣', JSON.stringify([E.kv.swing, E.kv.orders]) === before ? '一字不差' : '有變');
  delete E.env.MAINT; say('5 刪掉 MAINT 後馬上看 /version', await ver('N', '10:21')); for (const hm of ['10:22', '10:23', '10:24', '10:25']) { await tick(N, SAT, hm); console.log('    ' + hm, await ver('N', hm)); } say('  Telegram', msgs()); say('  資料', JSON.stringify([E.kv.swing, E.kv.orders]) === before ? '一字不差' : '有變'); say('  KV 名稱', Object.keys(E.kv));
  await tick(N, SAT, '18:00'); r = await c.N(E, '/backup/list', {}, at(SAT, '18:05')); say('6 當天 18:00 自動備份', { 成功: r.j.list.map(x => x.key.slice(0, 18)), 不算成功: r.j.other.length, 失敗: r.j.fail || '沒有' });
  E.rows = T.Q(100); for (let m = 510; m <= 1090; m++) { const hm = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); await tick(N, MON, hm); const x = E.sent.splice(0); if (x.length) console.log('    週一', hm, x.map(s => s.replace(/\n/g, ' ／ ').slice(0, 260)).join(' ‖ ')); } say('7 週一 18:10 /version', await ver('N', '18:10', MON));
  await tick(S, MON, '19:00'); say('8 退回安全版 /version', await ver('S', '19:01', MON)); r = await c.S(E, '/backup/export', {}, at(MON, '19:02')); say('  安全版下載備份 HTTP ' + r.status, r.j.data ? '成功' : r.t); r = await c.S(E, '/swing/sell', { body: { id: 'x' } }, at(MON, '19:02')); say('  安全版想修改 HTTP ' + r.status, r.t);
  E.kv.safeMode = E.kv.safeMode; say('9 再換回第十三稿 /version', await ver('N', '19:06', MON)); for (const hm of ['19:07', '19:08', '19:09', '19:10']) { await tick(N, MON, hm); console.log('    ' + hm, await ver('N', hm, MON)); } say('  Telegram', msgs());
})();
