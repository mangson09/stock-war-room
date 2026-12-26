// D1 隔離原型：讀、寫、送通知、備份、復原。資料內容長什麼樣在 domain.js，這裡不管
import { SCHEMA, NAMES } from './schema.js';

export const LEASE = 3 * 60000, GAP = 50000, MAX_TRY = 6, KEEP = 30 * 86400000, KEEP_OUT = 60 * 86400000;
const te = new TextEncoder();
export async function sha(text) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(text)))].map(x => x.toString(16).padStart(2, '0')).join(''); }
// 順序固定的 JSON：同樣的要求，欄位順序不同也算同一個
export const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(a => [a, x[a]])) : x));
export const stop = (code, msg, more) => Object.assign(new Error(msg), { code, ...more });
const TXT = {
  stale: '沒有存。資料剛剛被改過，請重新整理、看過現在的內容再按一次',
  frozen: '沒有存。系統停用中，現在不能修改',
  none: '沒有存。資料庫裡沒有主要紀錄，不能當成空的', mode: '沒有存。現在的狀態不能做這個動作', data: '沒有存。這個動作不可以改到內容',
  unknown: '不確定有沒有存進去。請用同一個動作再試一次，不會重複做', reused: '沒有存。這個動作編號已經用在別的內容上',
  lost: '現在讀不到資料，不能修改，也不發買賣提醒',
};
const codeOf = e => (String(e && e.message).match(/D1P:(\w+)/) || [])[1];
// 不用 withSession：官方文件說沒有用 Sessions API 的查詢全部由主資料庫執行，不會讀到還沒更新的複本。用了 first-primary，只有第一個查詢保證到主資料庫
export const headOf = s => `${s.rev}:${s.op}`;

// ── 建表和檢查 ──
export async function install(db) {
  await db.batch(SCHEMA.map(x => db.prepare(x)));
}
// 規則少一條，防覆蓋就是假的。所以每個入口都先確認資料表和觸發器跟程式裡寫的一字不差
const checkStmt = db => db.prepare(`SELECT name, sql FROM sqlite_master WHERE name IN (${NAMES.map(() => '?').join(',')})`).bind(...NAMES);
function checkSchema(rows) {
  const M = new Map(rows.map(r => [r.name, r.sql])), bad = NAMES.filter((n, i) => M.get(n) !== SCHEMA[i]);
  if (bad.length) throw stop('schema', '資料庫的規則不完整或被改過（' + bad.join('、') + '），全部停用');
}
export async function start(db, now) {      // 全新的資料庫：版本 0、停用、空的。要匯入才會有內容
  await db.prepare(`INSERT INTO state (one, rev, op, mode, data, sum, at) VALUES (1, 0, 'init', 'frozen', '{}', ?, ?)`).bind(await sha('{}'), now).run();
}

// ── 讀 ── 讀不到、壞掉、沒有：都丟出 lost，絕對不回空的持倉
async function parse(row) {
  if (!row) throw stop('lost', TXT.lost, { why: 'none' });
  if (await sha(row.data) !== row.sum) throw stop('lost', TXT.lost, { why: 'sum' });
  return { rev: row.rev, op: row.op, mode: row.mode, at: row.at, text: row.data, sum: row.sum, data: JSON.parse(row.data), head: headOf(row) };
}
const guardDb = async f => { try { return await f(); } catch (e) { throw e.code ? e : stop('lost', TXT.lost, { why: 'error', from: String(e.message).slice(0, 200) }); } };
export const load = db => guardDb(async () => {
  const s = db, [c, r] = await s.batch([checkStmt(s), s.prepare('SELECT * FROM state')]);
  checkSchema(c.results);
  return parse(r.results[0]);
});

// ── 寫 ──
//   op  動作編號，由按下按鈕的那一邊產生。同一個動作重試，一定用同一個編號
//   req 要求的內容；同一個編號、內容不同會拒絕
//   head 網頁看到的版本。給了就一定要等於現在的版本。掃描不給：它每次重新讀、重新審，最多 3 次
//   apply(現在的內容) → { data 新內容, res 要回給呼叫的人的結果, notes 要一起排進去的通知 }
const insOp = (db, o) => db.prepare('INSERT INTO ops (rev, op, base, baseOp, kind, ask, res, mode, data, sum, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(o.base + 1, o.op, o.base, o.baseOp, o.kind, o.ask, o.res, o.mode, o.data, o.sum, o.at);
const insNote = (db, n, rev, now) => db.prepare(`INSERT INTO outbox (id, kind, need, rev, made, until, status) VALUES (?, ?, ?, ?, ?, ?, 'wait')
  ON CONFLICT (id) DO UPDATE SET need = excluded.need, rev = excluded.rev, made = excluded.made,
    until = CASE WHEN status = 'void' THEN excluded.until ELSE until END,
    tries = CASE WHEN status = 'void' THEN 0 ELSE tries END,
    status = CASE WHEN status <> 'void' THEN status WHEN unsure IS NULL THEN 'wait' ELSE 'unknown' END
  WHERE status IN ('wait', 'failed') OR (status = 'void' AND extra = 0 AND excluded.made > voidAt)`).bind(n.id, n.kind, JSON.stringify(n.need || {}), rev, now, n.until);
export const commit = (db, { op, kind, req, head, apply, now, tries = 3 }) => guardDb(async () => {
  if (!/^[\w:.-]{8,120}$/.test(op || '')) throw stop('bad', '沒有存。缺少動作編號');
  const ask = await sha(canon({ kind, req, head: head ?? null })), s = db;
  const past = async () => {      // 這個動作做過了嗎？做過就回當初的結果
    const r = await s.prepare('SELECT rev, op, ask, res FROM ops WHERE op = ?').bind(op).first();
    if (r && r.ask !== ask) throw stop('reused', TXT.reused);
    return r ? { ...JSON.parse(r.res), rev: r.rev, head: headOf(r), again: true } : null;
  };
  let err;
  for (let k = 0; k < (head === undefined ? tries : 1); k++) {
    const old = await past();
    if (old) return old;
    const cur = await load(s);
    if (head !== undefined && head !== cur.head) throw stop('stale', TXT.stale, { head: cur.head });
    const out = apply(structuredClone(cur.data), cur), data = JSON.stringify(out.data), rev = cur.rev + 1, mode = { freeze: 'frozen', import: 'frozen', restore: 'frozen', retire: 'retired' }[kind] || 'live';
    const L = [insOp(s, { base: cur.rev, baseOp: cur.op, op, kind, ask, res: JSON.stringify(out.res || {}), mode, data, sum: await sha(data), at: now }),
      ...(out.notes || []).map(n => insNote(s, n, rev, now)),
      // 恢復使用時，停用之前排的全部作廢。可能已經送到的先記下 unsure，以後最多只補一則核對
      ...(kind === 'open' ? [s.prepare(`UPDATE outbox SET unsure = CASE WHEN status IN ('sending', 'unknown') THEN COALESCE(unsure, at) ELSE unsure END, status = 'void', voidAt = ?, why = '停用之前排的' WHERE status IN ('wait', 'failed', 'sending', 'unknown')`).bind(now)] : [])];
    try { await s.batch(L); return { ...(out.res || {}), rev, head: `${rev}:${op}` }; }
    catch (e) {
      err = codeOf(e);
      if (err === 'stale' || err === 'dup') continue;      // 剛好被別人先寫：下一圈會先查自己是不是其實寫進去了
      if (err) throw stop(err, TXT[err] || '沒有存（' + err + '）');
      // 沒有說原因的失敗（斷線、逾時）：查一次自己的編號。查到就是成功；查不到也不能說沒存，因為可能還在路上
      const r = await past().catch(x => { if (x.code === 'reused') throw x; return null; });
      if (r) return r;
      throw stop('unknown', TXT.unknown, { from: String(e.message).slice(0, 200) });
    }
  }
  const last = await past();
  if (last) return last;
  throw stop('stale', TXT.stale);
});
// 只排通知，不改持倉（盤中提醒）。要是現在這一版、而且使用中
export const enqueue = (db, notes, cur, now) => guardDb(async () => {
  try { await db.batch(notes.map(n => insNote(db, n, cur.rev, now))); } catch (e) { if (codeOf(e)) throw stop(codeOf(e), TXT.stale); throw e; }
});

// ── 送 ──
//   先後次序：以「取得發送資格」那一刻為準。之前存好的修改一定算進去；之後才存的，這一則已經收不回來
//   render(通知, 現在的內容, { extra }) → { text, q } 或 { why } 代表不用送了
//   send(text) 成功就回來；明確沒送到丟 { sure: true }；其他一律當成不知道
export const sweep = (db, { now, render, send, token = () => crypto.randomUUID(), limit = 20, clock = () => now }) => guardDb(async () => {
  const s = db, log = [];
  const [c, , st, due] = await s.batch([checkStmt(s),
    s.prepare(`UPDATE outbox SET status = 'unknown', unsure = COALESCE(unsure, at) WHERE status = 'sending' AND at <= ?`).bind(now - LEASE),      // 送到一半沒有下文的
    s.prepare('SELECT * FROM state'),
    s.prepare(`SELECT * FROM outbox WHERE status IN ('wait', 'failed', 'unknown') AND until > ?1 AND (status = 'wait' OR (status = 'failed' AND tries < ?2 AND at <= ?3) OR (status = 'unknown' AND extra = 0 AND at <= ?4)) ORDER BY made, id LIMIT ?5`).bind(now, MAX_TRY, now - GAP, now - LEASE, limit)]);
  checkSchema(c.results);
  const cur = await parse(st.results[0]);
  if (cur.mode !== 'live') return { stopped: cur.mode, log };
  for (const n of due.results) {
    const extra = n.status === 'unknown' ? 1 : 0, r = render({ ...n, need: JSON.parse(n.need) }, cur.data, { extra });
    const same = `id = ? AND status = ? AND tries = ? AND until > ? AND EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND rev = ? AND op = ?)`, t0 = clock(), key = [n.id, n.status, n.tries, t0, cur.rev, cur.op];
    if (r.why) { const x = await s.prepare(`UPDATE outbox SET status = 'void', voidAt = ?, why = ? WHERE ${same}`).bind(t0, r.why, ...key).run(); log.push([n.id, x.meta.changes ? 'void' : 'skip']); continue; }
    const owner = token();
    const [got] = await s.batch([
      s.prepare(`UPDATE outbox SET status = 'sending', tries = tries + 1, at = ?, owner = ?, sentRev = ?, q = ?, extra = ? WHERE ${same} RETURNING id`).bind(t0, owner, cur.rev, r.q ?? null, extra, ...key),
      s.prepare('INSERT INTO tries (owner, id, rev, extra, at) SELECT owner, id, sentRev, extra, at FROM outbox WHERE owner = ?').bind(owner)]);
    if (!got.results.length) { log.push([n.id, 'skip']); continue; }      // 別人先拿到，或持倉剛改過：這一輪不送，下一輪照新的內容重寫
    let result;
    try { await send(r.text, n); result = 'sent'; } catch (e) { if (e.crash) throw e; result = e.sure ? 'failed' : 'unknown'; }
    log.push([n.id, await finish(s, n.id, owner, result, clock()).catch(() => 'unrecorded')]);
  }
  return { log };
});
// 記結果。晚到的也收：拿的是自己那一次的編號，不會蓋掉別人的
async function finish(s, id, owner, result, now) {
  const L = [s.prepare('UPDATE tries SET result = ?, doneAt = ? WHERE owner = ? AND result IS NULL').bind(result, now, owner)];
  if (result === 'sent') L.push(s.prepare(`UPDATE outbox SET status = CASE WHEN extra = 1 THEN 'checked' ELSE 'sent' END, okAt = ? WHERE id = ? AND owner = ? AND status IN ('sending', 'unknown', 'void')`).bind(now, id, owner));
  else L.push(s.prepare(`UPDATE outbox SET status = CASE WHEN ?1 = 'failed' AND extra = 0 THEN 'failed' ELSE 'unknown' END, unsure = CASE WHEN ?1 = 'failed' AND extra = 0 THEN unsure ELSE COALESCE(unsure, at) END WHERE id = ?2 AND owner = ?3 AND status = 'sending'`).bind(result, id, owner));
  for (let k = 0; ; k++) try { await s.batch(L); return result; } catch (e) { if (k) throw e; }
}

// ── 備份、檢查、復原 ──
//   整份在同一筆交易裡讀完，四張表是同一個時間點
export const backup = (db, now) => guardDb(async () => {
  const s = db, [c, st, ops, out, tr] = await s.batch([checkStmt(s), ...['state', 'ops', 'outbox', 'tries'].map(t => s.prepare(`SELECT * FROM ${t} ORDER BY 1`))]);
  checkSchema(c.results);
  const cur = await parse(st.results[0]), b = { v: 1, at: now, state: st.results[0], ops: ops.results.map(o => ({ ...o, data: null })), outbox: out.results, tries: tr.results };
  return { ...b, head: cur.head, sum: await sha(canon({ ...b, head: cur.head })) };
});
export async function checkBackup(b) {
  const bad = m => { throw stop('backup', '這份備份不能用：' + m); };
  if (!b || b.v !== 1 || !b.state || !['ops', 'outbox', 'tries'].every(k => Array.isArray(b[k]))) bad('不完整');
  const { sum, ...x } = b;
  if (sum !== await sha(canon(x))) bad('內容跟檢查碼對不起來');
  const cur = await parse(b.state).catch(() => bad('主要紀錄壞掉'));
  if (cur.head !== b.head || cur.rev !== b.ops.length || b.ops.some((o, i) => o.rev !== i + 1 || (i && o.baseOp !== b.ops[i - 1].op)) || (b.ops.length && b.ops.at(-1).op !== cur.op)) bad('動作紀錄不連續');
  return cur;
}
// 復原到同一個資料庫：先停用。舊內容當成一個「新動作」寫進去，版本號往前走，不會倒退。回傳備份之後做過、這次會不見的動作
export async function restore(db, b, { op, now }) {
  const old = await checkBackup(b), cur = await load(db);
  const { results: later } = await db.prepare(`SELECT rev, kind, at FROM ops WHERE rev > ? AND kind NOT IN ('freeze', 'open') ORDER BY rev`).bind(old.rev).all();
  if (old.rev > cur.rev || (old.rev > 0 && (await db.prepare('SELECT op FROM ops WHERE rev = ?').bind(old.rev).first('op')) !== old.op)) throw stop('backup', '這份備份不是這個資料庫的，不能直接復原');
  return commit(db, { op, kind: 'restore', req: { sum: b.sum }, now, apply: () => ({ data: old.data, res: { from: old.rev, later } }) });
}
// 資料庫整個不見：在全新的資料庫重建。動作紀錄和送出紀錄一起帶回來，所以舊的重試、已送過的通知都還認得
//   重建完一定是停用狀態，核對過才能恢復
export async function rebuild(db, b) {
  await checkBackup(b);
  const put = (t, rows) => {
    if (!rows.length) return [];
    const K = Object.keys(rows[0]), L = [];
    for (let i = 0; i < rows.length; i += 200) L.push(db.prepare(`INSERT INTO ${t} (${K.join(',')}) SELECT ${K.map(k => `json_extract(value, '$.${k}')`).join(',')} FROM json_each(?)`).bind(JSON.stringify(rows.slice(i, i + 200))));
    return L;
  };
  await db.batch([...put('ops', b.ops.map(o => ({ ...o, past: 1 }))), ...put('outbox', b.outbox.map(o => ({ ...o, past: 1 }))), ...put('tries', b.tries),
    ...put('state', [{ ...b.state, mode: 'frozen' }])]);
  return load(db);
}
// 停用、恢復。恢復要帶「核對過的是哪一份內容」，跟現在的不一樣就不恢復
const hold = kind => (db, { op, now, sum, head }) => commit(db, { op, kind, req: { sum: sum ?? null }, head, now, apply: (d, cur) => {
  if (kind !== 'freeze' && sum !== cur.sum) throw stop('data', '核對過的內容跟現在的不一樣，沒有恢復');
  return { data: d, res: { mode: kind } };
} });
export const freeze = hold('freeze'), open = hold('open'), retire = hold('retire');
// 清理：30 天前的舊版本內容、60 天前的通知。動作紀錄本身不刪
export async function prune(db, now) {
  const r = await db.batch([db.prepare('UPDATE ops SET data = NULL WHERE data IS NOT NULL AND at < ? AND rev < (SELECT rev FROM state)').bind(now - KEEP),
    db.prepare('DELETE FROM tries WHERE at < ?').bind(now - KEEP_OUT), db.prepare('DELETE FROM outbox WHERE made < ?1 AND until < ?1').bind(now - KEEP_OUT)]);
  return r.map(x => x.meta.changes);
}
