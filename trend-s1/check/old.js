/*
 * 原測試（trend/ 和 trend-s1/ 各 480 項）的核對。那七支是凍結的，不能改，所以從外面看：退出碼、結尾摘要的項數，再把印出來的每一條跟 roster-old.js 逐條對（文字、順序、狀態，30zl）
 * 用法：unshare -rn node trend-s1/check/old.js trend|trend-s1 test|review-30h|…。退出碼：0 都對，1 不對，2 用法不對。加 --make 印出新的 roster-old.js（兩個資料夾印的要一樣）
 * 口徑（30zn-2 更正，以前寫的 38／442 是錯的）：test.js 有 262 項，222 項自己逐條印，40 項它自己不印（18 個手算價位、22 個示範畫面狀態），另外印 2 行整組摘要。畫面上看得到 224 行，其中只有 222 行是單獨的檢查
 * 　其他六支 218 項都逐條印，所以一組 480 項是 440 項逐條、40 項不印，外加 2 行整組摘要
 * 　不印的 40 項由 echo.js 另外跑一次、從外面讓它印出來，跟名單「test 全部印出」逐條核對（262 項加 2 行整組摘要）。凍結的檔案一個字都沒改
 */
'use strict';
const path = require('path'), { spawnSync } = require('child_process'), { roll } = require('./gauge.js'), LIST = { test: 262, 'review-30h': 33, 'review-30j': 25, 'review-30l': 29, 'review-30n': 45, 'review-30p': 45, 'review-30r': 41 }, DIRS = ['trend', 'trend-s1'], ALL = 'test 全部印出', GROUP = /^(共 18 個手算價位|示範畫面的狀態都跟名稱一致)/;
const rows = out => out.split('\n').filter(x => /^ *[✓✗]/.test(x)).map(x => ({ good: x.trim()[0] === '✓', key: x.trim().replace(/^(✓ 正確|✗ 錯誤|[✓✗])[ 　]/, '').replace(/　→ .*$/, '') }));
const check = (name, out, code, signal) => { const l = rows(out), end = out.split('\n').filter(x => x.trim()).pop() || '', n = LIST[name === ALL ? 'test' : name], bad = roll(l, require('./roster-old.js')[name]); if (signal) bad.push(`被 ${signal} 中止`); if (code !== 0) bad.push(`退出碼 ${code}`); if (end !== `通過 ${n} 項，失敗 0 項` && end !== `${n} 項中，錯誤 0 項`) bad.push(`結尾不是 ${n} 項、零錯誤：${end.slice(0, 60)}`); const no = l.filter(x => !x.good); if (no.length) bad.push(`沒過：${no.map(x => x.key).join('、')}`); const group = /^test/.test(name) ? l.filter(x => GROUP.test(x.key)).length : 0; return { seen: l.length - group, group, quiet: n - (l.length - group), n, bad }; };
const run = (d, name) => { const f = path.join(__dirname, '..', '..', d, `${name === ALL ? 'test' : name}.js`); return spawnSync(process.execPath, [...(name === ALL ? ['--require', path.join(__dirname, 'echo.js')] : []), f], { encoding: 'utf8', maxBuffer: 1e9, env: { ...process.env, ECHO: name === ALL ? f : '' } }); };
module.exports = { check };
if (require.main === module) {
  const [d, name] = process.argv.slice(2);
  if (d === '--make') { const o = {}; for (const k of [...Object.keys(LIST), ALL]) { const l = DIRS.map(x => { const r = run(x, k); return r.status === 0 ? rows(r.stdout).map(y => y.key) : null; }); if (!l[0] || !l[1] || l[0].join('\n') !== l[1].join('\n') || new Set(l[0]).size !== l[0].length) { console.error(`${k} 沒過、兩個資料夾不同或有同名，不能當名單`); process.exit(1); } o[k] = l[0]; }
    console.log(`/*\n * 原測試每一支印出來的檢查：文字和順序。old.js 拿它逐條核對。由 old.js --make 產生，不要手改\n */\n'use strict';\nmodule.exports = {\n${Object.entries(o).map(([k, l]) => `  ${JSON.stringify(k)}: [\n${l.map(x => `    ${JSON.stringify(x)},\n`).join('')}  ],\n`).join('')}};`); process.exit(0); }
  if (!DIRS.includes(d) || !LIST[name]) { console.log('請給 trend 或 trend-s1，和一支測試的名稱'); process.exit(2); }
  let bad = 0; const one = k => { const r = run(d, k), t = check(k, r.stdout, r.status, r.signal); if (t.bad.length) { bad = 1; console.log(r.stdout.split('\n').filter(x => /✗/.test(x)).join('\n') + r.stderr); } console.log(`${t.bad.length ? '✗ 不對' : '完整'}　${d}/${k}：應有 ${t.n} 項，逐條 ${t.seen} 項${t.group ? `，另外 ${t.group} 行整組摘要` : ''}${t.bad.length ? `：${t.bad.join('；')}` : t.quiet ? `，都對得上；${t.quiet} 項它自己不印，看下一行` : '，都對得上'}`); };
  one(name); if (name === 'test') one(ALL); process.exitCode = bad;
}
