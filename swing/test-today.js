/*
 * 「每天更好用」測試：node swing/test-today.js（假資料，不連網路；要有 Playwright）
 *   掛單表過期的提醒（只講一次）、收盤對照寫最晚用到哪一天、首頁「今天的結論」
 *   SHOT=資料夾 會順便存截圖
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const { D, PREV, at, load, mk, go } = require('./fake.js');
const ROOT = path.join(__dirname, '..'), SHOT = process.env.SHOT, S = require('../states.js'), VER = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8').match(/^const VERSION = '([^']+)'/m)[1];
const T = require('../today.js'), log = console.log, ORDER = /賣 1\/3|現在掛|動作：|全部賣|明天照表賣/;
globalThis.localStorage = { getItem: () => null, setItem() {} }; globalThis.STATES = S; require('../war.js'); const W = globalThis.WAR;

(async () => {
  let n = 0, bad = 0, E, t;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 900)); };
  const X = await load(['ordersWatch', 'lastTableDay', 'ORDERS_MAX_AGE_DAYS']);

  // ── Worker ──
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o });
  const tbl = (date, rows, o = {}) => ({ date, set: `${date}T06:00:00.000Z`, rows: rows.map(row), ...o });
  const Q = (hm, d, L) => L.map(([c, z, y = 100]) => ({ c, z: String(z), y: String(y), u: String(y * 1.1), w: String(y * 0.9), h: String(Math.max(z, y)), l: String(Math.min(z, y)), v: '1000', tlong: String(at(hm, d)) }));
  const ow = (E, hm, d = D, L = [['9999', 100], ['9998', 100]]) => { E.rows = L.length ? Q(hm, d, L) : []; return go(E, at(hm, d), () => X.ordersWatch(E.env, at(hm, d))); };
  const old = o => tbl('2026-12-16', [{ b1: 104, stop: 95 }, { code: '9998', name: '測試二', stop: 95 }], o);
  E = mk({ orders: old() }); await ow(E, '09:05'); await ow(E, '09:06'); await ow(E, '13:32');
  ok('過期：第一天講一次，寫停了什麼、怎麼恢復，沒有叫賣', E.sent.length === 1 && /提醒已經停了/.test(E.sent[0]) && /13:32 收盤對照都停了/.test(E.sent[0]) && /存到 Worker/.test(E.sent[0]) && !ORDER.test(E.sent[0]), E.sent);
  for (const d of ['2026-12-23', '2026-12-24', '2026-12-28']) { await ow(E, '09:05', d); await ow(E, '11:00', d); }
  ok('同一張表，之後 6 天都不重複', E.sent.length === 1, E.sent);
  await ow(E, '09:05', '2026-12-29'); await ow(E, '09:06', '2026-12-29'); await ow(E, '09:05', '2026-12-30'); ok('第 7 天再講一次，隔天又安靜', E.sent.length === 2, E.sent);
  E.kv.orders = tbl('2026-12-24', [{ stop: 95 }]); await ow(E, '09:05', '2026-12-30'); ok('換一張也過期的表：重新講一次', E.sent.length === 3, E.sent);
  E = mk({ orders: old() }); await ow(E, '09:05', D, []); ok('沒看到今天開盤：不講，也不記成講過', !E.sent.length && !E.kv.ordersOld, E.sent); await ow(E, '09:05', '2026-12-23'); ok('隔天有開盤就講', E.sent.length === 1, E.sent);
  E = mk({ orders: old() }); E.tg = 'fail'; await ow(E, '09:05'); ok('推播失敗：不記成講過', !E.kv.ordersOld, E.kv.ordersOld); E.tg = 'ok'; await ow(E, '09:07'); ok('之後補送成功', E.sent.length >= 1 && E.kv.ordersOld.day === D, [E.sent, E.kv.ordersOld]);
  E = mk({ orders: old() }); E.putFail = k => k === 'ordersOld'; await ow(E, '09:05'); await ow(E, '09:06'); ok('紀錄寫不進去：當天還是只講一次', E.sent.length === 1, E.sent); E.putFail = null; await ow(E, '09:05', '2026-12-23'); ok('隔天最多再講一次', E.sent.length === 2, E.sent);
  for (const v of ['壞掉', { mark: 1 }, { mark: `2026-12-16/${old().set}`, day: '2027-05-01', low: 'x' }]) { E = mk({ orders: old(), ordersOld: v }); await ow(E, '09:05'); ok(`紀錄壞掉（${JSON.stringify(v).slice(0, 20)}）：寧可再講，不會永遠安靜`, E.sent.length === 1, E.sent); }
  E = mk({ orders: old() }); await ow(E, '10:05', D, [['9999', 92], ['9998', 91]]); await ow(E, '10:06', D, [['9999', 92], ['9998', 91]]);
  ok('兩檔低於舊停損：併成一則請核對', E.sent.length === 2 && E.sent.filter(x => /請先核對/.test(x) && /測試 9999/.test(x) && /測試二 9998/.test(x)).length === 1 && !E.sent.some(x => ORDER.test(x)), E.sent);
  await ow(E, '10:05', '2026-12-23', [['9999', 92], ['9998', 91]]); ok('隔天還在下面：不重複', E.sent.length === 2, E.sent);
  E = mk({ orders: old() }); await ow(E, '10:05', D, [['9999', 92], ['9998', 100]]); await ow(E, '10:20', D, [['9999', 92], ['9998', 91]]); ok('後來才跌下去的另外講，不連第一檔一起重講', E.sent.length === 3 && /測試二/.test(E.sent[2]) && !/測試 9999/.test(E.sent[2]), E.sent);

  const close = async (date, day) => { E = mk({ orders: tbl(date, [{ b1: 104, stop: 95 }]) }); await ow(E, '13:30', day); E.rows = Q('13:30', day, [['9999', 100]]); await go(E, at('13:36', day), () => X.ordersWatch(E.env, at('13:36', day))); return E.sent.find(x => /收盤對照/.test(x)) || ''; };
  t = await close('2026-12-21', '2026-12-22'); ok('收盤對照：平常寫最晚用到哪一天', /最晚用到 12\/25/.test(t) && !/⏰/.test(t), t);
  t = await close('2026-12-21', '2026-12-25'); ok('最後一天：第二行就講只用到今天', /⏰ 這張掛單表只用到今天/.test(t.split('\n')[1] || ''), t);
  t = await close('2026-12-18', '2026-12-22'); ok('星期五存的表，星期二是最後一天', /⏰/.test(t), t);
  const same = [...Array(400)].every((_, i) => { const d = new Date(Date.parse('2026-01-01') + i * 864e5).toISOString().slice(0, 10); return X.lastTableDay(d) === T.lastDay(d); });
  ok('網頁和 Worker 的天數規則一樣（逐日比 400 天）', same && X.ORDERS_MAX_AGE_DAYS === T.MAX_AGE);

  // ── 判斷 ──
  const NOW = at('10:00'), k = (o, d = D) => T.tableState(o, d).k;
  ok('掛單表狀態：正常、最後一天、過期、空的、還原的、讀不到', k(tbl('2026-12-21', [{}])) === 'ok' && k(tbl('2026-12-18', [{}])) === 'last' && k(tbl('2026-12-17', [{}])) === 'old' && k({ rows: [] }) === 'none' && k({ ...tbl(D, [{}]), chk: 1 }) === 'chk' && k(null) === 'lost' && k({ rows: [{}] }) === 'lost');
  Date.now = () => NOW; const lv = (z, o = {}) => ({ 9999: { z, h: z, l: z, y: 100, t: NOW - 60000, traded: true, ...o } }), it = (r, L, o = {}) => T.orderItems({ ...tbl('2026-12-21', [r]), ...o }, L, NOW, W)[0];
  for (const [name, r, L, o, want] of [
    ['在停損上面：續抱', { stop: 90, b1: 110 }, lv(100), {}, ''], ['在停損下面：先核對', { stop: 95 }, lv(94), {}, '🔴'], ['今天到過第一批', { stop: 90, b1: 105 }, lv(102, { h: 105 }), {}, '🟠'],
    ['離停損不到 2%', { stop: 99 }, lv(100), {}, '🟠'], ['沒有價格', { stop: 90 }, {}, {}, '🟡'], ['只有買價', { stop: 95 }, lv(94, { bid: true }), {}, '🟡'], ['昨天的成交價在停損下面', { stop: 95 }, lv(94, { t: at('13:30', PREV) }), {}, '🟡'],
    ['昨天的最高價不算今天到價', { stop: 80, b1: 105 }, lv(100, { h: 105, t: at('13:30', PREV) }), {}, ''], ['參考價有變動', { stop: 95 }, lv(94), { need: [{ code: '9999', why: '除權息' }] }, '🟡'], ['參考價紀錄讀不到', { stop: 95 }, lv(94), { needLost: true }, '🟡']]) ok('處理帳 ' + name, it(r, L, o).lv === want && !ORDER.test(it(r, L, o).act), it(r, L, o));
  ok('過期的表：不對照', !T.orderItems(old(), lv(94), NOW, W).length);
  const sc = o => ({ date: PREV, buyOk: true, market: { trend: 1, close: 30000, upper: 31000, lower: 29000, flip: PREV }, hold: [], universe: { fresh: 850, want: 860 }, cands: [{ code: '8888', name: '候選甲', limit: 51.5, stop: 46.5, close: 50 }], ...o });
  const st = o => ({ ver: VER, prevDay: PREV, now: NOW, scan: sc(), positions: [], closed: [], cfg: { newBuys: true }, lost: { unsure: 0, failed: 0, void: 0, okAt: NOW - 3600e3 }, beat: { v: 2, ver: VER, at: NOW, idle: {}, bad: {}, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, NOW])) }, ...o }), en = (o, radar) => T.entry({ S: st(o), radar, now: NOW, W });
  ok('進場：條件都對、又已解除限制，才會說有', en({}).go);
  for (const [name, o, r] of [['不開新倉', { cfg: { newBuys: false } }], ['維護中', { maint: true }], ['鎖住', { locked: true }], ['名單太舊', { scan: sc({ date: '2026-12-18' }) }], ['不能確定上一個交易日', { prevDay: '' }], ['名單不完整', { scan: sc({ partial: ['缺上櫃'] }) }], ['大盤空', { scan: sc({ buyOk: false }) }], ['雷達偏空', {}, { A: { swingMult: 0 } }], ['沒有符合的', { scan: sc({ cands: [] }) }], ['還沒掃描', { scan: null }]]) ok('不進場：' + name, !en(o, r).go && /空手/.test(en(o, r).side), en(o, r));
  ok('讀不到：不進場', !T.entry({ S: null, now: NOW, W }).go);
  const ds = (date, hm, prev = PREV) => T.dataState({ scan: { date }, prevDay: prev }, at(hm)).level;
  ok('資料日期：早上看昨天的正常、傍晚還是昨天的要講、更舊的紅燈、不能確定就未確認', ds(PREV, '10:00') === 'ok' && ds(PREV, '15:30') === 'warn' && ds(D, '15:30') === 'ok' && ds('2026-12-18', '10:00') === 'bad' && ds(PREV, '10:00', '') === 'unknown' && ds('2026-12-25', '10:00') === 'bad');
  const tr = (n, r) => Array.from({ length: n }, (_, i) => ({ retPct: r(i), pnl: 1, sellDate: `2026-11-${String(i % 28 + 1).padStart(2, '0')}` }));
  ok('成績：不到 30 筆不下結論、賠的紅燈、沒有交易寫不知道', T.score(tr(29, () => 5), W).level === 'unknown' && T.score(tr(30, () => -1), W).level === 'bad' && T.score(tr(40, () => 2), W).level === 'ok' && T.score([], W).level === 'unknown' && T.score(undefined, W).level === 'unknown');
  const po = o => ({ id: 'a', code: '9997', name: '範例丙', mkt: 'tse', date: '2026-12-01', price: 100, shares: 1000, A: 4, adj: 1, days: 10, lastDate: PREV, last: 98, stop: 90, initStop: 90, hiClose: 105, ...o });
  const rk = (P, closed, cap = 1e6) => { const f = W.swingCfg; W.swingCfg = () => ({ capital: cap }); const r = T.risk({ positions: P, closed }, {}, W); W.swingCfg = f; return r; };
  let r = rk([po()], [{ pnl: 20000 }]); ok('風險：跌到停損少 8,000、佔 0.8%、吐回 40%', r.level === 'ok' && /8,000/.test(r.lines[0]) && /0\.8%/.test(r.lines[0]) && /40%/.test(r.lines[1]), r);
  r = rk([po()], [{ pnl: 5000 }]); ok('風險：會把之前賺的全吐回去，要講', r.level === 'warn' && /全部吐回去/.test(r.lines[1]), r);
  ok('風險：達到 10% 紅燈、5% 橘燈、沒設總資金未確認、要核對的不算進去', rk([po()], [], 80000).level === 'bad' && rk([po()], [], 150000).level === 'warn' && rk([po()], [], 0).level === 'unknown' && /沒有算進去/.test(rk([po({ chk: 'split', err: '減資' })], []).lines.join()));
  delete Date.now; Date.now = () => new Date().getTime();

  // ── 首頁和處理帳頁畫面 ──
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (q.url.startsWith('/picks/')) { const j = PK[path.basename(f)]; r.writeHead(j ? 200 : 404, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(j || {})); } if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); });
  let PK = {}; await new Promise(f => srv.listen(0, '127.0.0.1', f));
  const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch();
  const picks = { 'latest.json': { updated: 'x', days: [{ date: PREV, picks: ['甲', '乙', '丙'].map((x, i) => ({ group: 'a', code: `800${i + 1}`, name: `觀察${x}`, pct: 5.2 - i, volX: 3.4 - i / 2 })) }] }, 'history.json': { a: { year: { days: [0, 0, 0, 0, { win: 41.9, avg: -0.11 }] } } } };
  const radar = { v: 1, mode: 'eve', date: PREV, score: 1, state: { icon: '🟡', label: '觀望', lvl: 'yellow' }, tt: { trend: 1 }, head: 'x', A: { swing: 'x', swingMult: 1, swingHeld: '看收盤。', hold: '照掛單表。' }, lights: [], levels: null, cover: { total: 17, n: 17, miss: [], missW: 0, weak: false } };
  const book = { '9001': [94, 100], '9002': [104, 100], '9003': [100, 100], '9997': [98, 98] }, names = { 9001: '範例甲', 9002: '範例乙', 9003: '範例丁' };
  const orders = date => ({ ...tbl(date, [{ code: '9001', name: '範例甲', b1: 108, stop: 95 }, { code: '9002', name: '範例乙', b1: 104, b2: 109, stop: 92 }, { code: '9003', name: '範例丁', b1: 109, stop: 91 }]) });
  async function page(file, d, shot, w = 390) {
    PK = d.picks || {}; const now = d.now || NOW, ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1 });
    await ctx.addInitScript(() => { localStorage.setItem('warKey', 'k'); localStorage.setItem('ttRisk', '{"capital":1000000}'); });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.clock.install({ time: now });
    await p.route(u => !u.href.startsWith(base), r => {
      const u = new URL(r.request().url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) });
      if (!d.st) return r.abort();
      const ask = [...(u.searchParams.get('url') || '').matchAll(/tse_(\w+)\.tw/g)].map(m => m[1]);
      return u.pathname === '/swing/state' ? J(d.st) : u.pathname === '/radar/state' ? J({ radar }) : u.pathname === '/orders' ? (d.orders ? J(d.orders) : J({ error: '讀不到' }, 503)) : ask.length ? J({ msgArray: ask.filter(c => book[c]).map(c => Q('10:00', D, [[c, ...book[c]]])[0]).map(m => ({ ...m, tlong: String(now - 30000) })) }) : J({ error: 'x' }, 501);
    });
    await p.goto(base + file); await p.clock.runFor(400); await p.waitForTimeout(600);
    if (SHOT && shot) await (file === 'index.html' && !d.full ? p.screenshot({ path: `${SHOT}/${shot}.png`, clip: await p.evaluate(() => { const r = document.getElementById('today').getBoundingClientRect(); return { x: 0, y: 0, width: innerWidth, height: r.bottom + scrollY + 16 }; }), fullPage: true }) : p.screenshot({ path: `${SHOT}/${shot}.png` }));
    const t = await p.evaluate(() => (document.getElementById('today') || document.getElementById('orders-top')).innerText); const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    await ctx.close(); return t + (errs.length ? '【頁面錯誤】' + errs.join() : '') + (over ? '【超出螢幕】' : '');
  }
  const no = { newBuys: false }, live = o => st({ cfg: no, positions: [po()], closed: tr(6, i => (i % 2 ? 6 : -3)).map((x, i) => ({ ...x, id: i, code: '9990', name: '舊', pnl: i % 2 ? 9000 : -4000 })), scan: sc({ hold: Object.keys(names).map(c => ({ code: c, name: names[c], close: 100, trend: 1, upper: 110, lower: 90, flip: PREV })) }), ...o });
  t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks }, '1_平常的一天');
  ok('平常：不適合進場、空手、逐檔講怎麼辦、三檔只觀察、不列價位', /今天不適合進場/.test(t) && /空手/.test(t) && /範例甲 9001 準備處理，先核對/.test(t) && /範例乙 9002 減碼 1\/3/.test(t) && /續抱：.*範例丙.*範例丁/.test(t) && /觀察甲/.test(t) && /勝率 42%/.test(t) && /照著買沒有賺/.test(t) && /今天沒有要買的/.test(t) && /總經雷達用 12\/21 收盤/.test(t) && !/候選甲|51\.5/.test(t) && !/頁面錯誤|超出螢幕/.test(t), t);
  ok('最該處理的排第一個', t.indexOf('範例甲 9001') < t.indexOf('範例乙 9002'), t);
  t = await page('index.html', { st: live(), orders: orders('2026-12-16'), picks }, '2_掛單表過期'); ok('過期：首頁紅色寫出來，不照舊價位判斷', /掛單表過期了（12\/16 的，過了 6 天）/.test(t) && /存到 Worker/.test(t) && !/範例甲 9001/.test(t) && /請自己看券商 App/.test(t) && !/續抱：.*範例丁/.test(t), t);
  t = await page('index.html', { st: live(), orders: orders('2026-12-18'), picks }, '3_掛單表最後一天'); ok('最後一天：先講，照樣逐檔判斷', /只用到今天/.test(t) && /範例甲 9001/.test(t), t);
  t = await page('index.html', { st: live(), picks: {} }); ok('掛單表、前三名讀不到：寫讀不到，其他照常', /掛單表讀不到/.test(t) && /前三名讀不到/.test(t) && /今天不適合進場/.test(t) && !/頁面錯誤/.test(t), t);
  t = await page('index.html', { st: null }); ok('整個讀不到：今天先不操作', /讀不到資料，今天先不操作/.test(t) && !/續抱/.test(t), t);
  t = await page('index.html', { st: live({ cfg: { newBuys: true } }), orders: orders('2026-12-21'), picks }); ok('以後解除限制：才列限價和停損，目標價和預期報酬寫沒有', /候選甲 8888：限價 ≤ 51\.5/.test(t) && /目標價：沒有/.test(t) && /還沒證明/.test(t), t);
  radar.A.swingMult = 0; t = await page('index.html', { st: live({ cfg: { newBuys: true } }), orders: orders('2026-12-21'), picks }); radar.A.swingMult = 1; ok('首頁真的有用到雷達：偏空就不進場', /總經雷達偏空/.test(t) && !/51\.5/.test(t), t);
  t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks }, '4_電腦畫面', 1280); ok('電腦寬度正常', !/頁面錯誤|超出螢幕/.test(t), t);
  t = await page('holdings.html', { st: live(), orders: orders('2026-12-16') }, '5_處理帳過期'); ok('處理帳頁最上面講過期', /掛單表過期了/.test(t) && !/頁面錯誤/.test(t), t);
  t = await page('holdings.html', { st: live(), orders: orders('2026-12-21') }); ok('處理帳頁：表正常就不多一條', t.trim() === '', t);
  await b.close(); srv.close();
  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`); process.exit(bad ? 1 : 0);
})();
