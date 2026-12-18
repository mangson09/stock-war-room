/*
 * 深套持股的出場規則比較（不改戰情室，只在 GitHub 主機上跑）
 * ------------------------------------------------------------
 * 情境（「深套」）：日線 Target Trend 是空、收盤價比過去 120 天最高點低 30% 以上 → 從這天收盤開始比較各種賣法
 * 同一段跌勢只算一次：要等日線翻多以後，下一次再翻空又深跌才算新的情境
 *
 * 比較的賣法（結果 = 平均賣出價 ÷ 情境當天收盤 − 1，已扣賣出手續費 0.1425% ＋ 證交稅 0.3%；> 0 代表比當天收盤賣好）：
 *   舊：日線翻空全出 → 隔天開盤全部賣
 *   新：分 3 批（照 2026-12-18 戰情室建議）
 *       第 1 批：1 小時 K 收盤翻多（或已經是多）→ 那根收盤賣 1/3
 *       第 2 批：漲到壓力區 → 賣 1/3。壓力區 = 情境前 20 個交易日的最高收盤價（跌下來之前的位置）
 *       第 3 批：日線翻多 → 改成一般持股，日線收盤翻空才賣；日線還沒翻多 → 1 小時收盤翻空就賣
 *       賣完第 1 批之後，剩下的都用「1 小時收盤翻空」當停損（盤中碰到不算）
 *       第 1 批之前沒有停損（等反彈）；最多等 120 個交易日，還沒賣完就用那天收盤全部賣
 *   對照：抱 20 天、抱 60 天（第 20／60 個交易日收盤全賣）
 *
 * 股票：7 檔持股（華邦電、順德、京元電、立隆電、訊芯-KY、上詮、環宇-KY），另用成交金額前 100 名看樣本多時是否一樣
 * 資料：富果歷史日 K（2021 起）＋ 60 分 K（2023-06 起），原始成交價
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');

const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3, DAY = 86400e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const OUT = path.join(__dirname, 'output');
const CACHE = path.join(__dirname, '.cache');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });
const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(x) ? x : null; };
const pct = x => x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + x.toFixed(1) + '%';
const SELL_COST = 0.001425 + 0.003;

const HOLD = [['2344', '華邦電'], ['2351', '順德'], ['2449', '京元電子'], ['2472', '立隆電'], ['6451', '訊芯-KY'], ['3363', '上詮'], ['4991', '環宇-KY']];

async function getJson(url, headers = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 4(0[0-4])/.test(String(e))) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) { try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); } }

let lastF = 0;
async function fugleHist(code, tf, from, to) {
  const f = path.join(CACHE, `f_${code}_${tf}_${ymd(from)}_${ymd(to)}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const rows = [];
  let a = from;
  while (a <= to) {
    const b = Math.min(to, a + 300 * DAY);
    const u = `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=${tf}&from=${ymd(a)}&to=${ymd(b)}`;
    const wait = lastF + 1050 - Date.now(); if (wait > 0) await sleep(wait); lastF = Date.now();
    try { const j = await getJson(u, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); }
    catch (e) { if (!/404/.test(String(e))) console.log('富果', code, tf, e.message); }
    a = b + DAY;
  }
  const seen = new Set();
  const bars = rows.map(d => ({ t: tf === 'D' ? dayOf(Date.parse(d.date)) : Date.parse(d.date), o: d.open, h: d.high, l: d.low, c: d.close }))
    .filter(b => b.o > 0 && !seen.has(b.t) && seen.add(b.t)).sort((x, y) => x.t - y.t);
  fs.writeFileSync(f, JSON.stringify(bars));
  return bars;
}

function ttSeries(bars, len = 10) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), len), sl = TT.sma(bars.map(b => b.l), len);
  const up = [], dn = [], trend = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    up[i] = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null;
    dn[i] = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
  }
  for (let i = 1; i < n; i++) {
    const c = bars[i].c, pc = bars[i - 1].c;
    const cu = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
    const cd = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
    trend[i] = cu ? 1 : cd ? -1 : trend[i - 1];
  }
  return { trend, ready: i => atrS[i] != null };
}

function events(code, name, db, hb) {
  const ds = ttSeries(db), hs = ttSeries(hb);
  const dI = new Map(db.map((b, i) => [b.t, i]));
  const h0 = hb.length ? hb[0].t + 90 * DAY : Infinity;   // 1 小時線要先暖機約 400 根
  const out = [];
  let armed = true;
  for (let i = 130; i < db.length - 1; i++) {
    if (ds.trend[i] === 1) armed = true;
    if (!armed || !ds.ready(i) || ds.trend[i] !== -1 || db[i].t < h0) continue;
    const hi120 = Math.max(...db.slice(i - 119, i + 1).map(b => b.h));
    const P0 = db[i].c;
    if (P0 > hi120 * 0.7) continue;
    armed = false;
    const ev = { code, name, date: ymd(db[i].t), P0, drop: (P0 / hi120 - 1) * 100 };
    const ret = legs => legs.reduce((s, l) => s + l.w * l.px * (1 - SELL_COST), 0) / P0 * 100 - 100;
    // 舊：隔天開盤全賣
    ev.old = ret([{ w: 1, px: db[i + 1].o }]);
    // 對照：抱 20／60 天
    ev.hold20 = db[i + 20] ? ret([{ w: 1, px: db[i + 20].c }]) : null;
    ev.hold60 = db[i + 60] ? ret([{ w: 1, px: db[i + 60].c }]) : null;
    // 新：分 3 批
    let R2 = Math.max(...db.slice(i - 19, i + 1).map(b => b.c));
    if (R2 < P0 * 1.05) R2 = P0 * 1.15;
    ev.R2 = R2;
    const legs = [];
    let left = 3, b1 = false, b2 = false, dailyLong = false, endT = null;
    const lastDay = db[Math.min(db.length - 1, i + 120)].t;
    let k = hb.findIndex(b => b.t >= db[i + 1].t);
    if (k < 0) continue;
    for (; k < hb.length && left > 0; k++) {
      const b = hb[k], d = dayOf(b.t);
      const isLast = k === hb.length - 1 || dayOf(hb[k + 1].t) !== d;
      const di = dI.get(d);
      if (!b1) {
        if (hs.trend[k] === 1) { legs.push({ w: 1 / 3, px: b.c, why: '1 小時翻多賣 1/3', t: b.t }); left = 2; b1 = true; continue; }
      } else {
        if (!b2 && b.h >= R2) { legs.push({ w: 1 / 3, px: Math.max(R2, b.o), why: '壓力區賣 1/3', t: b.t }); left--; b2 = true; }
        if (!dailyLong && hs.trend[k] === -1) { legs.push({ w: left / 3, px: b.c, why: '1 小時收盤翻空停損', t: b.t }); left = 0; break; }
      }
      if (isLast && di != null) {
        if (ds.trend[di] === 1 && b2) dailyLong = true;          // 只有第 3 批會改成一般持股
        if (dailyLong && ds.trend[di] === -1) { legs.push({ w: left / 3, px: db[di].c, why: '日線翻空', t: b.t }); left = 0; break; }
        if (d >= lastDay && !dailyLong) { legs.push({ w: left / 3, px: db[di].c, why: '等 120 天沒賣完', t: b.t }); left = 0; break; }
      }
    }
    if (left > 0) { const lb = hb[hb.length - 1]; legs.push({ w: left / 3, px: lb.c, why: '還沒賣完（用最新價）', t: lb.t }); ev.open = true; }
    ev.neu = ret(legs);
    ev.legs = legs.map(l => `${ymd(l.t)} ${l.why} @${Math.round(l.px * 100) / 100}`);
    ev.days = Math.round((legs[legs.length - 1].t - db[i].t) / DAY);
    ev.worstBeforeB1 = (() => { const t1 = legs[0] ? legs[0].t : hb[hb.length - 1].t; const lows = db.filter(x => x.t > db[i].t && x.t <= t1).map(x => x.l); return lows.length ? (Math.min(...lows) / P0 - 1) * 100 : 0; })();
    out.push(ev);
  }
  return out;
}

function summary(evs, key) {
  const v = evs.map(e => e[key]).filter(x => x != null);
  if (!v.length) return { n: 0 };
  const s = [...v].sort((a, b) => a - b);
  return { n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length, med: s[Math.floor(s.length / 2)], worst: s[0], best: s[s.length - 1] };
}

(async () => {
  if (!KEY) { console.log('沒有 FUGLE_KEY'); process.exit(1); }
  const end = dayOf(Date.now()), dFrom = Date.UTC(2021, 5, 1), hFrom = Date.UTC(2023, 5, 1);
  let big = [];
  try {
    const twse = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    big = twse.filter(r => /^[1-9]\d{3}$/.test(r.Code) && num(r.ClosingPrice) >= 10).map(r => [r.Code, r.Name, num(r.TradeValue) || 0]);
  } catch (e) { console.log('證交所清單失敗', e.message); }
  try {
    const tpex = await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    big.push(...tpex.filter(r => /^[1-9]\d{3}$/.test(r.SecuritiesCompanyCode) && num(r.Close) >= 10).map(r => [r.SecuritiesCompanyCode, r.CompanyName, num(r.TransactionAmount) || 0]));
  } catch (e) { console.log('櫃買清單失敗', e.message); }
  big = big.sort((a, b) => b[2] - a[2]).slice(0, 100).filter(([c]) => !HOLD.some(h => h[0] === c));

  const run = async list => {
    const evs = [];
    for (const [code, name] of list) {
      const db = await fugleHist(code, 'D', dFrom, end), hb = await fugleHist(code, 60, hFrom, end);
      if (db.length < 300 || hb.length < 500) { console.log('資料不足', code, db.length, hb.length); continue; }
      evs.push(...events(code, name, db, hb));
    }
    return evs;
  };
  const mine = await run(HOLD);
  console.log('持股情境', mine.length);
  const others = await run(big);
  console.log('前 100 大情境', others.length);

  const L = [];
  const tbl = (title, evs) => {
    L.push(`### ${title}（${evs.length} 次深套情境）`, '', '| 賣法 | 次數 | 平均 | 中位數 | 最差 | 最好 |', '|---|---|---|---|---|---|');
    for (const [k, lab] of [['old', '舊：日線翻空，隔天開盤全賣'], ['neu', '新：分 3 批（1 小時翻多／壓力區／日線）'], ['hold20', '對照：抱 20 天'], ['hold60', '對照：抱 60 天']]) {
      const s = summary(evs, k);
      if (s.n) L.push(`| ${lab} | ${s.n} | ${pct(s.avg)} | ${pct(s.med)} | ${pct(s.worst)} | ${pct(s.best)} |`);
    }
    const better = evs.filter(e => e.neu > e.old).length;
    L.push('', `新規則比舊規則好的次數：${better}/${evs.length}。等到第 1 批（1 小時翻多）之前，股價平均再跌 ${pct(evs.reduce((a, e) => a + e.worstBeforeB1, 0) / (evs.length || 1))}（最多 ${pct(Math.min(...evs.map(e => e.worstBeforeB1)))}）。新規則平均 ${Math.round(evs.reduce((a, e) => a + e.days, 0) / (evs.length || 1))} 天賣完。`, '');
  };
  L.push('# 深套持股出場規則比較（舊：日線翻空全出 vs 新：分 3 批減碼）', '', '數字 = 平均賣出價比「深套情境那天收盤」高或低多少（已扣賣出成本）。深套情境 = 日線翻空、比 120 天高點低 30% 以上。', '');
  tbl('你的 7 檔持股（2023-09 以後）', mine);
  tbl('成交金額前 100 大（樣本比較多，看是不是一樣）', others);
  L.push('## 你的持股每一次情境', '', '| 股票 | 日期 | 當天收盤 | 比高點 | 舊 | 新 | 抱 60 天 | 新規則怎麼賣 |', '|---|---|---|---|---|---|---|---|');
  mine.forEach(e => L.push(`| ${e.name} ${e.code} | ${e.date} | ${e.P0} | ${pct(e.drop)} | ${pct(e.old)} | ${pct(e.neu)}${e.open ? '（未完）' : ''} | ${pct(e.hold60)} | ${e.legs.join('；')} |`));
  fs.writeFileSync(path.join(OUT, 'holdings-report.md'), L.join('\n'));
  fs.writeFileSync(path.join(OUT, 'holdings-results.json'), JSON.stringify({ mine, others }, null, 1));
  console.log(L.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
