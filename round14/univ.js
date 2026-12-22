/* 重建歷史股票池：已下市櫃（FinMind 原始價＋官方除權息、減資還原）與今天被篩掉的現存股（Yahoo） */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { toBars, OLD73, patch, ymd } = require('../round12/data.js');
const { prepX, build, signalMap, loadStocks } = require('../round12/prep.js');
const DIR = process.env.R14DATA || path.join(__dirname, 'data'), MIN = 420, LIM10 = '2015-06-01', PAYLAG = 20, FLOOR = 5;
const rd = f => { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f + '.json.gz')))); } catch (e) { return null; } };
const num = s => { const v = parseFloat(String(s).replace(/<[^>]*>|,/g, '')); return isFinite(v) ? v : null; };
const dt = s => { s = String(s).trim(); let m = s.match(/^(\d{2,3})[年\/](\d{1,2})[月\/](\d{1,2})/) || s.match(/^(\d{2,3})(\d{2})(\d{2})$/); return m ? `${+m[1] + 1911}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };
const TS = d => Date.parse(d + 'T00:00:00+08:00');
// 官方除權息、減資：代號 → [{d, f, kind}]，f＝參考價 ÷ 前收盤
function events() {
  const E = new Map(), stat = {}, add = (src, kind, r, iD, iC, iB, iR) => { const d = dt(r[iD]), c = String(r[iC]).trim(), b = num(r[iB]), a = num(r[iR]); if (!d || !(b > 0) || !(a > 0)) { stat[src + '_略過'] = (stat[src + '_略過'] || 0) + 1; return; } if (!E.has(c)) E.set(c, []); E.get(c).push({ d, f: a / b, kind }); stat[src] = (stat[src] || 0) + 1; };
  for (const f of fs.readdirSync(path.join(DIR, 'off'))) { const n = f.replace('.json.gz', ''), j = rd('off/' + n); if (!j) continue;
    if (n.startsWith('twse_ex_')) for (const r of j.data || []) add('twse_ex', '除權息', r, 0, 1, 3, 4);
    if (n.startsWith('twse_red_')) for (const r of j.data || []) add('twse_red', '減資', r, 0, 1, 3, 4);
    if (n.startsWith('tpex_ex_')) for (const t of j.tables || []) for (const r of t.data || []) add('tpex_ex', '除權息', r, 0, 1, 3, 4);
    if (n === 'tpex_red') for (const t of j.tables || []) for (const r of t.data || []) add('tpex_red', '減資', r, 0, 1, 3, 4); }
  const fd = path.join(DIR, 'fmdiv'); if (fs.existsSync(fd)) for (const f of fs.readdirSync(fd)) { const c = f.replace('.json.gz', ''); for (const r of rd('fmdiv/' + c) || []) { if (!(r[1] > 0) || !(r[2] > 0)) continue; if (!E.has(c)) E.set(c, []); if (E.get(c).some(x => Math.abs(TS(x.d) - TS(r[0])) < 4 * 864e5)) continue; E.get(c).push({ d: r[0], f: r[2] / r[1], kind: '除權息(FinMind)' }); stat.fmdiv = (stat.fmdiv || 0) + 1; } }
  for (const l of E.values()) { l.sort((a, b) => a.d < b.d ? -1 : 1); for (let i = l.length - 1; i > 0; i--) if (l[i].d === l[i - 1].d && l[i].kind === l[i - 1].kind) l.splice(i, 1); }
  return { E, stat };
}
// 原始日線 → 還原日線。rows: [日期, 開, 高, 低, 收, 量, 金額]
function adjBars(rows, ev, log, code) {
  const R = []; let pc = null;
  for (const [d, o, h, l, c, v, m] of rows) { if (!(c > 0)) continue; const z = !(v > 0) || !(o > 0); R.push({ d, t: TS(d), o: z ? c : o, h: z ? c : Math.max(h, o, c), l: z ? c : Math.min(l, o, c), c, val: z ? 0 : m }); pc = c; }
  R.sort((a, b) => a.t - b.t); for (let i = R.length - 1; i > 0; i--) if (R[i].t === R[i - 1].t) R.splice(i, 1);
  const f = new Float64Array(R.length).fill(1), used = new Set();
  let k = 0; for (let i = 1; i < R.length; i++) {
    let g = 1; while (k < ev.length && ev[k].d <= R[i].d) { if (ev[k].d > R[i - 1].d) { g *= ev[k].f; used.add(k); } k++; }
    const lim = (R[i].d >= LIM10 ? 0.10 : 0.07) + 0.011; let ch = R[i].c / (R[i - 1].c * g) - 1;
    if (Math.abs(ch) > lim) { const raw = R[i].c / R[i - 1].c - 1; if (g !== 1 && Math.abs(raw) <= lim) { log.push([code, R[i].d, '官方參考價與成交價不符，不採用', g, raw]); g = 1; } else { log.push([code, R[i].d, g !== 1 ? '有公告但仍超過漲跌停，歸零' : '無公告且超過漲跌停，歸零', g, ch]); g *= 1 + ch; } }
    f[i] = g; }
  let F = 1; const out = new Array(R.length); for (let i = R.length - 1; i >= 0; i--) { const b = R[i]; out[i] = { t: b.t, o: b.o * F, h: b.h * F, l: b.l * F, c: b.c * F, val: b.val, raw: b.c }; F *= f[i]; }
  return out;
}
// 只留「上市或上櫃期間」的日線：FinMind 把興櫃（沒有漲跌停）的日子也放在同一檔裡
function board() { const T = [], H = new Set(); for (const f of fs.readdirSync(path.join(DIR, 'off'))) { const m = f.match(/twse_day_(\d{4}-\d\d-\d\d)/); if (m) H.add(m[1]); }
  for (const d of [...H].sort()) { const a = rd('off/twse_day_' + d), b = rd('off/tpex_day_' + d), z = { d, tw: new Set((a ? a.data : []).map(r => String(r[0]).trim())), otc: b ? new Set(b.flatMap(t => (t.data || []).map(r => String(r[0]).trim()))) : null }; T.push(z); } return T; }
function trim(rows, c, BD, delist, ev, note) {
  if (!BD.length) return rows; const has = new Set(rows.filter(r => r[5] > 0).map(r => r[0])), on = BD.map(z => z.tw.has(c) || (z.otc ? z.otc.has(c) : false)), first = on.indexOf(true), last = on.lastIndexOf(true); let lo = '', hi = '9999', why = [];
  if (first < 0) { note.push([c, '抽查日都不在上市櫃名單，不採用', '', '']); return []; }
  for (let i = 0; i < first; i++) if (BD[i].otc && has.has(BD[i].d)) { lo = BD[i].d; }
  for (let i = BD.length - 1; i > last; i--) if (BD[i].otc && has.has(BD[i].d)) hi = BD[i].d;
  if (hi !== '9999') { if (delist && delist > BD[last].d && delist <= hi) hi = delist; why.push('下市櫃後的興櫃期間'); }
  // 興櫃沒有漲跌停：第一次確認上市櫃之前，若一年內有 3 次以上超過漲跌停，砍到最後一次為止
  const R = rows.filter(r => r[0] < BD[first].d && r[4] > 0 && r[5] > 0), ed = new Set(ev.map(e => e.d)), J = []; for (let i = 1; i < R.length; i++) if (Math.abs(R[i][4] / R[i - 1][4] - 1) > (R[i][0] >= LIM10 ? .111 : .081) && !ed.has(R[i][0])) J.push(i); const jl = J.filter((x, k) => k >= 2 && x - J[k - 2] <= 250); if (jl.length) { const d = R[jl[jl.length - 1]][0]; if (d > lo) lo = d; } if (lo) why.push('掛牌前的興櫃期間');
  // 現存上櫃股的 Yahoo 日線從 2008 年才開始；已下市的上櫃股也只從 2008 年用起，避免只補到倒掉的公司
  if (!BD.some(z => z.d < '2008' && z.tw.has(c)) && lo < '2007-12-31') { lo = '2007-12-31'; why.push('上櫃股統一從 2008 年起'); }
  const o = rows.filter(r => r[0] > lo && r[0] < hi); if (o.length !== rows.length) note.push([c, why.join('＋'), lo, hi === '9999' ? '' : hi, rows.length, o.length]); return o; }
const INDN = [['半導體', '半導體'], ['電子零組件', '電子零組件'], ['電腦及週邊', '電腦及週邊'], ['光電', '光電'], ['通信網路', '通信網路'], ['電子通路', '電子通路'], ['資訊服務', '資訊服務'], ['其他電子', '其他電子'], ['生技', '生技醫療'], ['化學', '化學'], ['建材營造', '建材營造'], ['航運', '航運'], ['金融', '金融保險'], ['鋼鐵', '鋼鐵'], ['紡織', '紡織'], ['塑膠', '塑膠'], ['食品', '食品'], ['水泥', '水泥'], ['電機', '電機機械'], ['電器電纜', '電器電纜'], ['玻璃', '玻璃陶瓷'], ['造紙', '造紙'], ['橡膠', '橡膠'], ['汽車', '汽車'], ['觀光', '觀光餐旅'], ['貿易', '貿易百貨'], ['油電', '油電燃氣'], ['文化創意', '文化創意'], ['農業', '農業科技'], ['綠能', '綠能環保'], ['數位雲端', '數位雲端'], ['運動', '運動休閒'], ['居家', '居家生活']];
function loadAll(snap) {
  const base = loadStocks(snap).XS; base.forEach(X => { X.src = '原股票池'; });
  const info = new Map(); for (const r of (rd('fm_info') || { data: [] }).data) { const c = String(r.stock_id), z = info.get(c) || {}; const m = INDN.find(x => (r.industry_category || '').startsWith(x[0])); if (m && !z.ind) z.ind = m[1]; z.name = r.stock_name; z.type = r.type; info.set(c, z); }
  const dl = new Map(); for (const r of (rd('fm_delist') || { data: [] }).data) dl.set(String(r.stock_id), { d: r.date, name: r.stock_name }); for (const r of (rd('off/twse_susp') || { data: [] }).data) { const c = String(r[2]).trim(), d = dt(r[0]); const z = dl.get(c); if (!z || d > z.d) dl.set(c, { d, name: r[1] }); }
  const { E, stat } = events(), log = [], M = toBars(snap.px['^TWII']), P = patch(), ex = new Set(P.extra), cal = [...M.filter(b => !ex.has(ymd(b.t))).map(b => b.t), ...Object.keys(P.add).map(TS)].sort((a, b) => a - b), end = cal[cal.length - 1];
  const dead = [], scr = [], BD = board(), note = [], S = { evStat: stat, deadNoData: [], deadShort: 0, scrNoData: 0, scrShort: 0 };
  for (const c of rd('delist_codes') || []) { let r = rd('fm/' + c); if (!r || !r.length) { S.deadNoData.push(c); continue; } r = trim(r.sort((a, b) => a[0] < b[0] ? -1 : 1), c, BD, (dl.get(c) || {}).d, E.get(c) || [], note); const B = adjBars(r, E.get(c) || [], log, c); if (B.length <= MIN) { S.deadShort++; continue; } const X = prepX(c, (dl.get(c) || {}).name || (info.get(c) || {}).name || c, B); X.src = '已下市櫃'; X.dropped = [];
    const lt = B[B.length - 1].t; if (lt < end - 30 * 864e5) { let j = cal.findIndex(d => d > lt); const pay = cal[Math.min(cal.length - 1, j + PAYLAG - 1)], lr = B[B.length - 1].raw; X.term = { last: lt, pay, rec: lr >= FLOOR ? 1 : 0, raw: lr, official: (dl.get(c) || {}).d }; } dead.push(X); }
  for (const [c] of rd('cur_codes') || []) { const r = rd('yf/' + c); if (!r) { S.scrNoData++; continue; } const st = {}, B = toBars(r, st); if (B.length <= MIN) { S.scrShort++; continue; } const X = prepX(c, (info.get(c) || {}).name || c, B); X.src = '今天被篩掉'; X.dropped = st.days || []; scr.push(X); }
  for (const X of [...base, ...dead, ...scr]) X.ind2 = (info.get(X.code) || {}).ind || '其他';
  S.n = { base: base.length, dead: dead.length, scr: scr.length }; S.adjLog = log.length;
  return { U: { U0: base, U1: [...base, ...dead], U2: [...base, ...dead, ...scr], U3: [...base, ...dead, ...scr] }, log, note, S, dead, scr, E };
}
function universe(snap, XS, core) { const D = build(snap, true, { XS, stat: {} }); if (!core) D.core = new Set(); const mRs = t => { const j = D.mI.get(t); return j != null && j >= 60 ? D.M[j].c / D.M[j - 60].c - 1 : 0; }; const SG = signalMap(D, mRs), lite = new Map(); for (const [t, l] of SG.sigs) { const p = l.filter(s => !s.why); if (p.length) lite.set(t, p); } return { D, SG, lite: { cal: D.cal, sigs: lite } }; }
// 核對：每半年一天，官方全市場行情與股票池比對
function coverage(XS) { const by = new Map(XS.map(X => [X.code, X])), o = [], miss = new Map(), px = []; const days = new Set(); for (const f of fs.readdirSync(path.join(DIR, 'off'))) { const m = f.match(/_day_(\d{4}-\d\d-\d\d)/); if (m) days.add(m[1]); }
  for (const d of [...days].sort()) { const L = [], a = rd('off/twse_day_' + d), b = rd('off/tpex_day_' + d); if (a) for (const r of a.data) L.push([String(r[0]).trim(), r[1], num(r[4]), num(r[8]), '上市']); if (b) for (const t of b) for (const r of t.data || []) L.push([String(r[0]).trim(), r[1], num(r[9]), num(r[2]), '上櫃']);
    const Z = L.filter(x => /^[1-9]\d{3}$/.test(x[0]) && x[2] > 0).sort((x, y) => y[2] - x[2]), t = TS(d); let hv = 0, k420 = 0, bad = 0, n = 0; const top = Z.slice(0, 200); let t1 = 0, t2 = 0; for (const x of Z) { const X = by.get(x[0]), k = X && X.idx.get(t); if (k != null) { hv++; if (k >= MIN) k420++; if (X.src === '已下市櫃') { n++; if (Math.abs(X.bars[k].raw / x[3] - 1) > 0.001) bad++; } } else miss.set(x[0], [x[1], (miss.get(x[0]) || [0, 0])[1] + 1, d]); } for (const x of top) { const X = by.get(x[0]), k = X && X.idx.get(t); if (k != null) { t1++; if (k >= MIN) t2++; } }
    o.push([d, a ? '有' : '無', b ? '有' : '無', Z.length, hv, hv / Z.length, k420, top.length, t1, t2, n, bad]); }
  return { rows: o, miss: [...miss].map(([c, x]) => [c, ...x]) }; }
module.exports = { loadAll, universe, coverage, adjBars, events, rd, DIR, FLOOR, PAYLAG };
