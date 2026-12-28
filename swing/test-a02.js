/*
 * ChatGPT 首頁審查（A02）六項的重現和修正測試：node swing/test-a02.js（假資料，不連網路；要有 Playwright）
 *   A02_ROOT=另一份程式的資料夾 會拿那一份來跑，用來證明修正前真的會錯
 *   名稱開頭的 1–6 是 A02 的第幾項，「正例」是修正前後都應該對的
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const { D, PREV, at, load, mk, go } = require('./fake.js');
const ROOT = path.resolve(process.env.A02_ROOT || path.join(__dirname, '..')), S = require(path.join(ROOT, 'states.js')), VER = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8').match(/^const VERSION = '([^']+)'/m)[1];
const T = require(path.join(ROOT, 'today.js')), log = console.log, real = Date.now;
globalThis.localStorage = { getItem: () => 'k', setItem() {} }; globalThis.STATES = S; require(path.join(ROOT, 'war.js')); const W = globalThis.WAR;

(async () => {
  let n = 0, bad = 0, E, t;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 700)); };
  const X = await load(['ordersWatch'], path.join(ROOT, 'worker.js')), api = (await load([], path.join(ROOT, 'worker.js'))).default;
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const tbl = (date, rows, o = {}) => ({ date, set: `${date}T06:00:00.000Z`, rows: rows.map(row), ...o });
  const Q = (hm, d, L) => L.map(([c, z, y = 100]) => ({ c, z: String(z), y: String(y), u: String(y * 1.1), w: String(y * 0.9), h: String(Math.max(z, y)), l: String(Math.min(z, y)), v: '1000', tlong: String(at(hm, d)) }));
  const ow = async (hm, a = 100, b = 100, d = D) => { E.rows = Q(hm, d, [['9999', a], ['9998', b]]); const i = E.sent.length; await go(E, at(hm, d), () => X.ordersWatch(E.env, at(hm, d))); return E.sent.slice(i).join('\n'); };
  const two = (date = '2026-12-16') => tbl(date, [{ stop: 95 }, { code: '9998', name: '測試二', stop: 95 }]);

  // ── 1. 過期的表：只有真的寫進那一則的，才算講過 ──
  E = mk({ orders: two() }); await ow('09:05'); E.tg = 'fail'; await ow('10:05', 92, 91); E.tg = 'ok'; t = await ow('10:07', 92, 100);
  ok('1 正例：補送時只剩一檔在下面，那一則只寫那一檔', /測試 9999/.test(t) && !/9998/.test(t), t);
  t = await ow('11:00', 92, 91); ok('1 補送沒寫到的那檔，之後又跌下去：要單獨講', /測試二 9998/.test(t), E.sent); ok('1 正例：已經講過的那檔不重複', !/測試 9999/.test(t), t);
  t = await ow('11:30', 92, 91); ok('1 兩檔都講過：同一天安靜', t === '' && E.sent.filter(x => /9998/.test(x)).length === 1, E.sent); t = await ow('10:05', 92, 91, '2026-12-23'); ok('1 正例：隔天也安靜', t === '', t);
  E = mk({ orders: two() }); await ow('09:05'); E.tg = 'timeout'; await ow('10:05', 92); E.tg = 'ok'; t = ''; for (const m of ['10:06', '10:07', '10:10', '10:20', '10:40']) t += await ow(m, 92);
  ok('1 結果不明的補送：寫得出哪一檔、為什麼、表的日期', /9999/.test(t) && /92/.test(t) && /95/.test(t) && /12\/16/.test(t), t); ok('1 正例：結果不明的補送沒有叫賣', !/賣 1\/3|現在掛|全部賣/.test(t), t);
  E = mk({ orders: two() }); E.tg = 'timeout'; await ow('09:05'); E.tg = 'ok'; t = ''; for (const m of ['09:06', '09:07', '09:10', '09:20', '09:40']) t += await ow(m);
  ok('1 總通知結果不明：補送寫得出表的日期、停了什麼、怎麼恢復', /12\/16/.test(t) && /停損/.test(t) && /存到 Worker/.test(t), t);
  E = mk({ orders: two() }); await ow('09:05'); E.kv.orders = two('2026-12-17'); t = await ow('09:30'); ok('1 同一天換成另一張也過期的表：重新講', /過期/.test(t) && /12\/17/.test(t), E.sent); t = await ow('09:31'); ok('1 正例：同一張表同一天不重複', t === '', t);
  E = mk({ orders: two() }); E.putFail = k => k === 'ordersOld'; await ow('09:05', 92); const c0 = E.sent.length; await ow('09:06', 92); await ow('09:30', 92); ok('1 正例：7 天紀錄寫不進去，同一天也不重複', E.sent.length === c0, E.sent);
  E = mk({ orders: two() }); await ow('09:05'); E.kv.orders = { ...tbl(D, [{ b1: 104, stop: 80 }]), set: new Date(at('09:10')).toISOString() }; await ow('09:12'); t = await ow('09:30', 104); ok('1 正例：換成有效的新表，回到平常的到價提醒', /104/.test(t) && !/過期/.test(t), E.sent);

  // ── 首頁的判斷 ──
  const clock = (hm, f) => { const now = at(hm); Date.now = () => now; try { return f(now); } finally { Date.now = real; } };
  { const f = globalThis.fetch; globalThis.fetch = async () => new Response(JSON.stringify({ prevDay: PREV })); await W.api('state'); globalThis.fetch = f; }
  const seen = o => ({ day: D, from: 0, told: [], base: {}, bar: null, mon: [], ...o }), q = (z, o = {}) => ({ z, h: z, l: z, y: 100, traded: true, ...o });
  const oi = (hm, r, L, o = {}, alarm) => clock(hm, now => T.orderItems({ ...tbl(PREV, [r].flat()), seen: seen(), ...o }, L ? { 9999: { t: now - 60000, ...L } } : {}, now, W, alarm)[0]);
  const po = o => ({ id: 'a', code: '9997', name: '範例丙', mkt: 'tse', date: '2026-12-01', price: 100, shares: 1000, A: 4, adj: 1, days: 10, lastDate: PREV, last: 98, stop: 90, initStop: 90, hiClose: 105, ...o });
  const pi = (hm, o, L, ctx = { prev: PREV, asked: [] }, date = PREV) => clock(hm, now => T.posItems([po(o)], L ? { 9997: { y: 98, u: 107.8, w: 88.2, traded: true, t: now - 60000, ...L } } : {}, { date }, now, W, ctx)[0]);
  const all = x => [x.act, x.why, ...x.steps, x.fail || ''].join(' '), quiet = x => ['calm', 'near'].includes(x.k), ord = x => /價格填|價格 \d/.test(all(x));

  // 2. 價格缺了、太舊
  for (const [name, x] of [['處理帳只有昨天的價格', oi('10:00', { stop: 80 }, q(100, { t: at('13:30', PREV) }))], ['處理帳 10:00 還停在 09:22', oi('10:00', { stop: 80 }, q(100, { t: at('09:22') }))], ['處理帳沒有成交時間', oi('10:00', { stop: 80 }, q(100, { t: null }))], ['處理帳成交時間在未來', oi('10:00', { stop: 80 }, q(100, { t: at('10:30') }))], ['處理帳沒有報價', oi('10:00', { stop: 80 }, null)],
    ['波段帳盤中沒有報價', pi('10:00', {}, null)], ['波段帳 10:00 還停在 09:22', pi('10:00', {}, { z: 98, t: at('09:22') })], ['波段帳只有買價', pi('10:00', {}, { z: 98, bid: true })], ['波段帳抱 59 天、沒有報價', pi('10:00', { days: 59, expireTomorrow: true }, null)]]) ok(`2 ${name}：不能當成沒事`, !quiet(x), x);
  for (const [name, x] of [['收盤跌破、盤中沒有報價', pi('10:00', { broke: true, last: 88 }, null)], ['滿 60 天、只有買價', pi('10:00', { expire: true }, { z: 97, bid: true })], ['滿 60 天、價格是 09:22 的', pi('10:00', { expire: true }, { z: 97, t: at('09:22') })], ['13:22 低於停損、只有買價', pi('13:22', {}, { z: 89, bid: true })]]) ok(`2 ${name}：不寫賣單的價錢`, !ord(x) && !quiet(x), x);
  { const x = pi('10:00', {}, { z: 89 }, { prev: PREV, asked: ['a'] }), y = pi('10:00', {}, { z: 98 }, { prev: PREV, asked: ['a'] }); ok('2 Telegram 今天叫過的：首頁請你先核對，漲回來也一樣', x.k === 'ask' && y.k === 'ask' && /成交/.test(all(y)), [x, y]); }
  { const x = pi('08:30', { broke: true, last: 88 }, null); ok('2 正例：開盤前可以用核對過的昨天收盤', x.k === 'do' && /88/.test(x.act), x); } ok('2 正例：價格恢復就回到平常', oi('10:00', { stop: 80 }, q(100)).k === 'calm' && pi('10:00', {}, { z: 98 }).k === 'calm');

  if (T.keepTrade) { const now = at('10:00'), last = {}, f = (x, d = 0) => T.keepTrade({ 9997: x }, last, now + d * 60000)['9997'], bid = { z: 88, bid: true, t: now }; f({ z: 97, bid: false, t: now - 60000 }); const a = f(bid), b = f(bid, 20), c = T.keepTrade({ 9998: bid }, last, now)['9998'];
    ok('2 冷門股這一刻只有買價：沿用 15 分鐘內真的成交過的價格和時間，不拿買價代替；超過就算看不到', a.z === 97 && a.t === now - 60000 && a.kept && !a.bid && b.bid && c.bid, [a, b, c]);
    const x = pi('10:00', {}, a), y = pi('10:00', { expire: true }, a); ok('2 沿用的價格：可以看有沒有事，不能寫成賣單的價錢', x.k === 'calm' && y.k === 'ask' && !ord(y), [x, y]); }

  // 3. 分批
  { const x = oi('10:00', { b1: 104, stop: 80 }, q(100, { h: 106 }), { set: new Date(at('09:50')).toISOString(), seen: seen({ from: at('09:50'), base: { 9999: { h: 106, l: 99 } } }) }); ok('3 存表之前到過的高點：不叫賣', x.k !== 'do', x); }
  { const x = oi('10:00', { b1: 104, stop: 80 }, q(104, { h: 106 }), { set: new Date(at('09:50')).toISOString(), seen: seen({ from: at('09:50'), base: { 9999: { h: 106, l: 99 } } }) }); ok('3 正例：存表之後真的成交在 104：叫賣', x.k === 'do' && /104/.test(x.act), x); }
  { const x = oi('10:00', { b1: 104, b2: 106, stop: 80 }, q(105, { h: 107 })); ok('3 兩個價錢都到了：先核對，不直接叫賣一份', x.k === 'ask' && /104/.test(all(x)) && /106/.test(all(x)), x); }
  { const x = oi('10:00', { b1: 104, stop: 80 }, q(104)); ok('3 正例：第一次到價，寫出那一份的價錢', x.k === 'do' && /104/.test(x.act), x); ok('3 先看委託、再看成交，才下單；張數照一開始分好的', x.steps.findIndex(s => /委託/.test(s)) >= 0 && x.steps.findIndex(s => /委託/.test(s)) < x.steps.findIndex(s => /價格填/.test(s)) && /一開始就分好/.test(all(x)) && /不要拿剩下的再除以三/.test(all(x)), x); }
  { const L = clock('10:00', now => T.orderItems({ ...tbl(PREV, [{ b1: 104, stop: 80 }, { b1: 106, stop: 80 }]), seen: seen() }, { 9999: { ...q(107), t: now - 60000 } }, now, W)); ok('3 同一檔兩列：不給任何賣價，只請你重新存', L.length === 1 && L[0].k === 'ask' && !ord(L[0]), L); }
  for (const [name, s] of [['同一批今天用別的價錢叫過', { told: ['9999:b1:103'] }], ['監控那邊今天叫過', { mon: ['9999'] }], ['今天的紀錄讀不到', null]]) { const x = oi('10:00', { b1: 104, stop: 80 }, q(104), { seen: s ? seen(s) : { lost: true } }); ok(`3 ${name}：先核對，不直接叫你掛`, x.k === 'ask' && !ord(x), x); }

  // 4. 整點停損
  const b13 = c => ({ seen: seen({ bar: { end: 780, c: c == null ? {} : { 9999: c } } }) }), h = (hm, z, o, r = {}) => oi(hm, { stop: 95, ...r }, q(z), o);
  { const x = h('13:02', 93, b13(94)); ok('4 13:02，13:00 那根收 94、現在 93、停損 95：要現在核對，不能等收盤', x.k === 'ask' && !/賣，等收盤/.test(x.act) && /13:00/.test(all(x)), x); }
  { const x = h('13:02', 96, b13(94)); ok('4 那一小時跌破、現在漲回停損上面：不叫賣', x.k !== 'do' && !ord(x), x); } { const x = h('13:15', 93, b13()); ok('4 查不到 13:00 那根：請你核對，不能等收盤', x.k === 'ask' && /13:00/.test(all(x)), x); }
  { const x = h('10:02', 93, { seen: seen() }); ok('4 10:02 還沒查到 10:00 那根：先看 10:00，不跳到 11:00', !/11:00/.test(all(x)) && /10:00/.test(all(x)), x); }
  for (const [hm, e, nx] of [['10:05', 600, '11:00'], ['11:05', 660, '12:00'], ['12:05', 720, '13:00']]) { const s = c => ({ seen: seen({ bar: { end: e, c: { 9999: c } } }) }), x = h(hm, 93, s(94)), y = h(hm, 93, s(96)); ok(`4 ${hm} 那根跌破：現在就核對`, x.k === 'ask' && /停損到了/.test(x.act), x); ok(`4 正例：${hm} 那根沒跌破：等 ${nx}`, y.k === 'wait' && y.why.includes(nx), y); }
  { const x = h('13:05', 97, { seen: seen({ told: ['9999:h780:95'] }) }), y = oi('13:05', { stop: 95 }, null, { seen: seen({ told: ['9999:h780:95'] }) }); ok('4 Telegram 已經通知停損：漲回來或看不到價格，都還是請你核對', x.k === 'ask' && y.k === 'ask' && /Telegram/.test(all(y)), [x, y]); }
  { const x = h('13:02', 93, { seen: seen() }, { stopBy: 'close' }); ok('4 正例：看收盤的停損還是等收盤', x.k === 'wait' && /等收盤/.test(x.act), x); } { const x = h('09:30', 93, { seen: seen() }); ok('4 正例：盤中碰一下不叫賣', x.k === 'wait' && !ord(x), x); }

  // 5. 波段帳的時間和委託
  { const x = pi('08:30', { expire: true }, null); ok('5 昨天收盤就滿 60 天：9:00 前掛好', x.k === 'do' && /9:00/.test(all(x)), x); }
  { const due = { days: 59, expireTomorrow: true }, a = pi('10:00', due, { z: 98 }), b = pi('13:15', due, { z: 98 }), c = pi('13:27', due, { z: 98 }); ok('5 今天才滿 60 天：13:15 才叫，13:25 前寫 13:25、之後寫 13:30', a.k !== 'do' && b.k === 'do' && /13:25 前/.test(all(b)) && c.k === 'do' && !/13:25/.test(all(c)) && /13:30/.test(all(c)), [a, b, c]); }
  { const x = pi('13:22', {}, { z: 89 }); ok('5 13:22：不能再叫你等 13:20', x.k === 'do' && !/到 13:20|13:20 還沒/.test(all(x)), x); ok('5 改單：先確認取消，再用還沒賣掉的股數', /還沒賣掉的股數/.test(all(x)), x); }
  { const x = pi('10:00', { broke: true, last: 88 }, { z: 89, y: 88, u: 96.8, w: 79.2 }), s = all(x); ok('5 部分成交：確定取消、用還沒賣掉的股數、全部賣完才按「已賣」', /確定取消/.test(s) && /還沒賣掉的股數/.test(s) && /全部賣完，才/.test(s), x); }
  { const c = { prev: PREV, asked: ['a'] }, x = hm => all(pi(hm, {}, { z: 89, t: at('13:20') }, c)); ok('5 13:41 通知過的：可以掛盤後零股，不說今天不用動', /14:30/.test(x('13:41')) && !/不用再動|不用動/.test(x('13:41')), x('13:41')); ok('5 13:32 就先講 13:40 開始；14:40 不再叫你掛', /13:40/.test(x('13:32')) && !/14:30/.test(x('14:40')) && /明天/.test(x('14:40')), [x('13:32'), x('14:40')]); }

  // ── 畫面 ──
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end('{}'); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); });
  await new Promise(f => srv.listen(0, '127.0.0.1', f)); const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch();
  const st = (now, o) => ({ ver: VER, prevDay: PREV, now, scan: { date: PREV, buyOk: false, market: { trend: 1, close: 30000, upper: 31000, lower: 29000, flip: PREV }, hold: [], universe: { fresh: 850, want: 860 }, cands: [] }, positions: [], closed: [], cfg: { newBuys: false }, lost: { unsure: 0, failed: 0, void: 0, okAt: now - 3600e3 }, beat: { v: 2, ver: VER, at: now, idle: {}, bad: {}, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, now])) }, ...o });
  // d = { hm, st, orders, quote(代號) → MIS 欄位, hold() → true 就先卡住不回, act(p) }
  async function home(d) {
    const now = at(d.hm || '10:00'), ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); await ctx.addInitScript(k => { localStorage.setItem('warKey', 'k'); if (k) localStorage.setItem('homeKeep', JSON.stringify(k)); }, d.keep || null);
    const p = await ctx.newPage(); await p.clock.install({ time: now });
    await p.route(u => !u.href.startsWith(base), async r => {
      const u = new URL(r.request().url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) }).catch(() => {}); if (d.hold && d.hold(u.pathname)) return;
      const ask = [...new Set([...(u.searchParams.get('url') || '').matchAll(/tse_(\w+)\.tw/g)].map(m => m[1]))], z = await p.evaluate(() => Date.now()).catch(() => now);
      return u.pathname === '/swing/state' ? J({ ...(d.st || st(now)), now: z }) : u.pathname === '/orders' ? J(typeof d.orders === 'function' ? d.orders() : d.orders) : ask.length ? J({ msgArray: ask.map(c => d.quote && d.quote(c, z)).filter(Boolean) }) : J({ error: 'x' }, 501);
    });
    await p.goto(base + 'index.html'); await p.clock.runFor(400); await p.waitForTimeout(500); const see = () => p.evaluate(() => document.getElementById('today').innerText); if (d.act) await d.act(p, see); const t = await see(); await ctx.close(); return t;
  }
  const mis = (c, z, tm, o = {}) => ({ c, z: String(z), y: '100', u: '110', w: '90', h: String(z), l: String(z), v: '1000', tlong: String(tm), ...o }), O = (r, s) => ({ ...tbl(PREV, [r].flat()), seen: seen(s) });
  t = await home({ orders: O({ stop: 80 }), quote: c => mis(c, 100, at('13:30', PREV)) }); ok('2 首頁：只有昨天的價格，不說不用做任何事', !/不用做任何事/.test(t) && /看不出該不該賣/.test(t), t);
  { let on = false, mid; t = await home({ orders: O({ b1: 104, stop: 80 }), quote: (c, now) => mis(c, 104, now - 30000), hold: () => on, act: async (p, see) => { on = true; await p.evaluate(() => { load(); }); await p.waitForTimeout(200); mid = await see(); await p.clock.runFor(3500); await p.waitForTimeout(200); } }); ok('2 首頁：更新到一半，上一輪的 104 先蓋住', !/104 元/.test(mid), mid); ok('2 首頁：更新卡住 3 秒，舊的價錢不留著', !/104 元/.test(t), t); }
  { let z = 104, first; t = await home({ orders: O({ b1: 104, stop: 80 }), quote: (c, now) => (z ? mis(c, z, now - 30000) : null), act: async (p, see) => { z = 0; await p.clock.runFor(61000); await p.waitForTimeout(400); first = await see(); z = 100; await p.clock.runFor(61000); await p.waitForTimeout(400); } }); ok('2 首頁：價格斷掉就不給價錢，恢復就回到平常', !/價格 104/.test(first) && !/不用做任何事/.test(first) && /不用做任何事/.test(t), t); }
  t = await home({ orders: O({ code: '9997', b1: 104, stop: 80 }), st: st(at('10:00'), { positions: [po({ broke: true, last: 88 })] }), quote: (c, now) => mis(c, 104, now - 30000) }); ok('3 首頁：同一檔在兩本帳：分清楚之前不給賣單', !/價格填/.test(t) && /兩本帳/.test(t), t);
  t = await home({ hm: '08:30', orders: O([{ b1: 104, stop: 80 }, { b1: 106, stop: 80 }]), quote: c => mis(c, 100, at('13:30', PREV)), act: p => p.evaluate(() => { document.querySelector('.td-more').open = true; }) }); ok('3 首頁：開盤前，表有重複的那檔不能照著先掛', !/漲到 104|漲到 106/.test(t), t);
  t = await home({ hm: '13:15', keep: ['9999'], orders: O({ stop: 95 }, { bar: { end: 780, c: { 9999: 94 } } }), quote: (c, now) => mis(c, 93, now - 30000) }); ok('4 首頁：按過「還不想賣」又跌破停損：核對步驟留著，不說沒事', !/不用做任何事/.test(t) && /委託/.test(t) && /Telegram/.test(t), t);
  t = await home({ keep: ['9999'], orders: O({ b1: 104, stop: 80 }), quote: (c, now) => mis(c, 104, now - 30000) }); ok('4 正例：只是到了賣價，按過「還不想賣」就不再叫你賣', !/價格填/.test(t) && /還不想賣/.test(t), t);

  // ── 6. 存表：真的 Worker 程式 ＋ 處理帳頁 ──
  async function save(text, { tweak, kv = {}, twice, act } = {}) {
    E = mk({ orders: tbl(PREV, [{ stop: 90 }]), ...kv }); E.realTime = true; let posts = 0; const now = at('15:00', D), ctx = await b.newContext(); await ctx.addInitScript(() => localStorage.setItem('warKey', 'k'));
    const p = await ctx.newPage(); await p.clock.install({ time: now });
    await p.route(u => !u.href.startsWith(base), async r => {
      const q = r.request(), u = new URL(q.url()), H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; if (u.pathname !== '/orders') return r.abort(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H }); if (q.method() === 'POST') posts++;
      const a = await go(E, now, async () => { const x = await api.fetch(new Request('https://w.example/orders', { method: q.method(), headers: { 'X-Key': 'k' }, body: q.postData() || undefined }), E.env, {}); return { s: x.status, j: await x.json() }; });
      const x = tweak ? tweak(a, q.method(), posts) : a; return r.fulfill({ status: x.s, contentType: 'application/json', headers: H, body: JSON.stringify(x.j) }).catch(() => {});
    });
    const st = () => p.innerText('#orders-status'), press = async () => { await p.click('text=存到 Worker'); for (let i = 0; i < 8; i++) { await p.waitForTimeout(150); await p.clock.runFor(1100); } }; await p.goto(base + 'holdings.html'); await p.waitForTimeout(500);
    if (text != null) { await p.fill('#orders-text', text); await press(); if (twice) await press(); }
    const out = { t: await st(), top: await p.innerText('#orders-top'), posts, rows: E.kv.orders.rows.length }; await ctx.close(); return out;
  }
  const good = '9001 甲 104 - - 90\n9002 乙 - - - 80 收'; let r = await save(good); ok('6 正例：存好、再讀一次核對過，才出現 ✅，寫檔數和日期', /✅/.test(r.t) && /2 檔/.test(r.t) && r.rows === 2, r); ok('6 ✅ 那一行寫得出是哪一天的表', /12\/22/.test(r.t), r);
  r = await save('', {}); ok('6 框框是空的就按存：不會清掉，也沒有 ✅', !/✅/.test(r.t) && r.rows === 1 && r.posts === 0, r); r = await save('', { twice: true }); ok('6 真的要清空，再按一次；寫清楚 0 檔、不會提醒，不寫 ✅', !/✅/.test(r.t) && r.rows === 0, r);
  r = await save(good, { tweak: (a, m, k) => (m === 'GET' && k ? { s: 200, j: { ...a.j, rows: a.j.rows.slice(0, 1) } } : a) }); ok('6 再讀一次少一檔：不出現 ✅', !/✅/.test(r.t), r);
  r = await save(good, { tweak: (a, m, k) => (m === 'GET' && k ? { s: 200, j: { ...a.j, date: PREV } } : a) }); ok('6 再讀一次還是舊日期：不出現 ✅', !/✅/.test(r.t), r);
  r = await save(good, { tweak: (a, m, k) => (m === 'GET' && k ? { s: 503, j: { error: '讀不到' } } : a) }); ok('6 存完讀不到：不出現 ✅，也不說沒存', !/✅/.test(r.t), r);
  for (const [name, more] of [['有一檔還要確認', { need: [{ code: '9001', name: '甲', d: D, ref: 90, why: '減資', chg: true }] }], ['參考價紀錄讀不到', { needLost: true }], ['表還沒恢復', { chk: 'restored' }]]) { r = await save(good, { tweak: a => ({ s: a.s, j: { ...a.j, ...more } }) }); ok(`6 ${name}：不出現 ✅`, !/✅/.test(r.t) && /⚠/.test(r.t), r); }
  r = await save(null, { tweak: () => ({ s: 503, j: { error: '讀不到' } }) }); ok('6 處理帳頁讀不到表：最上面也要講', /讀不到/.test(r.top), r);
  // 真的 /orders 要給首頁今天的紀錄
  E = mk({ orders: two(PREV), ordersFired: { '9999:b1:104': D, bar: { day: D, end: 600, c: { 9999: 94 } }, tr: { day: D, k: { '9998:h600:95': { status: 'sent' }, '9998:b1:104': { status: 'failed' } } } } }); { const j = await go(E, at('10:05'), async () => (await api.fetch(new Request('https://w.example/orders', { headers: { 'X-Key': 'k' } }), E.env, {})).json()), s = j.seen || {}; ok('4 Worker 把今天講過的、整點收盤給首頁；明確失敗的不算講過', (s.told || []).join() === '9999:b1:104,9998:h600:95' && s.bar && s.bar.c['9999'] === 94, j); }
  await b.close(); srv.close();
  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`); process.exit(bad ? 1 : 0);
})();
