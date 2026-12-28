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
  tseWeb: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${T.replace(/-/g, '')}&type=ALLBUT0999&response=json`,      // 交易所網站的查詢頁（12/29 起完整觀測；12/28 發現開放資料要隔天早上才更新）
  otcWeb: 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?response=json',
};
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', 'Cache-Control': 'no-cache' };
async function get(k) {      // 最多三次；抓不到要記原因，不能當成「還沒公布」
  const o = { ask: tw(), tries: 0 };
  const max = k.endsWith('Web') ? 2 : 3;
  for (let i = 0; i < max; i++) {
    o.tries++;
    try {
      const r = await fetch(URLS[k], { headers: UA, signal: AbortSignal.timeout(30e3) });
      o.http = r.status; if (!r.ok) throw new Error('HTTP ' + r.status);
      const lm = r.headers.get('last-modified'); if (lm && Date.parse(lm)) o.lastMod = new Date(Date.parse(lm) + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
      const j = await r.json(); o.done = tw(); delete o.err; return { o, j };
    } catch (e) { o.err = /^HTTP \d+$/.test(e.message) ? e.message : e.name === 'SyntaxError' ? '內容不是 JSON' : e.name === 'TimeoutError' ? '逾時' : '連線失敗'; if (i < max - 1) await sleep(1500 * (i + 1)); }
  }
  o.done = tw(); return { o, j: null };
}
// 試跑「probe」：只看其他公開清單讀不讀得到、是哪一天的、有幾檔。不存內容
async function probe() {
  const ymd8 = T.replace(/-/g, ''), P = { openapi: URLS.tse, legacyAll: 'https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=json', rwdAll: 'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY_ALL?response=json', miIndex: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd8}&type=ALLBUT0999&response=json`, miIndexOld: `https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=${ymd8}&type=ALLBUT0999`, tpexWeb: URLS.otcWeb };
  const o = { date: T, at: tw(), src: {} };
  for (const [k, u] of Object.entries(P)) {
    const x = o.src[k] = { at: tw() };
    try {
      const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(45e3) }), t = await r.text();
      Object.assign(x, { http: r.status, type: r.headers.get('content-type'), lastMod: r.headers.get('last-modified'), len: t.length, done: tw() });
      try { const j = JSON.parse(t); x.keys = Object.keys(j).slice(0, 12); x.jdate = j.date; x.stat = j.stat; const tb = (j.tables || [j]).map(y => ({ title: String(y.title || '').slice(0, 40), fields: y.fields, rows: (y.data || []).length, stocks: (y.data || []).filter(a => /^[1-9]\d{3}$/.test(String(a[0]).trim())).length })).filter(y => y.stocks > 100); x.tables = tb; } catch (e) { const L = t.split('\n'); x.head = L[0].slice(0, 120); x.lines = L.length; x.stocks = L.filter(a => /^"?(=")?(\d{7}"?,"?)?[1-9]\d{3}"/.test(a)).length; x.dates = [...new Set((t.match(/^"?1\d{6}(?=")/gm) || []))].slice(0, 3); }
    } catch (e) { x.err = e.name; x.done = tw(); }
  }
  fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'output', 'probe-' + T + '.json'), JSON.stringify(o, null, 1)); return o;
}
const base = {}, snaps = [], runs = [];
const out = { v: 1, date: T, mode: Q.mode, code: process.env.CAND_SHA || '', started: tw(), runCreated: process.env.RUN_CREATED ? tw(Date.parse(process.env.RUN_CREATED)) : '', rounds: runs };
async function round(plan) {
  G.reset();
  const n0 = G.log.length, r = { plan, at: tw() }, sn = { at: r.at };
  const keys = Object.keys(URLS), got = {};
  // 同一個網站的檔案一個接一個抓，不同時抓，免得自己拖慢自己（12/28 是同時抓）
  await Promise.all([['tse', 'halt', 'tseWeb'], ['otc', 'otcWeb']].map(async L => { for (const k of L) got[k] = await get(k); }));
  for (const key of ['tse', 'otc', 'tseWeb', 'otcWeb']) {
    const k = key.slice(0, 3), { o, j } = got[key]; r[key] = o; if (!j) { o.st = 'unknown'; continue; }
    try {
      const D = L.digest(k, key === k ? j : L.webRows(k, j)); Object.assign(o, D.a, { dates: D.dates });
      if (D.a.n && Object.keys(D.dates).every(d => d < T)) base[k] = D.a.n;
      Object.assign(o, L.listState(k, D, T, base[k]), { base: base[k] || null }); sn[key] = { map: D.map, st: o.st };
    } catch (e) { o.st = 'unknown'; o.err = '格式不對'; }
  }
  r.halt = got.halt.o; if (Array.isArray(got.halt.j)) { r.halt.rows = got.halt.j.length; } else if (got.halt.j) r.halt.err = '格式不對';
  r.listsDone = tw();
  {      // 每一輪都直接跑第三批候選的掃描程式，從頭到尾，沒有密碼 = 不讀持倉、不送結果
    const t = Date.now(), pub = path.join(process.env.TMP_OBS || '/tmp', 'scan.json'), gf = pub + '.guard';
    for (const f of [pub, gf]) fs.rmSync(f, { force: true });
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, NO_WAIT: '1', OUT: pub, GUARD_OUT: gf, WORKER_URL: 'https://blocked.invalid' };
    const code = await new Promise(ok => { const c = spawn(process.execPath, ['-r', path.join(__dirname, 'guard.js'), path.join(CAND, 'swing/scan.js')], { env, stdio: 'ignore' }); const k = setTimeout(() => c.kill('SIGKILL'), 15 * 60e3); c.on('close', x => { clearTimeout(k); ok(x); }); });
    r.scan = { start: tw(t), end: tw(), secs: Math.round((Date.now() - t) / 1000), exit: code };
    try { const g = JSON.parse(fs.readFileSync(gf, 'utf8')); sn.bars = g.bars; r.scan.req = g.req; } catch (e) {}
    try { const p = JSON.parse(fs.readFileSync(pub, 'utf8')); r.scan.idxDate = p.date; r.scan.mk = Object.fromEntries(['tse', 'otc'].map(k => { const m = p.universe.mk[k]; return [k, { date: m.date, n: m.n, want: m.want, fetched: m.fetched, fresh: m.fresh }]; })); r.scan.gaps = p.partial || []; } catch (e) { r.scan.err = '沒有結果'; }
  }
  const ix = (sn.bars || {})['^TWII']; r.index = ix ? { date: ix.d, hasClose: ix.c > 0, lastTick: ix.mt ? tw(ix.mt * 1000) : null } : null;
  r.end = tw(); r.req = G.sum(G.log.slice(n0)); snaps.push(sn); runs.push(r); finish(); save(plan);
  console.log(plan, '網站', r.tseWeb.st, r.otcWeb.st, '｜上市', r.tse.st, r.tse.n || r.tse.err, '｜上櫃', r.otc.st, r.otc.n || r.otc.err, `｜掃描 ${r.scan.secs} 秒，缺口 ${r.scan.gaps ? r.scan.gaps.length : '?'}`);
}
function finish() {      // 每一輪都用「到目前為止最後一份當天清單」重新比對前面每一輪
  const K4 = ['tse', 'otc', 'tseWeb', 'otcWeb'], ref = {}; for (const k of K4) for (const s of snaps) if (s[k] && s[k].st !== 'old') ref[k] = { at: s.at, map: s[k].map };
  snaps.forEach((s, i) => {
    const r = runs[i]; if (!r) return;
    for (const k of K4) if (ref[k] && s[k] && s[k].st !== 'old') r[k].vsLast = L.diff(s[k].map, ref[k].map);
    for (const k of ['tse', 'otc']) {
      const R = ref[k] || ref[k + 'Web'];      // 開放資料當天沒更新時，用交易所網站的清單核對
      if (R && s.bars) (r.bars = r.bars || {})[k] = { ...L.match(s.bars, R.map, k === 'tse' ? '.TW' : '.TWO', T) };
    }
  });
  const three = v => v === 'full' ? true : v === 'unknown' ? null : false;
  const bar = r => { const b = r.bars; if (!b || !b.tse || !b.otc) return null; const all = ['tse', 'otc'].map(k => b[k]); if (all.some(x => !x.cmp)) return null; if (all.some(x => x.cmp < (x.cmp + x.noBar) * 0.8)) return null; return all.every(x => x.closeOk >= x.cmp * 0.99); };
  out.summary = {
    tseFull: L.firstSeen(runs, r => three(r.tse.st)), otcFull: L.firstSeen(runs, r => three(r.otc.st)),
    tseWebFull: L.firstSeen(runs, r => three(r.tseWeb.st)), otcWebFull: L.firstSeen(runs, r => three(r.otcWeb.st)),
    bothFull: L.firstSeen(runs, r => r.tse.st === 'full' && r.otc.st === 'full' ? true : (r.tse.st === 'unknown' || r.otc.st === 'unknown') ? null : false),
    barsFinal: L.firstSeen(runs, bar), scanNoGap: L.firstSeen(runs, r => r.scan.err ? null : r.scan.gaps.length === 0 && r.scan.idxDate === T),
    // 候選程式把整列空白（整天沒成交）當成看不懂。這一項把它排除，看「除了這個以外」有沒有缺口
    scanNoGapButBlank: L.firstSeen(runs, r => r.scan.err ? null : r.scan.idxDate === T && r.scan.gaps.every(g => /看不懂$/.test(g) && !(r.tse.odd || r.otc.odd))),
    ref: Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, v.at])), scanSecs: runs.map(r => r.scan.secs), done: runs.length, planned: PLAN.length,
  };
}
function save(msg) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true }); if (Q.mode !== 'probe') fs.writeFileSync(FILE, JSON.stringify(out, null, 1));
  if (!process.env.GITHUB_ACTIONS) return;
  const g = (...a) => spawnSync('git', a, { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 60e3 }).status === 0, b = process.env.GITHUB_REF_NAME;
  g('add', 'observe/output'); g('commit', '-m', `唯讀觀測 ${T} ${msg}`);
  for (let i = 0; i < 3 && !g('push', 'origin', 'HEAD:' + b); i++) g('pull', '--rebase', 'origin', b);
}
const PLAN = DRY ? ['試跑1', '試跑2'] : ['14:35', '14:40', '14:45', '14:50', '14:55', '15:00', '15:05', '15:10', '15:15', '15:20', '15:30', '15:40', '15:50', '16:00', '16:10', '16:20', '16:30'];
(async () => {
  if (Q.mode === 'probe') { await probe(); save('來源檢查'); return; }
  if (!DRY && twDay() !== T) { console.log('日期不對，不跑'); process.exitCode = 1; return; }
  for (const p of PLAN) {
    if (!DRY) {
      const at = Date.parse(`${T}T${p}:00+08:00`), wait = at - Date.now();
      if (wait > 0) await sleep(wait); else if (-wait > 4 * 60e3) { (out.missed = out.missed || []).push(p); console.log(p, '錯過'); continue; }
    }
    try { await round(p); } catch (e) { (out.missed = out.missed || []).push(p); console.log(p, '這一輪出錯', e.name); }
  }
  out.ended = tw(); if (runs.length) finish(); save('結束');
  if (!runs.length) process.exitCode = 1;
})();
