// D1 隔離原型的測試 Worker。只有假資料，不對外連線；「推播平台」是資料庫裡的一張假收件匣 inbox
//   x-fault 標頭用來製造故障，只有這個測試 Worker 有
import * as S from './store.js';
import * as M from './move.js';
import { DO, render, posVer, okNow } from './domain.js';
import { PAGE } from './page.js';
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const HTTP = { stale: 409, reused: 409, old: 409, dup: 409, frozen: 423, mode: 409, data: 409, bad: 400, unknown: 503, lost: 503, schema: 503, kv: 409, backup: 400, none: 503 };
const crash = () => Object.assign(new Error('程式中斷'), { crash: true });
// 包一層資料庫，在指定的地方出錯。n = 第幾次 batch（從 1 起）
function faulty(db, f) {
  if (!f) return db;
  const [what, at] = f.split('@'); let n = 0;
  const wrap = d => new Proxy(d, { get(t, k) {
    if (k === 'batch') return async L => {
      n++;
      if (what === 'down') throw new Error('D1_ERROR: Network connection lost.');
      if (what === 'quota') throw new Error('D1_ERROR: account has exceeded the free tier daily row read limit');
      if (what === 'before' && n >= +at) throw new Error('D1_ERROR: Network connection lost.');
      if (what === 'hold' && n === +at) await new Promise(r => setTimeout(r, 300));      // 停一下，讓別人先寫
      const r = await t.batch(L);
      if (what === 'after' && n === +at) throw new Error('D1_ERROR: Network connection lost.');
      return r;
    };
    const v = t[k];
    return typeof v === 'function' ? v.bind(t) : v;
  } });
  return wrap(db);
}
// 假平台：真的收到就寫進 inbox。故障：send-lost 收到了但回應斷掉、send-no 明確沒收、send-maybe 沒收到也沒回應、send-crash 收到後程式中斷
const sender = (env, f) => async (text, n) => {
  if (f === 'send-no') throw Object.assign(new Error('429'), { sure: true });
  if (f === 'send-maybe') throw new Error('timeout');
  if (f === 'send-slow') await new Promise(r => setTimeout(r, 400));
  await env.DB.prepare('INSERT INTO inbox (id, text) VALUES (?, ?)').bind(n.id, text).run();
  if (f === 'send-lost') throw new Error('timeout');
  if (f === 'send-crash') throw crash();
};
export async function handle(request, env) {
  const url = new URL(request.url), p = url.pathname.slice(1), f = request.headers.get('x-fault') || '', db = faulty(env.DB, f), b = request.method === 'POST' ? await request.json() : {}, now = b.now || Date.now();
  if (p === '') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  try {
    if (p === 'install') { await S.install(db); await env.DB.prepare('CREATE TABLE inbox (n INTEGER PRIMARY KEY, id TEXT, text TEXT)').run(); await S.start(db, now); return J({ ok: true }); }
    if (p === 'state') { const c = await S.load(db); return J({ head: c.head, rev: c.rev, mode: c.mode, sum: c.sum, data: c.data, okNow: c.data.swing ? okNow(c.data) : null, pv: c.data.swing ? Object.fromEntries(c.data.swing.positions.map(x => [x.id, posVer(x)])) : {} }); }
    if (p === 'do') { const A = DO[b.kind]; if (!A) throw S.stop('bad', '不支援'); if (b.kind !== 'scan' && typeof b.head !== 'string') throw S.stop('bad', '沒有存。缺少看到的版本'); return J(await S.commit(db, { op: b.op, kind: b.kind, req: b.req, head: b.kind === 'scan' ? undefined : b.head, now, apply: A(b.req, b.op, now) })); }
    if (p === 'notify') { const c = await S.load(db); await S.enqueue(db, b.notes, c, now); return J({ ok: true }); }
    if (p === 'sweep') return J(await S.sweep(db, { now, render, send: sender(env, f) }));
    if (p === 'backup') return J(await S.backup(db, now));
    if (p === 'restore') return J(await S.restore(db, b.backup, { op: b.op, now }));
    if (p === 'rebuild') { const c = await S.rebuild(db, b.backup); return J({ head: c.head, mode: c.mode }); }
    if (p === 'freeze' || p === 'open') return J(await S[p](db, { op: b.op, now, sum: b.sum }));
    if (p === 'prune') return J(await S.prune(db, now));
    if (p === 'in') return J(await M.bringIn(db, env.KV, { op: b.op, now }));
    if (p === 'golive') return J(await M.goLive(db, env.KV, { op: b.op, now }));
    if (p === 'touched') return J(await M.kvTouched(db, env.KV));
    if (p === 'back') return J(await M.goBack(db, env.KV, { op: b.op, now }));
    return J({ error: '不支援' }, 404);
  } catch (e) { if (e.crash) throw e; return J({ error: e.message, code: e.code || 'error', ...(e.head ? { head: e.head } : {}), ...(e.why ? { why: e.why } : {}), ...(e.from ? { from: e.from } : {}) }, HTTP[e.code] || 500); }
}
export default { fetch: handle };
