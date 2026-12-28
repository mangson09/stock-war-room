/*
 * 戰情室共用：上方選單、Worker 密碼、波段帳資料讀寫、股數計算
 * 首頁（index.html）、波段帳（swing.html）、處理帳（holdings.html）都會用到
 *
 * 隱私：密碼（warKey）、總資金只存在「這台裝置的瀏覽器」；持倉存在你自己的 Cloudflare Worker，
 *       要有密碼才讀得到。公開的網頁程式碼裡沒有任何持倉、成本或資金。
 */
(function (root) {
  'use strict';
  const PAGE_VER = '2026-12-28-d10';      // 網頁版本，跟 worker.js 的 VERSION 一起改（測試會比對）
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
  let skew = 0, prevDay = '';      // prevDay = Worker 確定的上一個交易日，空的 = 不能確定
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
    if (j && 'prevDay' in j) prevDay = j.prevDay || '';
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
    return { ...b, head: b.cover && b.cover.weak ? '先照原本的停損和掛單表做' : low ? '防守，反彈減碼' : long ? '大盤偏多，只觀察' : '觀望',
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
  const tradeAt = m => root.STATES.tradeAt(m);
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
  // 今天這檔是什麼狀況（共用狀態表 states.js）。只有今天的行情才算「有看到」
  function stateOf(p, lv) {
    const now = clock(), day = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10), live = !!(lv && lv.t && day(lv.t) === day(now));
    return root.STATES.dayState({ seen: live, traded: live ? lv.trd : undefined, stale: !live || !!quoteDoubt(lv), convert: !!needCheck(p, lv) && p.chk !== 'halt', halt: p.chk === 'halt' && p.halts && p.halts.includes(day(now)), closed: closedToday(root.STATES.SESSION_END) });
  }
  // 名單完不完整、持有天數的寫法：跟 worker.js 的 scanGaps、daysText 同一套，改這裡要一起改
  function scanGaps(sc) { return sc && Array.isArray(sc.partial) ? sc.partial.map(String) : []; }
  function daysText(p) {
    if (p.dchk) return `第 ${p.days || 1} 天${p.dayOn ? `（到 ${p.dayOn.slice(5).replace('-', '/')} 為止確認的）` : ''}，之後的天數待核`;
    const unk = p.unk || 0, no = Math.max(0, (p.skip || 0) - unk), cal = p.date && p.lastDate ? Math.round((Date.parse(p.lastDate) - Date.parse(p.date)) / 86400000) + 1 : 0;
    return `第 ${p.days} 天${no ? `，另有 ${no} 天停牌或沒成交，不算` : ''}${unk ? `，${unk} 天待核` : ''}${cal > 0 ? `，日曆 ${cal} 天` : ''}`;
  }
  // 雷達有幾盞燈有資料（跟 worker.js 的 coverLines 同一個意思）
  function coverNote(b) {
    const c = b && b.cover;
    if (!c) return '這份雷達沒有寫有幾盞燈有資料，完不完整<b>未確認</b>。';
    if (!c.miss.length) return `${c.total} 盞燈都有資料。`;
    return `⚠ ${c.total} 盞燈中只有 <b>${c.n}</b> 盞有資料。缺：${c.miss.map(x => esc(x.name) + (x.key ? '（重要）' : '')).join('、')}。${c.weak ? '缺的分量太重，這次不下結論。' : `缺的沒有算分，真正的分數可能差到 ±${c.missW} 分。`}`;
  }
  // 系統狀態：在瀏覽器裡判斷，不靠 Worker 自己說正常。連不上、沒有紀錄、過期都不能是綠燈
  //   s = /swing/state 的回覆（讀不到就 null）、err = 讀取的錯誤、merged = 網站上那份 worker.js 的版本
  function health(s, err, merged) {
    const now = clock(), L = [], add = (level, name, text) => L.push({ level, name, text }), hm = t => new Date(t + 8 * 3600e3).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');
    if (err && (err.code === 'nokey' || err.code === 'badkey')) add('unknown', '連線', '還沒輸入正確的戰情室密碼，不能確認');
    else if (!s) add('bad', '連線', 'Worker 連不上或讀不到資料，提醒可能沒有在跑');
    else {
      const off = s.maint || s.safe, b = root.STATES.beatJudge(s.beat, now, { ver: s.ver });
      add(off ? 'bad' : b.level, '排程心跳', off ? '停用中，沒有任何自動提醒' : b.text + (b.level !== 'ok' && s.beat && s.beat.at ? `（最後一次 ${hm(s.beat.at)}）` : ''));
      add(!merged ? 'unknown' : !s.ver ? 'unknown' : merged === s.ver ? 'ok' : 'bad', 'Worker 版本', !s.ver ? '線上是舊版，沒有版本號' : `線上 ${s.ver}${!merged ? '，查不到已合併的版本，未確認是不是同一版' : merged === s.ver ? '，跟已合併的一樣' : `，已合併的是 ${merged}，還沒貼到 Cloudflare`}`);
      const sc = s.scan, g = scanGaps(sc);
      add(!sc ? 'unknown' : g.length ? 'bad' : sc.universe && sc.universe.want ? 'ok' : 'unknown', '收盤掃描', !sc ? '還沒有掃描結果' : `${md(sc.date)} 的資料${sc.made ? `，${hm(Date.parse(sc.made))} 算好` : ''}，${g.length ? '不完整：' + g.join('；') : sc.universe && sc.universe.want ? `${sc.universe.fresh} / ${sc.universe.want} 檔有當天資料` : '沒有完整度紀錄，未確認'}`);
      if (s.runsBad) add('unknown', '開市和休市的紀錄', '讀不到，不能確認最近每一天的結果，持有天數也會先待核');
      if (s.runs) {
        const day = new Date(now + 8 * 3600e3).toISOString().slice(0, 10), r = s.runs.find(x => x.d === day), due = Date.parse(day + 'T15:15:00+08:00'), q = root.STATES.runScore(s.runs, now), t = x => hm(x).slice(6);
        const wd = new Date(now + 8 * 3600e3).getUTCDay() % 6, today = !wd || now < due - 35 * 60000 ? ['info', '今天的掃描 14:40 開始'] : !r ? [now >= due ? 'bad' : 'unknown', '今天沒有觸發紀錄'] : r.man && r.day !== 'open' ? ['ok', '你確認過今天休市'] : r.ok ? [r.ok < due ? 'ok' : 'bad', `今天 ${t(r.ok)} 推播平台接受合格的收盤整理${r.ok < due ? '' : '，比 15:15 晚'}`] : r.okWas && !r.calc ? ['bad', `今天 ${t(r.okWas)} 送到的那一份，後來開市或休市的依據改過，不再算合格，要重新掃描`] : r.calc ? [now >= due ? 'bad' : 'unknown', `今天 ${t(r.calc)} 算好合格的結果，但還不能確認有送到`] : r.miss ? ['bad', '今天的結果缺資料'] : now >= due ? ['bad', '今天還沒有結果'] : ['info', '今天的掃描進行中'];
        // 準時成績記的是「那時候送到的那一版」；現在存的不是那一版、或持倉後來改過，要分開講
        const sent = r && r.ok && r.okv, now2 = sc && sc.date === day ? (s.okNow === false && sc.okAt ? '。送出之後持倉有改過，現在的結果不能再當成合格，要重新算' : s.okNow === false ? '。現在存的那一份缺資料，要重新算' : sent && sc.rid && sc.rid !== r.okv ? '。送出之後結果又更新過，現在的內容以波段帳頁為準' : '') : '';
        if (now2 && s.okNow === false && today[0] === 'ok') today[0] = 'bad';
        if (sent) today[1] += now2;
        if (s.okCopy === false) add('unknown', '合格結果的保護副本', '沒有存到。結果本身是對的，但萬一被別的寫入蓋掉，就沒有備份可以補回來');
        if (wd && s.mktOpen === false && (s.positions || []).length && now >= due - 315 * 60000 && now < due && !(r && (r.man || r.day === 'open')) && !s.runs.some(x => x.d === day && x.man)) L.push({ level: 'info', name: md(day), text: '還沒有看到今天開盤的行情。確定今天休市的話可以先按，今天就不會再推播行情待核；之後看到今天的成交，會自動改回開盤', off: day });
        add(today[0], '今天的收盤結果', `${!wd ? '週末不掃描' : today[1]}${q.n ? `。最近 ${q.n} 個平日（確認有開盤 ${q.open} 天${q.unk ? `、不能確認是不是休市 ${q.unk} 天` : ''}${q.gap ? `、沒有紀錄 ${q.gap} 天` : ''}）：15:15 前有明確通知 ${q.told} 天（包含延遲和缺資料的警告），15:15 前送到合格結果 ${q.ok} 天` : ''}`);
        if (r && r.over) add('info', md(day), `你在 ${t(r.over.man)} 按過「確認休市」，後來看到今天有開盤的資料，已經改回開盤，提醒和掃描照常`);
        if (r && r.old) add('bad', '收盤掃描的版本', '掃描程式和 Worker 的版本對不上，今天送來的結果沒有收。兩邊要更新到同一版');
        // 休市紀錄不會自動清掉，所以只列最近 100 天、或現在的持倉還會用到的
        const since = [new Date(Date.parse(day) - 100 * 864e5).toISOString().slice(0, 10), ...(s.positions || []).map(p => String(p.date || ''))].sort()[0];
        for (const x of s.runs.filter(x => x.man && x.day !== 'open' && x.d <= day && x.d >= since)) L.push({ level: 'info', name: md(x.d), text: '你確認過休市。持有天數會照這個算，按錯了可以取消（取消之後，靠它算的天數會變成待核）', off: x.d, undo: true });
        const hurt = d => { const n = (s.positions || []).filter(p => p.dchk && p.dchk.includes(md(d))).map(p => p.name); return n.length ? `。等這一天的依據：${n.join('、')}的持有天數` : ''; };
        const sick = s.runs.filter(x => x.odd).map(x => x.d);
        for (const d of sick) L.push({ level: 'unknown', name: md(d), text: '這一天的休市紀錄壞掉了，看不出你有沒有確認過，靠這一天的持有天數先待核。這一天不能直接按，請照操作說明「休市紀錄壞掉」處理' + hurt(d) });
        for (const x of q.days.filter(x => x.st !== 'open' && !sick.includes(x.d))) L.push({ level: 'unknown', name: md(x.d), text: (x.st === 'gap' ? '這個平日沒有觸發紀錄，不能確認是休市還是 Worker 沒有在跑' : '行情來源沒有這一天的資料，不能確認是不是休市') + hurt(x.d), off: x.d });
        // 持倉在等某個平日的依據，那天卻不在上面（比較久以前，或沒有觸發紀錄）：一樣給按鈕，不然沒有地方可以確認
        const full = m => { const y = +day.slice(0, 4), k = `${m[1]}-${m[2]}`; return `${`${y}-${k}` > day ? y - 1 : y}-${k}`; }, near = d => Date.parse(day) - Date.parse(d) <= 45 * 864e5;
        const wait = (s.positions || []).map(p => String(p.dchk || '').match(/^(\d\d)\/(\d\d) .*(也沒有確認過休市|休市確認取消了|那次確認已經取消)/)).filter(m => m && (near(full(m)) || !m[3].startsWith('也'))).map(full);      // 取消過的，超過 45 天也能重新確認
        for (const d of [...new Set(wait)].sort()) if (!L.some(x => x.off === d) && !sick.includes(d)) L.push({ level: 'unknown', name: md(d), text: '不能確認這一天是不是休市' + hurt(d), off: d });
      }
      if ('canAsk' in s && !s.canAsk) add('bad', '主動觸發', 'Cloudflare 沒有設定 GH_TOKEN，Worker 不能主動叫 GitHub 掃描，只能等 GitHub 自己的排程（可能晚好幾個小時）');
      if (s.editLost && s.editLost.length) add('bad', '波段帳的修改', `${s.editLost.map(x => `${hm(x.at)} 的${{ buy: '已買', sell: '已賣', edit: '修改', delete: '刪除' }[x.do] || '修改'}（${x.name} ${x.code}）`).join('、')}可能沒有存進去，請到波段帳頁看一次，沒有的話重新按`);
      const l = s.lost || {}, no = (l.unsure || 0) + (l.failed || 0) + (l.void || 0);
      add(no ? 'bad' : l.okAt ? 'ok' : 'unknown', '推播', (no ? `今天有 ${no} 則沒送到或不確定。` : '') + (l.okAt ? `平台最後一次接受是 ${hm(l.okAt)}` : '沒有成功送出的紀錄'));
    }
    add('info', '網頁版本', PAGE_VER);
    const worst = ['bad', 'unknown', 'ok'].find(k => L.some(x => x.level === k)) || 'unknown';
    return { level: worst, list: L };
  }
  // 網站上那份 worker.js 的版本 = 已合併的版本。抓不到就是 null（未確認）
  async function mergedVer() { try { const r = await fetch('worker.js', { cache: 'no-store' }); return r.ok ? ((await r.text()).match(/^const VERSION = '([^']+)'/m) || [])[1] || null : null; } catch (e) { return null; } }
  function healthHtml(h) {
    const T = { ok: ['🟢', '系統正常'], bad: ['🔴', '系統異常'], unknown: ['⚪', '有項目未確認，不能當成正常'], info: ['・', ''] };
    return `<details class="notice${h.level === 'bad' ? ' err' : ''}" id="health-box"${h.level === 'ok' ? '' : ' open'}><summary style="cursor:pointer"><b>${T[h.level][0]} ${T[h.level][1]}</b></summary><ul style="margin:6px 0 0;padding-left:18px">${h.list.map(x => `<li>${T[x.level][0]} <b>${x.name}</b>：${esc(x.text)}${x.off ? ` <button type="button" class="day-off" data-d="${esc(x.off)}"${x.undo ? ' data-undo="1">取消休市' : '>確認休市'}</button>` : ''}</li>`).join('')}</ul><div class="muted" style="margin-top:4px">這一塊由網頁自己判斷，不是 Worker 說的。只有打開這一頁、或收盤掃描跑的時候才會檢查，不是全天候監看。</div></details>`;
  }
  // 13:30 收盤了沒（收盤後不能再寫「13:20 還在下面就賣」）
  function closedToday(more = 0) { const d = new Date(clock() + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes() >= 810 + more; }

  // 收盤後看到的價格能不能叫「收盤」：成交時間要到 13:30（跟 worker.js 收盤總結同一個標準）
  const closeMs = t => { const d = new Date(t + 8 * 3600e3); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + (810 - 480) * 60000; };      // t 那一天的 13:30
  function closeWord(lv) {
    const d = lv && lv.t ? new Date(lv.t + 8 * 3600e3) : null;
    return d && lv.fin ? '收盤' : `還沒看到 13:30 的收盤價，最後看到的成交價${d ? `（${d.toISOString().slice(11, 16)}）` : ''}`;
  }
  // 滿 60 天：掃描已確認的（expire）照規則賣；今天盤中才剛滿的，要有可靠的成交價，收盤後改等收盤整理
  //   回傳 '' = 還沒滿、'sell' = 照規則賣、其他文字 = 先不要賣的原因
  function dueState(p, lv) {
    if (p.dchk) return root.STATES && root.STATES.dueNow(p) ? 'sell' : '';      // 天數待核的，只留以前確認過的到期，不推出新的
    if (p.expire) return 'sell';
    if (heldDays(p, lv) < 60) return '';
    return quoteDoubt(lv) || (closedToday() ? '今天已收盤，等收盤整理確認' : 'sell');
  }

  // 確定有成交的天數還沒滿 60，加上待核的天數才滿：只能請人核對
  function dueMaybe(p, lv) { return p.dchk ? '' : root.STATES && !p.expire && root.STATES.dayCount(p, 60, heldDays(p, lv) - (p.days || 1)) === 'maybe' ? `有 ${p.unk} 天查不到有沒有成交，可能已經滿 60 天` : ''; }
  // 持有天數待核：原因、原本的、這次算出來的（跟推播同一套文字）
  function dayWait(p) { return p.dchk && root.STATES ? root.STATES.waitText(p) : ''; }
  // 收盤跌破的寫法，跟 worker.js 的 brokeTxt 同一個意思
  function brokeTxt(p) { return `收盤跌破停損線 ${px(p.stop)}${p.brokeOn && p.brokeOn !== p.lastDate ? `（${md(p.brokeOn)} 就跌破了，還沒處理${p.zero ? `；${md(p.lastDate)} 整天沒有成交${p.lt && p.lp ? `，最後成交 ${md(p.lt)} 收 ${px(p.lp)}` : ''}` : ''}）` : ''}`; }

  // 即時價（證交所基本市況報導，透過 Worker 代抓）
  async function livePrices(list) {
    if (!list.length) return {};
    const ex = list.map(p => `${p.mkt === 'otc' ? 'otc' : 'tse'}_${p.code}.tw`).join('|');
    const u = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${Date.now()}`;
    const r = await fetch(worker() + '/?url=' + encodeURIComponent(u), { cache: 'no-store' });
    const j = await r.json();
    const out = {};
    for (const m of j.msgArray || []) {
      // ts = 1 是試撮，不算成交。成交價看不懂、沒有成交量卻有成交價、時間不在交易時段的也不算（跟 worker.js 的 factsOf 同一套）
      const T = root.STATES, at = tradeAt(m), v = T.tradedOf(m.v), p = T.realPos(m.z), odd = (p == null && !T.noVal(m.z)) || (v === false && !T.noVal(m.z)), real = String(m.ts) === '1' || odd || (at && !T.inSession(at, closeMs(at))) ? null : p, range = !(T.noVal(m.h) && T.noVal(m.l));
      const traded = real != null || v === true, fin = real != null && v === true && !!at && T.closeOk(at, closeMs(at)), trd = !at || odd ? undefined : real != null ? true : v === false && range ? undefined : v, bid = real == null;
      const z = bid ? T.realPos(String(m.b || '').split('_')[0]) : real;   // 剛好沒成交時用買價
      if (z != null) out[m.c] = { z, bid, traded, trd, fin, y: T.realPos(m.y), u: T.realPos(m.u), w: T.realPos(m.w), t: at };
    }
    return out;
  }
  // 今天除權息時，停損線要乘的比例（沒有就是 1）。跟 worker.js 的 exRatio 同一套，改這裡要一起改
  function exRatio(p, lv, today) {
    if (!lv || !p.adj || !p.last || !p.lastDate || p.lastDate >= today) return 1;
    if (lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) !== today) return 1;
    if (!prevDay || p.lastDate !== prevDay || !(lv.y > 0)) return 1;
    let r = lv.y < p.last ? lv.y / p.last : 1;
    if (lv.u && lv.w) { const m = (lv.u + lv.w) / 2 / p.last; if (m < 0.985) r = Math.min(r, m); }
    return r < 0.997 && r > 0.5 ? r : 1;
  }
  // 這檔要不要先人工核對？要的話回傳原因（跟 worker.js 的 swingDoubt 同一套 hard 規則，改這裡要一起改）
  function needCheck(p, lv) {
    if (p.chk === 'halt' && lv && lv.trd === true) p = { ...p, chk: null };      // 恢復交易了，改看今天的參考價
    if (p.chk || /減資|分割/.test(p.err || '')) return p.err || '收盤掃描標記這檔要先核對';
    const today = todayYmd();
    const live = lv && lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) === today;
    if (live && p.adj && p.last && p.lastDate && p.lastDate < today) {
      const prev = !!prevDay && p.lastDate === prevDay;
      const ref = lv.y > 0 ? lv.y : lv.u && lv.w ? (lv.u + lv.w) / 2 : null, q = ref ? ref / p.last : null;
      if (q && (q <= 0.89 || q >= 1.11 || (prev && q > 1.015))) return `今天參考價 ${px(ref)} 跟上次收盤 ${px(p.last)} 差太多，可能是減資、分割或換股`;
      // 沒有可靠的比對基準：平常不吵，價格靠近停損線、或快滿 60 天時才要先核對
      if ((p.stop && lv.z < p.stop * 1.02) || heldDays(p, lv) >= 60) {
        if (!(lv.y > 0)) return '今天查不到參考價，不能確認有沒有除權息或減資';
        if (!prev) return `停損線是 ${md(p.lastDate)} 算的，${prevDay ? '不是上一個交易日' : '現在不能確定上一個交易日是哪一天'}，之後可能有除權息還沒換算`;
      }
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
  // 今天是第幾天：今天真的有成交才多算一天（停牌不算進 60 天）。天數待核的停在上次確認的那一天
  function heldDays(p, lv) {
    const today = todayYmd(), live = lv && lv.traded && lv.t && new Date(lv.t + 8 * 3600e3).toISOString().slice(0, 10) === today;
    return (p.days || 1) + (!p.dchk && live && p.lastDate && p.lastDate < today ? 1 : 0);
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

  root.WAR = { PAGE_VER, stateOf, scanGaps, daysText, coverNote, health, healthHtml, mergedVer, closeWord, dueState, dueMaybe, dayWait, brokeTxt, stopNote, renderNav, worker, getKey, setKey, api, call, NO_BUY, canBuy, radarSafe, tick, px, idx, pct, money, sharesTxt, esc, md, todayYmd, swingCfg, setSwingCfg, swingSize, cashLeft, livePrices, quoteDoubt, closedToday, pushNote, exRatio, liveStop, needCheck, heldDays, marketOpen, stats };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', renderNav);
})(typeof window !== 'undefined' ? window : globalThis);
