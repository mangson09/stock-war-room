/*
 * 網頁畫面測試：node swing/test-pages.js（要有 Playwright）
 * 用假的 Worker 回覆打開每一頁，確認不開新倉時看不到買進指示、舊 Worker 或讀不到資料時也一樣，備份按鈕能用。
 */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), SHOT = process.env.SHOT;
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
    const p = await ctx.newPage(), errs = [], calls = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.route(u => !u.href.startsWith(base), async r => {
      const q = r.request(), u = new URL(q.url()), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(x) });
      calls.push({ host: u.host, path: u.pathname, key: q.headers()['x-key'] });
      if (u.pathname === '/swing/state') return st ? J(st) : J({ error: '壞了' }, 500);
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
  for (const [name, st] of [['新 Worker', state({ ver: 'x', cfg: { newBuys: false } })], ['舊 Worker（還叫你買）', state({ cfg: {} })], ['讀不到資料', null]])
    for (const page of ['index.html', 'swing.html', 'holdings.html', 'daytrade.html', 'picks.html']) {
      const x = await open(page, st), t = (await x.text()).replace("這一頁只供觀察：進場價、股數、停利價和進場提醒都先關掉", "").replace(/目前不開新倉、不加碼，下面的進場、買法和部位都暫停使用[\s\S]*?出場（只看收盤）/, '');
      const m = t.match(BUY);
      ok(`${name}・${page}：沒有買進指示`, !m && /不開新倉|讀不到/.test(t) && !x.errs.length, m ? "[" + m[0] + "] " + t.slice(Math.max(0, m.index - 60), m.index + 60) : x.errs.join() || t);
      if (SHOT && name === '新 Worker') await x.p.screenshot({ path: `${SHOT}/${page}.png`, fullPage: page !== 'daytrade.html' });
      await x.ctx.close();
    }
  let x = await open('index.html', state({ cfg: { newBuys: false } }));
  ok('首頁：該賣的照樣提醒', /範例甲 收盤跌破停損線/.test(await x.text()), await x.text()); await x.ctx.close();
  x = await open('index.html', state({ cfg: { newBuys: true } }));
  ok('解除限制後：名單會回來', /明天買進/.test(await x.text()), await x.text()); await x.ctx.close();
  x = await open('swing.html', state({ cfg: { newBuys: false } }));
  await x.p.click('#cands summary'); let t = await x.text();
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
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
