/*
 * 重新產生 roster.js：每一支測試各跑一次，把每一項的編號和文字照順序抄下來。改了測試才用，抄完要看 git diff，確認多的、少的都是自己要的
 * 用法：unshare -rn node trend-s1/check/make-roster.js [測試檔 [參數]] > 暫存檔，看過再換掉 roster.js。給了檔名就只重抄那一支，其他照舊。要瀏覽器的那一支沒有瀏覽器就抄不出來，會停
 */
'use strict';
const path = require('path'), { spawnSync } = require('child_process'), G = require('./gauge.js'), only = process.argv.slice(2).join(' '), all = {};
for (const label of Object.keys(G.SUITES)) {
  if (only && label !== only) { all[label] = G.ROSTER[label]; continue; }
  const [f, ...a] = label.split(' '), r = spawnSync(process.execPath, ['--expose-gc', path.join(__dirname, f), ...a, '--all'], { encoding: 'utf8', maxBuffer: 1e9 }), l = G.items(r.stdout + r.stderr);
  if (r.status !== 0 || l.some(x => x.state !== '✓') || new Set(l.map(x => x.key)).size !== l.length || !l.length) { console.error(`${label} 沒有乾淨跑完，或有兩項同名，不能拿來當名單（退出 ${r.status}）`); process.exit(1); } all[label] = l.map(x => x.key);
}
console.log(`/*\n * 每一支測試該有哪些檢查：編號、文字、順序（30zl）。gauge.js 拿它逐條核對。由 make-roster.js 產生，不要手改\n */\n'use strict';\nmodule.exports = {\n${Object.entries(all).map(([k, l]) => `  ${JSON.stringify(k)}: [\n${l.map(x => `    ${JSON.stringify(x)},\n`).join('')}  ],\n`).join('')}};`);
