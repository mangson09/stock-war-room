/*
 * 30zn 的反例，可以拿來跑任何一版（要有 long-go.js，也就是 30zm 以後）。用法：unshare -rn node trend-s1/check/repro-30zn.js [那一版的 trend-s1 資料夾]
 * 每一例都是「一整份長測證據改一處」，再交給那一版的 judge()，看它退出 0、1 還是 3。時鐘是模擬的，不抵任何真正經過的時間。例子在 forge.js
 * 在修正前的 bd6bdf1 會列出「不符」；修好以後全部相符
 */
'use strict';
const path = require('path'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), ck = path.join(dir, 'check'), { soak } = require(path.join(ck, 'soak.js')), { judge } = require(path.join(ck, 'long-go.js')), stage = require('./stage.js'), { CASES, make } = require('./forge.js');
(async () => {
  let bad = 0; for (const c of CASES) { let r; try { r = judge(await make(stage, soak, c)); } catch (e) { r = { code: `當掉 ${e.message}`, why: '' }; } const good = r.code === c[2]; if (!good) bad++; console.log(`${good ? '✓ 相符' : '✗ 不符'}　${c[0]}　${c[1]}　應該 ${c[2]}，實際 ${r.code}　${String(r.why).slice(0, 110)}`); }
  console.log(`30zn 反例：${CASES.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
})();
