// D1 隔離原型：KV 搬進 D1、從 D1 退回。只跑在本機的假 KV 上
//   KV 沒有「版本對才寫」，也沒有辦法取消已經送出去的寫入。所以這裡的原則是：
//     1 舊系統用的固定名稱（swing、orders…）只在匯入時讀，任何情況都不寫
//     2 退回時寫到「用內容的檢查碼命名」的位置。同一個名稱永遠只會是同一份內容，晚到多久都不會弄壞別人
//     3 哪一份有效只由 D1 的「退役」那一列決定，跟版本核對在同一筆交易裡。KV 上沒有任何會被蓋掉的指標或進度單
//   匯入的順序：先停全部寫入 → 等 → 匯入 → 再讀一次 KV 還是一樣 → 逐項比對 → 才切換
import { commit, open, leave, stay, retire, load, sha, stop, canon } from './store.js';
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
  for (const k of ['positions', 'closed']) { const A = by(a, k), B = by(b, k); for (const id of new Set([...A.keys(), ...B.keys()])) if (!eq(A.get(id), B.get(id))) L.push(`${k}:${id}`); }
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
export async function current(db, kv) {
  const cur = await load(db);
  if (cur.mode !== 'retired') return { ready: false, why: '沒有生效的退回版，唯一可信的是 D1' };
  const { out } = JSON.parse(await db.prepare('SELECT res FROM ops WHERE rev = ?').bind(cur.rev).first('res'));
  let r;
  try { r = await readOut(kv, out); } catch (e) { if (e.code !== 'kv') throw e; return { ready: false, why: e.message }; }
  if (diff(r.data, cur.data).length) return { ready: false, why: '退回版跟 D1 退役時的內容不一樣' };
  if ((await load(db)).head !== cur.head) return { ready: false, why: '讀的途中狀態又變了，請重讀' };
  return { ready: true, head: cur.head, out, data: r.data };
}
const imported = async db => JSON.parse(await db.prepare(`SELECT res FROM ops WHERE kind = 'import' ORDER BY rev DESC LIMIT 1`).first('res') || '{}');
export async function bringIn(db, kv, { op, head, clock }) {
  const cur = await load(db), im = await imported(db);
  // 從哪裡匯入：退役之後只能從生效的退回版；剛從退回版匯入、還沒啟用的，重新匯入也還是那一版。都不是才讀固定名稱
  let out = im.out || null;
  if (cur.mode === 'retired') { const r = await current(db, kv); if (!r.ready) throw stop('kv', '沒有匯入。' + r.why); out = r.out; }
  if (im.fixed && out && (await kvTouched(db, kv)).length) throw stop('kv', '有舊程式在寫固定名稱的 KV，沒有匯入。先查清楚是誰在寫');
  const { data, hash } = out ? await readOut(kv, out) : await readKv(kv);
  // 啟用過、而且之後有新的修改：再匯入會把那些修改蓋掉。只有還沒啟用過，或已經退役才可以
  const n = cur.mode === 'retired' ? 0 : await db.prepare(`SELECT COUNT(*) n FROM ops WHERE rev > (SELECT COALESCE(MAX(rev), 0) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze')`).first('n');
  // fixed = 固定名稱上一次確認過的樣子，用來發現有沒有舊程式還在寫
  return commit(db, { op, kind: 'import', req: { hash }, head: head ?? '', clock, seal, apply: () => {
    if (n) throw stop('kv', `D1 啟用之後已經有 ${n} 次修改，重新匯入會蓋掉，沒有搬`);
    return { data, res: { hash, fixed: out ? im.fixed : hash, ...(out ? { out } : {}) } };
  } });
}
// 切換前最後一關：來源跟匯入時一字不差、內容逐項相同，才恢復使用
export async function goLive(db, kv, { op, head, clock }) {
  const cur = await load(db), im = await imported(db), { data, hash } = im.out ? await readOut(kv, im.out) : await readKv(kv);
  if (canon(im.hash || {}) !== canon(hash)) throw stop('kv', '匯入之後 KV 又被改過，沒有切換。請重新匯入');
  const L = diff(data, cur.data);
  if (L.length) throw stop('kv', '比對不一樣，沒有切換：' + L.join('、'));
  return open(db, { op, clock, sum: cur.sum, head });
}
// 切換之後固定名稱應該再也不會變（我們自己從來不寫）。變了代表有舊程式還在寫
export async function kvTouched(db, kv) {
  const { fixed = {} } = await imported(db), out = [];
  for (const k of KEYS) if (await hashOf(await kv.get(k)) !== (fixed[k] ?? null)) out.push(k);
  return out;
}
// 退回：做出一份核對過、不會再變的退回版，然後 D1 退役。退回版只能讀；要繼續修改，從這一版重新匯入 D1
//   只認固定名稱的舊程式讀不到退回版，所以不能拿來接手。沒有為它把內容寫回固定名稱，因為沒有辦法保證安全
//   1 先取得獨占：frozen → leaving。之後 D1 只准做完或放棄，不能啟用、復原、修改
//   2 每一份內容寫到用自己檢查碼命名的位置，讀回來逐項比對
//   3 D1 退役，同一列記下這一版的檢查碼。這一刻才生效。中斷在任何一步，用同一個動作編號再做一次就會接著做
export async function goBack(db, kv, { op, head, clock, hook = none }) {
  const doing = op + ':leave', done = op + ':retire', cur0 = await load(db);
  if (cur0.op === done) return { added: [], again: true };
  if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');
  if (cur0.mode === 'retired') throw stop('mode', '已經退回過了');
  if (cur0.mode === 'leaving' && cur0.op !== doing) throw stop('leaving', '另一次退回還沒做完，要先做完或放棄');
  if ((await kvTouched(db, kv)).length) throw stop('kv', '有舊程式在寫固定名稱的 KV，沒有退回。先查清楚是誰在寫');
  if (cur0.mode === 'frozen') await leave(db, { op: doing, clock, sum: cur0.sum, head });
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
  if ((await kvTouched(db, kv)).length) throw stop('kv', '途中發現有舊程式在寫固定名稱的 KV，停下來。D1 沒有退役');
  const { results: added } = await db.prepare(`SELECT rev, kind, at FROM ops WHERE rev > (SELECT MAX(rev) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze', 'leave', 'stay', 'hush') ORDER BY rev`).all();
  await hook('retire');
  await retire(db, { op: done, clock, sum: cur.sum, head: cur.head, res: { out } });
  return { added };
}
// 放棄退回：D1 回到停用，仍然是唯一可信的那一份。已經寫出去、或還在路上的內容沒有人會去讀
export const dropBack = (db, kv, { op, head, sum, clock }) => stay(db, { op, head, sum, clock });
