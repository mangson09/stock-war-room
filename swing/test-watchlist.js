/*
 * 監控名單移出公開程式碼的測試：node swing/test-watchlist.js（網頁部分要有 Playwright）
 * 名單全部是假的。確認：格式錯不猜、沒設定會講、沒密碼看不到、拿掉再加回不補發舊訊號、公開檔案裡沒有名單。
 */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { at, load, mk, go, caller, Q, WATCH_LIST } = require('./fake.js');
const ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let n = 0, bad = 0;
const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 600)); };

(async () => {
  const W = await load(['runCheck', 'watchList']), S = await load(['watchList'], path.join(ROOT, 'worker-safe.js')), call = caller(W), safe = caller(S);
  console.log('── 格式');
  const L = s => W.watchList({ WATCH_LIST: s }), codes = r => r.list.map(x => x.code).join();
  ok('正常名單：8 檔，上市上櫃分得出來', L(WATCH_LIST).list.length === 8 && !L(WATCH_LIST).bad.length && L(WATCH_LIST).list.filter(x => x.mkt === 'otc').length === 2, L(WATCH_LIST));
  ok('逗號、全形逗號、換行、分號都可以', codes(L('9001 甲 上市，9002 乙-KY 上櫃\n9003 丙 上市;9004 丁 上市')) === '9001,9002,9003,9004');
  for (const [name, s, want, no] of [['沒寫上市上櫃', '9001 甲,9002 乙 上櫃', '9002', '1'], ['代號重複', '9001 甲 上市,9001 乙 上櫃', '9001', '2'], ['沒寫名稱', '9001 上市', '', '1'], ['名稱夾帶網頁語法', '9001 <img> 上市', '', '1'], ['空的', ' , ', '', ''], ['沒有這個變數', undefined, '', '']])
    ok(`${name}：不猜，記下第幾筆`, codes(L(s)) === want && L(s).bad.join() === no, L(s));
  ok('正常版和安全版讀出來一樣', [WATCH_LIST, '9001 甲,9002 乙 上櫃', undefined].every(s => JSON.stringify(L(s)) === JSON.stringify(S.watchList({ WATCH_LIST: s }))));

  console.log('── 每分鐘檢查');
  const slot = { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:1', dTrend: 1, hTrend: -1, hUpper: 90, ma60: 1, dSig: 1, hSig: 1 };
  const sym = (...c) => ({ sym: Object.fromEntries(['TAIEX', 'TPEx', ...c].map(k => [k, { ...slot }])), fired: {} });
  const run = (E, hm) => go(E, at(hm), () => W.runCheck(E.env, at(hm)));
  let E = mk({ state: sym('9001') }, { WATCH_LIST: '9001 範例一 上市' }); E.rows = [{ ...Q(95)[1], c: '9001' }]; await run(E, '10:30');
  ok('名單裡的股票：碰到減碼價照樣推播，只問名單裡的代號', E.sent.length === 1 && /碰到減碼價】範例一 9001/.test(E.sent[0]) && E.urls.some(u => /ex_ch=tse_9001\.tw%7Ctse_t00\.tw&/.test(u)), [E.sent, E.urls]);
  for (const [name, list, want] of [['沒有這個變數', undefined, /沒有設定】\n全部個股/], ['有一筆看不懂', '9001 範例一 上市,寫錯了', /有看不懂的】\n第 2 筆/]]) {
    E = mk({ state: sym('9001') }, { WATCH_LIST: list }); E.rows = [{ ...Q(80)[1], c: '9001' }];
    await run(E, '08:44'); const early = E.sent.length; for (const t of ['08:45', '08:46', '10:30', '13:29', '13:31']) await run(E, t);
    ok(`${name}：平日 08:45 起講一次，一天只有一次，不印內容`, !early && E.sent.length === 1 && want.test(E.sent[0]) && !/寫錯了/.test(E.sent[0]), E.sent);
  }
  E = mk({ state: sym() }, { WATCH_LIST: '' }); await go(E, at('10:00', '2026-12-26'), () => W.runCheck(E.env, at('10:00', '2026-12-26'))); ok('週六不提醒', !E.sent.length, E.sent);
  E = mk({ state: sym() }, { WATCH_LIST: '' }); E.tg = 'fail'; await run(E, '08:45'); E.tg = 'ok'; for (const t of ['08:50', '08:55', '09:00']) await run(E, t); ok('第一次沒送成功：會補送，只成功一次', E.sent.length === 1, E.sent);
  E = mk({ state: { ...sym('9001', '9002'), pend: [{ id: 'h:9002:::1', at: at('10:28'), kind: 'h', code: '9002', sig: 1, dir: -1, s: { t: 1, dir: -1, entry: 9, stop: 9, targets: [] } }] } }, { WATCH_LIST: '9001 範例一 上市' }); await run(E, '10:30');
  ok('拿掉一檔：狀態忘掉，還沒送的提醒作廢，其他檔不受影響', !E.kv.state.sym['9002'] && !!E.kv.state.sym['9001'] && !E.sent.length && !E.kv.state.pend && E.kv.state.void.some(v => v.code === '9002'), [E.sent, E.kv.state]);
  // 拿掉幾天再加回來：中間收完的日線翻多不能補發
  const day = 86400e3, bars = []; for (let i = 460; i >= 1; i--) { const c = i > 12 ? 100 - (460 - i) * 0.05 : 130; bars.push({ t: at('09:00') - i * day, c }); }
  const up = u => { if (!/9002/.test(decodeURIComponent(u))) throw new Error('x'); return new Response(JSON.stringify({ chart: { result: [{ timestamp: bars.map(b => b.t / 1000), indicators: { quote: [{ open: bars.map(b => b.c), high: bars.map(b => b.c + 1), low: bars.map(b => b.c - 1), close: bars.map(b => b.c) }] }, meta: {} }] } })); };
  const back = async gone => { const e = mk({ state: sym('9001', '9002') }, { WATCH_LIST: gone ? '9001 範例一 上市' : '9001 範例一 上市,9002 範例二 上市' }); e.up = async u => up(u); e.kv.state.sym['9002'] = { ...slot, dSlot: 'old', hSlot: '2026-12-22:1' };
    if (gone) { await run(e, '10:29'); e.env.WATCH_LIST = '9001 範例一 上市,9002 範例二 上市'; } await run(e, '10:30'); await run(e, '10:31'); return e; };
  const a = await back(false), b = await back(true);
  ok('對照：一直在名單裡的，日線翻多會推播', a.sent.some(t => /範例二/.test(t) && /日線翻多/.test(t)), [a.sent, a.kv.state.sym['9002']]);
  ok('拿掉再加回來：有重新算，不補發舊的翻多', b.kv.state.sym['9002'].dSig > 1 && !b.sent.length, [b.sent, b.kv.state.sym['9002']]);

  console.log('── 誰看得到');
  const secret = /900\d|範例/;
  for (const [name, c, w] of [['正常版', call, W], ['安全版', safe, S]]) {
    E = mk({}); const good = await c(E, '/swing/state'); const leak = [], tried = []; ok(`${name}：有密碼拿得到名單`, good.j.watch.list.length === 8, good);
    for (const h of [{}, { 'X-Key': 'wrong' }]) for (const p of ['/', '/version', '/swing/state', '/orders', '/radar/state', '/backup/export']) {
      const r = await c(E, p, { headers: h }); tried.push(p); if (secret.test(r.t)) leak.push([p, h, r.t]);
    }
    ok(`${name}：沒密碼、密碼錯，六個網址都沒有名單`, tried.length === 12 && !leak.length, leak);
  }

  console.log('── 公開檔案');
  const hard = /(tse|otc)_\d{4}|\{\s*code:\s*'\d{4}'|=\s*\[\s*\[?'\d{4}'/;
  for (const f of ['worker.js', 'worker-safe.js', 'holdings.html', 'daytrade.html', 'index.html', 'swing.html', 'war.js', 'data.js']) { const m = read(f).replace(/otc_006201/g, '').match(hard); ok(`${f}：沒有寫死的個股名單`, !m, m && m[0]); }

  console.log('── 網頁');
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.log('沒有 Playwright，略過網頁'); }
  if (chromium) {
    const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.css') ? 'text/css' : 'text/javascript' }); r.end(fs.readFileSync(f)); }).listen(0);
    const base = `http://127.0.0.1:${srv.address().port}/`, br = await chromium.launch();
    const open = async (page, { key = 'k', list = WATCH_LIST, old, extra, w = caller(W) } = {}) => {
      const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), p = await ctx.newPage(), errs = [], e = mk({ swing: { positions: [], closed: [] }, orders: { date: '2026-12-22', rows: [] } }, { WATCH_LIST: list }), ctl = { fail: false };
      e.realTime = true;      // 有真的瀏覽器在等，不能把等待時間縮短，不然會在畫面還沒好的時候就檢查
      await ctx.addInitScript(([k, x]) => { if (k) localStorage.setItem('warKey', k); if (x) localStorage.setItem('ttExtra', x); }, [key, extra]);
      p.on('pageerror', x => errs.push(x.message));
      await p.route(u => !u.href.startsWith(base), async r => {
        const q = r.request(), u = new URL(q.url()), J = (j, s) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(j) });
        if (q.method() === 'OPTIONS') return J({}, 200);
        if (u.searchParams.get('url')) return J({ error: 'x' }, 502);
        if (ctl.fail) return J({ error: '壞了' }, 500);
        const res = await w(e, u.pathname, { headers: { 'X-Key': q.headers()['x-key'] || '' } }, Date.now()); if (old && res.j) delete res.j.watch; return J(res.j || {}, res.status);
      });
      await p.goto(base + page); await p.waitForTimeout(1200);
      return { p, errs, ctl, ctx, grid: () => p.innerText('#stock-grid') };
    };
    let x = await open('holdings.html'), t = await x.grid();
    ok('處理帳頁：有密碼，8 檔都在、沒有警告', '一二三四五六七八'.split('').every(k => t.includes('範例' + k)) && !/⚠️ (監控|還沒|戰情室|Worker|讀不到)/.test(t) && !x.errs.length, [t, x.errs]);
    if (process.env.SHOT) await x.p.screenshot({ path: process.env.SHOT + '/ok.png' });
    x.ctl.fail = true; await x.p.evaluate(() => loadAll(true)); t = await x.grid();
    ok('處理帳頁：之後讀不到，名單留著並寫明', /讀不到監控名單/.test(t) && /範例一/.test(t), t); await x.ctx.close();
    for (const [name, o, want] of [['沒密碼', { key: '' }, /還沒輸入戰情室密碼/], ['密碼錯', { key: 'zz' }, /密碼不對/], ['名單沒設定', { list: '' }, /監控名單還沒設定/], ['Worker 還是舊版', { old: true }, /Worker 還是舊版/], ['有一筆看不懂', { list: '9001 範例一 上市,寫錯' }, /第 2 筆看不懂/]]) {
      x = await open('holdings.html', o); t = await x.grid();
      ok(`處理帳頁：${name}，畫面寫明${o.list ? '，其他檔照常' : '、沒有任何名單'}`, want.test(t) && (o.list ? /範例一/.test(t) : !secret.test(t)) && !x.errs.length, [t, x.errs]);
      if (process.env.SHOT && name === '名單沒設定') await x.p.locator('#stock-grid').screenshot({ path: process.env.SHOT + '/none.png' });
      await x.ctx.close();
    }
    x = await open('holdings.html', { extra: '[{"code":"9001","name":"重複","mkt":"tse"},{"code":"9100","name":"自選甲","mkt":"tse"}]' }); t = await x.grid();
    ok('處理帳頁：自己加的自選股還在，重複的不列兩次', /自選甲/.test(t) && !/重複/.test(t) && await x.p.evaluate(() => STOCKS.length) === 9, t); await x.ctx.close();
    x = await open('holdings.html', { w: safe }); t = await x.grid(); ok('處理帳頁配安全版：名單照樣看得到', /範例八/.test(t) && !x.errs.length, [t, x.errs]); await x.ctx.close();
    for (const [key, want] of [['k', 8], ['', 0]]) { x = await open('daytrade.html', { key }); const c = await x.p.evaluate(() => CORE_WATCH.length); ok(`當沖頁：${key ? '有密碼知道哪幾檔已在監控' : '沒密碼不知道名單'}`, c === want && !x.errs.length, [c, x.errs]); await x.ctx.close(); }
    await br.close(); srv.close();
  }
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`); process.exit(bad ? 1 : 0);
})();
