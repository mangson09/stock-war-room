/*
 * ChatGPT 44 號檔的反例：node swing/test-review44.js
 *   44-1：備份、下載、比對時讀到空的或讀錯，不能當成「沒有資料」
 *   44-2：判定一不一致和列出來的差異要用同一套，不同就一定列得出來
 * 全部用假資料、假時間，不連網路。WORKER_FILE、SAFE_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path'), T = require('./fake.js'), { D, PREV, at, mk, go, P } = T;
(async () => {
  const W = await T.load([]), call = T.caller(W), safe = T.caller(await T.load([], process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js'))), clone = x => JSON.parse(JSON.stringify(x));
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c && !process.env.SHOW ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1500)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const row = o => ({ code: '9999', name: '測試', b1: 94, b2: null, keep: null, stop: 90, stopBy: '1h', ...o }), table = (R, d = D) => ({ date: d, set: `${d}T00:55:00.000Z`, rows: R });
  const sold = o => P({ id: 'c1', code: '7777', sellDate: '2026-12-01', sellPrice: 120, why: '其他', retPct: 19, R: 2, pnl: 1000, ...o });
  const full = { swing: { positions: [P()], closed: [sold()], rev: 'r' }, orders: table([row()]) }, zero = { swing: { positions: [], closed: [], rev: 'r' }, orders: table([]) };
  const look = async (b, hm = '15:00') => (await call(E, '/backup/restore', { body: { backup: clone(b) } }, at(hm))).j, save = async kv => (await call(mk(clone(kv)), '/backup/export')).j;
  // 只改「讀」：被藏起來的 key 回空的或拋錯，真正存的 E.kv 不動。times = 只影響前幾次
  const hide = (keys, mode, times = Infinity) => { const g = E.env.KV.get, c = {}; E.env.KV.get = async (k, t) => { if (keys.includes(k) && mode !== '正常' && (c[k] = (c[k] || 0) + 1) <= times) { if (mode === '拋錯') throw new Error('KV GET failed'); return null; } return g(k, t); }; return () => { E.env.KV.get = g; }; };
  const rows = d => d.positions.changed.length + d.positions.added.length + d.positions.gone.length + d.closed.changed.length + d.closed.added.length + d.closed.gone.length + d.orders.changed.length + d.orders.added.length + d.orders.gone.length + (d.table || []).length;
  const tick = async hm => { try { await go(E, at(hm), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); } catch (e) { /* 這一分鐘中斷 */ } };
  const KEYS = [['swing'], ['orders'], ['swing', 'orders']], emptyOld = await T.file({ positions: [], closed: [], orders: null });

  await sec('44-1 比對和下載：讀不到就是不知道', async () => {
    const files = { 空的備份: await save(zero), 沒有掛單表的空備份: emptyOld, 跟現在一樣的備份: await save(full), 手動複製的空資料: { positions: [], closed: [] }, 手動複製的同樣資料: { positions: [P()], closed: [sold()] } };
    const wrong = [], count = [], dl = []; let N = 0;
    for (const keys of KEYS) for (const mode of ['讀空', '拋錯']) for (const [name, b] of Object.entries(files)) {
      N++; E = mk(clone(full)); const was = JSON.stringify(E.kv), off = hide(keys, mode), raw = /手動/.test(name); r = await look(b); off();
      if (r.same || r.status === 'same' || !r.note || JSON.stringify(E.kv) !== JSON.stringify({ ...JSON.parse(was), beat: E.kv.beat })) wrong.push([keys, mode, name, r]);
      if (keys.includes('swing') ? r.now.positions !== null || r.now.closed !== null || r.match.swing !== null || r.status !== 'unknown' : r.now.positions !== 1) count.push([keys, mode, name, r]); if (keys.includes('orders') ? r.now.orders !== null || r.match.orders !== null : !raw && r.now.orders !== 1) count.push([keys, mode, name, r]);
    }
    ok(`共 ${N} 種：都不說一致，有寫明讀不到，資料沒動`, !wrong.length, wrong.slice(0, 3)); ok('讀不到的那一份顯示不知道，不顯示 0；讀得到的那一份照樣顯示', !count.length, count.slice(0, 3));
    for (const keys of KEYS) for (const mode of ['讀空', '拋錯']) for (const [who, f] of [['正常版', call], ['安全版', safe]]) { E = mk(clone(full)); const off = hide(keys, mode); r = await f(E, '/backup/export').catch(e => ({ status: 'throw', t: e.message })); off(); if (r.status !== (mode === '讀空' ? 503 : 500) || (r.j && r.j.data) || !/沒有做成備份檔/.test(r.t)) dl.push([who, keys, mode, r.status, r.t.slice(0, 200)]); }
    ok('下載：正常版和安全版，單一份或兩份讀不到，都不給備份檔，也說明原因', !dl.length, dl);
    E = mk(clone(full)); let off = hide(['swing', 'orders'], '讀空', 1); const a = [(await call(E, '/backup/export')).status, (await call(E, '/backup/export')).status]; off(); off = hide(['orders'], '讀空', 1); const b = [(await look(files.跟現在一樣的備份)).status, (await look(files.跟現在一樣的備份)).status]; off(); ok('只有一次讀空：那一次不算，下一次就正常', a.join() === '503,200' && b.join() === 'unknown,same', [a, b]);
    const odd = []; for (const [k, v] of [['swing', {}], ['swing', { positions: [P()] }], ['swing', []], ['swing', '{壞掉'], ['orders', {}], ['orders', { rows: 1 }], ['orders', 'null'], ['orders', '{壞掉']]) { E = mk({ ...clone(full), [k]: v }); const x = await call(E, '/backup/export'), y = await look(files.空的備份); if (x.status === 200 || y.same || y.status !== 'unknown') odd.push([k, v, x.status, y]); } ok('存的內容缺欄位或壞掉：不能下載成正常備份，也不說一致', !odd.length, odd);
    E = mk({ ...clone(full), orders: table([row(), row()]) }); r = await look(files.跟現在一樣的備份); ok('現在的掛單表有重複、不能逐筆比對：說不知道，不說一致，持倉照樣比', r.status === 'unknown' && r.match.swing === true && r.match.orders === null && /掛單表/.test(r.note), r);
  });

  await sec('44-1 每日自動備份：讀不到就不存，下一分鐘再試', async () => {
    const wrong = [], one = () => { const L = T.bks(E); return L.length === 1 ? L[0] : L.length ? '不只一份' : '沒有'; };
    for (const keys of KEYS) for (const mode of ['讀空', '拋錯']) {
      E = mk({ ...clone(full), beat: { at: at('13:58') } }); let off = hide(keys, mode); await tick('18:00'); off(); const none = !T.bks(E).length, list = (await call(E, '/backup/list', {}, at('18:00'))).j; await tick('18:01'); await tick('18:02'); const key = one(), b = E.kv[key], l2 = (await call(E, '/backup/list', {}, at('18:03'))).j;
      if (!none || !list.fail || list.fail.day !== D || list.list.length || !b || b.data.positions.length !== 1 || b.data.closed.length !== 1 || b.data.orders.rows.length !== 1 || E.n[key] !== 1 || l2.fail || l2.list.length !== 1) wrong.push([keys, mode, none, list, l2, E.n]);
    }
    ok('18:00 讀不到（單一份或兩份，讀空或拋錯）：不占用當天的名稱、留下失敗紀錄；18:01 存成完整的一份，只寫一次，失敗紀錄不再顯示', !wrong.length, wrong);
    E = mk({ ...clone(full), beat: { at: at('13:58') }, 'bk:2026-12-21': { old: 1 } }); let off = hide(['orders'], '讀空'); for (let m = 0; m < 12; m++) await tick('18:' + String(m).padStart(2, '0')); off(); r = (await call(E, '/backup/list', {}, at('18:15'))).j;
    ok('整段時間都讀不到：當天沒有備份、不假裝成功，前一天的還在，畫面看得到失敗', !T.bks(E).length && E.kv['bk:2026-12-21'].old === 1 && r.fail && r.fail.names === '掛單表' && E.n.bkFail === 10 && !E.sent.length, [r, E.n, E.sent]);
    E = mk({ ...clone(full), beat: { at: at('13:58') } }); await tick('18:00'); let key = one(); const first = JSON.stringify(E.kv[key]); off = hide(['swing', 'orders'], '讀空'); await tick('18:01'); off(); ok('已經存好的完整備份，不會被後來讀空的蓋掉', JSON.stringify(E.kv[key]) === first && E.n[key] === 1 && !E.kv.bkFail, E.n);
    E = mk({ ...clone(full), beat: { at: at('13:58') } }); await tick('18:00'); key = one(); off = hide(['swing', 'orders'], '讀空'); { const l = E.env.KV.list; E.env.KV.list = async () => ({ keys: [] }); await tick('18:01'); E.env.KV.list = l; } off(); ok('連「今天存過沒有」也讀空：不會用空的蓋掉，畫面以真的有的那份為準', JSON.stringify(E.kv[key].data.positions.length) === '1' && E.n[key] === 1 && !(await call(E, '/backup/list', {}, at('18:03'))).j.fail, E.n);
    E = mk({ ...clone(full), beat: { at: at('13:58') } }); { let i = 0; E.putFail = k => k.startsWith('bk:') && ++i === 1; } await tick('18:00'); await tick('18:01'); key = one(); ok('正例：讀得到、寫入失敗一次：照樣補存', E.kv[key] && E.kv[key].data.positions.length === 1, E.n);
    E = mk({ ...clone(full), beat: { at: at('13:58') } }, { MAINT: '維護中' }); await tick('18:00'); ok('維護模式中：不存備份，也不留失敗紀錄（跟以前一樣）', !T.bks(E).length && !E.kv.bkFail, Object.keys(E.kv));
  });

  await sec('44-1 真的沒有資料：照樣備份得成', async () => {
    E = mk({ ...clone(zero), beat: { at: at('13:58') } }); const b = await call(E, '/backup/export'), s = await safe(E, '/backup/export'); r = await look(b.j); await tick('18:00');
    ok('正例：確實存著 0 筆：下載、比對、每日備份都成功，兩版內容一樣', b.status === 200 && b.j.data.positions.length === 0 && b.j.data.orders.rows.length === 0 && s.j.sum === b.j.sum && r.status === 'same' && r.now.positions === 0 && r.now.orders === 0 && T.bks(E).length === 1, [b.t, r]);
    E = mk({}); const a = (await call(E, '/backup/export')).status; E.kv.swing = { positions: [], closed: [] }; const i = await call(E, '/swing/ingest', { body: { v: 1, date: D, made: `${D}T06:50:00.000Z`, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [] } }); const c = await call(E, '/backup/export'); E.kv.orders = { date: D, rows: [] }; const o = await call(E, '/orders', { body: { date: D, rows: [] } }), d = await call(E, '/backup/export');
    ok('正例：第一次安裝：什麼都沒有時說不知道；Manson 親手建立明確的 0 筆之後，掃描、存表、備份都正常', a === 503 && i.status === 200 && c.status === 503 && /掛單表/.test(c.t) && !/持倉/.test(c.j.error) && o.status === 200 && d.status === 200 && d.j.data.positions.length === 0, [a, i.t, c.t, o.t, d.t]);
    E = mk(clone(zero)); r = await look(await save(full)); ok('正例：確實 0 筆，跟有資料的備份比：說不同，列出備份裡的每一筆和重新輸入要用的欄位', r.status === 'diff' && r.now.positions === 0 && r.diff.positions.added.length === 1 && ['買進日', '買進價', '股數', '市場'].every(k => r.diff.positions.added[0].f.some(x => x[0] === k)) && r.diff.orders.added.length === 1, r);
  });

  await sec('44-2 不同就一定列得出來', async () => {
    const bk = await save(full); E = mk(clone(full)); r = await look(bk); ok('正例：完全一樣：一致，沒有差異列', r.same && r.status === 'same' && rows(r.diff) === 0 && r.match.swing === true && r.match.orders === true && !r.note, r);
    const miss = [], tried = [];
    const pos = { code: '9998', name: '別的', mkt: 'otc', date: '2026-10-02', price: 101, shares: 5, A: 5, adj: 2, sf: 2, hiClose: 106, stop: 91, initStop: 91, last: 101, lastDate: D, days: 11, skip: 1, pnlPct: 3, trailOn: true, broke: true, expire: true, expireTomorrow: true, split: { d: '2026-11-01', s: 2 } };
    const cl = { ...pos, sellDate: '2026-12-02', sellPrice: 121, why: '停損', retPct: 20, R: 3, pnl: 1001 }, od = { code: '9998', name: '別的', b1: 95, b2: 96, keep: 97, stop: 91, stopBy: 'close' };
    for (const [part, F, f] of [['持倉', pos, (kv, k, v) => { kv.swing.positions[0][k] = v; }], ['交易紀錄', cl, (kv, k, v) => { kv.swing.closed[0][k] = v; }], ['掛單表', od, (kv, k, v) => { kv.orders.rows[0][k] = v; }], ['掛單表', { 日期: PREV }, (kv, k, v) => { kv.orders.date = v; }]]) for (const [k, v] of Object.entries(F)) {
      E = mk(clone(full)); f(E.kv, k, v); tried.push(k); r = await look(bk); if (r.same || r.status !== 'diff' || rows(r.diff) < 1) miss.push([part, k, r.status, rows(r.diff)]);
    }
    ok(`每一個欄位單獨改掉（共 ${tried.length} 種）：都判定不同，也都列得出來`, !miss.length, miss);
    E = mk(clone(full)); E.kv.swing.positions[0].code = '9998'; E.kv.swing.positions[0].mkt = 'otc'; r = await look(bk); ok('代號、市場不同：寫出中文名稱和兩邊的值', JSON.stringify(r.diff.positions.changed[0].f) === '[["代號","9998","9999"],["市場","上櫃","上市"]]', r.diff.positions);
    E = mk(clone(full)); E.kv.swing.positions[0].last = 99; r = await look(bk); ok('每天自動重算的欄位也列出來，並註明是自動算的', /自動算的/.test(JSON.stringify(r.diff.positions.changed)), r.diff.positions);
    E = mk(clone(full)); E.kv.swing.positions[0].id = 'new1'; r = await look(bk); ok('重新登記過（編號不同）：對到同一檔，只列編號，不說成多一筆少一筆', r.status === 'diff' && !r.diff.positions.added.length && !r.diff.positions.gone.length && /系統編號/.test(JSON.stringify(r.diff.positions.changed)), r.diff.positions);
    const two = clone(full); two.swing.positions.push(P({ id: 'b', code: '9997' })); two.orders.rows.push(row({ code: '9997' })); const b2 = await save(two); E = mk(clone(two)); E.kv.swing.positions.reverse(); E.kv.orders.rows.reverse(); E.kv.swing.positions[0].chk = 'stale'; E.kv.orders.set = 'x'; r = await look(b2); ok('正例：只有順序、存表時間、先核對標記不同：算一致', r.same, r);
    E = mk(clone(full)); E.kv.swing.closed = []; r = await look(bk); ok('少一筆交易紀錄：列得出來', r.status === 'diff' && r.diff.closed.added.length === 1, r);
  });

  await sec('手動複製的原始資料，和沒有掛單表的備份', async () => {
    const raw = { positions: [P()], closed: [sold()], rev: 'x', scan: {}, updated: '2026-12-22T00:00:00.000Z' };
    E = mk(clone(full)); r = await look(raw); ok('正例：持倉一樣：只說持倉和交易紀錄一致，掛單表沒有比，不算全部一致', !r.same && r.status === 'partial' && r.match.swing === true && r.match.orders === null && r.after.orders === null && /只比對持倉/.test(r.note), r);
    E = mk(clone(full)); E.kv.swing.positions[0].shares = 5; r = await look(raw); ok('正例：持倉不同：列出差異', r.status === 'diff' && rows(r.diff) === 1, r);
    E = mk({ ...clone(full), orders: '{壞掉' }); r = await look(raw); ok('掛單表讀不出來：會提醒，持倉照樣比', r.status === 'partial' && /掛單表讀不出來/.test(r.note), r);
    r = await call(E, '/backup/restore', { body: { backup: { positions: [P()] } } }); ok('缺交易紀錄的原始資料：拒絕，不當成 0 筆', r.status === 400, r.t);
    E = mk(clone(full)); r = await look(await T.file({ positions: [P()], closed: [sold()], orders: null })); ok('沒有掛單表的備份檔：掛單表算沒有比，不算一致', !r.same && r.status === 'partial' && /沒有掛單表/.test(r.note), r);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
