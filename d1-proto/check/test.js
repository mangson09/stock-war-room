// D1 隔離原型的測試。真的 workerd＋D1（本機），兩個獨立的 Worker，沒有網路，全部假資料
import { lab, fill, id, P, SWING, scan, row, inbox, out, sound, T0, MIN, D } from './lab.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { SCHEMA } from '../schema.js';
const want = process.env.ONLY, patch = process.env.PATCH ? JSON.parse(process.env.PATCH) : {}, T = [];
let ok = 0; const bad = [];
const who = new AsyncLocalStorage();
const is = (what, a, b = true) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else bad.push(`${who.getStore()}｜${what}：得到 ${JSON.stringify(a)}，應該是 ${JSON.stringify(b)}`); };
const test = (n, f, o = {}) => T.push([n, f, o]);
const sell = (st, p, x = {}) => ({ kind: 'sell', op: id('web'), head: st.head, now: T0, req: { id: p, price: 100, date: D }, ...x });
const edit = (st, p, shares, x = {}) => ({ kind: 'edit', op: id('web'), head: st.head, now: T0, req: { id: p, shares }, ...x });
const ids = st => st.data.swing.positions.map(p => p.id);
const act = L => L.filter(x => /賣|買|減碼|出場/.test(x.text)).length;
const wait = ms => new Promise(r => setTimeout(r, ms));
const raw = async (L, q, ...v) => { try { await L.db.prepare(q).bind(...v).run(); return 'ok'; } catch (e) { return (e.message.match(/D1P:\w+/) || [/constraint/i.test(e.message) ? '限制' : e.message])[0]; } };
const OPS = 'INSERT INTO ops (rev, op, base, baseOp, kind, ask, res, mode, data, sum, at) VALUES (?, ?, ?, ?, ?, \'x\', \'{}\', ?, ?, ?, 1)';

// ── 1 交易一致性 ──
test('1.1 掃描：持倉、掃描結果、成績、通知同一版提交', async (L, st) => {
  const r = await L.A('do', scan(st)), s = await L.A('state');
  is('存好、合格', [r.s, r.good, s.rev, s.okNow], [200, true, st.rev + 1, true]);
  is('持倉、成績都是新的', [s.data.swing.positions[0].last, s.data.runs[D].q], [101, 1]);
  is('通知排好，版本一樣', [(await out(L, 'close:' + D)).status, (await out(L, 'close:' + D)).rev], ['wait', s.rev]);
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
  is('再塞一列', await raw(L, `INSERT OR REPLACE INTO state VALUES (1, 0, 'init', 'frozen', '{}', 'x', 1)`), 'D1P:direct');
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
  await L.db.prepare('DROP TRIGGER state_nodel').run(); await L.db.prepare('DELETE FROM state').run(); await L.db.prepare(SCHEMA.find(x => x.includes('state_nodel'))).run();
  is('沒有主要紀錄：讀不到', [(await L.A('state')).code, (await L.A('state')).why], ['lost', 'none']);
  is('沒有主要紀錄：不能寫', (await L.A('do', sell(st, 'h1'))).code, 'lost');
  is('沒有主要紀錄：資料庫也擋', await raw(L, OPS, st.rev + 1, 'x-op', st.rev, st.head.split(':')[1], 'edit', 'live', '{}', 'x'), 'D1P:none');
});
test('1.5 內容被動過手腳：檢查碼對不起來就是讀不到', async L => {
  for (const n of ['state_guard']) await L.db.prepare('DROP TRIGGER ' + n).run();
  await L.db.prepare(`UPDATE state SET data = '{"swing":{"positions":[],"closed":[]}}'`).run();
  await L.db.prepare(SCHEMA.find(x => x.includes('state_guard'))).run();
  const r = await L.A('state'); is('不是 0 筆', [r.s, r.why, r.data === undefined], [503, 'sum', true]);
});

// ── 2 版本控制 ──
test('2.1 舊版本、未來版本、不存在的版本都不能寫', async (L, st) => {
  await L.A('do', edit(st, 'h1', 500));
  const s = await L.A('state'), bo = s.head.split(':')[1];
  is('舊的', [(await L.A('do', sell(st, 'h2'))).code, (await L.A('do', sell(st, 'h2'))).s], ['stale', 409]);
  is('未來的 99', (await L.A('do', sell(st, 'h2', { head: '99:' + bo }))).code, 'stale');
  is('號碼對、動作不對（時光倒流後的另一條線）', (await L.A('do', sell(st, 'h2', { head: s.rev + ':web-other' }))).code, 'stale');
  is('沒有帶版本', (await L.A('do', { ...sell(st, 'h2'), head: undefined })).code, 'bad');
  is('持倉不動', (await L.A('state')).head, s.head);
});
test('2.2 直接對資料庫塞 58 號檔的兩個例子', async (L, st) => {
  await L.A('do', edit(st, 'h1', 500)); await L.A('do', edit(await L.A('state'), 'h1', 600));
  const s = await L.A('state'), bo = s.head.split(':')[1];
  is('拿舊版本插入', await raw(L, OPS, s.rev, 'old-1', s.rev - 1, bo, 'edit', 'live', '{}', 'x'), 'D1P:stale');
  is('動作紀錄曾被清掉，仍然擋', await (async () => { await L.db.prepare('DROP TRIGGER ops_nodel').run(); await L.db.prepare('DELETE FROM ops WHERE rev = ?').bind(s.rev - 1).run(); return raw(L, OPS, s.rev - 1, 'old-2', s.rev - 2, bo, 'edit', 'live', '{}', 'x'); })(), 'D1P:stale');
  await L.db.prepare(SCHEMA.find(x => x.includes('ops_nodel'))).run();
  is('未來版本 99 → 100', await raw(L, OPS, 100, 'fut-1', 99, bo, 'edit', 'live', '{}', 'x'), 'D1P:stale');
  is('跳號', await raw(L, OPS, s.rev + 2, 'skip-1', s.rev, bo, 'edit', 'live', '{}', 'x'), '限制');
  is('重建歷史專用的欄位不能用來繞過', await raw(L, OPS.replace('at)', 'at, past)').replace(', 1)', ', 1, 1)'), s.rev + 1, 'past-1', s.rev, bo, 'edit', 'live', '{}', 'x'), 'D1P:past');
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
  const s = await L.db.prepare('SELECT * FROM state').first(), n = s.rev + 1, go = (kind, mode, data, sum, op = s.op, k = id('raw')) => raw(L, OPS, n, k, s.rev, op, kind, mode, data, sum);
  is('號碼對、動作編號不對', await go('edit', 'live', s.data, 'x', 'someone-else'), 'D1P:stale');
  is('停用順便改內容', await go('freeze', 'frozen', '{}', 'x'), 'D1P:data');
  is('狀態跟動作不合', await go('edit', 'frozen', s.data, s.sum), 'D1P:mode');
  is('動作編號用過', await go('edit', 'live', s.data, s.sum, s.op, s.op), 'D1P:dup');
  is('INSERT OR REPLACE 也擋', await raw(L, OPS.replace('INSERT', 'INSERT OR REPLACE'), n, s.op, s.rev, s.op, 'edit', 'live', s.data, s.sum), 'D1P:dup');
  is('內容不是 JSON', await go('edit', 'live', '壞的', 'x'), '限制');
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

test('3.5 讀完、還沒寫的空檔被別人先寫（固定重現）', async (L, st) => {
  const slow = L.A('do', edit(st, 'h1', 111), 'hold@2'); await wait(100); is('後來的先存好', (await L.B('do', edit(st, 'h2', 222))).s, 200);
  is('先讀的那個被擋', (await slow).code, 'stale'); const s = await L.A('state'); is('沒有互蓋', s.data.swing.positions.slice(0, 2).map(p => p.shares), [1000, 222]);
  const sc = L.A('do', scan(s), 'hold@2'); await wait(100); await L.B('do', edit(s, 'h1', 333)); const r = await sc, z = await L.A('state');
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
  is('回舊結果', [r.again, r.good], [true, true]); is('通知只有一列', (await L.db.prepare('SELECT count(*) n FROM outbox').first()).n, 1);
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
  const W = await Promise.all(Array.from({ length: 20 }, (_, k) => (k % 2 ? L.A : L.B)('sweep', { now: T0 + MIN }, 'hold@2'))); is('20 個都看到要送、都去搶，1 個拿到，其他安靜離開', ['sent', 'skip'].map(k => W.filter(r => r.s === 200 && r.log[0] && r.log[0][1] === k).length), [1, 19]);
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
    const s = await L.A('state'), p = s.data.swing.positions[0], n = { id: `exit:${p.id}:${k}`, kind: 'exit', need: { id: p.id, pv: s.pv[p.id] }, until: T0 + 600 * MIN };
    await L.A('notify', { notes: [n], now: T0 });
    const [, e] = await Promise.all([L.A('sweep', { now: T0 }), L.B('do', edit(s, p.id, 2000 + k))]);
    is('修改有存', e.s, 200);
    const r = await out(L, n.id), was = (await inbox(L)).some(x => x.id === n.id);
    is('送出的一定是當時那一版；修改先存好就一定不送', [was, r.sentRev], [r.status === 'sent', r.status === 'sent' ? s.rev : r.sentRev]);
    await L.A('sweep', { now: T0 }); const z = await out(L, n.id);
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
  const s = await L.A('state'); await L.A('notify', { now: T0, notes: [{ id: 'exit:h2:old', kind: 'exit', need: { id: 'h2', pv: s.pv.h2 }, until: T0 + MIN }] });
  await L.A('sweep', { now: T0 + MIN }); is('過期', (await out(L, 'exit:h2:old')).status, 'wait'); is('沒有送', (await inbox(L)).length, 0);
});
test('6.8 送出後的晚到結果：不蓋掉別人的，也不會讓已送變回沒送', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 });
  is('已送是終點', await raw(L, `UPDATE outbox SET status = 'wait'`), 'D1P:done');
  await L.A('notify', { now: T0, notes: [{ id: 'close:' + D, kind: 'close', need: { date: D }, until: T0 + 900 * MIN }] });
  await L.A('sweep', { now: T0 + 10 * MIN }); is('同一天再排一次也不重送', (await inbox(L)).length, 1);
});
test('6.9 賣掉之後：排著的盤中提醒作廢', async (L, st) => {
  await L.A('notify', { now: T0, notes: [{ id: 'exit:h1:x', kind: 'exit', need: { id: 'h1', pv: st.pv.h1 }, until: T0 + 60 * MIN }] });
  await L.B('do', sell(st, 'h1')); await L.A('sweep', { now: T0 + MIN }); is('作廢、沒送', [(await out(L, 'exit:h1:x')).status, (await inbox(L)).length], ['void', 0]);
});

test('6.10 文字寫好、還沒取得資格的空檔被改（固定重現）', async (L, st) => {
  await L.A('do', broke(st)); const s = await L.A('state'), slow = L.A('sweep', { now: T0 }, 'hold@2'); await wait(100); await L.B('do', edit(s, 'h1', 500));
  is('這一輪不送', [(await slow).log[0][1], (await inbox(L)).length], ['skip', 0]); await L.A('sweep', { now: T0 }); is('下一輪照新內容，沒有叫賣', [(await inbox(L)).length, act(await inbox(L))], [1, 0]);
});
test('6.11 送出很慢，晚到的「已送」：已經補過核對就不改成已送；還沒補就改', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-lost'); const r = await out(L, 'close:' + D);
  await L.A('sweep', { now: T0 + 4 * MIN }); is('核對用掉', (await out(L, 'close:' + D)).status, 'checked'); is('換了發送編號，舊的寫不進來', (await out(L, 'close:' + D)).owner !== r.owner);
  is('不能把疑問擦掉', await raw(L, `UPDATE outbox SET unsure = NULL`), 'D1P:done');
});
test('6.12 正在送的時候，別人不能再搶一次', async (L, st) => {
  await L.A('do', broke(st)); const slow = L.A('sweep', { now: T0 }, 'send-slow'); await wait(150);
  is('資料庫也擋', await raw(L, `UPDATE outbox SET status = 'sending', owner = 'x'`), 'D1P:busy'); await slow; is('一則', (await inbox(L)).length, 1);
});
test('6.13 準時合格只算「平台確定收到、合格的那一版」', async () => {
  const { onTime } = await import('../domain.js'), g = { status: 'sent', q: 1, okAt: 5 };
  is('正例和反例', [g, { ...g, q: 0 }, { ...g, status: 'checked' }, { ...g, status: 'unknown' }, { ...g, okAt: 11 }, null].map(x => onTime(x, 10)), [true, false, false, false, false, false]);
});

test('6.14 可能送到過的疑問擦不掉', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-lost'); is('不知道', (await out(L, 'close:' + D)).unsure > 0);
  is('擦掉疑問', await raw(L, `UPDATE outbox SET unsure = NULL, status = 'wait'`), 'D1P:doubt');
});

// ── 7 停用、恢復 ──
test('7.1 停用那一刻起，正在路上的寫入和發送全部擋下', async (L, st) => {
  await L.A('do', broke(st)); const s = await L.A('state');
  const R = await Promise.all([L.A('freeze', { op: 'freeze-0001', now: T0 }), ...Array.from({ length: 10 }, (_, k) => L.B('do', edit(s, 'h2', 10 + k))), L.B('sweep', { now: T0 })]);
  const z = await L.A('state'); is('停用了', [R[0].s, z.mode], [200, 'frozen']);
  const n = (await inbox(L)).length;
  is('之後不能寫', (await L.A('do', sell(z, 'h1'))).code, 'frozen'); await L.A('sweep', { now: T0 + 9 * MIN }); is('之後不發', (await inbox(L)).length, n);
  is('規則都成立', await sound(L), []);
});
test('7.2 恢復：核對過的內容不一樣就不恢復；停用前排的作廢；恢復後新的照送', async (L, st) => {
  await L.A('do', broke(st)); await L.A('freeze', { op: 'freeze-0001', now: T0 + MIN }); const s = await L.A('state');
  is('核對碼不對', (await L.A('open', { op: 'open-000001', sum: 'x', now: T0 })).code, 'data');
  is('恢復', (await L.A('open', { op: 'open-000002', sum: s.sum, now: T0 + 2 * MIN })).s, 200);
  await L.A('sweep', { now: T0 + 3 * MIN }); is('舊的不送', [(await inbox(L)).length, (await out(L, 'close:' + D)).status], [0, 'void']);
  const t = await L.A('state'); await L.A('do', { ...scan(t, [row(P(1)), row(P(2)), row(P(3))], { made: T0 + 4 * MIN }), now: T0 + 5 * MIN });
  await L.A('sweep', { now: T0 + 6 * MIN }); is('恢復後重新算的照送', (await inbox(L)).length, 1);
});
test('7.3 停用時正在送的：恢復後最多一則核對', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }, 'send-crash'); await L.A('freeze', { op: 'freeze-0001', now: T0 }); const s = await L.A('state');
  await L.A('open', { op: 'open-000001', sum: s.sum, now: T0 + 10 * MIN }); const t = await L.A('state');
  await L.A('do', { ...scan(t, [row(P(1), { last: 80, stop: 90 }), row(P(2)), row(P(3))], { made: T0 + 11 * MIN }), now: T0 + 12 * MIN });
  for (let k = 13; k < 60; k++) await L.A('sweep', { now: T0 + k * MIN });
  const I = await inbox(L); is('買賣只有當初那一次', [I.length, act(I)], [2, 1]);
});

test('7.4 停用中不能排通知', async (L, st) => {
  await L.A('freeze', { op: 'freeze-0001' }); const s = await L.A('state');
  is('擋', (await L.A('notify', { now: T0, notes: [{ id: 'exit:h1:x', kind: 'exit', need: { id: 'h1', pv: s.pv.h1 }, until: T0 + 60 * MIN }] })).code, 'stale'); is('沒有排', await out(L, 'exit:h1:x'), null);
});

// ── 8 備份、復原 ──
test('8.1 備份是同一個時間點，邊寫邊備份也對得起來', async (L, st) => {
  const w = (async () => { for (let k = 0; k < 15; k++) { const s = await L.A('state'); await L.A('do', edit(s, 'h1', 100 + k)); } })(), B = [];
  for (let k = 0; k < 8; k++) B.push(await L.B('backup')); await w;
  const { checkBackup } = await import('../store.js');
  for (const { s, ...b } of B) is('備份通過檢查', (await checkBackup(b).catch(e => e.message)).head, b.head);
  is('備份的過程有寫入', new Set(B.map(b => b.head)).size > 1);
});
test('8.2 復原到舊備份：版本往前走，列出會不見的動作，舊網頁和舊重試都認得', async (L, st) => {
  const { s: _, ...b } = await L.A('backup'), a = sell(st, 'h1'); await L.A('do', a);
  is('沒停用不能復原', (await L.A('restore', { backup: b, op: 'restore-001' })).code, 'mode');
  const s = await L.A('state'); await L.A('freeze', { op: 'freeze-0001' }); const r = await L.A('restore', { backup: b, op: 'restore-001' }), z = await L.A('state');
  is('內容回到備份', [r.s, z.data, z.mode], [200, st.data, 'frozen']); is('版本往前', z.rev > s.rev); is('列出不見的動作', r.later.map(x => x.kind), ['sell']);
  is('重複按復原不重做', (await L.A('restore', { backup: b, op: 'restore-001' })).again, true);
  await L.A('open', { op: 'open-000001', sum: z.sum });
  is('備份之前的網頁', (await L.A('do', sell(st, 'h2'))).code, 'stale'); is('當初的賣出重試：回當初結果，不會再賣', [(await L.A('do', a)).again, ids(await L.A('state')).length], [true, 3]);
  is('規則都成立', await sound(L), []);
});
test('8.3 壞掉、少一塊、被改過、別人的備份：都不能用', async (L, st) => {
  await L.A('do', edit(st, 'h1', 500));
  const { s: _, ...b } = await L.A('backup'); await L.A('freeze', { op: 'freeze-0001' }); const h = (await L.A('state')).head;
  for (const [n, x] of [['改內容', { ...b, state: { ...b.state, data: b.state.data.replace('500', '900') } }], ['少動作', { ...b, ops: b.ops.slice(1) }], ['少一張表', { ...b, outbox: undefined }], ['空的', {}]]) is(n, (await L.A('restore', { backup: x, op: id('restore') })).code, 'backup');
  const M = await lab({ patch }); try { await M.kv.put('swing', JSON.stringify(SWING(2))); await M.kv.put('orders', '{}'); await M.A('install', {}); await M.A('in', { op: 'other-import' }); await M.A('golive', { op: 'other-golive' }); const { s: _2, ...o } = await M.A('backup'); is('別的資料庫', (await L.A('restore', { backup: o, op: id('restore') })).code, 'backup'); } finally { await M.end(); }
  is('都沒動到', (await L.A('state')).head, h);
});
test('8.4 整個資料庫不見：在新的資料庫重建，已送過的不重送，舊重試認得', async (L, st) => {
  await L.A('do', broke(st)); await L.A('sweep', { now: T0 }); const s = await L.A('state'), a = sell(s, 'h2', { now: T0 }); await L.A('do', a);
  const { s: _, ...b } = await L.A('backup'), M = await lab({ patch });
  try {
    await M.A('install', {}); is('有內容的不能重建', (await M.A('rebuild', { backup: b })).s !== 200);
    await M.db.prepare('DROP TRIGGER state_nodel').run(); await M.db.prepare('DELETE FROM state').run(); await M.db.prepare(SCHEMA.find(x => x.includes('state_nodel'))).run();
    const r = await M.A('rebuild', { backup: b }), z = await M.A('state'); is('重建、停用中、內容一樣', [r.s, r.mode, r.head, z.data], [200, 'frozen', b.head, (await L.A('state')).data]);
    await M.A('open', { op: 'open-000001', sum: z.sum, now: T0 + MIN }); is('舊重試', (await M.A('do', a)).again, true);
    const t = await M.A('state'); await M.A('do', { ...scan(t, [row(P(1), { last: 80, stop: 90 }), row(P(3))], { made: T0 + 2 * MIN }), now: T0 + 3 * MIN }); await M.A('sweep', { now: T0 + 4 * MIN });
    is('同一天的收盤整理已送過，不重送', (await inbox(M)).length, 0); is('規則都成立', await sound(M), []);
  } finally { await M.end(); }
});

test('8.5 備份的每一道檢查各自有效', async (L, st) => {
  await L.A('do', scan(st)); await L.A('do', edit(await L.A('state'), 'h1', 500)); const { s: _, ...b } = await L.A('backup'), { checkBackup, sha, canon } = await import('../store.js');
  const seal = async x => { const { sum, ...y } = x; return { ...y, sum: await sha(canon(y)) }; };
  {
    const put = async x => (await L.A('restore', { backup: x, op: id('restore') })).code;
    is('通知被改、其他都對', await put({ ...b, outbox: b.outbox.map(o => ({ ...o, status: 'sent' })) }), 'backup');
    const L2 = await L.A('restore', { backup: await seal({ ...b, ops: b.ops.slice(0, -1) }), op: id('restore') }); is('少最後一個動作、檢查碼重算過', L2.error, '這份備份不能用：動作紀錄不連續');
    is('原本的那份是好的', (await checkBackup(b)).head, b.head);
  }
});

// ── 9 KV 搬進來、退回去 ──
test('9.1 KV 讀不到、壞掉：不搬，也不當成 0 筆', async L => {
  await L.A('install', {});
  is('沒有 swing', (await L.A('in', { op: id('imp') })).code, 'kv'); await L.kv.put('orders', '{}'); await L.kv.put('swing', '{"positions":[{"id":"x"}],"closed":[]}');
  is('有一筆壞', (await L.A('in', { op: id('imp') })).code, 'kv'); is('還是停用、版本 0', [(await L.A('state')).mode, (await L.A('state')).rev], ['frozen', 0]);
}, { empty: true });
test('9.2 匯入之後 KV 又被舊程式改：不切換，重新匯入才行', async L => {
  await L.A('install', {}); await L.kv.put('orders', '{}'); await L.kv.put('swing', JSON.stringify(SWING(3))); await L.A('in', { op: 'import-000001' });
  is('匯入後還是停用', (await L.A('do', sell(await L.A('state'), 'h1'))).code, 'frozen');
  await L.kv.put('swing', JSON.stringify(SWING(2))); is('不切換', (await L.A('golive', { op: 'golive-000001' })).code, 'kv');
  await L.A('in', { op: 'import-000002' }); is('重新匯入後切換', (await L.A('golive', { op: 'golive-000002' })).s, 200); is('2 筆', ids(await L.A('state')).length, 2);
}, { empty: true });
test('9.3 切換後舊程式還在寫 KV：找得出來，D1 不受影響', async (L, st) => {
  is('沒動', (await L.A('touched')).list, []); await L.kv.put('swing', '{}'); is('找出來', (await L.A('touched')).list, ['swing']); is('D1 不變', (await L.A('state')).head, st.head);
});
test('9.4 退回 KV：帶著 D1 期間的修改，逐項相同才退役', async (L, st) => {
  const k0 = await L.kv.get('swing'); await L.A('do', sell(st, 'h1'));
  is('沒停用不能退，KV 也還沒動', [(await L.A('back', { op: 'back-000001' })).code, (await L.kv.get('swing')) === k0], ['mode', true]); await L.A('do', edit(await L.A('state'), 'h2', 500)); await L.A('freeze', { op: 'freeze-0001' });
  const s = await L.A('state'), r = await L.A('back', { op: 'back-000001' }), k = await L.kv.get('swing', 'json');
  is('列出新增的動作', [r.s, r.added.map(x => x.kind)], [200, ['sell', 'edit']]); is('KV 有賣出和修改', [k.positions, k.closed.length], [s.data.swing.positions, 1]);
  const z = await L.A('state'); is('D1 退役，不能再寫、不能恢復', [z.mode, (await L.A('do', sell(z, 'h2'))).code, (await L.A('open', { op: id('open'), sum: z.sum })).code], ['retired', 'frozen', 'frozen']);
});
test('9.5 退回時 KV 已被別人改過：停下來，不蓋掉', async (L, st) => {
  await L.A('freeze', { op: 'freeze-0001' }); await L.kv.put('orders', '{"at":9,"rows":[]}'); is('停', (await L.A('back', { op: 'back-000001' })).code, 'kv');
  is('KV 沒被蓋、D1 還沒退役', [(await L.kv.get('orders', 'json')).at, (await L.A('state')).mode], [9, 'frozen']);
});

test('9.6 掛單表讀不到：說讀不到，不搬', async L => {
  await L.A('install', {}); await L.kv.put('swing', JSON.stringify(SWING(3))); const r = await L.A('in', { op: 'import-000001' }); is('擋', [r.code, /讀不到 orders/.test(r.error)], ['kv', true]);
}, { empty: true });
test('9.7 KV 改了又內容相同、只差格式：一樣要重新匯入', async L => {
  await L.A('install', {}); await L.kv.put('orders', '{}'); await L.kv.put('swing', JSON.stringify(SWING(3))); await L.A('in', { op: 'import-000001' });
  await L.kv.put('swing', JSON.stringify(SWING(3), null, 1)); is('不切換', /又被改過/.test((await L.A('golive', { op: 'golive-000001' })).error), true);
}, { empty: true });
test('9.8 匯入的內容跟 KV 不一樣：逐項比對擋下來，並指出是哪一筆', async L => {
  await L.A('install', {}); await L.kv.put('orders', '{}'); await L.kv.put('swing', JSON.stringify(SWING(3))); await L.A('in', { op: 'import-000001' });
  const { s: _, ...b } = await L.A('backup'), { sha, canon } = await import('../store.js'), d = JSON.parse(b.state.data); d.swing.positions[1].shares = 7;
  const data = JSON.stringify(d), sum = await sha(data); await L.db.prepare('DROP TRIGGER state_guard').run(); await L.db.prepare('UPDATE state SET data = ?, sum = ?').bind(data, sum).run(); await L.db.prepare(SCHEMA.find(x => x.includes('state_guard'))).run();
  is('不切換', (await L.A('golive', { op: 'golive-000001' })).error, '比對不一樣，沒有切換：positions:h2');
}, { empty: true });
test('9.9 啟用後有修改，再匯入舊的 KV：擋下來', async (L, st) => {
  await L.A('do', sell(st, 'h1')); await L.A('freeze', { op: 'freeze-0001' }); const s = await L.A('state');
  is('擋', (await L.A('in', { op: 'import-000009' })).code, 'kv'); is('賣出還在', [(await L.A('state')).head, ids(await L.A('state')).length], [s.head, 2]);
  await L.A('back', { op: 'back-000001' }); is('退回 KV 之後可以重新匯入', (await L.A('in', { op: 'import-000010' })).s, 200); is('內容還是 2 筆', ids(await L.A('state')).length, 2);
});
test('9.10 退回時 KV 只寫了一半就中斷：可以接著做完', async (L, st) => {
  await L.A('do', sell(st, 'h1')); await L.A('freeze', { op: 'freeze-0001' }); const s = await L.A('state');
  await L.kv.put('swing', JSON.stringify(s.data.swing)); is('接著退回', (await L.A('back', { op: 'back-000001' })).s, 200); is('退役', (await L.A('state')).mode, 'retired');
});

const Q = T.filter(([n]) => !want || want.split(',').includes(n.split(' ')[0]));
await Promise.all(Array.from({ length: +process.env.JOBS || 3 }, async () => {
  for (let x; (x = Q.shift());) await who.run(x[0], async () => {
    const [n, f, o] = x, L = await lab({ patch });
    try { await f(L, o.empty ? null : await fill(L)); is('沒有任何對外連線', L.net.n, 0); } catch (e) { bad.push(`${n}｜出錯：${e.message}`); } finally { await L.end(); }
  });
}));
console.log(`通過 ${ok}，失敗 ${bad.length}`); for (const b of bad) console.log('✗ ' + b.slice(0, 500));
process.exit(bad.length ? 1 : 0);
