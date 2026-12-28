/*
 * 戰情室 Worker「安全退回版」：新版上線後出問題時，把這一份整個貼到 Cloudflare 就能先停在安全的狀態。
 * 不要貼回更早的版本：舊版會重新推播買進名單，也會把舊的停損文字補送出來。
 *
 * 這一版會做的：讀即時價（網頁要用）、讓你看持倉和下載備份、平日 08:45 和 13:20 各發一則「自動提醒停用中」（只分平日和週末，國定假日也會發）。
 * 這一版不做的：不發任何停損、減碼、開盤、雷達提醒；不收掃描結果；不能改持倉、掛單表，也不能還原。原本的資料完全不動，只寫自己的兩個紀錄（safeMode、safeNotice）。
 * 不開新倉、不加碼的限制寫死在這裡，任何設定都不能解除。
 */
const VERSION = 'safe-2026-12-28b';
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
    if (request.method === 'GET' && (path === '/swing' || path === '/swing/state')) {
      const p = await readPart(env, 'swing'), w = p.why;      // 整份讀不到：不能回 0 筆
      return w && w !== 'row' ? res({ error: lostNote({ swing: w }), unknown: { swing: w }, ...(w === 'none' ? { watch: watchList(env) } : {}), ver: VERSION, safe: true, now: Date.now() }, lostCode({ swing: w })) : res(swingState(env, p.data));
    }
    if (request.method === 'GET' && path === '/orders') { const p = await readPart(env, 'orders'), w = p.why; return w && w !== 'row' ? res({ error: lostNote({ orders: w }), unknown: { orders: w } }, lostCode({ orders: w })) : res({ ...p.data, chk: 'safe' }); }
    if (request.method === 'GET' && path === '/radar/state') return res({ radar: null, prev: null });
    if (request.method === 'GET' && path === '/backup/export') {
      const key = url.searchParams.get('key');
      if (key && !/^bk:[\w-]+$/.test(key)) return res({ error: '備份名稱格式錯誤' }, 400);
      if (key) return oldBackup(cors, await readBackup(env, key));
      try { return res(await makeBackup(env, Date.now())); }
      catch (e) { if (!e.why) throw e; return res({ error: '沒有做成備份檔。' + lostNote(e.why, e.odd), unknown: e.why }, lostCode(e.why)); }
    }
    if (request.method === 'GET' && path === '/backup/list') return res(await backupList(env));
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
// 真的有這一天才算（2026-02-30 不算）
const realDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d)) && new Date(Date.parse(d)).toISOString().slice(0, 10) === d;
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
function swingState(env, s) {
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
