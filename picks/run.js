/*
 * 每日前三名：每個交易日收盤後由 GitHub Actions 執行（.github/workflows/daily-picks.yml）
 * ------------------------------------------------------------
 *   1. 抓全部上市櫃普通股的 Yahoo 日線
 *   2. 把還沒選過的交易日補選兩組前三名（規則在 rules.js），選出來之後就不再改
 *   3. 重算追蹤中的股票（還沒滿 5 天的），滿 5 天就定案
 *   4. 存成 DATA 資料夾的 picks.json（網頁讀這個檔），另存官方每日行情 market/日期.csv.gz（以後回測用）
 * 這裡只有公開的選股結果，沒有持股、成本或資金。不會下單，也不會推播。
 *
 * 環境變數：DATA（資料夾）、DEMO_DAYS（測試用：假裝從 N 個交易日前就開始選）
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const R = require('./rules.js');
const { yahooDaily, viaProxy, pool, num } = require('../swing/scan.js');
const { ymd } = R;

const DATA = process.env.DATA || path.join(__dirname, 'output');
const DEMO = parseInt(process.env.DEMO_DAYS, 10) || 0;
const TW = 8 * 3600e3;
const at = (d, hm) => Date.parse(`${d}T${hm}:00+08:00`);

// 上市櫃普通股名單＋當天官方行情。官方網站連不上或名單不完整時，改用最近一次存檔的名單（股票名單很少變，價格另外抓 Yahoo）。
// 兩邊都要有名單，少一邊就停（不然會用殘缺的名單選股，而且選了不能改）
const MIN = { tse: 700, otc: 600 }, NAME = { tse: '證交所', otc: '櫃買中心' };
const normal = L => L.map(r => ({ ...r, code: String(r.code || '').trim(), name: String(r.name || '').trim() })).filter(r => /^[1-9]\d{3}$/.test(r.code));

async function listed() {
  const roc = s => { s = String(s).replace(/\D/g, ''); return s.length === 7 ? `${+s.slice(0, 3) + 1911}-${s.slice(3, 5)}-${s.slice(5)}` : s; };
  const official = {
    tse: async () => (await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL')).map(r => ({ code: r.Code, name: r.Name, mkt: 'tse', date: roc(r.Date), o: num(r.OpeningPrice), h: num(r.HighestPrice), l: num(r.LowestPrice), c: num(r.ClosingPrice), v: num(r.TradeVolume), val: num(r.TradeValue) })),
    otc: async () => (await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes')).map(r => ({ code: r.SecuritiesCompanyCode, name: r.CompanyName, mkt: 'otc', date: roc(r.Date), o: num(r.Open), h: num(r.High), l: num(r.Low), c: num(r.Close), v: num(r.TradingShares), val: num(r.TransactionAmount) })),
  };
  return (await Promise.all(['tse', 'otc'].map(m => listOf(m, official[m], path.join(DATA, 'market'), Date.now())))).flat();
}

// 一個市場的名單：先問官方，不行就用 14 天內最近一次的存檔
async function listOf(m, official, dir, now) {
  let why;
  try {
    const L = normal(await official());
    if (L.length >= MIN[m]) return L;
    why = `只有 ${L.length} 檔`;
  } catch (e) { why = e.message; }
  const L = savedList(m, dir, now);
  if (!L) throw new Error(`${NAME[m]}名單拿不到（${why}），也沒有 14 天內的存檔，這次不選`);
  console.log(`${NAME[m]}名單拿不到（${why}），改用 ${L[0].date} 存檔的名單，共 ${L.length} 檔`);
  return L;
}
function savedList(m, dir, now) {
  if (!fs.existsSync(dir)) return null;
  const f = fs.readdirSync(dir).filter(x => /^\d{4}-\d\d-\d\d-(tse|otc)\.csv\.gz$/.test(x) && x.includes(`-${m}.`)).sort().pop();
  if (!f || now - at(f.slice(0, 10), '00:00') > 14 * R.DAY) return null;
  const L = zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString().split('\n').slice(1).map(x => {
    const [code, name, o, h, l, c, v, val] = x.split(',');
    return { code, name, mkt: m, date: f.slice(0, 10), o: num(o), h: num(h), l: num(l), c: num(c), v: num(v), val: num(val) };
  });
  return L.length >= MIN[m] ? L : null;
}

// 官方每日行情存檔（證交所、櫃買中心的開放資料）
function saveMarket(all) {
  const dir = path.join(DATA, 'market');
  fs.mkdirSync(dir, { recursive: true });
  for (const m of ['tse', 'otc']) {
    const L = all.filter(r => r.mkt === m), d = L[0].date;
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || L.some(r => r.date !== d)) { console.log(m, '官方行情日期不一致，不存檔', d); continue; }
    const f = path.join(dir, `${d}-${m}.csv.gz`);
    if (fs.existsSync(f)) continue;
    fs.writeFileSync(f, zlib.gzipSync(['code,name,open,high,low,close,volume_shares,value', ...L.map(r => [r.code, r.name.replace(/,/g, ''), r.o, r.h, r.l, r.c, r.v, r.val].join(','))].join('\n')));
  }
}

/*
 * 選股＋追蹤（不碰網路，方便測試）
 * db = 目前的紀錄；stocks = [{ s, bars }]；M = 加權指數日線；now = 現在時間
 */
function update(db, stocks, M, now, demo = 0) {
  const today = ymd(now), closed = t => ymd(t) < today || (ymd(t) === today && now >= at(today, '14:00'));
  // 交易日：至少一半的股票有日 K 的日子（Yahoo 的加權指數偶爾會少一天，不能只看它）
  const cnt = new Map();
  for (const { bars } of stocks) for (const b of bars.slice(-260)) if (closed(b.t)) cnt.set(b.t, (cnt.get(b.t) || 0) + 1);
  const cal = [...cnt].filter(([, n]) => n >= stocks.length * 0.5).map(([t]) => t).sort((a, b) => a - b);
  const mT = R.trends(M), idx = new Map(M.map((b, i) => [b.t, { o: b.o, c: b.c, raw: b.raw, trend: mT[i] }]));
  const last = cal[cal.length - 1];
  // 下一個交易日開盤（假日當平日算，只會標得比較嚴，不會漏標）
  const nextOpen = t => { let x = t + R.DAY; while ([0, 6].includes(new Date(x + TW).getUTCDay())) x += R.DAY; return x + 9 * 3600e3; };
  if (!db) db = { version: R.VERSION, rule: R.RULE, start: demo ? ymd(cal[cal.length - demo]) : now < nextOpen(last) ? ymd(last) : today, days: [] };
  if (db.version !== R.VERSION) throw new Error(`規則版本不同（紀錄 ${db.version}、程式 ${R.VERSION}）：請把舊紀錄改名保存，再重新累積`);

  const have = db.days.length ? db.days[db.days.length - 1].date : '';
  for (const t of cal) {
    const d = ymd(t);
    if (d < db.start || d <= have) continue;
    // 九成以上股票都有當天日 K 才選；不夠就先不選，等下一次排程
    if (cnt.get(t) < stocks.length * 0.9 || !idx.has(t)) {
      if (cal.indexOf(t) < cal.length - 3) { db.days.push({ date: d, skipped: true, picks: [] }); console.log(d, '過了三天資料還是不齊，這天跳過不選'); continue; }
      console.log(d, `資料還不齊（${cnt.get(t)}/${stocks.length}），這次先不選`); break;
    }
    const r = R.pick(stocks, t), m = idx.get(t);
    db.days.push({ date: d, made: new Date(now).toISOString(), late: now >= nextOpen(t), matched: r.matched, market: { close: Math.round(m.raw * 100) / 100, trend: m.trend }, picks: r.picks });
    for (const g of ['a', 'b']) console.log(d, R.GROUPS[g], `符合 ${r.matched[g]} 檔 →`, r.picks.filter(p => p.group === g).map(p => `${p.code} ${p.name}`).join('、') || '沒有');
  }
  const by = new Map(stocks.map(x => [x.s.code, x.bars]));
  for (const day of db.days) for (const p of day.picks) {
    if (p.track && ['done', 'nofill'].includes(p.track.status)) continue;     // 已定案，不再動
    const bars = by.get(p.code);
    if (bars) p.track = R.track(p, bars.filter(b => closed(b.t)), cal, idx);
    else { p.track = p.track || { status: 'wait', days: [] }; console.log(p.code, '這次抓不到日線，沿用上次的追蹤結果'); }
  }
  db.updated = new Date(now).toISOString();
  db.lastDate = ymd(last);
  return db;
}

async function main() {
  const file = path.join(DATA, 'picks.json');
  fs.mkdirSync(DATA, { recursive: true });
  let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const all = await listed(), codes = new Map(all.map(r => [r.code, { code: r.code, name: r.name, mkt: r.mkt }]));
  if (db) for (const d of db.days) for (const p of d.picks) if (!codes.has(p.code)) codes.set(p.code, { code: p.code, name: p.name, mkt: p.mkt });
  const M = await yahooDaily('^TWII');
  let fail = 0;
  const got = await pool([...codes.values()], 8, async s => {
    try { return { s, bars: await yahooDaily(s.code + (s.mkt === 'otc' ? '.TWO' : '.TW')) }; } catch (e) { fail++; return null; }
  });
  console.log(`名單 ${codes.size} 檔，抓不到 ${fail} 檔`);
  if (fail > codes.size * 0.05) throw new Error('太多股票抓不到日線，這次不選（避免用殘缺的資料選股）');
  db = update(db, got.filter(x => x && x.bars.length), M, Date.now(), DEMO);
  if (!DEMO) saveMarket(all);
  fs.writeFileSync(file, JSON.stringify(db, null, 1));
  for (const g of ['a', 'b']) {
    const s = R.stats(db.days.flatMap(d => d.picks).filter(p => p.group === g));
    console.log(`完成：${R.GROUPS[g]}，紀錄 ${db.days.length} 天，滿 5 天 ${s.n} 筆，第 5 天勝率 ${s.n ? s.days[4].win.toFixed(0) + '%' : '-'}`);
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { update, listOf };
