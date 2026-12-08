# 戰情室 Target Trend 面板：資料代理設定（約 10 分鐘，免費）

## 為什麼要做這一步

面板需要兩種資料：

| 資料 | 來源 | 用途 |
|---|---|---|
| 15 分、1 小時、日線 K 線 | Yahoo Finance | 計算 Target Trend 多空與目標價（上市股約延遲 20 分鐘） |
| 即時成交價 | 證交所「基本市況報導」 | 把最新價格補進最後一根 K 棒，讓判斷接近即時 |

這兩個網站都**不允許其他網頁直接讀取**（技術上叫 CORS 限制）。所以要請 Cloudflare 的免費小程式（Worker）幫忙「轉一手」。
沒設定時面板會先用公用代理，但公用代理常常很慢或連不上，建議花 10 分鐘建一個自己的。

Cloudflare Workers 免費方案每天可以用 10 萬次，面板盤中每 30 秒更新一次，一天大約用 1,500 次，綽綽有餘。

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

這個設定會存在**這台裝置的瀏覽器**裡。手機也要用的話，在手機上再做一次第 3 步，
或直接打開這個網址（把後面換成你的 Worker 網址）：

```
https://mangson09.github.io/stock-war-room/?proxy=https://stock-proxy.你的帳號.workers.dev
```

## 更新 Worker（新增「優質候選」頁之後）

「優質候選」需要讀取證交所和櫃買中心的每日成交資料，所以 Worker 的允許清單多了兩個網站。
如果你的 Worker 是在這之前建立的：回到 Cloudflare → Workers & Pages → stock-proxy → **Edit code**，
把程式碼換成最新的 [`worker.js`](worker.js)，再按 **Deploy** 就好。

## 常見問題

- **出現「不允許的網站」**：代表 Worker 有在運作，但網址不在允許清單裡。正常使用不會出現。
- **即時價顯示 ❌**：證交所偶爾會擋 Cloudflare 的連線，這時面板會自動改用 Yahoo 的延遲價格，K 線判斷仍然可以用。
- **15 分線出現「K 線不足」**：Target Trend 需要約 400 根 K 棒才算得出來，剛上市或資料太少的股票會這樣。

*免責聲明：面板上的多空標記與價位只是技術面參考，最後的交易決定和風險都由你自己負責。*
