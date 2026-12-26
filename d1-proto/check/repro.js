// 60a 的反例，同一套步驟分別跑在舊版和新版上，列出前後對照。舊版要先放在別的資料夾：
//   git worktree add /tmp/old cd77688 ；然後 OLD=/tmp/old/d1-proto node check/repro.js
// 每個動作同時帶舊版和新版要的欄位，所以兩邊收到的是同一個要求
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lab, fill, id, SWING, row, P, scan, inbox, out, tries, ORD, T0, MIN, D } from './lab.js';
const SELL = /賣/, clean = ({ s, ...b }) => b, wait = ms => new Promise(r => setTimeout(r, ms));
const CASES = [], C = (n, f, o = {}) => CASES.push([n, f, o]);
const broke = st => scan(st, st.data.swing.positions.map((p, i) => row(p, i ? {} : { last: 80, stop: 91 })));
const edit = (st, shares) => ({ kind: 'edit', op: id('web'), head: st.head, now: T0, req: { id: 'h1', shares } });
const adm = async (L, path, x = {}) => { const s = await L.A('state'); return { op: id(path), head: s.head, sum: s.sum, now: T0, ...x }; };
const say = r => (r.s === 200 ? (r.good === true ? '說「合格」' : r.still ? `說「${r.note}」` : '收下') : `擋下（${r.code}）`);
// 最後的樣子：全部直接從資料庫讀，不是程式自己說的
async function end(L, evt = 'close:' + D) {
  const s = await L.db.prepare('SELECT * FROM state').first(), d = s ? JSON.parse(s.data) : {}, I = await inbox(L), o = await out(L, evt), t = await tries(L, evt), g = await L.A('grade', { id: evt, due: Date.parse(D + 'T15:15:00+08:00') });
  const old = !!o && o.status === 'sent' && o.q === 1 && o.okAt <= Date.parse(D + 'T15:15:00+08:00'), P1 = ((d.swing || {}).positions || []);
  return { 版本: s && s.rev, 狀態: s && s.mode + (s.quiet ? '＋通知封鎖' : ''), 持倉: P1.length + ' 筆' + (P1[0] ? `，第一筆 ${P1[0].shares} 股` : ''), '假收件匣（叫賣）': `${I.length}（${I.filter(x => SELL.test(x.text)).length}）`, 送達: o ? o.status : '沒有這一則', '準時合格（當初／現在）': g.s === 404 ? `${old}／不分` : g.s !== 200 ? "讀不到，不回答" : `${g.then}／${g.now}`, 動作: (await L.db.prepare('SELECT kind FROM ops ORDER BY rev').all()).results.map(x => x.kind).join(' → ') };
}
C('60a-1 第一次停用時按的「恢復」，在恢復、再停用之後才到', async (L, st) => { await L.A('freeze', await adm(L, 'freeze')); const late = await adm(L, 'open'); await L.A('open', await adm(L, 'open')); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('open', late); return [say(r), await end(L)]; });
C('60a-1 停用前算好的掃描和提醒，恢復後才到', async (L, st) => {
  const sc = broke(st), nt = { run: st.run, now: T0 + MIN, notes: [{ id: 'exit:h1:x', kind: 'exit', day: D, need: { id: 'h1', pv: st.pv.h1 }, until: T0 + 60 * MIN }] }; await L.A('freeze', await adm(L, 'freeze')); await L.A('open', await adm(L, 'open'));
  const a = await L.A('do', sc), b = await L.A('notify', { ...nt, notes: [{ ...nt.notes[0], need: { id: 'h1', pv: st.pv.h1 } }] }); await L.A('sweep', { now: T0 + 2 * MIN }); return [`掃描${say(a)}、提醒${say(b)}`, await end(L)];
});
C('60a-2 拿別的資料庫的備份（動作編號碰巧相同）復原', async (L, st, X) => { const M = await X(); await fill(M, SWING(1)); const b = clean(await M.A('backup')); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('restore', { ...await adm(L, 'restore'), backup: b }); return [say(r), await end(L)]; });
C('60a-2 拿還沒匯入過的空白備份復原', async (L, st, X) => { const M = await X(); await M.A('install', {}); const b = await M.A('backup'); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('restore', { ...await adm(L, 'restore'), backup: clean(b) }); return [(b.s === 200 ? '備份照給，' : '備份就不給，') + say(r), await end(L)]; });
for (const [how, w] of [['', '成功送到'], ['send-lost', '送到了但沒有回應']]) C(`60a-3 備份在送出之前，${w}；在新資料庫重建，再送同一天的掃描`, async (L, st, X) => {
  const b = clean(await L.A('backup')), sc = broke(st); await L.A('do', sc); await L.A('sweep', { now: T0 }, how); const n = (await inbox(L)).filter(x => SELL.test(x.text)).length, M = await X();
  await M.A('install', { empty: true }); if (await M.db.prepare('SELECT 1 FROM state').first()) { const t = await M.db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'state_nodel'`).first('sql'); await M.db.prepare('DROP TRIGGER state_nodel').run(); await M.db.prepare('DELETE FROM state').run(); await M.db.prepare(t).run(); }
  await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 }); await M.A('open', await adm(M, 'open')); const z = await M.A('state'), r = await M.A('do', { ...broke(z), now: T0 + 2 * MIN }); for (let k = 3; k < 20; k++) await M.A('sweep', { now: T0 + k * MIN });
  return [`舊庫叫賣 ${n} 次；新庫重算的掃描${say(r)}`, await end(M)];
});
const pause = "if (k === 'swing') { await kv.put('at', '1'); while (!(await kv.get('go'))) await new Promise(r => setTimeout(r, 10)); }", PUT = { patch: { 'move.js': [['await kv.put(k, mine(k));', `{ await kv.put(k, mine(k)); ${pause} }`]] } };
C('60a-4 退回 KV 寫到一半，插進「恢復」和改成 555 股', async (L, st) => {
  await L.A('do', edit(st, 444)); await L.A('freeze', await adm(L, 'freeze')); const slow = L.A('back', await adm(L, 'back', { op: 'back-000001' })); while (!(await L.kv.get('at'))) await wait(5);
  const a = await L.B('open', await adm(L, 'open')), b = await L.B('do', edit(await L.A('state'), 555)); await L.kv.put('go', '1'); const r = await slow; return [`恢復${say(a)}、修改${say(b)}、退回${say(r)}；KV 的第一筆 ${(await L.kv.get('swing', 'json')).positions[0].shares} 股`, await end(L)];
}, PUT);
C('60a-5 15:14:59.9 開始送，0.4 秒後（15:15:00.3）平台才收下', async (L, st) => { const t = Date.parse(D + 'T15:14:59.900+08:00'); await L.A('do', { ...broke(st), now: t - MIN }); await L.A('sweep', { now: t }, 'send-slow'); const o = await out(L, 'close:' + D); return [`記成 ${new Date(o.okAt + 288e5).toISOString().slice(11, 23)} 送到`, await end(L)]; });
C('60a-5 送到一半停用再恢復（那一則已經作廢），平台的成功回應才到', async (L, st) => { await L.A('do', broke(st)); const slow = L.A('sweep', { now: T0 }, 'send-slow'); while ((await out(L, 'close:' + D)).status !== 'sending') await wait(5); await L.B('freeze', await adm(L, 'freeze')); await L.B('open', await adm(L, 'open')); const mid = (await out(L, 'close:' + D)).status; if (mid !== 'void') throw new Error('回應太早到，沒有測到'); await slow; return [`回應到之前是 ${mid}，之後變成 ${(await out(L, 'close:' + D)).status}`, await end(L)]; }, { patch: { 'lab.js': [['setTimeout(r, 400)', 'setTimeout(r, 3000)']] } });
C('60a-6 掃描存好之後復原到更早，再重試那次掃描', async (L, st) => { const b = clean(await L.A('backup')), sc = scan(st); await L.A('do', sc); await L.A('freeze', await adm(L, 'freeze')); await L.A('restore', { ...await adm(L, 'restore'), backup: b }); await L.A('open', await adm(L, 'open')); const r = await L.A('do', sc); return [say(r), await end(L)]; });
C('60a-6 資料庫少一條規則，重試之前存好的掃描', async (L, st) => { const sc = scan(st); await L.A('do', sc); await L.db.prepare('DROP TRIGGER state_nodel').run(); const r = await L.A('do', sc); return [say(r), await end(L)]; });

if (process.env.ONE) {
  const R = await Promise.all(CASES.map(async ([n, f, o]) => { const all = [], X = async () => { const M = await lab(); all.push(M); return M; }, L = await lab(o); all.push(L); try { const st = await fill(L); return [n, ...await f(L, st, X)]; } catch (e) { return [n, '測具例外：' + e.message, {}]; } finally { for (const M of all) await M.end(); } }));
  console.log(JSON.stringify(R));
} else {
  if (!process.env.OLD) { console.log('要用 OLD= 指定舊版資料夾'); process.exit(2); }
  const run = SRC => new Promise(f => { let t = ''; const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ONE: '1', SRC } }); c.stdout.on('data', d => (t += d)); c.stderr.pipe(process.stderr); c.on('close', () => f(JSON.parse(t))); });
  const [a, b] = await Promise.all([run(process.env.OLD), run('')]);
  a.forEach(([n, r, x], i) => { console.log(`\n### ${n}\n\n| | 修正前 | 修正後 |\n|---|---|---|\n| 結果 | ${r} | ${b[i][1]} |`); for (const k of Object.keys(b[i][2])) console.log(`| ${k} | ${x[k]} | ${b[i][2][k]} |`); });
}
