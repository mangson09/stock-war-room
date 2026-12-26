# D1 防覆蓋儲存：隔離原型

只有假資料。沒有接到正式 Worker、沒有建立任何 Cloudflare 服務、沒有對外連線。不是候選版，不能直接上線。

- `schema.js`：資料表和資料庫自己把關的規則
- `store.js`：讀、寫、送通知、備份、復原、清理
- `move.js`：KV 搬進 D1、退回 KV
- `domain.js`、`lab.js`、`page.js`：測試用的假內容規則、假推播平台、假網頁。正式接線時不會用到
- `check/`：測試

執行（Node 22，Linux）：`npm ci`，然後

- `npm test`：儲存測試、砍程序重開、瀏覽器（瀏覽器那一份另外需要 Playwright 和 Chromium）
- `npm run break`：改壞測試，每一種都要由預期的那一個斷言抓到，測具自己出錯不算
- `npm run usage`：一天的用量
- `OLD=舊版資料夾 node check/repro.js`：第一次複審（60a）的反例，舊版和現在的版本跑同一套步驟，列出前後對照

重要的操作順序（正式接線前還要另外審）：

- 資料庫倒回舊時間點（Time Travel）：先停掉所有寫入和排程 → 倒回 → 立刻做 `hush`（換身分、封鎖通知）→ 對帳 → `open` → 隔天以後才能 `settle` 解除封鎖
- 復原、重建之後，台北當天（含）以前的事件永遠不再送
