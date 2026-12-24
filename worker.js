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
const VERSION = '2026-12-24-b10';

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
// 執行紀錄只留「哪一步、什麼種類的錯誤」。原本的錯誤訊息可能帶到股票代號，資料壞掉時還會帶到持倉內容的片段
//   跟 worker-safe.js 的同名函式一樣，改這裡要一起改
const ERR_KIND = ['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError', 'TimeoutError', 'AbortError'];
function errKind(e) {
  const code = (String((e && e.message) || '').match(/(?:HTTP|failed:) ([1-5]\d\d)\b/) || [])[1], name = e && e.name;
  return [ERR_KIND.includes(name) ? name : '未知錯誤', code && 'HTTP ' + code, e && e.unknown === true && '結果不明', e && e.locked === true && '停用中或過了期限'].filter(Boolean).join(' ');
}
// 哪一個功能出錯：只用下面這幾個固定名稱
const stepOf = request => ['swing', 'orders', 'radar', 'backup', 'fugle', 'version', 'test', 'analyze', 'alerts'].find(x => (request.url.split('?')[0].split('/')[3] || '') === x) || '行情轉接';
const jsonRes = (cors, o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
// 需要密碼的功能共用：沒設定好或密碼不對就回錯誤，通過回傳 null
async function guard(request, env, cors, needKv = true) {
  if (needKv && !env.KV) return jsonRes(cors, { error: 'Worker 還沒綁定 KV' }, 501);
  if (!env.WAR_KEY) return jsonRes(cors, { error: 'Worker 還沒設定 WAR_KEY（密碼）' }, 501);
  if (!(await keyOk(request, env))) return jsonRes(cors, { error: '密碼不對' }, 401);
  return null;
}

// 停用（維護模式）：Manson 在 Cloudflare 加 Text 變數 MAINT = 維護中。所有提醒停掉，掃描、雷達、持倉、掛單表都不收。
//   停用時只會寫自己的紀錄：safeMode（停用記號）、lockPush（停用通知有沒有送出）、rescue（人工救回要貼哪幾項）；按「推播測試」會再寫 lastTest
// 停用記號 safeMode：維護模式、安全退回版、或發現排程中斷過，都會留下。記號還在就視同停用，
//   要等 resumeFromSafe 把舊事件清完、刪掉記號，提醒和資料接收才一起恢復
const inMaint = env => env.MAINT === '維護中';
//   beat 從來沒有寫過 = 剛裝好、排程還沒跑過第一次檢查，也不收修改（first）。rescue = 人工救回開始了、還沒核對完
async function frozen(env) {
  if (inMaint(env)) return { maint: true };
  const mark = await env.KV.get('safeMode');
  if (mark) return { safe: true, ...(markOf(mark).why === 'rescue' ? { rescue: true } : {}) };
  const keep = await rescueBase(env);
  if ((keep && (keep.bad || !baseEnd(keep))) || await env.KV.get('rescue')) return { safe: true, rescue: true };      // 記號不見了、救回的底稿或計畫還在：一樣鎖住
  const now = Date.now(), b = await readBeat(env, now);
  return !b ? { gap: true, first: true } : b.bad ? { gap: true, bad: true } : beatGap(b, now) ? { gap: true, at: b.at } : null;
}
// 停用記號的內容。壞掉、讀不懂的還是算「有記號」，只是沒有原因
function markOf(mark) { try { return JSON.parse(mark) || {}; } catch (e) { return {}; } }
// 時間能不能用：要是正常的數字，不能比現在還晚（不同機器的時鐘可能差一點，容許 5 秒），也不能是很多年以前
const CLOCK = 5000, okTime = (t, now) => typeof t === 'number' && isFinite(t) && t <= now + CLOCK && t > 1577808000000;
// 排程心跳：null = 從來沒有寫過；bad = 內容壞掉或時間不合理，不能當作排程正常。KV 讀不到會丟出錯誤，不當成沒有
async function readBeat(env, now) {
  const t = await env.KV.get('beat');
  if (t == null) return null;
  let b = null;
  try { b = JSON.parse(t); } catch (e) { /* 內容壞掉 */ }
  return b && okTime(b.at, now) ? b : { bad: true };
}
const frozenMsg = f => (f.rescue ? '人工救回還沒完成，提醒先不恢復。請到波段帳頁「⚙ 設定」選同一份備份檔，把還沒貼好的補完，或按「放棄這次救回」' : f.first ? '新版剛裝好，排程還沒跑過第一次檢查，提醒還沒開始。請等 1～2 分鐘；一直這樣，就到 Cloudflare 檢查排程（Cron Triggers）' : f.bad ? '排程的執行紀錄不正常，不能確認提醒有沒有在跑。系統會自己清理，請等 1～2 分鐘再試；一直這樣，就到 Cloudflare 檢查排程（Cron Triggers）' : f.gap ? '排程中斷過，提醒可能沒有在跑。請等 1～2 分鐘再試；一直這樣，就到 Cloudflare 檢查排程' + (f.at ? `。最後一次執行是 ${fmt(f.at, true)}` : '') : f.maint ? '維護模式中：資料只能看，所有提醒都停用。要恢復，請到 Cloudflare 刪掉 MAINT 變數' : '剛從停用恢復，正在清掉舊提醒，請等 1～2 分鐘再試');

// 排程心跳：平日 08:30～14:00 每 2 分鐘記一次（一天約 165 次寫入）。中間斷了超過 6 分鐘 = 可能停用過，沒有留下記號也照停用處理
//   這是補救：6 分鐘以內、收盤後到隔天早上的停用看不出來，所以計畫中的停用還是要確認 /version 顯示「記號已寫好」
const BEAT_FROM = 510, BEAT_TO = 840;
const beatOn = (q, end) => q.dow >= 1 && q.dow <= 5 && q.min >= BEAT_FROM && q.min < end;
function beatGap(b, now) {
  const p = twParts(now);
  // 上一次心跳停在時段中間，或今天到 08:37 還沒有心跳
  return !!b && now - b.at > 6 * 60000 && (beatOn(twParts(b.at), BEAT_TO - 4) || (beatOn(p, BEAT_TO) && p.min >= BEAT_FROM + 7));
}
async function wasStopped(env, now) {
  const p = twParts(now), b = await readBeat(env, now), on = beatOn(p, BEAT_TO);
  if (!b) return 'init';      // 從來沒有心跳 = 剛裝好新版：不管幾點都先清一次，清完才算開始運作
  if (b.bad || beatGap(b, now)) return 'gap';      // 心跳壞掉或在未來：照中斷處理，清完會寫一個正常的
  if (on && !(b && now - b.at < 110000)) await putKV(env, 'beat', JSON.stringify({ at: now })).catch(e => console.log('心跳寫不進去', errKind(e)));
  return false;
}

// 每分鐘的工作。先看是不是停用，再處理「剛從停用恢復」（那一分鐘只清理，不發提醒），最後才跑各項檢查
async function everyMinute(env, now, ctx) {
  if (env.KV) {
    let mark = await env.KV.get('safeMode');
    if (inMaint(env)) {
      const L = mark ? null : await rescueLook(env);      // 記號不見了、救回還在進行：補回救回的記號，不能寫成一般維護
      if (!mark) await putKV(env, 'safeMode', JSON.stringify(L.open ? rescueMark(L, now) : { at: now, why: 'maint' })).catch(e => console.log('停用記號寫不進去，下一分鐘再試', errKind(e)));
      return lockWarn(env, now);
    }
    // 沒有記號也要看有沒有進行中的救回。讀不出來會丟出錯誤，這一分鐘什麼都不跑
    const L = await rescueLook(env);
    //   已經結束、卻還看得到計畫：也走一次清理，不然網頁會一直鎖著
    if ((L.open || L.plan) && !mark) { mark = JSON.stringify(rescueMark(L, now)); await putKV(env, 'safeMode', mark); }
    const stop = mark ? '' : await wasStopped(env, now);
    if (stop) { mark = JSON.stringify({ at: now, why: stop }); await putKV(env, 'safeMode', mark); }
    if (mark) {
      try {
        // 人工救回開始了、不能證明已經貼完或已經放棄：不恢復
        if (L.open && !L.ready) {
          if (markOf(mark).why !== 'rescue') await putKV(env, 'safeMode', JSON.stringify(rescueMark(L, now)));
          return lockWarn(env, now);
        }
        await resumeFromSafe(env, now, L);
      } catch (e) { console.log('恢復時清理失敗，下一分鐘重做', errKind(e)); await lockWarn(env, now); }
      return;
    }
  }
  const jobs = [['處理帳掛單價和監控股', bookAlerts], ['波段盤中', swingIntraday], ['波段開盤前', swingMorning], ['波段補跑', swingKick],
    ['雷達補跑', radarKick], ['雷達盯盤', radarWatch], ['報告補送', reportRetry], ['恢復通知', resumeNotice], ['每日備份', backupDaily]];
  for (const [name, f] of jobs) ctx.waitUntil(f(env, now).catch(e => console.log(name + '錯誤', errKind(e))));
}
// 掛單表和監控名單可能講到同一檔。先跑掛單表、跑完才跑監控，後面那個才看得到前面那個剛剛叫過什麼
async function bookAlerts(env, now) {
  await ordersWatch(env, now).catch(e => console.log('處理帳掛單價錯誤', errKind(e)));
  await runCheck(env, now);
}

export default {
  // ── 1. 網頁來的請求 ──
  async fetch(request, env, ctx) {
    try { return await handle(request, env, ctx); }
    catch (e) { console.log('網頁請求錯誤', stepOf(request), errKind(e)); return jsonRes(corsOf(request), { error: 'Worker 讀寫資料時出錯，這次沒有完成。請等 1 分鐘再試；一直這樣，就先用券商 App 核對' }, 500); }
  },

  // ── 2. Cloudflare 排程叫醒（每分鐘；收盤後只是很快看一眼就結束） ──
  async scheduled(event, env, ctx) {
    const now = Math.max(event.scheduledTime || 0, Date.now());      // 排程晚到時，用真正的時間判斷有沒有過期限
    ctx.waitUntil(everyMinute(env, now, ctx).catch(e => console.log('排程錯誤', errKind(e))));
  },
};

async function handle(request, env, ctx) {
  const cors = corsOf(request);
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

  const url = new URL(request.url);
  // 線上是哪一版（只回版本，不含任何個人資料）
  if (url.pathname === '/version') { const f = env.KV ? await frozen(env) : null; return jsonRes(cors, { ver: VERSION, mode: !f ? '正常' : f.maint ? '維護中' : '恢復中' }); }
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
    // 對方網站連不上時，也要帶著允許標頭回覆。只寫固定說明，不帶原本的錯誤訊息
    return new Response('上游網站連線失敗', { status: 502, headers: { ...cors, ...TEXT } });
  }

  if (!upstream.ok) return new Response(`上游網站回覆 HTTP ${upstream.status}`, { status: upstream.status >= 400 ? upstream.status : 502, headers: { ...cors, ...TEXT } });      // 失敗的內容不轉
  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: upstream.status,
    headers: {
      ...cors,
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${isLive ? 5 : 60}`,
    },
  });
}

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
    if (!r.ok) return new Response(JSON.stringify({ error: '富果回覆 HTTP ' + r.status }), { status: r.status >= 400 ? r.status : 502, headers: json });
    return new Response(await r.arrayBuffer(), { status: r.status, headers: { ...json, 'Cache-Control': 'private, max-age=20' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: '富果連線失敗' }), { status: 502, headers: json });
  }
}

// ══════════════════════════════════════════════
// 推播設定
// ══════════════════════════════════════════════
// 指數寫在這裡（只看日線，避免太多雜訊）；個股監控名單是私人資料，不寫在公開的程式碼。
const INDEXES = [
  { code: 'TAIEX', name: '加權指數', yf: '^TWII',  index: true },
  // Yahoo 沒有櫃買指數（^TWOII 會 404），改用元大富櫃50（006201）的日線代替判斷多空
  { code: 'TPEx',  name: '櫃買指數', yf: '006201.TWO', index: true, proxyName: '元大富櫃50' },
];
// 個股監控名單放在 Cloudflare 的 Text 變數 WATCH_LIST，每檔「代號 名稱 上市或上櫃」，用逗號或換行隔開。
//   看不懂的那一筆不猜，記下是第幾筆（不寫內容）；沒設定或有錯，處理帳頁和 Telegram 都會講。
// 跟 worker-safe.js 的同名函式一樣，改這裡要一起改
function watchList(env) {
  const list = [], bad = [];
  String(env.WATCH_LIST || '').split(/[,，;；\n]+/).map(x => x.trim()).filter(Boolean).forEach((x, i) => {
    const m = x.match(/^(\d{4,6}[A-Z]?)\s+([^\s<>&"']{1,12})\s+(上市|上櫃)$/);
    if (!m || list.some(s => s.code === m[1])) bad.push(i + 1);
    else list.push({ code: m[1], name: m[2], mkt: m[3] === '上市' ? 'tse' : 'otc' });
  });
  return { list, bad };
}
const watchStocks = env => watchList(env).list.map(s => ({ ...s, yf: s.code + (s.mkt === 'otc' ? '.TWO' : '.TW'), mis: `${s.mkt}_${s.code}.tw` }));
// 名單裡的個股都是「處理帳」（舊持股）：不加碼、不開新倉，只提醒減碼價和出場價。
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
    : barEnd60(b.t) + (b.fast ? DELAY_FUGLE : delay) * 60000 <= now);     // fast = 這根真的是富果給的，才能用比較短的等待
}
// 成交時間：證交所給的時間戳（tlong）；另外有最近成交時刻（d + t）而且更早時，用比較早的。沒有就是 null，不能用現在的時間補
function tradeAt(m) {
  const a = parseInt(m.tlong, 10) || null, d = String(m.d || ''), t = String(m.t || '');
  const b = /^\d{8}$/.test(d) && /^\d\d:\d\d:\d\d$/.test(t) ? Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t}+08:00`) || null : null;
  return a && b ? Math.min(a, b) : a || b;
}
// 這個價格能不能拿來叫人動作？可以 = ''，不行 = 原因。收盤後跟 13:30 比，不是跟現在比
//   ※ war.js 的 quoteDoubt 是同一套，改這裡要一起改
const STALE_MIN = 15, CLOSE_MIN = 810, AHEAD = 5000;      // AHEAD：只容許兩邊時鐘差 5 秒
const closeAt = now => dayStart(now) + CLOSE_MIN * 60000;
function quoteDoubt(t, now) {
  if (!t) return '沒有成交時間，不能確定是不是現在的價格。';
  if (t > now + AHEAD) return `成交時間 ${fmt(t, true)} 比現在還晚，資料有問題。`;
  if (Math.min(now, dayStart(now) + CLOSE_MIN * 60000) - t > STALE_MIN * 60000) return `成交價停在 ${fmt(t, true)}，可能不是最新的。`;
  return '';
}
// seen（可省略）= 收集「今天有可用行情」的代號，包含剛好這一刻沒成交的；t00 = 大盤今天有行情
async function fetchLive(now0, stocks, seen = new Set(), blank = new Set()) {
  if (!stocks.length) return {};
  let now = now0;
  const ex = [...stocks.map(s => s.mis), 'tse_t00.tw'].join('|');
  const u = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`;
  const r = await fetch(u, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  now = Math.max(now0, Date.now());
  const out = {};
  for (const m of j.msgArray || []) {
    const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
    const z = num(m.z);   // 最新成交價（剛好沒成交時是 "-"，就跳過這次）
    const t = tradeAt(m);
    if (m.c === 't00') { if (t && t <= now + AHEAD && dayStart(t) === dayStart(now)) seen.add('t00'); continue; }
    if (quoteDoubt(t, now)) { if (t && t <= now + AHEAD && dayStart(t) === dayStart(now)) seen.add('today'); continue; }
    seen.add(m.c);
    if (z == null) { blank.add(m.c); continue; }
    out[m.c] = { z, h: num(m.h), l: num(m.l), t };
  }
  return out;
}
// 今天到底有沒有開盤？整批行情都停在以前的日子時才需要問。
//   fresh = 這一輪真的看到今天的行情，記在 KV 的 mkt（一天一次），三個檢查共用
//   'open' = 今天看過行情，或第二個來源（Yahoo 加權指數）有今天的資料。確認開市之後，不會被後來較舊的結果蓋掉
//   'wait' = 還沒到 13:20，或 13:20～13:24 還不能確定，先不吵，下一分鐘再問
//   'unknown' = 13:25 還是不能確定。查不到、對方回錯誤、兩邊都只有以前的資料，都算不知道，不能當成休市，也不能當成沒有成交
//   'shut' = 確認休市。現在只有週六、週日算（沒有接交易日曆，所以平日的國定假日會收到一次待核）
//   第二個來源：回傳 'today' 有今天的資料、'old' 正常回覆但只有以前的、null 查不到或回覆不正常
async function yahooOpen(now) {
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=5d', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const t = ((((await r.json()).chart || {}).result || [])[0] || {}).timestamp || [], last = t[t.length - 1] * 1000;
    return !okTime(last, now) ? null : todayYmd(last) === todayYmd(now) ? 'today' : 'old';
  } catch (e) { return null; }
}
async function seenOpen(env, now) { const m = await env.KV.get('mkt', 'json'); return !!m && m.day === todayYmd(now) && m.open === true; }
async function sourceState(env, now, fresh) {
  const T = twParts(now);
  if (T.dow < 1 || T.dow > 5) return 'shut';
  if (await seenOpen(env, now)) return 'open';
  if (!fresh && (T.min < 800 || (await yahooOpen(now)) !== 'today')) return T.min < 805 ? 'wait' : 'unknown';
  await putKV(env, 'mkt', JSON.stringify({ day: todayYmd(now), open: true })).catch(e => console.log('開盤紀錄寫不進去', errKind(e)));
  return 'open';
}
const MAYBE_HOLIDAY = '兩個行情來源都沒有今天可用的資料，不能確定今天有沒有開盤，也可能是休市。';
// 時間是新的、成交價卻空白：13:15 起，距離第一次看到空白滿 10 分鐘就算沒行情（剛好一兩分鐘沒成交是正常的）
//   f 第一次看到空白、n 最近一次看到空白、gap 中間有幾分鐘沒檢查到。有 gap 就不能說「連續」，只能說監測不完整
function blankLong(box, today, blank, now) {
  if (twParts(now).min < 795) return [];
  if (!box.nz || box.nz.day !== today) box.nz = { day: today, c: {} };
  const c = box.nz.c;
  for (const k of Object.keys(c)) if (!blank.includes(k)) delete c[k];
  for (const k of blank) c[k] = !c[k] ? { f: now, n: now } : { f: c[k].f, n: now, ...(c[k].gap || now - c[k].n > 90000 ? { gap: 1 } : {}) };
  if (!Object.keys(c).length) delete box.nz;
  return blank.filter(k => now - c[k].f >= 10 * 60000);
}
const blankWhy = (box, k) => (((box.nz || {}).c || {})[k] || {}).gap ? '第一次看到沒有成交價，到現在超過 10 分鐘；中間有幾分鐘沒檢查到，監測不完整' : '連續 10 分鐘以上沒有成交價';
// 送 Telegram。三種結果：平台已接受（正常返回）、明確沒送到（丟錯誤）、不知道有沒有送到（丟錯誤，unknown = true）
//   明確沒送到裡面只有「太忙」（429）會馬上再試，最多 3 次；逾時、斷線、對方主機錯誤（5xx）都可能其實送到了，不馬上重送
//   check = 每次真的送出前（包括太忙之後的重試）再問一次「現在還能不能送」，回傳原因就不送
const TG_WHY = { 400: '（請檢查 CHAT_ID）', 401: '（請檢查 BOT_TOKEN）', 403: '（請確認沒有封鎖機器人）', 404: '（請檢查 BOT_TOKEN）', 429: '（太頻繁，請稍後再試）' };
async function sendTelegram(env, text, check) {
  let err;
  for (let k = 0; k < 3; k++) {
    if (k) await new Promise(r => setTimeout(r, 1000 * k));
    const no = check ? await check() : '';
    if (no) { if (!err) { err = new Error('沒有送出：' + no); err.locked = true; } break; }      // 前面已經試過的，照「明確沒送到」記
    let r;
    try {
      r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.CHAT_ID, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      err = new Error('Telegram 連線失敗，不確定有沒有送到'); err.unknown = true;
      break;
    }
    if (r.ok) return;
    err = new Error('Telegram 傳送失敗：HTTP ' + r.status + (TG_WHY[r.status] || ''));      // 不帶對方回覆的內容
    err.unknown = r.status >= 500;
    if (r.status !== 429) break;
  }
  throw err;
}
// 自動提醒一律走這裡。每次送出前都看：是不是停用中、過了可以動作的時間（until）沒有、當初用的成交價（t）是不是已經過期
//   t 有給但是空的（沒有成交時間）= 不能確定，也不送
async function sendAlert(env, text, { until, t } = {}) {
  return sendTelegram(env, text, async () => {
    if (await frozen(env)) return '停用中';
    const now = Date.now();
    return until && now >= until ? '過了可以動作的時間' : t !== undefined && quoteDoubt(t, now) ? '用的成交價已經過期' : '';
  });
}
// 上一則不確定有沒有送到：只補「請核對」。只寫事件、日期、價格和狀態，不寫方向、比例、股數和下單時間，避免同一件事做兩次
const checkText = (what, lines = [], where = '波段帳頁、處理帳頁') => [`🟡【請先核對】${what}`, '剛才有一則這件事的提醒，可能已經送到，也可能沒有。', '如果已經收到、已經處理過，就不要再做一次。', ...lines,
  `這是最後一次補送。請看${where}，並到券商 App 核對現在的持股、委託和價格，再自己決定。`, DISCLAIMER].join('\n');
// 過了可以照做的時間才手動重送的報告：只留日期和當時的事實
const histText = (what, lines = [], where = '波段帳頁') => [`🗂【歷史紀錄，只供核對】${what}`, '這份報告已經過了當初可以照做的時間。以下只是當時的紀錄，不要照著做。', ...lines, `現在的狀況請看${where}和券商 App，再自己決定。`, DISCLAIMER].join('\n');
// 標題拿掉動作用字，只留事實
const plainHead = h => h.replace(/^\S*?【/, '【').replace(/ 1\/3】/, '】').replace(/・(短線出場|出場訊號)】/, '】')
    .replace('反彈減碼點', '1 小時翻多').replace('碰到減碼價', '碰到 1 小時翻多價').replace('週線減碼區', '週線壓力區').replace('日線出場價', '日線翻空價').replace('開盤前掛單', '開盤前提醒')
    .replace(/【[^】]*(賣|買|減碼|加碼|出場|1\/3|動作)[^】]*】/, '【價格提醒】');      // 以後新增的標題忘了換，也不會帶出動作
function doubtText(text, now = Date.now()) {
  const head = plainHead(text.split('\n')[0].split('｜').slice(0, 2).join('｜'));
  return checkText(`${fmt(now)} ${head}`);
}
// ── 同一個部位的出場動作，一天只叫你做一次 ──
//   每個原因（滿 60 天、跌破停損、整點停損、到價）各有自己的紀錄，但要不要「叫你賣」一起看：
//   同一天已經叫過、或可能已經送到過的，後面的新風險照樣告訴你，改成「先核對」，不再叫你掛一次。
//   只有明確沒送到的（failed，或停用時作廢而且沒有 unsure），才可以重新叫你做
const maybeSent = r => !!r && (!!r.unsure || !['failed', 'void'].includes(r.status));
function asked(fired, today, re) {
  return Object.keys(fired).some(k => fired[k] === today && re.test(k)) || Object.entries((fired.tr && fired.tr.day === today && fired.tr.k) || {}).some(([k, r]) => re.test(k) && maybeSent(r));
}
const swingAsked = (fired, today, id) => asked(fired, today, new RegExp(`^${id}:(close|exp)$`));
async function askedToday(env, P) { const f = (await env.KV.get('swingFired', 'json')) || {}, d = todayYmd(Date.now()); return P.filter(p => swingAsked(f, d, p.id)).map(p => p.id); }
const NO_DOUBLE = '先看券商 App：今天已經掛過、還在等成交的單，不要重複掛。';
// ── 掛單表和監控名單講到同一檔時，誰可以叫你賣 ──
//   有效的掛單表裡有這檔 → 只由掛單表叫，監控只留事實。今天任何一邊已經叫過（或可能叫過），另一邊就改成先核對，換表、改價、標待核都一樣
//   只有「現在可以做的動作」才占用；純資訊、待核、明確沒送到的都不占用
async function tableCodes(env, now) {      // 讀不到回傳 null（不知道），不能當成沒有表
  let o;
  try { o = await env.KV.get('orders', 'json'); } catch (e) { return null; }
  if (!o || !o.rows || o.chk || (Date.parse(todayYmd(now)) - Date.parse(o.date)) / 86400000 > ORDERS_MAX_AGE_DAYS) return new Set();
  return new Set(tableRows(o.rows).filter(r => r.b1 || r.b2 || r.stop).map(r => r.code));
}
// 掛單表的動作：第一批 b1、第二批 b2、整點停損 h600～h780。價格只是附帶的，改價還是同一批
const orderAsked = (fired, today, code, what = 'b[12]|h\\d+') => asked(fired, today, new RegExp(`^${code}:(${what}):`));
// 監控的動作：送出紀錄上記 act = 哪一檔、tg = 第幾個目標價（只有目標價分批）
const monAsked = (tr, code, now, skip = () => false) => Object.entries(tr || {}).some(([id, r]) => r.act === code && maybeSent(r) && todayYmd(r.first) === todayYmd(now) && !skip(id, r));
function monAct(x, st) {
  if (!x.code || INDEXES.some(s => s.code === x.code)) return false;
  return x.kind === 'live' ? /:(hUp|zone|hDn)$/.test(x.fk) : x.kind === 'tg' || (x.kind === 'h' ? x.dir === 1 && (st || {}).dTrend !== 1 : x.dir === -1);
}
const FACT_WHY = {
  table: '這檔在掛單表裡，要不要處理以掛單表的提醒為準，不要因為這則另外再做一次。',
  asked: '今天前面已經有一則叫你處理這檔的提醒（可能已經送到），這則只是告訴你新的狀況。請先到券商 App 核對委託、成交和剩下的持股，不要因為這則再做一次。',
  unknown: '現在讀不到掛單表，不能確認這檔是不是已經提醒過，所以這則只寫事實。請先到券商 App 核對委託和持股，再自己決定。',
};
function factsOnly(text, why) {
  const [h, ...L] = text.split('\n');
  return [plainHead(h), ...L.filter(x => x !== DISCLAIMER && !/賣|買|1\/3|減碼|加碼|出場|動作/.test(x)), FACT_WHY[why], DISCLAIMER].join('\n');
}
// 寫 KV：同一個 key 一秒只能寫一次，太密就先等；失敗再試一次，還是不行就丟出錯誤
const lastPut = new Map();
async function putKV(env, key, val, opt) {
  const wait = 1100 - (Date.now() - (lastPut.get(key) || 0));
  if (wait > 0 && wait <= 1100) await new Promise(r => setTimeout(r, wait));
  lastPut.set(key, Date.now());
  try { await env.KV.put(key, val, opt); }
  catch (e) { await new Promise(r => setTimeout(r, 1200)); lastPut.set(key, Date.now()); await env.KV.put(key, val, opt); }
}

async function pace(key) {      // 同一個 key 一秒只能寫一次：先等到可以寫
  const wait = 1100 - (Date.now() - (lastPut.get(key) || 0));
  if (wait > 0 && wait <= 1100) await new Promise(r => setTimeout(r, wait));
  lastPut.set(key, Date.now());
}
async function delKV(env, key) { await pace(key); await env.KV.delete(key); }      // 刪除也算一次寫入

// ── 每一則通知的送出紀錄（盤中提醒、收盤報告、雷達都用同一套）──
//   { status: sending 送出中／sent 平台已接受／failed 明確沒送到／unknown 不知道有沒有送到, tries 試了幾輪, first 第一次的時間, at 最近一次,
//     unsure 第一次「不知道有沒有送到」的時間（記下來就不會消失）, extra 不知道之後補送過了 }
//   規則：不知道有沒有送到之後，最多只再送一次，不管那一次結果如何；明確沒送到的，試到上限為止
//   送之前先記 sending，記不下來就不送。送完的紀錄寫不進去時，下次看到的是 sending，也當成「不知道」
function tryState(r, now, { max, gap, wait = 3 * 60000 }) {
  if (!r) return 'go';
  if (r.status === 'sent') return 'done';
  if (r.status === 'void') return 'stop';      // 安全退回版停用期間作廢的，不再送
  if (r.status === 'sending' && now - r.at < wait) return 'wait';
  const doubt = r.unsure || r.status !== 'failed';
  if (doubt ? r.extra : r.tries >= max) return 'stop';
  return now - r.at < (doubt ? Math.max(gap, wait) : gap) ? 'wait' : 'go';
}
function tryBegin(r, now) {
  const doubt = r && (r.unsure || r.status !== 'failed');
  return { status: 'sending', tries: (r ? r.tries : 0) + 1, first: r ? r.first : now, at: now, ...(doubt ? { unsure: r.unsure || r.at, extra: 1 } : {}) };
}
function tryEnd(r, e) {
  r.status = !e ? 'sent' : e.unknown ? 'unknown' : 'failed';
  if (e && e.unknown && !r.unsure) r.unsure = r.at;
}
const tryHead = r => (r.tries > 1 ? `（補送：${fmt(r.first, true)} 沒送成功，內容是現在重新核對的）\n` : '');
// 停用前沒送成功的，恢復時會作廢（void）。恢復之後真的有新的成交（ev），就是新的事件，可以重新提醒；
//   可能送到過的（unsure）額度照舊，不會因為恢復就重新計算
//   作廢的時候，「送出中」和「不知道」都可能其實送到了，要先記下 unsure，恢復後最多只再給一次核對
function voidTry(r, now) {
  if (r.status === 'sent' || r.status === 'void') return r;
  return Object.assign(r, r.unsure || r.status === 'failed' ? {} : { unsure: r.at }, { status: 'void', voidAt: now });
}
function revive(r, ev) { return r && r.status === 'void' && ev > r.voidAt ? (r.unsure ? { ...r, status: 'unknown' } : undefined) : r; }
const ALERT_TRY = r => ({ max: 15, gap: !r || r.tries < 5 ? 50000 : 5 * 60000 });   // 盤中提醒：前 5 輪每分鐘試，之後每 5 分鐘

// 盤中提醒：每一分鐘都用當下的資料重新判斷、重新寫文字，從來不補送舊文字。
//   fired = KV 裡「今天已提醒」的紀錄（fired[代號] = 今天），fired.tr = 每一則的送出紀錄
//   items = 這一分鐘成立的提醒 [[代號, 文字], ...]；沒送成功、這一分鐘又不成立的就作廢，原因記在 fired.void
//   第三格（可省略）：ev 這件事的成交時間、t 送出前要再確認沒過期的成交時間、until 可以動作的期限、doubt 結果不明後改送的核對文字、also 併在這一則裡一起講完的代號
//   opt.why(代號) = 作廢原因；回傳 'hold' 代表現在無法確認，先不送也不作廢
// 缺行情的提醒按「哪幾檔」分則：已經提醒過的不重複，後來才缺的另外一則。done = 今天提醒過或正在處理的代號
function missGroups(head, codes, done) {
  const G = done.filter(k => k.startsWith(head + ':')).map(k => [k, k.slice(head.length + 1).split('+')]);
  const old = G.map(([k, L]) => [k, L.filter(c => codes.includes(c))]).filter(([, L]) => L.length);
  const fresh = codes.filter(c => !G.some(([, L]) => L.includes(c)));
  return [...new Map(fresh.length ? [...old, [head + ':' + fresh.join('+'), fresh]] : old)];
}
function firedToday(fired, today) {
  const out = {};
  for (const k of Object.keys(fired || {})) if (fired[k] === today) out[k] = today;
  for (const k of ['tr', 'exr', 'void', 'base', 'bar', 'risk', 'nz']) if (fired && fired[k] && fired[k].day === today) out[k] = fired[k];
  if (fired && fired.pend && fired.pend.msgs) out.void = { day: today, list: Object.keys(fired.pend.msgs).map(k => ({ k, why: '舊版程式留下的提醒，無法重新核對' })).slice(-10) };
  return out;
}
async function deliver(env, kvKey, fired, items, today, opt = {}) {
  const { max = 10, before = JSON.stringify(fired), why = () => '條件已經不成立', now = Date.now() } = opt;
  const tr = (fired.tr && fired.tr.k) || {}, on = new Set(items.map(x => x[0])), go = [];
  for (const [k, , m = {}] of items) if (tr[k]) { const r = revive(tr[k], m.ev); if (r) tr[k] = r; else delete tr[k]; }
  for (const [k, r] of Object.entries(tr)) {
    if (on.has(k)) { delete r.void; continue; }
    if (r.status === 'sent' || r.status === 'void' || r.void) continue;
    const w = why(k);
    if (w === 'hold') continue;
    r.void = w;
    fired.void = { day: today, list: [...((fired.void && fired.void.list) || []), { k, why: w, at: now }].slice(-10) };
  }
  for (const [k, text, m = {}] of items) if (fired[k] !== today && go.length < max && tryState(tr[k], now, ALERT_TRY(tr[k])) === 'go') go.push([k, text, m, tr[k]]);
  if (go.length) {
    for (const [k] of go) tr[k] = tryBegin(tr[k], now);
    fired.tr = { day: today, k: tr };
    try { await putKV(env, kvKey, JSON.stringify(fired)); } catch (e) { console.log('送出紀錄寫不進去，這一分鐘先不送', errKind(e)); return; }
    for (const [k, text, m, was] of go) {
      try { await (tr[k].extra ? sendAlert(env, m.doubt || doubtText(text, now)) : sendAlert(env, tryHead(tr[k]) + text, m)); tryEnd(tr[k]); fired[k] = today; if (!tr[k].extra) for (const a of m.also || []) fired[a] = today; }
      catch (e) { if (!e.locked) tryEnd(tr[k], e); else if (was) tr[k] = was; else delete tr[k]; console.log('推播沒有成功', errKind(e)); }     // 停用中、過期限 = 沒有試，次數不算
    }
  } else if (JSON.stringify(fired) === before) return;
  try { await putKV(env, kvKey, JSON.stringify(fired)); } catch (e) { console.log('推播紀錄寫不進去', errKind(e)); }
}

// 收盤報告、雷達報告、早上提醒：「已算好存起來」和「已送出」分開記，key = swingPush、radarPush、morningPush
//   期限照原始報告算（until），重複收到同一份不會延長；過了期限就不送
//   報告的製作時間：看不懂、比現在還晚的都不能用。強制重送可以越過一般期限，不能越過這一項和「停用前算好的」
const BAD_MADE = '這份資料的製作時間不對（沒有寫、看不懂，或比現在還晚），沒有存，也沒有推播';
//   一定要寫清楚時區（Z 或 +08:00），比新舊時換成真正的時間比，不能比文字
const madeAt = made => (typeof made === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(made) ? Date.parse(made) : NaN);
const badMade = made => !okTime(madeAt(made), Date.now());
const pushing = new Set();     // 同一個執行環境裡，同一份報告不同時送兩次（跨機房擋不住，要靠 KV 裡的 sending）
//   ends = 內容還可以照做的最後時間。強制重送只能越過 until，過了 ends 就只送歷史核對版（makeText 的第二格），沒有任何動作
//   made = 這份資料什麼時候算好的：停用前的報告會作廢，恢復之後重新算好的同一天報告照樣送
async function pushReport(env, key, id, makeText, { until = Infinity, force = false, made, ends = Infinity } = {}) {
  const now = Date.now();
  if (made !== undefined && !okTime(made, now)) return { sent: false, status: 'badtime' };
  if (made > now) return { sent: false, status: 'early' };      // 只差幾秒的先存著，等時間到了由補送處理
  if (!force && now >= until) return { sent: false, status: 'expired' };
  if (pushing.has(key)) return { sent: false, status: 'wait' };
  pushing.add(key);
  try {
    // 停用之前就算好、恢復之後才第一次送到的：資料照存，報告作廢（強制重送也一樣）（隔天開盤前提醒會照存好的資料講）
    const rs = made === undefined ? null : await env.KV.get('resume', 'json');
    //   對方的時鐘可能快幾秒，所以要比恢復時間晚超過容許的誤差，才能確定是恢復之後算的
    if (rs && !(made > rs.at + CLOCK)) {
      const o = await env.KV.get(key, 'json');
      if (o && o.id === id) return { sent: false, status: o.status === 'sent' ? 'done' : 'void' };
      await putKV(env, key, JSON.stringify({ tries: 0, first: now, at: now, id, status: 'void', voidAt: rs.at }));
      return { sent: false, status: 'void' };
    }
    const old = await env.KV.get(key, 'json'), same = !force && old && old.id === id ? revive(old, made) || null : null;
    const st = tryState(same, now, { max: 6, gap: 4 * 60000 });
    if (st !== 'go') return { sent: false, status: st };
    const late = force && now >= ends, rec = tryBegin(same, now), text = await makeText(!!rec.extra, late);
    await putKV(env, key, JSON.stringify({ id, ...rec }));
    let error;
    try { await (key === 'lockPush' ? sendTelegram(env, text) : sendAlert(env, (rec.extra ? '' : tryHead(rec)) + text, { until: late ? Infinity : force ? ends : until })); tryEnd(rec); }
    catch (e) {
      if (e.locked) { await putKV(env, key, JSON.stringify(old || { id: '' })); return { sent: false, status: 'locked' }; }
      tryEnd(rec, e); error = e.message;
    }
    try { await putKV(env, key, JSON.stringify({ id, ...rec })); } catch (e) { console.log('推播紀錄寫不進去', errKind(e)); }
    return { sent: !error, status: rec.status, error };
  } finally { pushing.delete(key); }
}
// 報告最晚送到什麼時候：第一次存好之後 6 小時內，而且不超過下一個平日開盤；盤前雷達不超過那天開盤
// 內容還可以照做到什麼時候：盤後的到下一個平日 09:00 開盤，盤前雷達到當天 09:00
function reportEnds(first, date, morn) {
  if (morn) return dayStart(first) + 9 * 3600000;
  let t = Date.parse(date + 'T09:00:00+08:00') + 86400000;
  while ([0, 6].includes(twParts(t).dow)) t += 86400000;
  return t;
}
const reportUntil = (first, date, morn) => (morn ? reportEnds(first, date, morn) : Math.min(first + 6 * 3600000, reportEnds(first, date)));
const swingUntil = s => reportUntil(Date.parse(s.scanAt), s.scan.date);
const radarTime = f => R => f(Date.parse(R.cur.mode === 'morn' && R.cur.made ? R.cur.made : R.at), R.cur.date, R.cur.mode === 'morn');
const radarUntil = radarTime(reportUntil), radarEnds = radarTime(reportEnds);
// 回覆給掃描程式：存好了沒、送了沒、沒送的原因，分開講
const PUSH_TXT = { wait: '剛送過或正在送，稍後再確認', stop: '試到上限，已停止補送', expired: '超過期限，沒有推播', unknown: '不確定推播有沒有送到', failed: '推播失敗，稍後自動補送', done: '之前已經送出', void: '停用之前算好的，不補發報告，請直接看波段帳頁', off: '沒有設定 Telegram', badtime: '製作時間不對，沒有推播', early: '製作時間比現在晚幾秒，先存好，幾分鐘後再送', locked: '停用中或過了期限，沒有推播' };
function pushRes(res, r) {
  const bad = r.status === 'failed' || r.status === 'unknown' || r.status === 'stop' || r.status === 'badtime';
  return res({ ok: !bad, saved: true, sent: !!r.sent, push: r.status, ...(r.sent ? {} : { note: PUSH_TXT[r.status] || r.status }), ...(bad ? { error: '已存好，' + PUSH_TXT[r.status] } : {}) }, bad ? 502 : 200);
}
// 每 5 分鐘：掃描或雷達已經存好、但報告還沒送成功 → 用存好的資料補送，不用重算。盤中不送（內容是給收盤後和開盤前看的）
async function reportRetry(env, now) {
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || twParts(now).min % 5 !== 2 || isMarketOpen(now)) return;
  const age = iso => now - Date.parse(iso || 0), due = iso => age(iso) > 3 * 60000 && age(iso) < 6 * 3600000;
  const s = await swingLoad(env);
  if (s.scan && due(s.scanAt) && s.legacyPushed !== s.scan.date)
    await pushReport(env, 'swingPush', s.scan.date, async doubt => swingReport(env, s, doubt, await askedOn(env, s)), { until: swingUntil(s), made: madeAt(s.scan.made) });
  const R = (await env.KV.get('radar', 'json')) || {}, c = R.cur;
  if (c && due(R.at) && (R.pushed || {})[c.date + ':' + c.mode] !== true)
    await pushReport(env, 'radarPush', c.date + ':' + c.mode, doubt => radarReport(env, c, doubt), { until: radarUntil(R), made: madeAt(c.made) });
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
  const W0 = watchList(env), stocks = watchStocks(env), watch = [...INDEXES, ...stocks];
  // 不在名單裡的就忘掉：之後加回來時當作新的一檔，不會補發中間那段的舊訊號
  for (const k of Object.keys(state.sym)) if (!watch.some(s => s.code === k)) delete state.sym[k];
  // queue = 還沒送出的訊號（只存「哪一檔、哪一根 K 棒、什麼訊號」，不存文字；送出當下才依目前的限制和資料寫文字）
  // instant = 這一分鐘盤中價格碰到的提醒，不存，下一分鐘條件還在就會再出現
  // 舊版留下、只有文字的不能重新核對，作廢
  const log = [], instant = [], tr = state.tr || (state.tr = {});
  const drop = (x, why) => { state.void = [...(state.void || []), { code: x.code || '', kind: x.kind || '', why, at: now }].slice(-10); };
  let queue = (state.pend || []).filter(x => x.id || drop(x, '舊版程式留下的提醒，無法重新核對'));
  const add = x => { const id = [x.kind, x.code, x.tf || '', x.k ?? '', x.sig].join(':'); if (!queue.some(q => q.id === id)) queue.push({ id, at: now, ...x }); };
  // 從安全退回版換回來：停用期間收完的 K 棒只記狀態，不補發
  const old = end => end <= (state.resumeAt || 0);
  const sigOf = ({ t, dir, entry, stop, targets }) => ({ t, dir, entry, stop, targets });
  const nth = sym => (sym.index ? sym.name : `監控名單第 ${stocks.findIndex(s => s.code === sym.code) + 1} 檔`);      // 執行紀錄不寫是哪一檔
  let live = null, down = false;
  const seen = new Set(), blank = new Set();
  const today = dateKey(now), useFugle = !!env.FUGLE_KEY;
  const hSlot = today + ':' + confirmed60Count(now, useFugle ? DELAY_FUGLE : DELAY_MIN);
  const dSlot = today + ':' + (twParts(now).min >= DAILY_CLOSE_MIN ? 'close' : 'pre');
  let budget = opts.budget || budgetMax;
  // 算好一檔就先存（訊號也一起存進 queue），就算中途被 Cloudflare 中斷也不會重算、漏送
  let saved = before;
  const save = async () => {
    if (queue.length) state.pend = queue; else delete state.pend;
    const s = JSON.stringify(state);
    if (s !== saved) { await putKV(env, 'state', s); saved = s; }
  };
  // 全部算完才送：先核對還有沒有效 → 記「送出中」→ 送 → 記結果
  const flush = async () => {
    queue = queue.filter(x => { const why = pendWhy(x, state, live, now, { h: hSlot, d: dSlot }); if (why && why !== 'hold') drop(x, why); x.hold = why === 'hold'; return !why || x.hold; });
    for (const k of Object.keys(tr)) if (now - tr[k].at > 86400000) delete tr[k];
    const go = [];
    for (const x of [...queue.filter(x => !x.hold), ...instant]) {
      if (tr[x.id]) { const r = revive(tr[x.id], x.t); if (r) tr[x.id] = r; else delete tr[x.id]; }
      const st = tryState(tr[x.id], now, ALERT_TRY(tr[x.id]));
      if (st === 'go' && go.length < 10) go.push(x);
      else if (st === 'stop' && x.kind !== 'live') { queue = queue.filter(q => q !== x); drop(x, '試到上限，不再補送'); }
    }
    for (const x of queue) delete x.hold;
    if (go.length && await frozen(env)) return save();
    const was = new Map(go.map(x => [x.id, tr[x.id]]));
    // 送之前先決定每一則能不能叫你做，跟送出紀錄一起存。讀不到掛單表或它的送出紀錄 = 不能確定，只寫事實
    let table = null, book = null;
    if (go.length) { table = await tableCodes(env, now); try { book = firedToday(await env.KV.get('ordersFired', 'json'), today); } catch (e) { log.push('掛單表的送出紀錄讀不到 ' + errKind(e)); } }
    const only = new Map();
    for (const x of go) {
      const r = tr[x.id] = { ...tryBegin(tr[x.id], now), ...(tr[x.id] && tr[x.id].act ? { act: tr[x.id].act, tg: tr[x.id].tg } : {}) };
      if (!x.code || INDEXES.some(s => s.code === x.code)) continue;
      const act = monAct(x, state.sym[x.code]), tg = x.kind === 'tg' ? x.k : undefined;
      // 目標價 T1、T2 是不同的部分，可以各叫一次
      const why = !table || !book ? 'unknown' : table.has(x.code) ? 'table' : act && (orderAsked(book, today, x.code) || monAsked(tr, x.code, now, (id, o) => id === x.id || (tg !== undefined && o.tg !== undefined && o.tg !== tg))) ? 'asked' : '';
      if (why) { only.set(x.id, why); if (!r.extra) { delete r.act; delete r.tg; } }
      else if (act) { r.act = x.code; if (tg !== undefined) r.tg = tg; }
    }
    await save();
    for (const x of go) {
      try {
        let text = pendText(x, state, live, env, now);
        if (only.has(x.id)) text = factsOnly(text, only.get(x.id));
        const lim = { until: x.kind === 'd' || (x.kind === 'h' && now >= closeAt(now)) ? undefined : closeAt(now), t: (x.kind === 'live' && x.code) || x.kind === 'tg' ? ((live || {})[x.code] || {}).t : undefined };
        await (tr[x.id].extra ? sendAlert(env, doubtText(text, now)) : sendAlert(env, tryHead(tr[x.id]) + text, lim)); tryEnd(tr[x.id]);
        if (x.kind === 'live') state.fired[x.fk] = today; else queue = queue.filter(q => q !== x);
      } catch (e) { if (!e.locked) tryEnd(tr[x.id], e); else if (was.get(x.id)) tr[x.id] = was.get(x.id); else delete tr[x.id]; log.push('推播沒有成功 ' + errKind(e)); }
    }
    try { await save(); } catch (e) { log.push('推播紀錄寫不進去：' + errKind(e)); }
  };

  for (const sym of watch) {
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
            if (old(r.sig.t + CLOSE_MIN * 60000)) { /* 只記狀態 */ }
            else if (st.dSig != null && r.sig.t > st.dSig) add({ kind: 'd', code: sym.code, sig: r.sig.t, dir: r.sig.dir, s: sigOf(r.sig) });
            else if (st.dSig == null && r.sig.isLast && r.sig.t >= dayStart(now) - 4 * 86400000) add({ kind: 'd', code: sym.code, sig: r.sig.t, dir: r.sig.dir, s: sigOf(r.sig) });
            st.dSig = r.sig.t;
            keepTargets(st, 'd', r.sig);
          }
        } else st.dSlot = dSlot;
      }
      // 1 小時：每根 1 小時 K 確定收盤後算一次（指數不看 1 小時，避免雜訊）
      if (!sym.index && (st.hSlot !== hSlot || (st.hAgain && st.hAgain <= now)) && budget > 0) {
        budget--;
        // 富果抓不到時，這一輪改用 Yahoo（剛收完的那根要等下一根收完才會確認）
        let bars = await fetchBars(sym, false), slow = useFugle;
        const slot = hSlot;
        if (useFugle) {
          try {
            const td = await fetchFugle60(env, sym.code);
            if (td.length) { const first = td[0].t; bars = bars.filter(b => b.t < first).concat(td.map(b => ({ ...b, fast: 1 }))); slow = false; }     // 回空的就當作沒有，不能縮短等待
          } catch (e) { log.push(`${nth(sym)} 富果：${errKind(e)}（這次改用 Yahoo）`); }
        }
        const done = confirmedOnly(bars, false, now), lastBar = done[done.length - 1];
        // 改用 Yahoo、最新一根還沒確認：10 分鐘後再查一次，不要等到下一個整點（最後一根沒有下一個整點）
        if (slow && confirmed60Count(now) < confirmed60Count(now, DELAY_FUGLE)) st.hAgain = now + 10 * 60000; else delete st.hAgain;
        if (lastBar) st.hBar = { e: barEnd60(lastBar.t), c: lastBar.c };     // 最近一根已收完的 1 小時 K（處理帳停損用來確認整點收盤）
        const r = targetTrend(done);
        if (r) {
          Object.assign(st, { hTrend: r.trend, hUpper: r.upper, hLower: r.lower, hSlot: slot });
          if (r.sig) {
            const fresh = r.sig.isLast && barEnd60(r.sig.t) >= now - 3 * 3600000;
            if (!old(barEnd60(r.sig.t)) && ((st.hSig != null && r.sig.t > st.hSig) || (st.hSig == null && fresh))) add({ kind: 'h', code: sym.code, sig: r.sig.t, dir: r.sig.dir, s: sigOf(r.sig) });
            st.hSig = r.sig.t;
            keepTargets(st, 'h', r.sig);
          }
        } else st.hSlot = slot;
      }
    } catch (e) { log.push(`${nth(sym)}：${errKind(e)}`); }
    if (budget !== budgetBefore) { try { await save(); } catch (e) { log.push('暫存失敗：' + errKind(e)); } }
  }

  // （舊的「盤勢燈號」推播已拿掉：波段帳只看加權指數日線 Target Trend，大盤翻多／翻空時會另外通知）
  // 盤中即時價：碰到減碼價／跌破出場價（每檔每種每天只提醒一次）
  if (isMarketOpen(now) && twParts(now).min < CLOSE_MIN) {      // 13:30 收盤後不再發「碰到就賣」這類盤中動作
    try {
      live = await fetchLive(now, stocks, seen, blank);
      const zones = parseZones(env.ZONES);
      for (const sym of stocks) {
        const lv = live[sym.code], st = state.sym[sym.code];
        if (!lv || !st || lv.t <= (state.resumeAt || 0)) continue;      // 停用期間的成交不拿來叫人動作，等恢復後的新成交
        const fire = (type, text) => {
          const k = sym.code + ':' + type;
          if (state.fired[k] !== today) instant.push({ id: `live:${k}:${today}`, kind: 'live', code: sym.code, fk: k, text, t: lv.t });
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
          add({ kind: 'tg', code: sym.code, tf, k, sig: st[tf + 'TgT'], p: tg[k] });
        }
      }
    } catch (e) { log.push('即時價：' + errKind(e)); down = true; }
    // 13:20 起：監控股沒有今天可用的行情，彙整一則待核。確定休市才不吵
    const src = !stocks.length ? 'shut' : await sourceState(env, now, !down && seen.size > 0), long = blankLong(state, today, [...blank], now);
    if (twParts(now).min >= 800 && src !== 'shut' && src !== 'wait') {
      const done = [...Object.keys(state.fired).filter(k => state.fired[k] === today), ...Object.keys(tr).filter(k => k.endsWith(':' + today)).map(k => k.slice(5, -today.length - 1))];
      let miss = stocks.map(s => s.code).filter(c => !seen.has(c) || long.includes(c));
      if (miss.length) { const T = await tableCodes(env, now); miss = miss.filter(c => !T || !T.has(c)); }      // 有效的掛單表裡的，那邊會自己提醒，不重複
      for (const [fk, codes] of missGroups('noq', miss, done))
        instant.push({ id: `live:${fk}:${today}`, kind: 'live', code: '', fk, text: `🟡【處理帳・監控行情待核】到 ${fmt(now, true).slice(-5)}，這幾檔監控股沒有今天可用的行情：${codes.map(c => `${stocks.find(s => s.code === c).name} ${c}${long.includes(c) ? `（${blankWhy(state, c)}）` : ''}`).join('、')}\n${src === 'unknown' ? MAYBE_HOLIDAY + '\n' : ''}今天盤中有沒有碰到翻多價、翻空價，不能確認，不代表沒有碰到。請到券商 App 核對。\n${DISCLAIMER}` });
    }
  }

  // 監控名單沒設定或有看不懂的：平日開盤前後講一次，不要安靜地沒在盯
  const T = twParts(now);
  if ((!stocks.length || W0.bad.length) && T.dow >= 1 && T.dow <= 5 && T.min >= 525 && T.min < CLOSE_MIN && state.fired.watchlist !== today)
    instant.push({ id: `live:watchlist:${today}`, kind: 'live', code: '', fk: 'watchlist', text: `⚠️【處理帳監控名單${stocks.length ? '有看不懂的' : '沒有設定'}】\n${stocks.length ? `第 ${W0.bad.join('、')} 筆看不懂或重複，這幾筆` : '全部個股'}的翻多翻空、減碼價、出場價現在沒有在盯。\n波段帳停損和掛單表的提醒照常。\n請到 Cloudflare 檢查 WATCH_LIST 變數（格式見 SETUP.md），今天先到券商 App 自己核對。\n${DISCLAIMER}` });

  // 清掉舊的「今天已提醒」紀錄
  for (const k of Object.keys(state.fired)) if (state.fired[k] !== today) delete state.fired[k];

  await flush();
  if (log.length) console.log(log.join('｜'));
  return { log, state };
}
// 沒送成功的提醒，現在還能不能補送？'' = 可以、'hold' = 還沒重算，先等、其他文字 = 作廢原因
function pendWhy(x, state, live, now, slot) {
  const st = state.sym[x.code], hr = 3600000;
  if (!st) return '監控名單已經沒有這檔';
  if (x.kind === 'h' || x.kind === 'd') {
    if (now - x.at > (x.kind === 'h' ? 2 : 6) * hr) return '太久了';
    if (st[x.kind + 'Slot'] !== slot[x.kind]) return 'hold';
    return st[x.kind + 'Sig'] === x.sig && st[x.kind + 'Trend'] === x.dir ? '' : '之後已經有新的訊號';
  }
  if (x.kind === 'tg') {
    if (now - x.at > hr || !isMarketOpen(now) || twParts(now).min >= CLOSE_MIN) return '太久了，或已經收盤';
    if (st[x.tf + 'TgT'] !== x.sig) return '之後已經有新的訊號';
    const lv = live && live[x.code];
    return !lv ? 'hold' : lv.z >= x.p ? '' : '價格已經回到目標價下面';
  }
  return '不認得的提醒';
}
// 送出當下才寫文字：用現在的限制、現在的狀態和現在的價格
function pendText(x, state, live, env, now) {
  if (x.kind === 'live') return x.text;
  const sym = [...INDEXES, ...watchStocks(env)].find(w => w.code === x.code), st = state.sym[x.code], lv = live && live[x.code];
  const nowTxt = lv ? `\n現在成交價 ${px(lv.z)}` : '';
  if (x.kind === 'd') return dailyMsg(sym, { sig: x.s }, buyAllowed(env));
  if (x.kind === 'h') return hourMsg(sym, { sig: x.s }, st, twParts(now).min >= CLOSE_MIN).replace(/\n/, nowTxt + '\n');
  const act = x.k === 0 ? `動作（處理帳）：先賣 1/3，其餘守日線出場價 ${px(st.dLower)}（收盤跌破才算）。`
    : x.k === 1 ? `動作（處理帳）：再賣 1/3，最後 1/3 守 1 小時翻空價 ${px(st.hLower)}。` : '動作（處理帳）：三個目標都到了，最後 1/3 跌破 1 小時翻空價就出。';
  const label = x.tf === 'h' ? '1 小時' : '日線';
  return `🎯【到達 ${label}目標 T${x.k + 1}】${sym.name} ${sym.code} 現價 ${px(lv.z)}\n${label}多方訊號（${fmt(st[x.tf + 'Sig'], x.tf === 'h')} 訊號價 ${px(st[x.tf + 'Entry'])}）的目標 T${x.k + 1} ${px(x.p)} 已到。\n${act}\n${DISCLAIMER}`;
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

function hourMsg(sym, r, st, shut) {
  const s = r.sig, n = `${sym.name} ${sym.code}`, when = `${fmt(s.t, true)} 那根 1 小時 K 收盤確認`;
  if (s.dir === 1 && st.dTrend === 1)
    return `🟢【處理帳・1 小時翻多】${n} ${px(s.entry)}\n日線、1 小時都偏多。處理帳不加碼：照出場規則，反彈到減碼價或週線壓力區時分批（1/3）減碼。\n日線出場價 ${px(st.dLower)}（收盤跌破才算）｜T1 ${px(s.targets[0])}\n${when}\n${DISCLAIMER}`;
  if (s.dir === 1)
    return `🟠【反彈減碼點】${n}\n1 小時翻多，但日線仍偏空：這是反彈，不是新的進場點。\n處理帳動作：${shut ? '今天已經收盤。下個交易日反彈到' : '在'} ${px(s.entry)} 附近${shut ? '再' : ''}賣 1/3；日線要收盤站上 ${px(st.dUpper)} 才轉多。\n${when}\n${DISCLAIMER}`;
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
// 還原：Worker 只負責檢查、列差異、準備要貼的內容，不會自己覆寫（Cloudflare KV 沒辦法保證同一時間只有一個人在寫）。
//       真的要救回時，由 Manson 開維護模式，自己到 Cloudflare 的 KV 貼上，再回來核對。步驟見 SETUP.md。
const BK_DAYS = 40;
async function privateData(env) {
  const s = (await env.KV.get('swing', 'json')) || {}, o = await env.KV.get('orders', 'json');
  return { positions: s.positions || [], closed: s.closed || [], orders: o && o.rows ? o : null };
}
async function dataSum(data) { return [...await sha256(JSON.stringify(data))].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function makeBackup(env, now) { const data = await privateData(env); return { app: 'war-room-backup', v: 1, at: new Date(now).toISOString(), data, sum: await dataSum(data) }; }
const bkCount = d => ({ positions: d.positions.length, closed: d.closed.length, orders: d.orders ? d.orders.rows.length : 0 });
async function saveBackup(env, key, b) { await putKV(env, key, JSON.stringify(b), { expirationTtl: BK_DAYS * 86400, metadata: { at: b.at, ...bkCount(b.data) } }); }
async function backupDaily(env, now) {
  const m = twParts(now).min;
  if (!env.KV || m < 1080 || m >= 1090) return;
  const key = 'bk:' + todayYmd(now);
  if (await env.KV.get(key) || await frozen(env)) return;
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
  const n = v => (v == null ? null : typeof v === 'number' && v > 0 && isFinite(v) ? v : bad('掛單表的價位格式不對')), O = D.orders;
  if (O && (!realDay(O.date) || !Array.isArray(O.rows) || O.rows.length > 20 || O.rows.some(r => !r || !code.test(r.code || '')))) bad('掛單表格式不對');
  if (O && new Set(O.rows.map(r => r.code)).size !== O.rows.length) bad('掛單表有重複的股票');
  return {
    positions: D.positions.map(x => row(x)), closed: D.closed.map(x => row(x, true)),
    orders: O ? { date: O.date, set: String(O.set || '').slice(0, 30), rows: O.rows.map(r => ({ code: r.code, name: String(r.name || r.code).slice(0, 12), b1: n(r.b1), b2: n(r.b2), keep: n(r.keep), stop: n(r.stop), stopBy: r.stopBy === 'close' ? 'close' : '1h' })) } : null,
  };
}
const NO_ONLINE = '線上還原已停用。請照畫面上的步驟，開維護模式後自己到 Cloudflare 貼上';
async function lockWarn(env, now) {
  const p = twParts(now), f = await frozen(env);
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || !f || p.dow < 1 || p.dow > 5 || p.min < 516 || p.min > 815 || p.min % 5 !== 1) return;
  await pushReport(env, 'lockPush', todayYmd(now), async () => `🚨【戰情室・今天沒有自動提醒】${frozenMsg(f)}。\n在那之前，停損、減碼、開盤前和雷達提醒全部停用，請自己到券商 App 核對。\n${DISCLAIMER}`);
}
// 預覽要看得到每一筆差在哪裡，不是只有筆數
const FIELDS = { price: '買進價', shares: '股數', date: '買進日', A: 'ATR', stop: '停損線', days: '持有天數', sellPrice: '賣出價', sellDate: '賣出日' };
const O_FIELDS = { b1: '第一批', b2: '第二批', keep: '保留線', stop: '停損', stopBy: '停損看法' };
function diffRows(a, b, key, F) {
  const nm = x => `${x.name} ${x.code}`, out = { added: [], gone: [], changed: [] };
  for (const y of b) {
    const x = a.find(z => z[key] === y[key]);
    if (!x) { out.added.push(nm(y)); continue; }
    const f = Object.keys(F).filter(k => (x[k] ?? null) !== (y[k] ?? null)).map(k => [F[k], x[k] ?? null, y[k] ?? null]);
    if (f.length) out.changed.push({ name: nm(y), f });
  }
  for (const x of a) if (!b.some(y => y[key] === x[key])) out.gone.push(nm(x));
  return out;
}
async function backupApi(request, url, env, cors) {
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/backup\/?/, ''), now = Date.now();
  if (request.method === 'GET' && route === 'list') return jsonRes(cors, { list: (await env.KV.list({ prefix: 'bk:' })).keys.map(k => ({ key: k.name, ...k.metadata })) });
  if (request.method === 'GET' && route === 'export') {
    const key = url.searchParams.get('key');
    if (key && !/^bk:[\w-]+$/.test(key)) return jsonRes(cors, { error: '備份名稱格式錯誤' }, 400);
    let b;
    try { b = key ? await env.KV.get(key, 'json') : await makeBackup(env, now); }
    catch (e) { return jsonRes(cors, { error: '現在存的資料讀不出來，沒辦法做成備份檔。請到 Cloudflare 的 KV 打開 swing 和 orders，把原本的內容整段複製，各存成一個檔案' }, 500); }
    return b ? jsonRes(cors, b) : jsonRes(cors, { error: '找不到這份備份' }, 404);
  }
  if (request.method !== 'POST' || route !== 'restore') return jsonRes(cors, { error: '不支援' }, 404);
  let b, D;
  try { b = await request.json(); } catch (e) { return jsonRes(cors, { error: '資料格式錯誤' }, 400); }
  if (b.confirm) return jsonRes(cors, { error: NO_ONLINE }, 409);
  // 救回的三個紀錄：底稿 rescueBase、計畫 rescue、停用記號 safeMode。讀不到就什麼都不判斷，也不蓋掉它們
  let L;
  try { L = await rescueLook(env); }
  catch (e) { return jsonRes(cors, { error: '讀不到這次救回的紀錄，不能判斷貼好了沒有。先不要恢復提醒，也不要刪掉 MAINT 變數，等 1 分鐘再選一次檔案' }, 500); }
  // known = 還認得出來的那一次救回（哪一份檔案、開始之前的樣子）。底稿優先，底稿壞了才用完整的計畫
  const known = !L.open ? null : L.base && !L.base.bad && (!baseEnd(L.base) || !L.plan || L.plan.bad || L.plan.id === L.base.id) ? L.base : L.plan && !L.plan.bad ? L.plan : null;
  const broken = L.open && !L.intact;      // 三個紀錄對不起來：不能當成完成，也不能當成沒開始
  const MANUAL = '這次救回的紀錄讀不到或不完整，也認不出當初是哪一份備份檔，提醒會一直停著。先等 1 分鐘再選一次檔案；還是這樣，請照 SETUP.md「救回紀錄認不出來」的步驟人工核對。';
  const REDO = '這次救回的紀錄讀不到或不完整，不能確認貼好了沒有，提醒會一直停著。先等 1 分鐘再選一次檔案；還是這樣，就選當初那一份檔案，按「開始救回」重新做一次，全部重貼。';
  if (b.cancel) {      // 放棄：現在的資料要跟開始救回之前一樣（沒貼過，或已經貼回去）才可以
    if (L.open) {
      if (!known) return jsonRes(cors, { error: MANUAL }, 409);
      const w = await rescueWas(env);
      if (w.swing !== known.was.swing || w.orders !== known.was.orders) return jsonRes(cors, { error: '現在的資料跟開始救回之前不一樣。先把當初留下的原始內容貼回 Cloudflare 的 KV，等 1 分鐘再按一次；或把這次救回貼完' }, 409);
      // 「正式放棄」最後才寫：中間斷掉，底稿還是進行中，會繼續鎖著，再按一次就好
      await putKV(env, 'safeMode', JSON.stringify(rescueMark({ base: known }, now)));
      await delKV(env, 'rescue');
      await putKV(env, 'rescueBase', JSON.stringify(await rescueSeal({ ...known, p: null, state: 'cancelled' })));
    }
    return jsonRes(cors, { ok: true, cancelled: true });
  }
  // 持倉和掛單表分開讀：一份壞掉，不能把另一份也當成沒有
  const bad = {}, read = async k => { try { return await env.KV.get(k, 'json'); } catch (e) { bad[k] = true; return null; } };
  const s = (await read('swing')) || {}, o0 = await read('orders');
  const C = { positions: s.positions || [], closed: s.closed || [], orders: o0 && o0.rows ? o0 : null };
  // 從 Cloudflare 手動複製的 swing 原始資料：沒有檢查碼，裡面沒有掛單表，所以掛單表完全不碰
  const raw = !!(b.backup && !b.backup.app && Array.isArray(b.backup.positions));
  if (raw) {
    const data = { positions: b.backup.positions, closed: b.backup.closed || [], orders: null };
    b.backup = { app: 'war-room-backup', v: 1, at: b.backup.updated || null, data, sum: await dataSum(data) };
  }
  try {
    D = cleanBackup(b.backup);
    if ((await dataSum(b.backup.data)) !== b.backup.sum) throw new Error('備份檔不能用：內容跟存檔時不一樣');
  } catch (e) { return jsonRes(cors, { error: e.message }, 400); }
  const sum = b.backup.sum, has = (L, x) => L.some(y => y.id === x.id), O = raw ? C.orders : D.orders;
  const lostTxt = [bad.swing && '持倉', bad.orders && '掛單表'].filter(Boolean).join('、');
  const note = [lostTxt && `現在存的${lostTxt}讀不出來（不代表本來就沒有）。要改之前，先到 Cloudflare 的 KV 把原本的內容整段複製，存成檔案留著。`,
    broken && (known ? REDO : MANUAL), raw && '這是手動複製的原始資料，沒有檢查碼，請逐筆看清楚。裡面沒有掛單表，掛單表維持現在的，不用動。'].filter(Boolean).join('');
  const diff = { at: b.backup.at, now: bkCount(C), after: bkCount({ ...D, orders: O }), ...(note ? { note } : {}),
    lost: C.positions.filter(x => !has(D.positions, x)).length + C.closed.filter(x => !has(D.closed, x)).length,   // 現在有、備份沒有的（還原後會不見）
    unsold: D.positions.filter(x => has(C.closed, x)).length,                                                     // 備份裡還持有、但現在已記錄賣出的
    diff: { positions: diffRows(C.positions, D.positions, 'id', FIELDS), closed: diffRows(C.closed, D.closed, 'id', FIELDS),
      orders: diffRows((C.orders || { rows: [] }).rows, (O || { rows: [] }).rows, 'code', O_FIELDS), unsold: D.positions.filter(x => has(C.closed, x)).map(x => `${x.name} ${x.code}`) } };
  // match = 內容跟備份逐欄一樣（「先核對」標記和存表時間不算）
  const match = { swing: !bad.swing && partOf(C, 'swing') === partOf(D, 'swing'), orders: raw || (!bad.orders && partOf(C, 'orders') === partOf(D, 'orders')) };
  // guard = 這次救回要貼的項目，是不是真的貼上、保護標記也在。內容一樣但標記不見，舊價位會直接變成提醒，不能說可以恢復
  const base = { ok: true, preview: true, maint: inMaint(env) || L.open, match, raw, ...diff }, sure = !bad.swing && !bad.orders;      // 有一份讀不出來，就不能說可以恢復
  const none = { swing: false, orders: false }, sameFile = !!known && known.sum === sum && known.raw === raw;
  if (broken && !known) return jsonRes(cors, { ...base, guard: none, stuck: true, fine: false });
  if (known && !sameFile && !L.ready) return jsonRes(cors, { ...base, busy: true, fine: false });      // 另一份還沒做完（或紀錄壞了），不能換檔
  // 手動複製的原始資料沒有掛單表：任何情況都不碰。但救回期間掛單表不能變，變了要先貼回原本的
  if (known && raw && sameFile && (await rescueWas(env)).orders !== known.was.orders)
    return jsonRes(cors, { ...base, note: `${diff.note || ''}救回期間掛單表變了，不能當成已經完成。請把開始之前留下的掛單表原始內容貼回去，等 1 分鐘再選一次檔案。`, guard: { ...none, swing: !!(L.parts && L.parts.swing) }, started: true, stuck: true, fine: false });
  if (broken && !b.start) return jsonRes(cors, { ...base, guard: none, canStart: true, fine: false });
  const plan0 = L.intact && sameFile ? L.use : null, kept = plan0 ? L.parts : broken ? { swing: false, orders: raw } : { swing: true, orders: true };
  const need = { swing: !match.swing || !kept.swing, orders: !raw && (!match.orders || !kept.orders) };
  if (!(need.swing || need.orders)) return jsonRes(cors, { ...base, guard: kept, started: !!plan0, fine: sure });
  if (!base.maint || (!plan0 && !b.start)) return jsonRes(cors, { ...base, guard: kept, canStart: base.maint, fine: false });      // 只看差異，不留任何紀錄
  // 真的開始：記下編號、要貼哪幾項、貼好應該是什麼樣子、沒有要動的那一項現在的樣子（都是檢查碼，不含持股），還有開始之前的樣子。沒核對完就不會恢復提醒
  //   紀錄壞掉重新開始時，檔案、要核對的範圍、開始之前的樣子都照原本那一次，不能縮小
  const old = plan0 || {}, was = plan0 ? old.was : broken ? known.was : await rescueWas(env);
  const want = { ...(old.want || {}), ...(need.swing ? { swing: await dataSum(partOf(D, 'swing')) } : {}), ...(need.orders ? { orders: D.orders ? await dataSum(partOf(D, 'orders')) : 'none' } : {}) };
  const plan = { v: 2, id: old.id || crypto.randomUUID(), sum, raw, at: old.at || now, was, want, keep: Object.fromEntries(['swing', 'orders'].filter(k => !want[k]).map(k => [k, (old.keep || {})[k] || was[k]])) };
  plan.d = await planSum(plan);
  if (!plan0 || plan.d !== plan0.d) {
    const keep = await rescueSeal({ id: plan.id, sum, raw, was, state: 'open' }), m0 = L.m;
    try {
      // 先鎖住，再寫底稿（認得出是哪一份、開始之前的樣子），最後才寫計畫
      await putKV(env, 'safeMode', JSON.stringify(rescueMark({ base: keep }, now)));
      if (!plan0 || L.base.state !== 'open') await putKV(env, 'rescueBase', JSON.stringify(keep));
      await putKV(env, 'rescue', JSON.stringify(plan));
    } catch (e) {
      if (!L.open) try {      // 沒有開始成功，改回去；改不回去就維持鎖定
        await putKV(env, 'rescueBase', JSON.stringify(await rescueSeal({ ...keep, state: 'cancelled' }))).catch(async e2 => {
          const x = await rescueBase(env);      // 底稿本來就沒寫進去，不用取消；已經寫進去又改不掉，才維持鎖定
          if (x && (x.bad || !baseEnd(x))) throw e2;
        });
        await putKV(env, 'safeMode', JSON.stringify({ at: now, why: (m0 && m0.why) || 'maint' }));
      } catch (e2) { console.log('救回紀錄改不回去，維持鎖定', errKind(e2)); }
      return jsonRes(cors, { error: '救回紀錄寫不進去，還不能開始。先不要貼任何東西，等 1 分鐘再試' }, 500);
    }
  }
  // 要貼到 KV 的內容。持倉停在「先核對」，等下一次收盤掃描重算；掛單表也停用，要到處理帳頁看過、重新存一次。通知的送出紀錄完全不動
  const err = `從 ${fmt(Date.parse(b.backup.at) || now, true)} 的備份還原，等下一次收盤掃描重算停損線`;
  return jsonRes(cors, { ...base, guard: kept, started: true, fine: false, rescue: {
    ...(need.swing ? { swing: JSON.stringify({ ...s, positions: D.positions.map(p => ({ ...p, chk: 'restored', rs: plan.id, err })), closed: D.closed, rev: plan.id, updated: new Date(now).toISOString() }) } : {}),
    ...(need.orders ? { orders: D.orders ? JSON.stringify({ ...D.orders, chk: 'restored', rs: plan.id }) : null } : {}) } });
}
// 一份資料裡「持倉和交易紀錄」或「掛單表」的內容，用來比對
function partOf(d, k) {
  try {
    const x = cleanBackup({ app: 'war-room-backup', v: 1, data: k === 'orders' ? { positions: [], closed: [], orders: d.orders } : { positions: d.positions, closed: d.closed, orders: null } });
    return JSON.stringify(k === 'orders' ? x.orders && [x.orders.date, x.orders.rows] : [x.positions, x.closed]);
  } catch (e) { return 'bad'; }
}
// 救回計畫（KV 的 rescue）。null = 沒有；{ bad: true } = 有，但內容不完整或被改過，不能拿來證明貼好了。KV 讀不到會丟出錯誤
//   v 版本、id 編號、sum 備份檔的檢查碼、raw 手動複製的資料、at 開始時間、was 開始之前、want 要貼的項目貼好的樣子、keep 不用動的項目原本的樣子、d 整份計畫的檢查碼
const planSum = p => dataSum([p.v, p.id, p.sum, p.raw, p.at, p.was.swing, p.was.orders, p.want.swing || '', p.want.orders || '', p.keep.swing || '', p.keep.orders || '']);
async function rescuePlan(env) {
  const t = await env.KV.get('rescue');
  if (t == null) return null;
  try {
    const p = JSON.parse(t), str = x => typeof x === 'string' && x.length > 0;
    // 持倉和掛單表，每一項都要剛好寫在 want 或 keep 其中一邊
    const ok = p.v === 2 && str(p.id) && str(p.sum) && typeof p.raw === 'boolean' && typeof p.at === 'number' && str(p.was.swing) && str(p.was.orders)
      && ['swing', 'orders'].every(k => str(p.want[k]) !== str(p.keep[k])) && !(p.raw && p.want.orders) && p.d === await planSum(p);
    return ok ? p : { bad: true };
  } catch (e) { return { bad: true }; }
}
// 救回底稿（KV 的 rescueBase）：哪一次、哪一份檔案、開始之前的樣子、進行到哪裡。跟計畫和停用記號分開放
//   open 進行中 → closing 收尾核對中 → done 完成；或 open → cancelled 放棄。只要還沒寫成 done 或 cancelled，光靠底稿就會擋住提醒和修改
//   closing、done 另外帶 p：兩項資料應該是什麼樣子（從計畫抄來的檢查碼）。所以計畫收掉之後，還是能自己核對
//   它不會被刪掉，只會改狀態。所以計畫和記號同時不見，還是知道有一次救回沒做完
const baseEnd = b => b.state === 'done' || b.state === 'cancelled';
const partSum = p => (p ? [p.at, p.want.swing || '', p.want.orders || '', p.keep.swing || '', p.keep.orders || ''] : []);
const baseSum = b => dataSum([b.v, b.id, b.sum, b.raw, b.was.swing, b.was.orders, b.state, ...partSum(b.p)]);
const partOk = p => typeof p.at === 'number' && ['swing', 'orders'].every(k => !!p.want[k] !== !!p.keep[k]);
async function rescueSeal({ id, sum, raw, was, state, p }) { const b = { v: 1, id, sum, raw, was: { swing: was.swing, orders: was.orders }, state, ...(p ? { p } : {}) }; b.d = await baseSum(b); return b; }
async function rescueBase(env) {
  const t = await env.KV.get('rescueBase');
  if (t == null) return null;
  try {
    const b = JSON.parse(t), full = b.state === 'closing' || b.state === 'done';
    return b.v === 1 && b.id && (full ? partOk(b.p) : ['open', 'cancelled'].includes(b.state) && !b.p) && b.d === await baseSum(b) ? b : { bad: true };
  } catch (e) { return { bad: true }; }
}
const rescueMark = (L, now) => ({ at: now, why: 'rescue', id: ((L.base && !L.base.bad ? L.base : L.plan) || {}).id || '' });
const bothOk = r => r.swing && r.orders;
// 所有地方都用這一個判斷：
//   open = 有沒有還沒結束的救回  intact = 紀錄完整而且對得起來  use = 這次要核對的內容  parts = 每一項貼好了沒  ready = 可以證明已經完成
//   底稿寫了「完成」或「放棄」，卻還看得到同一次的計畫或停用記號 = 還沒收乾淨，這段時間資料不該變：再核對一次，不對就當作沒結束
async function rescueLook(env) {
  const t = await env.KV.get('safeMode'), m = t ? markOf(t) : null, base = await rescueBase(env), plan = await rescuePlan(env);
  const mine = !!m && m.why === 'rescue', out = { m, base, plan, open: true, intact: false, use: null, parts: null, ready: false };
  if (!base) return { ...out, open: !!plan || mine };
  if (base.bad) return out;
  const same = !(mine && m.id !== base.id) && (!plan || (!plan.bad && plan.id === base.id && plan.sum === base.sum && plan.raw === base.raw));
  if (baseEnd(base)) {
    if (!plan && !mine) return { ...out, open: false };
    if (!same) return out;
    const w = base.state === 'cancelled' ? await rescueWas(env) : null;
    if (w ? w.swing === base.was.swing && w.orders === base.was.orders : bothOk(await rescueParts(env, { id: base.id, ...base.p }))) return { ...out, open: false };
    if (w) return out;
  }
  const use = !same ? null : base.p ? { v: 2, id: base.id, sum: base.sum, raw: base.raw, was: base.was, ...base.p } : plan;
  if (!use) return out;
  if (base.p) use.d = await planSum(use);
  const parts = await rescueParts(env, use);
  return { ...out, intact: true, use, parts, ready: bothOk(parts) };
}
// 每一項的樣子：要貼的，內容對、編號對、保護標記都在；不用動的，跟開始救回時一模一樣。讀不出來就是還沒好
async function rescueParts(env, plan) {
  const get = async k => { try { return { v: await env.KV.get(k, 'json') }; } catch (e) { return null; } }, now = await rescueWas(env);
  const S = await get('swing'), O = await get('orders'), s = S && S.v, o = O && O.v, w = plan.want;
  return {
    swing: w.swing ? !!s && s.rev === plan.id && Array.isArray(s.positions) && Array.isArray(s.closed) && s.positions.every(p => p.chk === 'restored' && p.rs === plan.id) && await dataSum(partOf(s, 'swing')) === w.swing : now.swing === plan.keep.swing,
    orders: !w.orders ? now.orders === plan.keep.orders : w.orders === 'none' ? !!O && !o : !!o && o.chk === 'restored' && o.rs === plan.id && await dataSum(partOf({ orders: o }, 'orders')) === w.orders,
  };
}
// 開始救回之前的樣子（檢查碼）。資料壞掉的就用整段文字算
async function rescueWas(env) {
  const f = async (k, pick) => { const t = await env.KV.get(k); if (t == null) return 'none'; try { return await dataSum(pick(JSON.parse(t))); } catch (e) { return 'raw' + await dataSum(t); } };
  return { swing: await f('swing', s => [s.positions || [], s.closed || [], s.rev || '']), orders: await f('orders', o => o) };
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
  return { scan: s.scan || null, scanAt: s.scanAt || null, positions: s.positions || [], closed: s.closed || [], legacyPushed: s.pushed || null, rev: s.rev,
    pushed: r && r.status === 'sent' ? r.id : s.pushed || null, push: r, updated: s.updated || null };
}
async function swingSave(env, s) {
  const { legacyPushed, push, ...x } = s;
  if (legacyPushed !== undefined) x.pushed = legacyPushed;
  // 讀出來之後別人改過（還原、另一次掃描、網頁按了已賣）就不要蓋掉。KV 沒有真正的鎖，這只能把空窗縮到很短
  if (((await env.KV.get('swing', 'json')) || {}).rev !== s.rev || await frozen(env)) { const e = new Error('資料剛剛被改過，請重新整理再試一次'); e.changed = true; throw e; }
  s.rev = x.rev = crypto.randomUUID();
  s.updated = x.updated = new Date().toISOString();
  await putKV(env, 'swing', JSON.stringify(x));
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

// 持倉的「版本」：掃描程式算之前讀到、算完原樣送回來。中途改過或還原過就對不上，那次的結果不能用
const posVer = p => [p.date, p.price, p.shares, p.A ?? '', p.split ? p.split.d + ':' + p.split.s : '', p.rs || ''].join('|');

async function swingApi(request, url, env, cors) {
  try { return await swingRoute(request, url, env, cors); }
  catch (e) { if (e.changed) return jsonRes(cors, { error: e.message, changed: true }, 409); throw e; }
}
// 最近一個「已經收完」的日子（掃描算好的時間、送到的時間都要對得上）：平日 14:00 後 = 今天；開盤前和週末 = 上一個平日；盤中不能確定。
//   不知道今天是不是休市，所以休市日算出來會對不上，待核就繼續留著（寧可多留一天，不要用舊資料解除）
function doneDay(ms) {
  const p = twParts(ms), wk = d => d >= 1 && d <= 5;
  if (wk(p.dow) && p.min >= DAILY_CLOSE_MIN) return todayYmd(ms);
  if (wk(p.dow) && p.min >= 540) return null;
  let t = ms - 86400000;
  while (!wk(twParts(t).dow)) t -= 86400000;
  return todayYmd(t);
}
// 一般持倉用的：盤中收到的，最近收完的是上一個平日（早上補跑的掃描可能開盤後才送到）
function lastDone(ms) { return doneDay(ms) || doneDay(dayStart(ms) + 8 * 3600000); }
// 今天沒送成功、或不確定有沒有送到的提醒有幾則（給網頁顯示，免得以為今天沒事）
async function undelivered(env) {
  const now = Date.now(), today = todayYmd(now), out = { unsure: 0, failed: 0, void: 0 };
  const L = [];
  for (const k of ['swingFired', 'ordersFired', 'radarFired']) { const f = await env.KV.get(k, 'json'); if (f && f.tr && f.tr.day === today) L.push(...Object.values(f.tr.k)); }
  const st = await env.KV.get('state', 'json');
  L.push(...Object.values((st && st.tr) || {}).filter(r => todayYmd(r.at) === today));
  for (const r of L) if (r.status !== 'sent' && !(r.status === 'sending' && now - r.at < 3 * 60000)) out[r.status === 'void' ? 'void' : r.unsure || r.status !== 'failed' ? 'unsure' : 'failed']++;
  return out;
}
async function swingRoute(request, url, env, cors) {
  const res = (o, status = 200) => jsonRes(cors, o, status);
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/swing\/?/, '');
  const s = await swingLoad(env), ice = await frozen(env), locked = !!ice;
  const allow = buyAllowed(env);
  // 不開新倉期間，買進名單只剩「觀察」用的欄位：沒有限價、停損和可以買的標記，瀏覽器裡的舊網頁也叫不出買單
  const seen = sc => (!sc || allow ? sc : { ...sc, buyOk: false, cands: (sc.cands || []).map(c => ({ code: c.code, name: c.name, mkt: c.mkt, close: c.close, rsi2: c.rsi2, rs60: c.rs60, ttLower: c.ttLower, limit: null, stop: null, A: null, riskPct: 0 })) });
  const out = async () => res({ ...s, positions: s.positions.map(p => ({ ...p, pv: posVer(p), ...(locked ? { chk: 'locked', err: frozenMsg(ice) } : {}) })), scan: seen(s.scan), locked, maint: !!(ice && ice.maint), gap: !!(ice && ice.gap), why: ice ? frozenMsg(ice) : '', beatAt: ((await readBeat(env, Date.now())) || {}).at || null, asked: await askedToday(env, s.positions), now: Date.now(), lost: await undelivered(env), watch: watchList(env), ver: VERSION, cfg: { risk: swingRisk(env), capitalSet: parseFloat(env.CAPITAL) > 0, rule: SW, newBuys: allow } });
  if (request.method === 'GET' && (route === 'state' || route === '')) return out();
  if (request.method !== 'POST') return res({ error: '不支援' }, 405);
  if (locked) return res({ error: frozenMsg(ice), locked: true }, 423);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }

  if (route === 'ingest') {          // GitHub Actions 每天收盤後送來的掃描結果
    const { positions: upd, posRead, ...scan } = b;
    if (badMade(scan.made)) return res({ ok: false, error: BAD_MADE }, 400);
    // 比現有的還舊的掃描（例如 Yahoo 半夜少了最後一天）不收，免得把新名單蓋掉、又推播舊結果
    if (s.scan && scan.date && s.scan.date && scan.date < s.scan.date) return res({ ok: false, stale: true, error: '掃描日期比現有的舊，沒有存' }, 409);
    const again = s.scan && s.scan.date === scan.date;
    if (again && madeAt(scan.made) < madeAt(s.scan.made)) return res({ ok: false, stale: true, error: '這份比現有的更早算好，沒有存' }, 409);
    s.scan = scan;
    const exr = ((await env.KV.get('swingFired', 'json')) || {}).exr;
    // 待核對：restored（還原後）只有「讀過還原後的持倉、算成功」才能解除，其他情況都保留
    const mt = madeAt(scan.made), okDay = mt <= Date.now() + 60000 && doneDay(mt) === doneDay(Date.now()) ? doneDay(mt) : null;
    const hold = (p, chk, err) => { if (p.chk !== 'restored') { p.chk = chk; p.err = err; } };
    for (const p of s.positions) {      // 這次掃描沒有回報的持倉：標出來，不要讓舊的停損線看起來像今天的
      if (!(upd || []).some(u => u.id === p.id) && (posRead === false || (p.lastDate && p.lastDate < scan.date))) hold(p, 'stale', posRead === false ? `${scan.date} 的收盤掃描讀不到持倉，停損線沒有更新` : `${scan.date} 的收盤掃描沒有更新到這檔`);
    }
    for (const u of upd || []) {
      const p = s.positions.find(x => x.id === u.id);
      if (!p) continue;
      if (posRead === false) { hold(p, 'stale', `${scan.date} 的收盤掃描讀不到持倉，停損線沒有更新`); continue; }
      if (u.err) { hold(p, u.chk || 'data', u.err); continue; }   // 舊的跌破、到期紀錄留著，畫面和推播以「先核對」優先
      if (u.pv ? u.pv !== posVer(p) : p.chk === 'restored') { hold(p, 'stale', '掃描途中這檔的紀錄改過，停損線等下一次掃描重算'); continue; }
      if (!(u.stop > 0) || !(u.last > 0) || !(u.hiClose > 0) || !(u.days > 0)) { hold(p, 'data', '這次算出來的停損線、收盤價或天數不完整'); continue; }
      if (u.lastDate !== scan.date) { hold(p, 'stale', u.lastDate ? `日線日期是 ${u.lastDate}，跟掃描日 ${scan.date} 不一樣，停損線沒有更新` : '日線沒有日期，停損線沒有更新'); continue; }
      // 已經在待核的，資料一定要是「最近一個已收完的交易日」才解除。整批停在前一天、休市或盤中算的都不算
      if (p.chk && scan.date !== okDay) { hold(p, p.chk, `這次掃描的資料只到 ${scan.date}，不能確認是最新的收盤，繼續待核（連假期間會多等幾天）`); continue; }
      // 原本正常的也一樣：帶來新的一天、卻不是最近收完的那天，不能寫成「明天要賣」。休市日重算同一天的不受影響
      if (!p.chk && !(p.lastDate >= scan.date) && scan.date !== lastDone(Date.now())) { hold(p, 'stale', `這次掃描的資料只到 ${scan.date}，不能確認是最新的收盤，停損線等下一次掃描重算`); continue; }
      // 同一天的資料重算：最近收完的那天可以更正。更早的（例如今天收盤後才送到昨天的）內容一樣就沒事，不一樣就先核對
      if (!p.chk && p.lastDate === scan.date && scan.date !== lastDone(Date.now())
        && [['last'], ['stop'], ['hiClose'], ['days'], ['adj', 1], ['sf', 1], ['skip', 0], ['expire', false], ['expireTomorrow', false], ['trailOn', false]].some(([k, d]) => (p[k] ?? d) !== (u[k] ?? d))) { hold(p, 'stale', `${scan.date} 的資料重算之後跟原本不一樣，也不是最近一次收盤，停損線等下一次掃描重算`); continue; }
      delete p.err; delete p.chk; delete p.rs;
      // 盤中證交所已看到今天除權息，但 Yahoo 的還原價還沒更新（比例跟上次一樣）→ 這裡先換算，免得誤判跌破停損
      const x = exr && exr.day === scan.date && exr.ids[u.id];
      if (x && u.adj && p.adj && Math.abs(u.adj / p.adj - 1) < 0.001 && p.lastDate < u.lastDate)
        Object.assign(u, { adj: u.adj * x, stop: ceilTick(u.stop * x), initStop: ceilTick(u.initStop * x), hiClose: Math.round(u.hiClose * x * 100) / 100 });
      // 停損線「只升不降」由掃描程式負責（除權息時會跟著換算變低，所以這裡不能再跟舊的比大小）
      const stop = u.adj ? u.stop : Math.max(p.stop || 0, u.stop);
      Object.assign(p, { A: p.A || u.A, adj: u.adj || 1, hiClose: u.hiClose, stop, initStop: u.initStop, trailOn: u.trailOn,
        last: u.last, lastDate: u.lastDate, days: u.days, skip: u.skip || 0, sf: u.sf || 1, broke: u.last < stop, expire: u.expire, expireTomorrow: u.expireTomorrow, pnlPct: u.pnlPct });
    }
    // 先存、再推播：推播失敗時名單已經在了，reportRetry 會用存好的資料補送。同一天再收到，期限照第一次算
    if (!again || !s.scanAt) s.scanAt = new Date(Date.now()).toISOString();
    await swingSave(env, s);
    const force = url.searchParams.get('force') === '1';
    if (!env.BOT_TOKEN || !env.CHAT_ID) return pushRes(res, { status: 'off' });
    if (!force && s.pushed === scan.date) return pushRes(res, { status: 'done' });
    return pushRes(res, await pushReport(env, 'swingPush', scan.date, async (doubt, late) => swingReport(env, s, doubt, await askedOn(env, s), late), { force, until: swingUntil(s), ends: reportEnds(0, scan.date), made: madeAt(scan.made) }));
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
// 掃描那一天，盤中已經叫過（或可能叫過）賣出的持倉
async function askedOn(env, s) { const f = (await env.KV.get('swingFired', 'json')) || {}; return s.positions.filter(p => swingAsked(f, s.scan.date, p.id)).map(p => p.id); }
function swingReport(env, s, doubt, did = [], late = false) {
  const sc = s.scan, m = sc.market, P = s.positions;
  if (doubt || late) {      // 過了可以照做的時間，或前一份不確定有沒有送到：只列要核對的事實
    const at = (t, f, x) => { const R = P.filter(f); return R.length ? [`${t}：`, ...R.map(p => `・${p.name} ${p.code}${x(p)}`)] : []; }, ok = p => !swingChk(p), v = p => ` 收 ${px(p.last)}｜停損線 ${px(p.stop)}`;
    return (late ? histText : checkText)(`波段帳收盤整理 ${sc.date.slice(5).replace('-', '/')}`, [...at('收盤低於停損線', p => ok(p) && p.broke, v), ...at(`持有滿 ${SW.maxDays} 天`, p => ok(p) && !p.broke && p.expire, v),
      ...at(`快滿 ${SW.maxDays} 天`, p => ok(p) && !p.broke && !p.expire && p.expireTomorrow, v), ...at('停損線還不能用', swingChk, p => ` 資料日 ${p.lastDate || '不明'}`)], '波段帳頁');
  }
  const free = Math.max(0, SW.slots - P.length);
  const pct = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const allow = buyAllowed(env), md = sc.date.slice(5).replace('-', '/'), same = todayYmd(Date.now()) === sc.date, T = same ? '今天' : md, W = same ? '明天' : '下一個交易日';      // 過了半夜才送的，不能再寫「今天、明天」
  const L = [`📋【波段帳・收盤整理】${sc.date.slice(5).replace('-', '/')}`];
  if (!allow) L.push(`🚫 ${NO_BUY}`, `大盤 加權 ${px(m.close, true)}：日線${m.trend === 1 || sc.buyOk ? '多' : '空'}（只當觀察）`);
  else L.push(sc.buyOk ? `大盤 加權 ${px(m.close, true)}：日線多 ✅ 可以買` : `大盤 加權 ${px(m.close, true)}：日線空 ⛔ 先不買（只處理持股）\n日線收盤站上 ${px(m.upper, true)} 才轉多`);
  // 要賣的先講
  const out = P.filter(p => !swingChk(p) && (p.broke || p.expire)), sell = out.filter(p => !did.includes(p.id)), dup = out.filter(p => did.includes(p.id)), soon = P.filter(p => !swingChk(p) && !p.broke && !p.expire && p.expireTomorrow);
  if (sell.length) {
    L.push('', `🔴 ${W}要賣・全部賣（09:00 前掛零股限價，參考${T}收盤）：`);
    for (const p of sell) L.push(`・${p.name} ${p.code} 收 ${px(p.last)}｜${p.broke ? `收盤跌破停損線 ${px(p.stop)}` : `持有滿 ${SW.maxDays} 天`}｜${swingShares(p)}`);
  }
  if (dup.length) {
    L.push('', `🟠 ${T}盤中已經提醒過，先到券商 App 核對成交：`);
    for (const p of dup) L.push(`・${p.name} ${p.code} 收 ${px(p.last)}｜${p.broke ? `收盤跌破停損線 ${px(p.stop)}` : `持有滿 ${SW.maxDays} 天`}`);
    L.push('已經成交的，到波段帳頁按「已賣」。還在等成交的單，不要重複掛。', `確定${T}沒有處理的，${W}開盤前的提醒會再列一次。`);
  }
  L.push(...swingChkLines(P));
  if (soon.length) { L.push('', '⏰ 下一個有成交的交易日滿 60 天（當天 13:20 前賣出）：'); for (const p of soon) L.push(`・${p.name} ${p.code}`); }
  // 買進名單
  const list = (sc.cands || []).filter(c => !P.some(p => p.code === c.code));
  if (allow && sc.buyOk) {
    L.push('', `🟢 ${W}買進（空位 ${free}/${SW.slots} 格，依 60 日強度排序）：`);
    if (!list.length) L.push('沒有符合條件的股票');
    else if (!free) L.push(`8 格都滿了，先不買（符合 ${list.length} 檔）`);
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
// 剛從停用恢復（安全退回版、維護模式、排程中斷）：停用之前沒送成功的全部作廢。每一步都可以重做，做完才刪記號
//   還沒開始的（例如 08:00 恢復，08:35 的開盤前提醒還沒送過）不作廢，時間到照常送
//   L = 剛才看到的救回狀態。有救回要收尾的話，順序固定，最後一個寫入才是「完成」：
//     底稿改成收尾核對中 → 清理 → 刪計畫 → 刪停用記號 → 重新讀回來核對 → 底稿寫成完成
//   在「完成」寫進去之前，底稿自己就會擋住提醒和修改。中間不管哪一步斷掉，都是下一分鐘重新核對、接著做，不靠事後補鎖
async function resumeFromSafe(env, now, L) {
  const still = async () => {
    const A = await rescueLook(env);
    if (L.ready ? !(A.ready && A.use.d === L.use.d) : A.open) throw new Error('救回狀態在清理途中變了，先不恢復');
  };
  await still();
  const sealed = state => rescueSeal({ ...L.use, state, p: { at: L.use.at, want: L.use.want, keep: L.use.keep } });
  if (L.ready && L.base.state !== 'closing') await putKV(env, 'rescueBase', JSON.stringify(await sealed('closing')));
  const mark = markOf(await env.KV.get('safeMode'));      // 內容壞掉也要能往下走，不然會永遠鎖住
  const today = todayYmd(now), get = k => env.KV.get(k, 'json'), put = (k, v) => putKV(env, k, JSON.stringify(v));
  const kill = r => voidTry(r, now);
  await put('resume', { at: Math.max(now, Date.now()), safeAt: mark.at, why: mark.why });      // 這個時間以前的成交都算停用期間的，只請核對
  const state = await get('state');
  if (state) {
    const n = (state.pend || []).length;
    if (n) state.void = [...(state.void || []), ...state.pend.map(x => ({ code: x.code || '', kind: x.kind || '', why: '停用之前的提醒，不補發', at: now }))].slice(-10);
    delete state.pend; state.resumeAt = now;
    Object.values(state.tr || {}).forEach(kill);
    await put('state', state);
  }
  for (const k of ['swingFired', 'ordersFired', 'radarFired']) {
    const f = await get(k);
    if (!f) continue;
    delete f.pend;
    Object.values((f.tr && f.tr.k) || {}).forEach(kill);
    await put(k, f);
  }
  // 停用之前就收到、還沒送成功的收盤整理和雷達也作廢（恢復後重新算好的會照送）。早上提醒只有「今天已經試過」的才作廢
  const s = (await get('swing')) || {}, R = (await get('radar')) || {};
  for (const [k, id, had] of [['swingPush', s.scan && s.scan.date, true], ['radarPush', R.cur && R.cur.date + ':' + R.cur.mode, true], ['morningPush', today, false]]) {
    const r = await get(k), same = r && r.id === id;
    if (id && (same ? r.status !== 'sent' : had)) await put(k, same ? voidTry(r, now) : { tries: 0, first: now, at: now, id, status: 'void', voidAt: now });
  }
  await put('beat', { at: now });
  await still();
  // 真正放行的那一步（有救回：寫「完成」；沒有：刪停用記號）：先把同一個 key 的間隔等完，核對之後馬上做，而且只做一次
  //   失敗不在這一分鐘重試，因為重試隔了一秒，剛才的核對就不算數。下一分鐘整個重新核對
  if (L.plan) await delKV(env, 'rescue');
  if (L.ready) {
    await delKV(env, 'safeMode');
    const end = JSON.stringify(await sealed('done'));
    await pace('rescueBase'); await still(); await env.KV.put('rescueBase', end);
  } else { await pace('safeMode'); await still(); await env.KV.delete('safeMode'); }
}
async function resumeNotice(env, now) {
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID) return;
  const r = await env.KV.get('resume', 'json');
  if (!r || now - r.at > 3600000) return;
  await pushReport(env, 'resumePush', String(r.at), async () => {
    const P = ((await env.KV.get('swing', 'json')) || {}).positions || [], bad = P.filter(p => swingChk(p) || p.broke || p.expire);
    const why = p => (swingChk(p) ? '停損線還不能用' : p.broke ? `${fmt(Date.parse(p.lastDate))} 收 ${px(p.last)}，低於停損線 ${px(p.stop)}` : `持有滿 ${SW.maxDays} 天`);
    return `🔁【戰情室・已恢復自動提醒】${r.why === 'init' ? '新版第一次執行，已經檢查過一遍。' : r.why === 'gap' ? '偵測到排程有一段間隔沒有跑，照停用處理。' : '剛從停用恢復。'}\n停用之前沒送成功的提醒已經作廢，停用期間的價格也不會補發。\n${bad.length ? `這幾檔波段持倉要先核對：\n${bad.map(p => `・${p.name} ${p.code}：${why(p)}`).join('\n')}\n` : ''}請現在到波段帳頁、處理帳頁和券商 App 核對一次持股、停損和委託。\n${buyAllowed(env) ? '' : NO_BUY + '。\n'}${DISCLAIMER}`;
  }, { until: r.at + 3600000 });
}
// 早上 08:35：提醒掛單（照昨天收盤名單：要賣的、要買的）
async function swingMorning(env, now) {
  const p = twParts(now);
  if (!env.KV || p.dow < 1 || p.dow > 5 || p.min < 515 || p.min > 535) return;
  const s = (await env.KV.get('swing', 'json')) || {};
  const today = todayYmd(now);
  // 「今天已提醒」另外存，不跟持倉放一起（以前在網頁按「已買」會把記號蓋掉，同一則再推一次）
  if (!s.scan || (await env.KV.get('swingMorning')) === today || await frozen(env)) return;      // swingMorning 是舊版的紀錄
  const sellNow = () => (s.positions || []).filter(x => !swingChk(x) && (x.broke || x.expire));
  const done = L => pushReport(env, 'morningPush', today, async doubt => (doubt ? checkText(`${fmt(now)} 波段帳開盤前提醒`, [...sellNow(), ...(s.positions || []).filter(swingChk)].map(p => `・${p.name} ${p.code}`), '波段帳頁') : L.join('\n')), { until: dayStart(now) + 9 * 3600000 });
  // 名單必須是「上一個交易日」收盤的；比較舊就代表昨天的收盤掃描沒成功 → 不列買單，只提醒
  const prevDay = await prevTradeDay(now);
  if (s.scan.date < prevDay) {
    const old = sellNow();
    const L = [`⚠️【波段帳・名單過期】最新名單是 ${s.scan.date.slice(5).replace('-', '/')}，不是上一個交易日 ${prevDay.slice(5).replace('-', '/')} 的。`,
      buyAllowed(env) ? '🚫 今天先不要照舊名單買。' : `🚫 ${NO_BUY}。`];
    if (old.length) L.push('', `🔴 依 ${s.scan.date.slice(5).replace('-', '/')} 收盤本來就該賣的（賣之前先看最新價格）：`, ...old.map(x => `・${x.name} ${x.code} ${swingShares(x)}｜停損線 ${px(x.stop)}`));
    L.push(...swingChkLines(s.positions || []));
    if ((s.positions || []).length) L.push('', '持倉的停損線也還沒更新，13:20 的提醒會先用舊的停損線。');
    L.push('', `要補跑：打開 https://github.com/${SWING_WORKFLOW} → Run workflow，約 15 分鐘後收到新名單。`, DISCLAIMER);
    return done(L);
  }
  const P = s.positions || [], sc = s.scan;
  const sell = sellNow(), chk = swingChkLines(P);
  const free = Math.max(0, SW.slots - P.length);
  const list = buyAllowed(env) && sc.buyOk ? (sc.cands || []).filter(c => !P.some(x => x.code === c.code)).slice(0, free) : [];
  if (!sell.length && !list.length && !chk.length) return;
  const L = ['⏰【波段帳・開盤前掛單】09:00 第一次撮合（零股限價）'];
  if (sell.length) { L.push('', '🔴 賣出（全部賣，不分批）：'); for (const x of sell) L.push(`・${x.name} ${x.code} ${swingShares(x)}｜${x.broke ? `昨收 ${px(x.last)} 跌破停損線 ${px(x.stop)}` : '滿 60 天'}｜限價可掛昨收 ${px(x.last)}`); L.push('昨天已經成交，或已經掛好預約單的，不要再掛一次；成交的請到波段帳頁按「已賣」。'); }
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
  } catch (e) { console.log('查不到上一個交易日，改用上一個平日', errKind(e)); }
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
  // 兩邊都沒看到今天的行情：可能休市，也可能是資料晚到。照樣補跑（休市日掃到的不是今天，不會推播），只是補跑成功就不吵你
  const maybeOff = !(await seenOpen(env, now)) && (await yahooOpen(now)) === 'old';
  let ok = false, why = '';
  if (stage === 'kick' && env.GH_TOKEN) {
    try {
      const r = await fetch(`https://api.github.com/repos/${SWING_WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'war-room-worker', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'main' }),
      });
      ok = r.status === 204;
      if (!ok) why = 'GitHub 回覆 HTTP ' + r.status;
    } catch (e) { why = 'GitHub 連不上'; }
  }
  if (!env.BOT_TOKEN || !env.CHAT_ID) return;
  if (maybeOff && ok) return;
  const link = 'https://github.com/' + SWING_WORKFLOW, off = maybeOff ? '\n今天也可能是休市，休市就不用理這則。' : '';
  const msg = ok
    ? '⏳【波段帳】GitHub 14:45 的收盤掃描還沒跑，已自動請它補跑，名單約 3 分鐘後送到。'
    : stage === 'kick'
      ? `⚠️【波段帳】15:20 還沒收到今天的收盤名單（GitHub 排程延遲）。${env.GH_TOKEN ? `自動補跑失敗：${why}。` : ''}\n請打開 ${link} → Run workflow → Run workflow，約 3 分鐘後名單會送到。`
      : `⚠️【波段帳】17:30 還是沒收到今天的收盤名單。請打開 ${link} → Run workflow 手動跑一次。`;
  await sendAlert(env, msg + off);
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
      if (!ok) why = 'GitHub 回覆 HTTP ' + r.status;
    } catch (e) { why = 'GitHub 連不上'; }
  }
  if (!env.BOT_TOKEN || !env.CHAT_ID) return;
  const name = mode === 'morn' ? '盤前雷達（07:40）' : '盤後雷達（21:40）';
  await sendAlert(env, ok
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
//   10:00、11:00、12:00、13:00 每根 1 小時 K 收完：停損看 1 小時收盤的，用「那一根已收完的 K 棒」的收盤價判斷；查不到就說待核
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
  // 有一列不對就整份不存，只講第幾列、哪一欄，不把輸入的內容帶回去
  if (!b || !Array.isArray(b.rows) || (b.date != null && !realDay(b.date))) return res({ error: '資料格式錯誤' }, 400);
  if (b.rows.length > MAX_ROWS) return res({ error: `一份掛單表最多 ${MAX_ROWS} 檔，這份有 ${b.rows.length} 列，整份都沒有存` }, 400);
  const rows = [], F = { b1: '第一批', b2: '第二批', keep: '保留線', stop: '停損' };
  for (const [i, r] of b.rows.entries()) {
    const no = why => res({ error: `第 ${i + 1} 列${why}，整份都沒有存` }, 400);
    if (!r || typeof r.code !== 'string' || !/^\d{4,6}[A-Z]?$/.test(r.code)) return no('的代號格式不對');
    const same = rows.findIndex(x => x.code === r.code);
    if (same >= 0) return no(`跟第 ${same + 1} 列是同一檔，一檔只能有一列`);
    const v = Object.fromEntries(Object.keys(F).map(k => [k, priceOf(r[k])])), odd = Object.keys(F).find(k => v[k] === undefined);
    if (odd) return no(`的${F[odd]}不是完整的價格`);
    if (![undefined, null, '1h', 'close'].includes(r.stopBy)) return no('的停損看法看不懂');
    rows.push({ code: r.code, name: String(r.name || r.code).slice(0, 12), ...v, stopBy: r.stopBy === 'close' ? 'close' : '1h' });
  }
  const ice = await frozen(env);
  if (ice) return res({ error: frozenMsg(ice), locked: true }, 423);
  const o = { date: b.date || todayYmd(Date.now()), set: new Date(Date.now()).toISOString(), rows };
  await putKV(env, 'orders', JSON.stringify(o));
  return res(o);
}

const MAX_ROWS = 20;
// 真的有這一天才算（2026-02-30 不算）
const realDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().slice(0, 10) === d;
// 價格：沒填 = null，正常的數字 = 數字，其他（混了文字、0、負數）= undefined，不能只截前面的數字來用
function priceOf(v) {
  if (v == null || v === '' || v === '-') return null;
  const x = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
  return isFinite(x) && x > 0 ? x : undefined;
}
// 已經存著的舊表可能有重複的股票或看不懂的價位：同一檔併成一列，標 warn，只請核對，不叫你掛單
//   減碼價取最低的、停損取最高的，風險才不會漏報
function tableRows(list) {
  const out = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || !/^\d{4,6}[A-Z]?$/.test(r.code || '')) continue;
    const v = { b1: priceOf(r.b1), b2: priceOf(r.b2), keep: priceOf(r.keep), stop: priceOf(r.stop) }, odd = Object.values(v).includes(undefined);
    for (const k of Object.keys(v)) if (v[k] === undefined) v[k] = null;
    const x = out.get(r.code);
    if (!x) { out.set(r.code, { ...r, ...v, name: String(r.name || r.code), stopBy: r.stopBy === 'close' ? 'close' : '1h', ...(odd ? { warn: 'odd' } : {}) }); continue; }
    const P = [x.b1, x.b2, v.b1, v.b2].filter(Boolean), S = [x.stop, v.stop].filter(Boolean);
    Object.assign(x, { warn: 'dup', b1: P.length ? Math.min(...P) : null, b2: null, keep: null, stop: S.length ? Math.max(...S) : null, stopBy: x.stopBy === '1h' || r.stopBy !== 'close' ? '1h' : 'close' });
  }
  return [...out.values()];
}
// 某個整點那一根 1 小時 K 的收盤價。只認時間對得上、已經收完的 K 棒；沒有就回傳 null，不拿現價、買價代替
async function hourClose(env, code, end, now, state) {
  const st = (state.sym || {})[code];
  if (st && st.hBar && st.hBar.e === end) return st.hBar.c;
  if (!env.FUGLE_KEY || now < end + DELAY_FUGLE * 60000) return null;
  try { const b = (await fetchFugle60(env, code)).find(b => barEnd60(b.t) === end); return b ? b.c : null; } catch (e) { console.log('富果 1 小時 K', errKind(e)); return null; }
}
async function ordersWatch(env, now) {
  const T = twParts(now);
  // 13:35 收盤後到 14:00：只在收盤總結還沒送成功時補送
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || T.dow < 1 || T.dow > 5 || T.min < 540 || T.min >= 840) return;
  const o0 = await env.KV.get('orders', 'json'), o = o0 && { ...o0, rows: tableRows(o0.rows) };
  if (!o || !o.rows.length) return;
  const today = todayYmd(now);
  if ((Date.parse(today) - Date.parse(o.date)) / 86400000 > ORDERS_MAX_AGE_DAYS || await frozen(env)) return;
  const min = T.min, fired = firedToday(await env.KV.get('ordersFired', 'json'), today), before = JSON.stringify(fired);
  if (min > 815 && fired.sum === today) return;
  // 上市、上櫃都問一次（不用記哪一檔在哪個市場；問錯的那邊不會回資料）
  //   多問一個加權指數（t00）：今天沒有大盤行情就是休市，不用吵你
  const ex = ['tse_t00.tw', ...o.rows.flatMap(r => [`tse_${r.code}.tw`, `otc_${r.code}.tw`])].join('|');
  let Q = [];
  try {
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
    Q = (await r.json()).msgArray || [];
  } catch (e) { console.log('掛單表行情抓不到', errKind(e)); }
  const rt = Math.max(now, Date.now()), it = tradeAt(Q.find(m => m.c === 't00') || {});
  const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  const live = {};
  for (const m of Q) {
    const t = tradeAt(m);
    if (m.c === 't00' || !t || dayStart(t) !== dayStart(now) || t > rt + AHEAD) continue;      // 沒有時間、不是今天、時間在未來：當作沒有行情
    live[m.c] = { z: num(m.z), h: num(m.h), l: num(m.l), y: num(m.y), t };     // z 只放真的成交價；沒成交就是 null，不用買價、開盤價代替
  }
  // 今天有沒有看到有效的行情（時間是今天、不在未來）。沒有的話，不管是停在昨天、整批空的還是連不上，都照同一套判斷
  const fresh = Object.keys(live).length > 0 || (!!it && dayStart(it) === dayStart(now) && it <= rt + AHEAD), src = await sourceState(env, now, fresh);
  const toldNoq = [...Object.keys(fired), ...Object.keys((fired.tr && fired.tr.k) || {}).filter(k => maybeSent(fired.tr.k[k]))].some(k => k.startsWith('noq'));
  if (!fresh && (src === 'shut' || src === 'wait' || (src === 'unknown' && min >= CLOSE_MIN && toldNoq))) return;      // 收盤後還是不知道有沒有開盤、已經待核過一次：不再發
  const msgs = [], fire = (k, text, m) => { if (fired[k] !== today) msgs.push([k, text, m]); };
  const tbl = `（${o.date.slice(5).replace('-', '/')} 的掛單表）`, closed = min >= 812, shut = min >= CLOSE_MIN;      // closed 13:32 後：今天收盤價；shut 13:30 後：不再發「現在掛單」
  const say = v => (v == null ? '現在沒有成交價' : `現價 ${px(v)}`);

  // 從備份還原、還沒重新確認的表：舊價位可能早就碰過，不給動作。只在現在的成交價低於停損時提醒核對
  if (o.chk) {
    fire('ochk', `🟡【處理帳・掛單表要先確認】這份掛單表${tbl.slice(1, -1)}是從備份還原的，裡面的價位可能已經碰過或處理過。\n確認之前不會提醒第一批、第二批。請到處理帳頁看過一次，再按「存到 Worker」，之後新碰到的價位才會提醒。\n${DISCLAIMER}`);
    if (!closed) for (const row of o.rows) {
      const z = quoteDoubt((live[row.code] || {}).t, rt) ? null : live[row.code].z;
      if (row.stop && z != null && z < row.stop) fire(`${row.code}:rchk:${row.stop}`, `🟠【處理帳・請先核對】${row.name} ${row.code} 現價 ${px(z)}，低於還原掛單表的停損價 ${px(row.stop)}。\n這份表還沒確認，請先到券商 App 核對這檔還有沒有持股、停損價對不對，再自己決定。\n${DISCLAIMER}`, { ev: live[row.code].t });
    }
    return deliver(env, 'ordersFired', fired, msgs, today, { before, now });
  }

  // 盤中才存的新表，或盤中才從安全退回版換回來：在那之前的成交、最高、最低、整點收盤都是舊事件，不算
  const back = await env.KV.get('resume', 'json');
  const setAt = Math.max(Date.parse(o.set) || 0, (back && back.at) || 0), mark = o.set + '/' + setAt;
  if (setAt > dayStart(now) + 540 * 60000) {
    if ((fired.base || {}).set !== mark) fired.base = { day: today, set: mark, rows: {} };
    for (const r of o.rows) if (live[r.code] && !fired.base.rows[r.code]) fired.base.rows[r.code] = { h: live[r.code].h, l: live[r.code].l };     // 那一分鐘查不到這檔，就等查到的第一次
  }
  const base = (fired.base || {}).set === mark ? fired.base.rows : {};
  // 整點收盤：10:00 那一根最晚看到 10:59，13:00 那一根最晚看到 13:29
  const end = [600, 660, 720, 780].find(m => min >= m && min < Math.min(m + 60, 810)), endMs = end && dayStart(now) + end * 60000;
  if (!fired.bar || fired.bar.end !== end) { if (end) fired.bar = { day: today, end, c: {} }; else delete fired.bar; }
  // 監控那邊今天有沒有叫過這幾檔。讀不到 = 不知道，當作可能叫過（先核對）
  let state = null, seen = 0, monTr = null;
  try { state = (await env.KV.get('state', 'json')) || {}; monTr = state.tr || {}; } catch (e) { console.log('監控紀錄讀不到', errKind(e)); }
  const monTold = c => !monTr || monAsked(monTr, c, now);
  // 每分鐘最多查 3 檔 K 棒，輪流查，前面幾檔一直缺也不會擋住後面的
  // risk = 今天曾經碰到停損價的，記下來：之後行情斷了也要待核，不能當作沒跌破
  if (!fired.risk) fired.risk = { day: today, c: {} };
  const low = r => { const v = live[r.code] || {}; if (r.stop && ((v.l != null && v.l <= r.stop) || (v.z != null && v.z <= r.stop))) fired.risk.c[r.code] = r.stop; return !!r.stop && (v.l != null ? v.l <= r.stop : fired.risk.c[r.code] === r.stop); };
  const risky = new Set(o.rows.filter(low).map(r => r.code));
  if (!Object.keys(fired.risk.c).length) delete fired.risk;
  const need = o.rows.filter(r => r.stopBy === '1h' && risky.has(r.code) && !((fired.bar || {}).c || {})[r.code]).map(r => r.code);
  const turn = need.length > 3 ? [0, 1, 2].map(i => need[(min * 3 + i) % need.length]) : need;

  // 同一檔今天已經叫過（或可能叫過）的，後面都改成先核對。唯一的例外：第一批、第二批是不同的部分，各叫一次
  const tried = k => maybeSent(((fired.tr || {}).k || {})[k]), told = k => fired[k] === today || tried(k), stopAsked = c => orderAsked(fired, today, c, 'h\\d+');
  const ASK = { stop: '今天前面已經有一則這檔碰到停損的提醒（可能已經送到），這則只是告訴你新的狀況。', same: '這一批今天前面已經提醒過（可能已經送到，那時候的價位可能不一樣），這則只是告訴你新的狀況。',
    mon: monTr ? '今天監控股那邊已經有一則叫你處理這檔的提醒（可能已經送到），這則只是告訴你新的狀況。' : '現在讀不到監控股的送出紀錄，不能確認這檔是不是已經提醒過。', low: '這檔的整點收盤也在停損價下面，不要照這一批另外掛單。',
    warn: '掛單表裡這檔有重複的列，或有看不懂的價位，不能確定該照哪一個，所以不叫你掛單。請核對後重新存一次表。' };
  const CHECK = '請先到券商 App 核對委託、成交和剩下的持股。已經處理過，就不要再做一次。';
  const odd = o.rows.filter(r => r.warn);
  if (odd.length && !shut) fire('ofix:' + odd.map(r => r.code).join('+'), `🟡【處理帳・掛單表要重新存】${tbl.slice(1, -1)}裡，這幾檔有重複的列或看不懂的價位：${odd.map(r => `${r.name} ${r.code}`).join('、')}\n這幾檔碰到價位只會請你核對，不會叫你掛單。其他檔照常。\n請到處理帳頁改成一檔一列，再按「存到 Worker」。\n${DISCLAIMER}`);
  const long = blankLong(fired, today, o.rows.filter(r => live[r.code] && live[r.code].z == null).map(r => r.code), now);
  for (const row of o.rows) {
    const lv = live[row.code] || {}, b0 = base[row.code] || {}, bad = lv.t ? quoteDoubt(lv.t, rt) : '沒有今天的行情。';
    const head = `${row.name} ${row.code} ${say(lv.z)}${bad && lv.z != null ? `（${fmt(lv.t, true)} 的成交）` : ''}`;
    const nz = lv.z != null && lv.t > setAt ? lv.z : null;      // 存表之後才成交的價格。重新存表不會讓舊成交變成新事件
    const hitUp = p => p && !shut && ((nz != null && nz >= p) || (lv.h != null && lv.h >= p && !(b0.h >= p)));
    const act = { ev: lv.t, t: lv.t || null, until: closeAt(now) };
    // 先看整點停損（風險最高的先判斷），再看到價，同一輪才不會各叫一次
    //   今天最低都沒到停損的不用查；存表時那個整點已經過了的不算
    const hourly = row.stop && row.stopBy === '1h' && end && setAt < endMs && risky.has(row.code), hh = end ? `${Math.floor(end / 60)}:00` : '', k = `${row.code}:h${end}:${row.stop}`;
    let c = hourly ? fired.bar.c[row.code] : null;
    if (hourly && fired[k] !== today && c == null && turn.includes(row.code) && seen < 3) {
      seen++; c = await hourClose(env, row.code, endMs, now, state || {});
      if (c != null) fired.bar.c[row.code] = c;
    }
    const below = c != null && c < row.stop, touch = `${row.code}:touch:${row.stop}`, info = `${row.code}:hi${end}:${row.stop}`, noPx = lv.z == null || !!bad;
    const batchAsked = orderAsked(fired, today, row.code, 'b[12]'), stopFirst = stopAsked(row.code) && !tried(k);
    // 這一輪真的可以叫你照停損處理：整點收在下面、現在也還在下面、今天還沒有任何一則叫過這檔
    //   stopNow = 停損條件這一輪成立、要講。其中沒有人叫過、表也沒問題的，才是可以照做的 stopAct
    const recheck = `${row.code}:h${end}r:${row.stop}`, stopNow = below && fired[k] !== today && !tried(k) && !stopFirst && !noPx && lv.z < row.stop && !told(info) && !told(recheck);
    const stopAct = stopNow && !batchAsked && !monTold(row.code) && !row.warn;
    // 到價了，但行情已經過期：只請核對，不叫你掛單。之後有新的行情再照規則提醒
    const hits = [];
    const batch = (b, n, text) => {
      const p = row[b], k = `${row.code}:${b}:${p}`;
      if (!hitUp(p) || fired[k] === today) return;
      const why = row.warn ? 'warn' : stopAsked(row.code) ? 'stop' : orderAsked(fired, today, row.code, b) ? 'same' : monTold(row.code) ? 'mon' : below && (noPx || lv.z < row.stop) ? 'low' : '';
      if (bad) fire(`${row.code}:${b}q:${p}`, `🟡【處理帳・到價待核】${row.name} ${row.code} 今天曾到${n} ${px(p)}\n${bad}\n不能確定現在的價格。請到券商 App 核對這檔的價格和委託，再自己決定。\n${tbl}\n${DISCLAIMER}`, { ev: lv.t });
      else if (tried(k)) fire(k, text, act);      // 這一則自己可能送到過：走最後一次核對
      else if (stopNow) hits.push([stopAct ? k : `${row.code}:${b}r:${p}`, `${n} ${px(p)}`]);      // 併進停損那一則
      else if (why) fire(`${row.code}:${b}r:${p}`, `🟡【處理帳・到價，請先核對】${head}\n今天曾到${n} ${px(p)}。\n${ASK[why]}\n${CHECK}\n${tbl}\n${DISCLAIMER}`, { ev: lv.t });
      else fire(k, text, act);
    };
    batch('b1', row.warn === 'dup' ? '表裡最低的減碼價' : '第一批', `🟠【處理帳・到第一批 1/3】${head}\n今天最高 ${px(lv.h ?? lv.z)} 已到第一批 ${px(row.b1)}。\n動作：有掛限價單的話應該已成交（到元大 App 確認）；還沒掛的現在掛 ${px(row.b1)} 賣 1/3。${row.b2 ? `下一批 ${px(row.b2)}。` : ''}\n${tbl}\n${DISCLAIMER}`);
    batch('b2', '第二批', `🟠【處理帳・到第二批 1/3】${head}\n今天最高 ${px(lv.h ?? lv.z)} 已到第二批 ${px(row.b2)}。\n動作：有掛單應該已成交；沒掛的現在掛 ${px(row.b2)} 再賣 1/3。${row.keep ? `最後 1/3：收盤 ≥ ${px(row.keep)} 就留著。` : ''}\n${tbl}\n${DISCLAIMER}`);
    if (!row.stop) continue;
    // 整點已經確定收在下面的，由下面那幾則講，不再另外說「盤中碰到先不賣」
    if (!shut && !below && !stopAsked(row.code) && ((nz != null && nz <= row.stop) || (lv.l != null && lv.l <= row.stop && !(b0.l != null && b0.l <= row.stop))))
      fire(touch, `🟤【處理帳・盤中碰到停損價】${head}\n今天最低 ${px(lv.l)}，碰到停損價 ${px(row.stop)}。\n規則看${row.stopBy === 'close' ? '收盤（13:30）' : ' 1 小時收盤（每個整點）'}：盤中碰到先不賣，不要殺低。收完會再通知。\n${tbl}\n${DISCLAIMER}`, { ev: lv.t, until: closeAt(now) });
    if (!hourly || fired[k] === today) continue;
    const more = hits.length ? `今天最高 ${px(lv.h ?? lv.z)}，也到過${hits.map(x => x[1]).join('、')}。先核對那邊有沒有掛單、成交了沒有，再用剩下的持股算。\n` : '';
    const bar = `${hh} 收完的那根 1 小時 K 收在 ${px(c)}（已收完的 K 棒），低於停損 ${px(row.stop)}。`, also = [touch];
    if (below && (stopAct || tried(k)))
      fire(k, `🔴【處理帳・1 小時收盤跌破停損】${row.name} ${row.code}\n${bar}\n現在成交價 ${px(lv.z)}，還在停損價下面，停損成立。\n${more}動作：照出場表處理剩下的持股（原則每次賣 1/3，不要一天全賣）。${NO_DOUBLE}\n${tbl}\n${DISCLAIMER}`, { ...act, until: Math.min(endMs + 3600000, closeAt(now)), also: [...also, ...hits.map(x => x[0])] });
    else if (below && stopFirst)
      fire(`${row.code}:h${end}r:${row.stop}`, `🟠【處理帳・又一個整點收在停損價下面，請先核對】${row.name} ${row.code}\n${bar}${say(lv.z)}。\n${ASK.stop}\n${CHECK}\n${tbl}\n${DISCLAIMER}`, { ev: endMs, also });
    else if (below && noPx)
      fire(`${row.code}:hn${end}:${row.stop}`, `🔴【處理帳・1 小時收盤跌破停損，請先核對】${row.name} ${row.code}\n${bar}\n${lv.z == null ? '現在沒有成交價' : bad.replace('。', '')}，請先到券商 App 核對，再自己決定。\n${tbl}\n${DISCLAIMER}`, { ev: endMs, also });
    else if (below && lv.z >= row.stop)
      fire(info, `🟤【處理帳・1 小時收盤跌破停損，但已經回升】${row.name} ${row.code}\n${bar}\n現在成交價 ${px(lv.z)}，已經回到停損價上面。先不要照跌破處理，看下一個整點收盤。\n${tbl}\n${DISCLAIMER}`, { ...act, until: Math.min(endMs + 3600000, closeAt(now)), also });
    else if (below && !told(info))      // 停損條件到了，但今天已經有一則叫你處理這檔：風險講清楚，餘量先核對
      fire(recheck, `🔴【處理帳・1 小時收盤跌破停損，先核對${row.warn ? '掛單表' : '前一筆'}】${row.name} ${row.code}\n${bar}\n現在成交價 ${px(lv.z)}，還在停損價下面，停損條件已經到了。\n${more}${row.warn ? ASK.warn : batchAsked ? '今天前面已經提醒過到價的那一批，提醒過不代表已經成交。' : ASK.mon}\n請現在就到券商 App 核對${row.warn ? '' : '那一筆的'}委託、成交和剩下的持股，還掛著的單先決定留著還是取消，剩下的再照出場表決定。已經處理過，就不要再做一次。\n${tbl}\n${DISCLAIMER}`, { ev: endMs, also: [...also, ...hits.map(x => x[0])] });
    else if (c == null && min >= end + (env.FUGLE_KEY || (state && !(state.sym || {})[row.code]) ? 10 : end === 780 ? 20 : 40) && (noPx || lv.z < row.stop))
      fire(`${row.code}:hq${end}:${row.stop}`, `🟡【處理帳・整點收盤待核】${head}\n查不到 ${hh} 那根 1 小時 K 的收盤價，不能確定有沒有跌破停損 ${px(row.stop)}。\n請到券商 App 看 1 小時 K 線，不要只看現價就賣。\n${tbl}\n${DISCLAIMER}`, { ev: endMs });
  }
  // 13:20 還是沒有可用的行情：整理成一則待核。沒資料不等於沒跌破
  if (min >= 800 && !shut) {
    const N = o.rows.filter(r => { const v = live[r.code]; return (!v || quoteDoubt(v.t, rt) || v.l == null || v.h == null || long.includes(r.code)) && ![...msgs.map(x => x[0]), ...Object.keys(fired)].some(k => k.startsWith(`${r.code}:hq780:`)); });
    const why = r => (!live[r.code] ? '沒有今天的行情' : quoteDoubt(live[r.code].t, rt).replace('。', '') || (long.includes(r.code) ? blankWhy(fired, r.code) : '最高或最低價是空白')) + ((fired.risk || { c: {} }).c[r.code] ? '（今天稍早碰過停損價）' : '');
    for (const [k, codes] of missGroups('noq', N.map(r => r.code), [...Object.keys(fired), ...Object.keys((fired.tr && fired.tr.k) || {})])) {
      const L = codes.map(c => N.find(r => r.code === c)).map(r => `・${r.name} ${r.code}：${why(r)}`);
      fire(k, `🟡【處理帳・行情待核】到 ${fmt(now, true).slice(-5)}，這幾檔沒有可用的行情：\n${L.join('\n')}\n${src === 'unknown' ? MAYBE_HOLIDAY + '\n' : ''}不能確認有沒有碰到停損價，不代表沒有跌破。請到券商 App 核對。\n${tbl}\n${DISCLAIMER}`, { ev: rt, doubt: checkText(`${fmt(now)} 處理帳行情待核`, L, '處理帳頁') });
    }
  }
  // 收盤總結（一則）：成交時間要到 13:30 才算收盤價，不然寫待核
  if (closed && fired.sum !== today && (Object.keys(live).length || min >= 835)) {      // 整批行情抓不到時，先等到 13:55
    const C = [], L = [`📋【處理帳・收盤對照掛單表】${today.slice(5).replace('-', '/')} ${tbl}`];
    for (const row of o.rows) {
      const lv = live[row.code], b0 = base[row.code] || {};
      if (!lv || lv.z == null || lv.t < closeAt(now)) { C.push(`・${row.name} ${row.code}：收盤價待核`); L.push(`・${row.name} ${row.code}：收盤價待核（${!lv || lv.z == null ? '沒有成交價' : `成交時間停在 ${fmt(lv.t, true)}`}），請看券商 App`); continue; }
      const t = [], up = (p, n) => { if (p) t.push(lv.h == null && lv.z < p ? `${n} ${px(p)}：最高價空白，不能確認有沒有到` : (lv.h ?? lv.z) >= p ? `${n} ${px(p)} ✓到了${b0.h >= p ? '（今天曾到價，無法確認是存表前還是存表後）' : ''}` : `${n} ${px(p)} 沒到`); };
      if (row.warn) t.push('⚠ 掛單表這檔有重複的列或看不懂的價位，先核對');
      up(row.b1, row.warn === 'dup' ? '最低的減碼價' : '第一批'); up(row.b2, '第二批');
      if (row.keep) t.push(lv.z >= row.keep ? `收盤 ≥ 保留線 ${px(row.keep)} → 最後 1/3 留著` : `保留線 ${px(row.keep)} 沒站上`);
      if (row.stop) t.push(lv.z < row.stop ? `🔴 收盤 < 停損 ${px(row.stop)}${row.stopBy !== 'close' ? '' : row.warn ? ' → 先核對掛單表和剩下的股數' : orderAsked(fired, today, row.code) || monTold(row.code) ? ' → 今天前面已經提醒過這檔，先核對今天的委託、成交和剩下的股數。還有剩的，明天開盤前再照表決定' : ' → 明天照表賣'}` : `停損 ${px(row.stop)} 守住`);
      C.push(`・${row.name} ${row.code} 收 ${px(lv.z)}｜今天最高 ${px(lv.h)}、最低 ${px(lv.l)}${row.stop ? `｜停損價 ${px(row.stop)}${lv.z < row.stop ? '，收盤在下面' : ''}` : ''}`);
      L.push(`・${row.name} ${row.code} 收 ${px(lv.z)}${lv.y ? `（${((lv.z / lv.y - 1) * 100).toFixed(1)}%）` : ''}｜${t.join('｜')}`);
    }
    if (src === 'unknown') L.push(MAYBE_HOLIDAY);
    L.push('明天的掛單價要重算：新表貼到處理帳頁的「📌 掛單價推播」。', DISCLAIMER);
    msgs.push(['sum', L.join('\n'), { ev: rt, doubt: checkText(`處理帳收盤對照 ${today.slice(5).replace('-', '/')}`, C, '處理帳頁') }]);
  }
  await deliver(env, 'ordersFired', fired, msgs, today, { before, now, why: k => {
    if (k.startsWith('noq')) return shut ? '已經收盤' : '行情已經恢復';
    const [code, kind, p] = k.split(':'), row = o.rows.find(r => r.code === code);
    if (/^h[a-z]?\d/.test(kind) && kind.replace(/\D/g, '') !== String(end)) return '已經過了那個整點的期限';
    if (!row || ![row.b1, row.b2, row.stop].some(x => String(x) === p)) return '掛單表已經沒有這個價位';
    if (shut) return '已經收盤，過了可以動作的時間';
    return !live[code] && !closed ? 'hold' : '條件已經不成立';
  } });
}

// 盤中檢查分兩種結果：
//   ① 停損線可以直接比 → 照規則提醒（接近、預估跌破、滿 60 天），同時成立就合成一則
//   ② 不能確定（減資、分割、缺資料、沒成交…）→ 只發一則「先核對」，列出全部原因，不附股數、不叫你賣
async function swingIntraday(env, now) {
  if (!env.KV || !isMarketOpen(now)) return;
  const s = (await env.KV.get('swing', 'json')) || {};
  const P = s.positions || [];
  if (!P.length || await frozen(env)) return;
  const min = twParts(now).min, today = todayYmd(now), late = min >= 800, shut = min >= CLOSE_MIN;      // 13:30 收盤後不再叫你現在掛單
  // 多問一個加權指數（t00），用來分辨「休市」「整批行情抓不到」「只有這檔沒行情」
  const ex = ['tse_t00.tw', ...P.map(p => `${p.mkt === 'otc' ? 'otc' : 'tse'}_${p.code}.tw`)].join('|');
  let rows = [];
  try {
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
    rows = (await r.json()).msgArray || [];
  } catch (e) { console.log('波段盤中行情抓不到', errKind(e)); }
  const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  const isToday = m => !tradeAt(m) || dayStart(tradeAt(m)) === dayStart(now);
  const idx = rows.find(m => m.c === 't00');
  // 跟掛單表、監控用同一套：有一筆時間是今天、不在未來的行情，才算看到今天開盤。停在昨天、整批空的、連不上，都先問第二個來源
  const rt = Math.max(now, Date.now()), fresh = rows.some(m => { const t = tradeAt(m); return t && isToday(m) && t <= rt + AHEAD; });
  const old = !fresh && !rows.some(m => m.c !== 't00' && !tradeAt(m)), src = await sourceState(env, now, fresh);
  if (old && (src === 'shut' || src === 'wait')) return;
  const live = {};
  for (const m of rows) {
    if (m.c === 't00' || !isToday(m)) continue;
    // 剛好沒成交時 z 是 "-"：改用最佳買價（跟處理帳一樣）。traded = 今天真的有成交過
    live[m.c] = { z: num(m.z) || num(String(m.b || '').split('_')[0]), bid: num(m.z) == null, t: tradeAt(m), traded: num(m.z) != null || num(m.v) != null, y: num(m.y), u: num(m.u), w: num(m.w) };
  }
  const back = ((await env.KV.get('resume', 'json')) || {}).at || 0;
  const fired = firedToday(await env.KV.get('swingFired', 'json'), today), before = JSON.stringify(fired);
  const msgs = [];
  const tried = k => maybeSent(((fired.tr || {}).k || {})[k]);      // 這一則自己可能送到過：走自己的「最後一次核對」
  const known = k => fired[k] === today;       // 真的送出去過才算；沒送成功的下面會重新判斷
  const fire = (k, text, m) => { if (fired[k] !== today) msgs.push([k, text, m]); };
  // 同一個原因一天只在風險變高時再提醒：0 只是待核 → 1 低於舊停損線 → 2 13:20 還在線下。風險下降不重發；換了原因算新事件
  const check = (key, lv, text, m) => {
    for (let k = lv + 1; k <= 2; k++) if (known(`${key}:${k}`)) return;
    fire(`${key}:${lv}`, text, m);
  };
  if (old || (!Object.keys(live).length && !idx)) {
    if (late && !shut) fire('batch', `⚪【波段・行情抓不到】到 ${fmt(now, true).slice(-5)} 整批行情${old && rows.length ? '都沒有今天可用的資料' : '都抓不到'}，今天無法檢查 ${P.length} 檔持倉的停損。${src === 'unknown' ? MAYBE_HOLIDAY : ''}請到券商 App 自己看一下。\n${DISCLAIMER}`, { ev: rt });
    return deliver(env, 'swingFired', fired, msgs, today, { before, now, why: () => 'hold' });
  }
  for (const p0 of P) {
    const lv = live[p0.code] || {}, z = lv.z, C = swingDoubt(p0, lv, today);
    const exr = C.hard.length ? 1 : exRatio(p0, lv, today);
    const p = exr === 1 || !p0.stop ? p0 : { ...p0, stop: ceilTick(p0.stop * exr) };
    if (exr !== 1) fired.exr = { day: today, ids: { ...((fired.exr && fired.exr.ids) || {}), [p0.id]: Math.round(exr * 1e4) / 1e4 } };   // 收盤掃描時核對用
    // 今天有成交才算多持有一天（停牌、整天沒成交不算進 60 天）
    const isNew = p.lastDate && p.lastDate < today, day = (p.days || 1) + (isNew && lv.traded ? 1 : 0);
    const due = day >= SW.maxDays && min >= 795 && !shut;
    // 13:20 之後（滿 60 天的從 13:15 起）要叫你賣，一定要有真的成交價，而且不能停在很久以前。剛好這一分鐘沒成交就等，13:25 還是沒有才請你核對
    const bad = quoteDoubt(lv.t, rt);
    if (z != null && lv.t && lv.t <= back) C.soft.push('這是停用期間的成交價，還沒看到恢復之後的成交。');
    if ((late || due) && z != null && (lv.bid || bad)) {
      if (lv.bid && lv.traded && min < 805 && !C.hard.length) continue;
      C.soft.push(lv.bid ? '現在沒有成交價，用的是別人掛的買價。' : bad);
    }
    const maybeDue = !due && !shut && min >= 795 && isNew && !lv.traded && day + 1 >= SW.maxDays;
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
      check(`${p.id}:chk:${sig}`, danger, L.join('\n'), { ev: lv.t || rt });
      continue;
    }
    if (z == null) continue;
    const head = `${p.name} ${p.code} 現價 ${px(z)}｜停損線 ${px(p.stop)}${exr === 1 ? '' : `（今天除權息，已從 ${px(p0.stop)} 換算）`}｜${swingShares(p)}`;
    if (shut && under && lv.t < dayStart(now) + CLOSE_MIN * 60000) C.soft.push('還沒看到 13:30 的收盤價。');
    const act = { ev: lv.t, t: lv.t || null, until: closeAt(now) };
    if (shut) {
      if (under && !known(p.id + ':close'))
        fire(p.id + ':after', `🟡【波段・今天已收盤】${p.name} ${p.code} ${C.soft.length ? '最後看到的成交價' : '收盤'} ${px(z)}，低於停損線 ${px(p.stop)}\n現在不用掛盤中單。${C.soft.length ? C.soft.join('') : ''}收盤掃描確認之後，會在收盤整理列出要不要處理。\n今天如果已經賣掉，請到波段帳頁按「已賣」。\n${DISCLAIMER}`, { ev: lv.t });
      continue;
    }
    // 今天已經叫過（或可能叫過）處理這筆：新的狀況照樣講，但不再叫你掛一次
    const did = swingAsked(fired, today, p.id), again = (k, t, why) => fire(p.id + k, `🟠【波段・${t}，請先核對】${p.name} ${p.code} 現價 ${px(z)}｜停損線 ${px(p.stop)}\n${why}今天前面已經有一則這筆持倉的提醒（可能已經送到），這則只是告訴你新的狀況。\n請先到券商 App 核對委託、成交和剩下的持股。已經掛單或處理過，就不要再做一次。\n${DISCLAIMER}`, { ev: lv.t });
    if (late && under && did && !known(p.id + ':close') && !tried(p.id + ':close')) again(':close2', '又跌破停損線', '');
    else if (!(late && under) && due && did && !known(p.id + ':close') && !known(p.id + ':exp') && !tried(p.id + ':exp')) again(':exp2', `持有滿 ${SW.maxDays} 天`, '現價已經回到停損線上面。');
    else if (late && under)
      fire(p.id + ':close', `🔴【波段・預估收盤跌破停損】${head}\n${due ? `今天也滿 ${SW.maxDays} 天。\n` : ''}動作：現在就掛零股限價賣出「全部」（波段帳不分批；可掛現價或低一檔）。零股 13:30 收盤，沒有收盤集合競價。\n沒賣掉的話，13:40～14:30 改掛盤後零股。\n${NO_DOUBLE}\n${DISCLAIMER}`, act);
    else if (due && !known(p.id + ':close'))
      fire(p.id + ':exp', `⏰【波段・今天滿 ${SW.maxDays} 天】${head}\n動作：${min < 805 ? '13:25' : '13:30'} 前掛零股限價賣出（零股沒有收盤集合競價，13:30 就收了）。\n${NO_DOUBLE}\n${DISCLAIMER}`, min < 805 ? { ...act, until: dayStart(now) + 805 * 60000 } : act);
    else if (!late && near)
      fire(p.id + ':near', `🟠【波段・接近停損線】${head}\n${under ? '已經在停損線下面，' : '距離停損線不到 2%，'}但規則是看收盤：先不用賣，13:20 會再確認一次。\n${DISCLAIMER}`, { ev: lv.t, until: dayStart(now) + 800 * 60000 });
  }
  await deliver(env, 'swingFired', fired, msgs, today, { before, now, why: k => {
    const p = P.find(x => k.startsWith(x.id + ':'));
    return !p ? '已經不是持倉' : shut ? '已經收盤，過了可以動作的時間' : !live[p.code] || live[p.code].z == null ? 'hold' : '條件已經不成立，或這檔改成先核對';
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
  const route = url.pathname.replace(/^\/radar\/?/, ''), ice = await frozen(env);
  const R = (await env.KV.get('radar', 'json')) || {};
  if (request.method === 'GET') return res({ radar: radarSafe(R.cur, env) || null, prev: radarSafe(R.prev, env) || null });
  if (request.method !== 'POST' || route !== 'ingest') return res({ error: '不支援' }, 404);
  if (ice) return res({ error: frozenMsg(ice), locked: true }, 423);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }
  if (badMade(b.made)) return res({ ok: false, error: BAD_MADE }, 400);
  const prev = R.cur && (R.cur.date !== b.date || R.cur.mode !== b.mode) ? R.cur : R.prev || null;
  // 先存、再推播（跟收盤名單一樣）；盤中推過的觸發價另外存在 radarFired
  if (R.cur && madeAt(b.made) < madeAt(R.cur.made)) return res({ ok: false, stale: true, error: '這份比現有的更早算好，沒有存' }, 409);
  const same = R.cur && R.cur.date === b.date && R.cur.mode === b.mode && R.at;      // 同一份再收到，期限照第一次算
  const next = { cur: b, prev, at: same ? R.at : new Date(Date.now()).toISOString(), pushed: R.pushed || {} };
  await putKV(env, 'radar', JSON.stringify(next));
  const pk = b.date + ':' + b.mode, force = url.searchParams.get('force') === '1';
  if (!env.BOT_TOKEN || !env.CHAT_ID) return pushRes(res, { status: 'off' });
  if (!force && next.pushed[pk] === true) return pushRes(res, { status: 'done' });
  return pushRes(res, await pushReport(env, 'radarPush', pk, (doubt, late) => radarReport(env, b, doubt, late), { force, until: radarUntil(next), ends: radarEnds(next), made: madeAt(b.made) }));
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

async function radarReport(env, b0, doubt, late) {
  const b = radarSafe(b0, env);
  const s = b.state, T = b.mode === 'morn' ? '盤前' : '盤後';
  if (doubt || late) return (late ? histText : checkText)(`總經雷達・${T}（${b.date.slice(5).replace('-', '/')} 收盤）`, [`燈號：${s.icon} ${s.label}（分數 ${b.score > 0 ? '+' : ''}${b.score}）`], '戰情室首頁');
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
  // 盤後的報告過了那一天才送（半夜補送、週末重送）：「今天、明天」會被看成別天，換成日期
  const md = b.date.slice(5).replace('-', '/'), text = L.join('\n');
  return b.mode === 'morn' || todayYmd(Date.now()) === b.date ? text : text.replace(/今天|今日/g, md).replace(/今晚/g, `${md} 晚上`).replace(/明天|明日/g, '下一個交易日');
}

// 盤中（09:00–13:30）每 5 分鐘：加權指數碰到觸發價 → 通知「綜合判斷可能改變」＋該怎麼做
async function radarWatch(env, now) {
  if (!env.KV || !isMarketOpen(now)) return;
  const min = twParts(now).min;
  if (min % 5 !== 0 || min >= CLOSE_MIN) return;      // 13:30 收盤後不再發盤中動作
  const R = (await env.KV.get('radar', 'json')) || {};
  const b = radarSafe(R.cur, env), allow = buyAllowed(env);
  if (!b || !b.triggers || !b.triggers.length) return;
  const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  const m = (j.msgArray || [])[0];
  const z = m && parseFloat(m.z), y = m && parseFloat(m.y);
  if (!(z > 0)) return;
  const t0 = tradeAt(m), rs = ((await env.KV.get('resume', 'json')) || {}).at || 0;
  if (quoteDoubt(t0, Math.max(now, Date.now())) || t0 <= rs) return;      // 沒有時間、過期或停用期間的指數，不拿來判斷
  const today = todayYmd(now);
  // 今天推過的觸發價另外存，不跟雷達放一起（不然會把剛送來的新雷達蓋回舊的）
  const fired = firedToday(await env.KV.get('radarFired', 'json'), today), before = JSON.stringify(fired);
  const old = R.firedDay === today ? R.fired || {} : {};       // 舊版記在雷達裡的
  const msgs = [];
  for (const t of b.triggers.filter(t => t.sym === 'TAIEX')) {
    const hit = t.op === '>' ? z > t.p : z < t.p;
    const k = `${t.op}${t.p}`;
    if (!hit || old[k] || fired[k] === today) continue;
    const s = b.state, up = t.dir > 0;
    const act = !allow ? (up ? `${NO_BUY}。處理帳：反彈到減碼價就賣 1/3。` : `${NO_BUY}。已買的照停損線，看收盤；處理帳不殺低，等反彈到減碼價。`) : up
      ? (b.tt && b.tt.trend !== 1
        ? (t.key ? `波段帳：今天收盤若站穩 ${t.p.toLocaleString('en-US')}，日線翻多，今晚名單出來後明天照單買（${b.bottom ? '先用一半風險' : '照雷達倍數'}）。盤中先不追。` : '波段帳：大盤日線還是空，先不買；處理帳：反彈正是減碼的時機，照減碼價賣 1/3。')
        : '波段帳：照原本名單和風險；不要追高加碼。處理帳：反彈到減碼價就賣 1/3。')
      : (b.tt && b.tt.trend === 1
        ? (t.key ? `波段帳：今天收盤若還在 ${t.p.toLocaleString('en-US')} 之下，日線翻空，明天起暫停買新股。已買的照停損線，看收盤。` : '波段帳：今天名單先別加碼，已買的照停損線看收盤。處理帳：不殺低，等反彈。')
        : '波段帳：本來就不買。處理帳：不在大跌當天追殺（看收盤），等下一次反彈到減碼價再賣 1/3。');
    msgs.push([k, `${up ? '🟢' : '🔴'}【總經雷達・盤中】加權 ${Math.round(z).toLocaleString('en-US')}（${y > 0 ? ((z / y - 1) * 100).toFixed(1) + '%' : ''}）${t.why}\n目前燈號 ${s.icon}${s.label}（${b.date.slice(5)} ${b.mode === 'morn' ? '盤前' : '盤後'}算的）。這個價位收盤守住的話，今晚燈號可能${up ? '升級' : '降級'}。\n動作：${act}\n${DISCLAIMER}`, { ev: t0, t: t0, until: closeAt(now) }]);
  }
  await deliver(env, 'radarFired', fired, msgs, today, { max: 3, before, now });
}
