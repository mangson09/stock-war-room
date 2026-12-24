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
    const src = mk({ swing: { positions: [], closed: [] }, orders: table([row({ b1: 94 }), row({ b1: 95 })]) }), bk = (await call(src, '/backup/export')).j; E = mk({}); r = await call(E, '/backup/restore', { body: { backup: bk } }); ok('備份檔裡的掛單表有重複：不能拿來救回', r.status === 400 && /重複/.test(r.t), r.t);
  });

  const cur = { swing: { scan: scan({}, PREV), positions: [P({ shares: 500 })], closed: [], rev: 'r2' }, orders: table([row({ code: '9999', b1: 96 })]) };
  const src = mk({ swing: { ...cur.swing, positions: [P()] }, orders: table([row({ code: '9999', b1: 94, stop: 90 })]) }), bk = (await call(src, '/backup/export')).j;
  const src2 = mk({ swing: { ...cur.swing, positions: [P({ shares: 300 })] }, orders: table([row({ code: '9999', b1: 91 })]) }), bk2 = (await call(src2, '/backup/export')).j, raw = { positions: [P()], closed: [], rev: 'x' };
  const post = (body, hm = '14:50') => call(E, '/backup/restore', { body }, at(hm));
  const paste = (x, skip) => { for (const k of Object.keys(x || {})) if (k !== skip) { if (x[k] == null) delete E.kv[k]; else E.kv[k] = JSON.parse(x[k]); } };
  const begin = async (b, skip) => { E = mk(clone(cur), { MAINT: '維護中' }); r = await post({ backup: b, start: true }); paste(r.j.rescue, skip); };
  const closed = async () => { delete E.env.MAINT; await tick(E, '15:00'); await tick(E, '15:01'); const e = await call(E, '/orders', { body: { rows: [] } }, at('15:02')); return e.status === 423 && (!!E.kv.safeMode || !!E.kv.rescue); };
  const onRead = f => { const g = E.env.KV.get, c = {}; E.env.KV.get = async (k, t) => { c[k] = (c[k] || 0) + 1; const x = f(k, c[k]); return x === undefined ? g(k, t) : x; }; return () => { E.env.KV.get = g; }; };

  await sec('38-2 救回：讀到一半改變', async () => {
    for (const [name, m] of [['空的', {}], ['一般維護', { at: 1, why: 'maint' }], ['舊的已救回', { at: 1, why: 'rescued' }]]) {
      await begin(bk, 'orders'); E.kv.safeMode = m; const p = E.kv.rescue; delete p.want.orders; const back = onRead((k, i) => (k === 'rescue' && i === 1 ? null : undefined)); const c = await closed(); back();
      ok(`只貼一半、停用記號是${name}、計畫第一次讀到空的，第二次才讀到不完整的：不恢復、不刪計畫`, c && !!E.kv.rescue, [E.kv.safeMode, E.kv.rescue, E.kv.resume]);
    }
    for (const [name, f] of [['掛單表 94 又變回 96', () => { E.kv.orders = clone(cur.orders); }], ['計畫內容被換掉', () => { E.kv.rescue = { ...E.kv.rescue, want: {} }; }], ['計畫編號被換掉', () => { E.kv.rescue = { ...E.kv.rescue, id: 'other' }; }]]) for (const at2 of [2, 3]) {
      await begin(bk); delete E.env.MAINT; let done = false; const back = onRead((k, i) => { if (k === 'rescue' && i === at2 && !done) { done = true; f(); } }); await tick(E, '15:00'); back(); const open = !E.kv.safeMode && !E.kv.rescue;
      ok(`全部貼完，第 ${at2} 次讀計畫的時候${name}：不恢復`, !open && await closed(), [E.kv.safeMode, E.kv.rescue]);
    }
    await begin(bk); delete E.env.MAINT; const del = E.env.KV.delete; E.env.KV.delete = async k => { await del(k); if (k === 'safeMode') { E.kv.orders = clone(cur.orders); E.env.KV.delete = del; } }; await tick(E, '15:00'); ok('刪掉停用記號的那一刻，掛單表被換回去：一直鎖著', (!!E.kv.safeMode || E.kv.rescueBase.state === 'closing') && await closed(), [E.kv.safeMode, E.kv.rescue]);
    await begin(bk); delete E.env.MAINT; let gone = false; const d2 = E.env.KV.delete; E.env.KV.delete = async k => { await d2(k); if (k === 'safeMode') gone = true; }; const g2 = E.env.KV.get; E.env.KV.get = async (k, t) => { if (gone && k === 'orders') throw new Error('KV GET failed'); return g2(k, t); }; await tick(E, '15:00'); E.env.KV.get = g2; E.env.KV.delete = d2; ok('刪掉記號之後最後一次核對讀不到：一直鎖著，下一分鐘讀得到就恢復', (!!E.kv.safeMode || E.kv.rescueBase.state === 'closing') && !(await closed()) && !!E.kv.resume, [E.kv.safeMode, E.kv.rescue]);
    await begin(bk); ok('正例：全部貼完、沒有變：恢復', !(await closed()) && !!E.kv.resume && !E.kv.rescue && !E.kv.safeMode, [E.kv.safeMode, E.kv.rescue]);
  });
  await sec('38-2 計畫 × 停用記號，每一種組合', async () => {
    const plans = { 完整: p => p, 不見: () => undefined, 空物件: () => ({}), 壞掉的文字: () => '{壞', 缺want: p => { delete p.want; return p; }, 少一項: p => { delete p.want.orders; return p; }, 改過: p => ({ ...p, at: p.at + 1 }), 別次的編號: p => ({ ...p, id: 'other' }) };
    const marks = { 完整: m => m, 不見: () => undefined, 空物件: () => ({}), 壞掉的文字: () => '{壞', 維護: () => ({ at: 1, why: 'maint' }), 中斷: () => ({ at: 1, why: 'gap' }), 第一次: () => ({ at: 1, why: 'init' }), 安全版: () => ({ at: 1, why: 'safe' }), 已救回: () => ({ at: 1, why: 'rescued' }), 已放棄: () => ({ at: 1, why: 'cancelled' }), 別次救回: () => ({ at: 1, why: 'rescue', id: 'other' }), 沒編號: () => ({ at: 1, why: 'rescue' }), 數字: () => 5 };
    const leak = [], stuck = []; let N = 0;
    for (const half of [true, false]) for (const [a, f] of Object.entries(plans)) for (const [b, g] of Object.entries(marks)) {
      N++; await begin(bk, half ? 'orders' : ''); for (const [k, x] of [['rescue', f(clone(E.kv.rescue))], ['safeMode', g(clone(E.kv.safeMode))]]) { if (x === undefined) delete E.kv[k]; else E.kv[k] = x; }
      E.kv.beat = { at: at('14:59') }; const c = await closed(); if (half && !c) leak.push(a + '／' + b); if (!half && a === '完整' && b !== '別次救回' && b !== '沒編號' && c) stuck.push(b);
    }
    ok(`共 ${N} 種（只貼一半 104 種）：只貼一半的沒有任何一種會恢復`, !leak.length, leak); ok('正例：全部貼完、計畫完整：停用記號變成一般的樣子還是會恢復', !stuck.length, stuck);
    await begin(bk, 'orders'); delete E.kv.rescue; delete E.kv.safeMode; r = await call(E, '/orders', { body: { rows: [] } }, at('14:51')); delete E.env.MAINT; E.kv.beat = { at: at('14:51') }; const r2 = await call(E, '/orders', { body: { rows: [] } }, at('14:52')); ok('計畫和記號同時不見：網頁修改一樣拒絕', r.status === 423 && r2.status === 423, [r.t, r2.t]);
  });
  await sec('38-2 重做只能用原本那一份', async () => {
    const broke = async (skip = 'orders', b = bk) => { await begin(b, skip); delete E.kv.rescue.want; };
    for (const [name, f] of [['另一份備份檔', bk2], ['手動複製的原始資料', raw]]) { await broke(); const k = JSON.stringify([E.kv.rescue, E.kv.safeMode]); r = await post({ backup: f, start: true }); paste(r.j.rescue); ok(`計畫壞掉後改選${name}：只看差異，不能開始，也不恢復`, !r.j.rescue && r.j.fine === false && JSON.stringify([E.kv.rescue, E.kv.safeMode]) === k && await closed(), r.j); }
    await broke(''); r = await post({ backup: bk }); ok('選原本那一份：先說明，不說可以恢復', r.j.fine === false && r.j.canStart && !r.j.rescue, r.j);
    r = await post({ backup: bk, start: true }); const both = r.j.rescue && 'swing' in r.j.rescue && 'orders' in r.j.rescue; paste(r.j.rescue); r = await post({ backup: bk }, '14:52'); ok('正例：重做時兩項都要重貼，貼完恢復', both && r.j.fine === true && !(await closed()), [both, r.j]);
    await broke(); r = await post({ backup: bk, start: true }); E.kv.swing = clone(cur.swing); E.kv.orders = clone(cur.orders); r = await post({ cancel: true }, '14:52'); ok('正例：重做之後貼回最原始的內容，可以放棄', r.status === 200 && !(await closed()), r.t);
    await begin(raw, 'swing'); E.kv.orders.rows[0].b1 = 111; delete E.kv.rescue.want; r = await post({ backup: raw, start: true }); ok('手動資料、掛單表中途變了、計畫又壞掉：不能把變過的當成原本的', !r.j.rescue && r.j.fine === false && /掛單表變了/.test(r.j.note || '') && await closed(), r.j);
    await broke(); if (E.kv.rescueBase) delete E.kv.rescueBase.sum; r = await post({ backup: bk, start: true }); ok('計畫和底稿都壞掉：只看差異，請人工核對，不恢復', !r.j.rescue && r.j.fine === false && /人工核對/.test(r.j.note || '') && (await post({ cancel: true })).status === 409 && await closed(), r.j);
    for (const k of ['rescueBase', 'rescue']) { E = mk(clone(cur), { MAINT: '維護中' }); E.putFail = x => x === k; r = await post({ backup: bk, start: true }); E.putFail = null; const s = r.status; ok(`開始時 ${k} 寫不進去：說明沒有開始，資料沒動過、可以正常恢復`, s === 500 && !(await closed()), [r.t, E.kv.safeMode, E.kv.rescueBase]); }
  });

  await sec('38-3 沒有可用的行情', async () => {
    const WL = { WATCH_LIST: '9001 範例一 上市' }, state = { sym: Object.fromEntries(['TAIEX', 'TPEx', '9001'].map(k => [k, { dSlot: `${D}:pre`, hSlot: `${D}:4`, dTrend: -1, hTrend: -1, hUpper: 200, ma60: 1, dSig: 1, hSig: 1 }])), fired: {} };
    const day = async (rows, y, mins = ['13:20', '13:21', '13:24', '13:25', '13:27', '13:32', '13:36', '13:56'], down) => { E = mk({ swing: { positions: [P()] }, orders: table([row({ code: '9999', name: '測試', stop: 80 })]), state }, WL); E.down = down; const L = [];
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
    const two = async (a, b) => { E = mk({ swing: { positions: [P({ lastDate: PREV })], closed: [], rev: 'r' } }); await call(E, '/swing/ingest', { body: scan({ made: a, positions: [up({ stop: 90 })] }) }, at('15:30')); r = await call(E, '/swing/ingest', { body: scan({ made: b, positions: [up({ stop: 70 })] }) }, at('15:35')); return E.kv.swing.positions[0].stop; };
    ok('較舊的那份用 +08:00 寫（文字看起來比較大）：不收，不蓋掉', await two(`${D}T07:00:00.000Z`, `${D}T14:50:00+08:00`) === 90 && r.status === 409, r.t); ok('正例：較新的那份用 +08:00 寫：照收', await two(`${D}T07:00:00.000Z`, `${D}T15:10:00+08:00`) === 70 && r.status === 200, r.t);
    ok('沒有寫時區：不收', (await two(`${D}T07:00:00.000Z`, `${D}T15:10:00`)) === 90 && r.status === 400, r.t);
    const re = async (sec, force, hm = '15:01', cnt = 0) => { E = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, resume: { at: at('15:00') } }); r = await call(E, '/swing/ingest' + (force ? '?force=1' : ''), { body: scan({ made: new Date(at('15:00') + sec * 1000).toISOString() }) }, at(hm) + cnt); return E.sent.filter(x => /收盤整理/.test(x)).length; };
    for (const f of [false, true]) { const h = f ? '強制' : '一般'; const a = []; for (const x of [-1, 0, 1, 4, 5]) a.push(await re(x, f)); ok(`${h}：15:00 恢復，製作時間早 1 秒到晚 5 秒：分不出前後，都不送`, a.every(x => x === 0), a); ok(`${h}：正例：晚 6 秒，送一次`, await re(6, f) === 1, r.t); }
    const m = await re(0, false, '15:01'); E = mk({ swing: { positions: [P()], closed: [], rev: 'r' } }); r = await call(E, '/swing/ingest', { body: scan({ made: new Date(at('15:01') + 4000).toISOString() }) }, at('15:01')); const z = E.sent.length; for (const t of ['15:02', '15:07', '15:12']) await live(E, t); ok('製作時間比現在晚 4 秒：先存著不送，之後補送一次', m === 0 && z === 0 && r.status === 200 && E.sent.filter(x => /收盤整理/.test(x)).length === 1, [z, r.t, E.sent]);
  });

  await sec('38-5 紀錄不印出自訂的錯誤名稱', async () => {
    for (const [name, w] of [['正常版', W], ['安全版', S]]) { const L = []; E = mk({ swing: { positions: [] } }); const g = E.env.KV.get; E.env.KV.get = async k => { const e = new Error('ZZ-7788'); e.name = 'ZZ-名稱-7788'; e.stack = 'x\n    at ZZ函式7788 (a.js:1:1)'; if (k !== 'nope') throw e; return g(k); };
      const c = console.log; let t; await go(E, at('15:00'), async () => { console.log = (...a) => L.push(a.join(' ')); const x = await w.default.fetch(new Request('https://w.example/swing/state', { headers: { 'X-Key': 'k' } }), E.env, {}); t = await x.text(); }); console.log = c; ok(`${name}：紀錄和回覆都沒有自訂名稱、內容、函式名稱`, L.length > 0 && !/ZZ|7788/.test(L.join() + t) && /未知錯誤/.test(L.join()), [L, t]); }
    const L = []; E = mk({ swing: { positions: [P()] }, orders: table([row({ b1: 94 })]), state: { sym: {}, fired: {} } }); E.rows = [ix(), q(95)]; const g = E.env.KV.get; let hits = 0; E.env.KV.get = async (k, t) => { if (k === 'orders') throw new Error('KV GET failed'); if (k === 'state') hits++; return g(k, t); }; await live(E, '13:05'); ok('掛單表檢查拋錯：監控那一段照樣有跑', hits > 0, [hits, L]);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
