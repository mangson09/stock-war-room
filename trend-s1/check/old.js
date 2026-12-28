/*
 * 原測試（trend/ 和 trend-s1/ 各 480 項）的核對。那七支是凍結的，不能改，所以從外面看：退出碼、結尾摘要的項數，再把印出來的每一條跟 roster-old.js 逐條對（文字、順序、狀態，30zl）
 * 用法：unshare -rn node trend-s1/check/old.js trend|trend-s1 test|review-30h|…。退出碼：0 都對，1 不對，2 用法不對。加 --make 印出新的 roster-old.js（兩個資料夾印的要一樣）
 * 界線：test.js 的 262 項裡有 38 項它自己不印（大量迴圈的那幾段），只能靠它的摘要數，逐條核對的是其他 224 項
 */
'use strict';
const path = require('path'), { spawnSync } = require('child_process'), { roll } = require('./gauge.js'), LIST = { test: 262, 'review-30h': 33, 'review-30j': 25, 'review-30l': 29, 'review-30n': 45, 'review-30p': 45, 'review-30r': 41 }, DIRS = ['trend', 'trend-s1'];
const rows = out => out.split('\n').filter(x => /^ *[✓✗]/.test(x)).map(x => ({ good: x.trim()[0] === '✓', key: x.trim().replace(/^(✓ 正確|✗ 錯誤|[✓✗])[ 　]/, '').replace(/　→ .*$/, '') }));
const check = (name, out, code, signal) => { const l = rows(out), end = out.split('\n').filter(x => x.trim()).pop() || '', n = LIST[name], bad = roll(l, require('./roster-old.js')[name]); if (signal) bad.push(`被 ${signal} 中止`); if (code !== 0) bad.push(`退出碼 ${code}`); if (end !== `通過 ${n} 項，失敗 0 項` && end !== `${n} 項中，錯誤 0 項`) bad.push(`結尾不是 ${n} 項、零錯誤：${end.slice(0, 60)}`); const no = l.filter(x => !x.good); if (no.length) bad.push(`沒過：${no.map(x => x.key).join('、')}`); return { seen: l.length, n, bad }; };
const run = (d, name) => spawnSync(process.execPath, [path.join(__dirname, '..', '..', d, `${name}.js`)], { encoding: 'utf8', maxBuffer: 1e9 });
module.exports = { check };
if (require.main === module) {
  const [d, name] = process.argv.slice(2);
  if (d === '--make') { const o = {}; for (const k of Object.keys(LIST)) { const l = DIRS.map(x => { const r = run(x, k); return r.status === 0 ? rows(r.stdout).map(y => y.key) : null; }); if (!l[0] || !l[1] || l[0].join('\n') !== l[1].join('\n') || new Set(l[0]).size !== l[0].length) { console.error(`${k} 沒過、兩個資料夾不同或有同名，不能當名單`); process.exit(1); } o[k] = l[0]; }
    console.log(`/*\n * 原測試每一支印出來的檢查：文字和順序。old.js 拿它逐條核對。由 old.js --make 產生，不要手改\n */\n'use strict';\nmodule.exports = {\n${Object.entries(o).map(([k, l]) => `  ${JSON.stringify(k)}: [\n${l.map(x => `    ${JSON.stringify(x)},\n`).join('')}  ],\n`).join('')}};`); process.exit(0); }
  if (!DIRS.includes(d) || !LIST[name]) { console.log('請給 trend 或 trend-s1，和一支測試的名稱'); process.exit(2); }
  const r = run(d, name), t = check(name, r.stdout, r.status, r.signal); if (t.bad.length) console.log(r.stdout.split('\n').filter(x => /✗/.test(x)).join('\n') + r.stderr); console.log(`${t.bad.length ? '✗ 不對' : '完整'}　${d}/${name}：應有 ${t.n} 項，逐條 ${t.seen} 條${t.bad.length ? `：${t.bad.join('；')}` : t.seen < t.n ? `都對得上（另外 ${t.n - t.seen} 項它自己不印，只看摘要）` : '都對得上'}`); process.exitCode = t.bad.length ? 1 : 0;
}
