// D1 隔離原型：資料表和「資料庫自己把關」的規則。只給假資料用，沒有接到正式 Worker
//
//   state   只有一列，就是「現在」：版本號 rev、最後一個動作 op、狀態 mode、內容 data
//   ops     每次修改一列，只增加不刪除。改 state 只有一條路：新增一列 ops，觸發器會把內容帶進 state
//   outbox  要送的通知，一件事一列
//   tries   每一次真的送出去的紀錄
//
//   為什麼用觸發器（資料庫裡自動執行的規則）：檢查和寫入在同一筆交易裡，中間插不進別的寫入；
//   而且程式哪裡忘了檢查，資料庫還是會擋。RAISE(ABORT) 會讓整組指令全部退回
//   mode：live 使用中、frozen 停用（搬資料、復原時）、retired 已經退回 KV，這裡不能再用
export const SCHEMA = [
  `CREATE TABLE state (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  rev INTEGER NOT NULL CHECK (rev >= 0),
  op TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'frozen', 'retired')),
  data TEXT NOT NULL CHECK (json_valid(data)),
  sum TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT`,
  `CREATE TABLE ops (
  rev INTEGER PRIMARY KEY,
  op TEXT NOT NULL UNIQUE,
  base INTEGER NOT NULL,
  baseOp TEXT NOT NULL,
  kind TEXT NOT NULL,
  ask TEXT NOT NULL,
  res TEXT NOT NULL CHECK (json_valid(res)),
  mode TEXT NOT NULL,
  data TEXT,
  sum TEXT NOT NULL,
  at INTEGER NOT NULL,
  past INTEGER NOT NULL DEFAULT 0 CHECK (past IN (0, 1)),
  CHECK (rev = base + 1)
) STRICT`,
  // 新動作：單例存在、看到的版本就是現在的版本（號碼和動作編號都要一樣）、動作沒用過、現在的狀態准許
  //   past = 1 只有「在全新的資料庫裡重建歷史」能用，而且只能在 state 還沒有的時候
  `CREATE TRIGGER ops_guard BEFORE INSERT ON ops BEGIN
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM ops WHERE op = NEW.op) THEN RAISE(ABORT, 'D1P:dup')
    WHEN NOT EXISTS (SELECT 1 FROM state) AND NEW.past = 0 THEN RAISE(ABORT, 'D1P:none')
    WHEN EXISTS (SELECT 1 FROM state) AND NEW.past = 1 THEN RAISE(ABORT, 'D1P:past')
  END;
  SELECT CASE
    WHEN s.rev <> NEW.base OR s.op <> NEW.baseOp THEN RAISE(ABORT, 'D1P:stale')
    WHEN s.mode = 'live' AND NEW.kind IN ('import', 'restore', 'open', 'retire') THEN RAISE(ABORT, 'D1P:mode')
    WHEN s.mode = 'frozen' AND NEW.kind NOT IN ('import', 'restore', 'open', 'retire') THEN RAISE(ABORT, 'D1P:frozen')
    WHEN s.mode = 'retired' AND NEW.kind <> 'import' THEN RAISE(ABORT, 'D1P:frozen')
    WHEN NEW.mode <> CASE WHEN NEW.kind IN ('freeze', 'import', 'restore') THEN 'frozen' WHEN NEW.kind = 'retire' THEN 'retired' ELSE 'live' END THEN RAISE(ABORT, 'D1P:mode')
    WHEN NEW.kind IN ('freeze', 'open', 'retire') AND (NEW.data IS NOT s.data OR NEW.sum <> s.sum) THEN RAISE(ABORT, 'D1P:data')
  END FROM state s WHERE NEW.past = 0;
END`,
  `CREATE TRIGGER ops_apply AFTER INSERT ON ops WHEN NEW.past = 0 BEGIN
  UPDATE state SET rev = NEW.rev, op = NEW.op, mode = NEW.mode, data = NEW.data, sum = NEW.sum, at = NEW.at;
END`,
  // 舊版本的內容可以清掉（省空間），其他欄位永遠不能改，也不能刪
  `CREATE TRIGGER ops_keep BEFORE UPDATE ON ops BEGIN
  SELECT CASE WHEN NEW.data IS NOT NULL OR NEW.rev >= (SELECT rev FROM state)
    OR NEW.rev <> OLD.rev OR NEW.op <> OLD.op OR NEW.base <> OLD.base OR NEW.baseOp <> OLD.baseOp OR NEW.kind <> OLD.kind OR NEW.ask <> OLD.ask
    OR NEW.res <> OLD.res OR NEW.mode <> OLD.mode OR NEW.sum <> OLD.sum OR NEW.at <> OLD.at OR NEW.past <> OLD.past THEN RAISE(ABORT, 'D1P:keep') END;
END`,
  `CREATE TRIGGER ops_nodel BEFORE DELETE ON ops BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  // state 不能直接改：一定要有剛剛那一列 ops，而且一字不差
  `CREATE TRIGGER state_guard BEFORE UPDATE ON state BEGIN
  SELECT CASE WHEN NEW.rev <> OLD.rev + 1 OR NOT EXISTS (SELECT 1 FROM ops o WHERE o.rev = NEW.rev AND o.op = NEW.op AND o.mode = NEW.mode AND o.sum = NEW.sum AND o.data = NEW.data) THEN RAISE(ABORT, 'D1P:direct') END;
END`,
  `CREATE TRIGGER state_first BEFORE INSERT ON state BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM state) OR NEW.mode <> 'frozen'
    OR NEW.rev <> COALESCE((SELECT MAX(rev) FROM ops), 0)
    OR (NEW.rev > 0 AND NOT EXISTS (SELECT 1 FROM ops o WHERE o.rev = NEW.rev AND o.op = NEW.op AND o.sum = NEW.sum)) THEN RAISE(ABORT, 'D1P:direct') END;
END`,
  `CREATE TRIGGER state_nodel BEFORE DELETE ON state BEGIN SELECT RAISE(ABORT, 'D1P:keep'); END`,
  //   status：wait 還沒送、sending 送出中、sent 平台已接受、failed 明確沒送到、unknown 不知道、checked 不知道之後補了一則核對、void 作廢
  //   unsure = 第一次「不知道有沒有送到」的時間，extra = 核對那一則用掉了。兩個都只會變成有，不會變回沒有
  `CREATE TABLE outbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  need TEXT NOT NULL CHECK (json_valid(need)),
  rev INTEGER NOT NULL,
  made INTEGER NOT NULL,
  until INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('wait', 'sending', 'sent', 'failed', 'unknown', 'checked', 'void')),
  tries INTEGER NOT NULL DEFAULT 0,
  at INTEGER,
  owner TEXT,
  sentRev INTEGER,
  q INTEGER,
  okAt INTEGER,
  unsure INTEGER,
  extra INTEGER NOT NULL DEFAULT 0 CHECK (extra IN (0, 1)),
  voidAt INTEGER,
  why TEXT,
  past INTEGER NOT NULL DEFAULT 0
) STRICT`,
  `CREATE INDEX outbox_due ON outbox (status, until)`,
  `CREATE TABLE tries (
  owner TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  extra INTEGER NOT NULL,
  at INTEGER NOT NULL,
  result TEXT,
  doneAt INTEGER
) STRICT`,
  // 通知只能排在使用中、而且就是現在這一版
  `CREATE TRIGGER outbox_guard BEFORE INSERT ON outbox BEGIN
  SELECT CASE
    WHEN NEW.past = 1 AND EXISTS (SELECT 1 FROM state) THEN RAISE(ABORT, 'D1P:past')
    WHEN NEW.past = 0 AND NOT EXISTS (SELECT 1 FROM state WHERE mode = 'live' AND rev = NEW.rev) THEN RAISE(ABORT, 'D1P:stale')
  END;
END`,
  `CREATE TRIGGER outbox_steps BEFORE UPDATE ON outbox BEGIN
  SELECT CASE
    WHEN OLD.status IN ('sent', 'checked') THEN RAISE(ABORT, 'D1P:done')
    WHEN OLD.status = 'sending' AND NEW.status = 'sending' THEN RAISE(ABORT, 'D1P:busy')
    WHEN (OLD.extra = 1 AND NEW.extra = 0) OR (OLD.unsure IS NOT NULL AND NEW.unsure IS NULL) THEN RAISE(ABORT, 'D1P:doubt')
  END;
END`,
];
export const NAMES = SCHEMA.map(x => x.match(/^CREATE (?:TABLE|TRIGGER|INDEX) (\w+)/)[1]);
