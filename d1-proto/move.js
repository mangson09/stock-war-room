// D1 隔離原型：KV 搬進 D1、退回 KV。只跑在本機的假 KV 上
//   KV 那邊沒有辦法證明「已經沒有人在寫」，所以順序一定是：先停全部寫入 → 等 → 匯入 → 再讀一次 KV 還是一樣 → 逐項比對 → 才切換
import { commit, open, load, sha, stop, canon, retire } from './store.js';
import { shape } from './domain.js';
const KEYS = ['swing', 'orders', 'runs', 'runsOff'], MUST = ['swing', 'orders'];
async function readKv(kv) {
  const text = {}, hash = {};
  for (const k of KEYS) {
    text[k] = await kv.get(k);
    if (text[k] == null && MUST.includes(k)) throw stop('kv', `KV 讀不到 ${k}，不能當成空的，沒有搬`);
    hash[k] = text[k] == null ? null : await sha(text[k]);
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
export async function bringIn(db, kv, { op, now }) {
  const { data, hash } = await readKv(kv), seen = await load(db);
  // 啟用過、而且之後有新的修改：再匯入會把那些修改蓋掉。只有還沒啟用過，或已經退回 KV（retired）才可以
  const n = seen.mode === 'retired' ? 0 : await db.prepare(`SELECT COUNT(*) n FROM ops WHERE rev > (SELECT COALESCE(MAX(rev), 0) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze')`).first('n');
  return commit(db, { op, kind: 'import', req: { hash }, now, apply: (d, cur) => {
    if (n || cur.head !== seen.head) throw stop('kv', `D1 啟用之後已經有 ${n} 次修改，重新匯入會蓋掉，沒有搬。要回到 KV 請用退回`);
    return { data, res: { hash } };
  } });
}
// 切換前最後一關：KV 跟匯入時一字不差、內容逐項相同，才恢復使用
export async function goLive(db, kv, { op, now }) {
  const cur = await load(db), im = await db.prepare(`SELECT res FROM ops WHERE kind = 'import' ORDER BY rev DESC LIMIT 1`).first('res'), { data, hash } = await readKv(kv);
  if (!im || canon(JSON.parse(im).hash) !== canon(hash)) throw stop('kv', '匯入之後 KV 又被改過，沒有切換。請重新匯入');
  const L = diff(data, cur.data);
  if (L.length) throw stop('kv', '比對不一樣，沒有切換：' + L.join('、'));
  return open(db, { op, now, sum: cur.sum, head: cur.head });
}
// 切換之後 KV 應該再也不會變。變了代表有舊程式還在寫
export async function kvTouched(db, kv) {
  const im = JSON.parse(await db.prepare(`SELECT res FROM ops WHERE kind = 'import' ORDER BY rev DESC LIMIT 1`).first('res')).hash, out = [];
  for (const k of KEYS) { const t = await kv.get(k); if ((t == null ? null : await sha(t)) !== im[k]) out.push(k); }
  return out;
}
// 退回 KV：要先停用。把 D1 現在的內容寫過去、讀回來逐項比對、一樣才讓 D1 退役。回傳匯入之後新增了哪些動作
export async function goBack(db, kv, { op, now }) {
  const cur = await load(db);
  if (cur.mode !== 'frozen') throw stop('mode', '要先停用，才能退回');
  // KV 要嘛跟匯入時一樣，要嘛是上次退回寫到一半（跟現在要寫的一字不差）。其他都是別人改的
  const mine = k => JSON.stringify(cur.data[k]), other = [];
  for (const k of await kvTouched(db, kv)) if (await kv.get(k) !== mine(k)) other.push(k);
  if (other.length) throw stop('kv', 'KV 在這段期間被改過，不能直接蓋掉，先逐項核對');
  const { results: added } = await db.prepare(`SELECT rev, kind, at FROM ops WHERE rev > (SELECT MAX(rev) FROM ops WHERE kind = 'import') AND kind NOT IN ('open', 'freeze') ORDER BY rev`).all();
  for (const k of KEYS) if (cur.data[k] !== undefined) await kv.put(k, mine(k));
  const L = diff(cur.data, (await readKv(kv)).data);
  if (L.length) throw stop('kv', '寫回 KV 之後比對不一樣，D1 沒有退役：' + L.join('、'));
  await retire(db, { op, now, sum: cur.sum, head: cur.head });
  return { added };
}
