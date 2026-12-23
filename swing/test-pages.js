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
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + String(x).slice(0, 500)); };
  async function open(page, st, o = {}) {
    const ctx = await b.newContext({ viewport: { width: o.w || 390, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1, acceptDownloads: true });
    await ctx.addInitScript(o.init || (() => { localStorage.setItem('warKey', 'k'); localStorage.setItem('ttRisk', '{"capital":1000000}'); }));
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
      if (u.pathname === '/swing/state') return now ? J(now) : J({ error: '壞了' }, 500);
      if (u.pathname === '/radar/state') return J({ radar });
      if (u.pathname === '/orders') return J({ rows: [] });
      if (u.pathname === '/backup/export') return J({ app: 'war-room-backup', v: 1, at: new Date().toISOString(), data: { positions: st.positions, closed: [], orders: null }, sum: 'x' });
      if (u.pathname === '/backup/restore') return J(JSON.parse(q.postData()).confirm ? { ok: true, restored: true } : { ok: true, preview: true, at: new Date().toISOString(), now: { positions: 2, closed: 1, orders: 0 }, after: { positions: 1, closed: 0, orders: 0 }, lost: 2, unsold: 0, rev: 'r' });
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
  ok('還原：先顯示差異和警告', /還原後會不見/.test(await x.p.innerText('#bk-msg')), await x.p.innerText('#bk-msg'));
  if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/backup.png` });
  await x.p.click('text=確定還原'); await x.p.waitForTimeout(300);
  ok('還原：完成後說明先核對', /已還原/.test(await x.p.innerText('#bk-msg')), await x.p.innerText('#bk-msg')); await x.ctx.close();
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
    await x.p.evaluate(() => { LIVE = { 9999: { z: 80, bid: true, traded: true, y: 88, u: 96, w: 79 } }; render(); });
    t = await x.text();
    ok(`${page}：只有買價低於停損線時寫先核對`, /先核對/.test(t) && !/還在下面就賣/.test(t) && !x.errs.length, x.errs.join() || t); await x.ctx.close();
  }
  // ── 網頁接真的候選 Worker：備份、差異、還原、還原後讀取失敗 ──
  try { const W = await F.load([]), call = F.caller(W), E = F.mk({ swing: { positions: [{ ...F.P({ date: day(30), lastDate: day(1), shares: 777 }) }], closed: [], rev: 'r1' }, orders: { date: day(0), set: new Date().toISOString(), rows: [{ code: '9998', name: '範例乙', b1: 20, b2: 21, keep: 22, stop: 18, stopBy: '1h' }] } });
    let down = false;
    const api = (p, o2) => (down ? { status: 500, j: { error: '壞了' } } : call(E, p, o2, Date.now()));
    x = await open('swing.html', null, { api });
    await x.p.click('text=⚙ 設定');
    const [d2] = await Promise.all([x.p.waitForEvent('download'), x.p.click('text=下載備份到這台電腦')]), f = await d2.path();
    E.kv.swing.positions[0].shares = 500; E.kv.swing.positions[0].stop = 95; E.kv.orders.rows[0].b1 = 19;
    await x.p.setInputFiles('#settings input[type=file]', f); await x.p.waitForTimeout(400);
    t = await x.p.innerText('#bk-msg');
    ok('接真的 Worker：還原前逐欄列出差異', /股數 500 變成 777/.test(t) && /停損線 95 變成 90/.test(t) && /第一批 19 變成 20/.test(t), t);
    if (SHOT) await x.p.locator('#settings').screenshot({ path: `${SHOT}/diff.png` });
    await x.p.click('text=確定還原');
    await x.p.waitForFunction(() => /已還原/.test(document.getElementById('bk-msg').innerText) && /先核對/.test(document.getElementById('pos-list').innerText), null, { timeout: 8000 }).catch(() => {});
    t = await x.text();
    ok('接真的 Worker：還原後持倉標先核對、掛單表停用', /先核對/.test(t) && /掛單表也先停用/.test(t) && E.kv.swing.positions[0].shares === 777 && E.kv.orders.chk === 'restored', await x.p.innerText('#bk-msg') + await x.p.innerText('#pos-list'));
    down = true; await x.p.evaluate(() => load()); await x.p.waitForTimeout(300);
    ok('接真的 Worker：還原後讀取失敗，舊持倉不留在畫面', !/測試 9999|@ 100/.test(await x.p.innerText('#pos-list')) && await x.p.locator('#pos-list form').count() === 0, await x.p.innerText('#pos-list'));
    down = false; await x.ctx.close();
    x = await open('holdings.html', null, { api });
    ok('處理帳頁：還原的掛單表說明要重新存', /還沒確認/.test(await x.p.innerText('#orders-status')), await x.p.innerText('#orders-status')); await x.ctx.close();
    E.kv.restoreLock = { id: 'L', at: new Date().toISOString(), pre: 'bk:pre-1' }; E.kv['bk:pre-1'] = { raw: { swing: { positions: [], closed: [], rev: 'before' }, orders: null } };
    x = await open('swing.html', null, { api });
    ok('還原中斷：畫面說資料已鎖住', /還原沒有完成/.test(await x.p.innerText('#status')), await x.p.innerText('#status'));
    await x.p.click('text=⚙ 設定'); await x.p.click('#bk-undo button'); await x.p.waitForTimeout(500);
    ok('還原中斷：按「恢復到還原前」就回來', E.kv.restoreLock == null && E.kv.swing.positions.length === 0 && await x.p.innerText('#status') === '', JSON.stringify([E.kv.restoreLock, E.kv.swing])); await x.ctx.close();
  } catch (e) { ok('接真的 Worker：流程中斷', false, e.message); }
  }
  // ── 安全退回版配新網頁（PAGES_DIR 換成舊網頁再跑一次，就是舊網頁配安全版） ──
  { const W = await F.load([], path.join(__dirname, '..', 'worker-safe.js')), call = F.caller(W);
    const E = F.mk({ swing: { scan: { ...yes.scan, hold: [] }, positions: yes.positions, closed: [], rev: 'r' } }, { NEW_BUYS: '解除限制' });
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
      ok(`${f}：沒有名單、限價、持股或操作建議`, !['cands', 'nearMiss', 'hold', 'positions', 'buyOk', 'A', 'head', 'triggers'].some(k => k in j) && !/limit|shares|held|照名單/.test(s), Object.keys(j).join()); }
  }
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
