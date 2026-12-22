/* 第十四輪資料：補「已下市櫃」與「今天被篩掉」的股票。每個檔案各存一份，中斷可接著抓。
 * 來源：FinMind（下市名單、原始日線）、證交所與櫃買中心（除權息、減資、每半年一天的全市場行情，用來核對）、Yahoo（目前仍上市櫃的股票）
 * FinMind 不登入每小時上限 300 次，這裡每 12.5 秒一次，不超過上限。 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { load, viaProxy, CUTOFF } = require('../round12/data.js');
const DIR = path.join(__dirname, 'data'); for (const d of ['', 'fm', 'yf', 'off']) fs.mkdirSync(path.join(DIR, d), { recursive: true });
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms)), F = 'https://api.finmindtrade.com/api/v4/data?dataset=';
const T0 = Date.now(), LIM = 330 * 60e3;
async function get(url, tries = 4, wait = 5000) {
  let e;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (r.status === 402 || r.status === 429) { console.log('達到次數上限，等 10 分鐘'); await sleep(600e3); throw new Error('HTTP ' + r.status); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (x) { e = x; await sleep(wait * (k + 1)); }
  }
  throw e;
}
const P = f => path.join(DIR, f + '.json.gz'), has = f => fs.existsSync(P(f)), put = (f, j) => fs.writeFileSync(P(f), zlib.gzipSync(JSON.stringify(j))), rd = f => JSON.parse(zlib.gunzipSync(fs.readFileSync(P(f))));
const fail = [];
async function one(f, fn, gap) {
  if (has(f)) return;
  if (Date.now() - T0 > LIM) { fail.push([f, '時間到']); return; }
  try { put(f, await fn()); } catch (e) { fail.push([f, e.message]); console.log('失敗', f, e.message); }
  await sleep(gap);
}
(async () => {
  const snap = load(), have = new Set(snap.uni.map(u => u.code)), rx = /^[1-9]\d{3}$/, cur = [];
  for (const r of snap.ind.tse || []) cur.push([String(r['公司代號']).trim(), 'tse']);
  for (const r of snap.ind.otc || []) cur.push([String(r.SecuritiesCompanyCode).trim(), 'otc']);
  for (const r of snap.dayAll.tse || []) cur.push([String(r.Code).trim(), 'tse']);
  for (const r of snap.dayAll.otc || []) cur.push([String(r.SecuritiesCompanyCode).trim(), 'otc']);
  const curM = new Map(cur);
  await one('fm_delist', () => get(F + 'TaiwanStockDelisting'), 12500);
  await one('fm_info', () => get(F + 'TaiwanStockInfo'), 12500);
  await one('off/twse_susp', () => get('https://www.twse.com.tw/rwd/zh/company/suspendListing?response=json'), 4000);
  const off = async () => {
    const end = y => y === 2026 ? '20261221' : y + '1231';
    for (let y = 2003; y <= 2026; y++) await one('off/twse_ex_' + y, () => get(`https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${y}0101&endDate=${end(y)}&response=json`), 5000);
    for (let y = 2011; y <= 2026; y++) await one('off/twse_red_' + y, () => get(`https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?startDate=${y}0101&endDate=${end(y)}&response=json`), 5000);
    for (let y = 2007; y <= 2026; y++) for (const [i, a, b] of [[1, '01/01', '06/30'], [2, '07/01', '12/31']]) {
      const z = y === 2026 && i === 2 ? '12/21' : b;
      await one(`off/tpex_ex_${y}_${i}`, () => get(`https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=${encodeURIComponent(y + '/' + a)}&endDate=${encodeURIComponent(y + '/' + z)}&response=json`), 5000);
    }
    await one('off/tpex_red', () => get('https://www.tpex.org.tw/www/zh-tw/bulletin/revivt?startDate=2005%2F01%2F01&endDate=2026%2F12%2F21&response=json'), 5000);
    // 每年 6 月與 12 月各取一個交易日的全市場行情：核對名單是否漏股、價格是否一致
    const cal = snap.px['^TWII'].t.map(x => new Date(x * 1000 + 8 * 3600e3).toISOString().slice(0, 10));
    for (let y = 2004; y <= 2026; y++) for (const m of ['06', '12']) {
      const d = cal.find(x => x >= `${y}-${m}-10`); if (!d) continue;
      await one('off/twse_day_' + d, async () => {
        const j = await get(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${d.replace(/-/g, '')}&type=ALLBUT0999&response=json`);
        const t = (j.tables || []).find(x => x.fields && x.fields[0] === '證券代號'); if (!t) throw new Error('沒有表'); return t;
      }, 5000);
      if (d >= '2007-07') await one('off/tpex_day_' + d, async () => {
        const j = await get(`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(d.replace(/-/g, '/'))}&response=json`);
        if (!(j.tables || []).some(t => (t.data || []).length)) throw new Error('沒有表'); return j.tables;
      }, 5000);
    }
  };
  const yf = async () => {
    const L = [...curM].filter(x => rx.test(x[0]) && !have.has(x[0])); put('cur_codes', L); console.log('Yahoo 要補', L.length);
    const p2 = Math.floor(Date.parse(CUTOFF + 'T23:59:00+08:00') / 1000); let q = 0;
    await Promise.all([0, 1, 2].map(async () => {
      while (q < L.length) {
        const [c, m] = L[q++];
        await one('yf/' + c, async () => {
          const j = await viaProxy(`https://query1.finance.yahoo.com/v8/finance/chart/${c}.${m === 'tse' ? 'TW' : 'TWO'}?interval=1d&period1=0&period2=${p2}&includePrePost=false&events=div,split`);
          const r = j.chart.result[0], z = r.indicators.quote[0], a = r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose;
          return { t: r.timestamp, o: z.open, h: z.high, l: z.low, c: z.close, v: z.volume, a: a || null };
        }, 250);
      }
    }));
  };
  const fm = async () => {
    const s = new Set();
    for (const r of rd('fm_delist').data) if (r.date >= '2004-06-01') s.add(String(r.stock_id));
    for (const r of rd('off/twse_susp').data) { const [y, m, d] = r[0].split('/'); if (`${+y + 1911}-${m}-${d}` >= '2004-06-01') s.add(String(r[2]).trim()); }
    const L = [...s].filter(c => rx.test(c) && !curM.has(c) && !have.has(c)).sort(); put('delist_codes', L); console.log('已下市櫃要補', L.length);
    let n = 0;
    for (const c of L) {
      await one('fm/' + c, async () => (await get(F + `TaiwanStockPrice&data_id=${c}&start_date=2000-01-01&end_date=${CUTOFF}`)).data.map(r => [r.date, r.open, r.max, r.min, r.close, r.Trading_Volume, r.Trading_money, r.spread]), 12500);
      if (++n % 50 === 0) console.log('已下市櫃', n, Math.round((Date.now() - T0) / 60e3), '分');
    }
  };
  await Promise.all([off(), yf(), fm()]);
  put('fail', fail); console.log('失敗', fail.length, JSON.stringify(fail).slice(0, 3000));
  const c = d => fs.readdirSync(path.join(DIR, d)).length; console.log('檔案', c('fm'), c('yf'), c('off'));
  if (fail.length > 25) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
