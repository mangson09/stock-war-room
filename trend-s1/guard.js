/*
 * S1 轉接層 8：上限、來源健康、過期、隔離檢查（30w V5）。這裡只有判斷，沒有任何連線程式。
 * 數字都是 30w 的提案初始值，沒有實測支持。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, MIN = 60000;
  const LIMIT = { revised: 100, window: 24 * 60 * MIN, perMin: 20, hardMs: 5000, wakeMs: 90000, graceMs: 5 * MIN, retry: [1, 2, 5, 15] };

  // 修訂上限：同一商品、同一週期、滾動 24 小時內「不同的棒」。分批送也會累計；一旦超過就停住，要人看過才放行
  function revisions(limit) {
    const max = limit || LIMIT.revised, seen = new Map(), stopped = new Set();
    return {
      add(symbol, tf, slot, at) {
        const key = symbol + '|' + tf, m = seen.get(key) || new Map(); m.set(slot, Math.max(at, m.get(slot) || 0)); seen.set(key, m);
        const n = [...m.values()].filter(t => t > at - LIMIT.window).length; if (n > max) stopped.add(key);
        return { n, stop: stopped.has(key) };
      },
      stopped: (symbol, tf) => stopped.has(symbol + '|' + tf),
    };
  }
  // 從紀錄直接數：同一根第二次以後、內容不同的版本才算修訂。回傳第一次超過的時間 at，和被改過的最早一天 day
  function countRevised(recs, symbol, tf, now) {
    const last = new Map(), g = revisions(); let n = 0, day = null, hit = null;
    const list = recs.filter(r => r.type === 'bars' && r.symbol === symbol && r.tf === tf && r.known <= now).sort((a, b) => a.known - b.known);
    for (const r of list) for (const x of r.rows || []) {
      const k = `${r.day}|${x.t}`, v = [x.h, x.l, x.c].join();
      if (last.has(k) && last.get(k) !== v) { const o = g.add(symbol, tf, k, r.known); n = o.n; if (!hit) { if (!day || r.day < day) day = r.day; if (o.stop) hit = r.known; } }
      last.set(k, v);
    }
    return { n, stop: hit != null, at: hit, day };
  }
  // 請求額度：所有程序共用同一個計數器，重試也算
  function budget(perMin, total) {
    const max = perMin || LIMIT.perMin, sent = []; let all = 0;
    return { take(at) {
      while (sent.length && sent[0] <= at - MIN) sent.shift();
      if (total != null && all >= total) return { ok: false, why: 'total' };
      if (sent.length >= max) return { ok: false, why: 'rate', wait: sent[0] + MIN - at };
      sent.push(at); all++; return { ok: true, left: max - sent.length };
    } };
  }
  // 來源健康：401、403、429、格式改變立刻停；暫時性錯誤最多重試 4 次；不會自己換來源
  function source() {
    let state = 'ok', fails = 0, last = null;
    return {
      get state() { return state; }, get last() { return last; },
      on(res, at) {
        if (state === 'stopped') return { state };
        if ([401, 403, 429].includes(res.status) || res.badFormat) { state = 'stopped'; return { state, retry: null }; }
        if (res.failed || res.status >= 500) { const wait = LIMIT.retry[fails++]; state = fails >= 3 ? 'lost' : 'retry'; return { state, retry: wait == null ? null : at + wait * MIN }; }
        state = 'ok'; fails = 0; last = at; return { state, retry: null };
      },
    };
  }
  /*
   * 畫面現在能不能當成「現況」。五件事分開講，先後順序就是顯示順序。
   * tick 上次檢查時間；due 下一筆應到時間；got 那一筆到了沒；proof 有沒有終值證明；delayed 等延後收盤
   */
  function fresh({ now, tick, source: s, due, got, proof, delayed }) {
    if (now < tick || now - tick > LIMIT.wakeMs) return { state: '待檢查', live: false };     // 剛從休眠醒來，或時鐘倒退
    if (s === 'stopped' || s === 'lost') return { state: '來源不健康', live: false };
    if (delayed) return { state: '場次延後', live: true };
    if (!got && now > due + LIMIT.graceMs) return { state: '已過期', live: false };
    if (!got && now > due) return { state: '更新落後', live: true };
    if (!proof) return { state: '尚無終值證明', live: false };
    return { state: '正常', live: true };
  }
  // 只允許名單上的主機＋路徑、只讀。S1 的名單是空的，所以一律拒絕
  // ips：網域實際解析到的位址。有任何一個落在內網就拒絕
  const inside = ip => /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cde]|::ffff:)/i.test(ip);
  function allow(list, method, url, viaRedirect, ips) {
    if (ips && (!ips.length || ips.some(inside))) return false;
    let u; try { u = new URL(url); } catch (e) { return false; }
    if (method !== 'GET' || u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (/^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(u.hostname)) return false;
    if (/%2e|%2f|\\/i.test(u.pathname)) return false;
    return !viaRedirect && (list || []).some(x => x.host === u.hostname && (u.pathname === x.path || (x.path.endsWith('/') && u.pathname.startsWith(x.path))));
  }
  // 使用條款：保存、私人顯示、期限、讀取者、銷毀方式都要有明確結論，少一項就不准保存
  const rights = c => !!c && c.store === true && c.display === true && ['keepDays', 'readers', 'destroy', 'doc'].every(k => c[k] != null && c[k] !== '');
  // 執行環境裡不可以有正式用的憑證。只回報名稱，不讀出內容
  const FORBID = /^(BOT_TOKEN|CHAT_ID|WAR_KEY|FUGLE_KEY|GH_TOKEN|GITHUB_TOKEN|.*(BROKER|SHIOAJI|YUANTA|TELE|WEBHOOK|CLOUDFLARE).*)$/i;
  const creds = env => Object.keys(env || {}).filter(k => FORBID.test(k) && env[k]);

  /*
   * 背景計算。spawn() 開一個可以中止的工作，回傳 {done: Promise, kill()}。
   * 逾時就中止；算完時證據版本已經變了就丟掉；都只回「待核」，不給半成品
   */
  function run(spawn, version, limitMs, clock) {
    const max = limitMs || LIMIT.hardMs, tell = clock || Date.now, v0 = version(), t0 = tell(); let timer, w;
    if (v0 == null || v0 === false) return Promise.resolve({ ok: false, why: '來源已停用，待核' });
    try { w = spawn(); } catch (e) { return Promise.resolve({ ok: false, why: '這個瀏覽器不能在背景計算，待核' }); }
    // 休眠時計時器會停住，醒來可能先收到結果，所以另外用時鐘再量一次
    const late = () => tell() - t0 > max || tell() < t0;
    return Promise.race([
      w.done.then(out => (late() ? { ok: false, why: '計算逾時，待核' } : version() === v0 ? { ok: true, out } : { ok: false, why: '資料已更新，重新計算中' }), () => ({ ok: false, why: '計算失敗，待核' })),
      new Promise(r => { timer = setTimeout(() => { w.kill(); r({ ok: false, why: '計算逾時，待核' }); }, max); }),
    ]).finally(() => { clearTimeout(timer); });
  }
  /*
   * 畫面唯一的計算入口。一次只有最新的那個要求有效：換股票、來源停用、重新檢查，都會先中止舊的，舊結果就算之後回來也不發布。
   * spawn(要求) 開背景工作；stamp() 回傳現在的證據版本，來源停用時回 null；accept(結果) 檢查來源標記；show({key, state:'busy'|'ok'|'fail', out, why})
   */
  function desk({ spawn, stamp, accept, show, limitMs, clock }) {
    let token = 0, work = null;
    const stop = () => { token++; if (work) work.kill(); work = null; };
    return {
      ask(key) {
        stop(); const mine = token; show({ key, state: 'busy' });
        return run(() => { work = spawn({ key, token: mine }); return work; }, stamp, limitMs, clock).then(r => {
          if (mine !== token) return false;
          work = null; const o = r.out, good = r.ok && !!o && o.token === mine && o.key === key && accept(o);
          show(good ? { key, state: 'ok', out: o } : { key, state: 'fail', why: r.ok ? '結果的來源或編號不對，待核' : r.why }); return good;
        });
      },
      drop(key, why) { stop(); show({ key, state: 'fail', why }); },
    };
  }
  const api = { LIMIT, revisions, countRevised, budget, source, fresh, allow, rights, creds, run, desk };
  if (node) module.exports = api; else root.S1G = api;
})(typeof window !== 'undefined' ? window : globalThis);
