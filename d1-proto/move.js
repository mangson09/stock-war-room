// D1 隔離原型：KV 搬進 D1、退回 KV。只跑在本機的假 KV 上
//   KV 那邊沒有辦法證明「已經沒有人在寫」，所以順序一定是：先停全部寫入 → 等 → 匯入 → 再讀一次 KV 還是一樣 → 逐項比對 → 才切換
import { commit, open, leave, stay, retire, load, sha, stop, canon } from './store.js';
import { shape } from './domain.js';
const KEYS = ['swing', 'orders', 'runs', 'runsOff'], MUST = ['swing', 'orders'], NOTE = 'd1out', none = async () => {};
const hashOf = async t => (t == null ? null : sha(t));
async function readKv(kv, pre = '') {
  const text = {}, hash = {};
  for (const k of KEYS) {
    text[k] = await kv.get(pre + k);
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
// 退回的進度單，放在 KV：{ op 哪一次退回, step: copying 正在寫／done 做完／dropped 放棄, known 我們自己寫過的內容 }
//   只要有進度單而且不是 done，KV 裡的持倉就可能只寫了一半，誰都不能拿來用
const note = async kv => JSON.parse(await kv.get(NOTE) || 'null');
export async function kvReady(kv) { const n = await note(kv); return !n || n.step === 'done'; }
export async function bringIn(db, kv, { op, head, clock }) {
  if (!await kvReady(kv)) throw stop('kv', '上一次退回 KV 沒有做完，KV 裡的內容可能只有一半，不能匯入');
  const { data, hash } = await readKv(kv), cur = await load(db);
  // 啟用過、而且之後有新的修改：再匯入會把那些修改蓋掉。只有還沒啟用過，或已經退回 KV（retired）才可以
  const n = cur.mode === 'retired' ? 0 : await db.prepare(`SELECT COUNT(*) n FROM ops WHERE rev > (SELECT COALESCE(MAX(rev), 0) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze')`).first('n');
  return commit(db, { op, kind: 'import', req: { hash }, head: head ?? '', clock, apply: () => {
    if (n) throw stop('kv', `D1 啟用之後已經有 ${n} 次修改，重新匯入會蓋掉，沒有搬。要回到 KV 請用退回`);
    return { data, res: { hash } };
  } });
}
const imported = async db => JSON.parse(await db.prepare(`SELECT res FROM ops WHERE kind = 'import' ORDER BY rev DESC LIMIT 1`).first('res') || '{}').hash || {};
// 切換前最後一關：KV 跟匯入時一字不差、內容逐項相同，才恢復使用
export async function goLive(db, kv, { op, head, clock }) {
  const cur = await load(db), im = await imported(db), { data, hash } = await readKv(kv);
  if (canon(im) !== canon(hash)) throw stop('kv', '匯入之後 KV 又被改過，沒有切換。請重新匯入');
  const L = diff(data, cur.data);
  if (L.length) throw stop('kv', '比對不一樣，沒有切換：' + L.join('、'));
  return open(db, { op, clock, sum: cur.sum, head });
}
// 切換之後 KV 應該再也不會變。變了代表有舊程式還在寫。我們自己退回時寫過的不算
export async function kvTouched(db, kv) {
  const im = await imported(db), known = (await note(kv) || {}).known || [], out = [];
  for (const k of KEYS) { const h = await hashOf(await kv.get(k)); if (h !== (im[k] ?? null) && !known.includes(h)) out.push(k); }
  return out;
}
// 退回 KV
//   1 先取得獨占：frozen → leaving。之後 D1 只准做完或放棄，不能啟用、復原、修改
//   2 寫到暫存區，讀回來逐項比對
//   3 開進度單，再寫正式的位置，讀回來逐項比對
//   4 D1 退役，進度單改成做完。中斷在任何一步，用同一個動作編號再做一次就會接著做
export async function goBack(db, kv, { op, head, clock, hook = none }) {
  const doing = op + ':leave', done = op + ':retire', cur0 = await load(db);
  if (cur0.op === done) { await kv.put(NOTE, JSON.stringify({ ...await note(kv), op, step: 'done' })); return { added: [], again: true }; }
  if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');
  if (cur0.mode === 'retired') throw stop('mode', '已經退回過了');
  if (cur0.mode === 'leaving' && cur0.op !== doing) throw stop('leaving', '另一次退回還沒做完，要先做完或放棄');
  if ((await kvTouched(db, kv)).length) throw stop('kv', 'KV 在這段期間被改過，不能直接蓋掉，先逐項核對');
  if (cur0.mode === 'frozen') await leave(db, { op: doing, clock, sum: cur0.sum, head });
  await hook('leave');
  const cur = await load(db);
  if (cur.mode !== 'leaving' || cur.op !== doing) throw stop('run', '這次退回已經被放棄或做完，要重新開始一次');
  const pre = `${NOTE}:${op}:`, K = KEYS.filter(k => cur.data[k] !== undefined), mine = k => JSON.stringify(cur.data[k]);
  for (const k of K) await kv.put(pre + k, mine(k));
  const L0 = diff(cur.data, (await readKv(kv, pre)).data);
  if (L0.length) throw stop('kv', '暫存區比對不一樣，還沒有動到 KV 的正式內容：' + L0.join('、'));
  const old = await note(kv);
  await kv.put(NOTE, JSON.stringify({ op, step: 'copying', known: [...new Set([...((old || {}).known || []), ...await Promise.all(K.map(k => sha(mine(k))))])] }));
  for (const k of K) {
    await hook('put:' + k);
    // 卡了很久才醒來的：這次退回可能早就被放棄、或別人已經接著做完。不是自己在做就不再碰 KV
    if ((await load(db)).head !== cur.head) throw stop('run', '這次退回已經被放棄或做完，沒有再寫 KV');
    if ((await kvTouched(db, kv)).length) throw stop('kv', '寫到一半發現 KV 被別人改過，停下來。D1 沒有退役');
    await kv.put(k, mine(k));
  }
  const L = diff(cur.data, (await readKv(kv)).data);
  if (L.length) throw stop('kv', '寫回 KV 之後比對不一樣，D1 沒有退役：' + L.join('、'));
  const { results: added } = await db.prepare(`SELECT rev, kind, at FROM ops WHERE rev > (SELECT MAX(rev) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze', 'leave', 'stay', 'hush') ORDER BY rev`).all();
  await hook('retire');
  await retire(db, { op: done, clock, sum: cur.sum, head: cur.head });
  await kv.put(NOTE, JSON.stringify({ ...await note(kv), step: 'done' }));
  return { added };
}
// 放棄退回：D1 回到停用，仍然是唯一可信的那一份。KV 可能只寫了一半，進度單留著 dropped，誰都不能拿來用
export async function dropBack(db, kv, { op, head, sum, clock }) {
  const r = await stay(db, { op, head, sum, clock });
  const n = await note(kv);
  if (n) await kv.put(NOTE, JSON.stringify({ ...n, step: 'dropped' }));
  return r;
}
