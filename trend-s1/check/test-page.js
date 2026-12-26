/*
 * 示範頁的實際入口測試：真的開瀏覽器、真的背景工作（30z-6）。網頁檔案由測試程式直接交給瀏覽器，不開任何連線。
 * 用法：unshare -rn node trend-s1/check/test-page.js
 */
'use strict';
const fs = require('fs'), path = require('path'), { chromium } = require('playwright'), root = path.join(process.env.S1DIR ? path.resolve(process.env.S1DIR) : path.join(__dirname, '..'), '..'), BASE = 'http://s1.invalid/trend-s1/';
let n = 0, bad = 0; const ok = (what, v, got) => { n++; if (!v) bad++; if (!v || process.argv.includes('--all')) console.log(`${v ? '✓' : '✗ 錯誤'}　Z6　${what}${got == null ? '' : '　→ ' + got}`); };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 900 } }), outside = [], errs = []; let slow = 0, tamper = '', jobs = 0;
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url()); if (u.host !== 's1.invalid') { outside.push(u.href); return r.abort(); }
    const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    let body = fs.readFileSync(f); const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)];
    if (f.endsWith('demo-job.js')) { jobs++; body = `{const t=Date.now();while(Date.now()-t<${slow});}\n${body}`; if (tamper) body = String(body).replace('{ token, key, ...r, versions: self.S1D.versions(key, feed, full.marks), origin: self.S1A.origin(full.card) }', tamper); }
    return r.fulfill({ status: 200, contentType: type, body });
  });
  const p = await ctx.newPage(); await p.addInitScript(() => { const r = Date.now; window.jump = 0; Date.now = () => r() + window.jump; }); p.on('pageerror', e => errs.push(e.message));
  const st = () => p.evaluate(() => ({ s: document.getElementById('card').dataset.state, k: document.getElementById('card').dataset.key, t: document.getElementById('card').innerText, aged: !!document.querySelector('.aged'), old: !!document.querySelector('#card .old') })), done = (k, s, ms) => p.waitForFunction(([k, s]) => { const d = document.getElementById('card').dataset; return d.key === k && d.state === s; }, [k, s], { timeout: ms || 20000 }), nap = ms => p.waitForTimeout(ms), ends = (k, ms) => p.waitForFunction(k => { const d = document.getElementById('card').dataset; return d.key === k && d.state !== 'busy' && d.state; }, k, { timeout: ms || 20000 }).then(h => h.jsonValue()), pick = k => p.click(`.pick button[data-id=${k}]`), source = on => p.evaluate(v => dispatchEvent(new CustomEvent('s1-source', { detail: { on: v } })), on);
  await p.goto(BASE + 'index.html'); await done('daily', 'ok'); let v = await st();
  ok('正常：背景算完才顯示，沒有待核橫幅', !v.aged && jobs === 1 && v.t.length > 80);
  const ids = await p.$$eval('.pick button', l => l.map(x => x.dataset.id)), wide = []; for (const k of ids) { await pick(k); await done(k, 'ok'); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) wide.push(k); }
  ok(`${ids.length} 個情境都算得出來，手機寬度沒有橫捲動`, ids.length === 12 && !wide.length, wide.join());
  // 換股票：舊的還沒算完
  await p.reload(); await done('reopen', 'ok'); slow = 1200; await pick('ok'); await nap(100); slow = 0; await pick('cal'); await done('cal', 'ok'); const a = (await st()).t; await nap(1800); v = await st();
  ok('連續切換：先要求的晚回來，不會蓋掉後要求的', v.k === 'cal' && v.t === a);
  slow = 1200; await pick('delay'); await nap(200); v = await st(); ok('第一次看的股票還沒算完：不顯示方向和價位，也不留別檔的', v.k === 'delay' && v.s === 'busy' && /計算中/.test(v.t) && !/收盤/.test(v.t), v.t.slice(0, 40)); slow = 0;
  // 來源停用
  await pick('read'); await done('read', 'ok'); slow = 1200; await pick('ok'); await pick('read'); await nap(200); await source(false); v = await st(); const w0 = v.t; await nap(1800); const w1 = await st();
  ok('計算到一半來源停用：結果作廢，標待核，舊警戒照列', v.s === 'fail' && v.aged && v.old && /來源已停用/.test(v.t) && w1.t === w0 && w1.s === 'fail');
  slow = 0; await pick('cal'); await nap(1500); v = await st(); ok('停用期間換股票：不計算、不當成現況', v.s === 'fail' && v.k === 'cal' && v.aged && /來源已停用/.test(v.t));
  await source(true); await done('cal', 'ok'); ok('來源恢復：重新算過才恢復顯示', !(await st()).aged);
  // 逾時
  slow = 7000; await pick('read'); await done('read', 'fail', 9000); v = await st(); ok('超過 5 秒：真的中止，標逾時待核，舊警戒照列', /逾時/.test(v.t) && v.aged && v.old); const w2 = v.t; await nap(3000); ok('逾時的工作之後不會冒出結果', (await st()).t === w2); slow = 0;
  // 假結果
  const V = 'versions: self.S1D.versions(key, feed, full.marks)', O = 'origin: "synthetic"';
  await pick('fix'); await done('fix', 'ok');
  for (const [name, t] of [['正式入口以外的卡片（沒有來源標記）', `{ token, key, ...r, ${V} }`], ['編號不對', `{ token: token - 1, key, ...r, ${V}, origin: "synthetic" }`], ['別檔的結果', `{ token, key: "ok2", ...r, ${V}, origin: "synthetic" }`], ['沒有自編標記', `{ token, key, ...r, ${V}, card: { ...r.card, synthetic: undefined }, origin: "synthetic" }`]]) { tamper = t; await pick('fix'); const e = await ends('fix'); v = await st(); ok(`${name}：不當成現況`, e === 'fail' && v.aged && /待核/.test(v.t)); }
  // 版本：背景用的每一種資料，跟畫面這邊差一種就不採用
  const zone = () => p.evaluate(() => ({ chart: document.getElementById('chart').dataset.live, more: document.getElementById('more').dataset.live, c: document.getElementById('chart').innerText, d: document.getElementById('more').textContent, chips: document.querySelector('.chips') ? document.querySelector('.chips').innerText : '' }));
  for (const k of ['quotes', 'session', 'events', 'alerts', 'anchor', 'until', 'proof', 'contract', 'ticks', 'rules']) { tamper = `{ token, key, ...r, versions: { ...self.S1D.versions(key, feed, full.marks), ${k}: 'x' }, ${O} }`; await pick('fix'); ok(`30zb-6 版本不同（${k}）：不採用`, await ends('fix') === 'fail' && (await st()).aged); }
  tamper = `{ token, key, ...r, ${O} }`; await pick('fix'); ok('30zb-6 沒有附版本：不採用', await ends('fix') === 'fail' && (await st()).aged);
  tamper = `{ token, key, ...r, ${V}, print: 'other', ${O} }`; await pick('fix'); ok('30zb-6 同一版卻換了內容（指紋不同）：不採用', await ends('fix') === 'fail' && (await st()).aged);
  // 版本都對、內容被換掉：第一次收到就要擋，不能等第二次才比
  const LV = 'fresh: { state: "正常", live: true }', NO = 'alerts: { rows: [], line: "" }';
  for (const [k, name, t] of [['reopen', '沒核對過的存檔自稱是現況', LV], ['reopen', '警戒 1 輪換成 0 輪又自稱是現況', `${LV}, ${NO}`], ['read', '警戒清單換成空的', NO], ['read', '已看過的註記被改掉', 'alerts: { ...r.alerts, rows: r.alerts.rows.map(v => ({ ...v, read: false })) }'], ['read', '截止時間不同', 'now: r.now + 1000'], ['read', '卡片換成別的情境', 'card: self.S1D.build(self.S1D.SCENES.find(s => s.id === "ok")).card']]) {
    tamper = ''; await p.goto(BASE + 'index.html#daily'); await p.reload(); await done('daily', 'ok'); tamper = `{ token, key, ...r, ${V}, ${t}, ${O} }`; await pick(k); const e = await ends(k); v = await st(); ok(`30zd-6 第一次就收到換過的結果（${name}）：不採用，不顯示方向`, e === 'fail' && /待核/.test(v.t) && !/收盤/.test(v.t), v.t.slice(0, 40)); tamper = ''; await pick(k); await ends(k); // 等到有結果就好，對不對由下一行判
    ok(`30zd-6 之後收到正常結果就恢復（${name}）`, (await st()).s === 'ok');
  }
  // 30zf-6：警戒、文字、版本都對，只有真正拿來畫的圖被換掉
  const PLOT = f => `plot: (p => { ${f}; return p; })(JSON.parse(JSON.stringify(r.plot)))`, line = () => p.evaluate(() => ({ svg: !!document.querySelector('#chart svg'), d: [...document.querySelectorAll('#chart svg path, #chart svg polyline')].map(x => x.getAttribute('d') || x.getAttribute('points')).join('|'), t: document.getElementById('chart').innerText, live: document.getElementById('chart').dataset.live, more: document.getElementById('more').textContent.length }));
  for (const [name, f] of [['一點的價格', 'p.main[p.main.length - 2].v += 30'], ['一點的時間', 'p.main[p.main.length - 2].t -= 864e5'], ['換成有參考段', 'p.ref = p.main.splice(-5)'], ['換算標記', 'p.stale = !p.stale'], ['尾端標記', 'p.tail = !p.tail']]) {
    tamper = ''; await p.goto(BASE + 'index.html#daily'); await p.reload(); await done('daily', 'ok'); tamper = `{ token, key, ...r, ${V}, ${PLOT(f)}, ${O} }`; await pick('read'); const e = await ends('read'); v = await st(); let g = await line();
    ok(`30zf-6 第一次收到只改圖的包（${name}）：不畫圖、不顯示方向，標待核`, e === 'fail' && /待核/.test(v.t) && !/收盤/.test(v.t) && !g.svg, JSON.stringify([e, g.svg, v.t.slice(0, 30)]));
    tamper = ''; await pick('read'); await ends('read'); const s0 = (await st()).s, g0 = await line(); tamper = `{ token, key, ...r, ${V}, ${PLOT(f)}, ${O} }`; await pick('read'); await ends('read'); v = await st(); g = await line();
    ok(`30zf-6 先看過正常的、同一版後續包只改圖（${name}）：留著原來那張並標上次，三輪舊警戒照列`, s0 === 'ok' && g0.svg && g0.live === 'yes' && v.s === 'fail' && v.aged && v.old && /警戒 3 輪仍在/.test(v.t) && g.svg && g.d === g0.d && g.live === 'no' && /上次的資料/.test(g.t), JSON.stringify([v.s, g.live, g.d === g0.d, g.t.slice(0, 40)]));
  }
  tamper = `{ token, key, ...r, ${V}, card: full.card, ${O} }`; await p.goto(BASE + 'index.html#daily'); await p.reload(); await done('daily', 'ok'); ok('30zf-6 包裡多帶原始計算結果、內容都對：照常顯示，畫面不讀那一份', (await line()).svg); tamper = '';
  await pick('read'); await done('read', 'ok'); v = await st(); ok('30zd 三輪都已看過：仍列三輪、寫明沒有解除', /警戒 3 輪仍在/.test(v.t) && /警戒沒有解除/.test(v.t) && v.old);
  tamper = ''; await pick('fix'); await done('fix', 'ok'); let q = await zone(); ok('30zb-6 正常：每一區都標明資料截至幾點，沒有「上次」', q.chart === 'yes' && q.more === 'yes' && /資料截至 12\/24/.test(q.c) && /資料截至 12\/24/.test(q.d) && !/上次的資料|（上次）/.test(q.c + q.d + q.chips), JSON.stringify(q).slice(0, 80));
  await source(false); q = await zone(); v = await st(); ok('30zb-6 來源停用：圖、展開說明、兩個方向各自標成上次的資料和截止時間，舊警戒照列', q.chart === 'no' && q.more === 'no' && /上次的資料，截至 12\/24/.test(q.c) && /上次的資料，截至 12\/24/.test(q.d) && (q.chips.match(/（上次）/g) || []).length === 2 && v.old, JSON.stringify(q).slice(0, 120));
  const set = d => p.evaluate(v => dispatchEvent(new CustomEvent('s1-source', { detail: v })), d);
  await set({ on: true, fail: true }); await nap(1500); v = await st(); ok('30zb-6 恢復了、但要不到新的更新證據：仍不當成現況', v.s === 'fail' && v.aged && /還沒拿到新的更新證據/.test(v.t), v.t.slice(0, 40));
  await set({ fail: false, delay: 1500 }); await nap(300); v = await st(); const j0 = jobs; ok('30zb-6 新的更新證據還在路上：不先算、不發布', v.s === 'fail' && v.aged); await done('fix', 'ok'); ok('30zb-6 拿到新證據後才重算，並寫明是第幾次取得', jobs === j0 + 1 && /第 \d+ 次取得/.test((await st()).t));
  await set({ delay: 1200 }); await nap(100); await set({ on: false }); await nap(2000); v = await st(); ok('30zb-6 證據在路上時停用：晚到的證據作廢', v.s === 'fail' && /來源已停用/.test(v.t)); await set({ on: true, delay: 0 }); await done('fix', 'ok');
  slow = 800; await set({ data: 2 }); await nap(150); await set({ data: 3 }); await done('fix', 'ok'); ok('30zb-6 計算中資料又更新：舊的作廢，只發布最後一版', jobs >= 2 && !(await st()).aged); slow = 0;
  const j1 = jobs, no = async () => +((await st()).t.match(/第 (\d+) 次取得/) || [])[1], n1 = await no(); await p.evaluate(() => { window.jump += 100000; }); for (let i = 0; i < 45 && jobs === j1; i++) await nap(200); await ends('fix'); ok('30zb-6 頁面一直開著、證據超過 90 秒：自己重新取得證據、重算一次', jobs === j1 + 1 && await no() === n1 + 1 && !(await st()).aged, `${jobs - j1} 次`);
  await pick('nohist'); await done('nohist', 'ok'); v = await st(); ok('30zb-4 警戒歷史被刪：畫面寫「警戒未知」，不是沒有警戒，也不當現況', /警戒未知：歷史不可重建/.test(v.t) && v.aged && v.old);
  await pick('reopen'); await done('reopen', 'ok'); v = await st(); ok('30zb-4 重新載入但沒有核對碼：警戒照列、標明還沒核實，不當現況', /還沒核實/.test(v.t) && /存檔還沒核對/.test(v.t) && v.aged && v.old); await pick('fix'); await done('fix', 'ok');
  // 休眠：把頁面的時鐘往前撥三小時再回到前景
  await p.evaluate(() => { window.jump += 3 * 3600000; }); slow = 800; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await nap(150); v = await st(); ok('休眠 3 小時醒來：先標待核、重算，不直接當現況', v.s === 'busy' && v.aged); await done('fix', 'ok'); ok('重算完成後恢復', !(await st()).aged);
  await pick('fix'); await nap(100); await p.evaluate(() => { window.jump += 60000; }); await done('fix', 'fail'); ok('計算中休眠、醒來才收到結果：用時鐘判逾時，不發布', /逾時/.test((await st()).t)); slow = 0;
  await pick('ok'); await p.reload(); await done('ok', 'ok'); await p.goto(BASE + 'index.html#不存在'); await p.reload(); await done('daily', 'ok'); ok('重新整理後從頭計算', !(await st()).aged);
  await p.addInitScript(() => { delete window.Worker; }); await p.reload(); await done('daily', 'fail'); v = await st(); ok('瀏覽器不能開背景工作：待核，不改在畫面上硬算', /不能在背景計算/.test(v.t));
  ok('沒有任何對外要求、沒有程式錯誤', !outside.length && !errs.length, outside.concat(errs).join());
  await b.close(); console.log(`\n頁面入口：${n} 項，錯誤 ${bad} 項`); process.exitCode = bad ? 1 : 0;
})().catch(e => { console.log('測具中斷：' + e.message); process.exit(3); });
