/*
 * 「每天更好用」測試：node swing/test-today.js（假資料，不連網路；要有 Playwright）
 *   掛單表過期的提醒（只講一次）、收盤對照寫最晚用到哪一天、首頁給不懂股票的人看的那一塊（today.js）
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
    ['在停損上面：不用動', { stop: 90, b1: 110 }, lv(100), {}, 'calm'], ['在停損下面：先不要賣，等通知', { stop: 95 }, lv(94), {}, 'wait'], ['今天到過第一批：叫你賣三分之一', { stop: 90, b1: 105 }, lv(102, { h: 105 }), {}, 'do'],
    ['離停損不到 2%', { stop: 99 }, lv(100), {}, 'near'], ['沒有價格', { stop: 90 }, {}, {}, 'blind'], ['只有買價', { stop: 95 }, lv(94, { bid: true }), {}, 'blind'], ['盤中只有昨天的成交價', { stop: 95 }, lv(94, { t: at('13:30', PREV) }), {}, 'blind'],
    ['昨天的最高價不算今天到價', { stop: 80, b1: 105 }, lv(100, { h: 105, t: at('13:30', PREV) }), {}, 'blind'], ['參考價有變動', { stop: 95 }, lv(94), { need: [{ code: '9999', why: '除權息' }] }, 'ask'], ['參考價紀錄讀不到', { stop: 95 }, lv(94), { needLost: true }, 'ask']]) ok('處理帳 ' + name, it(r, L, o).k === want, it(r, L, o));
  { const sn = { seen: { day: D, from: 0, told: [], base: {}, bar: { end: 600, c: { 9999: 96 } }, mon: [] } }, a = it({ stop: 95 }, lv(94), sn), b = T.orderItems({ ...tbl('2026-12-21', [{ stop: 95 }]), ...sn }, lv(94), NOW, W, false)[0], c = it({ stop: 95, stopBy: 'close' }, lv(94)), d = it({ b1: 104, b2: 109, stop: 90 }, lv(108, { h: 110 }));
    ok('跌破停損：寫下一個整點，不叫現在賣；通知壞了就改成自己看', /現在先不要賣，等 Telegram 通知/.test(a.act) && /11:00/.test(a.why) && /有通知才賣/.test(a.steps.join()) && /自己打開元大/.test(b.steps.join()) && /等收盤/.test(c.act) && /13:32/.test(c.steps.join()), [a, b, c]);
    ok('兩個價錢都到了：不直接叫賣，一份一份核對', d.k === 'ask' && /104 元和 109 元/.test(d.act) && /各賣了沒/.test(d.steps.join()), d); }
  { const L = lv(102, { h: 105, t: at('13:30') }); Date.now = () => at('13:45'); const late = T.orderItems(tbl('2026-12-21', [{ stop: 90, b1: 105 }]), L, at('13:45'), W)[0]; Date.now = () => NOW; ok('收盤後到過賣價：只請你看成交，不叫你現在掛單', late.k === 'ask' && !/選「限價/.test(late.steps.join()), late); }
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
  // 網頁的「上一個交易日」是從 Worker 的回覆記下來的，先給它一次
  { const f = globalThis.fetch, g = globalThis.localStorage; globalThis.localStorage = { getItem: () => 'k', setItem() {} }; globalThis.fetch = async () => new Response(JSON.stringify({ prevDay: PREV })); await W.api('state'); globalThis.fetch = f; globalThis.localStorage = g; }
  const pi = (o, z, hm = '10:00', L = {}) => { const now = at(hm); Date.now = () => now; const r = T.posItems([po(o)], z == null ? {} : { 9997: { z, y: o.last || 98, u: 107.8, w: 88.2, t: now - 60000, traded: true, ...L } }, { date: PREV }, now, W)[0]; Date.now = () => NOW; return r; };
  for (const [name, a, want, re] of [['沒事', [{}, 98], 'calm', /./], ['昨天收盤跌破、開盤前', [{ broke: true, last: 88 }, null, '08:30'], 'do', /全部賣掉，價格 88 元.*開盤前掛好.*就是 1,000 股/], ['昨天收盤跌破、盤中用現在的價格', [{ broke: true, last: 88 }, 89], 'do', /價格 89 元.*現在就掛/],
    ['昨天收盤跌破、收盤後', [{ broke: true, last: 88 }, null, '20:00'], 'do', /下一個開盤日/], ['盤中跌到停損下面：先等', [{}, 89], 'wait', /13:20 再看一次/], ['過 13:20 還在下面', [{}, 89, '13:22'], 'do', /13:30 前要賣掉/], ['過 13:20 但只有買價', [{}, 89, '13:22', { bid: true }], 'blind', /不是最新/], ['要先核對的', [{ chk: 'split', err: '減資', broke: true }, 89], 'ask', /先不要賣/],
    ['滿 60 天', [{ expire: true }, 98], 'do', /60 天.*13:30 前/], ['天數不能確定', [{ days: 58, unk: 3 }, 98], 'ask', /不是叫你賣/], ['沒有價格', [{ lastDate: '2026-12-15', adj: undefined }, null], 'blind', /看不到/], ['快到停損', [{ last: 91 }, 91], 'near', /還不用賣/]]) { const x = pi(...a), t = [x.act, x.why, ...x.steps].join(' '); ok('波段帳 ' + name, x.k === want && re.test(t + ' '), x); }
  let r = rk([po()], [{ pnl: 20000 }]); ok('風險：跌到停損少 8,000、佔 0.8%、吐回 40%', r.level === 'ok' && /8,000/.test(r.lines[0]) && /0\.8%/.test(r.lines[0]) && /40%/.test(r.lines[1]), r);
  r = rk([po()], [{ pnl: 5000 }]); ok('風險：會把之前賺的全吐回去，要講', r.level === 'warn' && /全部吐回去/.test(r.lines[1]), r);
  ok('風險：達到 10% 紅燈、5% 橘燈、沒設總資金未確認、要核對的不算進去', rk([po()], [], 80000).level === 'bad' && rk([po()], [], 150000).level === 'warn' && rk([po()], [], 0).level === 'unknown' && /沒有算進去/.test(rk([po({ chk: 'split', err: '減資' })], []).lines.join()));
  delete Date.now; Date.now = () => new Date().getTime();

  // ── 首頁的五塊：加權關鍵價、資金面、籌碼面、量價面、趨勢面（假的雷達資料） ──
  const LEVELS = () => ({ close: 30000, up: [{ p: 30420, why: '5 日高點' }, { p: 31180, why: '20 日高點' }], down: [{ p: 29650, why: '月線' }, { p: 28800, why: '季線／12-10 跳空缺口下緣' }] });
  const LIGHTS = () => [['資金', '美元指數', 0, '98.2，月線附近（月線 98.4）'], ['資金', '新台幣', 1, '31.2，升值、在月線下（月線 31.5）'], ['資金', '外資現貨', -1, '5 日賣超 820 億（占成交 -3.6%）'], ['資金', '美股攻防', 1, '資金在攻擊型（科技領先 +4.1%）'], ['資金', '費城半導體', 1, '7,850，站上月線和季線（月線 7,600、季線 7,300）'], ['資金', '美債 10 年殖利率', 0, '4.1%，20 日降 6 bp'], ['資金', '信用利差', 0, '平穩'],
    ['籌碼', '融資減不夠', 0, '大盤 5 日 +1.2%、融資 +0.6%'], ['籌碼', '融資追價', 0, '沒有追價'], ['籌碼', '融資大減（去槓桿）', 0, '融資 10 日 +0.9%'], ['籌碼', '融資維持率（估計）', 0, '約 158%（上市，估計值）：160% 以下，先做大型股'], ['籌碼', '外資台指期', -1, '淨空單 42,000 口（5 日加空 16,500）'],
    ['價量', '指數與個股背離', 0, '站上月線的股票 52%'], ['價量', '紅 K / 黑 K 家數', 0, '紅 K 480、黑 K 510'], ['價量', '破底的量', 0, '近 3 天沒有破 20 日低點'], ['價量', '量能', 0, '5 日均量 6,100 億（60 日均 5,900 億）'], ['趨勢', '大盤日線＋季線', 1, '日線多、站上季線 28,800']].map(([g, name, v, why]) => ({ g, name, v, w: 1, why }));
  const rb = o => ({ mode: 'eve', date: PREV, made: `${PREV}T13:50:00.000Z`, lights: LIGHTS(), levels: LEVELS(), ...o }), txt = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), m5 = (b, hm = '08:00', s = { prevDay: PREV }, wait, d) => txt(T.market5(b, s, at(hm, d), W, wait)), age = (o, hm = '08:00', s = { prevDay: PREV }, d) => T.radarAge(rb(o), s, at(hm, d)).level;
  { const src = fs.readFileSync(path.join(ROOT, 'radar/rules.js'), 'utf8'), real = [...src.matchAll(/add\('\w+', '([^']+)', '([^']+)'/g)].map(m => m[1] + m[2]).sort();
    ok('五塊：每一面該有哪幾項，跟雷達程式一樣', real.length === 17 && JSON.stringify(real) === JSON.stringify(T.FACE.flatMap(f => f[3].map(x => f[0] + x)).sort()), real); }
  t = m5(rb()); ok('五塊都有，順序對，各有一句白話和原本的數字', /加權關鍵價.*資金面.*籌碼面.*量價面.*趨勢面/.test(t) && /收在 30,000 點。漲過 30,420 算變強；跌破 29,650 算變弱。這是收盤的點數，不是現在的/.test(t) && /🟢 偏好：錢比較願意往股市流（7 項裡，3 項好、1 項不好、3 項普通）/.test(t) && /🔴 稍微偏不好：大戶或借錢/.test(t) && /🟡 普通：/.test(t) && /整個股市最近往上走/.test(t) && /31,180 （20 日高點）/.test(t) && /5 日賣超 820 億/.test(t), t);
  ok('五塊：不留「先做大型股、可以做」這種買進建議', !/先做大型股|可以做/.test(t + m5(rb({ lights: LIGHTS().map(x => ({ ...x, why: x.why.replace('160% 以下，先做大型股', '160% 以上，中小型股可以做') })) }))), t);
  ok('資料時間：最新的正常、舊的紅、不能確定就說不確定、日期怪的紅', age({}) === 'ok' && age({ date: '2026-12-18' }) === 'bad' && age({}, '08:00', { prevDay: '' }) === 'unknown' && age({ date: '2026-12-25' }) === 'bad' && age({ date: undefined }) === 'unknown' && age({ made: `${D}T05:00:00.000Z` }) === 'bad' && age({ date: D, made: `${D}T13:50:00.000Z` }, '22:00') === 'ok');
  ok('資料時間：08:15 還沒有今早的、22:15 還沒有今天收盤的，要講；星期六不講', age({}, '08:14') === 'ok' && age({}, '08:15') === 'warn' && age({ mode: 'morn', made: `${PREV}T23:50:00.000Z` }, '10:00') === 'ok' && age({ mode: 'morn', made: `${PREV}T23:50:00.000Z` }, '22:15') === 'warn' && age({ date: '2026-12-25' }, '10:00', { prevDay: '2026-12-25' }, '2026-12-26') === 'ok');
  t = m5(rb({ date: '2026-12-18' }), '10:00'); ok('舊資料：紅框，五塊都標舊，沒有綠燈黃燈的結論', /⛔ 這是 12\/18 的舊資料，12\/21 收盤的還沒算進來/.test(t) && (t.match(/舊資料，只能參考/g) || []).length === 5 && !/🟢 (稍微)?偏好|🔴 (稍微)?偏不好|🟡 普通/.test(t), t);
  t = m5(null); ok('讀不到：五塊都寫讀不到，不寫好壞', (t.match(/⚪ 讀不到/g) || []).length === 5 && /不知道整個股市的狀況/.test(t) && !/偏好|普通/.test(t), t); t = m5(null, '10:00', {}, true); ok('還在讀：寫讀取中，不說壞掉', /讀取中/.test(t) && !/讀不到/.test(t), t);
  t = m5(rb({ lights: LIGHTS().filter(x => x.name !== '外資台指期' && x.g !== '趨勢') })); ok('少一項：那一面不下結論、寫缺什麼；整面沒有就寫沒有資料；其他照常', /少了 1 項資料，先不下結論（4 項裡/.test(t) && /沒有資料：外資台指期/.test(t) && /這一塊這次沒有資料/.test(t) && /🟢 偏好：錢/.test(t), t);
  for (const [name, o, re] of [['沒有關鍵價', { levels: null }, /沒有算出關鍵價，不要自己猜/], ['上面沒有價', { levels: { ...LEVELS(), up: [] } }, /上面沒有算出關鍵價；跌破 29,650/], ['價格壞掉', { levels: { close: 'x', up: 1 } }, /不要自己猜/], ['上下放反', { levels: { close: 30000, up: [{ p: 29000 }], down: [{ p: 'x' }, null] } }, /不要自己猜/], ['燈號壞掉', { lights: [null, { g: '資金', name: '新台幣', v: 'x' }] }, /資金面.*這一塊這次沒有資料/]]) { t = m5(rb(o)); ok('五塊 ' + name, re.test(t) && !/NaN|undefined|null/.test(t), t); }
  t = T.market5(rb({ lights: [{ g: '資金', name: '<img src=x>', v: 1, why: '<script>' }], levels: { close: 30000, up: [{ p: 30100, why: '<b onclick=1>' }], down: [] } }), { prevDay: PREV }, at('08:00'), W); ok('五塊：外來文字不會變成程式', !/<img|<script|<b onclick/.test(t), t);

  // ── 首頁和處理帳頁畫面 ──
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (q.url.startsWith('/picks/')) { const j = PK[path.basename(f)]; r.writeHead(j ? 200 : 404, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(j || {})); } if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); });
  let PK = {}; await new Promise(f => srv.listen(0, '127.0.0.1', f));
  const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch();
  const picks = { 'latest.json': { updated: 'x', days: [{ date: PREV, picks: ['甲', '乙', '丙'].map((x, i) => ({ group: 'a', code: `800${i + 1}`, name: `觀察${x}`, pct: 5.2 - i, volX: 3.4 - i / 2 })) }] }, 'history.json': { a: { year: { days: [0, 0, 0, 0, { win: 41.9, avg: -0.11 }] } } } };
  const radar = { v: 1, mode: 'eve', date: PREV, score: 1, state: { icon: '🟡', label: '觀望', lvl: 'yellow' }, tt: { trend: 1 }, head: 'x', A: { swing: 'x', swingMult: 1, swingHeld: '看收盤。', hold: '照掛單表。' }, made: `${PREV}T13:50:00.000Z`, lights: LIGHTS(), levels: LEVELS(), cover: { total: 17, n: 17, miss: [], missW: 0, weak: false } };
  const book = { '9001': [94, 100], '9002': [104, 100], '9003': [100, 100], '9997': [98, 98] }, names = { 9001: '範例甲', 9002: '範例乙', 9003: '範例丁' };
  const orders = date => ({ ...tbl(date, [{ code: '9001', name: '範例甲', b1: 108, stop: 95 }, { code: '9002', name: '範例乙', b1: 104, b2: 109, stop: 92 }, { code: '9003', name: '範例丁', b1: 109, stop: 91 }]), seen: { day: D, from: 0, told: [], base: {}, bar: { end: 600, c: { 9001: 96 } }, mon: [] } });
  let RAW = [];      // 五塊下面的原始數字，保留原本的名稱，不算在白話檢查裡
  async function page(file, d, shot, w = 390, all = false) {
    PK = d.picks || {}; const now = d.now || NOW, ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1 });
    await ctx.addInitScript(() => { localStorage.setItem('warKey', 'k'); localStorage.setItem('ttRisk', '{"capital":1000000}'); });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.clock.install({ time: now });
    await p.route(u => !u.href.startsWith(base), r => {
      const u = new URL(r.request().url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) });
      if (!d.st) return r.abort();
      const ask = [...(u.searchParams.get('url') || '').matchAll(/tse_(\w+)\.tw/g)].map(m => m[1]);
      return u.pathname === '/swing/state' ? J(d.st) : u.pathname === '/radar/state' ? (d.radarFail ? r.abort() : J({ radar: { ...radar, ...d.radar } })) : u.pathname === '/orders' ? (d.orders ? J(d.orders) : J({ error: '讀不到' }, 503)) : ask.length ? J({ msgArray: ask.filter(c => book[c]).map(c => Q('10:00', D, [[c, ...book[c]]])[0]).map(m => ({ ...m, tlong: String(now - 30000) })) }) : J({ error: 'x' }, 501);
    });
    await p.goto(base + file); await p.clock.runFor(400); await p.waitForTimeout(600); if (d.act) await d.act(p);
    if (SHOT) await p.evaluate(() => { document.querySelector('header').style.position = 'static'; scrollTo(0, 0); });
    if (SHOT && d.face) await p.locator('.td-market').screenshot({ path: `${SHOT}/${d.face}.png` });
    if (SHOT && shot) await (file === 'index.html' && !d.full ? p.screenshot({ path: `${SHOT}/${shot}.png`, clip: await p.evaluate(() => { const r = document.querySelector('.td-more').getBoundingClientRect(); return { x: 0, y: 0, width: innerWidth, height: r.bottom + scrollY + 16 }; }), fullPage: true }) : p.screenshot({ path: `${SHOT}/${shot}.png` }));
    if (all) await p.evaluate(() => { document.querySelector('.td-more').open = true; });
    if (all && SHOT) await p.locator('.td-more').screenshot({ path: `${SHOT}/${all}.png` });
    if (all) { await p.clock.runFor(61000); await p.waitForTimeout(300); if (!await p.evaluate(() => document.querySelector('.td-more').open)) errs.push('重畫之後自己收起來了'); }
    RAW = await p.evaluate(() => [...document.querySelectorAll('.td-raw li')].map(x => x.innerText)); const t = await p.evaluate(() => (document.getElementById('today') || document.getElementById('orders-top')).innerText); const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    await ctx.close(); return t + (errs.length ? '【頁面錯誤】' + errs.join() : '') + (over ? '【超出螢幕】' : '');
  }
  const no = { newBuys: false }, live = o => st({ cfg: no, positions: [po()], closed: tr(6, i => (i % 2 ? 6 : -3)).map((x, i) => ({ ...x, id: i, code: '9990', name: '舊', pnl: i % 2 ? 9000 : -4000 })), scan: sc({ hold: Object.keys(names).map(c => ({ code: c, name: names[c], close: 100, trend: 1, upper: 110, lower: 90, flip: PREV })) }), ...o });
  // 沒解釋的術語不能出現在不用點開的地方（「」裡的是頁面和按鈕的名字，照畫面寫）
  const JARGON = /波段帳|處理帳|Worker|日線|K 棒|K 線|減碼|續抱|參考價|翻多|翻空|掃描|雷達|多方|空方|停損線|第一批|第二批|保留線|除權息|推播|排程|心跳/, plain = t => { for (const x of RAW) t = t.replace(x, ''); const m = t.replace(/「[^」]*」/g, '').match(JARGON); return m ? m[0] : ''; }, clean = t => !/頁面錯誤|超出螢幕/.test(t) && !plain(t);
  const calm = { '9001': [100, 100], '9002': [100, 100], '9003': [100, 100] }, keep = { ...book }, set = b => { for (const k of Object.keys(names)) book[k] = b[k]; };
  const quiet = { ...orders('2026-12-21'), rows: orders('2026-12-21').rows.map(r => ({ ...r, b1: 109, b2: null, stop: 90 })) };
  set(calm); t = await page('index.html', { st: live(), orders: quiet, picks }, '1_沒事的一天'); ok('沒事：第一句就是不用做任何事，也寫不要買', /12\/22（二）10:00\s+✅ 今天不用做任何事/.test(t) && /用到 12\/25/.test(t) && /不用動：.*範例丙.*範例甲/.test(t) && /不要買新的股票/.test(t) && !/⛔/.test(t) && clean(t), plain(t) + t);
  t = await page('index.html', { st: live(), orders: quiet, picks }, null, 390, '4_點開想看更多'); ok('點開才看得到：等到多少錢、最壞賠多少、三檔、有沒有賺；每分鐘重畫不會自己收起來', /漲到 109 元，每次賣三分之一；跌破 90 元/.test(t) && /8,000/.test(t) && /觀察甲/.test(t) && /100 次有 42 次賺，平均每次賠 0\.11%/.test(t) && /不建議照著買/.test(t) && !/頁面錯誤/.test(t), t);
  ok('點開也看得到：整個股市往哪邊、用哪天的收盤，還有沒有證明會賺的方法', /往上走（用 12\/21 收盤算的）/.test(t) && /還沒有哪個方法，證明能一直賺錢/.test(t), t);
  t = await page('index.html', { st: live({ scan: sc({ market: { trend: -1 }, buyOk: false, date: '2026-12-17' }) }), orders: quiet, picks }, null, 390, '4_股市往下'); ok('股市往下、資料又舊：照寫，並註明可能是舊的', /往下走（用 12\/17 收盤算的，可能是舊的）/.test(t), t);
  ok('三檔在沒點開時看不到，也沒有價位', !/觀察甲/.test(await page('index.html', { st: live(), orders: quiet, picks })));
  set(keep); t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks }, '2_有事要做');
  ok('有事：寫幾件、哪一檔、做什麼、多少錢、怎麼做', /今天有 1 件事要做/.test(t) && /範例乙 股票代號 9002\s+賣掉原本的三分之一，價格 104 元/.test(t) && /再看「成交」/.test(t) && /範例甲 股票代號 9001\s+現在先不要賣，等 Telegram 通知/.test(t) && /停損價＝/.test(t) && clean(t), plain(t) + t);
  t = await page('index.html', { st: live(), orders: orders('2026-12-16'), picks }, '3_掛單表過期'); ok('過期：紅框寫通知停了、哪幾檔看不出來，要做的事是換表和步驟，不寫不用做事', /到價通知停了，先做這 1 件事/.test(t) && /範例甲、範例乙、範例丁現在該不該賣，這裡看不出來/.test(t) && /更新掛單表/.test(t) && /對話裡說「更新掛單表」/.test(t) && !/不用做任何事|價格 104/.test(t) && clean(t), plain(t) + t);
  t = await page('index.html', { st: live(), orders: orders('2026-12-18'), picks }); ok('最後一天：叫你今天換表，其他照樣判斷', /今天之內換一份新的掛單表/.test(t) && /範例乙 股票代號 9002/.test(t) && clean(t), plain(t) + t);
  t = await page('index.html', { st: live(), orders: { rows: [] }, picks }); ok('沒有表：也算一件事', /存一份掛單表/.test(t) && !/不用做任何事/.test(t) && clean(t), plain(t) + t);
  t = await page('index.html', { st: live(), picks: {} }); ok('掛單表讀不到：講出來，不說沒事', /讀不到這張表/.test(t) && !/不用做任何事/.test(t) && clean(t), plain(t) + t);
  // 五塊在畫面上：不用點開就看得到，在「今天要做什麼」下面、「想做別的事」上面
  set(calm); { const five = /加權關鍵價[^]*資金面[^]*籌碼面[^]*量價面[^]*趨勢面/, pos = (t, a, b) => t.indexOf(a) >= 0 && t.indexOf(a) < t.indexOf(b);
    t = await page('index.html', { st: live(), orders: quiet, picks, radar: { mode: 'morn', made: `${PREV}T23:50:00.000Z` }, face: '8_五塊' }, '8_首頁有五塊'); ok('五塊：不用點「想看更多」就在，位置在要做的事下面', five.test(t) && pos(t, '今天不用做任何事', '整個股市現在怎麼樣') && pos(t, '今天這樣走', '加權關鍵價') && pos(t, '趨勢面', '想做別的事') && /加上最新的美股，今天 7:50 算好的/.test(t) && clean(t), plain(t) + t);
    t = await page('index.html', { st: live(), orders: quiet, picks, radar: { date: '2026-12-18' }, face: '9_五塊_舊資料' }); ok('五塊舊了：畫面有紅字，其他照常', /⛔ 這是 12\/18 的舊資料/.test(t) && five.test(t) && clean(t), plain(t) + t);
    t = await page('index.html', { st: live(), orders: quiet, picks, radarFail: true, face: '10_五塊_讀不到' }); ok('五塊讀不到：照實寫，要做的事照常', /這五塊的資料現在讀不到/.test(t) && /今天不用做任何事/.test(t) && five.test(t) && clean(t), plain(t) + t);
    t = await page('index.html', { st: live(), orders: quiet, picks }, null, 320); ok('最窄的手機也沒有超出螢幕', five.test(t) && clean(t), plain(t) + t); }
  // 帶你走、先攔一下、還不想賣
  { const g = (hm, k = 'ok', alarm = true, n = 0, d) => T.guide({ now: at(hm, d), k, alarm, n }), x = (hm, i, ...a) => g(hm, ...a).list[i][2];
    ok('帶你走：開盤前、盤中、收盤後照時間切', g('08:59').at === 0 && g('09:00').at === 1 && g('13:29').at === 1 && g('13:30').at === 2 && !!g('10:00', 'ok', true, 0, '2026-12-26').rest);
    ok('帶你走：通知正常才叫你等通知；通知壞了、表過期都叫你自己看', /不用一直盯/.test(x('10:00', 1)) && /通知現在靠不住/.test(x('10:00', 1, 'ok', false)) && /沒有到價通知/.test(x('10:00', 1, 'old')) && !/看 13:32/.test(x('10:00', 2, 'old') + x('10:00', 2, 'ok', false)) && /今天之內換好/.test(x('10:00', 2, 'last')) && /先把上面的事做完/.test(x('10:00', 1, 'ok', true, 1)));
    ok('先攔一下：成績是賠的才拿來說，查不到就不寫數字', /42 次賺/.test(T.stops({ go: false, past: { win: 41.9, avg: -0.11 } })[0][2]) && !/次賺/.test(T.stops({ go: false, past: null })[0][2] + T.stops({ go: false, past: { win: 60, avg: 1 } })[0][2])); }
  set(keep); t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks }); ok('每件事都有為什麼、沒賣掉怎麼辦、會賠多少', /為什麼：股價今天漲到過 104 元/.test(t) && /沒賣掉怎麼辦：到 13:30/.test(t) && /剩下的會賠多少：[^\n]*每張（1,000 股）會少 12,000 元/.test(t) && /最多會再少多少：/.test(t) && /👉 現在：盤中/.test(t) && /不是有執照的投顧/.test(t) && clean(t), plain(t) + t);
  { let left; const tap = async p => { for (const c of ['9001', '9002']) await p.click(`.td-item [data-keep="${c}"]`); await p.click('.td-ask[data-k="add"] summary'); await p.clock.runFor(61000); await p.waitForTimeout(300); };
    t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks, act: tap }, '7_還不想賣');
    ok('按「還不想賣」：到價的不再叫你賣；低於停損價的，卡片和步驟都留著，不說沒事', !/不用做任何事/.test(t) && /等 Telegram 通知/.test(t) && /範例甲 股票代號 9001/.test(t) && /低於停損價 95 元/.test(t) && /你說過這檔還不想賣/.test(t) && /範例乙：今天漲到了原本要賣的價錢/.test(t) && !/賣掉三分之一，價格/.test(t) && clean(t), plain(t) + t);
    ok('先攔一下：點開的重畫後還開著', /2 張就賠 2,000 元/.test(t), t);
    t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks, act: async p => { await tap(p); await p.reload(); await p.clock.runFor(400); await p.waitForTimeout(600); left = await p.innerText('#today'); await p.click('.td-item [data-keep="9001"]'); } }); ok('重新打開還記得；改回來就恢復', /你說過這檔還不想賣/.test(left) && /現在先不要賣，等 Telegram 通知/.test(t) && !/你說過這檔還不想賣/.test(t), left + t); }
  t = await page('index.html', { st: live(), orders: orders('2026-12-16'), picks, act: async p => { await p.evaluate(() => { localStorage.setItem('homeKeep', '壞掉'); }); await p.clock.runFor(61000); await p.waitForTimeout(300); } }); ok('還不想賣的紀錄壞掉：畫面照常', /到價通知停了/.test(t) && clean(t), t);
  set(calm); for (const [name, o, re] of [['排程停了', { beat: { ...st().beat, at: NOW - 40 * 60000 } }, /Telegram 通知可能收不到/], ['推播沒送到', { lost: { unsure: 1, failed: 0, void: 0, okAt: NOW } }, /Telegram 通知可能收不到/], ['資料太舊', { scan: { ...live().scan, date: '2026-12-17' } }, /資料可能是舊的/], ['名單不完整', { scan: { ...live().scan, partial: ['缺上櫃'] } }, /系統有地方要看一下/]]) { t = await page('index.html', { st: live(o), orders: quiet, picks }); ok(`沒有要賣的、但${name}：不說沒事，紅框講`, /先不要買賣/.test(t) && re.test(t) && !/不用做任何事/.test(t) && !/頁面錯誤/.test(t), t); }
  t = await page('index.html', { st: live(), orders: { ...quiet, rows: quiet.rows.slice(0, 2) }, picks }); ok('有一檔沒寫在表裡：講出來，不說沒事', /範例丁沒有寫在掛單表裡/.test(t) && !/不用做任何事/.test(t) && clean(t), plain(t) + t);
  book['9003'] = undefined; t = await page('index.html', { st: live(), orders: quiet, picks }); ok('有一檔看不到價格：叫你自己看，不算在不用動', /看不出該不該賣/.test(t) && !/不用動：[^\n]*範例丁/.test(t) && clean(t), plain(t) + t); set(keep);
  t = await page('index.html', { st: null }); ok('整個讀不到：先不要買也不要賣', /現在看不到資料，先不要買也不要賣/.test(t) && !/不用動/.test(t), t);
  t = await page('index.html', { st: live({ maint: true }), orders: quiet, picks }); ok('停用中：不給任何動作', /戰情室停用中/.test(t) && !/賣掉|不用動/.test(t), t);
  set(calm); t = await page('index.html', { st: live({ cfg: { newBuys: true } }), orders: quiet, picks }); ok('以後解除暫停：寫最多多少錢買、跌破多少賣，也寫還沒證明會賺', /候選甲 8888：最多用 51\.5 元買/.test(t) && /46\.5 元/.test(t) && /還沒證明會賺錢/.test(t) && clean(t), plain(t) + t);
  radar.A.swingMult = 0; t = await page('index.html', { st: live({ cfg: { newBuys: true } }), orders: quiet, picks }); radar.A.swingMult = 1; ok('首頁真的有用到雷達：不好就不買', /不要買新的股票。整個股市的狀況不好/.test(t) && !/51\.5/.test(t), t);
  { const sat = at('10:00', '2026-12-26'), fri = '2026-12-25'; t = await page('index.html', { now: sat, st: live({ now: sat, prevDay: fri, scan: { ...live().scan, date: fri }, positions: [po({ lastDate: fri })], beat: { ...st().beat, at: sat, ok: Object.fromEntries(Object.keys(S.JOBS).map(k => [k, sat])) } }), orders: { ...quiet, date: fri, set: fri + 'T06:00:00.000Z' }, picks }); ok('星期六：寫今天沒有開盤', /今天沒有開盤/.test(t), t); } set(keep);
  t = await page('index.html', { st: live(), orders: orders('2026-12-21'), picks }, '5_電腦畫面', 1280); ok('電腦寬度正常', clean(t), t);
  t = await page('holdings.html', { st: live(), orders: orders('2026-12-16') }, '6_貼表的頁面'); ok('處理帳頁最上面講過期', /掛單表過期了/.test(t) && !/頁面錯誤/.test(t), t);
  t = await page('holdings.html', { st: live(), orders: orders('2026-12-21') }); ok('處理帳頁：表正常就不多一條', t.trim() === '', t);
  await b.close(); srv.close();
  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`); process.exit(bad ? 1 : 0);
})();
