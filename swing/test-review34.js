/*
 * ChatGPT 34 號檔的反例：node swing/test-review34.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const path = require('path');
const T = require('./fake.js'), { D, PREV, at, mk, go, P, Q, F60 } = T;
(async () => {
  const FILE = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js');
  const W = await T.load(['swingIntraday', 'ordersWatch', 'runCheck'], FILE), S = await T.load([], process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W);
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 700)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  // 叫你去做的字（不是只數識別碼，看最後送出的全文）
  const ACT = /賣 1\/3|賣出「全部」|限價賣出|現在就掛|現在掛|明天要賣|停損成立|明天照表賣|前掛零股|🔴 賣出|出場或減碼/;
  const acted = E => E.sent.filter(x => ACT.test(x)), quiet = E => E.sent.filter(x => !ACT.test(x) && !/已恢復自動提醒|監控名單/.test(x));
  const intra = (E, hm) => go(E, at(hm), () => W.swingIntraday(E.env, at(hm))), ow = (E, hm) => go(E, at(hm), () => W.ordersWatch(E.env, at(hm))), rc = (E, hm) => go(E, at(hm), () => W.runCheck(E.env, at(hm)));
  const tick = async (w, E, hm, d) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const scan = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 95, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const T1 = (hm, d) => ({ tlong: String(at(hm, d)) }), beat = hm => ({ beat: { at: at(hm) } });
  const ix = (hm, d) => ({ ...Q(1)[0], ...(hm ? T1(hm, d) : {}) }), q = (c, z = 95, o = {}) => ({ ...Q(z, 100, { h: '96', l: '94' })[1], c, ...o }), OLD = T1('13:30', PREV);
  const hot = (codes, h = '4', o = {}) => ({ sym: Object.fromEntries(['TAIEX', 'TPEx', ...codes].map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:' + h, dTrend: -1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1, ...o }])), fired: {} });
  const lose = (E, key) => { E.putFail = (k, i, v) => k === key && /"status":"(sent|unknown)"/.test(v || ''); };
  // 查台股今天有沒有開盤的第二個來源（Yahoo 加權指數）：open = 今天有、shut = 只到昨天、down = 查不到
  const yahoo = (E, s) => { E.up = async u => { if (s !== 'down' && /TWII/.test(u)) return new Response(JSON.stringify({ chart: { result: [{ meta: {}, timestamp: [at('09:00', PREV) / 1000, ...(s === 'open' ? [at('09:00') / 1000] : [])] }] } })); throw new Error('連不上'); }; };

  await sec('1：同一個部位，滿 60 天和跌破停損只能叫你賣一次', async () => {
    const pos = o => mk({ swing: { positions: [P({ days: 59, ...o })], closed: [], rev: 'r' }, beat: { at: at('13:14') } }, { WATCH_LIST: '' }), px1 = (E, z, hm) => { E.rows = Q(z, 100, T1(hm)); if (E.kv.beat && !E.kv.safeMode) E.kv.beat = { at: at(hm) - 60000 }; };
    E = pos(); px1(E, 95, '13:16'); await tick(W, E, '13:16'); const a = acted(E).length; px1(E, 89, '13:21'); for (const t of ['13:21', '13:22']) await tick(W, E, t);
    ok('13:16 滿期已送達、13:21 跌破：動作一次，跌破另外一則核對', a === 1 && acted(E).length === 1 && quiet(E).length === 1 && /跌破/.test(quiet(E)[0]) && /核對/.test(quiet(E)[0]) && /89/.test(quiet(E)[0]) && !/777/.test(quiet(E)[0]), E.sent);
    E = pos(); px1(E, 95, '13:16'); lose(E, 'swingFired'); await tick(W, E, '13:16'); E.putFail = null; await tick(S, E, '13:17'); await tick(W, E, '13:19'); px1(E, 89, '13:21'); for (const t of ['13:21', '13:22', '13:25']) await tick(W, E, t);
    ok('滿期送達但沒寫回、停用再恢復、又跌破：不再叫賣，跌破照樣告知', acted(E).length === 1 && quiet(E).filter(x => /跌破/.test(x)).length === 1, E.sent);
    E = pos(); px1(E, 89, '13:21'); lose(E, 'swingFired'); await tick(W, E, '13:21'); E.putFail = null; px1(E, 95, '13:26'); for (const t of ['13:26', '13:27', '13:29']) await tick(W, E, t);
    ok('反方向：跌破可能已送達、13:26 回到線上仍滿期：不再叫賣', acted(E).length === 1, E.sent);
    E = pos(); px1(E, 89, '13:21'); lose(E, 'swingFired'); await tick(W, E, '13:21'); E.putFail = null; await tick(S, E, '13:22'); await tick(W, E, '13:24'); px1(E, 95, '13:26'); for (const t of ['13:26', '13:27']) await tick(W, E, t);
    ok('反方向再加停用、恢復：不再叫賣', acted(E).length === 1, E.sent);
    E = pos(); px1(E, 95, '13:16'); E.tg = 'timeout'; await tick(W, E, '13:16'); E.tg = 'ok'; px1(E, 89, '13:21'); for (const t of ['13:21', '13:22']) await tick(W, E, t);
    ok('滿期結果不明、又跌破：不再叫賣', acted(E).length === 1 && quiet(E).some(x => /跌破/.test(x)), E.sent);
    E = pos(); px1(E, 95, '13:16'); E.tg = 'fail'; await tick(W, E, '13:16'); E.tg = 'ok'; px1(E, 89, '13:21'); await tick(W, E, '13:21');
    ok('正例：滿期那則明確沒送到，跌破照常叫你處理一次', acted(E).length === 1 && /預估收盤跌破/.test(acted(E)[0]), E.sent);
    E = pos(); px1(E, 95, '13:16'); E.tg = 'fail'; await tick(W, E, '13:16'); E.tg = 'ok'; await tick(S, E, '13:17'); await tick(W, E, '13:19'); px1(E, 89, '13:21'); await tick(W, E, '13:21');
    ok('正例：明確沒送到、停用再恢復後跌破，照常叫你處理一次', acted(E).length === 1, E.sent);
    // 部分成交、新部位、已結束部位
    const first = async () => { E = pos(); px1(E, 95, '13:16'); await tick(W, E, '13:16'); E.sent = []; };
    await first(); r = await call(E, '/swing/edit', { body: { id: 'a', shares: 300 } }, at('13:18')); px1(E, 89, '13:21'); await tick(W, E, '13:21'); ok('賣掉一部分、改了股數：剩下的只請核對', r.status === 200 && !acted(E).length && quiet(E).length === 1, [r.t, E.sent]);
    await first(); E.kv.swing.positions = [P({ id: 'b', days: 10 })]; px1(E, 89, '13:21'); await tick(W, E, '13:21'); ok('正例：同一檔是新的部位，跌破照常叫你處理', acted(E).length === 1, E.sent);
    await first(); await call(E, '/swing/sell', { body: { id: 'a', price: 95 } }, at('13:18')); px1(E, 89, '13:21'); await tick(W, E, '13:21'); ok('正例：已按「已賣」，不再提醒', !E.sent.some(x => /波段/.test(x) && /9999/.test(x)), E.sent);
    // 收盤整理：盤中已叫過，不能當成新的賣出指示
    const rep = async p => { E.sent = []; E.kv.beat = { at: at('14:00') }; await call(E, '/swing/ingest', { body: scan({ positions: [up({ last: 89, days: 60, expire: true, ...p })] }) }, at('15:00')); return E.sent[0] || ''; };
    await first(); let t = await rep(); ok('盤中叫過賣，收盤整理先請核對成交，不列進「明天要賣」', /測試 9999/.test(t) && /已經提醒過/.test(t) && !/明天要賣/.test(t), t);
    E = pos(); t = await rep(); ok('正例：盤中沒叫過，收盤整理照列明天要賣', /明天要賣/.test(t), t);
    r = await call((await first(), E), '/swing/state', {}, at('13:20')); ok('網頁讀得到「今天已經提醒過賣出」', r.j.asked && r.j.asked.includes('a'), r.j.asked);
  });

  await sec('1：處理帳同一檔也一樣', async () => {
    const F = { '09:00': 88, '10:00': 88, '11:00': 88 };
    const stop = () => { E = mk({ orders: orders({ stop: 90, b1: 96 }), state: { sym: {}, fired: {} } }, { FUGLE_KEY: 'f' }); E.fugle = F60(F); E.rows = Q(88, 100, { h: '95', l: '87' }); };
    stop(); await ow(E, '10:03'); const a = acted(E).length; await ow(E, '11:03'); await ow(E, '12:03');
    ok('10:00、11:00、12:00 連續收在停損下面：只叫你處理一次，後面只請核對', a === 1 && acted(E).length === 1 && quiet(E).some(x => /11:00/.test(x)), E.sent);
    E.rows = Q(97, 100, { h: '97', l: '87' }); await ow(E, '12:30'); ok('停損叫過之後反彈到第一批：不再叫你掛', acted(E).length === 1 && quiet(E).some(x => /第一批/.test(x)), E.sent);
    stop(); E.tg = 'fail'; await ow(E, '10:03'); E.tg = 'ok'; await ow(E, '11:03'); ok('正例：10:00 明確沒送到，11:00 照常叫你處理', acted(E).length === 1, E.sent);
    E = mk({ orders: orders({ b1: 94, b2: 97, stop: 80 }) }); E.rows = Q(95, 100, { h: '95', l: '93' }); await ow(E, '10:05'); E.rows = Q(97, 100, { h: '97', l: '93' }); await ow(E, '10:30'); ok('正例：第一批、第二批是不同的部分，各提醒一次', acted(E).length === 2, E.sent);
    // 監控股和掛單表是兩個入口
    const both = o => { E = mk({ state: hot(['9001']), ...o }, { WATCH_LIST: '9001 範例一 上市' }); E.rows = [ix(), q('9001', 95, { h: '95' })]; };
    both({ orders: orders({ code: '9001', name: '範例一', b1: 94, stop: 80 }) }); await rc(E, '13:05'); await ow(E, '13:05'); ok('同一檔有掛單表：只有掛單表叫你賣，監控那則只講事實', acted(E).length === 1 && /第一批/.test(acted(E)[0]) && quiet(E).some(x => /掛單表的提醒為準/.test(x)), E.sent);
    both({}); await rc(E, '13:05'); ok('正例：沒有掛單表，監控那則照原本的規則', acted(E).length === 1, E.sent);
    both({ orders: orders({ code: '9001', name: '範例一', b1: 94 }, { date: '2026-12-10' }) }); await rc(E, '13:05'); ok('正例：掛單表過期了，監控那則照原本的規則', acted(E).length === 1, E.sent);
  });

  await sec('2：人工救回', async () => {
    const cur = { swing: { scan: scan({}, PREV), positions: [P({ shares: 500 })], closed: [], rev: 'r2' }, orders: orders({ b1: 96 }) };
    const src = mk({ swing: { ...cur.swing, positions: [P()] }, orders: orders({ b1: 94, stop: 90 }) }), bk = (await call(src, '/backup/export')).j, none = (await call(mk({ swing: src.kv.swing }), '/backup/export')).j, raw = { positions: [P()], closed: [], rev: 'x' };
    const post = async (E, body) => (await call(E, '/backup/restore', { body })).j || {}, pre = (E, b) => post(E, { backup: b }), start = (E, b) => post(E, { backup: b, start: true });
    const paste = (E, x, skip) => { for (const k of Object.keys(x || {})) if (k !== skip) { if (x[k] == null) delete E.kv[k]; else E.kv[k] = JSON.parse(x[k]); } };
    const green = j => (j.fine !== undefined ? j.fine === true : !!(j.match && j.match.swing && j.match.orders && (!j.guard || (j.guard.swing && j.guard.orders)))), M = kv => mk(kv, { MAINT: '維護中' });
    E = M(cur); paste(E, (await start(E, bk)).rescue); ok('正例：開始救回、貼完，可以恢復', green(await pre(E, bk)), E.kv);
    for (const p of E.kv.swing.positions) { delete p.chk; delete p.rs; } const keep = JSON.stringify(E.kv.rescue), g0 = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'rescue') throw new Error('讀不到'); return g0(k, t); };
    r = await pre(E, bk); ok('救回計畫讀不到、保護標記不見：不能說可以恢復，也不給新的內容', !green(r) && !r.rescue && JSON.stringify(E.kv.rescue) === keep, r);
    delete E.env.MAINT; await tick(W, E, '15:00'); await tick(W, E, '15:01'); ok('這時刪掉維護模式：計畫讀不到就不恢復', !!E.kv.safeMode && !E.kv.resume, E.kv);
    E.env.KV.get = g0; await tick(W, E, '15:02'); r = await call(E, '/orders', { body: { rows: [] } }, at('15:03')); ok('計畫讀得到、但還沒核完：一樣不恢復，也不收修改，畫面說明原因', !!E.kv.safeMode && !E.kv.resume && r.status === 423 && /救回/.test(r.t), [r.t, E.kv.safeMode]);
    paste(E, (await pre(E, bk)).rescue); await tick(W, E, '15:05'); await tick(W, E, '15:06'); ok('正例：補貼完，自動恢復', !E.kv.safeMode && !!E.kv.resume && !E.kv.rescue, [E.kv.safeMode, E.kv.rescue]);
    // 只貼一半就想恢復
    E = M(cur); paste(E, (await start(E, bk)).rescue, 'orders'); await tick(W, E, '14:59'); delete E.env.MAINT; await tick(W, E, '15:00'); await tick(W, E, '15:02'); ok('只貼一半就刪掉維護模式：不恢復', !!E.kv.safeMode && !E.kv.resume, E.kv.rescue);
    // 只看差異不能鎖住
    E = M(cur); r = await pre(E, bk); await tick(W, E, '14:59'); delete E.env.MAINT; await tick(W, E, '15:00'); await tick(W, E, '15:01'); ok('正例：維護模式裡只看差異、沒有開始救回：不留計畫，可以正常恢復', !r.rescue && !E.kv.rescue && !E.kv.safeMode && E.kv.swing.positions[0].shares === 500, [r, E.kv.rescue]);
    // 換檔：標準檔（沒有掛單表）換成舊格式
    E = M({ ...cur }); await start(E, none); r = await pre(E, raw); const r2 = await start(E, raw); ok('標準檔換舊格式：不叫你刪掉掛單表', !(r.rescue && 'orders' in r.rescue) && !(r2.rescue && 'orders' in r2.rescue) && !green(r) && !green(r2), [r.rescue, r2.rescue]);
    E = M({ ...cur }); await start(E, raw); r = await start(E, none); ok('反過來，舊格式換標準檔：第一份還沒完成，不給第二份的內容', !r.rescue && !green(r), r);
    E = M({ ...cur }); paste(E, (await start(E, raw)).rescue); r = await pre(E, raw); ok('正例：舊格式自己走完，掛單表原封不動', green(r) && E.kv.orders.rows[0].b1 === 96 && !E.kv.orders.chk, [r, E.kv.orders]);
    r = await start(E, bk); ok('正例：第一份完成後，可以再用第二份', r.rescue && 'orders' in r.rescue, r);
    E = M({ ...cur, swing: { ...cur.swing, positions: [P()] } }); E.kv.orders = '{壞掉'; r = await pre(E, raw); ok('舊格式、掛單表讀不出來：不能說可以恢復', !green(r) && !(r.rescue && 'orders' in r.rescue), r);
    // 放棄
    E = M(cur); const was = JSON.parse(JSON.stringify(E.kv)); paste(E, (await start(E, bk)).rescue, 'orders'); r = await call(E, '/backup/restore', { body: { cancel: true } }); const c1 = r.status; Object.assign(E.kv, { swing: was.swing, orders: was.orders }); r = await call(E, '/backup/restore', { body: { cancel: true } });
    ok('放棄救回：貼到一半不行，貼回開始前的內容才可以', c1 === 409 && r.status === 200 && !E.kv.rescue, [c1, r.t]);
    E = M(cur); E.putFail = k => k === 'rescue'; r = await call(E, '/backup/restore', { body: { backup: bk, start: true } }); ok('計畫寫不進去：不給要貼的內容', !(r.j && r.j.rescue), r.t);
    E = M(cur); await start(E, bk); paste(E, (await pre(E, bk)).rescue); E.kv.swing.rev = 'old'; r = await pre(E, bk); ok('貼完又被舊工作蓋過：不能恢復，再給一次', !green(r) && r.rescue && 'swing' in r.rescue, r);
  });

  await sec('3：缺行情交接、當日來源倒退', async () => {
    const both = more => mk({ state: hot(['9001', '9002'], '4', { hUpper: 200 }), orders: orders({ code: '9001', name: '範例一', stop: 90 }), ...more }, { WATCH_LIST: '9001 範例一 上市,9002 範例二 上市' });
    // 監控看到新的指數，掛單表那次卻全部停在昨天
    E = both(); for (const t of ['13:20', '13:21', '13:23']) { E.rows = [ix(), q('9002')]; await rc(E, t); E.rows = [ix('13:30', PREV), q('9001', 95, OLD)]; await ow(E, t); } ok('監控看到今天開盤、掛單表全部停在昨天：缺行情那檔剛好提醒一次', E.sent.filter(x => /範例一/.test(x) && /待核/.test(x)).length === 1 && !acted(E).length, E.sent);
    E = mk({ swing: { positions: [P()] }, orders: orders({ stop: 80 }) }); E.rows = Q(95); await intra(E, '10:00'); await ow(E, '10:00'); E.rows = [ix('13:30', PREV), q('9999', 95, OLD)]; for (const t of ['13:20', '13:22', '13:26']) { await intra(E, t); await ow(E, t); } ok('早上看過今天的行情，後來整批倒退成昨天：波段、掛單表各一則待核', E.sent.length === 2 && !acted(E).length, E.sent);
    E = mk({ swing: { positions: [P()] }, orders: orders({ stop: 80 }) }); yahoo(E, 'open'); E.rows = [ix('13:30', PREV), q('9999', 95, OLD)]; for (const t of ['10:00', '13:20', '13:22', '13:26']) { await intra(E, t); await ow(E, t); } ok('整天都停在昨天，但另一個來源說今天有開盤：各一則待核', E.sent.length === 2 && !acted(E).length, E.sent);
    E = mk({ swing: { positions: [P()] }, orders: orders({ stop: 80 }), state: hot(['9001']) }, { WATCH_LIST: '9001 範例一 上市' }); yahoo(E, 'shut'); E.rows = [ix('13:30', PREV), q('9999', 95, OLD), q('9001', 95, OLD)]; for (const t of ['10:00', '13:20', '13:22', '13:26', '13:32', '13:55']) { await intra(E, t); await ow(E, t); await rc(E, t); } ok('兩個來源都只有昨天：不能確認是不是休市，13:25 後三個入口各待核一次，收盤後不再發', E.sent.length === 3 && E.sent.every(x => /待核|抓不到/.test(x) && /也可能是休市/.test(x)), E.sent);
    E = mk({ orders: orders({ stop: 80 }) }); yahoo(E, 'down'); E.rows = [ix('13:30', PREV), q('9999', 95, OLD)]; for (const t of ['13:20', '13:25', '13:27', '13:55']) await ow(E, t); ok('兩個來源都不能確定：一則待核，寫明可能休市', E.sent.length === 1 && /休市/.test(E.sent[0]) && !acted(E).length, E.sent);
    // 時間和高低價都有，但成交價一直空白
    E = both(); for (let m = 15; m < 30; m++) { E.rows = [ix(), q('9001', 95, { z: '-' }), q('9002', 95, { z: '-' })]; await rc(E, '13:' + m); await ow(E, '13:' + m); } ok('成交價從 13:15 起一直空白：兩檔各一則待核', E.sent.filter(x => /範例一/.test(x)).length === 1 && E.sent.filter(x => /範例二/.test(x)).length === 1 && !acted(E).length, E.sent);
    E = both(); for (let m = 15; m < 30; m++) { const z = m % 4 ? '-' : '95'; E.rows = [ix(), q('9001', 95, { z }), q('9002', 95, { z })]; await rc(E, '13:' + m); await ow(E, '13:' + m); } ok('正例：成交價斷斷續續空白，不算沒行情', !E.sent.length, E.sent);
    E = mk({ swing: { positions: [P(), P({ id: 'b', code: '8888', name: '乙' })] } }); E.rows = [ix('13:30', PREV), q('9999', 85, T1('13:21')), q('8888', 95, OLD)]; await intra(E, '13:21'); ok('正例：一檔缺行情，另一檔的真跌破照常提醒', acted(E).length === 1 && quiet(E).length === 1, E.sent);
  });

  await sec('3：同一天的舊資料又改了值', async () => {
    const ing = async (u, now, o = {}) => { E = mk({ swing: { scan: scan({ made: `${PREV}T06:50:00.000Z` }, PREV), positions: [P({ last: 95, days: 10, sf: 1, skip: 0, pnlPct: 0, trailOn: false, broke: false, expire: false, expireTomorrow: false, hiClose: 105 })], closed: [], rev: 'r' } }); await call(E, '/swing/ingest', { body: scan({ made: new Date(now - 600000).toISOString(), positions: [up({ lastDate: PREV, days: 10, ...u })], ...o }, PREV) }, now); return E.kv.swing.positions[0]; };
    r = await ing({ last: 89 }, at('15:00')); ok('今天收盤後，同是昨天的資料把 95 改成 89：先核對，不改成跌破', !r.broke && r.chk === 'stale' && !acted(E).length, [r, E.sent]);
    r = await ing({ stop: 97 }, at('15:00')); ok('同一天的資料改了停損線：先核對', r.chk === 'stale' && r.stop === 90, r);
    r = await ing({ trailOn: false }, at('15:00')); ok('正例：休市日重算、內容一樣，不動也不待核', !r.chk && !r.broke, r);
    r = await ing({ last: 89 }, at('08:50')); ok('正例：早上補跑，昨天就是最近的收盤，有修正照常更新', !r.chk && r.broke, r);
  });

  await sec('4：初始化、強制重送', async () => {
    E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, beat: null }); const w = []; for (const t of ['10:12', '20:00', '08:31']) w.push((await call(E, '/swing/edit', { body: { id: 'a', shares: 1 } }, at(t))).status);
    r = await call(E, '/swing/state', {}, at('20:01')); ok('剛裝好、排程還沒跑過：任何時間都不收修改，畫面寫原因', w.every(x => x === 423) && r.j.locked && /排程/.test(r.j.positions[0].err) && E.kv.swing.positions[0].shares === 777, [w, r.j.positions[0].err]);
    await tick(W, E, '20:02'); r = await call(E, '/swing/edit', { body: { id: 'a', shares: 5 } }, at('20:03')); ok('正例：晚上安裝，排程跑過一次就能改', r.status === 200, r.t);
    E = mk({ swing: { positions: [P()] }, swingFired: { tr: { day: D, k: { 'a:close': { status: 'sending', tries: 1, first: 1, at: 1 } } } }, beat: null }); await tick(W, E, '08:31'); ok('早上 08:31 第一次執行：先清理，不是只寫心跳', !!E.kv.resume && E.kv.swingFired.tr.k['a:close'].status === 'void', E.kv);
    E = mk({ swing: { positions: [P()] }, ...beat('10:00') }); r = await call(E, '/swing/state', {}, at('10:30')); ok('排程中斷：網頁拿得到最後一次執行的時間', r.j.gap && r.j.beatAt === at('10:00'), r.j.beatAt);
    const late = async (made, qs = '') => { E = mk({ swing: { scan: scan({}, PREV), positions: [P()], closed: [], rev: 'r' }, resume: { at: at('15:00') } }); await call(E, '/swing/ingest' + qs, { body: scan({ made, positions: [up({ last: 80 })] }) }, at('15:01')); return acted(E).length; };
    ok('恢復前算好的報告，用強制重送也不發', await late(`${D}T06:50:00.000Z`, '?force=1') === 0, E.sent); ok('沒有製作時間：不發', await late(undefined) === 0, E.sent); ok('製作時間剛好等於恢復時間：不發', await late(`${D}T07:00:00.000Z`) === 0, E.sent); ok('正例：恢復後才算好的，強制重送照發', await late(`${D}T07:00:30.000Z`, '?force=1') === 1, E.sent);
  });

  await sec('5：執行紀錄不帶私人資料', async () => {
    const logs = async f => { const L = [], real = console.log, err = console.error; const hook = () => { console.log = (...a) => L.push(a.map(x => (x && x.stack) || String(x)).join(' ')); console.error = console.log; }; const g = globalThis.Response; try { await f(hook); } catch (e) { L.push('沒接住：' + e.message); } finally { console.log = real; console.error = err; globalThis.Response = g; } return L.join('\n'); };
    const tickLog = (w, E, hm) => logs(hook => go(E, at(hm), async () => { hook(); const L = []; await w.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }));
    const SECRET = /範例|機密|9001|9999|測試|777|Unexpected|valid JSON/;
    E = mk({ state: { sym: {}, fired: {} }, swing: '機密 777 股', orders: '機密 9999', radar: '{"機密"', ...beat('10:11') }, { WATCH_LIST: '9001 範例一 上市', FUGLE_KEY: 'f', BUDGET: '9' }); let L = await tickLog(W, E, '10:12'); ok('資料壞掉、行情全部失敗：紀錄只有第幾筆和錯誤種類', L.length > 0 && !SECRET.test(L), L);
    E = mk({ swing: { positions: [P()] }, ...beat('13:20') }); E.rows = Q(85); E.tg = 'timeout'; E.putFail = k => k === 'swingFired' && E.sent.length; L = await tickLog(W, E, '13:21'); ok('推播和存檔失敗：紀錄不帶股票', L.length > 0 && !SECRET.test(L), L);
    for (const [name, w] of [['正常版', W], ['安全版', S]]) { E = mk({ swing: '機密 777 股', ...beat('10:11') }); L = await logs(hook => go(E, at('10:12'), async () => { hook(); const x = await w.default.fetch(new Request('https://w.example/swing/state', { headers: { 'X-Key': 'k' } }), E.env, {}); console.log('回覆', x.status, await x.text()); })); ok(`${name}：網頁請求遇到壞資料，紀錄和回覆都不帶內容`, /回覆 500/.test(L) && !SECRET.test(L), L); }
    r = await call(mk({}, { WATCH_LIST: '9001 範例一 上市,壞的' }), '/version', { headers: {} }); ok('沒有密碼看得到的內容不含名單', !/範例|9001/.test(r.t), r.t); r = await call(mk({}), '/swing/state', { headers: {} }); ok('沒有密碼讀持倉：拒絕，也不含名單', r.status === 401 && !/範例|900/.test(r.t), r.t);
    // 移除再加回：舊狀態不能跟著回來
    E = mk({ state: { ...hot(['9001']), tr: { [`live:9001:hUp:2026-12-22`]: { status: 'unknown', tries: 1, first: 1, at: at('10:00') } } } }, { WATCH_LIST: '9002 範例二 上市' }); E.rows = [ix(), q('9002')]; await rc(E, '13:05'); const gone = !E.kv.state.sym['9001']; E.env.WATCH_LIST = '9001 範例一 上市'; E.rows = [ix(), q('9001')]; await rc(E, '13:06'); ok('移除再加回：當成新的一檔，不補發舊訊號', gone && !acted(E).length, E.sent);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
