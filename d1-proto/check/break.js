// 改壞測試：故意拿掉一條保護，測試一定要變紅。沒變紅 = 那條保護沒有被測到
import { spawn } from 'node:child_process';
const B = [      // [拿掉什麼, 檔案, 原本, 改成, 跑哪幾項, 預期變紅的那一個斷言]
  // 版本、輪次、狀態
  ['不檢查版本', 'schema.js', "WHEN s.rev <> NEW.base OR s.op <> NEW.baseOp THEN RAISE(ABORT, 'D1P:stale')", '', '2.2', '拿舊版本插入'],
  ['只比號碼、不比動作編號', 'schema.js', ' OR s.op <> NEW.baseOp', '', '2.4', '號碼對、動作編號不對'],
  ['資料庫不比輪次', 'schema.js', ' OR s.run <> NEW.baseRun', '', '2.4', '舊的輪次'],
  ['資料庫不比身分', 'schema.js', 's.db <> NEW.baseDb OR ', '', '2.4', '別的資料庫'],
  ['停用、恢復不換輪次', 'schema.js', ',\n  CHECK (run = baseRun + (kind IN ${TURN}))', '', '2.4', '停用但輪次沒有加一'],
  ['身分可以偷換', 'schema.js', ",\n  CHECK ((kind = 'hush') = (db <> baseDb))", '', '2.4', '偷換資料庫身分'],
  ['可以跳號', 'schema.js', ',\n  CHECK (rev = base + 1)', '', '2.2', '跳號'],
  ['停用時照樣可以寫', 'schema.js', "WHEN s.mode = 'frozen' AND NEW.kind NOT IN ('import', 'restore', 'open', 'leave', 'hush') THEN RAISE(ABORT, 'D1P:frozen')", '', '7.1', '之後不能寫'],
  ['使用中可以直接復原', 'schema.js', "WHEN s.mode = 'live' AND NEW.kind IN ('import', 'restore', 'open', 'leave', 'stay', 'retire') THEN RAISE(ABORT, 'D1P:mode')", '', '8.2', '沒停用不能復原'],
  ['退回中可以恢復、復原、修改', 'schema.js', "WHEN s.mode = 'leaving' AND NEW.kind NOT IN ('stay', 'retire') THEN RAISE(ABORT, 'D1P:leaving')", '', '9.11', '看過新版本的恢復'],
  ['退役後可以恢復', 'schema.js', "WHEN s.mode = 'retired' AND NEW.kind <> 'import' THEN RAISE(ABORT, 'D1P:frozen')", '', '9.4', 'D1 退役，不能再寫、不能恢復'],
  ['沒有主要紀錄也收', 'schema.js', "WHEN NOT EXISTS (SELECT 1 FROM state) AND NEW.past = 0 THEN RAISE(ABORT, 'D1P:none')", '', '1.6', '資料庫也擋'],
  ['重建專用欄位不擋', 'schema.js', "WHEN EXISTS (SELECT 1 FROM state) AND NEW.past = 1 THEN RAISE(ABORT, 'D1P:past')", '', '2.2', '重建歷史專用的欄位'],
  ['可以直接改 state', 'schema.js', "RAISE(ABORT, 'D1P:direct') END;\nEND`,\n  `CREATE TRIGGER state_first", "NULL END;\nEND`,\n  `CREATE TRIGGER state_first", '1.3', '直接改持倉'],
  ['程式不比網頁看到的版本', 'store.js', "if (head != null && head !== cur.head) throw", 'if (false) throw', '2.1', '舊的'],
  ['程式不比掃描的輪次', 'store.js', "if (run != null && run !== cur.runId) throw", 'if (false) throw', '7.5', '舊的掃描、舊的通知'],
  ['提醒不比輪次', 'store.js', "if (run !== cur.runId) throw", 'if (false) throw', '7.5', '舊的掃描、舊的通知'],
  ['掃描被擋就放棄', 'store.js', 'newDb, tries = 3,', 'newDb, tries = 1,', '3.5', '掃描自動重讀重審'],
  // 讀不到、重複、斷線
  ['不檢查規則在不在', 'store.js', 'if (bad.length) throw', 'if (false) throw', '1.4,8.13', '說無法核實'],
  ['不核對檢查碼', 'store.js', "if (await sha(row.data) !== row.sum) throw stop('lost', TXT.lost, { why: 'sum' });", '', '1.5', '不是 0 筆'],
  ['沒有查動作做過沒', 'store.js', 'if (old) return old;', '', '4.1,4.3', '一個是真的做'],
  ['同編號不同內容照收', 'store.js', "if (r && r.ask !== ask) throw stop('reused', TXT.reused);", '', '4.2', '拒絕'],
  ['斷線就說沒存', 'store.js', "throw stop('unknown', TXT.unknown, { from: String(e.message).slice(0, 200) });", "throw stop('bad', '沒有存');", '5.2', '不確定'],
  ['斷線後不查自己的編號', 'store.js', 'if (r) return r;\n      throw', 'throw', '5.1', '查到自己的編號'],
  ['重試時讀不到現在，還是說好了', 'store.js', "throw stop('unsure', STILL.unsure, { did: true, why: e.code });", "return { again: true, still: 'yes', then: JSON.parse(r.res), ...JSON.parse(r.res) };", '8.13', '說無法核實'],
  ['復原掉的修改，重試還說在', 'store.js', "{ still = 'gone'; break; }", 'break;', '8.2', '當初的賣出重試'],
  ['復原兩次，只看有沒有復原過', 'store.js', 'if (x.rev <= top) { top = x.src;', '{ top = Math.min(top, x.src);', '8.15', '第二次復原：又在了'],
  ['當時的結果直接當成現在的', 'store.js', 'then: { ...JSON.parse(r.res), rev: r.rev }', '...JSON.parse(r.res), then: { ...JSON.parse(r.res), rev: r.rev }', '4.3', '回舊結果'],
  // 送通知
  ['已送可以改回沒送', 'schema.js', "WHEN OLD.status IN ('sent', 'checked') THEN RAISE(ABORT, 'D1P:done')", '', '6.8', '已送是終點'],
  ['送出中可以再搶', 'schema.js', "WHEN OLD.status = 'sending' AND NEW.status = 'sending' THEN RAISE(ABORT, 'D1P:busy')", '', '6.12', '資料庫也擋'],
  ['作廢的可以復活', 'schema.js', "WHEN OLD.status = 'void' AND NEW.status NOT IN ('wait', 'unknown') THEN RAISE(ABORT, 'D1P:void')", '', '6.19', '資料庫也不准復活'],
  ['疑問可以擦掉', 'schema.js', "WHEN (OLD.extra = 1 AND NEW.extra = 0) OR (OLD.unsure IS NOT NULL AND NEW.unsure IS NULL) THEN RAISE(ABORT, 'D1P:doubt')", '', '6.14', '擦掉疑問'],
  ['停用中可以排通知', 'schema.js', "WHEN NEW.past = 0 AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND run = NEW.run AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:run')", '', '7.4', '擋'],
  ['取得資格時不看版本', 'store.js', ' AND rev = ? AND op = ?)`', " AND ? > -1 AND ? <> '')`", '6.10', '這一輪不送'],
  ['取得資格時不看停用', 'store.js', "WHERE mode = 'live' AND quiet = 0 AND bar < outbox.day AND run = outbox.run AND db = ? AND run = ? AND rev = ? AND op = ?", "WHERE ? <> '' AND ? > -1 AND ? > -1 AND ? <> ''", '7.1', '路上的發送'],
  ['取得資格時不看這一則的狀態', 'store.js', 'id = ? AND status = ? AND tries = ? AND until', "id = ? AND ? <> '' AND ? > -1 AND until", '6.1', '20 個都看到要送'],
  ['沒搶到也送', 'store.js', "if (!got.results.length) { log.push([n.id, 'skip']); continue; }", '', '6.10', '這一輪不送'],
  ['取得資格時不看期限', 'store.js', 'AND until > ? AND ${OK_NOW}`', 'AND ? > 0 AND ${OK_NOW}`', '6.17', '後面那則沒有領'],
  ['拿到資格後不再看期限', 'store.js', 'if (!result && clock() >= n.until)', 'if (false)', '6.18', '過期'],
  ['送達時間記成這一輪開始的時間', 'store.js', 'doneAt = clock();', 'doneAt = now;', '6.13', '15:14:59.9 開始'],
  ['不知道就當沒送到', 'store.js', "result = e.sure ? 'failed' : 'unknown'", "result = 'failed'", '6.5', '買賣只出現一次'],
  ['中斷的不轉成不知道', 'store.js', "WHERE status = 'sending' AND at <= ?`", "WHERE status = 'sending' AND at <= ? AND 0`", '6.4', '補一則，沒有買賣字'],
  ['核對那一則沒有上限', 'store.js', "status = 'unknown' AND extra = 0 AND at", "status = 'unknown' AND at", '6.5', '買賣只出現一次'],
  ['補的還是寫買賣', 'store.js', 'cur.data, { extra, bar', 'cur.data, { extra: 0, bar', '6.4', '補一則，沒有買賣字'],
  ['試的次數沒有上限', 'store.js', "tries < ?2 AND", "?2 AND", '6.7', '最多 6 次'],
  ['遲到的成功不記', 'store.js', "WHERE ${mine} AND status IN ('sending', 'unknown')`", "WHERE ${mine} AND status = 'sending'`", '6.11', '改成已送，時間是平台回答的時間'],
  ['遲到的回應不看是不是自己拿著', 'store.js', '`id = ?1 AND owner = ?2 AND run', "`id = ?1 AND ?2 <> '' AND run", '6.21', '別人正要送核對'],
  ['遲到的回應不補記歷史', 'store.js', "WHERE owner = ? AND result IS NULL').bind(result", "WHERE owner = ? AND 0').bind(result", '6.19', '歷史有補記'],
  ['恢復時不作廢舊通知', 'store.js', "...(kind === 'open' ? [", "...(false ? [", '7.2', '舊的不送'],
  ['作廢時忘了可能送到過', 'store.js', "unsure = CASE WHEN status IN ('sending', 'unknown') THEN COALESCE(unsure, at) ELSE unsure END, status = 'void'", "status = 'void'", '7.3', '買賣只有當初那一次'],
  ['恢復時不看核對碼', 'store.js', "if (!['freeze', 'hush'].includes(kind) && sum !== cur.sum)", 'if (false)', '7.2', '核對碼不對'],
  ['外面的紀錄讀不到照送', 'store.js', "catch (e) { log.push([n.id, 'ledger']); continue; }", 'catch (e) {}', '6.20', '讀不到：沒領'],
  ['外面的紀錄寫不進去照送', 'store.js', "catch (e) { result = 'failed'; }", 'catch (e) {}', '6.20', '寫不進去：明確沒送'],
  ['倒回舊時間點，不看外面的紀錄', 'store.js', 'if (led && !(await', 'if (false && !(await', '8.11', '不重送'],
  // 備份、復原、封鎖
  ['備份不驗檢查碼', 'store.js', "if (sum !== await sha(canon(x))) bad('內容跟檢查碼對不起來');", '', '8.3', '通知被改'],
  ['備份不驗動作連續', 'store.js', "bad('動作紀錄不連續')", 'void 0', '8.3', '少最後一個動作'],
  ['空白的備份照收', 'store.js', "if (!b.ops.some(o => o.kind === 'import')) bad('還沒有匯入過資料');", '', '8.3', '別庫、空白'],
  ['缺欄位的備份照收', 'store.js', "bad('持倉或掛單表的結構不完整')", 'void 0', '8.3', '少掛單表'],
  ['別的資料庫的備份照收', 'store.js', 'if (b.ops.some((o, i) => !results[i] || key(o) !== key(results[i]))) throw', 'if (false) throw', '8.3', '別庫、動作編號碰巧相同'],
  ['歷史只比動作編號', 'store.js', 'key = o => canon({ ...o, data: null, past: 0 })', 'key = o => o.op', '8.3', '別庫、動作編號碰巧相同'],
  ['復原不用帶看過的版本', 'store.js', "req: { sum: b.sum }, head: head ?? ''", "req: { sum: b.sum }, head: plan.head", '8.2', '版本不對、沒帶版本'],
  ['重建不用明確指定備份', 'store.js', "if (confirm !== b.sum) throw", 'if (false) throw', '8.5', '沒有明確指定備份，不重建'],
  ['重建後不封鎖、不換身分', 'store.js', "...put('state', [{ ...b.state, mode: 'frozen' }]), hushOp(db, old, op, now)]", "...put('state', [{ ...b.state, mode: 'frozen' }])]", '8.5', '停用、封鎖、換了身分'],
  ['復原後不封鎖通知', 'schema.js', "quiet = CASE WHEN NEW.kind IN ('restore', 'hush') THEN 1", "quiet = CASE WHEN NEW.kind = 'x' THEN 1", '8.2', '內容回到備份，停用、封鎖'],
  ['沒有界線日', 'schema.js', "bar = CASE WHEN NEW.kind IN ('restore', 'hush') THEN MAX(bar, date(NEW.at / 1000 + 28800, 'unixepoch')) ELSE bar END", 'bar = bar', '8.5', '當天不能解除'],
  ['封鎖中可以排通知', 'schema.js', "WHEN NEW.past = 0 AND NEW.status <> 'void' AND EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:quiet')", '', '8.14', '資料庫也擋封鎖中的通知'],
  ['復原前的跌破還是叫賣', 'domain.js', ' && p.brokeOn > bar)', ')', '8.5', '隔天的收盤整理照送，舊跌破只寫請核對'],
  ['復原後第一次算到的跌破當成新的', 'domain.js', 'cur.bar && p.lastDate <= cur.bar ? cur.bar : r.date', 'r.date', '8.16', '復原後第一次算就已經跌破'],
  ['退役的備份可以拿來重建', 'store.js', "if (!['live', 'frozen'].includes(old.mode)) throw", 'if (false) throw', '8.12', '已退役的'],
  // 掃描、成績
  ['通知不跟持倉同一組存', 'store.js', '...(out.notes || []).map(n => insNote(db, n, cur, rev, now)),', '', '1.1', '有排進通知'],
  ['掃描不比持倉版本', 'domain.js', 'u[0].pv !== posVer(p) || ', '', '3.5', '掃描自動重讀重審'],
  ['改過的還說合格', 'domain.js', "d.swing.positions.every(p => (c.pvs || {})[p.id] === posVer(p))", 'true', '6.15', '送出後改持倉'],
  ['不看期限就算準時', 'domain.js', ' && t.doneAt <= due', '', '6.13', '15:14:59.9 開始'],
  ['缺資料的也算準時合格', 'domain.js', ' && t.q === 1', '', '6.16', '缺一檔'],
  // KV
  ['KV 沒有就當空的', 'move.js', 'if (text[k] == null && MUST.includes(k)) throw', 'if (false) throw', '9.6', '擋'],
  ['切換前不再讀一次 KV', 'move.js', "if (canon(im) !== canon(hash)) throw", 'if (false) throw', '9.7', '不切換'],
  ['切換前不逐項比對', 'move.js', "if (L.length) throw stop('kv', '比對不一樣，沒有切換", "if (false) throw stop('kv', '比對不一樣，沒有切換", '9.8', '不切換'],
  ['退回時蓋掉 KV', 'move.js', "if ((await kvTouched(db, kv)).length) throw stop('kv', 'KV 在這段期間", "if (false) throw stop('kv', 'KV 在這段期間", '9.5', 'KV 沒被蓋'],
  ['退回寫到一半不再看 KV', 'move.js', "if ((await kvTouched(db, kv)).length) throw stop('kv', '寫到一半", "if (false) throw stop('kv', '寫到一半", '9.13', '停'],
  ['卡住的退回醒來照寫', 'move.js', 'if ((await load(db)).head !== cur.head) throw', 'if (false) throw', '9.15', '舊的停下來，KV 還是 555'],
  ['放棄過的退回可以再用同一個編號', 'move.js', "if (cur.mode !== 'leaving' || cur.op !== doing) throw", 'if (false) throw', '9.15', '放棄過的編號不能再用'],
  ['一半的 KV 可以匯入', 'move.js', 'if (!await kvReady(kv)) throw', 'if (false) throw', '9.12', '不能拿一半的 KV 匯入'],
  ['啟用後重新匯入蓋掉修改', 'move.js', "if (n) throw stop('kv', `D1", "if (false) throw stop('kv', `D1", '9.9', '擋'],
  ['沒停用就退回', 'move.js', "if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');", '', '9.4', '沒停用不能退'],
  ['另一次退回可以插隊', 'move.js', "if (cur0.mode === 'leaving' && cur0.op !== doing) throw", 'if (false) throw', '9.11', '看過新版本的恢復'],
  // 測試介面
  ['假資料的控制介面沒有鎖', 'lab.js', "if (env.LAB !== 'fake-only')", 'if (false)', '7.8', '404'],
];
const want = process.env.ONLY && process.env.ONLY.split(',').map(Number), L = B.map((b, i) => [i, b]).filter(([i]) => !want || want.includes(i)), out = [];
// 判定：一定要是「預期的那一個斷言」自己變紅。測具例外、找不到要改的地方、別的斷言變紅，都不算抓到，分開列
await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = L.shift());) {
  const [i, [n, file, a, b, only, hit]] = x;
  const r = await new Promise(f => { let t = ''; const c = spawn('node', [new URL('test.js', import.meta.url).pathname], { env: { ...process.env, ONLY: only, JOBS: '1', PATCH: JSON.stringify({ [file]: [].concat(a).map((x, k) => [x, [].concat(b)[k]]) }) } }); c.stdout.on('data', d => (t += d)); c.stderr.on('data', d => (t += d)); c.on('close', code => f({ code, t })); });
  const red = r.t.split('\n').filter(l => l.startsWith('✗')), fact = red.filter(l => !l.includes('測具例外')), got = hit && fact.find(l => { const w = l.split('｜')[1].split('：得到')[0]; return w.startsWith(hit) || w.includes('：' + hit); });
  out[i] = { n, i, ok: !!got, odd: red.length - fact.length, line: `${got ? '抓到' : '沒抓到'}｜${n}｜${(got || fact.join(' ／ ') || red[0] || r.t).slice(0, 400).replace(/\n/g, ' ')}` };
} }));
const all = out.filter(Boolean), miss = all.filter(x => !x.ok), odd = all.filter(x => x.odd);
console.log((process.env.V ? all : miss).map(x => `${x.i} ${x.line}`).join('\n'));
console.log(`改壞 ${all.length} 種，由預期的斷言抓到 ${all.length - miss.length}；另外同時出現測具例外的有 ${odd.length} 種（不列入抓到的依據）${odd.length ? '：' + odd.map(x => x.n).join('、') : ''}`); process.exit(miss.length ? 1 : 0);
