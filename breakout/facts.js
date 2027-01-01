/* 體質和新聞的資料來源：本益比（證交所、櫃買）、月營收（公開資訊觀測站）、個股新聞（Yahoo 股市、Google 新聞的 RSS）。抓不到就留空，不猜 */
'use strict';
const { viaProxy } = require('../swing/scan.js');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms)), num = s => { const t = String(s == null ? '' : s).replace(/[,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };

// 說明用的資料不是必要的：最多等 45 秒，拿不到就留空，不要拖住記帳
const quick = (u, ms = 45000) => { let t; return Promise.race([viaProxy(u), new Promise((_, no) => { t = setTimeout(() => no(new Error('等太久')), ms); })]).finally(() => clearTimeout(t)); };
async function peTable() {
  const out = {};
  for (const [u, c, p] of [['https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL', 'Code', 'PEratio'], ['https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis', 'SecuritiesCompanyCode', 'PriceEarningRatio']])
    try { for (const r of await quick(u)) out[String(r[c]).trim()] = num(r[p]) > 0 ? num(r[p]) : 0; } catch (e) { console.log('本益比抓不到', c); }
  return out;
}
// 跟回測一樣：每月 10 日起才算知道上個月的營收
function revMonths(day) { let [y, m, d] = day.split('-').map(Number); m -= d >= 10 ? 1 : 2; const L = []; for (let k = 0; k < 3; k++) { let mm = m - k, yy = y; while (mm < 1) { mm += 12; yy--; } L.push(`${yy}-${String(mm).padStart(2, '0')}`); } return L; }
function parseRev(html) {
  const o = {};
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    const c = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)(?=<\/?t[dhr][\s>]|<\/table|$)/gi)].map(x => x[1].replace(/<[^>]+>/g, '').replace(/\s+|&nbsp;/g, ''));
    if (c.length >= 7 && /^\d{4}$/.test(c[0]) && num(c[2]) != null) o[c[0]] = [num(c[2]), num(c[4])];      // 當月、去年同月（千元）
  }
  return o;
}
async function revenue(months) {
  const R = {};
  for (const ym of months) {
    const [y, m] = ym.split('-').map(Number); R[ym] = {};
    for (const mk of ['sii', 'otc']) for (const k of [0, 1])
      try {
        const r = await fetch(`https://mopsov.twse.com.tw/nas/t21/${mk}/t21sc03_${y - 1911}_${m}_${k}.html`, { headers: UA, signal: AbortSignal.timeout(30000) });
        if (r.ok) Object.assign(R[ym], parseRev(new TextDecoder('big5').decode(await r.arrayBuffer())));
        else console.log('營收', ym, mk, k, r.status);
        await sleep(1200);
      } catch (e) { console.log('營收抓不到', ym, mk, k); }
  }
  return R;
}
function yoy3(R, months, code) {
  let a = 0, b = 0;
  for (const m of months) { const x = (R[m] || {})[code]; if (!x || x[1] == null) return undefined; a += x[0]; b += x[1]; }
  return b > 0 ? Math.round((a / b - 1) * 1000) / 10 : undefined;
}

const ent = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
// 只留標題有寫到股名、突破日前 14 天到當天的
function parseNews(xml, name, day) {
  const to = Date.parse(day + 'T23:59:59+08:00'), key = name.replace(/[-*].*$/, '');
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => { const g = t => ent((m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || ''); return { t: g('title').slice(0, 80), u: g('link'), at: Date.parse(g('pubDate')) }; })
    .filter(x => x.t.includes(key) && !/股價走勢|即時報價|爆料同學會/.test(x.t) && /^https:\/\//.test(x.u) && x.at <= to && x.at > to - 15 * 864e5).sort((a, b) => b.at - a.at).slice(0, 3).map(x => ({ t: x.t, u: x.u, d: new Date(x.at + 8 * 3600e3).toISOString().slice(0, 10) }));
}
async function news(o) {
  const src = [`https://tw.stock.yahoo.com/rss?s=${o.code}.${o.mkt === 'otc' ? 'TWO' : 'TW'}`, `https://news.google.com/rss/search?q=${encodeURIComponent(`"${o.name.replace(/[-*].*$/, '')}" 股票 when:14d`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`];
  const got = await Promise.all(src.map(async u => { try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000) }); return r.ok ? parseNews(await r.text(), o.name, o.date) : null; } catch (e) { return null; } }));
  console.log('新聞', o.code, got.map(x => (x ? x.length : '抓不到')).join('／'));
  if (got.every(x => !x)) throw new Error('兩個來源都抓不到');
  return got.flatMap(x => x || []).filter((x, k, L) => L.findIndex(y => y.t.slice(0, 12) === x.t.slice(0, 12)) === k).sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 3);
}

// 官方產業別（代號 → 產業名）。抓不到就用 industry.json（2026-12-31 存的官方分類）
const INDUSTRY = { '01': '水泥', '02': '食品', '03': '塑膠', '04': '紡織', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷', '09': '造紙', 10: '鋼鐵', 11: '橡膠', 12: '汽車', 14: '建材營造', 15: '航運', 16: '觀光餐旅', 17: '金融保險', 18: '貿易百貨', 21: '化學', 22: '生技醫療', 23: '油電燃氣', 24: '半導體', 25: '電腦及週邊', 26: '光電', 27: '通信網路', 28: '電子零組件', 29: '電子通路', 30: '資訊服務', 31: '其他電子', 32: '文化創意', 33: '農業科技', 34: '電子商務', 35: '綠能環保', 36: '數位雲端', 37: '運動休閒', 38: '居家生活' };
async function industries() {
  const out = {};
  for (const [u, c, k] of [['https://openapi.twse.com.tw/v1/opendata/t187ap03_L', '公司代號', '產業別'], ['https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', 'SecuritiesCompanyCode', 'SecuritiesIndustryCode']]) {
    let n = 0;
    try { for (const r of await quick(u, 240000)) { const v = INDUSTRY[String(r[k]).trim().padStart(2, '0')]; if (v) { out[String(r[c]).trim()] = v; n++; } } } catch (e) { /* 下面會印 */ }
    console.log('產業別', c, n, '檔'); if (n < 500) return null;      // 兩邊都要完整才用，不跟舊分類混著比
  }
  return out;
}
module.exports = { industries, peTable, revMonths, parseRev, revenue, yoy3, parseNews, news };
