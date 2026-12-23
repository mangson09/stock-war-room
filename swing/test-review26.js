/*
 * 26 號檔六項必修的反例：node swing/test-review26.js
 * 只看「實際送出的文字」和「存下來的資料」，所以可以拿舊版對照：WORKER_FILE=舊版.js node swing/test-review26.js
 */
'use strict';
const T = require('./fake.js');
const { D, PREV, NEXT, at, mk, go, P, Q, F60 } = T;
const BUY = /可以買|明天買進|恢復買進|照名單買|照單買|限價 ≤/;

(async () => {
  const W = await T.load(['swingIntraday', 'swingReport', 'swingMorning', 'ordersWatch', 'runCheck', 'swingKick', 'reportRetry', 'radarWatch', 'backupDaily']);
  // 還原要在維護模式才准做：測試裡只在還原那一個請求期間打開
  const call = T.caller(W), req = async (E, p, ...a) => { const m = /restore|recover/.test(p); if (m) E.env.MAINT = '維護中'; try { return await call(E, p, ...a); } finally { if (m) delete E.env.MAINT; } };
  let n = 0, bad = 0;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 900)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const scan = (o = {}, date = D) => ({ v: 1, date, buyOk: true, cands: [], nearMiss: [], hold: [], universe: { fresh: 780 }, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 95, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const intra = (E, hm, d) => go(E, at(hm, d), () => W.swingIntraday(E.env, at(hm, d)));
  const ow = (E, hm, d) => go(E, at(hm, d), () => W.ordersWatch(E.env, at(hm, d)));
  const retry = (E, hm, d) => go(E, at(hm, d), () => W.reportRetry(E.env, at(hm, d)));
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: 90, stopBy: '1h', ...o });
  const orders = (r = {}, o = {}) => ({ date: PREV, set: '2026-12-21T12:00:00.000Z', rows: [row(r)], ...o });
  const acted = E => E.sent.filter(x => /賣 1\/3|賣出「全部」|停損成立|處理剩下的持股|明天照表賣|還沒掛的現在掛/.test(x));
  let E, r;

  await sec('必修 1：限制要貫穿補送的舊文字', async () => {
    const days = []; for (let t = at('09:00', '2025-01-01'); t < at('09:00', '2026-12-23'); t += 86400000) if (![0, 6].includes(new Date(t + 288e5).getUTCDay())) days.push(t);
    const c = days.map((t, i) => (i === days.length - 1 ? 140 : 100 + (i % 2)));
    const done = Object.fromEntries(['TPEx', '2344', '2351', '2449', '2472', '6451', '3363', '4991', '2330'].map(k => [k, { dSlot: '2026-12-22:close', hSlot: '2026-12-22:4', dTrend: 1, hTrend: 1 }]));
    E = mk({ state: { fired: {}, sym: { ...done, TAIEX: { ma60: 1, dSig: 1, dTrend: -1 } } } }, { NEW_BUYS: '解除限制' });
    E.up = async u => { if (!u.includes('TWII')) throw new Error('x'); return new Response(JSON.stringify({ chart: { result: [{ timestamp: days.map(t => t / 1000), indicators: { quote: [{ open: c, high: c.map(x => x + 1), low: c.map(x => x - 1), close: c }] } }] } })); };
    E.tg = 'fail'; await go(E, at('14:05'), () => W.runCheck(E.env, at('14:05')));
    const calls = E.calls;
    E.env.NEW_BUYS = ''; E.tg = 'ok'; await go(E, at('14:10'), () => W.runCheck(E.env, at('14:10')));
    ok('允許時產生、沒送成功，改成限制後補送：沒有「恢復買進」', calls > 0 && E.sent.length === 1 && /大盤日線翻多/.test(E.sent[0]) && !BUY.test(E.sent[0]) && /不開新倉/.test(E.sent[0]), [calls, E.sent]);
  });

  await sec('必修 2：整點收盤要有那一根 K 棒的證據', async () => {
    const env = { FUGLE_KEY: 'f' }, low = { h: '95', l: '89' };
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 91, '10:00': 89 }); E.rows = Q(89, 100, low); await ow(E, '10:02'); await ow(E, '10:03');
    ok('10:00 收 91、10:02 才跌到 89：不能說整點跌破', acted(E).length === 0 && !E.sent.some(x => /收在 89/.test(x)), E.sent);
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 88, '10:00': 88 }); E.rows = Q(88.5, 100, low); await ow(E, '10:02'); await ow(E, '10:03');
    ok('10:00 真的收 88、現在還在下面：提醒一次，寫的是 K 棒收盤 88', acted(E).length === 1 && /收在 88/.test(acted(E)[0]), E.sent);
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 88, '10:00': 92 }); E.rows = Q(92, 100, { h: '95', l: '87' }); E.tg = 'fail'; await ow(E, '10:02'); E.tg = 'ok'; await ow(E, '10:07'); await ow(E, '10:12');
    ok('真跌破後回升：補送寫事實和現況，不叫賣', E.sent.some(x => /收在 88/.test(x) && /92/.test(x)) && acted(E).length === 0, E.sent);
    E = mk({ orders: orders() }); E.rows = Q('-', 100, { b: '89_', o: '89', h: '95', l: '89' }); for (const t of ['10:01', '10:02', '10:12', '10:13']) await ow(E, t);
    ok('只有買價 89、查不到 K 棒：不叫賣，改成待核', acted(E).length === 0 && E.sent.some(x => /待核/.test(x)), E.sent);
    E = mk({ orders: orders() }); E.rows = Q('-', 100, { b: '', o: '89', h: '-', l: '-', v: '-' }); for (const t of ['10:01', '10:02']) await ow(E, t);
    ok('只有開盤價、沒有最高最低：不叫賣、也不說碰到停損', E.sent.length === 0, E.sent);
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 88, '10:00': 88 }); E.rows = Q(88, 100, low); E.tg = 'fail'; await ow(E, '10:58'); E.tg = 'ok'; E.fugle = F60({ '09:00': 88, '10:00': 91, '11:00': 91 }); await ow(E, '11:02');
    ok('跨過 11:00：10 點那則作廢', !E.sent.some(x => /10:00 收完/.test(x)), E.sent);
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 95, '10:00': 95, '11:00': 95, '12:00': 88, '13:00': 88 }); E.rows = Q(88, 100, low); E.tg = 'fail'; await ow(E, '13:28'); E.tg = 'ok'; await ow(E, '13:31');
    ok('跨過 13:30：13 點那則不再補送', !E.sent.some(x => /13:00 收完/.test(x)), E.sent);
    E = mk({ orders: orders() }, env); E.fugle = F60({ '09:00': 88, '10:00': 88 }); E.rows = Q(88, 100, low); E.tg = 'fail'; await ow(E, '10:02'); E.kv.orders = orders({ stop: 85 }, { set: '2026-12-22T02:04:00.000Z' }); E.tg = 'ok'; await ow(E, '10:07');
    ok('換表、同代號、停損改 85：舊門檻 90 的提醒作廢', !E.sent.some(x => /停損 90/.test(x)) && acted(E).length === 0, E.sent);
    E = mk({ orders: orders({ stop: null, b1: 94 }, { set: '2026-12-22T02:30:00.000Z' }) }); E.rows = Q(91, 100, { h: '95', l: '89' }); await ow(E, '10:31');
    ok('10:30 才存的表：9 點多的最高價不算新事件', acted(E).length === 0, E.sent);
    E = mk({ orders: orders({ stop: null, b1: 94 }, { set: '2026-12-22T02:30:00.000Z' }) }); E.rows = [{ c: 't00', z: '30000', y: '30000' }]; await ow(E, '10:31'); E.rows = Q(91, 100, { h: '95', l: '89' }); await ow(E, '10:32'); r = E.sent.length; E.rows = Q(96, 100, { h: '96', l: '89' }); await ow(E, '10:33');
    ok('盤中存表那一分鐘查不到行情：下一分鐘的舊高點不算，之後真的碰到才提醒', r === 0 && acted(E).length === 1, E.sent);
    E.rows = Q(94, 100, { h: '95', l: '89' }); await ow(E, '11:20');
    ok('存表之後真的碰到第一批：提醒', E.sent.some(x => /到第一批/.test(x)), E.sent);
    E = mk({ orders: orders({ stopBy: 'close' }) }); E.rows = Q('-', 100, { b: '89_', h: '95', l: '89' }); await ow(E, '13:33');
    ok('收盤總結：只有買價，不能當成收盤跌破', E.sent.length === 1 && /待核/.test(E.sent[0]) && acted(E).length === 0, E.sent);
    E = mk({ orders: orders({ stopBy: 'close' }) }); E.rows = Q(89, 100, { h: '95', l: '89', tlong: String(at('13:10')) }); await ow(E, '13:33');
    ok('收盤總結：成交價停在 13:10，不能當成收盤', E.sent.length === 1 && /待核/.test(E.sent[0]) && acted(E).length === 0, E.sent);
    E = mk({ orders: orders({ stopBy: 'close' }) }); E.rows = Q(89, 100, { h: '95', l: '89' }); await ow(E, '13:33'); await ow(E, '13:40');
    ok('收盤總結：真的收在停損下，照常提醒一次', E.sent.length === 1 && /明天照表賣/.test(E.sent[0]), E.sent);
    E = mk({ swing: { positions: [P()] } }); E.rows = Q('-', 100, { b: '89_' }); await intra(E, '13:21'); await intra(E, '13:26');
    ok('波段 13:20：只有買價在停損下，改成先核對，不叫賣', E.sent.length >= 1 && acted(E).length === 0 && E.sent.some(x => /先核對/.test(x)), E.sent);
  });

  await sec('必修 3：補送有上限，不確定過就記住', async () => {
    const report = async (seq) => { E = mk({ swing: { positions: [] } }); E.tg = seq.slice(); await req(E, '/swing/ingest', { body: scan() }); for (let m = 7; m < 60; m += 5) { if (!E.tg.length) E.tg = ['ok']; await retry(E, '15:' + String(m).padStart(2, '0')); } return E; };
    const X = 'timeout', F = 'fail';
    await report([X, X, F, F, F]); ok('不確定 → 不確定：共 2 輪就停', E.calls === 2 && /可能重複|可能跟前一則重複/.test(E.sent[1]), [E.calls, E.sent]);
    await report([X, F, 'ok', 'ok']); ok('不確定 → 明確失敗：停，不能放寬', E.calls === 2, [E.calls, E.sent]);
    await report([F, X, 'ok', 'ok', 'ok']); ok('明確失敗 → 不確定：還有一次補送，而且標示可能重複', E.calls === 3 && /可能/.test(E.sent[1]) && E.sent.length === 2, [E.calls, E.sent]);
    await report([F, F, F, F, F, F, F, F, F, F]); ok('連續明確失敗：第 6 輪後停', E.calls === 6, E.calls);
    await report(['reset', 'ok', 'ok', 'ok']); ok('送到一半斷線：當成不確定，同一輪不馬上重送', E.calls === 2 && /可能/.test(E.sent[1]), [E.calls, E.sent]);
    E = mk({ swing: { positions: [] } }); E.putFail = (k, i, v) => k === 'swingPush' && !/sending/.test(v); await req(E, '/swing/ingest', { body: scan() }); for (const t of ['15:07', '15:12', '15:17', '15:22']) await retry(E, t);
    ok('平台已接受、最後紀錄寫不進去：最多再送一次並標示', E.sent.length <= 2 && (E.sent.length < 2 || /可能/.test(E.sent[1])), E.sent);
    E = mk({ swing: { positions: [] } }); await go(E, at('15:00'), () => Promise.all([1, 2, 3].map(() => W.default.fetch(new Request('https://w.example/swing/ingest', { method: 'POST', headers: { 'X-Key': 'k' }, body: JSON.stringify(scan()) }), E.env, {}))));
    ok('同一份名單同時進來三次：只送一次', E.sent.length === 1, E.sent.length);
    E = mk({ swing: { positions: [] } }); E.tg = 'fail'; await req(E, '/swing/ingest', { body: scan() }, at('15:00')); E.tg = 'fail'; await req(E, '/swing/ingest', { body: scan() }, at('20:50')); E.tg = 'ok'; for (const t of ['21:07', '22:07', '23:07']) await retry(E, t);
    ok('晚點又收到同一份：期限不會重新起算', E.sent.length === 0, E.sent);
    const rd = { v: 1, mode: 'morn', date: PREV, made: `${PREV}T23:40:00.000Z`, score: 0, state: { icon: '🟡', label: '中性', lvl: 'yellow' }, tt: { trend: 1 }, lights: [], A: { swingHeld: 'x', hold: 'x' }, triggers: [] };
    E = mk(); r = await req(E, '/radar/ingest', { body: rd }, at('10:30'));
    ok('盤前雷達到 10:30 才收到：存起來，不推播', E.sent.length === 0 && E.kv.radar.cur.mode === 'morn' && r.j.ok, [E.sent, r.j]);
    ok('回覆寫明「已過時沒送」，不是假裝成功', r.j.sent === false && r.j.push === 'expired', r.j);
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85); E.tg = 'timeout'; for (let m = 20; m < 30; m++) await intra(E, '13:' + m);
    ok('盤中連續逾時：最多 2 則，第二則請先核對有沒有處理過', E.sent.length === 2 && /請先核對/.test(E.sent[1]) && /處理過/.test(E.sent[1]) && !/現在就掛/.test(E.sent[1]), E.sent);
    E = mk({ swing: { positions: [P()] } }); E.rows = Q(85); E.putFail = (k, i) => k === 'swingFired' && i % 3 !== 1; for (let m = 20; m < 30; m++) await intra(E, '13:' + m);
    ok('盤中送出後紀錄寫不進去：最多 2 則', E.sent.length <= 2, E.sent.length);
    E = mk({ swing: { scan: scan({}, PREV), positions: [P({ last: 89, broke: true })] } }); E.tg = 'timeout'; for (let m = 35; m < 55; m++) await go(E, at('08:' + m), () => W.swingMorning(E.env, at('08:' + m)));
    ok('早上提醒連續逾時：最多 2 則', E.sent.length === 2, E.sent.length);
    E = mk({ swing: { positions: [P()] } }); E.tg = 'fail'; await req(E, '/swing/ingest', { body: scan() }); E.tg = 'ok'; await go(E, at('15:20'), () => W.swingKick(E.env, at('15:20')));
    ok('補送期間不會重新掃描', !E.urls.some(u => /github/.test(u)), E.urls);
  });

  const closed = [P({ id: 'c1', code: '7777', sellDate: '2026-12-01', sellPrice: 120, why: '其他', retPct: 19, R: 2, pnl: 1000 })];
  const restore = async (E, bk, now) => { const p = await req(E, '/backup/restore', { body: { backup: bk } }, now); return req(E, '/backup/restore', { body: { backup: bk, rev: p.j && p.j.rev, confirm: true } }, now); };
  const base = { swing: { scan: scan({}, PREV), positions: [P()], closed }, orders: orders({ b1: 94, stop: 90 }) };

  await sec('必修 4：還原後逐筆核對', async () => {
    E = mk(base); let bk = (await req(E, '/backup/export')).j; E.kv.swing.positions = [];
    await restore(E, bk, at('10:04')); E.rows = Q(91, 100, { h: '95', l: '89' }); await ow(E, '10:05'); await ow(E, '10:06');
    ok('還原後下一分鐘：掛單表碰過的舊價位不叫賣，只說要先確認', acted(E).length === 0 && E.sent.some(x => /還原/.test(x) && /確認/.test(x)), E.sent);
    E.rows = Q(88, 100, { h: '95', l: '87' }); await ow(E, '10:20'); await ow(E, '10:21');
    ok('還原後真的跌到停損下：升級成核對警示，只送一次', E.sent.filter(x => /低於/.test(x) && /核對/.test(x)).length === 1 && acted(E).length === 0, E.sent);
    await req(E, '/orders', { body: { date: D, rows: [row({ b1: 94 })] } }, at('10:30')); E.sent = []; E.rows = Q(91, 100, { h: '95', l: '87' }); await ow(E, '10:31');
    ok('重新存表之後：以前碰過的價位不算', acted(E).length === 0, E.sent);
    E.rows = Q(94.5, 100, { h: '95', l: '87' }); await ow(E, '10:40'); ok('之後新碰到的：恢復提醒', E.sent.some(x => /到第一批/.test(x)), E.sent);

    const late = async (u, o = {}) => { E = mk(base); bk = (await req(E, '/backup/export')).j; const pv = o.pv === undefined ? undefined : o.pv; await restore(E, bk, at('15:30')); E.sent = []; r = await req(E, '/swing/ingest', { body: scan({ made: `${D}T06:50:00.000Z`, positions: u ? [{ ...u, ...(pv ? { pv } : {}) }] : [], ...o.scan }) }, at('15:40')); return E.kv.swing.positions[0]; };
    ok('還原前就算好的掃描晚到：不能解除待核', (await late(up({ last: 80 }))).chk === 'restored' && acted(E).length === 0, [E.kv.swing.positions, E.sent]);
    ok('掃描回報錯誤、沒附分類：不能解除，也不列入要賣', (await late({ id: 'a', err: '還沒有買進日之後的日線' })).chk === 'restored', E.kv.swing.positions);
    ok('掃描漏了這檔：不能解除', (await late(null)).chk === 'restored', E.kv.swing.positions);
    E = mk({ swing: { positions: [P({ broke: true, last: 89 })] } }); await req(E, '/swing/ingest', { body: scan({ positions: [{ id: 'a', err: '還沒有買進日之後的日線' }] }) });
    ok('一般持倉：舊的跌破標記加上沒分類的錯誤，不能叫賣', !/明天要賣/.test(E.sent[0]) && /先核對/.test(E.sent[0]), E.sent);
    E = mk(base); bk = (await req(E, '/backup/export')).j; await restore(E, bk, at('15:30')); r = await req(E, '/swing/state', {}, at('15:31'));
    const now = r.j.positions[0]; await req(E, '/swing/ingest', { body: scan({ made: `${D}T07:40:00.000Z`, positions: [up({ pv: now.pv })] }) }, at('15:45'));
    ok('讀過還原後的持倉、重算成功：解除待核', now.pv && E.kv.swing.positions[0].chk === undefined && E.kv.swing.positions[0].lastDate === D, E.kv.swing.positions);
    E = mk(base); bk = (await req(E, '/backup/export')).j; await restore(E, bk, at('10:04')); E.sent = [];
    E.rows = Q(95); await intra(E, '10:06'); E.rows = Q(88); await intra(E, '11:00'); await intra(E, '13:21'); await intra(E, '13:22');
    ok('還原後真跌破：待核、低於舊線、13:20 還在線下，共升級三次，都不叫賣', E.sent.length === 3 && E.sent.every(x => /核對/.test(x)) && acted(E).length === 0, E.sent);
    E = mk({ swing: { scan: scan({ made: `${D}T08:00:00.000Z` }), positions: [P({ lastDate: D, stop: 92 })] } }); r = await req(E, '/swing/ingest', { body: scan({ made: `${D}T06:50:00.000Z`, positions: [up({ stop: 90 })] }) });
    ok('同一天、比較早算好的結果晚到：不收', r.status === 409 && E.kv.swing.positions[0].stop === 92, [r.status, E.kv.swing.positions]);
  });

  await sec('必修 5：還原中斷可以復原', async () => {
    E = mk(base); let bk = (await req(E, '/backup/export')).j;
    E.kv.swing.positions = [P({ shares: 500, stop: 85 }), P({ id: 'n', code: '5555', name: '新的' })]; E.kv.swing.closed = []; E.kv.orders = orders({ b1: 96 });
    r = await req(E, '/backup/restore', { body: { backup: bk } });
    ok('預覽：看得到同一筆的股數、停損線被改', /500/.test(r.t) && /777/.test(r.t) && /85/.test(r.t), r.j);
    ok('預覽：看得到掛單表門檻改變、會消失的那筆', /96/.test(r.t) && /5555/.test(r.t), r.j);
    const other = JSON.parse(JSON.stringify(E.kv)); let bk2 = JSON.parse(JSON.stringify(bk)); E.kv.orders.date = PREV;
    const EE = mk({ ...base, swing: { ...base.swing, positions: [P({ shares: 111 })] } }); bk2 = (await req(EE, '/backup/export')).j;
    const sw = await req(E, '/backup/restore', { body: { backup: bk2, rev: r.j.rev, confirm: true } });
    ok('拿 A 檔預覽、確認時換成 B 檔：拒絕', sw.status === 409, sw.t);
    const cases = [['還原前備份', k => k.startsWith('bk:pre-')], ['持倉', (() => { let c = 0; return k => k === 'swing' && ++c <= 2; })], ['掛單表', (() => { let c = 0; return k => k === 'orders' && ++c <= 2; })]];
    for (const [name, f0] of cases) {
      E = mk({ ...other, swingFired: { 'a:near': D, pend: { day: D, msgs: { x: { t: '舊', at: 1 } } } }, ordersFired: { sum: PREV, pend: { day: D, msgs: { x: { t: '舊', at: 1 } } } } }); const f = name === '還原前備份' ? f0 : f0();
      const p = await req(E, '/backup/restore', { body: { backup: bk } }); const b4 = JSON.stringify([E.kv.swing.positions, E.kv.swing.closed, E.kv.orders]);
      E.putFail = f; let st = 0; try { st = (await req(E, '/backup/restore', { body: { backup: bk, rev: p.j.rev, confirm: true } })).status; } catch (e) { st = 'throw'; } E.putFail = null;
      const same = JSON.stringify([E.kv.swing.positions, E.kv.swing.closed, E.kv.orders]) === b4;
      E.rows = Q(80, 100, { h: '99', l: '79' }); E.sent = []; await intra(E, '13:21', D);
      ok(`${name}寫入失敗：回報失敗，三種資料都跟原本一樣`, st !== 200 && st !== 'throw' && same, [st, E.kv.swing.positions, E.kv.orders]);
    }
    // 連退回都寫不進去：要鎖住
    E = mk(other); let p = await req(E, '/backup/restore', { body: { backup: bk } }); let c = 0; E.putFail = (k) => (k === 'orders') || (k === 'swing' && ++c > 1);
    let st = 0; try { st = (await req(E, '/backup/restore', { body: { backup: bk, rev: p.j.rev, confirm: true } }, at('10:00'))).status; } catch (e) { st = 'throw'; } E.putFail = null; E.sent = [];
    E.rows = Q(80, 100, { h: '99', l: '79' }); await intra(E, '10:05'); await ow(E, '10:05'); await intra(E, '13:21');
    ok('退回也失敗：鎖住，新舊混合的資料不會叫你賣', acted(E).length === 0 && st !== 200, [st, E.sent]);
    r = await req(E, '/swing/state', {}, at('10:06')); ok('鎖住時網頁看得出來', r.j.locked === true, r.t.slice(0, 200));
    r = await req(E, '/swing/ingest', { body: scan({ positions: [up()] }) }); ok('鎖住時不收掃描、不改持倉', r.status === 423, r.t);
    r = await req(E, '/backup/recover', { body: { confirm: true } }); ok('按「恢復到還原前」：逐欄跟原本一樣，解除鎖定', r.status === 200 && JSON.stringify([E.kv.swing.positions, E.kv.swing.closed, E.kv.orders]) === JSON.stringify([other.swing.positions, other.swing.closed, other.orders]) && !E.kv.restoreLock, [r.t, E.kv]);
    // 掃描讀完舊資料後還原，再寫回來
    E = mk(other); p = await req(E, '/backup/restore', { body: { backup: bk } }); const get = E.env.KV.get; let hit = 0;
    E.env.KV.get = async (k, t) => { const v = await get(k, t); if (k === 'swingFired' && !hit++) { E.env.KV.get = get; const now = Date.now(); E.env.MAINT = '維護中'; const b = await W.default.fetch(new Request('https://w.example/backup/restore', { method: 'POST', headers: { 'X-Key': 'k' }, body: JSON.stringify({ backup: bk, rev: p.j.rev, confirm: true }) }), E.env, {}); delete E.env.MAINT; if (b.status !== 200) throw new Error('還原沒成功 ' + (await b.text()) + now); } return v; };
    await req(E, '/swing/ingest', { body: scan({ positions: [up()] }) });
    ok('掃描做到一半撞上還原：不能把還原前的持倉寫回來', E.kv.swing.positions.length === 1 && E.kv.swing.positions[0].shares === 777 && E.kv.swing.positions[0].chk === 'restored', E.kv.swing.positions);
    E = mk(base); r = await req(E, '/backup/restore', { body: { backup: { positions: [P({ shares: 5 })], closed: [], scan: scan(), pushed: PREV } } });
    ok('上線前手動複製的原始資料：也能預覽', r.status === 200 && r.j.preview && /沒有檢查碼/.test(r.t), r.t);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
