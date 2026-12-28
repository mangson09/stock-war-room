// 改壞測試：故意拿掉一條保護，測試一定要變紅。沒變紅 = 那條保護沒有被測到
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  ['取得資格時不看版本', ['store.js', 'schema.js'], [' AND rev = ? AND op = ?)`', "SELECT CASE WHEN NOT COALESCE(CASE\n"], [" AND ? > -1 AND ? <> '')`", "SELECT CASE WHEN 0 AND NOT COALESCE(CASE\n"], '6.10', ['6.10#1', '這一輪不送']],
  ['取得資格時不看停用', ['store.js', 'schema.js'], ["WHERE mode = 'live' AND quiet = 0 AND bar < outbox.day AND run = outbox.run AND db = ? AND run = ? AND rev = ? AND op = ?", "SELECT CASE WHEN NOT COALESCE(CASE\n"], ["WHERE ? <> '' AND ? > -1 AND ? > -1 AND ? <> ''", "SELECT CASE WHEN 0 AND NOT COALESCE(CASE\n"], '7.1', ['7.1#3', '路上的發送']],
  ['取得資格時不看這一則的狀態', 'store.js', 'id = ? AND status = ? AND tries = ? AND until', "id = ? AND ? <> '' AND ? > -1 AND until", '6.1', ['6.1#1', '20 個都看到要送、都去搶，1 個拿到，其他安靜離開']],
  ['沒搶到也送', 'store.js', "if (!got.results.length) { log.push([n.id, 'skip']); continue; }", '', '6.10', ['6.10#1', '這一輪不送']],
  ['取得資格時不看期限', ['store.js', 'schema.js'], ['AND until > ? AND ${OK_NOW}`', "SELECT CASE WHEN NOT COALESCE(CASE\n"], ['AND ? > 0 AND ${OK_NOW}`', "SELECT CASE WHEN 0 AND NOT COALESCE(CASE\n"], '6.17', ['6.17#2', '後面那則沒有領']],
  ['拿到資格後不再看期限', 'store.js', 'if (!result && clock() >= n.until)', 'if (false)', '6.18', ['6.18#2', '過期']],
  ['送達時間記成這一輪開始的時間', 'store.js', 'doneAt = Math.max(clock(), t0);', 'doneAt = now;', '6.13', ['6.13#1', '15:14:59.9 開始、15:15:00.3 才收下：不準時']],
  ['不知道就當沒送到', 'store.js', "result = e.sure ? 'failed' : 'unknown'", "result = 'failed'", '6.5', ['6.5#2', '買賣只出現一次，核對用掉就沒了']],
  ['中斷的不轉成不知道', 'store.js', "WHERE status = 'sending' AND at <= ?`", "WHERE status = 'sending' AND at <= ? AND 0`", '6.4', ['6.4#3', '補一則，沒有買賣字']],
  ['核對那一則沒有上限', ['store.js', 'schema.js'], ["status = 'unknown' AND extra = 0 AND at", "SELECT CASE WHEN NOT COALESCE(CASE\n"], ["status = 'unknown' AND at", "SELECT CASE WHEN 0 AND NOT COALESCE(CASE\n"], '6.5', ['6.5#2', '買賣只出現一次，核對用掉就沒了']],
  ['補的還是寫買賣', 'store.js', 'cur.data, { extra, bar', 'cur.data, { extra: 0, bar', '6.4', ['6.4#3', '補一則，沒有買賣字']],
  ['試的次數沒有上限', 'store.js', "tries < ?2 AND", "?2 AND", '6.7', ['6.7#1', '最多 6 次']],
  ['遲到的成功不記', 'store.js', "WHERE ${mine} AND status IN ('sending', 'unknown')`", "WHERE ${mine} AND status = 'sending'`", '6.11', ['6.11#4', '改成已送，時間是平台回答的時間']],
  ['遲到的回應不看是不是自己拿著', ['store.js', 'schema.js'], ['`id = ?1 AND owner = ?2 AND run', "SELECT CASE WHEN NOT COALESCE(CASE\n"], ["`id = ?1 AND ?2 <> '' AND run", "SELECT CASE WHEN 0 AND NOT COALESCE(CASE\n"], '6.21', ['6.21#1', '別人正要送核對，紀錄還是別人的']],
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
  ["空白的備份照收", 'store.js', "  if (!b.ops.some(o => o && o.kind === 'import')) bad('還沒有匯入過資料');\n", "", '8.3', ["8.3#3", "別庫、空白"]],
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
  ['通知不跟持倉同一組存', 'store.js', '...(out.notes || []).flatMap(n => insNote(db, n, cur, rev, now)),', '', '1.1', ['1.1#3', '有排進通知']],
  ['掃描不比持倉版本', 'domain.js', 'u[0].pv !== posVer(p) || ', '', '3.5', ['3.5#4', '掃描自動重讀重審，改過的那筆只標待核']],
  ['不看持倉動過沒有', 'domain.js', ' && c.posRev === d.posRev', '', '10.3', ['10.3#2', '刪掉之後內容相同也不復活']],
  ['持倉動了不蓋版本號', 'domain.js', 'held(was, what) === held(d, what)', 'true', '10.3', ['10.3#2', '刪掉之後內容相同也不復活']],
  ['只查現存的每一筆（62a-2 原樣）', 'domain.js', "Number.isInteger(d.posRev) && c.posRev === d.posRev && canon(c.pvs || {}) === held(d)", "d.swing.positions.every(p => (c.pvs || {})[p.id] === posVer(p))", '10.1', ['10.1#4', '賣到零']],
  ['復原後舊掃描直接算數', 'domain.js', "kind !== 'import' && kind !== 'restore' && ", '', '10.4', ['10.4#3', '持倉一樣的復原也要重新掃描']],
  ['換了輪次成績還算現在合格', 'domain.js', ' && row.run === run', '', '10.6', ['10.6#2', '換了輪次：這一則的現在不合格，內容本身仍完整']],
  ['存檔前不檢查整份內容（62a-3 原樣）', 'domain.js', "shape(d);\n  const keep", 'const keep', '10.8', ['10.8#4', 'rows 裡有空的']],
  ['缺欄位的內容資料庫也收', 'schema.js', "THEN RAISE(ABORT, 'D1P:shape')", "THEN NULL", '10.9', ['10.9#1', '少掛單列']],
  ['不看期限就算準時', 'domain.js', ' && t.doneAt <= due', '', '6.13', ['6.13#1', '15:14:59.9 開始、15:15:00.3 才收下：不準時']],
  ['缺資料的也算準時合格', 'domain.js', ' && t.q === 1', '', '6.16', ['6.16#1', '缺一檔']],
  // KV
  ['KV 沒有就當空的', 'move.js', 'if (text[k] == null && MUST.includes(k)) throw', 'if (false) throw', '9.6', ['9.6#1', '擋']],
  ['切換前不再讀一次 KV', 'move.js', "if (canon(im.hash || {}) !== canon(hash)) throw", 'if (false) throw', '9.7', ['9.7#3', '確認過差異，還是要重新匯入才行']],
  ['切換前不逐項比對', 'move.js', "if (L.length) throw stop('kv', '比對不一樣，沒有切換", "if (false) throw stop('kv', '比對不一樣，沒有切換", '9.8', ['9.8#1', '不切換']],
  ['有舊程式在寫固定名稱，照樣開始退回', 'move.js', "await same(db, kv, clock);\n  const fixed = async () => ({ fixed: await same(db, kv, clock) });", "const fixed = async () => ({ fixed: JSON.parse(await db.prepare('SELECT fixed FROM fence').first('fixed')) });", '9.5', ['9.5#2', 'KV 沒被蓋、D1 還沒退役']],
  ['退役前最後一步不再看固定名稱（64a-2 原樣）', 'move.js', '({ out, ...await fixed() })', "({ out, fixed: JSON.parse(await db.prepare('SELECT fixed FROM fence').first('fixed')) })", '12.3', ['12.3#1', '擋下']],
  ['退回版用固定的名稱（62a-1 原樣）', 'move.js', '`out:${k}:${h}`', '`out:${k}`', '9.22', ['9.22#2', '落筆後還是 525、還能用']],
  ['退回版不核對內容', 'move.js', ["if (KEYS.some(k => (out[k] ?? null) !== r.hash[k])) throw", "if (diff(r.data, cur.data).length) return"], ["if (false) throw", "if (false) return"], '9.18', ['9.18#1', '被改過']],
  ['沒退役也給退回版', 'move.js', "if (cur.mode !== 'retired') return { ready: false, why: '沒有生效", "if (false) return { ready: false, why: '沒有生效", '9.20', ['9.20#1', '使用中']],
  ['沒有退回版也能退役', 'schema.js', "WHEN NEW.kind = 'retire' AND (json_type", "WHEN 0 AND (json_type", '9.20', ['9.20#3', '直接塞一個空的退役']],
  ['放棄過的退回可以再用同一個編號', 'move.js', "if (cur.mode !== 'leaving' || cur.op !== doing) throw", 'if (false) throw', '9.15', ['9.15#1', '放棄過的編號不能再用']],
  ['固定名稱變了，重新匯入就帶過去', 'move.js', 'if (F.fixed) await same(db, kv, clock);', '', '12.13', ['12.13#1', '擋下、記成分歧']],
  ['從退回版匯入後，再匯入一次變回固定名稱的舊內容', 'move.js', 'let out = im.out || null;', 'let out = null;', '9.19', ['9.19#7', '還沒啟用前再匯入一次，也是退回版的內容']],
  ['啟用後重新匯入蓋掉修改', 'move.js', "if (n) throw stop('kv', `D1", "if (false) throw stop('kv', `D1", '9.9', ['9.9#1', '擋']],
  ['沒停用就退回', 'move.js', "if (cur0.mode === 'live') throw stop('mode', '要先停用，才能退回');", '', '9.4', ['9.4#1', '沒停用不能退，KV 也還沒動']],
  ['另一次退回可以插隊', 'move.js', "if (cur0.mode === 'leaving' && cur0.op !== doing) throw", 'if (false) throw', '9.11', ['9.11#2', 'leave：看過新版本的恢復、復原、匯入、封鎖、另一次退回']],
  // 64a-1：從開始算到送出，都認同一個版本
  ['每一筆只比內容、不比版本（64a-1 原樣）', 'domain.js', '`${p.v}|${what(p)}`', 'what(p)', '11.2', ['11.2#3', '送出的字']],
  ['盤中提醒只比內容、不比版本（64a-1 原樣）', 'domain.js', '`${p.v}|${what(p)}`', 'what(p)', '11.12', ['11.12#1', '改過的作廢，沒動的照送']],
  ['收件時不看開始算的版本', 'domain.js', 'r.posRev === d.posRev && ', '', '11.35', ['11.35#1', '不合格']],
  ['掃描記成收到那一刻的版本', 'domain.js', 'posRev: r.posRev, pvs', 'posRev: d.posRev, pvs', '11.2', ['11.2#2', '掃描記的是開始算的那一版']],
  ['掃描沒帶版本也收', 'domain.js', ' || !Number.isInteger(r.posRev)', '', '11.33', ['11.33#1', '擋']],
  ['送出時不看這一筆算完之後改過沒', 'domain.js', '!p.chk && s.scan.pvs[p.id] === posVer(p) && ', '!p.chk && ', '11.7', ['11.7#1', '送出的字']],
  ['改過的那一筆不寫請核對', 'domain.js', '...moved.map', '...[].map', '11.7', ['11.7#1', '送出的字']],
  ['盤中提醒送出時不看版本', 'domain.js', 'posVer(p) !== n.need.pv', 'false', '11.12', ['11.12#1', '改過的作廢，沒動的照送']],
  ['領到資格之後不再核對，收盤整理', 'store.js', 'c.head !== cur.head', 'false', '11.22', ['11.22#2', '有異動就不送那份舊的字']],
  ['領到資格之後不再核對，盤中提醒', 'store.js', 'c.head !== cur.head', 'false', '11.27', ['11.27#2', '有異動就不送那份舊的字']],
  ['送出前讀不到資料，照送', 'store.js', 'load(db).catch(() => null)', 'load(db).catch(() => cur)', '11.36', ['11.36#1', '讀不到：沒送']],
  ['一筆改過，全部換版本', 'domain.js', '? old.get(p.id).v : rev', '? rev : rev', '11.34', ['11.34#2', '只有改過的那筆換']],
  // 64a-2：停寫的證明和分歧
  ['切換前不看分歧（64a-2 原樣）', 'move.js', ["await same(db, kv, clock);\n  const cur = await load(db), im", "res: async () => ({ fixed: await same(db, kv, clock) }) });\n  if"], ["const cur = await load(db), im", "res: async () => ({ fixed: JSON.parse(await db.prepare('SELECT fixed FROM fence').first('fixed')) }) });\n  if"], '12.1', ['12.1#1', '擋下，列出哪一個，一刻都沒有啟用過']],
  ['一般恢復不看分歧（64a-2 原樣）', 'move.js', "res: async () => ({ fixed: await same(db, kv, clock) }) });\n  if", "res: async () => ({ fixed: JSON.parse(await db.prepare('SELECT fixed FROM fence').first('fixed')) }) });\n  if", '12.2', ['12.2#1', '擋下，列出哪一個，一刻都沒有啟用過']],
  ['啟用存好之後不再核對', 'move.js', 'if (a) { await freeze(', 'if (false) { await freeze(', '12.5', ['12.5#1', '停用、記下分歧']],
  ['啟用的重試不補核對', 'move.js', "if (r.again && r.still !== 'yes')", 'if (r.again)', '12.6', ['12.6#1', '重試：發現、停用']],
  ['退役存好之後不再核對', 'move.js', "if (a) throw stop('kv', `退回版已經生效", "if (false) throw stop('kv', `退回版已經生效", '12.4', ['12.4#1', '說清楚：已退役，但有分歧']],
  ['有分歧還是說退回版可以用', 'move.js', 'if (diverged) return', 'if (false) return', '12.4', ['12.4#2', '不能用，列出差異']],
  ['改回來分歧就自己消失', ['move.js', 'move.js'], ["return a ? JSON.parse(a) : null;", 'if (old ? canon(old.now) !== canon(now) : list.length)'], ["return a && list.length ? JSON.parse(a) : null;", 'if (list.length && (!old || canon(old.now) !== canon(now)))'], '12.1', ['12.1#3', '改回來也不會自己消失']],
  ['確認時不看是不是看過的那一份', 'move.js', 'if (!a || sum !== await sha(canon(a)))', 'if (!a)', '12.8', ['12.8#1', '不算']],
  ['KV 還沒回答就註銷登記', 'move.js', 'await kv.put(name, text);\n', "await db.prepare('UPDATE pens SET doneAt = at, got = hash WHERE id = ?').bind(id).run(); await kv.put(name, text); return { ok: true };\n", '12.9', ['12.9#2', '列出還在路上的']],
  ['讀到的不是登記過的最後一版，照搬', 'move.js', 'if (w && w !== hash[k]) throw', 'if (false) throw', '12.11', ['12.11#1', '擋']],
  ['還沒證明停寫就能匯入', 'schema.js', "WHEN NEW.kind IN ('import', 'open', 'leave', 'retire') AND (NOT EXISTS (SELECT 1 FROM fence WHERE closed = 1)", "WHEN 0 AND (NOT EXISTS (SELECT 1 FROM fence WHERE closed = 1)", '12.10', ['12.10#1', '擋']],
  ['還在路上的寫入不算', 'schema.js', ' OR EXISTS (SELECT 1 FROM pens WHERE doneAt IS NULL)) THEN', ') THEN', '12.10', ['12.10#1', '擋']],
  ['資料庫不看分歧', 'schema.js', "AND EXISTS (SELECT 1 FROM fence WHERE alarm IS NOT NULL) THEN", 'AND 0 THEN', '12.12', ['12.12#7', '有分歧']],
  ['資料庫不看核對結果', 'schema.js', "IS NOT (SELECT fixed FROM fence)", "IS 'x'", '12.12', ['12.12#2', '帶錯的']],
  ['關上登記之後可以再打開', 'schema.js', '(OLD.closed = 1 AND NEW.closed = 0) OR ', '', '12.12', ['12.12#3', '重新打開登記']],
  ['停寫紀錄可以刪', 'schema.js', "CREATE TRIGGER fence_nodel BEFORE DELETE ON fence BEGIN SELECT RAISE(ABORT, 'D1P:keep')", 'CREATE TRIGGER fence_nodel BEFORE DELETE ON fence BEGIN SELECT NULL', '12.12', ['12.12#4', '刪掉']],
  ['確認過的樣子可以偷換', 'schema.js', 'WHEN NEW.fixed IS NOT OLD.fixed AND (', 'WHEN 0 AND (', '12.12', ['12.12#5', '偷換確認過的樣子']],
  ["分歧可以不留紀錄就擦掉", 'schema.js', "WHEN OLD.alarm IS NOT NULL AND NEW.alarm IS NULL THEN CASE WHEN NOT COALESCE(", "WHEN OLD.alarm IS NOT NULL AND NEW.alarm IS NULL THEN CASE WHEN NEW.seen IS NOT OLD.seen AND NOT COALESCE(", '12.12', ["12.12#8", "沒留紀錄就擦掉分歧"]],
  ['停寫之後還能登記', 'schema.js', "WHEN NOT EXISTS (SELECT 1 FROM fence WHERE closed = 0) THEN", 'WHEN 0 THEN', '12.9', ['12.9#4', '關上之後不能再寫']],
  ['沒有下文的登記可以刪', 'schema.js', "BEFORE DELETE ON pens BEGIN SELECT RAISE(ABORT, 'D1P:keep')", 'BEFORE DELETE ON pens BEGIN SELECT NULL', '12.10', ['12.10#2', '不能刪、不能改成別的']],
  ['重建忘了帶停寫紀錄', 'store.js', "...put('fence', [b.fence]), ", '', '8.17', ['8.17#1', '紀錄還在']],
  // 66a-1：替換整列也不能解除保護
  ['停寫那一列可以整列換掉（66a-1 原樣）', 'schema.js', "SELECT CASE WHEN EXISTS (SELECT 1 FROM fence) OR EXISTS (SELECT 1 FROM state) THEN", 'SELECT CASE WHEN 0 THEN', '13.1', ['13.1#2', '全部擋下']],
  ['確認紀錄可以竄改', 'schema.js', "WHEN NEW.seen IS NOT OLD.seen THEN RAISE(ABORT, 'D1P:keep')\n", '', '13.1', ['13.1#2', '全部擋下']],
  ['關閉的時間可以改', 'schema.js', ' OR (OLD.closedAt IS NOT NULL AND NEW.closedAt IS NOT OLD.closedAt)', '', '13.1', ['13.1#2', '全部擋下']],
  ["確認紀錄不用跟新的摘要相符", 'schema.js', " AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 0)", ", 0)", '15.8', ["15.8#2", "只有新的摘要不對"]],
  ['登記可以整列換掉（66a-1 原樣）', 'schema.js', "SELECT CASE WHEN EXISTS (SELECT 1 FROM pens WHERE id = NEW.id OR n = NEW.n) THEN RAISE(ABORT, 'D1P:dup')\n    WHEN", 'SELECT CASE WHEN', '13.2', ['13.2#1', '換掉：全部擋下']],
  ['登記只查編號、不查流水號', 'schema.js', ' OR n = NEW.n', '', '13.2', ['13.2#1', '換掉：全部擋下']],
  ['登記只查流水號、不查編號', 'schema.js', 'id = NEW.id OR n = NEW.n', 'n = NEW.n', '13.3', ['13.3#1', '換掉：全部擋下']],
  ['新的登記可以自帶完成', 'schema.js', 'WHEN NEW.doneAt IS NOT NULL OR NEW.got IS NOT NULL THEN', 'WHEN 0 THEN', '13.2', ['13.2#2', '改、提前完成、刪、自帶完成：全部擋下']],
  ['註銷不用讀回相同的摘要', 'schema.js', ' OR NEW.got IS NOT OLD.hash', '', '13.2', ['13.2#2', '改、提前完成、刪、自帶完成：全部擋下']],
  ['完成可以比登記早', 'schema.js', ' OR NEW.doneAt < OLD.at', '', '13.2', ['13.2#2', '改、提前完成、刪、自帶完成：全部擋下']],
  ['讀回來不一樣也註銷', 'move.js', ["if (got !== hash) throw", "bind(clock(), got, id"], ["if (false) throw", "bind(clock(), hash, id"], '13.6', ['13.6#1', '說不確定，掛著']],
  ['還在路上時重送，回說做過了', 'move.js', 'if (o.doneAt !== null) return', 'return', '13.5', ['13.5#1', '都擋']],
  ['送過的通知可以整列換掉', 'schema.js', "WHEN EXISTS (SELECT 1 FROM outbox WHERE id = NEW.id) THEN RAISE(ABORT, 'D1P:keep')", '', '13.7', ['13.7#1', '全部擋下']],
  ['可以直接塞一則已送', 'schema.js', "WHEN NEW.past = 0 AND NEW.status NOT IN ('wait', 'void') THEN RAISE(ABORT, 'D1P:keep')", '', '13.7', ['13.7#1', '全部擋下']],
  ['送過的通知可以刪掉重來', 'schema.js', "BEFORE DELETE ON outbox BEGIN SELECT CASE WHEN OLD.made >=", 'BEFORE DELETE ON outbox BEGIN SELECT CASE WHEN 0 AND OLD.made >=', '13.7', ['13.7#1', '全部擋下']],
  ['送出紀錄可以刪', ['schema.js', 'schema.js'], ["BEFORE DELETE ON tries BEGIN SELECT CASE WHEN OLD.at >=", ' OR EXISTS (SELECT 1 FROM outbox WHERE id = OLD.id) THEN'], ['BEFORE DELETE ON tries BEGIN SELECT CASE WHEN 0 AND OLD.at >=', ' THEN'], '13.7', ['13.7#1', '全部擋下']],
  ['通知可以改編號', 'schema.js', 'WHEN NEW.id <> OLD.id OR', 'WHEN', '13.7', ['13.7#1', '全部擋下']],
  ['送出紀錄可以整列換掉', ['schema.js', 'schema.js'], ['SELECT CASE WHEN EXISTS (SELECT 1 FROM tries WHERE owner = NEW.owner) OR', '(EXISTS (SELECT 1 FROM state) AND (NEW.result IS NOT NULL'], ['SELECT CASE WHEN', '(0 AND (NEW.result IS NOT NULL'], '13.7', ['13.7#1', '全部擋下']],
  ['送出結果可以改', 'schema.js', 'SELECT CASE WHEN OLD.result IS NOT NULL OR NEW.result IS NULL OR', 'SELECT CASE WHEN', '13.7', ['13.7#1', '全部擋下']],
  ['通知有隱藏的列號可以用來替換', 'schema.js', 'CHECK (past IN (0, 1))\n) STRICT, WITHOUT ROWID', 'CHECK (past IN (0, 1))\n) STRICT', '13.7', ['13.7#2', '用隱藏的列號替換：沒有列號可以用']],
  ['重試等不到時間就提早送', 'store.js', 'MAX_TRY, now - GAP', 'MAX_TRY, now', '11.38', ['11.38#1', '還差 10 秒：不送']],
  // 68a-1：確認紀錄缺了什麼也要擋；68a-2：狀態只能照表走，已送要有證據
  ["確認紀錄缺欄位時當成相符（68a-1 原樣）", 'schema.js', ["COALESCE(${record('NEW.seen', \"'$[#-1]'\")}\n      AND", " AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 0)"], ["COALESCE(1\n      AND", " AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 1)"], '14.1', ["14.1#2", "清掉分歧：空物件（68a 的原句）"]],
  ["確認的 now 不用跟分歧相符", 'schema.js', "\n      AND json_extract(NEW.seen, '$[#-1].now') = json_extract(OLD.alarm, '$.now') AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 0)", "\n      AND json_extract(NEW.seen, '$[#-1].now') = NEW.fixed, 0)", '15.8', ["15.8#3", "兩個一起不對"]],
  ["確認的 now 不用跟新的摘要相符", 'schema.js', "\n      AND json_extract(NEW.seen, '$[#-1].now') = json_extract(OLD.alarm, '$.now') AND NEW.fixed", "\n      AND NEW.fixed", '15.8', ["15.8#1", "只有紀錄的 now 不對"]],
  ["確認的 was 不查", 'schema.js', " AND json_extract(NEW.seen, '$[#-1].was') = json_extract(OLD.alarm, '$.was')", "", '14.1', ["14.1#17", "清掉分歧：was 是別的摘要"]],
  ["確認的 list 不查", 'schema.js', "AND json_extract(NEW.seen, '$[#-1].list') = json_extract(OLD.alarm, '$.list') AND", "AND", '15.8', ["15.8#4", "多列一個沒變的名稱"]],
  ["確認時間的型別不查", 'schema.js', " AND json_type(${x}, ${p} || '.at') = 'integer'", "", '15.1', ["15.1#44", "確認：at 是文字"]],
  ["確認可以比分歧早", 'schema.js', " AND json_extract(NEW.seen, '$[#-1].at') >= json_extract(OLD.alarm, '$.at')", "", '14.1', ["14.1#21", "清掉分歧：時間比分歧還早"]],
  ["確認可以多欄位", 'schema.js', "(SELECT COUNT(*) FROM json_each(${x}, ${p})) = 4", "1", '15.1', ["15.1#52", "確認：多一欄"]],
  ["以前的確認可以改", 'schema.js', " AND json_remove(NEW.seen, '$[#-1]') = json(OLD.seen)", "", '14.2', ["14.2#31", "清掉分歧：改掉以前那一筆的時間"]],
  ["沒有清掉分歧也能加紀錄", 'schema.js', "WHEN NEW.seen IS NOT OLD.seen THEN RAISE(ABORT, 'D1P:keep')\n", "", '14.1', ["14.1#30", "清掉分歧：沒有清掉分歧，先加紀錄"]],
  ["確認紀錄是空值時當成相符", 'schema.js', " AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 0)", " AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 1)", '14.1', ["14.1#26", "清掉分歧：fixed 變成空值"]],
  ["分歧缺欄位也收", 'schema.js', "NOT COALESCE(${record('NEW.alarm', \"'$'\")} AND", "NOT COALESCE(1 AND", '14.1', ["14.1#35", "換掉分歧：缺 at"]],
  ["分歧的原本樣子可以換", 'schema.js', "AND json_extract(NEW.alarm, '$.was') = OLD.fixed AND", "AND", '14.1', ["14.1#38", "換掉分歧：was 不是確認過的樣子"]],
  ["分歧的 now 型別不查", 'schema.js', "(type = 'null' OR (type = 'text' AND length(value) = 64 AND value NOT GLOB '*[^0-9a-f]*'))", "1", '15.1', ["15.1#31", "分歧：now 的檢查碼不是檢查碼"]],
  ["分歧的名稱可以拿掉", 'schema.js', "AND NOT EXISTS (SELECT 1 FROM json_each(OLD.alarm, '$.list') o WHERE o.value NOT IN (SELECT value FROM json_each(NEW.alarm, '$.list')))", "AND 1", '14.1', ["14.1#43", "換掉分歧：說成變回原本的，順便拿掉變過的名稱"]],
  ["分歧可以列不認得的名稱", 'schema.js', " AND value IN ${FOUR}) = COUNT(*)", ") = COUNT(*)", '15.1', ["15.1#15", "分歧：list 有不認得的名稱"]],
  ["變了的名稱可以不列", 'schema.js', "|| '.was') w WHERE json_extract", "|| '.was') w WHERE 0 AND json_extract", '15.1', ["15.1#43", "分歧：掛單也變了卻沒列"]],
  ["變回原本的就不更新分歧", 'move.js', "if (old ? canon(old.now) !== canon(now) : list.length)", "if (list.length && (!old || canon(old.now) !== canon(now)))", '14.3', ["14.3#5", "變回原本的，仍然列出來"]],
  ["重建時資料庫不查確認紀錄", 'schema.js', "WHERE NOT ${record('NEW.seen', 'x.fullkey')} OR NOT", "WHERE NOT", '15.5', ["15.5#45", "直接放：at 是文字"]],
  ["重建時確認紀錄不用一筆接一筆", 'schema.js', "COALESCE(x.key = 0 OR", "COALESCE(1 OR", '14.4', ["14.4#12", "直接放進資料庫：兩筆接不起來"]],
  ["備份不查確認紀錄", 'store.js', "bad('停寫的確認紀錄不完整')", "0", '15.5', ["15.5#44", "重建：at 是文字"]],
  ["匯入不用帶核對過的固定內容", 'schema.js', "NOT COALESCE(${hashes('NEW.res', \"'$.fixed'\")} AND json_type(NEW.res, '$.fixed.swing') = 'text' AND json_type(NEW.res, '$.fixed.orders') = 'text', 0) OR", "0 OR", '15.12', ["15.12#1", "文字"]],
  ["匯入可以帶跟確認過不同的固定內容", 'schema.js', " OR EXISTS (SELECT 1 FROM fence WHERE fixed IS NOT NULL AND fixed IS NOT json_extract(NEW.res, '$.fixed'))", "", '14.3', ["14.3#2", "匯入帶的固定內容跟確認過的不同"]],
  ["past 可以是別的數字（68a-2 原樣）", 'schema.js', "past INTEGER NOT NULL DEFAULT 0 CHECK (past IN (0, 1))\n) STRICT, WITHOUT ROWID`,\n  `CREATE TABLE fence", "past INTEGER NOT NULL DEFAULT 0\n) STRICT, WITHOUT ROWID`,\n  `CREATE TABLE fence", '14.5', ["14.5#1", "新增：past = 2，已送（68a 的原例）"]],
  ["使用中也能放歷史", 'schema.js', "WHEN NEW.past = 1 AND EXISTS (SELECT 1 FROM state) THEN RAISE(ABORT, 'D1P:past')\n    WHEN NEW.past = 0 AND NEW.status", "WHEN NEW.past = 0 AND NEW.status", '14.5', ["14.5#4", "新增：past = 1，已送"]],
  ["新的通知可以自帶送出欄位", 'schema.js', "NEW.tries <> 0 OR NEW.extra <> 0 OR COALESCE(NEW.at, NEW.owner, NEW.sentRev, NEW.q, NEW.ver, NEW.okAt, NEW.unsure) IS NOT NULL OR ", "", '14.5', ["14.5#18", "新增：還沒送卻自帶 okAt"]],
  ["沒有封鎖也能直接放作廢的", 'schema.js', "    WHEN NEW.past = 0 AND NEW.status = 'void' AND NOT EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:keep')\n", "", '14.5', ["14.5#11", "新增：沒有封鎖卻直接作廢"]],
  ["還沒送可以直接變已送（68a-2 原樣）", 'schema.js', "AND t.result = 'sent' AND t.doneAt = NEW.okAt)\n    WHEN", "AND t.result = 'sent' AND t.doneAt = NEW.okAt) OR 1\n    WHEN", '14.6', ["14.6#1", "還沒送：直接變已送（68a 的原例）"]],
  ["沒列到的轉移算空的，不擋", 'schema.js', "    ELSE 0 END, 0) THEN RAISE(ABORT, 'D1P:step') END;", "    ELSE 0 END, 1) THEN RAISE(ABORT, 'D1P:step') END;", '14.6', ["14.6#16", "還沒送：領取但沒有時間"]],
  ["領取不用擁有者", 'schema.js', "AND NEW.owner IS NOT NULL AND NEW.owner IS NOT OLD.owner AND NEW.at", "AND NEW.at", '14.6', ["14.6#14", "還沒送：領取但沒有擁有者"]],
  ["領取不用加次數", 'schema.js', " AND NEW.tries = OLD.tries + 1", "", '14.6', ["14.6#15", "還沒送：領取但次數沒加"]],
  ["領取不看是不是現在的版本", 'schema.js', " AND run = NEW.run AND rev = NEW.sentRev)", ")", '14.6', ["14.6#17", "還沒送：領取但版本不是現在"]],
  ["過期了還能領取", 'schema.js', " AND NEW.at < NEW.until", "", '14.6', ["14.6#18", "還沒送：已經過期還領取"]],
  ["核對和叫賣可以混用", 'schema.js', " AND NEW.extra = (OLD.status = 'unknown') AND OLD.extra = 0", "", '14.6', ["14.6#19", "還沒送：第一次就說是核對"]],
  ["領取時可以順便寫送達", 'schema.js', "OR (NEW.status NOT IN ('sent', 'checked') AND NEW.okAt IS NOT OLD.okAt)\n", "", '14.6', ["14.6#20", "還沒送：領取時順便寫好送達"]],
  ["領取時可以順便換內容", 'schema.js', "OR (OLD.status <> 'void' AND NEW.status <> OLD.status AND (NEW.run <> OLD.run OR", "OR (0 AND (NEW.run <> OLD.run OR", '14.6', ["14.6#21", "還沒送：領取時順便換事件內容"]],
  ["期限可以改", 'schema.js', "    OR (OLD.status <> 'void' AND NEW.until <> OLD.until)\n", "", '14.6', ["14.6#10", "還沒送：只改期限"]],
  ["次數可以改", 'schema.js', "    OR (NEW.status <> 'sending' AND NEW.tries <> CASE WHEN OLD.status = 'void' THEN 0 ELSE OLD.tries END)\n", "", '14.6', ["14.6#11", "還沒送：只改次數"]],
  ["疑問可以亂填", 'schema.js', "    OR (NEW.unsure IS NOT OLD.unsure AND (OLD.status NOT IN ('sending', 'unknown') OR NEW.unsure IS NOT OLD.at))\n", "", '14.6', ["14.6#13", "還沒送：只塞疑問"]],
  ["送出結果的時間不用跟送達一樣", 'schema.js', "AND t.result = 'sent' AND t.doneAt = NEW.okAt)\n    WHEN", "AND t.result = 'sent')\n    WHEN", '14.7', ["14.7#15", "同一筆交易：送達時間對不上"]],
  ["送出結果不是已送也算", 'schema.js', "AND t.result = 'sent' AND t.doneAt = NEW.okAt)\n    WHEN", "AND t.doneAt = NEW.okAt)\n    WHEN", '14.7', ["14.7#21", "同一筆交易：結果是沒送到，卻說已送"]],
  ["沒有結果也能說沒送到", 'schema.js', " AND EXISTS (SELECT 1 FROM tries t WHERE t.owner = NEW.owner AND t.id = NEW.id AND t.result = 'failed')", "", '14.7', ["14.7#12", "還沒有結果就說沒送到"]],
  ["不知道但不用記疑問", 'schema.js', "THEN NEW.unsure IS NOT NULL AND (OLD.status = 'sending'", "THEN (OLD.status = 'sending'", '14.7', ["14.7#13", "不記疑問就說不知道"]],
  ["送到一半作廢不用記疑問", 'schema.js', " AND (OLD.status NOT IN ('sending', 'unknown') OR NEW.unsure IS NOT NULL OR EXISTS (SELECT 1 FROM tries t WHERE t.owner = NEW.owner AND t.id = NEW.id AND t.result = 'expired'))", "", '14.7', ["14.7#14", "不記疑問就作廢"]],
  ["作廢的重排不看時間", 'schema.js', "THEN OLD.status = 'void' AND OLD.extra = 0 AND NEW.unsure IS NULL AND NEW.made > OLD.voidAt", "THEN OLD.status = 'void' AND OLD.extra = 0 AND NEW.unsure IS NULL", '14.8', ["14.8#6", "作廢的重排要比作廢晚"]],
  ["送出紀錄可以憑空新增", 'schema.js', "o.status = 'sending' AND o.run = NEW.run AND ${pair('NEW', 'o')}", "o.status = 'sending' AND o.run = NEW.run", '14.7', ["14.7#2", "送出紀錄：換擁有者，再放一筆"]],
  ["新的送出紀錄什麼都不查（68a-2 原樣）", 'schema.js', "OR (EXISTS (SELECT 1 FROM state) AND (NEW.result IS NOT NULL OR NEW.doneAt IS NOT NULL", "OR (0 AND (NEW.result IS NOT NULL OR NEW.doneAt IS NOT NULL", '14.7', ["14.7#2", "送出紀錄：換擁有者，再放一筆"]],
  ["補結果不用時間", 'schema.js', " OR NEW.doneAt IS NULL OR NEW.doneAt < OLD.at OR", " OR", '14.7', ["14.7#6", "補結果：有結果沒有時間"]],
  ["送出結果可以亂寫", 'schema.js', "result TEXT CHECK (result IN ('sent', 'failed', 'unknown', 'expired'))", "result TEXT", '14.7', ["14.7#9", "補結果：不認得的結果"]],
  ["重建時完成可以比開始早", 'schema.js', ",\n  CHECK (doneAt IS NULL OR doneAt >= at)\n", "\n", '14.10', ["14.10#10", "不靠程式，直接放：完成比開始早"]],
  ["重建時可以有時間沒有結果", 'schema.js', "  CHECK ((result IS NULL) = (doneAt IS NULL)),\n", "", '14.10', ["14.10#11", "不靠程式，直接放：有時間沒有結果"]],
  ["領到資格卻沒有自動寫送出紀錄", 'schema.js', "AFTER UPDATE ON outbox WHEN NEW.status = 'sending' AND OLD.status <> 'sending'", "AFTER UPDATE ON outbox WHEN 0", '14.9', ["14.9#1", "搶著送：一次"]],
  ["備份不查送出證據", 'store.js', "bad('有通知跟送出紀錄對不起來')", "0", '15.9', ["15.9#2", "sent：只改通知的 q：重建"]],
  ["重建時資料庫不查送出證據", 'schema.js', "OR EXISTS (SELECT 1 FROM outbox o WHERE NOT COALESCE(CASE", "OR EXISTS (SELECT 1 FROM outbox o WHERE 0 AND NOT COALESCE(CASE", '14.10', ["14.10#9", "不靠程式，直接放：時間不同"]],
  ["全新的資料庫可以先塞歷史", 'schema.js', "    OR (NEW.rev = 0 AND (EXISTS (SELECT 1 FROM outbox) OR EXISTS (SELECT 1 FROM tries)))\n", "", '14.11', ["14.11#2", "主要紀錄建不起來"]],
  ["通知還在，送出紀錄就能刪", 'schema.js', " OR EXISTS (SELECT 1 FROM outbox WHERE id = OLD.id) THEN", " THEN", '14.12', ["14.12#1", "直接刪送出紀錄"]],
  ["清理時先刪送出紀錄", 'store.js', " AND NOT EXISTS (SELECT 1 FROM outbox WHERE id = tries.id)", "", '14.12', ["14.12#2", "清理有做完"]],
  // 70a-1：確認紀錄先查型別，四個入口同一套；70a-2：重建時通知和送出紀錄逐欄相同，兩層各自拿掉
  ["現場不查確認紀錄的型別（70a-1 原樣）", 'schema.js', "COALESCE(${record('NEW.seen', \"'$[#-1]'\")}\n      AND", "COALESCE(1\n      AND", '15.1', ["15.1#2", "確認：list 是長得像陣列的文字（70a 原例）"]],
  ["確認紀錄的 was 不查型別（70a-1 原樣）", 'schema.js', " AND ${hashes(x, `${p} || '.was'`)} AND", " AND", '15.1', ["15.1#4", "確認：was 是長得像物件的文字（70a 原例）"]],
  ["確認紀錄的 now 不查型別（70a-1 原樣）", 'schema.js', ["AND ${hashes(x, `${p} || '.now'`)}\n", "IS NOT w.value AND w.key NOT IN"], ["\n", "IS NOT w.value AND json_type(${x}, ${p} || '.now') = 'object' AND w.key NOT IN"], '15.1', ["15.1#6", "確認：now 是長得像物件的文字（70a 原例）"]],
  ["list 可以是物件", 'schema.js', "json_type(${x}, ${p} || '.list') = 'array' AND", "1 AND", '15.1', ["15.1#21", "分歧：list 是物件"]],
  ["list 可以重複", 'schema.js', " AND COUNT(DISTINCT value) = COUNT(*)", "", '15.1', ["15.1#13", "分歧：list 有重複"]],
  ["紀錄缺欄位、算不出對錯時當成相符", 'schema.js', "|| '.list'))), 0)`;", "|| '.list'))), 1)`;", '15.1', ["15.1#51", "分歧：at 換成別的欄名"]],
  ["list 可以多空值", 'schema.js', "COUNT(DISTINCT value) = COUNT(*) AND SUM(type = 'text' AND value IN ${FOUR}) = COUNT(*)", "COUNT(DISTINCT value) = COUNT(value) AND SUM(type = 'text' AND value IN ${FOUR}) = COUNT(value)", '15.1', ["15.1#9", "分歧：list 多一個空值（70a 原例）"]],
  ["list 可以是空的", 'schema.js', "(SELECT COUNT(*) > 0 AND", "(SELECT COUNT(*) = 0 OR", '15.4', ["15.4#11", "直接放：list 是空的（70a 原例）"]],
  ["固定名稱可以少一個", 'schema.js', ["COUNT(*) = 4 AND COUNT(DISTINCT key) = 4 AND SUM(key", "NOT GLOB '*[^0-9a-f]*'))) = 4 FROM"], ["COUNT(DISTINCT key) = COUNT(*) AND SUM(key", "NOT GLOB '*[^0-9a-f]*'))) = COUNT(*) FROM"], '15.1', ["15.1#25", "分歧：now 少一個名稱"]],
  ["固定名稱可以寫兩次", 'schema.js', " AND COUNT(DISTINCT key) = 4", "", '15.1', ["15.1#37", "分歧：now 少一個名稱，另一個寫兩次"]],
  ["固定名稱可以換掉", 'schema.js', "SUM(key IN ${FOUR} AND (type", "SUM((type", '15.1', ["15.1#29", "分歧：now 有一個名稱換掉"]],
  ["檢查碼不查長度", 'schema.js', " AND length(value) = 64", "", '15.1', ["15.1#33", "分歧：now 的檢查碼太短"]],
  ["檢查碼不查字元", 'schema.js', " AND value NOT GLOB '*[^0-9a-f]*'", "", '15.1', ["15.1#35", "分歧：now 的檢查碼有大寫"]],
  ["重建時不查分歧的型別", 'schema.js', "NOT (${record('NEW.alarm', \"'$'\")} AND", "NOT (1 AND", '15.6', ["15.6#44", "直接放：at 是文字"]],
  ["重建時分歧的原本樣子不查", 'schema.js', " AND json_extract(NEW.alarm, '$.was') IS NEW.fixed", "", '15.6', ["15.6#64", "直接放：原本的樣子不是確認過的"]],
  ["重建時前面的確認可以少（資料庫）", 'schema.js', "OR COALESCE((SELECT COALESCE(json_extract(seen", "OR 0 AND COALESCE((SELECT COALESCE(json_extract(seen", '15.5', ["15.5#67", "直接放：少掉第一筆"]],
  ["重建時前面的確認可以少（程式）", 'store.js', "|| !eq(S.length ?", "|| 0 && !eq(S.length ?", '15.5', ["15.5#66", "重建：少掉第一筆"]],
  ["備份檢查不查每一筆確認", 'store.js', "S.every((x, i) => record(x) && ", "S.every((x, i) => ", '15.5', ["15.5#44", "重建：at 是文字"]],
  ["備份檢查不查分歧", 'store.js', "(record(A) && eq(A.was, F))", "eq(A.was, F)", '15.6', ["15.6#43", "重建：at 是文字"]],
  ["備份檢查：list 可以是空的", 'store.js', " && x.list.length > 0", "", '15.4', ["15.4#10", "重建：list 是空的（70a 原例）"]],
  ["備份檢查：list 可以重複", 'store.js', " && new Set(x.list).size === x.list.length", "", '15.4', ["15.4#12", "重建：list 有重複"]],
  ["備份檢查：可以多一欄", 'store.js', "obj(x) && Object.keys(x).length === 4 &&", "obj(x) &&", '15.4', ["15.4#52", "重建：多一欄"]],
  ["備份檢查：同一欄寫兩次看不出來", 'store.js', "return once(x, y) ? y : null;", "return y;", '15.4', ["15.4#58", "重建：同一欄寫兩次"]],
  ["匯入的持倉摘要可以是空值", 'schema.js', " AND json_type(NEW.res, '$.fixed.swing') = 'text'", "", '15.12', ["15.12#4", "持倉是空值"]],
  ["少掉前一次的送出紀錄看不出來（資料庫）", 'schema.js', ["AND TOTAL(t.run = o.run)", " AND (o.voidAt IS NOT NULL OR o.tries = COUNT(*))"], ["AND 99", ""], '15.9', ["15.9#86", "sent：領了兩次，少掉前一次的送出紀錄"]],
  ["少掉前一次的送出紀錄看不出來（程式）", 'store.js', [" && o.tries <= t.filter(x => x.run === o.run).length", " && (o.voidAt !== null || o.tries === t.length)"], ["", ""], '15.9', ["15.9#86", "sent：領了兩次，少掉前一次的送出紀錄"]],
  ["不屬於任何通知的送出紀錄也收（資料庫）", 'schema.js', " OR EXISTS (SELECT 1 FROM tries WHERE id NOT IN (SELECT id FROM outbox))", "", '15.9', ["15.9#88", "多一筆不屬於任何通知的送出紀錄"]],
  ["不屬於任何通知的送出紀錄也收（程式）", 'store.js', " || stray ||", " ||", '15.9', ["15.9#88", "多一筆不屬於任何通知的送出紀錄"]],
  ["共用的欄位表漏掉 q（70a-2 原樣）", 'schema.js', "['q', 'q'], ", "", '15.9', ["15.9#2", "sent：只改通知的 q：重建"]],
  ["共用的欄位表漏掉 ver（70a-2 原樣）", 'schema.js', "['ver', 'ver'], ", "", '15.9', ["15.9#6", "sent：只改通知的 ver：重建"]],
  ["共用的欄位表漏掉 extra（70a-2 原樣）", 'schema.js', "['extra', 'extra'], ", "", '15.9', ["15.9#30", "sent：只改送出紀錄的 extra：重建"]],
  ["共用的欄位表漏掉版本", 'schema.js', "['rev', 'sentRev'], ", "", '15.9', ["15.9#18", "sent：只改通知的 sentRev：重建"]],
  ["備份檢查不逐欄核對", 'store.js', "if (!t || !PAIR.every(([a, b]) => t[a] === o[b])) return false;", "if (!t) return false;", '15.9', ["15.9#2", "sent：只改通知的 q：重建"]],
  ["資料庫不逐欄核對", 'schema.js', "FROM tries t WHERE ${pair('t', 'o')} AND CASE", "FROM tries t WHERE t.owner = o.owner AND CASE", '15.9', ["15.9#3", "sent：只改通知的 q：直接放"]],
  ["空值當成相符", 'schema.js', "`${t}.${a} IS ${o}.${b}`", "`COALESCE(${t}.${a}, ${o}.${b}) IS COALESCE(${o}.${b}, ${t}.${a})`", '15.9', ["15.9#5", "sent：只改通知的 q 變空值：直接放"]],
  ["已送和已核對不分（資料庫）", 'schema.js', "WHEN o.extra <> (o.status = 'checked') AND", "WHEN 0 AND", '15.9', ["15.9#42", "sent：狀態換成另一種"]],
  ["已送和已核對不分（程式）", 'store.js', "o.extra !== (o.status === 'checked' ? 1 : 0)) return false;", "false) return false;", '15.9', ["15.9#42", "sent：狀態換成另一種"]],
  ["送達時間不用跟紀錄一樣（資料庫）", 'schema.js', " AND t.doneAt IS o.okAt", "", '15.9', ["15.9#21", "sent：只改通知的 okAt：直接放"]],
  ["送達時間不用跟紀錄一樣（程式）", 'store.js', " && t.doneAt === o.okAt", "", '15.9', ["15.9#20", "sent：只改通知的 okAt：重建"]],
  ["已送的輪次不查（資料庫）", 'schema.js', ["('sent', 'checked') THEN t.run = o.run AND", "TOTAL(t.run = o.run)"], ["('sent', 'checked') THEN", "TOTAL(1)"], '15.9', ["15.9#17", "sent：只改通知的 run：直接放"]],
  ["已送的輪次不查（程式）", 'store.js', ["return t.run === o.run && t.result === 'sent'", "t.filter(x => x.run === o.run).length"], ["return t.result === 'sent'", "t.length"], '15.9', ["15.9#16", "sent：只改通知的 run：重建"]],
  ["同一筆送出紀錄可以放兩次", 'store.js', ["T.size !== b.tries.length || ", "counted(o, n.get(o.id)) && "], ["", ""], '15.9', ["15.9#89", "同一筆送出紀錄放兩次"]],
  ["沒送到也能帶送達時間（資料庫）", 'schema.js', "        WHEN o.okAt IS NOT NULL THEN 0\n", "", '15.10', ["15.10#7", "直接放：沒送到，自帶送達時間"]],
  ["沒送到也能帶送達時間（程式）", 'store.js', "  if (o.okAt !== null) return false;\n", "", '15.10', ["15.10#6", "重建：沒送到，自帶送達時間"]],
  ["送出中卻已有結果（資料庫）", 'schema.js', " AND (t.result IS NULL OR o.run <> NEW.run)", "", '15.10', ["15.10#13", "直接放：送出中，紀錄卻有結果"]],
  ["送出中卻已有結果（程式）", 'store.js', " && (t.result === null || o.run !== run)", "", '15.10', ["15.10#12", "重建：送出中，紀錄卻有結果"]],
  ["沒送到的結果不查（資料庫）", 'schema.js', "THEN t.run = o.run AND t.result = 'failed'\n", "THEN t.run = o.run\n", '15.10', ["15.10#3", "直接放：沒送到，紀錄卻是已送"]],
  ["沒送到的結果不查（程式）", 'store.js', "t.run === o.run && t.result === 'failed'", "t.run === o.run", '15.10', ["15.10#2", "重建：沒送到，紀錄卻是已送"]],
  ["沒領取過的不查（資料庫）", 'schema.js', "WHEN o.owner IS NULL THEN o.status", "WHEN o.owner IS NULL THEN 1 OR o.status", '15.10', ["15.10#19", "直接放：還沒送，自帶數量"]],
  ["沒領取過的不查（程式）", 'store.js', "if (o.owner === null) return [", "if (o.owner === null) return true || [", '15.10', ["15.10#18", "重建：還沒送，自帶數量"]],
  ["停用後才回來的結果當成壞掉（程式）", 'store.js', " || o.run !== run)", ")", '15.11', ["15.11#1", "可以備份"]],
  ["停用後才回來的結果當成壞掉（資料庫）", 'schema.js', " OR o.run <> NEW.run)", ")", '15.11', ["15.11#3", "重建"]],
  // 72a-1：領取次數跟狀態、送出紀錄對得上，兩層各自拿掉；欄位型別
  ["領取次數完全不查（72a-1）（資料庫）", 'schema.js', "OR EXISTS (SELECT 1 FROM outbox o WHERE NOT COALESCE(o.tries >=", "OR EXISTS (SELECT 1 FROM outbox o WHERE 0 AND NOT COALESCE(o.tries >=", '16.1', ["16.1#1", "sent：次數改成 0"]],
  ["領取次數完全不查（72a-1）（程式）", 'store.js', "counted(o, n.get(o.id)) && ", "", '16.1', ["16.1#1", "sent：次數改成 0"]],
  ["必須領取過的狀態可以是 0 次（資料庫）", 'schema.js', "o.tries >= (o.status IN ('sent', 'checked', 'sending', 'failed'))", "1", '16.3', ["16.3#14", "再送到：0 次"]],
  ["必須領取過的狀態可以是 0 次（程式）", 'store.js', "o.tries >= (['sent', 'checked', 'sending', 'failed'].includes(o.status) ? 1 : 0)", "true", '16.3', ["16.3#14", "再送到：0 次"]],
  ["還沒送也能有次數（資料庫）", 'schema.js', " AND (o.status <> 'wait' OR o.tries = 0)", "", '16.3', ["16.3#12", "重新排：1 次"]],
  ["還沒送也能有次數（程式）", 'store.js', " && (o.status !== 'wait' || o.tries === 0)", "", '16.3', ["16.3#12", "重新排：1 次"]],
  ["沒作廢過的，次數不用正好等於筆數（資料庫）", 'schema.js', " AND (o.voidAt IS NOT NULL OR o.tries = COUNT(*))", "", '16.1', ["16.1#3", "sent：次數改成 1（少算一次）"]],
  ["沒作廢過的，次數不用正好等於筆數（程式）", 'store.js', " && (o.voidAt !== null || o.tries === t.length)", "", '16.1', ["16.1#3", "sent：次數改成 1（少算一次）"]],
  ["排進來之後的紀錄可以不算（資料庫）", 'schema.js', "BETWEEN TOTAL(t.rev > o.rev) AND", "BETWEEN 0 AND", '16.6', ["16.6#3", "少算一次（1 次）"]],
  ["排進來之後的紀錄可以不算（程式）", 'store.js', "  && o.tries >= t.filter(x => x.rev > o.rev).length && o.tries", "  && o.tries >= 0 && o.tries", '16.6', ["16.6#3", "少算一次（1 次）"]],
  ["次數可以比這一輪的筆數多（資料庫）", 'schema.js', "AND TOTAL(t.run = o.run)", "AND 99", '16.3', ["16.3#15", "再送到：4 次"]],
  ["次數可以比這一輪的筆數多（程式）", 'store.js', " && o.tries <= t.filter(x => x.run === o.run).length", "", '16.3', ["16.3#15", "再送到：4 次"]],
  ["別的輪次也算進來（資料庫）", 'schema.js', "TOTAL(t.run = o.run)", "TOTAL(1)", '16.5', ["16.5#5", "算進上一輪的（3 次）"]],
  ["別的輪次也算進來（程式）", 'store.js', "t.filter(x => x.run === o.run).length", "t.length", '16.5', ["16.5#5", "算進上一輪的（3 次）"]],
  ["作廢時間和原因可以只有一個（資料庫）", 'schema.js', "      AND (o.voidAt IS NULL) = (o.why IS NULL) AND (", "      AND (", '16.3', ["16.3#11", "作廢：沒有原因"]],
  ["作廢時間和原因可以只有一個（程式）", 'store.js', "  && (o.voidAt === null) === (o.why === null) && (", "  && (", '16.3', ["16.3#11", "作廢：沒有原因"]],
  ["作廢可以沒有時間（資料庫）", 'schema.js', " AND (o.status <> 'void' OR o.voidAt IS NOT NULL)", "", '16.3', ["16.3#10", "作廢：沒有時間也沒有原因"]],
  ["作廢可以沒有時間（程式）", 'store.js', " && (o.status !== 'void' || o.voidAt !== null)", "", '16.3', ["16.3#10", "作廢：沒有時間也沒有原因"]],
  ["不知道、補核對可以沒有疑問的時間（資料庫）", 'schema.js', " AND (o.unsure IS NOT NULL OR (o.status <> 'unknown' AND o.extra = 0))", "", '16.7', ["16.7#6", "核對完成：沒有疑問的時間"]],
  ["不知道、補核對可以沒有疑問的時間（程式）", 'store.js', " && (o.unsure !== null || (o.status !== 'unknown' && o.extra === 0))", "", '16.7', ["16.7#6", "核對完成：沒有疑問的時間"]],
  ["作廢重排過的，次數硬要等於總筆數（資料庫）", 'schema.js', "(o.voidAt IS NOT NULL OR o.tries = COUNT(*))", "o.tries = COUNT(*)", '16.3', ["16.3#3", "重新排：備份、直接放、重建、再備份都可以，沒有再送"]],
  ["作廢重排過的，次數硬要等於總筆數（程式）", 'store.js', "(o.voidAt !== null || o.tries === t.length)", "o.tries === t.length", '16.8', ["16.8#6", "界線：作廢過的多一筆，兩層都收"]],
  ["備份檢查不查欄位型別", 'store.js', "if (!typed('fence', b.fence) ||", "if (false && !typed('fence', b.fence) ||", '16.9', ["16.9#9", "程式先擋：停寫紀錄的時間是文字"]],
  ["備份檢查：小數當成整數", 'store.js', ": Number.isSafeInteger(x[k])", ": typeof x[k] === 'number'", '16.9', ["16.9#1", "程式先擋：通知的期限是小數"]],
  ["備份檢查：多一欄看不出來", 'store.js', " && Object.keys(x).length === COLS[t].length", "", '16.9', ["16.9#5", "程式先擋：通知多一欄"]],
  ["備份檢查：不能空的可以是空值", 'store.js', "(x[k] === null ? !must :", "(x[k] === null ? true :", '16.9', ["16.9#6", "程式先擋：送出紀錄的開始時間是空值"]],
  ["資料庫不收的備份回成「壞掉了」", 'store.js', "/D1P:(keep|direct)|constraint/i.test(e.message)", "false", '16.9', ["16.9#11", "資料庫擋，不是回「壞掉了」：日期格式不對"]],
  // 74a-1：補核對領過就至少 1 次，兩層各自拿掉；還沒補核對的 0 次不能擋
  ["補核對領過，次數可以是 0（74a-1）：沒送到（資料庫）", 'schema.js', " AND o.tries >= o.extra", "", '17.1', ["17.1#5", "補核對沒送到：次數改成 0"]],
  ["補核對領過，次數可以是 0（74a-1）：沒送到（程式）", 'store.js', " && o.tries >= o.extra", "", '17.1', ["17.1#5", "補核對沒送到：次數改成 0"]],
  ["補核對領過，次數可以是 0（74a-1）：結果不明（資料庫）", 'schema.js', " AND o.tries >= o.extra", "", '17.2', ["17.2#5", "補核對結果不明：次數改成 0"]],
  ["補核對領過，次數可以是 0（74a-1）：結果不明（程式）", 'store.js', " && o.tries >= o.extra", "", '17.2', ["17.2#5", "補核對結果不明：次數改成 0"]],
  ["補核對領過，次數可以是 0（74a-1）：再作廢（資料庫）", 'schema.js', " AND o.tries >= o.extra", "", '17.1', ["17.1#13", "再作廢：次數改成 0"]],
  ["補核對領過，次數可以是 0（74a-1）：再作廢（程式）", 'store.js', " && o.tries >= o.extra", "", '17.1', ["17.1#13", "再作廢：次數改成 0"]],
  ["不知道的一律至少 1 次（資料庫）", 'schema.js', "o.tries >= (o.status IN ('sent',", "o.tries >= (o.status IN ('unknown', 'sent',", '17.1', ["17.1#1", "重排後還沒補核對：備份、直接放、重建、再備份都可以，沒有再送"]],
  ["不知道的一律至少 1 次（程式）", 'store.js', "o.tries >= (['sent',", "o.tries >= (['unknown', 'sent',", '17.1', ["17.1#1", "重排後還沒補核對：備份、直接放、重建、再備份都可以，沒有再送"]],
  // 測試介面
  ['假資料的控制介面沒有鎖', 'lab.js', "if (env.LAB !== 'fake-only')", 'if (false)', '7.8', ['7.8#1', '404']],
];
// 判定，每一條都要成立才算抓到：
//   正常對照：同幾項測試沒改壞時全過、結束代碼 0，每一項都跑完
//   改壞之後：正常結束（沒有被訊號砍掉）、結束代碼正好是 1、輸出完整、每一項都跑完、沒有測具例外
//   兩邊的斷言清單要完整：編號不重複、不多不少、每一個編號的名稱都一樣。自己數起來對（共 N）不算數，因為少一條也數得對
//   而且指定編號的那一個斷言沒過。別的斷言變紅、只有例外、輸出斷掉，都不算
//   每個欄位的型別也要對：斷言的 ok 一定是 true 或 false，跑完一定是 true。缺欄位、空值、文字都算輸出不完整，不能當成「沒過」
//   正常對照還要跟固定的基準清單（list.json）一樣，免得兩邊一起少一條、互相比也看不出來
const child = (only, p) => new Promise(f => { const t0 = Date.now(); let t = '', err = ''; const c = spawn(process.execPath, [new URL('test.js', import.meta.url).pathname], { env: { ...process.env, ONLY: only, JOBS: '1', OUT: '1', PATCH: JSON.stringify(p) } }); c.stdout.on('data', d => (t += d)); c.stderr.on('data', d => (err += d)); c.on('close', (code, signal) => { let j = null; try { j = JSON.parse(t); } catch (e) {} f({ code, signal, j, err, out: t, ms: Date.now() - t0 }); }); });
// 一份輸出自己的毛病：缺欄位、型別不對、沒跑完、重複、數目或代碼跟自己說的不合
const text = x => typeof x === 'string' && x !== '';
const flaw = r => {
  const j = r.j;
  if (!j || typeof j !== 'object' || !Array.isArray(j.all) || !Array.isArray(j.ran) || !Array.isArray(j.broken) || !j.ran.length || !j.all.length) return '輸出缺欄位';
  if (j.end !== `共 ${j.all.length}` || !Number.isInteger(r.code) || j.code !== r.code) return '輸出不完整：數目或結束代碼對不上';
  const odd = j.all.find(x => !x || !text(x.id) || !text(x.what) || typeof x.ok !== 'boolean'); if (odd !== undefined) return '輸出不完整：斷言缺欄位或型別不對 ' + (odd && odd.id);
  const left = j.ran.find(x => !x || !text(x.test) || x.done !== true); if (left !== undefined) return '沒有跑完：' + (left && left.test);
  const ids = j.all.map(x => x.id), two = ids.find((x, i) => ids.indexOf(x) !== i), T = j.ran.map(x => x.test), dup = T.find((x, i) => T.indexOf(x) !== i);
  return two ? '斷言重複：' + two : dup ? '測試重複：' + dup : '';
};
const flat = j => new Map(j.all.map(x => [x.id, x.what]));
// 兩份清單（編號 → 名稱）哪裡不一樣
const gap = (A, B) => { for (const [k, w] of A) if (!B.has(k)) return `少了斷言 ${k} ${w}`; else if (B.get(k) !== w) return `斷言 ${k} 的名稱不一樣`; for (const k of B.keys()) if (!A.has(k)) return '多出斷言 ' + k; return ''; };
// list = { 測試名稱: [斷言名稱, …] }，only = 這次該跑哪幾項
export function judge(r, base, hit, list, only) {
  const due = Object.keys(list || {}).filter(n => only.split(',').includes(n.split(' ')[0])), FIX = new Map(due.flatMap(n => list[n].map((w, i) => [`${n.split(' ')[0]}#${i + 1}`, w]))), T = j => canon(j.ran.map(x => x.test));
  const canon = L => JSON.stringify([...L].sort());
  if (due.length !== only.split(',').length) return '固定的基準清單沒有這幾項';
  if (!base || base.signal || base.code !== 0) return '正常對照不成立';
  if (flaw(base) || base.j.broken.length || base.j.all.some(x => x.ok !== true)) return '正常對照不成立：' + (flaw(base) || '有例外或沒過的斷言');
  if (T(base.j) !== canon(due) || gap(FIX, flat(base.j))) return '正常對照跟固定的基準清單不一樣：' + gap(FIX, flat(base.j));
  if (FIX.get(hit[0]) !== hit[1]) return '正常對照沒有這個斷言';
  if (r.signal) return '被訊號中斷：' + r.signal;
  if (!r.j) return '輸出不完整，結束代碼 ' + r.code;
  if (r.code === 2 || (Array.isArray(r.j.broken) && r.j.broken.length)) return '測具例外：' + (r.j.broken || []).map(x => x && x.error).join('；');
  if (r.code !== 1) return '結束代碼 ' + r.code;
  if (flaw(r)) return flaw(r);
  if (T(r.j) !== canon(due)) return '跑的測試跟對照不一樣';
  return gap(FIX, flat(r.j)) || (r.j.all.find(x => x.id === hit[0]).ok === false ? '' : '那個斷言沒有變紅');
}
const FIXED = JSON.parse(readFileSync(new URL('list.json', import.meta.url), 'utf8'));
const want = process.env.ONLY && process.env.ONLY.split(',').map(Number), job = async (L, f, n = 4) => { const Q = [...L]; await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = Q.shift());) await f(x); })); };
const rows = B.map((b, i) => [i, b]).filter(([i]) => !want || want.includes(i)), base = new Map(), out = [];
await job([...new Set(rows.map(([, b]) => b[4]))], async o => base.set(o, await child(o, {})));
// 正常對照失敗：這一輪就是不通過，不會重跑一次把它蓋掉。原始輸出整份存檔，並列出是哪幾條斷言、停在哪一步、結束代碼、錯誤輸出
//   另外單獨再跑一次，只用來診斷是不是忙碌造成的，不影響判定
const sick = [...base].filter(([, r]) => r.code !== 0 || r.signal || !r.j || flaw(r) || r.j.broken.length || r.j.all.some(x => x.ok !== true)), KEEP = process.env.KEEP || tmpdir() + '/d1-break-' + process.pid;
for (const [only, r] of sick) { mkdirSync(KEEP, { recursive: true }); r.solo = await child(only, {}); for (const [w, x] of [['full', r], ['solo', r.solo]]) writeFileSync(`${KEEP}/${only.replace(/,/g, '+')}-${w}.json`, JSON.stringify({ only, code: x.code, signal: x.signal, ms: x.ms, stdout: x.out, stderr: x.err }, null, 1)); }
const tell = ([only, r]) => [`對照失敗 ${only}：結束代碼 ${r.code}，中斷 ${r.signal || '無'}，${r.ms} 毫秒；單獨再跑一次：結束代碼 ${r.solo.code}，${r.solo.ms} 毫秒`, ...((r.j && r.j.all) || []).filter(x => !x.ok).map(x => `  沒過 ${x.id} ${x.what}（開始後 ${x.ms} 毫秒）：得到 ${x.got}，應該是 ${x.need}`), ...((r.j && r.j.broken) || []).map(x => `  例外 ${x.test}：${x.error}`), ...((r.j && r.j.ran) || []).filter(x => (x.gates || []).length).map(x => `  還停著或等太久：${x.test} ${JSON.stringify(x.gates)}`), ...(r.j ? [] : ['  輸出不完整：' + r.out.slice(-300)]), ...(r.err ? ['  錯誤輸出：' + r.err.slice(0, 1000)] : []), `  原始輸出：${KEEP}/${only.replace(/,/g, '+')}-full.json`].join('\n');
await job(rows, async ([i, [n, file, a, b, only, hit]]) => {
  const F = [].concat(file), P = {}; [].concat(a).forEach((x, k) => (P[F[k] || F[0]] ||= []).push([x, [].concat(b)[k]]));      // 檔案也可以是一串：兩層防線要一起拿掉才看得出來
  const r = await child(only, P), g = base.get(only);
  const why = judge(r, g, hit, FIXED, only), x = r.j && r.j.all && r.j.all.find(x => x.id === hit[0]);
  out[i] = { i, n, only, id: hit[0], what: hit[1], base: g.code, code: r.code, signal: r.signal, red: r.j && r.j.all ? r.j.all.filter(x => x.ok === false).length : null, odd: r.j && r.j.broken ? r.j.broken.length : null, why, got: x && !x.ok ? `${x.got} ≠ ${x.need}`.slice(0, 160) : '' };
});
const all = out.filter(Boolean), miss = all.filter(x => x.why);
// 判定程式自己也要驗：假的結果一律不能算抓到
//   每一個反例只改一個地方，其他都是正常的，這樣才知道是那一個地方被擋下
const a1 = { id: '1#1', what: 'x', ok: false }, a2 = { id: '1#2', what: 'y', ok: true }, up = x => ({ ...x, ok: true }), cut = (x, k) => { const y = { ...x }; delete y[k]; return y; };
const J = (all, code, x = {}) => ({ all, ran: [{ test: '1 t', done: true }], broken: [], code, end: `共 ${all.length}`, ...x }), R = (all, x, o = {}) => ({ code: 1, signal: null, j: J(all, 1, x), ...o }), G = (all, x, o = {}) => ({ code: 0, signal: null, j: J(all, 0, x), ...o });
const L0 = { '1 t': ['x', 'y'], '2 u': ['z'] }, G0 = G([up(a1), a2]), H = ['1#1', 'x'], bad = [{ test: '1 t', error: 'e' }], ran = done => ({ ran: [{ test: '1 t', done }] });
const SELF = [['真的抓到', R([a1, a2]), G0, H, true], ['順序不同也算', R([a2, a1]), G0, H, true], ['另一條也紅也算', R([a1, { ...a2, ok: false }]), G0, H, true],
  ['被砍掉', R([a1, a2], {}, { code: null, signal: 'SIGKILL' }), G0, H], ['被砍掉但代碼寫 1', R([a1, a2], {}, { signal: 'SIGTERM' }), G0, H], ['輸出斷掉', { code: 1, signal: null, j: null }, G0, H], ['只有例外', { code: 2, signal: null, j: J([], 2, { broken: bad }) }, G0, H], ['抓到但伴隨例外', { code: 2, signal: null, j: J([a1, a2], 2, { broken: bad }) }, G0, H], ['有例外但代碼寫 1', R([a1, a2], { broken: bad }), G0, H],
  ['結束代碼 0', { code: 0, signal: null, j: J([a1, a2], 0) }, G0, H], ['結束代碼 3', { code: 3, signal: null, j: J([a1, a2], 3) }, G0, H], ['自己說的代碼跟真的不同', R([a1, a2], { code: 0 }), G0, H], ['結束代碼是文字', R([a1, a2], { code: '1' }, { code: '1' }), G0, H], ['別的斷言變紅', R([up(a1), { ...a2, ok: false }]), G0, H], ['要抓的名稱對不上', R([a1, a2]), G0, ['1#1', 'z']],
  ['少一條（自己數得對）', R([a1]), G0, H], ['結尾數目不對', R([a1, a2], { end: '共 3' }), G0, H], ['沒有結尾', R([a1, a2], { end: undefined }), G0, H], ['要抓的那條重複', R([a1, a1]), G0, H], ['重複又補齊數量', R([a1, a2, a2]), G0, H], ['多一條', R([a1, a2, { ...a2, id: '1#3' }]), G0, H], ['換成別的編號', R([a1, { ...a2, id: '1#9' }]), G0, H], ['編號一樣、名稱被換', R([a1, { ...a2, what: 'z' }]), G0, H],
  // 66a-2：缺少的狀態不能當成沒過
  ...[['缺 ok', cut(a1, 'ok')], ['ok 是空值', { ...a1, ok: null }], ['ok 是文字 false', { ...a1, ok: 'false' }], ['ok 是空字串', { ...a1, ok: '' }], ['ok 是 0', { ...a1, ok: 0 }]].map(([n, x]) => ['要抓的那條' + n, R([x, a2]), G0, H]), ...[['缺 ok', cut(a2, 'ok')], ['ok 是 1', { ...a2, ok: 1 }], ['ok 是文字 true', { ...a2, ok: 'true' }]].map(([n, x]) => ['別條' + n, R([a1, x]), G0, H]), ['整條是空值', R([a1, null]), G0, H], ['缺名稱', R([a1, cut(a2, 'what')]), G0, H], ['缺編號', R([a1, cut(a2, 'id')]), G0, H],
  ...[['false', false], ['文字 false', 'false'], ['文字 true', 'true'], ['1', 1], ['空值', null], ['沒有這一欄', undefined]].map(([n, v]) => ['跑完是' + n, R([a1, a2], ran(v)), G0, H]), ['跑的不是同幾項', R([a1, a2], { ran: [{ test: '2 u', done: true }] }), G0, H], ['同一項列兩次', R([a1, a2], { ran: [{ test: '1 t', done: true }, { test: '1 t', done: true }] }), G0, H], ['多跑一項', R([a1, a2], { ran: [{ test: '1 t', done: true }, { test: '2 u', done: true }] }), G0, H], ['沒有測試清單', R([a1, a2], { ran: undefined }), G0, H], ['沒有例外清單', R([a1, a2], { broken: undefined }), G0, H], ['例外清單是空值', R([a1, a2], { broken: null }), G0, H],
  // 正常對照自己有問題
  ['對照代碼 1', R([a1, a2]), G([up(a1), a2], { code: 1 }, { code: 1 }), H], ['對照被砍掉', R([a1, a2]), { ...G0, signal: 'SIGKILL' }, H], ['對照有紅的但代碼寫 0', R([a1, a2]), G([a1, a2]), H], ['對照缺 ok', R([a1, a2]), G([up(a1), cut(a2, 'ok')]), H], ['對照 ok 是文字', R([a1, a2]), G([{ ...a1, ok: 'true' }, a2]), H], ['對照重複', R([a1, a2]), G([up(a1), a2, a2]), H], ['對照沒跑完', R([a1, a2]), G([up(a1), a2], ran('false')), H], ['對照有例外', R([a1, a2]), G([up(a1), a2], { broken: bad }), H], ['沒有對照', R([a1, a2]), null, H],
  ['兩邊一起少同一條', R([a1]), G([up(a1)]), H], ['兩邊一起換掉名稱', R([a1, { ...a2, what: 'q' }]), G([up(a1), { ...a2, what: 'q' }]), H], ['兩邊一起多一條', R([a1, a2, { id: '1#3', what: 'q', ok: true }]), G([up(a1), a2, { id: '1#3', what: 'q', ok: true }]), H], ['基準清單沒有這一項', R([a1, a2]), G0, H, false, { '2 u': ['z'] }], ['沒有基準清單', R([a1, a2]), G0, H, false, null]];
const self = SELF.filter(([, r, b, h, yes, l]) => (judge(r, b, h, l === undefined ? L0 : l, '1') === '') !== !!yes).map(x => x[0]);
// 暫停點等太久自己走掉，一定要算測具出錯（代碼 2），不能變成「斷言沒過」（代碼 1）。把等待上限改成很短，真的跑一次
const rig = want ? null : await child('9.11', { 'lab.js': [['i < 6000', 'i < 3']] }), rigOk = !rig || (rig.code === 2 && !!rig.j && rig.j.broken.some(x => /等太久沒有放行/.test(x.error)));
if (process.env.V) { console.log('| # | 改壞什麼 | 跑哪項 | 對照代碼 | 改壞後代碼 | 中斷 | 指定的斷言 | 紅幾個 | 例外 | 判定 | 得到 ≠ 應該 |\n|---|---|---|---|---|---|---|---|---|---|---|'); for (const x of all) console.log(`| ${x.i} | ${x.n} | ${x.only} | ${x.base} | ${x.code} | ${x.signal || '無'} | ${x.id} ${x.what} | ${x.red} | ${x.odd} | ${x.why || '抓到'} | ${x.got.replace(/\|/g, '／')} |`); }
else for (const x of miss) console.log(`${x.i} ${x.n}｜${x.why}｜${x.id} ${x.what}`);
for (const x of sick) console.log('\n' + tell(x));
console.log(`\n正常對照 ${base.size} 組，失敗 ${sick.length} 組，最久 ${Math.max(...[...base.values()].map(r => r.ms))} 毫秒${rig ? `；暫停點等太久${rigOk ? '會' : '不會'}被算成測具出錯（代碼 ${rig.code}）` : ''}`);
console.log(`改壞 ${all.length} 種，抓到 ${all.length - miss.length}；判定程式自己的 ${SELF.length} 個正反例${self.length ? '不對：' + self.join('、') : '都對'}`); process.exit(miss.length || self.length || sick.length || !rigOk ? 1 : 0);
