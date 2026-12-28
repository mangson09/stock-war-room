/*
 * 首頁最上面：給完全不懂股票的人看，只講今天要不要動手、哪一檔、做什麼、多少錢。其他的收在「想看更多」
 *   畫面上不能出現沒解釋的術語。資料讀不到、過期、通知停了，一定要大字講，不能為了簡單藏起來
 *   只整理已經有的資料，不發明新的買賣規則。沒有證據的（目標價、預期報酬、前三名可信度）直接寫沒有，不補數字
 *   掛單表能不能用的判斷（tableState）首頁和處理帳頁共用；天數規則要跟 worker.js 一樣（swing/test-today.js 會比對）
 */
(function (root) {
  'use strict';
  const MAX_AGE = 4, DAY = 86400000;                 // 跟 worker.js 的 ORDERS_MAX_AGE_DAYS 一樣
  const wk = d => new Date(d).getUTCDay() % 6 !== 0; // 是不是平日
  const md = d => String(d || '').slice(5, 10).replace('-', '/');
  const realDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d));
  const twDay = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10), twMin = t => { const d = new Date(t + 8 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  // 這張表最晚哪一個平日還會提醒（跟 worker.js 的 lastTableDay 同一套）
  function lastDay(date) { let t = Date.parse(date) + MAX_AGE * DAY; while (!wk(t)) t -= DAY; return new Date(t).toISOString().slice(0, 10); }

  // 掛單表現在的狀況。o = /orders 的回覆（讀不到就 null）、today = YYYY-MM-DD
  //   k：lost 讀不到、safe 安全模式、chk 還原後還沒確認、none 沒有表、old 過期、last 只用到今天、ok 正常
  function tableState(o, today) {
    if (!o || !Array.isArray(o.rows)) return { k: 'lost', level: 'unknown', text: '掛單表讀不到，不能確認到價和停損會不會提醒' };
    if (o.chk === 'safe') return { k: 'safe', level: 'bad', text: '戰情室在安全模式，掛單表的價位都不會提醒' };
    if (o.chk) return { k: 'chk', level: 'bad', text: '掛單表是還原的，還沒確認，到價不會提醒' };
    if (!o.rows.length) return { k: 'none', level: 'warn', text: '現在沒有掛單表，不會有到價和停損提醒' };
    if (!realDay(o.date)) return { k: 'lost', level: 'unknown', text: '掛單表沒有寫是哪一天的，不能確認還有沒有效' };
    const n = Math.round((Date.parse(today) - Date.parse(o.date)) / DAY), end = lastDay(o.date);
    if (n > MAX_AGE) return { k: 'old', level: 'bad', n, end, text: `掛單表過期了（${md(o.date)} 的，過了 ${n} 天）：到價、停損提醒和 13:32 收盤對照都已經停了` };
    const hold = o.needLost ? '參考價紀錄讀不到，不能確認每一檔都會提醒' : (o.need || []).length ? `${o.need.map(x => x.name || x.code).join('、')}還沒確認，這幾檔不會照表提醒` : '';
    if (today >= end) return { k: 'last', level: 'warn', n, end, text: `掛單表（${md(o.date)} 的）${today > end ? '已經用完' : '只用到今天'}，下一個交易日起，到價和停損都不會提醒${hold ? '。' + hold : ''}` };
    if (hold) return { k: 'ok', level: 'warn', n, end, hold, text: `掛單表（${md(o.date)} 的）${hold}` };
    return { k: 'ok', level: 'ok', n, end, text: `掛單表有效（${md(o.date)} 的，照平日算最晚用到 ${md(end)}）` };
  }
  // 掛單表＝每檔股票「漲到多少賣、跌到多少賣」的表。表有問題時，要做的事
  const RENEW = ['在 Claude 的對話裡說「更新掛單表」，他會算好一份給你，你不用自己填', '複製整份表，按下面的藍色按鈕，貼到框框裡（舊的先刪掉）。看一下檔數和 Claude 給的一樣', '按框框下面的「存到 Worker」。出現 ✅，檔數也對，才算恢復。出現 ⚠ 或沒有 ✅，就把畫面傳給 Claude'];
  const TABLE = '掛單表就是寫著每檔股票「漲到多少要賣、跌到多少要賣」的表。';
  const PASTE = ['holdings.html#orders-box', '打開貼表的頁面'];
  const steps = L => `<ol>${L.map(x => `<li>${x}</li>`).join('')}</ol>`;
  // 處理帳頁最上面那一條。正常就不顯示
  function tableBanner(o, today) {
    const T = tableState(o, today);
    if (T.k === 'ok') return '';      // 有還沒確認的，頁面另外有紅框逐檔列出
    return `<div class="notice ${T.level === 'bad' ? 'err' : 'warn'}"><b>${T.level === 'bad' ? '⛔' : '⚠'} ${T.text}。</b>${['old', 'last', 'none'].includes(T.k) ? '怎麼恢復：① ' + RENEW[0] + '。② 複製整份表，貼到下面「📌 掛單價推播」的框框裡（舊的先刪掉）。③ ' + RENEW[2] + '。' : ''}</div>`;
  }

  // ── 第 1、2 題：今天適不適合進場、做多做空還是空手 ──
  function entry({ S, radar, now, W }) {
    const no = why => ({ go: false, head: '今天不適合進場', side: '空手，不買新的', why }), sc = S && S.scan;
    if (!S) return { go: false, head: '讀不到資料，今天先不操作', side: '空手，不買新的', why: '戰情室的資料讀不到，不能判斷' };
    if (S.maint || S.locked || S.safe) return no('戰情室現在停用中');
    if (!W.canBuy(S)) return no('這是你之前決定的：先暫停買股票');
    if (!sc) return no('今天的資料還沒有準備好');
    const D = dataState(S, now);
    if (D.level === 'bad' || D.level === 'unknown') return no(D.text);
    if (W.scanGaps(sc).length) return no('今天的資料缺了一部分');
    if (!sc.buyOk) return no('整個股市正在往下走');
    if (radar && ((radar.cover || {}).weak || (radar.A || {}).swingMult === 0)) return no((radar.cover || {}).weak ? '判斷股市好壞的資料不夠' : '整個股市的狀況不好');
    const P = S.positions || [], L = (sc.cands || []).filter(c => c.limit > 0 && c.stop > 0 && !P.some(p => p.code === c.code)), free = 8 - P.length;
    if (free <= 0) return no('手上的股票已經夠多了（最多 8 檔）');
    if (!L.length) return no('今天沒有符合條件的股票');
    return { go: true, head: `有 ${Math.min(L.length, free)} 檔符合波段帳規則`, side: '只做多，小部位', why: '照規則可以買，但這套規則的回測還沒證明能長期贏過大盤', list: L.slice(0, Math.min(3, free)) };
  }

  // ── 資料是哪一天的 ──
  function dataState(S, now) {
    const sc = S && S.scan;
    if (!sc || !realDay(sc.date)) return { level: 'unknown', text: '還沒有收盤掃描的資料' };
    const today = twDay(now), late = wk(Date.parse(today)) && twMin(now) >= 915, d = md(sc.date);
    if (sc.date > today) return { level: 'bad', text: `收盤資料的日期（${d}）比今天還晚，不正常` };
    if (sc.date === today) return { level: 'ok', text: `收盤資料是今天（${d}）的` };
    if (!S.prevDay) return { level: 'unknown', text: `收盤資料是 ${d} 的，現在不能確定是不是上一個交易日` };
    if (sc.date < S.prevDay) return { level: 'bad', text: `收盤資料是 ${d} 的，太舊了，上一個交易日是 ${md(S.prevDay)}` };
    if (late) return { level: 'warn', text: `收盤資料還是 ${d} 的，今天的還沒算好（今天休市的話就是正常）` };
    return { level: 'ok', text: `收盤資料是 ${d}（上一個交易日）的，正常${wk(Date.parse(today)) ? '。今天的要 14:45 之後才會有' : ''}` };
  }

  // ── 每一檔現在要做什麼 ──
  //   k：do 要動手、ask 要先查清楚、wait 先不要動等通知、near 快到了但不用動、blind 看不到價格、calm 不用動
  const HOURS = [600, 660, 720, 780], hhmm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const SPLIT = '公司可能發股利、減資或分割，股價的算法變了，原本訂的價錢不能直接用';
  // 處理帳（掛單表裡的）。表有效才對照。alarm = Telegram 通知正不正常
  const lot = d => Math.round(d * 1000).toLocaleString('en-US');      // 一張（1,000 股）差多少錢
  const LOOK = '打開元大 App，先看這檔的「委託」：已經有賣單在等成交，就不要再掛', UNSURE = '看不清楚，就先不要賣，把這個畫面傳給 Claude';
  //   今天的價格能不能用：回傳 '' = 可以，其他文字 = 看不清楚的原因。盤中一定要有今天、15 分鐘內的成交價
  function priceDoubt(x, now, W) {
    const m = twMin(now), work = wk(Date.parse(twDay(now)));
    if (!x || !(x.z > 0)) return '看不到現在的價格';
    if (!(x.t && twDay(x.t) === twDay(now))) return !work || m < 540 ? 'old' : m < 555 ? '剛開盤，還沒看到今天的成交價，過幾分鐘再看' : '沒看到今天的成交價（今天放假的話就是正常）';
    return W.quoteDoubt(x) ? '價格可能不是最新的' : '';
  }
  //   o.seen = Worker 今天的紀錄（worker.js 的 seenOf）：提醒過什麼、整點收盤、存表前到過的高低點
  function orderItems(o, live, now, W, alarm = true) {
    const today = twDay(now), T = tableState(o, today), p = v => (typeof v === 'number' && v > 0 && isFinite(v) ? v : null), m = twMin(now), shut = m >= 810;
    if (T.k !== 'ok' && T.k !== 'last') return [];
    const need = new Set((o.need || []).map(x => x.code)), $ = v => W.px(v) + ' 元', n = {}, S = o.seen || {}, from = S.from || Date.parse(o.set) || 0, day0 = now + 8 * 3600e3 - (now + 8 * 3600e3) % 864e5 - 8 * 3600e3, mid = twDay(from) === today && from > day0 + 540 * 60000, told = S.told || [];
    for (const r of o.rows) n[r.code] = (n[r.code] || 0) + 1;
    return o.rows.filter((r, i) => o.rows.findIndex(x => x.code === r.code) === i).map(r => {
      const x = live[r.code], stop = p(r.stop), b1 = p(r.b1), b2 = p(r.b2), out = (k, act, why, st = [], tip = {}) => ({ k, name: String(r.name || r.code), code: r.code, act, why, steps: st, own: true, z: x && x.z > 0 ? x.z : null, stop, ...tip, ...(st === RENEW ? { link: PASTE } : {}) });
      if (n[r.code] > 1) return out('ask', '先不要賣，重新存一次掛單表', '這檔在掛單表裡出現兩次，不知道該照哪一個價錢', RENEW);
      if (['b1', 'b2', 'keep', 'stop'].some(k => r[k] != null && r[k] !== '' && r[k] !== '-' && !p(r[k]))) return out('ask', '先不要賣，重新存一次掛單表', '掛單表裡這檔有看不懂的價錢', RENEW);
      if (o.needLost || need.has(r.code)) return out('ask', '先不要賣，先查一件事', o.needLost ? '現在查不到公司有沒有發股利或減資，不能確定訂好的價錢還能不能用' : SPLIT, ['打開「📦 處理帳」頁，把上面的紅字畫面傳給 Claude', '他會告訴你價錢要不要改']);
      const bad = priceDoubt(x, now, W), isToday = !!x && !!x.t && twDay(x.t) === today, z = x && x.z > 0 ? $(x.z) : '', under = stop && x && x.z > 0 && x.z < stop, by1h = r.stopBy !== 'close';
      const lose = x && x.w && x.w < x.z ? `今天最低只能跌到 ${$(x.w)}（一天能跌的底線）。真的跌到那裡，每張（1,000 股）會再少 ${lot(x.z - x.w)} 元` : '每再跌 1 元，每張（1,000 股）會再少 1,000 元';
      const cur = x && x.z > 0 ? (x.kept ? `${hhmm(twMin(x.t))} 成交在 ${z}（之後還沒有新的成交）` : `現在 ${z}`) : '', CHECK = [LOOK, '再看「成交」：今天已經賣掉的，要扣掉'];
      // 整點停損：先看剛收完的那一根（10:00、11:00、12:00、13:00）。存表之後才收完的才算
      const end = by1h && !shut ? [...HOURS].reverse().find(h => h <= m) : null, endMs = end ? day0 + end * 60000 : 0, bar = end && from < endMs && S.bar && S.bar.end === end && S.bar.c ? S.bar.c[r.code] : null;
      const now1 = byTable();
      // 今天的整點停損通知：h = 停損成立、hNr = 又一次或跟別則重疊，請核對、hn = 沒有成交價，請核對
      //   停損價一樣、都看整點、而且是這張表生效之後才送的，才算這張表的。其他是換表之前的，不能套到新的停損價
      const N = told.map(k => { const g = k.match(/^(\w+):h(n?)(\d+)(r?):(.+)$/); return g && g[1] === r.code ? { end: +g[3], ask: !!(g[2] || g[4]), stop: +g[5], at: (S.at || {})[k] || day0 + g[3] * 60000, unsure: (S.unsure || []).includes(k) } : null; }).filter(Boolean).sort((p, q) => q.end - p.end);
      const mine = N.filter(v => by1h && v.stop === stop && v.at > from), sure = mine.find(v => !v.ask), v = sure || mine[0], TG = '打開 Telegram，找今天這檔「1 小時收盤跌破停損」的通知';
      if (v && (sure || !now1.breach)) return out('ask', shut ? '看一下今天賣掉了沒' : v.ask ? '先看 Telegram 那一則，核對這檔' : v.unsure ? '先核對停損，不要等收盤' : '停損到了，照 Telegram 那一則處理',
        `${hhmm(v.end)} 收完的那一小時，收在停損價 ${$(stop)} 下面${v.ask ? '。但 Telegram 那一則是請你核對，不是直接叫你賣' : v.unsure ? '。Telegram 可能通知過，但不確定有沒有送到' : ''}${bad || !x ? '' : under ? `。${cur}` : `。${cur}，又漲回來了`}`,
        shut ? [...CHECK, '還沒賣掉的，今天不用補。看 13:32 的 Telegram 通知，照上面寫的做'] : [TG, ...CHECK, `還沒處理的，13:30 前照那一則做。${under || bad ? '' : '現在漲回來了，先不要急著賣。'}找不到通知，馬上把這個畫面傳給 Claude`], { hot: true, risk: true, lose: under && !bad ? lose : '' });
      if (N.length && !now1.breach) return out('ask', '先查先前的委託和成交', `今天換掛單表或恢復之前，Telegram 有一則這檔的${N[0].ask ? '核對' : '停損'}通知，那時的停損價是 ${$(N[0].stop)}。那一則不能套到現在這張表。${stop ? `現在的停損價是 ${$(stop)}，看${by1h ? '整點' : '收盤'}` : '現在這張表沒有訂停損價'}${bad ? `。${bad}` : `。${cur}`}`,
        [...CHECK, shut ? '還沒賣掉的，今天不用補' : '之前掛的單還在等，先不要再掛，把這個畫面傳給 Claude', ...(now1.k === 'wait' ? [`照現在這張表：${now1.act}`] : ['沒有掛單、也沒有賣掉，就不用補，之後照現在這張表看'])], { hot: true, ...(under && !bad ? { risk: true, lose } : {}) });
      return now1;

      function byTable() {
      if (bar > 0 && stop && bar < stop && bad !== 'old') {
        const after = !bad && x.t >= endMs, why = `${hhmm(end)} 收完的那一小時收在 ${$(bar)}，低於停損價 ${$(stop)}`, st = ['打開 Telegram，看這檔有沒有「1 小時收盤跌破停損」的通知。有，就照那一則做', ...CHECK, '沒有通知，馬上把這個畫面傳給 Claude，13:30 前要決定'];
        if (after && under) return out('ask', '停損到了，先核對，不要等收盤', `${why}，${cur}`, st, { hot: true, risk: true, lose, breach: true });
        // 整點之後還沒有成交：之前的價格不能證明現在還在停損價下面
        if (!after) return out('ask', '先核對停損，不要等收盤', `${why}。但還沒看到 ${hhmm(end)} 之後的成交價${isToday && z ? `（最後看到的是 ${hhmm(twMin(x.t))} 的 ${z}）` : ''}，不能確定現在還在不在下面`, st, { hot: true, risk: true });
      }
      if (bad === 'old') return under ? out('ask', '開盤前先確認要不要賣', `上次的價格是 ${z}，低於停損價 ${$(stop)}`, ['找出上一個開盤日 13:32 的 Telegram 通知，上面寫要賣才賣', '找不到或看不懂，就把這個畫面傳給 Claude'], { risk: true }) : out('calm', '', '今天還沒有人成交');
      if (bad) return out('blind', '', `${bad}${under && isToday ? `，而且最後看到的 ${z} 已經低於停損價 ${$(stop)}` : ''}`);
      if (under) {
        const next = by1h ? HOURS.find(h => h > m) : null, close = [alarm ? '看今天 13:32 的 Telegram 通知，上面寫要賣才賣' : 'Telegram 通知可能收不到：13:32 之後把這個畫面傳給 Claude'], low = `${cur}，低於停損價 ${$(stop)}`, tip = { risk: true, lose };
        if (shut) return out('wait', '現在先不要賣，看 13:32 的通知', low, close, { risk: true });
        // 剛收完的那一小時還不知道收在哪裡：不能跳過它去等下一個整點
        if (end && from < endMs && !(bar > 0)) return m < end + 10 && alarm
          ? out('wait', `現在先不要賣，先看 ${hhmm(end)} 的通知`, `${low}。剛過 ${hhmm(end)}，要看這一小時收在哪裡`, ['打開 Telegram，有這檔「跌破停損」的通知，就照那一則做', `到了 ${hhmm(end + 10)} 還沒有通知，就把這個畫面傳給 Claude`], tip)
          : out('ask', `先核對 ${hhmm(end)} 有沒有跌破`, `${low}。還查不到 ${hhmm(end)} 收完的那一小時收在哪裡，不能確定要不要賣`, [`打開 Telegram，找今天 ${hhmm(end)} 之後這檔的通知。有，就照那一則做`, '沒有通知，馬上把這個畫面傳給 Claude。先不要自己賣，也不要放著不管'], { ...tip, hot: true });
        if (!next) return out('wait', '先不要賣，等收盤', `${low}${by1h ? `。${hhmm(end || 780)} 那一次沒有跌破，再來看收盤` : '。這檔的規則是看收盤價'}`, close, tip);
        return out('wait', '現在先不要賣，等 Telegram 通知', `${low}（事先訂好的認賠價）。規則是等到 ${hhmm(next)}，還低於 ${$(stop)} 才賣，免得只是跌一下就賣掉`, alarm ? ['今天如果已經收到這檔「跌破停損」的通知，就照那一則做', `還沒收到，就等 ${hhmm(next)} 過後再看 Telegram。有通知才賣。到了 ${hhmm(next + 10)} 沒有通知、價格又還低於 ${$(stop)}，就把這個畫面傳給 Claude`] : [`Telegram 通知可能收不到：${hhmm(next)} 過後自己打開元大 App 看，還是低於 ${$(stop)} 就問 Claude`], tip);
      }
      // 到價：盤中才存的表，存表之前到過的高點不算（跟 Worker 一樣）
      const b0 = (S.base || {})[r.code], hi = Math.max(x.h || 0, x.z), up = v => v && (mid ? (x.t > from && x.z >= v) || (!!b0 && x.h >= v && !(b0.h >= v)) : hi >= v), H = [b1, b2].filter(up), was = !H.length && [b1, b2].filter(v => v && hi >= v)[0];
      const blur = mid && !b0 && !H.length && [b1, b2].filter(v => v && hi >= v)[0];
      if (blur && !shut) return out('ask', '先核對，不要直接掛單', `今天到過賣價 ${$(blur)}，但不知道是存這張掛單表之前還是之後`, [LOOK, '等 2 分鐘再按「↻ 更新」。還是一樣，就把這個畫面傳給 Claude'], { cut: true });
      if (H.length) {
        const top = H[H.length - 1], other = H.some(v => told.some(k => k.startsWith(`${r.code}:${v === b1 ? 'b1' : 'b2'}`) && +k.split(':')[2] !== v)), mon = (S.mon || []).includes(r.code), part = `那一份的張數，用一開始就分好的（例如原本 9 張、分三份，一份就是 3 張）。不要拿剩下的再除以三`;
        if (shut) return out('ask', '看一下有沒有賣掉', `今天最高到過 ${$(hi)}，到了事先訂好的賣價 ${H.map($).join('、')}`, ['打開元大 App 看這檔今天有沒有賣掉', '沒賣掉也沒關係，今天不用補，明天再看這一頁'], { cut: true });
        if (S.lost || other || mon) return out('ask', '先核對，不要直接掛單', `今天到了賣價 ${H.map($).join('、')}。${S.lost ? '但讀不到今天提醒過什麼' : '但今天前面已經有一則叫你處理這檔的通知'}，可能已經賣過了`, [LOOK, '再看「成交」：這一份今天賣掉了，就不用再做', '兩邊都沒有，把這個畫面傳給 Claude，先不要自己掛'], { cut: true });
        if (H.length > 1) return out('ask', `${$(H[0])}和 ${$(top)}都到了，一份一份核對`, `今天最高到過 ${$(hi)}。每個價錢各賣一份，不是只賣一次`, [LOOK, `再看「成交」：${$(H[0])}那一份、${$(top)}那一份，各賣了沒。以前就賣掉的也算`, `分不成三份、只賣掉一部分，或${UNSURE}`, `前面都清楚了，只有「沒賣掉、也沒有單在等」的那一份，才用那一份的價錢掛「限價」賣出。${part}`], { cut: true });
        return out('do', `賣掉原本的三分之一，價格 ${$(top)}`, `股價今天漲到過 ${$(hi)}。掛單表上訂好漲到 ${$(top)} 就賣一份`, [LOOK, '再看「成交」：這一份已經賣掉了，就不用再做', `分不成三份（例如只有 1 張）、只賣掉一部分，或${UNSURE}`, `前面都清楚、兩邊都沒有，才下一張「賣出」的單：選「限價」，價格填 ${W.px(top)}。${part}`], { cut: true,
          fail: '到 13:30 還沒賣掉就算了，不要改低價去追，明天早上再看這一頁。單子填錯了，要先取消、確定取消了，才能重下',
          lose: stop && top > stop ? `沒賣的那些，如果之後從 ${$(top)} 跌到停損價 ${$(stop)}，每張（1,000 股）會少 ${lot(top - stop)} 元。突然大跌會更多` : '這檔沒有訂停損價，算不出來' });
      }
      if (was) return out('near', '', `今天在存這張掛單表之前到過 ${$(was)}，那次不算，${cur}，先不用賣`);
      if (stop && x.z / stop < 1.02) return out('near', '', `快跌到停損價 ${$(stop)}（${cur}），還不用賣`);
      const nx = b1 && x.z < b1 ? b1 : b2 && x.z < b2 ? b2 : null;
      if (nx && nx / x.z < 1.02) return out('near', '', `快漲到賣價 ${$(nx)}（${cur}），到了會通知你`);
      return out('calm', '', '');
      }
    });
  }
  // 波段帳的持股：規則跟波段帳頁一樣，時間照 Worker 的通知，只是換成白話
  //   c.prev = 上一個交易日（'' = 不能確定）、c.asked = 今天 Telegram 叫過的持倉 id
  function posItems(P, price, scan, now, W, c = {}) {
    const today = twDay(now), m = twMin(now), work = wk(Date.parse(today)), pre = work && m < 540, open = work && m >= 540 && m < 810, $ = v => W.px(v) + ' 元';
    return P.map(p => {
      const lv = price[p.code], stop = W.liveStop(p, lv), bad = priceDoubt(lv, now, W), live = !bad, thin = !!(lv && lv.kept), scanned = !!scan && p.lastDate === scan.date && (c.prev === undefined || p.lastDate === today || p.lastDate === c.prev), z = live ? lv.z : p.last, out = (k, act, why, st = [], tip = {}) => ({ k, name: p.name, code: p.code, act, why, steps: st, ...tip });
      const cur = live && thin ? `${hhmm(twMin(lv.t))} 成交在 ${$(z)}（之後還沒有新的成交）` : live ? `現在 ${$(z)}` : `上次收盤 ${$(z)}`;
      const cnt = p.sf && Math.abs(p.sf - 1) > 1e-6 ? '（股數看元大 App）' : `（全部都沒賣就是 ${Number(p.shares).toLocaleString('en-US')} 股）`;
      const CHECK = [LOOK, '再看「成交」：已經賣掉的股數要扣掉，只算還沒賣的'], DONE = '全部賣完，才到「📈 波段帳」頁按「已賣」。只賣掉一部分，先不要按，問 Claude';
      const lose = p.sf && Math.abs(p.sf - 1) > 1e-6 ? '越晚賣可能少越多。股數有變動過，這裡算不出來' : `越晚賣可能少越多：每再跌 1 元，就再少 ${Math.round(p.shares).toLocaleString('en-US')} 元`;
      const sell = (at, why, fail) => out('do', `全部賣掉，價格 ${$(at)}`, why, [...CHECK, `確定還有沒賣、也沒有單在等的，才下一張「賣出」的單：選「限價」，價格填 ${W.px(at)}，數量填還沒賣掉的股數${cnt}。不到 1,000 股，要先選「零股」`, DONE], { fail, lose, hot: true });
      const REDO = '先看賣掉幾股。要改價錢，先取消舊的單，確定取消了，再用還沒賣掉的股數重掛', AFTER = '到 13:30 還沒賣掉：不到 1,000 股的，13:40 到 14:30 可以掛「盤後零股」，只掛還沒賣掉的股數。其他的先問 Claude';
      const chk = W.needCheck(p, lv);
      if (chk) return out('ask', '先不要賣，先查一件事', p.chk === 'halt' ? '這檔可能暫停交易' : SPLIT + '；也可能是資料還不完整', ['到「📈 波段帳」頁，把這檔的畫面傳給 Claude', '他確認之前，不要照舊的價錢賣']);
      // 今天 Telegram 已經叫過：不管現在漲跌，都先核對，不再叫一次
      if ((c.asked || []).includes(p.id)) return out('ask', '今天已經通知過，先看賣掉了沒', `Telegram 今天叫過你賣這檔${live ? `，${cur}` : ''}`, [...CHECK,
        open ? '還有沒賣的，13:30 前照那一則通知做。有單在等，就不要再掛' : m >= 820 && m < 870 ? '還有沒賣的：那一則如果寫「改掛盤後零股」，不到 1,000 股的在 14:30 前可以掛，只掛還沒賣掉的股數' : m >= 810 && m < 820 ? '還有沒賣的：那一則如果寫「改掛盤後零股」，13:40 到 14:30 可以掛，只掛還沒賣掉的股數' : '還有沒賣的，今天不用再掛。明天早上 8:30 再看這一頁', DONE], { hot: true });
      // 上一次收盤就確定要賣的：開盤前掛好；盤中看得到現在的價格才寫價錢
      const since = p.broke ? `收盤價跌破停損價 ${$(p.stop)}` : p.expire ? '已經抱滿 60 天，照規則要賣' : '';
      if (since) {
        if (open ? live && !thin : scanned) return sell(open ? z : p.last, `${since}。${pre ? '今天 9:00 開盤前掛好' : open ? '現在就掛，13:30 前要賣掉' : '下一個開盤日的早上 9:00 前掛好'}`, open || pre ? `快收盤了（13:20）還沒賣掉，${REDO}。收盤後還有沒賣的，明天早上再看這一頁` : REDO);
        return out('ask', '要賣，但先看現在的價格', `${since}。但${open ? bad || '現在這一刻只有買價，沒有新的成交價' : '這裡的收盤價可能是舊的'}，所以不寫價錢`, [...CHECK, '還有沒賣的，看元大 App 上現在的價格，把畫面傳給 Claude，馬上決定用多少錢賣'], { hot: true });
      }
      if (open && !live) {
        const maybe = p.expireTomorrow && p.lastDate < today || W.heldDays(p, lv) >= 60;
        return maybe ? out('ask', '今天可能要賣，先看現在的價格', `今天有成交的話就抱滿 60 天，但${bad}`, ['打開元大 App 看這檔今天有沒有成交', '13:15 之後再看這一頁和 Telegram。還是看不到價格，就把畫面傳給 Claude'])
          : out('blind', '', `${bad}${lv && lv.t && twDay(lv.t) === today && stop && lv.z < stop ? `，而且最後看到的 ${$(lv.z)} 已經低於停損價 ${$(stop)}` : ''}`);
      }
      if (!open && !live && !scanned) return out('blind', '', bad === 'old' || !bad ? '看不到最近的收盤價' : bad);
      // 這一刻只有買價：剛才的成交價（15 分鐘內）夠用來看有沒有事，不能拿來寫賣單的價錢
      const noPx = why => out('ask', '要賣，但先看現在的價格', `${why}。但現在這一刻只有買價，沒有新的成交價，所以不寫價錢`, [...CHECK, '還有沒賣的，看元大 App 上現在的價格，把畫面傳給 Claude，馬上決定用多少錢賣'], { hot: true });
      // 今天滿 60 天（天數確定的）先看：13:15 起才叫，跟 Worker 一樣，13:25 前寫 13:25、之後寫 13:30。同時低於停損價，也只叫一次，不往後延
      const sure60 = !p.dchk && !W.dueMaybe(p, lv), is60 = sure60 && W.heldDays(p, lv) >= 60, low = stop && z < stop;
      if (open && is60 && m >= 795) return thin ? noPx(`今天抱滿 60 天，照規則要賣${low ? `。剛才的成交價也低於停損價 ${$(stop)}` : ''}`)
        : sell(z, `今天抱滿 60 天，照規則要賣${low ? `，現在也低於停損價 ${$(stop)}` : ''}。${m < 805 && !(low && m >= 800) ? '13:25' : '13:30'} 前要賣掉`, low && m >= 800 ? AFTER : '13:30 收盤還沒賣掉，今天先不用補，明天早上再看這一頁');
      if (work && m < 795 && (is60 || (sure60 && p.expireTomorrow && p.lastDate < today))) return out('wait', '現在不用動，13:15 再確認要不要賣', `${is60 ? '今天抱滿 60 天，照規則要賣，但 13:15 才開始' : '今天有成交的話，就抱滿 60 天'}${low ? `。${cur}，也低於停損價 ${$(stop)}` : ''}`, ['13:15 再打開這一頁，照上面寫的做。Telegram 也會通知你', '不要提前賣'], { due: true });
      if (stop && z < stop) {
        if (open && m >= 800 && thin) return noPx(`已經過 13:20，剛才的成交價低於停損價 ${$(stop)}`);
        if (open && m >= 800) return sell(z, `已經過 13:20，還低於停損價 ${$(stop)}。現在就掛，13:30 前要賣掉`, AFTER);
        return out('wait', open || pre ? '先不要賣，13:20 再看一次' : '現在先不要賣，等收盤整理', `${cur}，低於停損價 ${$(stop)}`, [open || pre ? `13:20 還低於 ${$(stop)}，這裡會變成「全部賣掉」，到時候再賣` : '等下午的收盤通知，上面寫要賣才賣。晚一點再打開這一頁']);
      }
      if (p.dchk || W.dueMaybe(p, lv)) return out('ask', '查一下抱了幾天', '不能確定這檔抱滿 60 天了沒。不是叫你賣', ['到「📈 波段帳」頁，把這檔的畫面傳給 Claude']);
      if (is60) return out('wait', '現在先不要賣，等收盤整理', '今天抱滿 60 天，已經收盤了', ['等下午的收盤通知，照上面寫的做']);
      if (p.expireTomorrow) return out('near', '', work && m < 810 && p.lastDate < today ? '今天有成交的話就抱滿 60 天。13:15 之後再打開這一頁看要不要賣' : '下一個開盤日就抱滿 60 天，那天 13:15 之後要賣。今天不用動');
      if (stop && z / stop < 1.02) return out('near', '', `快跌到停損價 ${$(stop)}（${cur}），還不用賣`);
      return out('calm', '', '');
    });
  }
  // 同一檔在兩本帳都有：分不清哪些股票可以賣。會讓人下單的步驟全部換成先分帳，壞消息（跌破、到期）照樣講
  function crossBook(A, B) {
    const both = new Set(A.map(x => x.code).filter(c => B.some(y => y.code === c))), SPLIT2 = '再看「成交」和手上還剩幾股。這檔在兩本帳都有，先分清楚每一本各剩幾股';
    return [...A, ...B].map(x => {
      if (!both.has(x.code)) return x;
      if (x.k === 'wait') return { ...x, both: true, steps: [...x.steps, '這檔在兩本帳都有：真的要賣之前，先把這個畫面傳給 Claude，分清楚是哪一本的股票'] };
      if (x.k !== 'do' && !(x.k === 'ask' && (x.cut || x.hot || x.risk))) return { ...x, both: true };
      return { ...x, both: true, k: 'ask', act: x.hot || x.risk ? '要處理，但先分清楚是哪一本帳' : '先分清楚，再決定要不要賣', why: `${x.why}。但這檔在兩本帳都有，不能確定哪些股票可以賣`,
        steps: [LOOK, SPLIT2, ...(x.hot || x.risk ? ['今天 Telegram 有這檔的通知，也一起拿來看'] : []), `${x.hot || x.risk ? '馬上' : ''}把這個畫面傳給 Claude，分清楚再掛單。先不要自己掛`], fail: '' };
    });
  }

  // ── 風險：如果波段帳現在全部跌到停損，會再賠多少、會不會把之前賺的吃掉 ──
  //   處理帳沒有登記股數，算不出來就寫算不出來，不拿部分的數字當全部
  const CAP = 10;      // Manson 訂的最大回落上限（總資金的 %）
  function risk(S, price, W) {
    const P = S.positions || [], closed = S.closed, out = { level: 'ok', lines: [] }, cap = (W.swingCfg() || {}).capital;
    if (!P.length) out.lines.push('波段帳沒有持倉，沒有新的風險');
    else {
      let loss = 0; const odd = [];
      for (const p of P) {
        const lv = (price || {})[p.code], z = lv ? lv.z : p.last, stop = W.liveStop(p, lv);
        if (W.needCheck(p, lv) || !(z > 0) || !(stop > 0) || !(p.shares > 0) || (p.sf && Math.abs(p.sf - 1) > 1e-6)) { odd.push(p.name); continue; }
        loss += Math.max(0, z - stop) * p.shares;
      }
      const pc = cap > 0 ? loss / cap * 100 : null, n = P.length - odd.length;
      if (n) out.lines.push(`波段帳 ${n} 檔如果都跌到停損線，會再少約 ${W.money(loss)}${pc != null ? `，是總資金的 ${pc.toFixed(1)}%（你的上限是回落 ${CAP}%）` : '。還沒設定總資金，算不出佔幾 %'}。跳空跌破會更多`);
      if (pc != null && pc >= CAP / 2) out.level = pc >= CAP ? 'bad' : 'warn';
      if (odd.length) { out.lines.push(`${odd.join('、')}要先核對，沒有算進去`); if (out.level === 'ok') out.level = 'unknown'; }
      const got = Array.isArray(closed) && closed.length ? closed.reduce((a, t) => a + (t.pnl || 0), 0) : null;
      if (n && got != null) { const eat = got > 0 && loss >= got; out.lines.push(got > 0 ? `之前賣掉的總共賺 ${W.money(got)}，${eat ? '不夠賠，會全部吐回去' : `最壞會吐回 ${Math.round(loss / got * 100)}%`}` : `之前賣掉的總共賠 ${W.money(-got)}，還沒有獲利可以保護`); if (eat && out.level === 'ok') out.level = 'warn'; }
      if (n && pc == null && out.level === 'ok') out.level = 'unknown';
    }
    out.lines.push('處理帳沒有登記股數，總共可能再賠多少算不出來');
    return out;
  }

  // ── 第 6 題：真的有賣掉的交易，賺還是賠 ──
  function score(closed, W) {
    if (!Array.isArray(closed)) return { level: 'unknown', text: '交易紀錄讀不到' };
    const C = closed.filter(t => typeof t.retPct === 'number' && isFinite(t.retPct)).sort((a, b) => String(a.sellDate).localeCompare(String(b.sellDate))), s = W.stats(C);
    if (!s) return { level: 'unknown', text: '還沒有賣掉的交易，不知道有沒有賺' };
    const base = `已賣 ${s.n} 筆，勝率 ${Math.round(s.win)}%，平均每筆 ${W.pct(s.avg)}`;
    if (s.n < 30) return { level: 'unknown', text: `${base}。不到 30 筆，還不能說有沒有效` };
    const late = W.stats(C.slice(-15));
    return s.avg <= 0 ? { level: 'bad', text: `${base}。到目前是賠的` } : late.avg <= 0 ? { level: 'warn', text: `${base}。但最近 15 筆平均 ${W.pct(late.avg)}，可能正在失效` } : { level: 'ok', text: `${base}。最近 15 筆平均 ${W.pct(late.avg)}` };
  }

  // ── 第 3 題：最值得「觀察」的三檔（每日前三名，紙上追蹤） ──
  function watch3(DB, HIS, S, now) {
    const last = DB && Array.isArray(DB.days) ? DB.days.filter(d => !d.skipped).pop() : null;
    if (!last) return { list: [], note: '前三名讀不到' };
    const today = twDay(now), fresh = last.date === today || (S && S.prevDay && last.date === S.prevDay), y = (((HIS || {}).a || {}).year || {}).days, d5 = y && y[4];
    const list = (last.picks || []).filter(p => p.group === 'a').slice(0, 3);
    return { date: last.date, fresh: !!fresh, list, past: d5 && isFinite(d5.win) && isFinite(d5.avg) ? d5 : null, note: list.length ? '' : `${md(last.date)} 沒有股票符合條件` };
  }

  // ── 提醒有沒有在運作：排程心跳、推播、掛單表，看最差的那個 ──
  function alertState(S, err, table, now, W) {
    if (!S) return { level: 'bad', list: ['讀不到戰情室，不能確認提醒有沒有在跑'] };
    if (S.maint || S.locked || S.safe || S.gap) return { level: 'bad', list: ['提醒停用中' + (S.why ? '：' + S.why : '')] };
    const H = W.health(S, err, null).list, pick = n => H.find(x => x.name === n) || { level: 'unknown', text: n + '沒有紀錄' }, beat = pick('排程心跳'), push = pick('推播'), list = [];
    if (beat.level !== 'ok') list.push(beat.text);
    if (push.level !== 'ok') list.push('推播：' + push.text);
    if (table.level !== 'ok') list.push(table.text);
    const L = [beat.level, push.level, table.level];
    return { level: ['bad', 'unknown', 'warn'].find(k => L.includes(k)) || 'ok', list: list.length ? list : ['排程、推播都正常，' + table.text] };
  }

  // ── 帶你走：開盤前、盤中、收盤後各做什麼 ──
  //   掛單表和通知都正常（on），才能叫人放心等通知
  function guide({ now, k, alarm, n }) {
    if (!wk(Date.parse(twDay(now)))) return { rest: '今天沒開盤，休息就好。下一個開盤日早上 8:30 再打開這一頁' + (k === 'ok' || k === 'last' ? '。' : '，在那之前先換好掛單表。') };
    const m = twMin(now), table = k === 'ok' || k === 'last', on = table && alarm, at = m < 540 ? 0 : m < 810 ? 1 : 2;
    const L = [['開盤前', '9:00 以前', n ? '先把上面的事做完。' : '不用做事。' + (on ? '想先把賣單掛好也可以，價錢在「想看更多」第一段。寫「先核對」的不要掛，「委託」裡已經有單的也不要再掛。' : '')],
      ['盤中', '9:00 到 13:30', (at === 1 && n ? '先把上面的事做完。' : '') + (on ? '不用一直盯。Telegram 有通知，再打開這一頁照著做。' : `${table ? '通知現在靠不住' : '現在沒有到價通知'}：10:00、11:00、12:00、13:00 各打開元大 App 看一次，覺得不對就問 Claude。`)],
      ['收盤後', '13:30 以後', (on ? '看 13:32 的 Telegram 通知，上面寫要賣才賣，沒寫就休息。' : table ? '13:32 的通知可能收不到。13:32 之後把這一頁傳給 Claude。' : '沒換好表的話，今天不會有 13:32 的通知。') + (k === 'ok' ? '明天早上 8:30 再打開這一頁。' : '今天之內換好掛單表，之後的通知才會有。')]];
    return { at, list: L };
  }
  // ── 想做別的事之前，先攔一下。數字只用查得到的 ──
  function stops({ go, past }) {
    return [
      ['chase', '看到股票一直漲，想追', go ? '<b>只能買上面列的，超過上面寫的價錢就不要追。</b>' : '<b>先不要買。</b>你之前決定先暫停買股票，這個決定還沒取消。' + (past && past.avg <= 0 ? `拿過去一年試算「挑很強的股票，隔天買、抱 5 天」：每 100 次只有 ${Math.round(past.win)} 次賺，平均每次賠 ${Math.abs(past.avg).toFixed(2)}%。` : '')],
      ['add', '跌了，想多買一點把成本拉低', '<b>先不要買。</b>買越多，再跌就賠越快：1 張每跌 1 元賠 1,000 元，2 張就賠 2,000 元。' + (go ? '' : '你也決定過先暫停買股票。')],
      ['nostop', '快到停損價了，想再等等看', '<b>先不要取消停損。</b>停損價是冷靜的時候訂的，就是怕越等賠越多。真的想留，請按那一檔的「我還不想賣」，不要當作沒看到。'],
      ['panic', '很怕，想現在全部賣掉', '<b>先看最上面。</b>上面沒叫你賣，就先不用賣。還是很怕，就告訴 Claude 你想賣哪一檔，先把價錢算好再賣。']];
  }

  // 冷門股兩次成交中間只看得到買價：同一天、15 分鐘內真的成交過的，先沿用那一次的價格和時間，標 kept。不是把買價當成交價
  //   last = { 代號: 上次真的成交 }，會順便更新
  function keepTrade(L, last, now) {
    const out = {};
    for (const [c, x] of Object.entries(L || {})) {
      const o = last[c];
      if (x && !x.bid && x.t) last[c] = { z: x.z, t: x.t };
      out[c] = x && x.bid && o && twDay(o.t) === twDay(now) && o.t <= now && now - o.t <= 15 * 60000 ? { ...x, z: o.z, t: o.t, bid: false, kept: true } : x;
    }
    return out;
  }

  // 整塊畫面。d = { S, err, orders, live 掛單表股票的價格, price 波段帳股票的價格, radar, DB, HIS, now, merged, wait 讀取中, keep 你說還不想賣的代號 }
  // ── 整個股市的五塊：加權關鍵價、資金面、籌碼面、量價面、趨勢面 ──
  //   燈號、關鍵價都是 radar/rules.js 算好的，這裡只數好壞、換成白話，不重算、不加新規則
  //   FACE = 每一面該有哪幾項（跟 radar/rules.js 一樣，測試會比對）。少一項就不下結論，免得看起來像沒事
  const FACE = [
    ['資金', '💰 資金面', '看錢有沒有往股市流', ['美元指數', '新台幣', '外資現貨', '美股攻防', '費城半導體', '美債 10 年殖利率', '信用利差'], ['錢比較願意往股市流', '錢比較往股市外面跑', '錢沒有明顯往哪一邊跑']],
    ['籌碼', '👥 籌碼面', '看大戶和借錢買股票的人穩不穩', ['融資減不夠', '融資追價', '融資大減（去槓桿）', '融資維持率（估計）', '外資台指期'], ['大戶和借錢買股票的人，狀況比較穩', '大戶或借錢買股票的人，狀況比較不穩', '沒有特別穩，也沒有特別亂']],
    ['價量', '📊 量價面', '看漲跌有沒有很多人一起買賣', ['指數與個股背離', '紅 K / 黑 K 家數', '破底的量', '量能'], ['撐住股市的力道比較強', '撐住股市的力道比較弱', '買賣的熱度沒有特別的訊號']],
    ['趨勢', '🧭 趨勢面', '看整個股市的大方向', ['大盤日線＋季線'], ['整個股市最近往上走', '整個股市最近往下走', '方向還不明顯，有的指標好、有的不好']],
  ];
  // 這份資料是不是最新的：level ok = 正常、warn = 還有更新的沒到、bad / unknown = 不能當成現在的狀況
  function radarAge(b, S, now) {
    const today = twDay(now), m = twMin(now), work = wk(Date.parse(today)), made = Date.parse(b.made), day = realDay(b.date) ? md(b.date) : '', prev = (S && S.prevDay) || '';
    const when = made > 0 ? `${twDay(made) === today ? '今天' : md(twDay(made))} ${hhmm(twMin(made))} 算好的` : '沒有寫是幾點算好的', base = `台股用 ${day} 收盤${b.mode === 'morn' ? '，加上最新的美股' : ''}，${when}`;
    if (!day) return { level: 'unknown', text: '沒有寫是哪一天的資料，不能當成現在的狀況' };
    if (b.date > today || made > now + 10 * 60000) return { level: 'bad', text: `日期不正常（寫的是 ${day}），先不要看` };
    if (prev && b.date < prev) return { level: 'bad', text: `這是 ${day} 的舊資料，${md(prev)} 收盤的還沒算進來，不能當成現在的狀況` };
    if (!prev && b.date !== today) return { level: 'unknown', text: `這是 ${day} 的資料，現在不能確定是不是最新的` };
    if (work && b.date < today && m >= 1335) return { level: 'warn', text: `${base}。今天收盤的還沒算好（今天沒開盤的話就是正常）` };
    if (work && b.date < today && m >= 495 && !(b.mode === 'morn' && made > 0 && twDay(made) === today)) return { level: 'warn', text: `${base}。今天早上的更新還沒到，昨晚的美股可能沒算進去` };
    return { level: 'ok', text: base };
  }
  function market5(b, S, now, W, wait) {
    const e = W.esc, box = (t, ask, big, raw, off) => `<div class="td-face${off ? ' off' : ''}"><h4>${t} <small>${ask}</small></h4><div class="td-say">${big}</div>${raw ? `<ul class="td-raw">${raw}</ul>` : ''}</div>`;
    const out = (level, text, L) => `<div class="td-market"><h3>整個股市現在怎麼樣？</h3><div class="td-age ${level}">${level === 'ok' ? '🕒' : level === 'warn' ? '🟠' : '⛔'} ${e(text)}。</div>${L.join('')}<div class="td-note">這五塊只看整個股市，不是叫你買賣哪一檔。要做什麼，照最上面寫的做。</div></div>`;
    const KEY = ['📍 加權關鍵價', '整個股市的分數，走到哪裡算變強、變弱'];
    if (!b || typeof b !== 'object') return out(wait ? 'warn' : 'bad', wait ? '讀取中，等一下' : '這五塊的資料現在讀不到，不知道整個股市的狀況。等 5 分鐘再按「↻ 更新」', [KEY, ...FACE.map(f => [f[1], f[2]])].map(([t, a]) => box(t, a, wait ? '⏳ 讀取中' : '⚪ 讀不到', '', true)));
    const A = radarAge(b, S, now), off = ['bad', 'unknown'].includes(A.level), day = realDay(b.date) ? md(b.date) : '', num = v => typeof v === 'number' && v > 0 && isFinite(v), old = off ? `舊資料，只能參考：` : '';
    const v = b.levels, ok = v && num(v.close), side = k => (ok && Array.isArray(v[k]) ? v[k].filter(x => x && num(x.p) && (k === 'up' ? x.p > v.close : x.p < v.close)) : []), up = side('up'), dn = side('down'), $ = p => `<b>${Math.round(p).toLocaleString('en-US')}</b>`;
    const price = !ok || !(up.length || dn.length) ? box(...KEY, '⚪ 這次沒有算出關鍵價，不要自己猜', '', true) : box(...KEY, `${off ? '⚪ ' + old : ''}${day ? day + ' ' : ''}收在 ${$(v.close)} 點。${up.length ? `漲過 ${$(up[0].p)} 算變強` : '上面沒有算出關鍵價'}；${dn.length ? `跌破 ${$(dn[0].p)} 算變弱` : '下面沒有算出關鍵價'}。這是收盤的點數，不是現在的。`,
      [...[...up].reverse().map(x => ['⬆ 上面', x]), ...dn.map(x => ['⬇ 下面', x])].map(([t, x]) => `<li>${t} ${$(x.p)}${x.why ? `（${e(x.why)}）` : ''}</li>`).join(''), off);
    const L = (Array.isArray(b.lights) ? b.lights : []).filter(x => x && [1, 0, -1].includes(x.v)), faces = FACE.map(([g, t, ask, want, say]) => {
      const M = L.filter((x, i) => x.g === g && L.findIndex(y => y.g === g && y.name === x.name) === i), miss = want.filter(k => !M.some(x => x.name === k)), n = k => M.filter(x => x.v === k).length, d = n(1) - n(-1), i = d > 0 ? 0 : d < 0 ? 1 : 2;
      // 「可以做」「先做」是買進的建議，現在不買新的，這裡只留數字
      const raw = M.map(x => `<li>${x.v > 0 ? '🟢' : x.v < 0 ? '🔴' : '⚪'} <b>${e(x.name)}</b>：${e(String(x.why || '沒有寫原因').replace(/，(中小型股可以做|先做大型股)/, ''))}</li>`).join('') + (miss.length ? `<li>❓ 沒有資料：${miss.map(e).join('、')}</li>` : '');
      if (!M.length) return box(t, ask, '⚪ 這一塊這次沒有資料，不知道好不好', '', true);
      const cnt = want.length > 1 ? `（${M.length} 項裡，${n(1)} 項好、${n(-1)} 項不好、${n(0)} 項普通）` : '';
      return miss.length ? box(t, ask, `⚪ ${old}少了 ${miss.length} 項資料，先不下結論${cnt}`, raw, true) : box(t, ask, `${off ? '⚪ ' + old : ['🟢 ', '🔴 ', '🟡 '][i]}${i < 2 && want.length > 1 && Math.abs(d) === 1 ? '稍微' : ''}${['偏好：', '偏不好：', '普通：'][i]}${say[i]}${cnt}`, raw, off);
    });
    return out(A.level, A.text, [price, ...faces]);
  }

  function html(d, W) {
    const e = W.esc, { S, now } = d, today = twDay(now), DOT = { ok: '🟢', warn: '🟠', bad: '🔴', unknown: '⚪' }, li = L => L.map(x => `<li>${x}</li>`).join('');
    const head = (cls, big, sub) => `<div class="td-head ${cls}"><div class="td-big">${big}</div>${sub ? `<div class="td-sub">${sub}</div>` : ''}</div>`;
    if (d.wait) return head('', '⏳ 讀取中，等一下', '');
    if (!S) { const key = d.err && ['nokey', 'badkey'].includes(d.err.code); return head('bad', '⛔ 現在看不到資料，先不要買也不要賣', key ? '這台裝置還沒輸入正確的戰情室密碼。到「📈 波段帳」頁右上角「⚙ 設定」輸入一次就好。' : '等 5 分鐘再按右上角「↻ 更新」。還是不行，就把這個畫面傳給 Claude。急著看股票，請打開元大 App。'); }
    if (S.maint || S.locked || S.safe) return head('bad', '⛔ 戰情室停用中，先不要照這裡買賣', '現在不會有 Telegram 通知。要看股票請打開元大 App。' + (S.why ? `<br>原因：${e(S.why)}` : ''));
    const T = tableState(d.orders, today), E = entry({ S, radar: d.radar, now, W }), D = dataState(S, now), A = alertState(S, d.err, { level: 'ok', text: '' }, now, W), alarm = A.level === 'ok', K = watch3(d.DB, d.HIS, S, now), Q = score(S.closed, W), R = risk(S, d.price, W);
    const kept = new Set(d.keep || []), X = crossBook(posItems(S.positions || [], d.price || {}, S.scan, now, W, { prev: S.prevDay || '', asked: S.asked }), orderItems(d.orders, d.live || {}, now, W, alarm))
      // 「還不想賣」只收起自己選的減碼。跌破停損的（risk）和要查清楚的，卡片和步驟都留著
      .map(x => (!x.own || !kept.has(x.code) ? x : x.cut || ['near', 'calm'].includes(x.k) ? { ...x, was: x.cut ? 'do' : x.k, k: 'keep' } : { ...x, mine: true })), of = k => X.filter(x => x.k === k), nm = L => [...new Set(L.map(x => e(x.name)))].join('、');
    const rest = wk(Date.parse(today)) ? '' : '今天沒有開盤。', todo = [...of('do'), ...of('ask')].sort((a, b) => !!b.hot - !!a.hot), wait = of('wait'), due = wait.filter(x => x.due), blind = of('blind'), near = of('near'), calm = of('calm'), mine = of('keep');
    // 掛單表要更新：過期、沒有、用到今天為止，都算一件要做的事
    const act = { old: '更新掛單表', none: '存一份掛單表', last: '今天之內換一份新的掛單表', lost: '確認掛單表還在不在', chk: '確認掛單表，再存一次', safe: '' }[T.k];
    if (act) todo.push({ k: 'table', name: act, code: '', act: '', why: { old: `現在這張是 ${md(d.orders && d.orders.date)} 的，過期了。沒有換新的，股票漲到或跌到該賣的價錢，Telegram 都不會通知你`, none: '現在沒有表，股票漲到或跌到該賣的價錢，Telegram 不會通知你', last: '現在這張用到今天就過期，之後 Telegram 不會再通知你', lost: '現在讀不到這張表，不知道 Telegram 會不會通知你', chk: '這張表是還原回來的，還沒確認，Telegram 不會照它通知你' }[T.k] + '。' + TABLE,
      steps: T.k === 'lost' ? ['等 5 分鐘再按「↻ 更新」', '還是一樣，就把這個畫面傳給 Claude'] : T.k === 'chk' ? ['打開「📦 處理帳」頁，看一次表裡的價錢', '都對就按「存到 Worker」；不確定就先問 Claude'] : RENEW, link: PASTE });
    // 一定要講的壞消息：不收起來
    const alert = [], tableOff = ['old', 'none', 'chk', 'lost'].includes(T.k), held = ((S.scan || {}).hold || []), inTable = new Set(((d.orders || {}).rows || []).map(r => r.code)), own = new Set((S.positions || []).map(p => p.code)), left = held.filter(h => !own.has(h.code) && (tableOff || !inTable.has(h.code)));
    if (!alarm) alert.push(`<b>Telegram 通知可能收不到。</b>今天請自己打開元大 App 看股票，不要只等通知。過 10 分鐘還是這樣，就把這個畫面傳給 Claude。`);
    if (tableOff) alert.push(`<b>${T.k === 'lost' ? '不確定「到價通知」有沒有在運作。' : '股票漲到或跌到該賣的價錢，Telegram 現在不會通知你。'}</b>${left.length ? `${left.map(h => e(h.name)).join('、')}現在該不該賣，這裡看不出來。` : ''}急著知道，就在 Claude 的對話裡問。`);
    else if (left.length) alert.push(`<b>${left.map(h => e(h.name)).join('、')}沒有寫在掛單表裡，</b>到價不會通知你。要加進去，跟 Claude 說「更新掛單表」。`);
    if (D.level === 'bad' || D.level === 'unknown') alert.push(`<b>資料可能是舊的。</b>${e(D.text)}。`);
    if (blind.length) alert.push(`<b>這幾檔現在看不出該不該賣，</b>請自己打開元大 App 看：<br>${blind.map(x => `${e(x.name)}：${e(x.why)}`).join('<br>')}`);
    const odd = W.health(S, d.err, d.merged).list.filter(x => (x.level === 'bad' || (x.level === 'unknown' && x.off)) && !['連線', '排程心跳', '推播'].includes(x.name));
    if (odd.length) alert.push(`<b>系統有地方要看一下：</b>${odd.map(x => e(x.name)).join('、')}。打開最下面「給 Claude 看的詳細畫面」，把第一塊傳給 Claude。`);
    const n = todo.length;
    const wd = '日一二三四五六'[new Date(now + 8 * 3600e3).getUTCDay()], when = `<div class="td-when">現在是 ${md(today)}（${wd}）${hhmm(twMin(now))}</div>`, only = n === 1 && todo[0].k === 'table' && tableOff;
    const top = when + (n ? head(alert.length ? 'bad' : 'act', only && T.k !== 'lost' ? `⛔ 到價通知停了，先做這 1 件事` : `今天有 ${n} 件事要做`, `${rest}${alert.length ? '先看紅框，再' : ''}照下面的順序做。`) : alert.length ? head('bad', '⚠ 先不要買賣，有東西看不清楚', '看下面紅色框框寫什麼。') : due.length ? head('wait', `現在不用動，13:15 有 ${due.length} 檔要確認`, `${rest}${nm(due)}今天抱滿 60 天。13:15 再打開這一頁。${wait.length > due.length ? '下面還有股票在等通知，先不要自己賣。' : ''}`) : wait.length ? head('wait', '現在不用動手，等 Telegram 通知', `${rest}有股票快要到決定的時候了，先不要自己賣。`) : head('ok', '✅ 今天不用做任何事', `${rest}該賣的時候，Telegram 會通知你。通知現在正常，賣價表可以用到 ${md(T.end)}。`));
    const hold = (c, t) => `<button class="btn td-keep" type="button" data-keep="${e(c)}">${t}</button>`;
    const item = (x, i) => `<div class="td-item ${x.k}"><div class="td-t">${i == null ? '' : `<span class="td-n">${i + 1}</span>`}<b>${e(x.name)}</b>${x.code ? ` <small>股票代號 ${e(x.code)}</small>` : ''}</div>${x.act ? `<div class="td-act">${e(x.act)}</div>` : ''}${x.why ? `<div class="td-why">${x.k === 'do' ? '<b>為什麼：</b>' : ''}${e(x.why)}。</div>` : ''}${x.steps.length ? steps(x.steps.map(e)) : ''}${x.fail ? `<div class="td-tip"><b>沒賣掉怎麼辦：</b>${e(x.fail)}。</div>` : ''}${x.lose ? `<div class="td-tip"><b>${x.k === 'do' && x.own ? '剩下的會賠多少' : '最多會再少多少'}：</b>${e(x.lose)}。</div>` : ''}${x.mine ? `<div class="td-tip">🤝 你說過這檔還不想賣，要不要賣由你決定。但上面寫的還是要核對一次。</div>${hold(x.code, '改成可以賣了')}` : x.own && (x.cut || x.risk) ? hold(x.code, '我還不想賣這檔') : ''}${x.link ? `<a class="btn primary" href="${x.link[0]}">${x.link[1]} →</a>` : ''}</div>`.replace('。。', '。').replace(/ 元 (?=[\u4e00-\u9fff])/g, ' 元');
    const buy = E.go ? `<div class="td-line">🛒 <b>可以買，但不一定要買。</b>這個方法用過去的資料試算，還沒證明會賺錢。<ul>${li(E.list.map(c => `<b>${e(c.name)}</b> ${e(c.code)}：最多用 <b>${W.px(c.limit)} 元</b>買。之後收盤跌破 <b>${W.px(c.stop)} 元</b>就全部賣掉，大約賠 ${((1 - c.stop / c.limit) * 100).toFixed(0)}%，運氣不好會更多`))}</ul></div>` : `<div class="td-line">🚫 <b>不要買新的股票。</b>${e(E.why)}。</div>`;
    const keep = [...near, ...calm], showStop = X.some(x => x.k !== 'calm' && /停損價/.test(x.why));
    const r = v => (typeof v === 'number' && v > 0 ? v : null), plan = T.k === 'ok' || T.k === 'last' ? d.orders.rows.filter((o, i, L) => L.findIndex(y => y.code === o.code) === i).map(o => {
      if (X.some(x => x.code === o.code && (x.both || ['ask', 'blind'].includes(x.k)))) return `<b>${e(o.name || o.code)}</b>：先核對，先不要照掛單表的價錢掛單${kept.has(o.code) ? '' : ' ' + hold(o.code, '這檔我還不想賣')}`;
      const b = [r(o.b1), r(o.b2)].filter(Boolean).map(v => W.px(v) + ' 元'), s = r(o.stop); return `<b>${e(o.name || o.code)}</b>：${[b.length ? `漲到 ${b.join('，再到 ')}，每次賣三分之一` : '', s ? `跌破 ${W.px(s)} 元，等通知說要賣才賣` : ''].filter(Boolean).join('；') || '沒有寫價錢'}${kept.has(o.code) ? '' : ' ' + hold(o.code, '這檔我還不想賣')}`; }) : [];
    const sc = S.scan, tr = ((sc || {}).market || {}).trend, market = tr === 1 || tr === -1 ? `${tr === 1 ? '往上走' : '往下走'}（用 ${md(sc.date)} 收盤算的${D.level === 'bad' || D.level === 'unknown' ? '，可能是舊的' : ''}）` : '看不出來，沒有資料';
    const more = (t, L) => `<h4>${t}</h4><ul>${li(L)}</ul>`;
    const G = guide({ now, k: T.k, alarm, n }), box = (k, t, x) => `<details class="td-ask" data-k="${k}"><summary>${t}</summary><div>${x}</div></details>`;
    const way = G.rest ? `<div class="td-line">🛌 ${G.rest}</div>` : `<div class="td-way"><h3>今天這樣走</h3>${G.list.map(([t, h, x], i) => `<div class="td-step${i === G.at ? ' now' : i < G.at ? ' past' : ''}"><b>${i === G.at ? '👉 現在：' : ''}${t}</b> <small>${h}${i < G.at ? '，已經過了' : ''}</small>${i < G.at ? '' : `<br>${x}`}</div>`).join('')}</div>`;
    const word = x => x.was === 'do' ? '今天漲到了原本要賣的價錢' : x.z ? `現在 ${W.px(x.z)} 元${x.stop ? `，停損價是 ${W.px(x.stop)} 元` : ''}` : '看不到現在的價格';
    return `${top}
    ${alert.length ? `<div class="td-alert">${alert.map(x => `<div>⛔ ${x}</div>`).join('')}</div>` : ''}
    ${todo.map(item).join('')}
    ${wait.map(x => item(x)).join('')}
    ${mine.length ? `<div class="td-line td-mine">🤝 <b>你說還不想賣的，照你的意思先留著：</b><ul>${li(mine.map(x => `<b>${e(x.name)}</b>：${word(x)}。${hold(x.code, '改成可以賣了')}`))}</ul><small>Telegram 還是會照掛單表通知你，要不要賣由你決定。</small></div>` : ''}
    ${near.length ? `<div class="td-line">👀 <b>快到了，但現在不用動：</b><ul>${li(near.map(x => `<b>${e(x.name)}</b>${e(x.why)}`))}</ul></div>` : ''}
    ${calm.length ? `<div class="td-line">👍 <b>${near.length || todo.length || wait.length || mine.length ? '其他' : ''}不用動：</b>${nm(calm)}</div>` : !X.length && !left.length ? '<div class="td-line">目前沒有登記的股票。</div>' : ''}
    ${buy}
    ${D.level === 'warn' ? '<div class="td-line">🕒 今天收盤後的整理還沒好，晚一點再打開看一次。今天沒開盤的話就是正常。</div>' : ''}
    ${way}
    ${showStop ? '<div class="td-note">停損價＝事先訂好的「認賠價」。跌破不是馬上賣，要等上面寫的時間到了、還低於它才賣。</div>' : ''}
    ${market5(d.radar, S, now, W, d.radarWait)}
    <div class="td-way"><h3>✋ 想做別的事？先點這裡</h3>${stops({ go: E.go, past: K.past }).map(x => box(...x)).join('')}</div>
    <div class="td-note">以上是 Claude 照事先訂好的規則整理的，不是有執照的投顧，也不保證賺錢。僅供參考，最後由你決定。</div>
    <details class="td-more" data-k="more"><summary>想看更多（不看也沒關係）</summary>
      ${plan.length ? more('每一檔，等到多少錢才要動？', plan) : ''}
      ${more('最壞會賠多少？', R.lines.map((x, i) => `${i ? '・' : DOT[R.level]} ${e(x)}`))}
      ${more('最值得看看的三檔（只是看，不是叫你買）', [...(K.fresh || !K.list.length ? [] : [`🟠 這是 ${md(K.date)} 的名單，還沒更新`]), ...(K.list.length ? K.list.map(p => `<b>${e(p.name)}</b> ${e(p.code)}：${md(K.date)} 漲了 ${Number(p.pct).toFixed(1)}%，成交量（買賣的數量）是平常的 ${Number(p.volX).toFixed(1)} 倍`) : [e(K.note)]), K.past ? `用同一個方法選，最近一年照著買、抱 5 天：每 100 次有 ${Math.round(K.past.win)} 次賺，平均每次${K.past.avg > 0 ? '賺' : '賠'} ${Math.abs(K.past.avg).toFixed(2)}%（扣掉手續費和稅）。${K.past.avg > 0 ? '以後不一定一樣' : '所以不建議照著買'}` : '以前的成績讀不到，不知道準不準'])}
      ${more('整個股市最近往哪邊走？（只當參考，不是叫你買賣）', [market])}
      ${more('最近有沒有賺錢？', [`${DOT[Q.level]} 波段帳：${e(Q.text)}`, '⚪ 處理帳：沒有登記每次賣出，算不出來', ...(E.go ? [] : ['⚪ 現在還沒有哪個方法，證明能一直賺錢、可以照著買'])])}
      ${more('通知和資料正常嗎？', [`${DOT[A.level]} ${alarm ? 'Telegram 通知正常' : A.list.map(e).join('；')}`, `${DOT[T.level]} ${e(T.text)}`, `${DOT[D.level]} ${e(D.text)}`, d.quoteAt ? `股票價格是 ${md(twDay(d.quoteAt))} ${hhmm(twMin(d.quoteAt))} 的` : '現在沒有即時價格'])}
    </details>`;
  }
  const api = { MAX_AGE, lastDay, tableState, tableBanner, entry, dataState, orderItems, posItems, priceDoubt, keepTrade, crossBook, score, risk, watch3, alertState, guide, stops, FACE, radarAge, market5, html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TODAY = api;
})(typeof window !== 'undefined' ? window : globalThis);
