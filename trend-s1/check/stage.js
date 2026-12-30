/*
 * 驗收工具的試驗台（repro-30zh.js、repro-30zj.js、test-zh.js、test-zj.js 共用），可以拿來試任何一版。全部是替代品，不碰真正的診斷。
 * sim：直接呼叫某一版 soak.js 的規則，時鐘、工作、等待、記憶體都可以控制。模擬時間，不抵任何真正經過的時間
 * soakRun：把某一版的 long-run.js 放進兩個可控時鐘、固定答案的環境裡跑。模擬時間，不抵任何真正經過的時間
 * realRun：真的開一個 long-run.js（或 long-go.js）程式，診斷換成替身、時鐘換成自己走的，再把真的作業系統訊號送進去
 * gaugeRun：把某一版的 mutate.js 搬到暫存資料夾，測試程式全部換成替身，看它怎麼判定
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync, spawn } = require('child_process'), { SUITES, ROSTER, BOOKISH } = require('./gauge.js');
const JOBS = ['正常', '連缺 60 日', 'daily', 'ok', 'delay', 'recon', 'fix', 'cal', 'tick', 'read', 'stop', 'sleep', 'nohist', 'reopen'];   // 自己寫一份，不跟被測的拿
/*
 * soak 是那一版的函式。at：{ 計時器第幾毫秒以後的第一次等待: [日曆時鐘走多少, 計時器走多少] }；lag(要等多久, 現在) 改每次等待；
 * cost(第幾次, 現在)、answer(第幾次, 第幾種) 改每次計算；names、first 改名單和基準答案；mem(第幾次取樣, 讓時鐘走)、gc、stop(現在) 照字面；say(印出的一行, 讓時鐘走) 在每印一行時呼叫
 */
async function sim(soak, minutes, o) {
  o = o || {}; let wall = 1.8e12, mono = 5000, i = 0, samples = 0; const ev = Object.entries(o.at || {}).map(([k, v]) => [+k, v]), log = [], go = (a, b) => { wall += a; mono += b == null ? a : b; }, first = o.first || (o.names || JOBS).map((_, k) => `答案${k}`);
  const jobs = (o.names || JOBS).map((nm, k) => [nm, () => { const q = i++, c = o.cost ? o.cost(q, mono - 5000) : 300; if (Array.isArray(c)) go(c[0], c[1]); else go(c); return o.answer ? o.answer(q, k) : first[k]; }]);
  const r = await soak(minutes, jobs, first, { wall: () => wall, mono: () => mono, nap: async ms => { const e = ev[0] && mono - 5000 >= ev[0][0] ? ev.shift()[1] : null; if (e) go(e[0], e[1]); else go(o.lag ? o.lag(ms, mono - 5000) : ms); }, mem: () => (o.mem ? o.mem(samples++, go) : 50), gc: o.gc !== false, hardMs: o.hardMs || 5000, simulated: !o.plain, id: o.id, note: o.note, stopped: o.stop && (() => o.stop(mono - 5000)), log: s => { log.push(s); if (o.say) o.say(s, go); } });
  return { ...r, log, asked: i };
}
async function soakRun(dir, minutes, o) {
  o = o || {}; let wall = Date.parse('2026-12-26T01:00:00Z'), mono = 1e6, n = 0; const out = [], file = path.join(dir, 'check', 'long-run.js'), step = (w, m) => { wall += w; mono += m == null ? w : m; };
  class Clock extends Date { static now() { return wall; } }
  const base = [], calc = v => { step(o.cost || 100); return v; }, scene = id => ({ id }), LIMIT = { hardMs: 5000, wakeMs: 90000 }, fake = { 'fake.js': { fromInput: () => base, diagnose: l => calc(l === base ? '正常的答案' : '連缺的答案'), sel: {} }, 'demo.js': { SCENES: [{}], build: () => ({ inp: { d1: { days: [] } }, now: 0 }) }, 'scenes.js': { SCENES: JOBS.slice(2).map(scene), build: s => ({ print: calc(s.id), marks: {} }), send: () => ({}), versions: () => ({}), verify: () => null }, 'evidence.js': { digest: v => v }, 'guard.js': { LIMIT } };
  const proc = { argv: ['', '', String(minutes)], exitCode: 0, hear: [], on(e, f) { if (e === 'exit') this.hear.push(f); }, env: {}, version: process.version, exit(c) { this.exitCode = c; throw new Error('exit'); }, hrtime: { bigint: () => BigInt(Math.round(mono * 1e6)) }, memoryUsage: () => ({ heapUsed: 50 * 1048576 }) };
  const wait = (f, ms) => { const e = (o.naps || [])[n++]; step(e ? e[0] : ms, e ? e[1] : ms); setImmediate(f); }, req = f => fake[path.basename(f)] || (f.startsWith('.') ? require(path.join(dir, 'check', f)) : require(f));
  let ended; const end = new Promise(r => { ended = r; }), src = fs.readFileSync(file, 'utf8');
  new Function('require', '__dirname', 'process', 'Date', 'setTimeout', 'console', 'global', src)(req, path.join(dir, 'check'), proc, Clock, wait, { log: s => out.push(s) }, { gc() {} });
  // 沒有新的等待、也沒有新的輸出，就是跑完了
  const look = (a, quiet) => setImmediate(() => { const b = n + out.length; if (b !== a) look(b, 0); else if (quiet > 50) ended(); else look(b, quiet + 1); }); look(-1, 0); await end; proc.hear.forEach(f => f(proc.exitCode));
  return { code: proc.exitCode, out, last: out[out.length - 1] || '' };
}

/*
 * 真的程式、真的訊號。每次計算讓時鐘走 300 毫秒，所以 480 分鐘的規格幾秒就走完；時間是假的，不抵任何真正經過的時間。
 * o：tool（預設 long-run.js）、args、sig 訊號、on 什麼時候送：{ sample: 第幾次取樣 }、{ calc: 第幾次計算 }、{ line: 印出的那一行裡有這幾個字 }
 */
const PRE = `const P = JSON.parse(process.env.REALRUN), c0 = Date.now(); if (/long-run\\.js$/.test(process.argv[1])) { let w = c0, m = 1e6, s = 0; const lg = console.log, go = ms => { w += ms; m += ms; }, kill = () => process.kill(process.pid, P.sig);
  Date.now = () => w; process.hrtime.bigint = () => BigInt(Math.round(m * 1e6)); global.setTimeout = (f, ms) => { go(ms || 0); return setImmediate(f); }; let q = 0; global.REAL = () => { go(300); if (P.on.calc === ++q) kill(); };
  global.gc = () => { if (P.on.sample === ++s) kill(); }; console.log = x => { lg(x); if (P.on.line && String(x).includes(P.on.line)) kill(); }; }
  if (/long-go\\.js$/.test(process.argv[1])) { if (P.os) require('os').platform = () => P.os; if (P.full) { const fs = require('fs'), wr = fs.writeSync; let dead = false; fs.writeSync = (fd, x, ...a) => { if (dead || String(x).includes(P.full)) { dead = true; throw Object.assign(new Error('滿了'), { code: 'ENOSPC' }); } return wr(fd, x, ...a); }; } if (P.nics) require('os').networkInterfaces = () => { throw new Error('uv_interface_addresses 1'); }; if (P.nets) { const fs = require('fs'), rd = fs.readFileSync; let k = -1; fs.readFileSync = (f, ...a) => { const m = String(f).match(/^\\/proc\\/self\\/net\\/(.+)$/); if (!m) return rd(f, ...a); if (m[1] === 'dev') k++; const x = P.nets[Math.min(k, P.nets.length - 1)][m[1]] || { err: 'ENOENT' }; if (x.text == null) throw Object.assign(new Error(x.err), { code: x.err }); return x.text; }; } let plus = 0; const d = Date.now, h = process.hrtime.bigint, w = process.stdout.write.bind(process.stdout); Date.now = () => d() + plus; process.hrtime.bigint = () => h.call(process.hrtime) + BigInt(plus) * 1000000n; process.stdout.write = (x, ...a) => { if (String(x).includes('結束紀錄')) plus = 60000 * (Number(process.argv[2]) + 1); return w(x, ...a); }; }`;
const FAKES = { 'fake.js': "const base = []; module.exports = { sel: {}, fromInput: () => base, diagnose: l => { REAL(); return l === base ? '正常的答案' : '連缺的答案'; } };", 'demo.js': 'module.exports = { SCENES: [{}], build: () => ({ inp: { d1: { days: [] } }, now: 0 }) };', 'scenes.js': `module.exports = { SCENES: ${JSON.stringify(JOBS.slice(2).map(id => ({ id })))}, build: s => { REAL(); return { print: s.id, marks: {} }; }, send: () => ({}), versions: () => ({}), verify: () => null };`, 'evidence.js': 'module.exports = { digest: v => v };', 'guard.js': 'module.exports = { LIMIT: { hardMs: 5000 } };' };
function realRun(dir, minutes, o) {
  o = { on: {}, ...o }; const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zl-')), tmp = path.join(home, 'trend-s1'), ck = path.join(tmp, 'check'), out = path.join(home, 'run.txt'); fs.mkdirSync(ck, { recursive: true }); Object.entries(FAKES).forEach(([f, x]) => fs.writeFileSync(path.join(tmp, f), x)); fs.writeFileSync(path.join(home, 'pre.js'), PRE);
  ['soak.js', 'long-run.js', 'long-go.js'].forEach(f => { const a = path.join(dir, f); if (fs.existsSync(a)) fs.copyFileSync(a, path.join(ck, f)); }); const go = o.tool === 'long-go.js', env = { ...process.env, NODE_OPTIONS: `--require ${path.join(home, 'pre.js')}`, REALRUN: JSON.stringify({ sig: o.sig || 'SIGTERM', on: o.on, nics: !!o.nics, nets: o.nets, os: o.os, full: o.full }) }; delete env.LONGID; delete env.LONGCALLS; (o.before || (() => {}))(out);
  return new Promise(done => {
    let text = ''; const p = spawn(process.execPath, [...(go ? [] : ['--expose-gc']), path.join(ck, o.tool || 'long-run.js'), String(minutes), ...(go ? [out] : [])], { env }), add = d => { text += d; if (o.outer && text.includes(o.outer)) { o.outer = ''; p.kill(o.sig || 'SIGTERM'); } }; p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('close', (code, signal) => { const file = go && fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '', calls = go && fs.existsSync(`${out}.calls`) ? fs.readFileSync(`${out}.calls`, 'utf8') : ''; if (o.after) o.after(out, ck, env); fs.rmSync(home, { recursive: true, force: true }); done({ code, signal, text, file, calls, last: text.trim().split('\n').pop() }); });
  });
}

/*
 * 一整份長測證據（30zn 用）：拿某一版的 soak.js 用模擬時鐘跑完，收下它自己寫的逐次紀錄和印出來的字，配上結束紀錄、程序狀態、外面量的時間。
 * 之後想改哪裡就改哪裡，再交給那一版 long-go.js 的 judge()。neo：這一版的紀錄有沒有編號、指紋（30zn 以後）。forge：硬寫成通過
 */
async function bundle(soak, minutes, o) {
  o = o || {}; const id = o.id || 'a1a1a1a1a1a1a1a1', rows = [], w0 = 1.8e12, r = await sim(soak, minutes, { ...o, id, plain: true, note: x => rows.push(JSON.parse(JSON.stringify(x))) }), neo = !!rows[0].t, pass = { state: 'pass', code: 0, why: '' };
  const rec = { id, minutes, ...(o.forge ? pass : { state: r.state, code: r.code, why: r.why }), stopped: false, began: w0 - 100, ended: w0 + r.ran.wall + 100, ran: r.ran, runs: r.runs, slots: r.slots, gc: true }; if (o.forge && neo) { const e = rows[rows.length - 1]; e.state = 'pass'; e.code = 0; rows[0].hardMs = 5000; }
  return { rows, rec, neo, log: r.log, code: o.forge ? 0 : r.code, signal: null, stopped: false, id, minutes, outer: { a: [w0 - 5000, 0], b: [w0 + r.ran.wall + 5000, r.ran.mono + 10000] }, from: w0 - 5000, tail: '\n', raw: '' };
}
// 組成 judge() 要的樣子。改過逐次紀錄以後，指紋和筆數預設也一起改對（等於連摘要一起改），免得只靠指紋就擋下；loose 就是不一起改
function pack(b, loose) {
  const calls = b.rows.map(x => `${typeof x === 'string' ? x : JSON.stringify(x)}\n`).join('') + b.raw, { why, ...rest } = b.rec, seal = loose || { rows: b.rows.length, sha: require('crypto').createHash('sha256').update(calls).digest('hex') }, rec = b.neo ? { ...rest, ...seal, why } : { ...rest, why };
  // 30zo 以前直接收 code、signal 這幾欄；30zp 以後收 start（開始那一筆）和 proc（程序狀態那一筆）。兩種都給，那一版自己取
  const zero = '0'.repeat(64), net = at => ({ id: b.id, at, dev: ['lo'], v4: '沒有路由', v6: '沒有路由' }), start = { id: b.id, minutes: b.minutes, at: new Date(b.from).toISOString(), node: 'v22.0.0', os: 'linux 6.1.0 x64', cpus: 4, net: net(b.from), soak: zero, run: zero, go: zero, code: zero }, proc = { id: b.id, code: b.code, signal: b.signal, stopped: b.stopped, outer: b.outer, net: net(b.outer ? b.outer.b[0] : 0) };
  return { text: `${b.log.join('\n')}\n結束紀錄　${JSON.stringify(rec)}${b.tail}`, calls, code: b.code, signal: b.signal, id: b.id, minutes: b.minutes, stopped: b.stopped, outer: b.outer, start, proc: JSON.parse(JSON.stringify(proc)) };
}

// 替身的內容。每一支照名單印出該有的標題和項數，再照種類改壞一個地方。mark 是這一支要抓的那一處：副本裡少了 mark 就印斷言失敗
const MARK = ['scenes.js', "sign(plot(c)) !== m.plot) ? 'plot' : null;"], ONE = 'ZF6 不核對畫圖資料', PAGE1 = '頁面 方向不標上次', PMARK = ['index.html', "fresh.live ? '' : '（上次）'"];
// 這一段在替身程式裡執行。kind 種類，me 這一支的 [標題, 項數, 有沒有中斷欄, 要寫明的模式]，names 是固定名單，bookish 是跟帳有關的編號
function act(kind, me, mark, names, bookish) {
  const [title, n, col, mode] = me, hit = !require('fs').readFileSync(require('path').join(process.env.S1DIR, mark[0]), 'utf8').includes(mark[1]), out = s => console.log(s);
  // 照固定名單逐條印。錯的挑編號相符的那一條（沒指定就挑第一條跟帳無關的行為），中斷的從最後面挑
  const idOf = x => x.split('　')[0], FAIL = names.some(x => idOf(x) === 'ZF2') ? 'ZF2' : idOf(names.find(x => !bookish.includes(idOf(x)) && !['矩陣', 'V5-11'].includes(idOf(x))) || names[0]);
  const rows = (bad, cut, id) => { const l = names.map(x => ['✓', x]); let b = bad, c = cut; l.forEach(x => { if (b && idOf(x[1]) === (id || FAIL)) { x[0] = '✗ 錯誤'; b--; } }); l.slice().reverse().forEach(x => { if (c && x[0] === '✓') { x[0] = '！ 測具中斷'; c--; } }); return l; };
  const show = l => { l.forEach(([s, x]) => out(`${s}　${x}${s === '✓' ? '' : '　→ 替身'}`)); if (mode) out(mode); }, list = (bad, cut, id) => show(rows(bad, cut, id)), wrong = () => out(`✗ 錯誤　${rows(1, 0).find(x => x[0] !== '✓')[1]}　→ 替身`);
  const sum = (bad, cut, z) => { z = z || {}; out(`\n${z.title || title}：${z.n == null ? n : z.n} 項，錯誤 ${bad} 項${col ? `，測具中斷 ${cut} 項` : ''}`); }, end = (bad, cut) => { process.exitCode = bad || cut ? 1 : 0; }, run = (bad, cut, id) => { list(bad, cut, id); sum(bad, cut); end(bad, cut); };
  const kinds = {
    好: () => run(0, 0), 抓到: () => run(hit ? 1 : 0, 0), 只錯矩陣: () => run(1, 0, '矩陣'), 有摘要但退出非零: () => { run(0, 0); process.exitCode = 1; }, 只有中斷: () => run(0, 1), 中斷卻退出零: () => { run(0, 1); process.exitCode = 0; },
    沒有摘要: () => list(0, 0), 被中止: () => { run(0, 0); process.kill(process.pid, 'SIGKILL'); }, 一項都沒測: () => sum(0, 0, { n: 0 }),
    七十條都一樣: () => { show(names.map(() => ['✓', names[0]])); sum(0, 0); }, 換掉一條: () => { show(names.map((x, i) => ['✓', i === 5 ? 'X9　名單上沒有的檢查' : x])); sum(0, 0); }, 重複一條少一條: () => { show(names.map((x, i) => ['✓', i === 5 ? names[4] : x])); sum(0, 0); }, 順序對調: () => { show(names.map((x, i) => ['✓', names[i === 4 ? 5 : i === 5 ? 4 : i]])); sum(0, 0); }, 編號對文字不對: () => { show(names.map((x, i) => ['✓', i === 5 ? `${idOf(x)}　別的文字` : x])); sum(0, 0); },
    改壞才有假編號: () => { if (!hit) return run(0, 0); show(names.map((x, i) => (i === names.length - 1 ? ['✗ 錯誤', 'FAKE　不存在的檢查'] : ['✓', names[0]]))); sum(1, 0); end(1, 0); }, 改壞才多一條假的: () => { if (!hit) return run(0, 0); show(names.map((x, i) => (i === 3 ? ['✗ 錯誤', 'FAKE　不存在的檢查'] : ['✓', x]))); sum(1, 0); end(1, 0); }, 缺瀏覽器: () => { out('測具中斷：browserType.launch: Executable does not exist'); process.exit(3); },
    看環境的瀏覽器: () => { if (process.env.FAKE_BROWSER) run(hit ? 1 : 0, 0); else kinds.缺瀏覽器(); },
    改壞才中斷: () => { if (hit) throw new Error('當掉'); run(0, 0); }, 改壞才有斷言又中斷: () => run(hit ? 1 : 0, hit ? 1 : 0), 印了斷言就當掉: () => { if (hit) { wrong(); throw new Error('當掉'); } run(0, 0); }, 帳過期才抓到: () => run(hit ? 1 : 0, 0, 'ZF6'),
    只跑一項: () => { out(`✓　${names[0]}`); if (mode) out(mode); sum(0, 0, { n: 1 }); }, 標題是別組的: () => { list(0, 0); sum(0, 0, { title: '別組' }); }, 先報錯再報沒錯: () => { list(0, 0); sum(2, 0); sum(0, 0); }, 摘要以後還有輸出: () => { run(0, 0); out('後面又印了一行'); },
    逐條比摘要少一項: () => { show(rows(0, 0).slice(0, -1)); sum(0, 0); }, 沒寫是快速組: () => { names.forEach(x => out(`✓　${x}`)); sum(0, 0); }, 輸出被截斷: () => { list(0, 0); out(`\n${title}：${n} 項，錯`); },
    改壞才零項有錯: () => { if (!hit) return run(0, 0); wrong(); sum(1, 0, { n: 0 }); end(1, 0); }, 改壞才少跑: () => { if (!hit) return run(0, 0); wrong(); sum(1, 0, { n: 1 }); end(1, 0); },
  };
  kinds[kind]();
}
const stub = (f, kind) => `const S = ${JSON.stringify(SUITES)}, R = ${JSON.stringify(ROSTER)}, k = [${JSON.stringify(f)}, ...process.argv.slice(2).filter(x => x !== '--all')].join(' '); (${act})(${JSON.stringify(kind)}, S[k] || ['替身', 3, true], ${JSON.stringify(f === 'test-page.js' ? PMARK : MARK)}, R[k] || ['A　甲', 'A　乙', 'A　丙'], ${JSON.stringify(BOOKISH)});`;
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
module.exports = { sim, soakRun, realRun, bundle, pack, gaugeRun, JOBS, ONE };
