// 原型用的「內容」規則：只做得出儲存測試需要的樣子，不是正式的掃描規則。正式接線時換成 worker.js 裡的 applyScan、swingReport 等
//   正式接線時要保留的重點：bar 以前就發生、或不能證明是之後才發生的跌破，只能寫「請先核對」
//   內容 = { swing: { positions, closed, scan, scanAt }, orders, runs, runsOff, posRev }
//   posRev = 整份持倉最後一次異動的版本號，每筆持倉的 v = 這一筆最後一次異動的版本號。都由 seal 在存檔時統一蓋上，只會往前，各個動作自己不能碰
import { stop, canon } from './store.js';
const what = p => [p.date, p.price, p.shares, p.A ?? '', p.split ? p.split.d + ':' + p.split.s : '', p.rs || ''].join('|');
// 一筆持倉的識別 = 第幾版改的＋內容。掃描、提醒從「開始算」就要帶著它，一路核對到送出前。改掉再改回來，內容一樣但版本不同，算不同
export const posVer = p => `${p.v}|${what(p)}`;
const no = m => stop('bad', '沒有存。' + m), day = x => /^\d{4}-\d\d-\d\d$/.test(x || ''), pos = x => Number.isFinite(x) && x > 0;
const held = (d, f = posVer) => canon(Object.fromEntries(d.swing.positions.map(p => [p.id, f(p)])));
// 現在合格：掃描完整，而且從掃描到現在，整份持倉（有哪幾筆、每筆的內容）一次都沒有動過。改掉再改回來也算動過
export const okNow = d => { const c = d.swing.scan; return !!(c && c.okAt) && Number.isInteger(d.posRev) && c.posRev === d.posRev && canon(c.pvs || {}) === held(d); };
export function shape(d) {      // 匯入、存檔、備份、復原前都要過。不合格就丟錯，不修、不猜。0 筆持倉可以，但結構要完整
  const s = d && d.swing;
  if (!d || !d.orders || !pos(d.orders.at) || !Array.isArray(d.orders.rows) || d.orders.rows.some(x => !x || typeof x !== 'object' || Array.isArray(x))) throw no('掛單表格式不對');
  if (!s || !Array.isArray(s.positions) || !Array.isArray(s.closed)) throw no('持倉格式不對');
  for (const p of s.positions) if (!p || typeof p.id !== 'string' || typeof p.code !== 'string' || !pos(p.price) || !Number.isInteger(p.shares) || p.shares < 1 || !day(p.date)) throw no('有一筆持倉不完整');
  if (s.closed.some(p => !p || typeof p.id !== 'string')) throw no('有一筆已賣紀錄不完整');
  const ids = [...s.positions, ...s.closed].map(p => p.id);
  if (new Set(ids).size !== ids.length) throw no('有兩筆用同一個編號');
  return d;
}
// 每一次改內容都要過的最後一關（commit 統一呼叫，漏不掉）：整份內容完整才放行，再判斷持倉有沒有動、蓋上版本號
export function seal(d, was, { kind, rev }) {
  shape(d);
  const keep = kind !== 'import' && kind !== 'restore' && was.swing, old = new Map(keep ? was.swing.positions.map(p => [p.id, p]) : []);
  const positions = d.swing.positions.map(p => ({ ...p, v: old.has(p.id) && what(old.get(p.id)) === what(p) ? old.get(p.id).v : rev }));
  return { ...d, swing: { ...d.swing, positions }, posRev: keep && held(was, what) === held(d, what) ? was.posRev : rev };
}
const find = (d, id) => d.swing.positions.find(p => p.id === id) || (() => { throw no('找不到這筆持倉'); })();
export const DO = {
  buy: (r, op) => d => {
    if (!/^\d{4,6}[A-Z]?$/.test(r.code || '') || !pos(r.price) || !Number.isInteger(r.shares) || r.shares < 1 || !day(r.date)) throw no('代號、日期、價格、股數要填');
    if (d.swing.positions.some(p => p.code === r.code)) throw no('這檔已經在持倉裡');
    d.swing.positions.push({ id: 'p-' + op, code: r.code, name: r.name || r.code, date: r.date, price: r.price, shares: r.shares, A: null, stop: r.stop ?? null, last: r.price, lastDate: r.date });
    return { data: shape(d), res: { did: 'buy' } };
  },
  sell: r => d => {
    const p = find(d, r.id);
    if (!pos(r.price)) throw no('價格沒填');
    d.swing.positions = d.swing.positions.filter(x => x !== p);
    d.swing.closed.unshift({ ...p, sellPrice: r.price, sellDate: r.date });
    return { data: shape(d), res: { did: 'sell' } };
  },
  edit: r => d => {
    const p = find(d, r.id);
    if (r.shares !== undefined) p.shares = r.shares;
    if (r.price !== undefined) p.price = r.price;
    return { data: shape(d), res: { did: 'edit' } };
  },
  delete: r => d => {
    const p = find(d, r.id);
    d.swing.positions = d.swing.positions.filter(x => x !== p);
    return { data: shape(d), res: { did: 'delete' } };
  },
  orders: r => d => ({ data: { ...d, orders: { at: r.at, rows: r.rows } }, res: { did: 'orders' } }),
  // 收盤掃描：每次都對現在的持倉重新審。版本對不上的只標待核，數字不動。持倉、掃描結果、成績、要送的收盤整理是同一筆交易
  scan: (r, op) => (d, cur, now) => {
    const s = d.swing;
    if (!day(r.date) || !Array.isArray(r.rows) || !Number.isInteger(r.posRev)) throw no('掃描格式不對，或沒有帶開始算時的持倉版本');
    if (s.scan && (r.date < s.scan.date || (r.date === s.scan.date && r.made < s.scan.made))) throw stop('old', '這份掃描比現有的舊，沒有存');
    let n = 0;
    for (const p of s.positions) {
      const u = r.rows.filter(x => x && x.id === p.id);
      if (u.length !== 1 || u[0].pv !== posVer(p) || !pos(u[0].last) || !pos(u[0].stop)) { p.chk = 'stale'; continue; }
      // 跌破是哪一天：本來就跌破的，保留原本那天。復原之後第一次重算就已經跌破的，不能證明是新的，算在界線以前
      const broke = u[0].last < u[0].stop, on = p.broke ? p.brokeOn : cur.bar && p.lastDate <= cur.bar ? cur.bar : r.date;
      Object.assign(p, { last: u[0].last, stop: u[0].stop, lastDate: r.date, broke, brokeOn: broke ? on : null }); delete p.chk; n++;
    }
    const good = r.posRev === d.posRev && n === s.positions.length && r.rows.length === n, had = s.scan && s.scan.date === r.date && okNow(d);
    if (had && !good) throw stop('old', '今天已經有合格的結果，這份缺資料，沒有存');
    s.scan = { date: r.date, made: r.made, rid: op, okAt: good ? now : null, posRev: r.posRev, pvs: Object.fromEntries(s.positions.map(p => [p.id, p.chk ? null : posVer(p)])) };      // 記開始算的那一版，不是收到的那一刻
    d.runs = { ...(d.runs || {}), [r.date]: { got: now, q: good ? 1 : 0 } };
    return { data: shape(d), res: { did: 'scan', good }, notes: [{ id: 'close:' + r.date, kind: 'close', day: r.date, need: { date: r.date }, until: now + 6 * 3600000 }] };
  },
};
// 通知文字永遠照「現在的內容」重寫。含動作的字只出現在確定、合格、版本對得上的情況
export const ACT = /賣|買|減碼|加碼|出場/;
export function render(n, d, { extra, bar }) {
  if (extra) return { q: 0, text: `🟡【請先核對】剛才有一則 ${n.id.split(':')[0] === 'close' ? '收盤整理' : '盤中提醒'}，可能已經送到，也可能沒有。請看波段帳頁和券商 App，再自己決定。` };
  const s = d.swing;
  if (n.kind === 'close') {
    if (!s.scan || s.scan.date !== n.need.date) return { why: '這一天的掃描已經不是現在的結果' };
    const good = okNow(d), out = s.positions.filter(p => p.broke && !p.chk && s.scan.pvs[p.id] === posVer(p) && p.brokeOn > bar), old = s.positions.filter(p => p.broke && !(p.brokeOn > bar)), moved = s.positions.filter(p => !old.includes(p) && (p.chk || s.scan.pvs[p.id] !== posVer(p)));
    return { q: good ? 1 : 0, ver: s.scan.rid, text: [`【收盤整理】${s.scan.date} ${good ? '合格' : '缺資料，或算好之後持倉有改過，要重新算'}`, ...out.map(p => `要賣：${p.name} ${p.code} ${p.shares} 股，跌破 ${p.stop}`),
      ...old.map(p => `請先核對：${p.name} ${p.code} 在資料復原以前可能就跌破過，可能已經提醒過`),
      ...moved.map(p => `請先核對：${p.name} ${p.code} 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算`)].join('\n') };
  }
  const p = s.positions.find(x => x.id === n.need.id);
  if (!p || posVer(p) !== n.need.pv) return { why: '這筆持倉已經賣掉或改過' };
  if (p.broke && !(p.brokeOn > bar)) return { why: '跌破可能發生在資料復原以前' };
  return { q: 1, ver: posVer(p), text: `【盤中】${p.name} ${p.code} 碰到停損 ${p.stop}，賣 ${p.shares} 股` };
}
// 成績分兩件事，不能混在一起：
//   then 當初：合格的那一版，平台在期限前確定收到（看每次送出的紀錄，補記的也算）
//   now  現在：當初成立，而且還是同一輪、同一次掃描、之後持倉沒改過，也不曾作廢或補過核對
export function grade({ row, tries, d, run, due }) {
  const hit = tries.find(t => t.result === 'sent' && !t.extra && t.q === 1 && t.doneAt <= due), s = d.swing.scan;
  return { then: !!hit, now: !!hit && !!row && row.status === 'sent' && row.owner === hit.owner && row.run === run && okNow(d) && !!s && s.rid === row.ver };
}
