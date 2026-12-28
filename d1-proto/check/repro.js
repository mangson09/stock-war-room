// 60a、62a、64a、66a 的反例，同一套步驟分別跑在五個版本上，列出對照。四個舊版要先放在別的資料夾，並裝好同一份套件：
//   git worktree add /tmp/v1 cd77688 ；git worktree add /tmp/v2 c3131c4 ；git worktree add /tmp/v3 209b568 ；git worktree add /tmp/v4 b7b3ea6
//   然後 V1=/tmp/v1/d1-proto V2=/tmp/v2/d1-proto V3=/tmp/v3/d1-proto V4=/tmp/v4/d1-proto node check/repro.js
//   62a 的反例從第二版開始跑（第一版連暫停點都沒有），64a 的從第三版開始，66a 的從第四版開始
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
  let b = clean(await L.A('backup')); const sc = broke(st); await L.A('do', sc); await L.A('sweep', { now: T0 }, how); if (!early) b = clean(await L.A('backup')); const n = (await inbox(L)).filter(x => SELL.test(x.text)).length, M = await X(); for (const k of ['swing', 'orders']) await M.kv.put(k, await L.kv.get(k));      // D1 不見時 KV 還在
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

// ── 64a ── 三條路徑，插入同樣的異動。第一筆跌破
const NOW3 = code('schema.js').includes('CREATE TABLE fence'), LEVEL = code('schema.js').includes('CREATE TRIGGER fence_first') ? 5 : NOW3 ? 4 : NOW ? 3 : GATED ? 2 : 1, V3 = { v: 3 }, X1 = 'exit:h1:v';
const VARY = [['第一筆 1,000 → 777 → 1,000', [['h1', 777], ['h1', 1000]]], ['第一筆改成 777，不改回', [['h1', 777]]], ['第二筆改掉又改回來', [['h2', 777], ['h2', 1000]]], ['只改掛單', null]];
const vary = async (L, x) => { if (!x) return L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: 2, rows: [{ code: '9001' }] } }); for (const [p, n] of x) { const s = await L.A('state'); await L.A('do', { kind: 'edit', op: id('web'), head: s.head, now: T0, req: { id: p, shares: n } }); } };
const nt = (st, x) => ({ run: st.run, now: T0, notes: [{ id: x, kind: 'exit', day: D, need: { id: 'h1', pv: st.pv.h1 }, until: T0 + 60 * MIN }] });
const letter = async L => (await inbox(L)).map(x => x.text.replace(/\n/g, '／')).join('　＋　') || '（沒有送）', okn = async L => { const s = await L.A('state'), c = s.data.swing.scan; return `okNow ${s.okNow}，持倉版本 ${s.data.posRev}，掃描記的版本 ${c ? c.posRev : '無'}，現在版本 ${s.rev}`; };
for (const [n, x] of VARY) {
  C(`64a-1 先算後收：${n}`, async (L, st) => { const sc = broke(st); await vary(L, x); const r = await L.A('do', sc); await L.A('sweep', { now: T0 }); return [`收件：${say(r)}（${r.s}）；${await okn(L)}；信：${await letter(L)}`, await end(L)]; }, V3);
  C(`64a-1 先收後送：${n}`, async (L, st) => { await L.A('do', broke(st)); await vary(L, x); await L.A('sweep', { now: T0 }); return [`${await okn(L)}；信：${await letter(L)}`, await end(L)]; }, V3);
  C(`64a-1 盤中提醒排隊之後：${n}`, async (L, st) => { await L.A('notify', nt(st, X1)); await vary(L, x); await L.A('sweep', { now: T0 }); return [`信：${await letter(L)}`, await end(L, X1)]; }, V3);
  C(`64a-1 盤中提醒領到資格之後、送出之前：${n}`, async (L, st) => { await L.A('notify', nt(st, X1)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await vary(L, x); await L.go('claimed'); const was = (await a).log[0][1], one = await letter(L); await L.A('sweep', { now: T0 + MIN }); return [`這一輪：${was}，信：${one}；一分鐘後，信：${await letter(L)}`, await end(L, X1)]; }, V3);
}
C('64a-1 舊掃描之後，照改過的持倉重新掃描', async (L, st) => { const old = broke(st); await vary(L, VARY[0][1]); await L.A('do', old); const s = await L.A('state'), n = broke(s); n.req.made = T0; const r = await L.A('do', n); await L.A('sweep', { now: T0 }); return [`新掃描：${say(r)}；${await okn(L)}；信：${await letter(L)}`, await end(L)]; }, V3);
const w880 = L => { const s = SWING(3); s.positions[0].shares = 880; return L.kv.put('swing', JSON.stringify(s)); }, say4 = r => (r.s === 200 ? '收下（200）' : `擋下（${r.s} ${r.code}${r.list ? '，列出 ' + r.list : ''}${r.did ? '，動作已存、同時報告分歧' : ''}）`), fx = async L => `固定名稱第一筆 ${(await L.kv.get('swing', 'json')).positions[0].shares} 股`;
const to440 = async L => { await L.A('do', edit(await L.A('state'), 440)); await go(L, 'freeze'); };
for (const p of ['golive', 'open']) C(`64a-2 從退回版重新匯入 440，舊程式把固定名稱寫成 880，再按 ${p}`, async L => { await to440(L); await go(L, 'back'); await go(L, 'in'); await w880(L); const seen = (await L.A('touched')).list, r = await go(L, p); return [`查得到被改的：${seen}；${p}：${say4(r)}；${await fx(L)}`, await end(L)]; }, V3);
C('64a-2 停在退役前最後一步，固定名稱被寫成 880，放行', async L => { await to440(L); const a = L.A('back', await adm(L, 'back', { op: 'back-000001' }), '', { gate: 'retire' }); await L.hold('retire'); await w880(L); await L.go('retire'); const r = await a; return [`退回：${say4(r)}；${await fx(L)}`, await end(L)]; }, V3);
C('64a-2 退役完成之後，舊程式晚到的寫入才落筆', async L => { await to440(L); const r = await go(L, 'back'); await w880(L); return [`退回：${say4(r)}；${await fx(L)}；再匯入：${say4(await go(L, 'in'))}`, await end(L)]; }, V3);
C('64a-2 舊程式寫 880 的要求已經送出、還沒落筆，這時匯入、啟用', async (L, st, X) => {
  const M = await X(), s = SWING(3), t = JSON.stringify(s); await M.kv.put('orders', ORD); await M.kv.put('swing', t); await M.A('install', { now: T0 }); s.positions[0].shares = 880; const put = () => M.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(s) }, '', { gate: 'kv:swing' }), a = NOW3 ? put() : null; if (a) { await M.hold('kv:swing'); await M.A('close', {}); }
  const r = await go(M, 'in'), g = r.s === 200 ? await go(M, 'golive') : r; if (a) { await M.go('kv:swing'); await a; } else await M.kv.put('swing', JSON.stringify(s)); const one = `還沒落筆時匯入：${say4(r)}、啟用：${say4(g)}`; if (g.s === 200) return [`${one}；落筆後 ${await fx(M)}`, await end(M)]; const r2 = await go(M, 'in'), g2 = await go(M, 'golive'); return [`${one}；落筆後匯入：${say4(r2)}、啟用：${say4(g2)}；${await fx(M)}`, await end(M)];
}, V3);

// ── 66a ── 直接對假資料庫下手（需要資料庫的寫入權），換掉停寫的那一列、或還在路上的登記
const V4 = { v: 4 }, sql = async (L, q) => { try { const r = await L.db.prepare(q).run(); return r.meta.changes ? '成功' : '沒有動到任何一列'; } catch (e) { return `擋下（${(e.message.match(/D1P:\w+/) || [/constraint/i.test(e.message) ? '欄位限制' : /no column/.test(e.message) ? '沒有這個欄位' : e.message.slice(0, 80)])[0]}）`; } }, F = async L => { const f = await L.db.prepare('SELECT * FROM fence').first(); return `closed ${f.closed}、摘要${f.fixed ? '在' : '不見了'}、分歧${f.alarm ? '在' : '無'}、確認紀錄 ${JSON.parse(f.seen).length} 筆`; };
for (const [n, q] of [['INSERT OR REPLACE', 'INSERT OR REPLACE INTO fence (one, closed) VALUES (1, 0)'], ['新增時撞到就改', 'INSERT INTO fence (one, closed) VALUES (1, 0) ON CONFLICT (one) DO UPDATE SET closed = 0'], ['對照：直接 UPDATE', 'UPDATE fence SET closed = 0'], ['對照：DELETE', 'DELETE FROM fence']]) C(`66a-1 重開已經關閉的停寫登記：${n}`, async (L, st) => {
  await go(L, 'freeze'); await w880(L); await L.A('seen', { sum: (await L.A('touched')).sum }); const was = await F(L), r = await sql(L, q), now = await F(L), p = await L.A('put', { id: 'pen-9', name: 'swing', text: JSON.stringify(SWING(1)), now: T0 }); return [`動手前：${was}；動手：${r}；之後：${now}；再走正常的寫入：${say4(p)}`, await end(L)];
}, V4);
for (const [n, f] of [['同編號改名 orders、自帶完成', h => `INSERT OR REPLACE INTO pens (id, name, hash, at, doneAt) VALUES ('pen-1', 'orders', '${h}', 1, 2)`], ['同流水號換編號、自帶完成', h => `INSERT OR REPLACE INTO pens (n, id, name, hash, at, doneAt) VALUES (1, 'pen-x', 'orders', '${h}', 1, 2)`], ['對照：只把那一筆填成完成', () => 'UPDATE pens SET doneAt = 9999999999999'], ['對照：不動手', null]]) for (const first of [false, true]) C(`66a-1 880 還在路上，關閉登記之${first ? '後' : '前'}換掉那一筆：${n}`, async (L, st, X) => {
  const M = await X(), s = SWING(3), open = async () => (await M.A('close', { now: T0 })).open.length, cnt = async () => (await M.db.prepare('SELECT COUNT(*) n FROM pens WHERE doneAt IS NULL').first('n')), dn = async () => { const d = (await M.A('state')).data; return d.swing ? `D1 第一筆 ${d.swing.positions[0].shares}` : 'D1 還是空的'; };
  await M.kv.put('orders', ORD); await M.kv.put('swing', JSON.stringify(s)); await M.A('install', { now: T0 }); s.positions[0].shares = 880; const a = M.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(s), now: T0 }, '', { gate: 'kv:swing' }); await M.hold('kv:swing'); if (first) await open();
  const was = await cnt(), r = f ? await sql(M, f(Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(ORD))).toString('hex'))) : '沒有'; const mid = await open(), i = await go(M, 'in'), g = await go(M, 'golive'), one = `在途 ${was}→${mid}；動手：${r}；匯入 ${say4(i)}、啟用 ${say4(g)}、${await dn()}、${await fx(M)}`;
  await M.go('kv:swing'); const z = await a, left = await open(), i2 = g.s === 200 ? null : await go(M, 'in'), g2 = g.s === 200 ? null : await go(M, 'golive'); return [`${one}；放行：原要求 ${say4(z)}，在途 ${left}${i2 ? `，再匯入 ${say4(i2)}、啟用 ${say4(g2)}` : ''}、${await dn()}、${await fx(M)}`, await end(M)];
}, V4);
C('66a-1 同一次寫入完成之後，用同編號重送', async (L, st, X) => { const M = await X(), q = { id: 'pen-1', name: 'swing', text: JSON.stringify(SWING(3)), now: T0 }; await M.kv.put('orders', ORD); await M.A('install', { now: T0 }); const a = await M.A('put', q), b = await M.A('put', q), c = await M.A('put', { ...q, text: '{}' }); return [`第一次 ${say4(a)}；重送 ${say4(b)}${b.again ? '，說做過了' : ''}；同編號換內容 ${say4(c)}；登記 ${(await M.db.prepare('SELECT COUNT(*) n FROM pens').first('n'))} 筆`, await end(M)]; }, V4);
C('66a-1 同樣的手法用在通知：把已送的換成還沒送', async (L, st) => { await L.A('do', broke(st)); await L.A('sweep', { now: T0 }); const r = await sql(L, `INSERT OR REPLACE INTO outbox (id, kind, need, day, run, rev, made, until, status) SELECT id, kind, need, day, run, (SELECT rev FROM state), made, until, 'wait' FROM outbox`); await L.A('sweep', { now: T0 + 5 * MIN }); return [`動手：${r}；之後叫賣共 ${(await inbox(L)).filter(x => SELL.test(x.text)).length} 次`, await end(L)]; }, V4);

if (process.env.ONE) {
  const Q = CASES.map((c, i) => [i, c]), R = [];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = Q.shift());) { const [i, [n, f, o]] = x; if ((o.v || 1) > LEVEL) { R[i] = [n, '不適用', {}]; continue; }
    const all = [], X = async () => { const M = await lab(); all.push(M); return M; }, L = await lab(o); all.push(L); try { const st = await fill(L); R[i] = [n, ...await f(L, st, X)]; } catch (e) { R[i] = [n, '測具例外：' + e.message, {}, 1]; } finally { for (const M of all) await M.end(); } } }));
  console.log(JSON.stringify({ R, end: R.length })); process.exitCode = R.some(x => x[3]) ? 2 : 0;
} else {
  const OLD = [process.env.V1, process.env.V2, process.env.V3, process.env.V4]; if (OLD.some(x => !x)) { console.log('要用 V1=、V2=、V3=、V4= 指定四個舊版資料夾'); process.exit(2); }
  const run = SRC => new Promise(f => { let t = ''; const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ONE: '1', SRC } }); c.stdout.on('data', d => (t += d)); c.stderr.pipe(process.stderr); c.on('close', (code, signal) => { let j = null; try { j = JSON.parse(t); } catch (e) {} f({ code, signal, ok: !!j && j.end === CASES.length && j.R.every((x, i) => x && x[0] === CASES[i][0]), R: j ? j.R : [] }); }); });
  const T = await Promise.all([...OLD, ''].map(run)), name = ['cd77688（60a 審的）', 'c3131c4（62a 審的）', '209b568（64a 審的）', 'b7b3ea6（66a 審的）', '現在'];
  console.log(`# 反例對照\n\n共 ${CASES.length} 種。${T.map((x, i) => `${name[i]}：結束代碼 ${x.code}、中斷 ${x.signal || '無'}、輸出${x.ok ? '完整' : '不完整'}、測具例外 ${x.R.filter(r => r[3]).length}`).join('；')}。`);
  if (T.some(x => !x.ok)) { process.exitCode = 1; } else CASES.forEach(([n, , o], i) => { const k = [0, 1, 2, 3, 4].slice((o.v || 1) - 1); console.log(`\n### ${n}\n\n| | ${k.map(j => name[j]).join(' | ')} |\n|---|${k.map(() => '---|').join('')}\n| 結果 | ${k.map(j => T[j].R[i][1]).join(' | ')} |`); for (const f of Object.keys(T[4].R[i][2])) console.log(`| ${f} | ${k.map(j => T[j].R[i][2][f]).join(' | ')} |`); });
  process.exitCode = T.every(x => x.code === 0 && x.ok) ? 0 : 1;
}
