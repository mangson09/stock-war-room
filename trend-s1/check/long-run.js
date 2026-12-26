/*
 * 長時間測試工具：真的連續跑，不快轉。8 小時的正式長跑還沒有核准、沒有執行。
 * 用法：unshare -rn node --expose-gc trend-s1/check/long-run.js 分鐘數。只有 480 是正式長測，其他都是短測，只驗工具
 * 輪流算「正常」「連缺 60 日」和示範頁十二個情境，每一次都核對答案跟開始時逐字相同（情境要通過發布端的帳，警戒清單包在裡面）
 * 負載、取樣、時間連續和判定的規則都在 soak.js。退出碼：0 通過，1 失敗，2 用法不對，3 未完成
 */
'use strict';
const path = require('path'), need = f => require(path.join(__dirname, '..', f)), F = need('fake.js'), X = need('demo.js'), D = need('scenes.js'), EV = need('evidence.js'), { LIMIT } = need('guard.js'), { soak } = require('./soak.js'), min = Number(process.argv[2]);
if (!(min > 0 && min <= 480)) { console.log('請給 1 到 480 的分鐘數'); process.exit(2); }
const m = X.build(X.SCENES[0]), r = F.fromInput(m.inp), ds = m.inp.d1.days, gap = new Set(ds.slice(-80, -20)), hole = r.filter(x => !(x.type === 'bars' && x.tf === 'd1' && gap.has(x.day))), fd = { seq: 1, at: 5, data: 1 };
const calc = l => () => EV.digest(F.diagnose(l, F.sel, m.now)), scene = s => () => { const o = D.build(s), e = D.verify({ key: s.id, ...D.send(o), versions: D.versions(s.id, fd, o.marks) }, fd); if (e) throw new Error(`${s.id} 沒通過：${e}`); return o.print; };
const jobs = [['正常', calc(r)], ['連缺 60 日', calc(hole)], ...D.SCENES.map(s => [s.id, scene(s)])], first = jobs.map(([, f]) => f()); let stop = false; ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stop = true; }));
soak(min, jobs, first, {
  wall: () => Date.now(), mono: () => Number(process.hrtime.bigint()) / 1e6, nap: ms => new Promise(k => setTimeout(k, ms)), stopped: () => stop, hardMs: LIMIT.hardMs,
  gc: !!global.gc, mem: () => { if (global.gc) global.gc(); return process.memoryUsage().heapUsed / 1048576; }, log: s => console.log(s),
}).then(o => { process.exitCode = o.code; if (stop) process.exit(o.code); }).catch(e => { console.log(`失敗：工具自己出錯 ${e.message}`); process.exitCode = 1; });
