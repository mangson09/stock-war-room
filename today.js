/*
 * 首頁最上面「今天的結論」：直接回答六個問題，再加風險、「提醒有沒有在運作」「資料是哪一天的」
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
    if (today >= end) return { k: 'last', level: 'warn', n, end, text: `掛單表（${md(o.date)} 的）${today > end ? '已經用完' : '只用到今天'}，下一個交易日起，到價和停損都不會提醒` };
    return { k: 'ok', level: 'ok', n, end, text: `掛單表有效（${md(o.date)} 的，最晚用到 ${md(end)}）` };
  }
  const RENEW = '重新算好掛單價，到處理帳頁按「存到 Worker」就會恢復。';
  // 處理帳頁最上面那一條。正常就不顯示
  function tableBanner(o, today) {
    const T = tableState(o, today);
    if (T.k === 'ok') return '';
    return `<div class="notice ${T.level === 'bad' ? 'err' : 'warn'}"><b>${T.level === 'bad' ? '⛔' : '⚠'} ${T.text}。</b>${T.k === 'old' || T.k === 'last' || T.k === 'none' ? RENEW : ''}</div>`;
  }

  // ── 第 1、2 題：今天適不適合進場、做多做空還是空手 ──
  function entry({ S, radar, now, W }) {
    const no = why => ({ go: false, head: '今天不適合進場', side: '空手，不買新的', why }), sc = S && S.scan;
    if (!S) return { go: false, head: '讀不到資料，今天先不操作', side: '空手，不買新的', why: '戰情室的資料讀不到，不能判斷' };
    if (S.maint || S.locked || S.safe) return no('戰情室停用中或還在恢復，資料不能拿來決定');
    if (!W.canBuy(S)) return no('你目前的決定是不開新倉、不加碼' + (sc && sc.market ? `。大盤日線${sc.market.trend === 1 ? '偏多' : '偏空'}（${md(sc.date)} 收盤），只當觀察` : ''));
    if (!sc) return no('還沒有收盤掃描');
    const D = dataState(S, now);
    if (D.level === 'bad' || D.level === 'unknown') return no(D.text);
    if (W.scanGaps(sc).length) return no('名單不完整：' + W.scanGaps(sc).join('；'));
    if (!sc.buyOk) return no(`大盤日線偏空（${md(sc.date)} 收盤）`);
    if (radar && ((radar.cover || {}).weak || (radar.A || {}).swingMult === 0)) return no((radar.cover || {}).weak ? '總經雷達資料不足' : '總經雷達偏空，新倉風險是 0%');
    const P = S.positions || [], L = (sc.cands || []).filter(c => c.limit > 0 && c.stop > 0 && !P.some(p => p.code === c.code)), free = 8 - P.length;
    if (free <= 0) return no('8 格都滿了');
    if (!L.length) return no('沒有符合條件的股票，不勉強');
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

  // ── 第 5 題：處理帳每一檔現在怎麼辦。只在表有效時才對照，而且只請你核對，不直接叫你下單 ──
  //   回傳 [{ lv: '🔴' | '🟠' | '🟡' | '', name, act, why }]，lv 空白 = 續抱
  function orderItems(o, live, now, W) {
    const today = twDay(now), T = tableState(o, today), p = v => (typeof v === 'number' && v > 0 && isFinite(v) ? v : null);
    if (T.k !== 'ok' && T.k !== 'last') return [];
    const need = new Map((o.need || []).map(x => [x.code, x])), seen = new Set(), set = Date.parse(o.set) || 0, mid = twDay(set) === today && twMin(set) > 540;
    return o.rows.map(r => {
      const name = `${r.name || r.code} ${r.code}`, out = (lv, act, why) => ({ lv, name, act, why }), x = live[r.code], stop = p(r.stop), b1 = p(r.b1), b2 = p(r.b2);
      if (seen.has(r.code)) return out('🟡', '先核對', '掛單表裡有重複的列，請重新存一次');
      seen.add(r.code);
      if (o.needLost) return out('🟡', '先核對', '參考價變動的紀錄讀不到，不能確認價位有沒有換算過');
      if (need.has(r.code)) return out('🟡', '先核對', String(need.get(r.code).why || '參考價有變動，價位要先換算'));
      if (!x || !(x.z > 0)) return out('🟡', '不能判斷', '現在沒有價格');
      const z = W.px(x.z), isToday = !!x.t && twDay(x.t) === today, doubt = W.quoteDoubt(x), under = stop && x.z < stop;
      if (!isToday) return under ? out('🟡', '開盤前先核對', `上次成交 ${z} 在停損價 ${W.px(stop)} 下面`) : out('', '續抱', '今天還沒有成交');
      if (doubt) return under || (b1 && x.z >= b1) ? out('🟡', '先核對', `${doubt}，看到的價格 ${z} 已經到了表上的價位`) : out('🟡', '不能判斷', doubt);
      if (under) return out('🔴', '準備處理，先核對', `現價 ${z} 在停損價 ${W.px(stop)} 下面。要${r.stopBy === 'close' ? '今天收盤' : ' 1 小時 K 收完'}還在下面才算跌破`);
      const hi = Math.max(x.h || 0, x.z), hit = b2 && hi >= b2 ? ['第二批', b2] : b1 && hi >= b1 ? ['第一批', b1] : null;
      if (hit) return out('🟠', '減碼 1/3，先看成交了沒', `今天最高 ${W.px(hi)} 到過${hit[0]} ${W.px(hit[1])}${mid ? '（表是盤中才存的，也可能是存表之前到的）' : ''}`);
      if (stop && x.z / stop < 1.02) return out('🟠', '續抱，留意停損', `現價 ${z}，離停損價 ${W.px(stop)} 不到 2%`);
      const up = b1 && x.z < b1 ? ['第一批', b1] : b2 && x.z < b2 ? ['第二批', b2] : null;
      if (up && up[1] / x.z < 1.02) return out('🟠', '續抱，快到減碼價', `現價 ${z}，離${up[0]} ${W.px(up[1])} 不到 2%`);
      if (!stop) return out('', '續抱', `現價 ${z}，這檔沒有寫停損價`);
      return out('', '續抱', `現價 ${z}，在停損價上面`);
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

  // 整塊畫面。d = { S, err, sell 波段帳要處理的（首頁算好的文字）, orders, live, radar, DB, HIS, now, wait 讀取中 }
  function html(d, W) {
    const e = W.esc, { S, now } = d, today = twDay(now), T = tableState(d.orders, today), DOT = { ok: '🟢', warn: '🟠', bad: '🔴', unknown: '⚪' };
    if (!S && d.wait) return '<div class="regime"><div class="big">⏳ 讀取中</div></div>';
    if (!S) return '<div class="regime stop"><div class="big">⚪ 讀不到資料，今天先不操作</div><div class="meta">手上的持股請直接看券商 App。</div></div>';
    const E = entry({ S, radar: d.radar, now, W }), D = dataState(S, now), A = alertState(S, d.err, T, now, W), K = watch3(d.DB, d.HIS, S, now), O = orderItems(d.orders, d.live || {}, now, W), Q = score(S.closed, W), R = risk(S, d.price, W), P = S.positions || [];
    // 5. 持股：要處理的排前面，沒事的合成一行
    const rank = x => (/^(🔴|⏰)/.test(x) ? 0 : /^🟠/.test(x) ? 1 : 2), todo = [...(d.sell || []), ...O.filter(x => x.lv).map(x => `${x.lv} <b>${e(x.name)}</b> ${e(x.act)}：${e(x.why)}`)].map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
    const keep = O.filter(x => !x.lv).map(x => x.name.replace(/ \w+$/, '')), sold = d.sell || [], calm = P.filter(p => !sold.some(t => t.includes(`<b>${e(p.name)}</b>`))), priced = p => (d.price || {})[p.code] || (S.scan && p.lastDate === S.scan.date);
    const hold = [...calm.filter(priced).map(p => p.name), ...keep], blind = calm.filter(p => !priced(p)).map(p => p.name), held = ((S.scan || {}).hold || []).map(h => h.name);
    const act = [...(T.level !== 'ok' ? [`${T.level === 'bad' ? '🔴' : T.level === 'warn' ? '🟠' : '⚪'} <b>處理帳</b> ${e(T.text)}。${['old', 'last', 'none'].includes(T.k) ? RENEW : ''}${['old', 'none'].includes(T.k) && held.length ? `在那之前，${held.map(e).join('、')}請自己看券商 App，這裡不能判斷。` : ''}`] : []), ...todo];
    const li = L => L.map(x => `<li>${x}</li>`).join(''), big = todo.filter(x => rank(x) === 0).length;
    const card = (n, q, body, cls = '', link = '') => `<div class="card ${cls}"><h3>${n}　${q}</h3><ul>${body}</ul>${link}</div>`;
    const go = (href, t) => `<div class="actions"><a class="btn" href="${href}">${t} →</a></div>`;
    return `<div class="regime ${E.go ? 'go' : 'stop'}"><div class="big">${E.go ? '🟢' : '🚫'} ${e(E.head)}</div><div class="meta"><b>${e(E.side)}</b>。${e(E.why)}。不做空：做空的回測沒有賺錢。</div></div>
    <div class="todo today" style="margin-top:12px">
      ${card('①', '手上的持股怎麼辦？', li(act.length ? act : [hold.length || blind.length ? '沒有要處理的' : '目前沒有登記的持股']) + (hold.length ? `<li>🟢 續抱：${hold.map(e).join('、')}</li>` : '') + (blind.length ? `<li>⚪ 沒有價格可以判斷：${blind.map(e).join('、')}</li>` : '') + '<li class="muted">一律不加碼。每檔的細節在下面</li>', big || T.k === 'old' ? 'alert' : act.length ? 'warnc' : '', go('holdings.html', '看處理帳'))}
      ${card('②', '最壞會賠多少？', li(R.lines.map((x, i) => `${i ? '・' : DOT[R.level]} ${e(x)}`)), R.level === 'bad' ? 'alert' : R.level === 'warn' ? 'warnc' : '')}
      ${card('③', '最值得觀察的三檔，買賣價多少？', (K.list.length ? li([...(K.fresh ? [] : [`🟠 名單是 ${md(K.date)} 的，還沒更新`]), ...K.list.map(p => `<b>${e(p.name)}</b> ${e(p.code)}：${md(K.date)} 漲 ${Number(p.pct).toFixed(1)}%，量是平常的 ${Number(p.volX).toFixed(1)} 倍`)]) : `<li>${e(K.note)}</li>`) + `<li class="muted">只觀察，不是叫你買。${K.past ? `同一套選法最近一年：抱 5 天勝率 ${Math.round(K.past.win)}%、平均 ${W.pct(K.past.avg, 2)}（已扣成本），${K.past.avg > 0 ? '還不能確定以後也一樣' : '照著買沒有賺'}` : '過去成績讀不到，可信度未知'}</li>` + (E.go ? '' : '<li>買進價、停損價、目標價：今天沒有要買的，所以不列</li>'), '', go('picks.html', '看追蹤'))}
      ${E.go ? card('＋', '波段帳可以買的，價位多少？', li(E.list.map(c => `<b>${e(c.name)}</b> ${e(c.code)}：限價 ≤ <b>${W.px(c.limit)}</b>，收盤跌破 <b>${W.px(c.stop)}</b> 賣，最多賠約 ${((1 - c.stop / c.limit) * 100).toFixed(1)}%（跳空會更多）`)) + '<li class="muted">目標價：沒有，規則是用移動停損抱著，不設固定目標。預期報酬：還沒有可靠的數字，所以不寫</li>', 'go', go('swing.html', '看名單')) : ''}
      ${card('④', '最近的策略有沒有賺錢？', li([`${DOT[Q.level]} 波段帳：${e(Q.text)}`, '⚪ 處理帳：沒有登記每次賣出，算不出來']), '', go('swing.html', '看交易紀錄'))}
      ${card('⑤', '提醒和資料正常嗎？', li([...A.list.map((x, i) => `${i ? '・' : DOT[A.level]} ${e(x)}`), `${DOT[D.level]} ${e(D.text)}`, (d.radar && realDay(d.radar.date) ? `・總經雷達用 ${md(d.radar.date)} 收盤` : '⚪ 總經雷達讀不到') + (d.quoteAt ? `，持股價格是 ${md(twDay(d.quoteAt))} ${new Date(d.quoteAt + 8 * 3600e3).toISOString().slice(11, 16)} 的成交` : '，持股現在沒有即時價格')]), A.level === 'bad' || D.level === 'bad' ? 'alert' : '')}
    </div>`;
  }
  const api = { MAX_AGE, lastDay, tableState, tableBanner, entry, dataState, orderItems, score, risk, watch3, alertState, html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TODAY = api;
})(typeof window !== 'undefined' ? window : globalThis);
