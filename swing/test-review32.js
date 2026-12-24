/*
 * ChatGPT 32 號檔的反例：node swing/test-review32.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path'), fs = require('fs');
const T = require('./fake.js'), { D, PREV, at, mk, go, P, Q, F60 } = T;
(async () => {
  const FILE = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js');
  const W = await T.load(['swingIntraday', 'swingMorning', 'ordersWatch', 'runCheck', 'reportRetry', 'doubtText'], FILE), S = await T.load([], path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W);
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 700)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const CMD = /賣|買|1\/3|\d+ ?[張股]|零股|限價|掛單(?!表)|掛 ?\d|減碼|加碼|出場|留著|動作|\d\d:\d\d 前|明天|照表/;
  const ACT = /賣 1\/3|賣出「全部」|現在就掛|現在掛|明天要賣|停損成立|明天照表賣|前掛零股|🔴 賣出/;
  const acted = E => E.sent.filter(x => ACT.test(x)), chk = E => E.sent.filter(x => /核對|待核/.test(x) && !ACT.test(x)), dup = E => E.sent.filter(x => /可能已經送到/.test(x));
  const intra = (E, hm) => go(E, at(hm), () => W.swingIntraday(E.env, at(hm))), ow = (E, hm) => go(E, at(hm), () => W.ordersWatch(E.env, at(hm))), rc = (E, hm) => go(E, at(hm), () => W.runCheck(E.env, at(hm)));
  const tick = async (w, E, hm, d) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const scan = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 95, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const T1 = (hm, d) => ({ tlong: String(at(hm, d)) }), beat = hm => ({ beat: { at: at(hm) } });
  const names = ['TAIEX', 'TPEx', '9001', '9002', '9003', '9004', '9005', '9006', '9007', '9008'];
  const hot = (h = '1') => ({ sym: Object.fromEntries(names.map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:' + h, dTrend: -1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1 }])), fired: {} });
  // 平台收下了，但送完那一次的紀錄寫不進去：KV 裡只留下 sending
  const lose = key => { E.putFail = (k, i, v) => k === key && /"status":"(sent|unknown)"/.test(v || ''); };
  const back = async (E, a, b) => { E.putFail = null; E.tg = 'ok'; await tick(S, E, a); await tick(W, E, b); };

  await sec('三之 1：平台收下、結果沒寫回，停用再恢復，同一件事不能再叫做一次', async () => {
    const market = p => { E.rows = [...Q(85, 100, { h: '95', l: '80', ...T1(p) }), { ...Q(95)[1], c: '9001', ...T1(p) }]; };
    for (const [name, key, kv, re] of [['波段跌破停損', 'swingFired', { swing: { positions: [P()] } }, /【波段・預估收盤跌破停損】/], ['掛單表第一批', 'ordersFired', { orders: orders({ b1: 94 }) }, /【處理帳・到第一批/], ['監控股碰到 1 小時翻多價', 'state', { state: hot('4') }, /【碰到減碼價】/]]) {
      E = mk({ ...kv, ...beat('13:19') }); market('13:20'); lose(key); await tick(W, E, '13:20'); const a = E.sent.filter(x => re.test(x)).length; await back(E, '13:21', '13:23'); market('13:26'); if (key === 'ordersFired') E.rows[1].z = '95'; for (const t of ['13:26', '13:27', '13:29']) await tick(W, E, t);
      ok(`${name}：動作只有一次，之後最多一則核對`, a === 1 && E.sent.filter(x => re.test(x) && ACT.test(x)).length === 1 && dup(E).filter(x => !CMD.test(x)).length === 1, E.sent);
    }
    E = mk({ swing: { positions: [P()] }, ...beat('13:19') }); market('13:20'); lose('swingFired'); await tick(W, E, '13:20'); E.sent = []; await tick(W, E, '13:24'); const c1 = dup(E).length; await back(E, '13:25', '13:26'); market('13:28'); await tick(W, E, '13:28'); await tick(W, E, '13:29');
    ok('核對那一則也沒寫回：恢復後不再送，也不再叫賣', c1 === 1 && dup(E).length === 1 && !acted(E).length, E.sent);
    for (const [name, tg, wantAct] of [['成功寫回', 'ok', 1], ['明確失敗', 'fail', 1], ['已記錄不明', 'timeout', 1]]) {
      E = mk({ swing: { positions: [P()] }, ...beat('13:19') }); market('13:20'); E.tg = tg; await tick(W, E, '13:20'); await back(E, '13:21', '13:23'); market('13:26'); for (const t of ['13:26', '13:27']) await tick(W, E, t);
      ok(`對照・${name}：動作一次${tg === 'timeout' ? '、核對一次' : ''}`, acted(E).length === wantAct && dup(E).length === (tg === 'timeout' ? 1 : 0), E.sent);
    }
    E = mk({ swing: { positions: [P()], closed: [], rev: 'r' } }); lose('swingPush'); await call(E, '/swing/ingest', { body: scan({ positions: [up({ last: 80 })] }) }, at('15:00')); const b1 = acted(E).length; await back(E, '15:05', '15:08'); await call(E, '/swing/ingest', { body: scan({ made: `${D}T07:20:00.000Z`, positions: [up({ last: 80 })] }) }, at('15:21'));
    ok('收盤整理：恢復後重新算好的同一天報告，只剩核對', b1 === 1 && acted(E).length === 1 && dup(E).length === 1, E.sent);
  });

  await sec('三之 2：滿 60 天從 13:15 起就要有真的成交；每則用自己的期限', async () => {
    const due = async (hm, o, more) => { E = mk({ swing: { positions: [P({ days: 59 })] } }); E.rows = Q(100, 100, o); await intra(E, hm); if (more) await more(); };
    await due('13:15', { tlong: '' }); ok('13:15 缺成交時間：不叫賣，請你核對', !acted(E).length && chk(E).length === 1, E.sent);
    await due('13:16', { z: '-', b: '100_99' }); ok('13:16 只有買價：不叫賣', !acted(E).length, E.sent);
    E.rows = Q(100, 100, T1('13:18')); await intra(E, '13:18'); ok('接著 13:18 有真的成交：照常提醒一次', acted(E).length === 1, E.sent);
    await due('13:16', { z: '-', b: '100_99' }); E.rows = Q(100, 100, { z: '-', b: '100_99' }); await intra(E, '13:21'); await intra(E, '13:25'); ok('到 13:25 還是只有買價：一則核對', !acted(E).length && chk(E).length === 1, E.sent);
    await due('13:17', T1('12:50')); ok('13:17 成交停在 12:50：不叫賣，請你核對', !acted(E).length && chk(E).length === 1, E.sent);
    await due('13:15', {}); ok('正例：13:15 有新成交，照常提醒', acted(E).length === 1 && /13:25 前/.test(E.sent[0]), E.sent);
    await due('13:24', {}); ok('正例：13:24 有新成交，照常提醒', acted(E).length === 1, E.sent);
    // 被限流，等待時跨過那一則自己的期限
    const lim = async (E, t0, now0, f, t1) => { let k = 0; const calls = []; await go(E, t0, async () => { const real = globalThis.fetch; globalThis.fetch = async (u, o) => { if (String(u).includes('telegram')) { calls.push(JSON.parse(o.body).text); if (!k++) { Date.now = () => t1; return new Response('{}', { status: 429 }); } } return real(u, o); }; await f(E.env, now0); }); return calls; };
    E = mk({ swing: { positions: [P({ days: 59 })] } }); E.rows = Q(100); r = await lim(E, at('13:24') + 59000, at('13:24'), W.swingIntraday, at('13:25')); ok('13:24:59 被限流、跨過 13:25：「13:25 前」那則不送', r.length === 1 && !E.sent.length, r);
    E.rows = Q(100, 100, T1('13:26')); await intra(E, '13:26'); ok('下一分鐘重新判斷，改寫 13:30 前', acted(E).length === 1 && /13:30 前/.test(E.sent[0]), E.sent);
    const hr = () => { E = mk({ orders: orders({ stop: 90 }), state: { sym: {}, fired: {} } }, { FUGLE_KEY: 'f' }); E.fugle = F60({ '09:00': 88, '10:00': 88 }); E.rows = Q(88, 100, { h: '95', l: '87' }); };
    hr(); r = await lim(E, at('10:59') + 59000, at('10:59'), W.ordersWatch, at('11:00')); ok('10:59:59 被限流、跨過 11:00：上一個整點的「停損成立」不送', !r.slice(1).some(x => /停損成立/.test(x)) && !acted(E).length, [r, E.sent]);
    hr(); await ow(E, '10:03'); ok('正例：10:03 整點收盤跌破，照常提醒', acted(E).length === 1, E.sent);
    // 時效和收盤分開驗：13:25 還沒收盤，只有成交價過期
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85, 100, T1('13:10')); r = await lim(E, at('13:24') + 59000, at('13:24'), W.swingIntraday, at('13:25') + 1000); ok('還沒收盤、只有成交價剛過期：重試那次不送', r.length === 1 && !E.sent.length, r);
  });

  await sec('三之 3：後來才缺行情、舊指數、收盤顯示、過期的掃描', async () => {
    const two = [row({ stop: 90 }), row({ code: '8888', name: '乙', stop: 90 })], q = (c, z = 95, o = {}) => ({ ...Q(z, 100, { h: '96', l: '94' })[1], c, ...o }), ix = Q(1)[0];
    E = mk({ orders: orders(two) }); E.rows = [ix, q('8888')]; await ow(E, '13:20'); E.rows = [ix, q('9999')]; for (const t of ['13:23', '13:24', '13:26']) await ow(E, t); E.rows = [ix]; await ow(E, '13:28');
    ok('甲先缺、乙後來才缺：各提醒一次，不重複', E.sent.length === 2 && /測試 9999/.test(E.sent[0]) && !/乙/.test(E.sent[0]) && /乙 8888/.test(E.sent[1]) && !/測試/.test(E.sent[1]), E.sent);
    E = mk({ orders: orders(two) }); E.rows = [ix, q('8888')]; E.tg = 'timeout'; await ow(E, '13:20'); E.tg = 'ok'; E.rows = [ix]; await ow(E, '13:24'); await ow(E, '13:26');
    ok('第一則結果不明、又多缺一檔：核對一次寫出是哪一檔，新的那檔另外一則', E.sent.length === 3 && dup(E).length === 1 && /9999/.test(dup(E)[0]) && !/8888/.test(dup(E)[0]) && E.sent.slice(1).filter(x => /8888/.test(x)).length === 1, E.sent);
    const oldIx = { ...ix, ...T1('13:30', PREV) };
    E = mk({ swing: { positions: [P()] } }); E.rows = [oldIx, Q(85)[1]]; await intra(E, '13:21'); ok('指數停在昨天、個股今天真的跌破：波段照常提醒', acted(E).length === 1, E.sent);
    E = mk({ orders: orders({ b1: 94, stop: 80 }) }); E.rows = [oldIx, q('9999', 95)]; await ow(E, '10:05'); ok('指數停在昨天、個股今天到價：掛單表照常提醒', acted(E).length === 1, E.sent);
    E = mk({ swing: { positions: [P()] }, orders: orders({ b1: 94, stop: 90 }) }); E.rows = Q(85, 100, { h: '95', l: '80' }).map(x => ({ ...x, ...T1('13:30', PREV) })); for (const t of ['10:00', '13:21', '13:32']) { await intra(E, t); await ow(E, t); } ok('正例：指數和個股都是昨天的（休市）：不吵', !E.sent.length, E.sent);
    E = mk({ orders: orders({ b1: 98, stop: 90 }) }); E.rows = Q(95, 100, { h: '-', l: '94', ...T1('13:30') }); await ow(E, '13:32'); ok('收盤總結：最高價空白，不寫「沒到」', E.sent.length === 1 && !/98 沒到/.test(E.sent[0]) && /最高價空白/.test(E.sent[0]), E.sent);
    // 監控股整段沒行情，又沒有列在掛單表
    E = mk({ state: hot('4') }, { WATCH_LIST: '9001 範例一 上市,9002 範例二 上市' }); E.rows = [ix, q('9002', 80)]; for (const t of ['13:19', '13:20', '13:21', '13:25']) await rc(E, t); ok('監控股沒有今天的行情：13:20 起彙整一則待核，只列缺的那檔', E.sent.length === 1 && /範例一/.test(E.sent[0]) && !/範例二/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk({ state: hot('4'), orders: orders({ code: '9001', stop: 90 }) }, { WATCH_LIST: '9001 範例一 上市' }); E.rows = [ix]; await rc(E, '13:20'); await ow(E, '13:20'); ok('已經列在掛單表的：只由掛單表提醒一次，不重複', E.sent.length === 1, E.sent);
    E = mk({ state: hot('4') }, { WATCH_LIST: '9001 範例一 上市' }); E.rows = [ix, q('9001', 80, { z: '-' })]; await rc(E, '13:20'); ok('正例：剛好這一分鐘沒成交，不算沒行情', !E.sent.length, E.sent);
    E = mk({ state: hot('4') }, { WATCH_LIST: '9001 範例一 上市' }); E.rows = [oldIx, q('9001', 80, T1('13:30', PREV))]; await rc(E, '13:20'); ok('正例：休市日不提醒監控股沒行情', !E.sent.length, E.sent);
    // 原本正常的持倉，收到過期的掃描
    const ing = async (o, date, now, pos) => { E = mk({ swing: { scan: scan({}, '2026-12-18'), positions: [P(pos)], closed: [], rev: 'r' } }); await call(E, '/swing/ingest', { body: scan(o, date) }, now); return E.kv.swing.positions[0]; };
    r = await ing({ positions: [up({ last: 80, lastDate: PREV })] }, PREV, at('15:00'), { lastDate: '2026-12-18' }); ok('昨天算的掃描今天收盤後才第一次送到：原本正常的持倉改成先核對，不寫明天要賣', r.chk === 'stale' && !acted(E).length, [r, E.sent]);
    r = await ing({ posRead: false, positions: [up({ last: 80 })] }, D, at('15:00'), {}); ok('讀持倉失敗、卻帶著更新：不採用，先核對', r.chk === 'stale' && !acted(E).length, [r, E.sent]);
    r = await ing({ positions: [up({ last: 80 })] }, D, at('15:00'), {}); ok('正例：今天的掃描照常更新', !r.chk && r.broke && acted(E).length === 1, [r, E.sent]);
    r = await ing({ positions: [up({ last: 80, lastDate: PREV })] }, PREV, at('08:50'), { lastDate: '2026-12-18' }); ok('正例：早上補跑、算的是上一個交易日，照常更新', !r.chk && r.lastDate === PREV, r);
    r = await ing({ positions: [up({ lastDate: PREV, days: 10 })] }, PREV, at('15:00'), { lastDate: PREV, last: 95 }); ok('正例：休市日重算同一天的資料，不會變成先核對', !r.chk, r);
  });

  await sec('四：停用、心跳、晚到的報告', async () => {
    E = mk({ swing: { scan: scan({}, PREV), scanAt: `${PREV}T07:00:00.000Z`, positions: [P()], closed: [], rev: 'r' }, swingPush: { id: PREV, status: 'sent', tries: 1, first: 1, at: 1 }, safeMode: { at: 1 } });
    await tick(W, E, '15:00'); r = await call(E, '/swing/ingest', { body: scan({ made: `${D}T06:50:00.000Z`, positions: [up({ last: 80 })] }) }, at('15:01')); const a = acted(E).length; await tick(W, E, '15:07');
    ok('14:50 算好、15:00 恢復、15:01 才第一次送到：資料照存，不發舊報告', a === 0 && !acted(E).length && E.kv.swing.scan.date === D && r.j.saved, [r.t, E.sent]);
    await call(E, '/swing/ingest', { body: scan({ made: `${D}T07:02:00.000Z`, positions: [up({ last: 80 })] }) }, at('15:10')); ok('正例：恢復之後 15:02 新算的，照送一次', acted(E).length === 1, E.sent);
    const gap = async (last, now) => { E = mk({ swing: { positions: [P()] }, ...(last ? beat(last) : { beat: null }) }); E.rows = Q(95); await tick(W, E, now); return !!E.kv.resume; };
    ok('完全沒有心跳、10:12 第一次執行：照停用處理', await gap(null, '10:12'), E.kv);
    ok('心跳停在 13:32、13:59 才再執行：照停用處理', await gap('13:32', '13:59'), E.kv);
    ok('10:00 到 10:07：照停用處理', await gap('10:00', '10:07'), E.kv);
    ok('正例：10:00 到 10:06 還算正常', !(await gap('10:00', '10:06')), E.kv);
    ok('正例：昨天 14:00 停下來，今天 08:31 剛開始：不算停用', await (async () => { E = mk({ swing: { positions: [P()] }, beat: { at: at('14:00', PREV) } }); await tick(W, E, '08:31'); return !E.kv.resume; })(), E.kv);
    E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, orders: orders({ b1: 94 }), radar: {}, ...beat('10:00') }); const w = []; for (const [p, body] of [['/swing/edit', { id: 'a', shares: 1 }], ['/orders', { rows: [] }], ['/radar/ingest', { date: D, mode: 'morn' }]]) w.push((await call(E, p, { body }, at('10:12'))).status);
    r = await call(E, '/swing/state', {}, at('10:12')); ok('排程停了 12 分鐘、請求比排程先到：不收，畫面說提醒沒有在跑', w.every(x => x === 423) && r.j.locked && E.kv.swing.positions[0].shares === 777, [w, r.j]);
    await tick(W, E, '10:13'); r = await call(E, '/swing/edit', { body: { id: 'a', shares: 5 } }, at('10:14')); ok('正例：排程跑過、清完之後照常可以改', r.status === 200 && E.kv.swing.positions[0].shares === 5, r.t);
    await tick(W, E, '10:15'); ok('恢復通知寫「偵測到排程間隔」，不說一定停用過', E.sent.some(x => /已恢復自動提醒/.test(x) && /排程.*間隔/.test(x)), E.sent);
  });

  await sec('四：人工救回', async () => {
    const cur = { swing: { scan: scan({}, PREV), positions: [P({ shares: 500 })], closed: [], rev: 'r2' }, orders: orders({ b1: 96 }) }, rescue = T.rescue(call), src = mk({ swing: { ...cur.swing, positions: [P()] }, orders: orders({ b1: 94, stop: 90 }) }), bk = (await call(src, '/backup/export')).j;
    const again = async (E, b = bk) => { E.env.MAINT = '維護中'; const x = await call(E, '/backup/restore', { body: { backup: b, start: true } }); return x.j || {}; }, done = j => !!(j.match && j.match.swing && j.match.orders && (!j.guard || j.guard.swing && j.guard.orders) && !j.rescue);
    E = mk(cur); await rescue(E, bk); ok('正例：照步驟貼完，可以恢復', done(await again(E)), E.kv);
    for (const [name, f] of [['持倉的先核對標記不見', () => { for (const p of E.kv.swing.positions) { delete p.chk; delete p.rs; delete p.err; } }], ['掛單表的待確認標記不見', () => { delete E.kv.orders.chk; }], ['貼完又被舊工作用同樣內容寫過（版本不同）', () => { E.kv.swing.rev = 'old'; }]]) { E = mk(cur); await rescue(E, bk, undefined, { keep: true }); f(); r = await again(E); ok(`${name}：內容一樣也不能說可以恢復，再給一次要貼的內容`, !done(r) && !!r.rescue, r); }
    E = mk({ swing: { ...cur.swing, positions: [P()] }, orders: cur.orders }); await rescue(E, bk); r = await again(E); ok('正例：本來就一樣的那一項不用重貼，也不要求標記', done(r) && !E.kv.swing.positions[0].chk, r);
    const raw = { positions: [P()], closed: [], rev: 'x' };
    E = mk(cur); E.kv.swing = '{壞掉'; r = await again(E, raw); ok('舊格式只有持倉、現在的持倉讀不出來：不動掛單表', r.rescue && 'swing' in r.rescue && !('orders' in r.rescue) && (!r.diff || !r.diff.orders.gone.length), r);
    r = await rescue(E, raw); ok('舊格式貼完：掛單表原封不動，可以恢復', done(r.j) && E.kv.orders.rows[0].b1 === 96 && !E.kv.orders.chk, [r.j, E.kv.orders]);
    E = mk(cur); E.kv.orders = '{壞掉'; r = await again(E, raw); ok('舊格式、掛單表讀不出來：也不叫你刪', r.rescue && !('orders' in r.rescue) && /掛單表/.test(r.note), r);
    E = mk({ ...cur, orders: src.kv.orders }); E.kv.swing = '{壞掉'; r = await again(E); ok('只有持倉讀不出來：完好的掛單表不用重貼，提醒先留原始內容', r.match.orders && !('orders' in (r.rescue || {})) && /原本的內容/.test(r.note), r);
    r = await call(E, '/backup/export'); ok('現在的資料壞掉：下載備份會說明怎麼留原始內容，不給空的備份', r.status !== 200 && /Cloudflare/.test(r.t), r.t);
    E = mk(cur); await rescue(E, bk, at('14:58'), { keep: true }); await tick(W, E, '14:59'); delete E.env.MAINT; await tick(W, E, '15:00'); r = await call(E, '/orders', { body: { date: D, rows: [row({ b1: 94, stop: 90 })] } }, at('15:05')); r = await call(E, '/backup/restore', { body: { backup: bk } }, at('15:06')); ok('正例：恢復之後重新存表，再核對不會誤說沒完成', !E.kv.rescue && r.j.match.orders && (!r.j.guard || r.j.guard.orders), r.j);
  });

  await sec('二之 A：核對文字的標題', async () => {
    const T0 = [...new Set(fs.readFileSync(FILE, 'utf8').match(/[🔴🟠🟡🟢🟤⏰🎯⚪]【[^】]*】/gu))].map(x => x.replace(/\$\{[^}]*\}/g, '')), out = T0.map(t => [t, W.doubtText(`${t}測試 9999 現價 95｜停損線 90｜777 股零股`)]).filter(([, x]) => CMD.test(x));
    ok(`程式裡 ${T0.length} 種提醒標題，變成核對文字後都沒有動作用字`, T0.length > 20 && !out.length, out.map(x => x[0]));
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
