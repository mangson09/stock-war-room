// 30zv 的反例。用法：unshare -rn node trend-s1/check/repro-30zv.js [某一版的 trend-s1 資料夾 [真的短測的輸出檔]]。怎麼跑見 rerun.js，例子在 damage.js。不給輸出檔就跑 10 分鐘和 1 分鐘兩種規格
'use strict';
const D = require('./damage.js');
require('./rerun.js').go('30zv', D.MEMORY, [], [10, 1]);
