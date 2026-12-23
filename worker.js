// 戰情室 Worker（Cloudflare Worker，免費方案即可）
// ------------------------------------------------------------
// 這支小程式做兩件事：
//  1. 資料代理：瀏覽器不能直接讀取 Yahoo 和證交所的資料（對方沒有開放跨網站讀取，也就是 CORS），
//     所以由它在 Cloudflare 的伺服器上代抓，再加上「允許讀取」的標頭回傳給戰情室網頁。
//     只允許轉抓下面清單裡的網站，不會變成任何人都能濫用的公開代理。
//  2. Telegram 推播（排程）：每分鐘由 Cloudflare 自動叫醒一次，不用開網頁，
//     用 Target Trend 檢查監控股，出現「翻多進場／翻空出場／碰到減碼價／跌破出場價」就推到 Telegram。
//     需要在 Cloudflare 設定：KV（記憶哪些訊息已經發過）、BOT_TOKEN（機密）、CHAT_ID、排程。設定方法見 SETUP.md。
//     Bot Token 只存在 Cloudflare 的「機密變數」裡，不會出現在這份公開的程式碼。

// 版本：每次改這支程式就換一個，部署後用瀏覽器打開 https://你的worker網址/version 就看得到線上是哪一版
const VERSION = '2026-12-24-b1';

// 只轉抓這些網站的這些路徑
const ALLOWED = {
  'query1.finance.yahoo.com': '/v8/finance/chart/',   // K 線（15 分、1 小時、日線）
  'mis.twse.com.tw': '/stock/api/getStockInfo.jsp',   // 證交所基本市況報導（即時成交價）
  'openapi.twse.com.tw': '/v1/exchangeReport/',       // 證交所每日成交資訊
  'www.tpex.org.tw': '/openapi/v1/',                  // 櫃買中心每日成交資訊
  'tw.stock.yahoo.com': '/rank/',                     // Yahoo 股市排行（櫃買連不上時的備援）
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TEXT = { 'Content-Type': 'text/plain; charset=utf-8' };

// ── 操作限制 ──
// Manson 2026-12-23 裁示：不開新倉、暫停加碼。沒有特別設定時一律照限制走（讀不到設定也一樣）。
// 只有 Manson 決定解除時，才由他自己在 Cloudflare 新增 Text 變數 NEW_BUYS，值填「解除限制」。
function buyAllowed(env) { return env.NEW_BUYS === '解除限制'; }
const NO_BUY = '目前不開新倉、不加碼';

// 只有自己的網頁能從瀏覽器讀取
const PAGE_ORIGINS = ['https://mangson09.github.io'];
function corsOf(request) {
  const o = request.headers.get('Origin');
  return { ...(PAGE_ORIGINS.includes(o) ? { 'Access-Control-Allow-Origin': o } : {}), Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Key' };
}
// 密碼對不對：先各自雜湊再逐位元比，不會因為「前幾個字對」而比較快回覆
async function sha256(text) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); }
async function keyOk(request, env) {
  const k = request.headers.get('X-Key');
  if (!env.WAR_KEY || !k) return false;
  const [a, b] = await Promise.all([sha256(k), sha256(env.WAR_KEY)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const jsonRes = (cors, o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
// 需要密碼的功能共用：沒設定好或密碼不對就回錯誤，通過回傳 null
async function guard(request, env, cors, needKv = true) {
  if (needKv && !env.KV) return jsonRes(cors, { error: 'Worker 還沒綁定 KV' }, 501);
  if (!env.WAR_KEY) return jsonRes(cors, { error: 'Worker 還沒設定 WAR_KEY（密碼）' }, 501);
  if (!(await keyOk(request, env))) return jsonRes(cors, { error: '密碼不對' }, 401);
  return null;
}

export default {
  // ── 1. 網頁來的請求 ──
  async fetch(request, env, ctx) {
    const cors = corsOf(request);
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);
    // 線上是哪一版（只回版本，不含任何個人資料）
    if (url.pathname === '/version') return jsonRes(cors, { ver: VERSION });
    // 推播測試：波段帳頁「⚙ 設定」的按鈕（要密碼）
    if (url.pathname === '/test') return testPush(request, env, cors);
    // 私人資料備份與還原（要密碼）
    if (url.pathname.startsWith('/backup')) return backupApi(request, url, env, cors);
    // 「送 Claude 分析」和它的紀錄：真正的網址放在 Cloudflare 機密變數，不寫在公開網頁
    if (url.pathname === '/analyze' || url.pathname === '/alerts') return relayApi(request, url, env, cors);
    // 富果即時 K 線：API Key 只在這裡加上去，不會出現在網頁或 GitHub
    if (url.pathname === '/fugle') return fugleCandles(request, url, env, cors);
    // 波段帳：持倉、收盤名單（要密碼 WAR_KEY）
    if (url.pathname.startsWith('/swing')) return swingApi(request, url, env, cors);
    // 總經雷達：綜合燈號＋下一步（要密碼 WAR_KEY）
    if (url.pathname.startsWith('/radar')) return radarApi(request, url, env, cors);
    // 處理帳掛單價：每天算好的第一批／第二批／保留線／停損，碰到就推播（要密碼 WAR_KEY）
    if (url.pathname === '/orders') return ordersApi(request, env, cors);

    const target = url.searchParams.get('url');
    if (!target) return new Response('戰情室代理運作中 ✅', { headers: { ...cors, ...TEXT } });

    let u;
    try { u = new URL(target); } catch (e) { return new Response('網址格式錯誤', { status: 400, headers: cors }); }
    if (u.protocol !== 'https:' || u.port || !Object.hasOwn(ALLOWED, u.hostname) || !u.pathname.startsWith(ALLOWED[u.hostname])) {
      return new Response('不允許的網站', { status: 403, headers: cors });
    }
    // 只給自己的網頁，或帶密碼的 GitHub 掃描用。（Origin 可以被程式假造，所以這只擋一般濫用，不能當成密碼）
    if (request.method !== 'GET' || !(PAGE_ORIGINS.includes(request.headers.get('Origin')) || await keyOk(request, env))) {
      return new Response('不允許', { status: 403, headers: cors });
    }

    const isLive = u.hostname === 'mis.twse.com.tw';
    const isDaily = ['openapi.twse.com.tw', 'www.tpex.org.tw', 'tw.stock.yahoo.com'].includes(u.hostname);
    let upstream;
    try {
      upstream = await fetch(u.toString(), {
        headers: {
          'User-Agent': UA,
          'Accept': 'application/json,text/html,text/plain,*/*',
          ...(isLive ? { 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } : {}),
        },
        // 即時價快取 5 秒、K 線快取 60 秒、每日成交資料快取 10 分鐘，減少重複抓取
        cf: { cacheTtl: isLive ? 5 : isDaily ? 600 : 60, cacheEverything: true },
      });
    } catch (e) {
      // 對方網站連不上時，也要帶著允許標頭回覆，網頁才看得到錯誤原因
      return new Response('上游網站連線失敗：' + e.message, { status: 502, headers: { ...cors, ...TEXT } });
    }

    const body = await upstream.arrayBuffer();
    return new Response(body, {
      status: upstream.status,
      headers: {
        ...cors,
        'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${isLive ? 5 : 60}`,
      },
    });
  },

  // ── 2. Cloudflare 排程叫醒（每分鐘；收盤後只是很快看一眼就結束） ──
  async scheduled(event, env, ctx) {
    const now = event.scheduledTime || Date.now();
    ctx.waitUntil(runCheck(env, now).catch(e => console.log('排程錯誤', e && e.stack || e)));
    ctx.waitUntil(swingIntraday(env, now).catch(e => console.log('波段盤中檢查錯誤', e && e.stack || e)));
    ctx.waitUntil(swingMorning(env, now).catch(e => console.log('波段開盤前提醒錯誤', e && e.stack || e)));
    ctx.waitUntil(swingKick(env, now).catch(e => console.log('波段補跑檢查錯誤', e && e.stack || e)));
    ctx.waitUntil(ordersWatch(env, now).catch(e => console.log('處理帳掛單價檢查錯誤', e && e.stack || e)));
    ctx.waitUntil(radarKick(env, now).catch(e => console.log('雷達補跑檢查錯誤', e && e.stack || e)));
    ctx.waitUntil(radarWatch(env, now).catch(e => console.log('雷達盯盤錯誤', e && e.stack || e)));
    ctx.waitUntil(reportRetry(env, now).catch(e => console.log('報告補送錯誤', e && e.stack || e)));
    ctx.waitUntil(backupDaily(env, now).catch(e => console.log('每日備份錯誤', e && e.stack || e)));
  },
};

// ══════════════════════════════════════════════
// 富果（Fugle）即時 K 線轉接
// ══════════════════════════════════════════════
// 要戰情室密碼才能用（富果的資料只能個人使用，不能轉給別人）。
// 免費方案每分鐘 60 次，所以同一份資料快取 20 秒，多開幾個分頁也不會超過。
async function fugleCandles(request, url, env, cors) {
  const json = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const no = await guard(request, env, cors, false);
  if (no) return no;
  if (!env.FUGLE_KEY) return new Response('{"error":"還沒設定 FUGLE_KEY"}', { status: 501, headers: json });
  const symbol = url.searchParams.get('symbol') || '';
  const tf = url.searchParams.get('tf') || '';
  if (!/^(\d{4,6}[A-Z]?|IX\d{4})$/.test(symbol) || !['1', '5', '15', '60'].includes(tf)) {
    return new Response('{"error":"參數錯誤"}', { status: 400, headers: json });
  }
  try {
    const r = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/${symbol}?timeframe=${tf}`, {
      headers: { 'X-API-KEY': env.FUGLE_KEY },
      cf: { cacheTtl: 20, cacheEverything: true },
    });
    return new Response(await r.arrayBuffer(), { status: r.status, headers: { ...json, 'Cache-Control': 'private, max-age=20' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: '富果連線失敗：' + e.message }), { status: 502, headers: json });
  }
}

// ══════════════════════════════════════════════
// 推播設定
// ══════════════════════════════════════════════
// 監控名單（跟面板一樣）。指數只看日線，避免太多雜訊。
const WATCH = [
  { code: 'TAIEX', name: '加權指數', yf: '^TWII',  index: true },
  // Yahoo 沒有櫃買指數（^TWOII 會 404），改用元大富櫃50（006201）的日線代替判斷多空
  { code: 'TPEx',  name: '櫃買指數', yf: '006201.TWO', index: true, proxyName: '元大富櫃50' },
  { code: '2344', name: '華邦電',   yf: '2344.TW',  mis: 'tse_2344.tw' },
  { code: '2351', name: '順德',     yf: '2351.TW',  mis: 'tse_2351.tw' },
  { code: '2449', name: '京元電子', yf: '2449.TW',  mis: 'tse_2449.tw' },
  { code: '2472', name: '立隆電',   yf: '2472.TW',  mis: 'tse_2472.tw' },
  { code: '6451', name: '訊芯-KY',  yf: '6451.TW',  mis: 'tse_6451.tw' },
  { code: '3363', name: '上詮',     yf: '3363.TWO', mis: 'otc_3363.tw' },
  { code: '4991', name: '環宇-KY',  yf: '4991.TWO', mis: 'otc_4991.tw' },
  { code: '2330', name: '台積電',   yf: '2330.TW',  mis: 'tse_2330.tw' },
];
// 上面的個股都是「處理帳」（舊持股）：不加碼、不開新倉，只提醒減碼價和出場價。
// 新的波段買進改由「波段帳」（每天收盤掃描）處理，見檔案最後面。
const DELAY_MIN = 25;   // Yahoo 上市股 K 線約延遲 20 分鐘：1 小時 K 收完 25 分鐘後才當作「確定收盤」
const DELAY_FUGLE = 2;  // 有設定富果 FUGLE_KEY 時，今天的 1 小時 K 用富果即時資料，收完 2 分鐘就能確認
const DAILY_CLOSE_MIN = 14 * 60;  // 台北 14:00 之後，當天日 K 才當作確定收盤
const DISCLAIMER = '⚠️ 僅供參考，最終決策請自行判斷';

function sharesTxt(n) {
  const lots = Math.floor(n / 1000), odd = n % 1000;
  return [lots && `${lots} 張`, odd && `${odd} 股零股`].filter(Boolean).join('＋') || '0 股';
}
function money(v) { return 'NT$' + Math.round(v).toLocaleString('en-US'); }

// ══════════════════════════════════════════════
// 台北時間工具（UTC+8）
// ══════════════════════════════════════════════
const TW = 8 * 3600 * 1000;
function twParts(ms) {
  const d = new Date(ms + TW);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function dayStart(ms) { const p = twParts(ms); return Date.UTC(p.y, p.mo, p.d) - TW; }
function dateKey(ms) { const p = twParts(ms); return `${p.y}-${p.mo + 1}-${p.d}`; }
function isMarketOpen(ms) { const p = twParts(ms); return p.dow >= 1 && p.dow <= 5 && p.min >= 540 && p.min <= 815; }
function fmt(ms, withTime) {
  const p = twParts(ms);
  const hm = String(Math.floor(p.min / 60)).padStart(2, '0') + ':' + String(p.min % 60).padStart(2, '0');
  return withTime ? `${p.mo + 1}/${p.d} ${hm}` : `${p.mo + 1}/${p.d}`;
}
// 1 小時 K：9:00、10:00 … 13:00 開始（13:30 收盤競價併入最後一根）
function barStart60(ms) {
  let m = twParts(ms).min;
  if (m >= 810) m = 809;
  if (m < 540) m = 540;
  return dayStart(ms) + (540 + Math.floor((m - 540) / 60) * 60) * 60000;
}
function barEnd60(start) { return Math.min(start + 3600000, dayStart(start) + 810 * 60000); }
// 今天已經「確定收盤」的 1 小時 K 有幾根（用來判斷要不要重算）
function confirmed60Count(now, delay = DELAY_MIN) {
  const m = twParts(now).min;
  return [600, 660, 720, 780, 810].filter(end => m >= end + delay).length;
}

// ══════════════════════════════════════════════
// Target Trend 計算（跟面板 tt.js 同一套算法）
// ══════════════════════════════════════════════
function sma(src, n) {
  const out = new Array(src.length).fill(null);
  let sum = 0, cnt = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i]; cnt++;
    if (cnt > n) { sum -= src[i - n]; cnt = n; }
    if (cnt === n) out[i] = sum / n;
  }
  return out;
}
function atrRma(bars, n) {
  const out = new Array(bars.length).fill(null);
  let prev = null, seed = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const tr = i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c));
    if (i < n) { seed += tr; if (i === n - 1) { prev = seed / n; out[i] = prev; } }
    else { prev = (prev * (n - 1) + tr) / n; out[i] = prev; }
  }
  return out;
}
function smaNullable(src, n) {   // 前面是 null 的序列（ATR 還沒算出來）
  const first = src.findIndex(v => v != null);
  const out = new Array(src.length).fill(null);
  if (first < 0) return out;
  const part = sma(src.slice(first), n);
  for (let i = 0; i < part.length; i++) out[first + i] = part[i];
  return out;
}
function targetTrend(bars) {
  const n = bars.length;
  if (n < 2) return null;
  const a = smaNullable(atrRma(bars, 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = sma(bars.map(b => b.h), 10), sl = sma(bars.map(b => b.l), 10);
  const up = a.map((v, i) => (v == null || sh[i] == null ? null : sh[i] + v));
  const dn = a.map((v, i) => (v == null || sl[i] == null ? null : sl[i] - v));
  let trend = 0, sig = null;
  for (let i = 1; i < n; i++) {
    const c = bars[i].c, pc = bars[i - 1].c;
    const crossUp = up[i] != null && up[i - 1] != null && c > up[i] && pc <= up[i - 1];
    const crossDn = dn[i] != null && dn[i - 1] != null && c < dn[i] && pc >= dn[i - 1];
    const t = crossUp ? 1 : crossDn ? -1 : trend;
    if (t !== trend && t !== 0) sig = { idx: i, dir: t };
    trend = t;
  }
  const last = n - 1;
  if (a[last] == null) return null;
  const res = { trend, upper: up[last], lower: dn[last], close: bars[last].c, lastT: bars[last].t };
  if (sig) {
    const i = sig.idx, at = a[i], entry = bars[i].c;
    res.sig = {
      t: bars[i].t, dir: sig.dir, entry,
      stop: sig.dir === 1 ? dn[i] : up[i],
      targets: [5, 10, 15].map(k => entry + sig.dir * at * k),
      isLast: i === last,
    };
    // 訊號之後的 K 棒已經碰到哪幾個目標
    res.sig.hits = res.sig.targets.map(tg => bars.slice(i + 1).some(b => (sig.dir === 1 ? b.h >= tg : b.l <= tg)));
  }
  return res;
}
function tick(p) { return p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5; }
function px(p, isIndex) {
  if (p == null || !isFinite(p)) return '-';
  if (isIndex) return (Math.round(p * 100) / 100).toFixed(2);
  const t = tick(p);
  return String(Math.round(Math.round(p / t) * t * 100) / 100);
}

// ══════════════════════════════════════════════
// 抓資料
// ══════════════════════════════════════════════
async function fetchBars(sym, daily) {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym.yf)}?interval=${daily ? '1d' : '60m'}&range=${daily ? '5y' : '1y'}&includePrePost=false`;
  const r = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`Yahoo ${sym.yf} HTTP ${r.status}`);
  const j = await r.json();
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp) throw new Error(`Yahoo ${sym.yf} 沒有資料`);
  const q = res.indicators.quote[0];
  const bars = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) continue;
    const ms = res.timestamp[i] * 1000;
    const t = daily ? dayStart(ms) : barStart60(ms);
    const prev = bars[bars.length - 1];
    if (prev && prev.t === t) { prev.h = Math.max(prev.h, h); prev.l = Math.min(prev.l, l); prev.c = c; }
    else if (!prev || t > prev.t) bars.push({ t, o, h, l, c });
  }
  return bars;
}
// 富果今天的 1 小時 K（即時）
async function fetchFugle60(env, code) {
  const r = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/${code}?timeframe=60`, { headers: { 'X-API-KEY': env.FUGLE_KEY } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const bars = [];
  for (const d of j.data || []) {
    const t = barStart60(Date.parse(d.date));
    const prev = bars[bars.length - 1];
    if (prev && prev.t === t) { prev.h = Math.max(prev.h, d.high); prev.l = Math.min(prev.l, d.low); prev.c = d.close; }
    else if (!prev || t > prev.t) bars.push({ t, o: d.open, h: d.high, l: d.low, c: d.close });
  }
  return bars;
}
// 只留「確定收盤」的 K 棒（還在跑的那根不算，避免訊號出現又消失）
function confirmedOnly(bars, daily, now, delay = DELAY_MIN) {
  const today = dayStart(now), afterClose = twParts(now).min >= DAILY_CLOSE_MIN;
  return bars.filter(b => daily
    ? (b.t < today || (b.t === today && afterClose))
    : barEnd60(b.t) + delay * 60000 <= now);
}
async function fetchLive(now) {
  const ex = WATCH.filter(s => s.mis).map(s => s.mis).join('|');
  const u = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`;
  const r = await fetch(u, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  const out = {};
  for (const m of j.msgArray || []) {
    const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
    const z = num(m.z);   // 最新成交價（剛好沒成交時是 "-"，就跳過這次）
    const t = parseInt(m.tlong, 10);
    if (z == null || !t || dayStart(t) !== dayStart(now)) continue;
    out[m.c] = { z, h: num(m.h), l: num(m.l), t };
  }
  return out;
}
// 送 Telegram：連線失敗、Telegram 忙線（429）或主機錯誤（5xx）時，馬上再試 2 次；還是不行就丟出錯誤，由呼叫的地方留到下一分鐘重送
async function sendTelegram(env, text) {
  let err;
  for (let k = 0; k < 3; k++) {
    if (k) await new Promise(r => setTimeout(r, 1000 * k));
    let r;
    try {
      r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.CHAT_ID, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      err = new Error('Telegram 連線失敗：' + e.message);
      if (e.name === 'TimeoutError' || e.name === 'AbortError') { err.unknown = true; break; }   // 等太久沒回應：可能其實送到了，不馬上重送
      continue;
    }
    if (r.ok) return;
    err = new Error('Telegram 傳送失敗：HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
    if (r.status !== 429 && r.status < 500) break;   // 設定錯誤（例如 Token 不對）再試也沒用
  }
  throw err;
}
// 盤中提醒：送成功才記「今天已提醒」；送失敗的留在 fired.pend。
// 補送前一定重新判斷：這一分鐘條件還成立（items 裡還有）才送，而且用最新的內容；不成立的作廢，原因記在 fired.void。
//   fired = KV 裡「今天已提醒」的紀錄；items = 這一分鐘成立的提醒 [[代號, 文字, 附加資料], ...]
//   opt.keep(代號, 舊提醒) = 這一分鐘沒有再出現的舊提醒怎麼辦：
//     回傳 '' 照原文補送（已經發生的事實）、'hold' 現在無法確認，先不送也不丟、其他文字 = 作廢原因
function firedToday(fired, today) {
  const out = {};
  for (const k of Object.keys(fired || {})) if (fired[k] === today) out[k] = today;
  for (const k of ['pend', 'exr', 'void']) if (fired && fired[k] && fired[k].day === today) out[k] = fired[k];
  return out;
}
async function deliver(env, kvKey, fired, items, today, opt = {}) {
  const { max = 10, before = JSON.stringify(fired), keep = () => '條件已經不成立', now = Date.now() } = opt;
  const old = (fired.pend && fired.pend.msgs) || {}, todo = {}, left = {}, gone = [];
  for (const [k, text, meta] of items) todo[k] = { ...meta, t: text, at: (old[k] && old[k].at) || now };
  for (const [k, x] of Object.entries(old)) {
    if (todo[k] || fired[k] === today) continue;
    const why = x && typeof x === 'object' ? keep(k, x) : '舊版程式留下的提醒，無法重新核對';
    if (why === 'hold') left[k] = x;
    else if (why) gone.push({ k, why, at: now });
    else todo[k] = { ...x, again: true };
  }
  let n = 0;
  for (const [k, x] of Object.entries(todo)) {
    if (fired[k] === today) continue;
    const { again, ...keepX } = x;
    if (n++ >= max) { left[k] = keepX; continue; }
    try { await sendTelegram(env, (again ? `（補送 ${fmt(x.at, true)} 的提醒，價格是當時的）\n` : '') + x.t); fired[k] = today; } catch (e) { left[k] = keepX; console.log(e.message); }
  }
  if (gone.length) fired.void = { day: today, list: [...((fired.void && fired.void.list) || []), ...gone].slice(-10) };
  if (Object.keys(left).length) fired.pend = { day: today, msgs: left }; else delete fired.pend;
  if (JSON.stringify(fired) !== before) await env.KV.put(kvKey, JSON.stringify(fired));
}

// 收盤報告、雷達報告：「已算好存起來」和「已送出」分開記。
//   KV 的 key（swingPush、radarPush）= { id: 哪一份, status: sending 送出中／sent 平台已接受／failed 失敗／unknown 不知道有沒有送到, tries, at }
//   送之前先記 sending：記不下來就不送，免得每幾分鐘重複送同一份
const PUSH_MAX = 6, PUSH_WAIT = 5 * 60000;
async function putRec(env, key, rec) {
  try { await env.KV.put(key, JSON.stringify(rec)); }
  catch (e) { await new Promise(r => setTimeout(r, 1200)); await env.KV.put(key, JSON.stringify(rec)); }   // 同一個 key 一秒只能寫一次
}
// 這份報告現在要不要送：'done' 送過了、'wait' 先等、'stop' 試太多次了、'go' 要送
function pushState(rec, id, now) {
  if (!rec || rec.id !== id) return 'go';
  if (rec.status === 'sent') return 'done';
  if (rec.status === 'sending' && now - rec.at < PUSH_WAIT) return 'wait';
  return rec.tries >= (rec.status === 'failed' ? PUSH_MAX : 2) ? 'stop' : 'go';   // 不知道有沒有送到的，最多只再送一次
}
async function pushReport(env, key, id, makeText, force) {
  const rec = await env.KV.get(key, 'json'), now = Date.now(), st = force ? 'go' : pushState(rec, id, now);
  if (st !== 'go') return { sent: false, status: st };
  const same = !force && rec && rec.id === id, tries = (same ? rec.tries : 0) + 1;
  const head = !same ? '' : rec.status === 'failed' ? '（補送）\n' : '（補送，可能跟前一則重複）\n';
  const text = await makeText();
  await putRec(env, key, { id, status: 'sending', tries, at: now });
  let status = 'sent', error;
  try { await sendTelegram(env, head + text); } catch (e) { status = e.unknown ? 'unknown' : 'failed'; error = e.message; }
  try { await putRec(env, key, { id, status, tries, at: Date.now() }); } catch (e) { console.log('推播紀錄寫不進去', e.message); }
  return { sent: status === 'sent', status, error };
}
// 每 5 分鐘：掃描或雷達已經存好、但報告還沒送成功 → 用存好的資料補送，不用重算。盤中不送（內容是給收盤後和開盤前看的）
async function reportRetry(env, now) {
  const m = twParts(now).min;
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || m % 5 !== 2 || isMarketOpen(now)) return;
  const age = iso => now - Date.parse(iso || 0);
  const s = await swingLoad(env);
  if (s.scan && s.scanAt && age(s.scanAt) > 3 * 60000 && age(s.scanAt) < 6 * 3600000 && s.legacyPushed !== s.scan.date)
    await pushReport(env, 'swingPush', s.scan.date, () => swingReport(env, s));
  const R = (await env.KV.get('radar', 'json')) || {}, c = R.cur;
  if (c && R.at && age(R.at) > 3 * 60000 && age(R.at) < 6 * 3600000 && (R.pushed || {})[c.date + ':' + c.mode] !== true)
    await pushReport(env, 'radarPush', c.date + ':' + c.mode, () => radarReport(env, c));
}

// 週線減碼區（選填）：在 Cloudflare 設定變數 ZONES，格式 代號:下緣-上緣，多檔用逗號隔開
function parseZones(s) {
  const out = {};
  String(s || '').split(/[,，\s]+/).forEach(item => {
    const m = item.match(/^(\w+):([\d.]+)-([\d.]+)$/);
    if (m) out[m[1]] = [parseFloat(m[2]), parseFloat(m[3])];
  });
  return out;
}

// ══════════════════════════════════════════════
// 檢查一輪
// ══════════════════════════════════════════════
// 為了不超過免費方案每次 10 毫秒的運算上限，每一輪最多抓 BUDGET 份 K 線；
// 其餘的下一分鐘再抓（每根 1 小時 K 收盤後，大約 5～8 分鐘內全部檢查完）。
async function runCheck(env, now, opts = {}) {
  const budgetMax = parseInt(env.BUDGET, 10) || 2;
  const state = (await env.KV.get('state', 'json')) || { sym: {}, fired: {} };
  const before = JSON.stringify(state);
  // msgs = 這一輪新出現的提醒；retry = 上次沒送成功的，等這一輪全部算完、確認還有效才補送
  const msgs = [], log = [], retry = state.pend || [];
  const add = (m, meta) => msgs.push({ m, at: now, ...meta });
  let live = null;
  const today = dateKey(now), useFugle = !!env.FUGLE_KEY;
  const hSlot = today + ':' + confirmed60Count(now, useFugle ? DELAY_FUGLE : DELAY_MIN);
  const dSlot = today + ':' + (twParts(now).min >= DAILY_CLOSE_MIN ? 'close' : 'pre');
  let budget = opts.budget || budgetMax;
  let saved = before, sent = 0;
  // 先送出訊息、再存檔：就算這一輪中途被 Cloudflare 中斷，已算好的部分也不會重算、重送
  // 送失敗、或一次超過 10 則的：盤中即時的提醒取消「已提醒」，下一分鐘條件還在就重新產生；其他留在 state.pend
  const fail = [];
  const send = async (x, head = '') => {
    let ok = false;
    if (sent++ < 10) { try { await sendTelegram(env, head + x.m); ok = true; } catch (e) { log.push(e.message); } }
    if (ok) return;
    if (x.kind === 'live') delete state.fired[x.fk]; else fail.push(x);
  };
  const flush = async last => {
    while (msgs.length) await send(msgs.shift());
    if (last) for (const x of retry.splice(0)) {
      const why = pendWhy(x, state, live, now, { h: hSlot, d: dSlot });
      if (why === 'hold') fail.push(x);
      else if (why) state.void = [...(state.void || []), { code: x.code || '', kind: x.kind || '', why, at: now }].slice(-10);
      else await send(x, `（補送 ${fmt(x.at, true)} 的提醒，價格是當時的）\n`);
    }
    const all = retry.concat(fail);
    if (all.length) state.pend = all; else delete state.pend;
    const now2 = JSON.stringify(state);
    if (now2 !== saved) { await env.KV.put('state', now2); saved = now2; }
  };

  for (const sym of WATCH) {
    const st = state.sym[sym.code] || (state.sym[sym.code] = {});
    const budgetBefore = budget;
    try {
      // 日線：每天早上算一次（用昨天以前的收盤），14:00 後再算一次（確認今天收盤）
      // 加權指數還沒有季線資料（剛更新程式時）就立刻補算，燈號才不會一直是「資料不足」
      const needMa = sym.code === 'TAIEX' && st.ma60 == null;
      if ((st.dSlot !== dSlot || needMa) && budget > 0) {
        budget--;
        const dBars = confirmedOnly(await fetchBars(sym, true), true, now);
        const r = targetTrend(dBars);
        if (r) {
          Object.assign(st, { dTrend: r.trend, dUpper: r.upper, dLower: r.lower, dSlot });
          if (sym.code === 'TAIEX' && dBars.length >= 60) {
            st.ma60 = dBars.slice(-60).reduce((a, b) => a + b.c, 0) / 60;
            st.dClose = dBars[dBars.length - 1].c;
          }
          if (r.sig) {
            if (st.dSig != null && r.sig.t > st.dSig) add(dailyMsg(sym, r, buyAllowed(env)), { kind: 'd', code: sym.code, sig: r.sig.t, dir: r.sig.dir });
            else if (st.dSig == null && r.sig.isLast && r.sig.t >= dayStart(now) - 4 * 86400000) add(dailyMsg(sym, r, buyAllowed(env)), { kind: 'd', code: sym.code, sig: r.sig.t, dir: r.sig.dir });
            st.dSig = r.sig.t;
            keepTargets(st, 'd', r.sig);
          }
        } else st.dSlot = dSlot;
      }
      // 1 小時：每根 1 小時 K 確定收盤後算一次（指數不看 1 小時，避免雜訊）
      if (!sym.index && st.hSlot !== hSlot && budget > 0) {
        budget--;
        // 富果抓不到時，這一輪改用 Yahoo（剛收完的那根要等下一根收完才會確認）
        let bars = await fetchBars(sym, false), delay = DELAY_MIN;
        const slot = hSlot;
        if (useFugle) {
          try {
            const td = await fetchFugle60(env, sym.code);
            if (td.length) { const first = td[0].t; bars = bars.filter(b => b.t < first).concat(td); }
            delay = DELAY_FUGLE;
          } catch (e) { log.push(`${sym.name} 富果：${e.message}（這次改用 Yahoo）`); }
        }
        const r = targetTrend(confirmedOnly(bars, false, now, delay));
        if (r) {
          Object.assign(st, { hTrend: r.trend, hUpper: r.upper, hLower: r.lower, hSlot: slot });
          if (r.sig) {
            const fresh = r.sig.isLast && barEnd60(r.sig.t) >= now - 3 * 3600000;
            if ((st.hSig != null && r.sig.t > st.hSig) || (st.hSig == null && fresh)) add(hourMsg(sym, r, st), { kind: 'h', code: sym.code, sig: r.sig.t, dir: r.sig.dir });
            st.hSig = r.sig.t;
            keepTargets(st, 'h', r.sig);
          }
        } else st.hSlot = slot;
      }
    } catch (e) { log.push(`${sym.name}：${e.message}`); }
    if (budget !== budgetBefore) await flush();
  }

  // （舊的「盤勢燈號」推播已拿掉：波段帳只看加權指數日線 Target Trend，大盤翻多／翻空時會另外通知）
  // 盤中即時價：碰到減碼價／跌破出場價（每檔每種每天只提醒一次）
  if (isMarketOpen(now)) {
    try {
      live = await fetchLive(now);
      const zones = parseZones(env.ZONES);
      for (const sym of WATCH.filter(s => s.mis)) {
        const lv = live[sym.code], st = state.sym[sym.code];
        if (!lv || !st) continue;
        const fire = (type, text) => {
          const k = sym.code + ':' + type;
          if (state.fired[k] === today) return;
          state.fired[k] = today;
          add(text, { kind: 'live', code: sym.code, fk: k });
        };
        const head = `${sym.name} ${sym.code} 現價 ${px(lv.z)}`;
        if (st.hTrend === -1 && st.hUpper && lv.z >= st.hUpper)
          fire('hUp', `🟠【碰到減碼價】${head}\n已碰到 1 小時翻多價 ${px(st.hUpper)}（日線${st.dTrend === 1 ? '偏多' : '偏空'}）。\n處理帳動作：反彈到這裡，賣 1/3（不要一次全賣）。要等這根 1 小時 K 收在 ${px(st.hUpper)} 之上才算正式翻多。\n${DISCLAIMER}`);
        const z = zones[sym.code];
        if (z && lv.z >= z[0])
          fire('zone', `🟠【進入週線減碼區】${head}\n週線壓力區 ${z[0]}～${z[1]}，反彈到這裡容易遇到賣壓，持股可考慮分批減碼。\n${DISCLAIMER}`);
        if (st.dTrend === 1 && st.dLower && lv.z <= st.dLower)
          fire('dDn', `🔴【盤中跌破日線出場價】${head}\n日線翻空門檻 ${px(st.dLower)}。規則看收盤：盤中碰到先不賣，不要殺低。今天收盤若仍在 ${px(st.dLower)} 之下 = 日線翻空，下一次反彈時賣 1/3。\n（14:00 後會再確認一次）\n${DISCLAIMER}`);
        if (st.dTrend === -1 && st.dUpper && lv.z >= st.dUpper)
          fire('dUp', `🟢【盤中站上日線翻多門檻】${head}\n日線翻多門檻 ${px(st.dUpper)}，收盤站穩才算正式轉多。\n${DISCLAIMER}`);
        if (st.hTrend === 1 && st.hLower && lv.z <= st.hLower)
          fire('hDn', `🟤【盤中跌破 1 小時翻空價】${head}\n1 小時翻空價 ${px(st.hLower)}，這根 1 小時 K 收在下面就正式翻空，短線單先出場或減碼。\n${DISCLAIMER}`);
        // 到達 Target Trend 目標價（多方訊號的 T1／T2／T3，每個目標只提醒一次）
        for (const [tf, label] of [['h', '1 小時'], ['d', '日線']]) {
          const tg = st[tf + 'Tg'], hit = st[tf + 'Hit'];
          if (!tg || !hit) continue;
          let k = -1;   // 一次跳過好幾個目標時，只通知最高的那個
          for (let j = 0; j < 3; j++) if (!hit[j] && lv.z >= tg[j]) k = j;
          if (k < 0) continue;
          for (let j = 0; j <= k; j++) hit[j] = true;
          {
            const act = k === 0 ? `動作（處理帳）：先賣 1/3，其餘守日線出場價 ${px(st.dLower)}（收盤跌破才算）。`
              : k === 1 ? `動作（處理帳）：再賣 1/3，最後 1/3 守 1 小時翻空價 ${px(st.hLower)}。` : '動作（處理帳）：三個目標都到了，最後 1/3 跌破 1 小時翻空價就出。';
            add(`🎯【到達 ${label}目標 T${k + 1}】${head}\n${label}多方訊號（${fmt(st[tf + 'Sig'], tf === 'h')} 進場 ${px(st[tf + 'Entry'])}）的目標 T${k + 1} ${px(tg[k])} 已到。\n${act}\n${DISCLAIMER}`, { kind: 'tg', code: sym.code, tf, k, sig: st[tf + 'TgT'], p: tg[k] });
          }
        }
      }
    } catch (e) { log.push('即時價：' + e.message); }
  }

  // 清掉舊的「今天已提醒」紀錄
  for (const k of Object.keys(state.fired)) if (state.fired[k] !== today) delete state.fired[k];

  await flush(true);
  if (log.length) console.log(log.join('｜'));
  return { log, state };
}
// 沒送成功的提醒，現在還能不能補送？'' = 可以、'hold' = 還沒重算，先等、其他文字 = 作廢原因
function pendWhy(x, state, live, now, slot) {
  const st = state.sym[x.code], hr = 3600000;
  if (!x.kind || !st) return '舊版程式留下的提醒，無法重新核對';
  if (x.kind === 'h' || x.kind === 'd') {
    if (now - x.at > (x.kind === 'h' ? 2 : 6) * hr) return '太久了';
    if (st[x.kind + 'Slot'] !== slot[x.kind]) return 'hold';
    return st[x.kind + 'Sig'] === x.sig && st[x.kind + 'Trend'] === x.dir ? '' : '之後已經有新的訊號';
  }
  if (x.kind === 'tg') {
    if (now - x.at > hr || !isMarketOpen(now)) return '太久了';
    if (st[x.tf + 'TgT'] !== x.sig) return '之後已經有新的訊號';
    const lv = live && live[x.code];
    return !lv ? 'hold' : lv.z >= x.p ? '' : '價格已經回到目標價下面';
  }
  return '不認得的提醒';
}

// 記住最新多方訊號的目標價和已到達的目標（換了新訊號才重設）
function keepTargets(st, tf, sig) {
  if (sig.dir !== 1) { delete st[tf + 'Tg']; delete st[tf + 'Hit']; return; }
  const same = st[tf + 'TgT'] === sig.t && Array.isArray(st[tf + 'Hit']);
  st[tf + 'Tg'] = sig.targets;
  st[tf + 'Entry'] = sig.entry;
  st[tf + 'TgT'] = sig.t;
  st[tf + 'Hit'] = sig.hits.map((h, k) => h || (same && st[tf + 'Hit'][k]));
}

function hourMsg(sym, r, st) {
  const s = r.sig, n = `${sym.name} ${sym.code}`, when = `${fmt(s.t, true)} 那根 1 小時 K 收盤確認`;
  if (s.dir === 1 && st.dTrend === 1)
    return `🟢【處理帳・1 小時翻多】${n} ${px(s.entry)}\n日線、1 小時都偏多。處理帳不加碼：照出場規則，反彈到減碼價或週線壓力區時分批（1/3）減碼。\n日線出場價 ${px(st.dLower)}（收盤跌破才算）｜T1 ${px(s.targets[0])}\n${when}\n${DISCLAIMER}`;
  if (s.dir === 1)
    return `🟠【反彈減碼點】${n}\n1 小時翻多，但日線仍偏空：這是反彈，不是新的進場點。\n處理帳動作：在 ${px(s.entry)} 附近賣 1/3；日線要收盤站上 ${px(st.dUpper)} 才轉多。\n${when}\n${DISCLAIMER}`;
  return `🟤【1 小時翻空・短線出場】${n}\n1 小時翻空 ${px(s.entry)}。處理帳動作：這波反彈結束，還沒減碼的部分等下一次反彈（碰到 1 小時翻多價）再賣 1/3，不要殺低。\n${st.dTrend === 1 ? `日線還偏多，日線出場價 ${px(st.dLower)}（看收盤）。` : '日線也偏空。'}\n${when}\n${DISCLAIMER}`;
}
function dailyMsg(sym, r, allow) {
  const s = r.sig, ix = !!sym.index, n = ix ? sym.name : `${sym.name} ${sym.code}`;
  const when = `${fmt(s.t)} 日 K 收盤確認`;
  if (ix) {
    const ref = sym.proxyName ? `（以${sym.proxyName}代替判斷，價格為 ETF 價）` : '';
    return (s.dir === 1
      ? `🟢【大盤日線翻多】${n}${ref} ${px(s.entry, true)}\n大盤轉強${sym.code === 'TAIEX' ? `：${allow ? '波段帳從今天收盤起恢復買進（名單 14:45 後推播）' : NO_BUY + '，只當觀察'}` : ''}。\n${when}\n${DISCLAIMER}`
      : `🔴【大盤日線翻空】${n}${ref} ${px(s.entry, true)}\n大盤轉弱${sym.code === 'TAIEX' ? '：波段帳已買的照停損線處理，不因大盤翻空就賣' : '：上櫃持股先減碼'}。\n翻多門檻 ${px(s.stop, true)}\n${when}\n${DISCLAIMER}`);
  }
  return s.dir === 1
    ? `🟢【日線翻多】${n} ${px(s.entry)}\n日線轉多。處理帳不加碼，照減碼價分批減碼。\n日線翻空價 ${px(s.stop)}（看收盤）｜上方目標 ${s.targets.map(x => px(x)).join(' / ')}\n${when}\n${DISCLAIMER}`
    : `🔴【日線翻空・出場訊號】${n} ${px(s.entry)}\n處理帳動作：不攤平。下個交易日開盤前掛限價賣 1/3（參考今天收盤 ${px(s.entry)} 往上約 +3%，掛在反彈的位置），其餘等反彈再分批，每天最多賣 1/3。\n日線翻多門檻 ${px(s.stop)}\n${when}\n${DISCLAIMER}`;
}

// 推播測試（要密碼）：只送一則固定文字，不含持股、價位和資金；也不會觸發其他提醒
async function testPush(request, env, cors) {
  const no = await guard(request, env, cors);
  if (no) return no;
  if (request.method !== 'POST') return jsonRes(cors, { error: '不支援' }, 405);
  if (!env.BOT_TOKEN || !env.CHAT_ID) return jsonRes(cors, { error: '還沒設定 ' + [!env.BOT_TOKEN && 'BOT_TOKEN', !env.CHAT_ID && 'CHAT_ID'].filter(Boolean).join('、') }, 501);
  const last = parseInt(await env.KV.get('lastTest'), 10) || 0;
  if (Date.now() - last < 60000) return jsonRes(cors, { error: '剛剛測試過了，請 1 分鐘後再試' }, 429);
  await env.KV.put('lastTest', String(Date.now()));
  try { await sendTelegram(env, `✅ 戰情室推播連線成功（${fmt(Date.now(), true)}）\n程式版本 ${VERSION}`); }
  catch (e) { return jsonRes(cors, { error: e.message }, 502); }
  return jsonRes(cors, { ok: true, ver: VERSION });
}

// 「送 Claude 分析」（Make.com）和警報紀錄（Google 試算表）轉接，要密碼。網址放 Cloudflare 機密變數 MAKE_URL、SHEET_URL，沒設定就停用
async function relayApi(request, url, env, cors) {
  const no = await guard(request, env, cors, false);
  if (no) return no;
  const post = url.pathname === '/analyze', target = post ? env.MAKE_URL : env.SHEET_URL;
  if (request.method !== (post ? 'POST' : 'GET')) return jsonRes(cors, { error: '不支援' }, 405);
  if (!/^https:\/\//.test(target || '')) return jsonRes(cors, { error: `這個功能目前停用（Cloudflare 還沒設定 ${post ? 'MAKE_URL' : 'SHEET_URL'}）` }, 501);
  const body = post ? await request.text() : undefined;
  if (post && body.length > 20000) return jsonRes(cors, { error: '內容太長' }, 413);
  try {
    const r = await fetch(target, { method: request.method, ...(post ? { headers: { 'Content-Type': 'application/json' }, body } : {}), signal: AbortSignal.timeout(15000) });
    if (!r.ok) return jsonRes(cors, { error: '對方回覆 HTTP ' + r.status }, 502);
    return jsonRes(cors, post ? { ok: true } : { text: await r.text() });
  } catch (e) { return jsonRes(cors, { error: '連不上' }, 502); }
}

// ══════════════════════════════════════════════
// 私人資料備份與還原（持倉、交易紀錄、掛單表）
// ══════════════════════════════════════════════
// 每天 18:00 自動存一份在同一個 KV（key = bk:日期，留 40 天），防止改錯、蓋掉。
// 另外可以在波段帳頁「⚙ 設定」下載一份到自己的電腦，防止 KV 整個不見。
// 還原：先「檢查」看差異，再確認。還原前自動存一份現在的資料；還原的持倉一律先標「先核對」，等下一次收盤掃描重算；
//       不動收盤掃描、已推播紀錄，也清掉還沒送出的舊提醒，所以不會重發舊通知。
const BK_DAYS = 40;
async function privateData(env) {
  const s = (await env.KV.get('swing', 'json')) || {}, o = await env.KV.get('orders', 'json');
  return { positions: s.positions || [], closed: s.closed || [], orders: o && o.rows ? o : null };
}
async function dataSum(data) { return [...await sha256(JSON.stringify(data))].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function makeBackup(env, now) { const data = await privateData(env); return { app: 'war-room-backup', v: 1, at: new Date(now).toISOString(), data, sum: await dataSum(data) }; }
const bkCount = d => ({ positions: d.positions.length, closed: d.closed.length, orders: d.orders ? d.orders.rows.length : 0 });
async function saveBackup(env, key, b) { await env.KV.put(key, JSON.stringify(b), { expirationTtl: BK_DAYS * 86400, metadata: { at: b.at, ...bkCount(b.data) } }); }
async function backupDaily(env, now) {
  const m = twParts(now).min;
  if (!env.KV || m < 1080 || m >= 1090) return;
  const key = 'bk:' + todayYmd(now);
  if (await env.KV.get(key)) return;
  await saveBackup(env, key, await makeBackup(env, now));
}
// 備份檔可能被改過或拿錯檔案：只留認得的欄位，格式不對就整份拒絕
function cleanBackup(b) {
  const bad = why => { throw new Error('備份檔不能用：' + why); };
  if (!b || b.app !== 'war-room-backup' || b.v !== 1 || !b.data) bad('不是戰情室的備份檔');
  const D = b.data, day = /^\d{4}-\d\d-\d\d$/, code = /^\d{4,6}[A-Z]?$/;
  if (!Array.isArray(D.positions) || !Array.isArray(D.closed) || D.positions.length > 50 || D.closed.length > 300) bad('筆數不對');
  const NUM = ['price', 'shares', 'A', 'adj', 'sf', 'hiClose', 'stop', 'initStop', 'last', 'days', 'skip', 'pnlPct', 'sellPrice', 'retPct', 'R', 'pnl'];
  const ids = new Set();
  const row = (x, sold) => {
    if (!x || !/^[a-z0-9]{1,20}$/.test(x.id || '') || !code.test(x.code || '') || !day.test(x.date || '') || !(x.price > 0) || !(x.shares > 0)) bad('有一筆資料缺代號、日期、價格或股數');
    if (ids.has(x.id)) bad('同一筆出現兩次');
    ids.add(x.id);
    const o = { id: x.id, code: x.code, name: String(x.name || x.code).slice(0, 20), mkt: x.mkt === 'otc' ? 'otc' : 'tse', date: x.date };
    for (const k of NUM) if (x[k] === null || (typeof x[k] === 'number' && isFinite(x[k]))) o[k] = x[k]; else if (x[k] !== undefined) bad('數字欄位格式不對');
    if (day.test(x.lastDate || '')) o.lastDate = x.lastDate;
    for (const k of ['trailOn', 'broke', 'expire', 'expireTomorrow']) if (typeof x[k] === 'boolean') o[k] = x[k];
    if (x.split && x.split.s > 0 && day.test(x.split.d || '')) o.split = { d: x.split.d, s: Number(x.split.s) };
    if (sold) { if (!day.test(x.sellDate || '')) bad('賣出日期格式不對'); o.sellDate = x.sellDate; o.why = String(x.why || '').slice(0, 20); }
    return o;
  };
  const n = v => (typeof v === 'number' && v > 0 && isFinite(v) ? v : null), O = D.orders;
  if (O && (!day.test(O.date || '') || !Array.isArray(O.rows) || O.rows.length > 20 || O.rows.some(r => !r || !code.test(r.code || '')))) bad('掛單表格式不對');
  return {
    positions: D.positions.map(x => row(x)), closed: D.closed.map(x => row(x, true)),
    orders: O ? { date: O.date, set: String(O.set || '').slice(0, 30), rows: O.rows.map(r => ({ code: r.code, name: String(r.name || r.code).slice(0, 12), b1: n(r.b1), b2: n(r.b2), keep: n(r.keep), stop: n(r.stop), stopBy: r.stopBy === 'close' ? 'close' : '1h' })) } : null,
  };
}
async function backupApi(request, url, env, cors) {
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/backup\/?/, ''), now = Date.now();
  if (request.method === 'GET' && route === 'list') return jsonRes(cors, { list: (await env.KV.list({ prefix: 'bk:' })).keys.map(k => ({ key: k.name, ...k.metadata })) });
  if (request.method === 'GET' && route === 'export') {
    const key = url.searchParams.get('key');
    if (key && !/^bk:[\w-]+$/.test(key)) return jsonRes(cors, { error: '備份名稱格式錯誤' }, 400);
    const b = key ? await env.KV.get(key, 'json') : await makeBackup(env, now);
    return b ? jsonRes(cors, b) : jsonRes(cors, { error: '找不到這份備份' }, 404);
  }
  if (request.method !== 'POST' || route !== 'restore') return jsonRes(cors, { error: '不支援' }, 404);
  let b, D;
  try { b = await request.json(); } catch (e) { return jsonRes(cors, { error: '資料格式錯誤' }, 400); }
  try {
    D = cleanBackup(b.backup);
    if ((await dataSum(b.backup.data)) !== b.backup.sum) throw new Error('備份檔不能用：內容跟存檔時不一樣');
  } catch (e) { return jsonRes(cors, { error: e.message }, 400); }
  const cur = await makeBackup(env, now), has = (L, x) => L.some(y => y.id === x.id);
  const diff = { at: b.backup.at, now: bkCount(cur.data), after: bkCount(D), rev: cur.sum,
    lost: cur.data.positions.filter(x => !has(D.positions, x)).length + cur.data.closed.filter(x => !has(D.closed, x)).length,   // 現在有、備份沒有的（還原後會不見）
    unsold: D.positions.filter(x => has(cur.data.closed, x)).length };                                                         // 備份裡還持有、但現在已記錄賣出的
  if (b.confirm !== true) return jsonRes(cors, { ok: true, preview: true, ...diff });
  if (b.rev !== cur.sum) return jsonRes(cors, { error: '檢查之後資料又有變動，請重新檢查一次' }, 409);
  await saveBackup(env, 'bk:pre-' + now, cur);     // 存不進去就會丟出錯誤，不會繼續還原
  const s = (await env.KV.get('swing', 'json')) || {};
  const mark = `從 ${fmt(Date.parse(b.backup.at) || now, true)} 的備份還原，等下一次收盤掃描重算停損線`;
  s.positions = D.positions.map(p => ({ ...p, chk: 'restored', err: mark }));
  s.closed = D.closed;
  await swingSave(env, s);
  if (D.orders) await env.KV.put('orders', JSON.stringify(D.orders)); else if (cur.data.orders) await env.KV.delete('orders');
  for (const k of ['swingFired', 'ordersFired']) { const f = await env.KV.get(k, 'json'); if (f && f.pend) { delete f.pend; await env.KV.put(k, JSON.stringify(f)); } }
  return jsonRes(cors, { ok: true, restored: true, before: 'bk:pre-' + now, ...diff });
}

// ══════════════════════════════════════════════
// 波段帳（高報酬版）：持倉、收盤名單推播、盤中停損提醒
// ══════════════════════════════════════════════
// 需要的 Cloudflare 變數：
//   WAR_KEY     （機密）網頁和 GitHub 掃描共用的密碼。持倉和名單都要帶這組密碼才讀得到。
//   CAPITAL     （機密，已設定）總資金，用來算零股股數
//   SWING_RISK  （選填）波段每筆風險佔總資金 %，預設 0.5（累積 30 筆後再考慮調回 1）
// 資料存在 KV 的 'swing'：{ scan: 最新一次收盤掃描, positions: 持倉, closed: 已賣出的紀錄, pushed: 已推播的日期 }
const SW = { initAtr: 2.5, trailAtr: 3, maxDays: 60, slots: 8, capPct: 15 };
const COST = 0.001425 * 2 + 0.003;   // 一買一賣的手續費＋證交稅（沒算折扣）

function swingRisk(env) { return parseFloat(env.SWING_RISK) || 0.5; }
function ceilTick(p) { const t = tick(p); return Math.round(Math.ceil(p / t - 1e-9) * t * 100) / 100; }
function floorTick(p) { const t = tick(p); return Math.round(Math.floor(p / t + 1e-9) * t * 100) / 100; }
async function swingLoad(env) {
  const s = (await env.KV.get('swing', 'json')) || {};
  // pushed = 哪一天的報告已經送出（新版另外記在 swingPush；legacyPushed 是舊版留在這裡的）
  const r = await env.KV.get('swingPush', 'json');
  return { scan: s.scan || null, scanAt: s.scanAt || null, positions: s.positions || [], closed: s.closed || [], legacyPushed: s.pushed || null,
    pushed: r && r.status === 'sent' ? r.id : s.pushed || null, push: r, updated: s.updated || null };
}
async function swingSave(env, s) {
  const { legacyPushed, push, ...x } = s;
  if (legacyPushed !== undefined) x.pushed = legacyPushed;
  s.updated = x.updated = new Date().toISOString();
  await env.KV.put('swing', JSON.stringify(x));
}
function todayYmd(ms) { return new Date(ms + TW).toISOString().slice(0, 10); }

// 股數：碰到停損約賠「總資金 × 每筆風險」；單檔最多總資金 15%；也不超過剩下的現金
function swingSize(env, entry, stop, cash) {
  const cap = parseFloat(env.CAPITAL), per = entry - stop;
  if (!(cap > 0) || !(per > 0)) return null;
  let sh = Math.min(Math.floor(cap * swingRisk(env) / 100 / per), Math.floor(cap * SW.capPct / 100 / entry));
  const want = sh;
  if (cash != null && sh * entry > cash) sh = Math.floor(Math.max(0, cash) / entry);
  if (sh < want * 0.25) sh = 0;   // 現金不到想買金額的 25% 就跳過（跟回測一樣）
  return { shares: Math.max(0, sh), amount: sh * entry, riskAmt: sh * per, short: sh < want };
}
function swingCash(env, positions) {
  const cap = parseFloat(env.CAPITAL);
  if (!(cap > 0)) return null;
  return cap - positions.reduce((a, p) => a + (p.price || 0) * (p.shares || 0), 0);
}

async function swingApi(request, url, env, cors) {
  const res = (o, status = 200) => jsonRes(cors, o, status);
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/swing\/?/, '');
  const s = await swingLoad(env);
  const allow = buyAllowed(env);
  // 不開新倉期間，買進名單只剩「觀察」用的欄位：沒有限價、停損和可以買的標記，瀏覽器裡的舊網頁也叫不出買單
  const seen = sc => (!sc || allow ? sc : { ...sc, buyOk: false, cands: (sc.cands || []).map(c => ({ code: c.code, name: c.name, mkt: c.mkt, close: c.close, rsi2: c.rsi2, rs60: c.rs60, ttLower: c.ttLower, limit: null, stop: null, A: null, riskPct: 0 })) });
  const out = () => res({ ...s, scan: seen(s.scan), ver: VERSION, cfg: { risk: swingRisk(env), capitalSet: parseFloat(env.CAPITAL) > 0, rule: SW, newBuys: allow } });
  if (request.method === 'GET' && (route === 'state' || route === '')) return out();
  if (request.method !== 'POST') return res({ error: '不支援' }, 405);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }

  if (route === 'ingest') {          // GitHub Actions 每天收盤後送來的掃描結果
    const { positions: upd, ...scan } = b;
    // 比現有的還舊的掃描（例如 Yahoo 半夜少了最後一天）不收，免得把新名單蓋掉、又推播舊結果
    if (s.scan && scan.date && s.scan.date && scan.date < s.scan.date) return res({ ok: false, stale: true, error: `掃描日期 ${scan.date} 比現有的 ${s.scan.date} 舊，沒有存` }, 409);
    s.scan = scan;
    const exr = ((await env.KV.get('swingFired', 'json')) || {}).exr;
    for (const p of s.positions) {      // 這次掃描沒有回報的持倉：標出來，不要讓舊的停損線看起來像今天的
      if (!(upd || []).some(u => u.id === p.id) && p.lastDate && p.lastDate < scan.date) { p.err = `${scan.date} 的收盤掃描沒有更新到這檔`; p.chk = 'stale'; }
    }
    for (const u of upd || []) {
      const p = s.positions.find(x => x.id === u.id);
      if (!p) continue;
      if (u.err) { p.err = u.err; if (u.chk) p.chk = u.chk; else delete p.chk; continue; }   // 舊的跌破、到期紀錄留著，畫面和推播以「先核對」優先
      delete p.err; delete p.chk;
      // 盤中證交所已看到今天除權息，但 Yahoo 的還原價還沒更新（比例跟上次一樣）→ 這裡先換算，免得誤判跌破停損
      const x = exr && exr.day === scan.date && exr.ids[u.id];
      if (x && u.adj && p.adj && Math.abs(u.adj / p.adj - 1) < 0.001 && p.lastDate < u.lastDate)
        Object.assign(u, { adj: u.adj * x, stop: ceilTick(u.stop * x), initStop: ceilTick(u.initStop * x), hiClose: Math.round(u.hiClose * x * 100) / 100 });
      // 停損線「只升不降」由掃描程式負責（除權息時會跟著換算變低，所以這裡不能再跟舊的比大小）
      const stop = u.adj ? u.stop : Math.max(p.stop || 0, u.stop);
      Object.assign(p, { A: p.A || u.A, adj: u.adj || 1, hiClose: u.hiClose, stop, initStop: u.initStop, trailOn: u.trailOn,
        last: u.last, lastDate: u.lastDate, days: u.days, skip: u.skip || 0, sf: u.sf || 1, broke: u.last < stop, expire: u.expire, expireTomorrow: u.expireTomorrow, pnlPct: u.pnlPct });
    }
    // 先存、再推播：推播失敗時名單已經在了，reportRetry 會用存好的資料補送
    s.scanAt = new Date(Date.now()).toISOString();
    await swingSave(env, s);
    const force = url.searchParams.get('force') === '1';
    if (!env.BOT_TOKEN || !env.CHAT_ID || (!force && s.pushed === scan.date)) return res({ ok: true, sent: false });
    const r = await pushReport(env, 'swingPush', scan.date, () => swingReport(env, s), force);
    return r.error ? res({ ok: false, saved: true, sent: false, error: r.status === 'unknown' ? '名單已存好，不確定推播有沒有送到' : '名單已存好，推播失敗，稍後自動補送' }, 502) : res({ ok: true, sent: r.sent });
  }
  if (route === 'buy') {             // 網頁按「已買」
    const price = parseFloat(b.price), shares = parseInt(b.shares, 10), A = parseFloat(b.A) || null;
    if (!/^\d{4,6}[A-Z]?$/.test(b.code || '') || !(price > 0) || !(shares > 0) || !/^\d{4}-\d\d-\d\d$/.test(b.date || '')) return res({ error: '代號、日期、價格、股數要填' }, 400);
    if (s.positions.some(p => p.code === b.code)) return res({ error: '這檔已經在持倉裡（同一檔一次只持有一筆）' }, 400);
    const p = { id: Date.now().toString(36), code: b.code, name: String(b.name || b.code).slice(0, 20), mkt: b.mkt === 'otc' ? 'otc' : 'tse', date: b.date, price, shares, A,
      stop: A ? ceilTick(price - SW.initAtr * A) : null, hiClose: price, days: 1, last: price, lastDate: b.date, pnlPct: 0 };
    p.initStop = p.stop;
    s.positions.push(p);
    await swingSave(env, s);
    return out();
  }
  if (route === 'sell') {            // 網頁按「已賣」：移到交易紀錄
    const i = s.positions.findIndex(p => p.id === b.id), price = parseFloat(b.price);
    if (i < 0 || !(price > 0)) return res({ error: '找不到這筆持倉，或價格沒填' }, 400);
    const p = s.positions.splice(i, 1)[0];
    const f = p.sf || 1;             // 減資、分割過：1 股變成 f 股（股數和買進價都還是原本的）
    const ret = (price * f / p.price - 1 - COST) * 100;
    s.closed.unshift({ ...p, sellDate: b.date || todayYmd(Date.now()), sellPrice: price, why: String(b.why || '').slice(0, 20), retPct: Math.round(ret * 100) / 100,
      R: p.A ? Math.round((price * f - p.price) / (SW.initAtr * p.A) * 100) / 100 : null, pnl: Math.round((price * f * (1 - 0.004425) - p.price * 1.001425) * p.shares) });
    s.closed = s.closed.slice(0, 300);
    await swingSave(env, s);
    return out();
  }
  if (route === 'edit') {            // 改買進價、股數、日期（輸入錯誤時）
    const p = s.positions.find(x => x.id === b.id);
    if (!p) return res({ error: '找不到這筆持倉' }, 400);
    if (parseFloat(b.price) > 0) p.price = parseFloat(b.price);
    if (parseInt(b.shares, 10) > 0) p.shares = parseInt(b.shares, 10);
    if (/^\d{4}-\d\d-\d\d$/.test(b.date || '')) p.date = b.date;
    if (parseFloat(b.A) > 0) p.A = parseFloat(b.A);
    // 手動補登減資／分割：下一次收盤掃描會用它換算停損線，算出來才解除「先核對」
    const sp = parseFloat(b.splitS);
    if (sp > 0.01 && sp < 1000 && sp !== 1 && /^\d{4}-\d\d-\d\d$/.test(b.splitD || '')) p.split = { d: b.splitD, s: sp };
    if (p.A) { p.initStop = ceilTick((p.price - SW.initAtr * p.A) * (p.adj || 1)); p.stop = Math.max(p.initStop, p.trailOn ? p.stop || 0 : 0); }
    await swingSave(env, s);
    return out();
  }
  if (route === 'delete') {          // 刪掉輸入錯誤的持倉或紀錄（不會留紀錄）
    s.positions = s.positions.filter(p => p.id !== b.id);
    s.closed = s.closed.filter(p => p.id !== b.id);
    await swingSave(env, s);
    return out();
  }
  return res({ error: '不支援' }, 404);
}

// 收盤掃描說「不能確定」的持倉：以先核對優先，不列進要賣的名單；以前真的跌破過的日期照樣寫出來
function swingChk(p) { return p.chk || (/減資|分割/.test(p.err || '') ? 'split' : null); }
function swingChkLines(P) {
  const C = P.filter(swingChk);
  if (!C.length) return [];
  const L = ['', '🟡 先核對，不要直接照舊的停損線賣：'];
  for (const p of C) {
    L.push(`・${p.name} ${p.code}：${p.err}`);
    const d = (p.lastDate || '').slice(5).replace('-', '/');
    if (p.broke) L.push(`　${d} 收 ${px(p.last)} 曾跌破當時的停損線 ${px(p.stop)}，這個提醒還沒處理`);
    else if (p.expire) L.push(`　${d} 已經持有滿 ${SW.maxDays} 天，這個提醒還沒處理`);
  }
  L.push('請到券商 App 看參考價、股數和公司公告。');
  return L;
}

// 收盤後推播：明天的買進名單＋持倉的新停損線＋要賣的
function swingReport(env, s) {
  const sc = s.scan, m = sc.market, P = s.positions;
  const free = Math.max(0, SW.slots - P.length);
  const pct = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const allow = buyAllowed(env), L = [`📋【波段帳・收盤整理】${sc.date.slice(5).replace('-', '/')}`];
  if (!allow) L.push(`🚫 ${NO_BUY}`, `大盤 加權 ${px(m.close, true)}：日線${m.trend === 1 || sc.buyOk ? '多' : '空'}（只當觀察）`);
  else L.push(sc.buyOk ? `大盤 加權 ${px(m.close, true)}：日線多 ✅ 可以買` : `大盤 加權 ${px(m.close, true)}：日線空 ⛔ 今天不買（只處理持股）\n日線收盤站上 ${px(m.upper, true)} 才轉多`);
  // 要賣的先講
  const sell = P.filter(p => !swingChk(p) && (p.broke || p.expire)), soon = P.filter(p => !swingChk(p) && !p.broke && !p.expire && p.expireTomorrow);
  if (sell.length) {
    L.push('', '🔴 明天要賣・全部賣（09:00 前掛零股限價，參考今天收盤）：');
    for (const p of sell) L.push(`・${p.name} ${p.code} 收 ${px(p.last)}｜${p.broke ? `收盤跌破停損線 ${px(p.stop)}` : `持有滿 ${SW.maxDays} 天`}｜${swingShares(p)}`);
  }
  L.push(...swingChkLines(P));
  if (soon.length) { L.push('', '⏰ 下一個有成交的交易日滿 60 天（當天 13:20 前賣出）：'); for (const p of soon) L.push(`・${p.name} ${p.code}`); }
  // 買進名單
  const list = (sc.cands || []).filter(c => !P.some(p => p.code === c.code));
  if (allow && sc.buyOk) {
    L.push('', `🟢 明天買進（空位 ${free}/${SW.slots} 格，依 60 日強度排序）：`);
    if (!list.length) L.push('今天沒有符合條件的股票');
    else if (!free) L.push(`8 格都滿了，今天不買（符合 ${list.length} 檔）`);
    let cash = swingCash(env, P);
    list.slice(0, free).forEach((c, i) => {
      const z = swingSize(env, c.limit, c.stop, cash);
      if (z) cash -= z.amount;
      const sz = z ? (z.shares ? `${sharesTxt(z.shares)}（約 ${money(z.amount)}，停損約賠 ${money(z.riskAmt)}）${z.short ? '・現金不夠，已減量' : ''}` : '0 股：現金不夠，跳過') : '（Cloudflare 沒設定 CAPITAL，不算股數）';
      L.push(`${i + 1}. ${c.name} ${c.code} 收 ${px(c.close)}`, `   限價 ≤ ${px(c.limit)}｜${sz}`, `   停損：收盤 < ${px(c.stop)}（${pct(-c.riskPct)}）`);
    });
    const rest = list.slice(free, free + 5);
    if (free && rest.length) L.push(`備選（前面沒成交才考慮）：${rest.map(c => `${c.name} ${c.code}`).join('、')}`);
  }
  // 持倉
  if (P.length) {
    L.push('', `📌 持倉 ${P.length}/${SW.slots}（停損線已自動上調）：`);
    for (const p of P) {
      if (swingChk(p)) continue;      // 上面「先核對」已經列過
      if (p.err) { L.push(`・${p.name} ${p.code}：${p.err}`); continue; }
      L.push(`・${p.name} ${p.code} 收 ${px(p.last)}（${pct(p.pnlPct || 0)}）停損 ${px(p.stop)}${p.trailOn ? '（移動停利）' : ''}・第 ${p.days} 天${p.skip ? `（另有 ${p.skip} 天沒成交或沒資料，不算）` : ''}`);
    }
  }
  L.push('', '規則：只看收盤。收盤跌破停損線就賣；不分批、不設停利；日線翻空不賣。', DISCLAIMER);
  return L.join('\n');
}

// 盤中（每分鐘）：持倉接近停損線、13:20 預估收盤會跌破、滿 60 天
// 早上 08:35：提醒掛單（照昨天收盤名單：要賣的、要買的）
async function swingMorning(env, now) {
  const p = twParts(now);
  if (!env.KV || p.dow < 1 || p.dow > 5 || p.min < 515 || p.min > 535) return;
  const s = (await env.KV.get('swing', 'json')) || {};
  const today = todayYmd(now);
  // 「今天已提醒」另外存，不跟持倉放一起（以前在網頁按「已買」會把記號蓋掉，同一則再推一次）
  if (!s.scan || (await env.KV.get('swingMorning')) === today) return;
  const done = async L => { await sendTelegram(env, L.join('\n')); await env.KV.put('swingMorning', today); };   // 送成功才記；失敗下一分鐘再送
  // 名單必須是「上一個交易日」收盤的；比較舊就代表昨天的收盤掃描沒成功 → 不列買單，只提醒
  const prevDay = await prevTradeDay(now);
  if (s.scan.date < prevDay) {
    const old = (s.positions || []).filter(x => !swingChk(x) && (x.broke || x.expire));
    const L = [`⚠️【波段帳・名單過期】最新名單是 ${s.scan.date.slice(5).replace('-', '/')}，不是上一個交易日 ${prevDay.slice(5).replace('-', '/')} 的。`,
      buyAllowed(env) ? '🚫 今天先不要照舊名單買。' : `🚫 ${NO_BUY}。`];
    if (old.length) L.push('', `🔴 依 ${s.scan.date.slice(5).replace('-', '/')} 收盤本來就該賣的（賣之前先看最新價格）：`, ...old.map(x => `・${x.name} ${x.code} ${swingShares(x)}｜停損線 ${px(x.stop)}`));
    L.push(...swingChkLines(s.positions || []));
    if ((s.positions || []).length) L.push('', '持倉的停損線也還沒更新，13:20 的提醒會先用舊的停損線。');
    L.push('', `要補跑：打開 https://github.com/${SWING_WORKFLOW} → Run workflow，約 15 分鐘後收到新名單。`, DISCLAIMER);
    return done(L);
  }
  const P = s.positions || [], sc = s.scan;
  const sell = P.filter(x => !swingChk(x) && (x.broke || x.expire)), chk = swingChkLines(P);
  const free = Math.max(0, SW.slots - P.length);
  const list = buyAllowed(env) && sc.buyOk ? (sc.cands || []).filter(c => !P.some(x => x.code === c.code)).slice(0, free) : [];
  if (!sell.length && !list.length && !chk.length) return;
  const L = ['⏰【波段帳・開盤前掛單】09:00 第一次撮合（零股限價）'];
  if (sell.length) { L.push('', '🔴 賣出（全部賣，不分批）：'); for (const x of sell) L.push(`・${x.name} ${x.code} ${swingShares(x)}｜${x.broke ? `昨收 ${px(x.last)} 跌破停損線 ${px(x.stop)}` : '滿 60 天'}｜限價可掛昨收 ${px(x.last)}`); }
  L.push(...chk);
  if (list.length) {
    L.push('', '🟢 買進（照昨天收盤名單）：');
    let cash = swingCash(env, P);
    for (const c of list) {
      const z = swingSize(env, c.limit, c.stop, cash); if (z) cash -= z.amount;
      L.push(`・${c.name} ${c.code} 限價 ≤ ${px(c.limit)}${z && z.shares ? `｜${sharesTxt(z.shares)}` : ''}｜停損 收盤 < ${px(c.stop)}`);
    }
    L.push('09:05 還沒成交就刪單，不追高（回測：這樣跟開盤直接買的績效差不多）。', '成交後到波段帳頁按「✓ 已買」，系統才會開始追蹤停損線。');
  }
  L.push(DISCLAIMER);
  await done(L);
}
// 上一個交易日（YYYY-MM-DD）：用 Yahoo 加權指數日 K 的日期，國定假日也會算對；抓不到就用上一個平日
async function prevTradeDay(now) {
  const today = todayYmd(now);
  let t = now - 86400000;
  while ([0, 6].includes(twParts(t).dow)) t -= 86400000;
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=1mo', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    const ts = (await r.json()).chart.result[0].timestamp.map(x => todayYmd(x * 1000)).filter(d => d < today);
    if (ts.length) return ts[ts.length - 1];
  } catch (e) { console.log('查不到上一個交易日，改用上一個平日', e.message); }
  return todayYmd(t);
}

// 收盤名單保險：GitHub 的排程常常晚好幾個小時（2026-12-21 14:45 的掃描到 16:15 都沒跑）。
// 15:20 還沒收到今天的名單 → 有 GH_TOKEN 就請 GitHub 立刻補跑掃描；沒有就推播提醒你手動按 Run workflow。
// 17:30 還是沒有 → 再提醒一次（補跑也失敗的時候）。每天每段只做一次（KV 'swingKick'）。
const SWING_WORKFLOW = 'mangson09/stock-war-room/actions/workflows/swing-scan.yml';
async function swingKick(env, now) {
  const p = twParts(now);
  if (!env.KV || p.dow < 1 || p.dow > 5) return;
  const stage = p.min >= 920 && p.min < 930 ? 'kick' : p.min >= 1050 && p.min < 1060 ? 'late' : null;
  if (!stage) return;
  const today = todayYmd(now);
  const k = (await env.KV.get('swingKick', 'json')) || {};
  if (k[stage] === today) return;
  const s = (await env.KV.get('swing', 'json')) || {};
  if (s.scan && s.scan.date === today) return;   // 今天的名單已經到了（推播沒成功的話由 reportRetry 補送，不用重新掃描）
  k[stage] = today;
  await env.KV.put('swingKick', JSON.stringify(k));
  // 休市日：GitHub 掃到的日 K 不是今天 → 不會推播，這裡也不吵你（大盤今天沒開，就沒有今天的 1 小時狀態）
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=5d', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const t = ((((await r.json()).chart || {}).result || [])[0] || {}).timestamp || [];
    if (t.length && todayYmd(t[t.length - 1] * 1000) !== today) return;
  } catch (e) { /* 查不到就照常補跑 */ }
  let ok = false, why = '';
  if (stage === 'kick' && env.GH_TOKEN) {
    try {
      const r = await fetch(`https://api.github.com/repos/${SWING_WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'war-room-worker', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'main' }),
      });
      ok = r.status === 204;
      if (!ok) why = 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120);
    } catch (e) { why = e.message; }
  }
  if (!env.BOT_TOKEN || !env.CHAT_ID) return;
  const link = 'https://github.com/' + SWING_WORKFLOW;
  const msg = ok
    ? '⏳【波段帳】GitHub 14:45 的收盤掃描還沒跑，已自動請它補跑，名單約 3 分鐘後送到。'
    : stage === 'kick'
      ? `⚠️【波段帳】15:20 還沒收到今天的收盤名單（GitHub 排程延遲）。${env.GH_TOKEN ? `自動補跑失敗：${why}。` : ''}\n請打開 ${link} → Run workflow → Run workflow，約 3 分鐘後名單會送到。`
      : `⚠️【波段帳】17:30 還是沒收到今天的收盤名單。請打開 ${link} → Run workflow 手動跑一次。`;
  await sendTelegram(env, msg);
}

// 總經雷達也一樣：GitHub 排程晚了 → 08:15 還沒有今天的盤前雷達、22:15 還沒有盤後雷達，就請 GitHub 補跑（要 GH_TOKEN）或推播提醒。
const RADAR_WORKFLOW = 'mangson09/stock-war-room/actions/workflows/radar.yml';
async function radarKick(env, now) {
  const p = twParts(now);
  if (!env.KV || p.dow < 1 || p.dow > 5) return;
  const mode = p.min >= 495 && p.min < 505 ? 'morn' : p.min >= 1335 && p.min < 1345 ? 'eve' : null;
  if (!mode) return;
  const today = todayYmd(now);
  const k = (await env.KV.get('swingKick', 'json')) || {};
  if (k['radar-' + mode] === today) return;
  const R = (await env.KV.get('radar', 'json')) || {};
  const c = R.cur;
  if (c && c.mode === mode && c.made && todayYmd(Date.parse(c.made)) === today) return;   // 今天這一次已經到了
  k['radar-' + mode] = today;
  await env.KV.put('swingKick', JSON.stringify(k));
  let ok = false, why = '';
  if (env.GH_TOKEN) {
    try {
      const r = await fetch(`https://api.github.com/repos/${RADAR_WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'war-room-worker', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'main', inputs: { mode } }),
      });
      ok = r.status === 204;
      if (!ok) why = 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120);
    } catch (e) { why = e.message; }
  }
  if (!env.BOT_TOKEN || !env.CHAT_ID) return;
  const name = mode === 'morn' ? '盤前雷達（07:40）' : '盤後雷達（21:40）';
  await sendTelegram(env, ok
    ? `⏳【總經雷達】GitHub 的${name}還沒跑，已自動請它補跑，幾分鐘後送到。`
    : `⚠️【總經雷達】${name}還沒跑（GitHub 排程延遲）。${env.GH_TOKEN ? `自動補跑失敗：${why}。` : ''}\n請打開 https://github.com/${RADAR_WORKFLOW} → Run workflow → mode 填 ${mode} → Run workflow。`);
}

// ══════════════════════════════════════════════
// 處理帳掛單價推播（2026-12-22 Manson 要的）
// ══════════════════════════════════════════════
// 每天算好的掛單表（處理帳頁「📌 掛單價推播」貼上 → 存在 KV 'orders'）：
//   rows: [{ code, name, b1 第一批 1/3, b2 第二批 1/3, keep 收盤 ≥ 這個價就留最後 1/3, stop 停損, stopBy '1h'（1 小時收盤）或 'close'（日收盤） }]
// 盤中每分鐘看今天最高／最低價：
//   最高 ≥ 第一批、第二批 → 通知（每檔每種每天一次）
//   最低 ≤ 停損 → 提醒「規則看收盤，先不賣」
//   10:00、11:00、12:00、13:00 每根 1 小時 K 收完：停損看 1 小時收盤的，現價 < 停損 → 停損成立
//   13:32 收盤後：一則總結（每檔收盤 vs 保留線、停損）
const ORDERS_MAX_AGE_DAYS = 4;   // 表超過 4 天沒更新就不推（避免用很舊的價位）
async function ordersApi(request, env, cors) {
  const res = (o, status = 200) => jsonRes(cors, o, status);
  const no = await guard(request, env, cors);
  if (no) return no;
  if (request.method === 'GET') return res((await env.KV.get('orders', 'json')) || { rows: [] });
  if (request.method !== 'POST') return res({ error: '不支援' }, 405);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }
  const n = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  const rows = [];
  for (const r of (b.rows || []).slice(0, 20)) {
    if (!/^\d{4,6}[A-Z]?$/.test(r.code || '')) return res({ error: '代號格式錯誤：' + r.code }, 400);
    rows.push({ code: r.code, name: String(r.name || r.code).slice(0, 12), b1: n(r.b1), b2: n(r.b2), keep: n(r.keep), stop: n(r.stop), stopBy: r.stopBy === 'close' ? 'close' : '1h' });
  }
  const o = { date: /^\d{4}-\d\d-\d\d$/.test(b.date || '') ? b.date : todayYmd(Date.now()), set: new Date().toISOString(), rows };
  await env.KV.put('orders', JSON.stringify(o));
  return res(o);
}

async function ordersWatch(env, now) {
  const T = twParts(now);
  // 13:35 收盤後到 14:00：只在收盤總結還沒送成功時補送
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || T.dow < 1 || T.dow > 5 || T.min < 540 || T.min >= 840) return;
  const o = await env.KV.get('orders', 'json');
  if (!o || !o.rows || !o.rows.length) return;
  const today = todayYmd(now);
  if ((Date.parse(today) - Date.parse(o.date)) / 86400000 > ORDERS_MAX_AGE_DAYS) return;
  const min = T.min, fired = firedToday(await env.KV.get('ordersFired', 'json'), today);
  if (min > 815 && fired.sum === today) return;
  // 上市、上櫃都問一次（不用記哪一檔在哪個市場；問錯的那邊不會回資料）
  const ex = o.rows.flatMap(r => [`tse_${r.code}.tw`, `otc_${r.code}.tw`]).join('|');
  const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  const live = {};
  for (const m of j.msgArray || []) {
    const t = parseInt(m.tlong, 10);
    if (!t || dayStart(t) !== dayStart(now)) continue;
    // 剛好沒成交時 z 是 "-"：改用最佳買價，再不行就用開盤價
    const bid = num(String(m.b || '').split('_')[0]);
    live[m.c] = { z: num(m.z) || bid || num(m.o), h: num(m.h), l: num(m.l), y: num(m.y) };
  }
  const msgs = [];
  const fire = (k, text, meta) => { if (fired[k] !== today) msgs.push([k, text, meta]); };
  const tbl = `（${o.date.slice(5).replace('-', '/')} 的掛單表）`;
  const hourEnd = [600, 660, 720, 780].find(m => min >= m && min < m + 3);   // 每根 1 小時 K 收完後 3 分鐘內確認
  const closed = min >= 812;                                                  // 13:32 後：今天收盤價
  for (const row of o.rows) {
    const lv = live[row.code];
    if (!lv || !lv.z) continue;
    const head = `${row.name} ${row.code} 現價 ${px(lv.z)}`;
    const stopTxt = row.stop ? `停損：${row.stopBy === 'close' ? '收盤' : '1 小時收盤'} < ${px(row.stop)}` : '';
    if (row.b1 && lv.h >= row.b1)
      fire(row.code + ':b1', `🟠【處理帳・到第一批 1/3】${head}\n今天最高 ${px(lv.h)} 已到第一批 ${px(row.b1)}。\n動作：有掛限價單的話應該已成交（到元大 App 確認）；還沒掛的現在掛 ${px(row.b1)} 賣 1/3。${row.b2 ? `下一批 ${px(row.b2)}。` : ''}\n${tbl}\n${DISCLAIMER}`);
    if (row.b2 && lv.h >= row.b2)
      fire(row.code + ':b2', `🟠【處理帳・到第二批 1/3】${head}\n今天最高 ${px(lv.h)} 已到第二批 ${px(row.b2)}。\n動作：有掛單應該已成交；沒掛的現在掛 ${px(row.b2)} 再賣 1/3。${row.keep ? `最後 1/3：收盤 ≥ ${px(row.keep)} 就留著。` : ''}\n${tbl}\n${DISCLAIMER}`);
    if (row.stop && lv.l <= row.stop && !closed)
      fire(row.code + ':touch', `🟤【處理帳・盤中碰到停損價】${head}\n今天最低 ${px(lv.l)}，碰到停損價 ${px(row.stop)}。\n規則看${row.stopBy === 'close' ? '收盤（13:30）' : ' 1 小時收盤（每個整點）'}：盤中碰到先不賣，不要殺低。收完會再通知。\n${tbl}\n${DISCLAIMER}`);
    if (row.stop && row.stopBy === '1h' && hourEnd != null && lv.z < row.stop)
      fire(row.code + ':h' + hourEnd, `🔴【處理帳・1 小時收盤跌破停損】${head}\n${Math.floor(hourEnd / 60)}:00 收完的這根 1 小時 K 收在 ${px(lv.z)}，低於停損 ${px(row.stop)}，停損成立。\n動作：照出場表處理剩下的持股（原則每次賣 1/3，不要一天全賣）。\n${tbl}\n${DISCLAIMER}`, { set: o.set, until: hourEnd + 60 });
  }
  // 收盤總結（一則）
  if (closed && fired.sum !== today) {
    const L = [`📋【處理帳・收盤對照掛單表】${today.slice(5).replace('-', '/')} ${tbl}`];
    for (const row of o.rows) {
      const lv = live[row.code];
      if (!lv || !lv.z) { L.push(`・${row.name}：抓不到收盤價`); continue; }
      const t = [];
      if (row.b1) t.push(lv.h >= row.b1 ? `第一批 ${px(row.b1)} ✓到了` : `第一批 ${px(row.b1)} 沒到`);
      if (row.b2) t.push(lv.h >= row.b2 ? `第二批 ${px(row.b2)} ✓到了` : `第二批 ${px(row.b2)} 沒到`);
      if (row.keep) t.push(lv.z >= row.keep ? `收盤 ≥ 保留線 ${px(row.keep)} → 最後 1/3 留著` : `保留線 ${px(row.keep)} 沒站上`);
      if (row.stop) t.push(lv.z < row.stop ? `🔴 收盤 < 停損 ${px(row.stop)}${row.stopBy === 'close' ? ' → 明天照表賣' : ''}` : `停損 ${px(row.stop)} 守住`);
      L.push(`・${row.name} ${row.code} 收 ${px(lv.z)}${lv.y ? `（${((lv.z / lv.y - 1) * 100).toFixed(1)}%）` : ''}｜${t.join('｜')}`);
    }
    L.push('明天的掛單價要重算：新表貼到處理帳頁的「📌 掛單價推播」。', DISCLAIMER);
    msgs.push(['sum', L.join('\n')]);
  }
  // 1 小時收盤跌破是「已經發生的事」，過了那 3 分鐘照樣補送，但只到下一個整點、而且掛單表沒換過
  await deliver(env, 'ordersFired', fired, msgs, today, { now, keep: (k, x) => {
    if (x.until) return x.set !== o.set ? '掛單表已經更新' : min >= x.until || closed ? '已經有更新的 1 小時收盤' : '';
    const code = k.split(':')[0];
    return !o.rows.some(r => r.code === code) ? '掛單表已經沒有這檔' : !live[code] && !closed ? 'hold' : '條件已經不成立';
  } });
}

// 盤中檢查分兩種結果：
//   ① 停損線可以直接比 → 照規則提醒（接近、預估跌破、滿 60 天），同時成立就合成一則
//   ② 不能確定（減資、分割、缺資料、沒成交…）→ 只發一則「先核對」，列出全部原因，不附股數、不叫你賣
async function swingIntraday(env, now) {
  if (!env.KV || !isMarketOpen(now)) return;
  const s = (await env.KV.get('swing', 'json')) || {};
  const P = s.positions || [];
  if (!P.length) return;
  const min = twParts(now).min, today = todayYmd(now), late = min >= 800;
  // 多問一個加權指數（t00），用來分辨「休市」「整批行情抓不到」「只有這檔沒行情」
  const ex = ['tse_t00.tw', ...P.map(p => `${p.mkt === 'otc' ? 'otc' : 'tse'}_${p.code}.tw`)].join('|');
  let rows = [];
  try {
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
    rows = (await r.json()).msgArray || [];
  } catch (e) { console.log('波段盤中行情抓不到', e.message); }
  const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  const isToday = m => !m.tlong || dayStart(parseInt(m.tlong, 10)) === dayStart(now);
  const idx = rows.find(m => m.c === 't00');
  if (idx && !isToday(idx)) return;      // 大盤今天沒有行情 = 休市（或 09:00 剛開盤還沒更新），不吵你
  const live = {};
  for (const m of rows) {
    if (m.c === 't00' || !isToday(m)) continue;
    // 剛好沒成交時 z 是 "-"：改用最佳買價（跟處理帳一樣）。traded = 今天真的有成交過
    live[m.c] = { z: num(m.z) || num(String(m.b || '').split('_')[0]), traded: num(m.z) != null || num(m.v) != null, y: num(m.y), u: num(m.u), w: num(m.w) };
  }
  const fired = firedToday(await env.KV.get('swingFired', 'json'), today), before = JSON.stringify(fired);
  const msgs = [];
  const known = k => fired[k] === today;       // 真的送出去過才算；沒送成功的下面會重新判斷
  const fire = (k, text) => { if (fired[k] !== today) msgs.push([k, text]); };
  // 同一個原因一天只在風險變高時再提醒：0 只是待核 → 1 低於舊停損線 → 2 13:20 還在線下。風險下降不重發；換了原因算新事件
  const check = (key, lv, text) => {
    for (let k = lv + 1; k <= 2; k++) if (known(`${key}:${k}`)) return;
    fire(`${key}:${lv}`, text);
  };
  if (!Object.keys(live).length && !idx) {
    if (late) fire('batch', `⚪【波段・行情抓不到】到 13:20 整批行情都抓不到，今天無法檢查 ${P.length} 檔持倉的停損。請到券商 App 自己看一下。\n${DISCLAIMER}`);
    return deliver(env, 'swingFired', fired, msgs, today, { before, now, keep: () => 'hold' });
  }
  for (const p0 of P) {
    const lv = live[p0.code] || {}, z = lv.z, C = swingDoubt(p0, lv, today);
    const exr = C.hard.length ? 1 : exRatio(p0, lv, today);
    const p = exr === 1 || !p0.stop ? p0 : { ...p0, stop: ceilTick(p0.stop * exr) };
    if (exr !== 1) fired.exr = { day: today, ids: { ...((fired.exr && fired.exr.ids) || {}), [p0.id]: Math.round(exr * 1e4) / 1e4 } };   // 收盤掃描時核對用
    // 今天有成交才算多持有一天（停牌、整天沒成交不算進 60 天）
    const isNew = p.lastDate && p.lastDate < today, day = (p.days || 1) + (isNew && lv.traded ? 1 : 0);
    const due = day >= SW.maxDays && min >= 795;
    const maybeDue = !due && min >= 795 && isNew && !lv.traded && day + 1 >= SW.maxDays;
    const under = z != null && p.stop && z < p.stop, near = z != null && p.stop && z < p.stop * 1.02;
    const noQuote = z == null && late;
    const danger = under ? (late ? 2 : 1) : 0;
    if (C.hard.length || (C.soft.length && (near || due)) || noQuote) {
      const why = C.hard.map(x => x[1]).concat(C.soft);
      if (noQuote) why.push('到 13:20 都沒有成交價，可能停牌或資料中斷。');
      const L = [`${under ? '🟠' : '🟡'}【波段・請先核對，再決定】${p.name} ${p.code} 現價 ${z == null ? '沒有' : px(z)}`, ...why.map(x => '・' + x)];
      if (p.stop) L.push(`上次的停損線 ${px(p.stop)}${C.hard.length ? '（可能還沒換算，不能直接比）' : ''}`);
      if (under) L.push('現價低於這條線：可能是真的跌破，也可能只是價格換算的問題，請馬上核對。');
      if (due) L.push(C.hard.length ? '持有天數可能已滿 60 天，也請一起核對。' : `持有天數已滿 ${SW.maxDays} 天。`);
      if (maybeDue) L.push('今天還沒看到成交，先不算一天；如果有成交，今天就是第 60 天。');
      L.push('請到券商 App 核對今天的參考價、股數和公司公告，再決定要不要賣。', DISCLAIMER);
      const sig = C.hard.length ? C.hard.map(x => x[0]).sort().join('+') : noQuote ? 'noq' : 'soft';
      check(`${p.id}:chk:${sig}`, danger, L.join('\n'));
      continue;
    }
    if (z == null) continue;
    const head = `${p.name} ${p.code} 現價 ${px(z)}｜停損線 ${px(p.stop)}${exr === 1 ? '' : `（今天除權息，已從 ${px(p0.stop)} 換算）`}｜${swingShares(p)}`;
    if (late && under)
      fire(p.id + ':close', `🔴【波段・預估收盤跌破停損】${head}\n${due ? `今天也滿 ${SW.maxDays} 天。\n` : ''}動作：現在就掛零股限價賣出「全部」（波段帳不分批；可掛現價或低一檔）。零股 13:30 收盤，沒有收盤集合競價。\n沒賣掉的話，13:40～14:30 改掛盤後零股。\n${DISCLAIMER}`);
    else if (due && !known(p.id + ':close'))
      fire(p.id + ':exp', `⏰【波段・今天滿 ${SW.maxDays} 天】${head}\n動作：13:25 前掛零股限價賣出（零股沒有收盤集合競價，13:30 就收了）。\n${DISCLAIMER}`);
    else if (!late && near)
      fire(p.id + ':near', `🟠【波段・接近停損線】${head}\n${under ? '已經在停損線下面，' : '距離停損線不到 2%，'}但規則是看收盤：先不用賣，13:20 會再確認一次。\n${DISCLAIMER}`);
  }
  await deliver(env, 'swingFired', fired, msgs, today, { before, now, keep: k => {
    const p = P.find(x => k.startsWith(x.id + ':'));
    return !p ? '已經不是持倉' : !live[p.code] || live[p.code].z == null ? 'hold' : '條件已經不成立，或這檔改成先核對';
  } });
}
// 減資、分割過的持倉，記的還是舊股數：不顯示，免得照錯的數字掛單
function swingShares(p) { return p.sf && Math.abs(p.sf - 1) > 1e-6 ? '股數請看券商 App（曾減資或分割）' : sharesTxt(p.shares); }
// 今天的價格能不能跟上次的停損線比？hard = 一定要先核對；soft = 平常不吵你，碰到停損或到期時才一起提醒
//   ※ war.js 的 needCheck 用同一套 hard 規則，改這裡要一起改
function swingDoubt(p, lv, today) {
  const hard = [], soft = [], md = d => d.slice(5).replace('-', '/');
  // chk 是收盤掃描給的代號；舊版掃描沒有 chk，就看文字；看不懂的代號一律當成要核對
  const chk = p.chk || (/減資|分割/.test(p.err || '') ? 'split' : null);
  if (chk && !['stale', 'data'].includes(chk)) hard.push([chk, p.err || '收盤掃描標記這檔要先核對。']);
  else if (chk) soft.push(p.err || '上次收盤掃描沒有更新這檔。');
  const scanned = p.adj && p.last && p.lastDate && p.lastDate < today;    // 沒有 adj = 買進後還沒掃描過，p.last 是買進價，不能比
  if (scanned) {
    let t = Date.parse(today + 'T00:00:00Z') - 86400000;
    while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400000;
    const prev = p.lastDate === new Date(t).toISOString().slice(0, 10);   // 上次掃描就是前一個平日
    const ref = lv.y || (lv.u && lv.w ? (lv.u + lv.w) / 2 : null), q = ref ? ref / p.last : null;
    // 每天漲跌最多 10%：參考價跟上次收盤差 11% 以上，一定有別的原因。只隔一天的話，參考價變高也不正常（除息只會變低）
    if (q && (q <= 0.89 || q >= 1.11 || (prev && q > 1.015))) hard.push(['ref', `今天參考價 ${px(ref)} 跟 ${md(p.lastDate)} 收盤 ${px(p.last)} 差太多，可能是減資、分割或換股，也可能前幾天沒掃描到。`]);
    else if (!q && lv.z != null) soft.push('今天查不到參考價，沒辦法確認有沒有除權息或減資。');
    else if (q && !prev && Math.abs(q - 1) > 0.003) soft.push(`停損線是 ${md(p.lastDate)} 算的，之後可能有除權息還沒換算。`);
  }
  if (!p.stop && (p.lastDate || '') < today) hard.push(['nostop', '這檔沒有停損線，系統沒辦法幫你看停損。']);
  if (lv.z != null && !lv.traded) soft.push('現價是別人掛的買價，今天還沒看到成交。');
  return { hard, soft };
}
// 今天是不是除權息日？是的話回傳「參考價 ÷ 昨天收盤」，停損線要乘這個比例（收盤掃描 14:45 才會更新，盤中先在這裡換算）
//   p.last／p.lastDate = 上次掃描的收盤；lv.y = 證交所的昨收或參考價；lv.u／lv.w = 今天漲停／跌停價（用參考價算的）
//   ※ war.js 的 exRatio 是同一套，改這裡要一起改
function exRatio(p, lv, today) {
  if (!p.adj || !p.last || !p.lastDate || p.lastDate >= today) return 1;   // 沒有 adj = 買進後還沒掃描過，p.last 是買進價不是收盤價，不能比
  // 只有上次掃描是「前一個平日」才比；掃描漏跑時，舊收盤跟今天參考價的差是正常漲跌，不能當成除權息
  let t = Date.parse(today + 'T00:00:00Z') - 86400000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400000;
  if (p.lastDate !== new Date(t).toISOString().slice(0, 10)) return 1;
  let r = 1;
  if (lv.y && lv.y < p.last) r = lv.y / p.last;
  if (lv.u && lv.w) { const m = (lv.u + lv.w) / 2 / p.last; if (m < 0.985) r = Math.min(r, m); }   // 漲跌停有跳動單位誤差，差 1.5% 以上才算
  return r < 0.997 && r > 0.5 ? r : 1;
}

// ══════════════════════════════════════════════
// 總經雷達：GitHub Actions 每天 21:40（盤後）和 07:40（盤前）算好綜合燈號送來，
// 這裡存起來、配上波段帳和處理帳的持股，推播「下一步」；盤中每 5 分鐘盯觸發價，綜合判斷可能改變時立刻通知。
// ══════════════════════════════════════════════
async function radarApi(request, url, env, cors) {
  const res = (o, status = 200) => jsonRes(cors, o, status);
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/radar\/?/, '');
  const R = (await env.KV.get('radar', 'json')) || {};
  if (request.method === 'GET') return res({ radar: radarSafe(R.cur, env) || null, prev: radarSafe(R.prev, env) || null });
  if (request.method !== 'POST' || route !== 'ingest') return res({ error: '不支援' }, 404);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }
  const prev = R.cur && (R.cur.date !== b.date || R.cur.mode !== b.mode) ? R.cur : R.prev || null;
  // 先存、再推播（跟收盤名單一樣）；盤中推過的觸發價另外存在 radarFired
  const next = { cur: b, prev, at: new Date(Date.now()).toISOString(), pushed: R.pushed || {} };
  await env.KV.put('radar', JSON.stringify(next));
  const pk = b.date + ':' + b.mode, force = url.searchParams.get('force') === '1';
  if (!env.BOT_TOKEN || !env.CHAT_ID || (!force && next.pushed[pk] === true)) return res({ ok: true, sent: false });
  const r = await pushReport(env, 'radarPush', pk, () => radarReport(env, b), force);
  return r.error ? res({ ok: false, saved: true, sent: false, error: r.status === 'unknown' ? '雷達已存好，不確定推播有沒有送到' : '雷達已存好，推播失敗，稍後自動補送' }, 502) : res({ ok: true, sent: r.sent });
}
// 不開新倉期間：雷達只留市場狀態，拿掉進場、照名單買、恢復買進這類字句（以前存的舊雷達也一樣）
//   ※ war.js 的 radarSafe 是同一套，改這裡要一起改
function radarSafe(b, env) {
  if (!b || buyAllowed(env)) return b;
  const long = b.tt && b.tt.trend === 1, low = ['red', 'orange'].includes((b.state || {}).lvl);
  return { ...b, head: low ? '防守，反彈減碼' : long ? '大盤偏多，只觀察' : '觀望',
    A: { ...b.A, swingMult: 0, swing: `${NO_BUY}。大盤日線${long ? '多' : '空'}，只當觀察。` },
    triggers: (b.triggers || []).map(t => ({ ...t, why: String(t.why).replace(/（收盤確認後[^）]*）/, '') })) };
}

// 處理帳每檔的下一個賣點（用 Worker 盤中算的 1 小時／日線翻轉價），只列明天漲跌停內摸得到的
async function radarHoldLines(env) {
  const state = (await env.KV.get('state', 'json')) || { sym: {} };
  const sw = (await env.KV.get('swing', 'json')) || {};
  const hold = (sw.scan && sw.scan.hold) || [];
  const L = [];
  for (const h of hold) {
    if (h.err || !h.close) continue;
    const st = state.sym[h.code] || {};
    const lim = h.close * 1.1;
    // 只用規則上的價位，不自己編賣價：
    //   1 小時偏空 → 反彈到 1 小時翻多價（減碼價）賣 1/3（超過明天漲停就不列）
    //   1 小時偏多 → 1 小時收盤跌破 1 小時翻空價才賣 1/3；分批停利價看處理帳頁
    //   日線翻多價 = 「最後 1/3 要不要留」的門檻，不是賣點
    let act;
    if (st.hTrend === -1 && st.hUpper) act = st.hUpper <= lim ? `反彈到 ${px(st.hUpper)}（1 小時翻多價）賣 1/3` : `1 小時翻多價 ${px(st.hUpper)} 超過明天漲停，先不掛`;
    else if (st.hTrend === 1 && st.hLower) act = `1 小時偏多：1 小時收盤跌破 ${px(st.hLower)} 才賣 1/3`;
    else act = '1 小時狀態還沒算出來，看處理帳頁';
    const keep = h.trend === 1 ? `日線多：最後 1/3 收盤跌破 ${px(h.lower)} 才出` : `最後 1/3：收盤站上 ${px(h.upper)}（日線翻多）才留`;
    L.push(`・${h.name} 收 ${px(h.close)}｜${act}｜${keep}`);
  }
  return L;
}

async function radarReport(env, b0) {
  const b = radarSafe(b0, env);
  const s = b.state, T = b.mode === 'morn' ? '盤前' : '盤後';
  const L = [`📡【總經雷達・${T}】根據 ${b.date.slice(5).replace('-', '/')} 收盤${b.mode === 'morn' ? '＋今早美股' : ''}`];
  L.push(`結論：${s.icon} ${s.label}（分數 ${b.score > 0 ? '+' : ''}${b.score}）→ ${b.head}`);
  if (b.change) L.push(`燈號變化：${b.change}`);
  if (b.bottom) L.push('🔵 出現止跌訊號（融資大減或帶量破底翻紅）');
  L.push('', '▶ 下一步');
  L.push(`・波段帳新倉：${b.A.swing}`);
  L.push(`・波段帳已買的：${b.A.swingHeld}`);
  L.push(`・處理帳：${b.A.hold}`);
  try { const H = await radarHoldLines(env); if (H.length) L.push(...H, '（分批停利價請看處理帳頁或另外算好的掛單表）'); } catch (e) {}
  const sw = (await env.KV.get('swing', 'json')) || {};
  for (const p of sw.positions || []) if (swingChk(p)) L.push(`・${p.name}（波段帳）：先核對，停損線還不能用`); else if (p.stop) L.push(`・${p.name}（波段帳）收 ${px(p.last)}｜停損：收盤 < ${px(p.stop)}`);
  if (b.levels) {
    L.push('', `▶ 加權指數 ${Math.round(b.levels.close).toLocaleString('en-US')} 的關鍵價`);
    if (b.levels.up.length) L.push('上方：' + b.levels.up.map(x => `${x.p.toLocaleString('en-US')}（${x.why}）`).join('、'));
    if (b.levels.down.length) L.push('下方：' + b.levels.down.map(x => `${x.p.toLocaleString('en-US')}（${x.why}）`).join('、'));
    L.push('盤中碰到這些價位，會再通知你綜合判斷有沒有變。');
  }
  const u = b.us || {}, n = b.night;
  const ch = x => x ? `${x.ch >= 0 ? '+' : ''}${(x.ch * 100).toFixed(1)}%` : '—';
  L.push('', `▶ 國際：費半 ${ch(u.sox)}、標普 ${ch(u.spx)}、台積 ADR ${ch(u.tsm)}${u.tsm && u.tsm.tw ? `（約台股 ${px(u.tsm.tw)}）` : ''}、美元 ${u.dxy ? u.dxy.c.toFixed(2) : '—'}、台幣 ${u.twd ? u.twd.c.toFixed(2) : '—'}${n && n.last ? `、夜盤台指 ${Math.round(n.last).toLocaleString('en-US')}（${n.chg >= 0 ? '+' : ''}${Math.round(n.chg)}）` : ''}`);
  const red = b.lights.filter(x => x.v < 0 && x.w), green = b.lights.filter(x => x.v > 0 && x.w);
  if (red.length) L.push('', '🔴 偏空的燈：', ...red.map(x => `・${x.name}：${x.why}`));
  if (green.length) L.push('', '🟢 偏多的燈：', ...green.map(x => `・${x.name}：${x.why}`));
  L.push('', '完整燈號：戰情室首頁「總經雷達」', DISCLAIMER);
  return L.join('\n');
}

// 盤中（09:00–13:30）每 5 分鐘：加權指數碰到觸發價 → 通知「綜合判斷可能改變」＋該怎麼做
async function radarWatch(env, now) {
  if (!env.KV || !isMarketOpen(now)) return;
  const min = twParts(now).min;
  if (min % 5 !== 0) return;
  const R = (await env.KV.get('radar', 'json')) || {};
  const b = radarSafe(R.cur, env), allow = buyAllowed(env);
  if (!b || !b.triggers || !b.triggers.length) return;
  const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  const m = (j.msgArray || [])[0];
  const z = m && parseFloat(m.z), y = m && parseFloat(m.y);
  if (!(z > 0)) return;
  const today = todayYmd(now);
  // 今天推過的觸發價另外存，不跟雷達放一起（不然會把剛送來的新雷達蓋回舊的）
  const F0 = (await env.KV.get('radarFired', 'json')) || {};
  const F = F0.day === today ? F0 : { day: today, k: R.firedDay === today ? R.fired || {} : {} };
  const msgs = [];
  for (const t of b.triggers.filter(t => t.sym === 'TAIEX')) {
    const hit = t.op === '>' ? z > t.p : z < t.p;
    const k = `${t.op}${t.p}`;
    if (!hit || F.k[k]) continue;
    const s = b.state, up = t.dir > 0;
    const act = !allow ? (up ? `${NO_BUY}。處理帳：反彈到減碼價就賣 1/3。` : `${NO_BUY}。已買的照停損線，看收盤；處理帳不殺低，等反彈到減碼價。`) : up
      ? (b.tt && b.tt.trend !== 1
        ? (t.key ? `波段帳：今天收盤若站穩 ${t.p.toLocaleString('en-US')}，日線翻多，今晚名單出來後明天照單買（${b.bottom ? '先用一半風險' : '照雷達倍數'}）。盤中先不追。` : '波段帳：大盤日線還是空，先不買；處理帳：反彈正是減碼的時機，照減碼價賣 1/3。')
        : '波段帳：照原本名單和風險；不要追高加碼。處理帳：反彈到減碼價就賣 1/3。')
      : (b.tt && b.tt.trend === 1
        ? (t.key ? `波段帳：今天收盤若還在 ${t.p.toLocaleString('en-US')} 之下，日線翻空，明天起暫停買新股。已買的照停損線，看收盤。` : '波段帳：今天名單先別加碼，已買的照停損線看收盤。處理帳：不殺低，等反彈。')
        : '波段帳：本來就不買。處理帳：不在大跌當天追殺（看收盤），等下一次反彈到減碼價再賣 1/3。');
    msgs.push([k, `${up ? '🟢' : '🔴'}【總經雷達・盤中】加權 ${Math.round(z).toLocaleString('en-US')}（${y > 0 ? ((z / y - 1) * 100).toFixed(1) + '%' : ''}）${t.why}\n目前燈號 ${s.icon}${s.label}（${b.date.slice(5)} ${b.mode === 'morn' ? '盤前' : '盤後'}算的）。這個價位收盤守住的話，今晚燈號可能${up ? '升級' : '降級'}。\n動作：${act}\n${DISCLAIMER}`]);
  }
  // 送成功才記；失敗的 5 分鐘後價位還在就再送
  let sent = 0;
  for (const [k, x] of msgs.slice(0, 3)) { try { await sendTelegram(env, x); F.k[k] = min; sent++; } catch (e) { console.log(e.message); } }
  if (sent) await env.KV.put('radarFired', JSON.stringify(F));
}
