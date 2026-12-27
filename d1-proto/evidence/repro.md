# 反例對照

共 22 種。cd77688（60a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；c3131c4（62a 審的）：結束代碼 0、中斷 無、輸出完整、測具例外 0；現在：結束代碼 0、中斷 無、輸出完整、測具例外 0。

### 60a-1 第一次停用時按的「恢復」，在恢復、再停用之後才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 收下 | 擋下（run） | 擋下（run） |
| 版本 | 6 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | frozen | frozen |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → freeze → open → freeze → open | import → open → freeze → open → freeze | import → open → freeze → open → freeze |

### 60a-1 停用前算好的掃描和提醒，恢復後才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 掃描說「合格」、提醒收下 | 掃描擋下（run）、提醒擋下（run） | 掃描擋下（run）、提醒擋下（run） |
| 版本 | 5 | 4 | 4 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 2（2） | 0（0） | 0（0） |
| 送達 | sent | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → freeze → open → scan | import → open → freeze → open | import → open → freeze → open |

### 60a-2 拿別的資料庫的備份（動作編號碰巧相同）復原

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 收下 | 擋下（backup） | 擋下（backup） |
| 版本 | 4 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | frozen | frozen | frozen |
| 持倉 | 1 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → freeze → restore | import → open → freeze | import → open → freeze |

### 60a-2 拿還沒匯入過的空白備份復原

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 備份照給，收下 | 備份就不給，擋下（backup） | 備份就不給，擋下（backup） |
| 版本 | 4 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | frozen | frozen | frozen |
| 持倉 | 0 筆 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → freeze → restore | import → open → freeze | import → open → freeze |

### 60a-3 備份在送出之前，成功送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） |
| 送達 | sent | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，成功送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／不分 | true／false | true／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-3 備份在送出之前，送到了但沒有回應；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） |
| 送達 | sent | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，送到了但沒有回應；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 | 舊庫叫賣 1 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（0） | 0（0） | 0（0） |
| 送達 | checked | void | void |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-3 備份在送出之前，明確沒送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 |
| 版本 | 4 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） |
| 送達 | sent | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → open → scan | import → open → hush → open → scan | import → open → hush → open → scan |

### 60a-3 備份在送出之後，明確沒送到；在新資料庫重建，再送同一天的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 | 舊庫叫賣 0 次；新庫重算的掃描說「合格」 |
| 版本 | 5 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 說可用，但 KV 是空的 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 0（0） | 0（0） |
| 送達 | sent | void | void |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → scan → open → scan | import → open → scan → hush → open → scan | import → open → scan → hush → open → scan |

### 60a-4 退回 KV 寫到一半，插進「恢復」和改成 555 股

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 恢復收下、修改收下、退回擋下（stale）；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 | 恢復擋下（leaving）、修改擋下（leaving）、退回收下；退回寫出去的第一筆 444 股 |
| 版本 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 444 股，掛單 1 | 可用，第一筆 444 股，掛單 1 |
| 狀態 | live | retired | retired |
| 持倉 | 3 筆，第一筆 555 股 | 3 筆，第一筆 444 股 | 3 筆，第一筆 444 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → edit → freeze → open → edit | import → open → edit → freeze → leave → retire | import → open → edit → freeze → leave → retire |

### 60a-5 15:14:59.9 開始送，0.4 秒後（15:15:00.3）平台才收下

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 記成 15:14:59.900 送到 | 記成 15:15:00.339 送到 | 記成 15:15:00.332 送到 |
| 版本 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | sent | sent |
| 準時合格（當初／現在） | true／不分 | false／false | false／false |
| 動作 | import → open → scan | import → open → scan | import → open → scan |

### 60a-5 送到一半停用再恢復（那一則已經作廢），平台的成功回應才到

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 回應到之前是 void，之後變成 sent | 回應到之前是 void，之後變成 void | 回應到之前是 void，之後變成 void |
| 版本 | 5 | 5 | 5 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（1） | 1（1） | 1（1） |
| 送達 | sent | void | void |
| 準時合格（當初／現在） | true／不分 | true／false | true／false |
| 動作 | import → open → scan → freeze → open | import → open → scan → freeze → open | import → open → scan → freeze → open |

### 60a-6 掃描存好之後復原到更早，再重試那次掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 說「合格」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 | 說「之前那一次當時有存好，但後來資料復原到更早的版本，現在的內容沒有這次修改」 |
| 版本 | 6 | 6 | 6 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live＋通知封鎖 | live＋通知封鎖 |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | void | void | void |
| 準時合格（當初／現在） | false／不分 | false／false | false／false |
| 動作 | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open | import → open → scan → freeze → restore → open |

### 60a-6 資料庫少一條規則，重試之前存好的掃描

| | cd77688（60a 審的） | c3131c4（62a 審的） | 現在 |
|---|---|---|---|
| 結果 | 說「合格」 | 擋下（unsure） | 擋下（unsure） |
| 版本 | 3 | 3 | 3 |
| 退回版 | 沒有這個查詢 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） | 0（0） |
| 送達 | wait | wait | wait |
| 準時合格（當初／現在） | false／不分 | 讀不到，不回答 | 讀不到，不回答 |
| 動作 | import → open → scan | import → open → scan | import → open → scan |

### 62a-1 A 的持倉內容已送進 KV、還沒落筆；放棄、改 525、B 退回完成，A 才落筆

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 414 股，掛單 525 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 |
| 退回版 | 可用，第一筆 414 股，掛單 525 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 的掛單內容，同樣的順序

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（kv））：可用，第一筆 525 股，掛單 414 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 |
| 退回版 | 可用，第一筆 525 股，掛單 414 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 的進度單，同樣的順序（現在這版沒有進度單，改停在 A 退役之前）

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：不能用 | B 退回收下；A 落筆前：可用，第一筆 525 股，掛單 525；A 落筆後（A 擋下（run））：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 13 |
| 退回版 | 不能用 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | retired | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire | import → open → edit → orders → freeze → leave → stay → open → edit → orders → freeze → leave → retire |

### 62a-1 A 做完時的完成回覆很晚才落筆，這時新的一次退回正寫到一半

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：可用，第一筆 525 股，掛單 414；最後：可用，第一筆 525 股，掛單 414 | 寫到一半（D1 是 leaving）：不能用；晚到的完成回覆落筆後：不能用；最後：可用，第一筆 525 股，掛單 525 |
| 版本 | 13 | 14 |
| 退回版 | 可用，第一筆 525 股，掛單 414 | 可用，第一筆 525 股，掛單 525 |
| 狀態 | leaving | retired |
| 持倉 | 3 筆，第一筆 525 股 | 3 筆，第一筆 525 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave | import → open → edit → orders → freeze → leave → retire → import → open → edit → orders → freeze → leave → retire |

### 62a-2 準時送達後刪一筆、再賣到零

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | 送達時 true／true；刪一筆 true／true；賣一筆 true／true；賣到零 true／true | 送達時 true／true；刪一筆 true／false；賣一筆 true／false；賣到零 true／false |
| 版本 | 6 | 6 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live |
| 持倉 | 0 筆 | 0 筆 |
| 假收件匣（叫賣） | 1（0） | 1（0） |
| 送達 | sent | sent |
| 準時合格（當初／現在） | true／true | true／false |
| 動作 | import → open → scan → delete → sell → sell | import → open → scan → delete → sell → sell |

### 62a-2 準時送達後改成 1001 股，再改回 1000 股

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | 送達時 true／true；改成 1001 true／false；改回 1000 true／true | 送達時 true／true；改成 1001 true／false；改回 1000 true／false |
| 版本 | 5 | 5 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 1（0） | 1（0） |
| 送達 | sent | sent |
| 準時合格（當初／現在） | true／true | true／false |
| 動作 | import → open → scan → edit → edit | import → open → scan → edit → edit |

### 62a-3 掛單只帶時間、沒有 rows

| | c3131c4（62a 審的） | 現在 |
|---|---|---|
| 結果 | 存檔收下（200）；之後備份 400；空的 rows 200 | 存檔擋下（bad）（400）；之後備份 200；空的 rows 200 |
| 版本 | 4 | 3 |
| 退回版 | 可用，第一筆 1000 股，掛單 1 | 不能用 |
| 狀態 | live | live |
| 持倉 | 3 筆，第一筆 1000 股 | 3 筆，第一筆 1000 股 |
| 假收件匣（叫賣） | 0（0） | 0（0） |
| 送達 | 沒有這一則 | 沒有這一則 |
| 準時合格（當初／現在） | false／false | false／false |
| 動作 | import → open → orders → orders | import → open → orders |
