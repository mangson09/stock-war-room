// D1 隔離原型的測試。真的 workerd＋D1（本機），兩個獨立的 Worker，沒有網路，全部假資料
import { lab, fill, id, P, SWING, scan, row, inbox, out, sound, adm, note, tries, snap, rewind, ORD, T0, MIN, D } from './lab.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, writeFileSync } from 'node:fs';
import { SCHEMA } from '../schema.js';
import { checkBackup, sha, canon, GAP } from '../store.js';
import { shape } from '../domain.js';
const want = process.env.ONLY, patch = process.env.PATCH ? JSON.parse(process.env.PATCH) : {}, T = [];
// 每個斷言有自己的編號：第幾項測試#第幾個斷言。改壞測試用這個編號認，不看文字像不像
const seen0 = [], broken = [], who = new AsyncLocalStorage();
const is = (what, a, b = true) => { const s = who.getStore(); seen0.push({ id: `${s.n.split(' ')[0]}#${++s.k}`, test: s.n, what, ok: JSON.stringify(a) === JSON.stringify(b), got: JSON.stringify(a), need: JSON.stringify(b), ms: Date.now() - s.t }); };
const test = (n, f, o = {}) => T.push([n, f, o]);
const sell = (st, p, x = {}) => ({ kind: 'sell', op: id('web'), head: st.head, now: T0, req: { id: p, price: 100, date: D }, ...x });
const edit = (st, p, shares, x = {}) => ({ kind: 'edit', op: id('web'), head: st.head, now: T0, req: { id: p, shares }, ...x });
const ids = st => st.data.swing.positions.map(p => p.id);
const act = L => L.filter(x => /賣|買|減碼|出場/.test(x.text)).length;
const wait = ms => new Promise(r => setTimeout(r, ms));
const raw = async (L, q, ...v) => { try { await L.db.prepare(q).bind(...v).run(); return 'ok'; } catch (e) { return (e.message.match(/D1P:\w+/) || [/constraint/i.test(e.message) ? '限制' : e.message])[0]; } };
// 直接對資料庫塞一個動作（不經過程式）。沒寫的欄位照現在的狀態補成正確的，寫了的照寫
const TURN = ['freeze', 'import', 'restore', 'open', 'leave', 'stay', 'retire', 'hush'];
const op = async (L, x, or = '') => { const s = await L.db.prepare('SELECT * FROM state').first() || x.s, k = x.kind || 'edit', o = { op: id('raw'), base: s.rev, baseOp: s.op, baseDb: s.db, baseRun: s.run, db: k === 'hush' ? 'new-db' : s.db, run: (x.baseRun ?? s.run) + (TURN.includes(k) ? 1 : 0), kind: k, ask: 'x', res: '{}', mode: 'live', data: s.data, sum: s.sum, at: T0, past: 0, ...x }; delete o.s; if (o.rev === undefined) o.rev = o.base + 1; const K = Object.keys(o); return raw(L, `INSERT ${or} INTO ops (${K.join(',')}) VALUES (${K.map(() => '?').join(',')})`, ...K.map(k => o[k])); };
const day2 = '2026-12-23', T1 = T0 + 1440 * MIN, last = h => h.split('/')[3];

// ── 1 交易一致性 ──
test('1.1 掃描：持倉、掃描結果、成績、通知同一版提交', async (L, st) => {
  const r = await L.A('do', scan(st)), s = await L.A('state');
  is('存好、合格', [r.s, r.good, s.rev, s.okNow], [200, true, st.rev + 1, true]);
  is('持倉、成績都是新的', [s.data.swing.positions[0].last, s.data.runs[D].q], [101, 1]);
  is('有排進通知', !!(await out(L, 'close:' + D))); is('通知排好，版本一樣', [(await out(L, 'close:' + D))?.status, (await out(L, 'close:' + D))?.rev], ['wait', s.rev]);
});
test('1.2 同一組裡最後一步失敗：前面全部退回', async (L, st) => {
  await L.db.prepare(`CREATE TRIGGER boom BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'boom'); END`).run();
  const r = await L.A('do', scan(st)), s = await L.A('state');
  is('沒有存進任何東西', [r.s, s.head, s.data], [503, st.head, st.data]);
  is('動作紀錄也沒有', (await L.db.prepare('SELECT count(*) n FROM ops').first()).n, st.rev);
});
test('1.3 不能繞過動作紀錄直接改', async (L, st) => {
  is('直接改持倉', await raw(L, `UPDATE state SET data = '{}'`), 'D1P:direct');
  is('直接跳版本', await raw(L, 'UPDATE state SET rev = rev + 1'), 'D1P:direct');
  is('刪掉主要紀錄', await raw(L, 'DELETE FROM state'), 'D1P:keep');
  is('再塞一列', await raw(L, `INSERT OR REPLACE INTO state VALUES (1, 'd', 0, 0, 'init', 'frozen', 0, '', '{}', 'x', 1)`), 'D1P:direct');
  is('改動作紀錄', await raw(L, `UPDATE ops SET kind = 'x' WHERE rev = 1`), 'D1P:keep');
  is('刪動作紀錄', await raw(L, 'DELETE FROM ops WHERE rev = 1'), 'D1P:keep');
  is('清掉現在這一版的內容', await raw(L, 'UPDATE ops SET data = NULL WHERE rev = ?', st.rev), 'D1P:keep');
  is('都沒有變', (await L.A('state')).head, st.head);
});
test('1.4 觸發器少一條，或主要紀錄不見：全部停用，不回空的持倉', async (L, st) => {
  const tr = SCHEMA.find(x => x.includes('ops_guard'));
  await L.db.prepare('DROP TRIGGER ops_guard').run();
  for (const [p, b] of [['state'], ['do', sell(st, 'h1')], ['sweep', { now: T0 }], ['backup', {}]]) { const r = await L.A(p, b); is(p, [r.s, r.code, r.data === undefined], [503, 'schema', true]); }
  await L.db.prepare(tr).run(); is('補回來就正常', (await L.A('state')).s, 200);
  const full = await L.db.prepare('SELECT * FROM state').first(); await L.db.prepare('DROP TRIGGER state_nodel').run(); await L.db.prepare('DELETE FROM state').run(); await L.db.prepare(SCHEMA.find(x => x.includes('state_nodel'))).run();
  is('沒有主要紀錄：讀不到', [(await L.A('state')).code, (await L.A('state')).why], ['lost', 'none']);
  is('沒有主要紀錄：不能寫', (await L.A('do', sell(st, 'h1'))).code, 'lost');
  is('沒有主要紀錄：資料庫也擋', await op(L, { s: full }), 'D1P:none');
});
test('1.5 內容被動過手腳：檢查碼對不起來就是讀不到', async L => {
  for (const n of ['state_guard']) await L.db.prepare('DROP TRIGGER ' + n).run();
  await L.db.prepare(`UPDATE state SET data = '{"swing":{"positions":[],"closed":[]}}'`).run();
  await L.db.prepare(SCHEMA.find(x => x.includes('state_guard'))).run();
  const r = await L.A('state'); is('不是 0 筆', [r.s, r.why, r.data === undefined], [503, 'sum', true]);
});
test('1.6 主要紀錄不見：直接對資料庫塞動作也不收', async L => {
  const full = await L.db.prepare('SELECT * FROM state').first(); await L.db.prepare('DROP TRIGGER state_nodel').run(); await L.db.prepare('DELETE FROM state').run(); is('資料庫也擋', await op(L, { s: full }), 'D1P:none');
});

// ── 2 版本控制 ──
test('2.1 舊版本、未來版本、不存在的版本都不能寫', async (L, st) => {
  await L.A('do', edit(st, 'h1', 500));
  const s = await L.A('state');
  is('舊的', [(await L.A('do', sell(st, 'h2'))).code, (await L.A('do', sell(st, 'h2'))).s], ['stale', 409]);
  is('未來的 99', (await L.A('do', sell(st, 'h2', { head: `${s.run}/99/${last(s.head)}` }))).code, 'stale');
  is('號碼對、動作不對（時光倒流後的另一條線）', (await L.A('do', sell(st, 'h2', { head: `${s.run}/${s.rev}/web-other` }))).code, 'stale');
  is('沒有帶版本', (await L.A('do', { ...sell(st, 'h2'), head: undefined })).code, 'run');
  is('持倉不動', (await L.A('state')).head, s.head);
});
test('2.2 直接對資料庫塞 58 號檔的兩個例子', async (L, st) => {
  await L.A('do', edit(st, 'h1', 500)); await L.A('do', edit(await L.A('state'), 'h1', 600));
  const s = await L.A('state');
  is('拿舊版本插入', await op(L, { base: s.rev - 1 }), 'D1P:stale');
  await L.db.prepare('DROP TRIGGER ops_nodel').run(); await L.db.prepare('DELETE FROM ops WHERE rev = ?').bind(s.rev - 1).run(); await L.db.prepare(SCHEMA.find(x => x.includes('ops_nodel'))).run();
  is('動作紀錄曾被清掉，仍然擋', await op(L, { base: s.rev - 2 }), 'D1P:stale');
  is('未來版本 99 → 100', await op(L, { base: 99 }), 'D1P:stale');
  is('跳號', await op(L, { rev: s.rev + 2 }), '限制');
  is('重建歷史專用的欄位不能用來繞過', await op(L, { past: 1 }), 'D1P:past');
  is('沒有變', (await L.A('state')).head, s.head);
});
test('2.3 清理之後，版本和去重照樣有效', async (L, st) => {
  const a = edit(st, 'h1', 500); await L.A('do', a); await L.A('do', edit(await L.A('state'), 'h1', 600));
  const r = await L.A('prune', { now: T0 + 40 * 86400000 });
  is('清掉舊內容', r.list[0] > 0); is('舊的動作重試，還是回當初的結果', [(await L.A('do', a)).again, (await L.A('state')).data.swing.positions[0].shares], [true, 600]);
  is('舊版本還是擋', (await L.A('do', edit(st, 'h1', 1))).code, 'stale');
  is('規則都成立', await sound(L), []);
});

test('2.4 資料庫自己的規則（不靠程式）', async (L, st) => {
  const s = await L.db.prepare('SELECT * FROM state').first();
  is('號碼對、動作編號不對', await op(L, { baseOp: 'someone-else' }), 'D1P:stale');
  is('別的資料庫', await op(L, { baseDb: 'other', db: 'other' }), 'D1P:run'); is('舊的輪次', await op(L, { baseRun: s.run - 1 }), 'D1P:run');
  is('停用但輪次沒有加一', await op(L, { kind: 'freeze', mode: 'frozen', run: s.run }), '限制'); is('偷換資料庫身分', await op(L, { db: 'other' }), '限制');
  is('停用順便改內容', await op(L, { kind: 'freeze', mode: 'frozen', data: '{}' }), 'D1P:data');
  is('狀態跟動作不合', await op(L, { mode: 'frozen' }), 'D1P:mode'); is('沒有封鎖卻要解除', await op(L, { kind: 'settle' }), 'D1P:quiet');
  is('動作編號用過', await op(L, { op: s.op }), 'D1P:dup'); is('INSERT OR REPLACE 也擋', await op(L, { op: s.op }, 'OR REPLACE'), 'D1P:dup');
  is('內容不是 JSON', await op(L, { data: '壞的' }), '限制');
  is('都沒有變', (await L.A('state')).head, st.head);
});

// ── 3 同時寫入 ──
test('3.1 兩個 Worker 同時賣不同的兩筆：只有一個成功，另一個明確被擋', async L => {
  for (let k = 0; k < 15; k++) {
    const s = await L.A('state'); if (ids(s).length < 2) { await L.A('do', { kind: 'buy', op: id('web'), head: s.head, req: { code: '91' + String(k).padStart(2, '0'), price: 50, shares: 10, date: D } }); continue; }
    const [x, y] = ids(s), R = await Promise.all([L.A('do', sell(s, x)), L.B('do', sell(s, y))]), t = await L.A('state');
    is('一個存、一個擋', R.map(r => r.s).sort(), [200, 409]);
    is('被擋的那筆還在，賣掉的進紀錄', [ids(t).length, t.data.swing.closed[0].id === (R[0].s === 200 ? x : y)], [ids(s).length - 1, true]);
  }
  is('規則都成立', await sound(L), []);
});
test('3.2 40 個寫入搶同一個版本：剛好一個成功', async (L, st) => {
  const R = await Promise.all(Array.from({ length: 40 }, (_, k) => (k % 2 ? L.A : L.B)('do', edit(st, 'h1', 100 + k))));
  is('一個 200，39 個 409', [R.filter(r => r.s === 200).length, R.filter(r => r.s === 409).length], [1, 39]);
  const s = await L.A('state'); is('版本只加一', s.rev, st.rev + 1);
  is('存的就是成功的那一個', s.data.swing.positions[0].shares, 100 + R.findIndex(r => r.s === 200));
});
test('3.3 80 個修改各自重讀重試：一個都沒有弄丟', async (L, st) => {
  let clash = 0;
  await Promise.all(Array.from({ length: 80 }, async (_, k) => {
    const w = k % 2 ? L.A : L.B, op = id('web'), code = String(5000 + k);
    for (;;) { const s = await w('state'), r = await w('do', { kind: 'buy', op, head: s.head, req: { code, price: 10, shares: 1, date: D } }); if (r.s === 200) return; if (r.s !== 409) throw new Error(JSON.stringify(r)); clash++; }
  }));
  const s = await L.A('state'), C = new Set(s.data.swing.positions.map(p => p.code));
  is('80 筆都在', Array.from({ length: 80 }, (_, k) => C.has(String(5000 + k))).filter(Boolean).length, 80);
  is('版本剛好加 80，而且真的有撞在一起過', [s.rev - st.rev, clash > 0], [80, true]); is('規則都成立', await sound(L), []);
});
test('3.4 掃描和網頁修改同時：修改不會不見，掃描對新的持倉重新審', async L => {
  for (let k = 0; k < 10; k++) {
    const s = await L.A('state'), sc = scan(s, null, { made: T0 + k }), n = 700 + k, [a, b] = await Promise.all([L.A('do', { ...sc, now: T0 + k }), L.B('do', edit(s, 'h1', n))]), t = await L.A('state');
    is('修改成功就一定還在；被擋就一定沒有', t.data.swing.positions[0].shares === n, b.s === 200);
    is('掃描存好或明確被拒', [200, 409].includes(a.s));
    if (b.s === 200) is('改過的那一版不能說合格', t.okNow, false);
  }
  is('規則都成立', await sound(L), []);
});

test('3.5 讀完、還沒寫的空檔被別人先寫（暫停點固定重現）', async (L, st) => {
  const slow = L.A('do', edit(st, 'h1', 111), '', { gate: 'write' }); await L.hold('write'); is('後來的先存好', (await L.B('do', edit(st, 'h2', 222))).s, 200); await L.go('write');
  is('先讀的那個被擋', (await slow).code, 'stale'); const s = await L.A('state'); is('沒有互蓋', s.data.swing.positions.slice(0, 2).map(p => p.shares), [1000, 222]);
  const sc = L.A('do', scan(s), '', { gate: 'write#2' }); await L.hold('write#2'); await L.B('do', edit(s, 'h1', 333)); await L.go('write#2'); await Promise.race([sc, L.hold('write#2').then(() => L.go('write#2'))]); const r = await sc, z = await L.A('state');
  is('掃描自動重讀重審，改過的那筆只標待核', [r.s, r.good, z.data.swing.positions[0].shares, z.data.swing.positions[0].chk, z.data.swing.positions[0].last], [200, false, 333, 'stale', 100]);
  is('其他筆照樣更新', z.data.swing.positions[1].last, 101);
});

// ── 4 重複提交 ──
test('4.1 同一個動作送 20 次（兩邊同時）：只做一次，每次都回同一個結果', async (L, st) => {
  const a = sell(st, 'h1'), R = await Promise.all(Array.from({ length: 20 }, (_, k) => (k % 2 ? L.A : L.B)('do', a))), s = await L.A('state');
  is('全部說成功，版本相同', [R.every(r => r.s === 200), new Set(R.map(r => r.head)).size], [true, 1]);
  is('只賣一次', [s.rev, s.data.swing.closed.length], [st.rev + 1, 1]);
  is('一個是真的做，19 個是回舊結果', R.filter(r => !r.again).length, 1);
});
test('4.2 同一個編號、不同內容：拒絕', async (L, st) => {
  const a = edit(st, 'h1', 500); await L.A('do', a);
  const r = await L.A('do', { ...a, req: { id: 'h1', shares: 5 } }); is('拒絕', [r.s, r.code], [409, 'reused']);
  is('欄位順序不同算同一個', (await L.A('do', { ...a, req: { shares: 500, id: 'h1' } })).again, true);
  is('持倉沒變', (await L.A('state')).data.swing.positions[0].shares, 500);
});
test('4.3 同一份掃描送兩次：不重複、不多排通知', async (L, st) => {
  const a = scan(st); await L.A('do', a); const r = await L.B('do', a);
  is('回舊結果，放在「當時」裡，不當成現在的', [r.again, r.good, r.then.good, r.still], [true, undefined, true, 'yes']); is('通知只有一列', (await L.db.prepare('SELECT count(*) n FROM outbox').first()).n, 1);
});

// ── 5 寫入中斷 ──
test('5.1 寫進去了但回應斷掉：當場查得到，回成功；重試不重做', async (L, st) => {
  const a = sell(st, 'h1'), r = await L.A('do', a, 'after@2');
  is('查到自己的編號', [r.s, r.again], [200, true]); is('再送一次', (await L.A('do', a)).again, true);
  is('只賣一次', (await L.A('state')).data.swing.closed.length, 1);
});
test('5.2 還沒寫就斷線：說「不確定」，不說沒存；同編號重試才成功', async (L, st) => {
  const a = sell(st, 'h1'), r = await L.A('do', a, 'before@2');
  is('不確定', [r.s, r.code], [503, 'unknown']); is('持倉不動', (await L.A('state')).head, st.head);
  is('重試', [(await L.A('do', a)).s, (await L.A('state')).data.swing.closed.length], [200, 1]);
});
test('5.3 放棄之後改做別的，舊的才晚到：舊的被擋', async (L, st) => {
  const a = sell(st, 'h1'); await L.A('do', a, 'before@2'); await L.A('do', edit(st, 'h1', 500));
  is('晚到的', (await L.A('do', a)).code, 'stale'); is('後來的修改還在', (await L.A('state')).data.swing.positions[0].shares, 500);
});
test('5.4 資料庫連不上、額度用完：讀不到就是讀不到，不發任何通知', async (L, st) => {
  await L.A('do', scan(st, [row(P(1), { last: 80, stop: 90 }), row(P(2)), row(P(3))]));
  for (const f of ['down', 'quota']) {
    const s = await L.A('state', null, f), w = await L.A('do', sell(st, 'h1'), f), n = await L.A('sweep', { now: T0 + MIN }, f);
    is(f, [s.code, s.data === undefined, w.s, n.code], ['lost', true, 503, 'lost']);
  }
  is('沒有送', (await inbox(L)).length, 0);
});

// ── 6 通知 ──
const broke = st => scan(st, [row(P(1), { last: 80, stop: 90 }), row(P(2)), row(P(3))]);
test('6.1 兩邊、20 個發送者同時搶：平台只收到一則', async (L, st) => {
  await L.A('do', broke(st));
  const Z = Array.from({ length: 20 }, (_, k) => (k % 2 ? L.A : L.B)('sweep', { now: T0 + MIN }, '', { gate: 'claim' })); await L.hold('claim', 20); await L.go('claim'); const W = await Promise.all(Z); is('20 個都看到要送、都去搶，1 個拿到，其他安靜離開', ['sent', 'skip'].map(k => W.filter(r => r.s === 200 && r.log[0] && r.log[0][1] === k).length), [1, 19]);
  const I = await inbox(L); is('一則、有要賣', [I.length, act(I)], [1, 1]);
  const r = await out(L, 'close:' + D); is('已送、試一次、合格版', [r.status, r.tries, r.q], ['sent', 1, 1]);
  await L.A('sweep', { now: T0 + 60 * MIN }); is('之後不再送', (await inbox(L)).length, 1);
});
test('6.2 掃描後、送出前剛改股數：照新的內容寫，舊的賣出不出現', async (L, st) => {
  await L.A('do', broke(st)); const s = await L.A('state'); await L.B('do', edit(s, 'h1', 500));
  await L.A('sweep', { now: T0 + MIN }); const I = await inbox(L);
  is('送了一則，沒有叫賣', [I.length, act(I), /缺資料/.test(I[0].text)], [1, 0, true]); is('不計合格', (await out(L, 'close:' + D)).q, 0);
});
test('6.3 寫好文字之後才被改：拿不到發送資格，下一輪重寫', async L => {
  for (let k = 0; k < 12; k++) {
    const s = await L.A('state'), p = s.data.swing.positions[0], n = { id: `exit:${p.id}:${k}` };
    is('有排', (await L.A('notify', note(s, n.id, p.id))).s, 200);
    const [, e] = await Promise.all([L.A('sweep', { now: T0 }), L.B('do', edit(s, p.id, 2000 + k))]);
    is('修改有存', e.s, 200);
    const r = await out(L, n.id), was = (await inbox(L)).some(x => x.id === n.id);
    is('送出的一定是當時那一版；修改先存好就一定不送', [was, r.sentRev], [r.status === 'sent', r.status === 'sent' ? s.rev : r.sentRev]);
    await L.A('sweep', { now: T0 + MIN }); const z = await out(L, n.id);
    is('最後不是送過就是作廢', ['sent', 'void'].includes(z.status)); is('最多一則', (await inbox(L)).filter(x => x.id === n.id).length <= 1);
  }
});
test('6.4 平台收下了、但程式中斷沒寫回：不重送買賣，只補一則核對，不計合格', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-crash');
  is('停在送出中', (await out(L, 'close:' + D)).status, 'sending');
  await L.B('sweep', { now: T0 + 2 * MIN }); is('3 分鐘內不動', (await inbox(L)).length, 1);
  await L.B('sweep', { now: T0 + 4 * MIN }); let I = await inbox(L);
  is('補一則，沒有買賣字', [I.length, act(I)], [2, 1]);
  for (let k = 5; k < 300; k += 5) await L.A('sweep', { now: T0 + k * MIN });
  I = await inbox(L); is('之後再也不送', I.length, 2);
  const r = await out(L, 'close:' + D); is('不是已送出', [r.status, r.extra, r.unsure > 0], ['checked', 1, true]);
  is('每一次都有紀錄可以核對', (await L.db.prepare('SELECT count(*) n FROM tries').first()).n, 2);
});
test('6.5 回應斷掉、逾時：同樣只補一則核對', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-lost'); is('不知道', (await out(L, 'close:' + D)).status, 'unknown');
  await L.A('sweep', { now: T0 + 4 * MIN }, 'send-maybe'); for (let k = 8; k < 200; k += 4) await L.A('sweep', { now: T0 + k * MIN });
  is('買賣只出現一次，核對用掉就沒了', [(await inbox(L)).length, act(await inbox(L)), (await out(L, 'close:' + D)).extra], [1, 1, 1]);
});
test('6.6 明確沒送到：會重試，成功後停', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-no'); is('沒送到', (await out(L, 'close:' + D)).status, 'failed');
  await L.A('sweep', { now: T0 + 20000 }); is('太快不重試', (await inbox(L)).length, 0);
  await L.A('sweep', { now: T0 + MIN }); await L.A('sweep', { now: T0 + 2 * MIN }); is('送到一次', [(await inbox(L)).length, (await out(L, 'close:' + D)).status], [1, 'sent']);
});
test('6.7 一直送不到：試到上限為止；過期不送', async (L, st) => {
  await L.A('do', broke(st)); for (let k = 0; k < 20; k++) await L.A('sweep', { now: T0 + k * MIN }, 'send-no');
  is('最多 6 次', (await out(L, 'close:' + D)).tries, 6);
  const s = await L.A('state'); await L.A('notify', note(s, 'exit:h2:old', 'h2', { until: T0 + MIN }));
  await L.A('sweep', { now: T0 + MIN }); is('過期', (await out(L, 'exit:h2:old')).status, 'wait'); is('沒有送', (await inbox(L)).length, 0);
});
test('6.8 送出後的晚到結果：不蓋掉別人的，也不會讓已送變回沒送', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 });
  is('已送是終點', await raw(L, `UPDATE outbox SET status = 'wait'`), 'D1P:done');
  is('有受理', (await L.A('notify', note(await L.A('state'), 'close:' + D, 'h1', { kind: 'close', need: { date: D } }))).s, 200);
  await L.A('sweep', { now: T0 + 10 * MIN }); is('同一天再排一次也不重送', (await inbox(L)).length, 1);
});
test('6.9 賣掉之後：排著的盤中提醒作廢', async (L, st) => {
  await L.A('notify', note(st, 'exit:h1:x', 'h1'));
  await L.B('do', sell(st, 'h1')); await L.A('sweep', { now: T0 + MIN }); is('作廢、沒送', [(await out(L, 'exit:h1:x')).status, (await inbox(L)).length], ['void', 0]);
});

test('6.10 文字寫好、還沒取得資格的空檔被改（暫停點固定重現）', async (L, st) => {
  await L.A('do', broke(st)); const s = await L.A('state'), slow = L.A('sweep', { now: T0 }, '', { gate: 'claim' }); await L.hold('claim'); await L.B('do', edit(s, 'h1', 500)); await L.go('claim');
  is('這一輪不送', [(await slow).log[0][1], (await inbox(L)).length], ['skip', 0]); await L.A('sweep', { now: T0 }); is('下一輪照新內容，沒有叫賣', [(await inbox(L)).length, act(await inbox(L))], [1, 0]);
});
const K = 'close:' + D, due = Date.parse(D + 'T15:15:00+08:00'), G = (L, x = {}) => L.A('grade', { id: K, due, ...x }).then(g => [g.then, g.now]);
test('6.11 遲到的成功（真的放回來）：核對還沒補，改成已送；核對已經補了，只補記歷史', async (L, st) => {
  // 甲：領到、平台收下，回應卡住。乙過了 4 分鐘判成不知道，正要去搶核對那一則時，甲的回應回來
  await L.A('do', broke(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'accepted' }); await L.hold('accepted');
  is('領到、平台收下、還沒回', [(await out(L, K)).status, (await inbox(L)).length], ['sending', 1]);
  const b = L.B('sweep', { now: T0 + 4 * MIN }, '', { gate: 'claim' }); await L.hold('claim'); is('被判成不知道', (await out(L, K)).status, 'unknown');
  await L.go('accepted'); is('甲記成功', (await a).log[0][1], 'sent'); is('改成已送，時間是平台回答的時間', [(await out(L, K)).status, (await out(L, K)).okAt - T0 < MIN], ['sent', true]);
  await L.go('claim'); is('乙搶不到，不補核對', [(await b).log[0][1], (await inbox(L)).length], ['skip', 1]);
  // 另一天的同一種情況，但乙先把核對送出去了
  const s = await L.A('state'), k2 = 'exit:h2:late'; await L.A('notify', note(s, k2, 'h2')); const c = L.A('sweep', { now: T0 }, '', { gate: 'accepted#2' }); await L.hold('accepted#2');
  await L.B('sweep', { now: T0 + 4 * MIN }); const was = await out(L, k2); is('核對用掉', [was.status, was.extra], ['checked', 1]);
  await L.go('accepted#2'); await c; const now = await out(L, k2), t = await tries(L, k2);
  is('不改成已送、不換回舊的發送編號', [now.status, now.owner === was.owner, now.okAt === was.okAt], ['checked', true, true]); is('歷史補記：第一次其實有送到', t.map(x => [x.extra, x.result]), [[0, 'sent'], [1, 'sent']]);
  is('買賣字只有一次', (await inbox(L)).filter(x => x.id === k2 && /賣/.test(x.text)).length, 1);
});
test('6.21 遲到的成功到的時候，別人剛拿到核對的資格：不搶走，也不改別人的紀錄', async (L, st) => {
  await L.A('do', broke(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'accepted' }); await L.hold('accepted'); const b = L.B('sweep', { now: T0 + 4 * MIN }, '', { gate: 'claimed' }); await L.hold('claimed'); const was = await out(L, K); await L.go('accepted'); await a; const now = await out(L, K);
  is('別人正要送核對，紀錄還是別人的', [was.status, now.status, now.owner === was.owner, now.okAt], ['sending', 'sending', true, null]); await L.go('claimed'); await b; is('核對照送，買賣只有一次', [(await out(L, K)).status, (await inbox(L)).length, act(await inbox(L))], ['checked', 2, 1]); is('當初準時，現在不合格', await G(L), [true, false]);
});
test('6.12 正在送的時候，別人不能再搶一次', async (L, st) => {
  await L.A('do', broke(st)); const slow = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); is('送出中', (await out(L, K)).status, 'sending');
  is('資料庫也擋', await raw(L, `UPDATE outbox SET status = 'sending', owner = 'x'`), 'D1P:busy'); await L.go('claimed'); await slow; is('一則', (await inbox(L)).length, 1);
});
test('6.13 準時：真的走完送出流程，用平台回答的時間', async (L, st) => {
  const late = Date.parse(D + 'T15:14:59.900+08:00');
  await L.A('do', { ...broke(st), now: late - MIN }); await L.A('sweep', { now: late }, '', { skip: 400 });
  is('15:14:59.9 開始、15:15:00.3 才收下：不準時', [(await out(L, K)).okAt > due, ...(await G(L))], [true, false, false]); is('期限放寬 1 分鐘就算（同一筆）', await G(L, { due: due + MIN }), [true, true]);
});
test('6.15 準時的正例和各種反例', async (L, st) => {
  await L.A('do', scan(st)); is('還沒送', await G(L), [false, false]); await L.A('sweep', { now: T0 }); is('準時、現在也合格', await G(L), [true, true]);
  await L.A('do', edit(await L.A('state'), 'h1', 500)); is('送出後改持倉：當初準時，現在不合格', await G(L), [true, false]);
});
test('6.16 缺資料那一版準時送到：不算準時合格；不知道、補核對也不算', async (L, st) => {
  await L.A('do', scan(st, [row(P(1)), row(P(2))])); await L.A('sweep', { now: T0 }); is('缺一檔', [(await out(L, K)).status, ...(await G(L))], ['sent', false, false]);
  const s = await L.A('state'), k = 'exit:h2:q'; await L.A('notify', note(s, k, 'h2')); await L.A('sweep', { now: T0 }, 'send-lost'); is('不知道', await G(L, { id: k }), [false, false]);
  await L.A('sweep', { now: T0 + 4 * MIN }); is('補了核對', await G(L, { id: k }), [false, false]);
});
test('6.17 前一則送太久，排在後面的已經過期：不送', async (L, st) => {
  await L.A('notify', note(st, 'exit:h1:a', 'h1')); await L.A('notify', { ...note(st, 'exit:h2:b', 'h2', { until: T0 + 2 * MIN }), now: T0 + 1000 });
  await L.A('sweep', { now: T0 + 1500 }, '', { skip: 3 * MIN }); is('只有第一則', (await inbox(L)).map(x => x.id), ['exit:h1:a']); is('後面那則沒有領', (await out(L, 'exit:h2:b')).tries, 0);
});
test('6.18 領到資格之後才過期：不送，作廢', async (L, st) => {
  // 時間由假時鐘控制：期限在 10 分鐘後，先確定真的領到資格，放行的那一刻才把時鐘撥過期限。跟機器快慢無關
  await L.A('notify', note(st, 'exit:h1:a', 'h1', { until: T0 + 10 * MIN })); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed', jump: 'claimed=' + 11 * MIN }); await L.hold('claimed');
  is('先領到資格，還沒送', [(await out(L, 'exit:h1:a')).status, (await inbox(L)).length], ['sending', 0]); await L.go('claimed'); is('過期', (await a).log[0][1], 'expired'); is('沒送、作廢、有紀錄', [(await inbox(L)).length, (await out(L, 'exit:h1:a')).status, (await tries(L, 'exit:h1:a'))[0].result], [0, 'void', 'expired']);
});
test('6.19 領到後停用再恢復，舊的回應才到：作廢的不復活，歷史照實補記', async (L, st) => {
  await L.A('do', broke(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'accepted' }); await L.hold('accepted'); await adm(L, 'freeze'); is('恢復', (await adm(L, 'open')).s, 200); is('已作廢', (await out(L, K)).status, 'void');
  await L.go('accepted'); await a; const r = await out(L, K); is('還是作廢，疑問還在', [r.status, r.unsure > 0, r.okAt], ['void', true, null]); is('歷史有補記', (await tries(L, K))[0].result, 'sent');
  is('當初準時，現在不合格', await G(L), [true, false]); is('資料庫也不准復活', await raw(L, `UPDATE outbox SET status = 'sent'`), 'D1P:void');
  const s = await L.A('state'); await L.A('do', { ...broke(s), now: T0 + 5 * MIN }); await L.A('sweep', { now: T0 + 6 * MIN }); is('新一輪同一件事：只補一則核對，不再叫賣', [(await inbox(L)).length, act(await inbox(L))], [2, 1]);
});
test('6.20 外面的送出紀錄讀不到或寫不進去：不送，之後補送', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'ledger-get'); is('讀不到：沒領', [(await out(L, K)).status, (await inbox(L)).length], ['wait', 0]);
  await L.A('sweep', { now: T0 }, 'ledger-put'); is('寫不進去：明確沒送', [(await out(L, K)).status, (await inbox(L)).length], ['failed', 0]); await L.A('sweep', { now: T0 + MIN }); is('好了就送', [(await out(L, K)).status, (await inbox(L)).length], ['sent', 1]);
});
test('6.14 可能送到過的疑問擦不掉', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-lost'); is('不知道', (await out(L, 'close:' + D)).unsure > 0);
  is('擦掉疑問', await raw(L, `UPDATE outbox SET unsure = NULL, status = 'wait'`), 'D1P:doubt');
});

// ── 7 停用、恢復 ──
test('7.1 停用那一刻起，正在路上的寫入和發送全部擋下', async (L, st) => {
  await L.A('do', broke(st)); const s = await L.A('state');
  const w = L.B('do', edit(s, 'h2', 10), '', { gate: 'write' }), n = L.B('sweep', { now: T0 }, '', { gate: 'claim' }); await L.hold('write'); await L.hold('claim'); is('停用了', [(await adm(L, 'freeze')).s, (await L.A('state')).mode], [200, 'frozen']); await L.go('write'); await L.go('claim');
  is('路上的寫入', (await w).code, 'run'); is('路上的發送', [(await n).log[0][1], (await inbox(L)).length], ['skip', 0]);
  is('之後不能寫', (await L.A('do', sell(await L.A('state'), 'h1'))).code, 'frozen'); await L.A('sweep', { now: T0 + 9 * MIN }); is('之後不發', (await inbox(L)).length, 0); is('規則都成立', await sound(L), []);
});
test('7.2 恢復：核對過的內容不一樣就不恢復；停用前排的作廢；恢復後新的照送', async (L, st) => {
  await L.A('do', broke(st)); await adm(L, 'freeze', { now: T0 + MIN });
  is('核對碼不對', (await adm(L, 'open', { sum: 'x' })).code, 'data'); is('沒帶版本', (await adm(L, 'open', { head: undefined })).code, 'run'); is('恢復', (await adm(L, 'open', { now: T0 + 2 * MIN })).s, 200);
  await L.A('sweep', { now: T0 + 3 * MIN }); is('舊的不送', [(await inbox(L)).length, (await out(L, K)).status], [0, 'void']);
  await L.A('do', { ...scan(await L.A('state'), null, { made: T0 + 4 * MIN }), now: T0 + 5 * MIN }); await L.A('sweep', { now: T0 + 6 * MIN }); is('恢復後重新算的照送', (await inbox(L)).length, 1);
});
test('7.3 停用時正在送的：恢復後最多一則核對', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-crash'); await adm(L, 'freeze'); await adm(L, 'open', { now: T0 + 10 * MIN });
  await L.A('do', { ...broke(await L.A('state')), now: T0 + 12 * MIN }); for (let k = 13; k < 60; k++) await L.A('sweep', { now: T0 + k * MIN });
  is('買賣只有當初那一次', [(await inbox(L)).length, act(await inbox(L))], [2, 1]);
});
test('7.4 停用中不能排通知', async (L, st) => { await adm(L, 'freeze'); const s = await L.A('state'); is('擋', (await L.A('notify', note(s, 'exit:h1:x', 'h1'))).code, 'run'); is('沒有排', await out(L, 'exit:h1:x'), null); });
test('7.5 60a-1：兩次停用之後，第一次的恢復、掃描、通知、復原才到：全部作廢', async (L, st) => {
  const b = clean(await L.A('backup')); await L.A('do', edit(st, 'h1', 111)); const s = await L.A('state'), oldScan = scan(s, [{ ...row(s.data.swing.positions[0], { last: 80, stop: 91 }) }, row(P(2)), row(P(3))]), oldNote = note(s, 'exit:h1:x', 'h1');
  await adm(L, 'freeze'); const f = await L.A('state'), oldOpen = { op: id('open'), head: f.head, sum: f.sum, now: T0 }, oldRestore = { op: id('restore'), head: f.head, backup: b, now: T0 };
  await adm(L, 'open'); await adm(L, 'freeze'); const z = await L.A('state'); is('內容沒變，檢查碼一樣', z.sum, f.sum);
  is('舊的恢復、舊的復原', [(await L.A('open', oldOpen)).code, (await L.A('restore', oldRestore)).code, (await L.A('state')).head], ['run', 'run', z.head]);
  is('正確的恢復', (await adm(L, 'open')).s, 200); const o = await L.A('state');
  is('舊的掃描、舊的通知', [(await L.A('do', oldScan)).code, (await L.A('notify', oldNote)).code, (await L.A('state')).head], ['run', 'run', o.head]); await L.A('sweep', { now: T0 + MIN }); is('沒有任何通知', (await inbox(L)).length, 0);
  is('同一輪算的照收', (await L.A('do', scan(o))).s, 200);
});
test('7.6 同一輪：掃描送出前有別的修改，重讀後照收，只有改過的那筆待核', async (L, st) => {
  const x = scan(st); await L.A('do', edit(st, 'h3', 5)); const r = await L.A('do', x), s = await L.A('state'); is('照收', [r.s, r.good, s.data.swing.positions.map(p => p.chk || '')], [200, false, ['', '', 'stale']]);
});
test('7.7 很多人同時在寫，停用還是一定成功', async (L, st) => {
  let on = true; const w = Array.from({ length: 6 }, async (_, k) => { while (on) { const s = await L.A('state'); await L.B('do', edit(s, 'h1', 10 + k)); } }); await wait(80); const r = await L.A('freeze', { op: id('freeze'), now: T0 }); on = false; await Promise.all(w); is('停用', [r.s, (await L.A('state')).mode], [200, 'frozen']);
});
test('7.8 測試用的控制介面，沒有假資料設定就完全不開', async L => { is('404', [(await L.C('state')).s, (await L.C('install', {})).s, (await L.C('sweep', { now: T0 })).s], [404, 404, 404]); });

// ── 8 備份、復原 ──
test('8.1 備份是同一個時間點，邊寫邊備份也對得起來', async L => {
  const w = (async () => { for (let k = 0; k < 15; k++) { const s = await L.A('state'); await L.A('do', edit(s, 'h1', 100 + k)); } })(), B = [];
  for (let k = 0; k < 8; k++) B.push(await L.B('backup')); await w;
  for (const b of B) is('備份通過檢查', [b.s, (await checkBackup(clean(b), shape).catch(e => e.message)).head], [200, b.head]); is('備份的過程有寫入', new Set(B.map(b => b.head)).size > 1);
});
const clean = ({ s, ...b }) => b, seal = async ({ sum, ...y }) => ({ ...y, sum: await sha(canon(y)) });
const seen = async L => { const s = await L.A('state'); return [s.head, (await L.db.prepare('SELECT COUNT(*) n FROM ops').first()).n]; };
test('8.2 復原：先看會捨棄什麼，再帶著看過的版本執行；版本往前走；通知封鎖', async (L, st) => {
  const b = clean(await L.A('backup')), a = sell(st, 'h1'); await L.A('do', a);
  is('沒停用不能復原', (await adm(L, 'restore', { backup: b })).code, 'mode'); const s = await L.A('state'); await adm(L, 'freeze'); const plan = await L.A('plan', { backup: b });
  is('先列出會捨棄的', [plan.from, plan.lose.map(x => x.kind)], [2, ['sell']]); const h = await seen(L);
  is('版本不對、沒帶版本：不做，資料和紀錄都沒動', [(await L.A('restore', { backup: b, op: id('restore'), head: s.head })).code, (await L.A('restore', { backup: b, op: id('restore') })).code, await seen(L)], ['run', 'run', h]);
  const q = { backup: b, op: id('restore'), head: plan.head, now: T0 }, r = await L.A('restore', q), z = await L.A('state');
  is('內容回到備份，停用、封鎖', [r.s, z.data, z.mode, z.quiet, z.bar], [200, { ...st.data, swing: { ...st.data.swing, positions: st.data.swing.positions.map(p => ({ ...p, v: z.rev })) }, posRev: z.rev }, 'frozen', 1, D]); is('版本往前', z.rev > s.rev); is('重複按復原不重做', [(await L.A('restore', q)).again, (await L.A('state')).head], [true, z.head]);
  await adm(L, 'open'); is('備份之前的網頁', (await L.A('do', sell(st, 'h2'))).code, 'run'); is('規則都成立', await sound(L), []);
  const g = await L.A('do', a); is('當初的賣出重試：不重做，並說清楚現在已經沒有這次修改', [g.s, g.again, g.still, /現在的內容沒有這次修改/.test(g.note), ids(await L.A('state')).length], [200, true, 'gone', true, 3]);
});
test('8.3 60a-2：別的資料庫、還沒匯入、少欄位、壞掉的備份都不能用，資料和紀錄都不動', async (L, st) => {
  const M = await lab({ patch }), N = await lab({ patch });
  try {
    await fill(M, SWING(1)); await N.A('install', {}); is('還沒匯入的不給備份', (await N.A('backup')).code, 'backup');
    const other = clean(await M.A('backup')), empty = await (async () => { const o = await snap(N), b = { v: 3, at: T0, fence: { closed: 1, fixed: '{}' }, state: o.state[0], ops: [], outbox: [], tries: [] }; return seal({ ...b, head: `${b.state.db}/0/0/init` }); })();
    await L.A('do', edit(st, 'h1', 500)); const b = clean(await L.A('backup')); await adm(L, 'freeze'); const h = await seen(L), t = async x => { const r = await adm(L, 'restore', { backup: x }); return [r.s, (r.error || '照收').replace('這份備份不能用：', '')]; };
    is('別庫、動作編號碰巧相同', [other.ops.map(o => o.op), await t(other)], [b.ops.slice(0, 2).map(o => o.op), [400, '這份備份不是這個資料庫的歷史，不能直接復原']]);
    is('別庫、空白', await t(empty), [400, '還沒有匯入過資料']);
    const bend = async f => { const d = JSON.parse(b.state.data); f(d); const data = JSON.stringify(d), sum = await sha(data); return seal({ ...b, state: { ...b.state, data, sum }, ops: b.ops.map((o, i) => (i === b.ops.length - 1 ? { ...o, sum } : o)) }); };
    is('少掛單表', await t(await bend(d => delete d.orders)), [400, '持倉或掛單表的結構不完整']); is('少已賣紀錄', await t(await bend(d => delete d.swing.closed)), [400, '持倉或掛單表的結構不完整']);
    is('改股數、檢查碼全部重算過', await t(await bend(d => { d.swing.positions[0].shares = 9; })), [400, '這份備份不是這個資料庫的歷史，不能直接復原']);
    is('只改內容', await t({ ...b, state: { ...b.state, data: b.state.data.replace('500', '900') } }), [400, '內容跟檢查碼對不起來']); is('少最後一個動作、檢查碼重算過', await t(await seal({ ...b, ops: b.ops.slice(0, -1) })), [400, '動作紀錄不連續']);
    is('通知被改', await t({ ...b, outbox: [{ id: 'x' }] }), [400, '內容跟檢查碼對不起來']); is('少一張表', await t({ ...b, outbox: undefined }), [400, '不完整']); is('都沒動到', await seen(L), h);
    is('正確的可以', (await adm(L, 'restore', { backup: b })).s, 200);
  } finally { await M.end(); await N.end(); }
});
test('8.4 合法的 0 筆持倉：可以備份、可以復原', async L => {
  await fill(L, SWING(0)); const b = clean(await L.A('backup')); await L.A('do', { kind: 'buy', op: id('web'), head: (await L.A('state')).head, now: T0, req: { code: '9001', price: 10, shares: 1, date: D } }); await adm(L, 'freeze');
  is('復原成 0 筆', [(await adm(L, 'restore', { backup: b })).s, ids(await L.A('state')), (await L.A('state')).data.swing.closed], [200, [], []]);
}, { empty: true });
// D1 不見時 KV 還在，所以新的資料庫接的是同一份 KV
const sameKv = async (L, M) => { for (const k of ['swing', 'orders']) await M.kv.put(k, await L.kv.get(k)); };
// 60a-3：舊庫送出的情況 × 備份早於或晚於送出，在新庫重建之後再送同一份掃描
const sameDay = async (L, st, how, early) => {
  const M = await lab({ patch });
  try {
    let b = early ? clean(await L.A('backup')) : null; const sc = broke(st); await L.A('do', sc); await L.A('sweep', { now: T0 }, how); if (!early) b = clean(await L.A('backup')); const n = act(await inbox(L)), when = [how || '成功', early ? '備份在送出前' : '備份在送出後'].join('、');
    await sameKv(L, M); await M.A('install', { empty: true }); is(when + '：沒有明確指定備份，不重建', (await M.A('rebuild', { backup: b, op: 'rebuild-0001', now: T0 })).code, 'bad');
    const r = await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 }), z = await M.A('state'); is(when + '：停用、封鎖、換了身分、內容相同', [r.s, r.mode, r.quiet, z.run.split('/')[0] !== st.run.split('/')[0], z.data], [200, 'frozen', 1, true, JSON.parse(b.state.data)]);
    is(when + '：舊網頁、舊掃描', [(await M.A('do', sell(st, 'h2'))).code, early ? (await M.A('do', sc)).code : 'run'], ['run', 'run']); await adm(M, 'open', { now: T0 + MIN }); is(when + '：一般恢復不會解除封鎖', [(await M.A('state')).mode, (await M.A('state')).quiet], ['live', 1]);
    is(when + '：當天不能解除', (await adm(M, 'settle', { now: T0 + 2 * MIN })).code, 'quiet');
    const again = await M.A('do', { ...broke(await M.A('state')), now: T0 + 3 * MIN }); is(when + '：重新算的掃描可以存', again.s, 200); for (let k = 4; k < 30; k += 4) await M.A('sweep', { now: T0 + k * MIN }); is(when + '：新庫當天一則都不送', [(await inbox(M)).length, act(await inbox(L))], [0, n]);
    // 隔天：對過帳、解除封鎖。同一檔的舊跌破只能寫請核對，不叫賣；界線之前的事件不能再排
    is(when + '：隔天對過帳才解除', [(await adm(M, 'settle', { now: T1 })).s, (await M.A('state')).quiet], [200, 0]); const s2 = await M.A('state'); is(when + '：舊事件再排也不送', (await M.A('notify', { ...note(s2, K, 'h1', { kind: 'close', need: { date: D } }), now: T1 })).blocked, 1);
    await M.A('do', { ...scan(s2, [row(P(1), { last: 79, stop: 90 }), row(P(2)), row(P(3), { last: 100, stop: 91 })], { date: day2, made: T1 }), now: T1 }); await M.A('sweep', { now: T1 + MIN }); const I = await inbox(M);
    is(when + '：隔天的收盤整理照送，舊跌破只寫請核對', [I.length, I[0] && I[0].id, act(I), /請先核對：假股1/.test(I[0] && I[0].text)], [1, 'close:' + day2, 0, true]);
    const s3 = await M.A('state'); await M.A('do', { ...scan(s3, [row(P(1), { last: 79, stop: 90 }), row(P(2), { last: 80, stop: 90 }), row(P(3))], { date: '2026-12-24', made: T1 + 1440 * MIN }), now: T1 + 1440 * MIN }); await M.A('sweep', { now: T1 + 1441 * MIN }); const J = (await inbox(M)).at(-1).text;
    is(when + '：之後才發生的新跌破正常叫賣，舊的還是只核對', [/要賣：假股2/.test(J), /要賣：假股1/.test(J)], [true, false]); is(when + '：規則都成立', await sound(M), []);
  } finally { await M.end(); }
};
for (const [i, how] of ['', 'send-lost', 'send-no'].entries()) for (const early of [true, false]) test(`8.${5 + i * 2 + (early ? 0 : 1)} 60a-3：重建，${how || '首次成功'}，${early ? '備份在送出前' : '備份在送出後'}`, (L, st) => sameDay(L, st, how, early));
test('8.17 重建之後，停寫的證明和確認過的樣子還在；固定名稱在這之間變了，一樣不能啟用', async (L, st) => {
  const b = clean(await L.A('backup')), M = await lab({ patch }); try {
    await sameKv(L, M); await M.A('install', { empty: true }); await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 }); is('紀錄還在', await M.db.prepare('SELECT closed, fixed, alarm FROM fence').first(), await L.db.prepare('SELECT closed, fixed, alarm FROM fence').first());
    await M.kv.put('swing', '{}'); is('變了就不能啟用', [(await adm(M, 'open')).code, (await M.db.prepare('SELECT mode FROM state').first('mode'))], ['kv', 'frozen']);
  } finally { await M.end(); }
});
test('8.11 資料庫被倒回舊時間點（時間回復）：外面的紀錄認得送過，不重送；封鎖後照重建的規則走', async (L, st) => {
  await L.A('do', broke(st)); const o = await snap(L); await L.A('sweep', { now: T0 }); is('先送過一則', act(await inbox(L)), 1); await rewind(L, o, SCHEMA); is('資料庫忘了', [(await out(L, K)).status, (await L.A('state')).rev], ['wait', st.rev + 1]);
  const r = await L.A('sweep', { now: T0 + MIN }); is('不重送', [r.log[0][1], act(await inbox(L)), /不記得/.test((await out(L, K)).why)], ['void', 1, true]);
  const old = await L.A('state'); is('封鎖', (await L.A('hush', { op: id('hush'), now: T0 + 2 * MIN })).s, 200); const z = await L.A('state'); is('換身分、停用、封鎖', [z.mode, z.quiet, z.bar, z.run.split('/')[0] !== old.run.split('/')[0]], ['frozen', 1, D, true]); is('舊網頁', (await L.A('do', sell(old, 'h1'))).code, 'run'); is('規則都成立', await sound(L), []);
});
test('8.12 重建只能在空的資料庫；退回 KV 期間的備份不能拿來重建', async (L, st) => {
  const b = clean(await L.A('backup')); is('有內容的', (await L.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum })).s !== 200); is('沒有變', (await L.A('state')).head, st.head);
  await adm(L, 'freeze'); await adm(L, 'back', { op: 'back-000001' }); const c = clean(await L.A('backup')), M = await lab({ patch }); try { await M.A('install', { empty: true }); is('已退役的', (await M.A('rebuild', { backup: c, op: 'rebuild-0001', confirm: c.sum })).code, 'backup'); } finally { await M.end(); }
});
test('8.13 60a-6：做過的動作重試，規則不完整或讀不到時不說「好了」', async (L, st) => {
  const a = scan(st); await L.A('do', a); await L.db.prepare('DROP TRIGGER state_nodel').run(); const r = await L.A('do', a); is('說無法核實', [r.s, r.code, r.did, r.good, r.why], [503, 'unsure', true, undefined, 'schema']); is('畫面也讀不到', (await L.A('state')).code, 'schema');
  await L.db.prepare(SCHEMA.find(x => x.includes('state_nodel'))).run(); is('修好：還在', (await L.A('do', a)).still, 'yes'); await L.A('do', edit(await L.A('state'), 'h1', 5)); is('之後有別的修改', [(await L.A('do', a)).still, (await L.A('state')).data.swing.positions[0].shares], ['later', 5]);
});
test('8.14 解除封鎖要對過帳：內容不對、版本不對都不行', async (L, st) => {
  await L.A('hush', { op: id('hush'), now: T0 }); is('停用中不能解除', (await adm(L, 'settle', { now: T1 })).code, 'frozen'); await adm(L, 'open'); const s = await L.A('state');
  is('核對碼不對', (await adm(L, 'settle', { now: T1, sum: 'x' })).code, 'data'); await L.A('do', edit(s, 'h1', 7)); is('對帳之後又改過', (await L.A('settle', { op: id('settle'), head: s.head, sum: s.sum, now: T1 })).code, 'stale'); is('資料庫也擋當天', await op(L, { kind: 'settle', at: T0 + 60000 }), 'D1P:quiet');
  is('資料庫也擋封鎖中的通知', await raw(L, `INSERT INTO outbox (id, kind, need, day, run, rev, made, until, status) SELECT 'x', 'exit', '{}', '2026-12-30', run, rev, 1, 2, 'wait' FROM state`), 'D1P:quiet');
});

// ── 9 KV 搬進來、退回去 ──
const setup = async (L, n = 3) => { await L.A('install', {}); await L.A('close', {}); await L.kv.put('orders', ORD); await L.kv.put('swing', JSON.stringify(SWING(n))); return adm(L, 'in'); };
test('9.1 KV 讀不到、壞掉：不搬，也不當成 0 筆', async L => {
  await L.A('install', {}); is('沒有 swing', (await adm(L, 'in')).code, 'kv'); await L.kv.put('orders', ORD); await L.kv.put('swing', '{"positions":[{"id":"x"}],"closed":[]}');
  is('有一筆壞', (await adm(L, 'in')).code, 'kv'); is('還是停用、版本 0', [(await L.A('state')).mode, (await L.A('state')).rev], ['frozen', 0]);
}, { empty: true });
// 人看過差異之後確認
const ok = async L => L.A('seen', { sum: (await L.A('touched')).sum });
test('9.2 匯入之後 KV 又被舊程式改：不切換；看過差異、確認、重新匯入才行', async L => {
  is('匯入', (await setup(L)).s, 200); is('匯入後還是停用', (await L.A('do', sell(await L.A('state'), 'h1'))).code, 'frozen'); await L.kv.put('swing', JSON.stringify(SWING(2))); is('不切換', (await adm(L, 'golive')).code, 'kv');
  is('也不能用重新匯入帶過去', (await adm(L, 'in')).code, 'kv'); await ok(L); is('確認過還是要重新匯入', (await adm(L, 'golive')).code, 'kv'); await adm(L, 'in'); is('重新匯入後切換', (await adm(L, 'golive')).s, 200); is('2 筆', ids(await L.A('state')).length, 2);
}, { empty: true });
test('9.3 切換後舊程式還在寫 KV：找得出來，D1 不受影響', async (L, st) => { is('沒動', (await L.A('touched')).list, []); await L.kv.put('swing', '{}'); is('找出來', (await L.A('touched')).list, ['swing']); is('D1 不變', (await L.A('state')).head, st.head); });
test('9.4 退回 KV：帶著 D1 期間的修改，逐項相同才退役', async (L, st) => {
  const k0 = await L.kv.get('swing'); await L.A('do', sell(st, 'h1')); is('沒停用不能退，KV 也還沒動', [(await adm(L, 'back')).code, (await L.kv.get('swing')) === k0], ['mode', true]); await L.A('do', edit(await L.A('state'), 'h2', 500)); await adm(L, 'freeze');
  const s = await L.A('state'), q = { op: 'back-000001', head: s.head, now: T0 }, r = await L.A('back', q), v = await L.A('ready'), k = v.data.swing;
  is('列出新增的動作', [r.s, r.added.map(x => x.kind)], [200, ['sell', 'edit']]); is('退回版有賣出和修改', [k.positions, k.closed.length, v.ready], [s.data.swing.positions, 1, true]); is('固定名稱一個字都沒寫', [(await L.kv.get('swing')) === k0, (await L.A('touched')).list], [true, []]);
  const z = await L.A('state'); is('D1 退役，不能再寫、不能恢復', [z.mode, (await L.A('do', sell(z, 'h2'))).code, (await adm(L, 'open')).code], ['retired', 'frozen', 'frozen']); is('同一個動作再送：說做過了', (await L.A('back', q)).again, true);
});
test('9.5 退回時 KV 已被別人改過：停下來，不蓋掉', async L => { await adm(L, 'freeze'); await L.kv.put('orders', '{"at":9,"rows":[]}'); is('停', (await adm(L, 'back')).code, 'kv'); is('KV 沒被蓋、D1 還沒退役', [(await L.kv.get('orders', 'json')).at, (await L.A('state')).mode], [9, 'frozen']); });
test('9.6 掛單表讀不到：說讀不到，不搬', async L => { await L.A('install', {}); await L.kv.put('swing', JSON.stringify(SWING(3))); const r = await adm(L, 'in'); is('擋', [r.code, /讀不到 orders/.test(r.error)], ['kv', true]); }, { empty: true });
test('9.7 KV 改了又內容相同、只差格式：一樣要重新匯入', async L => { await setup(L); await L.kv.put('swing', JSON.stringify(SWING(3), null, 1)); is('不切換', (await adm(L, 'golive')).code, 'kv'); is('列出哪一個', (await L.A('touched')).list, ['swing']); await ok(L); is('確認過差異，還是要重新匯入才行', (await adm(L, 'golive')).code, 'kv'); await adm(L, 'in'); is('重新匯入之後', (await adm(L, 'golive')).s, 200); }, { empty: true });
test('9.8 匯入的內容跟 KV 不一樣：逐項比對擋下來，並指出是哪一筆', async L => {
  await setup(L); const d = (await L.A('state')).data; d.swing.positions[1].shares = 7; const data = JSON.stringify(d), sum = await sha(data);
  await L.db.prepare('DROP TRIGGER state_guard').run(); await L.db.prepare('UPDATE state SET data = ?, sum = ?').bind(data, sum).run(); await L.db.prepare(SCHEMA.find(x => x.includes('state_guard'))).run(); is('不切換', (await adm(L, 'golive')).error, '比對不一樣，沒有切換：positions:h2');
}, { empty: true });
test('9.9 啟用後有修改，再匯入舊的 KV：擋下來', async (L, st) => {
  await L.A('do', sell(st, 'h1')); await adm(L, 'freeze'); const s = await L.A('state'); is('擋', (await adm(L, 'in')).code, 'kv'); is('賣出還在', [(await L.A('state')).head, ids(await L.A('state')).length], [s.head, 2]);
  await adm(L, 'back'); is('退回 KV 之後可以重新匯入', (await adm(L, 'in')).s, 200); is('內容還是 2 筆', ids(await L.A('state')).length, 2);
});
const shown = async L => { const r = await L.A('ready'); return [r.ready, r.data ? r.data.swing.positions.map(p => p.shares) : null]; };
test('9.10 退回停在每一步中斷：退役之前退回版都不能用，用同一個動作接著做完', async (L, st) => {
  await L.A('do', sell(st, 'h1')); await adm(L, 'freeze'); const s = await L.A('state'), q = { op: 'back-000001', head: s.head, now: T0 }, G4 = ['leave', 'put:swing', 'put:orders', 'retire'], dead = [];
  // 每一步都停住、放著不管（等於那個 Worker 再也沒有回來），再由另一個 Worker 重做
  for (const g of G4) { dead.push(L.A('back', q, '', { gate: g })); await L.hold(g); is(g + '：D1 獨占退回中，退回版還不能用', [(await L.A('state')).mode, ...await shown(L)], ['leaving', false, null]); }
  is('接著做完', [(await L.B('back', q)).s, (await L.A('state')).mode, ...await shown(L)], [200, 'retired', true, [1000, 1000]]);
  for (const g of G4) await L.go(g); await Promise.all(dead); is('遲來的那幾個也沒有弄壞', [(await L.A('state')).mode, ...await shown(L), await sound(L)], ['retired', true, [1000, 1000], []]);
});
test('9.11 60a-4：退回寫到一半，插入恢復、改股數、復原、匯入、另一次退回：全部擋下', async (L, st) => {
  const b = clean(await L.A('backup')); await L.A('do', edit(st, 'h1', 444)); const e = await L.A('state'); await adm(L, 'freeze'); const s = await L.A('state');
  for (const [i, g] of ['leave', 'put:swing', 'put:orders', 'retire'].entries()) {
    const slow = L.A('back', { op: 'back-000001', head: s.head, now: T0 }, '', { gate: g + '#' + i }); await L.hold(g + '#' + i); const h = await seen(L);
    is(g + '：看過舊版本的恢復', (await L.B('open', { op: id('open'), head: s.head, sum: s.sum })).code, 'run'); is(g + '：看過新版本的恢復、復原、匯入、封鎖、另一次退回', [(await adm(L, 'open')).code, (await adm(L, 'restore', { backup: b })).code, (await adm(L, 'in')).s !== 200, (await adm(L, 'hush')).code, (await adm(L, 'back')).code], ['leaving', 'leaving', true, 'leaving', 'leaving']);
    is(g + '：改股數', [(await L.B('do', edit(e, 'h1', 555))).code, (await L.B('do', edit(await L.A('state'), 'h1', 555))).code], ['run', 'leaving']); is(g + '：D1 沒有動', await seen(L), h); L.slow = [...(L.slow || []), slow]; if (i === 3) for (const [j, x] of ['leave', 'put:swing', 'put:orders', 'retire'].entries()) await L.go(x + '#' + j);
  }
  const R = await Promise.all(L.slow), z = await L.A('state'); is('最後退回版和 D1 都是 444，已退役', [z.mode, z.data.swing.positions[0].shares, ...await shown(L)], ['retired', 444, true, [444, 1000, 1000]]);
  is('四個停住的退回請求（同一個編號）各自的回答', R.map(r => [r.s, r.code || '']), Array(4).fill([200, '']));
});
test('9.12 放棄之後：恢復、修改、再退回一次', async (L, st) => {
  await L.A('do', edit(st, 'h1', 444)); await adm(L, 'freeze'); const s = await L.A('state'), slow = L.A('back', { op: 'back-000001', head: s.head, now: T0 }, '', { gate: 'put:orders' }); await L.hold('put:orders'); is('已經寫出一份', (await L.kv.list({ prefix: 'out:' })).keys.length, 1);
  is('放棄', [(await adm(L, 'drop')).s, (await L.A('state')).mode, ...await shown(L)], [200, 'frozen', false, null]); await L.go('put:orders'); is('原本那次做不完', (await slow).code, 'run'); is('D1 沒有退役，寫出去的沒有人讀', [(await L.A('state')).mode, ...await shown(L)], ['frozen', false, null]);
  is('放棄後不能拿固定名稱的舊內容蓋掉 D1', (await adm(L, 'in')).code, 'kv'); is('恢復、改成 555', [(await adm(L, 'open')).s, (await L.A('do', edit(await L.A('state'), 'h1', 555))).s], [200, 200]); await adm(L, 'freeze'); is('再退回一次', [(await adm(L, 'back')).s, ...await shown(L)], [200, true, [555, 1000, 1000]]);
});
test('9.13 退回寫到一半，舊程式改了 KV：停下來，不蓋掉，D1 不退役', async (L, st) => {
  await L.A('do', edit(st, 'h1', 444)); await adm(L, 'freeze'); const s = await L.A('state'), slow = L.A('back', { op: 'back-000001', head: s.head, now: T0 }, '', { gate: 'put:orders' }); await L.hold('put:orders'); await L.kv.put('orders', '{"at":9,"rows":[]}'); await L.go('put:orders');
  is('停', [(await slow).code, (await L.kv.get('orders', 'json')).at, (await L.A('state')).mode, (await L.A('ready')).ready], ['kv', 9, 'leaving', false]);
});
test('9.14 舊的「切換」晚到：不會把後來的停用打開', async (L, st) => {
  await setup(L, 1); const s = await L.A('state'), q = { op: id('golive'), head: s.head, now: T0 }; await adm(L, 'golive'); await adm(L, 'freeze'); is('擋', [(await L.A('golive', q)).code, (await L.A('state')).mode], ['run', 'frozen']);
}, { empty: true });

test('9.15 放棄過的退回不能再用同一個編號', async (L, st) => {
  await L.A('do', edit(st, 'h1', 444)); await adm(L, 'freeze'); const s = await L.A('state'), q = { op: 'back-000001', head: s.head, now: T0 }, slow = L.A('back', q, '', { gate: 'put:swing' }); await L.hold('put:swing');
  await adm(L, 'drop'); is('放棄過的編號不能再用', [(await L.B('back', q)).code, (await L.A('state')).mode], ['run', 'frozen']); await L.go('put:swing'); is('舊的也做不完', (await slow).code, 'run');
});
// 62a-1：寫入已經送進 KV、還沒落筆。A 放棄之後 B 用新內容退回完成，再讓 A 的寫入落筆
test('9.16 62a-1：已經送進 KV 的舊寫入，跨過放棄、恢復、改股數、再退回才落筆，連續四輪', async (L, st) => {
  let n = 0;
  for (const g of ['kv:out:swing', 'kv:out:orders', 'put:swing', 'retire']) {
    const x = 414 + n * 10, y = 525 + n * 10, tag = `${g}#${n}`, a = `back-a-00${n}`, b = `back-b-00${n}`;
    if (n) { is(g + '：從退回版重新匯入、啟用', [(await adm(L, 'in')).s, (await L.A('state')).data.swing.positions[0].shares, (await adm(L, 'golive')).s], [200, y - 10, 200]); }
    await L.A('do', edit(await L.A('state'), 'h1', x)); await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: x, rows: [] } }); await adm(L, 'freeze'); const old = L.A('back', { op: a, head: (await L.A('state')).head, now: T0 }, '', { gate: tag }); await L.hold(tag);
    is(g + '：放棄、恢復、改成新的股數', [(await adm(L, 'drop')).s, (await adm(L, 'open')).s, (await L.A('do', edit(await L.A('state'), 'h1', y))).s], [200, 200, 200]); await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: y, rows: [] } }); await adm(L, 'freeze');
    is(g + '：B 退回完成', [(await adm(L, 'back', { op: b })).s, ...await shown(L)], [200, true, [y, 1000, 1000]]); const h = await L.A('ready'); await L.go(tag);
    is(g + '：A 落筆之後，回 run', (await old).code, 'run'); is(g + '：可讀內容、完成狀態、D1 都沒有變', [await L.A('ready'), (await L.A('state')).mode, h.data.orders.at], [h, 'retired', y]); n++;
  }
  is('規則都成立，固定名稱從頭到尾沒寫過', [await sound(L), (await L.A('touched')).list], [[], []]);
});
test('9.17 同一次退回，第一個 Worker 的寫入還在路上，第二個接著做完；之後才落筆', async (L, st) => {
  await L.A('do', edit(st, 'h1', 414)); await adm(L, 'freeze'); const q = { op: 'back-000001', head: (await L.A('state')).head, now: T0 }, a = L.A('back', q, '', { gate: 'kv:out:swing' }); await L.hold('kv:out:swing');
  is('第二個做完', [(await L.B('back', q)).s, ...await shown(L)], [200, true, [414, 1000, 1000]]); const h = await L.A('ready'); await L.go('kv:out:swing'); await a; is('落筆之後一樣', await L.A('ready'), h);
});
test('9.18 退回版被改過、不見：不能用，也不能匯入；D1 讀不到時不拿 KV 猜', async (L, st) => {
  await L.A('do', edit(st, 'h1', 414)); await adm(L, 'freeze'); await adm(L, 'back'); const { out } = await L.A('ready'), k = 'out:swing:' + out.swing, v = await L.kv.get(k);
  await L.kv.put(k, v.replace('414', '999')); is('被改過', [...await shown(L), (await adm(L, 'in')).code], [false, null, 'kv']); await L.kv.delete(k); is('不見了', [...await shown(L), (await adm(L, 'in')).code], [false, null, 'kv']); await L.kv.put(k, v); is('放回來就可以', await shown(L), [true, [414, 1000, 1000]]);
  await L.db.prepare('DROP TRIGGER state_nodel').run(); const r = await L.A('ready'); is('D1 規則不完整：讀不到，不給內容', [r.s, r.code, r.data], [503, 'schema', undefined]);
});
test('9.19 退役之後舊程式寫固定名稱：先不能用，匯入也停下來；確認過差異，內容還是退回版那一份', async (L, st) => {
  await L.A('do', edit(st, 'h1', 414)); await adm(L, 'freeze'); await adm(L, 'back'); const v = await L.kv.get('swing'); await L.kv.put('swing', JSON.stringify(SWING(1))); is('不說可以用', (await L.A('ready')).ready, false); is('不匯入，也找得出來', [(await adm(L, 'in')).code, (await L.A('touched')).list], ['kv', ['swing']]);
  await L.kv.put('swing', v); is('放回去也不會自己消失', [(await adm(L, 'in')).code, (await L.A('ready')).ready], ['kv', false]); is('確認', (await ok(L)).s, 200); is('內容是退回版那一份', await shown(L), [true, [414, 1000, 1000]]); is('可以匯入', (await adm(L, 'in')).s, 200); is('還沒啟用前再匯入一次，也是退回版的內容', [(await adm(L, 'in')).s, (await L.A('state')).data.swing.positions[0].shares], [200, 414]);
});
test('9.20 資料庫也擋：沒有記下退回版的檢查碼不能退役；別的狀態沒有退回版', async (L, st) => {
  is('使用中', await shown(L), [false, null]); await adm(L, 'freeze'); is('停用中', await shown(L), [false, null]); const a = L.A('back', { op: 'back-000001', head: (await L.A('state')).head, now: T0 }, '', { gate: 'retire' }); await L.hold('retire');
  is('直接塞一個空的退役', await op(L, { kind: 'retire', mode: 'retired' }), 'D1P:data'); await L.go('retire'); is('正常的可以', (await a).s, 200);
});

test('9.21 退回中：恢復被擋（單獨一步，給改壞測試用）', async (L, st) => {
  await adm(L, 'freeze'); const a = L.A('back', { op: 'back-000001', head: (await L.A('state')).head, now: T0 }, '', { gate: 'leave' }); await L.hold('leave'); is('恢復被擋，還在退回中', [(await adm(L, 'open')).code, (await L.A('state')).mode], ['leaving', 'leaving']); await L.go('leave'); is('退回照樣做完', [(await a).s, (await L.A('state')).mode], [200, 'retired']);
});
test('9.22 62a-1：只看一輪，舊的 414 在 525 完成之後才落筆', async (L, st) => {
  await L.A('do', edit(st, 'h1', 414)); await adm(L, 'freeze'); const a = L.A('back', { op: 'back-000001', head: (await L.A('state')).head, now: T0 }, '', { gate: 'kv:out:swing' }); await L.hold('kv:out:swing'); await adm(L, 'drop'); await adm(L, 'open'); await L.A('do', edit(await L.A('state'), 'h1', 525)); await adm(L, 'freeze'); await adm(L, 'back');
  is('落筆前', await shown(L), [true, [525, 1000, 1000]]); await L.go('kv:out:swing'); await a; is('落筆後還是 525、還能用', await shown(L), [true, [525, 1000, 1000]]);
});

// ── 10 62a-2、62a-3 ──
const sent = async (L, st) => { await L.A('do', scan(st)); await L.A('sweep', { now: T0 }); }, both = async L => [...await G(L), (await L.A('state')).okNow];
test('10.1 62a-2：送達後刪掉一筆、賣掉到零：當初準時，現在不合格', async (L, st) => {
  await sent(L, st); is('先是合格', await both(L), [true, true, true]); await L.A('do', { kind: 'delete', op: id('web'), head: (await L.A('state')).head, now: T0, req: { id: 'h1' } }); is('刪一筆', [ids(await L.A('state')).length, ...await both(L)], [2, true, false, false]);
  await L.A('do', sell(await L.A('state'), 'h2')); is('剩一筆', [ids(await L.A('state')).length, ...await both(L)], [1, true, false, false]); await L.A('do', sell(await L.A('state'), 'h3')); is('賣到零', [ids(await L.A('state')).length, ...await both(L)], [0, true, false, false]); is('當初的紀錄沒有被改', [(await out(L, K)).status, (await tries(L, K)).map(x => [x.q, x.result])], ['sent', [[1, 'sent']]]);
});
test('10.2 62a-2：改掉再改回來、買進再刪掉：都算動過', async (L, st) => {
  await sent(L, st); await L.A('do', edit(await L.A('state'), 'h1', 1001)); is('改成 1001', await both(L), [true, false, false]); await L.A('do', edit(await L.A('state'), 'h1', 1000)); is('改回 1000，內容一樣也不復活', [(await L.A('state')).data.swing.positions[0].shares, ...await both(L)], [1000, true, false, false]);
  await L.A('do', scan(await L.A('state'), null, { made: T0 })); is('重新掃描：內容合格，但這一版還沒送，舊成績不復活', await both(L), [true, false, true]);
});
test('10.3 62a-2：買進再刪掉，整份又跟掃描時一樣', async (L, st) => {
  await sent(L, st); const op2 = id('web'); await L.A('do', { kind: 'buy', op: op2, head: (await L.A('state')).head, now: T0, req: { code: '9009', price: 10, shares: 1, date: D } }); is('買進', await both(L), [true, false, false]);
  await L.A('do', { kind: 'delete', op: id('web'), head: (await L.A('state')).head, now: T0, req: { id: 'p-' + op2 } }); is('刪掉之後內容相同也不復活', [ids(await L.A('state')).length, ...await both(L)], [3, true, false, false]);
});
test('10.4 62a-2：復原到掃描剛存好的那一版，成績也不復活', async (L, st) => {
  await sent(L, st); const b = clean(await L.A('backup')); await L.A('do', edit(await L.A('state'), 'h1', 5)); await adm(L, 'freeze'); await adm(L, 'restore', { backup: b }); is('復原後', await both(L), [true, false, false]); await adm(L, 'open'); is('恢復後', [(await L.A('state')).data.swing.positions[0].shares, ...await both(L)], [1000, true, false, false]);
  await L.A('do', scan(await L.A('state'), null, { made: T0 })); const b2 = clean(await L.A('backup')); await adm(L, 'freeze'); await adm(L, 'restore', { backup: b2 }); is('持倉一樣的復原也要重新掃描', (await L.A('state')).okNow, false);
});
test('10.5 62a-2：一開始就是合法空倉，掃描送達；之後才買進', async L => {
  const st = await fill(L, SWING(0)); await sent(L, st); is('空倉也算合格', await both(L), [true, true, true]); await L.A('do', { kind: 'buy', op: id('web'), head: (await L.A('state')).head, now: T0, req: { code: '9009', price: 10, shares: 1, date: D } }); is('買進之後', await both(L), [true, false, false]);
}, { empty: true });
test('10.6 62a-2：只是讀取、改掛單表、停用再恢復前後：持倉沒動就不影響', async (L, st) => {
  await sent(L, st); for (let k = 0; k < 3; k++) await L.A('state'); await L.A('backup'); await L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: 2, rows: [{ code: '9001' }] } }); is('還是合格', await both(L), [true, true, true]);
  await adm(L, 'freeze'); await adm(L, 'open'); is('換了輪次：這一則的現在不合格，內容本身仍完整', await both(L), [true, false, true]);
});
test('10.7 62a-2：隔天新的合格掃描送達：新的合格，舊的那天還是不合格', async (L, st) => {
  await sent(L, st); await L.A('do', edit(await L.A('state'), 'h1', 7)); await L.A('do', { ...scan(await L.A('state'), null, { date: day2, made: T1 }), now: T1 }); is('還沒送', await G(L, { id: 'close:' + day2, due: due + 1440 * MIN }), [false, false]); await L.A('sweep', { now: T1 + MIN });
  is('新的', await G(L, { id: 'close:' + day2, due: due + 1440 * MIN }), [true, true]); is('舊的', await G(L), [true, false]);
});
test('10.8 62a-3：掛單缺欄位、格式不對：寫入前就拒絕，什麼都沒變，備份還能做；空的掛單表可以', async (L, st) => {
  await L.A('do', scan(st)); const all = async () => { const o = await snap(L); return [o.state, o.ops.length, o.outbox, o.tries]; }, s = await L.A('state'), was = await all(), put = req => L.A('do', { kind: 'orders', op: id('web'), head: s.head, now: T0, req });
  for (const [n, req] of [['沒有 rows', { at: 1 }], ['rows 是文字', { at: 1, rows: 'x' }], ['rows 是物件', { at: 1, rows: {} }], ['rows 裡有空的', { at: 1, rows: [null] }], ['沒有 at', { rows: [] }], ['at 是文字', { at: 'x', rows: [] }]]) is(n, [(await put(req)).s, (await put(req)).code], [400, 'bad']);
  is('資料、版本、動作、通知都沒變', await all(), was); is('備份還能做', (await L.A('backup')).s, 200); is('空的可以', (await put({ at: 5, rows: [] })).s, 200); is('存進去了，備份也可以', [(await L.A('state')).data.orders, (await L.A('backup')).s], [{ at: 5, rows: [] }, 200]);
});
test('10.9 62a-3：繞過程式直接塞缺欄位的內容，資料庫也擋', async (L, st) => {
  for (const [n, f] of [['少掛單列', d => delete d.orders.rows], ['少持倉', d => delete d.swing.positions], ['少已賣', d => delete d.swing.closed], ['整個空的', d => { delete d.swing; delete d.orders; }]]) { const d = structuredClone(st.data); f(d); is(n, await op(L, { data: JSON.stringify(d) }), 'D1P:shape'); }
  is('沒有變', (await L.A('state')).head, st.head);
});
test('8.16 復原後第一次計算在隔天，算到跌破：分不出新舊，只寫請核對', async (L, st) => {
  const b = clean(await L.A('backup')); await adm(L, 'freeze'); await adm(L, 'restore', { backup: b }); await adm(L, 'open', { now: T1 }); await adm(L, 'settle', { now: T1 }); const s = await L.A('state');
  await L.A('do', { ...scan(s, [row(P(1), { last: 80, stop: 91 }), row(P(2)), row(P(3))], { date: day2, made: T1 }), now: T1 }); await L.A('sweep', { now: T1 + MIN }); const I = await inbox(L); is('復原後第一次算就已經跌破', [I.length, act(I), /請先核對：假股1/.test(I[0] && I[0].text)], [1, 0, true]);
});
test('8.15 復原兩次：第二次又回到有那次修改的備份，重試要說還在', async (L, st) => {
  const b1 = clean(await L.A('backup')), a = edit(st, 'h1', 777); await L.A('do', a); const b2 = clean(await L.A('backup')); await adm(L, 'freeze'); await adm(L, 'restore', { backup: b1 }); is('第一次復原：不在了', (await L.A('do', a)).still, 'gone');
  await adm(L, 'restore', { backup: b2 }); is('第二次復原：又在了', [(await L.A('do', a)).still, (await L.A('state')).data.swing.positions[0].shares], ['later', 777]);
});

// ── 11 64a-1：從開始算、收到、排隊、領到資格，到送出，都認同一個版本 ──
//   第一筆 h1 跌破。在四個不同的時間點插入五種異動，看最後送出的字、狀態和三個分開的合格欄位
const VARY = { 沒有異動: [], '改掉再改回來': [['h1', 777], ['h1', 1000]], 只改不改回: [['h1', 777]], 別筆改掉再改回來: [['h2', 777], ['h2', 1000]], 只改掛單: 'orders' };
const vary = async (L, x) => { if (x === 'orders') return L.A('do', { kind: 'orders', op: id('web'), head: (await L.A('state')).head, now: T0, req: { at: 2, rows: [{ code: '9001' }] } }); for (const [p, n] of x) await L.B('do', edit(await L.A('state'), p, n)); };
const told = async L => { const x = (await inbox(L)).map(x => x.text).join('\n'); return ['假股1', '假股2'].map(n => (new RegExp('要賣：' + n + '|賣 \\d+ 股').test(x) && x.includes(n) ? '賣' : new RegExp('請先核對：' + n).test(x) ? '核對' : '無')); };
const three = async L => [...await G(L), (await L.A('state')).okNow], NOEXIT = 'exit:h1:v';
for (const [i, [n, x]] of Object.entries(VARY).entries()) {
  const mine = i === 1 || i === 2, other = i === 3, fine = !mine && !other, WORD = [mine ? '核對' : '賣', other ? '核對' : '無'];
  test(`11.${1 + i} 先算後收：${n}`, async (L, st) => {
    const sc = broke(st); await vary(L, x); const r = await L.A('do', sc), s = await L.A('state'); is('收下，但只有沒動過的才合格', [r.s, r.good, s.okNow], [200, fine, fine]);
    is('掃描記的是開始算的那一版', s.data.swing.scan.posRev, st.posRev); await L.A('sweep', { now: T0 }); is('送出的字', await told(L), WORD); is('當初／現在／目前內容', await three(L), [fine, fine, fine]);
  });
  test(`11.${6 + i} 先收後送：${n}`, async (L, st) => {
    await L.A('do', broke(st)); await vary(L, x); await L.A('sweep', { now: T0 }); is('送出的字', await told(L), WORD); is('當初／現在／目前內容', await three(L), [fine, fine, fine]); is('狀態', (await out(L, K)).status, 'sent');
  });
  test(`11.${11 + i} 盤中提醒先排隊：${n}`, async (L, st) => {
    await L.A('notify', note(st, NOEXIT, 'h1')); await vary(L, x); await L.A('sweep', { now: T0 }); is('改過的作廢，沒動的照送', [(await out(L, NOEXIT)).status, (await inbox(L)).length, (await told(L))[0]], mine ? ['void', 0, '無'] : ['sent', 1, '賣']);
  });
  test(`11.${16 + i} 盤中提醒先算後排：${n}`, async (L, st) => {
    const q = note(st, NOEXIT, 'h1'); await vary(L, x); await L.A('notify', q); await L.A('sweep', { now: T0 }); is('改過的作廢，沒動的照送', [(await out(L, NOEXIT)).status, (await inbox(L)).length, (await told(L))[0]], mine ? ['void', 0, '無'] : ['sent', 1, '賣']);
  });
  test(`11.${21 + i} 收盤整理領到資格之後、送出之前：${n}`, async (L, st) => {
    await L.A('do', broke(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); is('先領到資格', (await out(L, K)).status, 'sending'); await vary(L, x); await L.go('claimed');
    is('有異動就不送那份舊的字', [(await a).log[0][1], (await inbox(L)).length], i ? ['failed', 0] : ['sent', 1]); await L.A('sweep', { now: T0 + MIN }); is('下一輪照現在的內容', [(await inbox(L)).length, ...await told(L)], [1, ...WORD]); is('當初／現在／目前內容', await three(L), [fine, fine, fine]);
  });
  test(`11.${26 + i} 盤中提醒領到資格之後、送出之前：${n}`, async (L, st) => {
    await L.A('notify', note(st, NOEXIT, 'h1')); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); is('先領到資格', (await out(L, NOEXIT)).status, 'sending'); await vary(L, x); await L.go('claimed');
    is('有異動就不送那份舊的字', [(await a).log[0][1], (await inbox(L)).length], i ? ['failed', 0] : ['sent', 1]); await L.A('sweep', { now: T0 + MIN }); is('下一輪：改過的作廢，沒動的照送', [(await out(L, NOEXIT)).status, (await inbox(L)).length], mine ? ['void', 0] : ['sent', 1]);
  });
}
test('11.31 舊掃描作廢之後，照新的持倉重新算：正常叫賣、合格', async (L, st) => {
  const old = broke(st); await vary(L, VARY['改掉再改回來']); await L.A('do', old); is('舊的不合格', (await L.A('state')).okNow, false); const s = await L.A('state'); await L.A('do', { ...broke(s), req: { ...broke(s).req, made: T0 } }); await L.A('sweep', { now: T0 }); is('新的照送', await told(L), ['賣', '無']); is('三個都合格', await three(L), [true, true, true]);
});
test('11.32 平台已經收下，回應還沒回來時持倉改掉又改回來：當初成立，現在不成立', async (L, st) => {
  await L.A('do', broke(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'accepted' }); await L.hold('accepted'); await vary(L, VARY['改掉再改回來']); await L.go('accepted'); is('照實記已送', (await a).log[0][1], 'sent'); is('當初／現在／目前內容', await three(L), [true, false, false]); await L.A('sweep', { now: T0 + 10 * MIN }); is('不重送', (await inbox(L)).length, 1);
});
test('11.33 掃描沒有帶開始算時的版本：不收', async (L, st) => { const sc = scan(st); delete sc.req.posRev; is('擋', (await L.A('do', sc)).code, 'bad'); is('帶一個還沒發生的版本：不合格', (await L.A('do', scan(st, null, { posRev: st.posRev + 5 }))).good, false); });
test('11.34 停用、恢復之後，每一筆的版本不變；復原之後全部換新', async (L, st) => {
  const v = async () => (await L.A('state')).data.swing.positions.map(p => p.v), a = await v(); await adm(L, 'freeze'); await adm(L, 'open'); is('不變', await v(), a); await L.A('do', edit(await L.A('state'), 'h2', 5)); const s = await L.A('state'); is('只有改過的那筆換', await v(), [a[0], s.rev, a[2]]);
  const b = clean(await L.A('backup')); await adm(L, 'freeze'); await adm(L, 'restore', { backup: b }); const z = await L.A('state'); is('復原後全部換', await v(), [z.rev, z.rev, z.rev]);
});

test('11.35 開始算之後買進又刪掉，每一筆都沒變：整份還是不合格', async (L, st) => {
  const sc = broke(st), b = id('web'); await L.A('do', { kind: 'buy', op: b, head: st.head, now: T0, req: { code: '9009', price: 10, shares: 1, date: D } }); await L.A('do', { kind: 'delete', op: id('web'), head: (await L.A('state')).head, now: T0, req: { id: 'p-' + b } }); is('不合格', [(await L.A('do', sc)).good, (await L.A('state')).okNow], [false, false]);
});
test('11.36 領到資格之後資料庫讀不到：不送', async (L, st) => {
  await L.A('notify', note(st, NOEXIT, 'h1')); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await L.db.prepare('DROP TRIGGER state_nodel').run(); await L.go('claimed'); await a; is('讀不到：沒送', (await inbox(L)).length, 0);
});
test('11.37 領到資格之後才停用：不送', async (L, st) => {
  await L.A('notify', note(st, NOEXIT, 'h1')); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await adm(L, 'freeze'); await L.go('claimed'); await a; is('停用：沒送', (await inbox(L)).length, 0);
});

// ── 12 64a-2：固定名稱（舊系統在用的）停寫的證明、發現分歧就不准切換 ──
const put = (L, n) => { const s = SWING(3); s.positions[0].shares = n; return L.kv.put('swing', JSON.stringify(s)); };
const again = async (L, st) => { await L.A('do', edit(st, 'h1', 440)); await adm(L, 'freeze'); await adm(L, 'back'); await adm(L, 'in'); };
const mode = async L => (await L.A('state')).mode, alarm = async L => { const a = (await L.A('state')).fence.alarm; return a && a.list; };
for (const [i, p] of ['golive', 'open'].entries()) test(`12.${1 + i} 從退回版重新匯入 440 之後，舊程式把固定名稱寫成 880：${p} 不能啟用`, async (L, st) => {
  await again(L, st); await put(L, 880); const r = await adm(L, p); is('擋下，列出哪一個，一刻都沒有啟用過', [r.code, r.list, !!r.did, await mode(L)], ['kv', ['swing'], false, 'frozen']); is('分歧記在資料庫裡', await alarm(L), ['swing']); await put(L, 1000); is('改回來也不會自己消失', [(await adm(L, p)).code, await mode(L)], ['kv', 'frozen']);
});
test('12.3 退役前最後一步，固定名稱被寫成 880：不退役', async (L, st) => {
  await L.A('do', edit(st, 'h1', 440)); await adm(L, 'freeze'); const a = adm(L, 'back', { op: 'back-000001' }, { gate: 'retire' }); await L.hold('retire'); await put(L, 880); await L.go('retire'); const r = await a; is('擋下', [r.code, r.list, await mode(L), (await L.A('ready')).ready], ['kv', ['swing'], 'leaving', false]); is('同一個動作再做也一樣', (await L.A('back', { op: 'back-000001', now: T0 })).code, 'kv'); await adm(L, 'drop'); is('放棄之後還是不能啟用', [(await adm(L, 'open')).code, await mode(L)], ['kv', 'frozen']);
});
test('12.4 核對完、正要存「退役」的那一瞬間被寫：立刻發現，不說可以用', async (L, st) => {
  await L.A('do', edit(st, 'h1', 440)); await adm(L, 'freeze'); const a = adm(L, 'back', {}, { gate: 'write' }); await L.hold('write'); await put(L, 880); await L.go('write'); const r = await a; is('說清楚：已退役，但有分歧', [r.code, r.did, r.list, await mode(L)], ['kv', true, ['swing'], 'retired']); const v = await L.A('ready'); is('不能用，列出差異', [v.ready, v.diverged && v.diverged.list], [false, ['swing']]); is('不能匯入', (await adm(L, 'in')).code, 'kv');
  await ok(L); is('確認之後，內容是退回版的 440，不是 880', await shown(L), [true, [440, 1000, 1000]]);
});
test('12.5 核對完、正要存「啟用」的那一瞬間被寫：存好馬上發現，重新停用', async (L, st) => {
  await again(L, st); const a = adm(L, 'golive', {}, { gate: 'write' }); await L.hold('write'); await put(L, 880); await L.go('write'); const r = await a; is('停用、記下分歧', [r.code, r.did, await mode(L), await alarm(L)], ['kv', true, 'frozen', ['swing']]);
});
test('12.6 啟用存好、還沒核對就中斷：用同一個動作重試，會補核對', async (L, st) => {
  await again(L, st); const s = await L.A('state'), q = { op: 'golive-00009', head: s.head, sum: s.sum, now: T0 }, a = L.A('open', q, '', { gate: 'opened' }); await L.hold('opened'); await put(L, 880); is('重試：發現、停用', [(await L.B('open', q)).code, await mode(L)], ['kv', 'frozen']); await L.go('opened'); await a; is('原來那一個晚到，還是停用', await mode(L), 'frozen');
});
test('12.7 使用中發現分歧：D1 照常，但停用之後不能再恢復，也不能退回', async (L, st) => {
  await put(L, 880); is('找得出來', (await L.A('touched')).list, ['swing']); await put(L, 1000); is('使用中照常', (await L.A('do', edit(st, 'h2', 5))).s, 200); await adm(L, 'freeze'); is('恢復、退回', [(await adm(L, 'open')).code, (await adm(L, 'back')).code, await mode(L)], ['kv', 'kv', 'frozen']); is('確認過才行', [(await ok(L)).s, (await adm(L, 'open')).s, await mode(L)], [200, 200, 'live']);
});
test('12.8 確認要帶看過的那一份：之後又變了就不算', async (L, st) => {
  await put(L, 880); const sum = (await L.A('touched')).sum; await put(L, 881); is('不算', [(await L.A('seen', { sum })).code, await alarm(L)], ['data', ['swing']]); is('重新看過才行', [(await ok(L)).s, await alarm(L), (await L.A('state')).fence.seen], [200, null, 1]); is('持倉沒有被自動合併', (await L.A('state')).head, st.head);
});
test('12.9 舊的寫入還在路上：關上登記也不能匯入，等它寫完才行，搬的是最後那一版', async L => {
  await L.kv.put('orders', ORD); await L.A('install', {}); const s = SWING(3); await L.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(s) }); s.positions[0].shares = 880; is('沒關登記不能匯入', (await adm(L, 'in')).code, 'pens');
  const a = L.A('put', { id: 'pen-2', name: 'swing', text: JSON.stringify(s) }, '', { gate: 'kv:swing' }); await L.hold('kv:swing'); is('列出還在路上的', (await L.A('close', {})).open.map(x => x.id), ['pen-2']); is('匯入、直接對資料庫塞都不行', [(await adm(L, 'in')).s !== 200, (await L.A('state')).rev], [true, 0]);
  is('關上之後不能再寫', (await L.A('put', { id: 'pen-3', name: 'swing', text: '{}' })).code, 'closed'); await L.go('kv:swing'); is('寫完', (await a).s, 200); is('可以匯入、啟用', [(await adm(L, 'in')).s, (await adm(L, 'golive')).s, (await L.A('state')).data.swing.positions[0].shares], [200, 200, 880]);
}, { empty: true });
test('12.10 寫入沒有下文（程式中斷）：證明不了，就一直不能匯入', async L => {
  await L.kv.put('orders', ORD); await L.kv.put('swing', JSON.stringify(SWING(3))); await L.A('install', {}); await raw(L, `INSERT INTO pens (id, name, hash, at) VALUES ('p', 'orders', ?, 1)`, await sha(ORD)); await L.A('close', {}); is('擋', [(await adm(L, 'in')).code, (await L.A('state')).rev], ['pens', 0]); is('不能刪、不能改成別的', [await raw(L, 'DELETE FROM pens'), await raw(L, `UPDATE pens SET hash = 'x'`)], ['D1P:keep', 'D1P:keep']);
}, { empty: true });
test('12.11 匯入讀到的不是登記過的最後一版：不搬', async L => {
  await L.kv.put('orders', ORD); await L.A('install', {}); await L.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(SWING(3)) }); await L.A('close', {}); await L.kv.put('swing', JSON.stringify(SWING(2))); is('擋', [(await adm(L, 'in')).code, (await L.A('state')).rev], ['kv', 0]);
}, { empty: true });
test('12.13 匯入之後固定名稱又變，還沒有人發現就直接重新匯入：不能悄悄帶過去', async L => {
  await setup(L); const h = (await L.A('state')).head; await put(L, 880); is('擋下、記成分歧', [(await adm(L, 'in')).code, (await L.A('state')).head === h, await alarm(L)], ['kv', true, ['swing']]);
}, { empty: true });
test('12.12 資料庫自己也擋（不靠程式）', async (L, st) => {
  await adm(L, 'freeze'); const F = JSON.stringify(JSON.parse((await L.db.prepare('SELECT fixed FROM fence').first('fixed')))); is('沒帶核對結果的恢復', await op(L, { kind: 'open' }), 'D1P:fixed'); is('帶錯的', await op(L, { kind: 'open', res: '{"fixed":{"swing":"x"}}' }), 'D1P:fixed');
  is('重新打開登記', await raw(L, 'UPDATE fence SET closed = 0'), 'D1P:keep'); is('刪掉', await raw(L, 'DELETE FROM fence'), 'D1P:keep'); is('偷換確認過的樣子', await raw(L, `UPDATE fence SET fixed = '{}'`), 'D1P:keep'); is('塞一個欄位不齊的分歧', await raw(L, `UPDATE fence SET alarm = '{"list":["swing"]}'`), 'D1P:keep'); await put(L, 880); await L.A('touched'); is('有分歧', await op(L, { kind: 'open', res: `{"fixed":${F}}` }), 'D1P:alarm'); is('沒留紀錄就擦掉分歧', await raw(L, 'UPDATE fence SET alarm = NULL'), 'D1P:keep');
});

test('11.38 送出前發現改過、這一輪沒送：到下一次的時間之前不會提早送', async (L, st) => {
  await L.A('notify', note(st, NOEXIT, 'h1')); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await vary(L, VARY['別筆改掉再改回來']); await L.go('claimed'); await a; const at = (await out(L, NOEXIT)).at;
  await L.A('sweep', { now: at + GAP - 10000 }); is('還差 10 秒：不送', [(await out(L, NOEXIT)).status, (await inbox(L)).length], ['failed', 0]); await L.A('sweep', { now: at + GAP }); is('時間到：送一則', [(await out(L, NOEXIT)).status, (await inbox(L)).length], ['sent', 1]);
});

// ── 13 66a-1：替換整列（INSERT OR REPLACE 等）也不能解除保護。全部直接對資料庫下手，不經過程式 ──
const fence = L => L.db.prepare('SELECT * FROM fence').all().then(r => r.results), pens = L => L.db.prepare('SELECT * FROM pens ORDER BY n').all().then(r => r.results), all13 = async (L, Q) => { const r = []; for (const [n, q] of Q) r.push([n, await raw(L, q)]); return r; }, same13 = (Q, w) => Q.map(([n]) => [n, w]);
const FENCE = [['替換成沒關', `INSERT OR REPLACE INTO fence (one, closed) VALUES (1, 0)`], ['REPLACE 寫法', `REPLACE INTO fence (one, closed) VALUES (1, 0)`], ['替換但仍然關著，只洗掉紀錄', `INSERT OR REPLACE INTO fence (one, closed, closedAt, fixed) SELECT one, closed, closedAt, fixed FROM fence`], ['新增時撞到就改', `INSERT INTO fence (one, closed) VALUES (1, 0) ON CONFLICT (one) DO UPDATE SET closed = 0`], ['一般新增', `INSERT INTO fence (one, closed) VALUES (1, 0)`], ['撞到就略過', `INSERT OR IGNORE INTO fence (one, closed) VALUES (1, 0)`], ['更新並替換', `UPDATE OR REPLACE fence SET closed = 0`], ['先刪再放', `DELETE FROM fence`], ['改掉關閉的時間', `UPDATE fence SET closedAt = 1`], ['竄改確認紀錄，筆數不變', `UPDATE fence SET seen = '[{"at":1}]'`], ['清空確認紀錄', `UPDATE fence SET seen = '[]'`], ['多塞一筆確認紀錄', `UPDATE fence SET seen = '[1,2]'`]];
test('13.1 停寫的那一列：換、改、刪、洗掉紀錄都不行，關閉狀態、摘要、分歧、確認歷史原封不動', async (L, st) => {
  await adm(L, 'freeze'); await put(L, 880); await ok(L); await put(L, 881); await L.A('touched'); const was = await fence(L); is('有確認過一次，也有新的分歧', [was[0].closed, JSON.parse(was[0].seen).length, !!was[0].alarm], [1, 1, true]);
  is('全部擋下', await all13(L, FENCE), same13(FENCE, 'D1P:keep')); is('一個字都沒變', await fence(L), was); is('還是不能登記新的寫入', (await L.A('put', { id: 'pen-9', name: 'swing', text: '{}' })).code, 'closed');
  await raw(L, `UPDATE fence SET alarm = NULL, fixed = '{}', seen = json_insert(seen, '$[#]', json('{"now":{"swing":"x"}}'))`); is('確認紀錄跟新的摘要對不起來：不收', await fence(L), was);
});
// 固定 swing 是 1,000，登記 880 之後停在 KV 落筆之前
const inflight = async L => { const s = SWING(3); await L.kv.put('orders', ORD); await L.kv.put('swing', JSON.stringify(s)); await L.A('install', { now: T0 }); s.positions[0].shares = 880; const a = L.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(s), now: T0 }, '', { gate: 'kv:swing' }); await L.hold('kv:swing'); return { a }; };
const PENS = h => [['同編號，換名稱、摘要，自帶完成', `INSERT OR REPLACE INTO pens (id, name, hash, at, doneAt) VALUES ('pen-1', 'orders', '${h}', 1, 2)`], ['同編號、沒帶完成', `INSERT OR REPLACE INTO pens (id, name, hash, at) VALUES ('pen-1', 'orders', '${h}', 1)`], ['同流水號，換編號', `INSERT OR REPLACE INTO pens (n, id, name, hash, at) VALUES (1, 'pen-x', 'orders', '${h}', 1)`], ['REPLACE 寫法', `REPLACE INTO pens (n, id, name, hash, at) VALUES (1, 'pen-1', 'orders', '${h}', 1)`], ['撞到就改', `INSERT INTO pens (id, name, hash, at) VALUES ('pen-1', 'orders', '${h}', 1) ON CONFLICT (id) DO UPDATE SET doneAt = 2`], ['撞到就略過', `INSERT OR IGNORE INTO pens (id, name, hash, at) VALUES ('pen-1', 'orders', '${h}', 1)`]];
const EDIT = h => [['更新並替換編號', `UPDATE OR REPLACE pens SET id = 'pen-x'`], ['更新流水號', `UPDATE OR REPLACE pens SET n = 9`], ['改名稱、摘要', `UPDATE pens SET name = 'orders', hash = '${h}'`], ['只填完成時間', `UPDATE pens SET doneAt = 9999999999999`], ['讀回的摘要不對', `UPDATE pens SET doneAt = 9999999999999, got = '${h}'`], ['完成比登記還早', `UPDATE pens SET doneAt = 1, got = hash`], ['刪掉', `DELETE FROM pens`], ['另開一筆、自帶完成', `INSERT INTO pens (id, name, hash, at, doneAt, got) VALUES ('pen-2', 'orders', '${h}', 1, 2, '${h}')`]];
for (const [i, first] of [false, true].entries()) test(`13.${2 + i} 880 還在路上，${first ? '關上登記之後' : '關上登記之前'}，用各種寫法換掉那一筆：在途仍是 1，不能匯入、啟用`, async L => {
  const { a } = await inflight(L); if (first) await L.A('close', { now: T0 }); const h = await sha(ORD), was = await pens(L), P0 = PENS(h), E = EDIT(h);
  is('換掉：全部擋下', await all13(L, P0), same13(P0, 'D1P:dup')); is('改、提前完成、刪、自帶完成：全部擋下', await all13(L, E), same13(E, 'D1P:keep')); is('那一筆一個字都沒變', await pens(L), was);
  is('在途還是 1', (await L.A('close', { now: T0 })).open.map(x => x.id), ['pen-1']); is('匯入、啟用都不行，還是空的', [(await adm(L, 'in')).s, (await adm(L, 'golive')).s, (await L.A('state')).rev, (await L.A('state')).mode], [409, 409, 0, 'frozen']);
  await L.go('kv:swing'); is('舊的寫完，原來那個要求正常回來', (await a).s, 200); is('在途 0', (await L.A('close', { now: T0 })).open, []); is('匯入、啟用，D1 是 880', [(await adm(L, 'in')).s, (await adm(L, 'golive')).s, (await L.A('state')).data.swing.positions[0].shares], [200, 200, 880]);
}, { empty: true });
test('13.4 一般的登記和重送', async L => {
  await L.kv.put('orders', ORD); await L.A('install', { now: T0 }); const t = JSON.stringify(SWING(3)), q = { id: 'pen-1', name: 'swing', text: t, now: T0 }; is('正常寫', (await L.A('put', q)).s, 200); const was = await pens(L); is('讀回的摘要跟登記的一樣', was[0].got, was[0].hash);
  is('同編號、同內容再送：做過了', [(await L.A('put', q)).again, await pens(L)], [true, was]); is('同編號、換內容或換名稱', [(await L.A('put', { ...q, text: '{}' })).code, (await L.A('put', { ...q, name: 'orders' })).code, await L.kv.get('swing')], ['reused', 'reused', t]); is('換編號就是新的一筆', [(await L.A('put', { ...q, id: 'pen-2' })).s, (await pens(L)).length], [200, 2]);
}, { empty: true });
test('13.5 還在路上時重送同一個、或另開一個：都不准再寫，免得兩個都晚到', async L => {
  const { a } = await inflight(L); const s = SWING(3); s.positions[0].shares = 880; const t = JSON.stringify(s); is('都擋', [(await L.B('put', { id: 'pen-1', name: 'swing', text: t, now: T0 })).code, (await L.B('put', { id: 'pen-2', name: 'swing', text: t, now: T0 })).code, (await pens(L)).length], ['busy', 'busy', 1]); await L.go('kv:swing'); is('原來的照常完成', (await a).s, 200);
}, { empty: true });
test('13.6 寫完讀回來不是同一份：不註銷，不能匯入', async L => {
  await L.kv.put('orders', ORD); await L.A('install', { now: T0 }); const a = L.A('put', { id: 'pen-1', name: 'swing', text: JSON.stringify(SWING(3)), now: T0 }, '', { gate: 'put-done' }); await L.hold('put-done'); await L.kv.put('swing', JSON.stringify(SWING(2))); await L.go('put-done'); is('說不確定，掛著', [(await a).code, (await L.A('close', { now: T0 })).open.length], ['unknown', 1]); is('不能匯入', [(await adm(L, 'in')).s, (await L.A('state')).rev], [409, 0]);
}, { empty: true });
const N13 = `id, kind, need, day, run, rev, made, until, status`;
test('13.7 通知和送出紀錄：已經送過的不能用替換變回還沒送', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }); const o = await snap(L), Q = [['替換', `INSERT OR REPLACE INTO outbox (${N13}) SELECT id, kind, need, day, run, (SELECT rev FROM state), made, until, 'wait' FROM outbox`], ['撞到就改', `INSERT INTO outbox (${N13}) SELECT id, kind, need, day, run, (SELECT rev FROM state), made, until, 'wait' FROM outbox WHERE true ON CONFLICT (id) DO UPDATE SET status = 'wait'`], ['直接塞一則已送', `INSERT INTO outbox (${N13}) SELECT 'x', kind, need, day, run, (SELECT rev FROM state), made, until, 'sent' FROM outbox`], ['改編號', `UPDATE OR REPLACE outbox SET id = 'y'`], ['替換送出紀錄', `INSERT OR REPLACE INTO tries (owner, id, run, rev, extra, at) SELECT owner, id, run, rev, extra, at FROM tries`], ['改掉送出結果', `UPDATE tries SET result = 'failed'`], ['刪掉通知', `DELETE FROM outbox`], ['刪掉送出紀錄', `DELETE FROM tries`], ['塞一筆自帶結果的送出紀錄', `INSERT INTO tries (owner, id, run, rev, extra, at, result, doneAt) SELECT 'z', id, run, rev, extra, at, 'sent', 1 FROM tries`]];
  is('全部擋下', await all13(L, Q), same13(Q, 'D1P:keep')); is('用隱藏的列號替換：沒有列號可以用', /no column named rowid/.test(await raw(L, `INSERT OR REPLACE INTO outbox (rowid, ${N13}) VALUES (1, 'q', 'exit', '{}', '2026-12-22', 1, 1, 1, 1, 'wait')`))); await L.A('sweep', { now: T0 + 5 * MIN }); is('沒變，也沒有再送', [canon(await snap(L)) === canon(o), (await inbox(L)).length], [true, 1]);
});
test('13.8 主要紀錄和動作紀錄：替換也不行', async (L, st) => {
  await L.A('do', edit(st, 'h1', 5)); const o = await snap(L), s = o.state[0], K = Object.keys(s).join(','), z = o.ops.at(-1), V = Object.keys(z).join(',');
  is('換掉主要紀錄', await raw(L, `INSERT OR REPLACE INTO state (${K}) SELECT ${K} FROM state`), 'D1P:direct'); is('換掉最後一個動作（同編號）', await raw(L, `INSERT OR REPLACE INTO ops (${V}) SELECT ${V} FROM ops WHERE rev = ${z.rev}`), 'D1P:dup'); is('換掉最後一個動作（換編號）', await op(L, { rev: z.rev, base: z.base, baseOp: z.baseOp }, 'OR REPLACE'), 'D1P:stale'); is('都沒變', canon(await snap(L)) === canon(o), true);
});
test('13.9 復原、清理之後，停寫的證明還在；在新資料庫重建時照原樣帶過去，也只能放一次', async (L, st) => {
  const f = await fence(L), b = clean(await L.A('backup')); await L.A('do', edit(st, 'h1', 5)); await adm(L, 'freeze'); is('復原', (await adm(L, 'restore', { backup: b })).s, 200); await L.A('prune', { now: T0 + 100 * 1440 * MIN }); is('沒變', await fence(L), f);
  const M = await lab({ patch }); try { await sameKv(L, M); await M.A('install', { empty: true }); is('重建', (await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 })).s, 200); is('帶過去了', await fence(M), f); const F = FENCE.filter(([n]) => n !== '清空確認紀錄'); is('不能再換（本來就沒有確認紀錄，清空那一種不適用）', await all13(M, F), same13(F, 'D1P:keep')); is('再重建一次不行', [(await M.A('rebuild', { backup: b, op: 'rebuild-0002', confirm: b.sum, now: T0 })).s !== 200, await fence(M)], [true, f]); } finally { await M.end(); }
});

test('13.10 清理：60 天內的不刪，更舊的才刪', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }); const n = async () => { const o = await snap(L); return [o.outbox.length, o.tries.length]; }, late = T0 + 61 * 1440 * MIN; await L.A('prune', { now: late }); is('資料庫最後一次存檔還是當天：不刪', await n(), [1, 1]);
  await L.A('do', { ...edit(await L.A('state'), 'h1', 5), now: T0 + 59 * 1440 * MIN }); await L.A('prune', { now: T0 + 59 * 1440 * MIN }); is('59 天：不刪', await n(), [1, 1]); await L.A('do', { ...edit(await L.A('state'), 'h1', 6), now: late }); await L.A('prune', { now: late }); is('61 天：刪掉', await n(), [0, 0]);
});

// ── 14 ── 68a-1、68a-2：直接對假資料庫下手，「缺了什麼」也要擋，不是只擋「換掉什麼」
// 一筆合法的確認長這樣。每個反例只壞一個地方
const LEGAL = `json_object('at', json_extract(alarm, '$.at') + 1, 'list', json_extract(alarm, '$.list'), 'was', json_extract(alarm, '$.was'), 'now', json_extract(alarm, '$.now'))`, NOWFIX = `json_extract(alarm, '$.now')`;
// 試著做、然後整筆退回：擋不擋得下看得到，但不會因為前一個沒擋住就影響下一個
const dry = async (L, ...Q) => { try { await L.db.batch([...Q, `SELECT json('退回')`].map(q => L.db.prepare(q))); return 'ok'; } catch (e) { return (e.message.match(/D1P:\w+/) || [/malformed JSON/.test(e.message) ? 'ok' : /constraint/i.test(e.message) ? '限制' : e.message])[0]; } };
const clear = (one, fixed = NOWFIX, seen = `json_insert(seen, '$[#]', json(${one}))`) => `UPDATE fence SET alarm = NULL, fixed = ${fixed}, seen = ${seen}`;
const CLEAR = [['空物件（68a 的原句）', clear(`'{}'`)], ['空值', clear(`'null'`)], ['空陣列', clear(`'[]'`)], ['文字', clear(`'"x"'`)], ['數字', clear(`'1'`)],
  ...['now', 'was', 'list', 'at'].map(k => [`缺 ${k}`, clear(`json_remove(${LEGAL}, '$.${k}')`)]), ...['now', 'was', 'list', 'at'].map(k => [`${k} 是空值`, clear(`json_set(${LEGAL}, '$.${k}', json('null'))`)]),
  ['now 是別的摘要', clear(`json_set(${LEGAL}, '$.now.swing', '${'ab'.repeat(32)}')`)], ['now 和 fixed 一起換成別的', clear(`json_set(${LEGAL}, '$.now', json('{"swing":"x"}'))`, `'{"swing":"x"}'`)], ['was 是別的摘要', clear(`json_set(${LEGAL}, '$.was.swing', '${'ab'.repeat(32)}')`)], ['list 是別的名稱', clear(`json_set(${LEGAL}, '$.list', json('["orders"]'))`)], ['list 是空的', clear(`json_set(${LEGAL}, '$.list', json('[]'))`)],
  ['時間是文字', clear(`json_set(${LEGAL}, '$.at', 'x')`)], ['時間比分歧還早', clear(`json_set(${LEGAL}, '$.at', 1)`)], ['多一個欄位', clear(`json_set(${LEGAL}, '$.more', 1)`)],
  ['沒有加紀錄', `UPDATE fence SET alarm = NULL`], ['沒有加紀錄，只換掉 fixed', `UPDATE fence SET alarm = NULL, fixed = ${NOWFIX}`], ['加了紀錄，沒換 fixed', clear(LEGAL, 'fixed')], ['fixed 變成空值', clear(LEGAL, 'NULL')], ['一次加兩筆', clear('', NOWFIX, `json_insert(json_insert(seen, '$[#]', json(${LEGAL})), '$[#]', json(${LEGAL}))`)], ['紀錄整個換成物件', clear('', NOWFIX, `'{}'`)], ['紀錄整個清空', clear('', NOWFIX, `'[]'`)],
  ['沒有清掉分歧，先加紀錄', `UPDATE fence SET seen = json_insert(seen, '$[#]', json(${LEGAL}))`]];
const PAST = [['改掉以前那一筆的時間', clear('', NOWFIX, `json_insert(json_set(seen, '$[0].at', 1), '$[#]', json(${LEGAL}))`)], ['拿掉以前那一筆', clear('', NOWFIX, `json_array(json(${LEGAL}))`)], ['加在最前面', clear('', NOWFIX, `json_array(json(${LEGAL}), json_extract(seen, '$[0]'))`)]];
// 分歧本身也不能被換成別的樣子，不然下一步就能照假的分歧確認
const ALARM = [['空物件', `'{}'`], ['空陣列', `'[]'`], ['缺 now', `json_remove(alarm, '$.now')`], ['缺 was', `json_remove(alarm, '$.was')`], ['缺 at', `json_remove(alarm, '$.at')`], ['now 是空物件', `json_set(alarm, '$.now', json('{}'))`], ['now 的摘要不是文字', `json_set(alarm, '$.now.swing', 1)`], ['was 不是確認過的樣子', `json_set(alarm, '$.was.swing', '${'ab'.repeat(32)}')`], ['拿掉變過的名稱', `json_set(alarm, '$.list', json('["orders"]'))`], ['list 是空的', `json_set(alarm, '$.list', json('[]'))`], ['list 有不認得的名稱', `json_insert(alarm, '$.list[#]', 'x')`], ['掛單也變了卻沒列出來', `json_set(alarm, '$.now.orders', '${'ab'.repeat(32)}')`], ['說成變回原本的，順便拿掉變過的名稱', `json_set(alarm, '$.now', json(json_extract(alarm, '$.was')), '$.list', json('["orders"]'))`]].map(([n, x]) => [n, `UPDATE fence SET alarm = ${x}`]);
const shares = async L => [(await L.A('state')).data.swing.positions[0].shares, (await L.kv.get('swing', 'json')).positions[0].shares];
for (const [i, again] of [false, true].entries()) test(`14.${1 + i} 固定 KV 變 880，用不合格的確認紀錄清掉分歧${again ? '（之前有過一筆合法的確認）' : ''}：全部擋下`, async (L, st) => {
  await adm(L, 'freeze'); if (again) { await put(L, 870); await ok(L); } await put(L, 880); is('列出分歧', (await L.A('touched')).list, ['swing']); const was = await fence(L);
  for (const [n, q] of [...CLEAR, ...(again ? PAST : [])]) is(`清掉分歧：${n}`, await dry(L, q), 'D1P:keep'); for (const [n, q] of ALARM) is(`換掉分歧：${n}`, await dry(L, q), 'D1P:keep');
  is('分歧、摘要、歷史一個字都沒變', await fence(L), was); is('還是查得到，不能啟用', [(await L.A('touched')).list, (await adm(L, 'golive')).code, (await L.A('state')).mode, await shares(L)], [['swing'], 'kv', 'frozen', [1000, 880]]);
  is('合法的一筆：收', await raw(L, clear(LEGAL)), 'ok'); const F = (await fence(L))[0]; is('分歧清掉，歷史多一筆', [F.alarm, JSON.parse(F.seen).length, (await L.A('touched')).list], [null, again ? 2 : 1, []]); is('沒有分歧時不能再加、再改', [await raw(L, `UPDATE fence SET seen = json_insert(seen, '$[#]', json('{}'))`), await raw(L, `UPDATE fence SET seen = '[]'`), await raw(L, `UPDATE fence SET fixed = '{}'`)], ['D1P:keep', 'D1P:keep', 'D1P:keep']);
});
test('14.3 正常的確認：看到之後又變要重看，變回原本的也要確認，確認後才能啟用', async L => {
  await adm(L, 'freeze'); is('匯入沒帶核對過的固定內容', await op(L, { kind: 'import', mode: 'frozen' }), 'D1P:fixed'); is('匯入帶的固定內容跟確認過的不同', await op(L, { kind: 'import', mode: 'frozen', res: JSON.stringify({ fixed: { swing: 'ab'.repeat(32), orders: 'cd'.repeat(32), runs: null, runsOff: null } }) }), 'D1P:fixed'); await put(L, 880); const a = await L.A('touched'); await put(L, 870); is('看過之後又變：不收', (await L.A('seen', { sum: a.sum })).code, 'data'); const b = await L.A('touched'); is('分歧更新成新的樣子，原本的不變', [b.was.swing === a.was.swing, b.now.swing !== a.now.swing], [true, true]);
  await put(L, 1000); const c = await L.A('touched'); is('變回原本的，仍然列出來', [c.list, c.was.swing === c.now.swing], [['swing'], true]); is('不能啟用', (await adm(L, 'golive')).code, 'kv'); is('確認', (await L.A('seen', { sum: c.sum })).s, 200); is('可以啟用', [(await adm(L, 'golive')).s, await shares(L)], [200, [1000, 1000]]);
});
test('14.4 帶著確認紀錄重建：合法的照原樣帶過去，不合格的不收', async L => {
  await adm(L, 'freeze'); for (const n of [880, 870]) { await put(L, n); await ok(L); } const f = await fence(L), b = clean(await L.A('backup')), M = await lab({ patch });
  try {
    await sameKv(L, M); await M.A('install', { empty: true }); const S = JSON.parse(f[0].seen), bad = { 空物件: [...S, {}], 空值: [...S, null], 缺一筆: [S[1], S[0]], '最後一筆不是現在的樣子': [S[0]], '缺 at': [S[0], { ...S[1], at: undefined }], 兩筆接不起來: [{ ...S[0], now: S[0].was }, S[1]], 不是陣列: {} };
    const K = Object.keys(f[0]), ins = seen => M.db.prepare(`INSERT INTO fence (${K}) VALUES (${K.map(() => '?')})`).bind(...K.map(k => (k === 'seen' ? seen : f[0][k]))).run().then(() => 'ok', e => (/D1P:\w+/.exec(e.message) || ['限制'])[0]);
    for (const [n, x] of Object.entries(bad)) { const y = await seal({ ...b, fence: { ...b.fence, seen: JSON.stringify(x) } }); is(`備份的確認紀錄${n}`, (await M.A('rebuild', { backup: y, op: 'rebuild-0001', confirm: y.sum, now: T0 })).code, 'backup'); is(`直接放進資料庫：${n}`, await ins(JSON.stringify(x)), Array.isArray(x) ? 'D1P:keep' : '限制'); }
    is('合法的：重建', (await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 })).s, 200); is('逐字相同', await fence(M), f);
  } finally { await M.end(); }
});
const C14 = `id, kind, need, day, run, rev, made, until, status`, E = 'exit:h1:14', ev = st => note(st, E, 'h1'), state14 = async L => { const o = await out(L, E); return [o && o.status, (await tries(L, E)).length, (await inbox(L)).length]; };
test('14.5 一開始就自帶已送、或欄位不該有的通知：不收，合法的那一則仍送一次', async (L, st) => {
  const at = (more, v, status = 'wait', x = '') => `INSERT ${x}INTO outbox (${C14}${more}) SELECT '${E}', 'exit', '{"id":"h1"}', '${D}', run, rev, ${T0}, ${T0 + 600 * MIN}, '${status}'${v} FROM state`;
  for (const [n, q, w] of [['past = 2，已送（68a 的原例）', at(', past, tries, at, owner, sentRev, okAt', `, 2, 1, ${T0}, 'fake', rev, ${T0}`, 'sent'), '限制'], ['past = -1，已送', at(', past', ', -1', 'sent'), '限制'], ['past = 2，還沒送', at(', past', ', 2'), '限制'], ['past = 1，已送', at(', past', ', 1', 'sent'), 'D1P:past'], ['past = 1，還沒送', at(', past', ', 1'), 'D1P:past'],
    ...['sent', 'checked', 'sending', 'failed', 'unknown'].map(s => [`直接是 ${s}`, at('', '', s), 'D1P:keep']), ['沒有封鎖卻直接作廢', at(', voidAt, why', `, ${T0}, 'x'`, 'void'), 'D1P:keep'],
    ...[['tries', '1'], ['at', '1'], ['owner', `'x'`], ['sentRev', '1'], ['q', '1'], ['ver', `'x'`], ['okAt', '1'], ['unsure', '1'], ['extra', '1'], ['voidAt', '1']].map(([k, v]) => [`還沒送卻自帶 ${k}`, at(', ' + k, ', ' + v), 'D1P:keep'])]) is(`新增：${n}`, await dry(L, q), w);
  is('什麼都沒留下', await state14(L), [undefined, 0, 0].map(x => x ?? null)); is('正常排兩次', [(await L.A('notify', ev(st))).s, (await L.A('notify', ev(st))).s], [200, 200]); await L.A('sweep', { now: T0 }); await L.A('sweep', { now: T0 + 5 * MIN }); is('送一次、一筆紀錄、一則', await state14(L), ['sent', 1, 1]);
});
const upd = (s, x = '') => `UPDATE outbox SET status = '${s}'${x} WHERE id = '${E}'`, CLAIM = (x = {}) => { const o = { tries: 'tries + 1', at: T0, owner: `'w1'`, sentRev: '(SELECT rev FROM state)', ...x }; return upd('sending', Object.entries(o).map(([k, v]) => `, ${k} = ${v}`).join('')); };
test('14.6 還沒送的通知：沒有送出證據，不能跳到任何別的狀態', async (L, st) => {
  await L.A('notify', ev(st)); const was = await out(L, E);
  for (const [n, q] of [['直接變已送（68a 的原例）', upd('sent')], ['變已送，自己填好所有欄位', upd('sent', `, tries = 1, at = ${T0}, owner = 'fake', sentRev = rev, okAt = ${T0}`)], ['變核對完成', upd('checked', ', extra = 1')], ['變沒送到', upd('failed')], ['變不知道', upd('unknown')], ['變不知道，填上疑問', upd('unknown', ', unsure = 1')], ['作廢但沒有原因', upd('void', ', voidAt = 1')], ['作廢但沒有時間', upd('void', `, why = 'x'`)],
    ['只改送達時間', `UPDATE outbox SET okAt = 1`], ['只改期限', 'UPDATE outbox SET until = 1'], ['只改次數', 'UPDATE outbox SET tries = 6'], ['只塞擁有者', `UPDATE outbox SET owner = 'x'`], ['只塞疑問', 'UPDATE outbox SET unsure = 1'],
    ['領取但沒有擁有者', CLAIM({ owner: 'NULL' })], ['領取但次數沒加', CLAIM({ tries: 'tries' })], ['領取但沒有時間', CLAIM({ at: 'NULL' })], ['領取但版本不是現在', CLAIM({ sentRev: '0' })], ['已經過期還領取', CLAIM({ at: 'until' })], ['第一次就說是核對', CLAIM({ extra: 1 })], ['領取時順便寫好送達', CLAIM({ okAt: T0 })], ['領取時順便換事件內容', CLAIM({ need: `'{}'` })]]) is(`還沒送：${n}`, await dry(L, q), 'D1P:step');
  is('一個字都沒變，沒有送出紀錄', [await out(L, E), await tries(L, E)], [was, []]); await L.A('sweep', { now: T0 }); is('正常送一次', await state14(L), ['sent', 1, 1]);
});
const TC = 'owner, id, run, rev, extra, q, ver, at', copy = (x = {}, more = '', v = '') => `INSERT INTO tries (${TC}${more}) SELECT ${TC.split(', ').map(k => x[k] ?? k).join(', ')}${v} FROM tries`;
test('14.7 送到一半：完成要跟那一次送出逐欄對得上，而且在同一筆交易', async (L, st) => {
  await L.A('notify', ev(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); const [t] = await tries(L, E), o = await out(L, E); is('領到的同時就有一筆送出紀錄，每一欄都一樣', [t.owner, t.id, t.run, t.rev, t.extra, t.q, t.ver, t.at, t.result, t.doneAt], [o.owner, o.id, o.run, o.sentRev, o.extra, o.q, o.ver, o.at, null, null]);
  const N = { owner: `'new'` };
  for (const [n, q, w] of [['換擁有者，再放一筆', copy(N), 'D1P:keep'], ['換擁有者，自帶完成比開始早（68a 的原例）', copy(N, ', doneAt', ', at - 1'), 'D1P:keep'], ['換擁有者，自帶結果', copy(N, ', result, doneAt', `, 'sent', at`), 'D1P:keep'], ['同一個擁有者再放一筆', copy(), 'D1P:keep']]) is(`送出紀錄：${n}`, await dry(L, q), w);
  const fin = (r, d) => `UPDATE tries SET result = ${r}, doneAt = ${d}`; for (const [n, q, w] of [['有結果沒有時間', fin(`'sent'`, 'NULL'), 'D1P:keep'], ['有時間沒有結果', fin('NULL', 'at'), 'D1P:keep'], ['完成比開始早', fin(`'sent'`, 'at - 1'), 'D1P:keep'], ['不認得的結果', fin(`'good'`, 'at'), '限制'], ['順便換擁有者', fin(`'sent'`, `at, owner = 'x'`), 'D1P:keep']]) is(`補結果：${n}`, await dry(L, q), w);
  is('還沒有結果就說已送', await dry(L, upd('sent', ', okAt = at')), 'D1P:step'); is('還沒有結果就說沒送到', await dry(L, upd('failed')), 'D1P:step'); is('不記疑問就說不知道', await dry(L, upd('unknown')), 'D1P:step'); is('不記疑問就作廢', await dry(L, upd('void', `, voidAt = 1, why = 'x'`)), 'D1P:step');
  for (const [n, r, q] of [['送達時間對不上', 'sent', upd('sent', ', okAt = at + 6')], ['沒有送達時間', 'sent', upd('sent')], ['換了擁有者', 'sent', upd('sent', `, okAt = at + 5, owner = 'x'`)], ['換了版本', 'sent', upd('sent', ', okAt = at + 5, sentRev = 0')], ['換了開始時間', 'sent', upd('sent', ', okAt = at + 5, at = 1')], ['說成核對完成', 'sent', upd('checked', ', okAt = at + 5')], ['結果是沒送到，卻說已送', 'failed', upd('sent', ', okAt = at + 5')], ['結果是不知道，卻說已送', 'unknown', upd('sent', ', okAt = at + 5')], ['結果是過期，卻說已送', 'expired', upd('sent', ', okAt = at + 5')], ['結果是已送，卻說沒送到', 'sent', upd('failed')], ['次數改掉', 'sent', upd('sent', ', okAt = at + 5, tries = 0')]]) is(`同一筆交易：${n}`, await dry(L, fin(`'${r}'`, 'at + 5'), q), 'D1P:step');
  is('擋下時兩張表都退回，沒有只寫一半', [await tries(L, E), await out(L, E)], [[t], o]); await L.go('claimed'); await a; is('正常完成', await state14(L), ['sent', 1, 1]); const z = await out(L, E); is('送達時間跟送出紀錄一樣', z.okAt, (await tries(L, E))[0].doneAt);
  is('送出紀錄不能刪、不能改', [await raw(L, 'DELETE FROM tries'), await raw(L, fin(`'failed'`, 'at'))], ['D1P:keep', 'D1P:keep']);
});
test('14.8 合法的每一條路都走得通：過期、重試、補核對、晚到、作廢再排', async (L, st) => {
  await L.A('notify', note(st, E, 'h1', { until: T0 + 2 * MIN })); await L.A('sweep', { now: T0 }, 'send-no'); is('明確沒送到', await state14(L), ['failed', 1, 0]); is('沒送到的不能直接變已送', await dry(L, upd('sent', ', okAt = at')), 'D1P:step'); is('沒送到的不能直接變不知道', await dry(L, upd('unknown', ', unsure = at')), 'D1P:step');
  await L.A('sweep', { now: T0 + MIN }, '', { jump: 'claimed=90000' }); const o = await out(L, E); is('重試時過期：作廢、不送', [await state14(L), o.why, (await tries(L, E)).map(t => t.result)], [['void', 2, 0], '拿到資格之後過期', ['failed', 'expired']]);
  is('作廢的不能直接變已送', await dry(L, upd('sent', ', okAt = at')), 'D1P:void'); is('作廢的重排要比作廢晚', await dry(L, upd('wait', ', tries = 0')), 'D1P:step');
  const K2 = 'exit:h2:14', row = async () => { const x = await out(L, K2); return [x.status, x.tries, x.extra, x.unsure !== null, (await tries(L, K2)).map(t => t.result)]; }; await L.A('notify', note(st, K2, 'h2')); await L.A('sweep', { now: T0 + 2 * MIN }, 'send-lost'); is('不知道有沒有送到', await row(), ['unknown', 1, 0, true, ['unknown']]);
  is('不知道的不能當成已送', await dry(L, `UPDATE outbox SET status = 'sent', okAt = at WHERE id = '${K2}'`), 'D1P:step'); is('不知道的不能當成還沒送', await dry(L, `UPDATE outbox SET status = 'wait' WHERE id = '${K2}'`), 'D1P:step'); is('不知道的只能領成核對', await dry(L, `UPDATE outbox SET status = 'sending', tries = tries + 1, at = at + 1, owner = 'w2' WHERE id = '${K2}'`), 'D1P:step');
  is('搶用別則通知的擁有者，連帶換掉它的送出紀錄：擋', await dry(L, `UPDATE OR REPLACE outbox SET status = 'sending', extra = 1, tries = tries + 1, at = at + 1, owner = (SELECT owner FROM tries WHERE id = '${E}' LIMIT 1) WHERE id = '${K2}'`), 'D1P:keep');
  await L.A('sweep', { now: T0 + 6 * MIN }); is('補一則核對', await row(), ['checked', 2, 1, true, ['unknown', 'sent']]); is('買賣只叫過一次（核對那一則沒有買賣字）', act(await inbox(L)), 1);
});
test('14.9 兩個入口同時送、舊的回應晚到：一次叫賣、逐欄對得上', async (L, st) => {
  await L.A('notify', ev(st)); await Promise.all([L.A('sweep', { now: T0 }), L.B('sweep', { now: T0 }), L.A('sweep', { now: T0 }), L.B('sweep', { now: T0 })]); is('搶著送：一次', await state14(L), ['sent', 1, 1]);
  const K2 = 'exit:h2:14'; await L.A('notify', note(st, K2, 'h2')); const a = L.A('sweep', { now: T0 + MIN }, '', { gate: 'accepted' }); await L.hold('accepted'); await L.B('sweep', { now: T0 + 5 * MIN }, 'send-no'); await L.go('accepted'); await a; const o = await out(L, K2), t = await tries(L, K2), g = t.find(x => x.owner === o.owner);
  is('晚到的回應沒有配上別人的那一次', [['sent', 'checked'].includes(o.status) ? g.result === 'sent' && g.doneAt === o.okAt : ['unknown', 'failed'].includes(o.status), o.unsure > 0], [true, true]); is('買賣只叫一次', (await inbox(L)).filter(x => x.id === K2 && /賣/.test(x.text)).length <= 1);
});
test('14.10 重建：已送的要有送出證據，假的歷史不收', async (L, st) => {
  await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }); const b = clean(await L.A('backup')), M = await lab({ patch }), t = b.tries[0];
  try {
    await sameKv(L, M); await M.A('install', { empty: true }); const go = async y => (await M.A('rebuild', { backup: y, op: 'rebuild-0001', confirm: y.sum, now: T0 }));
    for (const [n, x] of [['沒有送出紀錄', { tries: [] }], ['結果是沒送到', { tries: [{ ...t, result: 'failed' }] }], ['結果是空的', { tries: [{ ...t, result: null, doneAt: null }] }], ['完成時間不同', { tries: [{ ...t, doneAt: t.doneAt + 1 }] }], ['別人的', { tries: [{ ...t, owner: 'x' }] }], ['別則的', { tries: [{ ...t, id: 'x' }] }], ['別版的', { tries: [{ ...t, rev: 0 }] }]]) is(`備份裡已送的${n}`, (await go(await seal({ ...b, ...x }))).code, 'backup');
    const V = (tb, r) => { const K = Object.keys(r); return M.db.prepare(`INSERT INTO ${tb} (${K}) VALUES (${K.map(() => '?')})`).bind(...Object.values(r)); }, sql = async tr => { try { await M.db.batch([V('fence', b.fence), ...b.ops.map(o => V('ops', { ...o, past: 1 })), ...b.outbox.map(o => V('outbox', { ...o, past: 1 })), ...tr.map(x => V('tries', x)), V('state', { ...b.state, mode: 'frozen' })]); return 'ok'; } catch (e) { return (/D1P:\w+/.exec(e.message) || ['限制'])[0]; } };
    is('不靠程式，直接放：沒有送出紀錄', await sql([]), 'D1P:direct'); is('不靠程式，直接放：時間不同', await sql([{ ...t, doneAt: t.doneAt + 1 }]), 'D1P:direct'); is('不靠程式，直接放：完成比開始早', await sql([{ ...t, doneAt: t.at - 1 }]), '限制'); is('不靠程式，直接放：有時間沒有結果', await sql([{ ...t, result: null }]), '限制'); is('不靠程式，直接放：past = 2', await M.db.prepare(`INSERT INTO outbox (${C14}, past) VALUES ('x', 'exit', '{}', '${D}', 1, 1, 1, 1, 'sent', 2)`).run().then(() => 'ok', () => '限制'), '限制');
    is('合法的：重建', (await go(b)).s, 200); is('送出紀錄逐字相同，沒有再送', [await tries(M, E), (await out(M, E)).status, (await inbox(M)).length], [b.tries, 'sent', 0]);
  } finally { await M.end(); }
});
test('14.11 全新的資料庫：先塞假的歷史，主要紀錄就建不起來', async L => {
  await L.A('install', { empty: true }); const q = `INSERT INTO outbox (${C14}, past, tries, at, owner, sentRev, okAt) VALUES ('${E}', 'exit', '{}', '${D}', 0, 0, 1, 2, 'sent', 1, 1, 1, 'w', 0, 1)`, t = `INSERT INTO tries (${TC}, result, doneAt) VALUES ('w', '${E}', 0, 0, 0, NULL, NULL, 1, 'sent', 1)`, s = `INSERT INTO state (one, db, run, rev, op, mode, quiet, bar, data, sum, at) VALUES (1, 'd', 0, 0, 'init', 'frozen', 0, '', '{}', 'x', 1)`;
  await raw(L, `INSERT INTO fence (one, closed) VALUES (1, 0)`); is('塞進假的歷史（這時還沒有主要紀錄，擋不了）', [await raw(L, q), await raw(L, t)], ['ok', 'ok']); is('主要紀錄建不起來', await raw(L, s), 'D1P:direct');
}, { empty: true });
test('14.12 清理：通知還在，它的送出紀錄就不能先刪', async (L, st) => {
  const day = 1440 * MIN, late = T0 + 61 * day; await L.A('notify', note(st, E, 'h1', { until: T0 + 30 * day })); await L.A('sweep', { now: T0 }); await L.A('do', { ...edit(await L.A('state'), 'h1', 5), now: late });
  is('直接刪送出紀錄', await raw(L, 'DELETE FROM tries'), 'D1P:keep'); is('清理有做完', (await L.A('prune', { now: late })).s, 200); is('通知的期限還沒過 60 天：兩張都留', [(await snap(L)).outbox.length, (await snap(L)).tries.length], [1, 1]); await L.A('prune', { now: T0 + 91 * day }); is('都過了：兩張一起刪', [(await snap(L)).outbox.length, (await snap(L)).tries.length], [0, 0]);
});

// ── 15 ── 70a-1、70a-2：現場寫入、備份檢查、空庫直接寫、重建，四個入口用同一套規則
// 每一種只壞一個地方。給一筆紀錄，回壞掉的那一筆；回文字就照原字放進去
const S15 = JSON.stringify, HEX = 'ab'.repeat(32), without = (x, k) => { const y = { ...x }; delete y[k]; return y; };
const BAD15 = [['list 是長得像陣列的文字（70a 原例）', r => ({ ...r, list: S15(r.list) })], ['was 是長得像物件的文字（70a 原例）', r => ({ ...r, was: S15(r.was) })], ['now 是長得像物件的文字（70a 原例）', r => ({ ...r, now: S15(r.now) })],
  ['list 多一個空值（70a 原例）', r => ({ ...r, list: [...r.list, null] })], ['list 是空的（70a 原例）', r => ({ ...r, list: [] })], ['list 有重複', r => ({ ...r, list: [...r.list, r.list[0]] })], ['list 有不認得的名稱', r => ({ ...r, list: [...r.list, 'x'] })], ['list 有數字', r => ({ ...r, list: [...r.list, 1] })], ['list 裡包一層陣列', r => ({ ...r, list: [r.list] })], ['list 是物件', r => ({ ...r, list: { 0: 'swing' } })],
  ['was 少一個名稱', r => ({ ...r, was: without(r.was, 'runs') })], ['now 少一個名稱', r => ({ ...r, now: without(r.now, 'runs') })], ['now 多一個名稱', r => ({ ...r, now: { ...r.now, x: null } })], ['now 有一個名稱換掉', r => ({ ...r, now: { ...without(r.now, 'runs'), x: null } })], ['now 的檢查碼不是檢查碼', r => ({ ...r, now: { ...r.now, runs: 'x' }, list: [...r.list, 'runs'] })], ['now 的檢查碼太短', r => ({ ...r, now: { ...r.now, runs: 'ab' }, list: [...r.list, 'runs'] })], ['now 的檢查碼有大寫', r => ({ ...r, now: { ...r.now, runs: HEX.toUpperCase() }, list: [...r.list, 'runs'] })], ['now 少一個名稱，另一個寫兩次', r => S15({ ...r, now: without(r.now, 'runs') }).replace('"now":{', '"now":{"runsOff":null,')], ['now 的檢查碼是數字', r => ({ ...r, now: { ...r.now, runs: 1 }, list: [...r.list, 'runs'] })], ['was 的檢查碼是真假值', r => ({ ...r, was: { ...r.was, runs: false }, list: [...r.list, 'runs'] })],
  ['掛單也變了卻沒列', r => ({ ...r, now: { ...r.now, orders: HEX } })], ['at 是文字', r => ({ ...r, at: String(r.at) })], ['at 有小數', r => ({ ...r, at: r.at + 0.5 })], ['at 是空值', r => ({ ...r, at: null })], ['at 換成別的欄名', r => ({ ...without(r, 'at'), when: r.at })], ['多一欄', r => ({ ...r, more: 1 })], ['整筆是文字', r => S15(S15(r))], ['整筆包一層陣列', r => [r]], ['同一欄寫兩次', r => S15(r).replace('{', '{"list":["swing"],')], ['now 裡同一個名稱寫兩次', r => S15(r).replace('"now":{', '"now":{"runs":null,')], ['欄名沒有引號（不是標準格式）', r => S15(r).replace('"at"', 'at')]];
const txt = x => (typeof x === 'string' ? x : S15(x)), Fn = async L => (await fence(L))[0], wipe15 = seen => [`UPDATE fence SET alarm = NULL, fixed = json_extract(alarm, '$.now'), seen = ?`, seen];
const dry1 = async (L, [q, v]) => { try { await L.db.batch([L.db.prepare(q).bind(v), L.db.prepare(`SELECT json('退回')`)]); return 'ok'; } catch (e) { return /D1P:keep|constraint/i.test(e.message) ? '擋' : /malformed JSON/.test(e.message) ? 'ok' : e.message; } };
// 三種走法：880；880 再改回 1000；之前已經確認過 870，這次是 880
const WAYS = [['固定 KV 變 880', [880], 880], ['固定 KV 變 880 又變回 1000', [880, 1000], 1000], ['之前確認過 870，現在變 880', [880], 880, 1]];
for (const [i, [n, steps, now, again]] of WAYS.entries()) test(`15.${1 + i} ${n}：確認紀錄或分歧型別不對，全部擋下，合法的照走`, async L => {
  await adm(L, 'freeze'); if (again) { await put(L, 870); await ok(L); } for (const x of steps) { await put(L, x); await L.A('touched'); } const was = await Fn(L), a = JSON.parse(was.alarm), old = JSON.parse(was.seen), r = { ...a, at: a.at + 1 }; is('列出 swing', a.list, ['swing']);
  for (const [w, f] of BAD15) { is(`確認：${w}`, await dry1(L, wipe15(`[${[...old.map(S15), txt(f(r))].join(',')}]`)), '擋'); is(`分歧：${w}`, await dry1(L, ['UPDATE fence SET alarm = ?', txt(f(a))]), '擋'); }
  is('一個字都沒變', await Fn(L), was); is('確認之前：匯入、啟用都不行，備份可以', [(await adm(L, 'in')).code, (await adm(L, 'golive')).code, (await L.A('state')).mode, (await L.A('backup')).s, await shares(L)], ['kv', 'kv', 'frozen', 200, [1000, now]]);
  is('合法的一筆：收', await dry1(L, wipe15(S15([...old, r]))), 'ok'); is('走正常入口確認', (await ok(L)).s, 200); is('多一筆、分歧清掉', [JSON.parse((await Fn(L)).seen).length, (await Fn(L)).alarm], [again ? 2 : 1, null]);
  const b = clean(await L.A('backup')), M = await lab({ patch }); try { await sameKv(L, M); await M.A('install', { empty: true }); is('備份、重建，逐字相同', [(await M.A('rebuild', { backup: b, op: 'rebuild-0001', confirm: b.sum, now: T0 })).s, await fence(M)], [200, await fence(L)]); } finally { await M.end(); }
  is('兩邊一樣就能啟用；不一樣要重新匯入', now === 1000 ? [(await adm(L, 'golive')).s] : [(await adm(L, 'golive')).code, (await adm(L, 'in')).s, (await adm(L, 'golive')).s], now === 1000 ? [200] : ['kv', 200, 200]); is('啟用後可以備份', [(await L.A('backup')).s, await shares(L)], [200, [now, now]]);
});
// 直接放進空的資料庫，跟重建同樣的順序，但不經過程式的檢查
const plant = async (M, b) => { const V = (tb, r) => { const K = Object.keys(r); return M.db.prepare(`INSERT INTO ${tb} (${K}) VALUES (${K.map(() => '?')})`).bind(...Object.values(r)); }; try { await M.db.batch([V('fence', b.fence), ...b.ops.map(o => V('ops', { ...o, past: 1 })), ...b.outbox.map(o => V('outbox', { ...o, past: 1 })), ...b.tries.map(x => V('tries', x)), V('state', { ...b.state, mode: 'frozen' }), M.db.prepare(`SELECT json('退回')`)]); return 'ok'; } catch (e) { return /D1P:|constraint/i.test(e.message) ? '擋' : /malformed JSON/.test(e.message) ? 'ok' : e.message; } };
const rows15 = async M => (await Promise.all(['fence', 'ops', 'outbox', 'tries', 'state'].map(t => M.db.prepare(`SELECT COUNT(*) n FROM ${t}`).first('n')))).join(), re15 = async (M, b) => { const y = await seal(b), c = (await M.A('plan', { backup: y })).code, x = (await M.A('rebuild', { backup: y, op: 'rebuild-0001', confirm: y.sum, now: T0 })).code || 200; return x === 'backup' && c !== 'backup' ? '程式沒擋，只有資料庫擋' : x; };
for (const [i, two] of [false, true].entries()) test(`15.${4 + i} 重建時的確認紀錄${two ? '（兩筆，壞在第一筆）' : '（只有一筆：改掉又改回來）'}：備份檢查和資料庫各自擋，空庫不留東西`, async L => {
  await adm(L, 'freeze'); await put(L, 880); if (two) await ok(L); else await L.A('touched'); await put(L, two ? 870 : 1000); await ok(L); const b = clean(await L.A('backup')), S = JSON.parse(b.fence.seen), M = await lab({ patch }), mk = x => ({ ...b, fence: { ...b.fence, ...x } });
  try {
    await sameKv(L, M); await M.A('install', { empty: true }); is('有幾筆', S.length, two ? 2 : 1);
    for (const [w, f] of BAD15) { const y = mk({ seen: `[${[txt(f(S[0])), ...S.slice(1).map(S15)].join(',')}]` }); is(`重建：${w}`, await re15(M, y), 'backup'); is(`直接放：${w}`, await plant(M, y), '擋'); }
    for (const [w, x] of [['整段紀錄不見', { seen: '[]' }], ...(two ? [['少掉第一筆', { seen: S15([S[1]]) }]] : []), ['固定摘要不是檢查碼', { fixed: '{"swing":"x"}' }], ['固定摘要是文字', { fixed: S15(b.fence.fixed) }]]) { if (two || w !== '整段紀錄不見') { is(`重建：${w}`, await re15(M, mk(x)), 'backup'); is(`直接放：${w}`, await plant(M, mk(x)), '擋'); } }
    is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('合法的', [await plant(M, b), await re15(M, b)], ['ok', 200]);
  } finally { await M.end(); }
});
test('15.6 帶著還沒確認的分歧重建：型別不對不收，合法的照原樣帶過去，仍然不能啟用', async L => {
  await adm(L, 'freeze'); await put(L, 880); await L.A('touched'); const b = clean(await L.A('backup')), a = JSON.parse(b.fence.alarm), M = await lab({ patch });
  try {
    await sameKv(L, M); await M.A('install', { empty: true }); for (const [w, f] of [...BAD15, ['原本的樣子不是確認過的', r => ({ ...r, was: { ...r.was, swing: HEX } })]]) { const y = { ...b, fence: { ...b.fence, alarm: txt(f(a)) } }; is(`重建：${w}`, await re15(M, y), 'backup'); is(`直接放：${w}`, await plant(M, y), '擋'); }
    is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('合法的', await re15(M, b), 200); is('分歧還在，不能啟用', [(await Fn(M)).alarm, (await adm(M, 'golive')).code], [b.fence.alarm, 'kv']);
  } finally { await M.end(); }
});
test('15.7 拿以前一模一樣的那一筆充當這次的確認：不收', async L => {
  await adm(L, 'freeze'); for (const last of [false, true]) { await put(L, 880); await L.A('touched', { now: T0 }); await put(L, 1000); const s = await L.A('touched', { now: T0 }); if (!last) await L.A('seen', { sum: s.sum, now: T0 + MIN }); }
  const f = await Fn(L), a = JSON.parse(f.alarm), z = JSON.parse(f.seen); is('兩次的內容一樣，以前那筆的時間還比較晚', [z.length, z[0].at > a.at, canon({ ...z[0], at: 0 }) === canon({ ...a, at: 0 })], [1, true, true]);
  is('不留紀錄，只清掉分歧', await dry1(L, ['UPDATE fence SET alarm = ?', null]), '擋'); is('合法的', (await ok(L)).s, 200); is('兩筆', JSON.parse((await Fn(L)).seen).length, 2);
});
test('15.8 只有新的摘要對不上（其他全對）：不收', async L => {
  await adm(L, 'freeze'); await put(L, 880); await L.A('touched'); const a = JSON.parse((await Fn(L)).alarm), r = { ...a, at: a.at + 1 }, X = { ...a.now, swing: HEX }; const go = (now, fixed) => dry(L, `UPDATE fence SET alarm = NULL, fixed = '${S15(fixed)}', seen = '${S15([{ ...r, now }])}'`);
  is('只有紀錄的 now 不對', await go(X, a.now), 'D1P:keep'); is('只有新的摘要不對', await go(a.now, X), 'D1P:keep'); is('兩個一起不對', await go(X, X), 'D1P:keep'); is('多列一個沒變的名稱', await dry(L, `UPDATE fence SET alarm = NULL, fixed = '${S15(a.now)}', seen = '${S15([{ ...r, list: [...a.list, 'orders'] }])}'`), 'D1P:keep'); is('都對', await go(a.now, a.now), 'ok');
});
// 送出過的一則（先沒送到、再送到），和補核對的一則（不知道、再補一則）
const K15 = 'exit:h2:15', both15 = async (L, st) => { await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }, 'send-no'); await L.A('sweep', { now: T0 + 5 * MIN }); await L.A('notify', note(st, K15, 'h2')); await L.A('sweep', { now: T0 + 6 * MIN }, 'send-lost'); await L.A('sweep', { now: T0 + 11 * MIN }); return clean(await L.A('backup')); };
test('15.9 重建：已送和已核對，通知或送出紀錄只改一格，兩層都擋，空庫不留東西', async (L, st) => {
  const b = await both15(L, st), M = await lab({ patch }); is('一則已送、一則已核對，各兩次', [b.outbox.map(o => [o.status, o.tries, o.extra]).sort(), b.tries.map(t => t.result).sort()], [[['checked', 2, 1], ['sent', 2, 0]], ['failed', 'sent', 'sent', 'unknown']]);
  try {
    await sameKv(L, M); await M.A('install', { empty: true });
    for (const s of ['sent', 'checked']) {
      const o = b.outbox.find(o => o.status === s), side = { 通知: x => ({ ...b, outbox: b.outbox.map(y => (y.id === o.id ? { ...y, ...x } : y)) }), 送出紀錄: x => ({ ...b, tries: b.tries.map(y => (y.owner === o.owner ? { ...y, ...x } : y)) }) };
      for (const [k, f] of Object.entries(side)) { const at = k === '通知' ? ['sentRev', 'okAt'] : ['rev', 'doneAt']; for (const [w, x] of [['q', { q: 137 }], ['q 變空值', { q: null }], ['ver', { ver: 'different' }], ['ver 空值和有值互換', { ver: o.ver === null ? '' : null }], ['extra', { extra: 1 - o.extra }], ['owner', { owner: 'x' }], ['at', { at: o.at - 1 }], ['run', { run: o.run + 1 }], [at[0], { [at[0]]: 0 }], [at[1], { [at[1]]: o.okAt + 1 }]]) { is(`${s}：只改${k}的 ${w}：重建`, await re15(M, f(x)), 'backup'); is(`${s}：只改${k}的 ${w}：直接放`, await plant(M, f(x)), '擋'); } }
      is(`${s}：狀態換成另一種`, [await re15(M, side['通知']({ status: s === 'sent' ? 'checked' : 'sent' })), await plant(M, side['通知']({ status: s === 'sent' ? 'checked' : 'sent' }))], ['backup', '擋']); is(`${s}：改成對到同一則的前一次`, await (async () => { const p = b.tries.find(t => t.id === o.id && t.owner !== o.owner), y = side['通知']({ owner: p.owner, at: p.at }); return [await re15(M, y), await plant(M, y)]; })(), ['backup', '擋']);
    }
    for (const s of ['sent', 'checked']) { const o = b.outbox.find(o => o.status === s), y = { ...b, tries: b.tries.filter(t => t.id !== o.id || t.owner === o.owner) }; is(`${s}：領了兩次，少掉前一次的送出紀錄`, [await re15(M, y), await plant(M, y)], ['backup', '擋']); }
    const more = { ...b, tries: [...b.tries, { ...b.tries[0], owner: 'x', id: 'exit:h9:x' }] }; is('多一筆不屬於任何通知的送出紀錄', [await re15(M, more), await plant(M, more)], ['backup', '擋']);
    const two = { ...b, tries: [...b.tries, b.tries[0]] }; is('同一筆送出紀錄放兩次', [await re15(M, two), await plant(M, two)], ['backup', '擋']);
    is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('合法的', [await plant(M, b), await re15(M, b)], ['ok', 200]); is('逐字相同，沒有再送', [(await snap(M)).tries, (await snap(M)).outbox.map(o => ({ ...o, past: 0 })), (await inbox(M)).length], [b.tries, b.outbox, 0]);
  } finally { await M.end(); }
});
test('15.10 重建：還沒送完的各種狀態也要配得上，合法的都收', async (L, st) => {
  const N = n => note(st, `exit:h${n}:s`, 'h' + n), M = await lab({ patch }), id1 = n => `exit:h${n}:s`; await L.A('notify', N(1)); await L.A('sweep', { now: T0 }, 'send-no'); await L.A('notify', N(2)); await L.A('sweep', { now: T0 }, 'send-lost'); await L.A('notify', N(3)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await L.A('notify', note(st, 'exit:h1:w', 'h1'));
  const b = clean(await L.A('backup')), of = i => b.outbox.find(o => o.id === i), up = (i, x) => ({ ...b, outbox: b.outbox.map(o => (o.id === i ? { ...o, ...x } : o)) }), T1 = (i, x) => ({ ...b, tries: b.tries.map(t => (t.owner === of(i).owner ? { ...t, ...x } : t)) }); is('四種狀態', ['1', '2', '3'].map(n => of(id1(n)).status).concat(of('exit:h1:w').status), ['failed', 'unknown', 'sending', 'wait']);
  try {
    await sameKv(L, M); await M.A('install', { empty: true });
    for (const [w, y] of [['沒送到，紀錄卻是已送', T1(id1(1), { result: 'sent' })], ['沒送到，數量不同', up(id1(1), { q: 137 })], ['沒送到，自帶送達時間', up(id1(1), { okAt: 1 })], ['不知道，數量不同', up(id1(2), { q: 137 })], ['不知道，內容版本不同', up(id1(2), { ver: 'x' })], ['送出中，紀錄卻有結果', T1(id1(3), { result: 'sent', doneAt: T0 + MIN })], ['送出中，沒有紀錄', { ...b, tries: b.tries.filter(t => t.owner !== of(id1(3)).owner) }], ['還沒送，自帶次數', up('exit:h1:w', { tries: 1 })], ['還沒送，自帶數量', up('exit:h1:w', { q: 1 })], ['沒領取過卻說沒送到', up('exit:h1:w', { status: 'failed' })]]) { is(`重建：${w}`, await re15(M, y), 'backup'); is(`直接放：${w}`, await plant(M, y), '擋'); }
    is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('合法的', [await plant(M, b), await re15(M, b)], ['ok', 200]);
  } finally { await M.end(); }
  await L.go('claimed'); await a;
});
test('15.11 送到一半停用，結果晚回來：還是可以備份、重建', async (L, st) => {
  await L.A('notify', ev(st)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await adm(L, 'freeze'); await L.go('claimed'); await a; const b = await L.A('backup'), M = await lab({ patch }); is('可以備份', b.s, 200); is('通知停在送出中，結果記在送出紀錄', [(await out(L, E)).status, (await tries(L, E))[0].result], ['sending', 'failed']);
  try { await sameKv(L, M); await M.A('install', { empty: true }); is('重建', b.s === 200 ? await re15(M, clean(b)) : '沒有備份可以用', 200); is('通知封鎖中，沒有送', [(await M.A('state')).quiet, (await inbox(M)).length], [1, 0]); } finally { await M.end(); }
});
test('15.12 再匯入時的固定摘要也要是完整的物件', async L => {
  await L.kv.put('swing', JSON.stringify(SWING(3))); await L.kv.put('orders', ORD); await L.A('install', { now: T0 }); await L.A('close', { now: T0 }); const go = f => op(L, { kind: 'import', mode: 'frozen', data: JSON.stringify({ swing: SWING(3), orders: JSON.parse(ORD) }), res: S15({ fixed: f }) }), g = { swing: HEX, orders: HEX, runs: null, runsOff: null };
  is('文字', await go(S15(g)), 'D1P:fixed'); is('少一個名稱', await go(without(g, 'runs')), 'D1P:fixed'); is('不是檢查碼', await go({ ...g, swing: 'x' }), 'D1P:fixed'); is('持倉是空值', await go({ ...g, swing: null }), 'D1P:fixed'); is('還沒有匯入', [(await L.A('state')).rev, (await Fn(L)).fixed], [0, null]); is('正常匯入', (await adm(L, 'in')).s, 200);
}, { empty: true });

// ── 16 ── 72a-1：領取次數要跟狀態、送出紀錄的筆數對得上
const both16 = async (M, y) => [await re15(M, y), await plant(M, y)], only16 = (b, id, x) => ({ ...b, outbox: b.outbox.map(o => (o.id === id ? { ...o, ...x } : o)) }), NO16 = ['backup', '擋'];
const with16 = async (L, f) => { const M = await lab({ patch }); try { await sameKv(L, M); await M.A('install', { empty: true }); await f(M); } finally { await M.end(); } };
// 合法的備份：兩層都收，重建後逐字相同，還能再備份，沒有送出任何東西
const good16 = async (L, w) => { const b = clean(await L.A('backup')); await with16(L, async M => is(`${w}：備份、直接放、重建、再備份都可以，沒有再送`, [await plant(M, b), await re15(M, b), (await M.A('backup')).s, (await snap(M)).tries, (await snap(M)).outbox.map(o => ({ ...o, past: 0 })), (await inbox(M)).length], ['ok', 200, 200, b.tries, b.outbox, 0])); return b; };
test('16.1 已送和已核對各領了兩次：只改次數，兩層都擋，空庫不留東西', async (L, st) => {
  const b = await both15(L, st); await with16(L, async M => {
    for (const o of b.outbox) for (const [w, v, db] of [['0', 0], ['-1', -1], ['1（少算一次）', 1], ['3（超過筆數）', 3], ['0.5', 0.5], ['文字 x', 'x'], ['空值', null], ['真假值 false', false], ['文字 "2"（資料庫會自己轉成整數 2，等於沒改）', '2', 'ok']]) is(`${o.status}：次數改成 ${w}`, await both16(M, only16(b, o.id, { tries: v })), ['backup', db || '擋']);
    is('空庫還是空的', await rows15(M), '0,0,0,0,0');
  }); await good16(L, '沒有改');
});
test('16.2 其他狀態的次數：送出中、沒送到至少一次，還沒送一定是 0，沒作廢過就要正好等於筆數', async (L, st) => {
  const N = n => note(st, `exit:h${n}:s`, 'h' + n), I = n => `exit:h${n}:s`; await L.A('notify', N(1)); await L.A('sweep', { now: T0 }, 'send-no'); await L.A('notify', N(2)); await L.A('sweep', { now: T0 }, 'send-lost'); await L.A('notify', N(3)); const a = L.A('sweep', { now: T0 }, '', { gate: 'claimed' }); await L.hold('claimed'); await L.A('notify', note(st, 'exit:h1:w', 'h1')); const b = await good16(L, '四種狀態');
  await with16(L, async M => {
    for (const [n, w] of [[1, '沒送到'], [2, '不知道'], [3, '送出中']]) { is(`${w}：0 次`, await both16(M, only16(b, I(n), { tries: 0 })), NO16); is(`${w}：2 次`, await both16(M, only16(b, I(n), { tries: 2 })), NO16); }
    is('還沒送：1 次', await both16(M, only16(b, 'exit:h1:w', { tries: 1 })), NO16); is('不知道：沒有疑問的時間', await both16(M, only16(b, I(2), { unsure: null })), NO16); is('沒送到：塞作廢時間，沒有原因', await both16(M, only16(b, I(1), { voidAt: T0 })), NO16); is('沒送到：塞作廢原因，沒有時間', await both16(M, only16(b, I(1), { why: 'x' })), NO16);
    is('空庫還是空的', await rows15(M), '0,0,0,0,0');
  }); await L.go('claimed'); await a;
});
// 重新排同一則
const re16 = async (L, now) => L.A('notify', { ...note(await L.A('state'), E, 'h1', { until: T0 + 600 * MIN }), now });
for (const [i, later] of [false, true].entries()) test(`16.${3 + i} 作廢再重排（${later ? '重排前版本有往前走' : '同一版'}）：三個階段都能重建；查得出來的矛盾都擋`, async (L, st) => {
  await L.A('notify', note(st, E, 'h1', { until: T0 + 2 * MIN })); await L.A('sweep', { now: T0 }, 'send-no'); await L.A('sweep', { now: T0 + MIN }, '', { jump: 'claimed=90000' }); const of = b => { const o = b.outbox.find(o => o.id === E); return [o.status, o.tries, b.tries.filter(t => t.id === E).length]; };
  const v = await good16(L, '作廢'); is('作廢：2 次、2 筆', of(v), ['void', 2, 2]); if (later) await L.A('do', edit(await L.A('state'), 'h2', 555)); await re16(L, T0 + 5 * MIN); const w = await good16(L, '重新排'); is('重新排：0 次、2 筆', of(w), ['wait', 0, 2]); await L.A('sweep', { now: T0 + 6 * MIN }); const z = await good16(L, '再送到'); is('再送到：1 次、3 筆', of(z), ['sent', 1, 3]);
  await with16(L, async M => {
    for (const [n, y] of [['作廢：3 次', only16(v, E, { tries: 3 })], ['作廢：-1 次', only16(v, E, { tries: -1 })], ['作廢：沒有時間', only16(v, E, { voidAt: null })], ['作廢：沒有時間也沒有原因', only16(v, E, { voidAt: null, why: null })], ['作廢：沒有原因', only16(v, E, { why: null })], ['重新排：1 次', only16(w, E, { tries: 1 })], ['重新排：-1 次', only16(w, E, { tries: -1 })], ['再送到：0 次', only16(z, E, { tries: 0 })], ['再送到：4 次', only16(z, E, { tries: 4 })], ['再送到：拿掉作廢過的痕跡', only16(z, E, { voidAt: null, why: null })]]) is(n, await both16(M, y), NO16);
    is('空庫還是空的', await rows15(M), '0,0,0,0,0');
    // 界線：作廢過的只能查範圍。這裡照實記下現在會收的，免得以後以為擋得住
    is('界線：作廢過的，次數在範圍內改掉看不出來（1 改 2、1 改 3）', [await plant(M, only16(z, E, { tries: 2 })), await plant(M, only16(z, E, { tries: 3 }))], ['ok', 'ok']);
  });
});
test('16.5 停用、恢復之後再重排：上一輪的送出紀錄不能算進這一輪；這一輪的每一筆都要算到', async (L, st) => {
  await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }, 'send-no'); await L.A('sweep', { now: T0 + 5 * MIN }, 'send-no'); await adm(L, 'freeze'); await good16(L, '停用'); await adm(L, 'open', { now: T0 + 6 * MIN }); await good16(L, '恢復時作廢'); await re16(L, T0 + 7 * MIN); await L.A('sweep', { now: T0 + 7 * MIN }, 'send-no'); await L.A('do', edit(await L.A('state'), 'h2', 555)); await L.A('sweep', { now: T0 + 12 * MIN }); const z = await good16(L, '再送到'), o = z.outbox.find(o => o.id === E); is('2 次、4 筆', [o.status, o.tries, z.tries.length], ['sent', 2, 4]);
  await with16(L, async M => { is('算進上一輪的（3 次）', await both16(M, only16(z, E, { tries: 3 })), NO16); is('算進上一輪的（4 次）', await both16(M, only16(z, E, { tries: 4 })), NO16); is('0 次', await both16(M, only16(z, E, { tries: 0 })), NO16); is('空庫還是空的', await rows15(M), '0,0,0,0,0'); });
});
test('16.6 排進來之後（版本比較新）的每一筆都要算到', async (L, st) => {
  await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }, 'send-no'); await adm(L, 'freeze'); await adm(L, 'open', { now: T0 + MIN }); await re16(L, T0 + 2 * MIN); await L.A('do', edit(await L.A('state'), 'h2', 555)); await L.A('sweep', { now: T0 + 3 * MIN }, 'send-no'); await L.A('sweep', { now: T0 + 8 * MIN }); const z = await good16(L, '再送到'), o = z.outbox.find(o => o.id === E); is('2 次、3 筆', [o.status, o.tries, z.tries.length], ['sent', 2, 3]);
  await with16(L, async M => is('少算一次（1 次）', await both16(M, only16(z, E, { tries: 1 })), NO16));
});
test('16.7 作廢重排之後不知道有沒有送到，再補核對：合法；疑問的時間不能不見', async (L, st) => {
  await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }, 'send-lost'); await adm(L, 'freeze'); await adm(L, 'open', { now: T0 + MIN }); await re16(L, T0 + 2 * MIN); const u = await good16(L, '重排成不知道'), of = b => { const o = b.outbox.find(o => o.id === E); return [o.status, o.tries, o.unsure !== null, b.tries.length]; }; is('不知道、0 次、1 筆', of(u), ['unknown', 0, true, 1]);
  await L.A('sweep', { now: T0 + 7 * MIN }); const z = await good16(L, '補了核對'); is('核對完成、1 次、2 筆', of(z), ['checked', 1, true, 2]);
  await with16(L, async M => { is('核對完成：0 次', await both16(M, only16(z, E, { tries: 0 })), NO16); is('核對完成：沒有疑問的時間', await both16(M, only16(z, E, { unsure: null })), NO16); is('不知道：沒有疑問的時間', await both16(M, only16(u, E, { unsure: null })), NO16); is('空庫還是空的', await rows15(M), '0,0,0,0,0'); });
});
test('16.8 同一則多一筆、只換擁有者：沒作廢過的查得出來；作廢過的查不出來，照實記下', async (L, st) => {
  const b = await both15(L, st), more = (b, id) => ({ ...b, tries: [...b.tries, { ...b.tries.find(t => t.id === id), owner: 'copy' }] }); await with16(L, async M => { for (const o of b.outbox) is(`${o.status}：多一筆`, await both16(M, more(b, o.id)), NO16); is('空庫還是空的', await rows15(M), '0,0,0,0,0'); });
  await L.A('notify', note(st, 'exit:h3:v', 'h3', { until: T0 + 13 * MIN })); await L.A('sweep', { now: T0 + 12 * MIN }, '', { jump: 'claimed=90000' }); const v = await good16(L, '作廢過'); is('作廢，1 次', [v.outbox.find(o => o.id === 'exit:h3:v').status, v.outbox.find(o => o.id === 'exit:h3:v').tries], ['void', 1]); await with16(L, async M => is('界線：作廢過的多一筆，兩層都收', [await plant(M, more(v, 'exit:h3:v')), await re15(M, more(v, 'exit:h3:v'))], ['ok', 200]));
});
test('16.9 欄位型別、多欄少欄、不認得的狀態：備份檢查先擋或資料庫擋，都回同一種答案，空庫不留東西', async (L, st) => {
  // 送出紀錄照擁有者（隨機碼）排，不能拿「第一筆」：如果剛好是最後一次領取的，逐欄核對也會擋，就看不出型別檢查有沒有用。固定拿比較早的那一次
  const b = await both15(L, st), o = b.outbox[0], early = b.tries.find(t => t.id === o.id && t.owner !== o.owner); await with16(L, async M => {
    const plan = async y => (await M.A('plan', { backup: await seal(y) })).code; for (const [w, y] of [['通知的期限是小數', only16(b, o.id, { until: 0.5 })], ['通知的期限是文字', only16(b, o.id, { until: '9' })], ['通知的原因是數字', only16(b, o.id, { why: 1 })], ['通知少一欄', { ...b, outbox: b.outbox.map(x => without(x, 'why')) }], ['通知多一欄', only16(b, o.id, { zz: 1 })], ['送出紀錄的開始時間是空值', { ...b, tries: b.tries.map(t => (t === early ? { ...t, at: null } : t)) }], ['動作紀錄的時間是文字', { ...b, ops: b.ops.map((x, i) => (i ? x : { ...x, at: 'x' })) }], ['主要紀錄的時間是小數', { ...b, state: { ...b.state, at: 0.5 } }], ['停寫紀錄的時間是文字', { ...b, fence: { ...b.fence, closedAt: 'x' } }], ['整列是空值', { ...b, outbox: [null, ...b.outbox] }]]) is(`程式先擋：${w}`, [await plan(y), await re15(M, y)], ['backup', 'backup']);
    for (const [w, y] of [['日期格式不對', only16(b, o.id, { day: 'x' })], ['內容不是標準格式', only16(b, o.id, { need: 'x' })], ['不認得的結果', { ...b, tries: b.tries.map(t => (t.result === 'failed' ? { ...t, result: 'zz' } : t)) }]]) is(`資料庫擋，不是回「壞掉了」：${w}`, [(await plan(y)) === 'backup', (x => x.code)(await M.A('rebuild', { backup: await seal(y), op: 'rebuild-0001', confirm: (await seal(y)).sum, now: T0 }))], [false, 'backup']);
    is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('合法的', await re15(M, b), 200); is('已經有資料的，不能再重建一次', (await re15(M, b)) !== 200, true);
  });
});
test('16.10 界線：變回原本的，確認之後把那一筆的名稱換成另一個合法名稱，看不出來；內容真的不同的查得出來', async L => {
  await adm(L, 'freeze'); await put(L, 880); await L.A('touched'); await put(L, 1000); await ok(L); const swap = b => { const s = JSON.parse(b.fence.seen); return { ...b, fence: { ...b.fence, seen: S15(s.map((x, i) => (i === s.length - 1 ? { ...x, list: ['orders'] } : x))) } }; }; const b = clean(await L.A('backup')); await with16(L, async M => is('變回原本的：兩層都收', [await plant(M, swap(b)), await re15(M, swap(b))], ['ok', 200]));
  await put(L, 880); await ok(L); const c = clean(await L.A('backup')); await with16(L, async M => is('1000 變 880：兩層都擋', await both16(M, swap(c)), NO16)); await put(L, 1000); await L.A('touched'); is('現場：還沒確認時不能換', await dry1(L, ['UPDATE fence SET alarm = ?', S15({ ...JSON.parse((await Fn(L)).alarm), list: ['orders'] })]), '擋');
});

// ── 74a ── 補核對已經領過，次數不能是 0
// 先不知道、停用、恢復（作廢）、重排成不知道（0 次、還沒補核對），再補核對。how：send-no 沒送到、send-lost 結果不明、空的 = 送到
const again17 = async (L, st, how) => { await L.A('notify', ev(st)); await L.A('sweep', { now: T0 }, 'send-lost'); await adm(L, 'freeze'); await adm(L, 'open', { now: T0 + MIN }); await re16(L, T0 + 2 * MIN); const u = await good16(L, '重排後還沒補核對'); await L.A('sweep', { now: T0 + 7 * MIN }, how); return u; };
const of17 = b => { if (!b.outbox) return '沒有備份可看'; const o = b.outbox.find(o => o.id === E); return [o.status, o.extra, o.tries, b.tries.filter(t => t.id === E).length, b.tries.find(t => t.owner === o.owner).result]; };
const zero17 = async (L, w, b) => with16(L, async M => { for (const [n, v] of [['0', 0], ['-1', -1], ['2（超過這一輪）', 2]]) is(`${w}：次數改成 ${n}`, await both16(M, only16(b, E, { tries: v })), NO16); is('空庫還是空的', await rows15(M), '0,0,0,0,0'); is('空庫拿不到備份', (await M.A('backup')).s, 503); is('沒有新訊息', (await inbox(M)).length, 0); });
for (const [i, [how, w, status, result]] of [['send-no', '補核對沒送到', 'unknown', 'failed'], ['send-lost', '補核對結果不明', 'unknown', 'unknown'], ['', '補核對送到', 'checked', 'sent']].entries()) test(`17.${1 + i} 作廢重排後補核對，${w}：領過就至少 1 次，兩層都擋；還沒補核對的 0 次照樣合法`, async (L, st) => {
  const u = await again17(L, st, how); is('還沒補核對：不知道、0 次、1 筆', of17(u), ['unknown', 0, 0, 1, 'unknown']); const b = await good16(L, w); is(`${w}：1 次、2 筆`, of17(b), [status, 1, 1, 2, result]); await zero17(L, w, b);
  if (status !== 'unknown') return;
  await adm(L, 'freeze', { now: T0 + 8 * MIN }); await adm(L, 'open', { now: T0 + 9 * MIN }); const v = await good16(L, '再作廢'); is('再作廢：1 次、2 筆', of17(v), ['void', 1, 1, 2, result]); await zero17(L, '再作廢', v);
});
test('17.4 界線：作廢過的，複製最後一筆或以前那一筆、只換擁有者，查不出來，照實記下', async (L, st) => {
  await again17(L, st, 'send-no'); const b = clean(await L.A('backup')), o = b.outbox.find(o => o.id === E);
  for (const [w, t] of [['最後一筆（補核對）', b.tries.find(t => t.owner === o.owner)], ['以前那一筆', b.tries.find(t => t.owner !== o.owner)]]) { const y = { ...b, tries: [...b.tries, { ...t, owner: 'copy' }] }; await with16(L, async M => is(`界線：複製${w}，兩層都收`, [await plant(M, y), await re15(M, y)], ['ok', 200])); }
});

const ran = [], Q = T.filter(([n]) => !want || want.split(',').includes(n.split(' ')[0]));
await Promise.all(Array.from({ length: +process.env.JOBS || 3 }, async () => {
  for (let x; (x = Q.shift());) await who.run({ n: x[0], k: 0, t: Date.now() }, async () => {
    const t = Date.now(), [n, f, o] = x, L = await lab({ patch }), me = { test: n, done: false }; ran.push(me);
    try { await f(L, o.empty ? null : await fill(L)); is('沒有任何對外連線', L.net.n, 0); me.done = true; } catch (e) { broken.push({ test: n, error: String(e.message).slice(0, 300) }); }
    // 停在哪一步、有沒有等太久：0 = 還停著，1 = 已放行，-1 = 等太久自己走掉
    try { me.gates = (await L.db.prepare("SELECT tag, go FROM gate WHERE go <> 1").all()).results; } catch (e) { me.gates = []; if (!/no such table/.test(e.message)) broken.push({ test: n, error: '測具：讀不到暫停點 ' + String(e.message).slice(0, 200) }); }      // 只有「還沒建表」不算錯；建了卻讀不到，就不知道有沒有等太久
    if (me.gates.some(g => g.go === -1)) broken.push({ test: n, error: '測具：等太久沒有放行 ' + me.gates.filter(g => g.go === -1).map(g => g.tag).join('、') });
    me.ms = Date.now() - t; await L.end();
  });
}));
const red = seen0.filter(x => !x.ok), twice = seen0.length - new Set(seen0.map(x => x.id)).size;
// 固定的基準清單：每一項測試該有哪些斷言。跟它不一樣就是測具出錯，免得少了一條卻兩邊一起少。有意增減時用 WRITE_LIST=1 重寫，並在改動裡看得到
const LIST = new URL('list.json', import.meta.url), got = Object.fromEntries(T.map(([n]) => [n, seen0.filter(x => x.test === n).sort((a, b) => a.id.split('#')[1] - b.id.split('#')[1]).map(x => x.what)]));
if (process.env.WRITE_LIST && !want && !broken.length && !red.length) writeFileSync(LIST, JSON.stringify(got, null, 1) + '\n');
const list = JSON.parse(readFileSync(LIST, 'utf8')), names = want ? T.map(([n]) => n).filter(n => want.split(',').includes(n.split(' ')[0])) : [...new Set([...Object.keys(list), ...T.map(([n]) => n)])];
if (!process.env.PATCH || process.env.PATCH === '{}') for (const n of names) if (!broken.some(x => x.test === n) && JSON.stringify(list[n]) !== JSON.stringify(got[n])) broken.push({ test: n, error: '斷言跟固定的基準清單不一樣' });
// 結束代碼：0 全過、1 有斷言沒過、2 測具自己出錯（例外、編號重複、跟基準清單不一樣、一項都沒跑到）
const code = broken.length || twice || !seen0.length ? 2 : red.length ? 1 : 0;
if (process.env.OUT) process.stdout.write(JSON.stringify({ all: seen0.map(({ id, what, ok, got, need, ms }) => ({ id, what, ok, ms, ...(ok ? {} : { got, need }) })), ran, broken, code, end: `共 ${seen0.length}` }) + '\n');
else { console.log(`通過 ${seen0.length - red.length}，失敗 ${red.length}，測具例外 ${broken.length}`); for (const x of red) console.log(`✗ ${x.id} ${x.test}｜${x.what}：得到 ${x.got}，應該是 ${x.need}`.slice(0, 500)); for (const x of broken) console.log(`✗ ${x.test}｜測具例外：${x.error}`); }
process.exitCode = code;
