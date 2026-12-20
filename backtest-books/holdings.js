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
  return { trend, atrS, ready: i => atrS[i] != null };
}

function events(code, name, db, hb, mode = 'flip') {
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
    let left = 3, b1 = false, b2 = false, dailyLong = false, endT = null, T1 = null, lv = null, lvDay = null;
    if (mode === 't1') { let z = hb.findIndex(b => b.t >= db[i + 1].t); for (let q = z - 1; q > 0; q--) if (hs.trend[q] === 1 && hs.trend[q - 1] !== 1) { if (hs.trend[z - 1] === 1 && hs.atrS[q]) T1 = hb[q].c + 5 * hs.atrS[q]; break; } }
    const lastDay = db[Math.min(db.length - 1, i + 120)].t;
    let k = hb.findIndex(b => b.t >= db[i + 1].t);
    if (k < 0) continue;
    for (; k < hb.length && left > 0; k++) {
      const b = hb[k], d = dayOf(b.t);
      const isLast = k === hb.length - 1 || dayOf(hb[k + 1].t) !== d;
      const di = dI.get(d);
      if (!b1) {
        let px1 = null, why1 = '';
        if (mode === 'flip') { if (hs.trend[k] === 1) { px1 = b.c; why1 = '1 小時翻多賣 1/3'; } }
        else if (mode === 't1') {
          if (hs.trend[k] === 1 && (k === 0 || hs.trend[k - 1] !== 1) && hs.atrS[k]) T1 = b.c + 5 * hs.atrS[k];
          if (T1 != null && b.h >= T1 && !(hs.trend[k] === 1 && hs.trend[k - 1] !== 1)) { px1 = Math.max(T1, b.o); why1 = '1 小時 T1 目標賣 1/3'; }
        } else {
          const pi = di != null ? di - 1 : null;
          if (pi != null && pi >= 20 && lvDay !== d) {
            lvDay = d; const pc = db[pi].c;
            if (mode === 'pct3') lv = pc * 1.03;
            else {
              const ma20 = db.slice(pi - 19, pi + 1).reduce((a, x) => a + x.c, 0) / 20;
              const hi10 = Math.max(...db.slice(pi - 9, pi + 1).map(x => x.c));
              const c = [ma20, hi10].filter(x => x > pc * 1.005 && x <= pc * 1.095);
              lv = c.length ? Math.min(...c) : null;
            }
          }
          if (lv != null && b.h >= lv) { px1 = Math.max(lv, b.o); why1 = mode === 'pct3' ? '昨收 +3% 賣 1/3' : '近期壓力（月線／10 日高）賣 1/3'; }
        }
        if (px1 != null) { legs.push({ w: 1 / 3, px: px1, why: why1, t: b.t }); left = 2; b1 = true; continue; }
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
    ev.b1ret = legs[0] && legs[0].w === 1 / 3 ? (legs[0].px * (1 - SELL_COST) / P0 - 1) * 100 : null;
    ev.b1days = legs[0] ? Math.round((legs[0].t - db[i].t) / DAY) : null;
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

  const MODES = [['flip', '① 1 小時翻多價（現在的規則）'], ['t1', '② Target Trend 1 小時 T1 目標價'], ['res', '③ 近期壓力（月線或 10 日最高收盤，限今天漲停內）'], ['pct3', '④ 每天掛昨收 +3%']];
  const run = async list => {
    const evs = Object.fromEntries(MODES.map(([m]) => [m, []]));
    for (const [code, name] of list) {
      const db = await fugleHist(code, 'D', dFrom, end), hb = await fugleHist(code, 60, hFrom, end);
      if (db.length < 300 || hb.length < 500) { console.log('資料不足', code, db.length, hb.length); continue; }
      for (const [m] of MODES) evs[m].push(...events(code, name, db, hb, m));
    }
    return evs;
  };
  const mine = await run(HOLD);
  const others = await run(big);
  const L = ['# 深套持股：第一批減碼點比較（其餘規則相同）', '',
    '情境 = 日線翻空、收盤比 120 天高點低 30% 以上。三批規則：第 1 批照下面四種方法賣 1/3；第 2 批漲到「深套前 20 天最高收盤」賣 1/3；最後 1/3 日線翻多就改看日線，否則 1 小時收盤翻空就賣。第 1 批之後剩下的用 1 小時收盤翻空停損。',
    '數字 = 三批平均賣價比「深套那天收盤」高或低多少（已扣賣出成本）。', ''];
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  for (const [title, E] of [['你的 7 檔持股（2023-09 以後）', mine], ['成交金額前 100 大', others]]) {
    L.push(`## ${title}`, '', '| 第一批怎麼賣 | 次數 | 三批平均 | 中位數 | 最差 | 第一批賣價（比當天收盤） | 等到第一批前最多再跌（平均） | 第一批平均等幾天 |', '|---|---|---|---|---|---|---|---|');
    for (const [m, lab] of MODES) {
      const ev = E[m], s = summary(ev, 'neu');
      const b1 = ev.map(e => e.b1ret).filter(x => x != null), wd = ev.map(e => e.worstBeforeB1), dd = ev.map(e => e.b1days).filter(x => x != null);
      L.push(`| ${lab} | ${s.n} | ${pct(s.avg)} | ${pct(s.med)} | ${pct(s.worst)} | ${pct(avg(b1))} | ${pct(avg(wd))} | ${dd.length ? Math.round(avg(dd)) : '-'} |`);
    }
    L.push('');
  }
  fs.writeFileSync(path.join(OUT, 'holdings-b1-report.md'), L.join('\n'));
  console.log(L.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
