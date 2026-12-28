/*
 * repro-30zp.js 以後共用：拿一組例子（在 damage.js）去跑任何一版（要有 --check，也就是 30zo 以後）。參數從命令列拿：[那一版的 trend-s1 資料夾 [輸出檔]]
 * 不給輸出檔：用那一版的 long-go.js 跑一次 10 分鐘的規格（時鐘和診斷是替身，不抵任何真正經過的時間），拿存下來的兩個檔當正本。給輸出檔：拿那一次真的短測的兩個檔當正本，要是同一版程式跑的
 * 每一例複製正本、改一處，走兩條路核對：直接呼叫 recheck()，和真的開一次 long-go.js --check。正本不動，有沒接住的例外就算不符；例子有第六格的，兩條路寫的原因也要對（30zv）。另外把各種網路表交給那一版的斷網檢查
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process'), stage = require('./stage.js'), { damage, reads } = require('./damage.js'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), ck = path.join(dir, 'check'), G = require(path.join(ck, 'long-go.js')), real = process.argv[3];
let n = 0, bad = 0, none = 0, thrown = 0; const say = (good, l) => { n++; if (!good) bad++; console.log(`${good ? '✓ 相符' : '✗ 不符'}　${l}`); };
const both = (FILES, tool, env, got, twin) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zp-')), f = path.join(tmp, 'x.txt'), a = JSON.parse(got.file.split('\n')[0].slice(3)), mine = { soak: a.soak, run: a.run, go: a.go, code: a.code }, neo = typeof a.net === 'object';
  FILES.forEach(c => { if (c[4] && !neo) { none++; return; } const x = damage(got, c, twin); let v; try { v = G.recheck(x.file, x.calls, mine); } catch (e) { thrown++; v = { code: '當掉', why: e.message }; } fs.writeFileSync(f, x.file); fs.writeFileSync(`${f}.calls`, x.calls); const r = spawnSync(process.execPath, [path.join(tool, 'long-go.js'), '--check', f], { encoding: 'utf8', env }), burst = /^\s+at .*:\d+:\d+/m.test(r.stderr); if (burst) thrown++; const talk = !c[5] || (c[5](String(v.why)) && c[5](r.stdout)); say(v.code === c[2] && r.status === c[2] && !burst && talk, `${c[0]}　${c[1]}　應該 ${c[2]}，函式 ${v.code}、--check 退出 ${r.status}${burst ? '（沒接住的例外）' : ''}${talk ? '' : '（原因不對）'}　${String(v.why).slice(0, c[5] ? 400 : 100)}`); });
  fs.rmSync(tmp, { recursive: true, force: true });
};
async function go(who, FILES, NETS, sizes) {
  const twin = await stage.realRun(ck, 10, { tool: 'long-go.js' }), look = f => ({ file: fs.readFileSync(f, 'utf8'), calls: fs.readFileSync(`${f}.calls`, 'utf8') });
  if (real) both(FILES, ck, process.env, look(real), twin); else for (const m of sizes || [10]) { if (sizes) console.log(`── ${m} 分鐘的規格 ──`); await stage.realRun(ck, m, { tool: 'long-go.js', after: (f, tool, env) => both(FILES, tool, env, look(f), twin) }); }
  // 30zo 的斷網檢查收三段文字，讀不到就是 null；之後收一個讀檔的函式
  NETS.forEach(([k, what, want, x]) => { const get = reads(x), t = f => (get(f).text == null ? null : get(f).text), why = G.probe ? G.probe(get).why : G.offline(t('dev'), t('route'), t('ipv6_route')); say((why === '') === want, `網路　${k}：${what}　應該${want ? '放行' : '擋下'}，實際${why ? `擋下（${why}）` : '放行'}`); });
  console.log(`${who} 反例：${n} 項，${bad} 個不符${none ? `；另有 ${none} 項是那一版沒有的欄位，沒跑` : ''}${thrown ? `；當掉 ${thrown} 次` : ''}`); process.exitCode = bad ? 1 : 0;
}
module.exports = { go };
