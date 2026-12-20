/*
 * 總經雷達：台股每日籌碼資料（證交所、櫃買中心、期交所）
 * ------------------------------------------------------------
 * 每個交易日存一筆「當天收盤後就看得到」的數字到 radar/data/days.json：
 *   成交金額（上市）、上漲／下跌家數、紅 K／黑 K 家數（上市＋上櫃普通股）、站上 20 日線的比例、
 *   創 20 日新低的家數、融資餘額（上市張數、上市融資金額、上櫃張數）、估計融資維持率（上市）、
 *   外資現貨買賣超、外資台指期淨未平倉口數
 * 第一次執行會往回補（預設從 START 開始，約 2 年），之後每天只補新的日子。
 * 證交所有流量限制（太快會被暫時封鎖），所以每次請求之間會等 2 秒多。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'data');
const DAYS = path.join(DIR, 'days.json');
const STATE = path.join(DIR, 'closes.json');   // 每檔股票最近 20 天收盤（算站上 20 日線比例用）
const START = process.env.RADAR_START || '2024-10-01';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => { const v = parseFloat(String(s).replace(/<[^>]*>/g, '').replace(/,/g, '')); return isFinite(v) ? v : null; };
const isStock = c => /^[1-9]\d{3}$/.test(c);

let lastTwse = 0;
async function get(url, opt = {}, { twse = false, text = false, tries = 4 } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    if (twse) { const w = lastTwse + 2300 - Date.now(); if (w > 0) await sleep(w); lastTwse = Date.now(); }
    try {
      const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (text) return Buffer.from(await r.arrayBuffer());
      return await r.json();
    } catch (e) { last = e; await sleep(4000 * (k + 1)); }
  }
  throw last;
}

const ymd8 = d => d.replace(/-/g, '');
const slash = d => d.replace(/-/g, '/');

// 交易日清單＋上市成交金額＋加權收盤（證交所每月市場成交資訊）
async function monthDays(y, m) {
  const j = await get(`https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${y}${String(m).padStart(2, '0')}01&response=json`, {}, { twse: true });
  if (j.stat !== 'OK') return [];
  return (j.data || []).map(r => {
    const [ry, rm, rd] = r[0].split('/').map(Number);
    return { date: `${ry + 1911}-${String(rm).padStart(2, '0')}-${String(rd).padStart(2, '0')}`, value: num(r[2]), twii: num(r[4]) };
  });
}

// 期交所：三大法人台指期（TXF）未平倉，一次抓一個月（Big5 編碼的 CSV）
async function taifexMonth(from, to) {
  const body = `queryStartDate=${encodeURIComponent(slash(from))}&queryEndDate=${encodeURIComponent(slash(to))}&commodityId=TXF`;
  const buf = await get('https://www.taifex.com.tw/cht/3/futContractsDateDown', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, { text: true });
  const txt = new TextDecoder('big5').decode(buf);
  const out = {};
  for (const line of txt.split(/\r?\n/)) {
    const c = line.split(',');
    if (c.length < 14 || !/^\d{4}\/\d\d\/\d\d$/.test(c[0])) continue;
    if (!/外資/.test(c[2])) continue;
    out[c[0].replace(/\//g, '-')] = { fOI: num(c[13]), fNet: num(c[7]) };
  }
  return out;
}

async function twseDay(d) {
  const o = {};
  // 1. 每日收盤行情（每檔開收盤）＋漲跌家數＋總成交金額
  const q = await get(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd8(d)}&type=ALLBUT0999&response=json`, {}, { twse: true });
  if (q.stat !== 'OK') throw new Error('MI_INDEX ' + q.stat);
  const T = q.tables || [];
  const quotes = T.find(t => /每日收盤行情/.test(t.title || ''));
  const ud = T.find(t => /漲跌證券數/.test(t.title || ''));
  const tot = T.find(t => /大盤統計/.test(t.title || ''));
  if (tot) { const r = tot.data.find(x => /^總計/.test(x[0])); if (r) o.value = num(r[1]); }
  if (ud) {
    const col = ud.fields.indexOf('股票');
    const up = ud.data.find(x => /上漲/.test(x[0])), dn = ud.data.find(x => /下跌/.test(x[0]));
    if (up && dn && col > 0) { o.up = num(String(up[col]).split('(')[0]); o.down = num(String(dn[col]).split('(')[0]); }
  }
  const px = {};
  for (const r of quotes ? quotes.data : []) {
    if (!isStock(r[0])) continue;
    const open = num(r[5]), high = num(r[6]), low = num(r[7]), close = num(r[8]);
    if (close > 0) px[r[0]] = { open, high, low, close };
  }
  // 2. 融資（上市）
  const m = await get(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd8(d)}&selectType=ALL&response=json`, {}, { twse: true });
  if (m.stat !== 'OK') throw new Error('融資資料還沒出來 ' + m.stat);
  {
    const sum = m.tables[0].data;
    const lots = sum.find(x => /^融資\(交易單位\)/.test(x[0])), amt = sum.find(x => /^融資金額/.test(x[0]));
    o.mLots = lots ? num(lots[5]) : null;
    o.mAmt = amt ? num(amt[5]) / 1e5 : null;      // 億元
    let mv = 0;
    for (const r of m.tables[1] ? m.tables[1].data : []) { const p = px[r[0]]; const bal = num(r[6]); if (p && bal) mv += bal * 1000 * p.close; }
    if (o.mAmt) o.maint = Math.round(mv / (o.mAmt * 1e8) * 1000) / 10;   // 估計維持率 %
  }
  // 3. 三大法人（外資現貨，億元）
  const f = await get(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${ymd8(d)}&response=json`, {}, { twse: true });
  if (f.stat === 'OK') {
    let net = 0;
    for (const r of f.data) if (/^外資/.test(r[0])) net += num(r[3]) || 0;
    o.foreign = Math.round(net / 1e6) / 100;
  }
  return { o, px };
}

async function tpexDay(d) {
  const out = { px: {}, mLots: null };
  try {
    const q = await get(`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${slash(d)}&type=EW&response=json`);
    const t = (q.tables || [])[0];
    for (const r of t ? t.data : []) {
      if (!isStock(r[0])) continue;
      const close = num(r[2]), open = num(r[4]), high = num(r[5]), low = num(r[6]);
      if (close > 0) out.px[r[0]] = { open, high, low, close };
    }
  } catch (e) { console.log('櫃買行情失敗', d, e.message); }
  try {
    const m = await get(`https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${slash(d)}&response=json`);
    const t = (m.tables || [])[0];
    let lots = 0, mv = 0;
    for (const r of t ? t.data : []) { if (!isStock(r[0])) continue; const b = num(r[6]) || 0; lots += b; const p = out.px[r[0]]; if (p) mv += b * 1000 * p.close; }
    if (lots) { out.mLots = lots; out.mMV = Math.round(mv / 1e6) / 100; }   // 上櫃融資市值（億）
  } catch (e) { console.log('櫃買融資失敗', d, e.message); }
  return out;
}

function load(f, dflt) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return dflt; } }

async function update({ until, start } = {}) {
  const S0 = start || START;
  fs.mkdirSync(DIR, { recursive: true });
  const days = load(DAYS, []);
  const st = load(STATE, { closes: {} });
  const have = new Set(days.map(x => x.date));
  const lastHave = days.length ? days[days.length - 1].date : null;
  const from = lastHave || S0;
  const end = until || new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  // 交易日清單
  const list = [];
  let [y, m] = from.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    for (const x of await monthDays(y, m)) if (x.date >= S0 && x.date <= end && !have.has(x.date)) list.push(x);
    m++; if (m > 12) { m = 1; y++; }
  }
  if (!list.length) { console.log('台股資料已是最新', lastHave); return days; }
  console.log(`要補 ${list.length} 個交易日：${list[0].date} ～ ${list[list.length - 1].date}`);
  // 期交所一個月一個月抓
  const fut = {};
  const months = [...new Set(list.map(x => x.date.slice(0, 7)))];
  for (const mo of months) {
    const a = list.filter(x => x.date.startsWith(mo));
    try { Object.assign(fut, await taifexMonth(a[0].date, a[a.length - 1].date)); } catch (e) { console.log('期交所失敗', mo, e.message); }
  }
  let n = 0;
  for (const base of list) {
    const d = base.date;
    try {
      const [tw, tp] = await Promise.all([twseDay(d), tpexDay(d)]);
      const rec = { date: d, twii: base.twii, ...tw.o };
      rec.value = Math.round((tw.o.value || base.value) / 1e6) / 100;   // 億元
      rec.oLots = tp.mLots; rec.oMV = tp.mMV;
      Object.assign(rec, fut[d] || {});
      // 紅 K／黑 K、站上 20 日線、創 20 日新低（上市＋上櫃普通股）
      const px = { ...tp.px, ...tw.px };
      let red = 0, black = 0, above = 0, cnt = 0, newLow = 0;
      for (const [c, p] of Object.entries(px)) {
        if (p.open > 0) { if (p.close > p.open) red++; else if (p.close < p.open) black++; }
        const h = st.closes[c] || [];
        if (h.length >= 19) {
          const ma = (h.slice(-19).reduce((a, b) => a + b, 0) + p.close) / 20;
          cnt++; if (p.close > ma) above++;
          if (p.close < Math.min(...h.slice(-19))) newLow++;
        }
        h.push(p.close); if (h.length > 20) h.shift();
        st.closes[c] = h;
      }
      Object.assign(rec, { red, black, above20: cnt ? Math.round(above / cnt * 1000) / 10 : null, newLow });
      days.push(rec);
      st.last = d;
      if (++n % 20 === 0) { fs.writeFileSync(DAYS, JSON.stringify(days)); fs.writeFileSync(STATE, JSON.stringify(st)); console.log('…', d, Math.round(process.uptime()) + ' 秒'); }
    } catch (e) {
      console.log('這天失敗，先停下（下次再補）', d, e.message);
      break;
    }
  }
  days.sort((a, b) => a.date < b.date ? -1 : 1);
  fs.writeFileSync(DAYS, JSON.stringify(days));
  fs.writeFileSync(STATE, JSON.stringify(st));
  return days;
}

module.exports = { update, load, DAYS };
if (require.main === module) update().then(d => console.log('完成，共', d.length, '天')).catch(e => { console.error(e); process.exit(1); });
