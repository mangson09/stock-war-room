// 60a、62a 的反例，同一套步驟分別跑在三個版本上，列出對照。兩個舊版要先放在別的資料夾，並裝好同一份套件：
//   git worktree add /tmp/v1 cd77688 ；git worktree add /tmp/v2 c3131c4 ；然後 V1=/tmp/v1/d1-proto V2=/tmp/v2/d1-proto node check/repro.js
//   62a 的反例只跑第二版和現在這版，因為第一版連暫停點都沒有
// 每個動作同時帶舊版和新版要的欄位，所以兩邊收到的是同一個要求
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { lab, fill, id, SWING, row, P, scan, inbox, out, tries, ORD, T0, MIN, D } from './lab.js';
const code = f => readFileSync(process.env.SRC ? `${process.env.SRC}/${f}` : new URL('../' + f, import.meta.url), 'utf8'), NOW = code('move.js').includes('const place = '), GATED = code('lab.js').includes('const gates = ');
// 讀端看得到的：能不能用、第一筆幾股、掛單的時間（用來看是不是同一版）
const shown = async L => { const r = await L.A('ready'), w = r.data ? r.data.swing : await L.kv.get('swing', 'json'), o = r.data ? r.data.orders : await L.kv.get('orders', 'json'); return r.s === 404 ? '沒有這個查詢' : !r.ready ? '不能用' : !w ? '說可用，但 KV 是空的' : `可用，第一筆 ${w.positions[0].shares} 股，掛單 ${o.at}`; };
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
  return { 版本: s && s.rev, 退回版: await shown(L), 狀態: s && s.mode + (s.quiet ? '＋通知封鎖' : ''), 持倉: P1.length + ' 筆' + (P1[0] ? `，第一筆 ${P1[0].shares} 股` : ''), '假收件匣（叫賣）': `${I.length}（${I.filter(x => SELL.test(x.text)).length}）`, 送達: o ? o.status : '沒有這一則', '準時合格（當初／現在）': g.s === 404 ? `${old}／不分` : g.s !== 200 ? "讀不到，不回答" : `${g.then}／${g.now}`, 動作: (await L.db.prepare('SELECT kind FROM ops ORDER BY rev').all()).results.map(x => x.kind).join(' → ') };
}
C('60a-1 第一次停用時按的「恢復」，在恢復、再停用之後才到', async (L, st) => { await L.A('freeze', await adm(L, 'freeze')); const late = await adm(L, 'open'); await L.A('open', await adm(L, 'open')); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('open', late); return [say(r), await end(L)]; });
C('60a-1 停用前算好的掃描和提醒，恢復後才到', async (L, st) => {
  const sc = broke(st), nt = { run: st.run, now: T0 + MIN, notes: [{ id: 'exit:h1:x', kind: 'exit', day: D, need: { id: 'h1', pv: st.pv.h1 }, until: T0 + 60 * MIN }] }; await L.A('freeze', await adm(L, 'freeze')); await L.A('open', await adm(L, 'open'));
  const a = await L.A('do', sc), b = await L.A('notify', { ...nt, notes: [{ ...nt.notes[0], need: { id: 'h1', pv: st.pv.h1 } }] }); await L.A('sweep', { now: T0 + 2 * MIN }); return [`掃描${say(a)}、提醒${say(b)}`, await end(L)];
});
C('60a-2 拿別的資料庫的備份（動作編號碰巧相同）復原', async (L, st, X) => { const M = await X(); await fill(M, SWING(1)); const b = clean(await M.A('backup')); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('restore', { ...await adm(L, 'restore'), backup: b }); return [say(r), await end(L)]; });
C('60a-2 拿還沒匯入過的空白備份復原', async (L, st, X) => { const M = await X(); await M.A('install', {}); const b = await M.A('backup'); await L.A('freeze', await adm(L, 'freeze')); const r = await L.A('restore', { ...await adm(L, 'restore'), backup: clean(b) }); return [(b.s === 200 ? '備份照給，' : '備份就不給，') + say(r), await end(L)]; });
for (const [how, w] of [['', '成功送到'], ['send-lost', '送到了但沒有回應'], ['send-no', '明確沒送到']]) for (const early of [true, false]) C(`60a-3 備份在送出之${early ? '前' : '後'}，${w}；在新資料庫重建，再送同一天的掃描`, async (L, st, X) => {
  let b = clean(await L.A('backup')); const sc = broke(st); await L.A('do', sc); await L.A('sweep', { now: T0 }, how); if (!early) b = clean(await L.A('backup')); const n = (await inbox(L)).filter(x => SELL.test(x.text)).length, M = await X();
  await M.A('install', { empty: true }); if (await M.db.prepare('SELECT 1 FROM state').first()) { const t = await M.db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'state_nodel'`).first('sql'); await M.db.prepare('DROP TRIGGER state_nodel').run(); await M.db.prepare('DELETE FROM state').run(); await M.db.prepare(t).run(); }
  await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 }); await M.A('open', await adm(M, 'open')); const z = await M.A('state'), r = await M.A('do', { ...broke(z), now: T0 + 2 * MIN }); for (let k = 3; k < 20; k++) await M.A('sweep', { now: T0 + k * MIN });
  return [`舊庫叫賣 ${n} 次；新庫重算的掃描${say(r)}`, await end(M)];
});
const PUTS = NOW ? 'await kv.put(place(k, out[k]), mine(k));' : 'await kv.put(k, mine(k));', pause = "if (k === 'swing') { await kv.put('at', '1'); while (!(await kv.get('go'))) await new Promise(r => setTimeout(r, 10)); }", PUT = { patch: { 'move.js': [[PUTS, `{ ${PUTS} ${pause} }`]] } };
C('60a-4 退回 KV 寫到一半，插進「恢復」和改成 555 股', async (L, st) => {
  await L.A('do', edit(st, 444)); await L.A('freeze', await adm(L, 'freeze')); const slow = L.A('back', await adm(L, 'back', { op: 'back-000001' })); while (!(await L.kv.get('at'))) await wait(5);
  const a = await L.B('open', await adm(L, 'open')), b = await L.B('do', edit(await L.A('state'), 555)); await L.kv.put('go', '1'); const r = await slow; return [`恢復${say(a)}、修改${say(b)}、退回${say(r)}；退回寫出去的第一筆 ${(await L.kv.get(NOW ? (await L.kv.list({ prefix: 'out:swing' })).keys[0].name : 'swing', 'json')).positions[0].shares} 股`, await end(L)];
}, PUT);
C('60a-5 15:14:59.9 開始送，0.4 秒後（15:15:00.3）平台才收下', async (L, st) => { const t = Date.parse(D + 'T15:14:59.900+08:00'); await L.A('do', { ...broke(st), now: t - MIN }); await L.A('sweep', { now: t }, 'send-slow'); const o = await out(L, 'close:' + D); return [`記成 ${new Date(o.okAt + 288e5).toISOString().slice(11, 23)} 送到`, await end(L)]; });
C('60a-5 送到一半停用再恢復（那一則已經作廢），平台的成功回應才到', async (L, st) => { await L.A('do', broke(st)); const slow = L.A('sweep', { now: T0 }, 'send-slow'); while ((await out(L, 'close:' + D)).status !== 'sending') await wait(5); await L.B('freeze', await adm(L, 'freeze')); await L.B('open', await adm(L, 'open')); const mid = (await out(L, 'close:' + D)).status; if (mid !== 'void') throw new Error('回應太早到，沒有測到'); await slow; return [`回應到之前是 ${mid}，之後變成 ${(await out(L, 'close:' + D)).status}`, await end(L)]; }, { patch: { 'lab.js': [['setTimeout(r, 400)', 'setTimeout(r, 3000)']] } });
C('60a-6 掃描存好之後復原到更早，再重試那次掃描', async (L, st) => { const b = clean(await L.A('backup')), sc = scan(st); await L.A('do', sc); await L.A('freeze', await adm(L, 'freeze')); await L.A('restore', { ...await adm(L, 'restore'), backup: b }); await L.A('open', await adm(L, 'open')); const r = await L.A('do', sc); return [say(r), await end(L)]; });
C('60a-6 資料庫少一條規則，重試之前存好的掃描', async (L, st) => { const sc = scan(st); await L.A('do', sc); await L.db.prepare('DROP TRIGGER state_nodel').run(); const r = await L.A('do', sc); return [say(r), await end(L)]; });

// ── 62a ── 舊版沒有「已送進 KV、還沒落筆」的暫停點，補上同一個，判定規則不動
const SLOW = { v: 2, ...(GATED && !NOW ? { patch: { 'lab.js': [['export async function handle(', "const slowKv = (kv, gate) => new Proxy(kv, { get: (t, k) => (k === 'put' ? async (n, v) => { await gate('kv:' + n.split(':').slice(0, 2).join(':')); return t.put(n, v); } : t[k].bind(t)) });\nexport async function handle("], ['M.goBack(db, env.KV, adm)', 'M.goBack(db, slowKv(env.KV, hook), adm)']] } } : {}) };
const go = async (L, path, x) => L.A(path, await adm(L, path, x)), set = async (L, n) => { await L.A('do', edit(await L.A('state'), n)); await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: n, rows: [] } }); };
const late = gate => async L => {
  await set(L, 414); await go(L, 'freeze'); const a = L.A('back', await adm(L, 'back', { op: 'back-000001' }), '', { gate }); await L.hold(gate); await go(L, 'drop'); await go(L, 'open'); await set(L, 525); await go(L, 'freeze'); const b = await go(L, 'back', { op: 'back-000002' }), was = await shown(L);
  await L.go(gate); const r = await a; return [`B 退回${say(b)}；A 落筆前：${was}；A 落筆後（A ${say(r)}）：${await shown(L)}`, await end(L)];
};
C('62a-1 A 的持倉內容已送進 KV、還沒落筆；放棄、改 525、B 退回完成，A 才落筆', late(NOW ? 'kv:out:swing' : 'kv:swing'), SLOW);
C('62a-1 A 的掛單內容，同樣的順序', late(NOW ? 'kv:out:orders' : 'kv:orders'), SLOW);
C('62a-1 A 的進度單，同樣的順序（現在這版沒有進度單，改停在 A 退役之前）', late(NOW ? 'retire' : 'kv:d1out'), SLOW);
C('62a-1 A 做完時的完成回覆很晚才落筆，這時新的一次退回正寫到一半', async L => {
  await set(L, 414); await go(L, 'freeze'); const q = await adm(L, 'back', { op: 'back-000001' }), g = NOW ? '' : 'kv:d1out', a = L.A('back', q, '', { gate: g }); if (g) { await L.hold(g); await L.go(g); await L.hold(g); await L.B('back', q); } else await a;
  await go(L, 'in'); await go(L, 'golive'); await set(L, 525); await go(L, 'freeze'); const c = L.A('back', await adm(L, 'back', { op: 'back-000003' }), '', { gate: 'put:orders' }); await L.hold('put:orders'); const was = await shown(L); if (g) { await L.go(g); await a; }
  const now = await shown(L), mode = (await L.A('state')).mode; await L.go('put:orders'); await c; return [`寫到一半（D1 是 ${mode}）：${was}；晚到的完成回覆落筆後：${now}；最後：${await shown(L)}`, await end(L)];
}, SLOW);
const after = f => async (L, st) => { await L.A('do', scan(st)); await L.A('sweep', { now: T0 }); const g = async () => { const r = await L.A('grade', { id: 'close:' + D, due: Date.parse(D + 'T15:15:00+08:00') }); return `${r.then}／${r.now}`; }, was = await g(), say2 = []; for (const [n, x] of f) { await L.A('do', { op: id('web'), head: (await L.A('state')).head, now: T0, ...x }); say2.push(`${n} ${await g()}`); } return [`送達時 ${was}；${say2.join('；')}`, await end(L)]; };
C('62a-2 準時送達後刪一筆、再賣到零', after([['刪一筆', { kind: 'delete', req: { id: 'h1' } }], ['賣一筆', { kind: 'sell', req: { id: 'h2', price: 100, date: D } }], ['賣到零', { kind: 'sell', req: { id: 'h3', price: 100, date: D } }]]), { v: 2 });
C('62a-2 準時送達後改成 1001 股，再改回 1000 股', after([['改成 1001', { kind: 'edit', req: { id: 'h1', shares: 1001 } }], ['改回 1000', { kind: 'edit', req: { id: 'h1', shares: 1000 } }]]), { v: 2 });
C('62a-3 掛單只帶時間、沒有 rows', async L => { const r = await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: 7 } }), b = await L.A('backup'), e = await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: 8, rows: [] } }); return [`存檔${say(r)}（${r.s}）；之後備份 ${b.s}；空的 rows ${e.s}`, await end(L)]; }, { v: 2 });

if (process.env.ONE) {
  const Q = CASES.map((c, i) => [i, c]), R = [];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = Q.shift());) { const [i, [n, f, o]] = x; if (o.v === 2 && !GATED) { R[i] = [n, '不適用', {}]; continue; }
    const all = [], X = async () => { const M = await lab(); all.push(M); return M; }, L = await lab(o); all.push(L); try { const st = await fill(L); R[i] = [n, ...await f(L, st, X)]; } catch (e) { R[i] = [n, '測具例外：' + e.message, {}, 1]; } finally { for (const M of all) await M.end(); } } }));
  console.log(JSON.stringify({ R, end: R.length })); process.exitCode = R.some(x => x[3]) ? 2 : 0;
} else {
  const { V1, V2 } = process.env; if (!V1 || !V2) { console.log('要用 V1=、V2= 指定兩個舊版資料夾'); process.exit(2); }
  const run = SRC => new Promise(f => { let t = ''; const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ONE: '1', SRC } }); c.stdout.on('data', d => (t += d)); c.stderr.pipe(process.stderr); c.on('close', (code, signal) => { let j = null; try { j = JSON.parse(t); } catch (e) {} f({ code, signal, ok: !!j && j.end === CASES.length, R: j ? j.R : [] }); }); });
  const T = [await run(V1), ...await Promise.all([run(V2), run('')])], name = ['cd77688（60a 審的）', 'c3131c4（62a 審的）', '現在'];
  console.log(`# 反例對照\n\n共 ${CASES.length} 種。${T.map((x, i) => `${name[i]}：結束代碼 ${x.code}、中斷 ${x.signal || '無'}、輸出${x.ok ? '完整' : '不完整'}、測具例外 ${x.R.filter(r => r[3]).length}`).join('；')}。`);
  CASES.forEach(([n, , o], i) => { const k = o.v === 2 ? [1, 2] : [0, 1, 2]; console.log(`\n### ${n}\n\n| | ${k.map(j => name[j]).join(' | ')} |\n|---|${k.map(() => '---|').join('')}\n| 結果 | ${k.map(j => T[j].R[i][1]).join(' | ')} |`); for (const f of Object.keys(T[2].R[i][2])) console.log(`| ${f} | ${k.map(j => T[j].R[i][2][f]).join(' | ')} |`); });
  process.exitCode = T.every(x => x.code === 0 && x.ok) ? 0 : 1;
}
