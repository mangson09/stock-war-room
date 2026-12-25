/*
 * 總經雷達：燈號規則 → 綜合分數 → 今天的動作
 * ------------------------------------------------------------
 * 規則來源：陳智霖節目蒸餾（/distill），只留下「事後驗證比較準」的資金面與籌碼面條件，
 * 不採用「估值便宜」「季節性」「他畫的支撐點位」。
 * 每一盞燈的值：+1 綠（偏多）、0 中性、−1 紅（偏空）。綜合分數 = Σ 權重 × 燈號。
 *
 * 時間對齊（不能偷看未來）：
 *   盤後（eve）：台股用今天收盤後的資料，美股用「昨天晚上」已收盤的資料
 *   盤前（morn）：再加上今天清晨剛收盤的美股（明天開盤前就知道）
 */
'use strict';
const TT = require('../tt.js');

// 權重：先用回測結果決定（見 radar/output/backtest.md）；0 = 只顯示、不計分
const W = {
  usd: 1, twd: 1, foreign: 1, rotation: 1, sox: 1, yield: 0.5, credit: 0.5,
  marginTrap: 1.5, delever: 1.5, marginChase: 1, maint: 1, futures: 1,
  diverge: 1, kbar: 0.5, flush: 1.5, volume: 0.5,
  trend: 2,
};
// 綜合分數 → 燈號與新倉風險倍數
const LEVELS = [
  { min: 3, lvl: 'green', icon: '🟢', label: '進攻', mult: 1 },
  { min: 0, lvl: 'yellow', icon: '🟡', label: '中性', mult: 0.5 },
  { min: -3, lvl: 'orange', icon: '🟠', label: '減碼', mult: 0.25 },
  { min: -Infinity, lvl: 'red', icon: '🔴', label: '防守', mult: 0 },
];

// 每一盞燈的名稱（缺資料的燈要叫得出名字）。key = 分量最重的，缺一盞就不下結論
const LIGHTS = { usd: '美元指數', twd: '新台幣', foreign: '外資現貨', rotation: '美股攻防', sox: '費城半導體', yield: '美債 10 年殖利率', credit: '信用利差',
  marginTrap: '融資減不夠', marginChase: '融資追價', delever: '融資大減（去槓桿）', maint: '融資維持率（估計）', futures: '外資台指期',
  diverge: '指數與個股背離', kbar: '紅 K / 黑 K 家數', flush: '破底的量', volume: '量能', trend: '大盤日線＋季線' };
const isKey = k => W[k] >= 1.5, STALE_DAYS = 6;      // 美股、匯率資料停在 6 天以前（連假最多 4、5 天）= 當作沒有資料
// 有幾盞燈有資料、缺哪幾盞、缺的加起來最多差幾分。weak = 不能下綜合結論（缺了重要的燈，或缺的分量超過兩成）
function coverOf(L) {
  const all = Object.keys(W).filter(k => W[k]), has = new Set(L.map(x => x.k)), miss = all.filter(k => !has.has(k)), sum = A => r1(A.reduce((s, k) => s + W[k], 0));
  return { total: all.length, n: all.length - miss.length, miss: miss.map(k => ({ k, name: LIGHTS[k], w: W[k], ...(isKey(k) ? { key: true } : {}) })), missW: sum(miss), weak: miss.some(isKey) || sum(miss) > sum(all) * 0.2 };
}

const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;
const pct = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
const fmt = x => x == null ? '—' : Math.round(x).toLocaleString('en-US');

function smaAt(arr, j, n, f = b => b.c) {
  if (j - n + 1 < 0) return null;
  let s = 0; for (let k = j - n + 1; k <= j; k++) s += f(arr[k]); return s / n;
}
function chg(arr, j, n) { return j - n >= 0 ? arr[j].c / arr[j - n].c - 1 : null; }
function maxC(arr, a, b) { let m = -Infinity; for (let k = Math.max(0, a); k <= b; k++) m = Math.max(m, arr[k].c); return m; }
function minC(arr, a, b) { let m = Infinity; for (let k = Math.max(0, a); k <= b; k++) m = Math.min(m, arr[k].c); return m; }

// 序列裡「日期 < d」（或 ≤ d）的最後一根
function asOf(arr, d, incl) {
  let lo = 0, hi = arr.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (incl ? arr[m].d <= d : arr[m].d < d) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}

// 加權指數日線 Target Trend（跟戰情室同一套）
function ttSeries(bars) {
  const atrS = TT.sma(TT.atr(bars.map(b => ({ h: b.h, l: b.l, c: b.c })), 200), 200).map(v => (v == null ? null : v * 0.8));
  const sh = TT.sma(bars.map(b => b.h), 10), sl = TT.sma(bars.map(b => b.l), 10);
  let trend = 0, pu = null, pd = null;
  return bars.map((b, i) => {
    const up = atrS[i] != null && sh[i] != null ? sh[i] + atrS[i] : null;
    const dn = atrS[i] != null && sl[i] != null ? sl[i] - atrS[i] : null;
    if (i > 0) {
      const pc = bars[i - 1].c;
      if (up != null && pu != null && b.c > up && pc <= pu) trend = 1;
      else if (dn != null && pd != null && b.c < dn && pc >= pd) trend = -1;
    }
    pu = up; pd = dn;
    return { trend, upper: up, lower: dn };
  });
}

function prep(mk) {
  const tw = mk.TWII || [];
  return { mk, tw, tt: ttSeries(tw) };
}

/*
 * 算第 i 個台股交易日的燈號。days = history.js 的每日資料，P = prep(Yahoo 資料)
 */
function evaluate(days, i, P, mode = 'eve') {
  const D = days[i], d = D.date, incl = mode === 'morn';
  const L = [];
  const add = (k, g, name, v, why) => L.push({ k, g, name, v, w: W[k], why });
  const us = k => { const a = P.mk[k] || [], j = asOf(a, d, incl); return { a, j: j >= 0 && (Date.parse(d) - Date.parse(a[j].d)) / 86400000 > STALE_DAYS ? -1 : j }; };
  const ago = n => days[i - n] || null;
  const sumF = (n, f) => { let s = 0; for (let k = Math.max(0, i - n + 1); k <= i; k++) s += f(days[k]) || 0; return s; };
  const mTot = x => x ? (x.mLots || 0) + (x.oLots || 0) : null;

  // ── 資金面 ──
  { const { a, j } = us('DXY');
    if (j >= 60) {
      const c = a[j].c, ma = smaAt(a, j, 20), ma5 = smaAt(a, j - 5, 20), hi = maxC(a, j - 60, j - 1), c10 = chg(a, j, 10);
      const v = (c > ma && (c >= hi * 0.998 || c10 > 0.015)) ? -1 : (c < ma && ma < ma5) ? 1 : 0;
      add('usd', '資金', '美元指數', v, `${r2(c)}，${v < 0 ? (c >= hi * 0.998 ? '突破 60 日高點' : '10 日急升 ' + pct(c10)) : v > 0 ? '在月線下、月線往下' : '月線附近'}（月線 ${r2(ma)}）`);
    } }
  { const { a, j } = us('TWD');
    if (j >= 60) {
      const c = a[j].c, ma = smaAt(a, j, 20), hi = maxC(a, j - 60, j - 1), c10 = chg(a, j, 10);
      const v = (c > ma && (c >= hi || c10 > 0.01)) ? -1 : (c < ma && c10 < -0.005) ? 1 : 0;
      add('twd', '資金', '新台幣', v, `${r2(c)}，${v < 0 ? (c >= hi ? '貶破 60 日低點（資金外流）' : '10 日貶 ' + pct(c10)) : v > 0 ? '升值、在月線下' : '月線附近'}（月線 ${r2(ma)}）`);
    } }
  { const f5 = sumF(5, x => x.foreign), v5 = sumF(5, x => x.value);
    if (i >= 5 && v5 > 0) {
      const r = f5 / v5, v = r < -0.03 ? -1 : r > 0.03 ? 1 : 0;
      add('foreign', '資金', '外資現貨', v, `5 日${f5 >= 0 ? '買超' : '賣超'} ${fmt(Math.abs(f5))} 億（占成交 ${pct(r)}）`);
    } }
  { const k = us('XLK'), u = us('XLU'), p = us('XLP');
    if (k.j >= 20 && u.j >= 20 && p.j >= 20) {
      const diff = chg(k.a, k.j, 20) - (chg(u.a, u.j, 20) + chg(p.a, p.j, 20)) / 2;
      const v = diff < -0.03 ? -1 : diff > 0.03 ? 1 : 0;
      add('rotation', '資金', '美股攻防', v, v < 0 ? `資金躲進防禦股（科技比公用＋必需消費落後 ${pct(-diff)}）` : v > 0 ? `資金在攻擊型（科技領先 ${pct(diff)}）` : '攻防差不多');
    } }
  { const { a, j } = us('SOX');
    if (j >= 60) {
      const c = a[j].c, m20 = smaAt(a, j, 20), m60 = smaAt(a, j, 60), m20p = smaAt(a, j - 5, 20);
      const v = c < m20 && c < m60 ? -1 : c > m20 && c > m60 && m20 > m20p ? 1 : 0;
      add('sox', '資金', '費城半導體', v, `${fmt(c)}，${v < 0 ? '跌破月線和季線' : v > 0 ? '站上月線和季線' : '月線季線之間'}（月線 ${fmt(m20)}、季線 ${fmt(m60)}）`);
    } }
  { const { a, j } = us('TNX');
    if (j >= 20) {
      const dlt = a[j].c - a[j - 20].c, v = dlt >= 0.25 ? -1 : dlt <= -0.25 ? 1 : 0;
      add('yield', '資金', '美債 10 年殖利率', v, `${r2(a[j].c)}%，20 日${dlt >= 0 ? '升' : '降'} ${Math.round(Math.abs(dlt) * 100)} bp`);
    } }
  { const h = us('HYG'), f = us('IEF');
    if (h.j >= 20 && f.j >= 20) {
      const x = (h.a[h.j].c / f.a[f.j].c) / (h.a[h.j - 20].c / f.a[f.j - 20].c) - 1, v = x <= -0.015 ? -1 : x >= 0.01 ? 1 : 0;
      add('credit', '資金', '信用利差', v, v < 0 ? `高收益債比公債弱 ${pct(x)}（利差擴大）` : v > 0 ? '高收益債轉強（利差收斂）' : '平穩');
    } }

  // ── 籌碼面 ──
  const tw5 = i >= 5 ? D.twii / days[i - 5].twii - 1 : null;
  const tw3 = i >= 3 ? D.twii / days[i - 3].twii - 1 : null;
  const m5 = i >= 5 && mTot(ago(5)) ? mTot(D) / mTot(ago(5)) - 1 : null;
  const m3 = i >= 3 && mTot(ago(3)) ? mTot(D) / mTot(ago(3)) - 1 : null;
  const m10 = i >= 10 && mTot(ago(10)) ? mTot(D) / mTot(ago(10)) - 1 : null;
  if (tw5 != null && m5 != null) {
    // 大跌了融資卻沒減 → 容易回馬槍
    const trap = (tw3 <= -0.03 && m3 > -0.015) || (tw5 <= -0.05 && m5 > -0.025);
    add('marginTrap', '籌碼', '融資減不夠', trap ? -1 : 0, trap ? `大盤 5 日 ${pct(tw5)}，融資只 ${pct(m5)}（散戶沒洗乾淨，小心回馬槍）` : `大盤 5 日 ${pct(tw5)}、融資 ${pct(m5)}`);
    const chase = m5 >= 0.04;
    add('marginChase', '籌碼', '融資追價', chase ? -1 : 0, chase ? `融資 5 日大增 ${pct(m5)}（散戶追價，籌碼變亂）` : '沒有追價');
  }
  if (m10 != null) {
    const lowM = D.maint != null && D.maint < 150;
    const dl = m10 <= -0.06 || (m10 <= -0.04 && lowM);
    add('delever', '籌碼', '融資大減（去槓桿）', dl ? 1 : 0, dl ? `融資 10 日 ${pct(m10)}${D.maint ? `、維持率約 ${r1(D.maint)}%` : ''}（籌碼洗得差不多）` : `融資 10 日 ${pct(m10)}`);
  }
  if (D.maint != null) {
    const v = D.maint >= 160 ? 1 : (D.maint < 145 && (m5 == null || m5 > -0.02)) ? -1 : 0;
    add('maint', '籌碼', '融資維持率（估計）', v, `約 ${r1(D.maint)}%（上市，估計值）${v > 0 ? '：160% 以上，中小型股可以做' : v < 0 ? '：偏低但融資還沒砍，斷頭風險' : D.maint < 145 ? '：偏低，已在砍融資' : '：160% 以下，先做大型股'}`);
  }
  if (D.fOI != null && ago(5) && ago(5).fOI != null) {
    const dOI = D.fOI - ago(5).fOI;
    const v = dOI <= -15000 ? -1 : dOI >= 15000 ? 1 : 0;
    const crowd = D.fOI <= -90000;
    add('futures', '籌碼', '外資台指期', v, `淨${D.fOI < 0 ? '空' : '多'}單 ${fmt(Math.abs(D.fOI))} 口（5 日${dOI >= 0 ? '減空／加多' : '加空'} ${fmt(Math.abs(dOI))}）${crowd ? '・空單擁擠，大跌時不追殺' : ''}`);
  }

  // ── 價量與廣度 ──
  const tj = asOf(P.tw, d, true);
  const T = tj >= 0 && P.tw[tj].d === d ? P.tw[tj] : null;   // 今天加權的開高低收
  if (i >= 20 && D.above20 != null && ago(10) && ago(10).above20 != null) {
    let hi = 0; for (let k = i - 19; k <= i; k++) hi = Math.max(hi, days[k].twii);
    const near = D.twii >= hi * 0.99, drop = ago(10).above20 - D.above20;
    const v = near && drop >= 8 ? -1 : 0;
    add('diverge', '價量', '指數與個股背離', v, v ? `指數在 20 日高點附近，但站上月線的股票從 ${ago(10).above20}% 降到 ${D.above20}%` : `站上月線的股票 ${D.above20}%`);
  }
  if (D.red != null && D.black != null) {
    const v = D.black >= 2 * D.red ? -1 : D.red >= 2 * D.black ? 1 : 0;
    add('kbar', '價量', '紅 K / 黑 K 家數', v, `紅 K ${D.red}、黑 K ${D.black}${v < 0 ? '（黑 K 是紅 K 兩倍以上）' : v > 0 ? '（紅 K 是黑 K 兩倍以上）' : ''}`);
  }
  if (i >= 20) {
    const av = sumF(20, x => x.value) / 20;
    // 近 3 天內有沒有「帶量破底翻紅」（洗盤）或「量縮破底」（危險）
    let flush = null, thin = null;
    for (let k = i; k >= Math.max(20, i - 2); k--) {
      const x = days[k]; const tk = asOf(P.tw, x.date, true); const b = tk >= 0 && P.tw[tk].d === x.date ? P.tw[tk] : null;
      let lo = Infinity; for (let z = k - 20; z < k; z++) lo = Math.min(lo, days[z].twii);
      const a20 = (() => { let s = 0; for (let z = k - 19; z <= k; z++) s += days[z].value; return s / 20; })();
      const brokeLow = b ? b.l < lo : x.twii < lo;
      if (!brokeLow) continue;
      const lowerShadow = b ? (b.c >= b.o || (b.c - b.l) >= 0.6 * (b.h - b.l)) : false;
      if (lowerShadow && x.value >= 1.25 * a20) { flush = flush || x.date; }
      else if (x.twii < lo && x.value < 0.9 * a20) { thin = thin || x.date; }
    }
    const v = flush ? 1 : thin ? -1 : 0;
    add('flush', '價量', '破底的量', v, flush ? `${flush.slice(5)} 帶量破底翻紅／收下影線（洗盤）` : thin ? `${thin.slice(5)} 量縮破底（沒人接，危險）` : '近 3 天沒有破 20 日低點');
    const a5 = sumF(5, x => x.value) / 5, a60 = i >= 60 ? sumF(60, x => x.value) / 60 : null;
    if (a60) {
      const vv = a5 >= 1.15 * a60 && tw5 > 0 ? 1 : a5 <= 0.8 * a60 && tw5 < 0 ? -1 : 0;
      add('volume', '價量', '量能', vv, `5 日均量 ${fmt(a5)} 億（60 日均 ${fmt(a60)} 億）${vv > 0 ? '，放量上漲' : vv < 0 ? '，量縮下跌' : ''}`);
    }
  }

  // ── 趨勢（戰情室原本的大盤燈） ──
  let tt = null;
  if (tj >= 60) {
    tt = P.tt[tj];
    const ma60 = smaAt(P.tw, tj, 60), c = P.tw[tj].c;
    const v = tt.trend === 1 && c >= ma60 ? 1 : tt.trend === -1 && c < ma60 ? -1 : 0;
    add('trend', '趨勢', '大盤日線＋季線', v, `日線${tt.trend === 1 ? '多' : '空'}、${c >= ma60 ? '站上' : '跌破'}季線 ${fmt(ma60)}`);
  }

  const score = r1(L.reduce((s, x) => s + (x.w || 0) * x.v, 0));
  const st = LEVELS.find(x => score >= x.min);
  // 止跌訊號：大方向偏空，但出現「融資大減」或「帶量破底翻紅」→ 可以小量試單、等日線翻多
  const bottom = st.mult <= 0.25 && L.some(x => (x.k === 'delever' || x.k === 'flush') && x.v > 0);
  return { date: d, mode, cover: coverOf(L), score, state: { ...st }, bottom, lights: L, tt: tt ? { trend: tt.trend, upper: tt.upper, lower: tt.lower } : null };
}

/*
 * 關鍵價位：加權指數站上哪裡升一級、跌破哪裡降一級
 * 用短線壓力支撐（近期高低點、月線、季線、日線翻多／翻空價、跳空缺口）
 */
function levels(P, d, ttNow) {
  const a = P.tw, j = asOf(a, d, true);
  if (j < 60) return null;
  const c = a[j].c;
  const cand = [];
  const push = (p, why) => { if (p && isFinite(p)) cand.push({ p: Math.round(p), why }); };
  push(smaAt(a, j, 20), '月線'); push(smaAt(a, j, 60), '季線');
  let h20 = -Infinity, l20 = Infinity; for (let k = j - 19; k <= j; k++) { h20 = Math.max(h20, a[k].h); l20 = Math.min(l20, a[k].l); }
  push(h20, '20 日高點'); push(l20, '20 日低點');
  let h5 = -Infinity, l5 = Infinity; for (let k = j - 4; k <= j; k++) { h5 = Math.max(h5, a[k].h); l5 = Math.min(l5, a[k].l); }
  push(h5, '5 日高點'); push(l5, '5 日低點');
  if (ttNow) { if (ttNow.trend !== 1) push(ttNow.upper, '日線翻多價'); else push(ttNow.lower, '日線翻空價'); }
  for (let k = j; k > j - 20 && k > 0; k--) {   // 還沒補的跳空缺口
    if (a[k].l > a[k - 1].h) { let filled = false; for (let z = k + 1; z <= j; z++) if (a[z].l <= a[k - 1].h) filled = true; if (!filled) push(a[k - 1].h, `${a[k].d.slice(5)} 跳空缺口下緣`); }
    if (a[k].h < a[k - 1].l) { let filled = false; for (let z = k + 1; z <= j; z++) if (a[z].h >= a[k - 1].l) filled = true; if (!filled) push(a[k - 1].l, `${a[k].d.slice(5)} 跳空缺口上緣`); }
  }
  const up = cand.filter(x => x.p > c * 1.002).sort((x, y) => x.p - y.p);
  const dn = cand.filter(x => x.p < c * 0.998).sort((x, y) => y.p - x.p);
  const merge = arr => { const out = []; for (const x of arr) { const m = out.find(o => Math.abs(o.p - x.p) / x.p < 0.004); if (m) m.why += '／' + x.why; else out.push({ ...x }); } return out.slice(0, 3); };
  return { close: Math.round(c), up: merge(up), down: merge(dn) };
}

module.exports = { LIGHTS, coverOf, evaluate, levels, prep, asOf, smaAt, chg, W, LEVELS, pct, fmt, r1, r2 };
