/*
 * 驗收工具的試驗台（repro-30zh.js、repro-30zj.js、test-zh.js、test-zj.js 共用），可以拿來試任何一版。全部是替代品，不碰真正的診斷。
 * sim：直接呼叫某一版 soak.js 的規則，時鐘、工作、等待、記憶體都可以控制。模擬時間，不抵任何真正經過的時間
 * soakRun：把某一版的 long-run.js 放進兩個可控時鐘、固定答案的環境裡跑。模擬時間，不抵任何真正經過的時間
 * gaugeRun：把某一版的 mutate.js 搬到暫存資料夾，測試程式全部換成替身，看它怎麼判定
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process'), { SUITES } = require('./gauge.js');
const JOBS = ['正常', '連缺 60 日', 'daily', 'ok', 'delay', 'recon', 'fix', 'cal', 'tick', 'read', 'stop', 'sleep', 'nohist', 'reopen'];   // 自己寫一份，不跟被測的拿
/*
 * soak 是那一版的函式。at：{ 計時器第幾毫秒以後的第一次等待: [日曆時鐘走多少, 計時器走多少] }；lag(要等多久, 現在) 改每次等待；
 * cost(第幾次, 現在)、answer(第幾次, 第幾種) 改每次計算；names、first 改名單和基準答案；mem、gc、stop 照字面
 */
async function sim(soak, minutes, o) {
  o = o || {}; let wall = 1.8e12, mono = 5000, i = 0, samples = 0; const ev = Object.entries(o.at || {}).map(([k, v]) => [+k, v]), log = [], go = (a, b) => { wall += a; mono += b == null ? a : b; }, first = o.first || (o.names || JOBS).map((_, k) => `答案${k}`);
  const jobs = (o.names || JOBS).map((nm, k) => [nm, () => { const q = i++, c = o.cost ? o.cost(q, mono - 5000) : 300; if (Array.isArray(c)) go(c[0], c[1]); else go(c); return o.answer ? o.answer(q, k) : first[k]; }]);
  const r = await soak(minutes, jobs, first, { wall: () => wall, mono: () => mono, nap: async ms => { const e = ev[0] && mono - 5000 >= ev[0][0] ? ev.shift()[1] : null; if (e) go(e[0], e[1]); else go(o.lag ? o.lag(ms, mono - 5000) : ms); }, mem: () => (o.mem ? o.mem(samples++) : 50), gc: o.gc !== false, hardMs: 5000, simulated: true, stopped: o.stop && (() => o.stop(mono - 5000)), log: s => log.push(s) });
  return { ...r, log, asked: i };
}
async function soakRun(dir, minutes, o) {
  o = o || {}; let wall = Date.parse('2026-12-26T01:00:00Z'), mono = 1e6, n = 0; const out = [], file = path.join(dir, 'check', 'long-run.js'), step = (w, m) => { wall += w; mono += m == null ? w : m; };
  class Clock extends Date { static now() { return wall; } }
  const base = [], calc = v => { step(o.cost || 100); return v; }, scene = id => ({ id }), LIMIT = { hardMs: 5000, wakeMs: 90000 }, fake = { 'fake.js': { fromInput: () => base, diagnose: l => calc(l === base ? '正常的答案' : '連缺的答案'), sel: {} }, 'demo.js': { SCENES: [{}], build: () => ({ inp: { d1: { days: [] } }, now: 0 }) }, 'scenes.js': { SCENES: JOBS.slice(2).map(scene), build: s => ({ print: calc(s.id), marks: {} }), send: () => ({}), versions: () => ({}), verify: () => null }, 'evidence.js': { digest: v => v }, 'guard.js': { LIMIT } };
  const proc = { argv: ['', '', String(minutes)], exitCode: 0, on() {}, exit(c) { this.exitCode = c; throw new Error('exit'); }, hrtime: { bigint: () => BigInt(Math.round(mono * 1e6)) }, memoryUsage: () => ({ heapUsed: 50 * 1048576 }) };
  const wait = (f, ms) => { const e = (o.naps || [])[n++]; step(e ? e[0] : ms, e ? e[1] : ms); setImmediate(f); }, req = f => fake[path.basename(f)] || (f.startsWith('.') ? require(path.join(dir, 'check', f)) : require(f));
  let ended; const end = new Promise(r => { ended = r; }), src = fs.readFileSync(file, 'utf8');
  new Function('require', '__dirname', 'process', 'Date', 'setTimeout', 'console', 'global', src)(req, path.join(dir, 'check'), proc, Clock, wait, { log: s => out.push(s) }, { gc() {} });
  // 沒有新的等待、也沒有新的輸出，就是跑完了
  const look = (a, quiet) => setImmediate(() => { const b = n + out.length; if (b !== a) look(b, 0); else if (quiet > 50) ended(); else look(b, quiet + 1); }); look(-1, 0); await end;
  return { code: proc.exitCode, out, last: out[out.length - 1] || '' };
}

// 替身的內容。每一支照名單印出該有的標題和項數，再照種類改壞一個地方。mark 是這一支要抓的那一處：副本裡少了 mark 就印斷言失敗
const MARK = ['scenes.js', "sign(plot(c)) !== m.plot) ? 'plot' : null;"], ONE = 'ZF6 不核對畫圖資料', PAGE1 = '頁面 方向不標上次', PMARK = ['index.html', "fresh.live ? '' : '（上次）'"];
// 這一段在替身程式裡執行。kind 種類，me 這一支的 [標題, 項數, 有沒有中斷欄, 要寫明的模式]
function act(kind, me, mark) {
  const [title, n, col, mode] = me, hit = !require('fs').readFileSync(require('path').join(process.env.S1DIR, mark[0]), 'utf8').includes(mark[1]), out = s => console.log(s);
  const list = (bad, cut, id) => { for (let i = 0; i < n - bad - cut; i++) out(`✓　替身　第 ${i + 1} 項`); for (let i = 0; i < bad; i++) out(`✗ 錯誤　${id || 'ZF9'}　替身斷言`); for (let i = 0; i < cut; i++) out('！ 測具中斷　ZF8　替身　→ 壞了'); if (mode) out(mode); };
  const sum = (bad, cut, z) => { z = z || {}; out(`\n${z.title || title}：${z.n == null ? n : z.n} 項，錯誤 ${bad} 項${col ? `，測具中斷 ${cut} 項` : ''}`); }, end = (bad, cut) => { process.exitCode = bad || cut ? 1 : 0; }, run = (bad, cut, id) => { list(bad, cut, id); sum(bad, cut); end(bad, cut); };
  const kinds = {
    好: () => run(0, 0), 抓到: () => run(hit ? 1 : 0, 0), 只錯矩陣: () => run(1, 0, '矩陣'), 有摘要但退出非零: () => { run(0, 0); process.exitCode = 1; }, 只有中斷: () => run(0, 1), 中斷卻退出零: () => { run(0, 1); process.exitCode = 0; },
    沒有摘要: () => list(0, 0), 被中止: () => { run(0, 0); process.kill(process.pid, 'SIGKILL'); }, 一項都沒測: () => sum(0, 0, { n: 0 }), 缺瀏覽器: () => { out('測具中斷：browserType.launch: Executable does not exist'); process.exit(3); },
    看環境的瀏覽器: () => { if (process.env.FAKE_BROWSER) run(hit ? 1 : 0, 0); else kinds.缺瀏覽器(); },
    改壞才中斷: () => { if (hit) throw new Error('當掉'); run(0, 0); }, 改壞才有斷言又中斷: () => run(hit ? 1 : 0, hit ? 1 : 0), 印了斷言就當掉: () => { if (hit) { out('✗ 錯誤　ZF9　替身斷言'); throw new Error('當掉'); } run(0, 0); }, 帳過期才抓到: () => run(hit ? 1 : 0, 0, 'ZF6'),
    只跑一項: () => { out('✓　替身　第 1 項'); if (mode) out(mode); sum(0, 0, { n: 1 }); }, 標題是別組的: () => { list(0, 0); sum(0, 0, { title: '別組' }); }, 先報錯再報沒錯: () => { list(0, 0); sum(2, 0); sum(0, 0); }, 摘要以後還有輸出: () => { run(0, 0); out('後面又印了一行'); },
    逐條比摘要少一項: () => { for (let i = 0; i < n - 1; i++) out(`✓　替身　第 ${i + 1} 項`); if (mode) out(mode); sum(0, 0); }, 沒寫是快速組: () => { for (let i = 0; i < n; i++) out(`✓　替身　第 ${i + 1} 項`); sum(0, 0); }, 輸出被截斷: () => { list(0, 0); out(`\n${title}：${n} 項，錯`); },
    改壞才零項有錯: () => { if (!hit) return run(0, 0); out('✗ 錯誤　ZF9　替身斷言'); sum(1, 0, { n: 0 }); end(1, 0); }, 改壞才少跑: () => { if (!hit) return run(0, 0); out('✗ 錯誤　ZF9　替身斷言'); sum(1, 0, { n: 1 }); end(1, 0); },
  };
  kinds[kind]();
}
const stub = (f, kind) => `const S = ${JSON.stringify(SUITES)}, a = process.argv.slice(2).filter(x => x !== '--all'); (${act})(${JSON.stringify(kind)}, S[[${JSON.stringify(f)}, ...a].join(' ')] || ['替身', 3, true], ${JSON.stringify(f === 'test-page.js' ? PMARK : MARK)});`;
const BOOK = { 好: "process.stdout.write(require('fs').readFileSync(require('path').join(process.env.S1DIR, 'book.js'), 'utf8'));", 失敗: "throw new Error('帳算不出來');" };
/* set：{ 測試檔名: 替身名稱 }，沒寫的都用「好」；寫「刪掉」就是那個檔案不見了。check：驗收工具要從哪裡拿（預設就是那一版自己的）。twice：先在有瀏覽器的環境跑一次留下紀錄，再到沒有瀏覽器的環境用同一個紀錄檔跑第二次 */
function gaugeRun(dir, set, o) {
  o = o || {}; const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-')), tmp = path.join(home, 'trend-s1'), ck = path.join(tmp, 'check'), from = path.join(dir, 'check'); fs.mkdirSync(ck, { recursive: true });
  try {
    ['tt.js', 'war.css'].forEach(f => fs.writeFileSync(path.join(home, f), '')); fs.readdirSync(dir).filter(f => /\.(js|html)$/.test(f)).forEach(f => fs.copyFileSync(path.join(dir, f), path.join(tmp, f)));
    fs.readdirSync(from).filter(f => /\.js$/.test(f)).forEach(f => (/^test-/.test(f) ? ((set || {})[f] === '刪掉' ? 0 : fs.writeFileSync(path.join(ck, f), stub(f, (set || {})[f] || '好'))) : fs.copyFileSync(o.check && fs.existsSync(path.join(o.check, f)) ? path.join(o.check, f) : path.join(from, f), path.join(ck, f)))); fs.writeFileSync(path.join(ck, 'make-book.js'), BOOK[o.book || '好']);
    const env = { ...process.env }; ['S1DIR', 'S1CHECK', 'S1KEEP', 'FAKE_BROWSER'].forEach(k => delete env[k]); const keep = path.join(home, 'keep.txt'); if (o.keep || o.twice) env.S1KEEP = keep;
    const go = more => spawnSync(process.execPath, [path.join(ck, 'mutate.js'), o.part || 'core', o.name || (o.part === 'page' ? PAGE1 : ONE)], { env: { ...env, ...more }, encoding: 'utf8' }), files = () => [keep, `${keep}.core`, `${keep}.page`].filter(f => fs.existsSync(f)), text = () => files().map(f => fs.readFileSync(f, 'utf8')).join('');
    const one = o.twice ? go({ FAKE_BROWSER: '1' }) : null, was = text(), r = go(), now = text(); return { code: r.status, out: r.stdout + r.stderr, before: one && one.status, same: was === now, keep: now.trim().split('\n').filter(Boolean).map(x => JSON.parse(x)) };
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}
module.exports = { sim, soakRun, gaugeRun, JOBS, ONE };
