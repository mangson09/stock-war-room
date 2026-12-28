// D1 隔離原型的測試 Worker。只有假資料，不對外連線；「推播平台」是資料庫裡的一張假收件匣 inbox
//   x-fault 製造故障、x-gate 停在指定的步驟等測試放行、x-skip 讓假時鐘往前跳。這些只有這個測試 Worker 有，而且一定要有 LAB 這個設定才會動
import * as S from './store.js';
import * as M from './move.js';
import { DO, render, posVer, okNow, shape, seal, grade } from './domain.js';
import { PAGE } from './page.js';
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const HTTP = { stale: 409, reused: 409, old: 409, dup: 409, frozen: 423, mode: 409, data: 409, bad: 400, unknown: 503, lost: 503, schema: 503, kv: 409, backup: 400, none: 503, run: 409, leaving: 423, quiet: 409, shape: 400, alarm: 409, pens: 409, fixed: 409, closed: 409, busy: 409, unsure: 503 };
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
const sender = (env, f, gate, tick) => async (text, n) => {
  if (f === 'send-no') throw Object.assign(new Error('429'), { sure: true });
  if (f === 'send-maybe') throw new Error('timeout');
  if (f === 'send-slow') await new Promise(r => setTimeout(r, 400));
  await gate('sending');
  await env.DB.prepare('INSERT INTO inbox (id, text) VALUES (?, ?)').bind(n.id, text).run();
  tick(); await gate('accepted');
  if (f === 'send-lost') throw new Error('timeout');
  if (f === 'send-crash') throw crash();
};
// 暫停點：走到指定的步驟就在 gate 表留一筆，等測試把它改成 go 才繼續。用資料表是因為兩個 Worker 之間沒有共用的記憶體
//   x-jump：<步驟>=<毫秒>，走到那一步之後把假時鐘往前撥。用來測「剛好在這一步過期」，不靠真的時間
const gates = (env, want) => async step => {
  const [s, tag] = want.split('#');
  if (!want || s !== step) return;
  const k = `${want}|${crypto.randomUUID()}`;
  await env.DB.prepare('INSERT INTO gate (k, tag, go) VALUES (?, ?, 0)').bind(k, want).run();
  for (let i = 0; i < 6000; i++) { if ((await env.DB.prepare('SELECT go FROM gate WHERE k = ?').bind(k).first('go')) === 1) return; await new Promise(r => setTimeout(r, 10)); }
  // 等太久就自己走掉。留一筆 -1，測試跑完時會查：就算那個請求的結果沒有人看，也算測具出錯，不會被當成「保護沒擋住」
  await env.DB.prepare('UPDATE gate SET go = -1 WHERE k = ? AND go = 0').bind(k).run();
  throw new Error('測試沒有放行：' + want);
};
// 假 KV 的延遲：請求已經送進去、還沒真的落筆，停在 kv:<名稱>（退回版的名稱去掉檢查碼）
const slowKv = (kv, gate) => new Proxy(kv, { get: (t, k) => (k === 'put' ? async (n, v) => { await gate('kv:' + n.split(':').slice(0, 2).join(':')); return t.put(n, v); } : t[k].bind(t)) });
export async function handle(request, env) {
  if (env.LAB !== 'fake-only') return new Response('', { status: 404 });
  const H = k => request.headers.get(k) || '', url = new URL(request.url), p = url.pathname.slice(1), f = H('x-fault'), db = faulty(env.DB, f), b = request.method === 'POST' ? await request.json() : {}, held = gates(env, H('x-gate')), [jumpAt, jumpBy] = H('x-jump').split('=');
  // 假時鐘：從測試給的時間開始，跟著真的時間走；x-skip 是平台每收下一則就再往前跳多少
  const t0 = Date.now(), from = b.now || t0; let skip = 0;
  const hook = async s => { await held(s); if (jumpAt && s === jumpAt) skip += +jumpBy; };
  const clock = () => from + (Date.now() - t0) + skip, now = clock(), valid = shape, adm = { op: b.op, head: b.head, sum: b.sum, clock, hook }, KV = slowKv(env.KV, hook);
  const ledger = { get: k => (f === 'ledger-get' ? Promise.reject(new Error('KV')) : env.KV.get('sent:' + k, 'json')), put: (k, v) => (f === 'ledger-put' ? Promise.reject(new Error('KV')) : env.KV.put('sent:' + k, JSON.stringify(v))) };
  if (p === '') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  try {
    if (p === 'install') { await S.install(db); await env.DB.batch(['CREATE TABLE inbox (n INTEGER PRIMARY KEY, id TEXT, text TEXT)', 'CREATE TABLE gate (k TEXT PRIMARY KEY, tag TEXT, go INTEGER)'].map(x => env.DB.prepare(x))); if (!b.empty) await S.start(db, now); return J({ ok: true }); }
    if (p === 'state') { const c = await S.load(db), s = c.data.swing, F = await env.DB.prepare('SELECT * FROM fence').first(); return J({ fence: { closed: F.closed, alarm: F.alarm && JSON.parse(F.alarm), seen: JSON.parse(F.seen).length }, posRev: c.data.posRev, head: c.head, run: c.runId, rev: c.rev, mode: c.mode, quiet: c.quiet, bar: c.bar, sum: c.sum, data: c.data, okNow: s ? okNow(c.data) : null, pv: s ? Object.fromEntries(s.positions.map(x => [x.id, posVer(x)])) : {} }); }
    if (p === 'do') {
      const A = DO[b.kind], scan = b.kind === 'scan';
      if (!A) throw S.stop('bad', '不支援');
      return J(await S.commit(db, { op: b.op, kind: b.kind, req: b.req, head: scan ? undefined : b.head ?? '', run: scan ? b.run ?? '' : undefined, clock, hook, seal, apply: A(b.req, b.op) }));
    }
    if (p === 'notify') return J(await S.enqueue(db, b.notes, { run: b.run ?? '', clock }));
    if (p === 'sweep') return J(await S.sweep(db, { clock, render, ledger, hook, send: sender(env, f, hook, () => { skip += +H('x-skip') || 0; }) }));
    if (p === 'grade') { const c = await S.load(db), [o, t] = await env.DB.batch([env.DB.prepare('SELECT * FROM outbox WHERE id = ?').bind(b.id), env.DB.prepare('SELECT * FROM tries WHERE id = ? ORDER BY at').bind(b.id)]); return J(grade({ row: o.results[0], tries: t.results, d: c.data, run: c.run, due: b.due })); }
    if (p === 'backup') return J(await S.backup(db, { now, valid }));
    if (p === 'plan') return J(await S.restorePlan(db, b.backup, { valid }));
    if (p === 'restore') return J(await S.restore(db, b.backup, { ...adm, valid, seal }));
    if (p === 'rebuild') { const c = await S.rebuild(db, b.backup, { op: b.op, confirm: b.confirm, now, valid }); return J({ head: c.head, mode: c.mode, quiet: c.quiet }); }
    if (p === 'open') return J(await M.enable(db, KV, adm));
    if (p === 'close') return J(await M.closeFixed(db, { clock }));
    if (p === 'put') return J(await M.putFixed(db, KV, { id: b.id, name: b.name, text: b.text, clock, hook }));
    if (p === 'seen') return J(await M.seen(db, KV, { sum: b.sum, clock }));
    if (['freeze', 'hush', 'settle'].includes(p)) return J(await S[p](db, adm));
    if (p === 'prune') return J(await S.prune(db, now));
    if (p === 'in') return J(await M.bringIn(db, KV, adm));
    if (p === 'golive') return J(await M.goLive(db, KV, adm));
    if (p === 'touched') return J(await M.kvTouched(db, KV, { clock }));
    if (p === 'ready') return J(await M.current(db, KV, { clock }));
    if (p === 'back') return J(await M.goBack(db, KV, adm));
    if (p === 'drop') return J(await M.dropBack(db, KV, adm));
    return J({ error: '不支援' }, 404);
  } catch (e) { if (e.crash) throw e; return J({ error: e.message, code: e.code || 'error', ...Object.fromEntries(['head', 'why', 'from', 'did', 'list'].filter(k => e[k]).map(k => [k, e[k]])) }, HTTP[e.code] || 500); }
}
export default { fetch: handle };
