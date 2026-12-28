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

  // ── 心跳判斷：在 Worker 以外的地方跑（網頁、GitHub 掃描）。Worker 自己停掉時，只有外面的程式看得出來 ──
  //   只有打開網頁、或收盤掃描跑的那一刻才會檢查，不是全天候監看
  //   b = Worker 記的工作紀錄 { v: 2, at, ver, ok, idle, bad }，後三個是 { 工作: 時間 }
  //   平日 08:30～14:00 每 5 分鐘記一次，其他時間每小時一次。工作的名字要跟 worker.js 的 everyMinute 一樣，測試會比對
  const JOBS = { orders: '處理帳掛單表', watch: '處理帳監控股', swing: '波段帳盤中停損', radar: '總經雷達盯盤', report: '報告補送', morning: '開盤前提醒', kick: '收盤掃描觸發', ref: '收盤價紀錄', halt: '停牌名單', backup: '每日備份' };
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

  // 收盤掃描的兩個成績，最近 10 個「確認有開盤」和「還不能確認」的平日。時間都是推播平台真正接受的時間，不是算好或存好的時間
  //   told 15:15 前平台接受了一則明確的通知（合格的收盤整理、寫明缺資料的收盤整理、或延遲警告）
  //   ok   15:15 前平台接受了「合格」那一版的收盤整理。延遲警告、缺資料那一版、不知道有沒有送到的都不算
  //   每個平日都列出來：open 確認有開盤、unk 不能確認是不是休市、gap 沒有任何紀錄。只有人工確認休市、而且沒有開盤證據的才不算進分母
  function runScore(L, now) {
    const due = d => Date.parse(d + 'T15:15:00+08:00'), by = new Map((L || []).filter(x => x && x.d).map(x => [x.d, x])), first = [...by.keys()].sort()[0], days = [];
    if (first) for (let t = now; days.length < 10; t -= 864e5) {
      const d = new Date(t + 8 * 3600e3), k = d.toISOString().slice(0, 10), x = by.get(k);
      if (k < first) break;
      if (!(d.getUTCDay() % 6) || now < due(k) || (x && x.man && x.day !== 'open')) continue;
      const on = v => typeof v === 'number' && v > 0 && v < due(k);
      days.push({ d: k, st: !x || !x.ask ? 'gap' : x.day === 'open' ? 'open' : 'unk', told: !!x && on(x.told), ok: !!x && on(x.ok), late: !!x && x.ok >= due(k) });
    }
    const n = f => days.filter(f).length;
    return { n: days.length, open: n(x => x.st === 'open'), unk: n(x => x.st === 'unk'), gap: n(x => x.st === 'gap'), told: n(x => x.told), ok: n(x => x.ok), days };
  }

  const api = { DAY_STATES, dayState, tradedOf, realPos, noVal, tradeAt, closeOk, inSession, SESSION_END, dayCount, dueNow, waitText, weekdays, SCAN_FMT, gapsOf, JOBS, beatJudge, runScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.STATES = api;
})(typeof window !== 'undefined' ? window : globalThis);
