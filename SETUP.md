# 戰情室 Target Trend 面板：資料代理設定（約 10 分鐘，免費）

## 為什麼要做這一步

面板需要兩種資料：

| 資料 | 來源 | 用途 |
|---|---|---|
| 15 分、1 小時、日線 K 線 | Yahoo Finance | 計算 Target Trend 多空與目標價（上市股約延遲 20 分鐘） |
| 即時成交價 | 證交所「基本市況報導」 | 把最新價格補進最後一根 K 棒，讓判斷接近即時 |

這兩個網站都**不允許其他網頁直接讀取**（技術上叫 CORS 限制）。所以要請 Cloudflare 的免費小程式（Worker）幫忙「轉一手」。
沒設定時面板會用預設的 Worker。2026-12-24 起不再使用別人的公用代理，也只接受自己帳號底下的 Worker 網址（要換帳號時，改 `war.js` 的 `MY_WORKER`）。

Cloudflare Workers 免費方案每天可以用 10 萬次。面板盤中每 10 秒更新即時價、每 30 秒重抓 K 線，開一整天大約用 2～3 萬次，還在額度內（同時開兩台裝置也夠）。

## 第 1 步：註冊 Cloudflare（約 3 分鐘）

1. 打開 https://dash.cloudflare.com/sign-up
2. 輸入 Email 和密碼註冊，到信箱點驗證信
3. 登入後會看到 Cloudflare 的主控台（左邊有一排選單）

## 第 2 步：建立 Worker（約 5 分鐘）

1. 左邊選單點「**Workers & Pages**」（中文介面可能叫「Workers 和 Pages」）
2. 點藍色按鈕「**Create**」（建立）→ 選「**Create Worker**」（或「Start with Hello World!」）
3. 名稱改成 `stock-proxy`，按「**Deploy**」（部署）
4. 部署好之後，點「**Edit code**」（編輯程式碼）
5. 左邊會看到一個 `worker.js` 檔案，右邊是程式碼。把右邊的程式碼**全部刪掉**
6. 打開這個專案裡的 [`worker.js`](worker.js)，**整段複製**貼上去
7. 按右上角「**Deploy**」（部署）

**你應該會看到**：畫面上方有一個網址，長得像 `https://stock-proxy.你的帳號.workers.dev`。
把它貼到瀏覽器打開，畫面出現「**戰情室代理運作中 ✅**」就代表成功了。

## 第 3 步：把網址貼到面板（約 1 分鐘）

1. 打開戰情室面板 https://mangson09.github.io/stock-war-room/
2. 按右上角「**⚙ 資料設定**」
3. 把剛才的 Worker 網址貼進輸入框，按「**儲存**」
4. 出現「✅ 連線成功」就完成了

這個設定會存在**這台裝置的瀏覽器**裡。手機也要用的話，在手機上再做一次第 3 步。
（以前可以用 `?proxy=` 的連結設定，別人給的連結也能改掉網址、把密碼騙走，所以 2026-12-24 起拿掉了。）

## 更新 Worker

「優質候選」需要讀取證交所和櫃買中心的每日成交資料，所以 Worker 的允許清單多了兩個網站。
如果你的 Worker 是在這之前建立的：回到 Cloudflare → Workers & Pages → stock-proxy → **Edit code**，
把程式碼換成最新的 [`worker.js`](worker.js)，再按 **Deploy** 就好。

## Telegram 推播設定（不用開網頁也會通知，約 15 分鐘）

新版 `worker.js` 多了「排程推播」：Cloudflare 每分鐘自動叫醒 Worker 一次，用 Target Trend 檢查監控股，
出現下面的狀況就推到你的 Telegram（同一個訊號只會發一次）：

| 通知 | 什麼時候 |
|---|---|
| 🟢 翻多進場訊號 | 1 小時 K 收盤翻多，而且日線偏多 |
| 🟠 反彈減碼點 | 1 小時 K 收盤翻多，但日線還是空的（持股減碼一半的時機） |
| 🟤 1 小時翻空・短線出場 | 1 小時 K 收盤翻空 |
| 🔴 日線翻空・出場訊號 | 14:00 後確認今天日 K 收盤翻空（持股全部出場） |
| 🟢 日線翻多 | 14:00 後確認今天日 K 收盤翻多 |
| 🟠 碰到減碼價 | 盤中即時價碰到 1 小時翻多價（每檔每天最多一次） |
| 🟠 進入週線減碼區 | 盤中即時價進入你設定的週線壓力區（選填，每天最多一次） |
| 🔴 盤中跌破日線出場價 | 盤中即時價跌破日線翻空門檻（提醒，以收盤為準） |
| 🟤 盤中跌破 1 小時翻空價 | 1 小時偏多時，盤中即時價跌破 1 小時翻空門檻（每檔每天最多一次） |
| 🎯 到達目標 T1／T2／T3 | 最新的 1 小時或日線多方訊號，盤中即時價到達 Target Trend 目標價（每個目標只通知一次） |
| 🔴/🟢 大盤日線翻空／翻多 | 加權、櫃買指數日 K 收盤翻轉（附避險建議） |

因為 Yahoo 的上市股 K 線延遲約 20 分鐘，1 小時 K 的訊號會在那根 K 收完後約 25～30 分鐘送出；
「碰到減碼價」「跌破出場價」用證交所即時價，會比較快。

需要在 Cloudflare 設定 5 樣東西，**Bot Token 只放在 Cloudflare 的「機密」欄位，不要貼到聊天或 GitHub**：

1. **KV 儲存空間**（Worker 用來記住哪些訊息已經發過）：Storage & Databases → KV → Create，名稱 `war-room-state`
2. **綁定 KV**：stock-proxy → Settings → Bindings → Add → KV namespace，變數名稱填 `KV`，選 `war-room-state`
3. **BOT_TOKEN**（機密）：stock-proxy → Settings → Variables and Secrets → Add，類型選 **Secret**，名稱 `BOT_TOKEN`，值是 @stockswarroom_bot 的 Token
4. **CHAT_ID**：同一個地方再 Add，類型 Text，名稱 `CHAT_ID`，值是你的 Telegram Chat ID
5. **排程**：stock-proxy → Settings → Trigger Events（或 Triggers）→ Add → Cron Triggers，填 `* * * * *`（每分鐘）
6. 把 Worker 程式碼換成最新的 [`worker.js`](worker.js)，按 Deploy

**處理帳監控名單**：名單是私人資料，不寫在公開的程式碼，改放 Cloudflare。沒設定的話，處理帳的個股不會有人盯（Telegram 平日早上會提醒你）。
1. Cloudflare → stock-proxy → Settings → Variables and Secrets → Add，類型選 **Text**，名稱 `WATCH_LIST`
2. 值照「代號 名稱 上市或上櫃」填，每檔用逗號隔開，例如 `9999 範例甲 上市,9998 範例乙 上櫃`（假的，換成你自己的），按 Deploy
3. 打開處理帳頁，看到每一檔都在、上面沒有 ⚠️ 就成功了
賣光一檔或新增一檔，改這個變數就好，不用改程式。**不要貼到聊天或 GitHub**。每日備份不包含這份名單，自己電腦留一份。

**選填**：週線減碼區。再加一個 Text 變數 `ZONES`，格式是「代號:下緣-上緣」用逗號隔開，例如
`9999:155-165,9998:200-205`（假的代號，換成你自己的）

**測試**：打開波段帳頁 → 右上角「⚙ 設定」→ 按「送一則測試訊息」，Telegram 會收到「✅ 戰情室推播連線成功」。

**確認線上是哪一版**：瀏覽器打開 `https://你的worker網址/version`，會看到像 `{"ver":"2026-12-24-b1"}` 的文字。
跟 `worker.js` 最前面的 `VERSION` 一樣，就是部署成功。

**免費額度**：Cloudflare 免費方案每次執行有 10 毫秒運算上限，所以每分鐘只抓 2 份 K 線分批算。
如果 Worker 的 Logs 出現「Exceeded CPU」，加一個 Text 變數 `BUDGET` 值填 `1`。

## 總資金（CAPITAL）

Cloudflare → stock-proxy → **Settings → Variables and Secrets**，Type 選 **Secret**，名稱 `CAPITAL`，值填總資金（只填數字）。
解除「不開新倉」之後，波段帳的 Telegram 收盤名單會用它算零股股數；現在不會用到。一定要選 Secret，金額才不會出現在程式碼、GitHub 或公開網頁上。
（舊版的「1 小時翻多買進下單票」和盤勢燈號推播已經拿掉，改由波段帳處理；`RISK_PCT`、`MAX_POS_PCT` 不再使用。）

## 波段帳（高報酬版）設定（約 10 分鐘）

波段帳的名單每天由 GitHub 自動掃描，持倉存在你的 Worker 裡，用一組密碼（WAR_KEY）保護。三個地方要填同一組密碼。

**密碼怎麼取**：20 個字以上、英文大小寫加數字，例如用密碼管理器產生。不要用生日或常用密碼，也不要貼在對話裡。

1. **更新 Worker 程式**：Cloudflare → Workers & Pages → `stock-proxy` → **Edit code**，把 [worker.js](worker.js) 的內容全部貼上，按 **Deploy**。
2. **Worker 加密碼**：同一個 Worker → **Settings** → **Variables and Secrets** → **+ Add** → Type 選 **Secret**，Name 填 `WAR_KEY`，Value 填你的密碼 → **Deploy**。
   - 選填：再加一個 Text 變數 `SWING_RISK`，填每筆風險 %（預設 0.5）。總資金沿用之前設定的 `CAPITAL`。
3. **GitHub 加密碼**：打開 https://github.com/mangson09/stock-war-room/settings/secrets/actions → **New repository secret** → Name 填 `WAR_KEY`，Secret 填同一組密碼 → **Add secret**。
4. **瀏覽器輸入密碼**：打開戰情室的「📈 波段帳」→ 右上角 **⚙ 設定** → 填密碼和總資金 → **儲存**。每台裝置（電腦、手機）各輸入一次。
5. **測試**：GitHub → **Actions** → **波段收盤掃描** → **Run workflow**。大約 1 分鐘後，Telegram 會收到「波段帳・收盤名單」，波段帳頁也會出現名單。

之後每個交易日 14:45 左右會自動掃描，15:10、15:50 各有一次備援（已經送過就不重跑）。盤中的停損提醒由 Worker 每分鐘檢查。

### 名單沒準時到的保險（選填，約 5 分鐘）

GitHub 的排程有時會晚好幾個小時。Worker 15:20 還沒收到當天名單時：
- **沒設定 GH_TOKEN**：Telegram 推播提醒你，附上手動 Run workflow 的連結。
- **有設定 GH_TOKEN**：Worker 直接請 GitHub 立刻補跑，約 3 分鐘後名單送到。

總經雷達同樣處理：08:15 還沒有盤前雷達、22:15 還沒有盤後雷達，就補跑或提醒。

設定 GH_TOKEN：
1. 打開 https://github.com/settings/personal-access-tokens/new（Fine-grained token）。
2. Token name 填 `war-room-worker`；Expiration 選 1 年；Repository access 選 **Only select repositories** → 選 `stock-war-room`。
3. Permissions → Repository permissions → **Actions** 選 **Read and write**（其他都不用動）→ **Generate token**，複製那串字（只會顯示一次，不要貼在對話裡）。
4. Cloudflare → `stock-proxy` → **Settings** → **Variables and Secrets** → **+ Add** → Type 選 **Secret**，Name 填 `GH_TOKEN`，Value 貼上 → **Deploy**。

## 處理帳掛單價推播（不用另外設定）

更新 Worker 程式後就能用：打開「📦 處理帳」頁 →「📌 掛單價推播」→ 貼上當天的掛單表 → **存到 Worker**（要先在波段帳頁輸入過戰情室密碼）。
盤中碰到第一批、第二批、停損價會推播；停損看 1 小時收盤的，每個整點收完會再確認；13:32 送一則收盤對照。表超過 4 天沒更新就停止推播。

## 富果即時 K 線（選填，讓上市股 15 分、1 小時 K 不延遲）

Yahoo 的上市股 K 線延遲約 20 分鐘。設定富果（Fugle）免費 API Key 之後：
- 面板上個股「今天」的 15 分、1 小時 K 改用富果即時資料，歷史 K 線仍用 Yahoo
- Telegram 推播的 1 小時訊號，從「收盤後約 25～30 分鐘」提早到「收盤後 1～3 分鐘」

富果免費方案每分鐘可以呼叫 60 次。Worker 會把同一份資料快取 20 秒，一般使用不會超過。

1. 到 https://developer.fugle.tw 登入（沒有帳號就先註冊），申請「行情 API」的 API Key
2. Cloudflare → stock-proxy → Settings → Variables and Secrets → Add：類型 **Secret**，名稱 `FUGLE_KEY`，值貼上 API Key，按 Deploy
3. 把 Worker 程式碼換成最新的 [`worker.js`](worker.js)，按 Deploy
4. 打開面板，最上方的資料說明出現「✅ 富果即時」就成功了

API Key 只放在 Cloudflare 的機密欄位，**不要貼到聊天或 GitHub**。
富果的資料只限自己使用，Worker 也只允許你的戰情室網頁讀取；不要把裝了 Worker 網址的面板分享給別人用。
沒設定或富果暫時連不上時，面板和推播會自動退回 Yahoo。

## 常見問題

- **出現「不允許的網站」**：代表 Worker 有在運作，但網址不在允許清單裡。正常使用不會出現。
- **即時價顯示 ❌**：證交所偶爾會擋 Cloudflare 的連線，這時面板會自動改用 Yahoo 的延遲價格，K 線判斷仍然可以用。
- **15 分線出現「K 線不足」**：Target Trend 需要約 400 根 K 棒才算得出來，剛上市或資料太少的股票會這樣。

*免責聲明：面板上的多空標記與價位只是技術面參考，最後的交易決定和風險都由你自己負責。*

## 操作限制、送 Claude 分析、備份（2026-12-24 第一批修正）

**不開新倉、不加碼**：這是預設值，不用設定。網頁和 Telegram 都不會出現買進名單、買進價和股數。
只有你決定解除時，才在 Cloudflare 加一個 Text 變數 `NEW_BUYS`，值填 `解除限制`。

**送 Claude 分析（選填）**：Make.com 的接收網址和 Google 試算表網址以前寫在公開網頁裡，現在改放 Cloudflare。沒設定時，這個功能就是停用。
還要用的話：
1. 到 Make.com 把原本的 Webhook 刪掉，建一個新的（舊網址已經公開過，不能再用）。
2. Cloudflare → stock-proxy → Settings → Variables and Secrets，Type 選 **Secret**，加 `MAKE_URL`（新的接收網址）和 `SHEET_URL`（試算表的讀取網址）。
這些網址不要貼到對話、GitHub 或任何公開的地方。

**備份**：Worker 每天 18:00 自動存一份持倉、交易紀錄和掛單表（留 40 天）。
建議每週到波段帳頁 → ⚙ 設定 → 「下載備份到這台電腦」存一份。檔案裡有持股和成本，只放在自己的電腦。
   - 讀不完整、或裡面有一筆內容不合格，就不會存，18:09 以前每分鐘再試。每一份的名稱都不同（`bk:日期-時分-亂碼`），不會蓋掉先前的。偶爾同一天多一份是正常的。結果看波段帳頁 → ⚙ 設定，會寫最近一次成功是哪一天。
   - **備份說讀不到**：先等 1 分鐘再試。一直這樣，就到 Cloudflare 的 KV 看有沒有 `swing`（持倉）和 `orders`（掛單表）這兩項，只看、不要改。
     - 有這一項：資料還在，只是暫時讀不到，或內容壞了。**不要去存空白的表，會把真的蓋掉。**
     - 真的沒有這一項，而且以前用過：先停下來，不要自己建立，回來問。
     - 真的沒有這一項，而且確定是第一次使用：照下面「第一次建立」。
   - **內容不合格**：畫面會寫是哪一種問題（例如少了買進價）。資料沒有被改，但在修好之前不能存檔，也不會有新的備份。掛單表：到處理帳頁重新貼一份正確的，按「存到 Worker」。持倉：不要刪、不要自己改，把畫面上的那句說明拿回來問（不用貼持倉內容）。

**第一次建立**（只有全新安裝才做，一輩子一次。程式讀不到資料時，不會自己當成第一次使用）：
1. 選非盤中時間，先加 **Text** 變數 `MAINT`，值填 `維護中`，按 Deploy，等 2 分鐘。
2. 到 Cloudflare 的 KV 看清單。**沒有** `swing`、`orders`，也**沒有**任何 `bk:` 開頭的備份，自己的電腦也沒有以前下載的備份，才算第一次。有任何一個，就停下來回來問。
3. 新增一筆：名稱 `swing`，內容 `{"positions":[],"closed":[]}`
4. 再新增一筆：名稱 `orders`，內容 `{"date":"2026-01-01","rows":[]}`（日期照抄就好）
5. 等 2 分鐘，到波段帳頁 → ⚙ 設定 → 「下載備份到這台電腦」。看到「持倉 0 筆、交易紀錄 0 筆、掛單表 0 檔」就成功了，再刪掉 `MAINT`。
注意：Cloudflare 新增同名的一筆會直接蓋掉原本的，所以第 2 步一定要先看。

**備份檔怎麼用**：波段帳頁 → ⚙ 設定 → 「選備份檔來檢查」，會列出備份跟現在差在哪裡。這一版只能看，不能用備份寫回資料，也不要自己把備份貼進 Cloudflare。

**持倉或掛單表壞掉、不見了，怎麼重新輸入**（選非盤中時間）：
1. 先開券商 App。備份是舊的，持股、股數和委託以券商為準。
2. 選最近的一份備份檔來檢查，看差在哪裡。
3. 頁面還打得開：到波段帳頁「補登以前已經成交的持倉」一檔一檔輸入。掛單表到處理帳頁重新貼上，再按「存到 Worker」。
4. 頁面顯示讀取錯誤（存的內容壞掉）：先加 **Text** 變數 `MAINT`，值填 `維護中`，按 Deploy，等 2 分鐘。到 Cloudflare 的 KV 把壞掉的那一項（`swing` 或 `orders`）的內容整段複製，存成檔案留著。確定檔案存好、裡面有完整內容之後，才把那一項的內容換成「第一次建立」第 3 或第 4 步的那一行（只換壞掉的那一項）。然後刪掉 `MAINT` 再 Deploy，`/version` 變成「正常」之後，回到第 3 步。
5. 重新輸入的持倉要等下一次收盤掃描，才會算出停損線。這段時間請自己照券商 App 看。
   - 已賣出的交易紀錄不能重新輸入，只能從備份檔裡查。
   - 忘記刪 `MAINT` 的話，平日早上會收到「今天沒有自動提醒」。

**上線前一定要先看的事**（Manson 核准上線之後、恢復提醒之前，由 Manson 自己看，只看不改）：
1. 選非盤中時間，先加 **Text** 變數 `MAINT`，值填 `維護中`，再貼新版 `worker.js`。`/version` 要顯示「維護中」。
2. 到 Cloudflare 的 KV 看清單。**不能有** `rescue`、`rescueBase`。`safeMode` 可以有，但打開後裡面不能有 `"why":"rescue"`。
3. 也要確定以前從來沒有把「可以用備份寫回資料」的草稿貼到線上。
4. 到波段帳頁 → ⚙ 設定 → 「下載備份到這台電腦」，要能成功，筆數也要跟券商 App 和掛單表對得起來。再用「選備份檔來檢查」選剛下載的那份，要說一致。做不到，就代表讀不到或內容不合格，先不要恢復。
5. 四項都確定，才繼續刪 `MAINT`。**只要有一項不確定，或看到舊紀錄，就停在這裡**：不要刪 `MAINT`、不要刪那些紀錄，先回來問。
   - 為什麼：如果只剩一份舊紀錄、排程又還沒跑過，剛好讀到空的那一次，系統會誤收一筆修改。這個情況程式沒有完全擋住，所以要先用眼睛確認沒有舊紀錄。

**有救回紀錄卡住**：這一版不會產生救回紀錄，正常不會看到。如果 `/version` 或 Telegram 說發現以前留下的救回紀錄：先加 `MAINT`，用券商 App 逐檔核對持股、股數、停損和委託，再看波段帳頁和處理帳頁對不對。都確認正確，才到 KV 把 `rescue`、`rescueBase`、`safeMode` 刪掉。**`MAINT` 先不要刪，再等 3 分鐘**，看到 KV 裡又自己長出 `safeMode`（這是一般的停用記號，這次不要刪），再刪 `MAINT`。這樣系統才會先把舊提醒清乾淨再恢復。2 分鐘後還鎖著，就再檢查一次 `rescue` 和 `rescueBase` 有沒有刪乾淨。
   - 平日整天沒有行情時，系統不能確定是不是休市。國定假日可能會收到幾則待核，寫著「也可能是休市」。每一則會寫明是哪一本、缺什麼。確定是休市就不用理。

**新版上線後出問題，怎麼退回**：不要貼回以前的 Worker 版本（舊版會重新推播買進名單和舊的停損文字）。
請把 [`worker-safe.js`](worker-safe.js) 的內容全部貼到 Cloudflare 的 stock-proxy，按 Deploy。
它會停掉所有自動提醒、維持不開新倉，資料只能看和下載備份，平日 08:45 和 13:20 會提醒你「自動提醒停用中，請自己核對」。網頁不用一起退回。
貼好後打開 Worker 網址加 `/version`，看到「停用中，記號已寫好」才算停用完成。
修好之後，再貼回新的 `worker.js`（離看到「記號已寫好」至少 2 分鐘）。`/version` 先顯示「恢復中」，一兩分鐘後變成「正常」。
停用之前沒送成功的提醒會作廢，停用期間的價格不補發，會收到一則「已恢復自動提醒」，請當下核對一次持股和委託。
