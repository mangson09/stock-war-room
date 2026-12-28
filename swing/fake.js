/*
 * 測試共用的假環境：假的 KV、Telegram、證交所和富果行情，不連網路。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { weekdays } = require('../states.js');
const D = '2026-12-22', PREV = '2026-12-21', NEXT = '2026-12-23', at = (hm, d = D) => Date.parse(`${d}T${hm}:00+08:00`);

// 假的監控名單（代號、名稱都不是真的股票）
const WATCH_LIST = '一二三四五六七八'.split('').map((n, i) => `900${i + 1} 範例${n} ${i === 5 || i === 6 ? '上櫃' : '上市'}`).join(',');
async function load(names, file = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js')) {
  const src = fs.readFileSync(file, 'utf8') + `\nexport { ${names.join(', ')} };`;
  return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
}
// 沒特別指定 ref 時的假收盤價紀錄：昨天那個平日有正常記下來，而且今天的參考價接得上（要測「沒有基準」就給 ref: null 或自己的內容）
function baseRef(rows, now = Date.now()) {
  let d = now - 86400e3; while ([0, 6].includes(new Date(d + 8 * 3600e3).getUTCDay())) d -= 86400e3; d = new Date(d + 8 * 3600e3).toISOString().slice(0, 10);
  return { day: d, done: true, days: [d], c: Object.fromEntries((rows || []).filter(r => r && r.c && r.c !== 't00' && parseFloat(r.y) > 0).map(r => [r.c, { c: parseFloat(r.y), d }])) };
}
// 假 KV：putFail(key, 第幾次寫這個 key, 內容) 回傳 true 就當作寫入失敗
function mk(kv = {}, more = {}) {
  const E = { kv: JSON.parse(JSON.stringify(kv)), sent: [], calls: 0, tg: 'ok', rows: [], urls: [], ttl: {}, meta: {}, n: {}, putFail: null, fugle: null, autoBeat: !('beat' in kv), autoRef: !('ref' in kv) };
  const text = v => (typeof v === 'string' ? v : JSON.stringify(v));
  E.env = { BOT_TOKEN: 'x', CHAT_ID: '1', WAR_KEY: 'k', WATCH_LIST, ...more, KV: {
    get: async (k, t) => (k === 'ref' && E.autoRef && E.kv.ref == null ? (t === 'json' ? baseRef(E.rows) : JSON.stringify(baseRef(E.rows))) : E.kv[k] == null ? null : t === 'json' ? JSON.parse(text(E.kv[k])) : text(E.kv[k])),
    put: async (k, v, o = {}) => { E.n[k] = (E.n[k] || 0) + 1; if (E.putFail && E.putFail(k, E.n[k], v)) throw new Error('KV PUT failed: 429'); E.ttl[k] = o.expirationTtl; E.meta[k] = o.metadata; try { E.kv[k] = JSON.parse(v); } catch (e) { E.kv[k] = v; } },
    delete: async k => { if (E.putFail && E.putFail(k, 0, null)) throw new Error('KV DELETE failed'); delete E.kv[k]; },
    list: async ({ prefix }) => ({ keys: Object.keys(E.kv).filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: E.meta[name] })) }) } };
  return E;
}
const RealNow = Date.now, realTimeout = globalThis.setTimeout, log = console.log;
// 在指定時間跑 fn。E.tg = ok／fail（明確失敗）／timeout（其實送到了，但沒收到回覆），也可以給陣列，每次呼叫用一個
async function go(E, now, fn) {
  if (E.autoBeat && !E.n.beat && !(E.env.MAINT || E.kv.safeMode)) E.kv.beat = { at: now };      // 沒特別指定心跳 = 排程正常（要測「沒跑過」就給 beat: null）
  Date.now = () => now;
  if (!E.realTime) globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, Math.min(ms, 1), ...a);      // 畫面測試要用真的時間（realTime），不然瀏覽器工具的等待也會被縮短
  globalThis.fetch = async (u, o = {}) => {
    u = String(u); E.urls.push(u);
    if (u.includes('api.telegram.org')) {
      E.calls++;
      const m = Array.isArray(E.tg) ? E.tg.shift() || 'ok' : E.tg;
      if (m === 'fail') return new Response('{}', { status: 400 });
      E.sent.push(JSON.parse(o.body).text);
      if (m === 'timeout') { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; }
      if (m === 'reset') throw new TypeError('connection reset');
      if (E.slow) { const t = Date.now() + E.slow; Date.now = () => t; }      // 平台過了一陣子才回覆收到
      return new Response('{}');
    }
    if (u.includes('mis.twse.com.tw')) { if (E.down) throw new Error('連不上'); return new Response(JSON.stringify({ msgArray: E.rows.map(r => ({ tlong: String(now), ...r })) })); }
    if (u.includes('api.fugle.tw') && E.fugle) return new Response(JSON.stringify({ data: E.fugle(now) }));
    if (E.up) return E.up(u, o);
    throw new Error('不連網路 ' + u);
  };
  console.log = () => {};
  try { return await fn(); } finally { console.log = log; Date.now = RealNow; globalThis.setTimeout = realTimeout; }
}
// 收盤掃描每一列一定會送的欄位。測試裡省略沒寫的，照正式掃描（scan.js 的 updatePos）的算法補上；有寫的（包括故意寫錯的）一個字都不改。要測「真的少欄位」就加 raw: true
//   raw: 'log' = 其他欄位照原樣送，只補逐日紀錄
function fillLog(d, p, day) {
  if ('log' in d || d.err || !p || !Number.isInteger(d.days) || !(day >= p.date)) return d;
  const L = weekdays(p.date, day).map(x => [x, (d.halts || (p.halts || []).filter(h => h !== day)).includes(x) ? 'h' : 't']), e = L[L.length - 1];
  if (e && d.zero && e[1] === 't') e[1] = 'z';
  let z = (d.skip || 0) - (d.unk || 0) - L.filter(x => x[1] !== 't').length, k = d.unk || 0;
  for (let i = L.length - 2; i > 0 && (z > 0 || k > 0); i--) if (L[i][1] === 't' && L[i][0] !== d.lt) L[i][1] = k-- > 0 ? 'u' : (z--, 'z');
  return { ...d, log: L };
}
function fullScan(b, positions = []) {
  if (b && b.raw === 'log' && Array.isArray(b.positions)) b.positions = b.positions.map(u => u && fillLog(u, positions.find(x => x.id === u.id), b.date));
  if (!b || !Array.isArray(b.positions) || b.raw) { if (b) delete b.raw; return b; }
  return { ...('fmt' in b ? {} : { fmt: 3 }), ...b, positions: b.positions.map(u => {
    const p = u && positions.find(x => x.id === u.id);
    if (!p) return u;
    const r = { code: p.code, day: b.date, pv: [p.date, p.price, p.shares, p.A ?? '', p.split ? p.split.d + ':' + p.split.s : '', p.rs || ''].join('|'), ...u };
    if (u.err || u.chk) return r;
    const d = { A: 4, adj: 1, sf: 1, hiClose: Math.max(105, u.last || 0), initStop: u.stop, skip: 0, unk: 0, zero: false, ...r }, x = k => { if (d[k] === undefined) delete d[k]; };
    ['pv'].forEach(x);
    if (d.broke === undefined) d.broke = d.last < d.stop;
    if (d.broke === true && !('brokeOn' in d)) d.brokeOn = p.broke === true ? p.brokeOn || p.lastDate : d.lastDate;
    if (d.expire === undefined) d.expire = d.days >= 60;
    if (d.expireTomorrow === undefined) d.expireTomorrow = d.days === 59;
    if (d.pnlPct === undefined) d.pnlPct = Math.round((d.last * d.sf / p.price - 1) * 10000) / 100;
    return fillLog(d, p, b.date);      // 逐日紀錄：照送來的天數、待核天數和停牌日排，兜不起來就照樣送出去，讓 Worker 擋
  }) };
}
const caller = W => (E, p, o = {}, now = at('15:00')) => go(E, now, async () => {
  if (/^\/swing\/ingest/.test(p) && o.body) o = { ...o, body: fullScan(o.body, ((E.kv.swing || {}).positions) || []) };
  const r = await W.default.fetch(new Request('https://w.example' + p, { method: o.body ? 'POST' : 'GET', ...o, headers: o.headers || { 'X-Key': 'k' }, body: o.body ? JSON.stringify(o.body) : undefined }), E.env, {});
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* 文字 */ }
  return { status: r.status, j, t, h: r.headers };
});
// 直接在 KV 放進「從備份來、還沒核對過」的持倉和掛單表（chk: 'restored'），再用備份比對一次。
//   這一版沒有寫回功能，正常不會出現這種資料；留著是要確認萬一有，持倉和掛單表都只請核對、不叫賣
const plant = call => async (E, backup, now) => {
  const { positions, closed, orders } = backup.data, id = 'planted';
  E.kv.swing = { ...E.kv.swing, positions: positions.map(p => ({ ...p, chk: 'restored', rs: id, err: '從備份還原，等下一次收盤掃描重算停損線' })), closed, rev: id };
  if (orders) E.kv.orders = { ...orders, chk: 'restored', rs: id }; else delete E.kv.orders;
  return call(E, '/backup/restore', { body: { backup } }, now);
};
// 自己做一份檢查碼正確的備份檔（例如沒有掛單表的）
const file = async data => ({ app: 'war-room-backup', v: 1, at: new Date(at('07:00')).toISOString(), data, sum: Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))).toString('hex') });
// 某一天的自動備份有哪幾份（名稱是 bk:日期-時分-亂碼；舊的是 bk:日期），照名稱排
const bks = (E, d = D) => Object.keys(E.kv).filter(k => k.startsWith('bk:' + d)).sort();
//   買進日沒有指定的話，照天數往回推：上次收盤那天剛好是第 days 天（中間 skip 天不算）
const back = (d, n) => { let t = Date.parse(d); while (new Date(t).getUTCDay() % 6 === 0) t -= 86400e3; for (let i = 1; i < n;) { t -= 86400e3; if (new Date(t).getUTCDay() % 6) i++; } return new Date(t).toISOString().slice(0, 10); };
const P = (o = {}) => ({ id: 'a', code: '9999', name: '測試', mkt: 'tse', date: back(o.lastDate || PREV, (o.days || 10) + (o.skip || 0)), price: 100, shares: 777, A: 4, adj: 1, days: 10, lastDate: PREV, last: 100, stop: 90, initStop: 90, hiClose: 105, ...o });
const Q = (z, y = 100, o = {}) => [{ c: 't00', z: '30000', y: '30000' }, { c: '9999', z: String(z), y: String(y), b: '', v: '100', u: (y * 1.1).toFixed(4), w: (y * 0.9).toFixed(4), ...o }];
// 富果 1 小時 K：bars = { '09:00': 收盤, ... }，只回傳已經開始的那幾根
const F60 = (bars, d = D) => now => Object.entries(bars).filter(([hm]) => at(hm, d) <= now).map(([hm, c]) => ({ date: `${d}T${hm}:00.000+08:00`, open: c, high: c, low: c, close: c }));
module.exports = { baseRef, D, PREV, NEXT, at, load, mk, go, caller, fullScan, plant, file, bks, P, Q, F60, WATCH_LIST };
