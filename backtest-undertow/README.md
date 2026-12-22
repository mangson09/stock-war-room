Undertow 假跌破反轉回測（只做研究）。規則見 規則凍結.md。

資料準備用分支 claude/project-thread-scsdms 的 backtest-daytrade/daily.js、longdaily.js 和 backtest-bounce/prep.py。
順序：daily.js、longdaily.js → prep.py → load.py → run.py（D、H、M）→ post.py（日線和大盤比）→ audit.py（獨立重算）。
使用者的股票代號由環境變數 MINE 帶入，不寫進程式。
