/*
 * 總經雷達：國際資金面資料（Yahoo 財經日線）
 * 美元指數、新台幣、美債 10 年殖利率、費半、標普、台積電／聯電 ADR、美股攻擊型（科技 XLK）與防禦型（公用 XLU、必需消費 XLP）、
 * 高收益債 HYG 對公債 IEF（信用利差的替代指標）、布蘭特原油、加權指數（開高低收）
 */
'use strict';
const WORKER = (process.env.WORKER_URL || 'https://stock-proxy.mangshin.workers.dev').replace(/\/+$/, '');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SYMS = {
  DXY: 'DX-Y.NYB', TWD: 'TWD=X', TNX: '^TNX', SOX: '^SOX', SPX: '^GSPC', TSM: 'TSM', UMC: 'UMC',
  XLK: 'XLK', XLU: 'XLU', XLP: 'XLP', HYG: 'HYG', IEF: 'IEF', OIL: 'BZ=F', TWII: '^TWII',
};

async function getJson(url, more = {}) {
  let last;
  for (let k = 0; k < 3; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...more }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; await sleep(1500 * (k + 1)); }
  }
  throw last;
}

// 回傳 [{d:'YYYY-MM-DD'（當地交易日）, o,h,l,c}]
async function daily(sym, range = '5y') {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=${range}`;
  let j;
  try { j = await getJson(u); } catch (e) { j = await getJson(WORKER + '/?url=' + encodeURIComponent(u), process.env.WAR_KEY ? { 'X-Key': process.env.WAR_KEY } : {}); }
  const r = j.chart.result[0];
  const off = (r.meta && r.meta.gmtoffset) || 0;
  const q = r.indicators.quote[0];
  const out = [];
  (r.timestamp || []).forEach((t, i) => {
    const c = q.close[i]; if (c == null || !(c > 0)) return;
    const d = new Date((t + off) * 1000).toISOString().slice(0, 10);
    const b = { d, o: q.open[i] || c, h: q.high[i] || c, l: q.low[i] || c, c };
    if (out.length && out[out.length - 1].d === d) out[out.length - 1] = b; else out.push(b);
  });
  // Yahoo 半夜重整時，最後一天的日 K 常變成全部 null（2026-12-22 05:51：12/21 那根不見，
  // 雷達就拿 12/18 當最新一天，把「大盤日線多」蓋回「日線空」）。跟 swing/scan.js 一樣，用 meta 的行情補回最後一根。
  const m = r.meta || {}, ts = r.timestamp || [], day = t => new Date((t + off) * 1000).toISOString().slice(0, 10);
  const pb = out[out.length - 1];
  if (pb && ts.length && m.regularMarketPrice > 0 && m.regularMarketTime) {
    const d = day(ts[ts.length - 1]);
    if (pb.d < d && day(m.regularMarketTime) === d) {
      const c = m.regularMarketPrice, h = Math.max(m.regularMarketDayHigh || c, c), l = Math.min(m.regularMarketDayLow || c, c);
      out.push({ d, o: Math.min(Math.max(pb.c, l), h), h, l, c, fromMeta: true });   // meta 沒有開盤價：用昨收夾在今天高低之間
    }
  }
  return out;
}

async function all(range) {
  const res = {};
  for (const [k, s] of Object.entries(SYMS)) {
    try { res[k] = await daily(s, range); } catch (e) { console.log('Yahoo 失敗', k, e.message); res[k] = []; }
    await sleep(300);
  }
  return res;
}

module.exports = { all, daily, SYMS };
