# stock-war-room
股市戰情室儀表板（Target Trend 多週期版）

- 網址：https://mangson09.github.io/stock-war-room/
- 顯示加權指數、櫃買指數與監控個股在 **15 分 / 1 小時 / 日線** 的 Target Trend 多空狀態，並依「日線定方向、1 小時找進場、15 分微調」給出進場區、停損、停利、避險與倉位建議
- `tt.js`：Target Trend 計算（與 TradingView「戰情室 Target Trend 多週期通知」同算法）
- `candidates.html`：優質候選頁（成交金額快篩 → Target Trend 掃描 → 一鍵加入戰情室）
- `daytrade.html`＋`dt.js`：當沖・隔日衝頁，把「開盤 25 分鐘 SOP」套在富果即時 5 分 K 上自動判讀（盤前漲幅前 20 名、情緒底色、9:00~10:00 各時段檢查、隔日衝候選、收盤復盤）
- `data.js`：共用的資料抓取與時間工具
- `worker.js`：Cloudflare Worker 資料代理 + Telegram 排程推播 + 富果即時 K 線轉接（選填），設定方式見 [SETUP.md](SETUP.md)

⚠️ 所有價位僅供參考，最終交易決策請自行負責。
