/*
 * 長時間測試工具：真的連續跑，不快轉。8 小時的正式長跑還沒有核准、沒有執行。
 * 用法：unshare -rn node --expose-gc trend-s1/check/long-run.js 分鐘數
 * 每 10 分鐘一個循環：前 9 分鐘照平常負載（每 5 秒算一次），後 1 分鐘不停地算。輪流算「正常」「連缺 60 日」和示範頁十二個情境
 * 每一次都核對答案跟開始時逐字相同（情境要通過發布端的帳，警戒清單包在裡面）。每 5 分鐘印一行：真正經過多久、次數、P95、記憶體
 * 立刻停並判失敗：答案或警戒跟開始時不同；程式出錯；連續 3 次超過 5 秒。結束時再看記憶體：後四分之一的平均高過第二個四分之一的 1.25 倍加 5 MB 就判失敗
 * 兩次計算中間空了 90 秒以上（機器休眠）會記下來，那段不算連續
 */
'use strict';
const path = require('path'), need = f => require(path.join(__dirname, '..', f)), F = need('fake.js'), X = need('demo.js'), D = need('scenes.js'), EV = need('evidence.js'), { LIMIT } = need('guard.js'), min = Number(process.argv[2]);
if (!(min > 0 && min <= 480)) { console.log('請給 1 到 480 的分鐘數'); process.exit(2); }
const m = X.build(X.SCENES[0]), r = F.fromInput(m.inp), ds = m.inp.d1.days, gap = new Set(ds.slice(-80, -20)), hole = r.filter(x => !(x.type === 'bars' && x.tf === 'd1' && gap.has(x.day))), fd = { seq: 1, at: 5, data: 1 };
const calc = l => () => EV.digest(F.diagnose(l, F.sel, m.now)), scene = s => () => { const o = D.build(s), e = D.verify({ key: s.id, ...D.send(o), versions: D.versions(s.id, fd, o.marks) }, fd); if (e) throw new Error(`${s.id} 沒通過：${e}`); return o.print; };
const jobs = [['正常', calc(r)], ['連缺 60 日', calc(hole)], ...D.SCENES.map(s => [s.id, scene(s)])], first = jobs.map(([, f]) => f()), nap = ms => new Promise(k => setTimeout(k, ms)), pct = (l, q) => (l.length ? l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))].toFixed(0) : '—'), avg = l => l.reduce((a, b) => a + b, 0) / l.length;
(async () => {
  const t0 = Date.now(), c0 = process.hrtime.bigint(), end = t0 + min * 60000, all = [], mem = [], every = Math.min(300000, min * 60000 / 8); let next = t0, part = [], i = 0, late = 0, row = 0, slept = 0, last = t0, why = '';
  while (Date.now() < end && !why) {
    const now = Date.now(), k = i++ % jobs.length; if (now - last > LIMIT.wakeMs) slept++; last = now;
    const a = process.hrtime.bigint(); try { if (jobs[k][1]() !== first[k]) why = `${jobs[k][0]}：答案跟開始時不同`; } catch (e) { why = `${jobs[k][0]}：${e.message}`; }
    const t = Number(process.hrtime.bigint() - a) / 1e6; all.push(t); part.push(t); if (t > LIMIT.hardMs) { late++; if (++row >= 3) why = '連續 3 次超過 5 秒'; } else row = 0;
    if (Date.now() >= next) { global.gc && global.gc(); mem.push(process.memoryUsage().heapUsed / 1048576); console.log(`${new Date().toISOString()}　經過 ${((Date.now() - t0) / 60000).toFixed(1)} 分　${part.length} 次　P95 ${pct(part, 0.95)} 毫秒　記憶體 ${mem[mem.length - 1].toFixed(0)} MB`); part = []; next += every; }
    await nap((Date.now() - t0) % 600000 < 540000 ? Math.max(0, 5000 - t) : 0);
  }
  const q = Math.floor(mem.length / 4), b = q ? avg(mem.slice(q, 2 * q)) : 0, z = q ? avg(mem.slice(-q)) : 0; if (!why && q && z > b * 1.25 + 5) why = `記憶體上升：${b.toFixed(0)} → ${z.toFixed(0)} MB`;
  console.log(`時鐘經過 ${((Date.now() - t0) / 60000).toFixed(2)} 分，計時器經過 ${(Number(process.hrtime.bigint() - c0) / 6e10).toFixed(2)} 分；${all.length} 次；P50 ${pct(all, 0.5)}　P95 ${pct(all, 0.95)}　最久 ${pct(all, 1)} 毫秒；超過 5 秒 ${late} 次；中途休眠 ${slept} 次；${why ? '失敗：' + why : '每一次的答案和警戒都跟開始時相同'}`); process.exitCode = why ? 1 : 0;
})();
