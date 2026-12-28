/*
 * ChatGPT 首頁最終複審（A04）四項的重現和修正測試：node swing/test-a04.js（假資料，不連網路，不用瀏覽器）
 *   A04_ROOT=另一份程式的資料夾 會拿那一份來跑，用來證明修正前真的會錯
 *   名稱開頭的 1–4 是 A04 第三節的第幾項，「正例」是修正前後都應該對的
 *   通知和 /orders 都用真的 Worker 程式跑出來，再交給首頁的程式判斷，最後看整頁的文字
 */
'use strict';
const fs = require('fs'), path = require('path'), { D, PREV, load, mk, go } = require('./fake.js');
const ROOT = path.resolve(process.env.A04_ROOT || path.join(__dirname, '..')), S = require(path.join(ROOT, 'states.js')), VER = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8').match(/^const VERSION = '([^']+)'/m)[1];
const T = require(path.join(ROOT, 'today.js')), log = console.log, real = Date.now, ms = (t, d = D) => Date.parse(`${d}T${t.length === 5 ? t + ':00' : t}+08:00`);      // 時間可以寫到秒
globalThis.localStorage = { getItem: () => 'k', setItem() {} }; globalThis.STATES = S; require(path.join(ROOT, 'war.js')); const W = globalThis.WAR;

(async () => {
  let n = 0, bad = 0, E, x, t;
  const ok = (name, c, v) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + (typeof v === 'string' ? v : JSON.stringify(v) || '').slice(0, 800)); };
  const file = path.join(ROOT, 'worker.js'), X = await load(['ordersWatch', 'swingIntraday'], file), api = (await load([], file)).default;
  { const f = globalThis.fetch; globalThis.fetch = async () => new Response(JSON.stringify({ prevDay: PREV })); await W.api('state'); globalThis.fetch = f; }
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o }), tbl = (rows, o = {}) => ({ date: PREV, set: `${PREV}T06:00:00.000Z`, rows: [rows].flat().map(row), ...o });
  const Q = (z, tm, o = {}) => ({ c: '9999', z: String(z), y: '100', u: '110', w: '90', h: String(z), l: String(z), v: '1000', tlong: String(tm), ...o });
  const bar = (hm, c) => ({ sym: { 9999: { hBar: { e: ms(hm), c } } } });
  const ow = async (tm, z, o = {}) => { E.rows = z == null ? [] : [Q(z, o.at ? ms(o.at) : ms(tm) - 5000, o.q)]; const i = E.sent.length; await go(E, ms(tm), () => X.ordersWatch(E.env, ms(tm))); return E.sent.slice(i).join('\n'); };
  const call = (tm, body) => go(E, ms(tm), async () => { const r = await api.fetch(new Request('https://w.example/orders', { method: body ? 'POST' : 'GET', headers: { 'X-Key': 'k' }, body: body ? JSON.stringify(body) : undefined }), E.env, {}); return { s: r.status, j: await r.json() }; });
  const save = async (tm, r) => { const a = await call(tm, { date: D, rows: [row(r)], base: E.kv.orders.set }); if (a.s !== 200) throw new Error('存表失敗 ' + JSON.stringify(a)); };
  const clock = (tm, f) => { const now = ms(tm); Date.now = () => now; try { return f(now); } finally { Date.now = real; } }, q = (z, tm, o = {}) => ({ z, h: z, l: z, y: 100, traded: true, t: ms(tm), ...o }), all = x => [x.act, x.why, ...x.steps, x.fail || ''].join(' ');
  const item = async (tm, L) => { const o = (await call(tm)).j; return clock(tm, now => T.orderItems(o, L ? { 9999: L } : {}, now, W)[0]); };
  const st = (now, o) => ({ ver: VER, prevDay: PREV, now, scan: { date: PREV, buyOk: false, market: { trend: 1 }, hold: [], universe: { fresh: 850, want: 860 }, cands: [] }, positions: [], closed: [], cfg: { newBuys: false }, lost: { unsure: 0, failed: 0, void: 0, okAt: now - 3600e3 }, beat: { v: 2, ver: VER, at: now, idle: {}, bad: {}, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, now])) }, ...o });
  // 整頁的文字。live = 處理帳股票的價格、price = 波段帳股票的價格
  const page = (tm, o, d = {}) => clock(tm, now => T.html({ S: st(now, d.st), orders: o, live: d.live || {}, price: d.price || {}, DB: null, HIS: null, merged: VER, now, keep: d.keep || [] }, W).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  const NOW = /停損到了|停損成立/, ORDER = /價格填|掛「限價」賣出|價格 \d/;

  // ── 1. 舊表的停損、只請你核對的通知 ──
  const told = async () => { E = mk({ orders: tbl({ stop: 95 }), state: bar('13:00', 94) }); await ow('12:59', 93); return ow('13:02', 93); };
  t = await told(); ok('1 正例：停損 95、13:00 收 94、現在 93：Worker 真的通知停損', /停損成立/.test(t), t);
  x = await item('13:03', q(93, '13:02:50')); ok('1 正例：同一張表：首頁照樣說停損到了', x.k === 'ask' && NOW.test(x.act) && /95 元/.test(x.why), x);
  await save('13:04', { stop: 90, stopBy: 'close' }); x = await item('13:05', q(93, '13:04:50'));
  ok('1 換成停損 90、看收盤：不說停損到了，也不說收在 90 下面', !NOW.test(all(x)) && !/收在停損價 90/.test(all(x)), x); ok('1 換表之後：還是請你查先前的委託和成交，寫出那時的 95', x.k === 'ask' && /委託/.test(all(x)) && /成交/.test(all(x)) && /95 元/.test(x.why) && /90 元/.test(x.why), x);
  t = page('13:05', (await call('13:05')).j, { live: { 9999: q(93, '13:04:50') } }); ok('1 整頁：換表之後不出現停損到了，也不說沒事', !NOW.test(t) && !/不用做任何事/.test(t) && /委託/.test(t), t);
  await told(); await save('13:04', { stop: 95 }); x = await item('13:05', q(93, '13:04:50')); ok('1 重新存一樣的停損：前一張表的通知不算新的停損', !NOW.test(all(x)) && /委託/.test(all(x)), x);
  await told(); await save('13:04', { stop: 90 }); x = await item('13:05', null); ok('1 換表之後看不到價格：一樣只請你查先前的', x.k === 'ask' && !NOW.test(all(x)) && /95 元/.test(x.why), x);
  await told(); E.kv.resume = { at: ms('13:04') }; x = await item('13:06', q(93, '13:05:50')); ok('1 停用後恢復：恢復之前的通知也只請你查', x.k === 'ask' && !NOW.test(all(x)) && /委託/.test(all(x)), x);
  E = mk({ orders: tbl({ stop: 95 }), state: bar('11:00', 94) }); await ow('10:59', 93); await ow('11:02', 93); await save('11:10', { stop: 96 }); E.kv.state = bar('12:00', 95.5); await ow('12:02', 95.4); x = await item('12:03', q(95.4, '12:02:50')); ok('1 換表之後，照新表真的又跌破：照樣馬上請你處理', x.k === 'ask' && x.hot && x.risk && /12:00/.test(x.why) && /96 元/.test(x.why), x);
  E = mk({ orders: tbl({ stop: 95 }), state: bar('13:00', 94) }); await ow('12:59', 93); t = await ow('13:02', '-', { q: { h: '95', l: '93' } }); const hn = Object.keys(E.kv.ordersFired).some(k => k === '9999:hn780:95'); ok('1 正例：沒有成交價時，Worker 只請你核對', hn && /請先核對/.test(t) && !/停損成立/.test(t), [t, E.kv.ordersFired]);
  x = await item('13:03', null); ok('1 只請你核對的通知：首頁不說停損到了，但要你馬上核對', x.k === 'ask' && !NOW.test(all(x)) && /核對/.test(x.act) && /13:00/.test(x.why), x);
  E = mk({ orders: tbl({ stop: 95 }), state: bar('13:00', 94) }); await ow('12:59', 93); E.tg = 'timeout'; await ow('13:02', 93); x = await item('13:03', q(93, '13:02:50')); ok('1 不知道有沒有送到的通知：請你核對，不說照那一則處理', x.k === 'ask' && x.risk && !/照 Telegram 那一則處理/.test(x.act) && /核對/.test(x.act), x);
  const S13 = c => tbl({ stop: 95 }, { seen: { day: D, from: 0, told: [], base: {}, bar: { end: 780, c: { 9999: c } }, mon: [] } }), one = (tm, o, L) => clock(tm, now => T.orderItems(o, { 9999: L }, now, W)[0]);
  x = one('13:02', S13(94), q(93, '12:56', { kept: true })); ok('1 只有 12:56 的成交：寫出原本的時間，不當成 13:00 之後還在下面', !NOW.test(all(x)) && !/現在 93/.test(all(x)) && /12:56/.test(x.why) && x.k === 'ask' && x.risk, x);
  x = one('13:02', S13(94), q(96, '12:56', { kept: true })); ok('1 13:00 收在下面，12:56 是 96：不能說沒事', x.k === 'ask' && x.risk, x);
  x = one('13:02', S13(null), q(93, '12:56', { kept: true })); ok('1 沿用的成交價：處理帳也不寫成「現在」', !/現在 93/.test(all(x)) && /12:56/.test(all(x)), x);
  x = one('13:02', S13(94), q(93, '13:01')); ok('1 正例：13:00 之後真的還在下面：停損到了，不等收盤', x.k === 'ask' && /停損到了/.test(x.act), x); x = one('13:02', S13(94), q(96, '13:01')); ok('1 正例：13:00 之後漲回來：不叫賣', x.k !== 'do' && !NOW.test(all(x)), x);
  t = page('13:02', S13(94), { live: { 9999: q(93, '13:01') }, keep: ['9999'] }); ok('1 正例：按過「還不想賣」，真的跌破照樣留著', /停損到了/.test(t) && /委託/.test(t), t);

  // ── 2. 09:00 那一分鐘存的表 ──
  for (const s of ['09:00:01', '09:00:30', '09:00:59']) {
    E = mk({ orders: tbl({ stop: 80 }) }); await save(s, { b1: 104, stop: 80 }); t = await ow('09:01', 101, { q: { h: '106', l: '100' } }); ok(`2 正例：${s} 存表、之前到過 106：Worker 沒有叫賣`, !/第一批 1\/3/.test(t), t);
    x = await item('09:01:20', q(101, '09:01:10', { h: 106 })); ok(`2 ${s} 存表：首頁也不拿之前的 106 叫賣`, x.k !== 'do' && !ORDER.test(all(x)), x);
    x = await item('09:05', q(104, '09:04:50', { h: 106 })); ok(`2 正例：${s} 存表之後真的成交 104：照常叫賣`, x.k === 'do' && /104/.test(x.act), x);
    E = mk({ orders: tbl({ b1: 104, stop: 80 }), resume: { at: ms(s) } }); await ow('09:01', 101, { q: { h: '106', l: '100' } }); x = await item('09:01:20', q(101, '09:01:10', { h: 106 })); ok(`2 ${s} 才恢復：也不拿恢復之前的 106 叫賣`, x.k !== 'do' && !ORDER.test(all(x)), x);
  }
  E = mk({ orders: tbl({ stop: 80 }) }); await save('09:00:30', { b1: 107, stop: 80 }); await ow('09:01', 101, { q: { h: '106', l: '100' } }); x = await item('09:06', q(103, '09:05:50', { h: 108 })); ok('2 正例：存表之後最高從 106 變成 108，過了賣價 107：照常叫賣', x.k === 'do', x);
  E = mk({ orders: tbl({ stop: 80 }) }); await save('09:00:30', { b1: 104, stop: 80 }); x = await item('09:01:20', q(101, '09:01:10', { h: 106 })); ok('2 還不知道存表前到過多高：先核對，不叫賣', x.k === 'ask' && !ORDER.test(all(x)), x);
  E = mk({ orders: tbl({ b1: 104, stop: 80 }) }); x = await item('09:01:20', q(101, '09:01:10', { h: 106 })); ok('2 正例：昨天就存好的表：開盤後到過 106 就叫賣', x.k === 'do', x);

  // ── 3. 兩本帳都有的股票 ──
  const po = o => ({ id: 'a', code: '9997', name: '範例丙', mkt: 'tse', date: '2026-12-01', price: 100, shares: 1000, A: 4, adj: 1, days: 10, lastDate: PREV, last: 98, stop: 90, initStop: 90, hiClose: 105, ...o }), P = (z, tm, o = {}) => ({ y: 98, u: 107.8, w: 88.2, z, h: z, l: z, traded: true, t: ms(tm), ...o });
  const both = (tm, r, z, p = {}, d = {}) => page(tm, tbl({ code: '9997', name: '範例丙', stop: 80, ...r }, { seen: { day: D, from: 0, told: [], at: {}, base: {}, bar: null, mon: [], ...d.seen } }), { live: { 9997: P(z, d.at || tm) }, price: { 9997: P(z, d.at || tm) }, keep: d.keep, st: { positions: [po(p)], ...d.st } });
  for (const [name, t] of [['一個賣價到了', both('10:05', { b1: 104 }, 104.5)], ['兩個賣價都到了', both('10:05', { b1: 104, b2: 106 }, 107)], ['兩本帳同時有事', both('10:05', { b1: 86, b2: 87 }, 88, { broke: true, last: 88 })], ['波段帳今天已經通知過（可能部分成交）', both('10:05', { b1: 104, b2: 106 }, 107, {}, { st: { asked: ['a'] } })]]) ok(`3 ${name}：先分清楚兩本帳，沒有下單的步驟`, /兩本帳都有/.test(t) && !ORDER.test(t) && !/各賣一份。.*才用那一份/.test(t) && /委託/.test(t), t);
  t = both('08:30', { b1: 104, b2: 106 }, 98, {}, { at: '08:29' }); ok('3 開盤前的價位表：兩本帳都有的，不能照著先掛', !/漲到 104 元/.test(t) && /先核對，先不要照掛單表/.test(t), t);
  t = both('10:05', { b1: 104, b2: 106 }, 107, {}, { keep: ['9997'] }); ok('3 按過「還不想賣」：也沒有下單步驟', !ORDER.test(t), t);
  t = both('10:35', { stop: 95 }, 93, {}, { seen: { bar: { end: 600, c: { 9997: 94 } } } }); ok('3 兩本帳都有、又跌破停損：壞消息照樣講，但先分帳', /低於停損價 95 元/.test(t) && /兩本帳都有/.test(t) && /馬上把這個畫面傳給 Claude/.test(t), t);
  x = one('10:05', tbl({ b1: 104, b2: 106, stop: 80 }), q(107, '10:04')); { const i = f => x.steps.findIndex(s => f.test(s)); ok('3 只有一本帳、兩個賣價：分不成三份、只賣掉一部分，寫在下單前面', i(/分不成三份.*只賣掉一部分/) >= 0 && i(/分不成三份/) < i(/限價/), x); }
  x = one('10:05', tbl({ b1: 104, stop: 80 }), q(104, '10:04')); { const i = f => x.steps.findIndex(s => f.test(s)); ok('3 只有一本帳、一個賣價：同樣先講不能賣的情況', i(/分不成三份/) >= 0 && i(/分不成三份/) < i(/限價/), x); ok('3 正例：只有一本帳：照樣寫價錢', x.k === 'do' && /104/.test(x.act), x); }

  // ── 4. 今天滿 60 天 ──
  const due = { days: 59, expireTomorrow: true }, Bk = tbl({ code: '9001', name: '範例甲', stop: 50 }), pg = (tm, z, d = {}) => page(tm, Bk, { live: { 9001: q(100, tm) }, price: { 9997: P(z, tm, { y: 98 }) }, st: { positions: [po({ ...due, ...d.p })], ...d.st } }), pi = (tm, z, asked = [], o = {}) => clock(tm, now => T.posItems([po({ ...due, ...o.p })], { 9997: P(z, tm, o.q) }, { date: PREV }, now, W, { prev: PREV, asked })[0]);
  for (const z of [98, 89]) {
    const s = z < 90 ? '低於停損' : '在停損上面';
    for (const tm of ['10:00', '13:14']) { t = pg(tm, z); x = pi(tm, z); ok(`4 ${tm} ${s}：標題就說 13:15 有一檔要確認，不說沒事，也不提前叫賣`, /現在不用動，13:15 有 1 檔要確認/.test(t) && !/不用做任何事/.test(t) && x.k === 'wait' && /13:15/.test(x.act) && !ORDER.test(all(x)), [t.slice(0, 200), x]); }
    for (const [tm, end] of [['13:15', '13:25'], ['13:16', '13:25'], ['13:19', '13:25'], ['13:20', z < 90 ? '13:30' : '13:25'], ['13:25', '13:30']]) { x = pi(tm, z); t = pg(tm, z); ok(`4 ${tm} ${s}：叫你處理，寫 ${end} 前，只叫一次`, x.k === 'do' && x.why.includes(end + ' 前') && !/13:20 再看/.test(all(x)) && /委託/.test(all(x)) && (t.match(/全部賣掉，價格/g) || []).length === 1, x); }
    for (const tm of ['10:00', '13:16', '13:22']) { x = pi(tm, z, ['a']); ok(`4 正例：${tm} ${s}、已經通知過：先核對，不再叫一次`, x.k === 'ask' && !ORDER.test(all(x)), x); }
  }
  t = pg('08:30', 98, {}); ok('4 開盤前：標題也先講今天 13:15 要確認', /13:15 有 1 檔要確認/.test(t) && !/不用做任何事/.test(t), t.slice(0, 300));
  x = pi('13:16', 89, [], { p: { days: 57, unk: 3 } }); ok('4 正例：天數不確定：不叫賣', x.k !== 'do', x); x = pi('13:16', 97, [], { q: { kept: true } }); ok('4 正例：這一刻只有買價：請你核對，不寫價錢', x.k === 'ask' && !ORDER.test(all(x)), x);
  x = pi('13:16', 89, [], { p: { days: 10, expireTomorrow: false } }); ok('4 正例：沒有滿 60 天、低於停損：還是 13:20 再看', x.k === 'wait' && /13:20/.test(x.act), x); t = pg('10:00', 98, { p: { days: 10, expireTomorrow: false } }); ok('4 正例：真的沒事：照樣說不用做任何事', /不用做任何事/.test(t), t);
  // 同一筆持倉、同一個價格，送進真的 Worker：兩邊叫的動作和期限要一樣
  for (const [tm, z] of [['13:16', 89], ['13:16', 98], ['13:22', 89], ['13:26', 98]]) { E = mk({ swing: { positions: [po(due)], closed: [], scan: { date: PREV } }, prevDay: { day: D, prev: PREV } }); E.rows = [{ c: '9997', z: String(z), y: '98', u: '107.8', w: '88.2', h: '98', l: String(z), v: '1000', tlong: String(ms(tm) - 5000) }]; await go(E, ms(tm), () => X.swingIntraday(E.env, ms(tm))); t = E.sent.join('\n'); x = pi(tm, z); const w = /跌破停損/.test(t) ? '13:30' : (t.match(/動作：(13:\d\d) 前/) || [])[1]; ok(`4 ${tm} ${z} 元：首頁和 Worker 都叫處理，期限一樣`, !!w && x.k === 'do' && x.why.includes(w + ' 前'), [t, x]); }

  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`); process.exit(bad ? 1 : 0);
})().catch(e => { log('✗ 測試中斷', e); process.exit(1); });
