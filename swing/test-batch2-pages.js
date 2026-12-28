/*
 * 第二、三批網頁測試：node swing/test-batch2-pages.js（要有 Playwright，假資料）
 *   系統狀態由網頁自己判斷、名單或雷達不完整的警告、天數和停牌的寫法、過期的掛單表
 */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), SHOT = process.env.SHOT, S = require('../states.js'), VER = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8').match(/^const VERSION = '([^']+)'/m)[1];
// 時鐘固定在 2026-12-22（二）10:00，不受執行時間影響
const NOW = Date.parse('2026-12-22T10:00:00+08:00'), DAY = 86400e3, day = d => new Date(NOW + 8 * 3600e3 - d * DAY).toISOString().slice(0, 10);
const cand = { code: '8888', name: '候選甲', mkt: 'tse', close: 50, rsi2: 10, rs60: 30, A: 2, ttLower: 40, limit: 51.5, stop: 46.5, riskPct: 9.7 };
const beat = (t = NOW, o = {}) => ({ v: 2, ver: VER, at: t, idle: {}, ok: { ...Object.fromEntries(Object.keys(S.JOBS).map(k => [k, t])), ...o }, bad: {} });
const pos = o => ({ id: 'a', code: '9999', name: '範例甲', mkt: 'tse', date: day(80), price: 100, shares: 777, A: 4, adj: 1, days: 20, lastDate: day(1), last: 98, stop: 90, initStop: 90, hiClose: 105, broke: false, ...o });
const scan = o => ({ date: day(1), made: `${day(1)}T06:50:00.000Z`, buyOk: true, cands: [cand], nearMiss: [], hold: [], universe: { fresh: 850, want: 860 }, market: { close: 30000, upper: 31000, lower: 29000, trend: 1, rs60: 5, flip: day(5) }, ...o });
const st = o => ({ ver: VER, prevDay: day(1), now: NOW, beat: beat(), scan: scan(), positions: [pos()], closed: [], lost: { unsure: 0, failed: 0, void: 0, okAt: NOW - 3600e3 }, cfg: { newBuys: false }, watch: { list: [], bad: [] }, ...o });
const radar = o => ({ v: 1, mode: 'eve', date: day(1), score: -4, state: { icon: '🔴', label: '防守', lvl: 'red' }, tt: { trend: 1 }, head: 'x', A: { swing: 'x', swingMult: 0, swingHeld: '看收盤。', hold: '照掛單表。' }, lights: [{ k: 'usd', name: '美元指數', g: '資金', v: -1, w: 1, why: '測試' }], levels: null, ...o });
const quote = (z, o = {}) => ({ msgArray: [{ c: '9999', z: String(z), y: '98', u: '107.5', w: '88.2', v: '100', tlong: String(NOW), ...o }] });

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch();
  let n = 0, bad = 0;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + String(x).slice(0, 700)); };
  // d = { st, radar, live, orders }；st 是 null 就是連不上
  async function open(page, d, shot) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1 });
    await ctx.addInitScript(() => { localStorage.setItem('warKey', 'k'); localStorage.setItem('ttRisk', '{"capital":1000000}'); });
    const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.clock.install({ time: d.now || NOW });
    await p.route(u => !u.href.startsWith(base), r => {
      const u = new URL(r.request().url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) });
      if (!d.st) return r.abort();
      return u.pathname === '/swing/state' ? J(d.st) : u.pathname === '/radar/state' ? J({ radar: d.radar || null }) : u.pathname === '/orders' ? J(d.orders || { rows: [] }) : /mis\.twse/.test(u.search) ? J(d.live || quote(98)) : J({ error: 'x' }, 501);
    });
    await p.goto(base + page); await p.clock.runFor(400); await p.waitForTimeout(350);
    if (SHOT && shot) await p.screenshot({ path: `${SHOT}/${shot}.png`, fullPage: page !== 'holdings.html' });
    return { p, ctx, errs, text: (sel = 'body') => p.evaluate(s => document.querySelector(s)[s === '#health' ? 'textContent' : 'innerText'], sel) };
  }
  const one = async (page, d, sel, shot) => { const x = await open(page, d, shot), t = await x.text(sel); await x.ctx.close(); return t + (x.errs.length ? '【頁面錯誤】' + x.errs.join() : ''); };

  let t = await one('index.html', { st: st(), radar: radar() }, '#health', 'ok'); ok('全部正常：綠燈', /🟢 系統正常/.test(t) && !/頁面錯誤/.test(t), t);
  t = await one('index.html', { st: null }, '#health', 'down'); ok('Worker 連不上：紅燈，不會是綠的', /🔴 系統異常/.test(t) && /連不上/.test(t) && !/🟢/.test(t), t);
  t = await one('index.html', { st: st({ beat: beat(NOW - 30 * 60000) }) }, '#health', 'stopped'); ok('網頁讀得到、但排程停了 30 分鐘：紅燈', /🔴 系統異常/.test(t) && /30 分鐘沒有心跳/.test(t), t);
  t = await one('index.html', { st: st({ beat: beat(NOW, { swing: NOW - 40 * 60000 }) }) }, '#health'); ok('只有一項工作停掉：紅燈，寫出哪一項', /🔴 系統異常/.test(t) && /波段帳盤中停損沒有在跑/.test(t), t);
  t = await one('index.html', { st: st({ beat: undefined, ver: undefined }) }, '#health'); ok('舊版 Worker 沒有心跳：未確認，不是綠燈', /⚪ 有項目未確認/.test(t) && !/🟢 系統正常/.test(t), t);
  t = await one('index.html', { st: st({ ver: '2026-12-01-a' }) }, '#health'); ok('線上版本跟已合併的不一樣：講出來', /還沒貼到 Cloudflare/.test(t) && /🔴/.test(t), t);
  t = await one('index.html', { st: st({ lost: { unsure: 1, failed: 0, void: 0, okAt: null } }) }, '#health'); ok('推播不確定：不是綠燈', /1 則沒送到或不確定/.test(t) && /🔴/.test(t), t);
  // 打開時正常，之後 Worker 停掉
  let x = await open('index.html', { st: st(), radar: radar() }), d2 = await x.text('#health'); await x.p.unroute(() => true).catch(() => {}); await x.p.route(u => !u.href.startsWith(base), r => r.abort()); await x.p.clock.runFor(65000); await x.p.waitForTimeout(300); await x.p.clock.runFor(1000); t = await x.text('#health');
  ok('打開時是綠的，Worker 之後連不上：下一分鐘就變紅', /🟢 系統正常/.test(d2) && /🔴 系統異常/.test(t), [d2, t]); await x.ctx.close();

  // 56-B2-1：網頁讀即時價跟 Worker 用同一套規則
  x = await open('swing.html', { st: st() }); const LP = o => x.p.evaluate(async o => { const f = window.fetch; window.fetch = async () => new Response(JSON.stringify({ msgArray: [{ c: '9999', z: '80', b: '79_', y: '98', u: '107.5', w: '88.2', v: '1000', ...o }] })); const r = (await WAR.livePrices([{ code: '9999', mkt: 'tse' }]))['9999']; window.fetch = f; return { ...r, word: WAR.closeWord(r) }; }, o);
  const tl = (hm, d = 0) => ({ tlong: String(Date.parse(`${day(d)}T${hm}:00+08:00`)) });
  let v = await LP(tl('13:30')); ok('即時價正例：13:30 有價有量，寫收盤', v.z === 80 && !v.bid && v.word === '收盤', JSON.stringify(v));
  v = await LP(tl('13:33')); ok('即時價正例：13:33 延後收盤，寫收盤', v.word === '收盤', JSON.stringify(v));
  v = await LP({ ...tl('14:45'), v: '0', ts: '0' }); ok('56 的反例：14:45、成交量 0、價格 80：網頁也不寫收盤，不當成成交價', v.bid && v.word !== '收盤' && v.trd == null, JSON.stringify(v));
  for (const [name, o] of [['14:45 有量', tl('14:45')], ['13:30 成交量 0', { ...tl('13:30'), v: '0' }], ['13:30 沒寫成交量', { ...tl('13:30'), v: '-' }], ['13:31', tl('13:31')], ['08:59 試撮', tl('08:59')]]) { v = await LP(o); ok(`即時價 ${name}：不寫收盤`, v.word !== '收盤' && (name === '13:31' || name === '13:30 沒寫成交量' || v.bid), JSON.stringify(v)); }
  for (const z of ['80abc', ['80'], [80], '8e1', true]) { v = await LP({ ...tl('13:30'), v: '10', ts: '0', z }); ok(`58 的反例：成交價 ${JSON.stringify(z)}，網頁不寫收盤、不當成成交價`, v.word !== '收盤' && v.bid && v.z === 79 && v.trd == null, JSON.stringify(v)); }
  v = await LP({ tlong: tl('13:30').tlong + 'x' }); ok('時間戳看不懂：網頁不寫收盤', v.word !== '收盤' && v.t == null, JSON.stringify(v));
  v = await LP({ ...tl('13:30'), z: '80.5000' }); ok('正例：80.5000', v.z === 80.5 && v.word === '收盤', JSON.stringify(v));
  await x.ctx.close();

  // 原始行情一路走到畫面（不是手填 fin）
  for (const [name, o, want, ban] of [['正例：13:30 收盤 80 跌破停損', {}, /收盤 80/, /還沒看到/], ['成交價是「80abc」', { z: '80abc' }, /先核對|還沒看到|買價/, /收盤 80/], ['成交量是 0', { v: '0' }, /先核對|還沒看到|買價/, /收盤 80/]]) {
    t = await one('index.html', { now: Date.parse('2026-12-22T13:40:00+08:00'), st: st({ now: Date.parse('2026-12-22T13:40:00+08:00') }), live: { msgArray: [{ c: '9999', z: '80', b: '79_', y: '88', u: '96.8', w: '79.2', h: '88', l: '79.5', v: '1000', ts: '0', tlong: String(Date.parse('2026-12-22T13:30:00+08:00')), ...o }] } }, '#todo'); ok(`行情到首頁 ${name}`, want.test(t) && !ban.test(t), t);
  }

  // 處理帳頁自己抓的即時價（會補進 K 棒算翻多翻空）
  x = await open('holdings.html', { st: st({ watch: { list: [{ code: '9999', name: '範例甲', mkt: 'tse' }], bad: [] } }) });
  const HL = o => x.p.evaluate(async o => { for (const k of Object.keys(live)) delete live[k]; if (!ALL.length) throw new Error('沒有監控名單'); const s = ALL[0], [ex, c] = s.mis.replace('.tw', '').split('_'); window.fetchViaProxy = async () => ({ msgArray: [{ c, ex, z: '80', o: '81', h: '82', l: '79', y: '98', v: '1000', ts: '0', ...o }] }); await loadLive(); return live[s.code] || null; }, o);
  v = await HL(tl('09:50')); ok('處理帳頁正例：有價有量有時間', v && v.z === 80 && v.h === 82, JSON.stringify(v));
  { const no58 = []; for (const o of [{ z: '80abc' }, { z: [80] }, { v: '0' }, { ts: '1' }, { tlong: 'x' }, { z: '-' }]) if (await HL({ ...tl('09:50'), ...o })) no58.push(o); ok('處理帳頁：看不懂的價格、時間、試撮、成交量 0 都不補進 K 棒', !no58.length, JSON.stringify(no58)); }
  await x.ctx.close();

  const gap = { partial: ['上櫃清單抓不到，整個上櫃都沒算進去'] };
  t = await one('swing.html', { st: st({ scan: scan(gap), cfg: { newBuys: true } }) }, 'body', 'partial'); ok('名單不完整（就算解除限制）：沒有買進名單，寫出缺什麼', /名單不完整，今天先不買/.test(t) && /上櫃清單抓不到/.test(t) && !/明天買|✓ 已買|51\.5/.test(t), t);
  t = await one('swing.html', { st: st({ cfg: { newBuys: true } }) }); ok('正例：名單完整、已解除限制，照原本顯示', /明天買/.test(t), t);
  t = await one('index.html', { st: st({ scan: scan(gap), cfg: { newBuys: true } }) }); ok('首頁：同一件事也講', /名單不完整，今天先不買/.test(t) && /持倉的停損線是每檔分開算的/.test(t) && !/限價 ≤/.test(t), t);
  t = await one('index.html', { st: st({ positions: [pos({ last: 85, broke: true })], scan: scan(gap) }), live: quote(85, { y: '85', u: '93.5', w: '76.5' }) }); ok('名單不完整，確定跌破的持股照樣列在最前面', /範例甲 收盤跌破停損線/.test(t), t);

  const cover = (miss, weak) => ({ total: 17, n: 17 - miss.length, miss, missW: 2, weak });
  t = await one('index.html', { st: st(), radar: radar({ cover: cover([{ k: 'trend', name: '大盤日線＋季線', w: 2, key: true }], true) }) }, '#radar', 'radar'); ok('雷達缺重要的燈：不顯示「防守」，寫 17 盞只有 16 盞、缺哪盞', /資料不足/.test(t) && /17 盞燈中只有 16 盞/.test(t) && /大盤日線＋季線（重要）/.test(t) && !/🔴 防守/.test(t), t);
  t = await one('index.html', { st: st(), radar: radar({ cover: cover([], false) }) }, '#radar'); ok('雷達都有資料：照常', /17 盞燈都有資料/.test(t) && /🔴 防守/.test(t), t);
  t = await one('index.html', { st: st(), radar: radar() }, '#radar'); ok('舊的雷達資料：完不完整寫未確認', /未確認/.test(t), t);

  t = await one('swing.html', { st: st({ positions: [pos({ days: 58, skip: 4, unk: 2 })] }) }, '#pos-list', 'days'); ok('天數：確定、不算、待核、日曆天數分開；今天的狀態用同一張表', /另有 2 天停牌或沒成交，不算，2 天待核，日曆 \d+ 天/.test(t) && /今天：正常成交/.test(t) && /天數待核，可能已滿 60 天/.test(t) && !/今天賣/.test(t), t);
  t = await one('swing.html', { st: st({ positions: [pos({ chk: 'halt', err: '證交所公告停牌，不判斷停損', halts: [day(0)] })] }), live: quote('-', { b: '', v: '-' }) }, '#pos-list'); ok('停牌：寫停牌、不判斷停損', /停牌，不判斷停損/.test(t) && !/跌破停損 → 賣出/.test(t), t);
  t = await one('swing.html', { st: st({ positions: [pos({ days: 58, unk: 2 })] }), live: quote(85, { y: '98' }) }, '#pos-list'); ok('天數待核、但盤中真的在停損線下：先講停損', /盤中在停損線下/.test(t), t);
  // 62-B3-3：持有天數待核。原本的、這次的並排，停損照看，按確認才送
  { const W0 = { days: 59, expireTomorrow: true, dchk: '12/10 原本是有成交，這次變成不知道', dayOn: day(1), dprop: { on: day(1), days: 58, skip: 1, unk: 1, dl: 'x' } }, re = /12\/10 原本是有成交，這次變成不知道。原本確認的是第 59 天（到 12\/21），下一個有成交的交易日就滿期的提醒還留著；12\/21 重算是第 58 天，另有 1 天查不到/;
    t = await one('swing.html', { st: st({ positions: [pos(W0)] }) }, '#pos-list', 'dchk'); ok('天數待核：寫原因、原本的、這次的，不是叫你賣，有確認按鈕', re.test(t) && /持有天數待核/.test(t) && /不是叫你賣/.test(t) && /採用第 58 天/.test(t) && !/今天賣|頁面錯誤/.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos({ ...W0, dprop: undefined })] }) }, '#pos-list'); ok('這次沒有可以採用的天數：沒有確認按鈕', /這次沒有可以採用的天數/.test(t) && !/採用第/.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos({ ...W0, broke: true, last: 85, brokeOn: day(1) })] }), live: quote(85, { y: '85', u: '93.5', w: '76.5' }) }, '#pos-list', 'dchk-broke'); ok('今天真的跌破：跌破照樣叫賣，天數另外列待核', /收盤跌破停損 → 賣出/.test(t) && re.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos({ ...W0, days: 60, expire: true, expireTomorrow: false })] }) }, '#pos-list'); ok('以前已經滿 60 天：照樣提醒賣出', /滿 60 天 → 今天賣/.test(t) && /已經滿期的提醒還留著/.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos({ ...W0, days: 60, expire: true, dwas: '2026-09-30' })] }) }, '#pos-list'); ok('改過買進日的滿期：只請核對，不叫賣', !/滿 60 天 → 今天賣/.test(t) && /已經滿期的提醒還留著/.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos(W0)] }), live: quote(98) }, '#pos-list'); ok('盤中有成交：凍結的 59 天不會加成 60 天叫賣', /第 59 \/ 60 天/.test(t) && !/今天賣|滿 60 天 →/.test(t), t);
    t = await one('swing.html', { st: st({ positions: [pos({ dok: { at: '2026-12-21T07:00:00.000Z', why: 'x', from: 59, was: '', to: 58 } })] }) }, '#pos-list'); ok('確認過的：寫什麼時候、從幾天改成幾天', /12\/21 你確認過：從第 59 天改成第 58 天/.test(t), t);
    t = await one('index.html', { st: st({ positions: [pos(W0)] }), live: quote(98) }, 'body', 'dchk-home'); ok('首頁：列天數待核，不叫賣，也不寫明天滿 60 天要賣', re.test(t) && /持有天數待核，不是叫你賣/.test(t) && !/當天 13:20 前賣出/.test(t), t);
    x = await open('swing.html', { st: st({ positions: [pos(W0)] }) }); const got = []; await x.p.route(/swing\/days/, r => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } }); got.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(st({ positions: [pos({ days: 58, unk: 1, skip: 1 })] })) }); });
    let say = '', yes = false; x.p.on('dialog', d => { say = d.message(); return yes ? d.accept() : d.dismiss(); }); const btn = () => x.p.click('text=看過了，採用第 58 天'); await btn(); await x.p.waitForTimeout(100); const n0 = got.length; yes = true; await btn(); await x.p.waitForTimeout(300); t = await x.text('#pos-list');
    ok('按下去先問一次，寫原本和這次；取消就不送，確定才送出畫面上那一組', n0 === 0 && got.length === 1 && got[0].id === 'a' && got[0].sig === JSON.stringify(W0.dprop) && /原本：第 59 天（下一個有成交的交易日滿 60 天）/.test(say) && /這次：第 58 天，另有 1 天查不到/.test(say) && !/看過了，採用/.test(t), JSON.stringify([n0, got, say, t])); await x.ctx.close(); }
  t = await one('swing.html', { st: st({ positions: [pos({ expireTomorrow: true, days: 58 })] }) }, '#pos-list'); ok('兩頁寫法一致：下一個有成交的交易日', /下一個有成交的交易日滿 60 天/.test(t), t);
  t = await one('index.html', { st: st({ positions: [pos({ lastDate: day(5) })] }), live: { msgArray: [] } }); ok('沒有價格可以看：不會寫「都在停損線上方」', /不能確認都在停損線上方/.test(t) && !/檔都在停損線上方，照抱/.test(t), t);

  // 第三批：今天的收盤結果和兩個成績
  const T = (hm, d = '2026-12-22') => Date.parse(`${d}T${hm}:00+08:00`), day3 = ['2026-12-17', '2026-12-18', '2026-12-21'].map((d, i) => ({ d, day: 'open', ask: {}, ok: i === 1 ? T('16:20', d) : T('14:47', d), told: i === 1 ? T('15:10', d) : T('14:47', d) }));
  const runs = async (hm, rec, shot) => one('index.html', { now: T(hm), st: st({ now: T(hm), beat: beat(T(hm)), runs: [...day3, ...(rec ? [{ d: '2026-12-22', day: 'open', ask: {}, ...rec }] : [])] }) }, '#health', shot);
  t = await runs('15:30', { ok: T('14:47'), told: T('14:47') }, 'runs'); ok('今天準時合格：綠燈，兩個成績分開寫', /今天 14:47 推播平台接受合格的收盤整理/.test(t) && /最近 4 個平日（確認有開盤 4 天）：15:15 前有明確通知 4 天（包含延遲和缺資料的警告），15:15 前送到合格結果 3 天/.test(t) && /🟢 系統正常/.test(t), t);
  t = await runs('15:30', { told: T('15:10'), warn: 1 }); ok('發過延遲警告、還沒有結果：紅燈，不寫成完成', /今天還沒有結果/.test(t) && /🔴 系統異常/.test(t) && !/接受合格的收盤整理/.test(t), t);
  t = await runs('15:30', { miss: 1, told: T('14:47') }); ok('結果缺資料：紅燈', /今天的結果缺資料/.test(t) && /🔴/.test(t), t);
  t = await runs('15:30', null); ok('今天沒有觸發紀錄：紅燈', /今天沒有觸發紀錄/.test(t) && /🔴/.test(t), t);
  t = await runs('10:00', null); ok('還沒到 14:40：不算異常', /14:40 開始/.test(t) && /🟢 系統正常/.test(t), t);

  t = await runs('15:30', { calc: T('14:47'), warn: 1, told: T('15:10') }); ok('算好了但平台沒有確認收到：紅燈，不寫成送到', /算好合格的結果，但還不能確認有送到/.test(t) && /🔴/.test(t) && !/接受合格的收盤整理/.test(t), t);
  t = await runs('15:30', { calc: T('15:14'), ok: T('15:16'), told: T('15:16') }); ok('15:14 算好、15:16 平台才接受：寫晚了，準時還是 3 天裡的 2 天', /今天 15:16 .*比 15:15 晚/.test(t) && /明確通知 3 天/.test(t) && /合格結果 2 天/.test(t), t);
  // 56：送出的那一版跟現在的不一樣、沒有保護副本、今天可能休市
  const sc6 = o => scan({ date: '2026-12-22', rid: 'v1', okAt: T('14:47'), miss: [], ...o }), now6 = (hm, o, shot) => one('index.html', { now: T(hm), st: st({ now: T(hm), beat: beat(T(hm)), scan: sc6(), okNow: true, okCopy: true, runs: [...day3, { d: '2026-12-22', day: 'open', ask: {}, ok: T('14:47'), okv: 'v1', told: T('14:47') }], ...o }) }, '#health', shot);
  t = await now6('15:30', {}); ok('正例：送出的就是現在這一版、有保護副本：綠燈', /🟢 系統正常/.test(t) && !/送出之後|保護副本/.test(t), t);
  t = await now6('15:30', { scan: sc6({ rid: 'v2' }) }); ok('送出之後又更新過：寫清楚現在的內容不是那一版', /接受合格的收盤整理。送出之後結果又更新過/.test(t), t);
  t = await now6('15:30', { okNow: false }, 'oknow'); ok('送出之後持倉改過：成績留著，但紅燈寫要重新算', /14:47 推播平台接受/.test(t) && /現在的結果不能再當成合格/.test(t) && /🔴 系統異常/.test(t) && !/🟢 系統正常/.test(t), t);
  t = await now6('15:30', { okCopy: false }); ok('保護副本沒存到：寫出來，不是綠燈', /合格結果的保護副本：沒有存到/.test(t) && !/🟢 系統正常/.test(t), t);
  t = await now6('11:00', { scan: scan(), mktOpen: false, runs: day3 }, 'maybe-off'); ok('今天 11:00 還沒看到開盤：可以先確認休市', /還沒有看到今天開盤的行情/.test(t) && /確認休市/.test(t), t);
  t = await now6('11:00', { scan: scan(), mktOpen: true, runs: day3 }); ok('已經看到開盤：不出現休市按鈕', !/確認休市/.test(t), t);
  const r58 = o => ({ runs: [...day3, { d: '2026-12-22', day: 'open', ask: {}, ...o }], scan: scan() });
  t = await now6('14:50', r58({ man: T('10:02'), over: { at: T('14:40'), man: T('10:02') } }), 'over'); ok('誤按休市、後來看到開盤：寫出已改回開盤，不寫「你確認過今天休市」', /你在 10:02 按過「確認休市」，後來看到今天有開盤的資料，已經改回開盤/.test(t) && !/你確認過今天休市/.test(t), t);
  t = await now6('15:16', r58({ old: 1, warn: 1, told: T('15:10') }), 'fmt'); ok('掃描和 Worker 版本對不上：紅燈、寫出原因', /系統異常/.test(t) && /版本對不上，今天送來的結果沒有收/.test(t), t);
  t = await one('swing.html', { st: st({ scan: scan({ date: '2026-12-22' }), positions: [pos({ last: 85, lastDate: '2026-12-22', zero: true, broke: true, brokeOn: '2026-12-21', lt: '2026-12-21', lp: 85, stop: 90 })] }) }, 'body'); ok('零成交、舊跌破還在：波段帳頁寫原本那天', /12\/21 起/.test(t) && !/跌破停損（12\/22/.test(t), t.slice(0, 400));
  t = await now6('11:00', { scan: scan(), mktOpen: null, runs: day3 }); ok('開盤紀錄讀不到：不猜', !/還沒有看到今天開盤/.test(t), t);
  x = await open('index.html', { now: T('15:30'), st: st({ now: T('15:30'), beat: beat(T('15:30')), canAsk: false, editLost: [{ at: T('14:47'), do: 'sell', code: '9999', name: '範例甲' }], runs: [...day3, { d: '2026-12-22', day: 'unk', ask: {}, warn: 1, told: T('15:10') }] }) }, 'dayoff'); t = await x.text('#health'); let off = null; x.p.on('request', q => { if (q.method() === 'POST' && /closed/.test(q.url())) off = JSON.parse(q.postData()); });
  await x.p.click('.day-off'); await x.p.waitForTimeout(200); ok('不能確認的那天列出來，按「確認休市」送出那一天的日期', /12\/22：行情來源沒有這一天的資料/.test(t) && /不能確認是不是休市 1 天/.test(t) && off && off.date === '2026-12-22' && !x.errs.length, [t, off, x.errs]);
  { const y = await open('index.html', { now: T('15:30'), st: st({ now: T('15:30'), beat: beat(T('15:30')), runs: [...day3, { d: '2026-12-22', day: 'unk', ask: {}, man: T('10:02') }] }) }, 'dayoff-undo'); await y.p.click('#health summary'); const tx = await y.text('#health'), nb = await y.p.locator('.day-off').count(); let u = null; y.p.on('request', q => { if (q.method() === 'POST' && /closed/.test(q.url())) u = JSON.parse(q.postData()); });
    await y.p.click('.day-off'); await y.p.waitForTimeout(200); ok('確認過休市的那天：列出來，按「取消休市」送出取消', /12\/22：你確認過休市。持有天數會照這個算，按錯了可以取消（取消之後，靠它算的天數會變成待核） 取消休市/.test(tx) && nb === 1 && u && u.date === '2026-12-22' && u.off === false && !y.errs.length, [tx, nb, u, y.errs]); await y.ctx.close(); }
  { let t; const wt = (o, name) => now6('15:30', { scan: scan({ date: '2026-12-22' }), ...o }, name), P2 = (nm, dchk, o = {}) => pos({ id: nm, name: nm, dchk, dayOn: '2026-12-21', ...o }), D8 = [{ d: '2026-12-21', day: 'unk', ask: {} }, { d: '2026-12-22', day: 'open', ask: {}, okWas: T('14:47') }];
    t = await wt({ runs: D8, okNow: false, positions: [P2('範例甲', '12/21 的休市確認取消了，原本的天數是靠它算的'), P2('範例乙', '12/21 沒有寫在逐日紀錄裡，也沒有確認過休市。真的休市的話，按'), pos({ id: 'c', name: '範例丙' })] }, 'hurt'); ok('等依據的那天：寫出哪一天、哪幾檔，只出現一次按鈕', /12\/21：行情來源沒有這一天的資料，不能確認是不是休市。等這一天的依據：範例甲、範例乙的持有天數/.test(t) && !/範例丙的持有/.test(t) && (t.match(/確認休市/g) || []).length === 1, t);
    ok('送到之後依據被改掉：寫出原本的時間、不再算合格，不是綠燈', /今天 14:47 送到的那一份，後來開市或休市的依據改過，不再算合格/.test(t) && /🔴 系統異常/.test(t), t);
    t = await wt({ runs: D8.slice(1), positions: [P2('範例甲', '12/01 原本當成休市，那次確認已經取消，還沒有新的依據'), P2('範例乙', '12/10 你確認過休市，逐日紀錄卻寫有成交'), P2('範例戊', '10/09 的休市確認取消了，還沒有新的依據'), P2('範例丁', '09/01 沒有寫在逐日紀錄裡，也沒有確認過休市')] }, 'hurt-old'); ok('等依據的那天沒有觸發紀錄、也不在最近十天：還是有按鈕；太久以前和其他原因不給', /12\/01：不能確認這一天是不是休市。等這一天的依據：範例甲的持有天數/.test(t) && /10\/09：不能確認這一天是不是休市。等這一天的依據：範例戊/.test(t) && (t.match(/確認休市/g) || []).length === 2, t);
    t = await wt({ runs: [{ d: '2026-12-21', day: 'unk', ask: {}, odd: 1 }, D8[1]], okNow: false, positions: [P2('範例甲', '12/21 的休市紀錄壞掉了，不能確認那天有沒有開市'), P2('範例乙', '12/21 原本當成休市，那次確認已經取消，還沒有新的依據')] }, 'odd'); ok('休市紀錄壞掉的那天：寫出來、列出哪幾檔，不給按鈕', /12\/21：這一天的休市紀錄壞掉了/.test(t) && /這一天不能直接按/.test(t) && /範例甲/.test(t) && !/確認休市|取消休市/.test(t) && !/🟢 系統正常/.test(t), t);
    { const old = d => ({ d, man: T('10:00') }), R = [old('2025-02-03'), old('2026-05-04'), old('2026-09-13'), old('2026-12-17'), { d: '2025-01-02', odd: 1 }, D8[1]], a = await wt({ runs: R, positions: [P2('範例甲', '')] }, 'old-off'), b = await wt({ runs: R, positions: [P2('範例甲', '', { date: '2026-05-01' })] }, 'old-off2'), has = (x, d) => x.includes(d + '：你確認過休市');
      ok('休市紀錄不再自動清掉：只列最近 100 天的、或持倉還跨到的；壞掉的不管多久都列', has(a, '12/17') && has(a, '09/13') && !has(a, '05/04') && !has(a, '02/03') && has(b, '05/04') && !has(b, '02/03') && [a, b].every(x => /01\/02：這一天的休市紀錄壞掉了/.test(x)), [a, b]); }
    t = await wt({ runs: null, runsBad: true }, 'runsbad'); ok('開市和休市的紀錄讀不到：寫出來，不是綠燈', /開市和休市的紀錄：讀不到，不能確認最近每一天的結果，持有天數也會先待核/.test(t) && !/🟢 系統正常/.test(t), t); }
  { const y = await open('index.html', { now: T('15:30'), st: st({ now: T('15:30'), beat: beat(T('15:30')), runs: [...day3, { d: '2026-12-22', day: 'unk', ask: {}, man: T('10:02') }] }) }, 'undo-fail'); await y.p.route(/swing\/closed/, r => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ error: '取消休市沒有完成，休市紀錄存不進去。請再按一次' }) })); await y.p.click('#health summary'); await y.p.click('.day-off'); await y.p.waitForTimeout(300); const tx = await y.text('#health'); ok('取消沒有完成：按鈕旁邊寫出來，按鈕還能再按', /取消休市沒有完成.*請再按一次/.test(tx) && await y.p.locator('.day-off').first().isEnabled(), tx); await y.ctx.close(); }
  ok('沒有 GH_TOKEN、修改可能沒存進去：都寫出來', /沒有設定 GH_TOKEN/.test(t) && /已賣（範例甲 9999）可能沒有存進去/.test(t), t); await x.ctx.close();

  const od = k => ({ date: day(k), set: new Date(NOW - k * DAY).toISOString(), rows: [{ code: '9999', name: '範例甲', b1: 104, b2: null, keep: null, stop: 95, stopBy: '1h' }] });
  t = await one('holdings.html', { st: st(), orders: od(6) }, '#orders-box', 'orders'); ok('掛單表過期：頁面上講清楚不會提醒', /已經過了 6 天/.test(t) && /都不會照表提醒/.test(t), t);
  t = await one('holdings.html', { st: st(), orders: od(1) }, '#orders-box'); ok('掛單表 1 天：寫過了幾天，不嚇人', /過了 1 天/.test(t) && !/⚠/.test(t), t);
  t = await one('index.html', { st: st({ maint: true }) }, '#health'); ok('維護中：寫停用中，不是綠燈', /停用中，沒有任何自動提醒/.test(t) && !/🟢 系統正常/.test(t), t);
  t = await one('index.html', { st: st({ beat: { ...beat(), ver: 'other' } }) }, '#health'); ok('心跳是另一個版本留下的：未確認', /另一個版本/.test(t) && !/🟢 系統正常/.test(t), t);
  t = await one('index.html', { st: st({ beat: beat(NOW, { swing: NOW + 3600e3 }) }) }, '#health'); ok('單項工作的時間在未來：紅燈', /🔴 系統異常/.test(t) && /比現在還晚/.test(t), t);
  t = await one('index.html', { st: st(), radar: radar() }, '#health'); ok('寫清楚不是全天候監看', /不是全天候監看/.test(t), t);
  t = await one('swing.html', { st: st({ prevDay: '' }), live: quote(89) }, '#pos-list'); ok('不能確定上一個交易日、又跌到停損線下：先核對，不說 13:20 就賣', /先核對/.test(t) && /上一個交易日/.test(t) && !/看 13:20/.test(t), t);
  t = await one('swing.html', { st: st({ positions: [pos({ last: 88, broke: true, brokeOn: day(4), zero: true })] }), live: quote('-', { b: '', v: '0' }) }, '#pos-list'); ok('跌破寫原本的日期', new RegExp(`收盤跌破停損（${day(4).slice(5).replace('-', '/')} 起）`).test(t), t);
  // 參考價確認
  const need = { ...od(0), need: [{ code: '9999', name: '範例甲', d: day(0), ref: 25, why: '今天參考價跟上次收盤差太多', chg: true }] };
  x = await open('holdings.html', { st: st(), orders: need }, 'confirm'); t = await x.text('#orders-box'); let sent = null; x.p.on('request', q => { if (q.method() === 'POST' && /orders/.test(q.url())) sent = JSON.parse(q.postData()); });
  await x.p.check('.orders-conv'); await x.p.click('text=存到 Worker'); await x.p.waitForTimeout(200); ok('處理帳頁：列出要確認的股票和參考價，勾選後一起送出代號、日期、參考價', /先核對/.test(t) && /參考價 25 換算過/.test(t) && sent && sent.conv.length === 1 && sent.conv[0].code === '9999' && sent.conv[0].ref === 25 && sent.conv[0].d === day(0) && !x.errs.length, [t, JSON.stringify(sent), x.errs]); await x.ctx.close();
  t = await one('holdings.html', { st: st(), orders: { ...od(0), needLost: true } }, '#orders-box'); ok('參考價紀錄讀不到：寫出來，不當成沒事', /讀不到/.test(t), t);
  await b.close(); srv.close();
  console.log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`);
  process.exit(bad ? 1 : 0);
})();
