/*
 * 波段帳（高報酬版）每日收盤掃描 —— 由 GitHub Actions 每個交易日 14:45 左右自動執行
 * ------------------------------------------------------------
 * 規則（跟 2026-12-19 回測定案的「高報酬版」一樣，全部用日線、收盤判斷）：
 *   進場：① 個股日線 Target Trend 多 ② RSI(2) 收盤 < 25 ③ 加權指數日線 Target Trend 多
 *         ④ 個股 60 日漲幅 > 加權指數 60 日漲幅 → 隔天開盤買；同一天多檔時先買 60 日漲幅最強的
 *   選股池：當時 20 日平均成交值前 200 名 ＋ 回測用的 73 檔核心名單
 *   出場：停損線 = max(進場價 − 2.5×A, 進場後最高收盤 − 3×A)，A = 訊號日 ATR(14)，只往上不往下
 *         收盤 < 停損線就賣；持有滿 60 個交易日賣（停牌、整天沒成交的日子不算）；日線翻空「不」賣；不分批、不設固定停利
 *
 * 這支程式只負責「算」：
 *   1. 向你的 Worker 拿目前的波段持倉（要有 WAR_KEY 密碼）
 *   2. 抓全部候選股的 Yahoo 日線，算出買進名單、持倉的新停損線、處理帳的日線狀態
 *   3. 把結果送回 Worker（Worker 存起來給網頁看，並推播到 Telegram）
 * 總資金和股數不在這裡算（GitHub 的執行紀錄是公開的），由 Worker 和你的瀏覽器各自計算。
 *
 * 環境變數：WORKER_URL（預設你的 Worker）、WAR_KEY（GitHub Secrets）、OUT（選填：把結果另存成檔案，測試用）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const TT = require('../tt.js');
const { dayState, tradedOf, dayCount, beatJudge } = require('../states.js');      // 共用狀態表：一天算不算、心跳正不正常，都用同一份

const WORKER = (process.env.WORKER_URL || 'https://stock-proxy.mangshin.workers.dev').replace(/\/+$/, '');
const KEY = process.env.WAR_KEY || '';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const TW = 8 * 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dayOf = ms => { const d = new Date(ms + TW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TW; };
const ymd = ms => new Date(ms + TW).toISOString().slice(0, 10);
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return isFinite(v) ? v : null; };
const r2 = x => Math.round(x * 100) / 100;

// 規則參數（改這裡就好；網頁和 Worker 都直接用這裡送出去的數字）
const RULE = { rsiMax: 25, initAtr: 2.5, trailAtr: 3, maxDays: 60, slots: 8, capPct: 15, top: 200, limitPct: 3 }   // 2026-12-21 第九輪回測：昨收 +1% 常買不到，+3% 且 09:05 沒成交就刪單 ≈ 開盤直接買的績效;

// 回測用的 73 檔核心名單（大型、流動性好）
const CORE = ['2449', '2330', '2317', '2454', '2303', '2308', '2382', '2412', '2881', '2882', '2891', '2344', '2408', '3037', '2327', '2379', '3034', '2357', '2376', '3231', '2603', '1301', '2002', '2337', '6239', '3008', '2474', '2472', '2301', '2356', '3711', '2324', '1101',
  '6257', '2360', '3017', '2368', '2383', '3044', '2345', '2395', '4938', '2352', '2353', '2409', '3481', '2615', '2609', '2207', '1216', '1303', '1326', '2105', '2886', '2884', '2892', '2801', '9910', '2049', '2404', '3533', '2059', '3661', '2313', '2367', '3706', '2385', '2347', '2451', '3005', '2439', '8046', '6176'];
// 台股升降單位
const tick = TT.tick;
const floorTick = p => { const t = tick(p); return r2(Math.floor(p / t + 1e-9) * t); };
const ceilTick = p => { const t = tick(p); return r2(Math.ceil(p / t - 1e-9) * t); };

// 執行紀錄是公開的：只印錯誤種類。原本的訊息在回覆壞掉時，會帶到內容的片段
const ERR_KIND = ['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError', 'TimeoutError', 'AbortError'];      // 只印固定的種類和狀態碼
const errKind = e => [ERR_KIND.includes(e && e.name) ? e.name : '未知錯誤', (String((e && e.message) || '').match(/^HTTP [1-5]\d\d\b/) || [])[0]].filter(Boolean).join(' ');
async function getJson(url, opt = {}, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { last = e; if (/HTTP 40[134]/.test(String(e))) break; await sleep(1200 * (k + 1)); }
  }
  throw last;
}
async function viaProxy(url) {
  try { return await getJson(url); } catch (e) { return await getJson(WORKER + '/?url=' + encodeURIComponent(url), KEY ? { headers: { 'X-Key': KEY } } : {}); }
}

// 今天成交量 ≥ 300 張、股價 ≥ 10 元的上市櫃普通股
//   mk = 兩個市場各拿到幾檔普通股、哪一天的。有一邊失敗或太少，名單就不能當成整個市場（2026-12-22 櫃買 HTTP 502，只剩 542 檔還寫「成功」）
const MIN_LIST = { tse: 700, otc: 600 };      // 每天前三名用的同一個門檻：正常時上市約 1,000 檔、上櫃約 800 檔
const isStock = c => typeof c === 'string' && /^[1-9]\d{3}$/.test(c);
// 股票代號只有一種寫法：四個數字的文字。數字型別、前後有空白的先轉成標準寫法再比重複，另外記成異常（bad）；看不懂的回 null
const codeOf = v => (typeof v === 'string' ? v.trim() : Number.isInteger(v) ? String(v) : null);
const rocDay = v => { const m = /^(\d{3}|\d{4})([-/]?)(\d\d)\2(\d\d)$/.exec(typeof v === 'string' ? v.trim() : Number.isInteger(v) ? String(v) : ''); return m ? `${m[1].length === 3 ? +m[1] + 1911 : m[1]}-${m[3]}-${m[4]}` : ''; };
// 交易所清單上的數字：先看原來的文字寫得對不對，再轉成數字。先轉就來不及了：299999.99999999999 會變成 300000、0.（三百多個 0）1 會變成 0
//   文字只收一般寫法：整數不能有多餘的前導 0，千分位逗號要每三位一個。小數點後面全是 0 的（100.00）等於整數，其他小數最多 dp 位。
//   陣列、布林值、「100abc」、超過能精確計算的範圍（320 個 9）都是看不懂（null）
//   來源如果直接給數字、不是文字，讀進來之前就已經四捨五入過，這裡救不回來，只能檢查範圍和是不是整數（兩個交易所目前都給文字）
function cellNum(v, dp = 6) {
  let x = v;
  if (typeof v === 'string') {
    const m = /^(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d+))?$/.exec(v.trim()), tail = m ? (m[2] || '').replace(/0+$/, '') : '';
    x = m && tail.length <= dp ? Number(m[1].replace(/,/g, '') + (tail && '.' + tail)) : null;
  }
  return typeof x === 'number' && x >= 0 && x <= Number.MAX_SAFE_INTEGER ? x : null;
}
const volNum = v => { const x = cellNum(v, 0); return Number.isInteger(x) ? x : null; };      // 成交股數（股）、成交金額（元）一定是整數
// 一檔在清單上的成交資料屬於哪一類。先看整列對不對得起來，再決定成交量能不能用，不能只看股數一格
//   blank 六欄全空（證交所對整天沒成交的寫法，只有上市看過）：量不知道
//   zero  明確零成交：股數 0、金額 0、四個價都沒有
//   nopx  有量待辨：股數和金額都有、四個價都沒有（12/22～24 上市每天 5～8 檔、上櫃 14～29 檔，多半是零股，但清單沒有寫）
//         算進低量、不當候選，也不讓整份清單待核；但不能拿來證明有成交或零成交。量到候選門檻、或每股金額離譜的，算 odd
//   trade 一般成交：股數、金額都大於 0，四個價都有而且高低順序對，平均價（金額 ÷ 股數）沒有離譜
//   odd   其他都是缺漏或互相矛盾：量不知道，整份清單也要待核
//   四個價「沒有」只認空白文字和一串減號；少了那一格、寫 0、寫錯都不算「沒有」。平均價放寬到最低價八成、最高價 1.25 倍，因為零股和盤後不一定在高低價之間
const noPx = v => typeof v === 'string' && /^-*$/.test(v.trim());
function rowKind(r, f) {
  const six = [f.v, f.a, ...f.px].map(k => r[k]);
  if (f.blank && six.every(x => typeof x === 'string' && x.trim() === '')) return 'blank';
  const q = volNum(r[f.v]), a = volNum(r[f.a]), P = f.px.map(k => cellNum(r[k])), none = f.px.every(k => noPx(r[k]));
  if (q == null || a == null) return 'odd';
  if (q === 0) return a === 0 && none ? 'zero' : 'odd';
  if (!(a > 0)) return 'odd';
  if (none) return q < 300e3 && a >= q * 0.01 && a <= q * 1e5 ? 'nopx' : 'odd';      // 每股 0.01 元到 10 萬元以外，一定是數字壞了
  const [o, h, l, c] = P;
  return P.every(x => x > 0) && l <= Math.min(o, c) && h >= Math.max(o, c) && a >= l * q * 0.8 - 1 && a <= h * q * 1.25 + 1 ? 'trade' : 'odd';
}
async function universe() {
  const list = new Map(), vol = new Map(), mk = { tse: { n: 0 }, otc: { n: 0 } };      // vol = 交易所清單上的成交股數，用來確認「整天零成交」
  const read = (k, rows, code, name, f) => {
    if (!Array.isArray(rows)) throw new Error('格式不對');
    let bad = 0;
    const R = [];
    for (const r of rows) {
      const c = r && typeof r === 'object' ? codeOf(r[code]) : null;
      if (c == null || (isStock(c) && r[code] !== c)) bad++;
      if (isStock(c)) R.push({ c, r });
    }
    const days = [...new Set(R.map(x => rocDay(x.r.Date)))], cnt = new Map();
    for (const x of R) cnt.set(x.c, (cnt.get(x.c) || 0) + 1);
    // n = 不重複的普通股檔數、dup = 重複幾列、bad = 代號寫法不對的幾列、date = 全部同一天才填
    //   每一檔都要歸到一類，加起來等於 n：elig 要算的、lowVol 量不到 300 張、lowPx 股價不到 10 元、blank 整列空白、odd 缺漏或互相矛盾
    //   證交所的清單對整天沒成交的股票，價格、股數、金額整列留空白（12/22～24 每天 1～3 檔）。這是正常寫法，不算看不懂；
    //   但空白不等於寫了 0，所以成交量還是「不知道」，不能拿來證明整天零成交。只空一部分、少一格、股數和金額或價格互相矛盾的，都算 odd（分類見 rowKind）
    const M = { n: cnt.size, dup: R.length - cnt.size, bad, date: days.length === 1 ? days[0] : '', elig: 0, lowVol: 0, lowPx: 0, blank: 0, odd: 0 }, done = new Set();
    for (const { c, r } of R) {
      if (done.has(c)) continue;
      done.add(c);
      const kind = rowKind(r, f), q = volNum(r[f.v]), p = cellNum(r[f.px[3]]), both = vol.has(c), known = kind !== 'blank' && kind !== 'odd', sure = kind === 'zero' || kind === 'trade';
      if (both) M.dup++;      // 同一個代號上市、上櫃都有
      // 重複的不知道哪一列才對，成交量當成不知道，不能拿第一列證明「整天零成交」
      vol.set(c, { v: !sure || cnt.get(c) > 1 || both ? undefined : kind !== 'zero', date: rocDay(r.Date), k: both ? vol.get(c).k : k });
      if (!known) M[kind]++;
      else if (q < 300e3) M.lowVol++;
      else if (p < 10) M.lowPx++;
      else { M.elig++; if (!list.has(c)) list.set(c, { code: c, name: String(r[name] || c).trim(), mkt: k }); }
    }
    mk[k] = M;
  };
  try {
    const twse = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
    read('tse', twse, 'Code', 'Name', { v: 'TradeVolume', a: 'TradeValue', px: ['OpeningPrice', 'HighestPrice', 'LowestPrice', 'ClosingPrice'], blank: true });
  } catch (e) { mk.tse = { n: 0, err: errKind(e) }; console.log('證交所清單失敗', errKind(e)); }
  try {
    const tpex = await viaProxy('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
    read('otc', tpex, 'SecuritiesCompanyCode', 'CompanyName', { v: 'TradingShares', a: 'TransactionAmount', px: ['Open', 'High', 'Low', 'Close'] });
  } catch (e) { mk.otc = { n: 0, err: errKind(e) }; console.log('櫃買清單失敗', errKind(e)); }
  return { list, mk, vol };
}
// 名單完不完整？回傳白話原因（空的 = 沒有發現問題）。上市、上櫃分開看，一邊的缺口不會被另一邊蓋掉
//   mk = 兩個市場的清單 { n 不重複檔數, dup 重複列數, bad 代號寫法不對的列數, date 哪一天, elig 要算的, lowVol 量太少, lowPx 股價太低, blank 整列空白, odd 缺漏或互相矛盾, err }；day = 這次掃描的收盤日
//   cov = 兩個市場各自的 { want 要算幾檔, fetched 抓到日線, fresh 有當天日線 }。比例用乘法比，不先四捨五入
function gapsOf(mk, day, cov) {
  const out = [], name = { tse: '上市', otc: '上櫃' }, int = v => Number.isInteger(v) && v >= 0;
  for (const k of ['tse', 'otc']) {
    const m = (mk || {})[k] || {}, c = (cov || {})[k] || {}, N = name[k];
    if (m.err) { out.push(`${N}清單抓不到，整個${N}都沒算進去`); continue; }
    if (!int(m.n) || m.n < MIN_LIST[k]) out.push(`${N}清單只有 ${int(m.n) ? m.n : '不明'} 檔（平常至少 ${MIN_LIST[k]} 檔）`);
    if (!int(m.dup)) out.push(`${N}清單沒有檢查過有沒有重複`); else if (m.dup) out.push(`${N}清單有 ${m.dup} 列重複`);
    if (!int(m.bad)) out.push(`${N}清單沒有檢查過代號的寫法`); else if (m.bad) out.push(`${N}清單有 ${m.bad} 列的代號寫法不對`);
    if (m.odd > 0) out.push(`${N}清單有 ${m.odd} 檔的成交資料缺漏或互相矛盾`);
    if (int(m.blank) && m.blank * 100 > m.n) out.push(`${N}清單有 ${m.blank} 檔整列空白，比平常多很多，可能還沒公布完`);
    if (!m.date || m.date !== day) out.push(`${N}清單${/^\d{4}-\d\d-\d\d$/.test(m.date || '') ? `是 ${m.date.slice(5).replace('-', '/')} 的，不是 ${String(day).slice(5).replace('-', '/')} 的` : '沒有寫清楚是哪一天的'}，待核`);
    // 分母要能從清單重算：五類加起來等於不重複檔數，要算的檔數不能比篩選出來的少（多的是核心名單和你的持股），也不能比整個市場還多
    if (![m.elig, m.lowVol, m.lowPx, m.blank, m.odd].every(int) || m.elig + m.lowVol + m.lowPx + m.blank + m.odd !== m.n || !(c.want >= m.elig) || !(c.want <= m.n)) { out.push(`${N}要算的檔數跟清單對不起來，不能確認有沒有漏掉`); continue; }
    if (!int(c.want) || !int(c.fetched) || !int(c.fresh) || !c.want || c.fetched > c.want || c.fresh > c.fetched) { out.push(`${N}的檔數對不起來，不能確認抓到多少`); continue; }
    if (c.fetched * 100 < c.want * 95) out.push(`${N} ${c.want} 檔裡只抓到 ${c.fetched} 檔的日線`);
    if (c.fresh * 100 < c.fetched * 90) out.push(`${N}抓到日線的 ${c.fetched} 檔裡，只有 ${c.fresh} 檔有當天的資料`);
  }
  return out;
}
// 證交所公告今天停牌的（只有上市；上櫃沒有確認過的官方來源，一律當成不知道）。抓不到就回空的，那幾天會是「天數待核」
async function haltsOn(day) {
  try {
    const d = v => { const x = String(v || '').replace(/\D/g, ''); return x.length === 7 ? `${+x.slice(0, 3) + 1911}-${x.slice(3, 5)}-${x.slice(5)}` : x.length === 8 ? `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6)}` : ''; };
    const L = await viaProxy('https://openapi.twse.com.tw/v1/exchangeReport/TWTAWU');
    return new Set(L.filter(r => { const a = d(r.TradingHaltDate), b = d(r.TradingResumptionDate), hm = String(r.TradingHaltTime || '').replace(/\D/g, '').padStart(4, '0').slice(0, 4); return a && a <= day && (a < day || hm <= '0900') && (b ? b > day : !String(r.TradingResumptionDate || '').trim()); }).map(r => r.Code));
  } catch (e) { console.log('停牌名單抓不到', errKind(e)); return new Set(); }
}

// Yahoo 日線（近 5 年）。指標用「還原權值」的價格算（除權息不會變成假跌），掛單價用原始價格
// manual：波段帳頁手動補登的減資／分割（[{ d: 恢復交易日, s: 1 股變幾股 }]），Yahoo 沒有紀錄時才用
async function yahooDaily(yf, manual) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?interval=1d&range=5y&includePrePost=false&events=div,split`;
  const j = await viaProxy(u);
  const r = j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
  return parseDaily(r, manual);
}
function parseDaily(r, manual = []) {
  const q = r.indicators.quote[0];
  const adj = (r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose) || null;
  const bars = [], idleDays = [];      // idleDays = 確定整天零成交的日子（後面整理 K 棒時可能會把它拿掉，所以先記下來）
  r.timestamp.forEach((ts, i) => {
    let o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    const trd = tradedOf(q.volume && q.volume[i]), v = trd ? q.volume[i] : 0, flat = q.open[i] === q.close[i] && q.high[i] === q.low[i];      // 沒有成交量的欄位 = 不知道，不能當成 0
    if (o == null || h == null || l == null || c == null || o <= 0 || c <= 0) return;
    const raw = c, val = c * v;
    const f = adj && adj[i] ? adj[i] / c : 1;
    o *= f; h *= f; l *= f; c *= f; h = Math.max(h, o, c); l = Math.min(l, o, c);
    const t = dayOf(ts * 1000), p = bars[bars.length - 1];
    if (p && p.t === t) { p.h = Math.max(p.h, h); p.l = Math.min(p.l, l); p.c = c; p.raw = raw; p.val += val; }
    else if (!p || t > p.t) bars.push({ t, o, h, l, c, raw, val, idle: trd === false && flat, noVol: trd === undefined || (trd === false && !flat) });      // 說零成交、價格卻有動：互相矛盾，也算不知道
    if (trd === false && flat) idleDays.push(t);
  });
  // Yahoo 半夜重整資料時，最後一天的日 K 常變成全部 null（2026-12-22 00:18：12/21 那根不見了，
  // 掃描就拿 12/18 當最新一天，把「大盤翻多」蓋回「大盤空」）。這時用 meta 的今日行情補回最後一根。
  const m = r.meta || {}, lastTs = r.timestamp[r.timestamp.length - 1];
  const tLast = dayOf(lastTs * 1000), pb = bars[bars.length - 1];
  if (m.regularMarketPrice > 0 && m.regularMarketTime && dayOf(m.regularMarketTime * 1000) === tLast && (!pb || pb.t < tLast) && pb) {
    const c = m.regularMarketPrice, h = Math.max(m.regularMarketDayHigh || c, c), l = Math.min(m.regularMarketDayLow || c, c);
    const o = Math.min(Math.max(pb.raw, l), h);   // meta 沒有開盤價：用昨收夾在今天高低之間（指標只用高低收）
    bars.push({ t: tLast, o, h, l, c, raw: c, val: c * (m.regularMarketVolume || 0), fromMeta: true, idle: m.regularMarketVolume === 0 && h === l, noVol: tradedOf(m.regularMarketVolume) === undefined || (m.regularMarketVolume === 0 && h !== l) });
  }
  // 單日漲跌超過 ±11% 的 K 棒當壞資料（跟回測一樣）
  const splits = splitsOf(r);
  for (const x of manual) {      // Yahoo 後來也有同一次事件（日期相近）就用 Yahoo 的，不重複換算
    const t = Date.parse(x.d + 'T00:00:00+08:00');
    if (x.s > 0 && x.s !== 1 && t && !splits.some(y => Math.abs(y.t - t) <= 45 * 86400e3)) splits.push({ t, s: x.s });
  }
  splits.sort((a, b) => a.t - b.t);
  const B = fixHalts(bars, splits);
  const out = B.filter((b, i) => i === 0 || Math.abs(b.c / B[i - 1].c - 1) < 0.11);
  out.splits = splits; out.idleDays = idleDays;
  // 被剔除的 K 棒前後價格接不起來（差 11% 以上，或剔除的就是最後一天）→ 記下來，持倉那邊要請人工核對，不能當沒發生
  out.jumps = [];
  B.forEach((b, i) => {
    if (i === 0 || Math.abs(b.c / B[i - 1].c - 1) < 0.11) return;
    let k = out.length - 1;
    while (k >= 0 && out[k].t > b.t) k--;
    const a = out[k], z = out[k + 1];
    if (a && (!z || Math.abs(z.c / a.c - 1) >= 0.11)) out.jumps.push({ t: b.t, from: a.raw, to: b.raw });
  });
  return out;
}

// 減資、股票分割：Yahoo 的 events.splits。s = 1 股變成幾股（減資 25% → 0.75；1 股拆 4 股 → 4），t = 停牌第一天
function splitsOf(r) {
  return Object.values((r.events && r.events.splits) || {})
    .map(x => ({ t: dayOf(x.date * 1000), s: x.numerator / x.denominator }))
    .filter(x => x.s > 0 && isFinite(x.s) && x.s !== 1).sort((a, b) => a.t - b.t);
}
// 減資／分割會停牌好幾天。Yahoo 有時只換算了停牌前的股價、漏掉停牌那幾天（或反過來），
// 中間就出現假的大跌（例：中華電 2011/1 假跌 20%），會被誤判成跌破停損。
function fixHalts(bars, splits) {
  // ① 停牌日（沒有成交量、開高低收都一樣）的價格跟最後一次有成交的收盤對不上 → 那幾天不算
  let ref = null;
  const B = bars.filter(b => {
    if (!b.idle) { if (b.val > 0) ref = b.raw; return true; }
    return ref == null || Math.abs(b.raw / ref - 1) < 0.01;
  });
  // ② 恢復交易後股價跳了一大段，而且幅度就是減資／分割的比例 → Yahoo 還沒換算舊股價，這裡補上
  for (const { t, s } of splits) {
    const j = B.findIndex(b => b.t >= t && !b.idle);
    let i = j - 1;
    while (i >= 0 && (B[i].idle || B[i].t >= t)) i--;
    if (i < 0 || Math.abs(Math.log(s)) < 0.05) continue;
    const jump = Math.log(B[j].raw / B[i].raw);
    if (Math.abs(jump + Math.log(s)) < Math.abs(jump)) for (let k = 0; k < j; k++) for (const f of ['o', 'h', 'l', 'c', 'raw']) B[k][f] /= s;
  }
  return B;
}

function ttState(bars) {
  const n = bars.length;
  const atrS = TT.sma(TT.atr(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), 10), sl = TT.sma(bars.map(b => b.l), 10);
  let trend = 0, pu = null, pd = null, up = null, dn = null, flipT = null;
  for (let i = 0; i < n; i++) {
    up = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null;
    dn = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
    if (i > 0) {
      const c = bars[i].c, pc = bars[i - 1].c;
      const cu = up != null && pu != null && c > up && pc <= pu, cd = dn != null && pd != null && c < dn && pc >= pd;
      const nt = cu ? 1 : cd ? -1 : trend;
      if (nt !== trend) flipT = bars[i].t;
      trend = nt;
    }
    pu = up; pd = dn;
  }
  return { trend, upper: up, lower: dn, ready: atrS[n - 1] != null, flipT };
}
function rsi(bars, n) {
  let ag = 0, al = 0, out = NaN;
  for (let i = 1; i < bars.length; i++) {
    const ch = bars[i].c - bars[i - 1].c, g = Math.max(ch, 0), l = Math.max(-ch, 0);
    if (i <= n) { ag += g / n; al += l / n; if (i === n) out = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
  }
  return out;
}
function v20(bars) { const k = bars.slice(-20); return k.length < 20 ? 0 : k.reduce((s, b) => s + b.val, 0) / 20; }
function rs60(bars) { const n = bars.length; return n > 60 ? bars[n - 1].c / bars[n - 61].c - 1 : null; }

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// 已買進的波段持倉：重新算最高收盤、停損線、持有天數
// 除權息：買進價、ATR、舊停損線都是「當時」的價格，除息後股價會自然變低，所以要一起換算成「現在」的價格
// （跟回測用還原權值算是同一回事）。換算比例 = 那天的還原比例 ÷ 最新一天的還原比例，沒除權息就是 1。
// 減資／分割：Yahoo 會把舊的收盤價直接改掉，還原比例看不出來，所以另外除以 splits 的比例。
//
// 算不出來或不能確定時回傳 { err: 白話原因, chk: 代號 }，Worker 和網頁看到 chk 就只顯示「先核對」，不給賣出指示：
//   split = 減資／分割停牌中　jump = 價格突然接不起來、原因不明　stale = 今天沒有這檔的日線　data = 抓不到或算不出來
//   mDays = 大盤每個交易日的時間（用來發現這檔少了哪幾天）
//   halt = 大盤最後一天，這檔是不是官方公告停牌（以前確認過的在 p.halts）
//   exTrd = 交易所當天的清單說這檔有沒有成交（true／false／undefined 不知道）。只有 Yahoo 說零成交，不夠確定
function updatePos(p, bars, mDays, halt, exTrd) {
  const lastM = mDays && mDays[mDays.length - 1], halts = [...new Set([...(p.halts || []), ...(halt && lastM ? [ymd(lastM)] : [])])].filter(d => d >= p.date).sort().slice(-60), H = halts.length ? { halts } : {};
  const d0 = Date.parse(p.date + 'T00:00:00+08:00');
  let k0 = bars.findIndex(b => b.t >= d0);
  if (k0 < 0) return { id: p.id, code: p.code, chk: 'data', err: '還沒有買進日之後的日線' };
  // 減資／分割還在停牌（還沒有復牌後的成交）：Yahoo 換算到一半，這時不算，復牌那天再算
  const splits = bars.splits || [], traded = bars.filter(b => !b.idle && !b.noVol), lt = traded.length ? traded[traded.length - 1].t : 0;
  if (splits.some(x => x.t > lt)) return { id: p.id, code: p.code, chk: 'split', err: '減資或分割停牌中，復牌後再重算停損線', ...H };
  const bad = (bars.jumps || []).filter(x => x.t > bars[k0].t).pop();
  if (bad) return { id: p.id, code: p.code, chk: 'jump', err: `${ymd(bad.t)} 股價從 ${r2(bad.from)} 變成 ${r2(bad.to)}，超過一天的漲跌限制，可能是減資或分割，停損線先不更新，請人工確認` };
  if (halt && mDays && (bars[bars.length - 1].t < lastM || bars[bars.length - 1].idle)) return { id: p.id, code: p.code, chk: 'halt', err: '證交所公告停牌，不判斷停損，不當成跌破，也不算進 60 天', ...H };
  const L0 = bars[bars.length - 1], isLast = !mDays || L0.t >= lastM;
  if (halt && isLast && !L0.idle) return { id: p.id, code: p.code, chk: 'data', err: '證交所公告今天整天停牌，日線卻有成交，兩邊對不起來，停損線先不更新' };
  if (isLast && L0.idle && exTrd !== false) return { id: p.id, code: p.code, chk: 'data', err: exTrd ? '日線說今天沒有成交，交易所的清單卻有，兩邊對不起來，停損線先不更新' : '日線說今天沒有成交，但還沒有交易所當天的清單可以確認，停損線先不更新' };
  // 反過來也一樣：交易所明確寫零成交，日線卻有量。不能用這一天算收盤、跌破或多算一天（交易所的資料「不知道」是另一回事，那份清單本身會標待核）
  if (isLast && !L0.idle && !L0.noVol && exTrd === false) return { id: p.id, code: p.code, chk: 'data', err: '交易所的清單說今天沒有成交，日線卻有，兩邊對不起來，停損線先不更新', ...H };
  if (bars[bars.length - 1].noVol) return { id: p.id, code: p.code, chk: 'data', err: `${ymd(bars[bars.length - 1].t)} 的日線沒有成交量，不能確認有沒有成交，停損線先不更新`, ...H };
  if (mDays && bars[bars.length - 1].t < mDays[mDays.length - 1]) return { id: p.id, code: p.code, chk: 'stale', err: `日線只到 ${ymd(bars[bars.length - 1].t)}，可能停牌或資料還沒更新，停損線先不更新` };
  // 買進後股價一天少掉 35% 以上，真的跌不可能這麼多 = 分割還沒換算好：不硬算停損，請人工看（門檻放寬，免得擋掉真的大跌）
  for (let k = k0 + 1; k < bars.length; k++)
    if (bars[k].c / bars[k - 1].c < 0.65) return { id: p.id, code: p.code, chk: 'jump', err: `${ymd(bars[k].t)} 股價突然少了三成以上，可能是減資或分割，今天的停損線先不更新，請人工確認` };
  const g = bars[bars.length - 1].raw / bars[bars.length - 1].c;    // 還原價 → 目前的原始價
  const splitAfter = t => splits.reduce((f, x) => (x.t > t ? f * x.s : f), 1);   // t 那天之後累計 1 股變幾股
  const adjAt = k => { const f = bars[k].c / bars[k].raw * g / splitAfter(bars[k].t); return Math.abs(f - 1) < 1e-4 ? 1 : f; };   // 第 k 天的價格 → 現在的價格
  const adj = adjAt(k0);
  let A = p.A;     // A 一律存「買進當時」的價格單位
  if (!(A > 0)) {   // 手動新增、沒有 ATR 時：用買進前一天的 ATR(14)
    const atr = TT.atr(bars, 14), a = atr[Math.max(0, k0 - 1)];
    A = a ? r2(a * g / adj) : null;
  }
  if (!(A > 0)) return { id: p.id, code: p.code, chk: 'data', err: 'ATR 算不出來' };
  const entry = p.price * adj, An = A * adj;     // 換算成現在的價格
  let hi = entry;
  for (let k = k0; k < bars.length; k++) if (!bars[k].idle && !bars[k].noVol) hi = Math.max(hi, bars[k].c * g);      // 只看真的有成交的收盤
  const init = entry - RULE.initAtr * An, trail = hi - RULE.trailAtr * An;
  // 上次的停損線是用「上次的換算比例」算的：之後有除權息、減資就先換算，再比大小
  const prevStop = (p.stop || 0) * adj / (p.adj || 1);
  const stop = ceilTick(Math.max(init, trail, prevStop));   // 除權息以外只往上、不往下；往上取到跳動單位（偏保守）
  const last = bars[bars.length - 1];
  // 持有天數只算真的有成交的日子（2026-12-23 決定：停牌不算進 60 天）。每次都從買進日重數，重跑或補資料不會多加
  //   每一天照共用狀態表：有成交算 1、確定零成交或官方停牌算 0、沒有資料或缺成交量是「待核」（unk），不能當成零成交
  const byDay = new Map(bars.slice(k0).map(b => [b.t, b])), idle = new Set(bars.idleDays || []), open = mDays ? mDays.filter(t => t >= bars[k0].t) : [...byDay.keys()];
  const states = [...new Set([...open, ...byDay.keys()])].map(t => { const b = byDay.get(t); return dayState({ seen: !!b || idle.has(t), traded: idle.has(t) ? false : b && !b.noVol ? !b.idle : undefined, halt: halts.includes(ymd(t)), closed: true }); });
  const days = Math.max(1, states.filter(s => s.day === 1).length), unk = states.filter(s => s.day === null).length;
  const skip = mDays ? open.length - days : 0;
  // 今天整天零成交：今天沒有新的收盤價，不會有「今天跌破」。以前確認過、還沒處理的跌破照樣留著，寫原本的日期
  //   最後一次有成交的那天還沒被掃描過（例如那天掃描沒跑），才用那天的收盤判斷，日期也是那一天
  const lt1 = [...bars].reverse().find(b => !b.idle && !b.noVol), on1 = lt1 ? ymd(lt1.t) : '', kept = p.broke === true ? p.brokeOn || p.lastDate : '';
  const seen1 = !!p.adj && p.lastDate >= on1, broke = last.idle ? (seen1 ? !!kept : !!lt1 && lt1.c * g < stop) : last.raw < stop;
  const brokeOn = !broke ? null : last.idle && !seen1 ? on1 : kept || ymd(last.t);
  return {
    id: p.id, code: p.code, A, adj: Math.round(adj * 1e6) / 1e6, hiClose: r2(hi), stop, initStop: ceilTick(init), trailOn: trail > init,
    last: r2(last.raw), lastDate: ymd(last.t), days, skip: Math.max(0, skip), unk, ...H, sf: splitAfter(bars[k0].t), broke, ...(broke ? { brokeOn } : {}), zero: !!last.idle, expire: dayCount({ days }, RULE.maxDays) === 'due', expireTomorrow: days === RULE.maxDays - 1,
    pnlPct: r2((last.raw * splitAfter(bars[k0].t) / p.price - 1) * 100),
  };
}

// 公開的檔案（GitHub 任何人都看得到）只放這幾個欄位：不放名單、買進標記、限價、股數、是否持有、處理帳
function publicOut(o) {
  return { v: o.v, date: o.date, made: o.made, market: { date: o.market.date, close: o.market.close, trend: o.market.trend }, universe: o.universe, ...(o.partial ? { partial: o.partial } : {}), count: { cands: o.cands.length, nearMiss: o.nearMiss.length }, secs: o.secs };
}

async function main() {
  const t0 = Date.now();
  const today = ymd(Date.now());
  // 1) 目前的波段持倉（要有密碼；沒有就只算名單）
  let positions = [], lastScan = null, posRead = false, beat = null;
  let HOLD = [], holdErr = '沒有讀到監控名單';      // 處理帳（舊持股，只看出場）：名單是私人資料，跟 Worker 拿，不寫在這裡，也不印在公開的執行紀錄
  if (KEY) {
    try {
      const j = await getJson(WORKER + '/swing/state', { headers: { 'X-Key': KEY } });
      positions = (j.positions || []).filter(p => p && p.code).map(p => ({ ...p, code: String(p.code) }));
      lastScan = j.scan && j.scan.date; posRead = true;
      // 這支程式在 GitHub 跑，不在 Worker 裡：順便看 Worker 的排程還有沒有心跳。異常就把這次工作標成失敗（掃描照做）
      if ('beat' in j) { beat = beatJudge(j.beat, Date.now(), { ver: j.ver, maint: !!j.maint }); console.log('Worker 心跳：' + beat.text); if (beat.level === 'bad') process.exitCode = 1; }
      if (j.watch) { HOLD = j.watch.list.map(s => [s.code, s.name, s.mkt]); holdErr = !HOLD.length ? '監控名單還沒設定' : j.watch.bad.length ? '監控名單有看不懂的' : ''; }
      if (j.locked) { console.log('Worker 現在停用中或剛恢復，這次不掃描'); process.exitCode = 1; return; }
      // 備援排程：今天的名單已經送過（前一次排程或 Worker 補跑），就不再重跑。
      // 新版 Worker（有 ver）收到名單後會自己補送推播，所以只要名單在就不用重算
      if (process.env.SCHEDULED === '1' && (j.pushed === today || (j.ver && lastScan === today))) {
        const st = j.pushed === today ? '推播平台已接受' : j.push && j.push.id === today ? { failed: '推播失敗，Worker 會補送到上限', unknown: '不確定推播有沒有送到', sending: '推播送出中或紀錄沒寫完' }[j.push.status] || j.push.status : '還沒有推播紀錄';
        console.log(`今天的名單已經存在 Worker（${st}），這次排程不重新計算`); return;
      }
    } catch (e) { console.log('拿不到持倉：', errKind(e)); }
  } else console.log('沒有 WAR_KEY：只算買進名單，不更新持倉、不推播');

  // 2) 大盤
  let M = await yahooDaily('^TWII');
  let tries = 0;
  // 14:45 跑的時候 Yahoo 偶爾還沒更新今天的日 K：最多再等 3 次（每次 4 分鐘）
  while (ymd(M[M.length - 1].t) !== today && tries < 3 && process.env.NO_WAIT !== '1') {
    const dow = new Date(Date.now() + TW).getUTCDay();
    if (dow === 0 || dow === 6) break;
    console.log('加權指數還沒有今天的日 K，4 分鐘後再試');
    await sleep(240e3); tries++;
    M = await yahooDaily('^TWII');
  }
  const mDate = ymd(M[M.length - 1].t);
  // 保險：拿到的資料比 Worker 裡已經有的還舊 → 不送（不然會把新的名單蓋掉、推播舊結果）
  if (lastScan && mDate < lastScan) { console.log(`Yahoo 最新只到 ${mDate}，比 Worker 已有的 ${lastScan} 舊：這次不送出`); process.exitCode = 1; return; }
  const mTT = ttState(M), mRs = rs60(M);
  const market = { date: mDate, close: r2(M[M.length - 1].raw), trend: mTT.trend, upper: r2(mTT.upper), lower: r2(mTT.lower), rs60: r2(mRs * 100), flip: mTT.flipT ? ymd(mTT.flipT) : null };
  console.log(`加權指數 ${mDate} 收 ${market.close}，日線${mTT.trend === 1 ? '多' : '空'}`);

  // 3) 股票清單：今天有量的上市櫃股＋核心 73 檔＋處理帳＋持倉
  const { list: uni, mk, vol } = await universe();
  const meta = new Map(uni);
  for (const c of CORE) if (!meta.has(c)) meta.set(c, { code: c, name: c, mkt: 'tse' });
  for (const [c, n, m] of HOLD) if (!meta.has(c)) meta.set(c, { code: c, name: n, mkt: m }); else meta.get(c).name = n;
  for (const p of positions) if (!meta.has(p.code)) meta.set(p.code, { code: p.code, name: p.name || p.code, mkt: p.mkt || 'tse' });
  const manual = new Map(positions.filter(p => p.split && p.split.s > 0).map(p => [p.code, [p.split]]));
  const all = [...meta.values()], want = { tse: 0, otc: 0 };
  for (const s of all) { s.m0 = (vol.get(s.code) || {}).k || s.mkt; want[s.m0]++; }      // 分母先照原本的市場記好，後面換市場重試不會改到
  console.log(`清單 ${uni.size} 檔（今天有量）→ 合計 ${all.length} 檔，開始抓日線`);

  let fail = 0;
  const data = await pool(all, 8, async s => {
    try {
      let bars;
      try { bars = await yahooDaily(s.code + (s.mkt === 'otc' ? '.TWO' : '.TW'), manual.get(s.code)); }
      catch (e) { bars = await yahooDaily(s.code + (s.mkt === 'otc' ? '.TW' : '.TWO'), manual.get(s.code)); s.mkt = s.mkt === 'otc' ? 'tse' : 'otc'; }
      return { s, bars };
    } catch (e) { fail++; return { s, bars: null }; }
  });
  const by = new Map(data.filter(d => d.bars && d.bars.length > 60).map(d => [d.s.code, d]));
  console.log(`抓到 ${by.size} 檔，失敗 ${fail} 檔`);

  // 4) 當時 20 日均成交值前 200 名（只算今天有日 K 的）
  const fresh = [...by.values()].filter(d => ymd(d.bars[d.bars.length - 1].t) === mDate);
  const ranked = fresh.map(d => ({ d, v: v20(d.bars) })).sort((a, b) => b.v - a.v);
  const top = new Set(ranked.slice(0, RULE.top).map(x => x.d.s.code));
  const inUni = c => top.has(c) || CORE.includes(c);

  // 5) 買進名單
  const held = new Set(positions.map(p => p.code));
  const cands = [];
  let nearMiss = [];
  for (const d of fresh) {
    const { s, bars } = d;
    if (!inUni(s.code) || bars.length < 420) continue;
    const tt = ttState(bars);
    if (!tt.ready || tt.trend !== 1) continue;
    const r = rsi(bars, 2), rs = rs60(bars);
    if (rs == null) continue;
    const last = bars[bars.length - 1], g = last.raw / last.c;
    const A = TT.atr(bars, 14)[bars.length - 1] * g;
    const strong = rs > mRs;
    const row = {
      code: s.code, name: s.name, mkt: s.mkt, close: r2(last.raw), rsi2: r2(r), rs60: r2(rs * 100), A: r2(A),
      ttLower: r2(tt.lower * g), top200: top.has(s.code), core: CORE.includes(s.code), held: held.has(s.code),
    };
    if (r < RULE.rsiMax && strong) {
      const limit = floorTick(last.raw * (1 + RULE.limitPct / 100));
      row.limit = limit;
      row.stop = ceilTick(limit - RULE.initAtr * A);
      row.riskPct = r2(RULE.initAtr * A / limit * 100);   // 碰到停損，這檔跌多少 %
      cands.push(row);
    } else if (strong && r < 40) nearMiss.push(row);     // 快符合：明天再跌一點就可能進名單
  }
  cands.sort((a, b) => b.rs60 - a.rs60);
  nearMiss = nearMiss.sort((a, b) => a.rsi2 - b.rsi2).slice(0, 10);

  // 6) 持倉更新
  const mDays = M.map(b => b.t), halts = positions.length ? await haltsOn(mDate) : new Set();
  const exTrd = (c, k) => { const x = vol.get(c); return x && x.date === mDate && x.k === k ? x.v : undefined; };      // 同一天、同一個市場、同一檔才能比。k = 日線實際用的市場
  const posUpd = positions.map(p => {
    const d = by.get(p.code);
    // pv = Worker 給的持倉版本，原樣送回：算的途中持倉改過或還原過，Worker 就不會用這次的結果
    return { ...(d ? updatePos(p, d.bars, mDays, halts.has(p.code), exTrd(p.code, d.s.mkt)) : { id: p.id, code: p.code, chk: 'data', err: '抓不到日線' }), ...(p.pv ? { pv: p.pv } : {}) };
  });

  // 7) 處理帳：日線 Target Trend 狀態（停損、減碼價由面板和 Worker 的 1 小時判斷另外處理）
  const hold = HOLD.map(([c, n]) => {
    const d = by.get(c);
    if (!d) return { code: c, name: n, err: '抓不到日線' };
    const tt = ttState(d.bars), last = d.bars[d.bars.length - 1], g = last.raw / last.c;
    return { code: c, name: n, close: r2(last.raw), date: ymd(last.t), trend: tt.trend, upper: r2(tt.upper * g), lower: r2(tt.lower * g), flip: tt.flipT ? ymd(tt.flipT) : null };
  });

  const cnt = (L, k) => L.filter(d => d.s.m0 === k).length, cov = Object.fromEntries(['tse', 'otc'].map(k => [k, { want: want[k], fetched: cnt([...by.values()], k), fresh: cnt(fresh, k) }]));
  const partial = gapsOf(mk, mDate, cov);
  if (partial.length) console.log('⚠ 這次的名單不完整：' + partial.join('；'));
  const out = {
    v: 1, date: mDate, made: new Date().toISOString(), rule: RULE, market, buyOk: market.trend === 1,
    universe: { listed: uni.size, fetched: by.size, fresh: fresh.length, top: top.size, want: all.length, tse: mk.tse.n, otc: mk.otc.n, mk: Object.fromEntries(['tse', 'otc'].map(k => [k, { ...mk[k], date: mk[k].date || '', ...cov[k] }])) }, ...(partial.length ? { partial } : {}),
    cands, nearMiss, positions: posUpd, posRead, hold, ...(holdErr ? { holdErr } : {}), secs: Math.round((Date.now() - t0) / 1000),
  };
  if (KEY && holdErr) console.log(`處理帳：${holdErr}`);
  console.log(`完成：符合 ${cands.length} 檔（大盤日線${out.buyOk ? '多' : '空'}），${out.secs} 秒`);
  // 執行紀錄是公開的：不印持倉檔數、限價和停損

  if (process.env.OUT) {
    const pub = publicOut(out);
    fs.mkdirSync(path.dirname(process.env.OUT), { recursive: true });
    fs.writeFileSync(process.env.OUT, JSON.stringify(pub, null, 1));
  }
  if (KEY) {
    const r = await fetch(WORKER + '/swing/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Key': KEY }, body: JSON.stringify(out) });
    const a = await r.json().catch(() => ({}));
    console.log('送到 Worker：HTTP', r.status, a.stale ? '這份比較舊，沒有存' : a.locked ? 'Worker 停用中，沒有存' : a.saved ? `已存好；${a.sent ? '推播平台已接受' : a.note || a.push || '沒有推播'}` : a.sent ? '已存好，已推播' : a.ok ? '已存好，沒有推播' : '沒有存');
    if (!r.ok) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(e => { console.error('掃描失敗', errKind(e)); process.exit(1); });
module.exports = { universe, gapsOf, main, publicOut, parseDaily, updatePos, ymd, yahooDaily, viaProxy, pool, num };
