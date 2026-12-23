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
  async function call(path, body) {
    const k = getKey();
    if (!k) { const e = new Error('還沒輸入戰情室密碼'); e.code = 'nokey'; throw e; }
    const r = await fetch(worker() + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'X-Key': k, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),     // 等太久就當作失敗，不要讓舊畫面一直留著
    });
    let j = null;
    try { j = await r.json(); } catch (e) { /* 舊版 Worker 會回文字 */ }
    if (!r.ok || !j) {
      const e = new Error((j && j.error) || (r.status === 404 ? 'Worker 還是舊版，請照說明更新 Worker 程式' : 'HTTP ' + r.status));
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
      if (z > 0) out[m.c] = { z, bid, traded, y: parseFloat(m.y), u: parseFloat(m.u), w: parseFloat(m.w), t: parseInt(m.tlong, 10) };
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

  root.WAR = { renderNav, worker, getKey, setKey, api, call, NO_BUY, canBuy, radarSafe, tick, px, idx, pct, money, sharesTxt, esc, md, todayYmd, swingCfg, setSwingCfg, swingSize, cashLeft, livePrices, exRatio, liveStop, needCheck, heldDays, marketOpen, stats };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', renderNav);
})(typeof window !== 'undefined' ? window : globalThis);
