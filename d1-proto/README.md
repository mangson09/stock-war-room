# D1 防覆蓋儲存：隔離原型

只有假資料。沒有接到正式 Worker、沒有建立任何 Cloudflare 服務、沒有對外連線。不是候選版，不能直接上線。

- `schema.js`：資料表和資料庫自己把關的規則
- `store.js`：讀、寫、送通知、備份、復原、清理
- `move.js`：KV 搬進 D1、退回 KV
- `domain.js`、`lab.js`、`page.js`：測試用的假內容規則、假推播平台、假網頁。正式接線時不會用到
- `check/`：測試

執行（Node 22，Linux）：`npm ci`，然後

- `npm test`：儲存測試、砍程序重開、瀏覽器（瀏覽器那一份另外需要 Playwright 和 Chromium）
- `npm run break`：改壞測試，每一種都要被抓到
- `npm run usage`：一天的用量
