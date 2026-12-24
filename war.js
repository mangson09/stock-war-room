/*
 * 戰情室共用：上方選單、Worker 密碼、波段帳資料讀寫、股數計算
 * 首頁（index.html）、波段帳（swing.html）、處理帳（holdings.html）都會用到
 *
 * 隱私：密碼（warKey）、總資金只存在「這台裝置的瀏覽器」；持倉存在你自己的 Cloudflare Worker，
 *       要有密碼才讀得到。公開的網頁程式碼裡沒有任何持倉、成本或資金。
 */
(function (root) {
  'use strict';
  const PAGES = [
    ['index.html', '🏠 今日戰情'],
    ['swing.html', '📈 波段帳'],
    ['picks.html', '🏆 每日前三名'],
    ['holdings.html', '📦 處理帳'],
    ['daytrade.html', '⚡ 當沖・隔日沖'],
  ];
  const DEFAULT_WORKER = 'https://stock-proxy.mangshin.workers.dev';

  function renderNav() {
    const el = document.getElementById('war-nav');
    if (!el) return;
    const here = (location.pathname.split('/').pop() || 'index.html');
    el.innerHTML = PAGES.map(([href, label]) =>
      `<a class="btn${href === here ? ' on' : ''}" href="${href}" style="text-decoration:none">${label}</a>`).join(' ');
  }

  // 密碼只會送到自己帳號底下的 Worker。以前別人給的連結（?proxy=...）可以把這裡換成別的網站，密碼就會被送過去
  const MY_WORKER = /^https:\/\/[a-z0-9-]+\.mangshin\.workers\.dev$/;
  function worker() {
    const w = ((typeof localStorage !== 'undefined' && localStorage.getItem('ttProxy')) || DEFAULT_WORKER).trim().replace(/\/+$/, '');
    return MY_WORKER.test(w) ? w : DEFAULT_WORKER;
  }
  function getKey() { return localStorage.getItem('warKey') || ''; }
  function setKey(k) { if (k) localStorage.setItem('warKey', k.trim()); else localStorage.removeItem('warKey'); }

  const api = (path, body) => call('/swing/' + path, body);
  // 判斷價格新不新用 Worker 的時間，不用這台電腦的（電腦時鐘可能差好幾分鐘）
  let skew = 0;
  const clock = () => Date.now() + skew;
  async function call(path, body) {
    const k = getKey();
    if (!k) { const e = new Error('還沒輸入戰情室密碼'); e.code = 'nokey'; throw e; }
    const t0 = Date.now();
    const r = await fetch(worker() + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'X-Key': k, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),     // 等太久就當作失敗，不要讓舊畫面一直留著
    });
    let j = null;
    try { j = await r.json(); } catch (e) { /* 舊版 Worker 會回文字 */ }
    if (j && j.now > 0 && Date.now() - t0 < 3000) skew = j.now - Date.now();
    if (!r.ok || !j) {
      const e = new Error((j && j.error) || (r.status === 404 ? 'Worker 還是舊版，請照說明更新 Worker 程式' : 'HTTP ' + r.status));
      e.body = j;      // 讀不到持倉時，Worker 還是會給監控名單
      e.code = r.status === 401 ? 'badkey' : r.status === 501 ? 'nosetup' : 'err';
      throw e;
    }
    return j;
  }

  // 目前可不可以開新倉：一定要 Worker 明確說可以才算，讀不到、舊版 Worker 都當作不行（Manson 2026-12-23 裁示）
  const NO_BUY = '目前不開新倉、不加碼';
  function canBuy(state) { return !!(state && state.cfg && state.cfg.newBuys === true); }
  // 不開新倉期間，雷達只留市場狀態。跟 worker.js 的 radarSafe 同一套，改這裡要一起改
  function radarSafe(b, allow) {
    if (!b || allow) return b;
    const long = b.tt && b.tt.trend === 1, low = ['red', 'orange'].includes((b.state || {}).lvl);
    return { ...b, head: low ? '防守，反彈減碼' : long ? '大盤偏多，只觀察' : '觀望',
      A: { ...b.A, swingMult: 0, swing: `${NO_BUY}。大盤日線${long ? '多' : '空'}，只當觀察。` } };
  }

  // 台股升降單位
  function tick(p) { return p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5; }
  function px(p) {
    if (p == null || !isFinite(p)) return '-';
    const t = tick(p);
    return String(Math.round(Math.round(p / t) * t * 100) / 100);
  }
  function idx(p) { return p == null ? '-' : Number(p).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(v, d = 1) { return v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + v.toFixed(d) + '%'; }
  function money(v) { return (v < 0 ? '−' : '') + 'NT$' + Math.abs(Math.round(v)).toLocaleString('en-US'); }
  function sharesTxt(n) {
    const lots = Math.floor(n / 1000), odd = n % 1000;
    return [lots && `${lots} 張`, odd && `${odd} 股`].filter(Boolean).join('＋') || '0 股';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function md(dateStr) { return dateStr ? dateStr.slice(5).replace('-', '/') : '-'; }
  function todayYmd() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }

  // 波段帳設定：總資金、每筆風險（存在 risk.js 的 ttRisk，跟其他頁共用總資金）
  function swingCfg() {
    const c = root.RISK ? root.RISK.getCfg() : { capital: 0 };
    let risk = parseFloat(localStorage.getItem('swingRisk'));
    if (!(risk > 0)) risk = 0.5;
    return { capital: c.capital || 0, risk, cap: 15, slots: 8 };
  }
  function setSwingCfg(capital, risk) {
    if (root.RISK) root.RISK.setCfg({ capital: capital || 0 });
    if (risk > 0) localStorage.setItem('swingRisk', String(risk));
  }
  // 股數 = 總資金 × 每筆風險 ÷（買進價 − 停損價），單檔 ≤ 總資金 15%，也不超過剩下的現金
  function swingSize(entry, stop, cash) {
    const c = swingCfg(), per = entry - stop;
    if (!c.capital || !(per > 0)) return null;
    const want = Math.max(0, Math.min(Math.floor(c.capital * c.risk / 100 / per), Math.floor(c.capital * c.cap / 100 / entry)));
    let sh = want;
    if (cash != null && sh * entry > cash) sh = Math.floor(Math.max(0, cash) / entry);
    if (sh < want * 0.25) sh = 0;
    return { shares: sh, amount: sh * entry, riskAmt: sh * per, short: sh < want };
  }
  function cashLeft(positions) {
    const c = swingCfg();
    if (!c.capital) return null;
    return c.capital - (positions || []).reduce((a, p) => a + p.price * p.shares, 0);
  }

  // 成交時間、這個價格能不能拿來叫人動作：跟 worker.js 的 tradeAt、quoteDoubt 同一套，改這裡要一起改
  function tradeAt(m) {
    const a = parseInt(m.tlong, 10) || null, d = String(m.d || ''), t = String(m.t || '');
    const b = /^\d{8}$/.test(d) && /^\d\d:\d\d:\d\d$/.test(t) ? Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t}+08:00`) || null : null;
    return a && b ? Math.min(a, b) : a || b;
  }
  function quoteDoubt(lv) {
    if (!lv) return '';
    if (lv.bid) return '現在沒有成交價，只有買價';
    const now = clock(), hm = t => new Date(t + 8 * 3600e3).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');
    if (!lv.t) return '沒有成交時間，不能確定是不是現在的價格';
    if (lv.t > now + 5000) return '成交時間比現在還晚，資料有問題';
    const d = new Date(now + 8 * 3600e3), day0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 8 * 3600e3, w = d.getUTCDay();
    // 盤中跟現在比，收盤後跟 13:30 比；開盤前和週末看到的本來就是上一個交易日的價格
    if (w >= 1 && w <= 5 && now >= day0 + 555 * 60000 && Math.min(now, day0 + 810 * 60000) - lv.t > 15 * 60000) return `成交價停在 ${hm(lv.t)}，可能不是最新的`;
    return '';
  }
  // 13:30 收盤了沒（收盤後不能再寫「13:20 還在下面就賣」）
  function closedToday() { const d = new Date(clock() + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes() >= 810; }

  // 收盤後看到的價格能不能叫「收盤」：成交時間要到 13:30（跟 worker.js 收盤總結同一個標準）
  function closeWord(lv) {
    const d = lv && lv.t ? new Date(lv.t + 8 * 3600e3) : null, m = d ? d.getUTCHours() * 60 + d.getUTCMinutes() : 0;
    return m >= 810 ? '收盤' : `還沒看到 13:30 的收盤價，最後看到的成交價${d ? `（${d.toISOString().slice(11, 16)}）` : ''}`;
  }
  // 滿 60 天：掃描已確認的（expire）照規則賣；今天盤中才剛滿的，要有可靠的成交價，收盤後改等收盤整理
  //   回傳 '' = 還沒滿、'sell' = 照規則賣、其他文字 = 先不要賣的原因
  function dueState(p, lv) {
    if (p.expire) return 'sell';
    if (heldDays(p, lv) < 60) return '';
    return quoteDoubt(lv) || (closedToday() ? '今天已收盤，等收盤整理確認' : 'sell');
  }

  // 即時價（證交所基本市況報導，透過 Worker 代抓）
  async function livePrices(list) {
    if (!list.length) return {};
    const ex = list.map(p => `${p.mkt === 'otc' ? 'otc' : 'tse'}_${p.code}.tw`).join('|');
    const u = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${Date.now()}`;
    const r = await fetch(worker() + '/?url=' + encodeURIComponent(u), { cache: 'no-store' });
    const j = await r.json();
    const out = {};
    for (const m of j.msgArray || []) {
      let z = parseFloat(m.z);
      const traded = z > 0 || parseFloat(m.v) > 0;
      const bid = !(z > 0);
      if (!(z > 0)) { const b = parseFloat(String(m.b || '').split('_')[0]); z = b > 0 ? b : NaN; }   // 剛好沒成交時用買價
      if (z > 0) out[m.c] = { z, bid, traded, y: parseFloat(m.y), u: parseFloat(m.u), w: parseFloat(m.w), t: tradeAt(m) };
    }
    return out;
  }
  // 今天除權息時，停損線要乘的比例（沒有就是 1）。跟 worker.js 的 exRatio 同一套，改這裡要一起改
  function exRatio(p, lv, today) {
    if (!lv || !p.adj || !p.last || !p.lastDate || p.lastDate >= today) return 1;
    if (lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) !== today) return 1;
    let t = Date.parse(today + 'T00:00:00Z') - 86400000;
    while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400000;
    if (p.lastDate !== new Date(t).toISOString().slice(0, 10)) return 1;
    let r = 1;
    if (lv.y && lv.y < p.last) r = lv.y / p.last;
    if (lv.u && lv.w) { const m = (lv.u + lv.w) / 2 / p.last; if (m < 0.985) r = Math.min(r, m); }
    return r < 0.997 && r > 0.5 ? r : 1;
  }
  // 這檔要不要先人工核對？要的話回傳原因（跟 worker.js 的 swingDoubt 同一套 hard 規則，改這裡要一起改）
  function needCheck(p, lv) {
    if (p.chk || /減資|分割/.test(p.err || '')) return p.err || '收盤掃描標記這檔要先核對';
    const today = todayYmd();
    const live = lv && lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) === today;
    if (live && p.adj && p.last && p.lastDate && p.lastDate < today) {
      let t = Date.parse(today + 'T00:00:00Z') - 86400000;
      while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400000;
      const prev = p.lastDate === new Date(t).toISOString().slice(0, 10);
      const ref = lv.y > 0 ? lv.y : lv.u && lv.w ? (lv.u + lv.w) / 2 : null, q = ref ? ref / p.last : null;
      if (q && (q <= 0.89 || q >= 1.11 || (prev && q > 1.015))) return `今天參考價 ${px(ref)} 跟上次收盤 ${px(p.last)} 差太多，可能是減資、分割或換股`;
    }
    if (!p.stop && p.lastDate && p.lastDate < today) return '還沒有停損線';
    return '';
  }
  // 推播狀態提示：哪一則沒送到、不確定、已停止補送
  function pushNote(s) {
    const L = [], pu = s && s.push, sc = s && s.scan, lost = (s && s.lost) || {};
    if (pu && sc && pu.id === sc.date && pu.status !== 'sent')
      L.push(`${md(sc.date)} 的收盤整理${pu.status === 'void' ? '因為停用過，已經作廢、不會補送' : pu.unsure || pu.status !== 'failed' ? '可能已經送到，也可能沒有' + (pu.extra ? '，已停止補送' : '') : '沒有推播成功'}，請直接看波段帳頁。`);
    const did = ((s && s.positions) || []).filter(p => ((s && s.asked) || []).includes(p.id));
    if (did.length) L.push(`今天已經提醒過處理 ${did.map(p => esc(p.name)).join('、')}。先到券商 App 核對委託和成交，已經掛過就不要再掛。`);
    if (lost.unsure) L.push(`今天有 ${lost.unsure} 則提醒不確定有沒有送到，請直接看持倉、掛單表和券商 App。`);
    if (lost.void) L.push(`今天有 ${lost.void} 則停用之前沒送成功的提醒已經作廢，不會補送，請直接看持倉、掛單表和券商 App。`);
    if (lost.failed) L.push(`今天有 ${lost.failed} 則提醒沒有送成功，請直接看持倉、掛單表和券商 App。`);
    return L.length ? `<div class="notice err">⚠ ${L.join('<br>⚠ ')}</div>` : '';
  }
  // 停用中的提示：安全模式、維護模式、還原沒做完
  function stopNote(s) {
    const t = s.safe ? '戰情室在安全模式：不開新倉、不加碼，自動提醒全部停用，資料只能看和下載備份。請自己用券商 App 核對價格和停損。'
      : s.maint ? '維護模式中：資料只能看，自動提醒全部停用。要恢復，請到 Cloudflare 刪掉 MAINT 變數。'
      : s.why && (s.gap || s.locked) ? esc(s.why) + '。這段時間請自己看券商 App。'
      : s.gap ? '排程中斷過，提醒可能沒有在跑。請等 1～2 分鐘再按重新整理；一直這樣，就到 Cloudflare 檢查排程，這段時間請自己看券商 App。'
      : s.locked ? '剛從停用恢復，正在清掉舊提醒，1～2 分鐘內不會有停損提醒。' : '';
    return t ? `<div class="notice err">⚠ ${t}</div>` : '';
  }
  // 今天是第幾天：今天真的有成交才多算一天（停牌不算進 60 天）
  function heldDays(p, lv) {
    const today = todayYmd(), live = lv && lv.traded && lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) === today;
    return (p.days || 1) + (live && p.lastDate && p.lastDate < today ? 1 : 0);
  }
  // 現在該看的停損線（盤中遇到除權息先換算，14:45 收盤掃描後會正式更新）
  function liveStop(p, lv) {
    if (!p.stop) return p.stop;
    const r = exRatio(p, lv, todayYmd());
    if (r === 1) return p.stop;
    const s = p.stop * r, t = tick(s);
    return Math.round(Math.ceil(s / t - 1e-9) * t * 100) / 100;
  }
  function marketOpen() {
    const d = new Date(Date.now() + 8 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes(), w = d.getUTCDay();
    return w >= 1 && w <= 5 && m >= 540 && m <= 815;
  }
  function stats(closed) {
    const n = closed.length;
    if (!n) return null;
    const w = closed.filter(t => t.retPct > 0), l = closed.filter(t => t.retPct <= 0);
    const avg = a => a.length ? a.reduce((s, t) => s + t.retPct, 0) / a.length : 0;
    const rs = closed.filter(t => t.R != null);
    return { n, win: w.length / n * 100, avgWin: avg(w), avgLoss: avg(l), avg: avg(closed), avgR: rs.length ? rs.reduce((s, t) => s + t.R, 0) / rs.length : null,
      pnl: closed.reduce((s, t) => s + (t.pnl || 0), 0) };
  }

  root.WAR = { closeWord, dueState, stopNote, renderNav, worker, getKey, setKey, api, call, NO_BUY, canBuy, radarSafe, tick, px, idx, pct, money, sharesTxt, esc, md, todayYmd, swingCfg, setSwingCfg, swingSize, cashLeft, livePrices, quoteDoubt, closedToday, pushNote, exRatio, liveStop, needCheck, heldDays, marketOpen, stats };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', renderNav);
})(typeof window !== 'undefined' ? window : globalThis);
