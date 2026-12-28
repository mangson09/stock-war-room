// D1 隔離原型：讀、寫、送通知、備份、復原。資料內容長什麼樣在 domain.js，這裡不管
//   clock 一律是「問一次、回答當下時間」的函式，不是固定的數字。hook(步驟) 只有測試會給，用來停在指定的地方
import { SCHEMA, NAMES, MODE, isTurn, FIX, PAIR } from './schema.js';

export const LEASE = 3 * 60000, GAP = 50000, MAX_TRY = 6, KEEP = 30 * 86400000, KEEP_OUT = 60 * 86400000;
const te = new TextEncoder(), none = async () => {};
export async function sha(text) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(text)))].map(x => x.toString(16).padStart(2, '0')).join(''); }
// 順序固定的 JSON：同樣的要求，欄位順序不同也算同一個
export const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(a => [a, x[a]])) : x));
export const stop = (code, msg, more) => Object.assign(new Error(msg), { code, ...more });
const TXT = {
  stale: '沒有存。資料剛剛被改過，請重新整理、看過現在的內容再按一次',
  run: '沒有做。這個要求是停用、恢復或復原之前的，已經作廢，請重新整理後再來一次',
  frozen: '沒有存。系統停用中，現在不能修改', leaving: '沒有做。正在退回舊的儲存方式，只能做完或放棄',
  none: '沒有存。資料庫裡沒有主要紀錄，不能當成空的', mode: '沒有存。現在的狀態不能做這個動作', data: '沒有存。這個動作不可以改到內容',
  shape: '沒有存。內容缺欄位或格式不對',
  alarm: '沒有做。發現有舊程式寫過 KV 的固定名稱，要先查清楚、確認過差異', pens: '沒有做。還不能證明舊的寫入都停了：寫入登記還沒關，或有一筆沒有下文',
  fixed: '沒有做。沒有核對過 KV 固定名稱的現況', closed: '沒有寫。KV 固定名稱已經停寫', busy: '沒有寫。同一個名稱上一次的寫入還沒有下文',
  quiet: '沒有解除。通知要等復原的隔天以後、對過帳才能恢復',
  unknown: '不確定有沒有存進去。請用同一個動作再試一次，不會重複做', reused: '沒有存。這個動作編號已經用在別的內容上',
  lost: '現在讀不到資料，不能修改，也不發買賣提醒',
};
const STILL = { yes: '之前那一次已經存好了，沒有重複做', later: '之前那一次已經存好了，之後又有別的修改。請看現在的內容', gone: '之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改', unsure: '之前那一次當時有存好，但現在讀不到資料，無法核實目前的內容' };
const codeOf = e => (String(e && e.message).match(/D1P:(\w+)/) || [])[1];
export const runOf = s => `${s.db}/${s.run}`;                         // 哪一個資料庫的哪一輪。掃描、通知在開始算的時候就要帶著
export const headOf = s => `${s.db}/${s.run}/${s.rev}/${s.op}`;       // 再加上版本。網頁、管理動作都要帶
export const dayOf = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

// ── 建表和檢查 ──
// 不用 withSession：官方文件說沒有用 Sessions API 的查詢全部由主資料庫執行。用了 first-primary，只有第一個查詢保證到主資料庫
export async function install(db) { await db.batch(SCHEMA.map(x => db.prepare(x))); }
// 規則少一條，防覆蓋就是假的。所以每個入口都先確認資料表和觸發器跟程式裡寫的一字不差
const checkStmt = db => db.prepare(`SELECT name, sql FROM sqlite_master WHERE name IN (${NAMES.map(() => '?').join(',')})`).bind(...NAMES);
function checkSchema(rows) {
  const M = new Map(rows.map(r => [r.name, r.sql])), bad = NAMES.filter((n, i) => M.get(n) !== SCHEMA[i]);
  if (bad.length) throw stop('schema', '資料庫的規則不完整或被改過（' + bad.join('、') + '），全部停用');
}
export async function start(db, now) {
  // 全新的資料庫：版本 0、停用、空的。要匯入才會有內容
  await db.prepare('INSERT INTO fence (one, closed) VALUES (1, 0)').run();
  await db.prepare(`INSERT INTO state (one, db, run, rev, op, mode, quiet, bar, data, sum, at) VALUES (1, ?, 0, 0, 'init', 'frozen', 0, '', '{}', ?, ?)`).bind(crypto.randomUUID(), await sha('{}'), now).run();
}

// ── 讀 ── 讀不到、壞掉、沒有：都丟出 lost，絕對不回空的持倉
async function parse(row) {
  if (!row) throw stop('lost', TXT.lost, { why: 'none' });
  if (await sha(row.data) !== row.sum) throw stop('lost', TXT.lost, { why: 'sum' });
  return { db: row.db, run: row.run, rev: row.rev, op: row.op, mode: row.mode, quiet: row.quiet, bar: row.bar, at: row.at, text: row.data, sum: row.sum, data: JSON.parse(row.data), head: headOf(row), runId: runOf(row) };
}
const guardDb = async f => { try { return await f(); } catch (e) { throw e.code || e.crash ? e : stop('lost', TXT.lost, { why: 'error', from: String(e.message).slice(0, 200) }); } };
export const load = db => guardDb(async () => {
  const [c, r] = await db.batch([checkStmt(db), db.prepare('SELECT * FROM state')]);
  checkSchema(c.results);
  return parse(r.results[0]);
});

// ── 寫 ──
//   op   動作編號，由按下按鈕的那一邊產生。同一個動作重試，一定用同一個編號
//   req  要求的內容；同一個編號、內容不同會拒絕
//   head 網頁、管理動作看到的版本，一定要等於現在的版本
//   run  掃描開始時的輪次。同一輪裡可以重新讀、重新審，最多 3 次；跨過停用就作廢
//   兩個都沒有的，只准「停用」和「封鎖」：晚到也只會更安全
//   seal(新內容, 舊內容, { kind, rev }) 檢查整份新內容並補上版本資訊。內容有變、或是匯入和復原，一定要給，沒給就不存
//   apply(現在的內容, 現在的狀態, 當下時間) → { data 新內容, res 結果, notes 要一起排進去的通知 }
const insOp = (db, o) => db.prepare('INSERT INTO ops (rev, op, base, baseOp, baseDb, baseRun, db, run, kind, ask, res, mode, data, sum, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(o.cur.rev + 1, o.op, o.cur.rev, o.cur.op, o.cur.db, o.cur.run, o.newDb || o.cur.db, o.cur.run + (isTurn(o.kind) ? 1 : 0), o.kind, o.ask, o.res, MODE[o.kind] || 'live', o.data, o.sum, o.at);
const insNote = (db, n, cur, rev, now) => {
  const v = [n.id, n.kind, JSON.stringify(n.need || {}), n.day, cur.run, rev, now, n.until];
  // 封鎖中、或在界線以前的事件：只留一筆作廢的紀錄，不會送，也不影響持倉存檔
  if (cur.quiet || n.day <= cur.bar) return [db.prepare(`INSERT INTO outbox (id, kind, need, day, run, rev, made, until, status, voidAt, why) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'void', ?7, '復原後封鎖' WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE id = ?1)`).bind(...v)];
  // 有這一則就更新，沒有才新增。分成兩句，因為資料庫不准「新增已經存在的編號」
  return [db.prepare(`UPDATE outbox SET need = ?2, run = ?3, rev = ?4, made = ?5,
    until = CASE WHEN status = 'void' THEN ?6 ELSE until END,
    tries = CASE WHEN status = 'void' THEN 0 ELSE tries END,
    status = CASE WHEN status <> 'void' THEN status WHEN unsure IS NULL THEN 'wait' ELSE 'unknown' END
  WHERE id = ?1 AND (status IN ('wait', 'failed') OR (status = 'void' AND extra = 0 AND ?5 > voidAt))`).bind(n.id, v[2], cur.run, rev, now, n.until),
  db.prepare(`INSERT INTO outbox (id, kind, need, day, run, rev, made, until, status) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'wait' WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE id = ?1)`).bind(...v)];
};
export const commit = (db, { op, kind, req, head, run, apply, seal, clock, newDb, tries = 3, hook = none }) => guardDb(async () => {
  if (!/^[\w:.-]{8,120}$/.test(op || '')) throw stop('bad', '沒有存。缺少動作編號');
  if (head == null && run == null && !['freeze', 'hush'].includes(kind)) throw stop('bad', '沒有存。缺少看到的版本');
  const ask = await sha(canon({ kind, req, head: head ?? null, run: run ?? null }));
  // 這個動作做過了嗎？做過就不再做，回「當時」的結果，並另外說清楚「現在」還在不在。當時的結果放在 then 裡，不能當成現在的
  const past = async () => {
    const r = await db.prepare('SELECT rev, op, ask, res FROM ops WHERE op = ?').bind(op).first();
    if (r && r.ask !== ask) throw stop('reused', TXT.reused);
    if (!r) return null;
    let still, cur;
    try { cur = await load(db); } catch (e) { throw stop('unsure', STILL.unsure, { did: true, why: e.code }); }
    still = cur.rev === r.rev ? 'yes' : 'later';
    // 從現在往回走：遇到復原就跳到那份備份的版本。跳過去的那一段，現在的內容裡沒有。可能復原過不只一次，所以要一段一段走
    const { results } = await db.prepare(`SELECT rev, json_extract(res, '$.from') AS src FROM ops WHERE kind = 'restore' AND rev > ? ORDER BY rev DESC`).bind(r.rev).all();
    let top = cur.rev;
    for (const x of results) if (x.rev <= top) { top = x.src; if (r.rev > top) { still = 'gone'; break; } }
    return { again: true, still, note: STILL[still], then: { ...JSON.parse(r.res), rev: r.rev }, head: cur.head };
  };
  for (let k = 0; k < (run != null ? tries : head == null ? 50 : 2); k++) {
    const old = await past();
    if (old) return old;
    const cur = await load(db);
    if (run != null && run !== cur.runId) throw stop('run', TXT.run);
    if (head != null && head !== cur.head) throw String(head).startsWith(cur.runId + '/') ? stop('stale', TXT.stale, { head: cur.head }) : stop('run', TXT.run);
    await hook('read');
    const now = clock(), out = await apply(structuredClone(cur.data), cur, now), rev = cur.rev + 1;
    let data = JSON.stringify(out.data);
    if (data !== cur.text || kind === 'import' || kind === 'restore') {
      if (!seal) throw stop('bad', '沒有存。這個動作沒有內容檢查');
      data = JSON.stringify(seal(out.data, cur.data, { kind, rev }));
    }
    const L = [insOp(db, { cur, op, kind, ask, newDb, res: JSON.stringify(out.res || {}), data, sum: await sha(data), at: now }),
      ...(out.notes || []).flatMap(n => insNote(db, n, cur, rev, now)),
      // 恢復使用時，停用之前排的全部作廢。可能已經送到的先記下 unsure，以後最多只補一則核對
      ...(kind === 'open' ? [db.prepare(`UPDATE outbox SET unsure = CASE WHEN status IN ('sending', 'unknown') THEN COALESCE(unsure, at) ELSE unsure END, status = 'void', voidAt = ?, why = '停用之前排的' WHERE status IN ('wait', 'failed', 'sending', 'unknown')`).bind(now)] : [])];
    await hook('write');
    try { await db.batch(L); return { ...(out.res || {}), rev, head: headOf({ db: newDb || cur.db, run: cur.run + (isTurn(kind) ? 1 : 0), rev, op }) }; }
    catch (e) {
      const c = codeOf(e);
      if (c === 'stale' || c === 'dup' || c === 'run') continue;      // 剛好被別人先寫：下一圈會先查自己是不是其實寫進去了，再重新看版本和輪次
      if (c) throw stop(c, TXT[c] || '沒有存（' + c + '）');
      // 沒有說原因的失敗（斷線、逾時）：查一次自己的編號。查到就是成功；查不到也不能說沒存，因為可能還在路上
      const r = await past().catch(x => { if (x.code === 'reused' || x.code === 'unsure') throw x; return null; });
      if (r) return r;
      throw stop('unknown', TXT.unknown, { from: String(e.message).slice(0, 200) });
    }
  }
  const last = await past();
  if (last) return last;
  throw stop('stale', TXT.stale);
});
// 只排通知，不改持倉（盤中提醒）。run 是「開始算這則提醒」的那一輪，不是現在的
export const enqueue = (db, notes, { run, clock }) => guardDb(async () => {
  const cur = await load(db);
  if (run !== cur.runId) throw stop('run', TXT.run);
  try { await db.batch(notes.flatMap(n => insNote(db, n, cur, cur.rev, clock()))); } catch (e) { const c = codeOf(e); if (c) throw stop(c, TXT[c]); throw e; }
  return { blocked: notes.filter(n => cur.quiet || n.day <= cur.bar).length };
});

// ── 送 ──
//   先後次序：以「取得發送資格」那一刻為準。之前存好的修改一定算進去；之後才存的，這一則已經收不回來
//   render(通知, 現在的內容, { extra, bar }) → { text, q, ver } 或 { why } 代表不用送了
//   send(text) 成功就回來；明確沒送到丟 { sure: true }；其他一律當成不知道
//   ledger 是放在這個資料庫外面的送出紀錄：資料庫被倒回舊時間點時，用它認出已經送過的事件。寫不進去就不送
const OK_NOW = `EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND quiet = 0 AND bar < outbox.day AND run = outbox.run AND db = ? AND run = ? AND rev = ? AND op = ?)`;
export const sweep = (db, { clock, render, send, ledger, token = () => crypto.randomUUID(), limit = 20, hook = none }) => guardDb(async () => {
  const log = [], now = clock();
  const [c, , st, due] = await db.batch([checkStmt(db),
    db.prepare(`UPDATE outbox SET status = 'unknown', unsure = COALESCE(unsure, at) WHERE status = 'sending' AND at <= ?`).bind(now - LEASE),      // 送到一半沒有下文的
    db.prepare('SELECT * FROM state'),
    db.prepare(`SELECT * FROM outbox WHERE status IN ('wait', 'failed', 'unknown') AND until > ?1 AND (status = 'wait' OR (status = 'failed' AND tries < ?2 AND at <= ?3) OR (status = 'unknown' AND extra = 0 AND at <= ?4)) ORDER BY made, id LIMIT ?5`).bind(now, MAX_TRY, now - GAP, now - LEASE, limit)]);
  checkSchema(c.results);
  const cur = await parse(st.results[0]);
  if (cur.mode !== 'live' || cur.quiet) return { stopped: cur.quiet ? 'quiet' : cur.mode, log };
  for (const n of due.results) {
    const extra = n.status === 'unknown' ? 1 : 0;
    let r = render({ ...n, need: JSON.parse(n.need) }, cur.data, { extra, bar: cur.bar }), led;
    try { led = await ledger.get(n.id); } catch (e) { log.push([n.id, 'ledger']); continue; }
    if (led && !(await db.prepare('SELECT 1 FROM tries WHERE owner = ?').bind(led.owner).first())) r = { why: '外面的紀錄顯示送過，但這個資料庫不記得（可能被倒回舊時間點）' };
    await hook('claim');
    const t0 = clock(), same = `id = ? AND status = ? AND tries = ? AND until > ? AND ${OK_NOW}`, key = [n.id, n.status, n.tries, t0, cur.db, cur.run, cur.rev, cur.op];
    if (r.why) { const x = await db.prepare(`UPDATE outbox SET status = 'void', voidAt = ?, why = ? WHERE ${same}`).bind(t0, r.why, ...key).run(); log.push([n.id, x.meta.changes ? 'void' : 'skip']); continue; }
    const owner = token();
    // 送出紀錄由資料庫在同一刻自己寫
    const got = await db.prepare(`UPDATE outbox SET status = 'sending', tries = tries + 1, at = ?, owner = ?, sentRev = ?, q = ?, ver = ?, extra = ? WHERE ${same} RETURNING id`).bind(t0, owner, cur.rev, r.q ?? null, r.ver ?? null, extra, ...key).all();
    if (!got.results.length) { log.push([n.id, 'skip']); continue; }      // 別人先拿到，或持倉剛改過、剛停用：這一輪不送，下一輪照新的內容重寫
    await hook('claimed');
    let result, doneAt;
    try { await ledger.put(n.id, { owner, at: t0 }); } catch (e) { result = 'failed'; }
    if (!result && clock() >= n.until) result = 'expired';      // 拿到資格之後才過期的，不送
    // 送出前再核對一次：拿到資格之後持倉又改了、停用了、或讀不到，就明確不送，下一輪照新的內容重寫。補核對那一則沒有買賣字，只看是不是還在同一輪
    if (!result) { const c = await load(db).catch(() => null); if (!c || c.mode !== 'live' || c.quiet || (extra ? c.runId !== cur.runId : c.head !== cur.head)) result = 'failed'; }
    if (!result) try { await send(r.text, n); result = 'sent'; } catch (e) { if (e.crash) throw e; result = e.sure ? 'failed' : 'unknown'; }
    doneAt = Math.max(clock(), t0);      // 平台回答的那一刻，不是這一輪開始的時間
    await hook('replied');
    log.push([n.id, await finish(db, n.id, owner, result, doneAt).catch(() => 'unrecorded')]);
    await hook('wrote');
  }
  return { log };
});
// 記結果。tries 永遠照實補記；outbox 只有「還是同一輪、還是自己拿著」才改，已經作廢的不會復活
async function finish(db, id, owner, result, at) {
  const mine = `id = ?1 AND owner = ?2 AND run = (SELECT run FROM state)`, L = [db.prepare('UPDATE tries SET result = ?, doneAt = ? WHERE owner = ? AND result IS NULL').bind(result, at, owner)];
  if (result === 'sent') L.push(db.prepare(`UPDATE outbox SET status = CASE WHEN extra = 1 THEN 'checked' ELSE 'sent' END, okAt = ?3 WHERE ${mine} AND status IN ('sending', 'unknown')`).bind(id, owner, at));
  else if (result === 'expired') L.push(db.prepare(`UPDATE outbox SET status = 'void', voidAt = ?3, why = '拿到資格之後過期' WHERE ${mine} AND status = 'sending'`).bind(id, owner, at));
  else L.push(db.prepare(`UPDATE outbox SET status = CASE WHEN ?3 = 'failed' AND extra = 0 THEN 'failed' ELSE 'unknown' END, unsure = CASE WHEN ?3 = 'failed' AND extra = 0 THEN unsure ELSE COALESCE(unsure, at) END WHERE ${mine} AND status = 'sending'`).bind(id, owner, result));
  for (let k = 0; ; k++) try { await db.batch(L); return result; } catch (e) { if (k) throw e; }
}

// ── 備份、檢查、復原 ──
//   整份在同一筆交易裡讀完，每一張表是同一個時間點。做完自己先檢查一次，不合格的不給
export const backup = (db, { now, valid }) => guardDb(async () => {
  const [c, st, ops, out, tr, fe] = await db.batch([checkStmt(db), ...['state', 'ops', 'outbox', 'tries', 'fence'].map(t => db.prepare(`SELECT * FROM ${t} ORDER BY 1`))]);
  checkSchema(c.results);
  const cur = await parse(st.results[0]), b = { v: 3, at: now, fence: fe.results[0], state: st.results[0], ops: ops.results.map(o => ({ ...o, data: null })), outbox: out.results, tries: tr.results };
  const full = { ...b, head: cur.head, sum: await sha(canon({ ...b, head: cur.head })) };
  await checkBackup(full, valid);
  return full;
});
// 跟 schema.js 的 hashes、record、state_first 是同一套規則，要一起改：資料庫擋直接寫入的，這裡擋備份檔
const obj = x => !!x && typeof x === 'object' && !Array.isArray(x), names = x => obj(x) && Object.keys(x).length === FIX.length && FIX.every(k => x[k] === null || (typeof x[k] === 'string' && /^[0-9a-f]{64}$/.test(x[k])));
export const record = x => obj(x) && Object.keys(x).length === 4 && Number.isInteger(x.at) && Array.isArray(x.list) && x.list.length > 0 && new Set(x.list).size === x.list.length && x.list.every(k => FIX.includes(k)) && names(x.was) && names(x.now) && FIX.every(k => x.was[k] === x.now[k] || x.list.includes(k));
// 同一個名稱寫了兩次，JSON.parse 只留後面那個，看不出來；所以拿原文裡的名稱數量，跟讀出來的比
const count = y => (y && typeof y === 'object' ? Object.values(y).reduce((n, v) => n + count(v), Array.isArray(y) ? 0 : Object.keys(y).length) : 0);
const once = (x, y) => [...String(x).matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(m => m[1]).length === count(y);
// 通知 o 跟它最後那一次的送出紀錄 t 對不對得上。run 是現在的輪次：停用之後才回來的結果只補記在送出紀錄，通知留在「送出中」，等恢復時作廢
export const proven = (o, t, run) => {
  if (!['sending', 'unknown', 'void'].includes(o.status) && o.extra !== (o.status === 'checked' ? 1 : 0)) return false;
  if (o.owner === null) return ['wait', 'void'].includes(o.status) && o.tries === 0 && o.extra === 0 && [o.at, o.sentRev, o.q, o.ver, o.okAt, o.unsure].every(x => x === null);
  if (!t || !PAIR.every(([a, b]) => t[a] === o[b])) return false;
  if (['sent', 'checked'].includes(o.status)) return t.run === o.run && t.result === 'sent' && t.doneAt === o.okAt;
  if (o.okAt !== null) return false;
  return o.status === 'sending' ? t.run === o.run && (t.result === null || o.run !== run) : o.status === 'failed' ? t.run === o.run && t.result === 'failed' : true;
};
// 領取次數跟狀態、送出紀錄的筆數對不對得上。t 是這一則全部的送出紀錄。作廢過的只能查範圍，因為重排會把次數歸零、舊紀錄留著。
// 補核對（extra = 1）只能領一次，領到就算一次、之後不能再排，所以至少 1 次
export const counted = (o, t) => o.tries >= (['sent', 'checked', 'sending', 'failed'].includes(o.status) ? 1 : 0) && o.tries >= o.extra && (o.status !== 'wait' || o.tries === 0)
  && o.tries >= t.filter(x => x.rev > o.rev).length && o.tries <= t.filter(x => x.run === o.run).length && (o.voidAt !== null || o.tries === t.length)
  && (o.voidAt === null) === (o.why === null) && (o.status !== 'void' || o.voidAt !== null) && (o.unsure !== null || (o.status !== 'unknown' && o.extra === 0));
// 每一列的欄位要跟資料表一模一樣：不多不少、整數就是整數、文字就是文字、不能空的不能空。直接讀 schema.js 的定義，不另外抄一份
const COLS = Object.fromEntries(['fence', 'state', 'ops', 'outbox', 'tries'].map(t => [t, [...SCHEMA.find(x => x.startsWith(`CREATE TABLE ${t} (`)).matchAll(/^\s+(\w+) (TEXT|INTEGER)(.*)$/gm)].map(([, k, type, more]) => [k, type, /NOT NULL|PRIMARY KEY/.test(more)])]));
const typed = (t, x) => obj(x) && Object.keys(x).length === COLS[t].length && COLS[t].every(([k, type, must]) => k in x && (x[k] === null ? !must : type === 'TEXT' ? typeof x[k] === 'string' : Number.isSafeInteger(x[k])));
export async function checkBackup(b, valid) {
  const bad = m => { throw stop('backup', '這份備份不能用：' + m); };
  if (!b || b.v !== 3 || !b.state || !b.fence || b.fence.closed !== 1 || !b.fence.fixed || !['ops', 'outbox', 'tries'].every(k => Array.isArray(b[k]))) bad('不完整');
  const { sum, ...x } = b;
  if (sum !== await sha(canon(x))) bad('內容跟檢查碼對不起來');
  if (!b.ops.some(o => o && o.kind === 'import')) bad('還沒有匯入過資料');
  if (!typed('fence', b.fence) || !typed('state', b.state) || !['ops', 'outbox', 'tries'].every(t => b[t].every(x => typed(t, x)))) bad('有欄位的型別不對');
  const cur = await parse(b.state).catch(() => bad('主要紀錄壞掉')), z = b.ops.at(-1);
  if (cur.head !== b.head || cur.rev !== b.ops.length || b.ops.some((o, i) => o.rev !== i + 1 || (i && (o.baseOp !== b.ops[i - 1].op || o.baseDb !== b.ops[i - 1].db || o.baseRun !== b.ops[i - 1].run))) || headOf(z) !== cur.head || z.sum !== cur.sum) bad('動作紀錄不連續');
  // 每一則通知要有對得上的送出紀錄；停寫的確認紀錄從第一次匯入接起，一筆接一筆，最後一筆就是現在確認過的樣子
  const T = new Map(b.tries.map(t => [t.owner, t]));
  //   不能有不屬於任何通知的送出紀錄
  const n = new Map(b.outbox.map(o => [o.id, []])); let stray = false; for (const t of b.tries) if (n.has(t.id)) n.get(t.id).push(t); else stray = true;
  if (T.size !== b.tries.length || stray || !b.outbox.every(o => counted(o, n.get(o.id)) && proven(o, T.get(o.owner), cur.run))) bad('有通知跟送出紀錄對不起來');
  const J = x => { try { const y = JSON.parse(x); return once(x, y) ? y : null; } catch (e) { return null; } }, S = J(b.fence.seen), F = J(b.fence.fixed), A = b.fence.alarm == null ? null : J(b.fence.alarm) || {}, eq = (x, y) => canon(x) === canon(y);
  if (!names(F) || !Array.isArray(S) || !S.every((x, i) => record(x) && (!i || eq(x.was, S[i - 1].now))) || (S.length && !eq(S.at(-1).now, F)) || (A && !(record(A) && eq(A.was, F))) || !eq(S.length ? S[0].was : F, (J(b.ops.find(o => o.kind === 'import').res) || {}).fixed)) bad('停寫的確認紀錄不完整');
  try { valid(cur.data); } catch (e) { bad('持倉或掛單表的結構不完整'); }
  return cur;
}
// 復原分兩步。第一步只看：這份備份是不是這個資料庫自己的歷史（每一個動作逐列相同），以及會捨棄哪些動作
export const restorePlan = (db, b, { valid }) => guardDb(async () => {
  const old = await checkBackup(b, valid), cur = await load(db), key = o => canon({ ...o, data: null, past: 0 });
  const { results } = await db.prepare('SELECT * FROM ops ORDER BY rev').all();
  if (b.ops.some((o, i) => !results[i] || key(o) !== key(results[i]))) throw stop('backup', '這份備份不是這個資料庫的歷史，不能直接復原');
  return { head: cur.head, mode: cur.mode, from: old.rev, lose: results.filter(o => o.rev > old.rev && !isTurn(o.kind)).map(o => ({ rev: o.rev, kind: o.kind, at: o.at })) };
});
// 第二步帶著看過的版本執行。舊內容當成一個「新動作」寫進去，版本號往前走。做完是停用、封鎖通知
export async function restore(db, b, { op, head, clock, valid, seal, hook }) {
  const plan = await restorePlan(db, b, { valid }), old = JSON.parse(b.state.data);
  return commit(db, { op, kind: 'restore', req: { sum: b.sum }, head: head ?? '', clock, hook, seal, apply: () => ({ data: old, res: { from: plan.from, lose: plan.lose } }) });
}
// 資料庫整個不見：在全新的資料庫重建。要明確帶上那份備份的檢查碼。動作紀錄和送出紀錄一起帶回來
//   備份之後發生過什麼，新的資料庫不可能知道。所以同一筆交易裡就換新的身分、封鎖通知：舊網頁、舊掃描、舊重試全部對不上
const hushOp = (db, cur, op, now) => insOp(db, { cur, op, kind: 'hush', ask: 'hush', res: '{}', data: cur.text, sum: cur.sum, at: now, newDb: crypto.randomUUID() });
export async function rebuild(db, b, { op, confirm, now, valid }) {
  const old = await checkBackup(b, valid);
  if (confirm !== b.sum) throw stop('bad', '沒有重建。要明確指定是哪一份備份');
  if (!['live', 'frozen'].includes(old.mode)) throw stop('backup', '這份備份是退回 KV 期間的，現在的資料在 KV，不能用它重建');
  const put = (t, rows) => {
    if (!rows.length) return [];
    const K = Object.keys(rows[0]), L = [];
    for (let i = 0; i < rows.length; i += 200) L.push(db.prepare(`INSERT INTO ${t} (${K.join(',')}) SELECT ${K.map(k => `json_extract(value, '$.${k}')`).join(',')} FROM json_each(?)`).bind(JSON.stringify(rows.slice(i, i + 200))));
    return L;
  };
  // 資料庫自己再查一次。有一項不合就整筆退回，新的資料庫還是空的
  const L = [...put('fence', [b.fence]), ...put('ops', b.ops.map(o => ({ ...o, past: 1 }))), ...put('outbox', b.outbox.map(o => ({ ...o, past: 1 }))), ...put('tries', b.tries),
    ...put('state', [{ ...b.state, mode: 'frozen' }]), hushOp(db, old, op, now)];
  try { await db.batch(L); } catch (e) { throw /D1P:(keep|direct)|constraint/i.test(e.message) ? stop('backup', '沒有重建：資料庫不收。這個資料庫不是空的，或這份備份對不起來') : e; }
  return load(db);
}
// 停用、恢復、退回的各步。除了停用和封鎖，都要帶看過的版本和核對過的內容
const hold = kind => (db, { op, clock, sum, head, hook, res }) => commit(db, { op, kind, req: { sum: sum ?? null }, head: ['freeze', 'hush'].includes(kind) ? undefined : head ?? '', clock, hook, newDb: kind === 'hush' ? crypto.randomUUID() : undefined, apply: async (d, cur) => {
  if (!['freeze', 'hush'].includes(kind) && sum !== cur.sum) throw stop('data', '核對過的內容跟現在的不一樣，沒有做');
  return { data: d, res: { ...(typeof res === 'function' ? await res() : res), did: kind } };
} });
//   hush：資料庫被倒回舊時間點（Time Travel）之後一定要做的一步，換新身分、封鎖通知
//   settle：隔天以後，持倉跟券商對過帳，才解除封鎖。界線以前的事件還是永遠不送
export const freeze = hold('freeze'), open = hold('open'), leave = hold('leave'), stay = hold('stay'), retire = hold('retire'), hush = hold('hush'), settle = hold('settle');
// 清理：30 天前的舊版本內容、60 天前的通知（從現在、或最後一次存檔往回算，取比較早的）。動作紀錄本身不刪
export async function prune(db, now) {
  const r = await db.batch([db.prepare('UPDATE ops SET data = NULL WHERE data IS NOT NULL AND at < ? AND rev < (SELECT rev FROM state)').bind(now - KEEP),
    db.prepare('DELETE FROM outbox WHERE made < MIN(?1, (SELECT at FROM state)) - ?2 AND until < ?1 - ?2').bind(now, KEEP_OUT),
    db.prepare('DELETE FROM tries WHERE at < MIN(?1, (SELECT at FROM state)) - ?2 AND NOT EXISTS (SELECT 1 FROM outbox WHERE id = tries.id)').bind(now, KEEP_OUT)]);
  return r.map(x => x.meta.changes);
}
