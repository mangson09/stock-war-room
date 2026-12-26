/*
 * ChatGPT 46 號檔的反例：node swing/test-review46.js
 *   46-1：持倉、掛單表讀不到或內容不合格時，任何存檔都不能蓋掉原本的
 *   46-2：裡面有一筆壞資料，不能下載成正常備份，也不能算今天備份成功
 *   46-3：今天的備份暫時看不到時，不能把先前成功的那份換掉
 * 全部用假資料、假時間，不連網路。WORKER_FILE、SAFE_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path'), T = require('./fake.js'), { D, NEXT, at, mk, go, P } = T;
(async () => {
  const W = await T.load([]), call = T.caller(W), safe = T.caller(await T.load([], process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js'))), clone = x => JSON.parse(JSON.stringify(x));
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1500)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const row = o => ({ code: '9999', name: '測試', b1: 94, b2: null, keep: null, stop: 90, stopBy: '1h', ...o }), table = (R, o = {}) => ({ date: D, set: `${D}T00:55:00.000Z`, rows: R, ...o });
  const sold = o => P({ id: 'c1', code: '7777', sellDate: '2026-12-01', sellPrice: 120, why: '其他', retPct: 19, R: 2, pnl: 1000, ...o });
  const SW = { positions: [P()], closed: [sold()], rev: 'r1' }, old = { positions: [P()], closed: [sold()] }, ZERO = { positions: [], closed: [] };
  const scan = (o = {}) => ({ v: 1, date: D, made: `${D}T06:50:00.000Z`, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = { id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 108, stop: 96, initStop: 90, last: 105, lastDate: D, days: 11, skip: 0, trailOn: true, broke: false, expire: false, expireTomorrow: false, pnlPct: 5 };
  // 存檔的五個入口，和存成功之後該有的樣子
  const ACT = [['收盤掃描', 'ingest', scan({ positions: [up] }), s => s.positions[0].stop === 96 && s.closed.length === 1], ['補登', 'buy', { code: '9998', name: '乙', mkt: 'tse', date: D, price: 50, shares: 10 }, s => s.positions.length === 2 && s.positions[0].id === 'a' && s.closed.length === 1],
    ['已賣', 'sell', { id: 'a', price: 110, date: D, why: '其他' }, s => !s.positions.length && s.closed.length === 2 && s.closed[1].id === 'c1'], ['修改', 'edit', { id: 'a', shares: 5 }, s => s.positions[0].shares === 5 && s.closed.length === 1], ['刪除', 'delete', { id: 'a' }, s => !s.positions.length && s.closed.length === 1]];
  // 只改「讀」：f(第幾次) 回傳 undefined 照常、'空'、'錯'，或 { v: 換成這個內容 }。真正存的 E.kv 不動
  const hurt = (key, f) => { const g = E.env.KV.get; let i = 0; E.env.KV.get = async (k, t) => { const m = k === key ? f(++i) : undefined; if (m === undefined) return g(k, t); if (m === '空') return null; if (m === '錯') throw new Error('KV GET failed'); const s = typeof m.v === 'string' ? m.v : JSON.stringify(m.v); return t === 'json' ? JSON.parse(s) : s; }; return () => { E.env.KV.get = g; }; };
  const MODE = { 第一次讀空: i => (i === 1 ? '空' : undefined), 第二次讀空: i => (i === 2 ? '空' : undefined), 前兩次讀空: i => (i <= 2 ? '空' : undefined), 一直讀空: () => '空', 第一次拋錯: i => (i === 1 ? '錯' : undefined), 第二次拋錯: i => (i === 2 ? '錯' : undefined), 一直拋錯: () => '錯',
    第二次是空物件: i => (i === 2 ? { v: {} } : undefined), 第二次缺欄位: i => (i === 2 ? { v: { positions: [P()] } } : undefined), 第二次內容不同: i => (i === 2 ? { v: { ...old, positions: [P({ shares: 1 })] } } : undefined) };
  const BAD = { 空物件: {}, 沒有已賣紀錄: { positions: [P()] }, 沒有持倉: { closed: [] }, 是清單: [], 壞掉的文字: '{壞掉', 文字null: 'null', 有一筆缺價格: { ...SW, positions: [P(), { id: 'b', code: '9998' }] }, 有一筆是空的: { ...SW, closed: [null] }, 同一筆兩次: { ...SW, positions: [P(), P()] } };
  const tick = async (hm, d) => { try { await go(E, at(hm, d), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); } catch (e) { /* 這一分鐘中斷 */ } };

  await sec('46-1 持倉：讀不到或不能核對，五個入口都不能存', async () => {
    const lost = [], said = [], again = []; let N = 0;
    for (const [an, route, body, good] of ACT) for (const base of [SW, old]) for (const [mn, f] of Object.entries(MODE)) {
      N++; E = mk({ swing: base, orders: table([row()]) }); const id = [an, mn, base.rev ? '有版本' : '沒有版本'], off = hurt('swing', f); r = await call(E, '/swing/' + route, { body }); off();
      if (E.n.swing || JSON.stringify(E.kv.swing) !== JSON.stringify(base)) lost.push([...id, r.status, E.kv.swing]);
      if (r.status < 400 || !r.j.error || E.sent.length || E.kv.swingPush || E.calls) said.push([...id, r.status, r.t.slice(0, 200), E.sent]);
      const r2 = await call(E, '/swing/' + route, { body }); if (r2.status !== 200 || E.n.swing !== 1 || !good(E.kv.swing) || !E.kv.swing.rev) again.push([...id, r2.status, r2.t.slice(0, 200)]);
    }
    ok(`共 ${N} 種：一次都沒有寫，原本的持倉和已賣紀錄一字不差`, !lost.length, lost.slice(0, 4)); ok('都回報沒有存，不推播、不留已送出的紀錄', !said.length, said.slice(0, 4)); ok('正例：恢復讀得到之後，同一個動作照常存好，已賣紀錄還在', !again.length, again.slice(0, 4));
    const w = []; for (const [an, route, body] of ACT) for (const [bn, v] of Object.entries(BAD)) { E = mk({ swing: v }); r = await call(E, '/swing/' + route, { body }); if (r.status < 400 || E.n.swing || E.sent.length || JSON.stringify(E.kv.swing) !== JSON.stringify(v)) w.push([an, bn, r.status, E.n]); }
    ok(`存著的內容不合格（${Object.keys(BAD).length} 種 × 5 個入口）：都不存，原本的內容留著`, !w.length, w);
    E = mk({}); const none = []; for (const [an, route, body] of ACT) { r = await call(E, '/swing/' + route, { body }); if (r.status !== 503 || 'swing' in E.kv) none.push([an, r.status]); } for (const hm of ['15:07', '15:12', '15:21', '18:00']) await tick(hm);
    ok('從來沒有這一項：怎麼按、排程怎麼跑，都不會自己建立一份空的', !none.length && !('swing' in E.kv) && !('orders' in E.kv), [none, Object.keys(E.kv)]);
    E = mk({ swing: { ...SW, scan: scan(), scanAt: `${D}T07:00:00.000Z` } }); let off = hurt('swing', () => '空'); await tick('15:07'); off(); const quiet = E.sent.length; await tick('15:12'); ok('補送收盤整理那一分鐘讀空：不送；下一輪讀得到才送', quiet === 0 && E.sent.filter(x => /收盤整理/.test(x)).length === 1, E.sent);
  });

  await sec('46-1 正例：該能存的都能存', async () => {
    const w = []; for (const [an, route, body, good] of ACT) for (const base of [SW, old]) { E = mk({ swing: base }); r = await call(E, '/swing/' + route, { body }); if (r.status !== 200 || E.n.swing !== 1 || !good(E.kv.swing) || !E.kv.swing.rev) w.push([an, !!base.rev, r.status, r.t.slice(0, 200)]); }
    ok('掃描、補登、已賣、修改、刪除，有沒有版本編號的舊資料都正常', !w.length, w);
    E = mk({ swing: ZERO }); const a = await call(E, '/swing/ingest', { body: scan() }), b = await call(E, '/swing/buy', { body: ACT[1][2] }); ok('確定是 0 筆的空帳：掃描、補登都正常', a.status === 200 && b.status === 200 && E.kv.swing.positions.length === 1 && E.kv.swing.scan.date === D, [a.t, b.t]);
    E = mk({}, { MAINT: '維護中' }); const x = (await call(E, '/backup/export')).status; E.kv.swing = clone(ZERO); E.kv.orders = { date: '2026-01-01', rows: [] }; const y = await call(E, '/backup/export'); delete E.env.MAINT; E.kv.beat = null; await tick('15:00'); await tick('15:01');
    const s = [(await call(E, '/swing/ingest', { body: scan() }, at('15:02'))).status, (await call(E, '/swing/buy', { body: ACT[1][2] }, at('15:02'))).status, (await call(E, '/orders', { body: { date: D, rows: [row()] } }, at('15:02'))).status]; await tick('18:00');
    ok('第一次建立（照 SETUP.md，Manson 親手新增兩筆）：下載是 0 筆，之後掃描、補登、存表、每日備份都正常', x === 503 && y.status === 200 && y.j.data.positions.length === 0 && s.join() === '200,200,200' && T.bks(E).length === 1, [x, y.t, s, Object.keys(E.kv)]);
    const inp = []; for (const [route, body] of [['sell', { id: 'a', price: 110, date: '12/24' }], ['sell', { id: 'a', price: 110, date: '<b>' }]]) { E = mk({ swing: SW }); r = await call(E, '/swing/' + route, { body }); if (r.status !== 400 || E.n.swing || !/日期/.test(r.t) || /12\/24|<b>/.test(r.t)) inp.push(r.t); }
    ok('賣出日期打錯：說明原因、不存，不會存進去之後把整份鎖住', !inp.length, inp);
  });

  await sec('46-1 網頁讀資料：不知道就說不知道', async () => {
    for (const [name, c] of [['正常版', call], ['安全版', safe]]) {
      const w = []; for (const [p, key, kv] of [['/swing/state', 'swing', { swing: SW }], ['/orders', 'orders', { orders: table([row()]) }]]) for (const m of ['空', '錯', { v: {} }, { v: '{壞掉' }]) { E = mk(kv); const off = hurt(key, () => m); r = await c(E, p); off(); if (r.status !== (m === '空' ? 503 : 500) || r.j.positions || r.j.rows || !r.j.unknown || !r.j.error) w.push([p, m, r.status, r.t.slice(0, 200)]); }
      for (const p of ['/swing/state', '/orders']) { E = mk({}); r = await c(E, p); if (r.status !== 503 || r.j.positions || r.j.rows) w.push([p, '沒有這一項', r.status]); }
      ok(`${name}：持倉和掛單表讀空、讀錯、壞掉、沒有這一項：都不回 0 筆，說明讀不到`, !w.length, w);
      E = mk({ swing: ZERO, orders: table([]) }); const a = await c(E, '/swing/state'), b = await c(E, '/orders'); ok(`${name}：正例：確實 0 筆：照樣回 0 筆`, a.status === 200 && a.j.positions.length === 0 && b.status === 200 && b.j.rows.length === 0, [a.t, b.t]);
      E = mk({}); r = await c(E, '/swing/state'); ok(`${name}：持倉讀不到時，監控名單照樣給（盯盤不受影響）`, r.j.watch && r.j.watch.list.length === 8, r.t);
    }
    E = mk({ swing: BAD.有一筆缺價格 }); r = await call(E, '/swing/state'); ok('有一筆不合格：看得到資料，但全部標先核對、鎖住，寫明哪裡不對', r.status === 200 && r.j.locked && r.j.positions.length === 2 && r.j.positions.every(p => p.chk) && /缺代號、日期、價格或股數/.test(r.j.why), r.t);
  });

  await sec('46-1 掛單表：不能被空白的誤蓋', async () => {
    const w = [], T1 = table([row()]); for (const m of ['空', '錯', { v: {} }, { v: '{壞掉' }]) for (const rows of [[], [row({ code: '9998' })]]) for (const base of [undefined, T1.set]) { E = mk({ orders: T1 }); const off = hurt('orders', () => m); r = await call(E, '/orders', { body: { date: D, rows, base } }); off(); if (r.status < 500 || E.n.orders || E.kv.orders.rows[0].code !== '9999') w.push([m, rows.length, base, r.status]); }
    ok('現在的表讀不到：空白表、新表都不存，原本的留著', !w.length, w);
    const c = async (o, body) => { E = mk({ orders: o }); r = await call(E, '/orders', { body: { date: D, ...body } }); return [r.status, E.kv.orders.rows.length, E.n.orders || 0].join(); };
    ok('畫面沒讀到表、按存的時候剛好恢復：空白表不會把原本的清掉', await c(T1, { rows: [] }) === '409,1,0' && await c(T1, { rows: [], base: 'x' }) === '409,1,0' && /重新整理/.test(r.t), r.t);
    ok('正例：看過現在的表再清空：照清', await c(T1, { rows: [], base: T1.set }) === '200,0,1', r.t); ok('正例：很舊的表沒有存檔時間：看過也能清', await c(table([row()], { set: undefined }), { rows: [], base: '' }) === '200,0,1', r.t);
    ok('正例：整份換新的表：照存（舊網頁沒帶存檔時間也可以）', await c(T1, { rows: [row({ code: '9998' }), row({ code: '9997' })] }) === '200,2,1', r.t); ok('正例：本來就是空白的表再存空白：照存', await c(table([]), { rows: [] }) === '200,0,1', r.t);
    ok('正例：舊表有重複、價位看不懂：看得到，也能換成正確的表', await c(table([row(), row({ b1: '九十四' })]), { rows: [row()] }) === '200,1,1' && (await call(mk({ orders: table([row(), row()]) }), '/orders')).j.rows.length === 2, r.t);
  });

  await sec('46-2 裡面有一筆壞資料：不能算成功的備份', async () => {
    const p = o => ({ swing: { ...SW, positions: [P(o)] } }), o = x => ({ orders: table([row(x)]) }), B = { 持倉缺日期: p({ date: undefined }), 持倉缺買進價: p({ price: undefined }), 持倉缺股數: p({ shares: undefined }), 持倉股數是文字: p({ shares: '777' }), 停損線是文字: p({ stop: '90' }), 持倉代號不對: p({ code: 'ABC' }), 持倉有一筆是空的: { swing: { ...SW, positions: [null] } }, 同一筆兩次: { swing: { ...SW, positions: [P(), P()] } }, 持倉和已賣同一筆: { swing: { ...SW, closed: [sold({ id: 'a' })] } },
      賣出日期不對: { swing: { ...SW, closed: [sold({ sellDate: '12/1' })] } }, 掛單第一批是文字: o({ b1: '九十四' }), 掛單停損是負的: o({ stop: -1 }), 掛單代號不對: o({ code: 'x' }), 掛單有重複: { orders: table([row(), row()]) }, 掛單日期不存在: { orders: table([row()], { date: '2026-02-30' }) }, 掛單有一列是空的: { orders: table([null]) } }, full = { swing: SW, orders: table([row()]) };
    const w = [], day = [], keep = []; for (const [name, x] of Object.entries(B)) {
      const kv = { ...clone(full), ...clone(x), beat: { at: at('13:58') } }, file = await T.file({ positions: kv.swing.positions, closed: kv.swing.closed, orders: kv.orders }); E = mk(kv); const was = JSON.stringify([E.kv.swing, E.kv.orders]), a = await call(E, '/backup/export'), b = await safe(E, '/backup/export'), c = await call(E, '/backup/restore', { body: { backup: file } }), now = await call(E, '/backup/restore', { body: { backup: await T.file({ ...ZERO, orders: table([]) }) } });
      if (a.status !== 500 || b.status !== 500 || a.j.data || b.j.data || !/內容不合格/.test(a.t) || a.t !== b.t || c.status !== 400 || now.j.status !== 'unknown') w.push([name, a.status, b.status, c.status, now.j.status, a.t.slice(0, 200)]);
      await tick('18:00'); const none = !T.bks(E).length, fail = (await call(E, '/backup/list', {}, at('18:00'))).j.fail; if (JSON.stringify([E.kv.swing, E.kv.orders]) !== was) keep.push(name); E.kv.swing = clone(full.swing); E.kv.orders = clone(full.orders); await tick('18:01'); const L = T.bks(E), l2 = (await call(E, '/backup/list', {}, at('18:02'))).j; if (!none || !fail || L.length !== 1 || E.kv[L[0]].data.positions.length !== 1 || l2.fail) day.push([name, none, fail, L, l2]);
    }
    ok(`共 ${Object.keys(B).length} 種：正常版、安全版都不給檔案，說明一樣；比對也都不收`, !w.length, w); ok('每日備份：不存、留下失敗紀錄；修好之後 18:01 存成一份', !day.length, day); ok('原本的內容都沒有被改寫或丟掉', !keep.length, keep);
    const G = { 正常: full, 確實零筆: { swing: ZERO, orders: table([]) }, 補登還沒有停損線: { ...full, swing: { positions: [P({ A: null, stop: null, initStop: null })], closed: [] } }, 很舊的持倉沒有後來才有的欄位: { ...full, swing: { positions: [{ id: 'a', code: '9999', date: '2026-10-01', price: 100, shares: 1 }], closed: [{ id: 'b', code: '9998', date: '2026-10-01', price: 100, shares: 1, sellDate: '2026-10-09' }] } }, 標著先核對的: { ...full, swing: { ...SW, positions: [P({ chk: 'stale', err: 'x' })] } }, 掛單表沒有存檔時間: { ...full, orders: table([row()], { set: undefined }) }, 有程式不認得的欄位: { ...full, swing: { ...SW, positions: [P({ later: 1 })] } } }, g = [];
    for (const [name, x] of Object.entries(G)) { E = mk({ ...clone(x), beat: { at: at('13:58') } }); const a = await call(E, '/backup/export'), b = await safe(E, '/backup/export'), c = await call(E, '/backup/restore', { body: { backup: a.j } }); await tick('18:00'); if (a.status !== 200 || b.j.sum !== a.j.sum || JSON.stringify(a.j.data) !== JSON.stringify({ positions: E.kv.swing.positions, closed: E.kv.swing.closed, orders: E.kv.orders }) || c.j.status !== 'same' || T.bks(E).length !== 1) g.push([name, a.t.slice(0, 200), c.t.slice(0, 200), T.bks(E)]); }
    ok(`正例：${Object.keys(G).length} 種合格的資料：兩版都能下載、內容是原文、比對一致、每日備份成功`, !g.length, g);
    const h = []; for (const [name, c] of [['正常版', call], ['安全版', safe]]) { E = mk({ 'bk:2026-12-20': await T.file({ positions: [{ id: 'a', code: '9999' }], closed: [], orders: null }), 'bk:2026-12-21': await T.file({ positions: [P()], closed: [], orders: null }) }); const a = await c(E, '/backup/export?key=bk:2026-12-20'), b = await c(E, '/backup/export?key=bk:2026-12-21'); if (a.status !== 200 || !/沒有通過檢查/.test(a.j.unverified || '') || a.j.data.positions[0].id !== 'a' || !/歷史部分/.test(b.j.unverified || '') || b.j.data.positions[0].id !== 'a') h.push([name, a.t, b.t]); }
    ok('以前存的備份：不合格的照原樣拿得回來，但註明沒有通過檢查；缺掛單表的註明是部分資料', !h.length, h);
  });

  await sec('46-3 先前成功的備份不會被換掉', async () => {
    const start = () => { E = mk({ swing: SW, orders: table([row()]), beat: { at: at('13:58') } }); }, blind = () => { const { get, list } = E.env.KV; E.env.KV.get = async (k, t) => (k.startsWith('bk:') ? null : get(k, t)); E.env.KV.list = async o => ({ keys: (await list(o)).keys.filter(x => !x.name.startsWith('bk:' + D)) }); return () => { E.env.KV.get = get; E.env.KV.list = list; }; };
    start(); await tick('18:00'); const [k0] = T.bks(E), first = JSON.stringify(E.kv[k0]); E.kv.swing.positions[0].shares = 222; let off = blind(); for (const m of ['18:01', '18:02', '18:03']) await tick(m); off(); let L = T.bks(E);
    ok('今天的備份看不到、現在的資料合格但不同：第一份一字不差，新的另外存', L.length === 4 && JSON.stringify(E.kv[k0]) === first && L.slice(1).every(k => E.kv[k].data.positions[0].shares === 222) && L.every(k => E.n[k] === 1), [L, E.n]);
    r = (await call(E, '/backup/list', {}, at('18:05'))).j; const a = await call(E, '/backup/export?key=' + k0); ok('恢復之後：每一份都列得出來、第一份拿得回來，也不說失敗', r.list.length === 4 && !r.fail && a.j.data.positions[0].shares === 777, [r, a.t]); await tick('18:06'); ok('看得到之後：不再多存', T.bks(E).length === 4, T.bks(E));
    start(); await tick('18:00'); off = blind(); await go(E, at('18:00'), async () => {}); await tick('18:00'); off(); L = T.bks(E); ok('同一分鐘跑了兩次：也不會互相蓋掉', L.length === 2 && L.every(k => E.n[k] === 1), E.n);
    start(); await tick('18:00'); off = blind(); const o2 = hurt('orders', () => '空'); await tick('18:01'); r = (await call(E, '/backup/list', {}, at('18:01'))).j; o2(); off(); const l2 = (await call(E, '/backup/list', {}, at('18:02'))).j; ok('備份看不到、掛單表也讀空：不存、不說成功；恢復後第一份還在，不再說失敗', T.bks(E).length === 1 && r.fail && !r.list.length && !l2.fail && l2.list.length === 1, [r, l2]);
    start(); for (const m of ['18:00', '18:01', '18:09', '18:10']) await tick(m); ok('正例：平常的日子只存一份', T.bks(E).length === 1 && E.ttl[T.bks(E)[0]] === 40 * 86400, E.n);
    start(); E.kv['bk:' + D] = await T.file({ positions: [P()], closed: [], orders: table([row()]) }); await tick('18:00'); ok('正例：今天已經有舊名稱、完整合格的備份：認得，不再存、不改它', T.bks(E).join() === 'bk:' + D && !E.n['bk:' + D], T.bks(E));
    start(); let i = 0; E.putFail = k => k.startsWith('bk:') && ++i <= 2; await tick('18:00'); const none = !T.bks(E).length; await tick('18:01'); ok('正例：寫入失敗：這一分鐘沒有，下一分鐘補存一份', none && T.bks(E).length === 1, E.n);
    start(); const ls = E.env.KV.list; E.env.KV.list = async () => { throw new Error('KV LIST failed'); }; await tick('18:00'); E.env.KV.list = ls; const n0 = T.bks(E).length; await tick('18:01'); ok('正例：清單讀取出錯：這一分鐘不存，下一分鐘補存', n0 === 0 && T.bks(E).length === 1, T.bks(E));
    await tick('18:00', NEXT); ok('正例：隔天照常另存一份', T.bks(E, NEXT).length === 1 && T.bks(E).length === 1, Object.keys(E.kv));
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
