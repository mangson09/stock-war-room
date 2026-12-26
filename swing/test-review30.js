/*
 * ChatGPT 30 號檔的反例：node swing/test-review30.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path');
const T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P, Q, F60 } = T;
(async () => {
  const W = await T.load(['swingIntraday', 'swingMorning', 'ordersWatch', 'runCheck', 'reportRetry', 'radarWatch']), S = await T.load([], path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W);
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 700)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  // 結果不明之後的核對文字，整則都不准出現方向、比例、股數、下單時間（免責聲明和「掛單表」三個字除外）
  const CMD = /賣|買|1\/3|\d+ ?[張股]|零股|限價|掛單(?!表)|掛 ?\d|減碼|加碼|出場|留著|動作|\d\d:\d\d 前|明天|照表/;
  const ACT = /賣 1\/3|賣出「全部」|現在就掛|現在掛|明天要賣|停損成立|明天照表賣|前掛零股|🔴 賣出/;
  const acted = E => E.sent.filter(x => ACT.test(x)), chk = E => E.sent.filter(x => /核對|待核/.test(x) && !ACT.test(x));
  const intra = (E, hm) => go(E, at(hm), () => W.swingIntraday(E.env, at(hm))), ow = (E, hm) => go(E, at(hm), () => W.ordersWatch(E.env, at(hm)));
  const tick = async (w, E, hm, d) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const scan = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 95, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const T1 = hm => ({ tlong: String(at(hm)) }), fug = { FUGLE_KEY: 'f' }, beat = hm => ({ beat: { at: at(hm) } });
  const twice = async (f, a, b) => { E.tg = 'timeout'; await f(a); const k = E.sent.length; E.tg = 'ok'; await f(b); return E.sent.slice(k); };
  const radar = (o = {}) => ({ cur: { v: 1, mode: 'eve', date: PREV, made: `${PREV}T14:00:00.000Z`, score: 0, state: { icon: '🟠', label: '偏空', lvl: 'orange' }, tt: { trend: 1 }, lights: [], A: { swing: 'x', swingHeld: 'x', hold: '反彈賣 1/3' }, triggers: [{ sym: 'TAIEX', op: '>', p: 100, why: '站上 100', dir: 1 }], ...o }, at: `${PREV}T14:01:00.000Z`, pushed: {} });
  const names = ['TAIEX', 'TPEx', '9001', '9002', '9003', '9004', '9005', '9006', '9007', '9008'];
  const hot = () => ({ sym: Object.fromEntries(names.map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:1', dTrend: -1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1 }])), fired: {} });

  await sec('三之 1：結果不明之後，每一種訊息都只剩核對', async () => {
    const pure = (name, L, keep) => ok(`${name}：只補一次，整則沒有方向、比例、股數、下單時間`, L.length === 1 && !CMD.test(L[0]) && /核對/.test(L[0]) && (!keep || keep.test(L[0])), L);
    E = mk({ orders: orders({ b1: 80, keep: 85, stop: 90, stopBy: 'close' }) }); E.rows = Q(89, 100, { h: '95', l: '88', ...T1('13:30') }); r = await twice(t => ow(E, t), '13:32', '13:36');
    ok('掛單表收盤總結：第一次照規則寫', /明天照表賣/.test(E.sent[0]), E.sent[0]); pure('掛單表收盤總結（停損跌破）', r, /89/);
    await ow(E, '13:41'); await ow(E, '13:50'); ok('掛單表收盤總結：第三次不再送', E.sent.length === 2, E.sent.length);
    const rep = async pos => { E = mk({ swing: { closed: [], positions: pos } }); E.tg = 'timeout'; await call(E, '/swing/ingest', { body: scan({ positions: pos.map(p => up({ id: p.id, ...p.u })) }) }); const k = E.sent.length; E.tg = 'ok'; await go(E, at('15:07'), () => W.reportRetry(E.env, at('15:07'))); return E.sent.slice(k); };
    pure('波段收盤整理（跌破）', await rep([P({ u: { last: 80 } })]), /80/);
    pure('波段收盤整理（下一個交易日滿 60 天）', await rep([P({ days: 58, u: { days: 59, expireTomorrow: true } })]), /60 天/);
    pure('波段收盤整理（滿 60 天）', await rep([P({ days: 59, u: { days: 60, expire: true } })]), /60 天/);
    pure('波段收盤整理（先核對的持倉）', await rep([P({ u: { err: '減資或分割停牌中', chk: 'split' } })]), /停損線/);
    E = mk({ radar: { ...radar(), at: `${PREV}T14:01:00.000Z` } }); r = await twice(t => go(E, at(t, PREV), () => W.reportRetry(E.env, at(t, PREV))), '22:07', '22:12'); pure('雷達摘要', r, /偏空/);
    E = mk({ swing: { scan: scan({}, PREV), closed: [], positions: [P({ broke: true, last: 89 })] } }); r = await twice(t => go(E, at(t), () => W.swingMorning(E.env, at(t))), '08:36', '08:42'); pure('開盤前提醒', r);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85); r = await twice(t => intra(E, t), '13:21', '13:25'); pure('波段 13:20 跌破', r);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(91); r = await twice(t => intra(E, t), '10:01', '10:05'); pure('波段接近停損', r);
    E = mk({ swing: { closed: [], positions: [P({ days: 59 })] } }); E.rows = Q(100); r = await twice(t => intra(E, t), '13:16', '13:25'); pure('波段滿 60 天', r);
    for (const [k, v] of [['b1', '第一批'], ['b2', '第二批']]) { E = mk({ orders: orders({ [k]: 94 }) }); E.rows = Q(95, 100, { h: '95', l: '92' }); r = await twice(t => ow(E, t), '10:05', '10:09'); pure('掛單表' + v, r); }
    E = mk({ state: hot() }); E.rows = [{ ...Q(95)[1], c: '9001' }]; r = await twice(t => go(E, at(t), () => W.runCheck(E.env, at(t))), '10:01', '10:05'); pure('監控股碰到 1 小時翻多價', r);
    E = mk({ radar: radar() }); E.rows = Q(95); r = await twice(t => go(E, at(t), () => W.radarWatch(E.env, at(t))), '10:05', '10:10'); pure('雷達盤中', r);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85); E.tg = 'fail'; await intra(E, '13:21'); E.tg = 'ok'; await intra(E, '13:23'); ok('正例：明確沒送到的，重新判斷後照常提醒', acted(E).length === 1, E.sent);
  });

  await sec('三之 2：過期價、雷達截止、缺行情、延遲掃描', async () => {
    const s1030 = { set: `${D}T02:30:00.000Z` };
    E = mk({ orders: orders({ b1: 94 }, s1030) }); E.rows = Q(93, 100, { h: '95', l: '92', ...T1('10:30') }); await ow(E, '10:31'); E.rows = Q(95, 100, { h: '95', l: '92', ...T1('10:33') }); await ow(E, '11:00');
    ok('11:00 才讀到 10:33 的成交：不叫賣，發一則核對', !acted(E).length && chk(E).length === 1, E.sent);
    E.rows = Q(95, 100, { h: '95', l: '92', ...T1('11:04') }); await ow(E, '11:05'); ok('正例：之後有新成交，照常提醒', acted(E).length === 1, E.sent);
    E = mk({ orders: orders({ b1: 94 }) }); E.rows = Q(92, 100, { h: '95', l: '91', ...T1('10:33') }); await ow(E, '11:00'); ok('靠最高價觸發、但行情過期：一樣只核對', !acted(E).length && chk(E).length === 1, E.sent);
    const rw = async (t, o) => { E = mk({ radar: radar() }); E.rows = [{ ...Q(1)[0], ...o }]; await go(E, at(t), () => W.radarWatch(E.env, at(t))); return E.sent.length; };
    ok('雷達 13:30、13:35：不發「賣 1/3」', await rw('13:30', {}) + await rw('13:35', T1('13:30')) === 0, E.sent);
    ok('雷達只有舊價、缺時間、時間在未來：不發', await rw('13:25', T1('13:00')) + await rw('13:25', { tlong: '' }) + await rw('13:25', T1('13:27')) === 0, E.sent);
    ok('正例：雷達 13:25 有效指數照發', await rw('13:25', {}) === 1, E.sent);
    for (const m of [1, 2]) { E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85, 100, T1('13:2' + (1 + m))); await intra(E, '13:21'); ok(`13:21 讀到的成交時間是未來 ${m} 分鐘：只核對`, !acted(E).length && chk(E).length === 1, E.sent); }
    E = mk({ orders: orders({ b1: 94 }) }); E.rows = Q(95, 100, { h: '95', l: '92', ...T1('10:07') }); await ow(E, '10:05'); ok('掛單表：成交時間是未來 2 分鐘，不叫賣', !acted(E).length, E.sent);
    // 之前已經碰過停損，最後一段沒有行情
    E = mk({ orders: orders({ stop: 90 }) }); E.rows = Q(88, 100, { h: '96', l: '88' }); await ow(E, '12:50'); E.sent = []; E.rows = Q(1).slice(0, 1); for (let i = 1; i < 30; i++) await ow(E, '13:' + String(i).padStart(2, '0'));
    ok('先前碰過停損，13:00 之後整筆行情不見：有待核，不寫沒跌破', chk(E).length >= 1 && chk(E).length <= 2 && !acted(E).length && !E.sent.some(x => /守住/.test(x)), E.sent);
    E.rows = Q(88, 100, { h: '96', l: '88', ...T1('13:30') }); await ow(E, '13:32'); ok('行情恢復後，收盤總結照實寫低於停損', /收盤 < 停損 90/.test(E.sent[E.sent.length - 1]), E.sent);
    for (const [name, rows] of [['整筆行情缺失', Q(1).slice(0, 1)], ['最低價空白', Q(95, 100, { h: '96', l: '-' })], ['整批抓不到', null]]) {
      E = mk({ orders: orders({ stop: 90 }) }); if (rows) E.rows = rows; else E.down = true; for (const t of ['13:19', '13:20', '13:21', '13:25']) await ow(E, t).catch(() => {});
      ok(`${name}：13:20 起一則待核`, chk(E).length === 1 && !acted(E).length, E.sent);
    }
    E = mk({ orders: orders({ stop: 90 }) }); E.rows = Q(95, 100, { h: '96', l: '94' }); for (const t of ['13:19', '13:20', '13:25']) await ow(E, t); ok('正例：行情正常、沒碰到停損，不吵', !E.sent.length, E.sent);
    E = mk({ orders: orders({ stop: 90 }) }); E.rows = Q(95, 100, T1('13:30')).map(x => ({ ...x, tlong: String(at('13:30', PREV)) })); for (const t of ['10:00', '13:20', '13:26', '13:32', '13:56']) await ow(E, t); ok('可能休市（不能確認）：只在 13:25 後待核一次，寫明也可能是休市，不再發收盤總結', E.sent.length === 1 && /也可能是休市/.test(E.sent[0]) && /行情待核/.test(E.sent[0]), E.sent);
    // 延遲送達的掃描
    const late = async (made, date, now) => { E = mk({ swing: { scan: scan({}, '2026-12-18'), positions: [P({ chk: 'restored', rs: 'L', err: '還原', lastDate: '2026-12-18' })], closed: [], rev: 'r' } }); const pv = (await call(E, '/swing/state', {}, now)).j.positions[0].pv; await call(E, '/swing/ingest', { body: scan({ made, positions: [{ ...up({ lastDate: date }), pv }] }, date) }, now); return E.kv.swing.positions[0].chk; };
    ok('D−1 15:00 算好、D 日 15:00 才送到：不解除', await late(`${PREV}T07:00:00.000Z`, PREV, at('15:00')) === 'restored', E.kv.swing.positions);
    ok('沒有製作時間：不解除', await late(undefined, D, at('15:00')) === 'restored', E.kv.swing.positions);
    ok('正例：D 日 15:00 算好、15:01 送到，解除', await late(`${D}T07:00:00.000Z`, D, at('15:01')) === undefined, E.kv.swing.positions);
    ok('正例：D−1 晚上算好、D 日 07:00 送到，解除', await late(`${PREV}T15:00:00.000Z`, PREV, at('07:00')) === undefined, E.kv.swing.positions);
    // 五之 2：重存後第一次查價前已衝高回落
    E = mk({ orders: orders({ b1: 94 }, s1030) }); E.rows = Q(92, 100, { h: '95', l: '91' }); await ow(E, '10:31'); E.rows = Q(92, 100, { h: '95', l: '91', ...T1('13:30') }); await ow(E, '13:32');
    ok('重存後第一次查價前衝高回落：寫「無法確認存表前或後」', E.sent.length === 1 && /無法確認/.test(E.sent[0]) && !/（存表之前）/.test(E.sent[0]), E.sent);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85, 100, T1('13:29')); await intra(E, '13:31'); ok('13:29 的最後價在 13:31 才讀到：不當成確定的收盤價', E.sent.length === 1 && !acted(E).length && /還沒看到 13:30 的收盤價/.test(E.sent[0]), E.sent);
  });

  await sec('四之 3：限流重試途中上鎖、跨過截止', async () => {
    // 429 之後等待時發生 change
    const lim = async (E, hm, f, change) => { let k = 0; const calls = []; await go(E, at(hm) + 59000, async () => { const real = globalThis.fetch; globalThis.fetch = async (u, o) => { if (String(u).includes('telegram')) { calls.push(JSON.parse(o.body).text); if (!k++) { await change(E); return new Response('{}', { status: 429 }); } } return real(u, o); }; await f(E.env, at(hm)); }); return calls; };
    const later = () => { Date.now = () => at('13:30'); }, lock = e => { e.kv.safeMode = { at: 1 }; e.kv.restoreLock = { id: 'L' }; };
    const cases = [['波段', () => { const e = mk({ swing: { closed: [], positions: [P()] } }); e.rows = Q(85); return e; }, W.swingIntraday], ['掛單表', () => { const e = mk({ orders: orders({ b1: 94 }) }); e.rows = Q(95, 100, { h: '95', l: '92' }); return e; }, W.ordersWatch], ['監控股', () => { const e = mk({ state: hot() }); e.rows = [{ ...Q(95)[1], c: '9001' }]; e.kv.state.sym = Object.fromEntries(names.map(k => [k, { ...e.kv.state.sym[k], hSlot: '2026-12-22:4' }])); return e; }, W.runCheck]];
    for (const [name, make, f] of cases) for (const [why, ch] of [['跨到 13:30', later], ['途中上鎖', lock]]) { E = make(); r = await lim(E, '13:29', f, ch); ok(`${name}：13:29:59 被限流，${why}，第二次不送`, r.length === 1 && !E.sent.length, r); }
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85); r = await lim(E, '13:25', W.swingIntraday, () => {}); ok('正例：沒上鎖、沒過期限，限流後照常重送', r.length === 2 && acted(E).length === 1, r);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85); await lim(E, '13:25', W.swingIntraday, () => { Date.now = () => at('13:45'); }); ok('限流後價格已經過期：不送', !E.sent.length, E.sent);
    E = mk({ swing: { closed: [], positions: [P()] } }); E.rows = Q(85); await go(E, at('13:31'), async () => { const L = []; await W.default.scheduled({ scheduledTime: at('13:29') }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); ok('13:29 的排程拖到 13:31 才執行：不叫你現在掛單', !acted(E).length, E.sent);
  });

  await sec('四之 4：停用再恢復', async () => {
    const swing = { scan: scan({}, PREV), scanAt: `${PREV}T07:00:00.000Z`, positions: [P({ broke: true, last: 89 })], closed: [], rev: 'r1' }, pushed = { swingPush: { id: PREV, status: 'sent', tries: 1, first: 1, at: 1 } };
    E = mk({ swing, ...pushed }); E.rows = Q(95); await tick(S, E, '07:55'); await tick(W, E, '08:00'); for (const t of ['08:01', '08:35', '08:45']) await tick(W, E, t);
    ok('07:55 停用、08:00 恢復，今天的開盤前提醒還沒送過：08:35 照常送一次', acted(E).filter(x => /開盤前掛單/.test(x)).length === 1, E.sent);
    ok('恢復通知列出要核對的持倉，不附股數和方向', E.sent.some(x => /已恢復自動提醒/.test(x) && /測試 9999/.test(x) && !/777|賣/.test(x)), E.sent);
    E = mk({ swing, ...pushed }); E.rows = Q(95); E.tg = 'timeout'; await tick(W, E, '08:36'); E.tg = 'ok'; E.sent = []; await tick(S, E, '08:38'); for (const t of ['08:41', '08:43', '08:47', '08:52']) await tick(W, E, t); ok('開盤前提醒停用前已經試過、結果不明：恢復後不再叫賣', !acted(E).length, E.sent);
    // 停用期間跌破
    E = mk({ swing: { closed: [], positions: [P()] }, ...beat('13:18') }); E.rows = Q(95); await tick(W, E, '13:18'); await tick(S, E, '13:19'); await tick(S, E, '13:20'); E.sent = [];
    E.rows = Q(85, 100, T1('13:20')); await tick(W, E, '13:21'); await tick(W, E, '13:22'); ok('停用期間 13:20 的成交：只請核對', !acted(E).length && chk(E).some(x => /停用期間的成交價/.test(x)), E.sent);
    E.rows = Q(85, 100, T1('13:23')); await tick(W, E, '13:23'); ok('正例：恢復後真的有新成交，照常提醒跌破', acted(E).length === 1, E.sent);
    // 舊事件作廢後，同一門檻真的再成交
    for (const [tg, want] of [['fail', 1], ['timeout', 0]]) {
      E = mk({ swing: { closed: [], positions: [P()] }, orders: orders({ b1: 84 }), ...beat('13:20') }); E.rows = Q(85); E.tg = tg; await tick(W, E, '13:20'); E.tg = 'ok'; E.sent = []; await tick(S, E, '13:21'); E.rows = Q(85, 100, T1('13:21')); await tick(W, E, '13:22'); await tick(W, E, '13:23'); const mid = acted(E).length;
      E.rows = Q(85, 100, T1('13:26')); await tick(W, E, '13:26'); await tick(W, E, '13:27');
      ok(tg === 'fail' ? '停用前明確沒送到的：沒有新成交不補發，有新成交就重新提醒' : '停用前可能送到過的：恢復後有新成交，也只給一次核對', mid === 0 && acted(E).filter(x => /跌破停損/.test(x)).length === want && (want || E.sent.filter(x => /可能已經送到/.test(x) && /跌破/.test(x)).length === 1), [mid, E.sent]);
    }
    // 沒有留下記號
    E = mk({ swing: { closed: [], positions: [P()] }, orders: orders({ b1: 94 }), ...beat('09:59') }); E.rows = Q(95); E.tg = 'fail'; for (const t of ['10:00', '10:01']) await tick(W, E, t); E.tg = 'ok'; E.sent = []; E.rows = Q(95, 100, T1('10:12')); await tick(W, E, '10:15'); await tick(W, E, '10:16');
    ok('停用十幾分鐘、沒有留下記號：照停用處理，舊事件不補發，也有恢復通知', !acted(E).length && E.sent.some(x => /已恢復/.test(x)), E.sent);
    E = mk({ swing: { closed: [], positions: [P()] }, ...beat('09:59') }); E.rows = Q(95); for (let m = 0; m < 30; m++) await tick(W, E, '10:' + String(m).padStart(2, '0')); ok('正例：排程正常時，不會誤判成停用過', !E.sent.length && !E.kv.resume, E.sent);
    ok('心跳每 2 分鐘才寫一次', E.n.beat >= 14 && E.n.beat <= 16, E.n);
    E = mk({ ...beat('13:20') }); for (const t of ['15:00', '15:01', '15:10', '18:00']) await tick(W, E, t); ok('收盤後發現中斷過：只處理一次', E.n.resume === 1, E.n);
    // 記號還沒清掉以前，接收和提醒一律停
    E = mk({ swing: { ...swing, positions: [P()] }, radar: radar(), safeMode: { at: 1 } }); const w = []; for (const [p, body] of [['/swing/ingest', scan({ positions: [up({ last: 80 })] })], ['/radar/ingest', radar().cur], ['/orders', { rows: [] }], ['/swing/edit', { id: 'a', shares: 1 }]]) w.push((await call(E, p, { body })).status);
    ok('舊事件還沒清完：掃描、雷達、掛單表、持倉都不收，也不推播', w.every(x => x === 423) && !E.sent.length, w);
    E = mk({ swing, swingPush: { id: PREV, status: 'failed', tries: 1, first: 1, at: 1 }, ...pushed && {}, safeMode: { at: 1 } }); await tick(W, E, '15:00'); r = await call(E, '/swing/ingest', { body: scan({ made: `${PREV}T07:00:00.000Z` }, PREV) }, at('15:01')); const a = E.sent.filter(x => /收盤整理/.test(x)).length;
    E.kv.swingPush = { id: D, status: 'void', voidAt: at('15:00'), tries: 1, first: 1, at: 1 }; await call(E, '/swing/ingest', { body: scan({ made: `${D}T07:30:00.000Z`, positions: [] }) }, at('15:31')); ok('停用前算好的報告作廢；恢復後重新算好的同一天報告照送', a === 0 && E.sent.filter(x => /收盤整理/.test(x)).length === 1, E.sent);
    // 維護模式收到的東西不會在解除後變成舊指示
    E = mk({ swing: { ...swing, positions: [P()] }, orders: orders({ b1: 94 }), radar: radar(), ...pushed }, { MAINT: '維護中' }); E.rows = Q(95, 100, { h: '95', l: '92' }); await tick(W, E, '10:00'); r = await call(E, '/radar/ingest', { body: { ...radar().cur, date: D, mode: 'morn' } }, at('10:01')); await tick(W, E, '10:10'); delete E.env.MAINT; E.rows = Q(93, 100, { h: '95', l: '92' }); for (const t of ['10:12', '10:13', '10:17']) await tick(W, E, t);
    ok('維護模式解除：停用期間的到價和雷達都不補發', !acted(E).length && r.status === 423 && !E.kv.safeMode, [r.t, E.sent]);
    r = await call(mk({}, { MAINT: '維護中' }), '/version', { headers: {} }); const r3 = await call(mk({ safeMode: { at: 1 } }), '/version', { headers: {} }), r4 = await call(mk({}), '/version', { headers: {} }); ok('/version 分得出 維護中、恢復中、正常', /維護中/.test(r.t) && /恢復中/.test(r3.t) && /正常/.test(r4.t), [r.t, r3.t, r4.t]);
  });

  await sec('四之 2：待核的舊資料，和只看差異的比對', async () => {
    const cur = { swing: { scan: scan({}, PREV), positions: [P({ shares: 500 }), P({ id: 'n', code: '5555', name: '新的' })], closed: [], rev: 'r2' }, orders: orders({ b1: 96 }), swingFired: { 'a:near': D, tr: { day: D, k: { 'a:close': { status: 'unknown', tries: 2, first: 1, at: 1, unsure: 1, extra: 1 } } } }, ordersFired: { sum: D } };
    const led = E => JSON.stringify([E.kv.swingFired, E.kv.ordersFired]), plant = T.plant(call);
    const src = mk({ swing: { ...cur.swing, positions: [P()] }, orders: orders({ b1: 94, stop: 90 }) }), bk = (await call(src, '/backup/export')).j, none = await T.file({ positions: src.kv.swing.positions, closed: [], orders: null });
    for (const [name, b] of [['有掛單表', bk], ['沒有掛單表', none]]) {
      E = mk(cur); const l0 = led(E); r = await plant(E, b);
      ok(`${name}：放進待核的舊資料，有比的都一致、持倉待核、通知紀錄不動`, r.j.match.swing && (b === bk ? r.j.match.orders && r.j.same : r.j.match.orders === null && !r.j.same && r.j.status === 'partial') && E.kv.swing.positions[0].shares === 777 && E.kv.swing.positions[0].chk === 'restored' && (b === bk ? E.kv.orders.chk === 'restored' : !E.kv.orders) && led(E) === l0, [r.t, E.kv]);
    }
    E = mk(cur); const same = JSON.stringify(E.kv); E.env.MAINT = '維護中'; for (const f of [b => { b.data.positions[0].price = 1; }, b => { b.app = 'x'; }, b => { b.data.positions = 1; }]) { const b = JSON.parse(JSON.stringify(bk)); f(b); r = await call(E, '/backup/restore', { body: { backup: b } }); if (r.status !== 400 || /rescue/.test(r.t)) break; } ok('損壞的備份：拒絕，資料不動', r.status === 400 && JSON.stringify(E.kv) === same, r.t);
    E = mk(cur); E.kv.swing = '{壞掉'; r = await call(E, '/backup/restore', { body: { backup: bk } }); ok('現在的持倉資料壞掉讀不出來：還是看得到備份裡有什麼，不說一致，也不改資料', r.status === 200 && !r.j.match.swing && !r.j.same && r.j.after.positions === 1 && /讀不出來/.test(r.j.note) && E.kv.swing === '{壞掉', r.t);
    E = mk(cur); r = await call(E, '/backup/restore', { body: { backup: bk } }); const b4 = JSON.stringify(E.kv); r = await call(E, '/backup/restore', { body: { backup: bk, confirm: true } }); ok('任何時點插入更新都不會被 Worker 蓋掉：Worker 已經沒有覆寫的路徑', r.status === 409 && JSON.stringify(E.kv) === b4, r.t);
    E = mk(cur); await plant(E, bk); E.kv.orders = orders({ b1: 77 }); E.env.MAINT = '維護中'; r = await call(E, '/backup/restore', { body: { backup: bk } }); ok('一致之後又被改掉：再核對一次就看得到', r.j.match.swing && !r.j.match.orders, r.t);
    E = mk({ ...cur, ...beat('13:18') }); await plant(E, bk, at('13:15')); E.rows = Q(80, 100, { h: '99', l: '79' }); for (const t of ['13:19', '13:20', '13:21', '13:22']) await tick(W, E, t); ok('待核的舊資料：舊停損線和舊掛單表都只請核對', !acted(E).length && chk(E).length > 0, E.sent);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
