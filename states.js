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
//   convert 參考價接不上，可能減資、分割或除權息、halt 官方公告停牌、closed 已經收盤
function dayState(f) {
  const k = f.convert ? 'convert' : f.traded === true ? (f.stale ? 'stale' : 'ok') : f.halt ? 'halt' : !f.seen ? 'missing' : f.traded === false && f.closed ? 'zero' : f.stale ? 'stale' : 'check';
  // 早上成交過、後來停牌或行情斷掉：今天還是算一天，只是價格不能用。換算沒確認之前先不算
  return { k, ...DAY_STATES[k], ...(f.traded === true && k !== 'convert' ? { day: 1 } : {}) };
}
// 成交量的文字或數字 → 今天有沒有成交。空白、「-」、看不懂 = 不知道（undefined），不能當成 0
function tradedOf(v) { const x = v === null || v === '' ? NaN : Number(v); return x > 0 ? true : x === 0 ? false : undefined; }
// 持有天數：滿 60 天只看確定有成交的日子。加上待核的天數才滿，就是「天數待核」，不能叫人賣
function dayCount(p, max, extra = 0) { const d = (p.days || 1) + extra; return d >= max ? 'due' : (p.unk || 0) > 0 && d + p.unk >= max ? 'maybe' : ''; }
// ── 共用狀態表 結束 ──

  // ── 心跳判斷：在 Worker 以外的地方跑（網頁、GitHub 掃描）。Worker 自己停掉時，只有外面的程式看得出來 ──
  //   b = Worker 記的工作紀錄 { at, ok: { 工作: 最後一次跑完的時間 }, bad: { 工作: 最近一次出錯的時間 } }
  //   平日 08:30～14:00 每 5 分鐘記一次，其他時間每小時一次。工作的名字要跟 worker.js 的 everyMinute 一樣，測試會比對
  const JOBS = { orders: '處理帳掛單表', watch: '處理帳監控股', swing: '波段帳盤中停損', radar: '總經雷達盯盤', report: '報告補送', morning: '開盤前提醒', kick: '收盤掃描觸發', ref: '收盤價紀錄', halt: '停牌名單', backup: '每日備份' };
  const LIMIT = { on: 12, off: 75, onJob: 17, offJob: 90 };      // 分鐘
  // level：ok 正常、bad 異常、unknown 未確認（不能當成正常）
  function beatJudge(b, now) {
    const t = new Date(now + 8 * 3600e3), min = t.getUTCHours() * 60 + t.getUTCMinutes(), w = t.getUTCDay(), on = w >= 1 && w <= 5 && min >= 520 && min < 840;      // 08:40 起才用盤中標準，留時間給開盤前第一次紀錄
    if (!b || !(b.at > 0)) return { level: 'unknown', text: '沒有心跳紀錄，不能確認排程有沒有在跑', bad: [] };
    if (b.at > now + 60000) return { level: 'bad', text: '心跳時間比現在還晚，紀錄不正常', bad: [] };
    const late = Math.floor((now - b.at) / 60000), long = m => (m >= 120 ? Math.floor(m / 60) + ' 小時' : m + ' 分鐘');
    if (late > (on ? LIMIT.on : LIMIT.off)) return { level: 'bad', text: `排程已經 ${long(late)}沒有心跳，提醒可能沒有在跑`, bad: [] };
    const lim = on ? LIMIT.onJob : LIMIT.offJob, bad = Object.keys(JOBS).filter(k => !((b.ok || {})[k] > 0 && now - b.ok[k] <= lim * 60000));
    if (bad.length) return { level: 'bad', text: `${bad.map(k => JOBS[k]).join('、')}沒有在跑，或一直出錯`, bad };
    return { level: 'ok', text: `排程有在跑，${late < 1 ? '剛剛' : long(late) + '前'}有心跳`, bad: [] };
  }

  // 收盤掃描的兩個成績，最近 10 個有開盤的日子：told 15:15 前有明確結果（合格完成，或延遲、缺資料的警告）、ok 15:15 前合格完成
  //   gap = 第一筆到最後一筆之間沒有紀錄的平日（休市那天 Worker 也會留紀錄，沒有紀錄通常是 Worker 停掉），不算成功
  function runScore(L, now) {
    const due = d => Date.parse(d + 'T15:15:00+08:00'), all = (L || []).filter(x => x && !x.off && now >= due(x.d)).slice(-10), days = new Set((L || []).map(x => x.d));
    let gap = 0;
    if (all.length) for (let t = due(all[0].d); t <= due(all[all.length - 1].d); t += 864e5) { const d = new Date(t + 8 * 3600e3); if (d.getUTCDay() % 6 && !days.has(d.toISOString().slice(0, 10))) gap++; }
    const on = k => all.filter(x => x[k] > 0 && x[k] <= due(x.d)).length;
    return { n: all.length, told: on('told'), ok: on('ok'), gap };
  }

  const api = { DAY_STATES, dayState, tradedOf, dayCount, JOBS, beatJudge, runScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.STATES = api;
})(typeof window !== 'undefined' ? window : globalThis);
