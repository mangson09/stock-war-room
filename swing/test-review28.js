/*
 * ChatGPT 28 號檔的反例：node swing/test-review28.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path');
const T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P, Q, F60 } = T;
(async () => {
  const W = await T.load(['swingIntraday', 'swingMorning', 'ordersWatch', 'runCheck', 'reportRetry', 'radarWatch']), S = await T.load([], path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W), req = async (E, p, ...a) => { const m = /restore|recover/.test(p); if (m) E.env.MAINT = '維護中'; try { return await call(E, p, ...a); } finally { if (m) delete E.env.MAINT; } };
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 700)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const ACT = /賣 1\/3|賣出「全部」|現在就掛|現在掛|明天要賣|停損成立|明天照表賣|前掛零股|🔴 賣出/;
  const acted = E => E.sent.filter(x => ACT.test(x));
  const intra = (E, hm) => go(E, at(hm), () => W.swingIntraday(E.env, at(hm))), ow = (E, hm) => go(E, at(hm), () => W.ordersWatch(E.env, at(hm)));
  // 整輪排程（跟 Cloudflare 每分鐘叫醒時一樣，全部工作一起跑）
  const tick = async (w, E, hm, d) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const scan = (o = {}, date = D) => ({ v: 1, date, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 95, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const hot = { h: '96', l: '80' }, fug = { FUGLE_KEY: 'f' };

  await sec('九個情境之 1～5：時間證據和動作期限', async () => {
    const re = async (z, t, hm = '10:31') => { E = mk({ orders: orders({ b1: 94 }, { set: `${D}T02:30:00.000Z` }) }); E.rows = Q(z, 100, { h: '95', l: '92', tlong: String(at(t)) }); await ow(E, hm); return E; };
    await re(95, '10:25'); ok('1 重存掛單表：10:25 的舊成交不算新事件', !acted(E).length, E.sent);
    E.rows = Q(95, 100, { h: '95', l: '92', tlong: String(at('10:33')) }); await ow(E, '10:33'); ok('1 正例：存表之後真的成交在門檻上，照樣提醒', acted(E).length === 1, E.sent);
    E = mk({ orders: orders({ b1: 94, b2: 95 }) }); E.rows = Q(95, 100, { h: '95', l: '92', tlong: String(at('13:30')) }); await ow(E, '13:31'); await ow(E, '13:34');
    ok('2 收盤後才看到到價：不發「現在掛單」', !acted(E).length && !E.sent.some(x => /到第一批|到第二批/.test(x.split('\n')[0])), E.sent);
    ok('2 收盤後改由收盤總結寫明到過', E.sent.some(x => /收盤對照掛單表/.test(x) && /✓到了/.test(x)), E.sent);
    E = mk({ orders: orders({ b1: 94 }) }); E.tg = 'fail'; E.rows = Q(95, 100, { h: '95', l: '92' }); await ow(E, '13:28'); E.tg = 'ok'; await ow(E, '13:31'); ok('2 13:28 沒送成功的分批提醒，13:31 不補送', !acted(E).length, E.sent);
    const st = { sym: { 9999: { hTrend: 1 } }, fired: {} };
    E = mk({ orders: orders({ stop: 90 }), state: st }); E.rows = Q(88, 100, hot); for (let m = 1; m < 30; m++) await ow(E, '13:' + String(m).padStart(2, '0'));
    ok('3 13:00 那根 K 棒查不到、沒有富果：13:30 前至少一次「待核」', E.sent.filter(x => /整點收盤待核/.test(x) && /13:00/.test(x)).length === 1, E.sent.map(x => x.split('\n')[0]));
    const many = ['1111', '2222', '3333', '4444', '5555'];
    E = mk({ orders: orders(many.map(code => ({ code, name: 'N' + code, stop: 90 }))) }, fug); E.rows = many.map(c => ({ ...Q(88, 100, hot)[1], c })); E.fugle = () => []; E.up = null;
    const F = E; for (let m = 1; m < 20; m++) await ow(F, '10:' + String(m).padStart(2, '0'));
    ok('3 五檔同時缺 K 棒：每一檔都查過，也都有待核', many.every(c => F.urls.some(u => u.includes('candles/' + c)) && F.sent.some(x => x.includes('N' + c) && /待核/.test(x))), F.sent.map(x => x.split('\n')[0]));
    for (const [why, o] of [['缺成交時間', { tlong: '' }], ['成交時間在未來', { tlong: String(at('13:40')) }], ['成交停在 13:00', { tlong: String(at('13:00')) }], ['時間戳很新，但最近成交時刻停在 12:50', { d: '20261222', t: '12:50:00' }]]) {
      E = mk({ swing: { positions: [P()] } }); E.rows = Q(85, 100, o); for (const t of ['13:21', '13:22', '13:27']) await intra(E, t);
      ok(`4 13:21 ${why}：只請核對，不叫賣`, !acted(E).length && E.sent.length === 1 && /核對/.test(E.sent[0]), E.sent);
    }
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85); await intra(E, '13:21'); ok('4 正例：13:21 真成交且時間是新的，照樣提醒賣出', acted(E).length === 1, E.sent);
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85, 100, { tlong: String(at('13:30')) }); await intra(E, '13:31'); await intra(E, '13:34');
    ok('5 13:31 才看到收盤跌破：只寫事實，不叫你現在掛單', !acted(E).length && E.sent.length === 1 && /已收盤/.test(E.sent[0]), E.sent);
    E = mk({ swing: { positions: [P({ days: 59 })] } }); E.tg = 'fail'; E.rows = Q(100, 100); await intra(E, '13:29'); E.tg = 'ok'; await intra(E, '13:31'); ok('5 滿 60 天的賣出提醒，13:31 不補送', !acted(E).length, E.sent);
    // 監控股盤中提醒
    const now0 = at('10:00'), slot = { dSlot: '2026-12-22:pre', dTrend: 1, hTrend: -1, hUpper: 90 }, sym = Object.fromEntries(['TAIEX', 'TPEx', '2344', '2351', '2449', '2472', '6451', '3363', '4991', '2330'].map(k => [k, { ...slot, hSlot: '2026-12-22:5', ma60: 1 }]));
    E = mk({ state: { sym, fired: {} } }); E.rows = [{ ...Q(95)[1], c: '2344' }]; await go(E, at('13:32'), () => W.runCheck(E.env, at('13:32'))); ok('5 監控股「碰到減碼價賣 1/3」收盤後不發', !acted(E).length, E.sent);
  });

  await sec('九個情境之 6～8：還原後的解除條件', async () => {
    const un = async (u, s = {}, now = at('15:00')) => { E = mk({ swing: { scan: scan({ made: `${PREV}T07:00:00.000Z` }, PREV), positions: [P({ chk: 'restored', rs: 'L', err: '還原' })], closed: [], rev: 'r' } }); const pv = (await req(E, '/swing/state', {}, now)).j.positions[0].pv; await req(E, '/swing/ingest', { body: scan({ made: new Date(now - 60000).toISOString(), positions: [{ ...up(u), pv }], ...s }) }, now); return E.kv.swing.positions[0].chk; };
    ok('6 個股日線沒有日期：不解除', await un({ lastDate: undefined }) === 'restored', E.kv.swing.positions);
    ok('7 個股日期比掃描日還晚：不解除', await un({ lastDate: NEXT }) === 'restored', E.kv.swing.positions);
    ok('8 整批資料停在前一天：不解除', await un({ lastDate: PREV }, { date: PREV }) === 'restored', E.kv.swing.positions);
    ok('8 盤中算的（10:30，當天 K 棒還沒收完）：不解除', await un({}, {}, at('10:30')) === 'restored', E.kv.swing.positions);
    ok('8 最高收盤或天數缺漏：不解除', await un({ hiClose: null }) === 'restored', E.kv.swing.positions);
    ok('正例：同一版本、日期全部對上、收盤後算的，解除', await un({}) === undefined, E.kv.swing.positions);
    ok('正例：隔天開盤前補算前一個交易日，解除', await un({}, {}, at('07:00', NEXT)) === undefined, E.kv.swing.positions);
  });

  await sec('九個情境之 9：推播狀態（畫面在 test-pages.js）', async () => {
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85); E.tg = 'timeout'; await intra(E, '13:21'); await intra(E, '13:25'); r = await req(E, '/swing/state', {}, at('13:35'));
    ok('9 盤中提醒不確定有沒有送到：網頁拿得到則數', r.j.lost && r.j.lost.unsure === 1, r.j.lost);
  });

  await sec('結果不明之後不重複催辦', async () => {
    const seq = async (f, a, b) => { E.tg = 'timeout'; await f(a); const k = E.sent.length; E.tg = 'ok'; await f(b); return E.sent.slice(k); };
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85); r = await seq(t => intra(E, t), '13:21', '13:25'); ok('波段 13:20 跌破', r.length === 1 && !ACT.test(r[0]) && !/777/.test(r[0]) && /核對/.test(r[0]), r);
    E = mk({ orders: orders({ b1: 94 }) }); E.rows = Q(95, 100, { h: '95', l: '92' }); r = await seq(t => ow(E, t), '10:05', '10:09'); ok('處理帳第一批', r.length === 1 && !ACT.test(r[0]) && /核對/.test(r[0]), r);
    E = mk({ orders: orders({ stop: 90 }) }, fug); E.fugle = F60({ '09:00': 88, '10:00': 88 }); E.rows = Q(88, 100, hot); r = (await seq(t => ow(E, t), '10:03', '10:08')).filter(x => /收盤跌破/.test(x)); ok('處理帳 1 小時收盤跌破', r.length === 1 && !ACT.test(r[0]), r);
    E = mk({ swing: { scan: scan({}, PREV), positions: [P({ broke: true, last: 89 })] } }); r = await seq(t => go(E, at(t), () => W.swingMorning(E.env, at(t))), '08:36', '08:42'); ok('早上掛單提醒', r.length === 1 && !ACT.test(r[0]) && !/777/.test(r[0]), r);
    E = mk({ swing: { positions: [P()] } }); E.tg = 'timeout'; await req(E, '/swing/ingest', { body: scan({ positions: [up({ last: 80 })] }) }); E.tg = 'ok'; E.sent = []; await go(E, at('15:07'), () => W.reportRetry(E.env, at('15:07')));
    ok('收盤整理：整份可以再送一次，但不附賣出動作和股數', E.sent.length === 1 && /收盤整理/.test(E.sent[0]) && !ACT.test(E.sent[0]) && !/777/.test(E.sent[0]), E.sent);
  });

  const base = () => ({ swing: { scan: scan({ hold: [{ code: '2344', name: '華邦電', close: 100, trend: -1, upper: 105, lower: 90 }] }, PREV), scanAt: `${PREV}T07:00:00.000Z`, positions: [P({ broke: true })], closed: [], rev: 'r1' }, orders: orders({ b1: 94, stop: 90 }) });
  const hotState = () => ({ sym: Object.fromEntries(['TAIEX', 'TPEx', '2344', '2351', '2449', '2472', '6451', '3363', '4991', '2330'].map(k => [k, { dSlot: `2026-12-22:pre`, hSlot: '2026-12-22:1', dTrend: -1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1 }])), fired: {}, pend: [{ id: 'h:2344:::1', kind: 'h', code: '2344', sig: 1, dir: -1, at: at('10:00'), s: { t: at('09:00'), dir: -1, entry: 90, stop: 95, targets: [1, 2, 3] } }] });
  const radar = () => ({ cur: { v: 1, mode: 'eve', date: PREV, made: `${PREV}T14:00:00.000Z`, score: 0, state: { icon: '🟡', label: '中性', lvl: 'yellow' }, tt: { trend: 1 }, lights: [], A: { swing: 'x', swingHeld: 'x', hold: '賣 1/3' }, triggers: [{ sym: 'TAIEX', op: '>', p: 100, why: '站上 100', dir: 1 }] }, at: `${D}T00:20:00.000Z`, pushed: {} });
  const market = E => { E.rows = [...Q(95, 100, { h: '96', l: '80' }), { ...Q(95)[1], c: '2344' }]; };

  await sec('鎖定時所有動作出口一起停', async () => {
    const times = ['08:36', '08:41', '09:02', '10:05', '10:11', '13:21', '13:26', '13:32', '15:07', '15:21', '18:00'];
    E = mk({ ...base(), state: hotState(), radar: radar(), restoreLock: { id: 'L', pre: 'bk:pre-1' } }, { GH_TOKEN: 'g', ...fug }); market(E); E.fugle = () => [];
    for (const t of times) await tick(W, E, t);
    ok('整輪排程跑一整天：只收到停用通知', !acted(E).length && E.sent.length === 1 && /停損/.test(E.sent[0]) && /停用|沒有/.test(E.sent[0]), E.sent);
    E = mk({ ...base(), state: hotState(), radar: radar() }); market(E); for (const t of times) await tick(W, E, t); ok('正例：沒上鎖時同一天有提醒', acted(E).length > 2, E.sent.length);
    r = await req(mk({ ...base(), restoreLock: { id: 'L' } }), '/radar/ingest', { body: { ...radar().cur, mode: 'eve', date: D } }, at('21:50')); ok('鎖定時雷達送來：存起來、不推播', r.j.saved && r.j.sent === false, r.j);
    for (const [name, key, f] of [['波段', 'swingFired', e => intra(e, '13:21')], ['掛單表', 'ordersFired', e => ow(e, '10:05')], ['監控股', 'state', e => go(e, at('10:05'), () => W.runCheck(e.env, at('10:05')))]]) {
      E = mk({ ...base(), state: hotState() }); E.kv.swing.positions = [P()]; market(E); if (name === '波段') E.rows = Q(85); const put = E.env.KV.put; E.env.KV.put = async (k, v, o) => { await put(k, v, o); if (k === key) E.kv.restoreLock = { id: 'L' }; };
      await f(E); ok(`${name}：檢查到一半才上鎖，已排隊的動作不送`, !acted(E).length, E.sent);
      const t = E.kv[key].tr && (E.kv[key].tr.k || E.kv[key].tr); ok(`${name}：沒送不算試過，也不算不確定`, !Object.values(t || {}).some(x => x.unsure || x.status === 'unknown'), t);
    }
  });

  await sec('兩種寫入次序：清理中斷再退回、確認後插入更新', async () => {
    const X = { status: 'unknown', tries: 2, first: at('10:00'), at: at('10:04'), unsure: at('10:00'), extra: 1 };
    const led = { swingFired: { 'a:near': D, tr: { day: D, k: { 'a:close': X } } }, ordersFired: { tr: { day: D, k: { '9999:b1:94': X } } } };
    const start = async (fail) => { E = mk({ ...base(), ...JSON.parse(JSON.stringify(led)) }); const bk = (await req(E, '/backup/export')).j; E.kv.swing.positions = [P({ shares: 500 })]; E.kv.swing.rev = 'r2'; const p = await req(E, '/backup/restore', { body: { backup: bk } }); return { bk, rev: p.j.rev }; };
    const same = () => JSON.stringify([E.kv.swingFired, E.kv.ordersFired]) === JSON.stringify([led.swingFired, led.ordersFired]);
    let b = await start(); E.putFail = k => k === 'ordersFired'; r = await req(E, '/backup/restore', { body: { backup: b.bk, rev: b.rev, confirm: true } }); E.putFail = null;
    ok('通知紀錄寫不進去：用完的補送額度、已送過的都還在', same(), [E.kv.swingFired, E.kv.ordersFired]);
    b = await start(); r = await req(E, '/backup/restore', { body: { backup: b.bk, rev: b.rev, confirm: true } }); ok('還原成功：額度和已送過的紀錄一樣不動', r.j.restored && same(), [r.j, E.kv.swingFired, E.kv.ordersFired]);
    b = await start(); let c = 0; E.putFail = k => k === 'orders' && ++c <= 2; r = await req(E, '/backup/restore', { body: { backup: b.bk, rev: b.rev, confirm: true } }); E.putFail = null;
    ok('退回：持倉、掛單表、額度都回到原本', r.status === 500 && E.kv.swing.positions[0].shares === 500 && !E.kv.orders.chk && same() && !E.kv.restoreLock, [r.t, E.kv]);
    // 確認之後、寫入之前，另一個還沒做完的請求把資料寫進來（模擬在第 k 次讀持倉之後插入）
    for (const [name, key, change] of [['更新持倉', 'swing', e => { e.kv.swing = { ...e.kv.swing, positions: [P({ shares: 321 })], rev: 'r3' }; }], ['改掛單表', 'orders', e => { e.kv.orders = orders({ b1: 77 }); }]]) for (const at0 of [1, 2, 3]) {
      b = await start(); const put = E.env.KV.put, e = E; let done = 0; const get = e.env.KV.get; let reads = 0;
      e.env.KV.get = async (k, t) => { const v = await get(k, t); if (k === key && ++reads === at0 && !done) { done = 1; change(e); } return v; };
      r = await req(E, '/backup/restore', { body: { backup: b.bk, rev: b.rev, confirm: true } }); e.env.KV.get = get; e.env.KV.put = put;
      ok(`確認後第 ${at0} 次讀取之後插入「${name}」：拒絕還原，新資料不被蓋掉`, r.status === 409 && !E.kv.restoreLock && (key === 'swing' ? E.kv.swing.positions[0].shares === 321 : E.kv.orders.rows[0].b1 === 77), [r.status, r.t, E.kv.swing.positions, E.kv.orders]);
    }
    b = await start(); const two = await go(E, at('15:00'), async () => { E.env.MAINT = '維護中'; const f = () => W.default.fetch(new Request('https://w.example/backup/restore', { method: 'POST', headers: { 'X-Key': 'k' }, body: JSON.stringify({ backup: b.bk, rev: b.rev, confirm: true }) }), E.env, {}); const R = await Promise.all([f(), f()]); delete E.env.MAINT; return R.map(x => x.status).sort(); });
    ok('同時按兩次還原：只有一次成功', two[0] === 200 && two[1] >= 400 && !E.kv.restoreLock, two);
    b = await start(); r = await call(E, '/backup/restore', { body: { backup: b.bk, rev: b.rev, confirm: true } }); ok('沒開維護模式：只能預覽，不能還原', r.status === 409 && E.kv.swing.positions[0].shares === 500, r.t);
    E.env.MAINT = '維護中'; const w = []; for (const [p, body] of [['/swing/ingest', scan({ positions: [up()] })], ['/swing/edit', { id: 'a', shares: 1 }], ['/orders', { rows: [row({ b1: 1 })] }]]) w.push((await call(E, p, { body })).status);
    ok('維護模式中：掃描、改持倉、存掛單表全部拒收', w.every(x => x === 423), w);
    E.sent = []; market(E); for (const t of ['09:02', '10:05', '13:21']) await tick(W, E, t); ok('維護模式忘了關：不發動作，每天提醒一次', !acted(E).length, E.sent); await tick(W, E, '10:11'); await tick(W, E, '10:16'); ok('維護模式的提醒一天只有一則', E.sent.length === 1 && /維護模式/.test(E.sent[0]), E.sent);
    E = mk({ swing: base().swing }); const bk0 = (await req(E, '/backup/export')).j; E.kv.orders = orders({ b1: 94 }); r = await req(E, '/backup/restore', { body: { backup: bk0 } }); r = await req(E, '/backup/restore', { body: { backup: bk0, rev: r.j.rev, confirm: true } }); ok('備份沒有掛單表：舊的掛單表真的清空', r.j.restored && !E.kv.orders, [r.t, E.kv.orders]);
    E = mk({ swing: base().swing, orders: orders({ b1: 94 }) }); r = await req(E, '/backup/restore', { body: { backup: bk0 } }); const del = E.env.KV.delete; E.env.KV.delete = async k => { if (k !== 'orders') await del(k); }; r = await req(E, '/backup/restore', { body: { backup: bk0, rev: r.j.rev, confirm: true } }); ok('掛單表其實沒刪掉：讀回來發現，不當成功', r.status === 500, r.t);
  });

  await sec('正常版 → 安全版 → 正常版', async () => {
    const X = s => ({ status: s, tries: 1, first: at('10:00'), at: at('10:00'), ...(s === 'unknown' ? { unsure: at('10:00'), extra: 1, tries: 2 } : {}) });
    const full = () => ({ ...base(), state: { ...hotState(), tr: { 'h:2344:::1': X('failed') } }, radar: radar(), swingPush: { id: PREV, ...X('failed') } });
    // 正常版 10:05：發出去一次；監控股、掛單表各有一則失敗；換安全版 10:10～10:20；再換回來
    E = mk(full()); E.kv.swing.positions = [P()]; market(E); E.tg = 'fail'; await tick(W, E, '10:05'); E.tg = 'ok'; const before = JSON.stringify([E.kv.swing, E.kv.orders]);
    const failed = E.calls; for (const t of ['10:10', '10:11', '10:20']) await tick(S, E, t);
    ok('安全版期間：不發動作、不動資料', !E.sent.length && JSON.stringify([E.kv.swing, E.kv.orders]) === before && failed > 0, E.sent);
    for (const t of ['10:21', '10:22', '10:25', '10:27', '10:30', '10:40']) await tick(W, E, t);
    const OLD = E.sent.filter(x => !/已恢復自動提醒/.test(x));
    ok('換回正常版：停用前沒送成功的都不補發', !OLD.length, OLD);
    ok('換回正常版：只通知一次「已恢復，請核對」', E.sent.length - OLD.length === 1, E.sent.length);
    r = await req(E, '/swing/state', {}, at('10:41')); ok('網頁看得到有提醒沒送成功', r.j.lost && r.j.lost.unsure + r.j.lost.failed > 0, r.j.lost);
    // 額度用完的
    E = mk({ ...base(), ordersFired: { tr: { day: D, k: { '9999:b1:94': X('unknown') } } } }); market(E); await tick(S, E, '10:10'); E.sent = []; for (const t of ['10:21', '10:30', '10:40']) await tick(W, E, t);
    ok('補送額度用完的，換回來不會重新計算', !acted(E).filter(x => /到第一批/.test(x)).length && E.kv.ordersFired.tr.k['9999:b1:94'].tries === 2, [E.sent, E.kv.ordersFired]);
    // 期限內的舊收盤整理
    E = mk({ swing: { ...base().swing, scan: scan(), scanAt: `${D}T07:00:00.000Z` }, swingPush: { id: D, ...X('failed'), at: at('15:00') } }); await tick(S, E, '15:05'); for (const t of ['15:12', '15:17', '16:02']) await tick(W, E, t);
    ok('還在 6 小時期限內的舊收盤整理：不補送', !E.sent.some(x => /收盤整理/.test(x)), E.sent);
    await req(E, '/swing/ingest', { body: scan({}, NEXT) }, at('15:00', NEXT)); ok('正例：之後新的收盤整理照常送', E.sent.some(x => /收盤整理/.test(x)), E.sent);
    // 安全版期間碰到第一批，換回來時價格已經回落
    E = mk({ orders: orders({ b1: 94, stop: 90 }) }, fug); E.fugle = F60({ '09:00': 95, '10:00': 89, '11:00': 95 }); E.rows = Q(93, 100, { h: '93', l: '92' }); await tick(W, E, '09:50'); await tick(S, E, '09:55'); E.rows = Q(92, 100, { h: '95', l: '89' }); await tick(S, E, '10:10'); for (const t of ['10:20', '10:25']) await tick(W, E, t);
    ok('停用期間碰到的高點、整點收盤：不補發', !acted(E).length, E.sent);
    E.rows = Q(94.5, 100, { h: '95', l: '89' }); await tick(W, E, '10:50'); ok('正例：恢復後真的成交到第一批，照樣提醒', acted(E).filter(x => /到第一批/.test(x)).length === 1, E.sent);
    // 恢復到一半寫不進去：這一分鐘先不發，下一分鐘重做
    E = mk(full()); market(E); await tick(S, E, '10:10'); E.putFail = k => k === 'ordersFired' || k === 'state'; await tick(W, E, '10:20').catch(() => {}); const mid = acted(E).length; E.putFail = null; await tick(W, E, '10:21'); ok('劃掉舊事件時寫入失敗：先不發提醒，下一分鐘重做', mid === 0 && !E.kv.safeMode && E.kv.resume && !(E.kv.state.pend || []).length, [mid, E.sent]);
  });

  await sec('即時來源回空資料', async () => {
    const bar = (hm, c, d = D) => ({ t: at(hm, d) / 1000, c });
    E = mk({ state: { sym: Object.fromEntries(['TAIEX', 'TPEx', '2351', '2449', '2472', '6451', '3363', '4991', '2330'].map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:1', ma60: 1 }]).concat([['2344', { dSlot: '2026-12-22:pre' }]])), fired: {} } }, fug); E.fugle = () => []; E.rows = [];
    E.up = async u => { if (!/2344/.test(decodeURIComponent(u))) throw new Error('x'); const B = [bar('09:00', 88)]; return new Response(JSON.stringify({ chart: { result: [{ timestamp: B.map(x => x.t), indicators: { quote: [{ open: B.map(x => x.c), high: B.map(x => x.c), low: B.map(x => x.c), close: B.map(x => x.c) }] } }] } })); };
    await go(E, at('10:03'), () => W.runCheck(E.env, at('10:03'))); const a = E.kv.state.sym['2344'].hBar; await go(E, at('10:26'), () => W.runCheck(E.env, at('10:26'))); const b = E.kv.state.sym['2344'].hBar;
    ok('10:03 富果回空的：不能把 Yahoo 還沒更新完的那根當成已收完', !a, a); ok('10:26 Yahoo 等滿 25 分鐘：才當作收完', b && b.e === at('10:00') && b.c === 88, b);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
