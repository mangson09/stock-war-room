/*
 * 隔日沖回測（戰情室升級第 3 階段）
 * ------------------------------------------------------------
 * 在 GitHub 免費主機上跑：
 *   1. 選股池：證交所＋櫃買今天成交量 ≥ 500 張的普通股（OpenAPI）
 *   2. 日 K：Yahoo 約 2 年（算 5 日均量、前一天是否漲停）
 *   3. 5 分 K：富果歷史資料（只抓有被選中的股票），用來算「隔天 9:00～9:30 怎麼出場」與「當天有沒有破開盤低」
 *   4. 加權 1 小時 K：Yahoo，算 13:00 時 1 小時 Target Trend 是不是空
 * 測試期間：最近約 1 年（250 個交易日）。輸出 backtest-overnight/output/report.md、results.json
 *
 * 進場：當天收盤價（13:25～13:30 收盤集合競價買進）。
 * 注意：條件用的是「收盤時」的數字，實際 13:15 掃描時還差 15 分鐘，所以結果會比真實稍微樂觀一點。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');

const KEY = (process.env.FUGLE_KEY || '').trim();
const PROXY = 'https://stock-proxy.mangshin.workers.dev';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const minOf = ms => { const d = new Date(ms + TW); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const OUT = path.join(__dirname, 'output');
const CACHE = path.join(__dirname, '.cache');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });

const FEE = 0.001425, TAX = 0.003;
const COSTS = { full: { fee: FEE, label: '手續費原價' }, disc: { fee: FEE * 0.28, label: '手續費 2.8 折' } };
function net(entry, legs, fee) {
  const cost = entry * (1 + fee);
  return legs.reduce((s, l) => s + l.w * l.px * (1 - fee - TAX), 0) / cost - 1;
}

async function getJson(url, headers = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { last = e; if (/HTTP 4(0[0-4])/.test(String(e))) break; await sleep(1500 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) {
  try { return await getJson(url); } catch (e) { return await getJson(PROXY + '/?url=' + encodeURIComponent(url)); }
}

// ── 1. 選股池 ──
async function universe() {
  const list = [];
  try {
    const twse = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    for (const r of twse) if (/^[1-9]\d{3}$/.test(r.Code) && +r.TradeVolume >= 500e3) list.push({ code: r.Code, name: r.Name, yf: r.Code + '.TW', mkt: 'tse' });
  } catch (e) { console.log('證交所清單失敗', e.message); }
  try {
    const tpex = await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    for (const r of tpex) {
      const vol = +String(r.TradingShares || '0').replace(/,/g, '');
      if (/^[1-9]\d{3}$/.test(r.SecuritiesCompanyCode) && vol >= 500e3) list.push({ code: r.SecuritiesCompanyCode, name: r.CompanyName, yf: r.SecuritiesCompanyCode + '.TWO', mkt: 'otc' });
    }
  } catch (e) { console.log('櫃買清單失敗', e.message); }
  return list;
}

// ── 2. Yahoo 日 K / 60 分 K ──
async function yahoo(yf, interval, range) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?interval=${interval}&range=${range}&includePrePost=false`;
  const j = await viaProxy(u);
  const r = j.chart.result[0], q = r.indicators.quote[0], bars = [];
  (r.timestamp || []).forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) return;
    const t = interval === '1d' ? dayOf(ts * 1000) : ts * 1000;
    const p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.v += q.volume[i] || 0; }
    else bars.push({ t, o, h, l, c, v: q.volume[i] || 0 });
  });
  return bars;
}

// ── 3. 富果 5 分 K（快取） ──
async function fugle5(code, from, to) {
  const f = path.join(CACHE, `${code}_${ymd(from)}_${ymd(to)}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const rows = [];
  let a = from;
  while (a <= to) {
    const b = Math.min(to, a + 170 * 86400e3);
    const u = `https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/${code}?timeframe=5&from=${ymd(a)}&to=${ymd(b)}`;
    try { const j = await getJson(u, { 'X-API-KEY': KEY }); rows.push(...(j.data || [])); }
    catch (e) { if (!/404/.test(String(e))) console.log('富果', code, e.message); }
    a = b + 86400e3;
    await sleep(1100);   // 免費方案每分鐘 60 次
  }
  const bars = rows.map(d => ({ t: Date.parse(d.date), o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume || 0 })).sort((x, y) => x.t - y.t);
  fs.writeFileSync(f, JSON.stringify(bars));
  return bars;
}

// ── 規則 ──
// v1：目前當沖頁 ④ 的隔日衝規則；v2：規劃文件的新版
const RULES = {
  v1: { label: 'v1（現行）：漲 3～9.5%、收在高點 1% 內', min: 0.03, max: 0.095, vol: 0, ratio: 0, noPrevLimit: false, noBreakOpenLow: false, idx: false },
  v2: { label: 'v2（規劃）：漲 3～8%、高點 1% 內、量 ≥ 2,000 張且 ≥ 5 日均量 2 倍、排除昨漲停、沒破開盤低、加權 1 小時非空', min: 0.03, max: 0.08, vol: 2000, ratio: 2, noPrevLimit: true, noBreakOpenLow: true, idx: true },
  v2a: { label: 'v2 但不看加權 1 小時', min: 0.03, max: 0.08, vol: 2000, ratio: 2, noPrevLimit: true, noBreakOpenLow: true, idx: false },
  v2b: { label: 'v2 但不看「沒破開盤低」', min: 0.03, max: 0.08, vol: 2000, ratio: 2, noPrevLimit: true, noBreakOpenLow: false, idx: true },
};
const EXITS = {
  A: '規則出場：隔天開盤跌破昨收 −2% 或昨日均價就出；+2% 賣一半、+3% 再賣一半；9:30 前全出',
  B: '隔天開盤價全賣',
  C: '隔天 9:30 全賣',
  D: '隔天收盤全賣',
};

function exitTrade(kind, entry, stopLv, nb, nextDay) {
  if (kind === 'D') return [{ px: nextDay.c, w: 1 }];
  if (!nb.length) return null;
  const open = nb[0].o;
  if (kind === 'B') return [{ px: open, w: 1 }];
  const early = nb.filter(b => minOf(b.t) < 570);   // 9:00～9:29
  if (!early.length) return null;
  if (kind === 'C') return [{ px: early[early.length - 1].c, w: 1 }];
  // A
  const legs = [];
  let rem = 1;
  if (open <= stopLv) return [{ px: open, w: 1 }];
  const t2 = entry * 1.02, t3 = entry * 1.03;
  let hit2 = false;
  for (const b of early) {
    if (b.l <= stopLv) { legs.push({ px: Math.min(stopLv, b.o), w: rem }); rem = 0; break; }   // 保守：同一根先算停損
    if (!hit2 && b.h >= t2) { legs.push({ px: Math.max(t2, b.o), w: 0.5 }); rem = 0.5; hit2 = true; }
    if (hit2 && b.h >= t3) { legs.push({ px: Math.max(t3, b.o), w: rem }); rem = 0; break; }
  }
  if (rem > 0) legs.push({ px: early[early.length - 1].c, w: rem });
  return legs;
}

function stats(trades, key) {
  const r = trades.map(t => t.ret[key]);
  const n = r.length;
  if (!n) return { n: 0 };
  const wins = r.filter(x => x > 0), loss = r.filter(x => x <= 0);
  const gw = wins.reduce((a, b) => a + b, 0), gl = -loss.reduce((a, b) => a + b, 0);
  let streak = 0, maxStreak = 0;
  for (const x of r) { streak = x <= 0 ? streak + 1 : 0; maxStreak = Math.max(maxStreak, streak); }
  const sorted = [...r].sort((a, b) => a - b);
  return { n, med: sorted[Math.floor(n / 2)], win: wins.length / n, avg: r.reduce((a, b) => a + b, 0) / n, avgWin: wins.length ? gw / wins.length : 0, avgLoss: loss.length ? -gl / loss.length : 0, pf: gl ? gw / gl : Infinity, maxStreak };
}
const pct = x => (x * 100).toFixed(2) + '%';

(async () => {
  if (!KEY) { console.log('沒有 FUGLE_KEY，無法抓 5 分 K'); process.exit(1); }
  const uni = await universe();
  console.log('選股池', uni.length);

  // 加權 1 小時：13:00 前最後一根已收的 1 小時 K（12:00 那根）的多空
  const tx60 = await yahoo('^TWII', '60m', '730d');
  const atr = TT.sma(TT.atr(tx60, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(tx60.map(b => b.h), 10), sl = TT.sma(tx60.map(b => b.l), 10);
  const idxTrend = {};
  let tr = 0;
  for (let i = 1; i < tx60.length; i++) {
    const up = atr[i] != null && sh[i] != null ? sh[i] + atr[i] : null, upP = atr[i - 1] != null && sh[i - 1] != null ? sh[i - 1] + atr[i - 1] : null;
    const dn = atr[i] != null && sl[i] != null ? sl[i] - atr[i] : null, dnP = atr[i - 1] != null && sl[i - 1] != null ? sl[i - 1] - atr[i - 1] : null;
    const c = tx60[i].c, pc = tx60[i - 1].c;
    if (up != null && upP != null && c > up && pc <= upP) tr = 1;
    else if (dn != null && dnP != null && c < dn && pc >= dnP) tr = -1;
    if (minOf(tx60[i].t) <= 12 * 60) idxTrend[dayOf(tx60[i].t)] = tr;   // 12:00 那根收完（13:00）時的狀態
  }

  // 日 K
  const daily = {};
  for (const s of uni) {
    try { daily[s.code] = await yahoo(s.yf, '1d', '2y'); } catch (e) { /* 略過 */ }
    await sleep(120);
  }
  const allDays = [...new Set(Object.values(daily).flatMap(b => b.map(x => x.t)))].sort((a, b) => a - b);
  const testDays = allDays.slice(-251, -1);   // 最後一天沒有「隔天」，不算
  const start = testDays[0];
  console.log('測試期間', ymd(start), '～', ymd(testDays[testDays.length - 1]));

  // 先用日 K 找出可能的候選（最寬的條件），再抓這些股票的 5 分 K
  const cands = [];   // {code, name, day, i, ...}
  for (const s of uni) {
    const b = daily[s.code];
    if (!b || b.length < 30) continue;
    for (let i = 6; i < b.length - 1; i++) {
      if (b[i].t < start) continue;
      const pc = b[i - 1].c, chg = b[i].c / pc - 1;
      if (chg < 0.03 || chg >= 0.095 || b[i].c < b[i].h * 0.99) continue;
      const avg5 = b.slice(i - 5, i).reduce((a, x) => a + x.v, 0) / 5;
      cands.push({ code: s.code, name: s.name, mkt: s.mkt, day: b[i].t, chg, lots: b[i].v / 1000, ratio: avg5 ? b[i].v / avg5 : 0,
        prevLimit: pc / b[i - 2].c - 1 >= 0.095, entry: b[i].c, typ: (b[i].h + b[i].l + b[i].c) / 3, next: b[i + 1] });
    }
  }
  console.log('寬條件候選', cands.length);

  // 每天只取量比最高的前 3 名（實際推播也只推前 3）→ 只對這些抓 5 分 K
  const pick = (rule) => {
    const byDay = {};
    for (const c of cands) {
      if (c.chg < rule.min || c.chg >= rule.max || c.lots < rule.vol || c.ratio < rule.ratio) continue;
      if (rule.noPrevLimit && c.prevLimit) continue;
      if (rule.idx && idxTrend[c.day] === -1) continue;
      (byDay[c.day] = byDay[c.day] || []).push(c);
    }
    return byDay;
  };
  const need = new Map();
  for (const rule of Object.values(RULES)) {
    const byDay = pick(rule);
    for (const list of Object.values(byDay)) list.sort((a, b) => b.ratio - a.ratio).slice(0, 6).forEach(c => {
      const r = need.get(c.code) || { from: c.day, to: c.next.t };
      r.from = Math.min(r.from, c.day); r.to = Math.max(r.to, c.next.t);
      need.set(c.code, r);
    });
  }
  console.log('要抓 5 分 K 的股票', need.size);
  const m5 = {};
  for (const [code, r] of need) m5[code] = await fugle5(code, r.from, r.to);

  const barsOn = (code, day) => (m5[code] || []).filter(b => dayOf(b.t) === day);
  const results = {};
  for (const [rk, rule] of Object.entries(RULES)) {
    const byDay = pick(rule);
    const trades = [];
    let missing = 0, mismatch = 0;
    for (const day of Object.keys(byDay).map(Number).sort((a, b) => a - b)) {
      let list = byDay[day].sort((a, b) => b.ratio - a.ratio);
      if (rule.noBreakOpenLow) {
        list = list.filter(c => {
          const d = barsOn(c.code, day);
          if (!d.length) return true;   // 沒有 5 分 K 時不過濾
          return Math.min(...d.slice(1).map(b => b.l)) >= d[0].l;
        });
      }
      for (const c of list.slice(0, 3)) {
        const nb = barsOn(c.code, c.next.t), db = barsOn(c.code, day);
        // 進出場價一律用富果的原始成交價（Yahoo 日 K 會因除權、減資回頭調整，價格對不上）
        if (!db.length || !nb.length) { missing++; continue; }
        const entry = db[db.length - 1].c;
        if (Math.abs(entry / c.entry - 1) > 0.03) { mismatch++; continue; }
        const stopLv = Math.max(entry * 0.98, c.typ * entry / c.entry);
        const nextDay = { c: nb[nb.length - 1].c };
        const ret = {};
        let ok = true;
        for (const ek of Object.keys(EXITS)) {
          const legs = exitTrade(ek, entry, stopLv, nb, nextDay);
          if (!legs) { ok = false; break; }
          for (const [ck, co] of Object.entries(COSTS)) ret[ek + '_' + ck] = net(entry, legs, co.fee);
        }
        if (!ok) { missing++; continue; }
        // 隔天報酬超過 ±10.5%（漲跌停）一定是資料錯誤，例如除權或減資當天
        if (Object.values(ret).some(x => Math.abs(x) > 0.105)) { mismatch++; continue; }
        trades.push({ code: c.code, name: c.name, day: ymd(day), chg: c.chg, ratio: c.ratio, entry, ret });
      }
    }
    const half = trades.length ? trades[Math.floor(trades.length / 2)].day : '';
    const res = { label: rule.label, trades: trades.length, missing, mismatch, splitAt: half, exits: {} };
    for (const ek of Object.keys(EXITS)) for (const ck of Object.keys(COSTS)) {
      const k = ek + '_' + ck;
      res.exits[k] = { all: stats(trades, k), h1: stats(trades.filter(t => t.day < half), k), h2: stats(trades.filter(t => t.day >= half), k) };
    }
    // 每月
    const months = {};
    for (const t of trades) (months[t.day.slice(0, 7)] = months[t.day.slice(0, 7)] || []).push(t);
    res.months = Object.fromEntries(Object.entries(months).map(([m, ts]) => [m, stats(ts, 'A_full')]));
    res.sample = trades.slice(-15);
    results[rk] = res;
  }

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generated: new Date().toISOString(), universe: uni.length, period: [ymd(start), ymd(testDays[testDays.length - 1])], results }, null, 1));

  // 報告
  const L = [];
  L.push(`# 隔日沖回測結果（${ymd(start)} ～ ${ymd(testDays[testDays.length - 1])}）`, '');
  L.push(`選股池 ${uni.length} 檔（今天成交量 ≥ 500 張）。每天最多取量比最高的 3 檔，收盤價買進，隔天出場。`, '');
  L.push('出場方式：', ...Object.entries(EXITS).map(([k, v]) => `- ${k}：${v}`), '');
  for (const [rk, r] of Object.entries(results)) {
    L.push(`## ${rk}：${r.label}`, '', `交易 ${r.trades} 筆（缺 5 分 K 跳過 ${r.missing} 筆、價格對不上（除權／減資）跳過 ${r.mismatch} 筆），前後半分界 ${r.splitAt}`, '');
    L.push('| 出場 | 成本 | 筆數 | 勝率 | 每筆平均 | 中位數 | 平均賺 | 平均賠 | 獲利因子 | 最多連賠 | 前半每筆 | 後半每筆 |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const ek of Object.keys(EXITS)) for (const [ck, co] of Object.entries(COSTS)) {
      const e = r.exits[ek + '_' + ck], a = e.all;
      if (!a.n) continue;
      L.push(`| ${ek} | ${co.label} | ${a.n} | ${pct(a.win)} | ${pct(a.avg)} | ${pct(a.med)} | ${pct(a.avgWin)} | ${pct(a.avgLoss)} | ${a.pf === Infinity ? '∞' : a.pf.toFixed(2)} | ${a.maxStreak} | ${e.h1.n ? pct(e.h1.avg) : '-'} | ${e.h2.n ? pct(e.h2.avg) : '-'} |`);
    }
    L.push('', '每月（出場 A、手續費原價）：', '', '| 月份 | 筆數 | 勝率 | 每筆平均 |', '|---|---|---|---|');
    for (const [m, s] of Object.entries(r.months)) L.push(`| ${m} | ${s.n} | ${pct(s.win)} | ${pct(s.avg)} |`);
    L.push('');
  }
  fs.writeFileSync(path.join(OUT, 'report.md'), L.join('\n'));
  console.log(L.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
