// 用量：照現在的節奏跑一整天假資料，數資料庫自己回報的讀寫列數（D1 免費額度算的就是這兩個數字）
//   每分鐘一次排程（讀一次、看一次有沒有要送的）、網頁每分鐘更新一次開 6 小時、20 次修改、40 則盤中提醒、2 次掃描
import { lab, fill, id, SWING, scan, sound, inbox, T0, MIN, D } from './lab.js';
const cnt = { read: 0, write: 0, query: 0, ms: [] };
const src = `const MET = { read: 0, write: 0, query: 0 }; const tap = db => ({ prepare: q => stm(db.prepare(q)), batch: async L => { const r = await db.batch(L.map(x => x.raw || x)); MET.query++; for (const x of r) { MET.read += x.meta.rows_read || 0; MET.write += x.meta.rows_written || 0; } return r; } });
const add = r => { MET.query++; MET.read += r.meta.rows_read || 0; MET.write += r.meta.rows_written || 0; return r; };
const stm = s => ({ raw: s, bind: (...v) => stm(s.bind(...v)), run: async () => add(await s.run()), all: async () => add(await s.all()), first: async k => { const r = add(await s.all()).results[0] ?? null; return k && r ? r[k] : r; } });\nexport async function handle(request, env0) { const env = { ...env0, DB: tap(env0.DB) }; if (new URL(request.url).pathname === '/meter') { const m = { ...MET }; MET.read = MET.write = MET.query = 0; return J(m); }`;
const L = await lab({ patch: { 'lab.js': [['export async function handle(request, env) {', src]] } });
const S = SWING(10); S.closed = Array.from({ length: 300 }, (_, i) => ({ ...S.positions[0], id: 'c' + i, code: String(6000 + i), sellPrice: 90, sellDate: D }));
await fill(L, S); const setup = await L.A('meter'), day0 = Date.parse(D + 'T00:00:00+08:00'); let edits = 0, notes = 0;
const step = async (n, f) => { await L.A('meter'); await f(); const m = await L.A('meter'); return { n, ...m }; };
const s0 = await L.A('state'), one = [];
one.push(await step('讀一次持倉', () => L.A('state')), await step('一次修改', () => L.A('do', { kind: 'edit', op: id('w'), head: s0.head, now: T0, req: { id: 'h1', shares: 900 } })), await step('沒有要送的一分鐘', () => L.A('sweep', { now: day0 })));
await L.A('meter'); const t = Date.now();
for (let m = 0; m < 1440; m++) {
  const now = day0 + m * MIN, s = await L.A('state');
  if (m >= 540 && m < 900) await L.A('state');
  if (m >= 540 && m < 810 && m % 13 === 0 && edits < 20) { await L.A('do', { kind: 'edit', op: id('w'), head: s.head, now, req: { id: 'h2', shares: 100 + ++edits } }); }
  else if (m >= 541 && m < 810 && m % 6 === 1 && notes < 40) { notes++; await L.A('notify', { now, run: s.run, notes: [{ id: `exit:h3:${notes}`, kind: 'exit', day: D, need: { id: 'h3', pv: s.pv.h3 }, until: now + 30 * MIN }] }); }
  if (m === 886 || m === 900) await L.A('do', { ...scan(s, null, { made: now }), now });
  await L.A('sweep', { now });
}
const u = await L.A('meter'), b = await L.A('backup'), size = await L.db.prepare('SELECT SUM(LENGTH(data)) n FROM ops').first('n');
console.log(JSON.stringify({ 建置: setup, 單項: one, 一整天: { ...u, 修改: edits, 盤中提醒: notes, 送出: (await inbox(L)).length, 秒: Math.round((Date.now() - t) / 1000) }, 免費額度比例: { 讀: (u.read / 5e6 * 100).toFixed(2) + '%', 寫: (u.write / 1e5 * 100).toFixed(2) + '%' }, 每版內容KB: Math.round((await L.db.prepare('SELECT LENGTH(data) n FROM state').first('n')) / 1024), 當天新增KB: Math.round(size / 1024), 備份KB: Math.round(JSON.stringify(b).length / 1024), 規則: await sound(L) }, null, 1));
await L.end();
