// 30zp 的反例。用法：unshare -rn node trend-s1/check/repro-30zp.js [某一版的 trend-s1 資料夾 [真的短測的輸出檔]]。怎麼跑見 rerun.js，例子在 damage.js
'use strict';
const D = require('./damage.js');
require('./rerun.js').go('30zp', D.FILES, D.NETS);
