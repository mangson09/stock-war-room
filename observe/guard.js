/* 唯讀觀測的保護網：用 node -r 先載入。只准對三個公開行情網站發 GET，其他一律擋下（包含正式 Worker）。
 * 同時記下每個請求的時間、狀態碼和第幾次嘗試，並留下 Yahoo 最後一根日線，供收盤價比對（只放在暫存檔，不會存回倉庫）。 */
'use strict';
const fs = require('fs');
const OK = new Set(['openapi.twse.com.tw', 'www.twse.com.tw', 'www.tpex.org.tw', 'query1.finance.yahoo.com']);
const real = globalThis.fetch, log = [], bars = {}, seen = new Map();
const day = s => new Date(s * 1000 + 8 * 3600e3).toISOString().slice(0, 10);
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(String(url)), m = String(opt.method || 'GET').toUpperCase();
  if (!OK.has(u.hostname) || u.protocol !== 'https:' || m !== 'GET') { log.push({ host: 'blocked', t: Date.now(), ms: 0, st: 0 }); throw new Error('觀測模式不准連這裡'); }
  const n = (seen.get(u.href) || 0) + 1; seen.set(u.href, n);
  const e = { host: u.hostname, t: Date.now(), n, st: 0 }; log.push(e);
  try {
    const r = await real(url, { ...opt, redirect: 'error', signal: opt.signal || AbortSignal.timeout(60e3) });
    e.st = r.status; e.ms = Date.now() - e.t;
    if (u.hostname === 'query1.finance.yahoo.com' && r.ok) r.clone().json().then(j => {
      const x = j.chart.result[0], q = x.indicators.quote[0], i = x.timestamp.length - 1, mt = x.meta || {};
      bars[decodeURIComponent(u.pathname.split('/').pop())] = { d: day(x.timestamp[i]), c: q.close[i], v: q.volume[i], mt: mt.regularMarketTime || null, mc: mt.regularMarketPrice || null };
    }).catch(() => { e.bad = 1; });
    else r.clone().arrayBuffer().then(() => { e.bodyMs = Date.now() - e.t; }).catch(() => { e.bad = 1; });      // 清單檔很大，下載完的時間另外記（標頭很快、內容卻卡住的情形）
    return r;
  } catch (x) { e.ms = Date.now() - e.t; e.err = ['TimeoutError', 'AbortError', 'TypeError'].includes(x.name) ? x.name : 'Error'; throw x; }
};
exports.log = log; exports.bars = bars; exports.reset = () => seen.clear();      // 每一輪重新數「第幾次嘗試」
exports.sum = L => {
  const o = {};
  for (const e of L) { const h = o[e.host] = o[e.host] || { req: 0, retry: 0, fail: {}, maxMs: 0, maxBodyMs: 0 }; h.req++; if (e.n > 1) h.retry++; if (e.err || e.bad || e.st < 200 || e.st >= 300) { const k = e.err || (e.bad ? '內容看不懂' : 'HTTP ' + e.st); h.fail[k] = (h.fail[k] || 0) + 1; } h.maxMs = Math.max(h.maxMs, e.ms || 0); h.maxBodyMs = Math.max(h.maxBodyMs, e.bodyMs || 0); }
  return o;
};
if (process.env.GUARD_OUT) process.on('exit', () => { try { fs.writeFileSync(process.env.GUARD_OUT, JSON.stringify({ req: exports.sum(log), bars })); } catch (e) {} });
