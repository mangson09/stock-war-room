// 改壞測試：故意拿掉一條保護，測試一定要變紅。沒變紅 = 那條保護沒有被測到
import { spawn } from 'node:child_process';
const B = [      // [拿掉什麼, 檔案, 原本, 改成, 跑哪幾項]
  ['不檢查版本', 'schema.js', "WHEN s.rev <> NEW.base OR s.op <> NEW.baseOp THEN RAISE(ABORT, 'D1P:stale')", '', '2.2,3.1,3.2'],
  ['只比號碼、不比動作編號（資料庫）', 'schema.js', ' OR s.op <> NEW.baseOp', '', '2.4'],
  ['停用時照樣可以寫', 'schema.js', "WHEN s.mode = 'frozen' AND NEW.kind NOT IN ('import', 'restore', 'open', 'retire') THEN RAISE(ABORT, 'D1P:frozen')", '', '7.1,9.2'],
  ['使用中可以直接復原', 'schema.js', "WHEN s.mode = 'live' AND NEW.kind IN ('import', 'restore', 'open', 'retire') THEN RAISE(ABORT, 'D1P:mode')", '', '8.2'],
  ['退役後可以恢復', 'schema.js', "WHEN s.mode = 'retired' AND NEW.kind <> 'import' THEN RAISE(ABORT, 'D1P:frozen')", '', '9.4'],
  ['沒有主要紀錄也收', 'schema.js', "WHEN NOT EXISTS (SELECT 1 FROM state) AND NEW.past = 0 THEN RAISE(ABORT, 'D1P:none')", '', '1.4'],
  ['重建專用欄位不擋', 'schema.js', "WHEN EXISTS (SELECT 1 FROM state) AND NEW.past = 1 THEN RAISE(ABORT, 'D1P:past')", '', '2.2'],
  ['可以跳號', 'schema.js', ',\n  CHECK (rev = base + 1)', '', '2.2'],
  ['停用、恢復可以順便改內容', 'schema.js', "WHEN NEW.kind IN ('freeze', 'open', 'retire') AND (NEW.data IS NOT s.data OR NEW.sum <> s.sum) THEN RAISE(ABORT, 'D1P:data')", '', '2.4'],
  ['可以直接改 state', 'schema.js', "RAISE(ABORT, 'D1P:direct') END;\nEND`,\n  `CREATE TRIGGER state_first", "NULL END;\nEND`,\n  `CREATE TRIGGER state_first", '1.3'],
  ['已送可以改回沒送', 'schema.js', "WHEN OLD.status IN ('sent', 'checked') THEN RAISE(ABORT, 'D1P:done')", '', '6.8'],
  ['送出中可以再搶', 'schema.js', "WHEN OLD.status = 'sending' AND NEW.status = 'sending' THEN RAISE(ABORT, 'D1P:busy')", '', '6.12'],
  ['疑問可以擦掉', 'schema.js', "WHEN (OLD.extra = 1 AND NEW.extra = 0) OR (OLD.unsure IS NOT NULL AND NEW.unsure IS NULL) THEN RAISE(ABORT, 'D1P:doubt')", '', '6.14'],
  ['停用中可以排通知', 'schema.js', "WHEN NEW.past = 0 AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:stale')", '', '7.4'],
  ['不檢查觸發器在不在', 'store.js', 'if (bad.length) throw', 'if (false) throw', '1.4'],
  ['不核對檢查碼', 'store.js', "if (await sha(row.data) !== row.sum) throw stop('lost', TXT.lost, { why: 'sum' });", '', '1.5'],
  ['不先比網頁看到的版本', 'store.js', "if (head !== undefined && head !== cur.head) throw stop('stale', TXT.stale, { head: cur.head });", '', '2.1,3.1'],
  ['沒有查動作做過沒', 'store.js', 'if (old) return old;', '', '4.1,4.3'],
  ['同編號不同內容照收', 'store.js', "if (r && r.ask !== ask) throw stop('reused', TXT.reused);", '', '4.2'],
  ['斷線就說沒存', 'store.js', "throw stop('unknown', TXT.unknown, { from: String(e.message).slice(0, 200) });", "throw stop('bad', '沒有存');", '5.2'],
  ['斷線後不查自己的編號', 'store.js', 'if (r) return r;\n      throw', 'throw', '5.1'],
  ['掃描被擋就放棄', 'store.js', 'now, tries = 3 })', 'now, tries = 1 })', '3.5'],
  ['取得資格時不看版本', 'store.js', " AND EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND rev = ? AND op = ?)`", " AND (? > 0 OR ? = '')`", '6.10'],
  ['取得資格時不看狀態', 'store.js', 'id = ? AND status = ? AND tries = ?', "id = ? AND ? <> '' AND ? > -1", '6.1'],
  ['沒搶到也送', 'store.js', "if (!got.results.length) { log.push([n.id, 'skip']); continue; }", '', '6.1,6.10'],
  ['不知道就當沒送到', 'store.js', "result = e.sure ? 'failed' : 'unknown'", "result = 'failed'", '6.5'],
  ['中斷的不轉成不知道', 'store.js', "WHERE status = 'sending' AND at <= ?`", "WHERE status = 'sending' AND at <= ? AND 0`", '6.4'],
  ['核對那一則沒有上限', 'store.js', "status = 'unknown' AND extra = 0", "status = 'unknown'", '6.5'],
  ['補的還是寫買賣', 'store.js', "const extra = n.status === 'unknown' ? 1 : 0, r = render({ ...n, need: JSON.parse(n.need) }, cur.data, { extra })", "const extra = n.status === 'unknown' ? 1 : 0, r = render({ ...n, need: JSON.parse(n.need) }, cur.data, { extra: 0 })", '6.4'],
  ['試的次數沒有上限', 'store.js', "tries < ?2 AND", "?2 AND", '6.7'],
  ['不看期限', 'store.js', ["AND until > ?1 AND (status = 'wait'", 'AND tries = ? AND until > ? AND'], ["AND ?1 AND (status = 'wait'", 'AND tries = ? AND ? > 0 AND'], '6.7'],
  ['恢復時不作廢舊通知', 'store.js', "...(kind === 'open' ? [", "...(false ? [", '7.2'],
  ['恢復時不看核對碼', 'store.js', "if (kind !== 'freeze' && sum !== cur.sum)", 'if (false)', '7.2'],
  ['作廢時忘了可能送到過', 'store.js', "unsure = CASE WHEN status IN ('sending', 'unknown') THEN COALESCE(unsure, at) ELSE unsure END, status = 'void'", "status = 'void'", '7.3'],
  ['備份不驗檢查碼', 'store.js', "if (sum !== await sha(canon(x))) bad('內容跟檢查碼對不起來');", '', '8.5'],
  ['備份不驗動作連續', 'store.js', "bad('動作紀錄不連續')", 'void 0', '8.5'],
  ['別的資料庫的備份照收', 'store.js', 'if (old.rev > cur.rev || (old.rev > 0', 'if (false && (old.rev > 0', '8.3'],
  ['重建後直接啟用', 'store.js', "{ ...b.state, mode: 'frozen' }", 'b.state', '8.4'],
  ['通知不跟持倉同一組存', 'store.js', '...(out.notes || []).map(n => insNote(s, n, rev, now)),', '', '1.1'],
  ['掃描不比持倉版本', 'domain.js', 'u[0].pv !== posVer(p) || ', '', '3.5'],
  ['改過的還說合格', 'domain.js', "d.swing.positions.every(p => (c.pvs || {})[p.id] === posVer(p))", 'true', '3.4,6.2'],
  ['KV 沒有就當空的', 'move.js', 'if (text[k] == null && MUST.includes(k)) throw', 'if (false) throw', '9.1,9.6'],
  ['切換前不再讀一次 KV', 'move.js', "if (!im || canon(JSON.parse(im).hash) !== canon(hash)) throw", 'if (false) throw', '9.7'],
  ['切換前不逐項比對', 'move.js', "if (L.length) throw stop('kv', '比對不一樣，沒有切換", "if (false) throw stop('kv', '比對不一樣，沒有切換", '9.8'],
  ['退回時蓋掉 KV', 'move.js', 'if (other.length) throw', 'if (false) throw', '9.5'],
  ['啟用後重新匯入蓋掉修改', 'move.js', 'if (n || cur.head !== seen.head) throw', 'if (false) throw', '9.9'],
  ['退回寫到一半就卡死', 'move.js', 'if (await kv.get(k) !== mine(k)) other.push(k)', 'other.push(k)', '9.10'],
  ['沒停用就退回', 'move.js', "if (cur.mode !== 'frozen') throw", 'if (false) throw', '9.4'],
];
const L = B.map((b, i) => [i, b]), out = [];
await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = L.shift());) {
  const [i, [n, file, a, b, only]] = x;
  const r = await new Promise(f => { let t = ''; const c = spawn('node', [new URL('test.js', import.meta.url).pathname], { env: { ...process.env, ONLY: only, JOBS: '1', PATCH: JSON.stringify({ [file]: [].concat(a).map((x, k) => [x, [].concat(b)[k]]) }) } }); c.stdout.on('data', d => (t += d)); c.stderr.on('data', d => (t += d)); c.on('close', code => f({ code, t })); });
  const real = r.t.includes('✗') && !r.t.includes('改壞的地方找不到');
  out[i] = `${r.code && real ? '抓到' : '沒抓到'}｜${n}｜${(r.t.split('\n').find(l => l.startsWith('✗')) || r.t).slice(0, 170).replace(/\n/g, ' ')}`;
} }));
const miss = out.filter(x => x.startsWith('沒抓到'));
console.log(process.env.V ? out.join('\n') : miss.join('\n')); console.log(`改壞 ${B.length} 種，抓到 ${B.length - miss.length}`); process.exit(miss.length ? 1 : 0);
