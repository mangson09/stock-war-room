/*
 * 長時間測試工具：真的連續跑，不快轉。8 小時的正式長跑還沒有核准、沒有執行。
 * 用法：unshare -rn node --expose-gc trend-s1/check/long-run.js 分鐘數
 */
'use strict';
const path = require('path'), need = f => require(path.join(__dirname, '..', f)), F = need('fake.js'), X = need('demo.js'), min = Number(process.argv[2]);
if (!(min > 0 && min <= 480)) { console.log('請給 1 到 480 的分鐘數'); process.exit(2); }
const m = X.build(X.SCENES[0]), r = F.fromInput(m.inp), t0 = Date.now(), ms = [], mem = []; let next = 0;
while (Date.now() - t0 < min * 60000) { const a = process.hrtime.bigint(); F.diagnose(r, F.sel, m.now); ms.push(Number(process.hrtime.bigint() - a) / 1e6); if (Date.now() - t0 >= next) { global.gc && global.gc(); mem.push(Math.round(process.memoryUsage().heapUsed / 1048576)); next += min * 6000; } }
ms.sort((a, b) => a - b); console.log(`實跑 ${((Date.now() - t0) / 60000).toFixed(1)} 分鐘，${ms.length} 次；P95 ${ms[Math.floor(ms.length * 0.95)].toFixed(0)} 毫秒；記憶體 ${mem.join('、')} MB`);
