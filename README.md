# stock-war-room
股市戰情室儀表板（Target Trend 多週期版）

- 網址：https://mangson09.github.io/stock-war-room/
- 舊版主面板已改名為 `holdings.html`（處理帳）。它顯示加權指數、櫃買指數與舊持股在 **15 分 / 1 小時 / 日線** 的 Target Trend 多空狀態，並依「日線定方向、1 小時找進場、15 分微調」給出進場區、停損、停利、避險與倉位建議
- `tt.js`：Target Trend 計算（與 TradingView「戰情室 Target Trend 多週期通知」同算法）
- `index.html`：今日戰情（大盤能不能買、今天要做的事、每天流程、處理帳日線狀態）
- `swing.html`：波段帳・高報酬版（持倉與移動停利、交易紀錄、只供觀察的名單、備份與比對；目前不開新倉）
- `holdings.html`：處理帳（舊持股 9 檔的 15 分／1 小時／日線 Target Trend，只看減碼與出場）
- `swing/scan.js`＋`.github/workflows/swing-scan.yml`：每個交易日 14:45 的波段收盤掃描（結果送到 Worker）
- `picks.html`＋`picks/`＋`.github/workflows/daily-picks.yml`：每日前三名。跟 8:30 盤前掃描同條件＋有大人，選三檔、追蹤 5 個交易日算勝率；當天漲停的另外存檔、頁面不顯示（紙上追蹤，紀錄存在 `picks-data` 分支，同時放一份 `picks/latest.json` 給網頁讀）
- `breakout.html`＋`breakout/`＋`.github/workflows/breakout.yml`：突破拉回單（紙上記帳）。收盤創一年新高＋量 2 倍、大盤在 200 日均線上才開單，一行寫死買價、下車價、目標價和有效日，自動記輸贏（紀錄存在 `breakout-data` 分支，同時放一份 `breakout/latest.json` 給網頁讀）；不下單、不推播、不碰 Worker
- `war.js`／`war.css`：新版頁面共用的選單、密碼、股數計算和樣式
- `daytrade.html`＋`dt.js`：當沖・隔日衝頁，把「開盤 25 分鐘 SOP」套在富果即時 5 分 K 上自動判讀（盤前漲幅前 20 名、情緒底色、9:00~10:00 各時段檢查、隔日衝候選、收盤復盤）
- `data.js`：共用的資料抓取與時間工具
- `worker.js`：Cloudflare Worker 資料代理 + Telegram 排程推播 + 富果即時 K 線轉接（選填），設定方式見 [SETUP.md](SETUP.md)

⚠️ 所有價位僅供參考，最終交易決策請自行負責。
