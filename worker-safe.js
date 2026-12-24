/*
 * 戰情室 Worker「安全退回版」：新版上線後出問題時，把這一份整個貼到 Cloudflare 就能先停在安全的狀態。
 * 不要貼回更早的版本：舊版會重新推播買進名單，也會把舊的停損文字補送出來。
 *
 * 這一版會做的：讀即時價（網頁要用）、讓你看持倉和下載備份、平日 08:45 和 13:20 各發一則「自動提醒停用中」（只分平日和週末，國定假日也會發）。
 * 這一版不做的：不發任何停損、減碼、開盤、雷達提醒；不收掃描結果；不能改持倉、掛單表，也不能還原。原本的資料完全不動，只寫自己的兩個紀錄（safeMode、safeNotice）。
 * 不開新倉、不加碼的限制寫死在這裡，任何設定都不能解除。
 */
const VERSION = 'safe-2026-12-24h';
const NOTE = '戰情室在安全模式：自動提醒全部停用，資料只能看和下載備份，不能修改';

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
// 執行紀錄只留錯誤種類，不留原本的訊息（可能帶到持倉內容）。跟 worker.js 的同名函式一樣，改這裡要一起改
const ERR_KIND = ['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError', 'TimeoutError', 'AbortError'];
function errKind(e) {
  const code = (String((e && e.message) || '').match(/(?:HTTP|failed:) ([1-5]\d\d)\b/) || [])[1], name = e && e.name;
  return [ERR_KIND.includes(name) ? name : '未知錯誤', code && 'HTTP ' + code, e && e.unknown === true && '結果不明', e && e.locked === true && '停用中或過了期限'].filter(Boolean).join(' ');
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
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (e) { console.log('網頁請求錯誤', errKind(e)); return jsonRes(corsOf(request), { error: '讀資料時出錯，這次沒有完成。請先用券商 App 核對' }, 500); }
  },

  async scheduled(event, env, ctx) {
    // 留下記號：之後換回正常版時，停用之前和停用期間的事件不會補發
    ctx.waitUntil(mark(env).catch(e => console.log('安全模式記號寫不進去，下一分鐘再試', errKind(e))));
    ctx.waitUntil(notice(env, event.scheduledTime || Date.now()).catch(e => console.log('安全模式提醒錯誤', errKind(e))));
  },
};

async function handle(request, env) {
  const cors = corsOf(request), res = (o, status = 200) => jsonRes(cors, o, status);
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  const url = new URL(request.url), path = url.pathname;
  if (path === '/version') {      // 打開這個網址就能確認：記號寫好了沒。寫好了才可以換回正常版
    let ok = false;
    try { await mark(env); ok = !!(await env.KV.get('safeMode')); } catch (e) { /* 寫不進去就回報還沒 */ }
    return res({ ver: VERSION, mode: ok ? '停用中，記號已寫好' : '停用中，但記號還沒寫好，先不要換回正常版' });
  }
  if (/^\/(test|backup|analyze|alerts|fugle|swing|radar|orders)/.test(path)) {
    const no = await guard(request, env, cors);
    if (no) return no;
    if (request.method === 'GET' && (path === '/swing' || path === '/swing/state')) return res(await swingState(env));
    if (request.method === 'GET' && path === '/orders') { const o = (await env.KV.get('orders', 'json')) || { rows: [] }; return res({ ...o, chk: 'safe' }); }
    if (request.method === 'GET' && path === '/radar/state') return res({ radar: null, prev: null });
    if (request.method === 'GET' && path === '/backup/export') {
      const key = url.searchParams.get('key');
      if (key && !/^bk:[\w-]+$/.test(key)) return res({ error: '備份名稱格式錯誤' }, 400);
      let b;
      try { b = key ? await env.KV.get(key, 'json') : await makeBackup(env, Date.now()); }
      catch (e) { if (!e.why) throw e; return res({ error: '沒有做成備份檔。' + lostNote(e.why), unknown: e.why }, Object.values(e.why).every(x => x === 'none') ? 503 : 500); }
      return b ? res(b) : res({ error: '找不到這份備份' }, 404);
    }
    if (request.method === 'GET' && path === '/backup/list') return res({ list: (await env.KV.list({ prefix: 'bk:' })).keys.map(k => ({ key: k.name, ...k.metadata })) });
    return res({ error: NOTE, safe: true }, 503);
  }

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

async function mark(env) { if (env.KV && !(await env.KV.get('safeMode'))) await env.KV.put('safeMode', JSON.stringify({ at: Date.now(), why: 'safe' })); }
// 跟 worker.js 的同名函式一樣，改這裡要一起改
// 分開讀持倉和掛單表。KV 讀到空的，分不出是「從來沒存過」還是「暫時讀不到」，所以一律當成不知道，不當成 0 筆。
//   真的沒有資料 = 存著一份寫明 0 筆的內容（持倉：收盤掃描第一次存檔就會建立；掛單表：存過一份空白的表）
//   why：none 讀到空的、error 讀取出錯、shape 內容格式不對
const PART = { swing: '持倉和交易紀錄', orders: '掛單表' };
async function readParts(env) {
  const out = { why: {} };
  for (const [k, ok] of [['swing', x => Array.isArray(x.positions) && Array.isArray(x.closed)], ['orders', x => Array.isArray(x.rows)]]) {
    try { const x = await env.KV.get(k, 'json'); if (x == null) out.why[k] = 'none'; else if (!ok(x)) out.why[k] = 'shape'; else out[k] = x; }
    catch (e) { out.why[k] = 'error'; }
  }
  return out;
}
const lostNames = (why, f = () => true) => Object.keys(why).filter(k => f(why[k])).map(k => PART[k]).join('、');
// 讀不到的說明，沒有就回空字串
function lostNote(why) {
  const none = lostNames(why, x => x === 'none'), bad = lostNames(why, x => x !== 'none');
  return [none && `這次讀不到${none}（可能是暫時的，也可能從來沒存過），不能當成 0 筆。請等 1 分鐘再試，一直這樣就看 SETUP.md「備份說讀不到」。`,
    bad && `現在存的${bad}讀不出來（不代表本來就沒有）。請等 1 分鐘再試，還是一樣就到 Cloudflare 的 KV 把原本的內容整段複製，存成檔案留著。`].filter(Boolean).join('');
}
async function dataSum(data) { return [...await sha256(JSON.stringify(data))].map(x => x.toString(16).padStart(2, '0')).join(''); }
// 兩份都確實讀到才做得成備份；少一份就丟出錯誤，不做成看起來正常的空備份
async function makeBackup(env, now) {
  const p = await readParts(env);
  if (Object.keys(p.why).length) { const e = new Error('備份不完整'); e.why = p.why; throw e; }
  const data = { positions: p.swing.positions, closed: p.swing.closed, orders: p.orders };
  return { app: 'war-room-backup', v: 1, at: new Date(now).toISOString(), data, sum: await dataSum(data) };
}

// 個股監控名單（Text 變數 WATCH_LIST）：跟 worker.js 的同名函式一樣，改這裡要一起改
function watchList(env) {
  const list = [], bad = [];
  String(env.WATCH_LIST || '').split(/[,，;；\n]+/).map(x => x.trim()).filter(Boolean).forEach((x, i) => {
    const m = x.match(/^(\d{4,6}[A-Z]?)\s+([^\s<>&"']{1,12})\s+(上市|上櫃)$/);
    if (!m || list.some(s => s.code === m[1])) bad.push(i + 1);
    else list.push({ code: m[1], name: m[2], mkt: m[3] === '上市' ? 'tse' : 'otc' });
  });
  return { list, bad };
}

// 給網頁看的持倉：不給收盤名單（連「站上哪裡恢復買進」都不留），每筆都標「先核對」，賣不賣請自己核對
async function swingState(env) {
  const s = (await env.KV.get('swing', 'json')) || {};
  return {
    scan: null,
    positions: (s.positions || []).map(p => ({ ...p, expire: false, expireTomorrow: false, chk: 'safe', err: NOTE })),
    closed: s.closed || [], pushed: null, push: null, locked: false, safe: true, now: Date.now(), rev: 'safe-' + s.rev, watch: watchList(env), ver: VERSION, cfg: { newBuys: false },
  };
}

// 平日 08:45 和 13:20 各提醒一次「今天沒有自動提醒」。不確定有沒有送到就不再送；明確失敗每分鐘再試，最多 5 次
async function notice(env, now) {
  if (!env.KV || !env.BOT_TOKEN || !env.CHAT_ID) return;
  const t = new Date(now + 8 * 3600e3), min = t.getUTCHours() * 60 + t.getUTCMinutes(), dow = t.getUTCDay();
  const slot = min >= 525 && min < 535 ? 'am' : min >= 800 && min < 810 ? 'pm' : null;
  if (!slot || dow === 0 || dow === 6) return;
  const id = t.toISOString().slice(0, 10) + slot, r = (await env.KV.get('safeNotice', 'json')) || {};
  const tries = r.id === id ? r.tries : 0;
  if (r.id === id && r.status !== 'failed' || tries >= 5) return;
  await env.KV.put('safeNotice', JSON.stringify({ id, tries: tries + 1, status: 'sending' }));     // 先記再送，寫不進去就不送
  let status = 'sent';
  try {
    const x = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chat_id: env.CHAT_ID, text: '🛟 戰情室在安全模式\n停損、減碼、開盤前的自動提醒現在全部停用。\n今天請自己用券商 App 核對持股、價格和停損。\n目前不開新倉、不加碼。\n⚠️ 僅供參考，最終決策請自行判斷' }),
    });
    if (!x.ok) status = x.status >= 500 ? 'unknown' : 'failed';
  } catch (e) { status = 'unknown'; }
  if (status !== 'failed') return;     // 已送出或不確定：維持 sending，這個時段不再送
  await new Promise(ok => setTimeout(ok, 1100));     // 同一筆資料一秒只能寫一次
  await env.KV.put('safeNotice', JSON.stringify({ id, tries: tries + 1, status }));
}
