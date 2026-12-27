// 改壞測試：故意拿掉一條保護，測試一定要變紅。沒變紅 = 那條保護沒有被測到
import { spawn } from 'node:child_process';
const B = [      // [拿掉什麼, 檔案, 原本, 改成, 跑哪幾項, [預期變紅的斷言編號, 名稱]]
  // 版本、輪次、狀態
  ['不檢查版本', 'schema.js', "WHEN s.rev <> NEW.base OR s.op <> NEW.baseOp THEN RAISE(ABORT, 'D1P:stale')", '', '2.2', ['2.2#1', '拿舊版本插入']],
  ['只比號碼、不比動作編號', 'schema.js', ' OR s.op <> NEW.baseOp', '', '2.4', ['2.4#1', '號碼對、動作編號不對']],
  ['資料庫不比輪次', 'schema.js', ' OR s.run <> NEW.baseRun', '', '2.4', ['2.4#3', '舊的輪次']],
  ['資料庫不比身分', 'schema.js', 's.db <> NEW.baseDb OR ', '', '2.4', ['2.4#2', '別的資料庫']],
  ['停用、恢復不換輪次', 'schema.js', ',\n  CHECK (run = baseRun + (kind IN ${TURN}))', '', '2.4', ['2.4#4', '停用但輪次沒有加一']],
  ['身分可以偷換', 'schema.js', ",\n  CHECK ((kind = 'hush') = (db <> baseDb))", '', '2.4', ['2.4#5', '偷換資料庫身分']],
  ['可以跳號', 'schema.js', ',\n  CHECK (rev = base + 1)', '', '2.2', ['2.2#4', '跳號']],
  ['停用時照樣可以寫', 'schema.js', "WHEN s.mode = 'frozen' AND NEW.kind NOT IN ('import', 'restore', 'open', 'leave', 'hush') THEN RAISE(ABORT, 'D1P:frozen')", '', '7.1', ['7.1#4', '之後不能寫']],
  ['使用中可以直接復原', 'schema.js', "WHEN s.mode = 'live' AND NEW.kind IN ('import', 'restore', 'open', 'leave', 'stay', 'retire') THEN RAISE(ABORT, 'D1P:mode')", '', '8.2', ['8.2#1', '沒停用不能復原']],
  ['退回中可以恢復、復原、修改', 'schema.js', "WHEN s.mode = 'leaving' AND NEW.kind NOT IN ('stay', 'retire') THEN RAISE(ABORT, 'D1P:leaving')", '', '9.21', ['9.21#1', '恢復被擋，還在退回中']],
  ['退役後可以恢復', 'schema.js', "WHEN s.mode = 'retired' AND NEW.kind <> 'import' THEN RAISE(ABORT, 'D1P:frozen')", '', '9.4', ['9.4#5', 'D1 退役，不能再寫、不能恢復']],
  ['沒有主要紀錄也收', 'schema.js', "WHEN NOT EXISTS (SELECT 1 FROM state) AND NEW.past = 0 THEN RAISE(ABORT, 'D1P:none')", '', '1.6', ['1.6#1', '資料庫也擋']],
  ['重建專用欄位不擋', 'schema.js', "WHEN EXISTS (SELECT 1 FROM state) AND NEW.past = 1 THEN RAISE(ABORT, 'D1P:past')", '', '2.2', ['2.2#5', '重建歷史專用的欄位不能用來繞過']],
  ['可以直接改 state', 'schema.js', "RAISE(ABORT, 'D1P:direct') END;\nEND`,\n  `CREATE TRIGGER state_first", "NULL END;\nEND`,\n  `CREATE TRIGGER state_first", '1.3', ['1.3#1', '直接改持倉']],
  ['程式不比網頁看到的版本', 'store.js', "if (head != null && head !== cur.head) throw", 'if (false) throw', '2.1', ['2.1#1', '舊的']],
  ['程式不比掃描的輪次', 'store.js', "if (run != null && run !== cur.runId) throw", 'if (false) throw', '7.5', ['7.5#4', '舊的掃描、舊的通知']],
  ['提醒不比輪次', 'store.js', "if (run !== cur.runId) throw", 'if (false) throw', '7.5', ['7.5#4', '舊的掃描、舊的通知']],
  ['掃描被擋就放棄', 'store.js', 'newDb, tries = 3,', 'newDb, tries = 1,', '3.5', ['3.5#4', '掃描自動重讀重審，改過的那筆只標待核']],
  // 讀不到、重複、斷線
  ['不檢查規則在不在', 'store.js', 'if (bad.length) throw', 'if (false) throw', '1.4,8.13', ['8.13#1', '說無法核實']],
  ['不核對檢查碼', 'store.js', "if (await sha(row.data) !== row.sum) throw stop('lost', TXT.lost, { why: 'sum' });", '', '1.5', ['1.5#1', '不是 0 筆']],
  ['沒有查動作做過沒', 'store.js', 'if (old) return old;', '', '4.1,4.3', ['4.1#3', '一個是真的做，19 個是回舊結果']],
  ['同編號不同內容照收', 'store.js', "if (r && r.ask !== ask) throw stop('reused', TXT.reused);", '', '4.2', ['4.2#1', '拒絕']],
  ['斷線就說沒存', 'store.js', "throw stop('unknown', TXT.unknown, { from: String(e.message).slice(0, 200) });", "throw stop('bad', '沒有存');", '5.2', ['5.2#1', '不確定']],
  ['斷線後不查自己的編號', 'store.js', 'if (r) return r;\n      throw', 'throw', '5.1', ['5.1#1', '查到自己的編號']],
  ['重試時讀不到現在，還是說好了', 'store.js', "throw stop('unsure', STILL.unsure, { did: true, why: e.code });", "return { again: true, still: 'yes', then: JSON.parse(r.res), ...JSON.parse(r.res) };", '8.13', ['8.13#1', '說無法核實']],
  ['復原掉的修改，重試還說在', 'store.js', "{ still = 'gone'; break; }", 'break;', '8.2', ['8.2#9', '當初的賣出重試：不重做，並說清楚現在已經沒有這次修改']],
  ['復原兩次，只看有沒有復原過', 'store.js', 'if (x.rev <= top) { top = x.src;', '{ top = Math.min(top, x.src);', '8.15', ['8.15#2', '第二次復原：又在了']],
  ['當時的結果直接當成現在的', 'store.js', 'then: { ...JSON.parse(r.res), rev: r.rev }', '...JSON.parse(r.res), then: { ...JSON.parse(r.res), rev: r.rev }', '4.3', ['4.3#1', '回舊結果，放在「當時」裡，不當成現在的']],
  // 送通知
  ['已送可以改回沒送', 'schema.js', "WHEN OLD.status IN ('sent', 'checked') THEN RAISE(ABORT, 'D1P:done')", '', '6.8', ['6.8#1', '已送是終點']],
  ['送出中可以再搶', 'schema.js', "WHEN OLD.status = 'sending' AND NEW.status = 'sending' THEN RAISE(ABORT, 'D1P:busy')", '', '6.12', ['6.12#2', '資料庫也擋']],
  ['作廢的可以復活', 'schema.js', "WHEN OLD.status = 'void' AND NEW.status NOT IN ('wait', 'unknown') THEN RAISE(ABORT, 'D1P:void')", '', '6.19', ['6.19#6', '資料庫也不准復活']],
  ['疑問可以擦掉', 'schema.js', "WHEN (OLD.extra = 1 AND NEW.extra = 0) OR (OLD.unsure IS NOT NULL AND NEW.unsure IS NULL) THEN RAISE(ABORT, 'D1P:doubt')", '', '6.14', ['6.14#2', '擦掉疑問']],
  ['停用中可以排通知', 'schema.js', "WHEN NEW.past = 0 AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND run = NEW.run AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:run')", '', '7.4', ['7.4#1', '擋']],
  ['取得資格時不看版本', 'store.js', ' AND rev = ? AND op = ?)`', " AND ? > -1 AND ? <> '')`", '6.10', ['6.10#1', '這一輪不送']],
  ['取得資格時不看停用', 'store.js', "WHERE mode = 'live' AND quiet = 0 AND bar < outbox.day AND run = outbox.run AND db = ? AND run = ? AND rev = ? AND op = ?", "WHERE ? <> '' AND ? > -1 AND ? > -1 AND ? <> ''", '7.1', ['7.1#3', '路上的發送']],
  ['取得資格時不看這一則的狀態', 'store.js', 'id = ? AND status = ? AND tries = ? AND until', "id = ? AND ? <> '' AND ? > -1 AND until", '6.1', ['6.1#1', '20 個都看到要送、都去搶，1 個拿到，其他安靜離開']],
  ['沒搶到也送', 'store.js', "if (!got.results.length) { log.push([n.id, 'skip']); continue; }", '', '6.10', ['6.10#1', '這一輪不送']],
  ['取得資格時不看期限', 'store.js', 'AND until > ? AND ${OK_NOW}`', 'AND ? > 0 AND ${OK_NOW}`', '6.17', ['6.17#2', '後面那則沒有領']],
  ['拿到資格後不再看期限', 'store.js', 'if (!result && clock() >= n.until)', 'if (false)', '6.18', ['6.18#1', '過期']],
  ['送達時間記成這一輪開始的時間', 'store.js', 'doneAt = clock();', 'doneAt = now;', '6.13', ['6.13#1', '15:14:59.9 開始、15:15:00.3 才收下：不準時']],
  ['不知道就當沒送到', 'store.js', "result = e.sure ? 'failed' : 'unknown'", "result = 'failed'", '6.5', ['6.5#2', '買賣只出現一次，核對用掉就沒了']],
  ['中斷的不轉成不知道', 'store.js', "WHERE status = 'sending' AND at <= ?`", "WHERE status = 'sending' AND at <= ? AND 0`", '6.4', ['6.4#3', '補一則，沒有買賣字']],
  ['核對那一則沒有上限', 'store.js', "status = 'unknown' AND extra = 0 AND at", "status = 'unknown' AND at", '6.5', ['6.5#2', '買賣只出現一次，核對用掉就沒了']],
  ['補的還是寫買賣', 'store.js', 'cur.data, { extra, bar', 'cur.data, { extra: 0, bar', '6.4', ['6.4#3', '補一則，沒有買賣字']],
  ['試的次數沒有上限', 'store.js', "tries < ?2 AND", "?2 AND", '6.7', ['6.7#1', '最多 6 次']],
  ['遲到的成功不記', 'store.js', "WHERE ${mine} AND status IN ('sending', 'unknown')`", "WHERE ${mine} AND status = 'sending'`", '6.11', ['6.11#4', '改成已送，時間是平台回答的時間']],
  ['遲到的回應不看是不是自己拿著', 'store.js', '`id = ?1 AND owner = ?2 AND run', "`id = ?1 AND ?2 <> '' AND run", '6.21', ['6.21#1', '別人正要送核對，紀錄還是別人的']],
  ['遲到的回應不補記歷史', 'store.js', "WHERE owner = ? AND result IS NULL').bind(result", "WHERE owner = ? AND 0').bind(result", '6.19', ['6.19#4', '歷史有補記']],
  ['恢復時不作廢舊通知', 'store.js', "...(kind === 'open' ? [", "...(false ? [", '7.2', ['7.2#4', '舊的不送']],
  ['作廢時忘了可能送到過', 'store.js', "unsure = CASE WHEN status IN ('sending', 'unknown') THEN COALESCE(unsure, at) ELSE unsure END, status = 'void'", "status = 'void'", '7.3', ['7.3#1', '買賣只有當初那一次']],
  ['恢復時不看核對碼', 'store.js', "if (!['freeze', 'hush'].includes(kind) && sum !== cur.sum)", 'if (false)', '7.2', ['7.2#1', '核對碼不對']],
  ['外面的紀錄讀不到照送', 'store.js', "catch (e) { log.push([n.id, 'ledger']); continue; }", 'catch (e) {}', '6.20', ['6.20#1', '讀不到：沒領']],
  ['外面的紀錄寫不進去照送', 'store.js', "catch (e) { result = 'failed'; }", 'catch (e) {}', '6.20', ['6.20#2', '寫不進去：明確沒送']],
  ['倒回舊時間點，不看外面的紀錄', 'store.js', 'if (led && !(await', 'if (false && !(await', '8.11', ['8.11#3', '不重送']],
  // 備份、復原、封鎖
  ['備份不驗檢查碼', 'store.js', "if (sum !== await sha(canon(x))) bad('內容跟檢查碼對不起來');", '', '8.3', ['8.3#9', '通知被改']],
  ['備份不驗動作連續', 'store.js', "bad('動作紀錄不連續')", 'void 0', '8.3', ['8.3#8', '少最後一個動作、檢查碼重算過']],
  ['空白的備份照收', 'store.js', "if (!b.ops.some(o => o.kind === 'import')) bad('還沒有匯入過資料');", '', '8.3', ['8.3#3', '別庫、空白']],
  ['缺欄位的備份照收', 'store.js', "bad('持倉或掛單表的結構不完整')", 'void 0', '8.3', ['8.3#4', '少掛單表']],
  ['別的資料庫的備份照收', 'store.js', 'if (b.ops.some((o, i) => !results[i] || key(o) !== key(results[i]))) throw', 'if (false) throw', '8.3', ['8.3#2', '別庫、動作編號碰巧相同']],
  ['歷史只比動作編號', 'store.js', 'key = o => canon({ ...o, data: null, past: 0 })', 'key = o => o.op', '8.3', ['8.3#2', '別庫、動作編號碰巧相同']],
  ['復原不用帶看過的版本', 'store.js', "req: { sum: b.sum }, head: head ?? ''", "req: { sum: b.sum }, head: plan.head", '8.2', ['8.2#3', '版本不對、沒帶版本：不做，資料和紀錄都沒動']],
  ['重建不用明確指定備份', 'store.js', "if (confirm !== b.sum) throw", 'if (false) throw', '8.5', ['8.5#1', '成功、備份在送出前：沒有明確指定備份，不重建']],
  ['重建後不封鎖、不換身分', 'store.js', "...put('state', [{ ...b.state, mode: 'frozen' }]), hushOp(db, old, op, now)]", "...put('state', [{ ...b.state, mode: 'frozen' }])]", '8.5', ['8.5#2', '成功、備份在送出前：停用、封鎖、換了身分、內容相同']],
  ['復原後不封鎖通知', 'schema.js', "quiet = CASE WHEN NEW.kind IN ('restore', 'hush') THEN 1", "quiet = CASE WHEN NEW.kind = 'x' THEN 1", '8.2', ['8.2#4', '內容回到備份，停用、封鎖']],
  ['沒有界線日', 'schema.js', "bar = CASE WHEN NEW.kind IN ('restore', 'hush') THEN MAX(bar, date(NEW.at / 1000 + 28800, 'unixepoch')) ELSE bar END", 'bar = bar', '8.5', ['8.5#5', '成功、備份在送出前：當天不能解除']],
  ['封鎖中可以排通知', 'schema.js', "WHEN NEW.past = 0 AND NEW.status <> 'void' AND EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:quiet')", '', '8.14', ['8.14#5', '資料庫也擋封鎖中的通知']],
  ['復原前的跌破還是叫賣', 'domain.js', ' && p.brokeOn > bar)', ')', '8.5', ['8.5#10', '成功、備份在送出前：隔天的收盤整理照送，舊跌破只寫請核對']],
  ['復原後第一次算到的跌破當成新的', 'domain.js', 'cur.bar && p.lastDate <= cur.bar ? cur.bar : r.date', 'r.date', '8.16', ['8.16#1', '復原後第一次算就已經跌破']],
  ['退役的備份可以拿來重建', 'store.js', "if (!['live', 'frozen'].includes(old.mode)) throw", 'if (false) throw', '8.12', ['8.12#3', '已退役的']],
  // 掃描、成績
  ['通知不跟持倉同一組存', 'store.js', '...(out.notes || []).map(n => insNote(db, n, cur, rev, now)),', '', '1.1', ['1.1#3', '有排進通知']],
  ['掃描不比持倉版本', 'domain.js', 'u[0].pv !== posVer(p) || ', '', '3.5', ['3.5#4', '掃描自動重讀重審，改過的那筆只標待核']],
  ['不看持倉動過沒有', 'domain.js', ' && c.posRev === d.posRev', '', '10.2', ['10.2#2', '改回 1000，內容一樣也不復活']],
  ['持倉動了不蓋版本號', 'domain.js', 'held(was) === held(d);', 'true;', '10.3', ['10.3#2', '刪掉之後內容相同也不復活']],
  ['只查現存的每一筆（62a-2 原樣）', 'domain.js', "Number.isInteger(d.posRev) && c.posRev === d.posRev && canon(c.pvs || {}) === held(d)", "d.swing.positions.every(p => (c.pvs || {})[p.id] === posVer(p))", '10.1', ['10.1#4', '賣到零']],
  ['復原後舊掃描直接算數', 'domain.js', "kind !== 'import' && kind !== 'restore' && ", '', '10.4', ['10.4#3', '持倉一樣的復原也要重新掃描']],
  ['換了輪次成績還算現在合格', 'domain.js', ' && row.run === run', '', '10.6', ['10.6#2', '換了輪次：這一則的現在不合格，內容本身仍完整']],
  ['存檔前不檢查整份內容（62a-3 原樣）', 'domain.js', "shape(d);\n  const same", 'const same', '10.8', ['10.8#4', 'rows 裡有空的']],
  ['缺欄位的內容資料庫也收', 'schema.js', "THEN RAISE(ABORT, 'D1P:shape')", "THEN NULL", '10.9', ['10.9#1', '少掛單列']],
  ['不看期限就算準時', 'domain.js', ' && t.doneAt <= due', '', '6.13', ['6.13#1', '15:14:59.9 開始、15:15:00.3 才收下：不準時']],
  ['缺資料的也算準時合格', 'domain.js', ' && t.q === 1', '', '6.16', ['6.16#1', '缺一檔']],
  // KV
  ['KV 沒有就當空的', 'move.js', 'if (text[k] == null && MUST.includes(k)) throw', 'if (false) throw', '9.6', ['9.6#1', '擋']],
  ['切換前不再讀一次 KV', 'move.js', "if (canon(im.hash || {}) !== canon(hash)) throw", 'if (false) throw', '9.7', ['9.7#1', '不切換']],
  ['切換前不逐項比對', 'move.js', "if (L.length) throw stop('kv', '比對不一樣，沒有切換", "if (false) throw stop('kv', '比對不一樣，沒有切換", '9.8', ['9.8#1', '不切換']],
  ['有舊程式在寫固定名稱，照樣開始退回', 'move.js', "if ((await kvTouched(db, kv)).length) throw stop('kv', '有舊程式在寫固定名稱的 KV，沒有退回", "if (false) throw stop('kv', '有舊程式在寫固定名稱的 KV，沒有退回", '9.5', ['9.5#2', 'KV 沒被蓋、D1 還沒退役']],
  ['退役前不再看固定名稱', 'move.js', "if ((await kvTouched(db, kv)).length) throw stop('kv', '途中發現", "if (false) throw stop('kv', '途中發現", '9.13', ['9.13#1', '停']],
  ['退回版用固定的名稱（62a-1 原樣）', 'move.js', '`out:${k}:${h}`', '`out:${k}`', '9.22', ['9.22#2', '落筆後還是 525、還能用']],
  ['退回版不核對內容', 'move.js', ["if (KEYS.some(k => (out[k] ?? null) !== r.hash[k])) throw", "if (diff(r.data, cur.data).length) return"], ["if (false) throw", "if (false) return"], '9.18', ['9.18#1', '被改過']],
  ['沒退役也給退回版', 'move.js', "if (cur.mode !== 'retired') return { ready: false, why: '沒有生效", "if (false) return { ready: false, why: '沒有生效", '9.20', ['9.20#1', '使用中']],
  ['沒有退回版也能退役', 'schema.js', "WHEN NEW.kind = 'retire' AND (json_type", "WHEN 0 AND (json_type", '9.20', ['9.20#3', '直接塞一個空的退役']],
  ['放棄過的退回可以再用同一個編號', 'move.js', "if (cur.mode !== 'leaving' || cur.op !== doing) throw", 'if (false) throw', '9.15', ['9.15#1', '放棄過的編號不能再用']],
  ['退役後有舊程式在寫，照樣匯入', 'move.js', 'if (im.fixed && out && (await kvTouched(db, kv)).length) throw', 'if (false) throw', '9.19', ['9.19#2', '不匯入，也找得出來']],
  ['從退回版匯入後，再匯入一次變回固定名稱的舊內容', 'move.js', 'let out = im.out || null;', 'let out = null;', '9.19', ['9.19#4', '還沒啟用前再匯入一次，也是退回版的內容']],
  ['啟用後重新匯入蓋掉修改', 'move.js', "if (n) throw stop('kv', `D1", "if (false) throw stop('kv', `D1", '9.9', ['9.9#1', '擋']],
  ['沒停用就退回', 'move.js', "if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');", '', '9.4', ['9.4#1', '沒停用不能退，KV 也還沒動']],
  ['另一次退回可以插隊', 'move.js', "if (cur0.mode === 'leaving' && cur0.op !== doing) throw", 'if (false) throw', '9.11', ['9.11#2', 'leave：看過新版本的恢復、復原、匯入、封鎖、另一次退回']],
  // 測試介面
  ['假資料的控制介面沒有鎖', 'lab.js', "if (env.LAB !== 'fake-only')", 'if (false)', '7.8', ['7.8#1', '404']],
];
// 判定，每一條都要成立才算抓到：
//   正常對照：同幾項測試沒改壞時全過、結束代碼 0，而且有那個編號的斷言
//   改壞之後：正常結束（沒有被訊號砍掉）、結束代碼正好是 1、輸出完整（最後的 end 跟斷言數相符）、沒有測具例外，
//   而且指定編號的那一個斷言沒過，名稱也跟對照一樣。別的斷言變紅、只有例外、輸出斷掉，都不算
const child = (only, p) => new Promise(f => { let t = '', err = ''; const c = spawn(process.execPath, [new URL('test.js', import.meta.url).pathname], { env: { ...process.env, ONLY: only, JOBS: '1', OUT: '1', PATCH: JSON.stringify(p) } }); c.stdout.on('data', d => (t += d)); c.stderr.on('data', d => (err += d)); c.on('close', (code, signal) => { let j = null; try { j = JSON.parse(t); if (j.end !== `共 ${j.all.length}` || j.code !== code) j = null; } catch (e) {} f({ code, signal, j, err: err.slice(0, 200) }); }); });
export function judge(r, base, hit) {
  const b = base && base.j && base.code === 0 && base.j.all.find(x => x.id === hit[0]);
  if (!b || !b.ok || b.what !== hit[1]) return '正常對照不成立';
  if (r.signal) return '被訊號中斷：' + r.signal;
  if (!r.j) return '輸出不完整，結束代碼 ' + r.code;
  if (r.j.broken.length || r.code === 2) return '測具例外：' + r.j.broken.map(x => x.error).join('；');
  if (r.code !== 1) return '結束代碼 ' + r.code;
  const x = r.j.all.find(x => x.id === hit[0]);
  return !x || x.what !== hit[1] ? '那個斷言沒有跑到' : x.ok ? '那個斷言沒有變紅' : '';
}
const want = process.env.ONLY && process.env.ONLY.split(',').map(Number), job = async (L, f, n = 4) => { const Q = [...L]; await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = Q.shift());) await f(x); })); };
const rows = B.map((b, i) => [i, b]).filter(([i]) => !want || want.includes(i)), base = new Map(), out = [];
await job([...new Set(rows.map(([, b]) => b[4]))], async o => base.set(o, await child(o, {})));
await job(rows, async ([i, [n, file, a, b, only, hit]]) => {
  const r = await child(only, { [file]: [].concat(a).map((x, k) => [x, [].concat(b)[k]]) }), g = base.get(only);
  const why = judge(r, g, hit), x = r.j && r.j.all.find(x => x.id === hit[0]);
  out[i] = { i, n, only, id: hit[0], what: hit[1], base: g.code, code: r.code, signal: r.signal, red: r.j ? r.j.all.filter(x => !x.ok).length : null, odd: r.j ? r.j.broken.length : null, why, got: x && !x.ok ? `${x.got} ≠ ${x.need}`.slice(0, 160) : '' };
});
const all = out.filter(Boolean), miss = all.filter(x => x.why);
// 判定程式自己也要驗：假的結果一律不能算抓到
const B0 = { code: 0, j: { all: [{ id: '1#1', what: 'x', ok: true }], broken: [] } }, R = (o, ok = false) => ({ code: 1, signal: null, j: { all: [{ id: '1#1', what: 'x', ok }], broken: [] }, ...o }), H = ['1#1', 'x'];
const self = [['真的抓到', R({}), B0, H, true], ['被砍掉', R({ code: null, signal: 'SIGKILL' }), B0, H], ['輸出斷掉', R({ j: null }), B0, H], ['只有例外', R({ code: 2, j: { all: [], broken: [{ error: 'e' }] } }), B0, H], ['抓到但伴隨例外', R({ code: 2, j: { all: [{ id: '1#1', what: 'x', ok: false }], broken: [{ error: 'e' }] } }), B0, H], ['別的斷言變紅', R({ j: { all: [{ id: '1#1', what: 'x', ok: true }, { id: '1#2', what: 'y', ok: false }], broken: [] } }), B0, H], ['名稱對不上', R({}), B0, ['1#1', 'z']], ['對照本來就沒過', R({}), { code: 1, j: B0.j }, H], ['沒有對照', R({}), null, H], ['結束代碼 0', R({ code: 0 }), B0, H]].filter(([, r, b, h, good]) => (judge(r, b, h) === '') !== !!good).map(x => x[0]);
if (process.env.V) { console.log('| # | 改壞什麼 | 跑哪項 | 對照代碼 | 改壞後代碼 | 中斷 | 指定的斷言 | 紅幾個 | 例外 | 判定 | 得到 ≠ 應該 |\n|---|---|---|---|---|---|---|---|---|---|---|'); for (const x of all) console.log(`| ${x.i} | ${x.n} | ${x.only} | ${x.base} | ${x.code} | ${x.signal || '無'} | ${x.id} ${x.what} | ${x.red} | ${x.odd} | ${x.why || '抓到'} | ${x.got.replace(/\|/g, '／')} |`); }
else for (const x of miss) console.log(`${x.i} ${x.n}｜${x.why}｜${x.id} ${x.what}`);
console.log(`\n改壞 ${all.length} 種，抓到 ${all.length - miss.length}；判定程式自己的 10 個反例${self.length ? '不對：' + self.join('、') : '都對'}`); process.exit(miss.length || self.length ? 1 : 0);
