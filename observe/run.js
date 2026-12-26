/* 公開行情唯讀觀測（58-B3-6）。Manson 2026-12-26 核准，3～5 個交易日。
 * 不用任何密碼、不連正式 Worker、不讀持倉、不寫 KV、不發通知。存回倉庫的只有聚合數字（檔數、比率、時間），沒有任何股票代號。
 * request.json：{ "date": "YYYY-MM-DD", "mode": "day" | "dry" }。dry = 平日以外的試跑，馬上跑兩次。 */
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync, spawn } = require('child_process');
const G = require('./guard.js'), L = require('./lib.js');
const CAND = process.env.CAND || path.join(__dirname, '../cand'), S = require(path.join(CAND, 'swing/scan.js'));
const Q = JSON.parse(fs.readFileSync(path.join(__dirname, 'request.json'), 'utf8')), DRY = Q.mode !== 'day', T = Q.date;
const FILE = path.join(__dirname, 'output', (DRY ? 'dry-' : '') + T + '.json');
const tw = (t = Date.now()) => new Date(t + 8 * 3600e3).toISOString().slice(11, 19), twDay = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const URLS = {
  tse: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',                    // 掃描程式現在用的
  otc: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',
  halt: 'https://openapi.twse.com.tw/v1/exchangeReport/TWTAWU',                          // 持倉停牌證據（上市）
  tseWeb: 'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY_ALL?response=json',      // 同一份資料的網頁版，只當對照
  otcWeb: 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?response=json',
};
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', 'Cache-Control': 'no-cache' };
async function get(k) {      // 最多三次；抓不到要記原因，不能當成「還沒公布」
  const o = { ask: tw(), tries: 0 };
  for (let i = 0; i < 3; i++) {
    o.tries++;
    try {
      const r = await fetch(URLS[k], { headers: UA });
      o.http = r.status; if (!r.ok) throw new Error('HTTP ' + r.status);
      const lm = r.headers.get('last-modified'); if (lm && Date.parse(lm)) o.lastMod = new Date(Date.parse(lm) + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
      const j = await r.json(); o.done = tw(); delete o.err; return { o, j };
    } catch (e) { o.err = /^HTTP \d+$/.test(e.message) ? e.message : e.name === 'SyntaxError' ? '內容不是 JSON' : e.name === 'TimeoutError' ? '逾時' : '連線失敗'; if (i < 2) await sleep(1500 * (i + 1)); }
  }
  o.done = tw(); return { o, j: null };
}
const lastMap = {}, base = {}, snaps = [], runs = []; let everFull = false;
const out = { v: 1, date: T, mode: Q.mode, code: process.env.CAND_SHA || '', started: tw(), runCreated: process.env.RUN_CREATED ? tw(Date.parse(process.env.RUN_CREATED)) : '', rounds: runs };
async function round(plan, wantFull) {
  const n0 = G.log.length, r = { plan, at: tw() }, sn = { at: r.at };
  const keys = Object.keys(URLS), got = Object.fromEntries(await Promise.all(keys.map(async k => [k, await get(k)])));
  for (const k of ['tse', 'otc']) {
    const { o, j } = got[k]; r[k] = o; if (!j) { o.st = 'unknown'; continue; }
    try {
      const D = L.digest(k, j); Object.assign(o, D.a, { dates: D.dates });
      if (Object.keys(D.dates).every(d => d < T)) base[k] = D.a.n;
      Object.assign(o, L.listState(k, D, T, base[k]), { base: base[k] || null }); sn[k] = { map: D.map, st: o.st }; lastMap[k] = D.map;
    } catch (e) { o.st = 'unknown'; o.err = '格式不對'; }
  }
  r.halt = got.halt.o; if (Array.isArray(got.halt.j)) { r.halt.rows = got.halt.j.length; } else if (got.halt.j) r.halt.err = '格式不對';
  for (const k of ['tseWeb', 'otcWeb']) { const { o, j } = got[k]; r[k] = o; if (j) { o.date = L.rocDay(j.date) || '沒有日期'; o.rows = ((j.data || (j.tables && j.tables[0] && j.tables[0].data)) || []).length; } }
  r.listsDone = tw();
  const both = r.tse.st === 'full' && r.otc.st === 'full', full = wantFull || (both && !everFull);
  if (full) {      // 直接跑第三批候選的掃描程式，從頭到尾，沒有密碼 = 不讀持倉、不送結果
    if (both) everFull = true;
    const t = Date.now(), pub = path.join(process.env.TMP_OBS || '/tmp', 'scan.json'), gf = pub + '.guard';
    for (const f of [pub, gf]) fs.rmSync(f, { force: true });
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, NO_WAIT: '1', OUT: pub, GUARD_OUT: gf, WORKER_URL: 'https://blocked.invalid' };
    const code = await new Promise(ok => { const c = spawn(process.execPath, ['-r', path.join(__dirname, 'guard.js'), path.join(CAND, 'swing/scan.js')], { env, stdio: 'ignore' }); const k = setTimeout(() => c.kill('SIGKILL'), 15 * 60e3); c.on('close', x => { clearTimeout(k); ok(x); }); });
    r.scan = { start: tw(t), end: tw(), secs: Math.round((Date.now() - t) / 1000), exit: code };
    try { const g = JSON.parse(fs.readFileSync(gf, 'utf8')); sn.bars = g.bars; r.scan.req = g.req; } catch (e) {}
    try { const p = JSON.parse(fs.readFileSync(pub, 'utf8')); r.scan.idxDate = p.date; r.scan.mk = Object.fromEntries(['tse', 'otc'].map(k => { const m = p.universe.mk[k]; return [k, { date: m.date, n: m.n, want: m.want, fetched: m.fetched, fresh: m.fresh }]; })); r.scan.gaps = p.partial || []; } catch (e) { r.scan.err = '沒有結果'; }
  } else {         // 其他時間只抽樣：兩市場各 30 檔成交量最大的 + 加權指數
    const m0 = G.log.length, ask = ['^TWII'];
    for (const [k, s] of [['tse', '.TW'], ['otc', '.TWO']]) if (lastMap[k]) ask.push(...[...lastMap[k]].filter(x => x[1].c > 0).sort((a, b) => b[1].v - a[1].v).slice(0, 30).map(x => x[0] + s));
    for (const k of Object.keys(G.bars)) delete G.bars[k];
    r.sample = { start: tw(), ask: ask.length };
    await S.pool(ask, 8, async c => { try { const x = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(c)}?interval=1d&range=5d`, { headers: UA }); await x.text(); } catch (e) {} });
    await G.settle(); sn.bars = { ...G.bars }; r.sample.end = tw(); r.sample.sameDay = Object.values(sn.bars).filter(b => b.d === T && b.c > 0).length; r.sample.got = Object.keys(sn.bars).length;
  }
  const ix = (sn.bars || {})['^TWII']; r.index = ix ? { date: ix.d, hasClose: ix.c > 0, lastTick: ix.mt ? tw(ix.mt * 1000) : null } : null;
  r.end = tw(); r.req = G.sum(G.log.slice(n0)); snaps.push(sn); runs.push(r); finish(); save(plan);
  console.log(plan, '上市', r.tse.st, r.tse.n || r.tse.err, '｜上櫃', r.otc.st, r.otc.n || r.otc.err, r.scan ? `｜掃描 ${r.scan.secs} 秒，缺口 ${r.scan.gaps ? r.scan.gaps.length : '?'}` : `｜抽樣同日 ${r.sample.sameDay}/${r.sample.got}`);
}
function finish() {      // 每一輪都用「到目前為止最後一份當天清單」重新比對前面每一輪
  const ref = {}; for (const k of ['tse', 'otc']) for (const s of snaps) if (s[k] && s[k].st !== 'old') ref[k] = { at: s.at, map: s[k].map };
  snaps.forEach((s, i) => {
    const r = runs[i]; if (!r) return;
    for (const k of ['tse', 'otc']) {
      if (ref[k] && s[k] && s[k].st !== 'old') r[k].vsLast = L.diff(s[k].map, ref[k].map);
      if (ref[k] && s.bars) (r.bars = r.bars || {})[k] = { ...L.match(s.bars, ref[k].map, k === 'tse' ? '.TW' : '.TWO', T), ...(r.sample ? { sampled: true } : {}) };
    }
  });
  const three = v => v === 'full' ? true : v === 'unknown' ? null : false;
  const bar = r => { const b = r.bars; if (!b || !b.tse || !b.otc) return null; const all = ['tse', 'otc'].map(k => b[k]); if (all.some(x => !x.cmp)) return null; if (!r.sample && all.some(x => x.cmp < (x.cmp + x.noBar) * 0.95)) return null; return all.every(x => x.closeOk >= x.cmp * 0.99); };
  out.summary = {
    tseFull: L.firstSeen(runs, r => three(r.tse.st)), otcFull: L.firstSeen(runs, r => three(r.otc.st)),
    bothFull: L.firstSeen(runs, r => r.tse.st === 'full' && r.otc.st === 'full' ? true : (r.tse.st === 'unknown' || r.otc.st === 'unknown') ? null : false),
    barsFinal: L.firstSeen(runs, bar), scanNoGap: L.firstSeen(runs.filter(r => r.scan), r => r.scan.err ? null : r.scan.gaps.length === 0 && r.scan.idxDate === T),
    ref: Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, v.at])), scanSecs: runs.filter(r => r.scan).map(r => r.scan.secs), done: runs.length, planned: PLAN.length,
  };
}
function save(msg) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(out, null, 1));
  if (!process.env.GITHUB_ACTIONS) return;
  const g = (...a) => spawnSync('git', a, { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 60e3 }).status === 0, b = process.env.GITHUB_REF_NAME;
  g('add', FILE); g('commit', '-m', `唯讀觀測 ${T} ${msg}`);
  for (let i = 0; i < 3 && !g('push', 'origin', 'HEAD:' + b); i++) g('pull', '--rebase', 'origin', b);
}
const FULL = new Set(['14:40', '15:00', '15:10', '15:15', '15:30', '16:00', '16:30']);
const PLAN = DRY ? ['試跑1', '試跑2'] : ['14:35', '14:40', '14:45', '14:50', '14:55', '15:00', '15:05', '15:10', '15:15', '15:20', '15:30', '15:40', '15:50', '16:00', '16:10', '16:20', '16:30'];
(async () => {
  if (!DRY && twDay() !== T) { console.log('日期不對，不跑'); process.exitCode = 1; return; }
  for (const p of PLAN) {
    if (!DRY) {
      const at = Date.parse(`${T}T${p}:00+08:00`), wait = at - Date.now();
      if (wait > 0) await sleep(wait); else if (-wait > 4 * 60e3) { (out.missed = out.missed || []).push(p); console.log(p, '錯過'); continue; }
    }
    try { await round(p, DRY ? p === '試跑2' : FULL.has(p)); } catch (e) { (out.missed = out.missed || []).push(p); console.log(p, '這一輪出錯', e.name); }
  }
  out.ended = tw(); if (runs.length) finish(); save('結束');
  if (!runs.length) process.exitCode = 1;
})();
