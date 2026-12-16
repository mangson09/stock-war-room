'use strict';
const fs = require('fs'), path = require('path');
const DT = require('../dt.js');
const KEY = (process.env.FUGLE_KEY || '').trim();
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '').replace(/^\+/, '')); return isFinite(x) ? x : null; };
const log = [];
async function getJson(url, headers = {}) {
  let last;
  for (let k = 0; k < 3; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120)); return await r.json(); }
    catch (e) { last = e; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
let lastF = 0;
async function fugle(p) {
  const wait = lastF + 1100 - Date.now(); if (wait > 0) await sleep(wait); lastF = Date.now();
  return getJson('https://api.fugle.tw/marketdata/v1.0/stock/' + p, { 'X-API-KEY': KEY });
}
function barStart(ms, tf) {
  const d = new Date(ms + TW); const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW;
  let m = d.getUTCHours() * 60 + d.getUTCMinutes(); if (m >= 810) m = 809; if (m < 540) m = 540;
  return day + (540 + Math.floor((m - 540) / tf) * tf) * 60000;
}
async function bars5(sym) {
  const j = await fugle(`intraday/candles/${sym}?timeframe=5`);
  const out = [];
  (j.data || []).forEach(d => { const t = barStart(Date.parse(d.date), 5); const p = out[out.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, d.high); p.l = Math.min(p.l, d.low); p.c = d.close; p.v += d.volume || 0; }
    else out.push({ t, o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume || 0 }); });
  return out;
}
(async () => {
  const now = Date.now(), nowMin = DT.minOfDay(now);
  // ① 昨天漲幅排行（上市：證交所 OpenAPI；上櫃：櫃買 OpenAPI，連不上就略過）
  const all = [];
  try {
    const tw = await getJson('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    tw.forEach(r => { const c = num(r.ClosingPrice), ch = num(r.Change); all.push({ code: String(r.Code).trim(), name: String(r.Name).trim(), mkt: 'tse', close: c, pct: c && ch != null ? ch / (c - ch) * 100 : null, vol: num(r.TradeVolume), date: r.Date }); });
  } catch (e) { log.push('上市排行失敗：' + e.message); }
  try {
    const ot = await getJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    ot.forEach(r => { const c = num(r.Close), ch = num(r.Change); all.push({ code: String(r.SecuritiesCompanyCode || '').trim(), name: String(r.CompanyName || '').trim(), mkt: 'otc', close: c, pct: c && ch != null ? ch / (c - ch) * 100 : null, vol: num(r.TradingShares), date: r.Date }); });
  } catch (e) { log.push('上櫃排行失敗：' + e.message); }
  const top = all.filter(s => /^[1-9]\d{3}$/.test(s.code) && s.close >= 10 && s.pct > 0 && s.pct < 10.5).sort((a, b) => b.pct - a.pct).slice(0, 20);
  log.push('排行資料日期：' + [...new Set(all.map(s => s.date))].slice(0, 3).join(','));

  // ② 今天的強勢股：Yahoo 股市漲幅排行（上市、上櫃各取前 20）
  const movers = [];
  for (const [ex, mkt] of [['TAI', 'tse'], ['TWO', 'otc']]) {
    try {
      const r = await fetch(`https://tw.stock.yahoo.com/rank/change-up?exchange=${ex}`, { headers: UA });
      const html = await r.text();
      const re = /(\d{4})\.(TWO|TW)\b/g; const seen = []; let m;
      while ((m = re.exec(html))) { if (/^[1-9]/.test(m[1]) && !seen.includes(m[1])) seen.push(m[1]); }
      seen.slice(0, 20).forEach(code => movers.push({ code, mkt }));
      log.push(`Yahoo ${ex} 漲幅排行 ${seen.length} 檔`);
    } catch (e) { log.push(`Yahoo ${ex} 排行失敗：` + e.message); }
  }
  if (process.env.TODAY_ONLY) top.length = 0;
  for (const m of (process.env.TODAY_ONLY ? [] : ['TSE', 'OTC'])) {
    try { const j = await fugle(`snapshot/movers/${m}?direction=up&change=percent&type=COMMONSTOCK`);
      (j.data || []).filter(d => /^[1-9]\d{3}$/.test(d.symbol) && d.closePrice >= 10).slice(0, 10).forEach(d => movers.push({ code: d.symbol, name: d.name, mkt: m === 'TSE' ? 'tse' : 'otc', today: d.changePercent })); }
    catch (e) { log.push(`富果 ${m} 漲幅排行失敗：` + e.message); }
  }

  // ③ 大盤
  let indexPct = null;
  try { const q = await fugle('intraday/quote/IX0001'); const b = await bars5('IX0001'); const k = b.find(x => DT.minOfDay(x.t) === DT.T.k935);
    indexPct = ((k ? k.c : q.closePrice || q.lastPrice) / q.previousClose - 1) * 100; fs.mkdirSync(path.join(__dirname,'output'),{recursive:true}); fs.writeFileSync(path.join(__dirname,'output','index.json'), JSON.stringify({q, bars: b.slice(0,12).map(x=>({m:DT.minOfDay(x.t),...x}))},null,1)); log.push(`大盤 9:40 ${indexPct.toFixed(2)}%，現在 ${q.changePercent}%`); }
  catch (e) { log.push('大盤失敗：' + e.message); }

  const list = [...top.map(s => ({ ...s, from: '昨漲幅前20' }))];
  movers.forEach(m => { const x = list.find(s => s.code === m.code); if (x) x.from += '＋今日強勢'; else list.push({ ...m, from: '今日強勢' }); });
  const rows = [];
  for (const s of list.slice(0, process.env.ONLY_INDEX ? 0 : 99)) {
    try {
      const q = await fugle(`intraday/quote/${s.code}`);
      const b = await bars5(s.code);
      const prevClose = q.previousClose, price = q.lastPrice || q.closePrice;
      const totalVol = q.total && q.total.tradeVolume;
      const sumVol = b.reduce((t, x) => t + x.v, 0);
      const r = DT.analyze(b, { prevClose, prevVolLots: s.vol ? s.vol / 1000 : null, indexPct, misVolLots: totalVol, nowMin, price });
      const n = DT.overnight(b, { prevClose, price });
      rows.push({ code: s.code, name: s.name || q.name, mkt: s.mkt, from: s.from, yPct: s.pct, price, pct: r.pct, vwap: r.vwap, verdict: r.verdict, verdictText: r.verdictText,
        steps: r.steps.map(x => `${x.time} ${x.title}：${x.text}`), stop: r.stop, target: r.target, night: n, totalVol, sumVol, prevVol: s.vol });
    } catch (e) { rows.push({ code: s.code, name: s.name, err: e.message }); }
  }
  const dir = path.join(__dirname, 'output'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify({ time: new Date(now).toISOString(), nowMin, log, rows }, null, 1));
  const md = [`# 當沖掃描 ${new Date(now + TW).toISOString().slice(0, 16)}（台北）`, '', ...log.map(l => '- ' + l), ''];
  rows.forEach(r => { md.push(`## ${r.name} ${r.code}（${r.from || ''}）`); if (r.err) { md.push('錯誤：' + r.err); return; }
    md.push(`昨漲 ${DT.sign(r.yPct)}｜現價 ${r.price}（${DT.sign(r.pct)}）均價 ${DT.fmt(r.vwap)}｜判讀：**${r.verdictText}**${r.stop ? `｜停損 ${DT.fmt(r.stop)} 停利 ${DT.fmt(r.target)}` : ''}`);
    r.steps.forEach(x => md.push('- ' + x));
    if (r.night) md.push(`- 隔日衝：${r.night.ok ? '✅ 候選' : '✖'}（漲幅 ${r.night.checks.gain ? '✓' : '✗'}、近高 ${r.night.checks.nearHigh ? '✓' : '✗'}、站上均價 ${r.night.checks.aboveVwap ? '✓' : '✗'}；高 ${r.night.dayHigh}）`);
    md.push(`- 量：富果總量 ${r.totalVol}、5分K合計 ${r.sumVol}、昨量(股) ${r.prevVol}`, ''); });
  fs.writeFileSync(path.join(dir, 'scan.md'), md.join('\n'));
  console.log(md.join('\n'));
})();
