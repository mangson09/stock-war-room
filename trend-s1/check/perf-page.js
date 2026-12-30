/*
 * 效能基線（頁面）：真的開瀏覽器，走背景計算和 5 秒中止。從按下情境到畫面有結果，量時間、完成率、逾時率；逾時一定要顯示待核。
 * 用法：unshare -rn node trend-s1/check/perf-page.js [那一版的 trend-s1 資料夾] [同時跑幾個搶處理器的程式，用逗號分開，預設 0] [輪數，預設 2]
 */
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { chromium } = require('playwright'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), root = path.join(dir, '..'), loads = (process.argv[3] || '0').split(',').map(Number), rounds = Number(process.argv[4] || 2), nap = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.route('**/*', r => { const u = new URL(r.request().url()), f = path.join(root, decodeURIComponent(u.pathname)); if (u.host !== 's1.invalid' || !f.startsWith(root) || !fs.existsSync(f)) return r.abort(); return r.fulfill({ status: 200, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)], body: fs.readFileSync(f) }); });
  const p = await ctx.newPage(); await p.goto('http://s1.invalid/trend-s1/index.html'); await p.waitForFunction(() => document.getElementById('card').dataset.state !== 'busy', null, { timeout: 30000 });
  const ids = await p.$$eval('.pick button', l => l.map(x => x.dataset.id));
  for (const k of loads) {
    const busy = Array.from({ length: k }, () => spawn('sh', ['-c', 'while :; do :; done'])); await nap(k ? 800 : 0); const ms = [], n = { ok: 0, late: 0, other: 0, wrong: 0 };
    for (let i = 0; i < rounds; i++) for (const id of ids) {
      const o = await p.evaluate(id => new Promise(done => { const c = document.getElementById('card'), t = performance.now(); document.querySelector(`.pick button[data-id=${id}]`).click(); const see = () => { if (c.dataset.key === id && c.dataset.state !== 'busy') done({ s: c.dataset.state, t: performance.now() - t, x: c.innerText }); else setTimeout(see, 4); }; see(); }), id);
      if (o.s === 'ok') { n.ok++; ms.push(o.t); } else if (/逾時/.test(o.x)) { n.late++; if (!/待核/.test(o.x)) n.wrong++; } else n.other++;
    }
    busy.forEach(x => x.kill('SIGKILL')); await nap(200); ms.sort((x, y) => x - y); const q = v => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(ms.length * v))].toFixed(0) : '—'), all = rounds * ids.length;
    console.log(`旁邊同時跑 ${String(k).padStart(2)} 個　完成 ${n.ok}／${all}　逾時 ${n.late}　其他待核 ${n.other}　逾時卻沒標待核 ${n.wrong}　｜　完成的 P50 ${q(0.5)}　P95 ${q(0.95)}　最久 ${q(1)} 毫秒`);
  }
  await b.close();
})().catch(e => { console.log('跑不起來：' + e.message.split('\n')[0]); process.exitCode = 3; });
