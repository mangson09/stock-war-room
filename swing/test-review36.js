/*
 * ChatGPT 36 號檔的反例：node swing/test-review36.js
 * 全部用假資料、假時間，不連網路。WORKER_FILE、SAFE_FILE=舊版路徑 可以拿舊版來對照；SHOW=1 印出每一例送出的全文。
 */
'use strict';
const path = require('path');
const T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P, Q, F60 } = T;
(async () => {
  const W = await T.load(['swingIntraday', 'ordersWatch', 'runCheck']), S = await T.load([], process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js'));
  const call = T.caller(W);
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c && !process.env.SHOW ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1500)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  // 叫你去做的字（看最後送出的全文，不是只數識別碼）
  const ACT = /賣 1\/3|賣出「全部」|限價賣出|現在就掛|現在掛|明天要賣|停損成立|明天照表賣|前掛零股|🔴 賣出|出場或減碼|分批減碼/;
  const acted = E => E.sent.filter(x => ACT.test(x)), quiet = E => E.sent.filter(x => !ACT.test(x));
  const ow = (E, hm) => go(E, at(hm), () => W.ordersWatch(E.env, at(hm))), rc = (E, hm) => go(E, at(hm), () => W.runCheck(E.env, at(hm))), intra = (E, hm) => go(E, at(hm), () => W.swingIntraday(E.env, at(hm)));
  const tick = async (w, E, hm, d) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
  const live = async (E, hm) => { if (!E.kv.safeMode) E.kv.beat = { at: at(hm) - 60000 }; return tick(W, E, hm); };      // 排程正常：一分鐘前剛跑過
  const row = o => ({ code: '9001', name: '範例一', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const T1 = (hm, d) => ({ tlong: String(at(hm, d)) }), ix = (hm, d) => ({ ...Q(1)[0], ...(hm ? T1(hm, d) : {}) });
  const q = (z, o = {}) => ({ ...Q(z, 100, { h: String(z), l: String(z) })[1], c: '9001', ...o });
  const hot = (o = {}) => ({ sym: Object.fromEntries(['TAIEX', 'TPEx', '9001'].map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:4', dTrend: -1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1, ...o }])), fired: {} });
  const WL = { WATCH_LIST: '9001 範例一 上市' };
  const failGet = (E, f) => { const g = E.env.KV.get; let k = 0; E.env.KV.get = async (key, t) => { if (f(key, key === 'orders' ? ++k : k)) throw new Error('KV GET failed'); return g(key, t); }; return () => { E.env.KV.get = g; }; };
  const save = (E, R, hm) => call(E, '/orders', { body: { date: D, rows: [].concat(R).map(row) } }, at(hm));
  const scan = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [], ...o });
  const yahoo = (E, f) => { E.up = async u => { if (/TWII/.test(u)) { const [status, today] = f(); return new Response(JSON.stringify({ chart: { result: [{ meta: {}, timestamp: [at('09:00', PREV) / 1000, ...(today ? [at('09:00') / 1000] : [])] }] } }), { status }); } throw new Error('連不上'); }; };

  await sec('36-1 監控和掛單表：同一批只叫一次', async () => {
    const both = (o = {}, z = 95) => { E = mk({ state: hot(), ...o }, WL); E.rows = [ix(), q(z)]; return E; };
    both({ orders: orders({ b1: 94, stop: 80 }) }); let back = failGet(E, k => k === 'orders'); await rc(E, '13:05'); back(); await ow(E, '13:05');
    ok('監控讀掛單表失敗、掛單表自己讀得到：只有掛單表叫一次，監控只寫事實', acted(E).length === 1 && /第一批/.test(acted(E)[0]) && quiet(E).some(x => /讀不到掛單表/.test(x)), E.sent);
    both({ orders: orders({ b1: 94, stop: 80 }) }); back = failGet(E, (k, i) => k === 'orders' && i === 2); await live(E, '13:05'); back(); E.rows = [ix(), q(95)]; await live(E, '13:06');
    ok('完整排程：13:05 第二次讀掛單表失敗、13:06 正常：合計只叫一次', acted(E).length === 1, E.sent);
    both({ orders: orders({ b1: 94, stop: 80 }) }); back = failGet(E, k => k === 'ordersFired'); await rc(E, '13:05'); back(); await ow(E, '13:05'); ok('讀不到掛單表的送出紀錄：監控一樣只寫事實', acted(E).length === 1, E.sent);
    both(); await rc(E, '13:05'); const a = acted(E).length; r = await save(E, { b1: 94, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; for (const t of ['13:07', '13:08']) await ow(E, t);
    ok('13:05 監控叫過、13:06 才存表、13:07 新成交：不再叫第二次，新狀況照樣告知一次', a === 1 && r.status === 200 && acted(E).length === 1 && quiet(E).filter(x => /第一批/.test(x) && /監控股那邊/.test(x)).length === 1, E.sent);
    both(); E.kv.beat = { at: at('13:04') }; await live(E, '13:05'); await save(E, { b1: 94, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; for (const t of ['13:07', '13:08', '13:09']) await live(E, t); ok('同一例走完整排程：合計一次', acted(E).length === 1, E.sent);
    both({ orders: orders({ b1: 94, stop: 80 }) }); await ow(E, '13:05'); E.kv.orders.chk = 'restored'; await rc(E, '13:07'); ok('反過來：掛單表先叫過，表再標成待核：監控不再叫，只寫事實', acted(E).length === 1 && quiet(E).length === 1 && /已經有一則叫你處理/.test(quiet(E)[0]), E.sent);
    both({ orders: orders({ b1: 94, stop: 80 }) }); await ow(E, '13:05'); delete E.kv.orders; await rc(E, '13:07'); ok('掛單表叫過之後整張表刪掉：監控不再叫', acted(E).length === 1, E.sent);
    both(); E.tg = 'fail'; await rc(E, '13:05'); E.tg = 'ok'; await save(E, { b1: 94, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; await ow(E, '13:07'); ok('正例：監控那則明確沒送到，存表後照常叫一次', acted(E).length === 1 && /第一批/.test(acted(E)[0]), E.sent);
    both(); E.tg = 'timeout'; await rc(E, '13:05'); E.tg = 'ok'; await save(E, { b1: 94, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; await ow(E, '13:07'); ok('監控那則結果不明（可能送到）：存表後只請核對', acted(E).length === 1 && quiet(E).length === 1, E.sent);
    both({}, 95); await rc(E, '13:05'); ok('正例：沒有表、也沒有叫過，監控照原本的規則', acted(E).length === 1, E.sent);
    both({ state: hot({ hUpper: 200 }), orders: orders({ b1: 94, stop: 80 }) }); await rc(E, '13:05'); await ow(E, '13:05'); ok('正例：監控沒有事件，掛單表照常叫一次', acted(E).length === 1, E.sent);
    both({ state: hot({ hUpper: 90 }) }); E.env.ZONES = '9001:94-99'; await rc(E, '13:05'); ok('監控自己同一輪碰到兩個減碼價：只叫一次，另一則只寫事實', acted(E).length === 1 && quiet(E).length === 1, E.sent);
    both({ state: { ...hot({ hUpper: 200 }), tr: { [`live:9001:hUp:${PREV}`]: { status: 'sent', tries: 1, first: at('13:05', PREV), at: at('13:05', PREV), act: '9001' } } }, orders: orders({ b1: 94, stop: 80 }) }); await ow(E, '10:05'); ok('正例：昨天監控叫過，今天是新的一天，照常叫一次', acted(E).length === 1, E.sent);
  });

  await sec('36-1 改價、不同批次', async () => {
    const o1 = (z = 95, b = { b1: 94, stop: 80 }) => { E = mk({ orders: orders(b) }); E.rows = [ix(), q(z)]; return E; };
    o1(); await ow(E, '13:05'); await save(E, { b1: 95, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; for (const t of ['13:07', '13:08']) await ow(E, t);
    ok('第一批 94 叫過、改成 95 又碰到：不再叫，只告知新價位到了', acted(E).length === 1 && quiet(E).length === 1 && /第一批 95/.test(quiet(E)[0]) && /核對/.test(quiet(E)[0]), E.sent);
    o1(); E.tg = 'timeout'; await ow(E, '13:05'); E.tg = 'ok'; await save(E, { b1: 95, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; await ow(E, '13:07'); ok('第一次結果不明、改價：一樣不再叫', acted(E).length === 1, E.sent);
    o1(); E.tg = 'fail'; await ow(E, '13:05'); E.tg = 'ok'; await save(E, { b1: 95, stop: 80 }, '13:06'); E.rows = [ix(), q(95)]; await ow(E, '13:07'); ok('正例：第一次明確沒送到、改價後照常叫一次', acted(E).length === 1 && /第一批 95/.test(acted(E)[0]), E.sent);
    o1(95, { b1: 94, b2: 97, stop: 80 }); await ow(E, '13:05'); E.rows = [ix(), q(97)]; await ow(E, '13:07'); ok('正例：第一批、第二批各叫一次', acted(E).length === 2 && /第二批/.test(acted(E)[1]), E.sent);
    o1(95, { b1: 94, b2: 99, stop: 80 }); await ow(E, '13:05'); await save(E, { b2: 96, stop: 80 }, '13:06'); E.rows = [ix(), q(96)]; await ow(E, '13:07'); ok('正例：第一批賣掉後改表，第二批是不同的部分，照常叫', acted(E).length === 2, E.sent);
  });

  await sec('36-1 整點停損：先回升、再失守；同一輪衝突', async () => {
    const st = (bars, o = {}) => { E = mk({ orders: orders({ stop: 90, ...o }), state: { sym: {}, fired: {} } }, { FUGLE_KEY: 'f' }); E.fugle = F60(bars); return E; };
    st({ '09:00': 88, '10:00': 88 }); E.rows = [ix(), q(93, { l: '87' })]; await ow(E, '10:03'); const a = E.sent.slice(); E.rows = [ix(), q(88, { h: '93', l: '87' })]; for (const t of ['11:03', '11:04']) await ow(E, t);
    ok('10:00 收破但已回升（只是告知）、11:00 又收破而且現在還在下面：第二次是正式的停損動作', !a.some(x => ACT.test(x)) && a.some(x => /先不要照跌破處理/.test(x)) && acted(E).length === 1 && /停損成立/.test(acted(E)[0]) && /11:00/.test(acted(E)[0]), E.sent);
    st({ '09:00': 88, '10:00': 88 }); E.rows = [ix(), { ...q(88, { l: '87' }), z: '-', b: '' }]; await ow(E, '10:03'); E.rows = [ix(), q(88, { l: '87' })]; await ow(E, '11:03'); ok('第一次沒有成交價（只請核對）、第二次確認：照常叫一次', acted(E).length === 1 && /11:00/.test(acted(E)[0]), E.sent);
    st({ '09:00': 88, '10:00': 88, '11:00': 88 }); E.rows = [ix(), q(88, { l: '87' })]; for (const t of ['10:03', '11:03', '12:03']) await ow(E, t); ok('連續收破：只叫一次，後面每個整點只請核對', acted(E).length === 1 && quiet(E).filter(x => /又一個整點/.test(x)).length === 2, E.sent);
    st({ '09:00': 95, '10:00': 95 }); E.rows = [ix(), q(93, { l: '87' })]; await ow(E, '10:03'); ok('正例：盤中碰到停損、整點沒收破：只提醒「先不賣」', !acted(E).length && E.sent.length === 1 && /盤中碰到先不賣/.test(E.sent[0]), E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(88, { h: '97', l: '87' })]; for (const t of ['10:03', '10:04', '10:05']) await ow(E, t);
    ok('同一輪第一次看到最高 97、最低 87、整點收 88：合成一則，先講停損，第一批請核對，不並列「盤中先不賣」', E.sent.length === 1 && acted(E).length === 1 && /停損成立/.test(E.sent[0]) && /第一批 96/.test(E.sent[0]) && /成交了沒有/.test(E.sent[0]), E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(88, { h: '97', l: '87' })]; E.tg = 'fail'; await ow(E, '10:03'); E.tg = 'ok'; for (const t of ['10:04', '10:05']) await ow(E, t); ok('合成那則明確沒送到：下一分鐘重送同一則，還是只有一個動作', E.sent.length === 1 && acted(E).length === 1 && /第一批 96/.test(E.sent[0]), E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(88, { h: '97', l: '87' })]; E.tg = 'timeout'; await ow(E, '10:03'); E.tg = 'ok'; for (const t of ['10:07', '10:08']) await ow(E, t); ok('合成那則結果不明：之後都只請核對', acted(E).length === 1, E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(97, { l: '95' })]; await ow(E, '09:32'); E.rows = [ix(), q(88, { h: '97', l: '87' })]; for (const t of ['10:03', '10:04']) await ow(E, t);
    ok('09:32 已叫第一批、10:03 停損到了：風險照樣講清楚，但先核對前一筆，不並列第二個動作', acted(E).length === 1 && /第一批/.test(acted(E)[0]) && quiet(E).filter(x => /停損條件已經到了/.test(x) && /不代表已經成交/.test(x)).length === 1, E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(97, { l: '95' })]; E.tg = 'fail'; await ow(E, '09:32'); E.tg = 'ok'; E.rows = [ix(), q(88, { h: '97', l: '87' })]; await ow(E, '10:03'); ok('正例：第一批那則明確沒送到，停損照常叫一次', acted(E).length === 1 && /停損成立/.test(acted(E)[0]), E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), q(97, { l: '87' })]; await ow(E, '10:03'); ok('正例：整點收破但現在 97（已回升）、到第一批：只有第一批一個動作', acted(E).length === 1 && /第一批/.test(acted(E)[0]), E.sent);
    st({ '09:00': 88 }, { b1: 96 }); E.rows = [ix(), { ...q(88, { h: '97', l: '87' }), z: '-', b: '' }]; await ow(E, '10:03'); ok('整點收破、沒有成交價、今天到過第一批：都先核對，不叫你掛第一批', !acted(E).length && E.sent.length >= 1, E.sent);
  });

  await sec('36-1 收盤整理', async () => {
    const day = async (o, seq) => { E = mk({ orders: orders({ stop: 90, stopBy: 'close', ...o }) }); for (const [t, x] of seq) { E.rows = [ix(), x]; await ow(E, t); } return E.sent.find(x => /收盤對照/.test(x)) || ''; };
    let t = await day({ b1: 96 }, [['10:05', q(97, { l: '95' })], ['13:35', q(88, { h: '97', l: '87', ...T1('13:30') })]]);
    ok('10:05 已叫第一批、收盤 88：先核對今天的委託、成交和剩下的股數，不寫「明天照表賣」', /停損 90/.test(t) && !/明天照表賣/.test(t) && /核對今天的委託、成交和剩下的股數/.test(t) && /明天/.test(t), t);
    t = await day({ b1: 99 }, [['10:05', q(97, { l: '95' })], ['13:35', q(88, { h: '97', l: '87', ...T1('13:30') })]]); ok('正例：今天沒有叫過，保留「明天照表賣」', /明天照表賣/.test(t), t);
    E = mk({ orders: orders({ b1: 96, stop: 90, stopBy: 'close' }) }); E.rows = [ix(), q(97, { l: '95' })]; E.tg = 'fail'; await ow(E, '10:05'); E.tg = 'ok'; E.rows = [ix(), q(88, { h: '88', l: '87', ...T1('13:30') })]; await ow(E, '13:35'); t = E.sent.find(x => /收盤對照/.test(x)) || ''; ok('正例：盤中那則明確沒送到，保留「明天照表賣」', /明天照表賣/.test(t), t);
  });

  await sec('36-2 救回沒有證明完成，就不放行', async () => {
    const cur = { swing: { scan: scan({}, PREV), positions: [P({ shares: 500 })], closed: [], rev: 'r2' }, orders: orders({ code: '9999', name: '測試', b1: 96 }) };
    const src = mk({ swing: { ...cur.swing, positions: [P()] }, orders: orders({ code: '9999', name: '測試', b1: 94, stop: 90 }) }), bk = (await call(src, '/backup/export')).j, raw = { positions: [P()], closed: [], rev: 'x' };
    const half = (await call(mk({ swing: src.kv.swing, orders: cur.orders }), '/backup/export')).j;      // 掛單表跟現在一樣：只需要貼持倉
    const post = async (body, hm = '14:50') => call(E, '/backup/restore', { body }, at(hm)), M = kv => { E = mk(JSON.parse(JSON.stringify(kv)), { MAINT: '維護中' }); };
    const paste = (x, skip) => { for (const k of Object.keys(x || {})) if (k !== skip) { if (x[k] == null) delete E.kv[k]; else E.kv[k] = JSON.parse(x[k]); } };
    const begin = async (b, skip) => { M(cur); r = await post({ backup: b, start: true }); paste(r.j.rescue, skip); };
    // 刪掉維護模式：15:00、15:01 排程，15:02 送修改。回傳有沒有鎖住
    const locked = async () => { delete E.env.MAINT; await tick(W, E, '15:00'); await tick(W, E, '15:01'); const e = await call(E, '/orders', { body: { rows: [] } }, at('15:02')); return e.status === 423 && !E.kv.resume; };
    await begin(bk, 'orders'); ok('對照：計畫完整、只貼一半：鎖住', await locked(), E.kv.rescue);
    const cut = [['缺 want', p => { delete p.want; }], ['只缺 want.orders', p => { delete p.want.orders; }], ['want 是空的', p => { p.want = {}; }], ['缺 was', p => { delete p.was; }], ['缺編號', p => { delete p.id; }], ['被改過一個字', p => { p.at += 1; }], ['整份是空物件', p => { for (const k of Object.keys(p)) delete p[k]; }]];
    for (const [name, f] of cut) { await begin(bk, 'orders'); f(E.kv.rescue); ok(`只貼一半、計畫${name}：不恢復、不收修改、不刪計畫`, await locked() && !!E.kv.rescue && !!E.kv.safeMode, [E.kv.safeMode, E.kv.rescue, E.kv.resume]); }
    await begin(bk, 'orders'); let g = E.env.KV.get; E.env.KV.get = async (k, t) => (k === 'rescue' ? null : g(k, t)); ok('只貼一半、計畫暫時讀到空的：不恢復', await locked(), [E.kv.safeMode, E.kv.resume]); E.env.KV.get = g; const e2 = await call(E, '/orders', { body: { rows: [] } }, at('15:03')); ok('計畫又讀得到之後，還是鎖著，而且救得回來', e2.status === 423 && (r = await post({ backup: bk }, '15:04')).j.rescue && (paste(r.j.rescue), true), e2.t); await tick(W, E, '15:05'); await tick(W, E, '15:06'); ok('正例：補貼完，自動恢復，計畫和記號都清掉', !E.kv.safeMode && !E.kv.rescue && !!E.kv.resume, [E.kv.safeMode, E.kv.rescue]);
    await begin(bk, 'orders'); delete E.env.MAINT; delete E.kv.safeMode; E.kv.beat = { at: at('14:59') }; r = await call(E, '/orders', { body: { rows: [] } }, at('15:00')); ok('計畫完整、停用記號不見：修改照樣拒絕', r.status === 423 && /救回/.test(r.t), r.t);
    E.rows = Q(80); E.sent = []; E.kv.beat = { at: at('13:20') }; await tick(W, E, '13:21'); ok('同一情況，排程和提醒也鎖住，而且把記號補回來', !E.sent.some(x => /波段・|第一批/.test(x)) && !!E.kv.safeMode && !E.kv.resume, [E.sent, E.kv.safeMode]);
    await begin(bk, 'orders'); delete E.kv.safeMode; await tick(W, E, '14:55'); g = E.env.KV.get; E.env.KV.get = async (k, t) => (k === 'rescue' ? null : g(k, t)); ok('維護模式中記號不見，補回來的是「救回中」，之後計畫讀到空的也不放行', await locked(), E.kv.safeMode);
    await begin(half); const inPlan = r.j.rescue && !('orders' in r.j.rescue); E.kv.orders.rows[0].b1 = 111; ok('掛單表一開始相同、不用貼，後來變了：不恢復', inPlan && await locked(), [r.j.rescue, E.kv.rescue]);
    r = await post({ backup: half }, '15:04'); ok('同一例：畫面會再給掛單表要貼的內容，不說可以恢復', r.j.fine === false && r.j.rescue && 'orders' in r.j.rescue, r.j); paste(r.j.rescue); await tick(W, E, '15:05'); ok('正例：貼回去就恢復', !E.kv.safeMode && !!E.kv.resume, E.kv.safeMode);
    await begin(half); ok('正例：掛單表沒變，貼完持倉就恢復', !(await locked()) && !!E.kv.resume, [E.kv.safeMode, E.kv.rescue]);
    await begin(raw); E.kv.orders.rows[0].b1 = 111; r = await post({ backup: raw }); ok('舊格式：救回期間掛單表變了，不說可以恢復，寫明原因', r.j.fine === false && /掛單表變了/.test(r.j.note || ''), r.j); ok('舊格式同一例：排程也不恢復', await locked(), E.kv.safeMode);
    await begin(raw); const b96 = E.kv.orders.rows[0].b1 === 96 && !E.kv.orders.chk; ok('正例：舊格式走完，掛單表沒動，恢復', !(await locked()) && !!E.kv.resume && b96, E.kv.safeMode);
    // 計畫壞掉之後怎麼走出來
    await begin(bk, 'orders'); delete E.kv.rescue.want; r = await post({ backup: bk }); const c = await post({ cancel: true }); ok('計畫壞掉：畫面說明原因、不能放棄、可以重新開始', r.j.fine === false && !r.j.rescue && r.j.canStart && /全部重貼/.test(r.j.note || '') && c.status === 409, [r.j, c.t]);
    r = await post({ backup: bk, start: true }); ok('重新開始：持倉和掛單表都要重貼（換新編號）', r.j.rescue && 'swing' in r.j.rescue && 'orders' in r.j.rescue, r.j.rescue && Object.keys(r.j.rescue)); const c2 = await post({ cancel: true }); paste(r.j.rescue); ok('重新開始後不能放棄（不知道最早的樣子），貼完就恢復', c2.status === 409 && !(await locked()) && !!E.kv.resume, [c2.t, E.kv.safeMode]);
    // 正式放棄
    M(cur); await post({ backup: bk, start: true }); r = await post({ cancel: true }); const mark = JSON.stringify(E.kv.safeMode); ok('正例：正式放棄後可以恢復，資料是原本的', r.status === 200 && !E.kv.rescue && !(await locked()) && E.kv.swing.positions[0].shares === 500, [r.t, mark, E.kv.safeMode]);
    M(cur); await post({ backup: bk, start: true }); delete E.kv.rescue; ok('計畫被直接刪掉、沒有正式放棄：不恢復', await locked(), E.kv.safeMode);
    // 恢復到一半斷掉
    await begin(bk); E.putFail = (k, i, v) => k === 'safeMode' && v === null; await locked(); const stuck = !!E.kv.safeMode && !E.kv.rescue; E.putFail = null; await tick(W, E, '15:03'); ok('核對完、計畫已刪、記號刪不掉：下一分鐘接著做完，不會永遠鎖住', stuck && !E.kv.safeMode, [stuck, E.kv.safeMode]);
  });

  await sec('36-3 休市、開市、不知道', async () => {
    const OLD = [ix('13:30', PREV), q(95, T1('13:30', PREV)), q(95, { c: '9999', ...T1('13:30', PREV) })], mkE = () => { E = mk({ swing: { positions: [P()] }, orders: orders({ code: '9999', name: '測試', stop: 80 }), state: hot() }, WL); E.rows = OLD; };
    const all = async t => { await ow(E, t); await rc(E, t); await intra(E, t); };
    mkE(); let s = [503, false]; yahoo(E, () => s); for (const t of ['13:20', '13:22']) await all(t); const a = E.sent.length; s = [200, true]; for (const t of ['13:25', '13:28']) await all(t);
    ok('13:20 第二來源回 503（內容是昨天）、13:25 改成今天：13:28 前有待核', a === 0 && E.sent.length === 3 && E.sent.every(x => /待核|抓不到/.test(x) && !/休市/.test(x)), [a, E.sent]);
    mkE(); s = [200, false]; yahoo(E, () => s); await all('13:20'); s = [200, true]; await all('13:22'); ok('13:20 正常回覆但只到昨天、13:22 更新：會重問，馬上待核', E.sent.length === 3, E.sent);
    s = [200, false]; E.kv.ordersFired = null; await ow(E, '13:28'); ok('確認開市後，第二來源又退回昨天：不會被蓋掉', E.kv.mkt && E.kv.mkt.open === true && E.sent.length === 4 && !/休市/.test(E.sent[3]), [E.kv.mkt, E.sent[3]]);
    mkE(); yahoo(E, () => [503, true]); await all('13:20'); ok('503 但內容寫今天：也不能當成開市的證據', !(E.kv.mkt || {}).open && !E.sent.length, [E.kv.mkt, E.sent]);
    mkE(); yahoo(E, () => [200, false]); for (const t of ['13:20', '13:25', '13:27', '13:32', '13:56']) await all(t); ok('一直不能確認（可能休市）：每個入口只待核一次，收盤後不再發，不說沒有成交', E.sent.length === 3 && E.sent.every(x => /也可能是休市/.test(x)), E.sent);
    mkE(); E.rows = [ix(), q(95), q(95, { c: '9999' })]; yahoo(E, () => [503, false]); for (const t of ['13:20', '13:26']) await all(t); ok('正例：行情正常，不發待核', !E.sent.some(x => /待核|抓不到/.test(x)), E.sent);
  });

  await sec('36-3 成交價空白', async () => {
    const run = async (mins, f) => { E = mk({ orders: orders({ stop: 80 }), state: hot({ hUpper: 200 }) }, WL); for (const t of mins) { E.rows = [ix(), { ...q(95), z: '-', b: '' }]; await f(E, t); } return E.sent.find(x => /待核/.test(x)) || ''; };
    const each = Array.from({ length: 11 }, (_, i) => '13:' + (15 + i));
    for (const [name, f] of [['掛單表', ow], ['監控', (E, t) => { delete E.kv.orders; return rc(E, t); }]]) {
      let t = await run(each, f); ok(`${name}：每分鐘都空白：寫「連續 10 分鐘以上」`, /連續 10 分鐘以上沒有成交價/.test(t) && !/不完整/.test(t), t);
      t = await run(['13:15', '13:25'], f); ok(`${name}：只看到 13:15、13:25 兩次：照樣待核，寫明監測不完整，不說連續`, /監測不完整/.test(t) && !/連續/.test(t), t);
      t = await run(each.filter((x, i) => i % 2 === 0), f); ok(`${name}：隔一分鐘才看一次：一樣寫監測不完整`, /監測不完整/.test(t), t);
      t = await run(each.slice(0, 9), f); ok(`${name}：正例：還沒滿 10 分鐘不發`, !t, t);
    }
  });

  await sec('36-4 時間檢查', async () => {
    const edit = async (beat, hm = '10:30') => { E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, beat }); return call(E, '/swing/edit', { body: { id: 'a', shares: 5 } }, at(hm)); };
    for (const [name, b] of [['空物件', {}], ['11:30（未來）', { at: at('11:30') }], ['極遠的未來', { at: 8e15 }], ['文字', { at: '10:29' }], ['負數', { at: -1 }], ['看不懂的內容', '{壞掉']]) { r = await edit(b); ok(`心跳是${name}：不收修改，寫明原因`, r.status === 423 && /執行紀錄不正常/.test(r.t) && E.kv.swing.positions[0].shares === 777, r.t); }
    E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, beat: '{壞掉' }); r = await call(E, '/swing/state', {}, at('10:30')); ok('心跳內容壞掉：網頁照樣打得開，標成鎖住', r.status === 200 && r.j.locked && r.j.beatAt === null, r.t);
    r = await edit({ at: at('10:29') }); ok('正例：一分鐘前的心跳，照收', r.status === 200, r.t);
    E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, beat: { at: 8e15 } }); E.rows = Q(95); await tick(W, E, '10:30'); const first = !!E.kv.resume; await tick(W, E, '10:31'); r = await call(E, '/swing/edit', { body: { id: 'a', shares: 5 } }, at('10:32')); ok('心跳壞掉：下一次排程先清理、換成正常的，之後恢復', first && E.kv.beat.at <= at('10:32') && r.status === 200, [E.kv.beat, r.status]);
    const send = async (made, o = {}) => { E = mk({ swing: { scan: scan({}, PREV), positions: [P()], closed: [], rev: 'r' }, ...(o.resume === false ? {} : { resume: { at: at('15:00') } }) }); r = await call(E, '/swing/ingest' + (o.force ? '?force=1' : ''), { body: scan({ made }) }, at(o.hm || '15:01', o.d)); return E.sent.length; };
    for (const force of [false, true]) { const how = force ? '強制重送' : '一般';
      ok(`${how}：製作時間寫 16:00、現在 15:01：不收、不送`, await send(`${D}T08:00:00.000Z`, { force }) === 0 && r.status === 400 && E.kv.swing.scan.date === PREV, [r.t, E.sent]);
      ok(`${how}：製作時間看不懂或沒有寫：不收、不送`, await send('下午三點', { force }) === 0 && await send(undefined, { force, resume: false }) === 0, r.t);
      ok(`${how}：恢復之前算好的：不送`, await send(`${D}T06:59:59.000Z`, { force }) === 0, E.sent); }
    ok('正例：恢復後才算好的，送一次', await send(`${D}T07:00:30.000Z`) === 1, E.sent);
    ok('一般：超過期限（隔天 09:30）不送', await send(`${D}T07:00:30.000Z`, { hm: '09:30', d: NEXT, resume: false }) === 0, r.t);
    E = mk({ swing: { scan: scan(), scanAt: `${D}T07:00:00.000Z`, positions: [], closed: [], rev: 'r' } }); const late = f => call(E, '/swing/ingest' + f, { body: scan() }, at('21:30')); await late(''); const x0 = E.sent.length; await late('?force=1'); ok('正例：過了一般期限，手動強制可以送；時間檢查另外照做', x0 === 0 && E.sent.length === 1, [x0, E.sent]);
    E = mk({}); const rd = made => ({ v: 1, mode: 'eve', date: D, made, score: 0, state: { icon: '🟡', label: '中性', lvl: 'yellow' }, tt: { trend: 1 }, lights: [], A: { swing: 'x', swingHeld: 'x', hold: 'x' }, triggers: [], events: [] }); r = await call(E, '/radar/ingest?force=1', { body: rd(`${D}T15:00:00.000Z`) }, at('21:50')); ok('雷達的製作時間在未來：一樣不收', r.status === 400 && !E.sent.length && !E.kv.radar, r.t);
  });

  await sec('36-5 錯誤回覆不帶原本的內容', async () => {
    const MARK = 'ZZ-假標記-7788', has = x => JSON.stringify(x).includes('ZZ-') || JSON.stringify(x).includes('7788'), yurl = '/?url=' + encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII');
    for (const [name, w] of [['正常版', W], ['安全版', S]]) { const c = T.caller(w);
      E = mk({}); E.up = async () => { throw new Error(MARK); }; r = await c(E, yurl); ok(`${name}：行情轉接拋錯，只回固定說明`, r.status === 502 && !has(r.t) && /連線失敗/.test(r.t), r.t);
      E.up = async () => new Response(MARK, { status: 503, headers: { 'Content-Type': 'text/ZZ-7788' } }); r = await c(E, yurl); ok(`${name}：上游回 503，只回狀態碼`, r.status === 503 && !has(r.t) && !has([...r.h]) && /503/.test(r.t), r.t);
      E.up = async () => new Response('{"正常":1}'); r = await c(E, yurl); ok(`${name}：正例：正常資料原封不動`, r.status === 200 && r.t === '{"正常":1}', r.t); }
    const fg = async up => { E = mk({}, { FUGLE_KEY: 'f' }); const g = async (u, o) => (String(u).includes('api.fugle.tw') ? up() : null); return go(E, at('15:00'), async () => { globalThis.fetch = g; const x = await W.default.fetch(new Request('https://w.example/fugle?symbol=9001&tf=60', { headers: { 'X-Key': 'k' } }), E.env, {}); return { status: x.status, t: await x.text() }; }); };
    r = await fg(() => { throw new Error(MARK); }); ok('富果拋錯：固定說明', r.status === 502 && !has(r.t), r.t); r = await fg(() => new Response(MARK, { status: 429 })); ok('富果回 429：只回狀態碼', r.status === 429 && !has(r.t) && /429/.test(r.t), r.t); r = await fg(() => new Response('{"data":[]}')); ok('富果正例：正常資料照回', r.status === 200 && r.t === '{"data":[]}', r.t);
    E = mk({ orders: orders({ b1: 94 }) }); const keep = JSON.stringify(E.kv.orders); r = await call(E, '/orders', { body: { rows: [row(), { ...row(), code: MARK }] } }); ok('掛單表格式錯誤：只講第 2 列，不帶輸入，整份不存', r.status === 400 && !has(r.t) && /第 2 列/.test(r.t) && JSON.stringify(E.kv.orders) === keep, r.t);
    for (const rows of [undefined, MARK, [null], [MARK]]) { r = await call(E, '/orders', { body: { rows } }); if (r.status !== 400 || has(r.t)) break; } ok('掛單表內容不是清單、有空列：一樣回 400，原表不動', r.status === 400 && !has(r.t) && JSON.stringify(E.kv.orders) === keep, r.t);
    E = mk({ swing: { scan: scan(), positions: [], closed: [] } }); r = await call(E, '/swing/ingest', { body: scan({ date: '2026-12-01' + MARK }) }); ok('較舊的掃描日期：不帶輸入', !r.t.includes('ZZ-'), r.t);
    const real = Response.prototype.text; for (const [name, tg] of [['拋錯', () => { throw new Error(MARK); }], ['回 400', () => new Response(MARK, { status: 400 })]]) { E = mk({}); r = await go(E, at('15:00'), async () => { const f0 = globalThis.fetch; globalThis.fetch = async (u, o) => (String(u).includes('telegram') ? tg() : f0(u, o)); const x = await W.default.fetch(new Request('https://w.example/test', { method: 'POST', headers: { 'X-Key': 'k' } }), E.env, {}); return { status: x.status, t: await real.call(x) }; }); ok(`推播測試${name}：回覆不帶原本的內容`, r.status === 502 && !has(r.t), r.t); }
    for (const [name, hm, up] of [['波段補跑拋錯', '15:20', async () => { throw new Error(MARK); }], ['波段補跑回 422', '15:20', async () => new Response(MARK, { status: 422 })], ['雷達補跑回 422', '08:16', async () => new Response(MARK, { status: 422 })]]) { E = mk({ swing: { positions: [] }, beat: { at: at(hm) - 60000 } }, { GH_TOKEN: 'g' }); E.up = up; const L = []; await go(E, at(hm), async () => { console.log = (...a) => L.push(a.join(' ')); const J = []; await W.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => J.push(p) }); for (const p of J) await p; }); ok(`${name}：通知和紀錄都不帶`, E.sent.some(x => /自動補跑失敗/.test(x)) && !has(E.sent) && !has(L), [E.sent, L]); }
  });

  await sec('休市日的收盤補跑', async () => {
    const kick = async (kv, today, gh = 204) => { const L = []; E = mk({ swing: { positions: [] }, ...kv, beat: { at: at('14:00') } }, { GH_TOKEN: 'g' }); E.up = async u => { L.push(u); if (/TWII/.test(u)) return new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', today ? D : PREV) / 1000] }] } })); return new Response(null, { status: gh }); }; await tick(W, E, '15:20'); return L.some(u => /dispatches/.test(u)); };
    ok('今天看過行情、第二來源還停在昨天：照樣補跑並告知', await kick({ mkt: { day: D, open: true } }, false) && E.sent.some(x => /補跑/.test(x)), E.sent);
    ok('兩邊都沒有今天的資料：照樣補跑，但不吵你', await kick({}, false) && !E.sent.length, E.sent);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
