/*
 * 突破拉回單：每個交易日收盤後由 GitHub Actions 執行（.github/workflows/breakout.yml）
 * ------------------------------------------------------------
 *   1. 抓全部上市櫃普通股的 Yahoo 日線、證交所的加權含息報酬指數
 *   2. 把還沒處理過的交易日逐日掃過：大盤過關就開買單，沒過關只記在觀察組。價位定了就不再改
 *   3. 重算還沒結束的單（等成交、抱著的），結束的就定案不動
 *   4. 存成 DATA 資料夾的 breakout.json（網頁讀這個檔）
 * 只是紙上記帳：不下單、不推播、不碰 Worker，也沒有持股、成本或資金。
 *
 * 環境變數：DATA（資料夾）、LISTS（每日前三名存檔的官方名單，官方網站連不上時備用）、DEMO_DAYS（測試用：假裝從 N 個交易日前就開始）
 */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./rules.js');
const { yahooDaily, viaProxy, pool } = require('../swing/scan.js');
const { listOf } = require('../picks/run.js');
const CX = require('./context.js'), F = require('./facts.js');
const IND = Object.fromEntries(Object.entries(require('./industry.json')).flatMap(([k, v]) => v.split(' ').map(c => [c, k])));
const { ymd, DAY } = R;

const DATA = process.env.DATA || path.join(__dirname, 'output'), LISTS = process.env.LISTS || path.join(DATA, 'market');
const DEMO = parseInt(process.env.DEMO_DAYS, 10) || 0, TW = 8 * 3600e3;
const at = (d, hm) => Date.parse(`${d}T${hm}:00+08:00`), OPEN = ['wait', 'open'];

async function listed(now) {
  const get = {
    tse: async () => (await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL')).map(r => ({ code: r.Code, name: r.Name, mkt: 'tse' })),
    otc: async () => (await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes')).map(r => ({ code: r.SecuritiesCompanyCode, name: r.CompanyName, mkt: 'otc' })),
  };
  return (await Promise.all(['tse', 'otc'].map(m => listOf(m, get[m], LISTS, now)))).flat().map(({ code, name, mkt }) => ({ code, name, mkt }));
}

const roc = s => { const m = /^(\d{3})\D?(\d\d)\D?(\d\d)$/.exec(String(s).trim()); return m ? `${+m[1] + 1911}-${m[2]}-${m[3]}` : null; };
// 加權含息報酬指數，一個月一頁。已經存過的月份不再抓；抓不到就缺著，缺了大盤開關就是「不知道」，不會當成過關
async function totalReturn(tr, days) {
  const months = [...new Set(days.filter(d => !(tr[d] > 0)).map(d => d.slice(0, 7)))];
  for (const m of months) {
    try {
      const j = await viaProxy(`https://www.twse.com.tw/rwd/zh/TAIEX/MFI94U?response=json&date=${m.replace('-', '')}01`);
      for (const [d, v] of j.data || []) { const x = parseFloat(String(v).replace(/,/g, '')); if (roc(d) && x > 0) tr[roc(d)] = x; }
    } catch (e) { console.log('含息指數抓不到', m); }
    await new Promise(r => setTimeout(r, 1200));
  }
  const from = days[0];
  for (const d of Object.keys(tr)) if (d < from) delete tr[d];
  return tr;
}
// 平日休市日。官方表也列「開始交易日」「最後交易日」，那幾天有開盤，要拿掉
function holidaysOf(rows) {
  return [...new Set(rows.filter(r => !/開始交易|最後交易/.test(`${r.Name || ''}${r.Description || ''}`)).map(r => roc(r.Date)).filter(d => d && ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())))].sort();
}

// 突破那天之後第 n 個交易日是哪一天：過去的看實際日曆，未來的用平日扣掉已知休市日
function nthDay(cal, i0, n, holidays) {
  if (i0 + n < cal.length) return ymd(cal[i0 + n]);
  let t = cal[cal.length - 1], left = i0 + n - cal.length + 1;
  while (left > 0) { t += DAY; if (![0, 6].includes(new Date(t + TW).getUTCDay()) && !holidays.includes(ymd(t))) left--; }
  return ymd(t);
}

const calOf = (stocks, now, keep) => {
  const today = ymd(now), closed = t => ymd(t) < today || (ymd(t) === today && now >= at(today, '14:00')), cnt = new Map();
  for (const { bars } of stocks) for (const b of bars.slice(-keep)) if (b.val > 0 && closed(b.t)) cnt.set(b.t, (cnt.get(b.t) || 0) + 1);
  return { cnt, cal: [...cnt].filter(([, n]) => n >= stocks.length * 0.5).map(([t]) => t).sort((a, b) => a - b) };
};
const KEEP = 420;      // 往回看幾根：250 天新高＋最長的單（掛 10 天、抱 60 天）＋緩衝

/*
 * 掃描＋記帳（不碰網路，方便測試）
 * db = 目前的紀錄；stocks = [{ s, bars }]；M = 加權指數日線；tr = 含息指數；now = 現在時間
 */
function update(db, stocks, M, tr, now, { demo = 0, holidays = [], facts = null, ind = IND } = {}) {
  const { cnt, cal } = calOf(stocks, now, KEEP + demo), names = cal.map(ymd), last = cal[cal.length - 1], idx = new Map(M.map(b => [b.t, b.raw]));
  const nextOpen = t => { let x = t; do x += DAY; while ([0, 6].includes(new Date(x + TW).getUTCDay()) || holidays.includes(ymd(x))); return x + 9 * 3600e3; };
  if (!db) db = { version: R.VERSION, rule: R.RULE, start: demo ? names[cal.length - demo] : now < nextOpen(last) ? ymd(last) : ymd(now), days: [], orders: [] };
  if (db.version !== R.VERSION) throw new Error(`規則版本不同（紀錄 ${db.version}、程式 ${R.VERSION}）：請把舊紀錄改名保存，再重新累積`);
  const A = new Map(stocks.map(({ s, bars }) => [s.code, { s, bars, a: R.align(bars, cal) }]));

  const settle = o => {
    if (o.track && !OPEN.includes(o.track.status)) return;      // 已定案，不再動
    const x = A.get(o.code), i0 = names.indexOf(o.date);
    if (!x || i0 < 0) { console.log(o.code, '這次抓不到日線，沿用上次的結果'); return; }
    o.track = R.track(o, x.a, i0, x.bars);
    if (o.track.status === 'nofill') o.track.endDate = names[i0 + R.RULE.wait];
    if (o.track.status === 'wait') o.until = nthDay(cal, i0, R.RULE.wait, holidays);
    if (o.track.status === 'open') o.until = nthDay(cal, names.indexOf(o.track.entryDate), R.RULE.hold - 1, holidays);
  };
  // 同一檔前一張單還沒結束，就不再開新的（跟回測一樣，結束當天可以再開）
  const busy = (code, d, gated) => db.orders.some(o => o.code === code && (!gated || o.gate) && o.track && (OPEN.includes(o.track.status) || (o.track.exitDate || o.track.endDate || '') > d));

  db.orders.forEach(settle);
  const have = db.days.length ? db.days[db.days.length - 1].date : '';
  for (let i = 0; i < cal.length; i++) {
    const t = cal[i], d = names[i];
    if (d < db.start || d <= have) continue;
    const g = R.gate(tr, names.slice(0, i + 1)), ok = cnt.get(t) >= stocks.length * 0.8 && g && idx.has(t);
    if (!ok) {
      const why = !g ? '還沒有含息指數，不知道大盤過不過關' : `資料還不齊（${cnt.get(t)}/${stocks.length}）`;
      if (i < cal.length - 3) { db.days.push({ date: d, skipped: true, why }); console.log(d, why, '過了三天還是這樣，這天跳過'); continue; }
      console.log(d, why, '這次先不算'); db.pending = { date: d, why }; break;
    }
    delete db.pending;
    const late = !demo && now >= nextOpen(t), L = [];
    let mk = null;      // 有訊號才需要算同類股
    for (const { s, bars, a } of A.values()) {
      const sig = R.signal(a, i);
      if (!sig || busy(s.code, d, g.on)) continue;
      const o = R.order(s, a.b[i], sig, g.on);
      if (!o) continue;
      if (late) o.late = true;
      mk = mk || CX.market([...A.values()].map(x => ({ code: x.s.code, a: x.a })), i, ind, R.inPool);
      // 起漲原因：只是標示，不影響價位和記帳。開單時就存下來，之後不改
      o.why = { hot: CX.heat(a, i), vp: CX.volPrice(a, i), qu: CX.quality(facts && facts(s.code, d)), pe: CX.peers(mk, s.code, ind) };
      L.push(o);
    }
    L.sort((p, q) => q.volX - p.volX || (p.code < q.code ? -1 : 1));
    db.orders.push(...L); L.forEach(settle);
    const close = idx.get(t);
    db.days.push({ date: d, made: new Date(now).toISOString(), ...(late ? { late } : {}), n: L.length, market: { ...g, close: Math.round(close * 100) / 100, need: Math.ceil(close * g.ma / g.tr) } });
    console.log(d, g.on ? '大盤過關' : '大盤沒過關，只觀察', `${L.length} 檔`, L.slice(0, 5).map(o => o.code + o.name).join('、'));
  }
  db.updated = new Date(now).toISOString(); db.lastDate = ymd(last); db.holidays = holidays; db.tr = tr;
  return db;
}

// 一筆一行：git 看得出哪一筆改過，檔案也小
const dump = db => { const { days, orders, ...x } = db, L = a => a.map(o => ' ' + JSON.stringify(o)).join(',\n'); return `{\n${Object.entries(x).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(',\n')},\n"days":[\n${L(days)}\n],\n"orders":[\n${L(orders)}\n]\n}\n`; };

async function main() {
  const file = path.join(DATA, 'breakout.json'), now = Date.now();
  fs.mkdirSync(DATA, { recursive: true });
  let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const codes = new Map((await listed(now)).map(r => [r.code, r]));
  if (db) for (const o of db.orders) if (!codes.has(o.code) && OPEN.includes((o.track || {}).status)) codes.set(o.code, { code: o.code, name: o.name, mkt: o.mkt });
  const M = await yahooDaily('^TWII');
  let fail = 0;
  const got = (await pool([...codes.values()], 8, async s => {
    try { return { s, bars: await yahooDaily(s.code + (s.mkt === 'otc' ? '.TWO' : '.TW')) }; } catch (e) { fail++; return null; }
  })).filter(x => x && x.bars.length);
  console.log(`名單 ${codes.size} 檔，抓不到 ${fail} 檔`);
  if (fail > codes.size * 0.05) throw new Error('太多股票抓不到日線，這次不算（避免用殘缺的資料）');
  const days = calOf(got, now, KEEP + DEMO).cal.map(ymd).slice(-(R.RULE.maDays + 15 + DEMO)), tr = await totalReturn((db && db.tr) || {}, days);
  let holidays = (db && db.holidays) || [];
  try { const h = holidaysOf(await viaProxy('https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule')); if (h.length) holidays = [...new Set([...holidays.filter(d => d >= ymd(now - 7 * DAY)), ...h])].sort(); } catch (e) { console.log('休市日表抓不到，有效日先用平日算'); }
  // 體質資料：本益比每次抓，月營收一個月抓一次（存在 revenue.json，不給網頁讀）
  const rf = path.join(DATA, 'revenue.json'), months = F.revMonths(days[days.length - 1]), pe = await F.peTable();
  let rev = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, 'utf8')) : {};
  const miss = months.filter(m => Object.keys(rev[m] || {}).length < 1500);
  if (miss.length) { rev = { ...rev, ...await F.revenue(miss) }; for (const m of Object.keys(rev)) if (!months.includes(m)) delete rev[m]; fs.writeFileSync(rf, JSON.stringify(rev)); }
  // 產業別很少變，櫃買那邊又常要等好幾分鐘：30 天抓一次
  const nf = path.join(DATA, 'industry.json'), saved = fs.existsSync(nf) ? JSON.parse(fs.readFileSync(nf, 'utf8')) : null;
  let ind = saved && saved.map;
  if (!saved || now - Date.parse(saved.at) > 30 * DAY) { const m = await F.industries(); if (m && DEMO) console.log('IND_MAP ' + require('zlib').gzipSync(JSON.stringify(m)).toString('base64')); if (m) { ind = m; fs.writeFileSync(nf, JSON.stringify({ at: new Date(now).toISOString(), map: m })); } }
  ind = ind || IND;
  const facts = code => ({ pe: pe[code], yoy: F.yoy3(rev, months, code) });
  db = update(db, got, M, tr, now, { demo: DEMO, holidays, facts, ind });
  // 題材只附新聞標題、來源連結、日期，給人自己判斷
  let bad = 0;
  await pool(db.orders.filter(o => o.date === db.lastDate && !o.news), 3, async o => { try { o.news = await F.news(o); } catch (e) { bad++; } });
  if (bad) console.log('新聞抓不到', bad, '檔');
  fs.writeFileSync(file, dump(db));
  for (const g of [true, false]) { const s = R.stats(db.orders.filter(o => o.gate === g)); console.log(g ? '買單' : '觀察組', JSON.stringify(s)); }
}

if (require.main === module) main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
module.exports = { update, nthDay, holidaysOf, dump, KEEP };
