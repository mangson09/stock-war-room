/*
 * 退回測試：node swing/test-rollback.js
 * 新版出問題改貼 worker-safe.js 時：限制還在、不補送舊訊息、不動資料、備份讀得回來。再換回新版也要正常。
 * OLD_WORKER=舊版 worker.js 的路徑（選填）：對照直接貼回舊版會發生什麼事。
 */
'use strict';
const path = require('path');
const { D, PREV, at, load, mk, go, caller, P, Q } = require('./fake.js');
(async () => {
  let n = 0, bad = 0;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x).slice(0, 500)); };
  const S = await load([], path.join(__dirname, '..', 'worker-safe.js')), N = await load([]);
  const day = async (W, E, list) => { for (const hm of list) { await go(E, at(hm), async () => { const w = []; await W.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => w.push(p) }); for (const p of w) await p; }); } };
  const cand = { code: '8888', name: '候選甲', mkt: 'tse', close: 50, limit: 51.5, stop: 46.5, A: 2, rsi2: 10, rs60: 30 };
  const base = () => ({
    beat: { at: at('14:59') },
    swing: { scan: { v: 1, date: PREV, made: PREV + 'T07:00:00Z', buyOk: true, cands: [cand], nearMiss: [cand], hold: [], market: { date: PREV, close: 30000, trend: 1 }, universe: {} }, positions: [P({ broke: true })], closed: [], rev: 'r1', pushed: null },
    orders: { date: D, set: at('08:00'), rows: [{ code: '9999', name: '測試', b1: 90, b2: 91, keep: 92, stop: 80, stopBy: '1h' }] },
    swingFired: { pend: { 'a:close': { date: D, text: '🔴 舊版留下的賣出訊息' } } }, ordersFired: { pend: { x: { date: D, text: '舊的減碼訊息' } } },
    swingPush: { id: PREV, status: 'failed', tries: 1, first: at('07:00') }, state: { pend: [{ id: 'z', text: '恢復買進' }] },
  });
  const all = ['08:35', '08:44', '08:45', '08:46', '09:01', '10:00', '10:02', '13:20', '13:21', '13:26', '13:31', '14:00', '15:30'];
  let E = mk(base(), { NEW_BUYS: '解除限制', GH_TOKEN: 'g' }); E.rows = Q(70);
  const before = JSON.stringify(E.kv);
  await day(S, E, all);
  ok('安全版：整天只有兩則「自動提醒停用」', E.sent.length === 2 && E.sent.every(t => /安全模式/.test(t) && /不開新倉/.test(t)), E.sent);
  ok('安全版：不連 GitHub、行情，不改原本的資料', !E.urls.some(u => !u.includes('telegram')) && (() => { const k = { ...E.kv }; delete k.safeNotice; delete k.safeMode; return JSON.stringify(k) === before; })(), E.urls);
  E = mk(base()); E.tg = ['fail', 'fail', 'ok']; await day(S, E, ['08:45', '08:46', '08:47', '08:48', '08:49']);
  ok('安全版：明確失敗會再試，成功就停', E.sent.length === 1 && E.calls === 3, [E.calls, E.sent]);
  E = mk(base()); E.tg = 'timeout'; await day(S, E, ['08:45', '08:46', '08:47', '08:48']);
  ok('安全版：不確定有沒有送到就不重送', E.calls === 1, E.calls);
  E = mk(base()); E.putFail = k => k === 'safeNotice'; await day(S, E, ['08:45', '08:46']);
  ok('安全版：紀錄寫不進去就不送', E.calls === 0, E.calls);
  const s = caller(S), c = caller(N);
  E = mk(base(), { NEW_BUYS: '解除限制' });
  let r = await s(E, '/swing/state');
  ok('安全版：名單清空、限制還在、持倉先核對', r.j.cfg.newBuys === false && r.j.scan === null && r.j.positions[0].chk && !/51.5|46.5/.test(r.t), r.j);
  ok('安全版：沒有密碼讀不到', (await s(E, '/swing/state', { headers: {} })).status === 401 && (await s(E, '/orders', { headers: {} })).status === 401 && (await s(E, '/backup/export', { headers: { 'X-Key': 'bad' } })).status === 401, 0);
  const snap = JSON.stringify(E.kv);
  const posts = await Promise.all(['/swing/ingest', '/swing/buy', '/swing/sell', '/orders', '/backup/restore', '/backup/recover', '/radar/ingest', '/test'].map(p => s(E, p, { body: { confirm: true } })));
  ok('安全版：掃描、買賣紀錄、掛單、還原全部拒收', posts.every(x => x.status === 503) && JSON.stringify(E.kv) === snap && !E.sent.length, posts.map(x => x.status));
  r = await s(E, '/backup/export');
  const bk = r.j;
  r = await c(E, '/backup/restore', { body: { backup: bk } });
  ok('安全版下載的備份，新版讀得懂', r.j && r.j.preview === true && r.j.after.positions === 1, r.j);
  r = await c(E, '/backup/export');
  ok('新版的備份跟安全版的內容一樣', r.j.sum === bk.sum, [r.j.sum, bk.sum]);
  E = mk(base()); r = await s(E, '/version', { headers: {} }); const r2 = await go(E, at('10:00'), async () => { E.putFail = () => true; delete E.kv.safeMode; return s(E, '/version', { headers: {} }); }); E.putFail = null;
  ok('安全版：打開 /version 就寫好停用記號，寫不進去會明講', /記號已寫好/.test(r.t) && /還沒寫好/.test(r2.t), [r.t, r2.t]);
  E = mk(base()); E.rows = Q(100); await day(S, E, ['08:45', '10:00']); const had = E.sent.length; await day(N, E, ['10:20', '10:21', '10:22']);
  ok('安全版換回新版：舊版留下的訊息不會補送', !E.sent.slice(had).some(t => /舊版留下|舊的減碼|恢復買進/.test(t)), E.sent);
  if (process.env.OLD_WORKER) {
    const O = await load([], process.env.OLD_WORKER); E = mk(base()); E.rows = Q(100); await day(O, E, ['08:35', '08:36', '09:01', '09:02']);
    console.log('（對照）直接貼回舊版會送出：', JSON.stringify(E.sent.map(t => t.slice(0, 120))));
    console.log('（對照）舊版給網頁的名單：', JSON.stringify((await caller(O)(E, '/swing/state')).j.scan.cands));
  }
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`); process.exit(bad ? 1 : 0);
})();
