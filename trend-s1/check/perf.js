/*
 * 效能基線：分開看「程式自己用掉多少處理器時間」和「牆上時鐘過了多久」。兩個差很多，代表在排隊等處理器，不是程式變慢。
 * 用法：unshare -rn node trend-s1/check/perf.js [那一版的 trend-s1 資料夾] [同時跑幾個搶處理器的程式，用逗號分開，預設 0] [次數，預設 30]
 * 只量、不判定通過與否，也不改 5 秒的中止門檻
 */
'use strict';
const path = require('path'), os = require('os'), { spawn } = require('child_process'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), need = f => require(path.join(dir, f)), loads = (process.argv[3] || '0').split(',').map(Number), times = Number(process.argv[4] || 30);
const F = need('fake.js'), X = need('demo.js'), LIMIT = need('guard.js').LIMIT.hardMs, m = X.build(X.SCENES[0]), full = F.fromInput(m.inp), ds = m.inp.d1.days, gap = new Set(ds.slice(-80, -20)), hole = full.filter(x => !(x.type === 'bars' && x.tf === 'd1' && gap.has(x.day)));
const nap = ms => new Promise(r => setTimeout(r, ms)), pick = (l, q) => l[Math.min(l.length - 1, Math.floor(l.length * q))], ms = v => v.toFixed(0).padStart(5);
(async () => {
  console.log(`Node ${process.version}，${os.cpus().length} 個處理器（${os.cpus()[0].model.trim()}），可用 ${os.availableParallelism ? os.availableParallelism() : '?'} 個；${full.length} 筆紀錄；中止門檻 ${LIMIT} 毫秒`);
  for (let i = 0; i < 5; i++) F.diagnose(full, F.sel, m.now);      // 暖機，不計入
  for (const k of loads) {
    const busy = Array.from({ length: k }, () => spawn('sh', ['-c', 'while :; do :; done'])); await nap(k ? 800 : 0);
    for (const [name, r] of [['正常', full], ['連缺 60 日', hole]]) {
      const wall = [], cpu = []; for (let i = 0; i < times; i++) { const c = process.cpuUsage(), t = performance.now(); F.diagnose(r, F.sel, m.now); wall.push(performance.now() - t); const u = process.cpuUsage(c); cpu.push((u.user + u.system) / 1000); await nap(0); }
      const s = a => a.slice().sort((x, y) => x - y), w = s(wall), c = s(cpu); console.log(`旁邊同時跑 ${String(k).padStart(2)} 個　${name}　時鐘 P50 ${ms(pick(w, 0.5))}　P95 ${ms(pick(w, 0.95))}　最久 ${ms(w[w.length - 1])}　｜　處理器 P50 ${ms(pick(c, 0.5))}　P95 ${ms(pick(c, 0.95))}　｜　超過門檻 ${wall.filter(x => x > LIMIT).length}／${times}`);
    }
    busy.forEach(b => b.kill('SIGKILL')); await nap(200);
  }
})();
