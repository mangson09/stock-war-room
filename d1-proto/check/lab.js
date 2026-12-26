// 測試共用：在本機開兩個互相獨立的 Worker，接同一個假 D1、同一個假 KV。對外連線一律擋下來並記數
import { Miniflare, Response as R } from 'miniflare';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const SRC = new URL('../', import.meta.url), FILES = ['lab.js', 'store.js', 'move.js', 'domain.js', 'schema.js', 'page.js'];
export const T0 = Date.parse('2026-12-22T14:46:00+08:00'), MIN = 60000, D = '2026-12-22';
export async function lab({ patch = {}, dir, port } = {}) {
  const modules = FILES.map(f => { let c = readFileSync(new URL(f, SRC), 'utf8'); for (const [a, b] of patch[f] || []) { if (!c.includes(a)) throw new Error('改壞的地方找不到：' + a); c = c.replace(a, () => b); } return { type: 'ESModule', path: '/' + f, contents: c }; });
  const net = { n: 0 }, w = name => ({ name, modulesRoot: '/', modules, compatibilityDate: '2026-07-01', d1Databases: { DB: 'fake-db' }, kvNamespaces: { KV: 'fake-kv' }, outboundService: () => { net.n++; return new R('擋下來', { status: 599 }); } });
  const mf = new Miniflare({ workers: [w('a'), w('b')], ...(dir ? { d1Persist: dir, kvPersist: false } : {}), ...(port ? { port } : {}) });
  await mf.ready;
  const [a, b] = [await mf.getWorker('a'), await mf.getWorker('b')], db = await mf.getD1Database('DB', 'a'), kv = await mf.getKVNamespace('KV', 'a');
  const call = (w = a) => async (path, body, fault) => { const r = await w.fetch('http://lab/' + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: fault ? { 'x-fault': fault } : {} }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { crash: t.slice(0, 200) }; } return { s: r.status, ...(Array.isArray(j) ? { list: j } : j) }; };
  return { mf, db, kv, net, A: call(a), B: call(b), end: () => mf.dispose() };
}
export const id = k => `${k}-${randomUUID()}`;
// 假持倉（代號是編的）
export const P = (n, x = {}) => ({ id: 'h' + n, code: '900' + n, name: '假股' + n, date: '2026-12-10', price: 100, shares: 1000, A: 4, stop: 90, last: 100, lastDate: '2026-12-21', ...x });
export const SWING = (n = 3) => ({ positions: Array.from({ length: n }, (_, i) => P(i + 1)), closed: [], scan: null, scanAt: null });
export async function fill(L, swing = SWING()) {      // 照正式的順序：KV 有假資料 → 建表 → 匯入 → 核對 → 啟用
  await L.kv.put('swing', JSON.stringify(swing)); await L.kv.put('orders', JSON.stringify({ at: 1, rows: [] }));
  for (const [p, b] of [['install', { now: T0 }], ['in', { op: 'import-000001', now: T0 }], ['golive', { op: 'golive-000001', now: T0 }]]) { const r = await L.A(p, b); if (r.s !== 200) throw new Error(p + '：' + JSON.stringify(r)); }
  return L.A('state');
}
export const ver = p => [p.date, p.price, p.shares, p.A ?? '', '', ''].join('|');
export const row = (p, x = {}) => ({ id: p.id, pv: ver(p), last: 101, stop: 91, ...x });
export const scan = (st, rows, x = {}) => ({ kind: 'scan', op: id('scan'), now: T0, req: { date: D, made: T0 - MIN, rows: rows || st.data.swing.positions.map(p => row(p)), ...x } });
export const inbox = async L => (await L.db.prepare('SELECT id, text FROM inbox ORDER BY n').all()).results;
export const out = async (L, k) => (await L.db.prepare('SELECT * FROM outbox WHERE id = ?').bind(k).first());
// 不變的規則：任何時候都要成立
export async function sound(L) {
  const one = async (q) => (await L.db.prepare(q).first()), s = await one('SELECT * FROM state'), o = (await L.db.prepare('SELECT * FROM ops ORDER BY rev').all()).results, bad = [];
  if ((await one('SELECT count(*) n FROM state')).n !== 1) bad.push('state 不是一列');
  if (o.some((x, i) => x.rev !== i + 1 || x.base !== i || (i && x.baseOp !== o[i - 1].op))) bad.push('動作紀錄不連續');
  const z = o.at(-1);
  if (s.rev !== o.length || (z && (z.op !== s.op || z.sum !== s.sum || (z.data !== null && z.data !== s.data)))) bad.push('現在的內容跟最後一個動作對不起來');
  return bad;
}
