# 台股圖形掃描

改自 [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill)（MIT 授權，原作者 Jake Schincariol，授權全文在 LICENSE）的 `trader-scanner`。只讀公開行情，不接券商、不下單、不推播、不用密碼，也不影響戰情室網站。

## 怎麼跑

證交所、櫃買和 Yahoo 從 Claude 的雲端環境連不到，所以由 GitHub Actions 去抓：

1. 把 `day-trader-tw/` 和 `.github/workflows/tw-chart-scan.yml` 放到自己的 `claude/…` 分支。
2. 改 `run.txt` 再推上去。第一行寫 `YYYY-MM-DD` 就掃那一天；不寫就掃最近一個交易日。15:00 以後才掃得到當天。
3. 約 1 分鐘後，GitHub 草稿版本 `data-tw-scan-<執行編號>` 裡有 `tw-scan.md`（給人看）、`tw-scan.json`、`tw-scan-data.json.gz`（原始行情）。

## 原版 11 個工具怎麼處理

| 工具 | 處理 | 原因 |
|---|---|---|
| scanner 收盤掃描 | 改好 | 名單、門檻、漲跌停、官方收盤價都換成台股；五個原版條件的數字沒動，另加七個 |
| scanner 開盤 15 分鐘突破 | 沒搬 | 當沖用；Yahoo 台股盤中慢約 20 分鐘 |
| entry、exit、timemachine | 沒搬 | 都是當天進出的當沖工具 |
| budget、risk | 沒搬 | 已有 position-sizer、pre-trade-discipline-gate |
| alerts | 沒搬 | 戰情室和 TradingView 已經有提醒 |
| news、analyst | 沒搬 | 讀美國證管會的公告和財報，沒有台股 |
| broker、pelosi | 沒搬 | 接美國券商下單；美國國會議員交易紀錄 |

## 重播檢查（2026-12-30 做）

2026-08-26 到 12-21，80 個交易日，每天照同一套規則掃，隔天開盤買、第 5 天收盤看結果：

- 重點觀察 205 筆，平均 −1.9%，同一天全部被掃描的股票平均 −1.8%，沒有比較好。扣成本後賺錢的有 33%。
- 限制：期間短又偏空頭；名單用 12/30 還有量的股票回推，不是當時的名單。只能說「看不出優勢」。
