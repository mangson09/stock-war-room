/*
 * ChatGPT 38 號檔的反例：node swing/test-review38.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE、SAFE_FILE=舊版路徑 可以拿舊版來對照；SHOW=1 印出每一例送出的全文。
 */
'use strict';
const path = require('path');
const T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P, Q, F60 } = T;
(async () => {
  const W = await T.load(['swingIntraday', 'ordersWatch', 'runCheck']), S = await T.load([], process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W);
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c && !process.env.SHOW ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1800)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const ACT = /賣 1\/3|賣出「全部」|限價賣出|現在就掛|現在掛|明天要賣|下一個交易日要賣|停損成立|明天照表賣|前掛零股|🔴 賣出|出場或減碼|分批減碼/;
  const acted = E => E.sent.filter(x => ACT.test(x)), clone = x => JSON.parse(JSON.stringify(x));
  const tick = async (E, hm, d, w = W) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const live = async (E, hm) => { if (!E.kv.safeMode) E.kv.beat = { at: at(hm) - 60000 }; return tick(E, hm); };
  const row = o => ({ code: '9001', name: '範例一', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const T1 = (hm, d) => ({ tlong: String(at(hm, d)) }), ix = (hm, d) => ({ ...Q(1)[0], ...(hm ? T1(hm, d) : {}) });
  const q = (z, o = {}) => ({ ...Q(z, 100, { h: String(z), l: String(z) })[1], c: '9001', ...o });
  const save = (E, R, hm, date = D) => call(E, '/orders', { body: { date, rows: R } }, at(hm));
  const table = R => ({ date: D, set: `${D}T00:55:00.000Z`, rows: R });
  const scan = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const up = o => ({ id: 'a', last: 80, lastDate: D, stop: 90, initStop: 90, hiClose: 105, days: 11, adj: 1, ...o });

  await sec('38-1 同一檔兩列、看不懂的價位', async () => {
    const run = async (R, x) => { E = mk({ orders: table(R), state: { sym: {}, fired: {} } }, { FUGLE_KEY: 'f' }); E.fugle = F60({ '09:00': 88 }); E.rows = [ix(), x]; for (const t of ['10:03', '10:04', '10:05']) await live(E, t); return E.sent; };
    const A = [row({ b1: 94 }), row({ b1: 95 })], B = [row({ b1: 94 }), row({ stop: 90 })];
    for (const [how, f] of [['原本順序', x => x], ['反過來', x => [...x].reverse()]]) {
      await run(f(A), q(95, { h: '97' })); ok(`已經存著的表：94、95 兩列（${how}）：沒有任何掛單動作，只請核對`, !acted(E).length && E.sent.some(x => /重新存/.test(x)) && E.sent.some(x => /重複的列/.test(x) && /核對/.test(x)), E.sent);
      await run(f(B), q(88, { h: '97', l: '87' })); ok(`一列第一批 94、另一列停損 90（${how}）：沒有動作，但跌破停損要講`, !acted(E).length && E.sent.filter(x => /停損條件已經到了/.test(x) && /94/.test(x)).length === 1, E.sent);
    }
    ok('同一例：每則最多講一次', new Set(E.sent).size === E.sent.length && E.sent.length <= 2, E.sent);
    await run([row({ b1: 94, b2: 95 })], q(95, { h: '97' })); ok('正例：同一列的第一批 94、第二批 95 是不同部分，各叫一次', acted(E).length === 2, E.sent);
    await run([row({ b1: 94 }), row({ code: '9002', name: '範例二', b1: 94 })], q(95, { h: '97' })); ok('正例：不同股票不受影響', acted(E).length === 1 && !E.sent.some(x => /重新存/.test(x)), E.sent);
    await run([row({ b1: '94元', stop: 80 })], q(95, { h: '97' })); ok('已經存著的表有看不懂的價位：不叫掛單，請重新存', !acted(E).length && E.sent.some(x => /重新存/.test(x)), E.sent);
    E = mk({ orders: table(A), state: { sym: {}, fired: {} } }); E.rows = [ix(), q(95, { h: '97', ...T1('13:30') })]; await live(E, '13:35'); const c = E.sent.find(x => /收盤對照/.test(x)) || ''; ok('收盤對照：重複的那檔只有一格，寫明先核對', (c.match(/範例一/g) || []).length === 1 && /先核對/.test(c), c);
  });
  await sec('38-1 存表檢查：一列不對就整份不存', async () => {
    const M = 'ZZ-7788', was = table([row({ b1: 50 })]);
    for (const [name, R, want, date] of [['同一檔兩列', [row({ b1: 94 }), row({ b1: 95 })], /第 2 列/], ['21 列', Array.from({ length: 21 }, (_, i) => row({ code: String(8001 + i), b1: 1 })), /20 檔/],
      ['價格後面有文字', [row(), row({ code: '9002', b1: '94' + M })], /第 2 列.*第一批/], ['價格中間有逗號', [row({ stop: '1,234' })], /第 1 列.*停損/], ['負數', [row({ b2: -3 })], /第二批/], ['0', [row({ keep: 0 })], /保留線/], ['停損看法亂寫', [row({ stopBy: M })], /停損看法/], ['沒有這一天', [row({ b1: 1 })], /格式/, '2026-02-30']]) {
      E = mk({ orders: was }); r = await save(E, R, '10:00', date); ok(`${name}：不存，說明不帶輸入內容`, r.status === 400 && want.test(r.t) && !/ZZ|7788|1,234/.test(r.t) && JSON.stringify(E.kv.orders) === JSON.stringify(was), [r.status, r.t]);
    }
    E = mk({ orders: was }); r = await save(E, Array.from({ length: 20 }, (_, i) => row({ code: String(8001 + i), b1: '94.5', b2: '', keep: '-' })), '10:00'); ok('正例：20 列、文字數字、空白和 -：照存', r.status === 200 && E.kv.orders.rows.length === 20 && E.kv.orders.rows[0].b1 === 94.5 && E.kv.orders.rows[0].b2 === null, r.t);
    const src = mk({ swing: { positions: [], closed: [] }, orders: table([row({ b1: 94 }), row({ b1: 95 })]) }), bk = await T.file({ positions: [], closed: [], orders: src.kv.orders }); E = mk({}); r = await call(E, '/backup/restore', { body: { backup: bk } }); ok('備份檔裡的掛單表有重複：不能拿來比對', r.status === 400 && /重複/.test(r.t), r.t);
  });

  await sec('38-3 沒有可用的行情', async () => {
    const WL = { WATCH_LIST: '9001 範例一 上市' }, state = { sym: Object.fromEntries(['TAIEX', 'TPEx', '9001'].map(k => [k, { dSlot: `${D}:pre`, hSlot: `${D}:4`, dTrend: -1, hTrend: -1, hUpper: 200, ma60: 1, dSig: 1, hSig: 1 }])), fired: {} };
    const day = async (rows, y, mins = ['13:20', '13:21', '13:24', '13:25', '13:27', '13:32', '13:36', '13:56'], down) => { E = mk({ swing: { closed: [], positions: [P()] }, orders: table([row({ code: '9999', name: '測試', stop: 80 })]), state }, WL); E.down = down; const L = [];
      E.up = async u => { if (/TWII/.test(u)) return new Response(JSON.stringify({ chart: { result: [{ meta: {}, timestamp: [at('09:00', y ? D : PREV) / 1000] }] } })); throw new Error('連不上'); };
      for (const t of mins) { const k = E.sent.length; E.rows = typeof rows === 'function' ? rows(t) : rows; for (const f of [W.ordersWatch, W.runCheck, W.swingIntraday]) await go(E, at(t), () => f(E.env, at(t))); L.push(...E.sent.slice(k).map(x => [t, x])); } return L; };
    for (const [name, rows, down] of [['第一來源回空的', []], ['第一來源連不上', [], true], ['大盤時間在未來', [{ ...ix('13:30'), tlong: String(at('13:59')) }]], ['都停在昨天', [ix('13:30', PREV), q(95, { c: '9999', ...T1('13:30', PREV) }), q(95, T1('13:30', PREV))]]]) {
      const L = await day(rows, false, undefined, down);
      ok(`${name}、第二來源只有昨天：13:25 才待核，三個入口各一次，都寫可能休市，收盤後不再發`, L.length === 3 && L.every(([t, x]) => t === '13:25' && /也可能是休市/.test(x)), L);
      ok(`${name}：每一則寫明是哪一本`, /處理帳/.test(L.map(x => x[1]).join()) && /波段/.test(L.map(x => x[1]).join()) && /監控/.test(L.map(x => x[1]).join()), L); ok(`${name}：不會記成今天有開盤`, !(E.kv.mkt || {}).open, E.kv.mkt);
    }
    let L = await day([], true); ok('正例：第二來源確認今天有開盤：13:20 就待核，不寫休市', L.length >= 3 && L.filter(x => x[0] === '13:20').length === 3 && !L.some(x => /休市/.test(x[1])), L);
    L = await day(t => [ix(t), q(75, { c: '9999', ...T1(t) }), q(95, T1(t))], false, ['10:10', '13:20', '13:25']); ok('正例：行情正常，風險照樣講，不發行情待核', L.some(x => /停損/.test(x[1])) && !L.some(x => /行情待核|抓不到/.test(x[1])), L);
  });

  await sec('38-4 隔天才強制重送', async () => {
    const REL = /今天|明天|今晚/, swing = async (hm, d, date = D, f = '?force=1') => { E = mk({ swing: { scan: null, positions: [P({ lastDate: PREV })], closed: [], rev: 'r' }, beat: { at: at(hm, d) - 60000 } }); const s = scan({ positions: [up({ lastDate: date })] }, date); E.kv.swing.scan = null; await call(E, '/swing/ingest', { body: s }, at('15:00', date)); const k = E.sent.length; r = await call(E, '/swing/ingest' + f, { body: s }, at(hm, d)); return E.sent.slice(k).join('\n'); };
    const FRI = '2026-12-25', SAT = '2026-12-26', MON = '2026-12-28', live0 = await swing('21:00', D);
    ok('正例：當天晚上重送：照常寫明天要賣', /明天要賣/.test(live0), live0);
    let t = await swing('00:30', NEXT); ok('過了半夜、開盤前重送：還可以照做，但改寫「下一個交易日」和日期', /下一個交易日要賣/.test(t) && !REL.test(t), t);
    t = await swing('08:59', NEXT); ok('隔天 08:59：同上', /下一個交易日要賣/.test(t) && !REL.test(t), t);
    for (const hm of ['09:00', '09:30', '15:00']) { t = await swing(hm, NEXT); ok(`隔天 ${hm}：只送歷史核對版，沒有賣出、期限、相對日期`, /歷史紀錄/.test(t) && !ACT.test(t) && !/09:00|股零股/.test(t) && !/明天|今天要/.test(t), t); }
    t = await swing('10:00', SAT, FRI); ok('週五的報告、週六重送：還沒開盤，寫「下一個交易日」', /下一個交易日要賣/.test(t) && !REL.test(t), t); t = await swing('09:01', MON, FRI); ok('週五的報告、週一 09:01：歷史核對版', /歷史紀錄/.test(t) && !ACT.test(t), t);
    const rd = (mode, date, made) => ({ v: 1, mode, date, made, score: 0, head: '今天先觀望，明天再看', state: { icon: '🟡', label: '中性', lvl: 'yellow' }, tt: { trend: 1 }, lights: [], A: { swing: '明天照單', swingHeld: '看今天收盤', hold: '今晚再看' }, triggers: [], events: [] });
    const radar = async (b, hm, d) => { E = mk({ beat: { at: at(hm, d) - 60000 } }); r = await call(E, '/radar/ingest?force=1', { body: b }, at(hm, d)); return E.sent.join('\n'); }, eve = rd('eve', D, `${D}T13:40:00.000Z`), morn = rd('morn', D, `${NEXT}T00:20:00.000Z`);
    t = await radar(eve, '21:50', D); ok('雷達盤後：當天照原文', /下一步/.test(t) && REL.test(t), t); t = await radar(eve, '07:00', NEXT); ok('雷達盤後：隔天 07:00 換成日期', /下一步/.test(t) && !REL.test(t) && /12\/22/.test(t), t); t = await radar(eve, '09:30', NEXT); ok('雷達盤後：隔天 09:30 只剩歷史紀錄', /歷史紀錄/.test(t) && !/下一步|照單/.test(t), t);
    t = await radar(morn, '08:30', NEXT); ok('雷達盤前：08:30 照常', /下一步/.test(t), t); t = await radar(morn, '09:10', NEXT); ok('雷達盤前：09:10 只剩歷史紀錄', /歷史紀錄/.test(t) && !/下一步|照單/.test(t), t);
  });
  await sec('38-4 新舊、恢復的界線', async () => {
    const two = async (a, b) => { E = mk({ swing: { positions: [P({ lastDate: PREV })], closed: [], rev: 'r' } }); await call(E, '/swing/ingest', { body: scan({ made: a, positions: [up({ stop: 90, initStop: 70 })] }) }, at('15:30')); r = await call(E, '/swing/ingest', { body: scan({ made: b, positions: [up({ stop: 95, initStop: 70 })] }) }, at('15:35')); return E.kv.swing.positions[0].stop; };
    ok('較舊的那份用 +08:00 寫（文字看起來比較大）：不收，不蓋掉', await two(`${D}T07:00:00.000Z`, `${D}T14:50:00+08:00`) === 90 && r.status === 409, r.t); ok('正例：較新的那份用 +08:00 寫：照收', await two(`${D}T07:00:00.000Z`, `${D}T15:10:00+08:00`) === 95 && r.status === 200, r.t);
    ok('沒有寫時區：不收', (await two(`${D}T07:00:00.000Z`, `${D}T15:10:00`)) === 90 && r.status === 400, r.t);
    const re = async (sec, force, hm = '15:01', cnt = 0) => { E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, resume: { at: at('15:00') } }); r = await call(E, '/swing/ingest' + (force ? '?force=1' : ''), { body: scan({ made: new Date(at('15:00') + sec * 1000).toISOString() }) }, at(hm) + cnt); return E.sent.filter(x => /收盤整理/.test(x)).length; };
    for (const f of [false, true]) { const h = f ? '強制' : '一般'; const a = []; for (const x of [-1, 0, 1, 4, 5]) a.push(await re(x, f)); ok(`${h}：15:00 恢復，製作時間早 1 秒到晚 5 秒：分不出前後，都不送`, a.every(x => x === 0), a); ok(`${h}：正例：晚 6 秒，送一次`, await re(6, f) === 1, r.t); }
    const m = await re(0, false, '15:01'); E = mk({ swing: { positions: [P()], closed: [], rev: 'r' } }); r = await call(E, '/swing/ingest', { body: scan({ made: new Date(at('15:01') + 4000).toISOString() }) }, at('15:01')); const z = E.sent.length; for (const t of ['15:02', '15:07', '15:12']) await live(E, t); ok('製作時間比現在晚 4 秒：先存著不送，之後補送一次', m === 0 && z === 0 && r.status === 200 && E.sent.filter(x => /收盤整理/.test(x)).length === 1, [z, r.t, E.sent]);
  });

  await sec('38-5 紀錄不印出自訂的錯誤名稱', async () => {
    for (const [name, w] of [['正常版', W], ['安全版', S]]) { const L = []; E = mk({ swing: { closed: [], positions: [] } }); const g = E.env.KV.get; E.env.KV.get = async k => { const e = new Error('ZZ-7788'); e.name = 'ZZ-名稱-7788'; e.stack = 'x\n    at ZZ函式7788 (a.js:1:1)'; if (k !== 'nope') throw e; return g(k); };
      const c = console.log; let t; await go(E, at('15:00'), async () => { console.log = (...a) => L.push(a.join(' ')); const x = await w.default.fetch(new Request('https://w.example/swing/state', { headers: { 'X-Key': 'k' } }), E.env, {}); t = await x.text(); }); console.log = c; ok(`${name}：紀錄和回覆都沒有自訂名稱、內容、函式名稱`, L.length > 0 && !/ZZ|7788/.test(L.join() + t) && /未知錯誤/.test(L.join()), [L, t]); }
    const L = []; E = mk({ swing: { closed: [], positions: [P()] }, orders: table([row({ b1: 94 })]), state: { sym: {}, fired: {} } }); E.rows = [ix(), q(95)]; const g = E.env.KV.get; let hits = 0; E.env.KV.get = async (k, t) => { if (k === 'orders') throw new Error('KV GET failed'); if (k === 'state') hits++; return g(k, t); }; await live(E, '13:05'); ok('掛單表檢查拋錯：監控那一段照樣有跑', hits > 0, [hits, L]);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
