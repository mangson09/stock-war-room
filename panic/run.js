/*
 * 恐慌反彈買點：每個交易日收盤後檢查一次（.github/workflows/panic-rebound.yml）
 * ------------------------------------------------------------
 *   1. 抓全部上市櫃普通股和加權指數的 Yahoo 日線
 *   2. 找出「今天」四個條件都到齊的股票（規則在 rules.js）
 *   3. 有才發一則通知；沒有就什麼都不發
 * 目前是草稿：PUSH 不是 1 就只把內容印出來，不會送出任何東西。這裡沒有持股、成本或資金，也不會下單。
 * 資料不齊就停下來並回報失敗，不會拿殘缺的資料說「今天沒有」。
 *
 * 環境變數：PUSH=1 才送出；BOT_TOKEN、CHAT_ID（送 Telegram 用）；STATE（記錄送過哪些的檔案）
 */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./rules.js'), { message } = require('./message.js');
const { yahooDaily, viaProxy, pool } = require('../swing/scan.js');
const TW = 8 * 3600e3, MIN = { tse: 700, otc: 600 };
const hm = now => new Date(now + TW).toISOString().slice(11, 16);
const limit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('逾時')), ms); })]).finally(() => clearTimeout(t)); };
async function again(fn, n = 3) { for (let k = 1; ; k++) try { return await limit(fn(), 60e3); } catch (e) { if (k >= n) throw e; } }

async function listed() {
  const get = async (m, url, code, name) => {
    const L = (await again(() => viaProxy(url))).map(r => ({ code: String(r[code] || '').trim(), name: String(r[name] || '').trim(), mkt: m })).filter(r => /^[1-9]\d{3}$/.test(r.code));
    if (L.length < MIN[m]) throw new Error(`${m} 名單只有 ${L.length} 檔，不完整`);
    return L;
  };
  return [...await get('tse', 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', 'Code', 'Name'),
    ...await get('otc', 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', 'SecuritiesCompanyCode', 'CompanyName')];
}

/* 不碰網路的部分。stocks = [{ code, name, bars }]，M = 加權指數日線，asked = 名單上有幾檔 */
function check(stocks, M, asked, now) {
  const t = hm(now), today = R.ymd(now);
  if (t >= '08:50' && t < '14:30') throw new Error('盤中不檢查，日線還沒收完');
  if (asked - stocks.length > asked * 0.02) throw new Error(`名單 ${asked} 檔只抓到 ${stocks.length} 檔，資料不齊`);
  const cnt = {}; for (const s of stocks) { const b = s.bars[s.bars.length - 1]; if (b) cnt[R.ymd(b.t)] = (cnt[R.ymd(b.t)] || 0) + 1; }
  const day = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];      // 最近的交易日：多數股票最後一根日線的日期
  if (!day || cnt[day] < stocks.length * 0.9) throw new Error('多數股票的最新日期不一致，日線還沒更新完');
  if (day > today) throw new Error('日線日期比今天還晚，資料有問題');
  if (!M.length || R.ymd(M[M.length - 1].t) !== day) throw new Error(`加權指數沒有 ${day} 的日線`);
  // 只看前 200 名大的股票：昨天在榜上、今天卻沒有日線的，超過 5 檔就當資料不齊（少數可能是停牌）
  const from = R.ymd(now - 200 * 86400e3), top = R.topSets(stocks, from), days = [...top.keys()].sort().filter(d => d <= day), prev = top.get(days[days.length - 2]) || new Set();
  const gone = stocks.filter(s => prev.has(s.code) && (!s.bars.length || R.ymd(s.bars[s.bars.length - 1].t) !== day)).length;
  if (gone > 5) throw new Error(`前 200 名有 ${gone} 檔沒有 ${day} 的日線，資料不齊`);
  const mkt = R.marketDrop(M), all = [];
  for (const s of stocks) for (const g of R.signals(s.code, s.bars, mkt, top, from)) { const b = s.bars.slice(-R.RULE.volDays); all.push({ ...g, name: s.name, val: b.reduce((a, x) => a + x.val, 0) / b.length }); }
  all.sort((a, b) => b.val - a.val);
  return { day, mkt: mkt.get(day), hits: all.filter(g => g.state === 'buy' && g.buyDay === day), waiting: all.filter(g => g.state === 'waiting') };
}

async function telegram(text) {
  let r;
  try { r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: process.env.CHAT_ID, text, disable_web_page_preview: true }), signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw new Error('Telegram 連線失敗，不確定有沒有送到'); }      // 不印原本的錯誤，免得把密碼帶進公開紀錄
  if (!r.ok) throw new Error('Telegram 傳送失敗：HTTP ' + r.status);
}
// 送過的不重送：回傳還沒送過的
function unsent(hits, file) {
  let S = []; if (file && fs.existsSync(file)) S = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { S, L: hits.filter(g => !S.includes(`${g.code} ${g.buyDay}`)) };
}

async function main() {
  const list = await listed(), got = [];
  await pool(list, 10, async s => { try { const b = await again(() => yahooDaily(s.code + (s.mkt === 'tse' ? '.TW' : '.TWO'))); got.push({ ...s, bars: b }); } catch (e) { /* 下面用檔數檢查 */ } });
  const M = await again(() => yahooDaily('^TWII'));
  const r = check(got, M, list.length, Date.now());
  console.log(`檢查日 ${r.day}，${got.length}/${list.length} 檔，大盤比 60 日最高點 ${r.mkt.toFixed(1)}%，四個條件到齊 ${r.hits.length} 檔，還在等轉強 ${r.waiting.length} 檔${r.waiting.length ? '：' + r.waiting.map(g => `${g.name} ${g.code}（要收盤站上 ${+g.high.toFixed(2)}）`).join('、') : ''}`);
  const file = process.env.STATE || '', { S, L } = unsent(r.hits, file), text = message(L);
  if (!text) return console.log('今天沒有新的買點，不通知');
  console.log('\n' + text + '\n');
  if (process.env.PUSH !== '1') return console.log('草稿模式：只印出來，沒有送出');
  if (!process.env.BOT_TOKEN || !process.env.CHAT_ID) throw new Error('沒有設定 Telegram 密碼，送不出去');
  await telegram(text);
  if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([...S, ...L.map(g => `${g.code} ${g.buyDay}`)].slice(-500))); }
  console.log('已送出');
}
if (require.main === module) main().catch(e => { console.error('檢查失敗：' + (e && e.message)); process.exit(1); });
module.exports = { check, unsent };
