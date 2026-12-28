/*
 * 網頁畫面測試：node swing/test-pages.js（要有 Playwright）
 * 用假的 Worker 回覆打開每一頁，確認不開新倉時看不到買進指示、舊 Worker 或讀不到資料時也一樣，備份按鈕能用。
 */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = process.env.PAGES_DIR || path.join(__dirname, '..'), SHOT = process.env.SHOT;
const F = require('./fake.js');
const BUY = /可以買|明天買|✓ 已買|可做多|可做空|照名單|限價 ≤|進場價|等拉回進場|買進照|建議股數 [\d<]|放空|00632R|小台|避險|新倉風險|恢復買進|調高到/;
const day = d => new Date(Date.now() + 8 * 3600e3 - d * 86400e3).toISOString().slice(0, 10);
const cand = { code: '8888', name: '候選甲', mkt: 'tse', close: 50, rsi2: 10, rs60: 30, A: 2, ttLower: 40, limit: 51.5, stop: 46.5, riskPct: 9.7 };
const state = more => ({ scan: { date: day(1), buyOk: true, cands: [cand], nearMiss: [], hold: [{ code: '9998', name: '範例乙', close: 20, trend: -1, upper: 22, lower: 18, flip: day(9) }], universe: { fresh: 780 }, market: { close: 30000, upper: 31000, lower: 29000, trend: 1, rs60: 5, flip: day(5) } },
  positions: [{ id: 'a', code: '9999', name: '範例甲', mkt: 'tse', date: day(30), price: 100, shares: 777, A: 4, adj: 1, days: 20, lastDate: day(1), last: 88, stop: 90, initStop: 90, hiClose: 105, broke: true }], closed: [], pushed: null, ...more });
const radar = { v: 1, mode: 'eve', date: day(1), score: 3, state: { icon: '🟢', label: '偏多', lvl: 'green' }, tt: { trend: 1 }, head: '進場', A: { swing: '照名單買，每筆正常風險。', swingMult: 1, swingHeld: '看收盤。', hold: '減碼。' }, lights: [], levels: null };

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const b = await chromium.launch();
  let n = 0, bad = 0;
  const say = console.log;      // 假環境跑到一半會暫時關掉 console.log，先留一份，才不會漏印
  const ok = (name, c, x) => { n++; if (!c) bad++; say(c ? '✓' : '✗', name, c ? '' : '\n   ' + String(x).slice(0, 500)); };
  async function open(page, st, o = {}) {
    const ctx = await b.newContext({ viewport: { width: o.w || 390, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1, acceptDownloads: true });
    await ctx.addInitScript(o.init || (() => { localStorage.setItem('warKey', 'k'); localStorage.setItem('homeMore', '1'); localStorage.setItem('ttRisk', '{"capital":1000000}'); }));
    ctx.setDefaultTimeout(5000);
    const p = await ctx.newPage(), errs = [], calls = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.route(u => !u.href.startsWith(base), async r => {
      const q = r.request(), u = new URL(q.url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) });
      calls.push({ host: u.host, path: u.pathname, key: q.headers()['x-key'] });
      if (o.api) {      // 接真的候選 Worker 程式（假 KV），不是寫死的回覆
        const w = await o.api(u.pathname + u.search, { body: q.postData() ? JSON.parse(q.postData()) : undefined, headers: { 'X-Key': q.headers()['x-key'] || '' } });
        return J(w.j || { error: w.t }, w.status);
      }
      const now = o.live ? o.live.st : st;
      if (u.pathname === '/swing/state' && o.live && o.live.wait && o.live.wait.length) await new Promise(f => setTimeout(f, o.live.wait.shift()));
      if (u.pathname === '/swing/state') return now ? J({ prevDay: ((now.positions || [])[0] || {}).lastDate || '', ...now }) : J({ error: '壞了' }, 500);
      if (u.pathname === '/radar/state') return J({ radar });
      if (u.pathname === '/orders') return J({ rows: [] });
      if (u.pathname === '/backup/export') return J({ app: 'war-room-backup', v: 1, at: new Date().toISOString(), data: { positions: st.positions, closed: [], orders: { date: day(0), rows: [] } }, sum: 'x' });
      if (u.pathname === '/backup/restore') { const no = { added: [], gone: [], changed: [] }; return J({ ok: true, preview: true, readOnly: true, status: 'diff', same: false, match: { swing: false, orders: true }, at: new Date().toISOString(), now: { positions: 2, closed: 1, orders: 0 }, after: { positions: 1, closed: 0, orders: 0 }, lost: 2, unsold: 0, diff: { positions: no, closed: no, orders: no, table: [], unsold: [] } }); }
      if (u.pathname === '/test') return J({ ok: true, ver: 't' });
      return J({ error: '停用' }, 501);
    });
    await p.goto(base + page + (o.q || '')); await p.waitForTimeout(700);
    return { p, ctx, errs, calls, text: () => p.evaluate(() => document.body.innerText) };
  }
  if (process.env.PART !== 'safe') {
  for (const [name, st] of [['新 Worker', state({ ver: 'x', cfg: { newBuys: false } })], ['舊 Worker（還叫你買）', state({ cfg: {} })], ['讀不到資料', null]])
    for (const page of ['index.html', 'swing.html', 'holdings.html', 'daytrade.html', 'picks.html']) {
      const x = await open(page, st), t = (await x.text()).replace("這一頁只供觀察：進場價、股數、停利價和進場提醒都先關掉", "").replace(/目前不開新倉、不加碼，下面的進場、買法和部位都暫停使用[\s\S]*?出場（只看收盤）/, '');
      const m = t.match(BUY);
      ok(`${name}・${page}：沒有買進指示`, !m && /不開新倉|讀不到/.test(t) && !x.errs.length, m ? "[" + m[0] + "] " + t.slice(Math.max(0, m.index - 60), m.index + 60) : x.errs.join() || t);
      if (SHOT && name === '新 Worker') await x.p.screenshot({ path: `${SHOT}/${page}.png`, fullPage: page !== 'daytrade.html' });
      await x.ctx.close();
    }
  }
  let x = await open('index.html', state({ cfg: { newBuys: false } })), t;
  if (process.env.PART !== 'safe') {
  ok('首頁：該賣的照樣提醒', /範例甲 收盤跌破停損線/.test(await x.text()), await x.text()); await x.ctx.close();
  x = await open('index.html', state({ cfg: { newBuys: true } }));
  ok('解除限制後：名單會回來', /明天買進/.test(await x.text()), await x.text()); await x.ctx.close();
  x = await open('swing.html', state({ cfg: { newBuys: false } }));
  await x.p.click('#cands summary'); t = await x.text();
  ok('觀察入口：點開只有收盤和指標', /候選甲 8888/.test(t) && !/51.5|46.5/.test(t) && await x.p.locator('#cands button, #cands form').count() === 0, t);
  await x.p.click('text=⚙ 設定');
  const [dl] = await Promise.all([x.p.waitForEvent('download'), x.p.click('text=下載備份到這台電腦')]);
  ok('備份：可以下載', /war-room-backup-.*\.json/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await x.p.setInputFiles('#settings input[type=file]', await dl.path()); await x.p.waitForTimeout(300);
  ok('比對：先顯示差異和警告', /現在有 2 筆不在備份裡/.test(await x.p.innerText('#bk-msg')), await x.p.innerText('#bk-msg'));
  if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/backup.png` });
  ok('比對：只看差異，沒有任何寫回的按鈕', await x.p.locator('#bk-msg button').count() === 0 && /沒有改任何資料/.test(await x.p.innerText('#bk-msg')), await x.p.innerText('#bk-msg')); await x.ctx.close();
  for (const page of ['holdings.html', 'swing.html', 'daytrade.html']) {
    x = await open(page, state({ cfg: {} }), { q: '?proxy=https://evil.example', init: () => { localStorage.setItem('warKey', 'k'); localStorage.setItem('ttProxy', 'https://evil.example'); } });
    ok(`${page}：別人的連結不能把密碼導到別的網站`, !x.calls.some(c => c.host !== 'stock-proxy.mangshin.workers.dev' && c.key) && !x.calls.some(c => /evil|allorigins|corsproxy/.test(c.host)), JSON.stringify(x.calls.map(c => c.host)));
    await x.ctx.close();
  }
  }
  const yes = state({ cfg: { newBuys: true }, rev: '1' });
  if (process.env.PART !== 'safe') {      // PART=safe 只跑最後的「安全退回版」
  // ── 同一個分頁：先允許，之後失敗或改成限制（26 號檔第 1 項） ──
  const no = state({ cfg: { newBuys: false }, rev: '1' });
  for (const [why, next] of [['改成讀取失敗', null], ['改成限制', no]]) for (const [page, again, seen] of [['swing.html', () => load(), /51.5/], ['swing.html', () => load(true), /51.5/], ['index.html', () => load(), /明天買進|可以買/], ['daytrade.html', () => readAllow(), null]]) {
    const live = { st: yes };
    x = await open(page, null, { live });
    const before = await x.text(), can = page === 'daytrade.html' ? await x.p.evaluate(() => document.body.classList.contains('canbuy')) : seen.test(before);
    live.st = next;
    await x.p.evaluate(again).catch(e => x.errs.push(e.message)); await x.p.waitForTimeout(400);
    t = (await x.text()).replace(/目前不開新倉、不加碼，下面的進場[\s\S]*?出場（只看收盤）/, '').replace('這一頁只供觀察：進場價、股數、停利價和進場提醒都先關掉', '');
    const left = page === 'daytrade.html' ? await x.p.evaluate(() => document.body.classList.contains('canbuy') || CAN_BUY) : BUY.test(t) || await x.p.locator('#cands form, #cands button').count() > 0;
    const old = !next && page !== 'daytrade.html' && /777|範例甲/.test(t);
    ok(`同一分頁 ${page}${/true/.test(again) ? '（自動重讀）' : ''}：允許後${why}，買進內容${next ? '' : '和舊持倉指示'}全部撤下`, can && !left && !old && !x.errs.length, JSON.stringify({ can, left, old, errs: x.errs, m: t.match(BUY) }));
    await x.ctx.close();
  }
  { const live = { st: yes }; x = await open('swing.html', null, { live });
    await x.p.evaluate(() => { document.querySelector('#pos-list form input[name=shares], #pos-list input').value = '123'; return load(true); });
    ok('自動重讀：資料沒變就不重畫，正在填的欄位不會被洗掉', await x.p.evaluate(() => document.querySelector('#pos-list form input[name=shares], #pos-list input').value) === '123', x.errs.join()); await x.ctx.close(); }
  // ── 只有買價、沒有成交價：不能叫人賣 ──
  for (const page of ['index.html', 'swing.html']) {
    const st = state({ cfg: { newBuys: false } }); st.positions[0].broke = false;
    x = await open(page, st);
    await x.p.evaluate(() => { LIVE = { 9999: { z: 80, bid: true, traded: true, t: Date.now(), y: 88, u: 96, w: 79 } }; render(); });
    t = await x.text();
    ok(`${page}：只有買價低於停損線時寫先核對`, /先核對/.test(t) && !/還在下面就賣/.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close();
  }
  // ── 28 號檔：回覆延遲、先後顛倒、只有推播狀態變、成交時間過期 ──
  for (const page of ['swing.html', 'index.html', 'daytrade.html']) {
    const live = { st: yes, wait: [] }; x = await open(page, null, { live });
    const act = () => x.p.evaluate(pg => { const vis = e => e.checkVisibility({ visibilityProperty: true }); if (pg === 'daytrade.html') return CAN_BUY; return [...document.querySelectorAll(pg === 'swing.html' ? '#cands *, #regime *, .card .tag' : '#todo *, #regime .go')].some(e => vis(e) && /51.5|可以買|賣出|明天買進/.test(e.textContent)); }, page);
    const go = pg => (pg === 'daytrade.html' ? readAllow() : load(true));
    const had = await act(); if (page === 'swing.html') await x.p.evaluate(() => { document.querySelector('#pos-list input').value = '123'; });
    live.wait = [4500]; await x.p.evaluate(`void (${go})('${page}')`); await x.p.waitForTimeout(3600);
    ok(`${page}：重讀 3 秒還沒回來，舊的動作先蓋掉`, had && !(await act()), [had, await act()]);
    if (page === 'swing.html') { await x.p.waitForTimeout(1500); ok('swing.html：回來之後資料沒變，填到一半的字還在', await x.p.evaluate(() => document.querySelector('#pos-list input').value) === '123' && await act(), x.errs.join()); } else await x.p.waitForTimeout(1500);
    // 先發出的（允許）比較晚回來，後發出的（限制）先回來
    live.wait = [1200, 0]; await x.p.evaluate(`void (${go})('${page}')`); await x.p.waitForTimeout(150); live.st = no; await x.p.evaluate(`void (${go})('${page}')`); await x.p.waitForTimeout(1800);
    const buy = page === 'daytrade.html' ? await x.p.evaluate(() => CAN_BUY) : /51.5|可以買/.test(await x.text());
    ok(`${page}：比較早發出、比較晚回來的「允許」不採用`, !buy && !x.errs.length, x.errs.join() || await x.text()); await x.ctx.close();
  }
  for (const page of ['swing.html', 'index.html']) {
    const live = { st: { ...no, push: { id: day(1), status: 'sending', tries: 1 } } }; x = await open(page, null, { live }); const a = await x.p.innerText('#status');
    live.st = { ...no, push: { id: day(1), status: 'failed', tries: 2, unsure: 1, extra: 1 }, lost: { unsure: 2, failed: 0 } }; await x.p.evaluate(() => load(true)); await x.p.waitForTimeout(300); const b2 = await x.p.innerText('#status');
    live.st = { ...no, push: { id: day(1), status: 'sent' } }; await x.p.evaluate(() => load(true)); await x.p.waitForTimeout(300); const c = await x.p.innerText('#status');
    ok(`9 ${page}：持倉沒變、只有推播狀態變，提示也會更新`, /可能/.test(a) && /已停止補送/.test(b2) && /2 則提醒不確定/.test(b2) && c === '', [a, b2, c]);
    live.st = { ...no, safe: true, rev: 'safe-1', scan: null }; await x.p.evaluate(() => load(true)); await x.p.waitForTimeout(300); ok(`${page}：已經開著的分頁也認得出安全模式`, /安全模式/.test(await x.p.innerText('#status')) && !x.errs.length, x.errs.join()); await x.ctx.close();
  }
  for (const [name, hm, t0, want, ban] of [['13:21 最後成交停在 13:00', '13:21', '13:00', /先核對|可能不是最新/, /還在下面就賣|看 13:20/], ['13:21 缺成交時間', '13:21', null, /先核對|不能確定/, /還在下面就賣|看 13:20/], ['13:40 已收盤', '13:40', '13:30', /等收盤整理確認/, /還在下面就賣|看 13:20/], ['正例：13:10 時間是新的', '13:10', '13:10', /還在下面就賣|看 13:20/, /不可能出現/]]) for (const page of ['index.html', 'swing.html']) {
    const st = state({ cfg: { newBuys: false } }); st.positions[0].broke = false; st.positions[0].lastDate = '2026-12-21'; st.scan.date = '2026-12-21';
    x = await open(page, st); const ms = h => Date.parse(`2026-12-22T${h}:00+08:00`);
    await x.p.evaluate(([now, t]) => { Date.now = () => now; const D0 = Date; window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }; LIVE = { 9999: { z: 80, bid: false, traded: true, y: 88, u: 96.8, w: 79.2, t } }; render(); }, [ms(hm), t0 && ms(t0)]);
    t = await x.p.innerText(page === 'index.html' ? '#todo' : '#pos-list'); ok(`4 ${page} ${name}`, want.test(t) && !ban.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close();
  }
  // 32 號檔：收盤後只看到 13:29 的成交，不能叫收盤價；今天盤中才滿 60 天，沒有可靠的成交價不能叫你賣
  for (const [name, hm, lv, pos, want, ban] of [
    ['13:31 只看到 13:29 的成交', '13:31', { t: '13:29' }, { days: 20 }, /還沒看到 13:30 的收盤價|最後成交價在停損線下/, /收盤 80|">收盤在停損線下/], ['正例：13:31 已有 13:30 的成交', '13:31', { t: '13:30', fin: true }, { days: 20 }, /收盤 80|收盤在停損線下/, /還沒看到|最後成交價/],
    ['13:16 滿 60 天但沒有成交時間', '13:16', { t: null, z: 100 }, { days: 60, lastDate: '2026-12-21' }, /先核對/, /今天賣|前賣出/], ['13:16 滿 60 天但只有買價', '13:16', { t: '13:16', z: 100, bid: true }, { days: 59 }, /先核對/, /今天賣|前賣出/], ['13:40 收盤後才看到滿 60 天', '13:40', { t: '13:30', z: 100 }, { days: 59 }, /等收盤整理/, /今天賣|前賣出/],
    ['正例：13:16 滿 60 天、有新成交', '13:16', { t: '13:16', z: 100 }, { days: 59 }, /今天賣|前賣出/, /先核對/]]) for (const page of ['index.html', 'swing.html']) {
    const st = state({ cfg: { newBuys: false } }); Object.assign(st.positions[0], { broke: false, lastDate: '2026-12-21', last: 88 }, pos); st.scan.date = '2026-12-21';
    x = await open(page, st); const ms = h => Date.parse(`2026-12-22T${h}:00+08:00`);
    await x.p.evaluate(([now, q]) => { Date.now = () => now; const D0 = Date; window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }; LIVE = { 9999: q }; render(); }, [ms(hm), { z: 80, bid: false, traded: true, y: 88, u: 96.8, w: 79.2, ...lv, t: lv.t && ms(lv.t) }]);
    t = await x.p.innerText(page === 'index.html' ? '#todo' : '#pos-list'); ok(`32 ${page} ${name}`, want.test(t) && !ban.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close();
  }
  // 34 號檔：今天已經叫過賣出、排程還沒跑過
  for (const page of ['index.html', 'swing.html']) {
    x = await open(page, state({ cfg: { newBuys: false }, asked: ['a'] })); t = await x.p.innerText('#status'); ok(`34 ${page}：今天已經提醒過賣出，畫面先請你核對委託`, /今天已經提醒過處理 範例甲/.test(t) && /不要再掛/.test(t) && !x.errs.length, t); await x.ctx.close();
    x = await open(page, state({ cfg: { newBuys: false }, locked: true, gap: true, why: '排程還沒跑過第一次檢查' })); t = await x.p.innerText('#status'); ok(`34 ${page}：排程還沒跑過，畫面寫出原因`, /還沒跑過第一次檢查/.test(t), t); await x.ctx.close();
  }
  { const st = state({ cfg: { newBuys: false }, now: Date.now() + 180000, lost: { unsure: 1, failed: 1, void: 2 } }); x = await open('swing.html', st);
    const q = await x.p.evaluate(() => [170000, 183000, 200000].map(d => W.quoteDoubt({ t: Date.now() + d })));
    ok('電腦時鐘慢 3 分鐘：用 Worker 的時間判斷，新成交照用、未來的成交擋下', !/晚/.test(q[0]) && !/晚/.test(q[1]) && /晚/.test(q[2]), q);
    t = await x.p.innerText('#status'); ok('網頁分開寫：不確定、沒送成功、停用作廢', /1 則提醒不確定/.test(t) && /1 則提醒沒有送成功/.test(t) && /2 則停用之前/.test(t), t); await x.ctx.close(); }
  // ── 網頁接真的候選 Worker：備份、差異、待核的舊資料、讀取失敗 ──
  try { const W = await F.load([]), call = F.caller(W), E = F.mk({ swing: { positions: [{ ...F.P({ date: day(30), lastDate: day(1), shares: 777 }) }], closed: [], rev: 'r1' }, orders: { date: day(0), set: new Date().toISOString(), rows: [{ code: '9998', name: '範例乙', b1: 20, b2: 21, keep: 22, stop: 18, stopBy: '1h' }] } });
    let down = false; E.realTime = true;
    const api = (p, o2) => (down ? { status: 500, j: { error: '壞了' } } : call(E, p, o2, Date.now()));
    x = await open('swing.html', null, { api });
    await x.p.click('text=⚙ 設定');
    const [d2] = await Promise.all([x.p.waitForEvent('download'), x.p.click('text=下載備份到這台電腦')]), f = await d2.path();
    E.kv.swing.positions[0].shares = 500; E.kv.swing.positions[0].stop = 95; E.kv.orders.rows[0].b1 = 19;
    await x.p.setInputFiles('#settings input[type=file]', f); await x.p.waitForTimeout(400);
    const none = async v => await x.p.locator('#bk-msg button').count() === 0 && !/開始救回|複製要貼的內容|可以恢復提醒|放棄/.test(v), was = JSON.stringify(E.kv);
    t = await x.p.innerText('#bk-msg');
    ok('接真的 Worker：逐欄列出差異，寫明不能寫回、要怎麼重新輸入', /股數 現在 500，備份是 777/.test(t) && /停損線 現在 95，備份是 90/.test(t) && /第一批 現在 19，備份是 20/.test(t) && /不能用備份寫回/.test(t) && /補登/.test(t) && await none(t), t);
    if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/diff.png` });
    E.env.MAINT = '維護中'; await x.p.setInputFiles('#settings input[type=file]', f); await x.p.waitForTimeout(400); t = await x.p.innerText('#bk-msg');
    ok('接真的 Worker：維護模式中也一樣，只看差異，沒有任何按鈕，資料沒動', /不能用備份寫回/.test(t) && await none(t) && JSON.stringify(E.kv) === was, t); delete E.env.MAINT;
    await F.plant(call)(E, JSON.parse(fs.readFileSync(f, 'utf8')), Date.now()); await x.p.setInputFiles('#settings input[type=file]', f); await x.p.waitForTimeout(400); t = await x.p.innerText('#bk-msg');
    ok('接真的 Worker：內容一樣時說一致', /跟這份備份一致/.test(t) && await none(t), t);
    // 44 號檔：讀不到、沒列出來的差異，都不能說成一樣
    { const pick = async file => { await x.p.setInputFiles('#settings input[type=file]', file || f); await x.p.waitForTimeout(400); return x.p.innerText('#bk-msg'); }, shot = async k => { if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/${k}.png` }); }, SAME = /一致，不用處理|完全一樣/;
      const g = E.env.KV.get, hide = (keys, boom) => { E.env.KV.get = async (k, m) => { if (keys.includes(k)) { if (boom) throw new Error('x'); return null; } return g(k, m); }; }, keep = JSON.stringify(E.kv), zero = f + '.zero.json', raw = f + '.raw.json';
      await shot('same'); fs.writeFileSync(zero, JSON.stringify(await F.file({ positions: [], closed: [], orders: { date: day(0), set: '', rows: [] } })));
      hide(['swing', 'orders']); t = await pick(zero); await shot('read-empty'); ok('接真的 Worker：兩份都讀空、選空的備份：說不知道，不說一致，也不叫你重新輸入', /不能判定一不一致/.test(t) && /現在：持倉 不知道、交易紀錄 不知道、掛單表 不知道/.test(t) && !SAME.test(t) && !/再照上面的差異重新輸入/.test(t), t);
      hide(['swing', 'orders'], true); t = await pick(zero); await shot('read-error'); ok('接真的 Worker：兩份都讀錯：一樣說不知道', /不能判定一不一致/.test(t) && /讀不出來/.test(t) && !SAME.test(t), t);
      hide(['orders']); t = await pick(); await shot('read-empty-orders'); ok('接真的 Worker：只有掛單表讀空：持倉照樣顯示，整體不說一致', /現在：持倉 1 筆/.test(t) && /掛單表 不知道/.test(t) && /不能判定/.test(t) && !SAME.test(t), t);
      let got = 0; x.p.on('download', () => { got++; }); for (const [k, boom] of [[['swing'], false], [['orders'], false], [['swing', 'orders'], true]]) { hide(k, boom); await x.p.click('text=下載備份到這台電腦'); await x.p.waitForTimeout(400); t = await x.p.innerText('#bk-msg'); if (/已下載/.test(t) || !/沒有做成備份檔/.test(t)) got += 100; } await shot('download-refused'); ok('接真的 Worker：讀不到時按下載：沒有檔案，寫明沒有做成備份', got === 0, [got, t]);
      E.env.KV.get = g; t = await pick(); ok('接真的 Worker：恢復讀得到之後，又正常說一致', SAME.test(t), t);
      E.kv.swing.positions[0].mkt = 'otc'; E.kv.swing.positions[0].code = '9997'; E.kv.orders.date = day(3); t = await pick(); await shot('diff-code-market-date'); ok('接真的 Worker：代號、市場、掛單日期不同：都列出來，不說一致', /代號 現在 9997，備份是 9999/.test(t) && /市場 現在 上櫃，備份是 上市/.test(t) && /掛單日期 現在/.test(t) && !SAME.test(t), t);
      E.kv.swing.positions = []; E.kv.swing.closed = []; E.kv.orders.rows = []; t = await pick(); await shot('diff-real-empty'); ok('接真的 Worker：現在確實是 0 筆：顯示 0，並列出重新輸入要用的買進日、買進價、股數、市場', /現在：持倉 0 筆/.test(t) && /只有備份裡有/.test(t) && /買進日/.test(t) && /買進價 100/.test(t) && /股數 777/.test(t) && /市場 上市/.test(t), t);
      E.kv = JSON.parse(keep); fs.writeFileSync(raw, JSON.stringify({ positions: E.kv.swing.positions, closed: [] })); t = await pick(raw); await shot('raw'); ok('接真的 Worker：手動複製的原始資料：只說持倉一致，掛單表沒有比對', /掛單表沒有比對/.test(t) && /備份裡：持倉 1 筆、交易紀錄 0 筆、掛單表 不在檔案裡/.test(t) && !/。。/.test(t) && !SAME.test(t), t);
      const evil = '<img src=x onerror=window.HIT=1>'; E.kv.swing.positions[0].name = evil; E.kv.swing.positions[0].split = { d: day(2), s: 2 }; t = await pick(); ok('接真的 Worker：名稱夾帶網頁碼：只當文字顯示', !(await x.p.evaluate(() => window.HIT)) && await x.p.locator('#bk-msg img').count() === 0 && /<img src/.test(t), t);
      await x.p.route('**/backup/restore', async r => { const no = { added: [], gone: [], changed: [] }; await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify({ status: 'diff', same: false, now: { positions: 1, closed: 0, orders: 1 }, after: { positions: 1, closed: 0, orders: 1 }, diff: { positions: no, closed: no, orders: no, table: [], unsold: [] } }) }); }); t = await pick(); await x.p.unroute('**/backup/restore'); ok('萬一 Worker 說不同、卻沒有列出哪裡不同：寫明仍有沒列出來的差異', /仍有沒列出來的差異，不能判定一致/.test(t) && !SAME.test(t), t);
      E.kv = JSON.parse(keep); const fine = { positions: [F.P()], closed: [], orders: { date: day(1), set: '', rows: [] } }; E.kv['bk:' + day(1)] = await F.file(fine); E.kv.bkFail = { day: day(0), at: Date.now(), why: { orders: 'none' } }; await x.p.click('text=⚙ 設定'); await x.p.click('text=⚙ 設定'); await x.p.waitForTimeout(400); t = await x.p.innerText('#bk-auto'); await shot('auto-failed'); ok('設定頁：自動備份沒成功會寫哪一天、讀不到什麼，也寫最近一次成功', t.includes(`${day(0)} 的自動備份沒有成功：讀不到掛單表`) && t.includes(`最近一次成功的自動備份：${day(1)}`), t);
      // 48 號檔：檔案還在，不等於那天備份成功
      const auto = async k => { await x.p.click('text=⚙ 設定'); await x.p.click('text=⚙ 設定'); await x.p.waitForTimeout(400); t = await x.p.innerText('#bk-auto'); if (k) await shot('48-' + k); return t; };
      for (const [k, name, v, why] of [['bad-row', '內層壞列', await F.file({ ...fine, positions: [{ id: 'a' }] }), '有一筆資料缺代號'], ['bad-sum', '檢查碼錯', { ...await F.file(fine), sum: 'x' }, '內容跟存檔時不一樣'], ['no-orders', '缺掛單表', await F.file({ ...fine, orders: null }), '裡面沒有掛單表']]) {
        E.kv['bk:' + day(0)] = v; await auto(k); ok(`設定頁：今天的舊備份${name}：失敗訊息還在、最近一次成功是昨天、另外寫不算成功`, t.includes(`${day(0)} 的自動備份沒有成功`) && t.includes(`最近一次成功的自動備份：${day(1)}`) && t.includes('有 1 份檔案還在，但不算成功') && t.includes(`${day(0)} ${why}`), t); }
      delete E.kv['bk:' + day(1)]; await auto('only-bad'); ok('設定頁：只有不完整的舊備份：寫還沒有成功的備份', /還沒有成功的自動備份/.test(t) && !/最近一次成功/.test(t) && /不算成功/.test(t), t);
      E.kv['bk:' + day(0) + '-1801-test'] = await F.file(fine); await auto('later-ok'); ok('設定頁：同一天後來存成完整的：寫今天成功、不再寫失敗，舊檔另外列', t.includes(`最近一次成功的自動備份：${day(0)}`) && !/沒有成功：/.test(t) && /有 1 份檔案還在/.test(t), t);
      delete E.kv['bk:' + day(0) + '-1801-test']; E.kv['bk:' + day(0)] = await F.file(fine); await auto('full'); ok('設定頁：正例：今天的舊備份完整合格：算成功，沒有警告', t.includes(`最近一次成功的自動備份：${day(0)}`) && !/⚠/.test(t), t);
      await x.p.route('**/backup/list', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify({ list: [{ key: 'bk:' + day(0) }] }) })); await auto(); await x.p.unroute('**/backup/list'); ok('設定頁：Worker 還是舊的、沒有檢查過：不說成功', /不能確認/.test(t) && !/最近一次成功/.test(t), t);
      E.kv = JSON.parse(keep); }
    await x.p.evaluate(() => load()); await x.p.waitForTimeout(300); t = await x.p.innerText('#pos-list');
    ok('接真的 Worker：待核的舊持倉標先核對、掛單表停用', /先核對/.test(t) && E.kv.swing.positions[0].shares === 777 && E.kv.orders.chk === 'restored', t);
    down = true; await x.p.evaluate(() => load()); await x.p.waitForTimeout(300);
    ok('接真的 Worker：讀取失敗，舊持倉不留在畫面', !/測試 9999|@ 100/.test(await x.p.innerText('#pos-list')) && await x.p.locator('#pos-list form').count() === 0, await x.p.innerText('#pos-list'));
    down = false; await x.ctx.close();
    x = await open('holdings.html', null, { api });
    ok('處理帳頁：還原的掛單表說明要重新存', /還沒確認/.test(await x.p.innerText('#orders-status')), await x.p.innerText('#orders-status')); await x.ctx.close();
    E.kv.beat = { at: Date.now() }; x = await open('holdings.html', null, { api });
    { const keep = JSON.stringify(E.kv.orders), put = async v => { await x.p.evaluate(v => { document.getElementById('orders-text').value = v; return saveOrders(); }, v); return x.p.innerText('#orders-status'); };
      for (const [name, v, want] of [['同一檔兩列', '9001 甲 94 - - 80\n9001 甲 95 - - 80', /第 2 列.*第 1 列.*同一檔/], ['21 列', Array.from({ length: 21 }, (_, i) => `${8001 + i} 甲 1 - - -`).join('\n'), /20 檔/], ['價格混了文字', '9001 甲 94ZZ7788 - - 80', /第 1 列的第一批/], ['少一個價', 'ZZ7788 甲 94', /第 1 列/]]) {
        t = await put(v); ok(`處理帳頁：${name}：說明第幾列、不印出輸入，表沒有變`, want.test(t) && !/ZZ|7788/.test(t) && JSON.stringify(E.kv.orders) === keep, t); }
      t = await put('9001 甲 94.5 96 - 80 收'); ok('處理帳頁：正例：正常的表照存', /已存 1 檔/.test(t) && E.kv.orders.rows[0].b1 === 94.5 && E.kv.orders.rows[0].stopBy === 'close', t); }
    await x.ctx.close();
    // 46 號檔：讀不到時，畫面不說 0 筆、不讓你存；空白的掛單表不能蓋掉沒看過的表
    { const g = E.env.KV.get, keepAll = JSON.stringify(E.kv), hide = keys => { E.env.KV.get = async (k, m) => (keys.includes(k) ? null : g(k, m)); }, back = () => { E.env.KV.get = g; }, shot = async (p, k) => { if (SHOT) await p.screenshot({ path: `${SHOT}/46-${k}.png` }); }, same = k => JSON.stringify(E.kv[k]) === JSON.stringify(JSON.parse(keepAll)[k]);
      delete E.kv.safeMode; E.kv.beat = { at: Date.now() }; delete E.kv.swing.positions[0].chk; E.kv.swing.closed = [F.P({ id: 'c1', code: '9996', name: '賣過的', sellDate: day(2), sellPrice: 120, why: '其他', retPct: 19, R: 2, pnl: 1000 })]; const sw = JSON.stringify(E.kv.swing);
      hide(['swing']); x = await open('swing.html', null, { api }); t = await x.text(); await shot(x.p, 'swing-unknown'); ok('波段帳頁：持倉讀不到：寫「不知道，不是 0 筆」，沒有新增、修改的按鈕', /持倉：不知道/.test(t) && !/目前沒有波段持倉|還沒有賣出的紀錄|0 \/ 8/.test(t) && await x.p.locator('#pos-list form').count() === 0 && !x.errs.length, x.errs.join() || t);
      back(); await x.p.evaluate(() => load()); await x.p.waitForTimeout(500); t = await x.text(); ok('波段帳頁：恢復之後，持倉和已賣紀錄都在', /9999/.test(t) && /賣過的/.test(t) && !/持倉：不知道/.test(t), t);
      await x.p.click('#pos-list summary'); for (const [k, v] of [['code', '9995'], ['name', '新的'], ['price', '50'], ['shares', '10']]) await x.p.fill(`#pos-list details input[name=${k}]`, v); hide(['swing']); await x.p.click('#pos-list details button.primary'); await x.p.waitForTimeout(500); t = await x.p.innerText('#status'); await shot(x.p, 'buy-refused');
      ok('波段帳頁：按「新增」時讀不到：寫沒有存，原本的持倉和已賣紀錄沒動', /沒有存/.test(t) && JSON.stringify(E.kv.swing) === sw, t); back(); await x.p.click('#pos-list details button.primary'); await x.p.waitForTimeout(500); t = await x.p.innerText('#pos-list'); ok('波段帳頁：正例：恢復後再按一次就存好，原本的還在', /新的/.test(t) && E.kv.swing.positions.length === 2 && E.kv.swing.closed.length === 1, t); await x.ctx.close();
      E.kv.swing = { positions: [F.P({ date: day(30), lastDate: day(1) }), { id: 'b', code: '9998' }], closed: [] }; for (const page of ['swing.html', 'index.html']) { x = await open(page, null, { api }); t = await x.text(); if (page === 'swing.html') await shot(x.p, 'one-bad-row'); ok(`${page}：有一筆不合格：頁面打得開，寫明原因、只請核對`, /內容不合格/.test(t) && /先核對/.test(t) && !/開盤前掛零股賣出/.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close(); }
      E.kv.swing = JSON.parse(sw); hide(['swing']); x = await open('index.html', null, { api }); t = await x.text(); ok('首頁：持倉讀不到：寫讀不到，不說沒有持倉', /讀不到/.test(t) && !/沒有波段持倉|沒有持倉/.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close(); x = await open('holdings.html', null, { api }); t = await x.p.innerText('#stock-grid'); ok('處理帳頁：持倉讀不到時，監控名單照樣在', /範例一/.test(t) && !/讀不到監控名單/.test(t), t); await x.ctx.close(); back();
      hide(['orders']); x = await open('holdings.html', null, { api }); const st = () => x.p.innerText('#orders-status'), press = async () => { await x.p.click('text=存到 Worker'); await x.p.waitForTimeout(1500); return st(); };      // 同一個 key 一秒只能寫一次，要等久一點
      t = await st(); await x.p.locator('#orders-box').scrollIntoViewIfNeeded(); if (SHOT) await x.p.locator('#orders-box').screenshot({ path: `${SHOT}/46-orders-unknown.png` }); ok('處理帳頁：掛單表讀不到：不說還沒存過', /讀不到掛單表/.test(t) && !/還沒存過|空白的表/.test(t), t);
      t = await press(); ok('處理帳頁：讀不到時按存空白表：沒有存', /沒有存/.test(t) && same('orders'), t); back(); t = await press(); if (SHOT) await x.p.locator('#orders-box').screenshot({ path: `${SHOT}/46-orders-blank-refused.png` }); ok('處理帳頁：剛好恢復時按存空白表：也不會清掉沒看過的表', /沒有存。現在的表有 1 檔/.test(t) && same('orders'), t);
      await x.p.evaluate(() => loadOrders()); await x.p.waitForTimeout(300); ok('處理帳頁：重新讀到目前的表', /目前的表/.test(await st()) && /9001/.test(await x.p.inputValue('#orders-text')), await st()); await x.p.fill('#orders-text', '9002 乙 20 21 - 18'); t = await press(); ok('處理帳頁：正例：整份換新的表', /已存 1 檔/.test(t) && E.kv.orders.rows[0].code === '9002', t); await x.p.fill('#orders-text', ''); t = await press(); ok('處理帳頁：框框空的，按一次不會清掉', /框框裡是空的/.test(t) && E.kv.orders.rows.length === 1, t); t = await press(); ok('處理帳頁：正例：看過之後，再按一次才清空', /已清空/.test(t) && !E.kv.orders.rows.length, t); await x.ctx.close();
      E.kv.swing.positions[0].price = '一百'; x = await open('swing.html', null, { api }); let files = 0; x.p.on('download', () => files++); await x.p.click('text=⚙ 設定'); await x.p.click('text=下載備份到這台電腦'); await x.p.waitForTimeout(500); t = await x.p.innerText('#bk-msg'); if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/46-download-bad-row.png` }); ok('波段帳頁：有一筆壞資料時下載：沒有檔案，寫明哪裡不對', files === 0 && /沒有做成備份檔/.test(t) && /內容不合格/.test(t), [files, t]); await x.ctx.close();
      E.kv = JSON.parse(keepAll); }
    E.kv.safeMode = { at: 1 }; x = await open('swing.html', null, { api });
    ok('剛從停用恢復、還沒清完：畫面說暫時沒有提醒', /剛從停用恢復/.test(await x.p.innerText('#status')), await x.p.innerText('#status')); await x.ctx.close();
  } catch (e) { ok('接真的 Worker：流程中斷', false, e.message); }
  }
  // ── 安全退回版配新網頁（PAGES_DIR 換成舊網頁再跑一次，就是舊網頁配安全版） ──
  { const W = await F.load([], path.join(__dirname, '..', 'worker-safe.js')), call = F.caller(W);
    const E = F.mk({ swing: { scan: { ...yes.scan, hold: [] }, positions: yes.positions, closed: [], rev: 'r' } }, { NEW_BUYS: '解除限制' }); E.realTime = true;
    for (const page of ['index.html', 'swing.html', 'holdings.html', 'daytrade.html']) {
      x = await open(page, null, { api: (p, o2) => call(E, p, o2, Date.now()) }); t = (await x.text()).replace(/目前不開新倉、不加碼，下面的進場[\s\S]*?出場（只看收盤）/, '').replace('這一頁只供觀察：進場價、股數、停利價和進場提醒都先關掉', '');
      const m = page === 'daytrade.html' && process.env.PAGES_DIR ? null : t.match(BUY);
      if (process.env.PAGES_DIR) { ok(`安全退回版配舊網頁・${page}：沒有任何候選股和價位、不叫人直接賣（舊網頁的固定標題還在）`, !/候選甲|8888|51.5|還在下面就賣|開盤前掛零股賣出|大盤多方：波段帳可以買/.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close(); continue; }
      ok(`安全退回版・${page}：沒有買進指示、不叫人直接賣`, !m && !/候選甲|還在下面就賣|開盤前掛零股賣出/.test(t) && !x.errs.length, x.errs.join() || JSON.stringify(m) + t); await x.ctx.close();
    } }
  // ── 公開檔案的白名單：用假的處理帳和名單，確認只留市場狀態（26 號檔第 6 項） ──
  if (process.env.PART !== 'safe') {
    const { publicOut } = require('../swing/scan.js');
    const o = publicOut ? publicOut({ v: 1, date: day(1), made: 'm', secs: 1, buyOk: true, market: { date: day(1), close: 3, trend: 1, secret: 9 }, universe: { fresh: 1 }, cands: [{ ...cand, held: true }], nearMiss: [cand], hold: [{ code: '9998' }], positions: [{ code: '9999', price: 100 }], posRead: true }) : {};
    ok('公開檔：只有日期、市場、統計數字', Object.keys(o).sort().join() === 'count,date,made,market,secs,universe,v' && !/8888|9998|9999|51.5|secret/.test(JSON.stringify(o)), JSON.stringify(o));
    for (const f of ['swing/output/latest.json', 'radar/output/latest.json']) { const s = fs.readFileSync(path.join(ROOT, f), 'utf8'), j = JSON.parse(s);
      ok(`${f}：沒有名單、限價、持股或操作建議`, !['cands', 'nearMiss', 'hold', 'positions', 'buyOk', 'A', 'head', 'triggers', 'levels'].some(k => k in j) && !/limit|shares|held|照名單/.test(s), Object.keys(j).join()); }
  }
  if (process.env.PART !== 'safe') { const { publicOut } = require('../radar/run.js'); const o = publicOut ? publicOut({ v: 1, date: 'd', state: { label: 'x', secret: 1 }, tt: { trend: 1 }, lights: [{ name: 'n', v: 1, w: 1, why: '賣' }], 之後新增的欄位: '持股 9999', A: { hold: '賣' } }) : { bad: 1 }; ok('雷達公開檔：之後新增的欄位不會自動公開', !/9999|secret|賣|bad/.test(JSON.stringify(o)), JSON.stringify(o)); }
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
