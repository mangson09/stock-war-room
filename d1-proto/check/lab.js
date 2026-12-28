// 測試共用：在本機開兩個互相獨立的 Worker，接同一個假 D1、同一個假 KV。對外連線一律擋下來並記數
import { Miniflare, Response as R } from 'miniflare';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const SRC = process.env.SRC ? pathToFileURL(process.env.SRC + '/') : new URL('../', import.meta.url),      // SRC 只給 repro.js 用：拿另一個資料夾的舊版程式來跑
  FILES = ['lab.js', 'store.js', 'move.js', 'domain.js', 'schema.js', 'page.js'];
export const T0 = Date.parse('2026-12-22T14:46:00+08:00'), MIN = 60000, D = '2026-12-22';
export async function lab({ patch = {}, dir, port } = {}) {
  const modules = FILES.map(f => { let c = readFileSync(new URL(f, SRC), 'utf8'); for (const [a, b] of patch[f] || []) { if (!c.includes(a)) throw new Error('改壞的地方找不到：' + a); c = c.replace(a, () => b); } return { type: 'ESModule', path: '/' + f, contents: c }; });
  const net = { n: 0 }, w = name => ({ name, modulesRoot: '/', modules, compatibilityDate: '2026-07-01', ...(name === 'c' ? {} : { bindings: { LAB: 'fake-only' } }), d1Databases: { DB: 'fake-db' }, kvNamespaces: { KV: 'fake-kv' }, outboundService: () => { net.n++; return new R('擋下來', { status: 599 }); } });
  const mf = new Miniflare({ workers: [w('a'), w('b'), w('c')], ...(dir ? { d1Persist: dir, kvPersist: false } : {}), ...(port ? { port } : {}) });
  await mf.ready;
  const [a, b] = [await mf.getWorker('a'), await mf.getWorker('b')], db = await mf.getD1Database('DB', 'a'), kv = await mf.getKVNamespace('KV', 'a');
  const call = (w = a) => async (path, body, fault, more = {}) => { const h = { ...(fault ? { 'x-fault': fault } : {}), ...(more.gate ? { 'x-gate': more.gate } : {}), ...(more.jump ? { 'x-jump': more.jump } : {}), ...(more.skip ? { 'x-skip': String(more.skip) } : {}) }, r = await w.fetch('http://lab/' + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: h }).catch(e => { if (/程式中斷/.test(e.message)) return new R(e.message, { status: 500 }); throw e; }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { crash: t.slice(0, 200) }; } return { s: r.status, ...(Array.isArray(j) ? { list: j } : j) }; };
  // 暫停點：hold 等到有 n 個請求真的停在那一步；go 放行。沒有停到就報錯，不會假裝有
  const hold = async (tag, n = 1) => { for (let i = 0; i < 3000; i++) { if ((await db.prepare('SELECT COUNT(*) n FROM gate WHERE tag = ? AND go = 0').bind(tag).first('n')) >= n) return; await new Promise(r => setTimeout(r, 10)); } throw new Error('測具：沒有停到 ' + tag); };
  const go = tag => db.prepare('UPDATE gate SET go = 1 WHERE tag = ? AND go = 0').bind(tag).run();
  return { mf, db, kv, net, hold, go, A: call(a), B: call(b), C: call(await mf.getWorker('c')), end: () => mf.dispose() };
}
export const id = k => `${k}-${randomUUID()}`;
// 假持倉（代號是編的）
export const P = (n, x = {}) => ({ id: 'h' + n, code: '900' + n, name: '假股' + n, date: '2026-12-10', price: 100, shares: 1000, A: 4, stop: 90, last: 100, lastDate: '2026-12-21', ...x });
export const SWING = (n = 3) => ({ positions: Array.from({ length: n }, (_, i) => P(i + 1)), closed: [], scan: null, scanAt: null });
export const ORD = JSON.stringify({ at: 1, rows: [] });
export async function fill(L, swing = SWING()) {      // 照正式的順序：KV 有假資料 → 建表 → 匯入 → 核對 → 啟用
  await L.kv.put('swing', JSON.stringify(swing)); await L.kv.put('orders', ORD); let h;
  for (const [p, b] of [['install', { now: T0 }], ['close', { now: T0 }], ['in', { op: 'import-000001', now: T0 }], ['golive', { op: 'golive-000001', now: T0 }]]) { const r = await L.A(p, { ...b, ...(h ? { head: h } : {}) }); if (r.s !== 200 && !(p === 'close' && r.s === 404)) throw new Error(p + '：' + JSON.stringify(r)); h = (await L.A('state')).head; }      // 舊版沒有 close，repro.js 拿舊版來跑時跳過
  return L.A('state');
}
const bare = p => [p.date, p.price, p.shares, p.A ?? '', '', ''].join('|');
// 一筆持倉的識別。v 是 D1 蓋的版本；舊版程式沒有 v，就只有內容（repro.js 拿舊版來跑時用）
export const ver = p => (p.v === undefined ? '' : p.v + '|') + bare(p);
export const row = (p, x = {}) => ({ id: p.id, pv: ver(p), last: 101, stop: 91, ...x });
// st = 開始算的時候讀到的狀態。用 P(1) 手寫的列沒有版本，補上 st 裡那一筆的版本
export const scan = (st, rows, x = {}) => ({ kind: 'scan', op: id('scan'), run: st.run, now: T0, req: { date: D, made: T0 - MIN, posRev: st.data.posRev, rows: (rows || st.data.swing.positions.map(p => row(p))).map(r => { const p = st.data.swing.positions.find(p => p.id === r.id); return p && r.pv === bare(p) ? { ...r, pv: st.pv[p.id] } : r; }), ...x } });
export const inbox = async L => (await L.db.prepare('SELECT id, text FROM inbox ORDER BY n').all()).results;
export const out = async (L, k) => (await L.db.prepare('SELECT * FROM outbox WHERE id = ?').bind(k).first());
// 不變的規則：任何時候都要成立
export async function sound(L) {
  const one = async (q) => (await L.db.prepare(q).first()), s = await one('SELECT * FROM state'), o = (await L.db.prepare('SELECT * FROM ops ORDER BY rev').all()).results, bad = [];
  if ((await one('SELECT count(*) n FROM state')).n !== 1) bad.push('state 不是一列');
  if (o.some((x, i) => x.rev !== i + 1 || x.base !== i || (i && x.baseOp !== o[i - 1].op))) bad.push('動作紀錄不連續');
  const z = o.at(-1);
  if (o.some((x, i) => i && (x.baseDb !== o[i - 1].db || x.baseRun !== o[i - 1].run)) || (z && (z.db !== s.db || z.run !== s.run))) bad.push('資料庫身分或輪次接不起來');
  if (s.rev !== o.length || (z && (z.op !== s.op || z.sum !== s.sum || (z.data !== null && z.data !== s.data)))) bad.push('現在的內容跟最後一個動作對不起來');
  return bad;
}
// 管理動作：先看現在的內容，再帶著看到的版本去做（跟真的操作一樣）
export const adm = async (L, path, x = {}, more) => { const s = await L.A('state'); return L.A(path, { op: id(path), head: s.head, sum: s.sum, now: T0, ...x }, '', more); };
export const note = (st, k, p, x = {}) => ({ run: st.run, now: T0, notes: [{ id: k, kind: 'exit', day: D, need: { id: p, pv: st.pv[p] }, until: T0 + 600 * MIN, ...x }] });
export const tries = async (L, k) => (await L.db.prepare('SELECT * FROM tries WHERE id = ? ORDER BY at, owner').bind(k).all()).results;
// 假裝 Cloudflare 的時間回復：把每一張表整個換回以前的樣子（規則先拿掉、換完再裝回去），KV 不會跟著回去
export async function snap(L) { const o = {}; for (const t of ['state', 'ops', 'outbox', 'tries', 'fence', 'pens']) o[t] = (await L.db.prepare('SELECT * FROM ' + t).all()).results; return o; }
export async function rewind(L, o, SCHEMA) {
  const T = SCHEMA.filter(x => x.startsWith('CREATE TRIGGER')), S = [...T.map(x => L.db.prepare('DROP TRIGGER ' + x.split(' ')[2]))];
  for (const t of Object.keys(o)) { S.push(L.db.prepare('DELETE FROM ' + t)); for (const x of o[t]) { const K = Object.keys(x); S.push(L.db.prepare(`INSERT INTO ${t} (${K.join(',')}) VALUES (${K.map(() => '?').join(',')})`).bind(...K.map(k => x[k]))); } }
  await L.db.batch([...S, ...T.map(x => L.db.prepare(x))]);
}
