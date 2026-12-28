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
const VERSION = '2026-12-28-d10';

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
//   停用時只會寫自己的紀錄：safeMode（停用記號）、lockPush（停用通知有沒有送出）；按「推播測試」會再寫 lastTest
// 停用記號 safeMode：維護模式、安全退回版、或發現排程中斷過，都會留下。記號還在就視同停用，
//   要等 resumeFromSafe 把舊事件清完、刪掉記號，提醒和資料接收才一起恢復
const inMaint = env => env.MAINT === '維護中';
// 這一版沒有「用備份寫回資料」的功能，也不會寫這兩個紀錄。萬一 KV 裡有測試版留下的 rescue 或 rescueBase，不管內容是什麼都鎖住，
//   不自動判斷、不自動清掉，只請人工核對（步驟在 SETUP.md）
const rescueLeft = async env => (await env.KV.get('rescueBase')) != null || (await env.KV.get('rescue')) != null;
const rescueMark = now => JSON.stringify({ at: now, why: 'rescue' });
//   beat 從來沒有寫過 = 剛裝好、排程還沒跑過第一次檢查，也不收修改（first）。rescue = 有舊的救回紀錄，要人工核對
async function frozen(env) {
  if (inMaint(env)) return { maint: true };
  const mark = await env.KV.get('safeMode');
  if (mark) return { safe: true, ...(markOf(mark).why === 'rescue' ? { rescue: true } : {}) };
  if (await rescueLeft(env)) return { safe: true, rescue: true };      // 記號不見了、舊的救回紀錄還在：一樣鎖住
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
const frozenMsg = f => (f.rescue ? '發現以前留下的救回紀錄，不能確定持倉和掛單表對不對，提醒先不恢復。請照 SETUP.md「有救回紀錄卡住」人工核對' : f.first ? '新版剛裝好，排程還沒跑過第一次檢查，提醒還沒開始。請等 1～2 分鐘；一直這樣，就到 Cloudflare 檢查排程（Cron Triggers）' : f.bad ? '排程的執行紀錄不正常，不能確認提醒有沒有在跑。系統會自己清理，請等 1～2 分鐘再試；一直這樣，就到 Cloudflare 檢查排程（Cron Triggers）' : f.gap ? '排程中斷過，提醒可能沒有在跑。請等 1～2 分鐘再試；一直這樣，就到 Cloudflare 檢查排程' + (f.at ? `。最後一次執行是 ${fmt(f.at, true)}` : '') : f.maint ? '維護模式中：資料只能看，所有提醒都停用。要恢復，請到 Cloudflare 刪掉 MAINT 變數' : '剛從停用恢復，正在清掉舊提醒，請等 1～2 分鐘再試');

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
      if (!mark) await putKV(env, 'safeMode', await rescueLeft(env) ? rescueMark(now) : JSON.stringify({ at: now, why: 'maint' })).catch(e => console.log('停用記號寫不進去，下一分鐘再試', errKind(e)));
      return lockWarn(env, now);
    }
    // 有舊的救回紀錄：一直鎖著，等人工處理。讀不出來會丟出錯誤，這一分鐘什麼都不跑
    if ((mark && markOf(mark).why === 'rescue') || await rescueLeft(env)) {
      if (!mark || markOf(mark).why !== 'rescue') await putKV(env, 'safeMode', rescueMark(now)).catch(e => console.log('停用記號寫不進去，下一分鐘再試', errKind(e)));
      return lockWarn(env, now);
    }
    const stop = mark ? '' : await wasStopped(env, now);
    if (stop) { mark = JSON.stringify({ at: now, why: stop }); await putKV(env, 'safeMode', mark); }
    if (mark) {
      try {
        await resumeFromSafe(env, now);
      } catch (e) { console.log('恢復時清理失敗，下一分鐘重做', errKind(e)); await lockWarn(env, now); }
      return;
    }
  }
  // 每一組裡面照順序跑：停牌名單先抓好，盤中檢查才用得到；掛單表和監控名單可能講到同一檔，後面那個才看得到前面那個剛剛叫過什麼
  //   工作的名字跟 states.js 的 JOBS 一樣（網頁用它判斷哪一項沒有在跑），改這裡要一起改
  //   每項工作自己說結果：J.ok() 真的做成功、J.fail() 做了但沒成功（包括工作自己處理掉的錯誤）、都沒說 = 現在沒有要做的
  const res = { ok: {}, idle: {}, bad: {} }, job = async (key, f) => {
    let r = 'idle';
    const J = { ok: () => { if (r !== 'bad') r = 'ok'; }, fail: () => { r = 'bad'; } };
    try { await f(env, now, J); } catch (e) { r = 'bad'; console.log(`工作 ${key} 錯誤`, errKind(e)); }
    res[r][key] = now;
  };
  const groups = [[['orders', ordersWatch], ['watch', runCheck], ['ref', saveRef]], [['swing', swingIntraday]], [['morning', swingMorning]], [['kick', eachOf(closeRun, swingKick, radarKick, editCheck)]],
    [['radar', radarWatch]], [['report', eachOf(reportRetry, resumeNotice)]], [['backup', backupDaily]], [['halt', haltFetch]]];
  const all = groups.map(async g => { for (const [key, f] of g) await job(key, f); });
  for (const x of all) ctx.waitUntil(x);
  ctx.waitUntil(Promise.all(all).then(() => saveJobs(env, now, res)).catch(e => console.log('工作紀錄寫不進去', errKind(e))));
}
// 幾件小事當成一項工作：前一件出錯，後面的照做，最後再把錯誤丟出去（這項工作才會被記成出錯）
const eachOf = (...F) => async (env, now, J) => { let err; for (const f of F) try { await f(env, now, J); } catch (e) { err = err || e; } if (err) throw err; };
const NOJ = { ok() {}, fail() {} };      // 單獨呼叫（不是從排程）時用
// 工作紀錄（KV jobs）：每項工作最近一次做成功、沒有要做、沒成功的時間。只記時間，不含任何個人資料
//   平日 08:30～14:00 每 5 分鐘寫一次，其他時間每小時一次；剛開始出錯、或出錯後恢復，馬上寫。Worker 只負責記，正不正常由網頁和 GitHub 掃描判斷（states.js 的 beatJudge）
async function saveJobs(env, now, res) {
  if (!env.KV) return;
  const j = await env.KV.get('jobs', 'json'), old = j && j.v === 2 && j.ver === VERSION ? j : { ok: {}, idle: {}, bad: {} }, on = beatOn(twParts(now), BEAT_TO), gap = (on ? 5 : 60) * 60000 - 10000;
  const was = k => (old.bad[k] || 0) > (old.ok[k] || 0), turn = Object.keys(res.bad).some(k => !was(k)) || Object.keys(res.ok).some(k => was(k) || (on && now - (old.ok[k] || 0) > 14 * 60000));
  if (okTime(old.at, now) && now - old.at < gap && !turn) return;
  await putKV(env, 'jobs', JSON.stringify({ v: 2, at: now, ver: VERSION, ok: { ...old.ok, ...res.ok }, idle: { ...old.idle, ...res.idle }, bad: { ...old.bad, ...res.bad } }));
}
async function jobsOf(env) { try { const j = env.KV && await env.KV.get('jobs', 'json'); return j ? { v: j.v, ver: j.ver, at: j.at, ok: j.ok, idle: j.idle, bad: j.bad } : null; } catch (e) { return { lost: true }; } }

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
  // 心跳：給 Worker 以外的程式看（網頁、GitHub、以後的外部監看）。只有版本、狀態和時間，不含任何個人資料
  if (url.pathname === '/beat') { const f = env.KV ? await frozen(env) : null; return jsonRes(cors, { ver: VERSION, mode: !f ? '正常' : f.maint ? '維護中' : '恢復中', beat: await jobsOf(env), now: Date.now() }); }
  // 推播測試：波段帳頁「⚙ 設定」的按鈕（要密碼）
  if (url.pathname === '/test') return testPush(request, env, cors);
  // 私人資料備份與比對（要密碼）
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

// 下面這一段跟 states.js 一字不差（網頁和收盤掃描用那一份），改這裡要一起改
// ── 共用狀態表 開始 ──
//   stop：rule 照停損規則、hold 不判斷也不當成跌破、check 待核對，不給買賣指示
//   day ：今天算不算 60 天裡的一天。1 算、0 不算（另外看日曆天數）、null 還不知道（天數待核）
const DAY_STATES = {
  ok: { name: '正常成交', stop: 'rule', day: 1 },
  zero: { name: '整天零成交', stop: 'hold', day: 0 },
  halt: { name: '停牌', stop: 'hold', day: 0 },
  missing: { name: '缺行情', stop: 'check', day: null },
  stale: { name: '行情過期', stop: 'check', day: null },
  convert: { name: '價格需要換算', stop: 'check', day: null },
  check: { name: '待核', stop: 'check', day: null },
};
// f 是已經看到的事實，沒看到的就不要填（不能把「不知道」填成 false）：
//   seen 有今天的資料、traded 今天有沒有成交（true／false／沒填 = 不知道）、stale 成交價過期或只有買價
//   convert 參考價接不上，可能減資、分割或除權息、halt 官方公告整天停牌、closed 整個交易時段都結束了（含延後收盤）
function dayState(f) {
  const k = f.convert ? 'convert' : f.traded === true ? (f.stale ? 'stale' : f.halt ? 'check' : 'ok') : f.halt ? 'halt' : !f.seen ? 'missing' : f.traded === false && f.closed ? 'zero' : f.stale ? 'stale' : 'check';
  // 早上成交過、後來停牌或行情斷掉：今天還是算一天，只是價格不能用。說整天停牌卻有成交 = 兩邊矛盾，也要核對。換算沒確認之前先不算
  return { k, ...DAY_STATES[k], ...(f.traded === true && k !== 'convert' ? { day: 1 } : {}) };
}
// 成交量 → 今天有沒有成交。只收 0 以上的數字，或寫法正確的數字文字（小數最多六位，太長的轉成數字會失真，0.（三百多個 0）1 會變成 0）；空白、「-」、布林值、陣列、負數、無限大都是不知道（undefined），不能當成 0
function tradedOf(v) { const x = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,15}(\.\d{1,6})?$/.test(v) ? Number(v) : NaN; return !(x >= 0 && x < Infinity) ? undefined : x > 0; }
// 證交所行情的一個欄位 → 正數價格。整個欄位都要是合法的數字才收；「98abc」、陣列、布林值、負數、無限大一律是 null，不能只讀前面看得懂的部分
function realPos(v) { const x = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,9}(\.\d{1,6})?$/.test(v) ? Number(v) : NaN; return x > 0 && x < Infinity ? x : null; }
// 這個欄位是不是「沒有值」（沒給、空白、「-」、0）？有給、卻看不懂的不算沒有值，要當成資料有問題
function noVal(v) { return v == null || v === '' || v === '-' || v === 0 || (typeof v === 'string' && /^0+(\.0+)?$/.test(v)); }
// 成交時間：證交所給的時間戳（tlong）；另外有最近成交時刻（d + t）而且更早時，用比較早的。沒有、或有給卻看不懂，就是 null，不能用現在的時間補
function tradeAt(m) {
  const has = v => v != null && v !== '' && v !== '-', txt = v => (typeof v === 'string' ? v : '');
  let a = null, b = null;
  if (has(m.tlong)) { if (!(typeof m.tlong === 'number' ? Number.isSafeInteger(m.tlong) : /^\d{13}$/.test(txt(m.tlong)))) return null; a = Number(m.tlong); if (String(a).length !== 13) return null; }
  if (has(m.d) && has(m.t)) {
    const d = txt(m.d), iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${txt(m.t)}`;
    if (!/^\d{8}$/.test(d) || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(txt(m.t))) return null;
    b = Date.parse(iso + '+08:00');
    if (!b || new Date(b + 8 * 3600000).toISOString().slice(0, 19) !== iso) return null;
  }
  return a && b ? Math.min(a, b) : a || b;
}
// 這筆成交時間（t）是不是收盤那一次撮合？close = 今天 13:30。一般是 13:30；暫緩收盤的股票 13:30 不撮合，13:33 才收盤
//   13:31～13:32 之間不會有收盤撮合，那時看到的是試算或舊資料。13:34 以後的是盤後交易或來源的更新時間，也不能當收盤價
function closeOk(t, close) { return (t >= close && t < close + 60000) || (t >= close + 180000 && t < close + 240000); }
// 成交時間在不在一般交易時段裡（09:00 到延後收盤）？盤前試撮、盤後定價、零股都不是，不拿來判斷停損，也不當成今天的成交價
function inSession(t, close) { return t >= close - 270 * 60000 && t < close + 240000; }
const SESSION_END = 5;      // 13:35 之後才算整個交易時段結束，才可以說「整天零成交」
// 持有天數：滿 60 天只看確定有成交的日子。加上待核的天數才滿，就是「天數待核」，不能叫人賣
//   天數還在待核（dchk）的：不拿凍結的天數去推出新的到期。以前確認過的到期照樣留著；把凍結之後的平日、這次算出來的天數都算進去才可能滿的，就是「天數待核」
const weekdays = (a, b) => { const L = []; for (let t = Date.parse(a); t <= Date.parse(b); t += 86400000) if (new Date(t).getUTCDay() % 6) L.push(new Date(t).toISOString().slice(0, 10)); return L; };      // a 到 b 的每個平日（含頭尾）
const dueNow = p => p.expire === true && !p.dwas;      // 可以照規則賣的到期。買進日改過、還沒確認天數的不算（提醒留著，先核對）
function dayCount(p, max, extra = 0) {
  const d = (p.days || 1) + extra;
  if (!p.dchk) return d >= max ? 'due' : (p.unk || 0) > 0 && d + p.unk >= max ? 'maybe' : '';
  if (dueNow(p)) return 'due';
  const most = Math.max(d + (p.unk || 0) + (p.dayOn && p.lastDate ? weekdays(p.dayOn, p.lastDate).length - 1 : 0), p.dwas || !p.dayOn ? weekdays(p.date, p.lastDate || p.date).length + extra : 0, ((p.dprop || {}).days || 0) + extra);
  return p.expire || most >= max ? 'maybe' : '';
}
// 天數待核的寫法：原因、原本確認過的、這次算出來的，分開寫
function waitText(p) {
  const md = d => String(d || '').slice(5).replace('-', '/'), x = p.dprop;
  return `${p.dchk}。原本確認的是第 ${p.days || 1} 天${p.dayOn ? `（到 ${md(p.dayOn)}）` : ''}${p.expire ? '，已經滿期的提醒還留著' : p.expireTomorrow ? '，下一個有成交的交易日就滿期的提醒還留著' : ''}；${x ? `${md(x.on)} 重算是第 ${x.days} 天${x.unk ? `，另有 ${x.unk} 天查不到` : ''}，沒有直接採用` : '這次沒有可以採用的天數'}`;
}
const SCAN_FMT = 3;      // 收盤掃描送給 Worker 的格式編號。欄位或規則一改就加 1；兩邊編號不一樣就不收、也不送，不靠「同一天換好」
const MIN_LIST = { tse: 700, otc: 600 };      // 每天前三名用的同一個門檻：正常時上市約 1,000 檔、上櫃約 800 檔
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
// ── 共用狀態表 結束 ──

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
// 證交所一檔行情的成交事實。試撮（ts = 1，試算的價格）當成沒有成交價
//   trd：今天有沒有成交。沒有今天的時間就不知道；說成交量 0、卻有最高或最低價，兩邊矛盾，也是不知道
//   fin：z 是不是收盤那一次撮合的價格（延後收盤的股票要等到 13:33）
//   價格、最高、最低有給卻看不懂：這一列有問題，不能說有成交價，也不能說整天零成交
function factsOf(m, now) {
  const t = tradeAt(m), v = tradedOf(m.v), day = !!t && dayStart(t) === dayStart(now), p = realPos(m.z);
  const odd = (p == null && !noVal(m.z)) || (v === false && !noVal(m.z));      // odd = 成交價看不懂，或說整天沒有成交、卻有成交價：這個價格不能用
  const z = String(m.ts) === '1' || odd || (t && !inSession(t, closeAt(t))) ? null : p;
  return { t, z, trd: !day || odd ? undefined : z != null ? true : v === false && !(noVal(m.h) && noVal(m.l)) ? undefined : v, fin: day && z != null && v === true && closeOk(t, closeAt(now)) };      // 收盤價要有成交價、有成交量、時間在收盤那一次撮合，三樣都對
}
// 一檔的即時行情 → 狀態表要的事實。只有買價、沒有成交價，跟成交價過期一樣，不能拿來判斷。13:35 之後才算整個時段結束
const lvFacts = (lv, now, more = {}) => ({ seen: !!lv && 'trd' in lv, traded: lv ? lv.trd : undefined, stale: !lv || lv.z == null || !!lv.bid || !!quoteDoubt(lv.t, now), closed: now >= closeAt(now) + SESSION_END * 60000, ...more });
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
    const { z, t } = factsOf(m, now);   // 最新成交價（剛好沒成交時是 "-"、試撮時也不算，就跳過這次）
    if (m.c === 't00') { if (t && t <= now + AHEAD && dayStart(t) === dayStart(now)) seen.add('t00'); continue; }
    if (quoteDoubt(t, now)) { if (t && t <= now + AHEAD && dayStart(t) === dayStart(now)) seen.add('today'); continue; }
    seen.add(m.c);
    if (z == null) { blank.add(m.c); continue; }
    out[m.c] = { z, h: realPos(m.h), l: realPos(m.l), t, y: realPos(m.y), u: realPos(m.u), w: realPos(m.w) };
  }
  return out;
}
// 今天到底有沒有開盤？整批行情都停在以前的日子時才需要問。
//   fresh = 這一輪真的看到今天的行情，記在 KV 的 mkt（一天一次），三個檢查共用
//   'open' = 今天看過行情，或第二個來源（Yahoo 加權指數）有今天的資料。確認開市之後，不會被後來較舊的結果蓋掉
//   'wait' = 還沒到 13:20，或 13:20～13:24 還不能確定，先不吵，下一分鐘再問
//   'unknown' = 13:25 還是不能確定。查不到、對方回錯誤、兩邊都只有以前的資料，都算不知道，不能當成休市，也不能當成沒有成交
//   'shut' = 確認休市：週六、週日，或平日你人工確認過、而且兩個來源都沒有今天的資料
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
async function manShut(env, now) { try { const d = todayYmd(now), v = ((await env.KV.get('runsOff', 'json')) || {})[d]; return offFine(d, v) && isOff(v); } catch (e) { return false; } }      // 讀不到 = 沒有確認過，不能當成休市
async function sourceState(env, now, fresh) {
  const T = twParts(now);
  if (T.dow < 1 || T.dow > 5) return 'shut';
  if (await seenOpen(env, now)) return 'open';
  // 人工確認過今天休市，也要先問過第二個來源：主要來源空白、但第二個來源有今天的資料 = 有開盤，以證據為準（可能是按錯）
  //   兩個來源都沒有今天的資料，才照人工確認的安靜。人工確認讀不到的，算不知道，不算休市
  if (!fresh && (T.min < 800 || (await yahooOpen(now)) !== 'today')) return await manShut(env, now) ? 'shut' : T.min < 805 ? 'wait' : 'unknown';
  await putKV(env, 'mkt', JSON.stringify({ day: todayYmd(now), open: true })).catch(e => console.log('開盤紀錄寫不進去', errKind(e)));
  return 'open';
}
const MAYBE_HOLIDAY = '兩個行情來源都沒有今天可用的資料，不能確定今天有沒有開盤，也可能是休市。';
const HOLIDAY_TIP = '確定今天休市的話，點開首頁的「系統狀態」，按「確認休市」，今天就不會再提醒行情待核。';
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
  conv: '今天的參考價跟上次收盤接不起來，或查不到參考價，這些價位可能還沒換算（減資、分割、除權息），所以這則只寫事實。請先到券商 App 核對參考價和公告。',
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
//   tag = 這一則是哪一版的結果 { ver 版本, q 1 合格 0 缺資料 }，跟送出紀錄放在一起。okAt = 平台真正回覆「收到」的時間（at 是開始送的時間）
//   明確沒送到、試到上限的，換了一版新的結果可以重新試；不知道有沒有送到的不行
async function pushReport(env, key, id, makeText, { until = Infinity, force = false, made, ends = Infinity, tag = {} } = {}) {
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
    const old = await env.KV.get(key, 'json'), fresh = old && tag.ver && old.ver !== tag.ver && old.status === 'failed' && !old.unsure && old.tries >= 6, same = !force && !fresh && old && old.id === id ? revive(old, made) || null : null;
    const st = tryState(same, now, { max: 6, gap: 4 * 60000 });
    if (st !== 'go') return { sent: false, status: st };
    const late = force && now >= ends, rec = tryBegin(same, now), text = await makeText(!!rec.extra, late);
    await putKV(env, key, JSON.stringify({ id, ...rec, ...tag }));
    let error, okAt;
    try { await (key === 'lockPush' ? sendTelegram(env, text) : sendAlert(env, (rec.extra ? '' : tryHead(rec)) + text, { until: late ? Infinity : force ? ends : until })); okAt = Date.now(); tryEnd(rec); }
    catch (e) {
      if (e.locked) { await putKV(env, key, JSON.stringify(old || { id: '' })); return { sent: false, status: 'locked' }; }
      tryEnd(rec, e); error = e.message;
    }
    try { await putKV(env, key, JSON.stringify({ id, ...rec, ...tag, ...(okAt ? { okAt } : {}), ...(late ? { late: 1 } : {}) })); } catch (e) { console.log('推播紀錄寫不進去', errKind(e)); }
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
// 合格的證據：合格那一刻每筆持倉的版本（scan.pvs）。之後改過或多出來的持倉對不上，就不能再說現在的結果是合格的（賣掉的不影響）
const pvsOf = s => Object.fromEntries(s.positions.map(p => [p.id, posVer(p)]));
const sameVer = (s, v) => !!v && typeof v === 'object' && s.positions.every(p => v[p.id] === posVer(p));
// 存著的天數、逐日紀錄每一檔都沒有壞。合格之後才壞掉的，那個合格也不能再用
const daysFine = s => s.positions.every(p => realDay(p.date) && !oldLog(p, daysOn(p)).bad);
const okNow = s => !!(s.scan && s.scan.okAt && s.scan.rid) && sameVer(s, s.scan.pvs) && daysFine(s);
const tagOf = s => ({ ver: s.scan.rid, q: okNow(s) ? 1 : 0 });
//   更正：平台已經接受了缺資料的那一版，後來補齊了才送，一天只有一則，內容照最新存好的資料寫。前一則不知道有沒有送到的，照第一批的規則只送一次核對，不送更正
//   送出合格的那一版之後，休市確認改過、重新核對才又合格的，也算要更正
const needFix = async (env, s) => { const p = okNow(s) ? await env.KV.get('swingPush', 'json') : null; return !!p && p.id === s.scan.date && p.status === 'sent' && (p.q === 0 || p.okAt <= s.undo) && !p.extra; };
const pushFix = (env, s) => pushReport(env, 'fixPush', s.scan.date, async doubt => `🔄 更正：${s.undo ? '前一則缺資料或依據後來改過，這份已經重新核對' : '前一則缺資料，這份補齊了'}，請以這份為準。前一則已經照著掛過的單，不要再掛一次。\n` + swingReport(env, s, doubt, await askedOn(env, s)), { until: swingUntil(s), made: madeAt(s.scan.made), tag: tagOf(s) });
async function reportRetry(env, now, J = NOJ) {
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || twParts(now).min % 5 !== 2 || isMarketOpen(now)) return;
  const age = iso => now - Date.parse(iso || 0), due = iso => age(iso) > 3 * 60000 && age(iso) < 6 * 3600000;
  const J2 = r => (r && ['failed', 'unknown', 'stop'].includes(r.status) ? J.fail() : r && (r.sent || r.status === 'done') ? J.ok() : 0);
  const { s } = await swingLoad(env);
  if (s.scan && due(s.scanAt) && s.legacyPushed !== s.scan.date)
    await pushReport(env, 'swingPush', s.scan.date, async doubt => swingReport(env, s, doubt, await askedOn(env, s)), { until: swingUntil(s), made: madeAt(s.scan.made), tag: tagOf(s) }).then(J2);
  if (s.scan && okNow(s) && now - s.scan.okAt > 3 * 60000 && now - s.scan.okAt < 6 * 3600000 && await needFix(env, s)) await pushFix(env, s).then(J2);
  const R = (await env.KV.get('radar', 'json')) || {}, c = R.cur;
  if (c && due(R.at) && (R.pushed || {})[c.date + ':' + c.mode] !== true)
    await pushReport(env, 'radarPush', c.date + ':' + c.mode, doubt => radarReport(env, c, doubt), { until: radarUntil(R), made: madeAt(c.made) }).then(J2);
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
  const J = opts.fail ? opts : NOJ, budgetMax = parseInt(env.BUDGET, 10) || 2;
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
  const seen = new Set(), blank = new Set(), near = new Set();      // near = 今天查不到參考價的，碰到價位只寫事實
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
      const why = near.has(x.code) || (state.conv && state.conv.day === todayYmd(now) && state.conv.c[x.code] && x.fk !== x.code + ':conv') ? 'conv' : !table || !book ? 'unknown' : table.has(x.code) ? 'table' : act && (orderAsked(book, today, x.code) || monAsked(tr, x.code, now, (id, o) => id === x.id || (tg !== undefined && o.tg !== undefined && o.tg !== tg))) ? 'asked' : '';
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
      const zones = parseZones(env.ZONES), R = Object.keys(live).length ? await refRead(env, now) : null, day = todayYmd(now);
      let table = null;
      for (const sym of stocks) {
        const lv = live[sym.code], st = state.sym[sym.code];
        if (!lv || !st || lv.t <= (state.resumeAt || 0)) continue;      // 停用期間的成交不拿來叫人動作，等恢復後的新成交
        const fire = (type, text) => {
          const k = sym.code + ':' + type;
          if (state.fired[k] !== today) instant.push({ id: `live:${k}:${today}`, kind: 'live', code: sym.code, fk: k, text, t: lv.t });
        };
        const head = `${sym.name} ${sym.code} 現價 ${px(lv.z)}`;
        // 參考價接不上（減資、分割、除權息）：之前算好的翻多價、翻空價、目標價都還沒換算，今天不拿來比，只請核對一次
        const D = refDoubt({ code: sym.code }, lv, R, day);
        if (D.why && !D.soft) {
          if (!state.conv || state.conv.day !== day) state.conv = { day, c: {} };
          state.conv.c[sym.code] = 1;
          table = table || await tableCodes(env, now) || new Set();
          if (!table.has(sym.code)) fire('conv', `🟡【處理帳監控・價格要先換算，先核對】${head}\n・${D.why}\n今天的翻多價、翻空價和目標價可能都還沒換算，所以這檔今天不照這些價位提醒。\n請到券商 App 核對參考價、股數和公司公告，再自己決定。\n${DISCLAIMER}`);      // 在掛單表裡的，掛單表那邊會講
          continue;
        }
        if (D.why) near.add(sym.code);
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
  if (state.conv && state.conv.day !== todayYmd(now)) delete state.conv;

  await flush();
  if (log.length) { J.fail(); console.log(log.join('｜')); } else J.ok();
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
// 私人資料備份與比對（持倉、交易紀錄、掛單表）
// ══════════════════════════════════════════════
// 每天 18:00 自動存一份在同一個 KV（key = bk:日期-時分-亂碼，留 40 天），防止改錯、蓋掉。
// 另外可以在波段帳頁「⚙ 設定」下載一份到自己的電腦，防止 KV 整個不見。
// 備份檔只能拿來比對：Worker 檢查格式、列出跟現在差在哪裡，不會寫回，也不準備要貼的內容。資料壞掉要自己重新輸入，步驟見 SETUP.md。
const BK_DAYS = 40;
// 分開讀持倉和掛單表。KV 讀到空的，分不出是「從來沒存過」還是「暫時讀不到」，所以一律當成不知道，不當成 0 筆。
//   真的沒有資料 = 存著一份寫明 0 筆的內容。第一次使用由 Manson 在 Cloudflare 親手建立（SETUP.md「第一次建立」），程式不會自己建立
//   why：none 讀到空的、error 讀取出錯、shape 整份看不懂、row 裡面有一筆不合格（odd 寫是哪裡）
const PART = { swing: '持倉和交易紀錄', orders: '掛單表' };
const PART_OK = { swing: x => Array.isArray(x.positions) && Array.isArray(x.closed), orders: x => Array.isArray(x.rows) };
const PART_DATA = { swing: x => ({ positions: x.positions, closed: x.closed, orders: null }), orders: x => ({ positions: [], closed: [], orders: x }) };
// text = KV 裡原本的文字（存檔前核對用）、data = 解開的內容、clean = 檢查過的內容
async function readPart(env, k) {
  let text, data;
  try { text = await env.KV.get(k); } catch (e) { console.log(PART[k] + '讀不到', errKind(e)); return { why: 'error' }; }
  if (text == null) return { why: 'none' };
  try { data = JSON.parse(text); } catch (e) { return { why: 'shape' }; }
  if (!data || !PART_OK[k](data)) return { why: 'shape' };
  try { return { text, data, clean: cleanData(PART_DATA[k](data)) }; } catch (e) { return { text, data, why: 'row', odd: e.odd }; }
}
async function readParts(env) {
  const out = { why: {}, odd: {}, clean: {} };
  for (const k of Object.keys(PART)) { const r = await readPart(env, k); if (r.why) { out.why[k] = r.why; if (r.odd) out.odd[k] = r.odd; } else { out[k] = r.data; out.clean[k] = r.clean; } }
  return out;
}
const lostNames = (why, f = () => true) => Object.keys(why).filter(k => f(why[k])).map(k => PART[k]).join('、');
// 讀不到的說明，沒有就回空字串
function lostNote(why, odd = {}) {
  const none = lostNames(why, x => x === 'none'), bad = lostNames(why, x => x === 'error' || x === 'shape'), row = Object.keys(why).filter(k => why[k] === 'row');
  return [none && `這次讀不到${none}（可能是暫時的，也可能從來沒存過），不能當成 0 筆。請等 1 分鐘再試，一直這樣就看 SETUP.md「備份說讀不到」。`,
    bad && `現在存的${bad}讀不出來（不代表本來就沒有）。請等 1 分鐘再試，還是一樣就到 Cloudflare 的 KV 把原本的內容整段複製，存成檔案留著。`,
    ...row.map(k => `現在存的${PART[k]}裡有內容不合格（${odd[k] || '格式不對'}）。原本的資料沒有動，做法看 SETUP.md「內容不合格」。`)].filter(Boolean).join('');
}
const lostCode = why => (Object.values(why).every(x => x === 'none') ? 503 : 500);
async function dataSum(data) { return [...await sha256(JSON.stringify(data))].map(x => x.toString(16).padStart(2, '0')).join(''); }
// 兩份都確實讀到、每一筆都合格（跟比對時同一套檢查）才做得成備份；不然就丟出錯誤。備份裡放的是原本的內容，沒有改寫
async function makeBackup(env, now) {
  const p = await readParts(env);
  if (Object.keys(p.why).length) { const e = new Error('備份不完整'); e.why = p.why; e.odd = p.odd; throw e; }
  const data = { positions: p.swing.positions, closed: p.swing.closed, orders: p.orders };
  return { app: 'war-room-backup', v: 1, at: new Date(now).toISOString(), data, sum: await dataSum(data) };
}
// 有這個檔，不等於那天備份成功。內容、檢查碼、三種資料都確認過才是 full，只有 full 能算「成功」
//   full 已核實完整、part 少了掛單表、bad 沒有通過檢查、unsure 分不出來或這次讀不到。後三種都留著、都能拿回來看，但不算成功
const BK_STATE = { full: '已核實完整', part: '歷史部分資料', bad: '沒有通過檢查', unsure: '未核實' };
async function gradeBackup(key, b) {
  let D;
  try { D = cleanBackup(b); } catch (e) { return { state: 'bad', why: e.odd || '格式不對' }; }
  if ((await dataSum(b.data)) !== b.sum) return { state: 'bad', why: '內容跟存檔時不一樣' };
  if (!D.orders) return { state: 'part', why: '裡面沒有掛單表' };
  // 舊名稱（bk:日期）的草稿版會把讀不到存成 0 筆，看檔案分不出來，所以不算
  if (/^bk:\d{4}-\d\d-\d\d$/.test(key) && !D.positions.length && !D.closed.length) return { state: 'unsure', why: '舊版存的 0 筆，分不出是真的 0 筆還是當時讀不到' };
  return { state: 'full' };
}
async function readBackup(env, key) {
  let text, b;
  try { text = await env.KV.get(key); } catch (e) { console.log('備份讀不到', errKind(e)); return { lost: 'error', state: 'unsure', why: '這次讀不到內容' }; }
  if (text == null) return { lost: 'none', state: 'unsure', why: '這次讀不到內容' };
  try { b = JSON.parse(text); } catch (e) { /* 下面一起處理 */ }
  return b && typeof b === 'object' ? { b, ...await gradeBackup(key, b) } : { lost: 'shape', state: 'bad', why: '內容壞掉' };
}
// 內容照原樣給，只在回覆上附註狀態，KV 裡的檔案不動
const markBackup = ({ b, state, why }) => ({ ...b, check: { state, text: BK_STATE[state] }, ...(state === 'full' ? {} : { unverified: `${BK_STATE[state]}（${why}），只能看，不能當成完整的備份` }) });
const oldBackup = (cors, r) => (r.b ? jsonRes(cors, markBackup(r)) : r.lost === 'none' ? jsonRes(cors, { error: '這次找不到這份備份，請等 1 分鐘再試' }, 404) : jsonRes(cors, { error: '這份備份讀不出來，請等 1 分鐘再試' }, 500));
// 新存的備份在清單上就帶著 full: 1，不用打開；沒有這個記號的舊檔才打開檢查
const fullTag = k => !!(k.metadata && k.metadata.full === 1);
// list = 確認完整的；other = 檔案還在，但不能算成功的
async function backupList(env) {
  const all = await Promise.all((await env.KV.list({ prefix: 'bk:' })).keys.map(async k => {
    const g = fullTag(k) ? { state: 'full' } : await readBackup(env, k.name);
    return { key: k.name, ...k.metadata, state: g.state, ...(g.why ? { why: g.why } : {}) };
  }));
  const list = all.filter(x => x.state === 'full'), other = all.filter(x => x.state !== 'full'), f = await env.KV.get('bkFail', 'json');
  return { list, other, ...(f && f.why && !list.some(x => bkDay(x.key) === f.day) ? { fail: { day: f.day, at: f.at, names: lostNames(f.why) } } : {}) };      // 那天後來有存成功，就不提
}
const bkDay = key => key.slice(3, 13);
const bkCount = d => ({ positions: d.positions.length, closed: d.closed.length, orders: d.orders ? d.orders.rows.length : 0 });
async function saveBackup(env, key, b) { await putKV(env, key, JSON.stringify(b), { expirationTtl: BK_DAYS * 86400, metadata: { at: b.at, full: 1, ...bkCount(b.data) } }); }
// 讀不完整就不存，另外記在 bkFail（設定頁會顯示），18:09 以前每分鐘再試
// 每一份的名稱都不一樣（bk:日期-時分-亂碼），所以永遠不會蓋掉先前那份。「今天存過沒有」萬一暫時看不到，最多是多存一份
// 只有確認完整的才算今天存過。今天有不完整的舊檔：不動它，另外存一份
async function savedToday(env, day) {
  const keys = (await env.KV.list({ prefix: 'bk:' + day })).keys;
  if (keys.some(fullTag)) return true;
  for (const k of keys) if ((await readBackup(env, k.name)).state === 'full') return true;
  return false;
}
async function backupDaily(env, now, J = NOJ) {
  const m = twParts(now).min;
  if (!env.KV || m < 1080 || m >= 1090) return;
  const day = todayYmd(now);
  if (await savedToday(env, day) || await frozen(env)) return;
  let b;
  try { b = await makeBackup(env, now); }
  catch (e) {
    if (!e.why) throw e;
    await putKV(env, 'bkFail', JSON.stringify({ day, at: now, why: e.why }));
    return J.fail();
  }
  await saveBackup(env, `bk:${day}-${new Date(now + TW).toISOString().slice(11, 16).replace(':', '')}-${crypto.randomUUID()}`, b);
  J.ok();
}
// 備份檔可能被改過或拿錯檔案：只留認得的欄位，格式不對就整份拒絕
function cleanBackup(b) {
  if (!b || b.app !== 'war-room-backup' || b.v !== 1 || !b.data) oddData('不是戰情室的備份檔');
  return cleanData(b.data);
}
const oddData = why => { const e = new Error('備份檔不能用：' + why); e.odd = why; throw e; };
// 持倉、交易紀錄、掛單表的檢查：下載、每日備份、比對、存檔都用這一套
function cleanData(D) {
  const bad = oddData, day = /^\d{4}-\d\d-\d\d$/, code = /^\d{4,6}[A-Z]?$/;
  if (!Array.isArray(D.positions) || !Array.isArray(D.closed) || D.positions.length > 50 || D.closed.length > 300) bad('筆數不對');
  const NUM = ['price', 'shares', 'A', 'adj', 'sf', 'hiClose', 'stop', 'initStop', 'last', 'lp', 'days', 'skip', 'unk', 'pnlPct', 'sellPrice', 'retPct', 'R', 'pnl'];
  const ids = new Set();
  const row = (x, sold) => {
    if (!x || !/^[a-z0-9]{1,20}$/.test(x.id || '') || !code.test(x.code || '') || !day.test(x.date || '') || !(x.price > 0) || !(x.shares > 0)) bad('有一筆資料缺代號、日期、價格或股數');
    if (ids.has(x.id)) bad('同一筆出現兩次');
    ids.add(x.id);
    const o = { id: x.id, code: x.code, name: String(x.name || x.code).slice(0, 20), mkt: x.mkt === 'otc' ? 'otc' : 'tse', date: x.date };
    for (const k of NUM) if (x[k] === null || (typeof x[k] === 'number' && isFinite(x[k]))) o[k] = x[k]; else if (x[k] !== undefined) bad('數字欄位格式不對');
    for (const k of ['lastDate', 'brokeOn', 'lt', 'dayOn', 'dwas']) if (day.test(x[k] || '')) o[k] = x[k];
    if (Array.isArray(x.halts)) o.halts = x.halts.filter(d => day.test(d)).slice(-60);
    for (const k of ['trailOn', 'broke', 'expire', 'expireTomorrow', 'zero']) if (typeof x[k] === 'boolean') o[k] = x[k];
    if (x.split && x.split.s > 0 && day.test(x.split.d || '')) o.split = { d: x.split.d, s: Number(x.split.s) };
    // 逐日紀錄、天數待核、你確認過的紀錄
    if (/^\d{4}-\d\d-\d\d:[tzhux-]{1,2000}$/.test(x.dl || '')) o.dl = x.dl;
    if (typeof x.dchk === 'string' && x.dchk) o.dchk = x.dchk.slice(0, 100);
    const W = x.dprop, K = x.dok, whole = (...L) => L.every(v => Number.isInteger(v) && v >= 0);
    if (W && day.test(W.on || '') && whole(W.days, W.skip, W.unk)) o.dprop = { on: W.on, days: W.days, skip: W.skip, unk: W.unk, dl: String(W.dl || '').slice(0, 2020), ...Object.fromEntries(['v', 'pv', 'b', 'ev'].filter(k => typeof W[k] === 'string').map(k => [k, W[k].slice(0, 2000)])) };
    if (K && whole(K.from, K.to)) o.dok = { at: String(K.at || '').slice(0, 30), why: String(K.why || '').slice(0, 100), from: K.from, was: String(K.was || '').slice(0, 10), to: K.to };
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
const NO_ONLINE = '這一版不能用備份寫回資料，只能看差異。要改資料，請到波段帳頁和處理帳頁重新輸入';
async function lockWarn(env, now) {
  const p = twParts(now), f = await frozen(env);
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID || !f || p.dow < 1 || p.dow > 5 || p.min < 516 || p.min > 815 || p.min % 5 !== 1) return;
  await pushReport(env, 'lockPush', todayYmd(now), async () => `🚨【戰情室・今天沒有自動提醒】${frozenMsg(f)}。\n在那之前，停損、減碼、開盤前和雷達提醒全部停用，請自己到券商 App 核對。\n${DISCLAIMER}`);
}
// 比對用的欄位名稱。判定一不一致和列差異用同一套：內容不同就一定列得出來，沒有名稱的欄位也會用原本的英文名列出
const LABEL = { id: '系統編號（重新登記過會不同）', code: '代號', name: '名稱', mkt: '市場', date: '買進日', price: '買進價', shares: '股數', stop: '停損線', sellDate: '賣出日', sellPrice: '賣出價', why: '賣出原因',
  b1: '第一批', b2: '第二批', keep: '保留線', stopBy: '停損看法' };
// 每天收盤掃描重算的欄位：一樣會比、會列，但註明是自動算的
const AUTO = { A: 'ATR', adj: '除權息換算', sf: '分割換算', hiClose: '買進後最高收盤', initStop: '初始停損', last: '最近收盤', lastDate: '最近收盤日', days: '持有天數', skip: '沒成交天數', unk: '天數待核', halts: '官方停牌日', pnlPct: '目前損益 %',
  trailOn: '停損已上移', broke: '已跌破停損', brokeOn: '跌破那天', lt: '最後成交日', lp: '最後成交收盤', zero: '當天零成交', expire: '已滿期', expireTomorrow: '明天滿期', split: '減資或分割', dl: '逐日紀錄', dchk: '持有天數待核', dayOn: '天數確認到哪一天', dwas: '改之前的買進日', dprop: '還沒採用的天數', dok: '你確認過的天數', retPct: '報酬 %', R: 'R 倍數', pnl: '損益' };
const showVal = (k, v) => (v == null || v === false ? null : v === true ? '是' : k === 'mkt' ? (v === 'otc' ? '上櫃' : '上市') : k === 'stopBy' ? (v === 'close' ? '看收盤' : '看 1 小時 K') : k === 'split' ? `${v.d} 1 股變 ${v.s} 股` : k === 'halts' ? v.join('、') || null : k === 'dprop' ? `${v.on} 算出第 ${v.days} 天` : k === 'dok' ? `${v.at.slice(0, 10)} 從第 ${v.from} 天改成第 ${v.to} 天` : v);
// 兩邊都要先經過 cleanBackup。pair = 編號對不上時，改用哪個欄位找同一筆（持倉一檔只有一筆，重新登記後編號會不同）
function diffRows(a, b, key, pair) {
  const nm = x => `${x.name} ${x.code}`, out = { added: [], gone: [], changed: [] }, left = new Set(a);
  const all = x => ({ name: nm(x), f: Object.keys(LABEL).filter(k => !['id', 'code', 'name'].includes(k) && showVal(k, x[k]) != null).map(k => [LABEL[k], showVal(k, x[k])]) });
  const hit = new Map();
  for (const k of [key, pair].filter(Boolean)) for (const y of b) { if (hit.has(y)) continue; const x = [...left].find(z => z[k] === y[k]); if (x) { hit.set(y, x); left.delete(x); } }
  for (const y of b) {
    const x = hit.get(y);
    if (!x) { out.added.push(all(y)); continue; }
    const f = [...new Set([...Object.keys(LABEL), ...Object.keys(AUTO), ...Object.keys(x), ...Object.keys(y)])].map(k => [k, showVal(k, x[k]), showVal(k, y[k])]).filter(([, p, q]) => p !== q)
      .map(([k, p, q]) => [LABEL[k] || (AUTO[k] ? AUTO[k] + '（自動算的）' : k), p, q]);
    if (f.length) out.changed.push({ name: nm(y), f });
  }
  out.gone = [...left].map(all);
  return out;
}
async function backupApi(request, url, env, cors) {
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/backup\/?/, ''), now = Date.now();
  if (request.method === 'GET' && route === 'list') return jsonRes(cors, await backupList(env));
  if (request.method === 'GET' && route === 'export') {
    const key = url.searchParams.get('key');
    if (key && !/^bk:[\w-]+$/.test(key)) return jsonRes(cors, { error: '備份名稱格式錯誤' }, 400);
    if (key) return oldBackup(cors, await readBackup(env, key));
    try { return jsonRes(cors, await makeBackup(env, now)); }
    catch (e) {
      if (!e.why) throw e;
      return jsonRes(cors, { error: '沒有做成備份檔。' + lostNote(e.why, e.odd), unknown: e.why }, lostCode(e.why));
    }
  }
  if (request.method !== 'POST' || route !== 'restore') return jsonRes(cors, { error: '不支援' }, 404);
  let b, D;
  try { b = await request.json(); } catch (e) { return jsonRes(cors, { error: '資料格式錯誤' }, 400); }
  // 只比對，不寫任何東西。以前的寫回方式（直接覆寫、開始救回、放棄救回）全部拒絕
  if (!b || b.confirm || b.start || b.cancel) return jsonRes(cors, { error: NO_ONLINE }, 409);
  // 從 Cloudflare 手動複製的 swing 原始資料：沒有檢查碼，裡面沒有掛單表，所以掛單表不比對
  const raw = !!(b.backup && !b.backup.app && Array.isArray(b.backup.positions));
  if (raw) {
    const data = { positions: b.backup.positions, closed: b.backup.closed, orders: null };
    b.backup = { app: 'war-room-backup', v: 1, at: b.backup.updated || null, data, sum: await dataSum(data) };
  }
  try {
    D = cleanBackup(b.backup);
    if ((await dataSum(b.backup.data)) !== b.backup.sum) throw new Error('備份檔不能用：內容跟存檔時不一樣');
  } catch (e) { return jsonRes(cors, { error: e.message }, 400); }
  // 現在的資料：持倉和掛單表各自讀、各自檢查，一份讀不到不影響另一份
  const now0 = await readParts(env), why = now0.why, C = { ...(now0.clean.swing ? { positions: now0.clean.swing.positions, closed: now0.clean.swing.closed } : {}), ...(now0.clean.orders ? { orders: now0.clean.orders.orders } : {}) };
  const S = !why.swing, table = !!D.orders, has = (L, x) => L.some(y => y.id === x.id);
  const none = { added: [], gone: [], changed: [] }, unsold = S ? D.positions.filter(x => has(C.closed, x)) : [];
  const diff = { positions: S ? diffRows(C.positions, D.positions, 'id', 'code') : none, closed: S ? diffRows(C.closed, D.closed, 'id') : none,
    orders: table && C.orders ? diffRows(C.orders.rows, D.orders.rows, 'code') : none, table: table && C.orders && C.orders.date !== D.orders.date ? [['掛單日期', C.orders.date, D.orders.date]] : [], unsold: unsold.map(x => `${x.name} ${x.code}`) };
  const clean = (...L) => L.every(d => !d.added.length && !d.gone.length && !d.changed.length);
  // match：true 一致、false 不同、null 不知道或沒有比。status 只有全部比過而且沒有任何差異才是 same
  const match = { swing: S ? clean(diff.positions, diff.closed) : null, orders: table && C.orders ? clean(diff.orders) && !diff.table.length : null };
  const status = !S || (table && !C.orders) ? 'unknown' : match.swing === false || match.orders === false ? 'diff' : table ? 'same' : 'partial';
  const note = [lostNote(why, now0.odd), raw ? '這是手動複製的原始資料，沒有檢查碼，請逐筆看清楚。裡面沒有掛單表，所以只比對持倉和交易紀錄。' : !table && '這份備份裡沒有掛單表，不知道當時有沒有，所以掛單表沒有比對。'].filter(Boolean).join('');
  const count = (d, sw, od) => ({ positions: sw ? d.positions.length : null, closed: sw ? d.closed.length : null, orders: od ? d.orders.rows.length : null });
  return jsonRes(cors, { ok: true, preview: true, readOnly: true, raw, status, same: status === 'same', match, unknown: why, at: b.backup.at, ...(note ? { note } : {}), now: count(C, S, C.orders), after: count(D, true, table),
    lost: S ? C.positions.filter(x => !has(D.positions, x)).length + C.closed.filter(x => !has(D.closed, x)).length : null,   // 現在有、備份沒有的
    unsold: S ? unsold.length : null,                                                                                      // 備份裡還持有、但現在已記錄賣出的
    diff });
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
// lost = 讀不到或不合格的說明（{ why, note, code }），有 lost 就不能存檔。base = 讀到的原本文字，存檔前要再讀一次、一字不差才能寫
async function swingLoad(env) {
  const p = await readPart(env, 'swing'), s = p.data || {};
  // pushed = 哪一天的報告已經送出（新版另外記在 swingPush；legacyPushed 是舊版留在這裡的）
  const r = await env.KV.get('swingPush', 'json');
  return { base: p.why ? null : p.text, lost: p.why ? { why: p.why, note: lostNote({ swing: p.why }, { swing: p.odd }), code: lostCode({ swing: p.why }) } : null,
    s: { scan: s.scan || null, scanAt: s.scanAt || null, positions: s.positions || [], closed: s.closed || [], legacyPushed: s.pushed || null, rev: s.rev, ...(s.undo > 0 ? { undo: s.undo } : {}),
      pushed: r && r.status === 'sent' ? r.id : s.pushed || null, push: r, updated: s.updated || null } };
}
const stopSave = (msg, more) => Object.assign(new Error(msg), more);
async function swingSave(env, s, base) {
  const { legacyPushed, push, ...x } = s;
  if (legacyPushed !== undefined) x.pushed = legacyPushed;
  // 要寫的內容自己先要合格，不然存進去之後就不能備份，也不能再改
  try { cleanData(PART_DATA.swing(JSON.parse(JSON.stringify(x)))); } catch (e) { throw stopSave(`${e.odd || '內容格式不對'}，沒有存`, { http: 400 }); }
  // 存之前再讀一次：讀不到就不存；跟剛才讀到的不是一字不差（還原、另一次掃描、網頁按了已賣）也不存。KV 沒有真正的鎖，這只能把空窗縮到很短
  const now = await readPart(env, 'swing');
  if (now.why) throw stopSave('沒有存。' + lostNote({ swing: now.why }, { swing: now.odd }), { http: lostCode({ swing: now.why }), more: { unknown: { swing: now.why } } });
  if (base == null || now.text !== base || await frozen(env)) throw stopSave('資料剛剛被改過，請重新整理再試一次', { http: 409, more: { changed: true } });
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
  catch (e) { if (e.http) return jsonRes(cors, { error: e.message, ...e.more }, e.http); throw e; }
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
  const now = Date.now(), today = todayYmd(now), out = { unsure: 0, failed: 0, void: 0, okAt: null };
  const L = [];
  for (const k of ['swingFired', 'ordersFired', 'radarFired']) { const f = await env.KV.get(k, 'json'); if (f && f.tr && f.tr.day === today) L.push(...Object.values(f.tr.k)); }
  const st = await env.KV.get('state', 'json');
  // 平台最後一次接受推播的時間（給系統狀態看）。沒有就是 null，不能寫成正常
  const R = await Promise.all(['swingPush', 'radarPush', 'morningPush'].map(k => env.KV.get(k, 'json')));
  out.okAt = Math.max(0, ...[...L, ...R, ...Object.values((st && st.tr) || {})].filter(r => r && r.status === 'sent' && r.at > 0).map(r => r.at)) || null;
  L.push(...Object.values((st && st.tr) || {}).filter(r => todayYmd(r.at) === today));
  for (const r of L) if (r.status !== 'sent' && !(r.status === 'sending' && now - r.at < 3 * 60000)) out[r.status === 'void' ? 'void' : r.unsure || r.status !== 'failed' ? 'unsure' : 'failed']++;
  return out;
}
async function swingRoute(request, url, env, cors) {
  const res = (o, status = 200) => jsonRes(cors, o, status);
  const no = await guard(request, env, cors);
  if (no) return no;
  const route = url.pathname.replace(/^\/swing\/?/, '').replace(/^ingest\/\d+$/, 'ingest');      // 掃描送到 ingest/格式編號：舊的 Worker 不認得這個網址，會整份退回，不會存錯
  const { s, base, lost } = await swingLoad(env), ice = await frozen(env), locked = !!(ice || lost);
  const allow = buyAllowed(env), stopWhy = ice ? frozenMsg(ice) : lost ? lost.note + '現在不能修改持倉' : '';
  // 不開新倉期間，買進名單只剩「觀察」用的欄位：沒有限價、停損和可以買的標記，瀏覽器裡的舊網頁也叫不出買單
  const seen = sc => (!sc || (allow && !scanGaps(sc).length) ? sc : { ...sc, buyOk: false, cands: (sc.cands || []).map(c => ({ code: c.code, name: c.name, mkt: c.mkt, close: c.close, rsi2: c.rsi2, rs60: c.rs60, ttLower: c.ttLower, limit: null, stop: null, A: null, riskPct: 0 })) });
  const out = async () => {
    const R = await readRuns(env);
    return res({ ...s, positions: s.positions.map(p => ({ ...p, pv: posVer(p), ...(locked ? { chk: 'locked', err: stopWhy } : {}) })), scan: seen(s.scan), locked, maint: !!(ice && ice.maint), gap: !!(ice && ice.gap), why: stopWhy, beatAt: ((await readBeat(env, Date.now())) || {}).at || null, beat: await jobsOf(env), posN: s.positions.length, scanFmt: SCAN_FMT, runs: await runsView(env, R), ...(R.bad ? { runsBad: true } : {}), okNow: okNow(s), okCopy: await okCopy(env, s), mktOpen: await seenOpen(env, Date.now()).catch(() => null), canAsk: !!env.GH_TOKEN, editLost: ((await env.KV.get('editLost', 'json').catch(() => null)) || {}).L || [], asked: await askedToday(env, s.positions), now: Date.now(), lost: await undelivered(env), watch: watchList(env), ver: VERSION, prevDay: (await refRead(env, Date.now(), false)).prev, cfg: { risk: swingRisk(env), capitalSet: parseFloat(env.CAPITAL) > 0, rule: SW, newBuys: allow } });
  };
  // 整份讀不到：不能回 0 筆。有一筆不合格的，資料照樣給你看，但不能改
  if (request.method === 'GET' && lost && lost.why !== 'row') return res({ error: lost.note, unknown: { swing: lost.why }, ...(lost.why === 'none' ? { watch: watchList(env) } : {}), ver: VERSION, now: Date.now() }, lost.code);
  if (request.method === 'GET' && (route === 'state' || route === '')) return out();
  if (request.method !== 'POST') return res({ error: '不支援' }, 405);
  if (ice) return res({ error: frozenMsg(ice), locked: true }, 423);
  if (lost) return res({ error: '沒有存。' + lost.note, unknown: { swing: lost.why } }, lost.code);
  let b;
  try { b = await request.json(); } catch (e) { return res({ error: '資料格式錯誤' }, 400); }

  if (route === 'ingest') {          // GitHub Actions 每天收盤後送來的掃描結果
    const { positions: upd, posRead, posN, ...scan } = b;
    if (badMade(scan.made)) return res({ ok: false, error: BAD_MADE }, 400);
    // 比現有的還舊的掃描（例如 Yahoo 半夜少了最後一天）不收，免得把新名單蓋掉、又推播舊結果
    if (s.scan && scan.date && s.scan.date && scan.date < s.scan.date) return res({ ok: false, stale: true, error: '掃描日期比現有的舊，沒有存' }, 409);
    // 掃描程式和 Worker 是分開更新的。格式編號不一樣：整份不收，原本的持倉和結果都不動
    if (b.fmt !== SCAN_FMT || ![undefined, String(SCAN_FMT)].includes(url.pathname.split('/')[3])) {
      const o = await env.KV.get('fmtBad', 'json'), day = todayYmd(Date.now());
      if (!o || o.day !== day) await putKV(env, 'fmtBad', JSON.stringify({ day })).catch(() => {});
      return res({ ok: false, old: true, error: '掃描程式和 Worker 的版本對不上，沒有存。兩邊要更新到同一版' }, 409);
    }
    const again = s.scan && s.scan.date === scan.date;
    if (again && madeAt(scan.made) < madeAt(s.scan.made)) return res({ ok: false, stale: true, error: '這份比現有的更早算好，沒有存' }, 409);
    // 合格的結果另外存一份在自己的 key（ok:日期），只有合格的才會寫那裡，所以不管誰先誰後，都不會被缺資料的蓋掉。主要的那份萬一被蓋掉，healScan 會補回來
    if (again && s.scan.okAt && !daysFine(s)) s.undo = Date.now();      // 合格之後存著的天數壞掉：之前的合格、副本、成績都不再用，也不能拿來擋這次的重掃
    const held = await env.KV.get('ok:' + scan.date, 'json'), had = (again && okNow(s) && s.scan.okAt) || (await goodCopy(held, scan.date) && !(held.at <= s.undo) && sameSet(s, held.pvs) && daysFine(s) && held.okAt) || 0;      // 持倉已經改過的舊版本不算，不能拿來擋新的結果
    const exr = ((await env.KV.get('swingFired', 'json')) || {}).exr;
    // 先照規則把持倉寫進記憶體，再看是不是每一檔都真的寫進去了。合格的條件跟實際存進去的結果是同一件事
    const seenP = s.positions.map(p => p.id), done = applyScan(s, scan, upd, posRead, exr, await haltList(env, scan.date), await openSeen(env)), miss = scanMiss(scan, upd, posRead, posN, seenP, done);
    if (had && miss.length) return res({ ok: false, kept: true, error: '今天已經有合格的結果，這份缺資料，沒有存' }, 409);
    for (const k of ['okAt', 'miss', 'rid', 'pvs']) delete scan[k];
    scan.rid = crypto.randomUUID().slice(0, 8); scan.miss = miss;
    if (!miss.length) Object.assign(scan, { okAt: had || Date.now(), pvs: pvsOf(s) });
    s.scan = scan;
    // 先存、再推播：推播失敗時名單已經在了，reportRetry 會用存好的資料補送。同一天再收到，期限照第一次算
    if (!again || !s.scanAt) s.scanAt = new Date(Date.now()).toISOString();
    await swingSave(env, s, base);
    // 今天的收盤結果本身就是開盤證據：記下來，之後的提醒不會再被「確認休市」蓋掉
    if (scan.date === todayYmd(Date.now()) && posNum((scan.market || {}).close) && scan.market.date === scan.date && !(await seenOpen(env, Date.now()))) await putKV(env, 'mkt', JSON.stringify({ day: scan.date, open: true })).catch(() => {});
    // 主要的那份真的存好了，才另外留合格的這一份。失敗會再試兩次；還是不行，網頁的系統狀態會寫「保護副本沒有存到」（資料本身是對的，只是少一層保護）
    const copy = scan.okAt ? await makeCopy(scan, b) : null;
    for (let k = 0; copy && k < 3; k++) {
      try { await env.KV.put('ok:' + scan.date, JSON.stringify(copy), { expirationTtl: 3 * 86400 }); break; }
      catch (e) { console.log('合格結果的保護副本寫不進去', errKind(e)); await new Promise(f => setTimeout(f, 1100)); }
    }
    const force = url.searchParams.get('force') === '1';
    if (!env.BOT_TOKEN || !env.CHAT_ID) return pushRes(res, { status: 'off' });
    if (!force && s.pushed === scan.date) return pushRes(res, await needFix(env, s) ? await pushFix(env, s) : { status: 'done' });
    return pushRes(res, await pushReport(env, 'swingPush', scan.date, async (doubt, late) => swingReport(env, s, doubt, await askedOn(env, s), late), { force, until: swingUntil(s), ends: reportEnds(0, scan.date), made: madeAt(scan.made), tag: tagOf(s) }));
  }
  if (route === 'buy') {             // 網頁按「已買」
    const price = parseFloat(b.price), shares = parseInt(b.shares, 10), A = parseFloat(b.A) || null;
    if (typeof b.code !== 'string' || !/^\d{4,6}[A-Z]?$/.test(b.code) || !(price > 0) || !(shares > 0) || !/^\d{4}-\d\d-\d\d$/.test(b.date || '')) return res({ error: '代號、日期、價格、股數要填' }, 400);
    if (s.positions.some(p => p.code === b.code)) return res({ error: '這檔已經在持倉裡（同一檔一次只持有一筆）' }, 400);
    const p = { id: Date.now().toString(36), code: b.code, name: String(b.name || b.code).slice(0, 20), mkt: b.mkt === 'otc' ? 'otc' : 'tse', date: b.date, price, shares, A,
      stop: A ? ceilTick(price - SW.initAtr * A) : null, hiClose: price, days: 1, last: price, lastDate: b.date, pnlPct: 0 };
    p.initStop = p.stop;
    s.positions.push(p);
    await saveEdit(env, s, base, { do: 'buy', code: p.code, name: p.name, id: p.id });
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
    await saveEdit(env, s, base, { do: 'sell', code: p.code, name: p.name, id: p.id });
    return out();
  }
  if (route === 'edit') {            // 改買進價、股數、日期（輸入錯誤時）
    const p = s.positions.find(x => x.id === b.id), v0 = p && posVer(p);
    if (!p) return res({ error: '找不到這筆持倉' }, 400);
    if (parseFloat(b.price) > 0) p.price = parseFloat(b.price);
    if (parseInt(b.shares, 10) > 0) p.shares = parseInt(b.shares, 10);
    if (/^\d{4}-\d\d-\d\d$/.test(b.date || '') && b.date !== p.date) {
      // 買進日改了：天數、到期和快到期的提醒都留著，標成待核。下一次掃描照新的日期算出來之後，要你看過、按確認才換
      const on = daysOn(p), was = p.dwas || p.date;
      p.date = b.date; delete p.dprop;
      if (on || p.dwas || p.expire) p.dayOn = on;
      if (!on && !p.dwas && !p.expire) for (const k of ['dchk', 'dayOn']) delete p[k];      // 還沒有算過天數的，沒有舊的可以保留
      else if (b.date === was) { delete p.dwas; p.dchk = '買進日改過又改回來，等下一次收盤掃描核對'; }
      else { p.dwas = was; p.dchk = `買進日從 ${was.slice(5).replace('-', '/')} 改成 ${b.date.slice(5).replace('-', '/')}，天數等下一次收盤掃描算出來，再請你確認`; }
    }
    if (parseFloat(b.A) > 0) p.A = parseFloat(b.A);
    // 手動補登減資／分割：下一次收盤掃描會用它換算停損線，算出來才解除「先核對」
    const sp = parseFloat(b.splitS);
    if (sp > 0.01 && sp < 1000 && sp !== 1 && /^\d{4}-\d\d-\d\d$/.test(b.splitD || '')) p.split = { d: b.splitD, s: sp };
    if (p.A) { p.initStop = ceilTick((p.price - SW.initAtr * p.A) * (p.adj || 1)); p.stop = Math.max(p.initStop, p.trailOn ? p.stop || 0 : 0); }
    // 等你確認的那一組天數，是照改之前的買價、股數、日期算的。改過就不能再按，等下一次收盤掃描照新的重算
    if (p.dprop && posVer(p) !== v0) { delete p.dprop; p.dchk = '持倉資料改過，天數等下一次收盤掃描重新核對'; }
    await saveEdit(env, s, base, { do: 'edit', code: p.code, name: p.name, id: p.id, v: posVer(p) });
    return out();
  }
  if (route === 'days') {            // 看過原本和這次的天數之後，按「採用這次的天數」。sig = 網頁上看到的那一組，中間變過就不收
    const p = s.positions.find(x => x.id === b.id), x = p && p.dchk && p.dprop;
    if (!p) return res({ error: '找不到這筆持倉' }, 400);
    // 每一組都有自己的編號（v），綁當時的持倉（pv）、畫面上看到的整份舊資料（b）和休市確認（ev）。內容一樣但重算過的也是新的一組，舊畫面按不下去
    if (!x || !x.v || b.sig !== JSON.stringify(x) || x.on !== p.lastDate || x.pv !== posVer(p) || x.b !== baseOf(p) || !oldLog({ ...x, date: p.date }, x.on).map) return res({ error: '沒有存。這一組天數或原本的資料剛剛變過，請重新整理再看一次' }, 409);
    if (p.chk) return res({ error: '沒有存。這檔還在「先核對」，先處理那個原因，天數才能確認' }, 409);
    const sn = await openSeen(env), D = new Map(String(x.dl).slice(11).split('').map((c, i) => [weekdays(p.date, x.on)[i], c]));
    if (sn.bad) return res({ error: '沒有存。開市和休市的紀錄讀不到，請稍後再按一次' }, 503);
    if (x.ev !== sn.ev(p.date, x.on) || [...D].some(([d, c]) => d !== x.on && clash(c, sn(d)))) return res({ error: '沒有存。開市或休市的依據後來變過，這一組天數不能用了，等下一次收盤掃描重算' }, 409);
    p.dok = { at: new Date(Date.now()).toISOString(), why: p.dchk, from: p.days || 1, was: dayFlag(p), to: x.days };      // 留下紀錄：什麼時候、為什麼、從幾天改成幾天
    useDays(p, x);
    await saveEdit(env, s, base, { do: 'days', code: p.code, name: p.name, id: p.id, v: p.dok.at });
    return out();
  }
  if (route === 'delete') {          // 刪掉輸入錯誤的持倉或紀錄（不會留紀錄）
    const x = [...s.positions, ...s.closed].find(p => p.id === b.id) || {};
    s.positions = s.positions.filter(p => p.id !== b.id);
    s.closed = s.closed.filter(p => p.id !== b.id);
    await saveEdit(env, s, base, { do: 'delete', code: x.code || '', name: x.name || '', id: String(b.id) });
    return out();
  }
  if (route === 'closed') {          // 人工確認某一天休市（或取消）。有開盤證據的那天不能標
    const d = b.date, now = Date.now(), R = await readRuns(env), off = b.off !== false;
    if (R.bad) return res({ error: '沒有存。開市和休市的紀錄讀不到，請稍後再按一次' }, 503);
    if (R.odd.includes(d)) return res({ error: '沒有存。這一天的休市紀錄壞掉了，不能直接改，請照操作說明處理' }, 503);
    const e = offOf(R.o[d]), is = isOff(R.o[d]), m = (await env.KV.get('mkt', 'json')) || {};
    if (!realDay(d) || offDay(d) || d > todayYmd(now) || (off && !e.no && now - Date.parse(d) > 45 * 86400000)) return res({ error: '日期不對，只能確認最近 45 天內的平日' }, 400);
    if (off && ((s.scan && s.scan.date === d) || (m.day === d && m.open) || (R.L || []).some(x => x.d === d && x.day === 'open'))) return res({ error: '這一天有開盤的資料，不能標成休市' }, 409);
    if (off && d === todayYmd(now) && (await openToday(env, now)) === 'open') { await markOpen(env, now); return res({ error: '剛剛查到今天有開盤的資料，不能標成休市' }, 409); }
    if (off === is) return out();      // 沒有改變：時間不動，等確認的那一組也還能用
    // 先把受影響的持倉標待核、存好，再改休市紀錄。中間斷掉的話，只會多一次待核，不會留下沒有依據的合格
    const t = Math.max(now, e.at + 1, e.no + 1), n = dayMoved(s, d, off ? 'shut' : 'undo', t);
    if (n.hit || n.prop) await swingSave(env, s, base);
    if (n.hit && s.scan) await env.KV.delete('ok:' + s.scan.date).catch(() => {});      // 沒刪成也沒關係：s.undo 之前的副本一律不用
    const o = { ...R.o, [d]: off && !e.no && !n.hit ? t : { ...e, [off ? 'at' : 'no']: t, ...(n.hit ? { cut: t } : {}) } };
    // 只改這一天，其他天原樣留著、不自動清掉：持倉可能跨很多天，清掉還在用的或壞掉的，就會變成「從來沒有紀錄」。一年只有十幾筆，不用清
    try { await putKV(env, 'runsOff', JSON.stringify(o)); }
    catch (x) { throw stopSave(`${off ? '確認休市' : '取消休市'}沒有完成，休市紀錄存不進去。${n.hit ? '受影響的持倉已經先標成天數待核，原本的提醒都還在。' : ''}請再按一次`, { http: 503 }); }
    return out();
  }
  return res({ error: '不支援' }, 404);
}
// 觸發紀錄（只有排程會寫）加上人工確認的休市日（只有網頁會寫，另外存在 runsOff，兩邊不會互相蓋掉）。有開盤證據的，以開盤為準
// 今天合格的結果有沒有保護副本：true 有、false 沒有、null 今天還沒有合格的結果或讀不到
async function okCopy(env, s) {
  if (!okNow(s) || s.scan.date !== todayYmd(Date.now())) return null;
  try { const k = await env.KV.get('ok:' + s.scan.date, 'json'); return !!k && k.rid === s.scan.rid && await goodCopy(k, s.scan.date); } catch (e) { return null; }
}
// runsOff 一天一筆：{ at 最後一次確認休市, no 最後一次取消, cut 最後一次「改了之後有算好的天數受影響」的時間 }。從來沒取消過的只寫一個數字 = 確認的時間
const offOf = v => (typeof v === 'number' ? { at: v, no: 0, cut: 0 } : v && typeof v === 'object' ? { at: v.at > 0 ? v.at : 0, no: v.no > 0 ? v.no : 0, cut: v.cut > 0 ? v.cut : 0 } : { at: 0, no: 0, cut: 0 });
const isOff = v => { const x = offOf(v); return x.at > x.no; };
// 這一天的休市紀錄能不能用：一個數字，或剛好 { at, no, cut } 三格都合理。少一格、型別不對、時間在未來、比那一天的台北零點還早（休市只能當天或之後確認）、先後不可能，都是壞掉，不能當成「確認過」，也不能當成「沒有紀錄」
function offFine(d, v) {
  const now = Date.now(), from = Date.parse(d + 'T00:00:00+08:00'), t = (x, none) => Number.isSafeInteger(x) && ((none && x === 0) || (x >= from && x <= now + CLOCK));      // none = 這一格可以是 0（沒有發生過）
  if (!realDay(d) || offDay(d) || d > todayYmd(now)) return false;
  if (typeof v === 'number') return t(v);
  return !!v && typeof v === 'object' && Object.keys(v).sort().join() === 'at,cut,no' && t(v.at) && t(v.no, 1) && t(v.cut, 1) && v.at !== v.no && v.cut <= Math.max(v.at, v.no);
}
// 觸發紀錄的外形：每一筆都有日期、不重複，day 只會是 open 或 unk
const runsFine = r => !!r && Array.isArray(r.L) && r.L.every(x => x && realDay(x.d) && [undefined, 'open', 'unk'].includes(x.day)) && new Set(r.L.map(x => x.d)).size === r.L.length;
// 兩份紀錄分開讀。沒有這份紀錄（L 是 null、o 是空的）跟讀不到、內容壞掉（bad）是兩回事。只有某幾天的休市紀錄壞掉：列在 odd，只影響有跨到那幾天的持倉
async function readRuns(env) {
  try {
    const r = await env.KV.get('runs', 'json'), o = await env.KV.get('runsOff', 'json');
    if ((r != null && !runsFine(r)) || (o != null && (typeof o !== 'object' || Array.isArray(o) || !Object.keys(o).every(realDay)))) return { bad: true };
    return { L: r ? r.L : null, o: o || {}, odd: Object.keys(o || {}).filter(d => !offFine(d, o[d])) };
  } catch (e) { return { bad: true }; }
}
// 那一天的成績用過後來改掉的休市確認：改掉之前送到的不再算合格，原本的時間留在 okWas
const cutAt = (o, day, odd = 0) => Math.max(0, ...Object.entries(o).filter(([d]) => d < day).map(([d, v]) => (offFine(d, v) ? offOf(v).cut : odd)));      // 壞掉的看不出改過沒有，用 odd
const okVoid = (x, t) => { if (!(x.ok <= t)) return x; const { ok, okv, calc, ...y } = x; return { ...y, ...(calc > t ? { calc } : {}), okWas: x.okWas || ok }; };
async function runsView(env, R) {
  const { bad, L, o, odd } = R || await readRuns(env), off = bad ? [] : Object.keys(o).filter(d => !odd.includes(d) && isOff(o[d])), today = todayYmd(Date.now());
  if (bad || (!L && !off.length && !odd.length)) return null;
  return [...(L || []).map(x => okVoid(off.includes(x.d) ? { ...x, man: offOf(o[x.d]).at } : odd.includes(x.d) ? { ...x, odd: 1 } : x, cutAt(o, x.d, x.d < today ? Infinity : 0))), ...[...off, ...odd].filter(d => !(L || []).some(x => x.d === d)).map(d => (odd.includes(d) ? { d, odd: 1 } : { d, man: offOf(o[d]).at }))].sort((a, b) => (a.d < b.d ? -1 : 1));
}
// ── 網頁上的修改（已買、已賣、改資料、刪除）不會無聲遺失 ──
//   KV 沒有鎖：掃描和網頁剛好同時存，後寫的會把先寫的蓋掉。所以每次修改先在自己的 key（ed:時間-亂碼，誰都蓋不到）留一筆，再存持倉
//   之後每 5 分鐘對一次：留下的最後一筆修改跟現在的持倉不一樣，就請你重新看。程式不會自己補做，因為不知道你後來有沒有改變主意
async function saveEdit(env, s, base, op) {
  const k = `ed:${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  try { await env.KV.put(k, JSON.stringify({ at: Date.now(), ...op }), { expirationTtl: 3 * 86400 }); } catch (e) { throw stopSave('沒有存。修改紀錄寫不進去，請稍後再按一次', { http: 503 }); }
  try { await swingSave(env, s, base); } catch (e) { if (e.http) await env.KV.delete(k).catch(() => {}); throw e; }      // 明確沒存的，紀錄一起拿掉；不確定有沒有存的留著核對
}
const DO_TXT = { buy: '已買', sell: '已賣', edit: '修改', days: '採用這次的天數', delete: '刪除' };
const dayFlag = p => (p.expire ? '已滿期' : p.expireTomorrow ? '明天滿期' : '');
async function editCheck(env, now) {
  if (!env.KV || twParts(now).min % 5 !== 3) return;
  const keys = (await env.KV.list({ prefix: 'ed:' })).keys.map(x => x.name), old = await env.KV.get('editLost', 'json');
  if (!keys.length && !(old && old.L && old.L.length)) return;
  const { s, lost } = await swingLoad(env);
  if (lost) return;
  const ops = (await Promise.all(keys.map(k => env.KV.get(k, 'json')))).filter(Boolean).sort((a, b) => a.at - b.at), last = new Map(ops.map(o => [o.code || o.id, o]));
  const held = o => s.positions.find(p => p.id === o.id), kept = o => s.closed.some(p => p.id === o.id);
  const same = (a, b) => { const x = a.split('|'), y = b.split('|'); return [0, 1, 2, 3, 4].every(i => x[i] === y[i] || (i === 3 && !y[i])); };      // 日期、買價、股數、ATR、分割。ATR 原本空白的，掃描會補上
  const ok = o => (o.do === 'buy' ? !!held(o) : o.do === 'sell' ? !held(o) && kept(o) : o.do === 'days' ? !!held(o) && (held(o).dok || {}).at === o.v : o.do === 'edit' ? !!held(o) && same(posVer(held(o)), o.v) : !held(o) && !kept(o));
  const L = [...last.values()].filter(o => now - o.at > 2 * 60000 && !ok(o)).map(o => ({ at: o.at, do: o.do, code: o.code, name: o.name }));
  if (JSON.stringify(L) !== JSON.stringify((old && old.L) || [])) await putKV(env, 'editLost', JSON.stringify({ L }));
  if (L.length && env.BOT_TOKEN && env.CHAT_ID)
    await pushReport(env, 'editPush', L.map(o => o.at).join('+'), () => ['⚠️【波段帳・修改可能沒有存進去】', ...L.map(o => `・${fmt(o.at, true)} 按的「${DO_TXT[o.do]}」：${o.name} ${o.code}`), '', '那時候可能剛好有收盤掃描同時在存，現在的波段帳跟你按的不一樣。請打開波段帳頁看一次，沒有的話重新按一次。這則跟要不要買賣無關。'].join('\n'));
}

// 收盤掃描說「不能確定」的持倉：以先核對優先，不列進要賣的名單；以前真的跌破過的日期照樣寫出來
// 這次收盤掃描的名單完不完整？回傳原因（空的 = 沒有發現問題）。不完整就不能把名單當成整個市場的結果
//   ※ war.js 的 scanGaps 是同一套，改這裡要一起改
function scanGaps(sc) { return sc && Array.isArray(sc.partial) ? sc.partial.map(String) : []; }
// 這份收盤掃描缺什麼？空的 = 合格。原因只寫種類和檔數，不寫是哪一檔（個股在「先核對」那一段）
//   ids = 存之前的持倉、done = applyScan 真的寫進去的。GitHub 說完整不算數，兩個市場的檔數和日期在這裡用同一套規則再算一次
function scanMiss(scan, upd, posRead, posN, ids, done) {
  const L = [], mt = madeAt(scan.made), dow = new Date(Date.parse(scan.date)).getUTCDay(), m = scan.market || {};
  if (!realDay(scan.date) || dow % 6 === 0 || !posNum(m.close) || m.date !== scan.date) L.push('大盤的日期或收盤價不對');
  if (!(mt >= Date.parse(scan.date + 'T14:00:00+08:00'))) L.push('收盤後不到半小時就算的，收盤價可能還沒定');
  const mk = (scan.universe || {}).mk;
  if (!mk) L.push('沒有完整度紀錄');
  else if (scan.partial !== undefined || gapsOf(mk, scan.date, mk).length) L.push('名單不完整');
  if (posRead !== true || !Array.isArray(upd) || !Number.isInteger(posN)) L.push('掃描時讀不到持倉');
  else {
    const U = upd.map(u => u && u.id);
    if (posN !== ids.length || U.length !== ids.length || new Set(U).size !== U.length || U.some(x => !ids.includes(x))) L.push('掃描時的持倉跟現在的不一樣');
    const w = (done.wait || []).length, n = ids.filter(x => done.filter(y => y === x).length !== 1).length - w;
    if (n) L.push(`${n} 檔持倉沒有算出來`);
    if (w) L.push(`${w} 檔的持有天數待核`);
  }
  return L;
}
// 保護副本：哪一天、合格時間、結果編號、持倉版本、整份內容，全部算進同一個檢查碼。有任何一項對不起來就整份不用
const copySum = async k => [...await sha256(JSON.stringify([k.day, k.okAt, k.at, k.rid, k.pvs, k.body]))].map(x => x.toString(16).padStart(2, '0')).join('');
async function makeCopy(scan, body) {
  const k = JSON.parse(JSON.stringify({ v: 2, day: scan.date, okAt: scan.okAt, at: Date.now(), rid: scan.rid, pvs: scan.pvs, body }));
  return { ...k, sum: await copySum(k) };
}
async function goodCopy(k, day) {
  const b = k && k.body, rows = b && b.positions, V = k && k.pvs;
  if (!b || k.v !== 2 || k.day !== day || !realDay(day) || b.fmt !== SCAN_FMT || b.date !== day || (b.market || {}).date !== day) return false;
  const made = madeAt(b.made), on = t => Number.isInteger(t) && todayYmd(t) === day;
  if (!on(k.okAt) || !on(k.at) || k.okAt > k.at || !on(made) || made > k.at + 60000 || !/^[0-9a-f]{8}$/.test(k.rid || '')) return false;
  if (!Array.isArray(rows) || !V || typeof V !== 'object' || Array.isArray(V) || Object.keys(V).length !== rows.length || b.posN !== rows.length) return false;
  if (new Set(rows.map(u => u && u.id)).size !== rows.length || !rows.every(u => u && typeof V[u.id] === 'string' && u.pv === V[u.id])) return false;
  return k.sum === await copySum(k);
}
// 現在的持倉跟那一組版本完全一樣（不多、不少、沒有改過）
const sameSet = (s, V) => !!V && Object.keys(V).length === s.positions.length && sameVer(s, V);
// 主要的那份被同時送來的缺資料結果蓋掉時，用合格的那一份補回來。副本對不起來、或持倉後來改過：什麼都不寫，等重新掃描
async function healScan(env, now) {
  const day = todayYmd(now), k = await env.KV.get('ok:' + day, 'json');
  if (!k || !(now - k.okAt > 2 * 60000) || !(k.at <= now) || !await goodCopy(k, day)) return false;
  const { s, base, lost } = await swingLoad(env);
  if (lost || k.at <= s.undo || (s.scan && (s.scan.date > day || (s.scan.date === day && okNow(s))))) return false;
  if (!sameSet(s, k.pvs)) return false;
  const { positions: upd, posRead, posN, ...scan } = JSON.parse(JSON.stringify(k.body)), again = s.scan && s.scan.date === day;
  // 補之前照現在的持倉重新審一次，條件跟第一次收到時完全一樣。以前合格不代表現在還合格
  const ids = s.positions.map(p => p.id), done = applyScan(s, scan, upd, posRead, ((await env.KV.get('swingFired', 'json')) || {}).exr, await haltList(env, day), await openSeen(env)), miss = scanMiss(scan, upd, posRead, posN, ids, done);
  if (miss.length) return false;      // 以前合格、現在審不過：不動原本的資料，等重新掃描
  for (const x of ['okAt', 'miss', 'rid', 'pvs']) delete scan[x];
  Object.assign(scan, { rid: k.rid, okAt: k.okAt, miss: [], pvs: pvsOf(s) });
  s.scan = scan;
  if (!again || !s.scanAt) s.scanAt = new Date(now).toISOString();
  await swingSave(env, s, base);
  return true;
}
// 收盤整理第一行：今天的結果是合格、延遲，還是缺資料。時間是送出這一則的時間
function runLine(sc, good) {
  if (!sc.miss) return [];
  const now = Date.now(), hm = new Date(now + 8 * 3600000).toISOString().slice(11, 16), due = Date.parse(sc.date + 'T15:15:00+08:00');
  if (!good) return [`結果：⚠️ 缺資料（${sc.miss.join('、') || '算好之後持倉有改過，要重新算'}）`];
  return [todayYmd(now) !== sc.date ? `結果：🕒 延遲完成（${todayYmd(now).slice(5).replace('-', '/')} ${hm}，目標是當天 15:15 前）` : now >= due ? `結果：🕒 延遲完成（${hm}，目標 15:15 前）` : `結果：✅ 合格完成（${hm}）`];
}
// 收盤掃描算好的持倉寫進 s.positions（只改記憶體裡的，存檔另外做）。回傳真的寫進去的 id，順序照掃描送來的
//   停牌要有證交所當天的公告日期、減資分割要有事件紀錄的日期，才算「這一檔已經確定今天不用算」。其他錯誤都不算
//   u = 掃描送來的一列、p = 現在存的那筆持倉、H = Worker 自己早上抓的證交所停牌名單（沒有就是 null）
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const posNum = v => typeof v === 'number' && v > 0 && v < Infinity;
// 現在知道的最後一次成交是哪一天（空的 = 不知道）
const lastTrade = p => p.lt || (p.adj && p.zero !== true && p.lastDate) || '';
function legalChk(u, p, day, H) {
  if (u.day !== day || u.code !== p.code || !realDay(p.date) || p.date > day || (u.halts !== undefined && !trueHalts(u, p, day, H)) || haltNow(u, p, day, H)) return false;
  if (u.chk === 'halt') return trueHalts(u, p, day, H) && u.halts.includes(day);
  // 減資、分割：說的最後成交日不能比已經知道的還早（持倉後來有成交 = 互相矛盾）；事件要在買進之後、最後一次成交之後、這次收盤以前，而且就是最近這次停牌（31 天內），還要有換算比例
  return u.chk === 'split' && realDay(u.ev) && realDay(u.evl) && p.date <= u.evl && u.evl >= lastTrade(p) && u.evl < u.ev && u.ev <= day && dayGap(u.ev, day) <= 31 && Number.isFinite(u.evs) && u.evs > 0 && u.evs !== 1;
}
const okHalts = (u, p, day) => Array.isArray(u.halts) && u.halts.length > 0 && u.halts.length <= 60 && new Set(u.halts).size === u.halts.length && u.halts.every(d => realDay(d) && d >= p.date && d <= day && new Date(Date.parse(d)).getUTCDay() % 6 !== 0);
// 今天是不是官方停牌：只有上市有官方公告，要 Worker 自己抓的證交所名單有寫。名單沒抓到（null）= 沒有證據
const onHalt = (p, H) => (p.mkt || 'tse') === 'tse' && !!H && H.has(p.code);
// 停牌日期有沒有證據：以前的日子看驗過存下來的；今天一定要看最新的官方名單，不能拿持倉裡自己記的當證明
//   那天已經有成交的，不能說整天停牌
const trueHalts = (u, p, day, H) => okHalts(u, p, day) && u.halts.every(d => (d === day ? onHalt(p, H) : (p.halts || []).includes(d)))
  && !(u.halts.includes(day) && ((!u.err && u.zero !== true) || lastTrade(p) === day));
// 今天的停牌，官方名單、原本記的、這次送來的三邊要一致。回傳原因（空的 = 沒有問題）
//   原本記今天停牌、最新名單卻沒有它：名單要真的抓到而且有內容，這次又算得出來，才准更正。名單沒抓到或是空的，都先待核，原本的紀錄留著
function haltNow(u, p, day, H) {
  const had = (p.halts || []).includes(day), says = Array.isArray(u.halts) && u.halts.includes(day);
  if (onHalt(p, H)) return !u.err && u.zero !== true ? '證交所公告今天停牌，資料卻說有成交' : !says ? '證交所公告今天停牌，資料卻沒有寫' : '';
  if (says) return '資料說今天停牌，最新的官方名單卻不能證明';
  return had && (u.err || !H || !H.size) ? '原本記錄今天停牌，現在沒有最新的官方名單可以確認' : '';
}
const offDay = d => new Date(Date.parse(d)).getUTCDay() % 6 === 0;      // 週六、週日。補開市沒有查得到的官方依據，一律先待核
// ── 持有天數：逐日核對 ──
//   log = 掃描送來的逐日紀錄 [[日期, 狀態]]，買進後每個開市日一筆：t 有成交、z 零成交、h 官方停牌、u 不知道
//   價格和天數分開判斷：價格那部分自己互相矛盾（logBad），整列不收；只有天數沒有依據（dayWait），停損和今天的收盤照樣更新，天數、到期提醒凍結在上次確認的，另外標「天數待核」
const packLog = (date, L, day) => { const m = new Map(L); return `${date}:${weekdays(date, day).map(d => m.get(d) || '-').join('')}`; };      // 存進持倉的寫法：買進日起每個平日一個字，- = 那天沒有開市
// 存著的天數和逐日紀錄能不能當基準？回傳 { bad 原因 }（壞掉，不能用）、{ map } 有合法的逐日紀錄、{} 真正的舊版持倉，沒有逐日紀錄
//   壞掉和沒有是兩回事：壞掉的不能退回「只核對總天數」，留著原本的天數，請你看過新算的再決定
function oldLog(p, on) {
  const int = v => Number.isInteger(v) && v >= 0, sk = p.skip === undefined ? 0 : p.skip, uk = p.unk === undefined ? 0 : p.unk;      // 舊版真的沒有這一格才補 0；寫著 null 的是壞掉
  if (!on) return p.dl === undefined && sk === 0 && uk === 0 && (p.days === undefined || p.days === 1) ? {} : { bad: '有天數，卻沒有寫確認到哪一天' };      // 剛買、還沒算過的只會有「第 1 天」
  if (!realDay(on) || on < p.date || offDay(on)) return { bad: '確認到哪一天寫得不對' };
  const W = weekdays(p.date, on);
  if (!int(p.days) || p.days < 1 || !int(sk) || !int(uk) || uk > sk || p.days + sk > W.length) return { bad: '天數、不算的天數、不知道的天數互相矛盾' };
  if (p.dl === undefined) return {};
  const m = typeof p.dl === 'string' ? /^(\d{4}-\d\d-\d\d):([tzhux-]+)$/.exec(p.dl) : null, n = k => m[2].split(k).length - 1;
  if (!m || m[1] !== p.date || m[2].length !== W.length || m[2][0] === '-') return { bad: '逐日紀錄的格式或長度不對' };
  if (Math.max(1, n('t')) !== p.days || n('u') !== uk || W.length - n('-') - n('x') !== p.days + sk) return { bad: '逐日紀錄加起來跟天數不一樣' };
  return { map: new Map(W.map((d, i) => [d, m[2][i]])) };
}
// 天數上次確認到哪一天（空的 = 還沒確認過）
const daysOn = p => (p.dchk ? p.dayOn || '' : p.adj && p.days >= 1 && realDay(p.lastDate) && p.lastDate >= p.date ? p.lastDate : '');
// 那天有沒有開市的依據：open = 看到過當天的行情或收盤、shut = 你人工確認休市、unk = 查過但沒有證據、空的 = 完全沒有紀錄。後面兩種都是「不知道」，不能當成休市
//   undo = 確認過休市、後來取消。odd = 那天的休市紀錄壞掉，看不出是哪一種。bad = 紀錄讀不到。ev = 這段日子的休市確認各是哪一次按的，用來看中間有沒有變過
async function openSeen(env) {
  const { bad, L, o, odd } = await readRuns(env), by = new Map((L || []).map(x => [x.d, x]));
  const f = d => ((by.get(d) || {}).day === 'open' ? 'open' : bad ? '' : odd.includes(d) ? 'odd' : isOff(o[d]) ? 'shut' : offOf(o[d]).no ? 'undo' : by.has(d) ? 'unk' : '');
  return Object.assign(f, { bad: !!bad, ev: (a, b) => (bad ? '' : Object.keys(o).filter(d => d >= a && d <= b).sort().map(d => (odd.includes(d) ? `${d}:?` : `${d}:${offOf(o[d]).at}:${offOf(o[d]).no}`)).join()) });
}
// 逐日紀錄的一個字跟那天的依據是不是相反：確認過休市卻算進去、有開市卻當成休市
const clash = (c, k) => (k === 'shut' ? ['t', 'z', 'u'].includes(c) : k === 'open' && (c === '-' || c === 'x'));
// 請你確認天數的時候，畫面上那份舊資料的指紋：天數、不算的、不知道的、逐日紀錄、提醒、各個日期、收盤，一格都不能變。沒有這一格、null、數字、文字都算不同
const BASE = ['date', 'lastDate', 'dayOn', 'dwas', 'dchk', 'days', 'skip', 'unk', 'dl', 'halts', 'expire', 'expireTomorrow', 'broke', 'brokeOn', 'zero', 'last', 'lt', 'lp', 'stop', 'initStop', 'hiClose', 'adj', 'sf'];
function baseOf(p) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of JSON.stringify(BASE.map(k => (p[k] === undefined ? [] : [p[k]])))) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
// 某一天的依據變了（shut 剛確認休市、undo 取消休市、open 後來查到有開市、odd 那天的休市紀錄壞掉）：靠它算過的天數改成待核、等確認的那一組作廢、今天的結果不再合格
//   存著的天數或逐日紀錄本身壞掉、看不出有沒有靠那一天的，一律當成有影響，壞掉的內容原樣留著給你核對
//   天數和提醒都不動。逐日紀錄上那一天改成 x（以前當休市、依據沒了），之後不管隔幾天都要重新核對那一天。回傳影響幾檔（hit）、作廢幾組（prop）
function dayMoved(s, d, kind, now) {
  const md = d.slice(5).replace('-', '/'), why = { shut: `你確認了 ${md} 休市，原本的天數卻把那天算進去`, undo: `${md} 的休市確認取消了，原本的天數是靠它算的`, open: `後來查到 ${md} 有開市，原本的天數卻當成休市`, odd: `${md} 的休市紀錄壞掉了，靠那一天的天數不能確認` }[kind], n = { hit: 0, prop: 0 };
  const at = (dl, from) => (typeof dl === 'string' ? dl[11 + weekdays(from, d).length - 1] : undefined), uses = c => (kind === 'odd' || !'tzhux-'.includes(c || '?') ? true : kind === 'shut' ? clash(c, 'shut') : c === '-' || (kind === 'undo' && c === 'x'));
  for (const p of s.positions) {
    const lost = !realDay(p.date);
    if (!lost && p.date > d) continue;
    if (p.dprop && !lost && !(p.dprop.on <= d) && uses(at(p.dprop.dl, p.date))) { delete p.dprop; p.dchk = why; n.prop++; }
    const on = daysOn(p), O = lost ? { bad: '買進日' } : oldLog(p, on);
    if (!O.bad && (!on || on < d || (O.map ? !uses(O.map.get(d)) : kind !== 'undo' && kind !== 'odd'))) continue;      // 只有總數的舊版持倉：看不出有沒有靠那一天，取消時一律重新核對
    if (O.map && (kind === 'undo' || kind === 'open')) { const i = 11 + weekdays(p.date, d).length - 1; p.dl = p.dl.slice(0, i) + 'x' + p.dl.slice(i + 1); }
    p.dayOn = on; p.dchk = why; delete p.dprop; n.hit++;
  }
  if (n.hit) {
    s.undo = now;
    if (s.scan && s.scan.okAt) { s.scan = { ...s.scan, miss: [`${n.hit} 檔的持有天數待核`], rid: crypto.randomUUID().slice(0, 8) }; delete s.scan.okAt; delete s.scan.pvs; }
  }
  return n;
}
// 逐日紀錄自己、跟今天的成交和停牌日對不對得起來。回傳原因（空的 = 沒有問題）
function logBad(u, p, day, HA) {
  const L = u.log, known = lastTrade(p);
  if (L === undefined) return '';
  if (!Array.isArray(L) || !L.length || L.length > 1500 || !L.every((x, i) => Array.isArray(x) && x.length === 2 && realDay(x[0]) && !offDay(x[0]) && x[0] >= p.date && x[0] <= day && (!i || x[0] > L[i - 1][0]) && ['t', 'z', 'h', 'u'].includes(x[1]))) return '逐日紀錄的格式或日期不對';
  if (L.some(x => (x[1] === 'h') !== HA.includes(x[0]))) return '逐日紀錄跟停牌日對不起來';
  const end = L[L.length - 1], lastT = (L.filter(x => x[1] === 't').pop() || [''])[0];
  if (end[0] !== day || (u.zero ? !['z', 'h'].includes(end[1]) : end[1] !== 't')) return '逐日紀錄跟今天的成交對不起來';
  if (u.lt >= p.date ? lastT !== u.lt : u.zero && lastT > known) return '逐日紀錄跟最後一次成交的日期對不起來';
  return L.some(x => x[0] === known && x[1] === 'z') ? '以前確認有成交的那天，這次卻說零成交' : '';
}
// 這次的天數能不能直接採用？null = 可以。不行就回傳 { why 原因, prop 可以給人確認的數字（沒有就是這份紀錄本身不能用） }
//   能自動接受的只有：跟上次確認的逐日狀態一樣、「不知道」查到了、官方停牌、以及還沒確認過、但每個平日都有依據的日子
//   每個平日分四種：寫在紀錄裡的要有開市依據；沒有寫的要你確認過休市。只查過、或完全沒有紀錄，都是不知道，不能拿來放行
function dayWait(u, p, day, HA, seen) {
  const no = why => ({ why }), L = u.log, md = d => d.slice(5).replace('-', '/'), NAME = { t: '有成交', z: '零成交', h: '停牌', u: '不知道', '-': '沒有開市', x: '休市（依據已經沒有了）' };
  if (L === undefined) return no('這次沒有附逐日紀錄，持有天數沒有依據');
  const n = k => L.filter(x => x[1] === k).length, S = new Map(L), T = n('t'), W = weekdays(p.date, day), at = d => S.get(d) || '-';
  if (u.days !== Math.max(1, T) || u.unk !== n('u') || u.skip !== Math.max(0, L.length - u.days)) return no('逐日紀錄加起來跟天數不一樣');
  if (seen.bad) return no('開市和休市的紀錄讀不到，這次不能核對');
  if (L[0][0] !== p.date) return no('買進日那天沒有紀錄，請確認買進日是不是開市日');
  // 跟已經知道的開市、休市相反：不管以前確認到哪一天都要看，也不讓人直接採用這組天數
  const gone = W.filter(d => !S.has(d)), miss = gone.find(d => seen(d) === 'open' || d === lastTrade(p)), shut = W.find(d => d !== day && S.has(d) && at(d) !== 'h' && seen(d) === 'shut');
  if (miss) return no(`${md(miss)} 有開市，逐日紀錄卻沒有寫`);
  if (shut) return no(`${md(shut)} 你確認過休市，逐日紀錄卻寫${NAME[at(shut)]}。如果是按錯，到首頁的系統狀態取消那一天的休市`);
  const odd = W.find(d => d !== day && seen(d) === 'odd');
  if (odd) return no(`${md(odd)} 的休市紀錄壞掉了，不能確認那天有沒有開市`);
  // 沒有寫到的平日只能是休市：連續太多天或總數太多，不可能都是休市（最長的年假約 8 個平日）
  let run = 0, top = 0;
  for (const d of W) top = Math.max(top, run = S.has(d) ? 0 : run + 1);
  if (top > 8 || gone.length > 10 + W.length / 20) return no(`逐日紀錄少了 ${gone.length} 個平日，不可能都是休市`);
  const prop = { on: day, days: u.days, skip: u.skip, unk: u.unk, dl: packLog(p.date, L, day) }, ask = why => ({ why, prop }), on = daysOn(p);
  if (p.dwas) return ask(`買進日從 ${md(p.dwas)} 改成 ${md(p.date)}，天數要你確認才換`);
  const O = oldLog(p, on), old = O.map;
  if (O.bad) return ask(`存著的持有天數不能用（${O.bad}）`);
  if (!on && T >= SW.maxDays) return ask(`第一次計算就已經滿 ${SW.maxDays} 天`);
  if (at(p.date) !== 't' && !(old && old.get(p.date) === at(p.date))) return ask(`買進日 ${md(p.date)} 的紀錄是${NAME[at(p.date)]}，請確認買進日`);
  if (old) for (const [d, o] of old) {
    const x = at(d);
    if (d === day || x === o || (o === 'u' && x !== '-') || (o === 'z' && x === 'h') || ((o === '-' || o === 'x') && x !== '-' && seen(d) === 'open') || (o === 'x' && x === '-' && seen(d) === 'shut')) continue;
    if (o === 'x' && x === '-') return ask(`${md(d)} 原本當成休市，那次確認已經取消，還沒有新的依據`);
    return ask(`${md(d)} 原本是${NAME[o]}，這次變成${NAME[x]}`);
  } else if (on) {
    // 真正的舊版持倉只有總數。每一天都有成交（或官方停牌）、而且總數對得上，才看得出來沒有變；中間有零成交或不知道的日子，總數一樣也可能是對調過的
    const same = on === day ? 1 : 0, B = L.filter(x => x[0] <= on && x[0] !== day), was = p.days - (same && p.zero !== true ? 1 : 0), t = B.filter(x => x[1] === 't').length, h = B.filter(x => x[1] === 'h').length;
    if (B.length !== p.days + (p.skip || 0) - same || t < was || t > was + (p.unk || 0)) return ask('以前算過的持有天數，跟這次的逐日紀錄對不起來');
    const un = gone.find(d => d <= on && seen(d) === 'undo');
    if (un) return ask(`${md(un)} 的休市確認取消了，還沒有新的依據`);
    if (t !== was || t + h !== B.length) return ask('以前只存了總天數，沒有寫是哪幾天沒有成交或查不到，證據不足，不能確認這次算的是同一組');
  }
  for (const d of W) {      // 上次確認之後的每個平日（第一次計算就是買進之後的每個平日）
    if ((on && d <= on) || d === day || d === p.date || at(d) === 'h') continue;
    if (S.has(d) && seen(d) !== 'open') return ask(`${md(d)} 有沒有開市還沒有依據`);
    if (!S.has(d) && seen(d) !== 'shut') return ask(`${md(d)} 沒有寫在逐日紀錄裡，也沒有確認過休市。真的休市的話，到首頁的系統狀態按「確認休市」，下一次收盤掃描就會自己核對`);
  }
  return p.expire === true && !u.expire ? ask(`原本已經滿 ${SW.maxDays} 天，這次的天數卻不到`) : null;
}
// 這一列能不能寫進持倉？回傳原因（空的 = 可以）。先全部檢查完才寫，任何一項不對，原本的持倉資料一個字都不動
function badRow(u, p, day) {
  const pos = k => Number.isFinite(u[k]) && u[k] > 0, int = (k, a) => Number.isInteger(u[k]) && u[k] >= a, yes = k => typeof u[k] === 'boolean';
  if (u.code !== p.code) return '代號跟持倉不一樣';
  if (!['stop', 'initStop', 'last', 'hiClose', 'adj', 'sf', 'A'].every(pos) || u.adj > 100 || u.adj < 0.01) return '停損線、收盤價或換算比例不完整';
  if (!int('days', 1) || !int('skip', 0) || !int('unk', 0) || !['broke', 'expire', 'expireTomorrow', 'zero'].every(yes) || !(Number.isFinite(u.pnlPct) && u.pnlPct > -100)) return '天數或狀態不完整';
  if (u.day !== day || !realDay(p.date) || p.date > day || u.days + u.skip > dayGap(p.date, day) + 1) return '日期跟天數對不起來';
  if (u.expire !== (u.days >= SW.maxDays) || u.expireTomorrow !== (u.days === SW.maxDays - 1)) return `天數跟「滿 ${SW.maxDays} 天」對不起來`;
  if (u.stop < u.initStop || (!u.zero && u.last > u.hiClose + 0.011)) return '停損線或最高收盤價對不起來';
  if (!u.zero && u.broke !== (u.last < u.stop)) return '收盤價跟「跌破停損」對不起來';
  if (u.broke ? !(realDay(u.brokeOn) && u.brokeOn >= p.date && u.brokeOn <= day) : u.brokeOn != null) return '跌破的日期對不起來';
  if (u.trailOn !== undefined && !yes('trailOn')) return '天數或狀態不完整';
  return '';
}
// 跟原本的持倉、停牌名單對不對得起來（u 已經換算好、badRow 也過了）。停損線只升不降、舊的跌破不能無故消失、沒有成交就沒有新的跌破
function badPast(u, p, day, H, seen) {
  const no = haltNow(u, p, day, H);
  if (no) return no;
  if (u.halts !== undefined && !trueHalts(u, p, day, H)) return '停牌日期沒有證據，或跟成交對不起來';
  const HA = haltDays(u, p, day, H);
  const k = u.adj / (p.adj || 1), was = (p.stop || 0) * k, kept = p.broke === true ? p.brokeOn || p.lastDate : '', known = lastTrade(p);
  if (u.stop < was - (Math.abs(k - 1) < 1e-9 ? 1e-9 : was * 1e-5)) return `停損線比原本的 ${px(was)} 低`;
  if (u.broke && (offDay(u.brokeOn) || HA.includes(u.brokeOn))) return '跌破的那天是週末或停牌，不可能有收盤價';
  const cnt = logBad(u, p, day, HA);
  if (cnt) return cnt;
  if (!u.zero) {
    if ((u.lt !== undefined && u.lt !== day) || (u.lp !== undefined && u.lp !== u.last)) return '最後成交日跟今天的成交對不起來';
    return u.broke && u.brokeOn !== (kept || day) ? '跌破的日期跟原本的紀錄不一樣' : '';
  }
  // 整天零成交：沒有新的收盤價，不會有「今天跌破」
  if (known === day) return '今天已經有成交的紀錄，這次卻說零成交';
  const told = u.lt !== undefined || u.lp !== undefined;
  if (told && !(realDay(u.lt) && u.lt < day && posNum(u.lp) && u.lt >= known)) return '最後一次成交的日期或價格對不起來';
  if (told && (offDay(u.lt) || HA.includes(u.lt))) return '最後一次成交的那天是週末或停牌，不可能有成交';
  // 已經知道那天收多少：換算成現在的價格要一樣，不能悄悄換掉
  const lp0 = p.lt ? p.lp : p.last;
  if (told && known && u.lt === known && posNum(lp0) && Math.abs(u.lp - lp0 * k) > 0.011 + lp0 * k * 2e-5) return `${known} 的收盤價原本是 ${px(lp0 * k)}，這次卻說 ${px(u.lp)}`;
  if (told && u.lt > known && u.lt >= p.date) {      // 晚報的歷史成交（例如那天掃描沒有跑）：要有那天的日期和收盤價，跌破也算那一天的
    // 會新增或解除歷史的跌破，所以整段逐日紀錄要先通過跟天數同一套核對（總數、前後成交、每一天的開市依據），少一項就整列先核對，不變成賣出提醒
    const w = dayWait(u, p, day, HA, seen);
    if (w) return `最後一次成交是補報的，逐日紀錄還不能用：${w.why}`;
    if (u.broke !== (u.lp < u.stop)) return '最後一次成交的收盤價跟「跌破停損」對不起來';
    return u.broke && u.brokeOn !== (kept || u.lt) ? '跌破的日期跟最後一次成交對不起來' : '';
  }
  if (u.broke !== !!kept || (kept && u.brokeOn !== kept)) return kept ? '今天沒有成交，原本的跌破提醒不能取消或改日期' : '今天沒有成交，不會有新的跌破';
  return p.last > 0 && p.adj && Math.abs(k - 1) < 1e-9 && Math.abs(u.last - p.last) > 0.011 ? '今天沒有成交，收盤價卻變了' : '';
}
// 驗過的停牌日：原本記的加這次送來的。今天那天只認最新的官方名單，名單更正過就拿掉
const haltDays = (u, p, day, H) => [...new Set([...(p.halts || []), ...(u.halts || [])])].filter(d => d >= p.date && (d !== day || onHalt(p, H))).sort().slice(-60);
// 採用一組天數（掃描核對過的，或你在網頁上確認的），待核一起拿掉
function useDays(p, x) {
  Object.assign(p, { days: x.days, skip: x.skip, unk: x.unk, dl: x.dl, expire: x.days >= SW.maxDays, expireTomorrow: x.days === SW.maxDays - 1 });
  for (const k of ['dchk', 'dayOn', 'dprop', 'dwas']) delete p[k];
}
function applyScan(s, scan, upd, posRead, exr, H, seen) {
  const done = Object.assign([], { wait: [] }), ids = (upd || []).map(u => u && u.id);
  // 待核對：restored（還原後）只有「讀過還原後的持倉、算成功」才能解除，其他情況都保留
  const mt = madeAt(scan.made), okDay = mt <= Date.now() + 60000 && doneDay(mt) === doneDay(Date.now()) ? doneDay(mt) : null;
  const hold = (p, chk, err) => { if (p.chk !== 'restored') { p.chk = chk; p.err = err; } };
  for (const p of s.positions) {      // 這次掃描沒有回報的持倉：標出來，不要讓舊的停損線看起來像今天的
    if (!(upd || []).some(u => u.id === p.id) && (posRead === false || (p.lastDate && p.lastDate < scan.date))) hold(p, 'stale', posRead === false ? `${scan.date} 的收盤掃描讀不到持倉，停損線沒有更新` : `${scan.date} 的收盤掃描沒有更新到這檔`);
  }
  for (const row of upd || []) {
    let u = row;
    const p = u && s.positions.find(x => x.id === u.id);
    if (!p) continue;
    const odd = why => { if (!swingChk(p)) hold(p, 'data', `這次算出來的資料不能用（${why}），停損線沒有更新`); };      // 原本就有的警告留著，不換成別的
    if (ids.filter(x => x === u.id).length > 1) { odd('同一筆送來兩次'); continue; }
    if (posRead === false) { hold(p, 'stale', `${scan.date} 的收盤掃描讀不到持倉，停損線沒有更新`); continue; }
    const mine = u.pv === posVer(p), halts = mine && trueHalts(u, p, scan.date, H) ? [...new Set([...(p.halts || []), ...u.halts])].filter(d => d >= p.date).sort().slice(-60) : null;      // 驗過的官方停牌日，之後重算天數要用。沒有證據的一筆都不收
    if (u.err) {
      const legal = p.chk !== 'restored' && mine && legalChk(u, p, scan.date, H);
      const vague = u.chk === 'halt' && !legal;      // 說停牌、卻沒有最新的官方名單可以證明：不寫成「已經停牌」
      hold(p, vague ? 'data' : ['split', 'jump', 'halt', 'data', 'stale'].includes(u.chk) ? u.chk : 'data', vague ? '掃描說今天停牌，但沒有最新的官方停牌名單可以確認，停損線沒有更新' : String(u.err).slice(0, 200));
      if (halts && (u.chk !== 'halt' || legal)) p.halts = halts;
      if (legal) done.push(u.id);
      continue;
    }   // 舊的跌破、到期紀錄留著，畫面和推播以「先核對」優先
    if (!mine) { hold(p, 'stale', u.pv ? '掃描途中這檔的紀錄改過，停損線等下一次掃描重算' : '這次算出來的資料沒有寫是照哪一版持倉算的，停損線沒有更新'); continue; }
    if (u.lastDate !== scan.date) { hold(p, 'stale', u.lastDate ? `日線日期是 ${u.lastDate}，跟掃描日 ${scan.date} 不一樣，停損線沒有更新` : '日線沒有日期，停損線沒有更新'); continue; }
    // 先在副本上換算、檢查完（格式、日期、版本、原本的停損線、跌破紀錄），全部通過才一次寫進去。沒過的只標待核，原本的數字和提醒都不動
    const w0 = badRow(u, p, scan.date);
    if (w0) { odd(w0); continue; }
    // 盤中證交所已看到今天除權息，但 Yahoo 的還原價還沒更新（比例跟上次一樣）→ 這裡先換算，免得誤判跌破停損
    const x = exr && exr.day === scan.date && exr.ids[u.id];
    if (posNum(x) && x !== 1 && p.adj && Math.abs(u.adj / p.adj - 1) < 0.001 && p.lastDate < u.lastDate) {
      u = { ...u, adj: u.adj * x, stop: ceilTick(u.stop * x), initStop: ceilTick(u.initStop * x), hiClose: Math.max(Math.round(u.hiClose * x * 100) / 100, u.zero ? 0 : u.last), ...(u.zero && u.lp !== undefined ? { lp: Math.round(u.lp * x * 100) / 100 } : {}) };
      if (!u.zero) { u.broke = u.last < u.stop; delete u.brokeOn; if (u.broke) u.brokeOn = p.broke === true ? p.brokeOn || p.lastDate : scan.date; }
    }
    const wrong = badRow(u, p, scan.date) || badPast(u, p, scan.date, H, seen);
    if (wrong) { odd(wrong); continue; }
    // 已經在待核的，資料一定要是「最近一個已收完的交易日」才解除。整批停在前一天、休市或盤中算的都不算
    if (p.chk && scan.date !== okDay) { hold(p, p.chk, `這次掃描的資料只到 ${scan.date}，不能確認是最新的收盤，繼續待核（連假期間會多等幾天）`); continue; }
    // 原本正常的也一樣：帶來新的一天、卻不是最近收完的那天，不能寫成「明天要賣」。休市日重算同一天的不受影響
    if (!p.chk && !(p.lastDate >= scan.date) && scan.date !== lastDone(Date.now())) { hold(p, 'stale', `這次掃描的資料只到 ${scan.date}，不能確認是最新的收盤，停損線等下一次掃描重算`); continue; }
    // 同一天的資料重算：最近收完的那天可以更正。更早的（例如今天收盤後才送到昨天的）內容一樣就沒事，不一樣就先核對
    if (!p.chk && p.lastDate === scan.date && scan.date !== lastDone(Date.now())
      && [['last'], ['stop'], ['hiClose'], ['days'], ['adj', 1], ['sf', 1], ['skip', 0], ['unk', 0], ['expire', false], ['expireTomorrow', false], ['trailOn', false]].some(([k, d]) => (p[k] ?? d) !== (u[k] ?? d))) { hold(p, 'stale', `${scan.date} 的資料重算之後跟原本不一樣，也不是最近一次收盤，停損線等下一次掃描重算`); continue; }
    delete p.err; delete p.chk; delete p.rs;
    const HA = haltDays(u, p, scan.date, H), dq = dayWait(u, p, scan.date, HA, seen), on = daysOn(p);
    if (HA.length) p.halts = HA; else delete p.halts;
    // 最後一次成交是哪一天、收多少：今天有成交就是今天；沒有就用這次報來的，再沒有就留原本知道的
    const T = !u.zero ? { lt: scan.date, lp: u.last } : u.lt ? { lt: u.lt, lp: u.lp } : p.lt ? { lt: p.lt, lp: p.lp } : lastTrade(p) ? { lt: p.lastDate, lp: p.last } : {};
    Object.assign(p, { A: p.A || u.A, adj: u.adj, hiClose: u.hiClose, stop: u.stop, initStop: u.initStop, trailOn: u.trailOn, last: u.last, lastDate: u.lastDate, sf: u.sf, zero: u.zero, broke: u.broke, pnlPct: u.pnlPct, ...T });
    // 跌破是哪一天的收盤：還沒處理完的，一直寫原來那一天，不會變成今天新的跌破
    if (p.broke) p.brokeOn = u.brokeOn; else delete p.brokeOn;
    // 天數沒有依據：天數、到期、快到期的提醒都不動，不算「有算出來」。這次算出來的另外放（dprop），由你在波段帳頁看過再決定
    if (dq) { Object.assign(p, { dchk: dq.why, dayOn: on }); if (dq.prop) p.dprop = { ...dq.prop, v: crypto.randomUUID(), pv: posVer(p), b: baseOf(p), ev: seen.ev(p.date, scan.date) }; else delete p.dprop; done.wait.push(u.id); continue; }
    useDays(p, { ...u, dl: packLog(p.date, u.log, scan.date) });
    done.push(u.id);      // 真的寫進持倉、而且是照現在這個版本算的，才算「有算出來」
  }
  return done;
}
// 持有天數的寫法：確定有成交的、確認不算的、還不知道的、日曆天數，分開寫
//   ※ war.js 的 daysText 是同一套，改這裡要一起改
function daysText(p) {
  if (p.dchk) return `第 ${p.days || 1} 天${p.dayOn ? `（到 ${p.dayOn.slice(5).replace('-', '/')} 為止確認的）` : ''}，之後的天數待核`;
  const unk = p.unk || 0, no = Math.max(0, (p.skip || 0) - unk), cal = p.date && p.lastDate ? Math.round((Date.parse(p.lastDate) - Date.parse(p.date)) / 86400000) + 1 : 0;
  return `第 ${p.days} 天${no ? `，另有 ${no} 天停牌或沒成交，不算` : ''}${unk ? `，${unk} 天待核` : ''}${cal > 0 ? `，日曆 ${cal} 天` : ''}`;
}
// 收盤跌破的寫法。不是最近這一天才跌破的，寫出原本是哪一天
function brokeTxt(p) { const on = p.brokeOn && p.brokeOn !== p.lastDate; return `收盤跌破停損線 ${px(p.stop)}${on ? `（${p.brokeOn.slice(5).replace('-', '/')} 就跌破了，還沒處理${p.zero ? `；${p.lastDate.slice(5).replace('-', '/')} 整天沒有成交${p.lt && p.lp ? `，最後成交 ${p.lt.slice(5).replace('-', '/')} 收 ${px(p.lp)}` : ''}` : ''}）` : ''}`; }
function swingChk(p) { return p.chk || (/減資|分割/.test(p.err || '') ? 'split' : null); }
// 持有天數待核的：跟跌破、停損分開寫，不影響今天的收盤和停損
function waitLines(P) {
  const C = P.filter(p => p.dchk);
  return C.length ? ['', '🟡 持有天數待核（停損線照常，不是叫你賣）：', ...C.map(p => `・${p.name} ${p.code}：${waitText(p)}`), C.some(p => p.dprop) ? '請對照券商 App 的買進日，再到波段帳頁決定要不要採用這次的天數。' : '等下一次收盤掃描再核對一次。'] : [];
}
function swingChkLines(P) {
  const C = P.filter(swingChk);
  if (!C.length) return [];
  const L = ['', '🟡 先核對，不要直接照舊的停損線賣：'];
  for (const p of C) {
    L.push(`・${p.name} ${p.code}：${p.err}`);
    const d = ((p.broke && p.brokeOn) || p.lastDate || '').slice(5).replace('-', '/');
    if (p.broke) L.push(`　${d} 收 ${px(p.last)} 曾跌破當時的停損線 ${px(p.stop)}，這個提醒還沒處理`);
    else if (dueNow(p)) L.push(`　${d} 已經持有滿 ${SW.maxDays} 天，這個提醒還沒處理`);
    else if (p.chk !== 'halt' && !p.dchk && dayCount({ days: p.days, unk: (p.unk || 0) + 1 }, SW.maxDays)) L.push(`　天數待核：確定的是 ${p.days} 天，把還不能確認的算進去，可能已經滿 ${SW.maxDays} 天`);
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
    return (late ? histText : checkText)(`波段帳收盤整理 ${sc.date.slice(5).replace('-', '/')}`, [...at('收盤低於停損線', p => ok(p) && p.broke, v), ...at(`持有滿 ${SW.maxDays} 天`, p => ok(p) && !p.broke && dueNow(p), v),
      ...at(`快滿 ${SW.maxDays} 天`, p => ok(p) && !p.broke && !p.expire && !p.dchk && p.expireTomorrow, v), ...at('持有天數待核', p => ok(p) && p.dchk, p => `：${waitText(p)}`), ...at('停損線還不能用', swingChk, p => ` 資料日 ${p.lastDate || '不明'}`)], '波段帳頁');
  }
  const free = Math.max(0, SW.slots - P.length);
  const pct = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const allow = buyAllowed(env), md = sc.date.slice(5).replace('-', '/'), same = todayYmd(Date.now()) === sc.date, T = same ? '今天' : md, W = same ? '明天' : '下一個交易日';      // 過了半夜才送的，不能再寫「今天、明天」
  const L = [`📋【波段帳・收盤整理】${sc.date.slice(5).replace('-', '/')}`, ...runLine(sc, okNow(s))];
  if (!allow) L.push(`🚫 ${NO_BUY}`, `大盤 加權 ${px(m.close, true)}：日線${m.trend === 1 || sc.buyOk ? '多' : '空'}（只當觀察）`);
  else L.push(sc.buyOk && scanGaps(sc).length ? `大盤 加權 ${px(m.close, true)}：日線多，但名單不完整，今天先不買` : sc.buyOk ? `大盤 加權 ${px(m.close, true)}：日線多 ✅ 可以買` : `大盤 加權 ${px(m.close, true)}：日線空 ⛔ 先不買（只處理持股）\n日線收盤站上 ${px(m.upper, true)} 才轉多`);
  // 要賣的先講
  const out = P.filter(p => !swingChk(p) && (p.broke || dueNow(p))), sell = out.filter(p => !did.includes(p.id)), dup = out.filter(p => did.includes(p.id)), soon = P.filter(p => !swingChk(p) && !p.broke && !p.expire && !p.dchk && p.expireTomorrow);
  if (sell.length) {
    L.push('', `🔴 ${W}要賣・全部賣（09:00 前掛零股限價，參考${T}收盤）：`);
    for (const p of sell) L.push(`・${p.name} ${p.code} 收 ${px(p.last)}｜${p.broke ? brokeTxt(p) : `持有滿 ${SW.maxDays} 天`}｜${swingShares(p)}`);
  }
  if (dup.length) {
    L.push('', `🟠 ${T}盤中已經提醒過，先到券商 App 核對成交：`);
    for (const p of dup) L.push(`・${p.name} ${p.code} 收 ${px(p.last)}｜${p.broke ? brokeTxt(p) : `持有滿 ${SW.maxDays} 天`}`);
    L.push('已經成交的，到波段帳頁按「已賣」。還在等成交的單，不要重複掛。', `確定${T}沒有處理的，${W}開盤前的提醒會再列一次。`);
  }
  L.push(...swingChkLines(P));
  if (soon.length) { L.push('', '⏰ 下一個有成交的交易日滿 60 天（當天 13:20 前賣出）：'); for (const p of soon) L.push(`・${p.name} ${p.code}`); }
  const maybe = P.filter(p => !swingChk(p) && !p.broke && !p.expire && !p.dchk && dayCount(p, SW.maxDays) === 'maybe');
  if (maybe.length) { L.push('', `🟡 天數待核（可能已經滿 ${SW.maxDays} 天，先核對，不是叫你賣）：`); for (const p of maybe) L.push(`・${p.name} ${p.code}：${daysText(p)}`); }
  L.push(...waitLines(P));
  const gaps = scanGaps(sc);
  if (gaps.length) L.push('', `⚠️ 這次的名單不完整：${gaps.join('；')}。`, `${allow ? '所以今天不列買進名單，不要當成「沒有符合的股票」。' : '符合條件的檔數不能當成整個市場的結果。'}持倉的停損線是每檔分開算的，照常使用。`);
  // 買進名單
  const list = (sc.cands || []).filter(c => !P.some(p => p.code === c.code));
  if (allow && sc.buyOk && !gaps.length) {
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
      L.push(`・${p.name} ${p.code} 收 ${px(p.last)}（${pct(p.pnlPct || 0)}）停損 ${px(p.stop)}${p.trailOn ? '（移動停利）' : ''}・${daysText(p)}`);
    }
  }
  L.push('', '規則：只看收盤。收盤跌破停損線就賣；不分批、不設停利；日線翻空不賣。', DISCLAIMER);
  return L.join('\n');
}

// 盤中（每分鐘）：持倉接近停損線、13:20 預估收盤會跌破、滿 60 天
// 剛從停用恢復（安全退回版、維護模式、排程中斷）：停用之前沒送成功的全部作廢。每一步都可以重做，做完才刪記號
//   還沒開始的（例如 08:00 恢復，08:35 的開盤前提醒還沒送過）不作廢，時間到照常送
async function resumeFromSafe(env, now) {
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
  const s = (await get('swing')) || {}, R = (await get('radar')) || {}, miss = ((await get('swingPush')) || {}).q === 0;
  for (const [k, id, had] of [['swingPush', s.scan && s.scan.date, true], ['fixPush', miss && s.scan && s.scan.okAt && s.scan.date, true], ['runPush', today, false], ['radarPush', R.cur && R.cur.date + ':' + R.cur.mode, true], ['morningPush', today, false]]) {
    const r = await get(k), same = r && r.id === id;
    if (id && (same ? r.status !== 'sent' : had)) await put(k, same ? voidTry(r, now) : { tries: 0, first: now, at: now, id, status: 'void', voidAt: now });
  }
  await put('beat', { at: now });
  // 真正放行的那一步：先把同一個 key 的間隔等完，再看一次有沒有舊的救回紀錄，沒有才刪記號
  await pace('safeMode');
  if (markOf(await env.KV.get('safeMode')).why === 'rescue' || await rescueLeft(env)) throw new Error('發現舊的救回紀錄，先不恢復');
  await env.KV.delete('safeMode');
}
async function resumeNotice(env, now) {
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID) return;
  const r = await env.KV.get('resume', 'json');
  if (!r || now - r.at > 3600000) return;
  await pushReport(env, 'resumePush', String(r.at), async () => {
    const P = ((await env.KV.get('swing', 'json')) || {}).positions || [], bad = P.filter(p => swingChk(p) || p.broke || p.dchk || p.expire);
    const why = p => (swingChk(p) ? '停損線還不能用' : p.broke ? `${fmt(Date.parse(p.brokeOn || p.lastDate))} 收 ${px(p.last)}，低於停損線 ${px(p.stop)}` : p.dchk ? '持有天數待核' : `持有滿 ${SW.maxDays} 天`);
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
  const sellNow = () => (s.positions || []).filter(x => !swingChk(x) && (x.broke || dueNow(x)));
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
  const sell = sellNow(), chk = [...swingChkLines(P), ...waitLines(P)];
  const free = Math.max(0, SW.slots - P.length);
  const list = buyAllowed(env) && sc.buyOk && !scanGaps(sc).length ? (sc.cands || []).filter(c => !P.some(x => x.code === c.code)).slice(0, free) : [];
  if (!sell.length && !list.length && !chk.length) return;
  const L = ['⏰【波段帳・開盤前掛單】09:00 第一次撮合（零股限價）'];
  if (sell.length) { L.push('', '🔴 賣出（全部賣，不分批）：'); for (const x of sell) L.push(`・${x.name} ${x.code} ${swingShares(x)}｜${x.broke ? (x.brokeOn && x.brokeOn !== x.lastDate ? brokeTxt(x) : `昨收 ${px(x.last)} 跌破停損線 ${px(x.stop)}`) : '滿 60 天'}｜限價可掛昨收 ${px(x.last)}`); L.push('昨天已經成交，或已經掛好預約單的，不要再掛一次；成交的請到波段帳頁按「已賣」。'); }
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
async function yahooPrev(now) {
  const today = todayYmd(now);
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=1mo', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    const ts = (await r.json()).chart.result[0].timestamp.map(x => todayYmd(x * 1000)).filter(d => d < today);
    return ts.length ? ts[ts.length - 1] : null;
  } catch (e) { console.log('查不到上一個交易日', errKind(e)); return null; }
}
async function prevTradeDay(now) { return (await yahooPrev(now)) || lastWeekday(now); }

// 收盤名單保險：GitHub 的排程常常晚好幾個小時（2026-12-21 14:45 的掃描到 16:15 都沒跑）。
// 主要觸發在 closeRun（14:40）。15:20 還沒收到今天的名單 → 有 GH_TOKEN 就請 GitHub 立刻補跑掃描；沒有就推播提醒你手動按 Run workflow。
// 17:30 還是沒有 → 再提醒一次（補跑也失敗的時候）。每天每段只做一次（KV 'swingKick'）。
const SWING_WORKFLOW = 'mangson09/stock-war-room/actions/workflows/swing-scan.yml';
// 請 GitHub 立刻跑收盤掃描。by = worker 會讓掃描先看「今天有沒有合格的結果」，有就直接結束，不會重算
async function askScan(env) {
  const post = inputs => fetch(`https://api.github.com/repos/${SWING_WORKFLOW}/dispatches`, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'war-room-worker', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', ...(inputs ? { inputs } : {}) }),
  });
  try {
    let r = await post({ by: 'worker' });
    if (r.status === 422) r = await post();      // GitHub 上還是舊的掃描設定，不認得 by
    return { ok: r.status === 204, why: r.status === 204 ? '' : 'GitHub 回覆 HTTP ' + r.status };
  } catch (e) { return { ok: false, why: 'GitHub 連不上' }; }
}
// ── 收盤掃描的主要觸發（第三批 A2）──
// 14:40 由 Worker 主動請 GitHub 掃描，15:00 還沒有合格的結果再請一次。GitHub 自己的排程（14:45、15:10、15:50）和 15:20 的補跑都是備援
//   只有缺資料的結果時，15:25 再試一次；到 16:20 還是沒有合格的，最後再試一次（交易所當天的清單有時比較晚才公布）
// 15:15 前一定要有明確的通知：收盤整理，或延遲的警告。15:10 平台還沒有接受過任何一則就發警告，沒送成功 15:14 再試一次
//   KV runs = { L: [{ d 哪一天, ask: { 時段: [試幾次, 成功時間] }, day 'open' 有開盤證據／'unk' 不能確認, calc 合格的結果算好存好的時間,
//     ok 平台接受「合格」那一版的時間、okv 是哪一版, told 平台接受第一則明確通知的時間、kind 那一則是 ok／miss／warn, miss 缺幾項, fixed 後來才證明有開盤的紀錄 }] }，留最近 40 筆；更早的只留「有開市、又有休市紀錄」的，不然以後只會看到休市那一半
//   ok 和 told 是兩個成績，分開算（states.js 的 runScore）。算好、存好、送出中、不知道有沒有送到，都不算
const ASK_AT = { main: [880, 890], again: [900, 907], more: [925, 935], last: [980, 990] };
async function closeRun(env, now, J = NOJ) {
  const T = twParts(now), today = todayYmd(now);
  if (!env.KV || T.dow < 1 || T.dow > 5 || T.min < 880 || (T.min >= 920 && T.min % 5)) return;
  const text = await env.KV.get('runs'), old = (() => { try { return JSON.parse(text); } catch (e) { return undefined; } })(), sick = text != null && !runsFine(old);
  // 觸發紀錄壞掉：原樣另存一份（只留第一份），重新開始記，壞掉那份裡的日子都不當成開市依據。另存不成就不改
  if (sick) { J.fail(); console.log('觸發紀錄的內容壞掉，原樣留在 runsSick'); if (await env.KV.get('runsSick') == null) await putKV(env, 'runsSick', text); }
  const mine = sick && old && Array.isArray(old.L) ? old.L.find(x => x && x.d === today) : null;      // 今天已經叫過幾次掃描要接著算，不然會重複叫
  const rows = sick ? (mine ? [{ ...mine, day: 'unk', ask: mine.ask && typeof mine.ask === 'object' ? mine.ask : {} }] : []) : old ? old.L : [], L = rows.filter(x => x.d !== today).map(x => ({ ...x })), r = { d: today, day: 'unk', ask: {}, ...(rows.find(x => x.d === today) || {}) }, before = JSON.stringify(old);
  const save = async () => { const A = [...L, r], v = JSON.stringify({ L: A.filter((x, i) => i >= A.length - 40 || (x.day === 'open' && (R.bad || x.d in offs))) }); if (v !== before) await putKV(env, 'runs', v); };
  try { await healScan(env, now); } catch (e) { J.fail(); console.log('合格的結果補不回去，下次再試', errKind(e)); }
  let { s, base, lost } = await swingLoad(env); const R = await readRuns(env), offs = R.o || {}, man = offFine(today, offs[today]) && isOff(offs[today]) ? offOf(offs[today]).at : 0;
  // 今天已經合格，某一天的休市紀錄才壞掉：有跨到那天的持倉先待核，合格不再算
  const open = new Set((R.L || []).filter(x => x.day === 'open').map(x => x.d));
  if (!lost && okNow(s) && (R.odd || []).filter(d => d < today && !open.has(d)).reduce((n, d) => n + dayMoved(s, d, 'odd', now).hit, 0)) {
    J.fail();
    try { await swingSave(env, s, base); } catch (e) { console.log('待核沒有存進去，下次再試', errKind(e)); }
    ({ s, base, lost } = await swingLoad(env));
  }
  const sc = s.scan && s.scan.date === today ? s.scan : null;
  if (r.day !== 'open' && (sc || await seenOpen(env, now))) r.day = 'open';
  // 人工確認過休市、但還沒有開盤證據：要跳過任何一次掃描或警告之前，先查兩個來源。查到有開盤就以證據為準，並留下更正紀錄
  const asks = Object.values(ASK_AT).some(([a, z]) => T.min >= a && T.min < z) || (T.min >= 910 && T.min < 920);
  if (man && r.day !== 'open' && asks && (await openToday(env, now)) === 'open') { r.day = 'open'; await markOpen(env, now); }
  if (man && r.day === 'open' && !r.over) r.over = { at: now, man };
  // 以前不能確認的日子，後來看到那天的收盤結果或日線 → 改成有開盤，並留下是什麼時候、憑什麼改的。當時有沒有警告、幾點送到，都不動
  const doubt = L.filter(x => x.day !== 'open' && now - Date.parse(x.d) < 8 * 86400000);
  if (doubt.length) {
    const Y = T.min === 880 ? await yahooDays(now) : [];
    for (const x of doubt) { const by = s.scan && s.scan.date === x.d ? 'scan' : Y.includes(x.d) ? 'daily' : ''; if (by) Object.assign(x, { day: 'open', fixed: { at: now, by } }); }
    // 今天的結果已經合格，才查到前幾天其實有開市：靠那天當休市算的天數一起待核
    if (!lost && sc && okNow(s) && doubt.filter(x => x.day === 'open').reduce((n, x) => n + dayMoved(s, x.d, 'open', now).hit, 0)) await swingSave(env, s, base).catch(e => { J.fail(); for (const x of doubt) if (x.day === 'open') { x.day = 'unk'; delete x.fixed; } console.log('待核沒有存進去，下次再試', errKind(e)); });
  }
  if (T.min >= 910 && !sc && ((await env.KV.get('fmtBad', 'json')) || {}).day === today) r.old = 1; else delete r.old;
  if (sc) { if (okNow(s)) r.calc = sc.okAt; if (sc.miss && sc.miss.length) r.miss = sc.miss.length; else delete r.miss; }
  const push = await env.KV.get('swingPush', 'json'), fix = await env.KV.get('fixPush', 'json');
  const cut = Math.max(r.cut || 0, cutAt(offs, today), sc && s.undo > 0 ? s.undo : 0); if (r.ok <= cut) { r.cut = cut; r.okWas = r.okWas || r.ok; delete r.ok; delete r.okv; }      // 依據改過之前送到的，不再算合格
  const got = p => p && String(p.id).slice(0, 10) === today && p.status === 'sent' && p.okAt > 0 && !p.late;
  const tell = (at, kind) => { if (!(r.told <= at)) { r.told = at; r.kind = kind; } };
  const count = async () => {
    for (const p of [push, fix]) if (got(p) && !p.extra && p.ver) { if (p.q === 1 && p.okAt > cut && !(r.ok <= p.okAt)) { r.ok = p.okAt; r.okv = p.ver; } tell(p.okAt, p.q === 1 ? 'ok' : 'miss'); }      // extra = 不知道有沒有送到之後補的核對文字，不是完整的結果
    const p = await env.KV.get('runPush', 'json'); if (got(p)) { r.warn = 1; tell(p.okAt, 'warn'); }
  };
  await count();
  // 主動請 GitHub 掃描：先記再叫，叫成功就不再叫；明確沒叫成的，同一個時段最多試 3 次
  const slot = Object.keys(ASK_AT).find(k => T.min >= ASK_AT[k][0] && T.min < ASK_AT[k][1]);
  if (slot && !env.GH_TOKEN) J.fail();
  if (slot && env.GH_TOKEN && !lost && !(sc && okNow(s)) && !(man && r.day !== 'open') && (slot !== 'more' || sc)) {
    const [n, done] = r.ask[slot] || [0, 0];
    if (!done && n < 3) {
      r.ask[slot] = [n + 1, 0]; await save();
      const a = await askScan(env);
      if (a.ok) { r.ask[slot] = [n + 1, now]; delete r.why; J.ok(); } else { r.why = a.why; J.fail(); }
    }
  }
  // 15:10～15:19 平台還沒有接受過任何一則明確的通知：發警告（15:20 之後由補跑檢查接手）。結果剛存好、正在送的，等一下再看
  //   行情來源都停在以前的日子 = 不能確認，照樣警告。只有你人工確認過休市、又沒有開盤證據的才不發
  const busy = sc && push && push.id === today && push.status === 'sending' && now - push.at < 2 * 60000 && T.min < 914;
  if (T.min >= 910 && T.min < 920 && !r.told && !busy) {
    if (r.day !== 'open' && (await openToday(env, now)) === 'open') r.day = 'open';
    if (!(man && r.day !== 'open') && env.BOT_TOKEN && env.CHAT_ID) {
      const a = await pushReport(env, 'runPush', today, () => runText(env, now, r, s, lost, sc, push), { until: dayStart(now) + 920 * 60000 });
      if (a.sent) J.ok(); else if (a.error) J.fail();
      await count();
    }
  }
  await save();
}
// Yahoo 日線上真的有收盤價的日子（最近 5 天）。只能證明「有開盤」，沒有列出來不代表休市
async function yahooDays(now) {
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=5d', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    const x = (((await r.json()).chart || {}).result || [])[0] || {}, c = (((x.indicators || {}).quote || [])[0] || {}).close || [];
    return (x.timestamp || []).filter((t, i) => c[i] > 0 && okTime(t * 1000, now)).map(t => todayYmd(t * 1000));
  } catch (e) { return []; }
}
const markOpen = async (env, now) => { if (!(await seenOpen(env, now))) await putKV(env, 'mkt', JSON.stringify({ day: todayYmd(now), open: true })).catch(e => console.log('開盤紀錄寫不進去', errKind(e))); };
// 今天有沒有開盤：'open' 有、'old' 兩個來源都正常回覆但只有以前的、'?' 不能確認
async function openToday(env, now) {
  if (await seenOpen(env, now)) return 'open';
  const y = await yahooOpen(now);
  if (y === 'today') return 'open';
  let t = null;
  try {
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' }, signal: AbortSignal.timeout(8000) });
    t = tradeAt((((await r.json()).msgArray) || []).find(m => m.c === 't00') || {});
  } catch (e) { /* 查不到 = 不知道 */ }
  if (t && dayStart(t) === dayStart(now)) return 'open';
  return y === 'old' && t && dayStart(t) < dayStart(now) ? 'old' : '?';
}
function runText(env, now, r, s, lost, sc, push) {
  const n = Object.values(r.ask).filter(x => x[1]).length, hm = new Date(now + 8 * 3600000).toISOString().slice(11, 16), md = r.d.slice(5).replace('-', '/');
  const p = push && push.id === r.d ? push : null, unsure = p && (p.unsure || p.status === 'unknown' || p.status === 'sending');
  const why = lost ? lost.note : r.old && !sc ? '掃描程式和 Worker 的版本對不上，送來的結果沒有收。兩邊要更新到同一版。' : sc ? `結果已經存好${sc.miss && sc.miss.length ? `（缺資料：${sc.miss.join('、')}）` : ''}，但${p && p.status === 'void' ? '那是停用之前算的，收盤報告已經作廢，不會補送' : unsure ? '不確定收盤報告有沒有送到，可能已經收到，也可能沒有' : '收盤報告沒有送成功'}。請直接看波段帳頁。` : !env.GH_TOKEN ? 'Worker 沒有設定 GH_TOKEN，不能主動叫 GitHub 掃描，只能等 GitHub 自己的排程。' : r.why ? `請 GitHub 掃描沒有成功（${r.why}）。` : n ? `已經請 GitHub 掃描 ${n} 次，還沒有送回結果。` : '今天還沒有叫過 GitHub 掃描。';
  return [`⚠️【波段帳・收盤結果：延遲】到 ${hm} ${sc ? `還沒有確認送到今天（${md}）的收盤報告。` : `還沒有今天（${md}）的收盤掃描結果。`}`, '・' + why, ...(r.day !== 'open' ? ['・' + MAYBE_HOLIDAY, '・如果今天真的休市，可以到首頁的系統狀態按「確認休市」。'] : []),
    '', `沒有收到結果，不代表沒有要賣的。${s.positions.length && !sc ? '持倉的停損線還是上一次算的，請到券商 App 對照收盤價。' : ''}`, sc ? (p && (p.status === 'void' || p.status === 'stop') ? '' : '收盤報告會自動再試，試到上限為止。') : '結果到了會自動送出收盤報告。要自己跑：https://github.com/' + SWING_WORKFLOW + ' → Run workflow。', DISCLAIMER].join('\n');
}
async function swingKick(env, now, J = NOJ) {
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
  const { ok, why } = stage === 'kick' && env.GH_TOKEN ? await askScan(env) : { ok: false, why: '' };
  if (stage === 'kick' && env.GH_TOKEN) { if (ok) J.ok(); else J.fail(); }
  if (!env.BOT_TOKEN || !env.CHAT_ID) return;
  if (maybeOff && ok) return;
  const told = (await env.KV.get('runPush', 'json')) || {};
  if (stage === 'kick' && told.id === today && told.status !== 'failed') return;      // 15:10 已經講過結果還沒到，不用再講一次（補跑照做）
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
async function radarKick(env, now, J = NOJ) {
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
    if (ok) J.ok(); else J.fail();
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
  // 讀不到就說不知道，不能說「還沒存過」。整份看得懂、只是有一列不合格的，照樣給你看，也可以重新存一份換掉
  const cur = await readPart(env, 'orders'), lost = !!cur.why && cur.why !== 'row', note = lost ? lostNote({ orders: cur.why }) : '';
  if (request.method === 'GET') return lost ? res({ error: note, unknown: { orders: cur.why } }, lostCode({ orders: cur.why })) : res({ ...cur.data, ...(await needOf(env, cur.data)) });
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
  if (lost) return res({ error: '沒有存。' + note, unknown: { orders: cur.why } }, lostCode({ orders: cur.why }));
  // 清空要先看過現在的表：網頁會帶 base = 畫面上那份表的存檔時間，對不上就不清
  if (!rows.length && cur.data.rows.length && b.base !== (cur.data.set || '')) return res({ error: `沒有存。現在的表有 ${cur.data.rows.length} 檔，你的畫面還沒讀到這一份，不能清空。請重新整理，看到目前的表再清`, changed: true }, 409);
  const set = new Date(Date.now()).toISOString(), ok = await convOk(env, b.conv, rows, cur.data, set);
  if (ok.error) return res({ error: ok.error, conv: true }, 409);
  const o = { date: b.date || todayYmd(Date.now()), set, rows, ...(Object.keys(ok).length ? { ok } : {}) };
  await putKV(env, 'orders', JSON.stringify(o));
  return res({ ...o, ...(await needOf(env, o)) });
}
// 參考價變動要人確認的清單，跟表一起回給處理帳頁。讀不到就說讀不到，不能當成沒有
async function needOf(env, o) {
  let R;
  try { R = await env.KV.get('ref', 'json') || {}; } catch (e) { return { needLost: true }; }
  const need = (o.rows || []).filter(r => (R.ev || {})[r.code]).map(r => ({ r, e: R.ev[r.code], k: (o.ok || {})[r.code] })).filter(({ e, k }) => !(k && k.set === o.set && k.d === e.d && k.ref === e.ref))
    .map(({ r, e }) => ({ code: r.code, name: r.name, d: e.d, ref: e.ref, why: e.why, chg: e.chg, k: e.k }));
  return need.length ? { need } : {};
}
const FIELD = { b1: '第一批', b2: '第二批', keep: '保留線', stop: '停損' };
// 還留著變動之前的價位？（同一欄的數字跟那時候一模一樣；換算後剛好同一個跳動單位的不算）
const oldPrice = (r, e) => (e.chg ? Object.keys(FIELD).find(f => r[f] && (e.row || {})[f] === r[f] && !(e.k !== 1 && Math.abs(r[f] * (1 - e.k)) < tick(r[f]))) : null);
// 確認「已照參考價換算」：代號、哪一天、參考價要跟記錄的變動完全一樣，價位也不能還是變動之前的。確認只跟這一次存的表綁在一起
//   之後再存新的表：沒有把舊價位貼回來，就沿用同一個確認
async function convOk(env, conv, rows, old, set) {
  const list = conv == null ? [] : conv, ok = {}, prev = Object.entries(old.ok || {});
  if (!Array.isArray(list) || list.length > MAX_ROWS) return { error: '沒有存。參考價確認的格式不對' };
  if (!list.length && !prev.length) return ok;
  const ev = ((await env.KV.get('ref', 'json')) || {}).ev || {};
  for (const [code, k] of prev) { const r = rows.find(x => x.code === code), e = ev[code]; if (r && e && k.set === old.set && k.d === e.d && k.ref === e.ref && !oldPrice(r, e)) ok[code] = { d: e.d, ref: e.ref, set, at: k.at }; }
  for (const c of list) {
    const r = c && rows.find(x => x.code === c.code), e = r && ev[c.code];
    if (!e || c.d !== e.d || c.ref !== e.ref) return { error: '沒有存。參考價的紀錄已經變了，請按「重新讀取」，看過最新的參考價再確認' };
    const f = oldPrice(r, e);
    if (f) return { error: `沒有存。${r.name} ${r.code} 的${FIELD[f]}還是參考價變動之前的價位，請換算之後再確認` };
    ok[c.code] = { d: e.d, ref: e.ref, set, at: set };
  }
  return ok;
}

const MAX_ROWS = 20;
// ── 處理帳的參考價保護（減資、分割、除權息）──
// 掛單表和監控名單沒有存「上次收盤」，所以每天收盤後自己記一份（KV ref）：{ day, days: 最近看到開盤的日子, c: { 代號: { c 收盤價, d 哪一天, p 再前一次的 } } }
//   只記收盤那一次撮合的價格（closeOk），不看現在幾點。當天沒成交的，留著上一次的，隔天就會因為「不是上一個交易日的收盤」先核對
//   ev = 還沒確認的參考價變動：{ 代號: { d 哪一天, ref 那天的參考價, k 換算比例, chg 有沒有變動, why, row 那時候表上的價位 } }。隔天參考價正常了也不會自動消失，要在處理帳頁確認
// prev = 確定的上一個交易日（refRead 帶回來）：昨天那個平日有看到開盤就是它，不然問 Yahoo 加權指數；都不能確定就是空的，一律先核對
const lastWeekday = now => { let t = now - 86400000; while ([0, 6].includes(twParts(t).dow)) t -= 86400000; return todayYmd(t); };
async function refRead(env, now, ask = true) {      // ask = false：網頁來讀的，只看已經存好的，不連外、不寫入
  let R;
  try { const r = await env.KV.get('ref', 'json'); R = r && r.c && typeof r.c === 'object' ? { ...r } : { days: [], c: {} }; } catch (e) { R = { days: [], c: {}, lost: true }; }
  R.prev = await prevSure(env, now, R, ask).catch(e => { console.log('不能確定上一個交易日', errKind(e)); return ''; });
  R.gap = !!R.prev && R.prev !== lastWeekday(now);      // 昨天那個平日沒有看到開盤，只有 Yahoo 說不是交易日
  return R;
}
async function prevSure(env, now, R, ask) {
  const wd = lastWeekday(now), today = todayYmd(now);
  if ((R.days || []).includes(wd)) return wd;
  const c = await env.KV.get('prevDay', 'json');
  if (c && c.day === today && realDay(c.prev)) return c.prev;
  if (!ask) return '';
  const prev = await yahooPrev(now);
  if (prev) await putKV(env, 'prevDay', JSON.stringify({ day: today, prev }));
  return prev || '';
}
async function saveRef(env, now, J = NOJ) {
  const T = twParts(now), today = todayYmd(now);
  if (!env.KV || T.dow < 1 || T.dow > 5 || T.min < 816 || T.min >= 840) return;
  const R = await env.KV.get('ref', 'json') || { days: [], c: {} };      // 讀取出錯就丟出去，不能當成沒有紀錄蓋掉
  if (R.day === today && R.done) return;
  const o = await env.KV.get('orders', 'json'), inTable = tableRows(o && o.rows).map(r => r.code), codes = [...new Set([...inTable, ...watchStocks(env).map(s => s.code)])];
  if (!codes.length) return;
  const ex = ['tse_t00.tw', ...codes.flatMap(c => [`tse_${c}.tw`, `otc_${c}.tw`])].join('|');
  const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const c = Object.fromEntries(Object.entries(R.c || {}).filter(([k]) => codes.includes(k))), got = new Set(), rt = Math.max(now, Date.now());
  let open = false;
  for (const m of (await r.json()).msgArray || []) {
    const { t, z, fin } = factsOf(m, now);
    if (!t || dayStart(t) !== dayStart(now) || t > rt + AHEAD) continue;
    if (m.c === 't00') { open = true; continue; }
    if (fin) { const b = c[m.c] && c[m.c].d < today ? c[m.c] : (c[m.c] || {}).p; c[m.c] = { c: z, d: today, ...(b ? { p: { c: b.c, d: b.d } } : {}) }; got.add(m.c); }
  }
  if (!open && !got.size) return;      // 今天沒有看到開盤：不記
  const all = codes.every(k => got.has(k)), done = all || T.min >= 835, ev = Object.fromEntries(Object.entries(R.ev || {}).filter(([k]) => inTable.includes(k)));
  if (all) J.ok(); else if (done) J.fail();
  if (done || R.day !== today) await putKV(env, 'ref', JSON.stringify({ day: today, done, days: [...(R.days || []).filter(d => d < today), today].slice(-20), c, ev }));
}
// 這檔今天的價格能不能跟之前算好的價位直接比？why = 不能的原因（有原因就一律先核對，不給動作）
//   k = 換算比例（知道才有）、soft = 沒有比對的基準，不是看到變動，碰到價位時才需要講、keep = 要留到有人確認為止、chg = 真的看到參考價變動
//   x = { code, b1, b2, keep, stop, ok }，ok = 處理帳頁確認過的紀錄 { d 哪一天的變動, ref 那天的參考價 }
//   漲跌停範圍只能用來發現問題，不能證明沒有問題：表裡的價位都在範圍裡，一樣要有上一個交易日的收盤價和今天的參考價才算核對過
const outOf = (x, lv) => { const P = [x.b1, x.b2, x.stop].filter(Boolean); return (!!x.stop && P.every(p => p > lv.u)) || (!!(x.b1 || x.b2) && P.every(p => p < lv.w)); };
function refDoubt(x, lv, R, today) {
  if (!lv || !lv.t) return { why: '', k: 1 };
  const c0 = (R.c || {})[x.code], c = c0 && c0.d >= today ? c0.p : c0, range = !!(lv.u && lv.w), md = d => d.slice(5).replace('-', '/');      // 今天的收盤已經記了，就跟再前一次的比
  const okd = (d, ref) => !!(x.ok && x.ok.d === d && x.ok.ref === ref), E = (R.ev || {})[x.code];
  if (c && c.d < today) {
    const p = { adj: 1, last: c.c, lastDate: c.d, stop: 1 }, h = swingDoubt(p, { ...lv, z: 1, traded: true }, today, R.prev).hard.find(q => q[0] === 'ref');
    if (h) return lv.y && okd(today, lv.y) ? { why: '', k: 1 } : { why: h[1], k: 1, keep: true, chg: true };
    const k = exRatio(p, lv, today, R.prev);
    if (k !== 1) return okd(today, lv.y) ? { why: '', k: 1 } : { why: `今天參考價比 ${md(c.d)} 收盤 ${px(c.c)} 低 ${((1 - k) * 100).toFixed(1)}%，可能是除權息，之前算好的價位還沒換算。`, k, keep: true, chg: true };
  }
  // 沒有事情發生的話，今天的參考價就是上次收盤價，一毛都不會差
  if (c && c.d < today && lv.y && lv.y !== c.c && !okd(today, lv.y)) return { why: `今天參考價 ${px(lv.y)} 跟 ${md(c.d)} 收盤 ${px(c.c)} 不一樣，可能是除權息，也可能中間有一天沒記到。`, k: c.d === R.prev && lv.y < c.c ? lv.y / c.c : 1, keep: true, chg: true };
  if (!lv.y) return { why: '今天查不到參考價，不能確認有沒有減資、分割或除權息。', k: 1, soft: true };
  if (okd(today, lv.y)) return { why: '', k: 1 };
  if (range && outOf(x, lv) && !(c && c.d < today && c.d === R.prev)) return { why: `掛單表的價位全部不在今天漲跌停 ${px(lv.w)}～${px(lv.u)} 的範圍裡，可能是減資、分割之前的價位，或表太舊。`, k: 1, keep: true };
  if (R.lost) return { why: '現在讀不到上次的收盤價紀錄，不能確認有沒有減資、分割或除權息。', k: 1, soft: true };
  if (!c || !(c.d < today)) return { why: '沒有上一個交易日的收盤價紀錄，不能確認有沒有減資、分割或除權息。', k: 1, soft: true, keep: true };
  if (!R.prev) return { why: '不能確定上一個交易日是哪一天，沒有可靠的收盤價可以比對參考價。', k: 1, soft: true };
  if (c.d !== R.prev) return { why: `最近一次收盤價紀錄是 ${md(c.d)}，不是上一個交易日 ${md(R.prev)}，中間可能有減資、分割或除權息。`, k: 1, soft: true, keep: true };
  // 前幾天看到的變動，表還沒確認過：不會因為今天參考價正常就放行
  if (x.table && E && E.d < today && !okd(E.d, E.ref)) return { why: `${md(E.d)} 的參考價變動還沒確認：${E.why}`, k: 1, soft: !E.chg };
  return { why: '', k: 1 };
}
// 掛單表的列 → 核對用（帶上這一版表的確認紀錄。確認只對那一次存的表有效）
const refRow = (r, o) => { const k = (o.ok || {})[r.code]; return { ...r, table: true, ok: k && k.set === o.set ? k : null }; };
// 把今天看到、要有人確認的變動記進 KV ref 的 ev（一檔一天一次）
async function saveEvents(env, today, rows, live, D) {
  const add = rows.filter(r => D.has(r.code) && D.get(r.code).keep && live[r.code] && live[r.code].y);
  if (!add.length) return;
  const R = await env.KV.get('ref', 'json') || { days: [], c: {} }, ev = { ...(R.ev || {}) };
  let n = 0;
  for (const r of add) {
    const d = D.get(r.code), e = ev[r.code], y = live[r.code].y;
    if (e && e.d === today && e.ref === y && (e.chg || !d.chg)) continue;
    ev[r.code] = { d: today, ref: y, k: d.k, chg: !!d.chg, why: d.why, row: Object.fromEntries(['b1', 'b2', 'keep', 'stop'].map(k => [k, r[k] || null])) }; n++;
  }
  if (n) await putKV(env, 'ref', JSON.stringify({ ...R, days: R.days || [], c: R.c || {}, ev }));
}
// 官方停牌名單：證交所「暫停交易證券」，平日 08:40 起抓，抓到為止（每 10 分鐘試一次），存在 KV halts
//   只有上市。上櫃還沒有確認過的官方來源，所以上櫃停牌一律當成「缺行情、待核」，不會寫成停牌
const twDate = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 7 ? `${+d.slice(0, 3) + 1911}-${d.slice(3, 5)}-${d.slice(5)}` : d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : ''; };
function haltCodes(rows, today) {
  return rows.filter(r => {
    const a = twDate(r.TradingHaltDate), b = twDate(r.TradingResumptionDate), hm = String(r.TradingHaltTime || '').replace(/\D/g, '').padStart(4, '0').slice(0, 4);
    // 今天才開始、而且是開盤後才停的，早上可能成交過：不算整天停牌
    return /^\d{4,6}[A-Z]?$/.test(r.Code || '') && realDay(a) && a <= today && (a < today || hm <= '0900') && (!b ? !String(r.TradingResumptionDate || '').trim() : realDay(b) && b > today);
  }).map(r => r.Code);
}
async function haltFetch(env, now, J = NOJ) {
  const T = twParts(now), today = todayYmd(now);
  if (!env.KV || T.dow < 1 || T.dow > 5 || T.min < 520 || T.min >= CLOSE_MIN || T.min % 10) return;
  if (((await env.KV.get('halts', 'json')) || {}).day === today) return;
  const r = await fetch('https://openapi.twse.com.tw/v1/exchangeReport/TWTAWU', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  const L = r.ok ? await r.json() : null;
  if (!Array.isArray(L) || L.some(x => !x || !('TradingHaltDate' in x))) throw new Error('停牌名單' + (r.ok ? '格式不對' : ' HTTP ' + r.status));
  await putKV(env, 'halts', JSON.stringify({ day: today, tse: haltCodes(L, today) }));
  J.ok();
}
// 某一天的停牌名單；沒有抓到那天的就是 null（不知道），不是空的
async function haltList(env, day) { try { const h = await env.KV.get('halts', 'json'); return h && h.day === day && Array.isArray(h.tse) ? new Set(h.tse) : null; } catch (e) { return null; } }
async function haltSet(env, now) { try { const h = await env.KV.get('halts', 'json'); return new Set(h && h.day === todayYmd(now) ? h.tse : []); } catch (e) { return new Set(); } }
// 掛單表是哪一天的、過了幾天。日曆天數和真的有開盤的天數分開寫（長假時差很多）
function tableAge(o, R, today) {
  const n = Math.round((Date.parse(today) - Date.parse(o.date)) / 86400000), days = R.days || [], md = d => d.slice(5).replace('-', '/');
  return `${md(o.date)} 的表，到今天過了 ${n} 天${days.length && days[0] <= o.date ? `，中間有 ${days.filter(d => d > o.date && d < today).length} 天開盤` : ''}${days.length ? `（上一次看到開盤是 ${md(days.filter(d => d < today).pop() || days[days.length - 1])}）` : ''}`;
}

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
const min0 = now => twParts(now).min;
async function ordersWatch(env, now, J = NOJ) {
  const T = twParts(now);
  // 13:35 收盤後到 14:00：只在收盤總結還沒送成功時補送
  if (!env.KV || T.dow < 1 || T.dow > 5 || T.min < 540 || T.min >= 840) return;
  if (!env.BOT_TOKEN || !env.CHAT_ID) return J.fail();
  const o0 = await env.KV.get('orders', 'json'), o = o0 && { ...o0, rows: tableRows(o0.rows) };
  if (!o || !o.rows.length) return;
  const today = todayYmd(now), expired = (Date.parse(today) - Date.parse(o.date)) / 86400000 > ORDERS_MAX_AGE_DAYS;
  if ((expired && min0(now) >= CLOSE_MIN) || await frozen(env)) return;
  const min = T.min, fired = firedToday(await env.KV.get('ordersFired', 'json'), today), before = JSON.stringify(fired);
  if (min > 815 && fired.sum === today) return;
  // 上市、上櫃都問一次（不用記哪一檔在哪個市場；問錯的那邊不會回資料）
  //   多問一個加權指數（t00）：今天沒有大盤行情就是休市，不用吵你
  const ex = ['tse_t00.tw', ...o.rows.flatMap(r => [`tse_${r.code}.tw`, `otc_${r.code}.tw`])].join('|');
  let Q = [];
  try {
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
    Q = (await r.json()).msgArray || [];
    J.ok();
  } catch (e) { J.fail(); console.log('掛單表行情抓不到', errKind(e)); }
  const rt = Math.max(now, Date.now()), it = tradeAt(Q.find(m => m.c === 't00') || {});
  const live = {};
  for (const m of Q) {
    const { t, z, trd, fin } = factsOf(m, now);
    if (m.c === 't00' || !t || dayStart(t) !== dayStart(now) || t > rt + AHEAD) continue;      // 沒有時間、不是今天、時間在未來：當作沒有行情
    live[m.c] = { z, h: realPos(m.h), l: realPos(m.l), y: realPos(m.y), u: realPos(m.u), w: realPos(m.w), trd, fin, t };     // z 只放真的成交價；沒成交就是 null，不用買價、開盤價代替
  }
  // 今天有沒有看到有效的行情（時間是今天、不在未來）。沒有的話，不管是停在昨天、整批空的還是連不上，都照同一套判斷
  const fresh = Object.keys(live).length > 0 || (!!it && dayStart(it) === dayStart(now) && it <= rt + AHEAD), src = await sourceState(env, now, fresh);
  const toldNoq = [...Object.keys(fired), ...Object.keys((fired.tr && fired.tr.k) || {}).filter(k => maybeSent(fired.tr.k[k]))].some(k => k.startsWith('noq'));
  if (!fresh && src !== 'shut' && src !== 'wait') J.fail();
  if (!fresh && (src === 'shut' || src === 'wait' || (src === 'unknown' && min >= CLOSE_MIN && toldNoq))) return;      // 收盤後還是不知道有沒有開盤、已經待核過一次：不再發
  const msgs = [], fire = (k, text, m) => { if (fired[k] !== today) msgs.push([k, text, m]); };
  const tbl = `（${o.date.slice(5).replace('-', '/')} 的掛單表）`, closed = min >= 812, shut = min >= CLOSE_MIN;      // closed 13:32 後：今天收盤價；shut 13:30 後：不再發「現在掛單」
  const say = v => (v == null ? '現在沒有成交價' : `現價 ${px(v)}`);

  const R = await refRead(env, now), halts = await haltSet(env, now);
  // 過期的表：以前是安靜地不提醒，現在要講。只在看到今天有開盤時講，過期很久的只有星期一講
  //   價位不能再照做，但現在的成交價低於表上的停損價時，還是請你核對
  if (expired) {
    if (src !== 'open') return;
    const n = (Date.parse(today) - Date.parse(o.date)) / 86400000;
    if (n <= 14 || T.dow === 1) fire('old', `🟡【處理帳・掛單表過期】${tableAge(o, R, today)}。\n超過 ${ORDERS_MAX_AGE_DAYS} 天就不會照這張表提醒第一批、第二批和停損。\n請重新算好掛單價，到處理帳頁按「存到 Worker」。還沒更新之前，請自己看券商 App。\n${DISCLAIMER}`, { ev: rt });
    for (const row of o.rows) {
      const lv = live[row.code] || {}, D = refDoubt(refRow(row, o), lv, R, today);
      if (row.stop && lv.z != null && !quoteDoubt(lv.t, rt) && lv.z < row.stop) fire(`${row.code}:rchk:${row.stop}`, `🟠【處理帳・請先核對】${row.name} ${row.code} 現價 ${px(lv.z)}，低於過期掛單表的停損價 ${px(row.stop)}。\n${D.why ? D.why + '\n' : ''}表是 ${o.date.slice(5).replace('-', '/')} 的，價位可能已經不適用。請到券商 App 核對，再自己決定。\n${DISCLAIMER}`, { ev: lv.t });
    }
    return deliver(env, 'ordersFired', fired, msgs, today, { before, now, why: () => '條件已經不成立' });
  }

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
  // 參考價接不上的（減資、分割、除權息）：今天不照表叫你掛單，只發一則「先換算」，寫出全部原因，風險變高才再講一次
  //   重新存表不算數。要在處理帳頁勾選「已照這個參考價換算」，記下是哪一檔、哪一天的變動、參考價多少、哪一次存的表，四項都對才恢復
  const conv = new Map(), convKeys = c => Object.keys((fired.tr && fired.tr.k) || {}).filter(k => k.startsWith(`${c}:conv:`));
  for (const r of o.rows) {
    const D = refDoubt(refRow(r, o), live[r.code] || {}, R, today);
    if (D.why) conv.set(r.code, D);
  }
  await saveEvents(env, today, o.rows, live, conv).catch(e => { J.fail(); console.log('參考價變動寫不進去，下一分鐘再試', errKind(e)); });
  for (const [code, D] of shut ? [] : conv) {
    const r = o.rows.find(x => x.code === code), lv = live[code], bad = quoteDoubt(lv.t, rt), stop = r.stop && D.k !== 1 ? ceilTick(r.stop * D.k) : r.stop;
    const under = lv.z != null && stop && lv.z < stop, hit = under || (r.stop && lv.l != null && lv.l <= r.stop) || (r.b1 && lv.h != null && lv.h >= r.b1);
    if (D.soft && !hit) continue;
    const n = under ? (min >= 800 ? 2 : 1) : 0;
    if ([1, 2].some(k => k > n && fired[`${code}:conv:${k}`] === today)) continue;
    fire(`${code}:conv:${n}`, [`${under ? '🟠' : '🟡'}【處理帳・價格要先換算，先核對】${r.name} ${code} ${say(lv.z)}`, '・' + D.why, ...(bad && lv.z != null ? ['・' + bad] : []),
      `今天最高 ${px(lv.h)}、最低 ${px(lv.l)}。`, `表裡的價位：${[['第一批', r.b1], ['第二批', r.b2], ['保留線', r.keep], ['停損', r.stop]].filter(x => x[1]).map(x => `${x[0]} ${px(x[1])}`).join('、')}（可能還沒換算，不能直接比）`,
      ...(D.k !== 1 && r.stop ? [`照參考價的比例換算，停損大約是 ${px(stop)}。`] : []),
      ...(under ? ['現價低於這條停損：可能是真的跌破，也可能只是價格換算的問題，請馬上核對。'] : []),
      '請到券商 App 核對今天的參考價、股數和公司公告。這檔今天先不照表叫你掛單，也不判斷停損。', D.keep || !D.soft ? '核對好之後，到處理帳頁改好價位、勾選這檔的確認，再按「存到 Worker」，才會恢復提醒。只重新存表不會恢復。' : '這個原因查得到資料之後會自動解除。', tbl, DISCLAIMER].join('\n'), { ev: lv.t });
  }
  // 每分鐘最多查 3 檔 K 棒，輪流查，前面幾檔一直缺也不會擋住後面的
  // risk = 今天曾經碰到停損價的，記下來：之後行情斷了也要待核，不能當作沒跌破
  if (!fired.risk) fired.risk = { day: today, c: {} };
  const low = r => { const v = live[r.code] || {}; if (r.stop && ((v.l != null && v.l <= r.stop) || (v.z != null && v.z <= r.stop))) fired.risk.c[r.code] = r.stop; return !!r.stop && (v.l != null ? v.l <= r.stop : fired.risk.c[r.code] === r.stop); };
  const risky = new Set(o.rows.filter(r => !conv.has(r.code)).filter(low).map(r => r.code));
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
    if (conv.has(row.code)) continue;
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
    // 官方公告停牌、今天也沒有成交的：不判斷停損，單獨講一次，不混在「沒有行情」裡
    const H = o.rows.filter(r => halts.has(r.code) && dayState(lvFacts(live[r.code], rt, { halt: true })).k === 'halt');
    if (H.length) fire('halt:' + H.map(r => r.code).join('+'), `⏸【處理帳・停牌】證交所公告今天停牌：${H.map(r => `${r.name} ${r.code}`).join('、')}\n今天不判斷停損，也不當成跌破。恢復交易那天，會先核對參考價有沒有變。\n${tbl}\n${DISCLAIMER}`, { ev: rt });
    const N = o.rows.filter(r => !H.includes(r) && !(conv.has(r.code) && convKeys(r.code).length)).filter(r => { const v = live[r.code]; return (!v || quoteDoubt(v.t, rt) || v.l == null || v.h == null || long.includes(r.code)) && ![...msgs.map(x => x[0]), ...Object.keys(fired)].some(k => k.startsWith(`${r.code}:hq780:`)); });
    const why = r => (!live[r.code] ? '沒有今天的行情' : quoteDoubt(live[r.code].t, rt).replace('。', '') || (long.includes(r.code) ? blankWhy(fired, r.code) : '最高或最低價是空白')) + ((fired.risk || { c: {} }).c[r.code] ? '（今天稍早碰過停損價）' : '');
    for (const [k, codes] of missGroups('noq', N.map(r => r.code), [...Object.keys(fired), ...Object.keys((fired.tr && fired.tr.k) || {})])) {
      const L = codes.map(c => N.find(r => r.code === c)).map(r => `・${r.name} ${r.code}：${why(r)}`);
      fire(k, `🟡【處理帳・行情待核】到 ${fmt(now, true).slice(-5)}，這幾檔沒有可用的行情：\n${L.join('\n')}\n${src === 'unknown' ? MAYBE_HOLIDAY + HOLIDAY_TIP + '\n' : ''}不能確認有沒有碰到停損價，不代表沒有跌破。請到券商 App 核對。\n${tbl}\n${DISCLAIMER}`, { ev: rt, doubt: checkText(`${fmt(now)} 處理帳行情待核`, L, '處理帳頁') });
    }
  }
  // 收盤總結（一則）：成交時間要到 13:30 才算收盤價，不然寫待核
  //   延後收盤的股票 13:33 才有收盤價；確認整天零成交要等到 13:35。還有這種的就等一下，最晚 13:36 送出
  const waitFin = min < 816 && o.rows.some(r => { const v = live[r.code]; return v && !v.fin && !conv.has(r.code) && !halts.has(r.code); });
  if (closed && !waitFin && fired.sum !== today && (Object.keys(live).length || min >= 835)) {      // 整批行情抓不到時，先等到 13:55
    const C = [], L = [`📋【處理帳・收盤對照掛單表】${today.slice(5).replace('-', '/')} ${tbl}`];
    for (const row of o.rows) {
      const lv = live[row.code], b0 = base[row.code] || {}, S = dayState(lvFacts(lv, rt, { halt: halts.has(row.code), convert: conv.has(row.code) }));
      if (S.k === 'halt' || S.k === 'zero') { const t = S.k === 'halt' ? '今天停牌' : '今天整天沒有成交'; C.push(`・${row.name} ${row.code}：${t}`); L.push(`・${row.name} ${row.code}：${t}，不判斷停損，不當成跌破`); continue; }
      if (conv.has(row.code)) { C.push(`・${row.name} ${row.code}：價格要先換算`); L.push(`・${row.name} ${row.code}：${lv.fin ? `收 ${px(lv.z)}，` : ''}價格要先換算，今天不對照表。${conv.get(row.code).why}`); continue; }
      if (!lv || !lv.fin || S.k !== 'ok') { C.push(`・${row.name} ${row.code}：收盤價待核`); L.push(`・${row.name} ${row.code}：收盤價待核（${S.k === 'check' && halts.has(row.code) ? '公告今天整天停牌，卻有成交' : !lv || lv.z == null ? '沒有成交價' : lv.fin ? S.name : `成交時間停在 ${fmt(lv.t, true)}`}），請看券商 App`); continue; }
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
    if (/^(noq|halt)/.test(k)) return shut ? '已經收盤' : '行情已經恢復';
    if (/^\w+:conv:/.test(k)) return shut ? '已經收盤' : !live[k.split(':')[0]] ? 'hold' : '條件已經不成立';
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
async function swingIntraday(env, now, J = NOJ) {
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
    J.ok();
  } catch (e) { J.fail(); console.log('波段盤中行情抓不到', errKind(e)); }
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
    const f = factsOf(m, now), v = tradedOf(m.v);
    live[m.c] = { z: f.z || realPos(String(m.b || '').split('_')[0]), bid: f.z == null, t: f.t, traded: f.z != null || v === true, trd: f.trd, fin: f.fin, y: realPos(m.y), u: realPos(m.u), w: realPos(m.w) };
  }
  const back = ((await env.KV.get('resume', 'json')) || {}).at || 0, halts = await haltSet(env, now), prev = (await refRead(env, now)).prev;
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
    J.fail();
    if (late && !shut) fire('batch', `⚪【波段・行情抓不到】到 ${fmt(now, true).slice(-5)} 整批行情${old && rows.length ? '都沒有今天可用的資料' : '都抓不到'}，今天無法檢查 ${P.length} 檔持倉的停損。${src === 'unknown' ? MAYBE_HOLIDAY : ''}請到券商 App 自己看一下。\n${DISCLAIMER}`, { ev: rt });
    return deliver(env, 'swingFired', fired, msgs, today, { before, now, why: () => 'hold' });
  }
  for (const p0 of P) {
    const lv = live[p0.code] || {}, z = lv.z, C = swingDoubt(p0, lv, today, prev);
    const exr = C.hard.length ? 1 : exRatio(p0, lv, today, prev);
    const p = exr === 1 || !p0.stop ? p0 : { ...p0, stop: ceilTick(p0.stop * exr) };
    if (exr !== 1) fired.exr = { day: today, ids: { ...((fired.exr && fired.exr.ids) || {}), [p0.id]: Math.round(exr * 1e4) / 1e4 } };   // 收盤掃描時核對用
    // 今天算不算一天，照共用狀態表：有成交算、停牌和整天沒成交不算、不知道就是待核
    const ST = dayState(lvFacts(lv, rt, { halt: halts.has(p.code), convert: C.hard.some(x => x[0] !== 'nostop') }));
    const isNew = p.lastDate && p.lastDate < today, late60 = min >= 795 && !shut;
    const due = late60 && dayCount(p, SW.maxDays, isNew && ST.day === 1 ? 1 : 0) === 'due', may = late60 && !due && dayCount({ ...p, unk: (p.unk || 0) + (isNew && ST.day === null ? 1 : 0) }, SW.maxDays, isNew && ST.day === 1 ? 1 : 0) === 'maybe';
    // 13:20 之後（滿 60 天的從 13:15 起）要叫你賣，一定要有真的成交價，而且不能停在很久以前。剛好這一分鐘沒成交就等，13:25 還是沒有才請你核對
    const bad = quoteDoubt(lv.t, rt), odd = may && z != null && !lv.bid && !!bad;      // odd = 可能滿 60 天，而且有成交價、時間卻不能信：不等 13:20，先請你核對
    if (halts.has(p.code) && ST.k === 'check' && lv.trd === true) C.soft.push('證交所公告今天整天停牌，卻看到成交，兩邊對不起來。');
    if (z != null && lv.t && lv.t <= back) C.soft.push('這是停用期間的成交價，還沒看到恢復之後的成交。');
    if ((late || due || odd) && z != null && (lv.bid || bad)) {
      if (lv.bid && lv.traded && min < 805 && !C.hard.length) continue;
      C.soft.push(lv.bid ? '現在沒有成交價，用的是別人掛的買價。' : bad);
    }
    const under = z != null && p.stop && z < p.stop, near = z != null && p.stop && z < p.stop * 1.02;
    const noQuote = z == null && late;
    const danger = under ? (late ? 2 : 1) : 0;
    if (noQuote && ST.k === 'halt' && !C.hard.length) {
      fire(`${p.id}:halt`, `⏸【波段・停牌】${p.name} ${p.code}\n證交所公告今天停牌。今天不判斷停損，不當成跌破，也不算進 ${SW.maxDays} 天。\n恢復交易那天，會先核對參考價有沒有變，再照停損線看。\n${DISCLAIMER}`, { ev: rt });
      continue;
    }
    const daysOnly = may && (late || odd || (p.unk || 0) > 0) && !(late && under);      // 天數待核，單獨也要講。真的跌破停損時，以停損為準
    if (C.hard.length || (C.soft.length && (near || due)) || noQuote || daysOnly) {
      const why = C.hard.map(x => x[1]).concat(C.soft);
      if (noQuote) why.push('到 13:20 都沒有成交價，可能停牌或資料中斷。');
      const L = [`${under ? '🟠' : '🟡'}【波段・請先核對，再決定】${p.name} ${p.code} 現價 ${z == null ? '沒有' : px(z)}`, ...why.map(x => '・' + x)];
      if (p.stop) L.push(`上次的停損線 ${px(p.stop)}${C.hard.length ? '（可能還沒換算，不能直接比）' : ''}`);
      if (under) L.push('現價低於這條線：可能是真的跌破，也可能只是價格換算的問題，請馬上核對。');
      if (due) L.push(C.hard.length ? '持有天數可能已滿 60 天，也請一起核對。' : `持有天數已滿 ${SW.maxDays} 天。`);
      if (may) L.push(p.dchk ? `持有天數待核，可能已經滿 ${SW.maxDays} 天：${waitText(p)}` : p.unk ? `持有天數待核：確定有成交的是 ${p.days} 天，另外有 ${p.unk} 天查不到有沒有成交，可能已經滿 ${SW.maxDays} 天。` : C.hard.length ? '持有天數可能已滿 60 天，也請一起核對。' : '今天還沒看到成交，先不算一天；如果有成交，今天就是第 60 天。');
      L.push('請到券商 App 核對今天的參考價、股數和公司公告，再決定要不要賣。', DISCLAIMER);
      const sig = C.hard.length ? C.hard.map(x => x[0]).sort().join('+') : noQuote ? 'noq' : C.soft.length && (near || due) ? 'soft' : 'days';
      check(`${p.id}:chk:${sig}`, danger, L.join('\n'), { ev: lv.t || rt });
      continue;
    }
    if (z == null) continue;
    const head = `${p.name} ${p.code} 現價 ${px(z)}｜停損線 ${px(p.stop)}${exr === 1 ? '' : `（今天除權息，已從 ${px(p0.stop)} 換算）`}｜${swingShares(p)}`;
    if (shut && under && !lv.fin) C.soft.push('還沒看到 13:30 的收盤價。');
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
//   prevDay = 確定的上一個交易日；'' = 不能確定
function swingDoubt(p, lv, today, prevDay) {
  const hard = [], soft = [], md = d => d.slice(5).replace('-', '/');
  // chk 是收盤掃描給的代號；舊版掃描沒有 chk，就看文字；看不懂的代號一律當成要核對
  const chk = p.chk || (/減資|分割/.test(p.err || '') ? 'split' : null);
  if (chk && !['stale', 'data', 'halt'].includes(chk)) hard.push([chk, p.err || '收盤掃描標記這檔要先核對。']);
  else if (chk === 'halt') { if (lv.traded) soft.push('前幾天停牌，今天恢復交易，停損線是停牌之前算的。'); }
  else if (chk) soft.push(p.err || '上次收盤掃描沒有更新這檔。');
  const scanned = p.adj && p.last && p.lastDate && p.lastDate < today;    // 沒有 adj = 買進後還沒掃描過，p.last 是買進價，不能比
  if (scanned) {
    const prev = !!prevDay && p.lastDate === prevDay;   // 上次掃描就是上一個交易日
    const ref = lv.y || (lv.u && lv.w ? (lv.u + lv.w) / 2 : null), q = ref ? ref / p.last : null;
    // 每天漲跌最多 10%：參考價跟上次收盤差 11% 以上，一定有別的原因。只隔一天的話，參考價變高也不正常（除息只會變低）
    if (q && (q <= 0.89 || q >= 1.11 || (prev && q > 1.015))) hard.push(['ref', `今天參考價 ${px(ref)} 跟 ${md(p.lastDate)} 收盤 ${px(p.last)} 差太多，可能是減資、分割或換股，也可能前幾天沒掃描到。`]);
    else if (!lv.y && lv.z != null) soft.push('今天查不到參考價，沒辦法確認有沒有除權息或減資。');
    else if (q && !prev) soft.push(`停損線是 ${md(p.lastDate)} 算的，${prevDay ? '不是上一個交易日' : '現在不能確定上一個交易日是哪一天'}，之後可能有除權息還沒換算。`);
  } else if (p.date < today && !(p.lastDate >= today)) soft.push('買進之後還沒有收盤掃描過，沒有可以比對參考價的收盤價。');
  if (!p.stop && (p.lastDate || '') < today) hard.push(['nostop', '這檔沒有停損線，系統沒辦法幫你看停損。']);
  if (lv.z != null && !lv.traded) soft.push('現價是別人掛的買價，今天還沒看到成交。');
  return { hard, soft };
}
// 今天是不是除權息日？是的話回傳「參考價 ÷ 昨天收盤」，停損線要乘這個比例（收盤掃描 14:45 才會更新，盤中先在這裡換算）
//   p.last／p.lastDate = 上次掃描的收盤；lv.y = 證交所的昨收或參考價；lv.u／lv.w = 今天漲停／跌停價（用參考價算的）
//   ※ war.js 的 exRatio 是同一套，改這裡要一起改
function exRatio(p, lv, today, prevDay) {
  if (!p.adj || !p.last || !p.lastDate || p.lastDate >= today) return 1;   // 沒有 adj = 買進後還沒掃描過，p.last 是買進價不是收盤價，不能比
  // 上次掃描一定要是「確定的上一個交易日」、而且查得到今天的參考價才換算；不然舊收盤跟今天參考價的差可能是正常漲跌
  if (!prevDay || p.lastDate !== prevDay || !lv.y) return 1;
  let r = lv.y < p.last ? lv.y / p.last : 1;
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
  return { ...b, head: b.cover && b.cover.weak ? '先照原本的停損和掛單表做' : low ? '防守，反彈減碼' : long ? '大盤偏多，只觀察' : '觀望',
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

// 雷達有幾盞燈有資料、缺哪幾盞、有什麼影響。舊的雷達資料沒有 cover = 不知道
function coverLines(b) {
  const c = b.cover;
  if (!c) return ['⚪ 這份雷達沒有寫有幾盞燈有資料，完不完整未確認。'];
  if (!c.miss.length) return [`燈號資料：${c.total} 盞都有。`];
  return [`⚠️ 燈號資料：${c.total} 盞中只有 ${c.n} 盞有資料。缺：${c.miss.map(x => x.name + (x.key ? '（重要）' : '')).join('、')}。`, c.weak ? '缺的燈佔的分量太重，所以這次不下結論。' : `缺的燈沒有算分，真正的分數可能差到 ±${c.missW} 分。`];
}
async function radarReport(env, b0, doubt, late) {
  const b = radarSafe(b0, env);
  const s = b.state, T = b.mode === 'morn' ? '盤前' : '盤後';
  if (doubt || late) return (late ? histText : checkText)(`總經雷達・${T}（${b.date.slice(5).replace('-', '/')} 收盤）`, [b.cover && b.cover.weak ? `燈號：⚪ 資料不足（${b.cover.total} 盞只有 ${b.cover.n} 盞）` : `燈號：${s.icon} ${s.label}（分數 ${b.score > 0 ? '+' : ''}${b.score}）`], '戰情室首頁');
  const L = [`📡【總經雷達・${T}】根據 ${b.date.slice(5).replace('-', '/')} 收盤${b.mode === 'morn' ? '＋今早美股' : ''}`];
  L.push(...coverLines(b));
  if (b.cover && b.cover.weak) L.push(`結論：⚪ 資料不足，先不判斷（只算得到的燈加起來是 ${b.score > 0 ? '+' : ''}${b.score}，不能當成完整的分數）→ ${b.head}`);
  else L.push(`結論：${s.icon} ${s.label}（分數 ${b.score > 0 ? '+' : ''}${b.score}）→ ${b.head}`);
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
async function radarWatch(env, now, J = NOJ) {
  if (!env.KV || !isMarketOpen(now)) return;
  const min = twParts(now).min;
  if (min % 5 !== 0 || min >= CLOSE_MIN) return;      // 13:30 收盤後不再發盤中動作
  const R = (await env.KV.get('radar', 'json')) || {};
  const b = radarSafe(R.cur, env), allow = buyAllowed(env);
  if (!b || !b.triggers || !b.triggers.length) return;
  const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0&_=${now}`, { headers: { 'User-Agent': UA, 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } });
  const j = await r.json();
  const m = (j.msgArray || [])[0];
  const z = m && String(m.ts) !== '1' ? realPos(m.z) : null, y = m && realPos(m.y);
  if (!(z > 0)) return J.fail();
  const t0 = tradeAt(m), rs = ((await env.KV.get('resume', 'json')) || {}).at || 0;
  if (quoteDoubt(t0, Math.max(now, Date.now())) || t0 <= rs) return J.fail();      // 沒有時間、過期或停用期間的指數，不拿來判斷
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
    msgs.push([k, `${up ? '🟢' : '🔴'}【總經雷達・盤中】加權 ${Math.round(z).toLocaleString('en-US')}（${y > 0 ? ((z / y - 1) * 100).toFixed(1) + '%' : ''}）${t.why}\n目前燈號 ${b.cover && b.cover.weak ? `⚪資料不足（${b.cover.total} 盞只有 ${b.cover.n} 盞）` : s.icon + s.label}（${b.date.slice(5)} ${b.mode === 'morn' ? '盤前' : '盤後'}算的）。這個價位收盤守住的話，今晚燈號可能${up ? '升級' : '降級'}。\n動作：${act}\n${DISCLAIMER}`, { ev: t0, t: t0, until: closeAt(now) }]);
  }
  await deliver(env, 'radarFired', fired, msgs, today, { max: 3, before, now });
  J.ok();
}
