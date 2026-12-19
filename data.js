/*
 * 戰情室共用的資料工具：台北時間換算、透過代理抓 Yahoo／FinMind 資料、自選監控名單
 * holdings.html（處理帳）和 daytrade.html（當沖・隔日沖）會用到
 */
// 三個週期：Yahoo 一次能抓的最長期間（15 分最多 60 天）
const TFS = [
  { key:'m15', label:'15 分', interval:'15m', range:'60d', min:15 },
  { key:'h1',  label:'1 小時', interval:'60m', range:'1y',  min:60 },
  { key:'d1',  label:'日線',  interval:'1d',  range:'5y',  min:0  },
];

const PUBLIC_PROXIES = [
  u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  u => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
];

// ══════════════════════════════════════════════
// 時間工具（台北時間 = UTC+8，沒有日光節約）
// ══════════════════════════════════════════════
const TW_OFFSET = 8 * 3600 * 1000;
function twParts(ms) {
  const d = new Date(ms + TW_OFFSET);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function twDayStart(ms) { const p = twParts(ms); return Date.UTC(p.y, p.mo, p.d) - TW_OFFSET; }
function isMarketOpen(ms = Date.now()) { const p = twParts(ms); return p.dow >= 1 && p.dow <= 5 && p.min >= 540 && p.min <= 815; }
function fmtTime(ms, withDate = true) {
  const p = twParts(ms);
  const hh = String(Math.floor(p.min / 60)).padStart(2, '0'), mm = String(p.min % 60).padStart(2, '0');
  return withDate ? `${p.mo + 1}/${p.d} ${hh}:${mm}` : `${hh}:${mm}`;
}
function fmtDate(ms) { const p = twParts(ms); return `${p.mo + 1}/${p.d}`; }
// 某個時間點落在哪一根 K 棒（回傳 K 棒開始時間）
function barStart(ms, tfMin) {
  const day = twDayStart(ms);
  if (!tfMin) return day;
  let m = twParts(ms).min;
  if (m >= 810) m = 809;           // 13:30 收盤集合競價併入最後一根
  if (m < 540) m = 540;
  return day + (540 + Math.floor((m - 540) / tfMin) * tfMin) * 60000;
}
function barEnd(startMs, tfMin) {
  if (!tfMin) return twDayStart(startMs) + 810 * 60000;
  return Math.min(startMs + tfMin * 60000, twDayStart(startMs) + 810 * 60000);
}

// ══════════════════════════════════════════════
// 抓資料
// ══════════════════════════════════════════════
function getProxy() { return (localStorage.getItem('ttProxy') || '').trim().replace(/\/+$/, ''); }
function proxiedUrls(u) {
  const w = getProxy();
  return w ? [w + '/?url=' + encodeURIComponent(u)] : PUBLIC_PROXIES.map(f => f(u));
}
async function fetchViaProxy(u, asText) {
  let lastErr;
  for (const p of proxiedUrls(u)) {
    try {
      const r = await fetch(p, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return asText ? await r.text() : await r.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('無法連線');
}

async function fetchYahoo(sym, tf) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym.yf)}?interval=${tf.interval}&range=${tf.range}&includePrePost=false`;
  const j = await fetchViaProxy(u);
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp) throw new Error('Yahoo 沒有資料');
  const q = r.indicators.quote[0];
  const bars = [];
  r.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = (q.volume && q.volume[i]) || 0;
    if (o == null || h == null || l == null || c == null) return;
    const t = ts * 1000;
    const start = barStart(t, tf.min);
    const prev = bars[bars.length - 1];
    if (prev && prev.t === start) {       // 同一根（例如 13:30 收盤競價）合併
      prev.h = Math.max(prev.h, h); prev.l = Math.min(prev.l, l); prev.c = c; prev.v += v;
    } else if (!prev || start > prev.t) {
      bars.push({ t: start, o, h, l, c, v });
    }
  });
  return bars;
}

// 富果即時 K 線（今天的 15 分、1 小時）：要用你自己的 Worker，而且 Worker 設好 FUGLE_KEY 才有
// 回傳 null 代表沒設定或抓不到，面板會自動退回 Yahoo（上市股延遲約 20 分鐘）
let fugleOff = false;   // Worker 回覆「還沒設定」時，這次開網頁就不再問
async function fetchFugleToday(code, tf) {
  const w = getProxy();
  if (!w || fugleOff || !/^\d{4,6}[A-Z]?$/.test(code)) return null;
  const r = await fetch(`${w}/fugle?symbol=${code}&tf=${tf.min}`, { cache: 'no-store' });
  if (r.status === 501) { fugleOff = true; return null; }   // Worker 還沒設定 FUGLE_KEY 或是舊版
  if (r.status === 404 && w && !(await r.clone().text()).includes('{')) { fugleOff = true; return null; }   // 舊版 Worker 沒有 /fugle
  if (!r.ok) throw new Error('富果 HTTP ' + r.status);
  const j = await r.json();
  const bars = [];
  (j.data || []).forEach(d => {
    const start = barStart(Date.parse(d.date), tf.min);
    const prev = bars[bars.length - 1];
    if (prev && prev.t === start) {          // 13:30 收盤競價併入最後一根
      prev.h = Math.max(prev.h, d.high); prev.l = Math.min(prev.l, d.low); prev.c = d.close; prev.v += d.volume || 0;
    } else if (!prev || start > prev.t) {
      bars.push({ t: start, o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume || 0 });
    }
  });
  return bars;
}
// 用富果今天的 K 棒取代 Yahoo 同一段時間（含延遲缺掉）的 K 棒
function mergeToday(yahooBars, todayBars) {
  if (!todayBars || !todayBars.length) return yahooBars;
  const first = todayBars[0].t;
  return yahooBars.filter(b => b.t < first).concat(todayBars);
}

async function fetchFinMindDaily(sym) {
  const start = new Date(Date.now() - 5 * 365 * 86400000).toISOString().slice(0, 10);
  const u = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${sym.fm}&start_date=${start}`;
  const r = await fetch(u);
  const j = await r.json();
  if (!j.data || !j.data.length) throw new Error('FinMind 沒有資料');
  return j.data.filter(d => d.close > 0).map(d => ({ t: Date.parse(d.date + 'T00:00:00+08:00'), o: d.open, h: d.max, l: d.min, c: d.close }));
}

// ══════════════════════════════════════════════
// 從「優質候選」加入的自選監控股（存在這台裝置的瀏覽器裡）
// ══════════════════════════════════════════════
function getExtraStocks() {
  try { return JSON.parse(localStorage.getItem('ttExtra') || '[]'); } catch (e) { return []; }
}
function setExtraStocks(list) { localStorage.setItem('ttExtra', JSON.stringify(list)); }
function addExtraStock(s) {
  const list = getExtraStocks();
  if (!list.some(x => x.code === s.code)) list.push({ code: s.code, name: s.name, mkt: s.mkt });
  setExtraStocks(list);
}
function removeExtraStock(code) { setExtraStocks(getExtraStocks().filter(x => x.code !== code)); }
function makeStock(s) {
  return { ...s, yf: s.code + (s.mkt === 'otc' ? '.TWO' : '.TW'), mis: `${s.mkt}_${s.code}.tw`, fm: s.code };
}
