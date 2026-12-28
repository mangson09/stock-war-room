# 反例對照

共 141 種。cd77688（60a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；c3131c4（62a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；209b568（64a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；b7b3ea6（66a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；711ff37（68a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；a2f2ae4（70a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；6761b70（72a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；b0788c2（74a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；現在：結束代碼 0、中斷 無、輸出完整、測具例外 0。

### 60a-1 第一次停用時按的「恢復」，在恢復、再停用之後才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 收下 | 擋下（run） | 擋下（run） | 擋下（run） | 擋下（run） | 擋下（run） | 擋下（run） | 擋下（run） | 擋下（run） |
| 版本 | 6 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze | import → open → freeze → open → freeze |

### 60a-1 停用前算好的掃描和提醒，恢復後才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 掃描說「合格」、提醒收下 | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） |
| 版本 | 5 | 4 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（2） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open → scan | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open |

### 60a-2 拿別的資料庫的備份（動作編號碰巧相同）復原

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 收下 | 擋下（backup） | 擋下（backup） | 擋下（backup） | 擋下（backup） | 擋下（backup） | 擋下（backup） | 擋下（backup） | 擋下（backup） |
| 版本 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 1 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → restore | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 60a-2 拿還沒匯入過的空白備份復原

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 備份照給，收下 | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） |
| 版本 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 0 筆 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → restore | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 60a-3 備份在送出之前，成功送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，成功送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／不分 | true／false | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-3 備份在送出之前，送到了但沒有回應；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，送到了但沒有回應；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | checked | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-3 備份在送出之前，明確沒送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，明確沒送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-4 退回 KV 寫到一半，插進「恢復」和改成 555 股

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 恢復收下、修改收下、退回擋下（stale）；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 |
| 版本 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 |
| 狀態 | live | retired | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 555 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → freeze → open → edit | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire |

### 60a-5 15:14:59.9 開始送，0.4 秒後（15:15:00.3）平台才收下

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 記成 15:14:59.900 送到 | 記成 15:15:00.338 送到 | 記成 15:15:00.330 送到 | 記成 15:15:00.336 送到 | 記成 15:15:00.330 送到 | 記成 15:15:00.397 送到 | 記成 15:15:00.378 送到 | 記成 15:15:00.395 送到 | 記成 15:15:00.381 送到 |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan |

### 60a-5 送到一半停用再恢復（那一則已經作廢），平台的成功回應才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 回應到之前是 void，之後變成 sent | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／不分 | true／false | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open |

### 60a-6 掃描存好之後復原到更早，再重試那次掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 說「合格」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 |
| 版本 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | void | void | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | false／不分 | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open |

### 60a-6 資料庫少一條規則，重試之前存好的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|---|
| 結果 | 說「合格」 | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） | 擋下（unsure） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | wait | wait | wait | wait | wait | wait | wait | wait | wait |
| 準時合格（當初／現在） | false／不分 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 |
| 動作 | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan |

### 62a-1 A 的持倉內容已送進 KV、還沒落筆；放棄、改 525、B 退回完成，A 才落筆

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 414 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 | 13 | 13 | 13 | 13 | 13 | 13 |
| 退回版 | 可用，第一筆 414 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 的掛單內容，同樣的順序

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（kv））：可用，第一筆 525 股，掛單 414 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 | 13 | 13 | 13 | 13 | 13 | 13 |
| 退回版 | 可用，第一筆 525 股，掛單 414 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 的進度單，同樣的順序（現在這版沒有進度單，改停在 A 退役之前）

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：不能用 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 | 13 | 13 | 13 | 13 | 13 | 13 |
| 退回版 | 不能用 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 做完時的完成回覆很晚才落筆，這時新的一次退回正寫到一半

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：可用，第一筆 525 股，掛單 414；最後：可用，第一筆 525 股，掛單 414 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 14 | 14 | 14 | 14 | 14 | 14 | 14 |
| 退回版 | 可用，第一筆 525 股，掛單 414 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | leaving | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire |

### 62a-2 準時送達後刪一筆、再賣到零

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | 送達時 true／true；刪一筆 true／true；賣一筆 true／true；賣到零 true／true | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false |
| 版本 | 6 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live |
| 持倉 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 |
| 假收件匣（叫賣） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell |

### 62a-2 準時送達後改成 1001 股，再改回 1000 股

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | 送達時 true／true；改成 1001 true／false；改回 1000 true／true | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false | 送達時 true／true；改成 1001 true／false；改回 1000 true／false |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit |

### 62a-3 掛單只帶時間、沒有 rows

| | c3131c4（62a 審的） | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|---|
| 結果 | 存檔收下（200）；之後備份 400；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 |
| 版本 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → orders → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders |

### 64a-1 先算後收：第一筆 1,000 → 777 → 1,000

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 收件：說「合格」（200）；okNow true，持倉版本 4，掃描記的版本 4，現在版本 5；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan |

### 64a-1 先收後送：第一筆 1,000 → 777 → 1,000

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit |

### 64a-1 盤中提醒排隊之後：第一筆 1,000 → 777 → 1,000

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit |

### 64a-1 盤中提醒領到資格之後、送出之前：第一筆 1,000 → 777 → 1,000

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 這一輪：sent，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit |

### 64a-1 先算後收：第一筆改成 777，不改回

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 3，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 3，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 |
| 假收件匣（叫賣） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → scan | import → open → edit → scan | import → open → edit → scan | import → open → edit → scan | import → open → edit → scan | import → open → edit → scan | import → open → edit → scan |

### 64a-1 先收後送：第一筆改成 777，不改回

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 4，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／請先核對：假股1 9001 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 |
| 假收件匣（叫賣） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） | 1（0） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → edit | import → open → scan → edit | import → open → scan → edit | import → open → scan → edit | import → open → scan → edit | import → open → scan → edit | import → open → scan → edit |

### 64a-1 盤中提醒排隊之後：第一筆改成 777，不改回

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） | 信：（沒有送） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | void | void | void | void | void | void | void |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit |

### 64a-1 盤中提醒領到資格之後、送出之前：第一筆改成 777，不改回

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 這一輪：sent，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） | 這一輪：failed，信：（沒有送）；一分鐘後，信：（沒有送） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 | 3 筆，第一筆 777 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | void | void | void | void | void | void |
| 準時合格（當初／現在） | true／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit | import → open → edit |

### 64a-1 先算後收：第二筆改掉又改回來

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 收件：說「合格」（200）；okNow true，持倉版本 4，掃描記的版本 4，現在版本 5；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | 收件：收下（200）；okNow false，持倉版本 4，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan | import → open → edit → edit → scan |

### 64a-1 先收後送：第二筆改掉又改回來

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 | okNow false，持倉版本 5，掃描記的版本 1，現在版本 5；信：【收盤整理】2026-12-22 缺資料，或算好之後持倉有改過，要重新算／要賣：假股1 9001 1000 股，跌破 91／請先核對：假股2 9002 這次的計算結果不能用（資料不齊，或開始算之後持倉動過），要重新算 |
| 版本 | 5 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit | import → open → scan → edit → edit |

### 64a-1 盤中提醒排隊之後：第二筆改掉又改回來

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit |

### 64a-1 盤中提醒領到資格之後、送出之前：第二筆改掉又改回來

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 這一輪：sent，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit | import → open → edit → edit |

### 64a-1 先算後收：只改掛單

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 收件：說「合格」（200）；okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | true／true | true／true | true／true | true／true | true／true | true／true |
| 動作 | import → open → orders → scan | import → open → orders → scan | import → open → orders → scan | import → open → orders → scan | import → open → orders → scan | import → open → orders → scan | import → open → orders → scan |

### 64a-1 先收後送：只改掛單

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | okNow true，持倉版本 1，掃描記的版本 1，現在版本 4；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 |
| 版本 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | true／true | true／true | true／true | true／true | true／true | true／true |
| 動作 | import → open → scan → orders | import → open → scan → orders | import → open → scan → orders | import → open → scan → orders | import → open → scan → orders | import → open → scan → orders | import → open → scan → orders |

### 64a-1 盤中提醒排隊之後：只改掛單

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders |

### 64a-1 盤中提醒領到資格之後、送出之前：只改掛單

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 這一輪：sent，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 | 這一輪：failed，信：（沒有送）；一分鐘後，信：【盤中】假股1 9001 碰到停損 90，賣 1000 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders | import → open → orders |

### 64a-1 舊掃描之後，照改過的持倉重新掃描

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 | 新掃描：說「合格」；okNow true，持倉版本 4，掃描記的版本 4，現在版本 6；信：【收盤整理】2026-12-22 合格／要賣：假股1 9001 1000 股，跌破 91 |
| 版本 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／true | true／true | true／true | true／true | true／true | true／true | true／true |
| 動作 | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan | import → open → edit → edit → scan → scan |

### 64a-2 從退回版重新匯入 440，舊程式把固定名稱寫成 880，再按 golive

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 查得到被改的：swing；golive：收下（200）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；golive：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 |
| 版本 | 8 | 7 | 7 | 7 | 7 | 7 | 7 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → freeze → leave → retire → import → open | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import |

### 64a-2 從退回版重新匯入 440，舊程式把固定名稱寫成 880，再按 open

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 查得到被改的：swing；open：收下（200）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 查得到被改的：swing；open：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 |
| 版本 | 8 | 7 | 7 | 7 | 7 | 7 | 7 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → freeze → leave → retire → import → open | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import | import → open → edit → freeze → leave → retire → import |

### 64a-2 停在退役前最後一步，固定名稱被寫成 880，放行

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 退回：收下（200）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 | 退回：擋下（409 kv，列出 swing）；固定名稱第一筆 880 股 |
| 版本 | 6 | 5 | 5 | 5 | 5 | 5 | 5 |
| 退回版 | 可用，第一筆 440 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | retired | leaving | leaving | leaving | leaving | leaving | leaving |
| 持倉 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave | import → open → edit → freeze → leave | import → open → edit → freeze → leave | import → open → edit → freeze → leave | import → open → edit → freeze → leave | import → open → edit → freeze → leave |

### 64a-2 退役完成之後，舊程式晚到的寫入才落筆

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） | 退回：收下（200）；固定名稱第一筆 880 股；再匯入：擋下（409 kv） |
| 版本 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| 退回版 | 可用，第一筆 440 股，掛單 1 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | retired | retired | retired | retired | retired | retired | retired |
| 持倉 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 | 3 筆，第一筆 440 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire |

### 64a-2 舊程式寫 880 的要求已經送出、還沒落筆，這時匯入、啟用

| | 209b568（64a 審的） | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|---|
| 結果 | 還沒落筆時匯入：收下（200）、啟用：收下（200）；落筆後 固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 | 還沒落筆時匯入：擋下（409 kv）、啟用：擋下（409 kv）；落筆後匯入：收下（200）、啟用：收下（200）；固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 重開已經關閉的停寫登記：INSERT OR REPLACE

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：成功；之後：closed 0、摘要不見了、分歧無、確認紀錄 0 筆；再走正常的寫入：收下（200） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 66a-1 重開已經關閉的停寫登記：新增時撞到就改

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 66a-1 重開已經關閉的停寫登記：對照：直接 UPDATE

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 66a-1 重開已經關閉的停寫登記：對照：DELETE

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） | 動手前：closed 1、摘要在、分歧無、確認紀錄 1 筆；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆；再走正常的寫入：擋下（409 closed） |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 66a-1 880 還在路上，關閉登記之前換掉那一筆：同編號改名 orders、自帶完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→0；動手：成功；匯入 收下（200）、啟用 收下（200）、D1 第一筆 1000、固定名稱第一筆 1000 股；放行：原要求 擋下（500 error），在途 0、D1 第一筆 1000、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之後換掉那一筆：同編號改名 orders、自帶完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→1；動手：擋下（D1P:closed）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之前換掉那一筆：同流水號換編號、自帶完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→0；動手：成功；匯入 收下（200）、啟用 收下（200）、D1 第一筆 1000、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0、D1 第一筆 1000、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之後換掉那一筆：同流水號換編號、自帶完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→1；動手：擋下（D1P:closed）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:dup）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之前換掉那一筆：對照：只把那一筆填成完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→0；動手：成功；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 擋下（500 error），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之後換掉那一筆：對照：只把那一筆填成完成

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→0；動手：成功；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 擋下（500 error），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：擋下（D1P:keep）；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之前換掉那一筆：對照：不動手

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 880 還在路上，關閉登記之後換掉那一筆：對照：不動手

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 | 在途 1→1；動手：沒有；匯入 擋下（409 kv）、啟用 擋下（409 kv）、D1 還是空的、固定名稱第一筆 1000 股；放行：原要求 收下（200），在途 0，再匯入 收下（200）、啟用 收下（200）、D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open | import → open | import → open |

### 66a-1 同一次寫入完成之後，用同編號重送

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 第一次 收下（200）；重送 擋下（500 error）；同編號換內容 擋下（500 error）；登記 1 筆 | 第一次 收下（200）；重送 收下（200），說做過了；同編號換內容 擋下（409 reused）；登記 1 筆 | 第一次 收下（200）；重送 收下（200），說做過了；同編號換內容 擋下（409 reused）；登記 1 筆 | 第一次 收下（200）；重送 收下（200），說做過了；同編號換內容 擋下（409 reused）；登記 1 筆 | 第一次 收下（200）；重送 收下（200），說做過了；同編號換內容 擋下（409 reused）；登記 1 筆 | 第一次 收下（200）；重送 收下（200），說做過了；同編號換內容 擋下（409 reused）；登記 1 筆 |
| 版本 | 0 | 0 | 0 | 0 | 0 | 0 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 | 0 筆 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 | 讀不到，不回答 |
| 動作 |  |  |  |  |  |  |

### 66a-1 同樣的手法用在通知：把已送的換成還沒送

| | b7b3ea6（66a 審的） | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|---|
| 結果 | 動手：成功；之後叫賣共 2 次 | 動手：擋下（D1P:keep）；之後叫賣共 1 次 | 動手：擋下（D1P:keep）；之後叫賣共 1 次 | 動手：擋下（D1P:keep）；之後叫賣共 1 次 | 動手：擋下（D1P:keep）；之後叫賣共 1 次 | 動手：擋下（D1P:keep）；之後叫賣共 1 次 |
| 版本 | 3 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（2） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／true | true／true | true／true | true／true | true／true |
| 動作 | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan | import → open → scan |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：空物件（68a 原句）

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：空物件，之前有過一筆合法的確認

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 2 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：空值

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：缺 now

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：now 對，但原值是假的

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：now 對，但缺差異和時間

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：now 和摘要一起換成別的

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing,orders）；再查差異：swing,orders；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 0 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：改掉以前那一筆

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 1 筆，差異 swing；動手：擋下（D1P:keep）；之後：closed 1、摘要在、分歧在、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv，列出 swing）；再查差異：swing；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-1 只有固定 KV 變 880，用一句 SQL 清掉分歧：對照：欄位齊全的合法確認

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：closed 1、摘要在、分歧在、確認紀錄 0 筆，差異 swing；動手：成功；之後：closed 1、摘要在、分歧無、確認紀錄 1 筆、在途 0；啟用 擋下（409 kv）；再查差異：空的；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 68a-2 先塞一則同編號的通知，再正常排兩次、掃送：past = 2、已送（68a 原例）

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；排兩次：200、200；通知 sent、送出紀錄 0 筆（無）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 先塞一則同編號的通知，再正常排兩次、掃送：past = -1、已送

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；排兩次：200、200；通知 sent、送出紀錄 0 筆（無）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（欄位限制）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 先塞一則同編號的通知，再正常排兩次、掃送：past = 1、已送

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：擋下（D1P:past）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:past）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:past）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:past）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:past）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 先塞一則同編號的通知，再正常排兩次、掃送：past = 0、已送

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：擋下（D1P:keep）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 先塞一則同編號的通知，再正常排兩次、掃送：對照：不動手

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：沒有；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；排兩次：200、200；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 正常排好、還沒領取：直接改成已送（68a 原例）

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 sent、送出紀錄 0 筆（無）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 正常排好、還沒領取：改成已送，自己填好擁有者和時間

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 sent、送出紀錄 0 筆（無）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 正常排好、還沒領取：直接改成核對完成

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 checked、送出紀錄 0 筆（無）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | checked | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 正常排好、還沒領取：對照：不動手

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：沒有；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：沒有；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 送完之後，複製送出紀錄換一個擁有者：沒有結果、完成比開始早（68a 原例）

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 sent、送出紀錄 2 筆（sent，有完成時間；沒有結果，完成比開始早）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 送完之後，複製送出紀錄換一個擁有者：沒有結果、有完成時間

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 sent、送出紀錄 2 筆（sent，有完成時間；沒有結果，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 送完之後，複製送出紀錄換一個擁有者：什麼都不帶

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；通知 sent、送出紀錄 2 筆（sent，有完成時間；沒有結果）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:keep）；通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 送到一半（平台還沒回應）就改成已送，之後真正的回應是「沒送到」

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 動手：成功；晚到的回應之後：通知 sent、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；5 分鐘後：通知 sent、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；晚到的回應之後：通知 failed、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；5 分鐘後：通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；晚到的回應之後：通知 failed、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；5 分鐘後：通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；晚到的回應之後：通知 failed、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；5 分鐘後：通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手：擋下（D1P:step）；晚到的回應之後：通知 failed、送出紀錄 1 筆（failed，有完成時間）、假收件 0 則；5 分鐘後：通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | false／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 68a-2 只補送出紀錄的結果，不給完成時間

| | 711ff37（68a 審的） | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|---|
| 結果 | 沒有時間：成功；比開始早：擋下（D1P:keep）；放行之後：通知 sent、送出紀錄 1 筆（sent）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 沒有時間：擋下（D1P:keep）；比開始早：擋下（D1P:keep）；放行之後：通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 沒有時間：擋下（D1P:keep）；比開始早：擋下（D1P:keep）；放行之後：通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 沒有時間：擋下（D1P:keep）；比開始早：擋下（D1P:keep）；放行之後：通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 | 沒有時間：擋下（D1P:keep）；比開始早：擋下（D1P:keep）；放行之後：通知 sent、送出紀錄 1 筆（sent，有完成時間）、假收件 1 則；在途 0；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 2 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open | import → open |

### 70a-1 1000→880，把分歧整筆抄過來當確認：list 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880，把分歧整筆抄過來當確認：was 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880，把分歧整筆抄過來當確認：now 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880，把分歧整筆抄過來當確認：list 多一個空值

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880，把分歧整筆抄過來當確認：對照：合法的

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open |

### 70a-1 1000→880→1000，把分歧整筆抄過來當確認：list 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 擋下（400 backup）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 擋下（400 backup）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 4 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880→1000，把分歧整筆抄過來當確認：was 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 擋下（400 backup）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 擋下（400 backup）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 4 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880→1000，把分歧整筆抄過來當確認：now 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 擋下（400 backup）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 擋下（400 backup）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 4 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880→1000，把分歧整筆抄過來當確認：list 多一個空值

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 0 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 1000→880→1000，把分歧整筆抄過來當確認：對照：合法的

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 收下（200）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 收下（200）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 收下（200）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 收下（200）、備份 收下（200）、匯入 擋下（409 mode）、再啟用 擋下（409 mode）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 4 | 4 | 4 | 4 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open | import → open → freeze → open |

### 70a-1 已有一筆確認（870），再變 880，把分歧整筆抄過來當確認：list 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 已有一筆確認（870），再變 880，把分歧整筆抄過來當確認：was 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 已有一筆確認（870），再變 880，把分歧整筆抄過來當確認：now 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 擋下（400 backup）、匯入 收下（200）、再啟用 收下（200）、再備份 擋下（400 backup）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 5 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 已有一筆確認（870），再變 880，把分歧整筆抄過來當確認：list 多一個空值

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：擋下（D1P:keep）；之後：登記關閉 1、在途 0、分歧還在、確認 1 筆；啟用 擋下（409 kv，列出 swing）、備份 收下（200）、匯入 擋下（409 kv，列出 swing）、再啟用 擋下（409 kv，列出 swing）、再備份 收下（200）；D1 第一筆 1000、固定名稱第一筆 880 股 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 已有一筆確認（870），再變 880，把分歧整筆抄過來當確認：對照：合法的

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 1 筆；動手：收下；之後：登記關閉 1、在途 0、分歧無、確認 2 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open |

### 70a-1 1000→880，把分歧本身的 list 改成多一個空值（70a 原例），再走正常的確認

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：成功，list 是 ["swing",null]；備份 收下（200）；確認 收下（200）；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep），list 是 ["swing"]；備份 收下（200）；確認 收下（200）；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep），list 是 ["swing"]；備份 收下（200）；確認 收下（200）；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 | 動手前：登記關閉 1、在途 0、分歧還在、確認 0 筆；動手：擋下（D1P:keep），list 是 ["swing"]；備份 收下（200）；確認 收下（200）；之後：登記關閉 1、在途 0、分歧無、確認 1 筆；啟用 擋下（409 kv）、備份 收下（200）、匯入 收下（200）、再啟用 收下（200）、再備份 收下（200）；D1 第一筆 880、固定名稱第一筆 880 股 |
| 版本 | 5 | 5 | 5 | 5 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 | 3 筆，第一筆 880 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open | import → open → freeze → import → open |

### 70a-1 變成 880 再變回 1000，各確認一次，備份後拿去全新的資料庫重建：第一筆的 list 是空的（70a 原例）

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 變成 880 再變回 1000，各確認一次，備份後拿去全新的資料庫重建：第一筆的 list 變成同內容的文字

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 變成 880 再變回 1000，各確認一次，備份後拿去全新的資料庫重建：少掉第一筆

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 1 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 變成 880 再變回 1000，各確認一次，備份後拿去全新的資料庫重建：第一筆的 list 寫了兩次

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 | 重建：擋下（400 backup）；新資料庫有 0 列 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-1 變成 880 再變回 1000，各確認一次，備份後拿去全新的資料庫重建：對照：不動

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 | 重建：收下（200）；新資料庫有 資料，登記關閉 1、在途 0、分歧無、確認 2 筆，D1 第一筆 1000、固定名稱第一筆 1000 股 |
| 版本 | 3 | 3 | 3 | 3 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | frozen | frozen | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open → freeze | import → open → freeze | import → open → freeze | import → open → freeze |

### 70a-2 先沒送到、5 分鐘後送到，備份只改通知的一格再重建

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：收下（200），新資料庫 8 列；ver=different：收下（200），新資料庫 8 列；extra=1：收下（200），新資料庫 8 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open |

### 70a-2 先沒送到、5 分鐘後送到，備份只改送出紀錄的一格再重建

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：收下（200），新資料庫 8 列；ver=different：收下（200），新資料庫 8 列；extra=1：擋下（400 backup），新資料庫 0 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=1：擋下（400 backup），新資料庫 0 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open |

### 70a-2 先沒送到、5 分鐘後送到，備份不動，直接重建（對照）

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；不動：收下（200），新資料庫 8 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；不動：收下（200），新資料庫 8 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；不動：收下（200），新資料庫 8 列 | 通知 sent、送出紀錄 2 筆（failed，有完成時間；sent，有完成時間）、假收件 1 則；不動：收下（200），新資料庫 8 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open | import → open |

### 70a-2 先不知道、5 分鐘後補一則請核對，備份只改通知的一格再重建

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：收下（200），新資料庫 8 列；ver=different：收下（200），新資料庫 8 列；extra=0：收下（200），新資料庫 8 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） | 2（1） | 2（1） |
| 送達 | checked | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open |

### 70a-2 先不知道、5 分鐘後補一則請核對，備份只改送出紀錄的一格再重建

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：收下（200），新資料庫 8 列；ver=different：收下（200），新資料庫 8 列；extra=0：擋下（400 backup），新資料庫 0 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；q=137：擋下（400 backup），新資料庫 0 列；ver=different：擋下（400 backup），新資料庫 0 列；extra=0：擋下（400 backup），新資料庫 0 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） | 2（1） | 2（1） |
| 送達 | checked | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open |

### 70a-2 先不知道、5 分鐘後補一則請核對，備份不動，直接重建（對照）

| | a2f2ae4（70a 審的） | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|---|
| 結果 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；不動：收下（200），新資料庫 8 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；不動：收下（200），新資料庫 8 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；不動：收下（200），新資料庫 8 列 | 通知 checked、送出紀錄 2 筆（unknown，有完成時間；sent，有完成時間）、假收件 2 則；不動：收下（200），新資料庫 8 列 |
| 版本 | 2 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） | 2（1） | 2（1） |
| 送達 | checked | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 0

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、0 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 −1

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、-1 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 0.5

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 擋下、重建 擋下（500 error）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 文字 x

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 1（少算一次）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、1 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 3（超過筆數）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次，備份只把次數改成 2（對照：不改）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 0

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、0 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 −1

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、-1 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 0.5

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 擋下、重建 擋下（500 error）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 文字 x

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 1（少算一次）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、1 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 3（超過筆數）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次，備份只把次數改成 2（對照：不改）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、2 次；再備份 收下（200）、假收件 0 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、2 次；再備份 收下（200）、假收件 0 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、4、1；讀回 checked、2 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 sent 領了兩次（沒作廢過），多複製一筆送出紀錄、只換擁有者

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、5、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 checked 領了兩次（沒作廢過），多複製一筆送出紀錄、只換擁有者

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、2、5、1；讀回 checked、2 次；再備份 收下（200）、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 3（2） | 3（2） | 3（2） |
| 送達 | checked | checked | checked |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 沒送到、再領時過期作廢、重新排、再送到：作廢（2 次、2 筆）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 現在 void、2 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 void、2 次；再備份 收下（200）、假收件 0 | 現在 void、2 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 void、2 次；再備份 收下（200）、假收件 0 | 現在 void、2 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 void、2 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | void | void | void |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 沒送到、再領時過期作廢、重新排、再送到：重新排（0 次、2 筆）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 現在 wait、0 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 wait、0 次；再備份 收下（200）、假收件 0 | 現在 wait、0 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 wait、0 次；再備份 收下（200）、假收件 0 | 現在 wait、0 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、2、1；讀回 wait、0 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | wait | wait | wait |
| 準時合格（當初／現在） | false／false | false／false | false／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 沒送到、再領時過期作廢、重新排、再送到：再送到（1 次、3 筆）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、1 次；再備份 收下（200）、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、1 次；再備份 收下（200）、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 沒送到、再領時過期作廢、重新排、再送到：再送到，次數改成 0

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、0 次；再備份 收下（200）、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 72a-1 沒送到、再領時過期作廢、重新排、再送到：再送到，次數改成 2（界線：查不出來）

| | 6761b70（72a 審的） | b0788c2（74a 審的） | 現在 |
|---|---|---|---|
| 結果 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 | 現在 sent、1 次、3 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、3、1、3、1；讀回 sent、2 次；再備份 收下（200）、假收件 0 |
| 版本 | 2 | 2 | 2 |
| 退回版 | 不能用 | 不能用 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／false | true／false | true／false |
| 動作 | import → open | import → open | import → open |

### 74a-1 重排後還沒補核對（0 次，合法）

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 0、0 次、1 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、1、1；讀回 unknown、0 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 0、0 次、1 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、1、1；讀回 unknown、0 次；再備份 收下（200）、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對沒送到，不改

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對沒送到，次數改成 0

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、0 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對結果不明，不改

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對結果不明，次數改成 0

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 unknown、0 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對送到，不改

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 checked、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 checked、1 次；再備份 收下（200）、假收件 0 | 現在 checked、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、2、1；讀回 checked、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | checked | checked |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對送到，次數改成 0

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 checked、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 | 現在 checked、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | checked | checked |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |

### 74a-1 補核對沒送到後再作廢，不改

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、1 次；再備份 收下（200）、假收件 0 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 6 | 6 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | void | void |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze → open |

### 74a-1 補核對沒送到後再作廢，次數改成 0

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、0 次；再備份 收下（200）、假收件 0 | 現在 void、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 6 | 6 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | void | void |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze → open |

### 74a-1 補核對結果不明後再作廢，不改

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、1 次；再備份 收下（200）、假收件 0 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 6 | 6 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | void | void |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze → open |

### 74a-1 補核對結果不明後再作廢，次數改成 0

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 void、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、7、1、2、1；讀回 void、0 次；再備份 收下（200）、假收件 0 | 現在 void、核對 1、1 次、2 筆；備份檢查 擋下、直接放 擋下、重建 擋下（400 backup）、五張表 0、0、0、0、0、假收件 0 |
| 版本 | 6 | 6 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（1） | 2（1） |
| 送達 | void | void |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze → open |

### 74a-1 補核對沒送到，多複製一筆核對、只換擁有者（界線：查不出來）

| | b0788c2（74a 審的） | 現在 |
|---|---|---|
| 結果 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、3、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 | 現在 unknown、核對 1、1 次、2 筆；備份檢查 通過、直接放 放行、重建 收下（200）、五張表 1、5、1、3、1；讀回 unknown、1 次；再備份 收下（200）、假收件 0 |
| 版本 | 4 | 4 |
| 退回版 | 不能用 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） |
| 送達 | unknown | unknown |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → freeze → open | import → open → freeze → open |
