// D1 隔離原型：資料表和「資料庫自己把關」的規則。只給假資料用，沒有接到正式 Worker
//
//   state   只有一列，就是「現在」
//             db 這個資料庫的身分、run 運行輪次（每次停用、啟用、復原都加一）、rev 版本號、op 最後一個動作
//             mode 狀態、quiet 封鎖通知中、bar 這一天（含）以前的事件永遠不再送、data 內容、sum 檢查碼
//   ops     每次修改一列，只增加不刪除。改 state 只有一條路：新增一列 ops，觸發器會把內容帶進 state
//   outbox  要送的通知，一件事一列
//   tries   每一次真的去送的紀錄，永遠照實補記，不影響現在的資格
//
//   fence   只有一列：KV 固定名稱（舊系統在用的 swing、orders…）停寫了沒有、確認過的樣子、發現的分歧
//   pens    每一次寫固定名稱都要先在這裡登記，寫完再註銷。關上以後不能再登記，還沒註銷的就是「還在路上」
//
//   整列替換（INSERT OR REPLACE）會先把舊的一列拿掉，而且預設不會跑「刪除」的規則。所以每一張表都在「新增」的時候就先擋：
//     編號已經存在，就不准新增。正常要改同一列，一律用 UPDATE，不用「新增時撞到就改」的寫法，因為那兩種在新增規則裡分不出來
//
//   為什麼用觸發器（資料庫裡自動執行的規則）：檢查和寫入在同一筆交易裡，中間插不進別的寫入；
//   而且程式哪裡忘了檢查，資料庫還是會擋。RAISE(ABORT) 會讓整組指令全部退回
//   mode：live 使用中、frozen 停用、leaving 正在退回 KV（只能做完或放棄）、retired 已經退回 KV
const TURN = `('freeze', 'import', 'restore', 'open', 'leave', 'stay', 'retire', 'hush')`;      // 會換輪次的動作
export const MODE = { freeze: 'frozen', import: 'frozen', restore: 'frozen', hush: 'frozen', stay: 'frozen', open: 'live', leave: 'leaving', retire: 'retired' };
export const isTurn = k => k in MODE;
// ── 幾個地方要用同一套規則，寫在這裡，免得各寫各的漏掉一邊 ──
// 固定名稱
export const FIX = ['swing', 'orders', 'runs', 'runsOff'];
const FOUR = `(${FIX.map(k => `'${k}'`).join(', ')})`;
// 四個固定名稱的檢查碼：一定是物件，四個名稱各一次，值是 64 個字的檢查碼或空值（KV 上沒有）
const hashes = (x, p) => `(json_type(${x}, ${p}) = 'object' AND (SELECT COUNT(*) = 4 AND COUNT(DISTINCT key) = 4 AND SUM(key IN ${FOUR} AND (type = 'null' OR (type = 'text' AND length(value) = 64 AND value NOT GLOB '*[^0-9a-f]*'))) = 4 FROM json_each(${x}, ${p})))`;
// 一筆分歧或確認：正好四欄。先查型別再比內容，因為 SQL 取出來的物件跟長得一樣的文字比，會說相等
//   list 是陣列、不是空的、只有認得的名稱、不重複，而且有變的名稱一個都不能少。store.js 的 record 是同一套規則，要一起改
const record = (x, p) => `COALESCE(json_type(${x}, ${p}) = 'object' AND (SELECT COUNT(*) FROM json_each(${x}, ${p})) = 4 AND json_type(${x}, ${p} || '.at') = 'integer'
      AND json_type(${x}, ${p} || '.list') = 'array' AND (SELECT COUNT(*) > 0 AND COUNT(DISTINCT value) = COUNT(*) AND SUM(type = 'text' AND value IN ${FOUR}) = COUNT(*) FROM json_each(${x}, ${p} || '.list'))
      AND ${hashes(x, `${p} || '.was'`)} AND ${hashes(x, `${p} || '.now'`)}
      AND NOT EXISTS (SELECT 1 FROM json_each(${x}, ${p} || '.was') w WHERE json_extract(${x}, ${p} || '.now.' || w.key) IS NOT w.value AND w.key NOT IN (SELECT value FROM json_each(${x}, ${p} || '.list'))), 0)`;
// 通知（outbox）和它那一次的送出紀錄（tries）要相同的欄位：[送出紀錄的欄位, 通知的欄位]。空值也要兩邊都是空值
export const PAIR = [['owner', 'owner'], ['id', 'id'], ['rev', 'sentRev'], ['extra', 'extra'], ['q', 'q'], ['ver', 'ver'], ['at', 'at']];
const pair = (t, o) => PAIR.map(([a, b]) => `${t}.${a} IS ${o}.${b}`).join(' AND ');
export const SCHEMA = [
  `CREATE TABLE state (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  db TEXT NOT NULL,
  run INTEGER NOT NULL CHECK (run >= 0),
  rev INTEGER NOT NULL CHECK (rev >= 0),
  op TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'frozen', 'leaving', 'retired')),
  quiet INTEGER NOT NULL CHECK (quiet IN (0, 1)),
  bar TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  sum TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT`,
  `CREATE TABLE ops (
  rev INTEGER PRIMARY KEY,
  op TEXT NOT NULL UNIQUE,
  base INTEGER NOT NULL,
  baseOp TEXT NOT NULL,
  baseDb TEXT NOT NULL,
  baseRun INTEGER NOT NULL,
  db TEXT NOT NULL,
  run INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ask TEXT NOT NULL,
  res TEXT NOT NULL CHECK (json_valid(res)),
  mode TEXT NOT NULL,
  data TEXT,
  sum TEXT NOT NULL,
  at INTEGER NOT NULL,
  past INTEGER NOT NULL DEFAULT 0 CHECK (past IN (0, 1)),
  CHECK (rev = base + 1),
  CHECK (run = baseRun + (kind IN ${TURN})),
  CHECK ((kind = 'hush') = (db <> baseDb))
) STRICT`,
  // 新動作：單例存在、資料庫身分和輪次都對、看到的版本就是現在的版本（號碼和動作編號都要一樣）、動作沒用過、現在的狀態准許
  //   past = 1 只有「在全新的資料庫裡重建歷史」能用，而且只能在 state 還沒有的時候
  `CREATE TRIGGER ops_guard BEFORE INSERT ON ops BEGIN
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM ops WHERE op = NEW.op) THEN RAISE(ABORT, 'D1P:dup')
    WHEN NOT EXISTS (SELECT 1 FROM state) AND NEW.past = 0 THEN RAISE(ABORT, 'D1P:none')
    WHEN NEW.past = 1 AND EXISTS (SELECT 1 FROM ops WHERE rev = NEW.rev) THEN RAISE(ABORT, 'D1P:keep')
    WHEN EXISTS (SELECT 1 FROM state) AND NEW.past = 1 THEN RAISE(ABORT, 'D1P:past')
  END;
  SELECT CASE
    WHEN s.db <> NEW.baseDb OR s.run <> NEW.baseRun THEN RAISE(ABORT, 'D1P:run')
    WHEN s.rev <> NEW.base OR s.op <> NEW.baseOp THEN RAISE(ABORT, 'D1P:stale')
    WHEN s.mode = 'live' AND NEW.kind IN ('import', 'restore', 'open', 'leave', 'stay', 'retire') THEN RAISE(ABORT, 'D1P:mode')
    WHEN s.mode = 'frozen' AND NEW.kind NOT IN ('import', 'restore', 'open', 'leave', 'hush') THEN RAISE(ABORT, 'D1P:frozen')
    WHEN s.mode = 'leaving' AND NEW.kind NOT IN ('stay', 'retire') THEN RAISE(ABORT, 'D1P:leaving')
    WHEN s.mode = 'retired' AND NEW.kind <> 'import' THEN RAISE(ABORT, 'D1P:frozen')
    WHEN NEW.mode <> CASE WHEN NEW.kind IN ('freeze', 'import', 'restore', 'hush', 'stay') THEN 'frozen' WHEN NEW.kind = 'leave' THEN 'leaving' WHEN NEW.kind = 'retire' THEN 'retired' ELSE 'live' END THEN RAISE(ABORT, 'D1P:mode')
    WHEN NEW.kind IN ('freeze', 'open', 'leave', 'stay', 'retire', 'hush', 'settle') AND (NEW.data IS NOT s.data OR NEW.sum <> s.sum) THEN RAISE(ABORT, 'D1P:data')
    WHEN NEW.kind NOT IN ('freeze', 'open', 'leave', 'stay', 'retire', 'hush', 'settle') AND json_valid(NEW.data) AND (json_type(NEW.data, '$.swing.positions') IS NOT 'array' OR json_type(NEW.data, '$.swing.closed') IS NOT 'array' OR json_type(NEW.data, '$.orders.rows') IS NOT 'array') THEN RAISE(ABORT, 'D1P:shape')
    WHEN NEW.kind = 'retire' AND (json_type(NEW.res, '$.out.swing') IS NOT 'text' OR json_type(NEW.res, '$.out.orders') IS NOT 'text') THEN RAISE(ABORT, 'D1P:data')
    WHEN NEW.kind IN ('import', 'open', 'leave', 'retire', 'settle') AND EXISTS (SELECT 1 FROM fence WHERE alarm IS NOT NULL) THEN RAISE(ABORT, 'D1P:alarm')
    WHEN NEW.kind IN ('import', 'open', 'leave', 'retire') AND (NOT EXISTS (SELECT 1 FROM fence WHERE closed = 1) OR EXISTS (SELECT 1 FROM pens WHERE doneAt IS NULL)) THEN RAISE(ABORT, 'D1P:pens')
    WHEN NEW.kind = 'import' AND (NOT COALESCE(${hashes('NEW.res', "'$.fixed'")} AND json_type(NEW.res, '$.fixed.swing') = 'text' AND json_type(NEW.res, '$.fixed.orders') = 'text', 0) OR EXISTS (SELECT 1 FROM fence WHERE fixed IS NOT NULL AND fixed IS NOT json_extract(NEW.res, '$.fixed'))) THEN RAISE(ABORT, 'D1P:fixed')
    WHEN NEW.kind IN ('open', 'leave', 'retire') AND EXISTS (SELECT 1 FROM fence WHERE fixed IS NULL) THEN RAISE(ABORT, 'D1P:fixed')
    WHEN NEW.kind IN ('open', 'leave', 'retire') AND json_extract(NEW.res, '$.fixed') IS NOT (SELECT fixed FROM fence) THEN RAISE(ABORT, 'D1P:fixed')
    WHEN NEW.kind = 'settle' AND (s.quiet = 0 OR date(NEW.at / 1000 + 28800, 'unixepoch') <= s.bar) THEN RAISE(ABORT, 'D1P:quiet')
  END FROM state s WHERE NEW.past = 0;
END`,
  // 復原、重建、時間回復之後：封鎖通知，而且台北當天（含）以前的事件永遠不再送。只有 settle（隔天以後、對過帳）能解除封鎖
  `CREATE TRIGGER ops_apply AFTER INSERT ON ops WHEN NEW.past = 0 BEGIN
  UPDATE state SET db = NEW.db, run = NEW.run, rev = NEW.rev, op = NEW.op, mode = NEW.mode, data = NEW.data, sum = NEW.sum, at = NEW.at,
    quiet = CASE WHEN NEW.kind IN ('restore', 'hush') THEN 1 WHEN NEW.kind = 'settle' THEN 0 ELSE quiet END,
    bar = CASE WHEN NEW.kind IN ('restore', 'hush') THEN MAX(bar, date(NEW.at / 1000 + 28800, 'unixepoch')) ELSE bar END;
  UPDATE fence SET fixed = json_extract(NEW.res, '$.fixed') WHERE NEW.kind = 'import' AND fixed IS NULL;
END`,
  // 舊版本的內容可以清掉（省空間），其他欄位永遠不能改，也不能刪
  `CREATE TRIGGER ops_keep BEFORE UPDATE ON ops BEGIN
  SELECT CASE WHEN NEW.data IS NOT NULL OR NEW.rev >= (SELECT rev FROM state)
    OR NEW.rev <> OLD.rev OR NEW.op <> OLD.op OR NEW.base <> OLD.base OR NEW.baseOp <> OLD.baseOp OR NEW.baseDb <> OLD.baseDb OR NEW.baseRun <> OLD.baseRun OR NEW.db <> OLD.db OR NEW.run <> OLD.run
    OR NEW.kind <> OLD.kind OR NEW.ask <> OLD.ask OR NEW.res <> OLD.res OR NEW.mode <> OLD.mode OR NEW.sum <> OLD.sum OR NEW.at <> OLD.at OR NEW.past <> OLD.past THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  `CREATE TRIGGER ops_nodel BEFORE DELETE ON ops BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  // state 不能直接改：一定要有剛剛那一列 ops，而且一字不差
  `CREATE TRIGGER state_guard BEFORE UPDATE ON state BEGIN
  SELECT CASE WHEN NEW.rev <> OLD.rev + 1 OR NOT EXISTS (SELECT 1 FROM ops o WHERE o.rev = NEW.rev AND o.op = NEW.op AND o.db = NEW.db AND o.run = NEW.run AND o.mode = NEW.mode AND o.sum = NEW.sum AND o.data = NEW.data) THEN RAISE(ABORT, 'D1P:direct') END;
END`,
  `CREATE TRIGGER state_first BEFORE INSERT ON state BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM state) OR NEW.mode <> 'frozen'
    OR NEW.rev <> COALESCE((SELECT MAX(rev) FROM ops), 0)
    OR (NEW.rev = 0 AND (EXISTS (SELECT 1 FROM outbox) OR EXISTS (SELECT 1 FROM tries)))
    -- 每一則通知要跟它最後那一次的送出紀錄逐欄相同，狀態也要配得上。沒領取過的，不能有任何送出欄位。store.js 的 proven 是同一套規則，要一起改
    OR EXISTS (SELECT 1 FROM outbox o WHERE NOT COALESCE(CASE
      WHEN o.extra <> (o.status = 'checked') AND o.status NOT IN ('sending', 'unknown', 'void') THEN 0
      WHEN o.owner IS NULL THEN o.status IN ('wait', 'void') AND o.tries = 0 AND o.extra = 0 AND COALESCE(o.at, o.sentRev, o.q, o.ver, o.okAt, o.unsure) IS NULL
      ELSE EXISTS (SELECT 1 FROM tries t WHERE ${pair('t', 'o')} AND CASE
        WHEN o.status IN ('sent', 'checked') THEN t.run = o.run AND t.result = 'sent' AND t.doneAt IS o.okAt
        WHEN o.okAt IS NOT NULL THEN 0
        WHEN o.status = 'sending' THEN t.run = o.run AND (t.result IS NULL OR o.run <> NEW.run)
        WHEN o.status = 'failed' THEN t.run = o.run AND t.result = 'failed'
        ELSE 1 END) END, 0))
    -- 領取次數（tries）要跟狀態、送出紀錄的筆數對得上。store.js 的 counted 是同一套規則，要一起改
    --   已送、已核對、送出中、沒送到：至少領過一次；還沒送：一定是 0
    --   從來沒作廢過（voidAt 是空的，重排也不會清掉它）：正好等於送出紀錄的筆數
    --   作廢過：重排會歸零、舊紀錄留著，所以只能查範圍。排進來之後（版本比較新）的都要算到，別的輪次的一筆都不能算
    --   補核對只能領一次，領到的那一刻次數就加一，之後不能再排，所以 extra = 1 的至少 1 次（74a-1）
    --   作廢要有時間和原因；不知道、補核對要有疑問的時間
    OR EXISTS (SELECT 1 FROM outbox o WHERE NOT COALESCE(o.tries >= (o.status IN ('sent', 'checked', 'sending', 'failed')) AND o.tries >= o.extra AND (o.status <> 'wait' OR o.tries = 0)
      AND (SELECT o.tries BETWEEN TOTAL(t.rev > o.rev) AND TOTAL(t.run = o.run) AND (o.voidAt IS NOT NULL OR o.tries = COUNT(*)) FROM tries t WHERE t.id = o.id)
      AND (o.voidAt IS NULL) = (o.why IS NULL) AND (o.status <> 'void' OR o.voidAt IS NOT NULL) AND (o.unsure IS NOT NULL OR (o.status <> 'unknown' AND o.extra = 0)), 0))
    OR EXISTS (SELECT 1 FROM tries WHERE id NOT IN (SELECT id FROM outbox))
    -- 確認紀錄要從第一次匯入時的樣子接起，前面不能少
    OR COALESCE((SELECT COALESCE(json_extract(seen, '$[0].was'), fixed) FROM fence), '') <> COALESCE((SELECT json_extract(res, '$.fixed') FROM ops WHERE kind = 'import' ORDER BY rev LIMIT 1), '')
    OR (NEW.rev > 0 AND NOT EXISTS (SELECT 1 FROM ops o WHERE o.rev = NEW.rev AND o.op = NEW.op AND o.db = NEW.db AND o.run = NEW.run AND o.sum = NEW.sum)) THEN RAISE(ABORT, 'D1P:direct') END;
END`,
  `CREATE TRIGGER state_nodel BEFORE DELETE ON state BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  //   status：wait 還沒送、sending 送出中、sent 平台已接受、failed 明確沒送到、unknown 不知道、checked 不知道之後補了一則核對、void 作廢
  //   day = 事件是哪一天的，run = 排進來的那一輪，ver = 送出那一刻的掃描編號，q = 送出那一版合不合格
  //   unsure = 第一次「不知道有沒有送到」的時間，extra = 核對那一則用掉了。兩個都只會變成有，不會變回沒有
  `CREATE TABLE outbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  need TEXT NOT NULL CHECK (json_valid(need)),
  day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  run INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  made INTEGER NOT NULL,
  until INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('wait', 'sending', 'sent', 'failed', 'unknown', 'checked', 'void')),
  tries INTEGER NOT NULL DEFAULT 0,
  at INTEGER,
  owner TEXT,
  sentRev INTEGER,
  q INTEGER,
  ver TEXT,
  okAt INTEGER,
  unsure INTEGER,
  extra INTEGER NOT NULL DEFAULT 0 CHECK (extra IN (0, 1)),
  voidAt INTEGER,
  why TEXT,
  past INTEGER NOT NULL DEFAULT 0 CHECK (past IN (0, 1))
) STRICT, WITHOUT ROWID`,
  `CREATE TABLE fence (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  closed INTEGER NOT NULL CHECK (closed IN (0, 1)),
  closedAt INTEGER,
  fixed TEXT CHECK (fixed IS NULL OR json_valid(fixed)),
  alarm TEXT CHECK (alarm IS NULL OR json_valid(alarm)),
  seen TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(seen) AND json_type(seen) = 'array'),
  CHECK (closed = (closedAt IS NOT NULL))
) STRICT`,
  // 只有全新的資料庫能放第一列，之後不能再放、也不能換掉。重建時帶回來的確認紀錄、分歧要一筆接一筆，跟現場寫入用同一套規則
  `CREATE TRIGGER fence_first BEFORE INSERT ON fence BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM fence) OR EXISTS (SELECT 1 FROM state) THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.fixed IS NOT NULL AND NOT COALESCE(${hashes('NEW.fixed', "'$'")}, 0) THEN RAISE(ABORT, 'D1P:keep')
    WHEN EXISTS (SELECT 1 FROM json_each(NEW.seen) x WHERE NOT ${record('NEW.seen', 'x.fullkey')} OR NOT COALESCE(x.key = 0 OR json_extract(x.value, '$.was') = json_extract(NEW.seen, '$[' || MAX(x.key - 1, 0) || '].now'), 0))
      OR (json_array_length(NEW.seen) > 0 AND json_extract(NEW.seen, '$[#-1].now') IS NOT NEW.fixed) OR (NEW.alarm IS NOT NULL AND NOT (${record('NEW.alarm', "'$'")} AND json_extract(NEW.alarm, '$.was') IS NEW.fixed)) THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  // 每一條都寫成「證明對了才放行」：欄位不見、是空值、型別不對，比較的結果會是空的，一律算不對（COALESCE(…, 0)），不會漏過去
  //   關上就不能再打開。確認過的樣子只有兩種情況能換：第一次匯入，或正在確認一個已經列出來的分歧
  //   分歧：從確認過的樣子變成什麼、哪幾個名稱變過。之後又變，只能更新成新的樣子，變過的名稱不能拿掉
  //   確認：在最後面加恰好一筆，內容就是那個分歧的名稱、原本、現在，再加確認的時間。舊的一個字都不能動，新的樣子就是分歧列的「現在」
  `CREATE TRIGGER fence_guard BEFORE UPDATE ON fence BEGIN
  SELECT CASE WHEN (OLD.closed = 1 AND NEW.closed = 0) OR (OLD.closedAt IS NOT NULL AND NEW.closedAt IS NOT OLD.closedAt) THEN RAISE(ABORT, 'D1P:keep')
    WHEN OLD.alarm IS NOT NULL AND NEW.alarm IS NULL THEN CASE WHEN NOT COALESCE(${record('NEW.seen', "'$[#-1]'")}
      AND json_remove(NEW.seen, '$[#-1]') = json(OLD.seen) AND json_extract(NEW.seen, '$[#-1].at') >= json_extract(OLD.alarm, '$.at')
      AND json_extract(NEW.seen, '$[#-1].list') = json_extract(OLD.alarm, '$.list') AND json_extract(NEW.seen, '$[#-1].was') = json_extract(OLD.alarm, '$.was')
      AND json_extract(NEW.seen, '$[#-1].now') = json_extract(OLD.alarm, '$.now') AND NEW.fixed = json_extract(OLD.alarm, '$.now'), 0) THEN RAISE(ABORT, 'D1P:keep') END
    WHEN NEW.seen IS NOT OLD.seen THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.fixed IS NOT OLD.fixed AND (OLD.fixed IS NOT NULL OR NEW.alarm IS NOT NULL OR NOT EXISTS (SELECT 1 FROM ops WHERE kind = 'import' AND rev = (SELECT MAX(rev) FROM ops) AND json_extract(res, '$.fixed') = NEW.fixed)) THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.alarm IS NOT OLD.alarm AND NOT COALESCE(${record('NEW.alarm', "'$'")} AND json_extract(NEW.alarm, '$.was') = OLD.fixed AND (OLD.alarm IS NOT NULL OR json_extract(NEW.alarm, '$.was') <> json_extract(NEW.alarm, '$.now'))
      AND NOT EXISTS (SELECT 1 FROM json_each(OLD.alarm, '$.list') o WHERE o.value NOT IN (SELECT value FROM json_each(NEW.alarm, '$.list'))), 0) THEN RAISE(ABORT, 'D1P:keep')
  END;
END`,
  `CREATE TRIGGER fence_nodel BEFORE DELETE ON fence BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  `CREATE TABLE pens (
  n INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  hash TEXT NOT NULL,
  at INTEGER NOT NULL,
  doneAt INTEGER,
  got TEXT
) STRICT`,
  //   got = 寫完之後從 KV 讀回來的檢查碼，要跟登記的一樣才能註銷。新的登記不能自帶完成時間，編號和流水號都不能重複
  `CREATE TRIGGER pens_guard BEFORE INSERT ON pens BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM pens WHERE id = NEW.id OR n = NEW.n) THEN RAISE(ABORT, 'D1P:dup')
    WHEN NEW.doneAt IS NOT NULL OR NEW.got IS NOT NULL THEN RAISE(ABORT, 'D1P:keep')
    WHEN NOT EXISTS (SELECT 1 FROM fence WHERE closed = 0) THEN RAISE(ABORT, 'D1P:closed')
    WHEN EXISTS (SELECT 1 FROM pens WHERE name = NEW.name AND doneAt IS NULL) THEN RAISE(ABORT, 'D1P:busy') END;
END`,
  `CREATE TRIGGER pens_keep BEFORE UPDATE ON pens BEGIN
  SELECT CASE WHEN OLD.doneAt IS NOT NULL OR NEW.doneAt IS NULL OR NEW.id <> OLD.id OR NEW.n <> OLD.n OR NEW.name <> OLD.name OR NEW.hash <> OLD.hash OR NEW.at <> OLD.at OR NEW.got IS NOT OLD.hash OR NEW.doneAt < OLD.at THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  `CREATE TRIGGER pens_nodel BEFORE DELETE ON pens BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  `CREATE INDEX outbox_due ON outbox (status, until)`,
  `CREATE TABLE tries (
  owner TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  run INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  extra INTEGER NOT NULL,
  q INTEGER,
  ver TEXT,
  at INTEGER NOT NULL,
  result TEXT CHECK (result IN ('sent', 'failed', 'unknown', 'expired')),
  doneAt INTEGER,
  CHECK ((result IS NULL) = (doneAt IS NULL)),
  CHECK (doneAt IS NULL OR doneAt >= at)
) STRICT, WITHOUT ROWID`,
  // 送出紀錄：由資料庫在領到資格的那一刻自己寫（outbox_claim），所以一定有一則正在送、每一欄都一樣的通知。新增時還沒有結果和完成時間，結果只能補一次，其他欄位不能改（重建歷史時 state 還不存在，照原樣放回來）
  `CREATE TRIGGER tries_guard BEFORE INSERT ON tries BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM tries WHERE owner = NEW.owner) OR (EXISTS (SELECT 1 FROM state) AND (NEW.result IS NOT NULL OR NEW.doneAt IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM outbox o WHERE o.status = 'sending' AND o.run = NEW.run AND ${pair('NEW', 'o')}))) THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  // 先刪掉再放回來，效果跟替換一樣。所以 60 天內的通知和送出紀錄不能刪，只有清理能刪更舊的。通知還在，它的送出紀錄就不能刪
  `CREATE TRIGGER tries_nodel BEFORE DELETE ON tries BEGIN SELECT CASE WHEN OLD.at >= (SELECT at FROM state) - 5184000000 OR EXISTS (SELECT 1 FROM outbox WHERE id = OLD.id) THEN RAISE(ABORT, 'D1P:keep') END; END`,
  `CREATE TRIGGER outbox_nodel BEFORE DELETE ON outbox BEGIN SELECT CASE WHEN OLD.made >= (SELECT at FROM state) - 5184000000 THEN RAISE(ABORT, 'D1P:keep') END; END`,
  `CREATE TRIGGER tries_keep BEFORE UPDATE ON tries BEGIN
  SELECT CASE WHEN OLD.result IS NOT NULL OR NEW.result IS NULL OR NEW.doneAt IS NULL OR NEW.doneAt < OLD.at OR NEW.owner <> OLD.owner OR NEW.id <> OLD.id OR NEW.run <> OLD.run OR NEW.rev <> OLD.rev OR NEW.extra <> OLD.extra OR NEW.q IS NOT OLD.q OR NEW.ver IS NOT OLD.ver OR NEW.at <> OLD.at THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  // 通知只能排在使用中、而且就是現在這一輪、這一版。封鎖中、或事件日期在界線以前的，只能留作廢的紀錄
  `CREATE TRIGGER outbox_guard BEFORE INSERT ON outbox BEGIN
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM outbox WHERE id = NEW.id) THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.past = 1 AND EXISTS (SELECT 1 FROM state) THEN RAISE(ABORT, 'D1P:past')
    WHEN NEW.past = 0 AND NEW.status NOT IN ('wait', 'void') THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.past = 0 AND (NEW.tries <> 0 OR NEW.extra <> 0 OR COALESCE(NEW.at, NEW.owner, NEW.sentRev, NEW.q, NEW.ver, NEW.okAt, NEW.unsure) IS NOT NULL OR (NEW.status = 'wait' AND NEW.voidAt IS NOT NULL) OR (NEW.status = 'void' AND NEW.voidAt IS NOT NEW.made)) THEN RAISE(ABORT, 'D1P:keep')
    WHEN NEW.past = 0 AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND run = NEW.run AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:run')
    WHEN NEW.past = 0 AND NEW.status <> 'void' AND EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:quiet')
    WHEN NEW.past = 0 AND NEW.status = 'void' AND NOT EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:keep')
  END;
END`,
  // 狀態只能照這張表走，沒列到的一律不行。每一種都寫明要有什麼證據
  //   wait、failed 不變          只是重新排（上面查過就是現在這一版）
  //   wait、failed、unknown → sending   領到資格：使用中、沒封鎖、就是這一輪這一版、還沒過期、換了新的 owner、次數剛好加一、不知道的只能送核對
  //   sending、unknown → sent、checked  送出紀錄裡要有同一次、每一欄都一樣、結果是 sent、完成時間相同的那一筆
  //   sending → failed、void（過期）     送出紀錄裡要有同一次、結果是 failed、expired 的那一筆
  //   sending → unknown                 一定記下疑問，之後只補核對；同一次的回應晚到才會變成已送
  //   wait、failed、sending、unknown → void  要有作廢時間和原因；可能送到過的一定記下疑問
  //   void → wait、unknown              重新排，而且比作廢的時間晚；有疑問的只能回 unknown
  `CREATE TRIGGER outbox_moves BEFORE UPDATE ON outbox BEGIN
  SELECT CASE WHEN NOT COALESCE(CASE
    WHEN NEW.status = OLD.status THEN OLD.status IN ('wait', 'failed')
    WHEN NEW.status = 'sending' THEN OLD.status IN ('wait', 'failed', 'unknown') AND NEW.owner IS NOT NULL AND NEW.owner IS NOT OLD.owner AND NEW.at < NEW.until AND NEW.tries = OLD.tries + 1 AND NEW.extra = (OLD.status = 'unknown') AND OLD.extra = 0
      AND EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND quiet = 0 AND bar < NEW.day AND run = NEW.run AND rev = NEW.sentRev)
    WHEN NEW.status IN ('sent', 'checked') THEN OLD.status IN ('sending', 'unknown') AND NEW.extra = (NEW.status = 'checked') AND NEW.run = (SELECT run FROM state)
      AND EXISTS (SELECT 1 FROM tries t WHERE t.run = NEW.run AND ${pair('t', 'NEW')} AND t.result = 'sent' AND t.doneAt = NEW.okAt)
    WHEN NEW.status = 'failed' THEN OLD.status = 'sending' AND NEW.extra = 0 AND EXISTS (SELECT 1 FROM tries t WHERE t.owner = NEW.owner AND t.id = NEW.id AND t.result = 'failed')
    WHEN NEW.status = 'unknown' THEN NEW.unsure IS NOT NULL AND (OLD.status = 'sending' OR (OLD.status = 'void' AND OLD.extra = 0 AND NEW.made > OLD.voidAt))
    WHEN NEW.status = 'void' THEN NEW.voidAt IS NOT NULL AND NEW.why IS NOT NULL AND (OLD.status NOT IN ('sending', 'unknown') OR NEW.unsure IS NOT NULL OR EXISTS (SELECT 1 FROM tries t WHERE t.owner = NEW.owner AND t.id = NEW.id AND t.result = 'expired'))
    WHEN NEW.status = 'wait' THEN OLD.status = 'void' AND OLD.extra = 0 AND NEW.unsure IS NULL AND NEW.made > OLD.voidAt
    ELSE 0 END, 0) THEN RAISE(ABORT, 'D1P:step') END;
  -- 各欄只能在該變的那一步變
  SELECT CASE WHEN (NEW.status <> 'sending' AND (NEW.owner IS NOT OLD.owner OR NEW.at IS NOT OLD.at OR NEW.sentRev IS NOT OLD.sentRev OR NEW.q IS NOT OLD.q OR NEW.ver IS NOT OLD.ver OR NEW.extra <> OLD.extra))
    OR (NEW.status <> 'sending' AND NEW.tries <> CASE WHEN OLD.status = 'void' THEN 0 ELSE OLD.tries END)
    OR (NEW.status NOT IN ('sent', 'checked') AND NEW.okAt IS NOT OLD.okAt)
    OR (OLD.status <> 'void' AND NEW.until <> OLD.until)
    OR (NEW.status <> 'void' AND (NEW.voidAt IS NOT OLD.voidAt OR NEW.why IS NOT OLD.why))
    OR (NEW.unsure IS NOT OLD.unsure AND (OLD.status NOT IN ('sending', 'unknown') OR NEW.unsure IS NOT OLD.at))
    OR (OLD.status <> 'void' AND NEW.status <> OLD.status AND (NEW.run <> OLD.run OR NEW.rev <> OLD.rev OR NEW.made <> OLD.made OR NEW.need <> OLD.need)) THEN RAISE(ABORT, 'D1P:step') END;
END`,
  //   重新排同一則（run、rev、made 有變）跟新增一樣，要就是現在這一輪、這一版，而且沒有封鎖
  `CREATE TRIGGER outbox_steps BEFORE UPDATE ON outbox BEGIN
  SELECT CASE
    WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.day <> OLD.day OR NEW.past <> OLD.past THEN RAISE(ABORT, 'D1P:keep')
    WHEN (NEW.run <> OLD.run OR NEW.rev <> OLD.rev OR NEW.made <> OLD.made OR NEW.need <> OLD.need) AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND run = NEW.run AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:run')
    WHEN (NEW.run <> OLD.run OR NEW.rev <> OLD.rev OR NEW.made <> OLD.made OR NEW.need <> OLD.need) AND EXISTS (SELECT 1 FROM state WHERE quiet = 1 OR NEW.day <= bar) THEN RAISE(ABORT, 'D1P:quiet')
    WHEN OLD.status IN ('sent', 'checked') THEN RAISE(ABORT, 'D1P:done')
    WHEN OLD.status = 'sending' AND NEW.status = 'sending' THEN RAISE(ABORT, 'D1P:busy')
    WHEN OLD.status = 'void' AND NEW.status NOT IN ('wait', 'unknown') THEN RAISE(ABORT, 'D1P:void')
    WHEN (OLD.extra = 1 AND NEW.extra = 0) OR (OLD.unsure IS NOT NULL AND NEW.unsure IS NULL) THEN RAISE(ABORT, 'D1P:doubt')
  END;
END`,
  // 領到資格和送出紀錄是同一件事：資料庫自己寫，不可能只有其中一邊
  `CREATE TRIGGER outbox_claim AFTER UPDATE ON outbox WHEN NEW.status = 'sending' AND OLD.status <> 'sending' BEGIN
  INSERT INTO tries (owner, id, run, rev, extra, q, ver, at) VALUES (NEW.owner, NEW.id, NEW.run, NEW.sentRev, NEW.extra, NEW.q, NEW.ver, NEW.at);
END`,
];
export const NAMES = SCHEMA.map(x => x.match(/^CREATE (?:TABLE|TRIGGER|INDEX) (\w+)/)[1]);
