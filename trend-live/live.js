/*
 * 診斷卡試用版：把公開行情整理成診斷卡要的格式
 * ------------------------------------------------------------
 * 純函式，不連網、不讀持股、不寫任何東西。判斷規則全部在 engine.js、bars.js、card.js，這裡一條都不改。
 * 資料怎麼採用：
 *   最近一個交易日  用交易所（上市）或櫃買中心（上櫃）公布的每日收盤，標成「官方核實」
 *   更早的日子      用 Yahoo 日線。那一天早就收完，但沒有逐日跟官方核對，畫面會寫明
 *   除權息、減資    用交易所公布的前收盤價和參考價（data.js，到 DATA.to 為止）。之後才發生的，如果只知道有、
 *                   沒有官方參考價，就當成內容不明，整張待核，不自己估
 *   60 分鐘         現有來源證明不了「這一根已經收完整」，照規格一律待核，不抓也不顯示
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const K = node ? require('./bars.js') : root.TBARS;
  const DAY = 86400000, MIN = 60000;
  const LAG = 270;                       // 一般情況：收盤後 270 分鐘（18:00）以前還沒到算「等更新」，之後算缺資料
  // 證交所的開放資料隔天早上約 5:20 才更新，櫃買約 16:00、偶爾更晚（2026-12-28 實測）。所以只差最近一個交易日時，
  // 一律算「等更新」，照樣顯示官方已公布那一天的結果；差到兩個交易日，或這中間有除權息，才照舊待核
  const num = x => { const v = parseFloat(String(x == null ? '' : x).replace(/,/g, '')); return Number.isFinite(v) ? v : null; };
  // 民國 1151221、115/12/21 → 2026-12-21。看不懂就回傳空字串
  const roc = x => { const m = /^(\d{3})\/?(\d{2})\/?(\d{2})$/.exec(String(x || '').trim()); return m ? `${+m[1] + 1911}-${m[2]}-${m[3]}` : ''; };
  const weekday = y => { const w = new Date(y + 'T00:00:00Z').getUTCDay(); return w > 0 && w < 6; };

  // 每日收盤清單裡的一檔。整天沒成交的，價格會是空白或 0
  function official(rows, code, mkt) {
    const r = (rows || []).find(x => (mkt === 'otc' ? x.SecuritiesCompanyCode : x.Code) === code);
    if (!r) return null;
    const v = mkt === 'otc' ? { h: r.High, l: r.Low, c: r.Close, n: r.TradingShares, name: r.CompanyName } : { h: r.HighestPrice, l: r.LowestPrice, c: r.ClosingPrice, n: r.TradeVolume, name: r.Name };
    return { day: roc(r.Date), h: num(v.h), l: num(v.l), c: num(v.c), vol: num(v.n), name: String(v.name || '').trim() };
  }
  // 整份清單只能有同一個日期，不然不知道哪一檔是新的
  function listDay(rows) { const s = new Set((rows || []).map(r => roc(r.Date))); return s.size === 1 ? [...s][0] : ''; }

  // 除權息預告清單：每一列都要讀得出代號和日期，有一列讀不懂就整份不用（回傳 null），不能當成「沒有除權息」
  const aheadDay = r => roc(r.Date || r.ExRrightsExDividendDate || r.ExRightsExDividendDate), aheadCode = r => String(r.Code || r.SecuritiesCompanyCode || '').trim();
  const readAhead = rows => (Array.isArray(rows) && rows.length && rows.every(r => aheadCode(r) && aheadDay(r)) ? rows.map(r => [aheadCode(r), aheadDay(r)]) : null);

  /*
   * yahoo   個股的 Yahoo 日線回傳；list 官方每日收盤清單；ahead 官方除權息預告（readAhead 的結果，讀不到是 null）
   * data    data.js：{from, to 核對到哪一天, off 存好的官方收盤, closed 休市的平日, calTo 日曆到哪一天, ev 除權息和減資}
   */
  function assemble({ yahoo, list, ahead, code, mkt, data, now }) {
    const today = K.ymdOf(now), off = official(list, code, mkt), D = listDay(list);
    if (!D) throw new Error('官方每日收盤清單的日期讀不懂');
    if (D > today) throw new Error('官方每日收盤清單的日期比今天還晚');
    if (!off) throw new Error('官方每日收盤清單裡沒有這一檔');
    const closed = data.closed.filter(d => d <= data.calTo), shut = new Set(closed), days = [];
    // 上市櫃不滿這段期間的股票，從 Yahoo 有的第一天開始
    const stamps = (((yahoo.chart || {}).result || [])[0] || {}).timestamp || [], born = stamps.length ? K.ymdOf(stamps[0] * 1000) : data.from, first = born > data.from ? born : data.from;
    for (let t = Date.parse(first + 'T00:00:00Z'); K.ymdOf(t) <= today; t += DAY) { const y = K.ymdOf(t); if (weekday(y) && !shut.has(y)) days.push(y); }
    // Yahoo 的日線只用到「官方已經公布到的那一天」為止；更新的一律當成還沒收完
    const p = K.parseYahoo(yahoo, 'd1', now, null, null), bars = new Map(), noTrade = {};
    const q = yahoo.chart.result[0].indicators.quote[0], idle = new Set(stamps.map((t, i) => (q.volume && q.volume[i] === 0 && q.high[i] != null && q.high[i] === q.low[i] ? K.ymdOf(t * 1000) : '')));
    const covered = K.dayMs(D) + 810 * MIN;
    p.bars.forEach((v, k) => {
      const y = K.ymdOf(k), end = K.dayMs(y) + 810 * MIN;
      if (y < first) return;
      // 整天沒成交時，Yahoo 會用前一天的價格補一根量是 0 的平線。那不是成交，照規格不造棒
      if (idle.has(y) && y <= D) { noTrade[k] = end; return; }
      bars.set(k, [].concat(v).map(b => ({ ...b, arr: end, src: y <= D ? end : null })));
    });
    // Yahoo 那一天是空值時，用存好的官方收盤補。只補空值，不蓋掉有資料的
    Object.entries(data.off || {}).forEach(([y, o]) => { const k = K.slotsOf(y, 'd1')[0].start, v = o[code], end = K.dayMs(y) + 810 * MIN; if (v && y >= first && y <= D && !noTrade[k] && !(p.bars.get(k))) bars.set(k, [{ h: v[0], l: v[1], c: v[2], arr: end, src: end, trusted: true }]); });
    const k0 = K.slotsOf(D, 'd1')[0].start;
    let match = null;
    if (off.c > 0) {
      const y = [].concat(bars.get(k0) || [])[0];
      match = y ? y.h === off.h && y.l === off.l && y.c === off.c : null;
      delete noTrade[k0]; bars.set(k0, [{ h: off.h, l: off.l, c: off.c, arr: covered, src: covered, trusted: true }]);
    } else { bars.delete(k0); noTrade[k0] = covered; }
    // 除權息：官方表裡的照公布的前收盤和參考價；公布時間表上沒寫；參考價是前一晚就公布的，所以從當天零點起算知道
    const splits = p.splits, events = {}, known = d => K.dayMs(d);
    (data.ev[code] || []).filter(e => e[0] >= first && e[0] <= today).forEach(([on, prev, ref, kind]) => {
      // 公告的生效日剛好臨時休市（例如颱風假），順延到下一個開市日；前收盤價對不上時引擎仍會停下來
      const d = days.find(x => x >= on); if (!d) return;
      // Yahoo 會把減資、分割的股數變化先除進舊價格，日期寫在停牌第一天
      const s = kind === 'red' ? Object.entries(splits).find(([x]) => x <= d && Date.parse(d) - Date.parse(x) < 45 * DAY) : splits[d] && [d, splits[d]];
      events[d] = { prev, ref, known: known(d), ...(s ? { split: s[1] } : {}) };
    });
    const late = p.divs.concat(Object.keys(splits)).filter(d => d > data.to && d <= today).concat((ahead || []).filter(([c, d]) => c === code && d > data.to && d <= today).map(([, d]) => d));
    late.forEach(d => { if (!events[d]) events[d] = { unknown: true, known: known(d) }; });
    // 股票一天最多漲跌一成。沒有除權息、兩天收盤卻差超過 11%，不是真的行情，是來源有誤或漏了事件，從那天起待核
    // （剛上市的前五天沒有漲跌限制，國外成分的 ETF 也沒有，不查）
    const seq = [...bars].map(([k, v]) => [K.ymdOf(k), v[0].c]).filter(([, c]) => c > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)), jumps = [];
    if (!/^00/.test(code)) seq.forEach(([d, c], i) => { if (i > (born > data.from ? 5 : 0) && Math.abs(c / seq[i - 1][1] - 1) > 0.11 && !Object.keys(events).some(e => e > seq[i - 1][0] && e <= d)) { jumps.push(d); events[d] = { unknown: true, known: known(d) }; } });
    const evCover = ahead ? today : data.to;
    const miss = days.filter(y => y > D && K.dayMs(y) + 810 * MIN <= now), turned = Object.keys(events).some(d => d > D && d <= today);
    const waiting = miss.length === 1 && !turned, end1 = waiting ? K.dayMs(miss[0]) + 810 * MIN : 0, lag = waiting ? Math.max(LAG, Math.floor((now - end1) / MIN) + 1) : LAG;
    // 還沒公布那一天的 Yahoo 收盤，只拿來先試算（draft），另外標明未確認，不進正式判斷
    const y1 = waiting && !idle.has(miss[0]) ? [].concat(p.bars.get(K.slotsOf(miss[0], 'd1')[0].start) || []) : [];
    const wait = waiting ? { day: miss[0], c: y1.length === 1 && y1[0].c > 0 ? y1[0].c : null } : null;
    const k1 = wait && wait.c != null ? K.slotsOf(wait.day, 'd1')[0] : null, bars2 = k1 && new Map(bars).set(k1.start, [{ ...y1[0], arr: k1.end, src: k1.end }]);
    const base = { closed, cover: data.calTo, events, evCover };
    return {
      inp: { kind: /^00/.test(code) ? 'etf' : 'stock', d1: { tf: 'd1', days, bars, noTrade, ...base, lag }, h1: { tf: 'h1', days: days.slice(-1), bars: new Map(), ...base, lag: 0 } },
      draft: k1 && { kind: /^00/.test(code) ? 'etf' : 'stock', d1: { tf: 'd1', days, bars: bars2, noTrade, ...base, lag }, h1: { tf: 'h1', days: days.slice(-1), bars: new Map(), ...base, lag: 0 } },
      name: off.name, day: D, wait, match, late: [...new Set(late)], jumps, odd: p.odd, nulls: p.nulls.filter(k => K.ymdOf(k) >= first && k !== k0).map(K.ymdOf), noTradeDay: !(off.c > 0),
    };
  }
  const api = { assemble, official, listDay, readAhead, roc, LAG };
  if (node) module.exports = api; else root.TLIVE = api;
})(typeof window !== 'undefined' ? window : this);
