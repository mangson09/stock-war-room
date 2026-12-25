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
  const W = await load(['swingIntraday', 'ordersWatch', 'runCheck', 'saveRef', 'haltFetch', 'haltCodes', 'everyMinute', 'saveJobs', 'swingReport', 'radarReport', 'dayState', 'DAY_STATES', 'daysText', 'scanGaps', 'refDoubt', 'cleanData', 'VERSION', 'tableAge']);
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
    ok('滿 60 天只看確定的天數，加上待核才滿的是「待核」', S.dayCount({ days: 60 }, 60) === 'due' && S.dayCount({ days: 59, unk: 1 }, 60) === 'maybe' && S.dayCount({ days: 59 }, 60) === '' && S.dayCount({ days: 59 }, 60, 1) === 'due');
  });

  // 假日線：vol 可以給每一天的成交量；null = 這一天整根都沒有
  const DAY = 86400e3, d0 = at('09:00', '2026-10-01');
  const days = N => { const o = []; for (let t = d0; o.length < N; t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) o.push(t); return o; };
  const bars = (N, vol = {}) => { const q = { open: [], high: [], low: [], close: [], volume: [] }, ts = days(N);
    ts.forEach((t, i) => { const v = i in vol ? vol[i] : 5e6, c = 100, hi = v === 0 || v === null ? c : c + 1, lo = v === 0 || v === null ? c : c - 1, none = v === null; q.open.push(none ? null : c); q.high.push(none ? null : hi); q.low.push(none ? null : lo); q.close.push(none ? null : c); q.volume.push(v === 'x' ? null : v); });
    return scan.parseDaily({ meta: {}, timestamp: ts.map(t => t / 1000), indicators: { quote: [q] } }); };
  const M = N => days(N).map(t => t - 3600e3 * 9), pos = o => P({ date: '2026-10-01', A: 4, ...o }), upd = (N, vol, o, halt) => scan.updatePos(pos(o), bars(N, vol), M(N), halt);
  await sec('60 天計數（收盤掃描）', () => {
    let r = upd(59); ok('59 天都有成交：59，明天滿', r.days === 59 && r.expireTomorrow && !r.expire && r.unk === 0, r);
    r = upd(60, { 59: 0 }); ok('昨天 59，今天確認整天零成交：還是 59，不說跌破', r.days === 59 && !r.expire && r.unk === 0 && r.skip === 1 && !r.broke, r);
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
    E = mk({ orders: O }); E.rows = Q(200, 200, { h: '205', l: '198', ...T('09:10') }); await ow(E, '09:10'); ok('還沒有收盤價紀錄（剛上線）：用漲跌停範圍也擋得住', conv(E).length === 1 && !acts(E).length && /漲跌停/.test(E.sent[0]), E.sent);
    E = mk({ orders: orders({ stop: 95, b1: 104 }), ref: ref(100) }); E.rows = [Q(94)[0], { ...Q(94)[1], y: '-', u: '-', w: '-', l: '94', h: '99', ...T('11:05') }]; await ow(E, '11:05');
    ok('缺參考價：碰到停損只請核對，不叫賣', E.sent.length === 1 && /查不到參考價/.test(E.sent[0]) && !acts(E).length, E.sent);
    E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('11:06') }); await ow(E, '11:06'); ok('先缺參考價、後來才看出是分割：不會補一則叫賣', !acts(E).length && E.sent.length <= 2, E.sent);
    E = mk({ orders: orders({ stop: 95, b1: 104 }), ref: ref(100) }); E.rows = [Q(94)[0], { ...Q(98)[1], y: '-', u: '-', w: '-', l: '97', h: '99', ...T('11:05') }]; await ow(E, '11:05'); ok('缺參考價、但沒有碰到任何價位：不吵', !E.sent.length, E.sent);
    E = mk({ orders: orders({ stop: 80 }) }); E.rows = Q(100, 100, T('10:05')); await ow(E, '10:05'); E.kv.orders = orders({ b1: 130 }); await ow(E, '10:06'); ok('只剩很低的停損、或只有很高的減碼價：是正常的表，不誤報要換算', !E.sent.length, E.sent);
    // 重新存過換算好的表
    E = mk({ orders: O, ref: ref(100) }); E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('09:10') }); await ow(E, '09:10'); const k = E.sent.length;
    E.kv.orders = orders({ b1: 26, b2: 27, stop: 24 }, { set: new Date(at('09:20')).toISOString() }); E.rows = Q(26, 25, { h: '26', l: '24.5', ...T('09:40') }); await ow(E, '09:40'); ok('收到通知後存了換算好的新表：恢復照表提醒', k === 1 && acts(E).length === 1 && /第一批 26/.test(E.sent[1]), E.sent);
    E = mk({ orders: O, ref: ref(100) }); E.rows = Q(25, 25, { h: '25.5', l: '24.5', ...T('09:10') }); await ow(E, '09:10'); E.kv.orders = { ...O, set: new Date(at('09:20')).toISOString() }; await ow(E, '09:40'); ok('只是把舊表再存一次、沒有換算：還是不照表提醒', !acts(E).length, E.sent);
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
    E = mk({ orders: OLD({ date: '2026-11-20' }) }); E.rows = Q(100, 100, T('09:05')); await ow(E, '09:05'); ok('過期超過兩週：星期二不再講', !E.sent.length, E.sent);
    E = mk({ orders: orders({ stop: 95 }, { date: '2026-12-18' }), ref: ref(100) }); E.rows = Q(100, 100, T('09:05')); await ow(E, '09:05'); ok('4 天以內（中間隔週末）：照常，不說過期', !E.sent.length, E.sent);
  });

  await sec('A3 名單不完整', async () => {
    const mkt = { close: 30000, upper: 31000, lower: 29000, trend: 1 }, c = { code: '8888', name: '候選甲', mkt: 'tse', close: 50, rsi2: 10, rs60: 30, A: 2, ttLower: 40, limit: 51.5, stop: 46.5, riskPct: 9.7 };
    ok('上櫃整個抓不到（HTTP 502）：寫出是哪一個市場', scan.gapsOf({ tse: { n: 1000 }, otc: { n: 0, err: 'Error HTTP 502' } }, 542, 542, 542).join() === '上櫃清單抓不到，整個上櫃都沒算進去', scan.gapsOf({ tse: { n: 1000 }, otc: { n: 0, err: 'x' } }, 542, 542, 542));
    const g = (a, b, x, y, z) => scan.gapsOf({ tse: { n: a }, otc: { n: b } }, x, y, z);
    ok('完整、清單太少、日線缺太多、個股都停在昨天：分開判斷', !g(1000, 800, 860, 855, 850).length && /上市清單只有 699/.test(g(699, 800, 860, 860, 860)) && /只抓到 700 檔/.test(g(1000, 800, 860, 700, 700)) && /只有 0 檔有今天/.test(g(1000, 800, 860, 860, 0)));
    // 兩個市場分開抓：一邊壞掉，另一邊照樣有，而且記得是哪邊壞
    const T0 = globalThis.fetch, st = globalThis.setTimeout, L0 = console.log; globalThis.setTimeout = (f, ms, ...a) => st(f, 1, ...a); console.log = () => {};
    globalThis.fetch = async u => (/tpex/.test(decodeURIComponent(u)) ? new Response('', { status: 502 }) : new Response(JSON.stringify(Array.from({ length: 900 }, (_, i) => ({ Code: String(1101 + i), Name: '甲', TradeVolume: '500000', ClosingPrice: '20' })))));
    const u = await scan.universe(); globalThis.fetch = T0; globalThis.setTimeout = st; console.log = L0; ok('缺整個市場：剩下的照算，但標記上櫃失敗', u.list.size === 900 && u.mk.tse.n === 900 && u.mk.otc.err, u.mk);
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
    const weak = RUN.decide(e(['trend']), null, prev); ok('資料不足：結論和處理帳做法都不跟著燈號走', /先照原本的停損/.test(weak.head) && /不照燈號/.test(weak.A.hold), weak);
    const rep = async m => { E = mk({ swing: { positions: [], closed: [] } }); const x = e(m); return go(E, at('21:45'), () => W.radarReport(E.env, { v: 1, mode: 'eve', date: D, ...x, ...RUN.decide(x, null, null), levels: null, us: {} })); };
    let t = await rep(['trend']); ok('推播：寫 17 盞只有 16 盞、缺哪一盞、不下結論，沒有「防守」', /17 盞中只有 16 盞/.test(t) && /大盤日線＋季線（重要）/.test(t) && /資料不足，先不判斷/.test(t) && !/🔴 防守/.test(t), t);
    t = await rep(['yield']); ok('推播：缺小燈照樣有結論，寫清楚缺哪盞和影響', /16 盞/.test(t) && /美債 10 年殖利率/.test(t) && /±0.5 分/.test(t) && /🔴 防守/.test(t), t);
    const o = RUN.publicOut({ v: 1, cover: RU.coverOf(L(['trend'])), state: {}, tt: {} }); ok('公開檔案：只放幾盞和名稱', JSON.stringify(o.cover) === JSON.stringify({ total: 17, n: 16, weak: true, miss: ['大盤日線＋季線'] }), o);
  });

  await sec('A1 心跳：由 Worker 以外的程式判斷', async () => {
    const quiet = E => { E.up = () => new Response('[]'); return E; }, beat = async (E, hm, d) => (await call(E, '/beat', { headers: {} }, at(hm, d))).j;
    E = quiet(mk({ swing: { positions: [], closed: [] } })); await tick(E, '10:00'); let b = await beat(E, '10:01');
    ok('跑過一分鐘：每一項工作都有紀錄，名字跟 states.js 一樣', b.beat && Object.keys(b.beat.ok).sort().join() === Object.keys(S.JOBS).sort().join() && S.beatJudge(b.beat, at('10:01')).level === 'ok', b);
    ok('/beat 只有版本、狀態、時間，不用密碼，也沒有個人資料', Object.keys(b).sort().join() === 'beat,mode,now,ver' && !/999|範例|swing_|stop/.test(JSON.stringify(b)), b);
    ok('Worker 整個停掉：10:12 還可以，10:13 起一定變異常', S.beatJudge(b.beat, at('10:12')).level === 'ok' && S.beatJudge(b.beat, at('10:13')).level === 'bad' && /13 分鐘沒有心跳/.test(S.beatJudge(b.beat, at('10:13')).text));
    // 故意停掉一項：把波段盤中檢查從排程拿掉（其他照跑）
    const src = read('worker.js').replace("[['swing', swingIntraday]], ", ''), f = path.join(require('os').tmpdir(), `w-${process.pid}.js`); fs.writeFileSync(f, src); const W2 = await load([], f); fs.unlinkSync(f);
    for (let m = 5; m <= 20; m += 5) await tick(E, `10:${String(m).padStart(2, '0')}`, D, W2);
    b = await beat(E, '10:20'); let j = S.beatJudge(b.beat, at('10:20')); ok('只停一項工作：20 分鐘內變異常，寫出是哪一項', src !== read('worker.js') && j.level === 'bad' && j.bad.join() === 'swing' && /波段帳盤中停損/.test(j.text), j);
    // 一直出錯的工作
    E = quiet(mk({ swing: { positions: [], closed: [] } })); await tick(E, '10:00'); const get = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'radar') throw new Error('KV GET failed: 500'); return get(k, t); };
    for (let m = 5; m <= 20; m += 5) await tick(E, `10:${String(m).padStart(2, '0')}`); j = S.beatJudge(E.kv.jobs, at('10:20')); ok('一項工作一直出錯：也變異常，其他工作照跑', j.bad.includes('radar') && E.kv.jobs.ok.orders === at('10:20') && E.kv.jobs.bad.radar, [j, E.kv.jobs]);
    ok('沒有紀錄 = 未確認；時間在未來 = 異常；都不能是正常', S.beatJudge(null, at('10:00')).level === 'unknown' && S.beatJudge({ at: at('12:00') }, at('10:00')).level === 'bad');
    const all = t => ({ at: t, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, t])) });
    ok('收盤後、週末：每小時一次的心跳算正常，超過 75 分鐘就異常', S.beatJudge(all(at('20:00')), at('21:10')).level === 'ok' && S.beatJudge(all(at('20:00')), at('21:20')).level === 'bad');
    ok('整晚停掉，早上打開網頁就看得出來', S.beatJudge(all(at('20:00', PREV)), at('07:00')).level === 'bad');
    ok('剛換到盤中標準：08:20 的心跳在 08:39 還可以，08:40 起不行', S.beatJudge(all(at('08:20')), at('08:39')).level === 'ok' && S.beatJudge(all(at('08:20')), at('08:40')).level === 'bad');
    // 寫入次數
    E = quiet(mk({ swing: { positions: [], closed: [] } })); for (let m = 0; m < 1440; m += 1) { const t = at('00:00') + m * 60000; await go(E, t, () => W.saveJobs(E.env, t, { orders: t }, {})); } ok('一天最多寫 100 次以內（免費額度 1,000 次）', E.n.jobs > 60 && E.n.jobs < 100, E.n.jobs);
    let worst = 0, last = 0; E = quiet(mk({})); for (let m = 0; m < 1440; m += 1) { const t = at('00:00') + m * 60000; await go(E, t, () => W.saveJobs(E.env, t, Object.fromEntries(Object.keys(S.JOBS).map(k => [k, t])), {})); if (S.beatJudge(E.kv.jobs, t).level !== 'ok') worst++; last = t; } ok('正常跑一整天，沒有任何一分鐘被誤判成異常', worst === 0 && last > 0, worst);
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
