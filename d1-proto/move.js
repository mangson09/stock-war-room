// D1 隔離原型：KV 搬進 D1、從 D1 退回。只跑在本機的假 KV 上
//   KV 沒有「版本對才寫」，也沒有辦法取消已經送出去的寫入。所以這裡的原則是：
//     1 舊系統用的固定名稱（swing、orders…）只在匯入時讀，任何情況都不寫
//     2 退回時寫到「用內容的檢查碼命名」的位置。同一個名稱永遠只會是同一份內容，晚到多久都不會弄壞別人
//     3 哪一份有效只由 D1 的「退役」那一列決定，跟版本核對在同一筆交易裡。KV 上沒有任何會被蓋掉的指標或進度單
//     4 固定名稱的寫入要先在 D1 登記（putFixed）。關上登記、而且每一筆都有下文，才算證明停寫；證明不了就不能匯入、啟用、退役，資料庫自己會擋
//     5 不登記就直接寫的舊程式，資料庫管不到，只能發現：每次啟用、退回前後都核對，一發現就記成分歧，凍結到人確認為止，不自動合併
//   匯入的順序：關上登記 → 等在途的寫完 → 匯入 → 核對固定名稱還是一樣、逐項比對 → 才切換
import { commit, open, freeze, leave, stay, retire, load, sha, stop, canon } from './store.js';
import { shape, seal } from './domain.js';
const KEYS = ['swing', 'orders', 'runs', 'runsOff'], MUST = ['swing', 'orders'], none = async () => {};
const hashOf = async t => (t == null ? null : sha(t));
async function readKv(kv, at = k => k) {
  const text = {}, hash = {};
  for (const k of KEYS) {
    text[k] = at(k) == null ? null : await kv.get(at(k));
    if (text[k] == null && MUST.includes(k)) throw stop('kv', `KV 讀不到 ${k}，不能當成空的，沒有搬`);
    hash[k] = await hashOf(text[k]);
  }
  let data;
  try { data = shape(Object.fromEntries(KEYS.filter(k => text[k] != null).map(k => [k, JSON.parse(text[k])]))); } catch (e) { throw stop('kv', 'KV 的內容不完整或壞掉，沒有搬：' + e.message); }
  return { data, hash };
}
// 逐項比對，回傳不一樣的地方（空的才算對）
export function diff(a, b) {
  const L = [], by = (d, k) => new Map(((d.swing || {})[k] || []).map(p => [p.id, p])), eq = (x, y) => canon(x ?? null) === canon(y ?? null);
  const bare = m => new Map([...m].map(([k, { v, ...p }]) => [k, p]));      // v 是 D1 自己蓋的版本號，不算內容
  for (const k of ['positions', 'closed']) { const A = bare(by(a, k)), B = bare(by(b, k)); for (const id of new Set([...A.keys(), ...B.keys()])) if (!eq(A.get(id), B.get(id))) L.push(`${k}:${id}`); }
  const rest = ({ positions, closed, ...x } = {}) => x;
  if (!eq(rest(a.swing), rest(b.swing))) L.push('swing');
  for (const k of ['orders', 'runs', 'runsOff']) if (!eq(a[k], b[k])) L.push(k);
  return L;
}
// 退回版：out = { swing: 檢查碼, orders: 檢查碼, … }，記在 D1 的退役那一列。內容跟檢查碼不合就不能用
const place = (k, h) => `out:${k}:${h}`;
async function readOut(kv, out) {
  const r = await readKv(kv, k => (out[k] ? place(k, out[k]) : null));
  if (KEYS.some(k => (out[k] ?? null) !== r.hash[k])) throw stop('kv', '退回版的內容跟 D1 記下的檢查碼不合，不能用');
  return r;
}
// 讀端唯一的入口：先問 D1 哪一份有效，再去 KV 拿那一份，核對之後回來再問一次。D1 讀不到就是讀不到，不拿 KV 裡的東西猜
export async function current(db, kv, { clock = Date.now } = {}) {
  const cur = await load(db);
  if (cur.mode !== 'retired') return { ready: false, why: '沒有生效的退回版，唯一可信的是 D1' };
  const { out } = JSON.parse(await db.prepare('SELECT res FROM ops WHERE rev = ?').bind(cur.rev).first('res'));
  let r;
  try { r = await readOut(kv, out); } catch (e) { if (e.code !== 'kv') throw e; return { ready: false, why: e.message }; }
  if (diff(r.data, cur.data).length) return { ready: false, why: '退回版跟 D1 退役時的內容不一樣' };
  // 固定名稱後來被沒有登記的舊程式寫過：退回版本身沒有壞，但有兩份內容在走，人確認過差異以前不說「可以用」
  const diverged = await check(db, kv, clock);
  if ((await load(db)).head !== cur.head) return { ready: false, why: '讀的途中狀態又變了，請重讀' };
  if (diverged) return { ready: false, why: `KV 固定名稱（${diverged.list.join('、')}）被沒有登記的舊程式寫過，要先看過差異再確認`, diverged };
  return { ready: true, head: cur.head, out, data: r.data };
}
const imported = async db => JSON.parse(await db.prepare(`SELECT res FROM ops WHERE kind = 'import' ORDER BY rev DESC LIMIT 1`).first('res') || '{}');
export async function bringIn(db, kv, { op, head, clock }) {
  const cur = await load(db), im = await imported(db);
  // 從哪裡匯入：退役之後只能從生效的退回版；剛從退回版匯入、還沒啟用的，重新匯入也還是那一版。都不是才讀固定名稱
  let out = im.out || null;
  if (cur.mode === 'retired') { const r = await current(db, kv, { clock }); if (!r.ready) throw stop('kv', '沒有匯入。' + r.why); out = r.out; }
  // 確認過一次之後，固定名稱就不准再變。變了要先看過差異，不能用「重新匯入」悄悄帶過去
  const F = await db.prepare('SELECT * FROM fence').first();
  if (F.fixed) await same(db, kv, clock);
  const { data, hash } = out ? await readOut(kv, out) : await readKv(kv);
  // 第一次匯入：登記過的最後一次寫入，一定要就是現在讀到的。不是的話，代表讀到舊的，或有人沒登記就寫
  if (!F.fixed) for (const k of KEYS) { const w = await db.prepare('SELECT hash FROM pens WHERE name = ? ORDER BY n DESC LIMIT 1').bind(k).first('hash'); if (w && w !== hash[k]) throw stop('kv', `KV 讀到的 ${k} 不是登記過的最後一版，沒有搬`); }
  // 啟用過、而且之後有新的修改：再匯入會把那些修改蓋掉。只有還沒啟用過，或已經退役才可以
  const n = cur.mode === 'retired' ? 0 : await db.prepare(`SELECT COUNT(*) n FROM ops WHERE rev > (SELECT COALESCE(MAX(rev), 0) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze')`).first('n');
  // fixed = 固定名稱上一次確認過的樣子，用來發現有沒有舊程式還在寫
  return commit(db, { op, kind: 'import', req: { hash }, head: head ?? '', clock, seal, apply: () => {
    if (n) throw stop('kv', `D1 啟用之後已經有 ${n} 次修改，重新匯入會蓋掉，沒有搬`);
    return { data, res: { hash, fixed: out ? JSON.parse(F.fixed) : hash, ...(out ? { out } : {}) } };
  } });
}
// 切換前最後一關：來源跟匯入時一字不差、內容逐項相同，才恢復使用
export async function goLive(db, kv, { op, head, clock, hook }) {
  await same(db, kv, clock);
  const cur = await load(db), im = await imported(db), { data, hash } = im.out ? await readOut(kv, im.out) : await readKv(kv);
  if (canon(im.hash || {}) !== canon(hash)) throw stop('kv', '匯入之後 KV 又被改過，沒有切換。請重新匯入');
  const L = diff(data, cur.data);
  if (L.length) throw stop('kv', '比對不一樣，沒有切換：' + L.join('、'));
  return enable(db, kv, { op, clock, hook, sum: cur.sum, head });
}
// 固定名稱的現況跟確認過的一不一樣。不一樣就記進 D1（分歧），之後就算改回來也不會自己消失
async function check(db, kv, clock) {
  const F = await db.prepare('SELECT * FROM fence').first();
  if (!F || !F.fixed) return null;
  const was = JSON.parse(F.fixed), now = {}, list = [];
  for (const k of KEYS) { now[k] = await hashOf(await kv.get(k)); if (now[k] !== (was[k] ?? null)) list.push(k); }
  // 已經有分歧之後又變（包括變回原本的），更新成現在的樣子；變過的名稱一直留著
  const old = F.alarm && JSON.parse(F.alarm);
  if (old ? canon(old.now) !== canon(now) : list.length) {
    if (old) for (const k of old.list) if (!list.includes(k)) list.push(k);
    await db.prepare('UPDATE fence SET alarm = ? WHERE alarm IS ?').bind(JSON.stringify({ at: clock(), list, was, now }), F.alarm).run();
  }
  const a = await db.prepare('SELECT alarm FROM fence').first('alarm');
  return a ? JSON.parse(a) : null;
}
const same = async (db, kv, clock) => {
  const a = await check(db, kv, clock);
  if (a) throw stop('kv', `KV 固定名稱（${a.list.join('、')}）被沒有登記的舊程式寫過，沒有做。先查清楚是誰在寫、逐項看過差異，再確認`, { list: a.list });
  return JSON.parse(await db.prepare('SELECT fixed FROM fence').first('fixed'));
};
// 啟用、恢復的唯一入口。存檔前核對一次，存好馬上再核對一次：中間那一瞬間被寫了，就立刻停用
export async function enable(db, kv, { op, head, sum, clock, hook = none }) {
  const r = await open(db, { op, head, sum, clock, hook, res: async () => ({ fixed: await same(db, kv, clock) }) });
  if (r.again && r.still !== 'yes') return r;      // 還在這一版的重試也要再核對：上一次可能停在核對之前
  await hook('opened');
  const a = await check(db, kv, clock);
  if (a) { await freeze(db, { op: op + ':stop', clock }); throw stop('kv', `啟用的同時 KV 固定名稱（${a.list.join('、')}）被改了，已經重新停用`, { did: true, list: a.list }); }
  return r;
}
// 切換之後固定名稱應該再也不會變（我們自己從來不寫）。變了代表有沒登記的舊程式還在寫
export async function kvTouched(db, kv, { clock = Date.now } = {}) { const a = await check(db, kv, clock); return a ? { list: a.list, was: a.was, now: a.now, sum: await sha(canon(a)) } : { list: [] }; }
// 人看過差異之後確認。要帶看到的那一份差異的檢查碼，而且現況跟看到的一樣。只是不再擋，內容不會自動併進 D1，要自己補
export async function seen(db, kv, { sum, clock }) {
  const a = await check(db, kv, clock), F = await db.prepare('SELECT * FROM fence').first(), now = {};
  if (!a || sum !== await sha(canon(a))) throw stop('data', '看過的差異跟現在的不一樣，請重新看');
  for (const k of KEYS) now[k] = await hashOf(await kv.get(k));
  const r = await db.prepare('UPDATE fence SET fixed = ?, alarm = NULL, seen = ? WHERE alarm = ?').bind(JSON.stringify(now), JSON.stringify([...JSON.parse(F.seen), { at: clock(), list: a.list, was: a.was, now }]), F.alarm).run();
  if (!r.meta.changes) throw stop('data', '看過的差異跟現在的不一樣，請重新看');
  return { list: a.list };
}
// 舊系統這一邊：寫固定名稱前先登記，KV 回答寫好了才註銷。沒有回答就一直掛著，因為不知道有沒有、什麼時候會落筆
export async function putFixed(db, kv, { id, name, text, clock, hook = none }) {
  if (!KEYS.includes(name)) throw stop('bad', '不支援這個名稱');
  const hash = await sha(text);
  try { await db.prepare('INSERT INTO pens (id, name, hash, at) VALUES (?, ?, ?, ?)').bind(id, name, hash, clock()).run(); }
  catch (e) {
    const c = (String(e.message).match(/D1P:(\w+)/) || [])[1];
    // 同一個編號重送：寫完的回「做過了」；還沒有下文的不能再寫一次，因為兩個都可能晚到
    if (c === 'dup') { const o = await db.prepare('SELECT name, hash, doneAt FROM pens WHERE id = ?').bind(id).first(); if (o && o.name === name && o.hash === hash) { if (o.doneAt !== null) return { ok: true, again: true }; throw stop('busy', '沒有寫。同一次寫入還沒有下文'); } throw stop('reused', '沒有寫。這個編號已經用在別的內容上'); }
    throw c ? stop(c, c === 'closed' ? '沒有寫。KV 固定名稱已經停寫' : '沒有寫。同一個名稱上一次的寫入還沒有下文') : e;
  }
  await kv.put(name, text);
  await hook('put-done');
  // 讀回來跟登記的一樣才註銷。讀到別的（可能是延遲，也可能有人沒登記就寫），就讓它一直掛著
  const got = await hashOf(await kv.get(name));
  if (got !== hash) throw stop('unknown', 'KV 讀回來的不是剛寫的那一份，這次寫入先掛著，不能當成完成');
  await db.prepare('UPDATE pens SET doneAt = ?, got = ? WHERE id = ? AND name = ? AND hash = ?').bind(clock(), got, id, name, hash).run();
  return { ok: true };
}
// 關上登記。只能關、不能再開。回傳還沒有下文的寫入
export async function closeFixed(db, { clock }) {
  await db.prepare('UPDATE fence SET closed = 1, closedAt = ? WHERE closed = 0').bind(clock()).run();
  return { open: (await db.prepare('SELECT id, name, at FROM pens WHERE doneAt IS NULL').all()).results };
}
// 退回：做出一份核對過、不會再變的退回版，然後 D1 退役。退回版只能讀；要繼續修改，從這一版重新匯入 D1
//   只認固定名稱的舊程式讀不到退回版，所以不能拿來接手。沒有為它把內容寫回固定名稱，因為沒有辦法保證安全
//   1 先取得獨占：frozen → leaving。之後 D1 只准做完或放棄，不能啟用、復原、修改
//   2 每一份內容寫到用自己檢查碼命名的位置，讀回來逐項比對
//   3 D1 退役，同一列記下這一版的檢查碼。這一刻才生效。中斷在任何一步，用同一個動作編號再做一次就會接著做
export async function goBack(db, kv, { op, head, clock, hook = none }) {
  const doing = op + ':leave', done = op + ':retire', cur0 = await load(db);
  if (cur0.op === done) { const a = await check(db, kv, clock); return { added: [], again: true, ...(a ? { diverged: a } : {}) }; }
  if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');
  if (cur0.mode === 'retired') throw stop('mode', '已經退回過了');
  if (cur0.mode === 'leaving' && cur0.op !== doing) throw stop('leaving', '另一次退回還沒做完，要先做完或放棄');
  await same(db, kv, clock);
  const fixed = async () => ({ fixed: await same(db, kv, clock) });
  if (cur0.mode === 'frozen') await leave(db, { op: doing, clock, sum: cur0.sum, head, res: fixed });
  await hook('leave');
  const cur = await load(db);
  if (cur.mode !== 'leaving' || cur.op !== doing) throw stop('run', '這次退回已經被放棄或做完，要重新開始一次');
  const out = {}, mine = k => JSON.stringify(cur.data[k]);
  for (const k of KEYS) if (cur.data[k] !== undefined) out[k] = await sha(mine(k));
  for (const k of Object.keys(out)) {
    await hook('put:' + k);
    await kv.put(place(k, out[k]), mine(k));
  }
  const L = diff(cur.data, (await readOut(kv, out)).data);
  if (L.length) throw stop('kv', '退回版比對不一樣，D1 沒有退役：' + L.join('、'));
  const { results: added } = await db.prepare(`SELECT rev, kind, at FROM ops WHERE rev > (SELECT MAX(rev) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze', 'leave', 'stay', 'hush') ORDER BY rev`).all();
  await hook('retire');
  await retire(db, { op: done, clock, hook, sum: cur.sum, head: cur.head, res: async () => ({ out, ...await fixed() }) });      // 存檔前最後再核對一次固定名稱
  const a = await check(db, kv, clock);
  if (a) throw stop('kv', `退回版已經生效，但同時 KV 固定名稱（${a.list.join('、')}）被改了。確認差異之前不能再匯入或啟用`, { did: true, list: a.list });
  return { added };
}
// 放棄退回：D1 回到停用，仍然是唯一可信的那一份。已經寫出去、或還在路上的內容沒有人會去讀
export const dropBack = (db, kv, { op, head, sum, clock }) => stay(db, { op, head, sum, clock });
