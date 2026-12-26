/*
 * 驗收工具的試驗台（repro-30zh.js 和 test-zh.js 共用），可以拿來試任何一版。全部是替代品，不碰真正的診斷。
 * soakRun：把某一版的 long-run.js 放進兩個可控時鐘、固定答案的環境裡跑。模擬時間，不抵任何真正經過的時間
 * gaugeRun：把某一版的 mutate.js 搬到暫存資料夾，測試程式全部換成替身，看它怎麼判定
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
async function soakRun(dir, minutes, o) {
  o = o || {}; let wall = Date.parse('2026-12-26T01:00:00Z'), mono = 1e6, n = 0; const out = [], file = path.join(dir, 'check', 'long-run.js'), step = (w, m) => { wall += w; mono += m == null ? w : m; };
  class Clock extends Date { static now() { return wall; } }
  const calc = v => { step(o.cost || 100); return v; }, scene = id => ({ id }), LIMIT = { hardMs: 5000, wakeMs: 90000 }, fake = { 'fake.js': { fromInput: () => [], diagnose: () => calc('同'), sel: {} }, 'demo.js': { SCENES: [{}], build: () => ({ inp: { d1: { days: [] } }, now: 0 }) }, 'scenes.js': { SCENES: Array.from({ length: 12 }, (_, i) => scene(`情境${i + 1}`)), build: s => ({ print: calc(s.id), marks: {} }), send: () => ({}), versions: () => ({}), verify: () => null }, 'evidence.js': { digest: v => v }, 'guard.js': { LIMIT } };
  const proc = { argv: ['', '', String(minutes)], exitCode: 0, on() {}, exit(c) { this.exitCode = c; throw new Error('exit'); }, hrtime: { bigint: () => BigInt(Math.round(mono * 1e6)) }, memoryUsage: () => ({ heapUsed: 50 * 1048576 }) };
  const wait = (f, ms) => { const e = (o.naps || [])[n++]; step(e ? e[0] : ms, e ? e[1] : ms); setImmediate(f); }, req = f => fake[path.basename(f)] || (f.startsWith('.') ? require(path.join(dir, 'check', f)) : require(f));
  let ended; const end = new Promise(r => { ended = r; }), src = fs.readFileSync(file, 'utf8');
  new Function('require', '__dirname', 'process', 'Date', 'setTimeout', 'console', 'global', src)(req, path.join(dir, 'check'), proc, Clock, wait, { log: s => out.push(s) }, { gc() {} });
  // 沒有新的等待、也沒有新的輸出，就是跑完了
  const look = (a, quiet) => setImmediate(() => { const b = n + out.length; if (b !== a) look(b, 0); else if (quiet > 50) ended(); else look(b, quiet + 1); }); look(-1, 0); await end;
  return { code: proc.exitCode, out, last: out[out.length - 1] || '' };
}

// 替身的內容。mark 是這一支要抓的那一處：副本裡少了 mark 就印斷言失敗
const MARK = "sign(plot(c)) !== m.plot) ? 'plot' : null;", ONE = 'ZF6 不核對畫圖資料', PAGE1 = '頁面 方向不標上次';
const STUB = {
  好: "console.log('替身：3 項，錯誤 0 項');",
  抓到: `const s = require('fs').readFileSync(require('path').join(process.env.S1DIR, 'scenes.js'), 'utf8'), bad = !s.includes(${JSON.stringify(MARK)}); if (bad) console.log('✗ 錯誤　ZF9　替身斷言'); console.log('替身：3 項，錯誤 ' + (bad ? 1 : 0) + ' 項，測具中斷 0 項'); process.exitCode = bad ? 1 : 0;`,
  只錯矩陣: "console.log('✗ 錯誤　矩陣　少一列　→ V5-11'); console.log('替身：3 項，錯誤 1 項'); process.exitCode = 1;",
  有摘要但退出非零: "console.log('替身：3 項，錯誤 0 項'); process.exitCode = 1;",
  只有中斷: "console.log('！ 測具中斷　ZF9　替身　→ 壞了'); console.log('替身：3 項，錯誤 0 項，測具中斷 1 項'); process.exitCode = 1;",
  中斷卻退出零: "console.log('替身：3 項，錯誤 0 項，測具中斷 1 項');",
  沒有摘要: "console.log('跑到一半');", 被中止: "console.log('替身：3 項，錯誤 0 項'); process.kill(process.pid, 'SIGKILL');", 一項都沒測: "console.log('替身：0 項，錯誤 0 項');",
  缺瀏覽器: "console.log('測具中斷：browserType.launch: Executable does not exist'); process.exit(3);",
  改壞才中斷: `const s = require('fs').readFileSync(require('path').join(process.env.S1DIR, 'scenes.js'), 'utf8'); if (!s.includes(${JSON.stringify(MARK)})) throw new Error('當掉'); console.log('替身：3 項，錯誤 0 項');`,
  改壞才有斷言又中斷: `const s = require('fs').readFileSync(require('path').join(process.env.S1DIR, 'scenes.js'), 'utf8'), bad = !s.includes(${JSON.stringify(MARK)}); if (bad) { console.log('✗ 錯誤　ZF9　替身斷言'); console.log('！ 測具中斷　ZF8　替身　→ 壞了'); } console.log('替身：3 項，錯誤 ' + (bad ? 1 : 0) + ' 項，測具中斷 ' + (bad ? 1 : 0) + ' 項'); process.exitCode = bad ? 1 : 0;`,
  印了斷言就當掉: `const s = require('fs').readFileSync(require('path').join(process.env.S1DIR, 'scenes.js'), 'utf8'); if (!s.includes(${JSON.stringify(MARK)})) { console.log('✗ 錯誤　ZF9　替身斷言'); throw new Error('當掉'); } console.log('替身：3 項，錯誤 0 項');`,
  帳過期才抓到: `const s = require('fs').readFileSync(require('path').join(process.env.S1DIR, 'scenes.js'), 'utf8'), bad = !s.includes(${JSON.stringify(MARK)}); if (bad) console.log('✗ 錯誤　ZF6　帳過期'); console.log('替身：3 項，錯誤 ' + (bad ? 1 : 0) + ' 項'); process.exitCode = bad ? 1 : 0;`,
};
const BOOK = { 好: "process.stdout.write(require('fs').readFileSync(require('path').join(process.env.S1DIR, 'book.js'), 'utf8'));", 失敗: "throw new Error('帳算不出來');" };
/* set：{ 測試檔名: 替身名稱 }，沒寫的都用「好」。check：驗收工具要從哪裡拿（預設就是那一版自己的） */
function gaugeRun(dir, set, o) {
  o = o || {}; const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-')), tmp = path.join(home, 'trend-s1'), ck = path.join(tmp, 'check'), from = path.join(dir, 'check'); fs.mkdirSync(ck, { recursive: true });
  try {
    ['tt.js', 'war.css'].forEach(f => fs.writeFileSync(path.join(home, f), '')); fs.readdirSync(dir).filter(f => /\.(js|html)$/.test(f)).forEach(f => fs.copyFileSync(path.join(dir, f), path.join(tmp, f)));
    fs.readdirSync(from).filter(f => /\.js$/.test(f)).forEach(f => (/^test-/.test(f) ? fs.writeFileSync(path.join(ck, f), STUB[(set || {})[f] || '好']) : fs.copyFileSync(o.check && fs.existsSync(path.join(o.check, f)) ? path.join(o.check, f) : path.join(from, f), path.join(ck, f)))); fs.writeFileSync(path.join(ck, 'make-book.js'), BOOK[o.book || '好']);
    const env = { ...process.env }; ['S1DIR', 'S1CHECK', 'S1KEEP'].forEach(k => delete env[k]); const keep = path.join(home, 'keep.txt'); if (o.keep) env.S1KEEP = keep;
    const r = spawnSync(process.execPath, [path.join(ck, 'mutate.js'), o.part || 'core', o.name || (o.part === 'page' ? PAGE1 : ONE)], { env, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr, keep: o.keep && fs.existsSync(keep) ? fs.readFileSync(keep, 'utf8').trim().split('\n').map(x => JSON.parse(x)) : [] };
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}
module.exports = { soakRun, gaugeRun, STUB, ONE };
