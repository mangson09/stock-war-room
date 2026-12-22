/* 抓資料並存成快照（GitHub Actions 快取），之後每次重跑都用同一份 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3, DIR = path.join(__dirname, 'data');
const CUTOFF = '2026-12-21';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
async function getJson(url, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 404/.test(String(e))) break; await sleep(2000 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }
const OLD73 = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
  '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
const SRC = {
  twse: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
  tpex: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',
  twseInd: 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
  tpexInd: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
};
async function fetchAll() {
  fs.mkdirSync(DIR, { recursive: true });
  const raw = {}, log = {};
  for (const [k, u] of Object.entries(SRC)) {
    try { raw[k] = await viaProxy(u); log[k] = { ok: true, rows: raw[k].length, at: new Date().toISOString() }; }
    catch (e) { log[k] = { ok: false, err: e.message, at: new Date().toISOString() }; }
    console.log(k, JSON.stringify(log[k]));
  }
  if (!raw.twse || !raw.tpex) throw new Error('上市或上櫃清單失敗：不使用殘缺名單，停止');
  const uni = [];
  for (const r of raw.twse) if (/^[1-9]\d{3}$/.test(r.Code) && num(r.TradeVolume) >= 300e3 && num(r.ClosingPrice) >= 10) uni.push({ code: r.Code, name: r.Name.trim(), mkt: 'tse', yf: r.Code + '.TW' });
  for (const r of raw.tpex) if (/^[1-9]\d{3}$/.test(r.SecuritiesCompanyCode) && (num(r.TradingShares) || 0) >= 300e3 && num(r.Close) >= 10) uni.push({ code: r.SecuritiesCompanyCode, name: r.CompanyName.trim(), mkt: 'otc', yf: r.SecuritiesCompanyCode + '.TWO' });
  const have = new Set(uni.map(u => u.code));
  for (const c of OLD73) if (!have.has(c)) uni.push({ code: c, name: c, mkt: 'tse', yf: c + '.TW' });
  const p2 = Math.floor(Date.parse(CUTOFF + 'T23:59:00+08:00') / 1000);
  const one = async yf => {
    const j = await viaProxy(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?interval=1d&period1=0&period2=${p2}&includePrePost=false&events=div,split`);
    const r = j.chart.result[0], q = r.indicators.quote[0], a = r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose;
    return { t: r.timestamp, o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume, a: a || null, m: { p: r.meta.regularMarketPrice, t: r.meta.regularMarketTime, h: r.meta.regularMarketDayHigh, l: r.meta.regularMarketDayLow, v: r.meta.regularMarketVolume } };
  };
  const px = { '^TWII': await one('^TWII') }, fails = [];
  let q = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (q < uni.length) { const u = uni[q++]; try { px[u.code] = await one(u.yf); } catch (e) { fails.push([u.code, e.message]); } await sleep(120); } }));
  console.log('Yahoo', Object.keys(px).length, 'fail', fails.length);
  // 發行量加權股價報酬指數（含息）
  const tr = {};
  let trFail = 0;
  for (let y = 2004, m = 6; y < 2026 || m <= 12; m === 12 ? (y++, m = 1) : m++) {
    if (y > 2026) break;
    try {
      const j = await getJson(`https://www.twse.com.tw/rwd/zh/TAIEX/MFI94U?response=json&date=${y}${String(m).padStart(2, '0')}01`);
      for (const r of j.data || []) { const [a, b, c] = r[0].trim().split('/'); tr[`${+a + 1911}-${b}-${c}`] = num(r[1]); }
    } catch (e) { trFail++; console.log('報酬指數', y, m, e.message); }
    await sleep(1500);
  }
  console.log('報酬指數天數', Object.keys(tr).length, 'fail', trFail);
  const snap = { cutoff: CUTOFF, made: new Date().toISOString(), log, uni, fails, px, tr, ind: { tse: raw.twseInd || null, otc: raw.tpexInd || null }, dayAll: { tse: raw.twse, otc: raw.tpex } };
  const buf = zlib.gzipSync(JSON.stringify(snap));
  fs.writeFileSync(path.join(DIR, 'snap.json.gz'), buf);
  return snap;
}
// Yahoo 的加權指數少了 10 天（多為補班日，加上 12/21 收盤價是空的），用證交所官方開高低收補上；證交所沒開盤的日子刪掉
const PATCH = path.join(__dirname, 'twii_patch.json');
async function fetchPatch() {
  if (fs.existsSync(PATCH)) return;
  const s = load(), yd = new Set(toBars(s.px['^TWII']).map(b => ymd(b.t))), od = Object.keys(s.tr).filter(d => d <= CUTOFF).sort();
  const miss = od.filter(d => !yd.has(d)), o0 = od[0], set = new Set(od), extra = [...yd].filter(d => d >= o0 && !set.has(d));
  const add = {};
  for (const m of new Set(miss.map(d => d.slice(0, 7)))) {
    const j = await getJson(`https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=${m.replace('-', '')}01&response=json`);
    for (const r of j.data || []) { const [a, b, c] = r[0].trim().split('/'), d = `${+a + 1911}-${b}-${c}`; if (miss.includes(d)) add[d] = r.slice(1, 5).map(num); }
    await sleep(2500);
  }
  fs.writeFileSync(PATCH, JSON.stringify({ source: 'TWSE MI_5MINS_HIST', add, extra, notFound: miss.filter(d => !add[d]) }, null, 1));
  console.log('補交易日', JSON.stringify({ add, extra, notFound: miss.filter(d => !add[d]) }));
}
const patch = () => JSON.parse(fs.readFileSync(PATCH, 'utf8'));
function load() {
  const f = path.join(DIR, 'snap.json.gz');
  const buf = fs.readFileSync(f);
  const s = JSON.parse(zlib.gunzipSync(buf)); s.sha256 = crypto.createHash('sha256').update(buf).digest('hex'); return s;
}
// 還原價日線（跟 run10.js 的 yahooDaily 同一套清理規則）；meta 補最後一根
function toBars(r, stat) {
  const bars = [];
  const cut = Date.parse(CUTOFF + 'T00:00:00+08:00');
  (r.t || []).forEach((ts, i) => {
    let o = r.o[i], h = r.h[i], l = r.l[i], c = r.c[i], v = r.v[i] || 0;
    if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return;
    const t = dayOf(ts * 1000); if (t > cut) return;
    const val = c * v, raw = c, f = r.a && r.a[i] ? r.a[i] / c : 1;
    o *= f; h *= f; l *= f; c *= f; h = Math.max(h, o, c); l = Math.min(l, o, c);
    const p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.val += val; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, val, raw });
  });
  const out = bars.filter((b, i) => i === 0 || Math.abs(b.c / bars[i - 1].c - 1) < 0.11);
  if (stat) { const ok = new Set(out); stat.dropped = (stat.dropped || 0) + bars.length - out.length; stat.days = bars.filter(b => !ok.has(b)).map(b => b.t); }
  return out;
}
module.exports = { patch, fetchAll, load, toBars, OLD73, ymd, dayOf, CUTOFF, num, DIR, SRC, viaProxy };
if (require.main === module) (async () => { if (fs.existsSync(path.join(DIR, 'snap.json.gz'))) console.log('已有快照，不重抓'); else await fetchAll(); await fetchPatch(); })().catch(e => { console.error(e); process.exit(1); });
