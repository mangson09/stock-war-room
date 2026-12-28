/*
 * 30zr：驗收工具第六輪的正反例。用法：unshare -rn node trend-s1/check/test-zr.js [--all]
 * ZR1 平台不對、欄位錯型，核對要穩定說 0、1 還是 3，不能當掉；工具自己出錯退出 3，不跟失敗混在一起。ZR2 協定清單、介面表、路由表只剩殘片或標題不對，不放行
 * 例子在 damage.js。時鐘是假的，跑過不代表跑過任何長測
 */
'use strict';
const path = require('path'), fs = require('fs'), tools = process.env.S1CHECK || __dirname, { recheck, probe } = require(path.join(tools, 'long-go.js')), stage = require('./stage.js'), { ODD, WRECK, damage, reads } = require('./damage.js'), { spawnSync } = require('child_process');
let n = 0, bad = 0, crash = 0; const ok = async (id, what, f) => { n++; let v, e; try { v = await f(); } catch (x) { e = x; } if (e) { crash++; console.log(`！ 測具中斷　${id}　${what}　→ ${process.env.STACK ? e.stack : e.message}`); } else if (v !== true) { bad++; console.log(`✗ 錯誤　${id}　${what}　→ ${JSON.stringify(v)}`); } else if (process.argv.includes('--all')) console.log(`✓　${id}　${what}`); };
const all = o => { const l = Object.entries(o).filter(([, v]) => v !== true).map(([k, v]) => [k, v === undefined ? null : v]); return l.length ? l : true; }, NAME = { 0: 'pass', 1: 'fail', 3: 'incomplete' }, LAST = '驗收結果那一行跟重算的不同', at = (k, kind) => { const c = ODD.find(x => x[1] === k && (!kind || x[0] === kind)); if (!c) throw new Error(`沒有這一例：${k}`); return c; };
(async () => {
  const cli = {}, pick = [['對照', '兩個檔都沒動'], ['開始', '平台寫 darwin 24 arm64'], ['開始', 'id 換成壞物件'], ['開始', '多一欄，欄名裡有換行和「驗收結果　通過」'], ['程序', 'signal 換成壞物件'], ['結束', 'why 換成壞物件'], ['結束', '套了兩萬層'], ['逐次', '第一次計算的種類換成壞物件'], ['失敗', '連續三次超過 5 秒，原因又是壞物件'], ['失敗', '有一次出錯，錯誤的字裡有換行和「驗收結果　通過」']];
  const twin = await stage.realRun(tools, 10, { tool: 'long-go.js' }), got = await stage.realRun(tools, 10, { tool: 'long-go.js', after: (f, ck, env) => {
    const x = { file: fs.readFileSync(f, 'utf8'), calls: fs.readFileSync(`${f}.calls`, 'utf8') }, check = g => { const r = spawnSync(process.execPath, [path.join(ck, 'long-go.js'), '--check', g], { encoding: 'utf8', env }); return { code: r.status, out: r.stdout, err: r.stderr }; };
    try { pick.forEach(([kind, k]) => { const y = damage(x, at(k, kind), twin); fs.writeFileSync(`${f}.x`, y.file); fs.writeFileSync(`${f}.x.calls`, y.calls); cli[k] = check(`${f}.x`); }); fs.writeFileSync(`${f}.y`, x.file); fs.mkdirSync(`${f}.y.calls`); cli.資料夾 = check(`${f}.y`); } catch (e) { cli.error = e.message; } } });
  const start = (() => { try { return JSON.parse(got.file.split('\n')[0].slice(3)); } catch (e) { return {}; } })(), mine = { soak: start.soak, run: start.run, go: start.go, code: start.code }, go = c => { const x = damage(got, c, twin); try { return recheck(x.file, x.calls, mine); } catch (e) { return { code: '當掉', state: '', why: e.message }; } };
  // ── 30zr-1 平台和錯型 ──
  for (const c of ODD) await ok('ZR1', `${c[0]}：${c[1]}，要退出 ${c[2]}，不能當掉`, () => { if (got.code !== 0) return `正本沒有跑出來：${got.last}`; const v = go(c), other = v.why.split('；').filter(x => x !== LAST).join('；'); return (v.code === c[2] && v.state === NAME[c[2]] && !!other === (c[2] !== 0) && !/\n/.test(v.why)) || [v.code, v.why.slice(0, 200)]; });
  await ok('ZR1', '原因只說是哪一筆、哪一欄，不把壞內容抄出來', () => { if (got.code !== 0) return '正本沒有跑出來'; const no = (kind, k, re) => { const w = go(at(k, kind)).why.split('；').filter(y => y !== LAST).join('；'); return re.test(w) || w.slice(0, 200); }; return all({
    平台: no('開始', '平台寫 darwin 24 arm64', /^開始那一筆：os 的內容不對/), 版本: no('開始', 'Node 版本只剩一半', /^開始那一筆：node 的內容不對/), 編號: no('開始', 'id 換成壞物件', /^開始那一筆：id 的內容不對/), 欄名: no('開始', '多一欄，欄名裡有換行和「驗收結果　通過」', /^開始那一筆：多了 看不懂的欄名/), 訊號: no('程序', 'signal 換成壞物件', /^程序狀態那一筆：signal 的內容不對/),
    原因: no('結束', 'why 換成壞物件', /^結束紀錄的欄位不對：why 的內容不對/), 少: no('結束', '刪掉原因', /^結束紀錄的欄位不對：少了 why/), 陣列: no('結束', '整筆換成陣列', /^結束紀錄的欄位不對：不是一筆紀錄/), 空: no('結束', '整筆換成空的（null）', /^結束紀錄讀不出來/), 種類: no('逐次', '第一次計算的種類換成壞物件', /第 2 筆：看不出是哪一種/), 深: no('逐次', '第一次計算套了兩萬層', /第 2 筆讀不出來/),
    又慢: no('失敗', '連續三次超過 5 秒，原因又是壞物件', /^連續 3 次超過 5 秒；結束紀錄的欄位不對：why/), 出錯: no('失敗', '有一次出錯，工作名稱又是壞物件', /^有一次計算：壞了/), 自己說: no('失敗', '結束紀錄寫失敗，型別都對', /^答案不同/) }); });
  await ok('ZR1', '真的開 --check 核對：0、1、3 跟應有的相同，錯誤那一邊是空的，只印一行', () => cli.error || all(Object.fromEntries(pick.map(([kind, k]) => { const c = cli[k]; return [k, c && ((c.code === at(k, kind)[2] && c.err === '' && /^重新核對　[^\n]*\n$/.test(c.out) && /結論成立/.test(c.out) === (c.code === 0)) || [c.code, c.out.slice(0, 200), c.err.slice(0, 200)])]; }))));
  await ok('ZR1', '存檔打不開是「沒有結論」，退出 3，不是失敗', () => { const c = cli.資料夾; return cli.error || (c.code === 3 && c.err === '' && /^未完成，沒有結論：驗收工具自己出錯（EISDIR）/.test(c.out)) || c; });
  await ok('ZR1', '開跑前就發現不是 Linux：退出 2，不開始、不留檔', async () => { const r = await stage.realRun(tools, 10, { tool: 'long-go.js', os: 'darwin' }); return (r.code === 2 && r.file === '' && r.calls === '' && /os 的內容不對/.test(r.text) && !/開始　/.test(r.text)) || [r.code, r.text.slice(0, 200)]; });
  await ok('ZR1', '跑到一半硬碟滿了，寫不進去：退出 3，不是失敗，也沒有「通過」', async () => { const r = await stage.realRun(tools, 10, { tool: 'long-go.js', full: '第 2／8 段' }); return (r.code === 3 && /驗收工具自己出錯（ENOSPC）/.test(r.text) && !/驗收結果/.test(r.text) && !/\n\s+at /.test(r.text)) || [r.code, r.text.slice(-300)]; });
  await ok('ZR1', '輸出檔的資料夾不存在：退出 2，沒有開跑', () => { const r = spawnSync(process.execPath, [path.join(tools, 'long-go.js'), '1', path.join(tools, '沒有這個資料夾', 'x.txt')], { encoding: 'utf8' }); return (r.status === 2 && /開不了新的輸出檔（ENOENT）/.test(r.stdout) && r.stderr === '') || [r.status, r.stdout.slice(0, 200), r.stderr.slice(0, 200)]; });

  // ── 30zr-2 殘片 ──
  for (const [k, what, want, x] of WRECK) await ok('ZR2', `${k}：${what}，${want ? '放行' : '不放行'}`, () => { const r = probe(reads(x)); return ((r.why === '') === want && (want || (/不能確認/.test(r.why) && r.v4 === '' && r.v6 === ''))) || r; });
  await ok('ZR2', '確實沒有啟用的才寫沒有啟用', () => { const q = k => { const r = probe(reads(WRECK.find(x => x[1] === k)[3])); return [r.dev.join('、'), r.v4, r.v6].join(); }; return all({ 新: q('清單完整，沒有第六版') === 'lo,沒有路由,沒有啟用', 舊: q('清單完整，舊版多一欄 sp') === 'lo,沒有路由,沒有啟用', 空通道: q('有系統附的空通道，第四版只有標題，第六版沒有啟用') === 'lo、tunl0,沒有路由,沒有啟用' }); });
  const net = k => WRECK.find(x => x[1] === k)[3], run = (...l) => stage.realRun(tools, 10, { tool: 'long-go.js', nets: l.map(net) }), GOOD = '清單完整，沒有第六版';
  await ok('ZR2', '開跑前讀到殘片：退出 2，不開始、不留檔', async () => { const o = {}; for (const k of ['四欄的標題，最後一列只有 TCP', '標題是 broken，下面 TCP garbage', '四欄的標題，截在 TCPv', '第四版標題後半是 garbage，沒有資料', '介面表的兩行標題都是 BAD']) { const r = await run(k); o[k] = (r.code === 2 && r.file === '' && r.calls === '' && !/開始　/.test(r.text)) || [r.code, r.text.slice(0, 200)]; } return all(o); });
  await ok('ZR2', '跑完再查才讀到殘片：未完成；兩次都完整才通過', async () => { const g = await run(GOOD, GOOD), r = await run(GOOD, '剛好截在 TCP 那一行的行尾'); return all({ 完整: (g.code === 0 && (g.file.match(/"v6":"沒有啟用"/g) || []).length === 2) || g.last, 殘片: (r.code === 3 && /程序狀態那一筆：net 的內容不對/.test(r.last)) || [r.code, r.last.slice(0, 200)] }); });
  console.log(`\nZR 補充（30zr）：${n} 項，錯誤 ${bad} 項，測具中斷 ${crash} 項`); process.exitCode = bad || crash ? 1 : 0;
})();
