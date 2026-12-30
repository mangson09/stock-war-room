/*
 * 共用狀態表：波段帳、處理帳、收盤掃描和每一頁網頁，對「今天這檔是什麼狀況」都用這一張表。
 *   網頁用 <script src="states.js"> 讀、swing/scan.js 用 require 讀。
 *   worker.js 要整份貼到 Cloudflare，不能讀別的檔案，所以裡面有一份一字不差的複本（兩條標記線中間那一段）。
 *   改這裡就要一起改 worker.js，swing/test-batch2.js 會逐字比對。
 */
(function (root) {
  'use strict';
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
function dayCount(p, max, extra = 0) { const d = (p.days || 1) + extra; return d >= max ? 'due' : (p.unk || 0) > 0 && d + p.unk >= max ? 'maybe' : ''; }
// ── 共用狀態表 結束 ──

  // ── 心跳判斷：在 Worker 以外的地方跑（網頁、GitHub 掃描）。Worker 自己停掉時，只有外面的程式看得出來 ──
  //   只有打開網頁、或收盤掃描跑的那一刻才會檢查，不是全天候監看
  //   b = Worker 記的工作紀錄 { v: 2, at, ver, ok, idle, bad }，後三個是 { 工作: 時間 }
  //   平日 08:30～14:00 每 5 分鐘記一次，其他時間每小時一次。工作的名字要跟 worker.js 的 everyMinute 一樣，測試會比對
  const JOBS = { orders: '處理帳掛單表', watch: '處理帳監控股', swing: '波段帳盤中停損', radar: '總經雷達盯盤', report: '報告補送', morning: '開盤前提醒', kick: '收盤掃描補跑', ref: '收盤價紀錄', halt: '停牌名單', backup: '每日備份' };
  const LIMIT = { on: 12, off: 75, onJob: 17, offJob: 90 };      // 分鐘
  // 每項工作記四種時間：ok 真的做成功、idle 有執行但現在還沒輪到或沒有要做的、bad 做了但沒成功（含程式自己處理掉的錯誤）
  // level：ok 正常、bad 異常、unknown 未確認（不能當成正常）、maint 維護中
  //   o = { ver 線上 Worker 的版本, maint 是不是維護中 }，有給才比對
  function beatJudge(b, now, o = {}) {
    const t = new Date(now + 8 * 3600e3), min = t.getUTCHours() * 60 + t.getUTCMinutes(), w = t.getUTCDay(), on = w >= 1 && w <= 5 && min >= 520 && min < 840;      // 08:40 起才用盤中標準，留時間給開盤前第一次紀錄
    const no = (level, text, bad = []) => ({ level, text, bad, done: [], idle: [] }), time = v => typeof v === 'number' && isFinite(v) && v > 0, obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (o.maint) return no('maint', '維護中，排程的工作全部停用，沒有任何自動提醒');
    if (b && b.lost) return no('unknown', '心跳紀錄讀不到，不能確認排程有沒有在跑');
    if (!b) return no('unknown', '沒有心跳紀錄，不能確認排程有沒有在跑');
    if (!obj(b) || !time(b.at) || b.v !== 2 || !obj(b.ok) || !obj(b.idle) || !obj(b.bad)) return no('unknown', '心跳紀錄的格式不對或是舊版，不能確認排程有沒有在跑');
    if (b.at > now + 60000) return no('bad', '心跳時間比現在還晚，紀錄不正常');
    const all = Object.keys(JOBS), names = L => L.map(k => JOBS[k]).join('、'), T = k => ['ok', 'idle', 'bad'].map(x => b[x][k]).filter(v => v !== undefined);
    const odd = all.filter(k => T(k).some(v => !time(v))), ahead = all.filter(k => T(k).some(v => v > now + 60000));
    if (ahead.length) return no('bad', `${names(ahead)}的時間比現在還晚，紀錄不正常`, ahead);
    if (odd.length) return no('unknown', `${names(odd)}的紀錄看不懂，不能確認`, odd);
    const late = Math.floor((now - b.at) / 60000), long = m => (m >= 120 ? Math.floor(m / 60) + ' 小時' : m + ' 分鐘');
    if (late > (on ? LIMIT.on : LIMIT.off)) return no('bad', `排程已經 ${long(late)}沒有心跳，提醒可能沒有在跑`);
    if ('ver' in o && (!o.ver || b.ver !== o.ver)) return no('unknown', '心跳是另一個版本的 Worker 留下的，還不能確認現在這一版有沒有在跑');
    const lim = (on ? LIMIT.onJob : LIMIT.offJob) * 60000, stop = all.filter(k => !T(k).some(v => now - v <= lim)), err = all.filter(k => !stop.includes(k) && (b.bad[k] || 0) > (b.ok[k] || 0));
    if (stop.length || err.length) return no('bad', [stop.length && `${names(stop)}沒有在跑`, err.length && `${names(err)}最近一次沒有成功`].filter(Boolean).join('；'), [...stop, ...err]);
    const done = all.filter(k => b.ok[k] && now - b.ok[k] <= lim), idle = all.filter(k => !done.includes(k));
    return { level: 'ok', text: `排程有在跑，${late < 1 ? '剛剛' : long(late) + '前'}有心跳。${done.length ? `剛確認做成功：${names(done)}。` : ''}${idle.length ? `現在沒有要做的：${names(idle)}。` : ''}`, bad: [], done, idle };
  }

  const api = { DAY_STATES, dayState, tradedOf, realPos, noVal, tradeAt, closeOk, inSession, SESSION_END, dayCount, JOBS, beatJudge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.STATES = api;
})(typeof window !== 'undefined' ? window : globalThis);
