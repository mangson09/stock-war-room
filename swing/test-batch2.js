/*
 * 第二批測試：node swing/test-batch2.js（假資料，不連網路）
 *   共用狀態表、A5 處理帳的減資／分割保護、A3 名單和雷達不完整、A1 版本和心跳
 */
'use strict';
const fs = require('fs'), path = require('path');
const { D, PREV, NEXT, at, load, mk, go, caller, bks, P, Q } = require('./fake.js');
const S = require('../states.js'), scan = require('./scan.js'), RU = require('../radar/rules.js'), RUN = require('../radar/run.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), log = console.log;
const ACT = /賣 1\/3|現在掛|掛零股限價|動作：|全部賣/;

(async () => {
  let n = 0, bad = 0, E;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 900)); };
  const sec = async (name, f) => { log('── ' + name); try { await f(); } catch (e) { ok(name + '：測試中斷', false, e.stack); } };
  const W = await load(['swingIntraday', 'ordersWatch', 'runCheck', 'saveRef', 'haltFetch', 'haltCodes', 'everyMinute', 'saveJobs', 'swingReport', 'radarReport', 'dayState', 'DAY_STATES', 'daysText', 'scanGaps', 'refDoubt', 'factsOf', 'cleanData', 'VERSION', 'tableAge']);
  const call = caller(W), T = (hm, d = D) => ({ tlong: String(at(hm, d)) });
  const intra = (E, hm, d) => go(E, at(hm, d), () => W.swingIntraday(E.env, at(hm, d))), ow = (E, hm, d) => go(E, at(hm, d), () => W.ordersWatch(E.env, at(hm, d))), rc = (E, hm, d) => go(E, at(hm, d), () => W.runCheck(E.env, at(hm, d)));
  const tick = (E, hm, d, w = W) => go(E, at(hm, d), async () => { const L = []; await w.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (let i = 0; i < L.length; i++) await L[i]; });
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const orders = (R, o = {}) => ({ date: D, set: `${D}T00:00:00.000Z`, rows: [].concat(R).map(row), ...o });
  const ref = (c, d = PREV, days = [PREV]) => ({ day: d, done: true, days, c: { 9999: { c, d } } });
  const book = (p, more) => ({ swing: { positions: [].concat(p).map(P), closed: [] }, ...more });

  await sec('共用狀態表', () => {
    const cut = t => t.slice(t.indexOf('// ── 共用狀態表 開始'), t.indexOf('// ── 共用狀態表 結束'));
    ok('worker.js 裡的複本跟 states.js 一字不差', cut(read('states.js')).length > 500 && cut(read('states.js')) === cut(read('worker.js')));
    for (const [name, f, k, stop, day] of [
      ['正常成交', { seen: true, traded: true }, 'ok', 'rule', 1], ['確認整天零成交', { seen: true, traded: false, closed: true }, 'zero', 'hold', 0], ['官方確認停牌', { halt: true }, 'halt', 'hold', 0],
      ['缺行情', {}, 'missing', 'check', null], ['缺成交量', { seen: true, closed: true }, 'check', 'check', null], ['盤中還沒成交：還不能說零成交', { seen: true, traded: false }, 'check', 'check', null],
      ['減資、分割後第一天', { seen: true, traded: true, convert: true }, 'convert', 'check', null], ['早上成交、後來停牌：算一天，價格過期', { seen: true, traded: true, stale: true, halt: true }, 'stale', 'check', 1],
      ['只有買價', { seen: true, stale: true }, 'stale', 'check', null]]) {
      const r = S.dayState(f); ok(`${name}：${S.DAY_STATES[k].name}`, r.k === k && r.stop === stop && r.day === day && JSON.stringify(r) === JSON.stringify(W.dayState(f)), r);
    }
    ok('成交量：空白、「-」、文字都是不知道，不是 0', [null, undefined, '', '-', 'x'].every(v => S.tradedOf(v) === undefined) && S.tradedOf('0') === false && S.tradedOf(0) === false && S.tradedOf('12') === true);
    ok('54 的反例：空格、布林值、陣列、負數、無限大、指數寫法、千分位都是不知道', [' ', false, true, [], [0], {}, NaN, Infinity, -1, '-1', '1e3', '1,000', ' 0', '0 ', '.', '1.'].every(v => S.tradedOf(v) === undefined && W.dayState({ seen: true, traded: S.tradedOf(v), closed: true }).k !== 'zero') && ['0.' + '0'.repeat(330) + '1', '9'.repeat(16)].every(v => S.tradedOf(v) === undefined) && S.tradedOf('0.0') === false && S.tradedOf('0.5') === true && S.tradedOf(12) === true);
    let r0 = S.dayState({ seen: true, traded: true, halt: true }); ok('公告整天停牌、卻有成交：兩邊矛盾，要核對；今天還是算一天', r0.k === 'check' && r0.stop === 'check' && r0.day === 1, r0);
    const cl = at('13:30'); ok('收盤價：13:30 或 13:33 那一分鐘才算，13:29、13:31、13:32、13:34 以後都不算', S.closeOk(cl, cl) && S.closeOk(cl + 180000, cl) && S.closeOk(cl + 239999, cl) && ![cl - 1, cl - 60000, cl + 60000, cl + 120000, cl + 240000, at('14:30'), at('14:45'), null, undefined].some(x => S.closeOk(x, cl)));
    ok('滿 60 天只看確定的天數，加上待核才滿的是「待核」', S.dayCount({ days: 60 }, 60) === 'due' && S.dayCount({ days: 59, unk: 1 }, 60) === 'maybe' && S.dayCount({ days: 59 }, 60) === '' && S.dayCount({ days: 59 }, 60, 1) === 'due');
  });

  // 假日線：vol 可以給每一天的成交量；null = 這一天整根都沒有
  const DAY = 86400e3, d0 = at('09:00', '2026-10-01');
  const days = N => { const o = []; for (let t = d0; o.length < N; t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) o.push(t); return o; };
  const bars = (N, vol = {}) => { const q = { open: [], high: [], low: [], close: [], volume: [] }, ts = days(N);
    ts.forEach((t, i) => { const v = i in vol ? vol[i] : 5e6, c = 100, hi = v === 0 || v === null ? c : c + 1, lo = v === 0 || v === null ? c : c - 1, none = v === null; q.open.push(none ? null : c); q.high.push(none ? null : hi); q.low.push(none ? null : lo); q.close.push(none ? null : c); q.volume.push(v === 'x' ? null : v); });
    return scan.parseDaily({ meta: {}, timestamp: ts.map(t => t / 1000), indicators: { quote: [q] } }); };
  const M = N => days(N).map(t => t - 3600e3 * 9), pos = o => P({ date: '2026-10-01', A: 4, ...o }), upd = (N, vol, o, halt, ex = !(vol && vol[N - 1] === 0)) => scan.updatePos(pos(o), bars(N, vol), M(N), halt, ex);
  await sec('60 天計數（收盤掃描）', () => {
    let r = upd(59); ok('59 天都有成交：59，明天滿', r.days === 59 && r.expireTomorrow && !r.expire && r.unk === 0, r);
    r = upd(60, { 59: 0 }); ok('昨天 59，今天確認整天零成交：還是 59，不說跌破', r.days === 59 && !r.expire && r.unk === 0 && r.skip === 1 && !r.broke, r);
    r = upd(60, { 59: 0 }, {}, false, null); ok('只有日線說零成交、還沒有交易所當天的清單：先核對，不算零成交', r.chk === 'data' && /交易所/.test(r.err), r);
    r = upd(60, { 59: 0 }, {}, false, true); ok('日線說零成交、交易所說有：兩邊矛盾，先核對', r.chk === 'data' && /對不起來/.test(r.err), r);
    r = upd(60, {}, {}, true); ok('公告停牌、日線卻有成交：先核對', r.chk === 'data' && /停牌/.test(r.err), r);
    const L = days(60).map(scan.ymd), old = { lastDate: L[58], last: 100, stop: 101, adj: 1 };
    r = upd(60, { 59: 0 }, old); ok('零成交那天：就算舊收盤低於現在的停損線，也不會變成今天新的跌破', !r.broke && !r.brokeOn && r.zero && r.lastDate === L[59], r);
    r = upd(60, { 59: 0 }, { ...old, broke: true }); ok('昨天確認跌破、還沒處理：留著，寫昨天的日期', r.broke && r.brokeOn === L[58], r);
    r = upd(60, { 59: 0 }, { ...old, lastDate: L[57] }); ok('最後成交那天沒掃描到：補認那一天的跌破，寫那一天', r.broke && r.brokeOn === L[58], r);
    r = upd(60, {}, { ...old, broke: true, brokeOn: L[50] }); ok('一直在停損線下：寫第一次跌破的日期', r.broke && r.brokeOn === L[50], r);
    r = upd(60, {}, old); ok('正例：今天有成交、收在停損線下：今天跌破', r.broke && r.brokeOn === L[59] && !r.zero, r);
    r = upd(60, { 59: null }, {}, true); ok('昨天 59，今天官方停牌：不判斷，並記下停牌日', r.chk === 'halt' && r.halts.length === 1, r);
    r = upd(61, { 59: null }, { halts: r.halts }); ok('停牌隔天恢復成交：剛好第 60 天，停牌那天不算、也不是待核', r.days === 60 && r.expire && r.unk === 0 && r.skip === 1, r);
    r = upd(61, { 59: null }); ok('同一天沒有資料、也沒有停牌公告：59 天＋待核', upd(60, { 30: null }).unk === 1 && r.days === 60 && r.unk === 1, r);
    r = upd(60, { 30: null }); ok('缺一天資料：確定 59 天，加待核可能滿 60，不能說到期', r.days === 59 && r.unk === 1 && !r.expire && S.dayCount(r, 60) === 'maybe', r);
    r = upd(60, { 30: 'x' }); ok('缺成交量（不是 0）：待核，不當成零成交', r.days === 59 && r.unk === 1, r);
    r = upd(60, { 59: 'x' }); ok('今天缺成交量：停損線先不更新，請核對', r.chk === 'data' && /成交量/.test(r.err), r);
    r = upd(60, { 30: 5e6 }); ok('舊資料晚到：補上之後重新數，剛好 60，沒有多加', r.days === 60 && r.unk === 0 && r.expire, r);
    ok('重跑一次結果一樣，不會多加', JSON.stringify(upd(60, { 30: null })) === JSON.stringify(upd(60, { 30: null })));
    ok('天數寫法：確定、不算、待核、日曆天數分開', /第 59 天，另有 2 天停牌或沒成交，不算，1 天待核，日曆 82 天/.test(W.daysText({ days: 59, skip: 3, unk: 1, date: '2026-10-01', lastDate: PREV })), W.daysText({ days: 59, skip: 3, unk: 1, date: '2026-10-01', lastDate: PREV }));
  });

  await sec('波段帳盤中', async () => {
    E = mk(book({ days: 59 })); E.rows = Q(100, 100, T('13:20')); await intra(E, '13:20'); ok('正例：有成交，今天滿 60 天照規則提醒', E.sent.length === 1 && /滿 60 天/.test(E.sent[0]) && ACT.test(E.sent[0]), E.sent);
    E = mk(book({ days: 59 }, { halts: { day: D, tse: ['9999'] } })); E.rows = Q('-', 100, { v: '-' }); await intra(E, '13:20'); await intra(E, '13:25'); ok('官方停牌：講一次停牌，不判斷停損、不算天數、不叫賣', E.sent.length === 1 && /停牌/.test(E.sent[0]) && !ACT.test(E.sent[0]) && !/第 60 天|已滿/.test(E.sent[0]), E.sent);
    E = mk(book({ days: 59 }, { halts: { day: D, tse: ['9999'] } })); E.rows = Q(85, 100, T('10:00')); await intra(E, '13:20'); ok('早上成交過、後來停牌：不能寫成整天停牌，過期價格只請核對', E.sent.length === 1 && !/⏸/.test(E.sent[0]) && /核對/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk(book({ days: 59 })); E.rows = Q('-', 100, { b: '85_84', v: '0' }); await intra(E, '13:25'); ok('只有買價沒有成交價：不叫賣，請核對', E.sent.length === 1 && !ACT.test(E.sent[0]) && /買價/.test(E.sent[0]), E.sent);
    E = mk(book({ days: 58, unk: 1 })); E.rows = Q(100, 100, T('13:20')); await intra(E, '13:20'); await intra(E, '13:24'); ok('天數待核：59 天確定、1 天查不到，只請核對一次', E.sent.length === 1 && /天數待核/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk(book({ days: 59 })); E.rows = Q('-', 100, { v: '-' }); await intra(E, '13:20'); await intra(E, '13:25'); ok('以前都確定、只差今天一天，今天有沒有成交還不知道：清楚寫待核', E.sent.length === 1 && /今天就是第 60 天/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk(book({}, { halts: { day: D, tse: ['9999'] } })); E.rows = Q(85, 100, T('13:20')); await intra(E, '13:20'); ok('公告停牌卻有新成交、又在停損線下：先核對，不叫賣', E.sent.length === 1 && /對不起來/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk(book({})); E.rows = Q(85, 100, { ts: '1', ...T('13:27') }); await intra(E, '13:27'); ok('試撮的價格低於停損線：不當成成交，不叫賣', !E.sent.some(t => ACT.test(t)), E.sent);
    E = mk(book({})); E.rows = Q(85, 100, { tlong: '' }); await intra(E, '13:21'); ok('價格沒有時間：不叫賣', !E.sent.some(t => ACT.test(t)) && E.sent.length === 1, E.sent);
    E = mk(book({ days: 58, unk: 1 })); E.rows = Q(85, 100, T('13:20')); await intra(E, '13:20'); ok('天數待核，但價格真的跌破：以停損為準，照樣叫', E.sent.length === 1 && /預估收盤跌破停損/.test(E.sent[0]) && ACT.test(E.sent[0]), E.sent);
    E = mk(book({})); E.rows = [{ c: 't00', z: '1', ...T('13:30', PREV) }, { ...Q(85)[1], ...T('13:30', PREV) }]; E.up = () => new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', PREV) / 1000] }] } })); await intra(E, '13:10'); const a0 = E.sent.length; await intra(E, '13:25');
    ok('大盤和個股都停在昨天：先不吵，13:25 才說抓不到，不叫賣', a0 === 0 && E.sent.length === 1 && !ACT.test(E.sent[0]) && /可能是休市/.test(E.sent[0]), E.sent);
    E = mk(book({ chk: 'halt', err: '停牌', lastDate: PREV, last: 100, stop: 90 })); E.rows = Q(85, 100, T('13:20')); await intra(E, '13:20'); ok('停牌之後恢復交易，參考價沒變、真的跌破：一定要提醒', E.sent.length === 1 && /🟠|🔴/.test(E.sent[0]) && /低於這條線|跌破/.test(E.sent[0]), E.sent);
    E = mk(book({ chk: 'halt', err: '停牌', lastDate: PREV })); E.rows = Q(50, 50, T('13:20')); await intra(E, '13:20'); ok('恢復交易、參考價變一半：先核對，不叫賣', E.sent.length === 1 && /參考價/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
  });

  await sec('A5 處理帳：掛單表的減資、分割、除權息保護', async () => {
    const O = orders({ b1: 104, b2: 108, keep: 110, stop: 95 }), conv = E => E.sent.filter(t => /價格要先換算/.test(t)), acts = E => E.sent.filter(t => ACT.test(t));
    E = mk({ orders: O, ref: ref(100) }); E.rows = Q(104, 100, { h: '104', l: '100', ...T('10:05') }); await ow(E, '10:05'); ok('正例：參考價接得上，到第一批照常提醒', acts(E).length === 1 && /第一批/.test(E.sent[0]), E.sent);
    E = mk({ orders: O, ref: ref(100) }); E.rows = Q(200, 200, { h: '205', l: '198', ...T('09:10') }); await ow(E, '09:10'); await ow(E, '09:11'); await ow(E, '10:30');
    ok('減資 50%：股價變兩倍，不會誤說到第一批、第二批，只講一次', conv(E).length === 1 && E.sent.length === 1 && !acts(E).length && /第一批 104/.test(E.sent[0]), E.sent);
    E = mk({ orders: O, ref: ref(100) }); E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('09:10') }); await ow(E, '09:10'); await ow(E, '10:05'); Object.assign(E.rows[1], T('13:20')); await ow(E, '13:20'); await ow(E, '13:21');
    ok('1 股拆 4 股：不會誤說跌破停損；風險變高才再講一次', !acts(E).length && conv(E).length === 2 && E.sent.length === 2 && E.sent.every(t => /可能是真的跌破，也可能只是價格換算/.test(t)), E.sent);
    await ow(E, '13:32'); ok('那一天的收盤總結：寫要先換算，不說停損、不叫明天賣', /價格要先換算，今天不對照表/.test(E.sent[2] || '') && !/照表賣|🔴/.test(E.sent[2]), E.sent[2]);
    E = mk({ orders: orders({ b1: 104, stop: 95 }), ref: ref(100) }); E.rows = Q(93, 97, { h: '97', l: '92', ...T('11:05') }); await ow(E, '11:05');
    ok('除息 3 元：寫出換算後的停損，比換算後還低就請馬上核對', conv(E).length === 1 && /低 3\.0%/.test(E.sent[0]) && /停損大約是 92\.2/.test(E.sent[0]) && !acts(E).length, E.sent);
    E = mk({ orders: O, ref: null }); E.rows = Q(200, 200, { h: '205', l: '198', ...T('09:10') }); await ow(E, '09:10'); ok('還沒有收盤價紀錄（剛上線）：用漲跌停範圍也擋得住', conv(E).length === 1 && !acts(E).length && /漲跌停/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95, b1: 104 }), ref: ref(100) }); E.rows = [Q(94)[0], { ...Q(94)[1], y: '-', u: '-', w: '-', l: '94', h: '99', ...T('11:05') }]; await ow(E, '11:05');
    ok('缺參考價：碰到停損只請核對，不叫賣', E.sent.length === 1 && /查不到參考價/.test(E.sent[0]) && !acts(E).length, E.sent);
    E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('11:06') }); await ow(E, '11:06'); ok('先缺參考價、後來才看出是分割：不會補一則叫賣', !acts(E).length && E.sent.length <= 2, E.sent);
    E = mk({ orders: orders({ stop: 95, b1: 104 }), ref: ref(100) }); E.rows = [Q(94)[0], { ...Q(98)[1], y: '-', u: '-', w: '-', l: '97', h: '99', ...T('11:05') }]; await ow(E, '11:05'); ok('缺參考價、但沒有碰到任何價位：不吵', !E.sent.length, E.sent);
    E = mk({ orders: orders({ stop: 80 }) }); E.rows = Q(100, 100, T('10:05')); await ow(E, '10:05'); E.kv.orders = orders({ b1: 130 }); await ow(E, '10:06'); ok('只剩很低的停損、或只有很高的減碼價：是正常的表，不誤報要換算', !E.sent.length, E.sent);
    // 重新存表不等於確認。要勾選，而且檔、日期、參考價、表的版本都對
    const NEW = { b1: 26, b2: 27, stop: 24 }, save = (E, o, conv, hm = '09:20') => call(E, '/orders', { body: { date: D, rows: [row(o)], ...(conv ? { conv } : {}) } }, at(hm)), C = o => [{ code: '9999', d: D, ref: 25, ...o }];
    const split = async () => { E = mk({ orders: O, ref: ref(100) }); E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('09:10') }); await ow(E, '09:10'); return E; }, later = async (hm = '09:40') => { E.rows = Q(26, 25, { h: '26', l: '24.5', ...T(hm) }); await ow(E, hm); };
    await split(); let r = await save(E, NEW, C()); await later(); ok('正例：換算好、也勾了確認：恢復照新表提醒', r.status === 200 && !r.j.need && acts(E).length === 1 && /第一批 26/.test(E.sent[1]), [r.j, E.sent]);
    ok('確認紀錄寫明哪一天、參考價、時間、哪一次存的表', E.kv.orders.ok['9999'].d === D && E.kv.orders.ok['9999'].ref === 25 && E.kv.orders.ok['9999'].set === E.kv.orders.set && E.kv.orders.ok['9999'].at, E.kv.orders);
    await split(); r = await save(E, NEW); await later(); ok('換算了、但沒有勾確認：不會因為重存就恢復', r.j.need.length === 1 && r.j.need[0].ref === 25 && !acts(E).length, [r.j, E.sent]);
    await split(); r = await save(E, O.rows[0], C()); ok('舊價位原封不動、卻勾了確認：不讓存', r.status === 409 && /第一批還是/.test(r.j.error) && E.kv.orders.rows[0].b1 === 104, r.j);
    await split(); r = await save(E, NEW, C({ ref: 26 })); const r2 = await save(E, NEW, C({ d: PREV })); ok('參考價或日期跟紀錄不一樣：不讓存', r.status === 409 && r2.status === 409, [r.j, r2.j]);
    await split(); await save(E, NEW, C()); E.rows = Q(26, 24, { h: '26', l: '24.5', ...T('09:40') }); await ow(E, '09:40'); ok('確認之後參考價又變了：舊的確認不算數', !acts(E).length, E.sent);
    await split(); await save(E, NEW, C()); E.kv.orders.set = 'x'; await later(); ok('確認只對那一次存的表有效', !acts(E).length, E.sent);
    await split(); await save(E, NEW, C()); r = await save(E, { ...NEW, b1: 26.5 }, null, '09:30'); const r3 = await save(E, O.rows[0], null, '09:35'); ok('之後存別的新價位：沿用確認；把舊價位貼回來：又要核對', !r.j.need && r3.j.need.length === 1, [r.j, r3.j]);
    // 隔天參考價正常了，前一天沒確認的變動還是算數
    const nx = async (o, hm = '10:05') => { E.kv.ref = { ...E.kv.ref, day: D, done: true, days: [PREV, D], c: { 9999: { c: 25, d: D } } }; E.rows = Q(26, 25, { h: '26.5', l: '24.5', ...T(hm, NEXT) }); await ow(E, hm, NEXT); };
    await split(); await nx(); ok('昨天的分割沒有人確認：今天參考價正常，也不會照舊表叫賣', !acts(E).length && /還沒確認/.test(E.sent[1]), E.sent);
    await split(); await save(E, NEW, C()); await nx(); ok('昨天確認過：今天照常', acts(E).length === 1, E.sent);
    // 沒有可以比對的基準：一律先核對
    const T98 = { stop: 100 }, L98 = { z: 98, y: 98, u: 107, w: 88, t: at('10:00') }, RD = (o, lv, R) => W.refDoubt({ code: '9999', ...o }, { ...L98, ...lv }, R, D), base = (c, d, prev = PREV) => ({ prev, c: c ? { 9999: { c, d } } : {} });
    ok('54 的反例：紀錄讀不到、停損 100、現價 98 都在漲跌停裡面', !!RD(T98, {}, { lost: true, c: {}, prev: PREV }).why && !!RD(T98, {}, { lost: true, c: {} }).why);
    ok('沒有前收、前收不是上一個交易日、不知道上一個交易日、沒有參考價：都先核對', [[{}, base()], [{}, base(98, '2026-12-18')], [{}, base(98, PREV, '')], [{ y: null }, base(98, PREV)], [{ y: null, u: null, w: null }, base()]].every(([lv, R]) => RD(T98, lv, R).why));
    ok('正例：上一個交易日收 98、今天參考價 98：可以照表', RD(T98, {}, base(98, PREV)).why === '');
    ok('只差 0.1 元的小額除息：也看得出來', RD(T98, { y: 97.9 }, base(98, PREV)).chg === true && RD(T98, { y: 97.9 }, base(98, PREV)).k < 1);
    E = mk({ orders: orders({ b1: 104, stop: 100 }), ref: null, state: { sym: { 9999: { hBar: { e: at('10:00'), c: 98 } } } } }); E.rows = Q(98, 98, { h: '101', l: '97', ...T('10:02') }); await ow(E, '10:02'); await ow(E, '13:36');
    ok('剛上線、遇到小額除息：盤中和收盤總結都不照舊停損叫賣', E.sent.length >= 1 && !acts(E).length && !E.sent.some(t => /停損成立|明天照表賣/.test(t)) && /先核對/.test(E.sent[0]), E.sent);
    const E9 = E;
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100), state: { sym: { 9999: { hBar: { e: at('10:00'), c: 93 } } } } }); E.tg = 'fail'; E.rows = Q(93, 100, { h: '99', l: '92', ...T('10:02') }); await ow(E, '10:02'); const f0 = E.sent.length; E.tg = 'ok'; E.rows = Q(93, 97, { h: '97', l: '92', ...T('10:03') }); await ow(E, '10:03');
    ok('叫賣沒送出去、下一分鐘參考價接不上：不補送舊的叫賣，改請核對', f0 === 0 && !acts(E).length && conv(E).length === 1, E.sent); E = E9;
    r = await save(E, { b1: 104, stop: 100 }, C({ ref: 98 }), '13:50'); ok('沒有看到變動、只是沒有基準：看過參考價之後可以用原本的價位確認', r.status === 200 && !r.j.need, r.j);
    E = mk({ orders: orders({ stop: 95 }), ref: { ...ref(100), days: ['2026-12-18'], c: { 9999: { c: 100, d: '2026-12-18' } } }, state: { sym: { 9999: { hBar: { e: at('10:00'), c: 93 } } } } }); const yh = d => () => new Response(JSON.stringify({ chart: { result: [{ timestamp: d.map(x => at('09:00', x) / 1000) }] } }));
    E.up = yh(['2026-12-17', '2026-12-18', D]); E.rows = Q(93, 100, { h: '99', l: '92', ...T('10:02') }); await ow(E, '10:02'); ok('正例：昨天國定假日（另一個來源確認），參考價沒變：真的跌破照樣叫', acts(E).length === 1 && E.kv.prevDay.prev === '2026-12-18', E.sent);
    E = mk({ orders: orders({ stop: 95 }), ref: { ...ref(100), days: ['2026-12-18'], c: { 9999: { c: 100, d: '2026-12-18' } } }, state: { sym: { 9999: { hBar: { e: at('10:00'), c: 93 } } } } }); E.up = yh(['2026-12-18', PREV, D]); E.rows = Q(93, 100, { h: '99', l: '92', ...T('10:02') }); await ow(E, '10:02'); ok('昨天有開盤、只是沒記到收盤價：先核對', !acts(E).length && E.sent.length === 1 && /12\/18，不是上一個交易日 12\/21/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100), state: { sym: { 9999: { hBar: { e: at('10:00'), c: 93 } } } } }); E.rows = Q(93, 100, { h: '99', l: '92', ...T('10:02') }); await ow(E, '10:02'); ok('真的跌破（參考價正常）：照樣 🔴 提醒', E.sent.some(t => /🔴/.test(t) && /停損成立/.test(t)), E.sent);
    E = mk({ orders: orders([{ stop: 95 }, { code: '9998', name: '測試乙', stop: 50 }]), ref: { ...ref(100), c: { 9999: { c: 100, d: PREV }, 9998: { c: 52, d: PREV } } }, state: { sym: { 9998: { hBar: { e: at('10:00'), c: 49 } } } } });
    E.rows = [...Q(25, 25, { h: '25.5', l: '24.5', ...T('10:02') }), { ...Q(49, 52)[1], c: '9998', h: '52', l: '48.5', ...T('10:02') }]; await ow(E, '10:02'); ok('一檔要換算，不會擋掉另一檔確定的跌破', E.sent.some(t => /🔴/.test(t) && /測試乙/.test(t)) && conv(E).length === 1, E.sent);
  });

  await sec('A5 監控股、收盤價紀錄、停牌名單', async () => {
    const hot = c => ({ sym: Object.fromEntries(['TAIEX', 'TPEx', '9001', '9002', '9003', '9004', '9005', '9006', '9007', '9008'].map(k => [k, { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:0', dTrend: 1, hTrend: 1, hLower: 95, dLower: 90, ma60: 1, dSig: 1, hSig: 1 }])), fired: {} });
    const quote = (z, y, hm) => [Q(1)[0], { ...Q(z, y)[1], c: '9001', ...T(hm) }], R = { day: PREV, done: true, days: [PREV], c: { 9001: { c: 100, d: PREV } } };
    E = mk({ state: hot(), ref: R }); E.rows = quote(25, 25, '09:30'); await rc(E, '09:30'); await rc(E, '09:31'); ok('分割：不說跌破翻空價，只請核對一次', E.sent.length === 1 && /價格要先換算/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk({ state: hot(), ref: R }); E.rows = quote(89, 100, '09:30'); await rc(E, '09:30'); ok('正例：真的跌破照常提醒', E.sent.length === 2 && E.sent.some(t => /跌破日線出場價/.test(t)), E.sent);
    E = mk({ state: hot(), ref: R, orders: orders({ code: '9001', name: '範例一', stop: 95 }) }); E.rows = quote(25, 25, '09:30'); await ow(E, '09:30'); await rc(E, '09:30'); ok('同一檔在掛單表裡：兩邊加起來只講一次', E.sent.length === 1, E.sent);
    // 收盤價紀錄
    E = mk({ orders: orders({ stop: 95 }), ref: { ...ref(100), c: { 9999: { c: 100, d: PREV }, 1111: { c: 1, d: PREV } } } }, { WATCH_LIST: '' }); E.rows = Q(98, 100, T('13:30')); await go(E, at('13:36'), () => W.saveRef(E.env, at('13:36')));
    ok('收盤後記下收盤價，留著前一次的，表裡沒有的拿掉', E.kv.ref.c['9999'].c === 98 && E.kv.ref.c['9999'].p.c === 100 && !E.kv.ref.c['1111'] && E.kv.ref.days.join() === `${PREV},${D}`, E.kv.ref);
    const w0 = E.n.ref; await go(E, at('13:40'), () => W.saveRef(E.env, at('13:40'))); ok('記好就不再重寫', E.n.ref === w0);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100) }, { WATCH_LIST: '' }); E.rows = [Q(1)[0], { ...Q('-')[1], v: '0' }]; await go(E, at('13:36'), () => W.saveRef(E.env, at('13:36'))); await go(E, at('13:36', NEXT) - DAY, () => W.saveRef(E.env, at('13:35') + 60000 * 3)); ok('整天沒成交：留著上一次的收盤價', E.kv.ref.c['9999'].c === 100 && E.kv.ref.c['9999'].d === PREV, E.kv.ref);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100) }, { WATCH_LIST: '' }); E.rows = [{ ...Q(1)[0], ...T('13:30', PREV) }, { ...Q(98)[1], ...T('13:30', PREV) }]; await go(E, at('13:36'), () => W.saveRef(E.env, at('13:36'))); ok('休市（行情停在昨天）：不記', !E.n.ref);
    // 收盤價一定要是收盤那一次撮合的
    const cap = async (o, hm = '13:36') => { E = mk({ orders: orders({ stop: 95 }), ref: ref(100) }, { WATCH_LIST: '' }); E.rows = [{ ...Q(1)[0], ...T('13:30') }, { ...Q(98)[1], ...o }]; await go(E, at(hm), () => W.saveRef(E.env, at(hm))); return E.kv.ref.c['9999'].c; };
    ok('收盤價紀錄：13:24 的成交、13:31～13:32 的價格、試撮、只有買價都不記', (await Promise.all([1])).length && await cap(T('13:24')) === 100 && await cap(T('13:31')) === 100 && await cap(T('13:32')) === 100 && await cap({ ts: '1', ...T('13:30') }) === 100 && await cap({ z: '-', b: '98_', ...T('13:30') }) === 100);
    ok('正例：13:30 收盤、延後到 13:33 收盤：都會記', await cap(T('13:30')) === 98 && await cap(T('13:33')) === 98);
    // 56-B2-1：14:45 還有一筆 98、成交量卻寫 0。以前會被當成已確認的收盤價
    const F = (m, hm = '14:50') => W.factsOf({ ...Q(98)[1], v: '1000', ...m }, at(hm)), no = f => f.z === null && !f.fin;
    let f = F({ ...T('14:45'), v: '0', ts: '0' }); ok('56 的反例：14:45、成交量 0、價格 98：不是收盤價，也不能說有成交或沒成交', no(f) && f.trd === undefined, f);
    f = F(T('14:45')); ok('盤後的時間（量和價都有）：不是收盤價，價格也不拿來用', no(f) && f.trd === true, f);
    f = F({ ...T('13:30'), v: '0' }); ok('13:30 有價格、成交量卻是 0：矛盾，待核', no(f) && f.trd === undefined, f);
    ok('13:30 有價格、沒有寫成交量或看不懂：不能當收盤價', ['', '-', undefined, null, [1000], true, '1,000', '1000x'].every(v => !F({ ...T('13:30'), v }).fin));
    ok('開盤前的試撮（08:59）、13:34 之後：價格都不能用', no(F(T('08:59'), '09:01')) && no(F(T('13:34'), '13:36')));
    ok('正例：09:00 開盤第一筆、13:30 收盤、13:33 延後收盤', F(T('09:00'), '09:01').z === 98 && !F(T('09:00'), '09:01').fin && F(T('13:30')).fin && F(T('13:33')).fin);
    ok('昨天 13:30 的價格：不是今天的收盤價', !F(T('13:30', PREV)).fin);
    ok('收盤價紀錄：盤後時間、成交量 0 或看不懂的，都不會存', await cap(T('13:35')) === 100 && await cap({ ...T('13:30'), v: '0' }) === 100 && await cap({ ...T('13:30'), v: '-' }) === 100);
    E = mk({ orders: orders({ stop: 95, stopBy: 'close' }) }); E.rows = Q(94, 100, { h: '100', l: '94', v: '0', ...T('13:30') }); await ow(E, '13:36'); ok('掛單表：成交量 0 卻有跌破停損的價格，寫待核，不叫人賣', E.sent.length && E.sent.some(t => /待核/.test(t)) && !E.sent.some(t => ACT.test(t) || /🔴/.test(t)), E.sent);
    // 58-B2-1：以前只讀前面看得懂的部分，「98abc」「[98]」都會變成 98，還會存成隔天的比較基準
    const BADZ = ['98abc', [98], ['98'], true, '1e2', '-98', '98.', '.98', '9 8', ' 98', '98,000', 'Infinity', '0x62', {}, '98元', '９８'], c58 = [];
    for (const z of BADZ) { f = F({ ...T('13:30'), v: '10', ts: '0', z }); if (!no(f) || f.trd !== undefined) c58.push(['F', z, f]); if (await cap({ ...T('13:30'), v: '10', ts: '0', z }, '13:40') !== 100) c58.push(['ref', z]); } ok(`58 的反例：${BADZ.length} 種看不懂的成交價，不當成交、不當收盤、不存成基準`, !c58.length, c58);
    ok('看不懂的成交價加上成交量 0：不能說整天零成交', F({ ...T('13:30'), v: '0', z: '98abc' }).trd === undefined && F({ ...T('13:30'), v: '0', z: '-', h: '99x' }).trd === undefined);
    ok('正例：98、98.0000、98.5、數字 98 都可以；「-」、空白是沒有成交價', ['98', '98.0000', 98].every(z => F({ ...T('13:30'), z }).fin && F({ ...T('13:30'), z }).z === 98) && F({ ...T('13:30'), z: '98.5' }).z === 98.5 && ['-', '', null, undefined].every(z => F({ ...T('13:30'), z }).z === null && F({ ...T('13:30'), z }).trd === true) && F({ ...T('13:30'), z: '-', v: '0', h: '-', l: '-' }).trd === false);
    const tl = at('13:30'), BADT = [`${tl}abc`, [String(tl)], `${tl}.5`, String(tl).slice(0, 10), `${tl}0`, true, 'x', ` ${tl}`]; ok('時間戳有一點不對：當成沒有時間，不給收盤資格', BADT.every(t => { const g = F({ tlong: t }); return g.t === null && !g.fin; }), BADT.map(t => F({ tlong: t })));
    ok('日期時刻寫錯（2/30、25 點、多字）：當成沒有時間', [['20260230', '13:30:00'], ['20261222', '25:00:00'], ['20261222', '13:30:00x'], ['2026122', '13:30:00'], [['20261222'], '13:30:00']].every(([d, t]) => F({ ...T('13:30'), d, t }).t === null));
    ok('正例：時間戳和日期時刻都有，用比較早的；只有其中一個也可以', F({ ...T('13:30'), d: '20261222', t: '13:29:00' }).t === at('13:29') && F({ ...T('13:30'), d: '20261222', t: '-' }).t === tl && F({ tlong: '', d: '20261222', t: '13:30:00' }).fin);
    E = mk({ orders: orders({ stop: 95, stopBy: 'close' }), ref: ref(100) }); E.rows = Q(94, 100, { z: '94abc', h: '100', l: '96', ...T('13:30') }); await ow(E, '13:36'); ok('掛單表：看不懂的收盤價跌破停損，寫待核、不叫賣', E.sent.some(t => /待核/.test(t)) && !E.sent.some(t => ACT.test(t) || /🔴/.test(t)), E.sent);
    E = mk(book({})); E.rows = Q(85, 100, { z: '85abc', b: '85x_84_', ...T('13:21') }); await intra(E, '13:21'); ok('波段盤中：成交價和買價都看不懂，不叫賣', !E.sent.some(t => ACT.test(t)), E.sent);
    // 收盤總結遇到延後收盤
    E = mk({ orders: orders({ stop: 95, stopBy: 'close' }) }); E.rows = Q(96, 100, { h: '100', l: '96', ...T('13:24') }); await ow(E, '13:32'); const s0 = E.sent.length; E.rows = Q(94, 100, { h: '100', l: '94', ...T('13:33') }); await ow(E, '13:34'); ok('延後收盤：13:32 先等，13:33 收盤價出來才寫（跌破照樣講）', s0 === 0 && E.sent.length === 1 && /收 94/.test(E.sent[0]) && /🔴 收盤 < 停損 95/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders([{ stop: 95 }, { code: '9998', name: '測試乙', stop: 50, stopBy: 'close' }]) }); E.rows = [...Q('-', 100, { v: '0', h: '-', l: '-' }), { ...Q(49, 52)[1], c: '9998', h: '52', l: '49', ...T('13:30') }]; await ow(E, '13:33'); const s1 = E.sent.length; await ow(E, '13:36'); ok('整天零成交要等 13:35 之後才說；另一檔真的跌破照樣列出', s1 === 0 && E.sent.length === 1 && /今天整天沒有成交/.test(E.sent[0]) && /🔴 收盤 < 停損 50/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95 }) }); E.rows = Q('-', 100, { v: '0', h: '101', l: '99' }); await ow(E, '13:36'); ok('成交量寫 0、卻有最高最低價：不能說零成交', /收盤價待核/.test(E.sent[0]) && !/整天沒有成交/.test(E.sent[0]), E.sent);
    // 停牌名單
    const H = o => ({ Code: '9999', Name: 'x', TradingHaltDate: '1151220', TradingHaltTime: '0900', TradingResumptionDate: '', TradingResumptionTime: '', ...o });
    ok('停牌名單：還沒恢復的算停牌', W.haltCodes([H()], D).length === 1 && W.haltCodes([H({ TradingHaltDate: '20261220' })], D).length === 1);
    ok('今天恢復的、還沒開始的、今天盤中才停的：都不算整天停牌', !W.haltCodes([H({ TradingResumptionDate: '1151222' }), H({ TradingHaltDate: '1151223' }), H({ TradingHaltDate: '1151222', TradingHaltTime: '10:30:00' }), H({ TradingHaltDate: 'abc' }), H({ TradingResumptionDate: '不明' })], D).length);
    E = mk(); E.up = () => new Response(JSON.stringify([H()])); await go(E, at('08:40'), () => W.haltFetch(E.env, at('08:40'))); ok('抓得到就存', E.kv.halts.tse.join() === '9999' && E.kv.halts.day === D, E.kv.halts);
    E = mk(); E.up = () => new Response('{"a":1}'); let err = ''; await go(E, at('08:40'), () => W.haltFetch(E.env, at('08:40'))).catch(e => { err = e.message; }); ok('格式變了：不存，當成不知道', /格式/.test(err) && !E.kv.halts, err);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100), halts: { day: D, tse: ['9999'] } }); E.rows = Q('-', 100, { v: '-', h: '-', l: '-' }); await ow(E, '13:21'); ok('掛單表裡的股票停牌：單獨講停牌，不寫成行情待核', E.sent.length === 1 && /⏸/.test(E.sent[0]) && !/行情待核/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100) }); E.rows = Q('-', 100, { v: '-', h: '-', l: '-' }); await ow(E, '13:21'); ok('沒有停牌公告、也沒有行情：待核，不寫成停牌', E.sent.length === 1 && /行情待核/.test(E.sent[0]) && !/⏸/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95 }), ref: ref(100) }); E.rows = Q('-', 100, { v: '0', h: '-', l: '-' }); await ow(E, '13:55'); ok('確認整天零成交：總結寫沒有成交，不當成跌破', E.sent.some(t => /今天整天沒有成交，不判斷停損/.test(t)) && !E.sent.some(t => /🔴/.test(t)), E.sent);
  });

  await sec('掛單表過期、長假', async () => {
    const OLD = o => orders({ b1: 104, stop: 95 }, { date: '2026-12-16', set: '2026-12-16T06:00:00.000Z', ...o });
    E = mk({ orders: OLD(), ref: ref(100, PREV, ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', PREV]) }); E.rows = Q(104, 100, { h: '105', l: '99', ...T('09:05') }); await ow(E, '09:05'); await ow(E, '10:05');
    ok('過期：講一次，寫幾天、幾天有開盤，不再照舊價位叫賣', E.sent.length === 1 && /掛單表過期/.test(E.sent[0]) && /過了 6 天/.test(E.sent[0]) && /3 天開盤/.test(E.sent[0]) && !ACT.test(E.sent[0]), E.sent);
    E = mk({ orders: OLD(), ref: ref(100) }); E.rows = Q(90, 100, { h: '99', l: '90', ...T('10:05') }); await ow(E, '10:05'); await ow(E, '10:06'); ok('過期、而且現價低於舊停損：另外請核對一次', E.sent.length === 2 && E.sent.some(t => /低於過期掛單表的停損價 95/.test(t)) && !E.sent.some(t => ACT.test(t)), E.sent);
    // 長假：表是假期前最後一天的，日曆 11 天、中間沒有開盤
    E = mk({ orders: OLD({ date: '2026-12-11' }), ref: ref(100, '2026-12-11', ['2026-12-10', '2026-12-11']) }); E.rows = Q(100, 100, T('09:05')); await ow(E, '09:05'); ok('長假後第一天：日曆天數和開盤天數分開寫', /過了 11 天，中間有 0 天開盤/.test(E.sent[0] || '') && /上一次看到開盤是 12\/11/.test(E.sent[0]), E.sent);
    E = mk({ orders: OLD() }); E.rows = []; await ow(E, '09:05'); await ow(E, '13:29'); ok('過期、今天沒有看到開盤：不吵', !E.sent.length, E.sent);
    E = mk({ orders: OLD({ date: '2026-11-20' }) }); E.rows = Q(100, 100, T('09:05')); await ow(E, '09:05'); await ow(E, '09:06'); await ow(E, '09:05', NEXT); ok('過期超過兩週：講一次，隔天不再講（細節在 test-today.js）', E.sent.length === 1, E.sent);
    E = mk({ orders: orders({ stop: 95 }, { date: '2026-12-18' }), ref: ref(100) }); E.rows = Q(100, 100, T('09:05')); await ow(E, '09:05'); ok('4 天以內（中間隔週末）：照常，不說過期', !E.sent.length, E.sent);
  });

  await sec('A3 名單不完整', async () => {
    const mkt = { close: 30000, upper: 31000, lower: 29000, trend: 1 }, c = { code: '8888', name: '候選甲', mkt: 'tse', close: 50, rsi2: 10, rs60: 30, A: 2, ttLower: 40, limit: 51.5, stop: 46.5, riskPct: 9.7 };
    const cov = (a = [500, 498, 495], b = [360, 358, 355]) => ({ tse: { want: a[0], fetched: a[1], fresh: a[2] }, otc: { want: b[0], fetched: b[1], fresh: b[2] } }), MK = (a = {}, b = {}) => ({ tse: { n: 1000, date: D, ...a }, otc: { n: 800, date: D, ...b } }), full = (m, c) => Object.fromEntries(['tse', 'otc'].map(k => { const e = ((c || {})[k] || {}).want; return [k, m[k].err ? m[k] : { dup: 0, bad: 0, blank: 0, elig: e, lowVol: m[k].n - e, lowPx: 0, odd: 0, ...m[k] }]; })), G = (m, c = cov()) => scan.gapsOf(full(m, c), D, c);
    ok('正例：兩邊都是當天、數量夠：沒有缺口', !G(MK()).length, G(MK()));
    ok('上櫃整個抓不到（HTTP 502）：寫出是哪一個市場', G(MK({}, { n: 0, err: 'Error HTTP 502' })).join() === '上櫃清單抓不到，整個上櫃都沒算進去', G(MK({}, { n: 0, err: 'x' })));
    ok('54 的反例：兩邊清單都是舊日期', G(MK({ n: 700, date: PREV }, { n: 600, date: PREV })).length === 2 && /上市清單是 12\/21 的，不是 12\/22/.test(G(MK({ date: PREV })).join()));
    ok('清單沒有日期、日期混在一起、代號重複：都待核', [MK({ date: '' }), MK({ date: undefined }), MK({}, { dup: 3 })].every(m => G(m).length === 1));
    ok('94.6% 不會被四捨五入成 95%，89.5% 不會變成 90%', G(MK(), cov([1000, 946, 946])).length === 1 && G(MK(), cov([1000, 1000, 895])).length === 1 && !G(MK(), cov([1000, 950, 855])).length);
    ok('上櫃缺一半、合起來看還有 95%：照樣抓得到', /上櫃 40 檔裡只抓到 20 檔/.test(G(MK(), cov([960, 960, 960], [40, 20, 20])).join()), G(MK(), cov([960, 960, 960], [40, 20, 20])));
    ok('分母是 0、缺數字、對不起來：不能算完整', [cov([0, 0, 0]), { tse: cov().tse }, cov([10, 20, 5]), 1000].every(c => G(MK(), c).length), 1);
    // 56-B2-3：上市 700 檔卻說要算 999 檔、上櫃只算 1 檔、沒有檢查重複，以前回傳「沒有缺口」
    const X = cov([999, 999, 999], [1, 1, 1]), raw = { tse: { n: 700, date: D }, otc: { n: 600, date: D } };
    ok('56 的反例：兩個市場都要列出對不起來', (r => r.some(x => /上市要算的檔數跟清單對不起來/.test(x)) && r.some(x => /上櫃要算的檔數跟清單對不起來/.test(x)) && r.filter(x => /沒有檢查過有沒有重複/.test(x)).length === 2)(scan.gapsOf(raw, D, X)), scan.gapsOf(raw, D, X));
    ok('一邊正常不能蓋掉另一邊：上市完整，上櫃少算照樣列出', (r => r.length === 1 && /^上櫃要算/.test(r[0]))(G({ tse: { n: 1000, date: D }, otc: { n: 800, date: D, elig: 300, lowVol: 500, lowPx: 0, odd: 0 } }, cov(undefined, [1, 1, 1]))));
    ok('分類加起來不等於不重複檔數、缺一類、檔數不是整數：都不算完整', [{ elig: 500, lowVol: 499, lowPx: 0, odd: 0 }, { elig: undefined }, { odd: null }, { elig: 500.5, lowVol: 499.5 }, { elig: -1, lowVol: 1001 }].every(o => G(MK(o)).length));
    ok('要算的檔數真的很少，但清單逐檔分類對得起來：算完整', !G(MK({}, { elig: 1, lowVol: 799, lowPx: 0, odd: 0 }), cov(undefined, [1, 1, 1])).length);
    ok('核心名單和持股讓要算的檔數比篩選的多一點：正常', !G(MK({ elig: 480, lowVol: 520, lowPx: 0, odd: 0 })).length);
    // 兩個市場分開抓：一邊壞掉，另一邊照樣有，而且記得是哪邊壞
    const T0 = globalThis.fetch, st = globalThis.setTimeout, L0 = console.log; globalThis.setTimeout = (f, ms, ...a) => st(f, 1, ...a); console.log = () => {};
    globalThis.fetch = async u => (/tpex/.test(decodeURIComponent(u)) ? new Response('', { status: 502 }) : new Response(JSON.stringify(Array.from({ length: 901 }, (_, i) => ({ Code: String(1101 + Math.min(i, 899)), Date: '1151222', Name: '甲', TradeVolume: '500000', TradeValue: '10000000', OpeningPrice: '20', HighestPrice: '20', LowestPrice: '20', ClosingPrice: '20' })))));
    const u = await scan.universe(); globalThis.fetch = T0; globalThis.setTimeout = st; console.log = L0; ok('缺整個市場：剩下的照算，但標記上櫃失敗', u.list.size === 900 && u.mk.tse.n === 900 && u.mk.tse.dup === 1 && u.mk.tse.date === D && u.mk.otc.err, u.mk);
    const uni = async V => { globalThis.fetch = async u => new Response(JSON.stringify(/tpex/.test(decodeURIComponent(u)) ? [] : V.map((v, i) => { const q = parseFloat(String(v).replace(/,/g, '')) || 0, p = q ? '20' : ''; return { Code: String(1101 + i), Date: '1151222', Name: '甲', TradeVolume: v, TradeValue: String(q * 20), OpeningPrice: p, HighestPrice: p, LowestPrice: p, ClosingPrice: p }; }))); console.log = () => {}; const u = await scan.universe(); globalThis.fetch = T0; console.log = L0; return u; };
    // 58-B2-3：同一個代號一列是文字、一列是數字，以前算成兩檔
    const lists = async (A, B) => { globalThis.fetch = async u => new Response(JSON.stringify(/tpex/.test(decodeURIComponent(u)) ? B : A)); console.log = () => {}; const u = await scan.universe(); globalThis.fetch = T0; console.log = L0; const c = Object.fromEntries(['tse', 'otc'].map(k => [k, { want: u.mk[k].n, fetched: u.mk[k].n, fresh: u.mk[k].n }])); return { u, g: scan.gapsOf(u.mk, D, c) }; };
    const TA = (n = 700) => Array.from({ length: n }, (_, i) => ({ Code: String(1101 + i), Date: '1151222', Name: '甲', TradeVolume: '310000', TradeValue: '18600000', OpeningPrice: '60', HighestPrice: '61', LowestPrice: '59', ClosingPrice: '60' })), OA = (n = 600) => Array.from({ length: n }, (_, i) => ({ SecuritiesCompanyCode: String(5001 + i), Date: '1151222', CompanyName: '乙', Open: '60', High: '61', Low: '59', Close: '60', TradingShares: '310000', TransactionAmount: '18600000' }));
    const ZERO = { TradeVolume: '0', TradeValue: '0', OpeningPrice: '', HighestPrice: '', LowestPrice: '', ClosingPrice: '' };
    let y = await lists(TA(), OA()); ok('正例：上市 700、上櫃 600，代號都是文字、不重複：完整', !y.g.length && y.u.list.size === 1300, y.g);
    let a1 = TA(); a1[1] = { ...a1[1], Code: 1101 }; y = await lists(a1, OA()); ok('58 的反例：第二列換成同代號的數字 → 699 檔、重複 1、代號寫法異常 1，不算完整', y.u.mk.tse.n === 699 && y.u.mk.tse.dup === 1 && y.u.mk.tse.bad === 1 && y.g.length === 3 && y.g.every(t => /上市/.test(t)), [y.u.mk.tse, y.g]);
    a1 = TA(720); a1[1] = { ...a1[1], Code: '1101', ...ZERO }; y = await lists(a1, OA()); ok('重複而且兩列不一樣：成交量當成不知道，不能證明整天零成交', y.u.vol.get('1101').v === undefined && y.g.some(t => /重複/.test(t)), y.u.vol.get('1101'));
    a1 = TA(720); Object.assign(a1[0], ZERO); a1[1] = { ...a1[0] }; y = await lists(a1, OA()); ok('重複的兩列都寫 0：一樣不能當零成交證明', y.u.vol.get('1101').v === undefined);
    const odd1 = []; for (const [k, v] of [['前後空白', ' 1101 '], ['陣列', ['1101']], ['沒有代號', undefined], ['小數', 1101.5]]) { a1 = TA(720); a1[0].Code = v; y = await lists(a1, OA()); if (y.u.mk.tse.bad !== 1 || !y.g.some(t => /代號寫法不對/.test(t))) odd1.push([k, y.u.mk.tse]); } ok('代號寫法不對（空白、陣列、沒有、小數）：記成異常，不算完整', !odd1.length, odd1);
    let b1 = OA(620); b1[0].SecuritiesCompanyCode = '1101'; y = await lists(TA(720), b1); ok('同一個代號上市、上櫃都有：記成重複，成交量不知道', y.g.some(t => /上櫃清單有 1 列重複/.test(t)) && y.u.vol.get('1101').v === undefined, y.g);
    a1 = TA(720); a1.push({ ...a1[0], Code: '0050' }, { ...a1[0], Code: '00632R' }); y = await lists(a1, OA()); ok('正例：ETF 不是普通股，不算也不算異常', !y.g.length && y.u.mk.tse.n === 720, y.g);
    // 證交所對整天沒成交的股票，整列留空白（12/22～24 的存檔每天 1～3 檔）
    const BL = { TradeVolume: '', TradeValue: '', OpeningPrice: '', HighestPrice: '', LowestPrice: '', ClosingPrice: '' }, blankN = (n, o = {}) => { const a = TA(720); for (let i = 0; i < n; i++) a[i] = { ...a[i], ...BL, ...o }; return a; };
    y = await lists(blankN(3), OA()); ok('上市有 3 檔整列空白（證交所平常的寫法）：另外計一類，不擋完整', !y.g.length && y.u.mk.tse.blank === 3 && y.u.mk.tse.odd === 0 && y.u.mk.tse.elig === 717, [y.u.mk.tse, y.g]);
    ok('整列空白不當成零成交的證明，成交量還是不知道', y.u.vol.get('1101').v === undefined && y.u.vol.get('1101').date === D, y.u.vol.get('1101'));
    y = await lists(blankN(8), OA()); ok('空白超過 1%：可能還沒公布完，待核', y.g.length === 1 && /整列空白/.test(y.g[0]), y.g); y = await lists(blankN(7), OA()); ok('空白剛好在 1% 以內：不擋', !y.g.length, y.g);
    const part = []; for (const o of [{ TradeVolume: '1000' }, { ClosingPrice: '60' }, { HighestPrice: '61' }, { TradeValue: '5' }, { OpeningPrice: undefined }, { LowestPrice: null }]) { y = await lists(blankN(1, o), OA()); if (y.u.mk.tse.blank || y.u.mk.tse.odd !== 1 || y.u.vol.get('1101').v !== undefined || !y.g.some(t => /缺漏或互相矛盾/.test(t))) part.push([o, y.u.mk.tse]); } ok('只空一部分、或少了欄位：不算整列空白，那一檔的量不知道，整份清單也待核', !part.length, part);
    b1 = OA(620); b1[0] = { ...b1[0], TradingShares: '', Close: '' }; y = await lists(TA(720), b1); ok('上櫃沒看過空白的寫法（它寫 0）：照樣算看不懂', y.g.some(t => /上櫃清單有 1 檔的成交資料缺漏或互相矛盾/.test(t)), y.g);
    // 60-B2-1：先看整列對不對得起來，再決定成交量能不能用。逐檔看量、分類、缺口、有沒有入選，再看持倉會不會因此跳過一天
    const OZ = { TradingShares: '0', TransactionAmount: '0', Open: '---', High: '---', Low: '---', Close: '---' }, OB = { TradingShares: '', TransactionAmount: '', Open: '', High: '', Low: '', Close: '' };
    const one = async (k, o, del) => { const a = TA(720), b = OA(620), r = k === 'tse' ? a[0] : b[0]; Object.assign(r, o); if (del) delete r[del]; const z = await lists(a, b), c = k === 'tse' ? '1101' : '5001'; return { v: z.u.vol.get(c).v, m: z.u.mk[k], other: z.u.mk[k === 'tse' ? 'otc' : 'tse'], in: z.u.list.has(c), g: z.g.filter(t => /缺漏或互相矛盾/.test(t)).length, all: z.g.length }; };
    const bdays = []; for (let t = Date.parse('2026-10-01T09:00:00+08:00'); t <= Date.parse('2026-12-22T09:00:00+08:00'); t += DAY) if (![0, 6].includes(new Date(t + 8 * 3600e3).getUTCDay())) bdays.push(t);
    const zb = bdays.map((t, i) => ({ t, o: 100, h: 102, l: 98, c: 100, raw: 100, val: 1e8, idle: i === bdays.length - 1 })); zb.idleDays = [bdays[bdays.length - 1]]; zb.splits = [];
    const hold = (v, B0 = zb, o = {}) => scan.updatePos({ id: 'a', code: '1101', date: '2026-10-01', price: 100, shares: 10, A: 4, adj: 1, sf: 1, stop: 90, initStop: 90, hiClose: 102, lastDate: '2026-12-21', days: 57, ...o }, B0, bdays, false, v);
    const wrong = [], bad60 = [['上市 只空成交股數', 'tse', { TradeVolume: '' }], ['上市 只空成交金額', 'tse', { TradeValue: '' }], ['上市 只空開盤', 'tse', { OpeningPrice: '' }], ['上市 只空最高', 'tse', { HighestPrice: '' }], ['上市 只空最低', 'tse', { LowestPrice: '' }], ['上市 只空收盤', 'tse', { ClosingPrice: '' }],
      ['上市 少了開盤', 'tse', {}, 'OpeningPrice'], ['上市 少了最高', 'tse', {}, 'HighestPrice'], ['上市 少了金額', 'tse', {}, 'TradeValue'], ['上市 收盤是陣列', 'tse', { ClosingPrice: ['60'] }], ['上市 最低寫 0', 'tse', { LowestPrice: '0' }],
      ['60 的反例：0 股卻有金額 123 和價格', 'tse', { TradeVolume: '0', TradeValue: '123', OpeningPrice: '60', HighestPrice: '55', LowestPrice: '59', ClosingPrice: '' }], ['0 股卻有金額', 'tse', { ...ZERO, TradeValue: '123' }], ['0 股 0 元卻有價', 'tse', { TradeVolume: '0', TradeValue: '0' }], ['0 股 0 元只有收盤價', 'tse', { ...ZERO, ClosingPrice: '60' }], ['0 股、金額空白', 'tse', { ...ZERO, TradeValue: '' }], ['0 股、少了最高', 'tse', ZERO, 'HighestPrice'],
      ['有股數、金額 0', 'tse', { TradeValue: '0' }], ['金額跟價格差太多（太小）', 'tse', { TradeValue: '1' }], ['金額跟價格差太多（太大）', 'tse', { TradeValue: '186000000' }], ['最高比開盤低', 'tse', { HighestPrice: '59.5' }], ['最低比收盤高', 'tse', { LowestPrice: '60.5' }], ['量很大卻整列沒有價', 'tse', { OpeningPrice: '', HighestPrice: '', LowestPrice: '', ClosingPrice: '' }], ['量很少又少一個價', 'tse', { TradeVolume: '5000', TradeValue: '300000', OpeningPrice: '' }],
      ['上櫃 0 股卻有金額', 'otc', { ...OZ, TransactionAmount: '9' }], ['上櫃 只空開盤', 'otc', { Open: '' }], ['上櫃 少了金額', 'otc', {}, 'TransactionAmount'], ['上櫃 六欄全空', 'otc', OB],
      ['平均價超過上界 2 元', 'tse', { OpeningPrice: '60', HighestPrice: '60', LowestPrice: '60', TradeValue: '23250002' }], ['平均價低於下界 2 元', 'tse', { OpeningPrice: '60', HighestPrice: '60', LowestPrice: '60', TradeValue: '14879998' }], ['沒有價、299,999 股卻只有 1 元', 'tse', { ...ZERO, TradeVolume: '299999', TradeValue: '1' }], ['沒有價、1 股卻有 9 億多元', 'tse', { ...ZERO, TradeVolume: '1', TradeValue: '999999999' }], ['金額有小數', 'tse', { ...ZERO, TradeVolume: '1', TradeValue: '0.001' }],
      ['金額是 320 個 9', 'tse', { ...ZERO, TradeVolume: '1', TradeValue: '9'.repeat(320) }], ['有價、金額是 320 個 9', 'otc', { TransactionAmount: '9'.repeat(320) }], ['股數是 320 個 9', 'otc', { ...OZ, TradingShares: '9'.repeat(320), TransactionAmount: '9'.repeat(320) }], ['股數超過能精確計算的整數', 'tse', { TradeVolume: '9007199254740993', TradeValue: '9007199254740993' }], ['最高價是 320 個 9', 'tse', { HighestPrice: '9'.repeat(320) }], ['沒有價、30 萬股', 'otc', { ...OZ, TradingShares: '300000', TransactionAmount: '18000000' }]];
    for (const [n, k, o, del] of bad60) { const r = await one(k, o, del); if (r.v !== undefined || r.m.odd !== 1 || r.m.blank || r.in || r.g !== 1 || r.all !== 1 || r.other.odd || hold(r.v).chk !== 'data') wrong.push([n, r]); }
    ok(`缺漏或互相矛盾 ${bad60.length} 種：那一檔的量不知道、不入選、整份清單待核，持倉不會因此跳過一天`, !wrong.length, wrong);
    const good60 = [['上市零成交', 'tse', ZERO, false, 'lowVol'], ['上櫃零成交', 'otc', OZ, false, 'lowVol'], ['上市低量', 'tse', { TradeVolume: '5000', TradeValue: '300000' }, true, 'lowVol'], ['上市有量、沒有價（待辨）', 'tse', { ...ZERO, TradeVolume: '439', TradeValue: '26340' }, undefined, 'lowVol'], ['上櫃有量、沒有價（待辨）', 'otc', { ...OZ, TradingShares: '2083', TransactionAmount: '124980' }, undefined, 'lowVol'], ['平均價剛好在下界 48', 'tse', { OpeningPrice: '60', HighestPrice: '60', LowestPrice: '60', TradeValue: '14880000' }, true, 'elig'], ['平均價剛好在上界 75', 'tse', { OpeningPrice: '60', HighestPrice: '60', LowestPrice: '60', TradeValue: '23250000' }, true, 'elig'], ['沒有價、每股 0.01 元', 'tse', { ...ZERO, TradeVolume: '100', TradeValue: '1' }, undefined, 'lowVol'], ['平均價略低於最低價', 'tse', { TradeValue: '17000000' }, true, 'elig'], ['股價不到 10 元', 'tse', { TradeValue: '2790000', OpeningPrice: '9', HighestPrice: '9', LowestPrice: '9', ClosingPrice: '9' }, true, 'lowPx'], ['千分位逗號', 'tse', { TradeVolume: '310,000', TradeValue: '18,600,000' }, true, 'elig']]; wrong.length = 0;
    for (const [n, k, o, v, cls] of good60) { const r = await one(k, o), N0 = k === 'tse' ? 720 : 620; if (r.v !== v || r.m.odd || r.all || r.in !== (cls === 'elig') || r.m[cls] !== (cls === 'elig' ? N0 : 1)) wrong.push([n, r]); }
    ok(`正例 ${good60.length} 種（零成交、低量、只有零股、低價）：照常，不擋完整`, !wrong.length, wrong);
    ok('正例：明確零成交的那天不算進 60 天，也不用核對', (h => !h.chk && h.zero && h.days === 58 && h.skip === 1)(hold(false)), hold(false));
    // 62-B2-1：兩邊的資料反過來矛盾也要擋。買日提前到 9/30，前一次 59 天，今天剛好是第 60 天
    // 64-B2-1：先看原來的文字，再轉成數字。上市、上櫃各自用整份清單跑，再看持倉
    const TINY = '0.' + '0'.repeat(330) + '1', two = [], keys = k => (k === 'tse' ? ['TradeVolume', 'TradeValue', ['OpeningPrice', 'HighestPrice', 'LowestPrice', 'ClosingPrice']] : ['TradingShares', 'TransactionAmount', ['Open', 'High', 'Low', 'Close']]);
    const txt = async (k, q, a, px) => { const [v, t, P] = keys(k); return one(k, { [v]: q, [t]: a, ...Object.fromEntries(P.map(p => [p, px || (k === 'tse' ? '' : '---')])) }); };
    const bad64 = [['股數少一點點就 30 萬', '299999.99999999999', '18000000', '60'], ['金額多一點點', '310000', '18600000.0000000001', '60'], ['股數極小、沒有價', TINY, '0'], ['金額極小、沒有價', '0', TINY], ['股數有小數', '310000.5', '18600000', '60'], ['千分位錯位', '31,0000', '18600000', '60'], ['千分位前面是 0', '0,310,000', '18600000', '60'], ['多餘的前導 0', '0310000', '18600000', '60'], ['價格少一點點就 10 元', '310000', '3100000', '9.' + '9'.repeat(20)], ['超過能精確計算的範圍，小數全是 0', '9007199254740993.0', '18600000', '60'], ['小數點後面沒有數字', '310000.', '18600000', '60'], ['直接給數字，但不是整數', 310000.5, 18600000, '60']];
    for (const k of ['tse', 'otc']) for (const [n, q, a, px] of bad64) { const r = await txt(k, q, a, px); if (r.v !== undefined || r.in || r.m.odd !== 1 || r.g !== 1 || hold(r.v).chk !== 'data') two.push([k, n, r]); }
    ok(`數字寫法 ${bad64.length} 種 × 兩個市場：量不知道、不入選、有缺口，不能證明零成交`, !two.length, two); two.length = 0;
    const good64 = [['剛好 30 萬股', '300000', '18000000', '60', true, true], ['少一股', '299999', '17999940', '60', true, false], ['小數全是 0', '310,000.00', '18,600,000.0', '60.00', true, true], ['零寫成 0.00', '0.00', '0.000', '', false, false], ['下界', '310000', '14880000', '60', true, true], ['上界', '310000', '23250000', '60', true, true], ['價格四位小數', '310000', '18600000', '60.1234', true, true], ['直接給整數', 310000, 18600000, '60', true, true]];
    for (const k of ['tse', 'otc']) for (const [n, q, a, px, v, inn] of good64) { const r = await txt(k, q, a, px); if (r.v !== v || r.in !== inn || r.m.odd || r.all) two.push([k, n, r]); }
    ok(`正例 ${good64.length} 種 × 兩個市場：照常，沒有缺口`, !two.length, two);
    const allBars = zb.map(b => ({ ...b, idle: false })), b60 = L => { const t = bdays[0] - DAY, a = [{ ...allBars[0], t, idle: false }, ...L]; a.idleDays = L === allBars ? [] : zb.idleDays; a.splits = []; return a; }, o60 = { date: '2026-09-30', days: 59, expireTomorrow: true }, h60 = (v, L) => scan.updatePos({ id: 'a', code: '1101', price: 100, shares: 10, A: 4, adj: 1, sf: 1, stop: 90, initStop: 90, hiClose: 102, lastDate: '2026-12-21', ...o60 }, b60(L), [bdays[0] - DAY, ...bdays], false, v);
    let q = h60(false, zb); ok('交易所零、日線零：59 天、跳過 1 天、沒有到期', !q.chk && q.days === 59 && q.skip === 1 && !q.expire && q.expireTomorrow, q);
    q = h60(true, allBars); ok('交易所有量、日線有量：第 60 天', !q.chk && q.days === 60 && q.expire, q);
    q = h60(undefined, allBars); ok('交易所不知道、日線有量：照日線算（清單自己會標待核）', !q.chk && q.days === 60, q);
    const cf = [h60(false, allBars), h60(true, zb), h60(undefined, zb)]; ok('交易所零日線有量、交易所有量日線零、日線零交易所不知道：都先核對，不給天數、到期、跌破', cf.every(x => x.chk === 'data' && !('days' in x) && !('expire' in x) && !('broke' in x) && !('stop' in x)) && /交易所的清單說今天沒有成交，日線卻有/.test(cf[0].err), cf);
    const bl = async n => { const a = TA(700); for (let i = 0; i < n; i++) Object.assign(a[i], BL); const z = await lists(a, OA(600)); return [z.g.length, z.u.mk.tse.blank, [...Array(n).keys()].every(i => z.u.vol.get(String(1101 + i)).v === undefined)]; };
    ok('六欄全空 7／700 不擋、8／700 待核，兩種的量都不知道', (await bl(7)).join() === '0,7,true' && (await bl(8)).join() === '1,8,true');
    ok('舊格式的掃描結果沒有寫幾檔空白：不能確認', G({ tse: { ...MK().tse, dup: 0, bad: 0, elig: 500, lowVol: 500, lowPx: 0, odd: 0, blank: undefined }, otc: MK().otc }).length > 0);
    a1 = TA(720); a1[0].Date = '1151222x'; y = await lists(a1, OA()); ok('有一列日期多了字：整個市場日期待核', y.g.some(t => /沒有寫清楚是哪一天/.test(t)), y.g);
    const u2 = await uni([[0], [500000], true, null, '', '1,00', '-5', '1e6', '100.5', '0', 0, '500,000', ' 500000 ', '299999']), V = i => u2.vol.get(String(1101 + i)).v;
    ok('成交量寫成陣列、布林、空白、錯的千分位、小數：不知道，不會變成整天零成交', [0, 1, 2, 3, 4, 5, 6, 7, 8].every(i => V(i) === undefined) && u2.mk.tse.odd === 9, u2.mk);
    ok('正例：0、500,000 照常；每一檔都歸到一類', V(9) === false && V(10) === false && V(11) === true && V(12) === true && u2.mk.tse.elig === 2 && u2.mk.tse.lowVol === 3 && u2.list.size === 2, u2.mk);
    const body = more => ({ v: 1, date: D, made: `${D}T06:50:00.000Z`, buyOk: true, cands: [c], nearMiss: [], hold: [], universe: { fresh: 542, want: 542 }, market: mkt, posRead: true, positions: [{ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 85, lastDate: D, days: 11, skip: 0, unk: 0, expire: false, expireTomorrow: false, pnlPct: -15 }], ...more });
    const ing = async (more, env) => { E = mk(book({}), env); await call(E, '/swing/ingest', { body: body(more) }); return E.sent[0] || ''; };
    let t = await ing({}, { NEW_BUYS: '解除限制' }); ok('正例：名單完整、已解除限制，買進名單照出', /候選甲/.test(t), t);
    t = await ing({ partial: ['上櫃清單抓不到，整個上櫃都沒算進去'] }, { NEW_BUYS: '解除限制' }); ok('名單不完整：不列買進名單，改成警告；確定的跌破照樣講', !/候選甲|可以買/.test(t) && /名單不完整：上櫃/.test(t) && /明天要賣/.test(t) && /停損線 90/.test(t), t);
    const s = (await call(E, '/swing/state')).j; ok('網頁拿到的名單也沒有限價和股數', s.scan.buyOk === false && s.scan.cands[0].limit === null && s.scan.partial.length === 1, s.scan);
    t = await ing({ partial: ['x'] }); ok('不開新倉時：也會講不完整', /名單不完整/.test(t) && !/候選甲/.test(t), t);
    E = mk(book({}, {}), { NEW_BUYS: '解除限制' }); E.kv.swing.scan = body({ date: PREV, partial: ['x'] }); E.up = () => new Response('{}', { status: 500 });
    const M2 = await load(['swingMorning']); await go(E, at('08:35'), () => M2.swingMorning(E.env, at('08:35'))); ok('隔天開盤前：不完整的名單不會變成買單', !E.sent.some(x => /候選甲/.test(x)), E.sent);
  });

  await sec('A3 雷達缺燈', async () => {
    const all = Object.keys(RU.W), L = miss => all.filter(k => !miss.includes(k)).map(k => ({ k, name: k, g: '資金', v: 0, w: RU.W[k], why: 'x' }));
    ok('每盞燈都有名稱', all.every(k => RU.LIGHTS[k]) && Object.keys(RU.LIGHTS).length === all.length);
    let c = RU.coverOf(L([])); ok('都有資料：17 盞、不缺', c.n === 17 && c.total === 17 && !c.miss.length && !c.weak, c);
    c = RU.coverOf(L(['yield', 'kbar'])); ok('缺兩盞小的：列出是哪兩盞，寫最多差 1 分，還可以下結論', c.n === 15 && c.miss.map(x => x.name).join() === '美債 10 年殖利率,紅 K / 黑 K 家數' && c.missW === 1 && !c.weak, c);
    c = RU.coverOf(L(['trend'])); ok('缺大盤趨勢：不下結論', c.weak && c.miss[0].key, c);
    c = RU.coverOf(L(['usd', 'twd', 'sox', 'rotation'])); ok('缺四盞一般的（美股整批沒有）：分量超過兩成，不下結論', c.weak && !c.miss.some(x => x.key), c);
    const days = Array.from({ length: 70 }, (_, i) => ({ date: new Date(Date.parse('2026-09-01') + i * DAY).toISOString().slice(0, 10), twii: 30000, foreign: 1, value: 3000 })), bar = (N, last) => Array.from({ length: N }, (_, i) => ({ d: new Date(Date.parse(last) - (N - 1 - i) * DAY).toISOString().slice(0, 10), o: 100, h: 101, l: 99, c: 100 })), end = days[69].date;
    const ev = usd => RU.evaluate(days, 69, RU.prep({ TWII: bar(70, end), DXY: bar(70, usd) }), 'eve'); ok('美元資料停在兩週前：當作缺，不拿舊值算', ev(end).lights.some(x => x.k === 'usd') && !ev(new Date(Date.parse(end) - 14 * DAY).toISOString().slice(0, 10)).lights.some(x => x.k === 'usd'));
    const e = m => { const cover = RU.coverOf(L(m)); return { cover, state: { lvl: 'red', icon: '🔴', label: '防守', mult: 0 }, lights: [], tt: { trend: 1 }, score: -4 }; }, prev = { cover: RU.coverOf(L([])), state: { lvl: 'green', icon: '🟢', label: '進攻' } };
    ok('因為缺燈造成的燈號不同：不寫成「燈號變化」', !RUN.decide(e(['yield']), null, prev).change && RUN.decide(e([]), null, prev).change);
    const pv = m => ({ cover: m && RU.coverOf(L(m)), state: { lvl: 'green', icon: '🟢', label: '進攻' } });
    ok('上次缺燈、這次補齊：不寫成市場變化；兩次都缺同一盞才能比', !RUN.decide(e([]), null, pv(['yield'])).change && !RUN.decide(e([]), null, pv(['trend'])).change && !!RUN.decide(e(['yield']), null, pv(['yield'])).change);
    ok('上次是舊格式、不知道缺不缺：不寫燈號變化', !RUN.decide(e([]), null, pv(null)).change);
    const weak = RUN.decide(e(['trend']), null, prev); ok('資料不足：結論和處理帳做法都不跟著燈號走', /先照原本的停損/.test(weak.head) && /不照燈號/.test(weak.A.hold), weak);
    const rep = async m => { E = mk({ swing: { positions: [], closed: [] } }); const x = e(m); return go(E, at('21:45'), () => W.radarReport(E.env, { v: 1, mode: 'eve', date: D, ...x, ...RUN.decide(x, null, null), levels: null, us: {} })); };
    let t = await rep(['trend']); ok('推播：寫 17 盞只有 16 盞、缺哪一盞、不下結論，沒有「防守」', /17 盞中只有 16 盞/.test(t) && /大盤日線＋季線（重要）/.test(t) && /資料不足，先不判斷/.test(t) && !/🔴 防守/.test(t), t);
    t = await rep(['yield']); ok('推播：缺小燈照樣有結論，寫清楚缺哪盞和影響', /16 盞/.test(t) && /美債 10 年殖利率/.test(t) && /±0.5 分/.test(t) && /🔴 防守/.test(t), t);
    const o = RUN.publicOut({ v: 1, cover: RU.coverOf(L(['trend'])), state: {}, tt: {} }); ok('公開檔案：只放幾盞和名稱', JSON.stringify(o.cover) === JSON.stringify({ total: 17, n: 16, weak: true, miss: ['大盤日線＋季線'] }), o);
  });

  await sec('A1 心跳：由 Worker 以外的程式判斷', async () => {
    const chart = () => ({ chart: { result: [{ meta: { gmtoffset: 28800 }, timestamp: [], indicators: { quote: [{ open: [], high: [], low: [], close: [], volume: [] }] } }] } }), quiet = E => { E.env.WATCH_LIST = ''; E.rows = Q(100); E.up = u => new Response(JSON.stringify(/chart/.test(u) ? chart() : [])); return E; }, U = b => new Set([...Object.keys(b.ok), ...Object.keys(b.idle), ...Object.keys(b.bad)]), beat = async (E, hm, d) => (await call(E, '/beat', { headers: {} }, at(hm, d))).j;
    E = quiet(mk({ swing: { positions: [], closed: [] } })); await tick(E, '10:00'); let b = await beat(E, '10:01');
    ok('跑過一分鐘：每一項工作都有紀錄，名字跟 states.js 一樣', b.beat && [...U(b.beat)].sort().join() === Object.keys(S.JOBS).sort().join() && S.beatJudge(b.beat, at('10:01')).level === 'ok', b);
    ok('/beat 只有版本、狀態、時間，不用密碼，也沒有個人資料', Object.keys(b).sort().join() === 'beat,mode,now,ver' && !/999|範例|swing_|stop/.test(JSON.stringify(b)), b);
    ok('Worker 整個停掉：10:12 還可以，10:13 起一定變異常', S.beatJudge(b.beat, at('10:12')).level === 'ok' && S.beatJudge(b.beat, at('10:13')).level === 'bad' && /13 分鐘沒有心跳/.test(S.beatJudge(b.beat, at('10:13')).text));
    // 故意停掉一項：把波段盤中檢查從排程拿掉（其他照跑）
    const src = read('worker.js').replace("[['swing', swingIntraday]], ", ''), f = path.join(require('os').tmpdir(), `w-${process.pid}.js`); fs.writeFileSync(f, src); const W2 = await load([], f); fs.unlinkSync(f);
    for (let m = 5; m <= 20; m += 5) await tick(E, `10:${String(m).padStart(2, '0')}`, D, W2);
    b = await beat(E, '10:20'); let j = S.beatJudge(b.beat, at('10:20')); ok('只停一項工作：20 分鐘內變異常，寫出是哪一項', src !== read('worker.js') && j.level === 'bad' && j.bad.join() === 'swing' && /波段帳盤中停損/.test(j.text), j);
    // 一直出錯的工作
    E = quiet(mk({ swing: { positions: [], closed: [] } })); await tick(E, '10:00'); const get = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'radar') throw new Error('KV GET failed: 500'); return get(k, t); };
    for (let m = 5; m <= 20; m += 5) await tick(E, `10:${String(m).padStart(2, '0')}`); j = S.beatJudge(E.kv.jobs, at('10:20')); ok('一項工作一直出錯：也變異常，其他工作照跑', j.bad.includes('radar') && E.kv.jobs.idle.orders === at('10:20') && E.kv.jobs.bad.radar, [j, E.kv.jobs]);
    ok('沒有紀錄 = 未確認；時間在未來 = 異常；都不能是正常', S.beatJudge(null, at('10:00')).level === 'unknown' && S.beatJudge({ v: 2, ok: {}, idle: {}, bad: {}, at: at('12:00') }, at('10:00')).level === 'bad');
    // 54：錯誤被工作自己處理掉、提早結束，都不能算做成功
    E = quiet(mk({ swing: { positions: [P()], closed: [] }, orders: orders({ stop: 95 }) })); await tick(E, '10:00'); j = S.beatJudge(E.kv.jobs, at('10:00'), { ver: W.VERSION }); ok('正例：有持倉、有掛單表、行情正常：寫做成功', j.level === 'ok' && ['orders', 'swing'].every(k => j.done.includes(k)) && j.idle.includes('backup'), [j, E.kv.jobs]);
    E.down = true; await tick(E, '10:01'); j = S.beatJudge(E.kv.jobs, at('10:01')); ok('行情連不上（程式自己接住了錯誤）：馬上記成沒成功，紅燈', j.level === 'bad' && ['orders', 'swing'].every(k => j.bad.includes(k)), [j, E.kv.jobs]);
    E.down = false; await tick(E, '10:02'); ok('恢復後馬上變回正常', S.beatJudge(E.kv.jobs, at('10:02')).level === 'ok', E.kv.jobs);
    E = quiet(mk({ swing: { positions: [], closed: [] } })); await tick(E, '10:00'); j = S.beatJudge(E.kv.jobs, at('10:00')); ok('沒有持倉、沒有掛單表：寫「現在沒有要做的」，不說做成功', j.idle.includes('swing') && j.idle.includes('orders') && !/做成功：[^。]*波段帳/.test(j.text), j);
    const J1 = E.kv.jobs, jj = (o, a) => S.beatJudge({ ...J1, ...o }, at('10:00'), a).level;
    ok('單項時間在未來 = 異常；看不懂、舊格式 = 未確認', jj({ ok: { ...J1.ok, swing: at('12:00') } }) === 'bad' && jj({ idle: { ...J1.idle, swing: 'x' } }) === 'unknown' && jj({ v: 1 }) === 'unknown' && jj({ ok: null }) === 'unknown' && S.beatJudge('x', at('10:00')).level === 'unknown');
    ok('讀不到、版本對不上 = 未確認；維護中單獨寫', S.beatJudge({ lost: true }, at('10:00')).level === 'unknown' && jj({}, { ver: 'other' }) === 'unknown' && jj({}, { ver: '' }) === 'unknown' && jj({}, { ver: W.VERSION }) === 'ok' && jj({}, { maint: true }) === 'maint');
    const g0 = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'jobs') throw new Error('x'); return g0(k, t); }; b = await beat(E, '10:01'); E.env.KV.get = g0; ok('心跳紀錄讀取出錯：/beat 說讀不到，不是「沒有紀錄」', b.beat.lost === true, b);
    const all = t => ({ v: 2, ver: W.VERSION, at: t, idle: {}, bad: {}, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, t])) });
    ok('收盤後、週末：每小時一次的心跳算正常，超過 75 分鐘就異常', S.beatJudge(all(at('20:00')), at('21:10')).level === 'ok' && S.beatJudge(all(at('20:00')), at('21:20')).level === 'bad');
    ok('整晚停掉，早上打開網頁就看得出來', S.beatJudge(all(at('20:00', PREV)), at('07:00')).level === 'bad');
    ok('剛換到盤中標準：08:20 的心跳在 08:39 還可以，08:40 起不行', S.beatJudge(all(at('08:20')), at('08:39')).level === 'ok' && S.beatJudge(all(at('08:20')), at('08:40')).level === 'bad');
    // 備份副本寫不進去：不能算做成功
    E = quiet(mk({ swing: { positions: [P()], closed: [] }, orders: orders({ stop: 95 }) })); const p0 = E.env.KV.put; E.env.KV.put = async (k, ...a) => { if (k.startsWith('bk:')) throw new Error('KV PUT failed: 500'); return p0(k, ...a); };
    await tick(E, '18:01'); j = S.beatJudge(E.kv.jobs, at('18:01')); ok('備份副本寫不進去：紅燈，寫出是每日備份', j.level === 'bad' && j.bad.join() === 'backup', [j, E.kv.jobs]);
    E.env.KV.put = p0; await tick(E, '18:02'); ok('下一分鐘寫成功：變回正常', S.beatJudge(E.kv.jobs, at('18:02')).done.includes('backup'), E.kv.jobs);
    // 寫入次數
    E = quiet(mk({ swing: { positions: [], closed: [] } })); for (let m = 0; m < 1440; m += 1) { const t = at('00:00') + m * 60000; await go(E, t, () => W.saveJobs(E.env, t, { ok: { orders: t }, idle: {}, bad: {} })); } ok('一天最多寫 100 次以內（免費額度 1,000 次）', E.n.jobs > 60 && E.n.jobs < 100, E.n.jobs);
    let worst = 0, last = 0; E = quiet(mk({})); for (let m = 0; m < 1440; m += 1) { const t = at('00:00') + m * 60000; await go(E, t, () => W.saveJobs(E.env, t, { ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, t])), idle: {}, bad: {} })); if (S.beatJudge(E.kv.jobs, t).level !== 'ok') worst++; last = t; } ok('正常跑一整天，沒有任何一分鐘被誤判成異常', worst === 0 && last > 0, worst);
    ok('版本：網頁、Worker 一起改', read('war.js').match(/PAGE_VER = '([^']+)'/)[1] === W.VERSION, W.VERSION);
  });

  await sec('備份、兩份程式一致', async () => {
    const cut = t => t.slice(t.indexOf('function cleanData(D)'), t.indexOf('\n}\n', t.indexOf('function cleanData(D)')));
    ok('正常版和安全退回版的資料檢查一樣', cut(read('worker.js')) === cut(read('worker-safe.js')));
    E = mk({ swing: { positions: [P({ unk: 2, halts: [PREV, 'x'], skip: 3 })], closed: [], rev: 'r' }, orders: { date: D, set: '', rows: [] } });
    const b = (await call(E, '/backup/export')).j, r = (await call(E, '/backup/restore', { body: { backup: b } })).j; ok('新欄位（天數待核、停牌日）進得了備份，比對自己是一致', r.status === 'same', r);
    const c = W.cleanData({ positions: [P({ unk: 2, halts: [PREV, 'x'] })], closed: [], orders: null }).positions[0]; ok('看不懂的停牌日會拿掉', c.unk === 2 && c.halts.join() === PREV, c);
    const w = read('war.js'), k = read('worker.js'), fn = (t, name) => { const i = t.indexOf('function ' + name); return t.slice(i, t.indexOf('}\n', t.indexOf('return', i)) + 1).replace(/\s+/g, ' '); };
    ok('網頁和 Worker 的天數寫法、名單完整度一樣', ['daysText', 'scanGaps'].every(x => fn(w, x) === fn(k, x)), [fn(w, 'daysText'), fn(k, 'daysText')]);
  });
  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`);
  process.exit(bad ? 1 : 0);
})();
