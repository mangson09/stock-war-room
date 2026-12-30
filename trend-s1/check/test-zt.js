/*
 * 30zt：驗收工具第七輪的正反例。用法：unshare -rn node trend-s1/check/test-zt.js [--all]
 * ZT1 缺證據說未完成（3），真的失敗說失敗（1），兩邊不混：缺基準不能說答案變了；缺分鐘數不能讓同一次的真錯不見；不知道是哪一次就不能定罪
 * 例子在 damage.js 的 PROOF。時鐘是假的，跑過不代表跑過任何長測
 */
'use strict';
const path = require('path'), fs = require('fs'), tools = process.env.S1CHECK || __dirname, { recheck } = require(path.join(tools, 'long-go.js')), stage = require('./stage.js'), { PROOF, damage } = require('./damage.js'), { spawnSync } = require('child_process');
let n = 0, bad = 0, crash = 0; const ok = async (id, what, f) => { n++; let v, e; try { v = await f(); } catch (x) { e = x; } if (e) { crash++; console.log(`！ 測具中斷　${id}　${what}　→ ${process.env.STACK ? e.stack : e.message}`); } else if (v !== true) { bad++; console.log(`✗ 錯誤　${id}　${what}　→ ${JSON.stringify(v)}`); } else if (process.argv.includes('--all')) console.log(`✓　${id}　${what}`); };
const all = o => { const l = Object.entries(o).filter(([, v]) => v !== true).map(([k, v]) => [k, v === undefined ? null : v]); return l.length ? l : true; }, NAME = { 0: 'pass', 1: 'fail', 3: 'incomplete' }, LAST = '驗收結果那一行跟重算的不同', at = k => { const c = PROOF.find(x => x[1] === k); if (!c) throw new Error(`沒有這一例：${k}`); return c; };
const BLAME = /答案跟開始時不同|前後答案不同|測試錯誤|連續 3 次超過 5 秒|記憶體上升/;
(async () => {
  const cli = {}, pick = ['兩個檔都沒動', '少最後一格（摘要重算）', '空陣列（摘要沒改）', '基準最後兩格對調（摘要重算）', '分鐘數刪掉，沒有別的錯', '分鐘數刪掉，又有一次出錯（摘要沒改）', '分鐘數壞物件，又連續三次超過 5 秒（摘要重算）', '基準少最後一格，又有一次出錯（摘要重算）', '編號刪掉，又有一次出錯（摘要重算）'];
  const twin = await stage.realRun(tools, 10, { tool: 'long-go.js' }), got = await stage.realRun(tools, 10, { tool: 'long-go.js', after: (f, ck, env) => { const x = { file: fs.readFileSync(f, 'utf8'), calls: fs.readFileSync(`${f}.calls`, 'utf8') }; try { pick.forEach(k => { const y = damage(x, at(k), twin); fs.writeFileSync(`${f}.x`, y.file); fs.writeFileSync(`${f}.x.calls`, y.calls); const r = spawnSync(process.execPath, [path.join(ck, 'long-go.js'), '--check', `${f}.x`], { encoding: 'utf8', env }); cli[k] = { code: r.status, out: r.stdout, err: r.stderr }; }); } catch (e) { cli.error = e.message; } } });
  const start = (() => { try { return JSON.parse(got.file.split('\n')[0].slice(3)); } catch (e) { return {}; } })(), mine = { soak: start.soak, run: start.run, go: start.go, code: start.code }, go = c => { const x = damage(got, c, twin); try { return recheck(x.file, x.calls, mine); } catch (e) { return { code: '當掉', state: '', why: e.message }; } };
  // 未完成的原因裡不能指名任何一種失敗；失敗的原因要指名
  for (const c of PROOF) await ok('ZT1', `${c[0]}：${c[1]}，要退出 ${c[2]}`, () => { if (got.code !== 0) return `正本沒有跑出來：${got.last}`; const v = go(c), other = v.why.split('；').filter(x => x !== LAST).join('；'); return (v.code === c[2] && v.state === NAME[c[2]] && !!other === (c[2] !== 0) && BLAME.test(v.why) === (c[2] === 1)) || [v.code, v.why.slice(0, 200)]; });
  await ok('ZT1', '失敗要說是哪一種錯，也要說還缺什麼；未完成要說缺什麼', () => { if (got.code !== 0) return '正本沒有跑出來'; const no = (k, ...re) => { const w = go(at(k)).why.split('；').filter(y => y !== LAST).join('；'); return re.every(r => r.test(w)) || w.slice(0, 300); }; return all({
    缺一格: no('少最後一格（摘要重算）', /沒有基準答案：reopen/), 對調: no('基準最後兩格對調（摘要重算）', /基準答案的順序跟工作對不上/), 兩個開頭: no('開頭出現兩次，第二筆的基準不同（摘要重算）', /開頭有 2 筆/), 沒開頭: no('沒有開頭那一筆（摘要重算）', /第 1 筆/),
    缺分鐘: no('分鐘數刪掉，沒有別的錯', /開始那一筆：少了 minutes/, /不知道這一次是幾分鐘/), 出錯: no('分鐘數刪掉，又有一次出錯（摘要重算）', /^正常：測試錯誤；/, /少了 minutes/, /不知道這一次是幾分鐘/), 慢: no('分鐘數壞物件，又連續三次超過 5 秒（摘要沒改）', /^連續 3 次超過 5 秒；/, /minutes 的內容不對/), 答案: no('分鐘數刪掉，又有一次答案不同（摘要重算）', /^正常：答案跟開始時不同；/),
    兩缺: no('分鐘數刪掉，基準又少最後一格（摘要重算）', /沒有基準答案：reopen/, /不知道這一次是幾分鐘/), 兩種答案: no('基準空陣列，同一種工作又算出兩種答案（摘要重算）', /^正常：同一種工作前後答案不同；/, /沒有基準答案/), 缺編號: no('編號刪掉，又有一次出錯（摘要重算）', /不知道是哪一次，逐次紀錄沒辦法核對/) }); });
  await ok('ZT1', '缺分鐘數的時候，不拿 0 分鐘去比別的', () => { const w = go(at('分鐘數刪掉，沒有別的錯')).why; return !/ 0 分鐘/.test(w) || w; });
  await ok('ZT1', '真的開 --check 核對：0、1、3 跟應有的相同，錯誤那一邊是空的', () => cli.error || all(Object.fromEntries(pick.map(k => { const c = cli[k]; return [k, c && ((c.code === at(k)[2] && c.err === '' && /結論成立/.test(c.out) === (c.code === 0) && BLAME.test(c.out) === (c.code === 1)) || [c.code, c.out.slice(0, 200), c.err.slice(0, 200)])]; }))));
  console.log(`\nZT 補充（30zt）：${n} 項，錯誤 ${bad} 項，測具中斷 ${crash} 項`); process.exitCode = bad || crash ? 1 : 0;
})();
