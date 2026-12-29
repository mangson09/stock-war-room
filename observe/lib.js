/* 觀測用的純計算（沒有網路），test.js 會測 */
'use strict';
const cellNum = v => { const s = typeof v === 'string' ? v.trim() : v; return typeof s === 'number' ? (s >= 0 && s < Infinity ? s : null) : typeof s === 'string' && /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : null; };
const rocDay = v => { const x = String(v == null ? '' : v).replace(/\D/g, ''); return x.length === 7 ? `${+x.slice(0, 3) + 1911}-${x.slice(3, 5)}-${x.slice(5)}` : x.length === 8 ? `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6)}` : ''; };
const isStock = c => /^[1-9]\d{3}$/.test(c);
const F = { tse: ['Code', 'TradeVolume', 'ClosingPrice'], otc: ['SecuritiesCompanyCode', 'TradingShares', 'Close'] };
// 清單 → 聚合數字 + 逐檔資料（逐檔只在記憶體裡用）。代號先統一成文字再去重；型別不對、重複、衝突都另外計
function digest(k, rows) {
  if (!Array.isArray(rows)) throw new Error('格式不對');
  const [fc, fv, fp] = F[k], map = new Map(), dates = {}, a = { rows: rows.length, n: 0, dup: 0, conflict: 0, badType: 0, odd: 0, blank: 0, elig: 0, lowVol: 0, lowPx: 0 };
  const none = v => typeof v === 'string' && /^-*$/.test(v.trim());      // 空白或「--」：官方清單對整天沒成交的股票會整列留空
  for (const r of rows) {
    const raw = r && r[fc], code = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '';
    if (!isStock(code)) continue;
    if (typeof raw !== 'string') a.badType++;
    const d = rocDay(r.Date) || '看不懂', v = cellNum(r[fv]), c = cellNum(r[fp]);
    dates[d] = (dates[d] || 0) + 1;
    if (map.has(code)) { a.dup++; const x = map.get(code); if (x.v !== v || x.c !== c) a.conflict++; continue; }
    map.set(code, { v, c });
    if (none(r[fv]) && none(r[fp])) a.blank++;
    else if (v == null || !Number.isInteger(v) || (v >= 300e3 && !(c > 0))) a.odd++; else if (v < 300e3) a.lowVol++; else if (c < 10) a.lowPx++; else a.elig++;
  }
  a.n = map.size;
  return { a, dates, map };
}
// 交易所網站查詢頁的格式 → 跟開放資料一樣的欄位。明確回答「沒有資料」時回空陣列；格式看不懂就丟錯，不能當成還沒公布
function webRows(k, j) {
  const T = (j && (j.tables || [j])) || [], c = v => String(v == null ? '' : v).trim(), want = k === 'tse' ? ['證券代號', '成交股數', '收盤價'] : ['代號', '成交股數', '收盤'];
  for (const t of T) {
    const f = (t && t.fields || []).map(c), ix = want.map(w => f.indexOf(w));
    if (ix.some(i => i < 0) || !Array.isArray(t.data) || !t.data.length) continue;
    const D = j.date || t.date;
    return t.data.map(r => ({ Date: D, [F[k][0]]: c(r[ix[0]]), [F[k][1]]: c(r[ix[1]]), [F[k][2]]: c(r[ix[2]]) }));
  }
  if (/沒有符合|查無/.test(c(j && j.stat)) || (T.length && T.every(t => t && Array.isArray(t.data) && !t.data.length))) return [];
  throw new Error('格式不對');
}
// 這一次看起來齊不齊。base = 前一個交易日的不重複檔數（同一天稍早看到的舊清單）
//   達到最低檔數不等於齊：還要跟前一個交易日差不多（至少 98%），之後再跟 16:30 的最後一份比
const MIN = { tse: 700, otc: 600 };
function listState(k, D, today, base) {
  const ds = Object.keys(D.dates), why = [];
  if (!ds.length || ds.every(d => d !== today)) return { st: 'old', why: ['還是舊日期'] };
  if (ds.length > 1) why.push('日期混雜');
  if (D.a.n < MIN[k]) why.push('檔數太少');
  if (base && D.a.n < base * 0.98) why.push('比前一個交易日少 2% 以上');
  if (D.a.dup) why.push('有重複'); if (D.a.badType) why.push('代號型別不對'); if (D.a.odd) why.push('有看不懂的數字');
  return { st: why.length ? 'part' : 'full', why };
}
// 兩份清單差幾檔：a → b
function diff(a, b) { let add = 0, gone = 0, chg = 0, chgClose = 0;      // chg = 量或收盤價有變；chgClose = 其中收盤價有變的
  for (const [c, x] of b) { const y = a.get(c); if (!y) add++; else if (y.v !== x.v || y.c !== x.c) { chg++; if (y.c !== x.c) chgClose++; } } for (const c of a.keys()) if (!b.has(c)) gone++; return { add, gone, chg, chgClose }; }
// Yahoo 日線對官方收盤。ref = 官方逐檔（只看量 ≥ 300 張、有收盤價的）；同日 = 日期是今天而且有價格
function match(bars, ref, suf, today) {
  const o = { cmp: 0, sameDay: 0, closeOk: 0, volOk: 0, noBar: 0 };
  for (const [c, x] of ref) { if (!(x.v >= 300e3 && x.c >= 10)) continue; const b = bars[c + suf]; if (!b) { o.noBar++; continue; } o.cmp++; if (b.d === today && b.c > 0) { o.sameDay++; if (Math.abs(b.c - x.c) < 0.006) o.closeOk++; if (b.v > 0 && Math.abs(b.v / x.v - 1) < 0.02) o.volOk++; } }
  return o;
}
// 第一次成立的區間：[上一次確定還沒成立, 第一次看見成立]。抓不到的那幾次分開列，不能當成「還沒公布」
function firstSeen(rs, f) {      // f(r) → true 成立／false 還沒／null 抓不到
  let lastNo = null, unk = [];
  for (const r of rs) { const v = f(r); if (v === true) return { from: lastNo, to: r.at, unknownBetween: unk }; if (v === false) { lastNo = r.at; unk = []; } else unk.push(r.at); }
  return { from: lastNo, to: null, unknownBetween: unk };
}
module.exports = { cellNum, rocDay, webRows, digest, listState, diff, match, firstSeen, F };
