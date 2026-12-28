/*
 * 長時間測試工具：真的連續跑，不快轉。只有 480 是正式長測，其他都是短測，只驗工具。正式長測一律用 long-go.js 開，它會存原始輸出、核對結束紀錄才下結論
 * 用法：unshare -rn node --expose-gc trend-s1/check/long-run.js 分鐘數。這一支自己不印「通過」兩個字，免得被中途截走
 * 輪流算「正常」「連缺 60 日」和示範頁十二個情境，每一次都核對答案跟開始時逐字相同（情境要通過發布端的帳，警戒清單包在裡面）
 * 負載、取樣、時間連續和判定的規則都在 soak.js。最後一行是「結束紀錄」，程式真的要離開時才寫；沒有這一行、或它跟退出碼對不上，都不算跑完。退出碼：0 規則都符合，1 失敗，2 用法不對，3 未完成
 */
'use strict';
const fs = require('fs'), crypto = require('crypto'), path = require('path'), need = f => require(path.join(__dirname, '..', f)), F = need('fake.js'), X = need('demo.js'), D = need('scenes.js'), EV = need('evidence.js'), { LIMIT } = need('guard.js'), { soak } = require('./soak.js'), min = Number(process.argv[2]);
if (!(min > 0 && min <= 480)) { console.log('請給 1 到 480 的分鐘數'); process.exit(2); }
const m = X.build(X.SCENES[0]), r = F.fromInput(m.inp), ds = m.inp.d1.days, gap = new Set(ds.slice(-80, -20)), hole = r.filter(x => !(x.type === 'bars' && x.tf === 'd1' && gap.has(x.day))), fd = { seq: 1, at: 5, data: 1 };
const calc = l => () => EV.digest(F.diagnose(l, F.sel, m.now)), scene = s => () => { const o = D.build(s), e = D.verify({ key: s.id, ...D.send(o), versions: D.versions(s.id, fd, o.marks) }, fd); if (e) throw new Error(`${s.id} 沒通過：${e}`); return o.print; };
const jobs = [['正常', calc(r)], ['連缺 60 日', calc(hole)], ...D.SCENES.map(s => [s.id, scene(s)])], first = jobs.map(([, f]) => f()); let stop = false, done = null; ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stop = true; }));
// 逐次紀錄（long-go.js 給檔名才寫）：格式見 soak.js 的 SHAPE，每一筆都帶這次的編號。邊寫邊算整份的指紋，寫進結束紀錄，跟輸出綁在一起
const began = Date.now(), turn = ms => new Promise(k => setTimeout(() => setImmediate(k), ms)), book = process.env.LONGCALLS ? fs.openSync(process.env.LONGCALLS, 'wx') : 0, seal = crypto.createHash('sha256'); let rows = 0;
process.on('exit', code => {
  let o = done || { state: code === 1 ? 'fail' : 'incomplete', code: code || 3, why: '沒有跑到結論就離開' }; if (stop && o.state === 'pass') o = { ...o, state: 'incomplete', code: 3, why: '定案以後、離開以前被外面中止' };
  process.exitCode = o.code; console.log(`結束紀錄　${JSON.stringify({ id: process.env.LONGID || '', minutes: min, state: o.state, code: o.code, stopped: stop, began, ended: Date.now(), ran: o.ran || null, runs: o.runs || 0, slots: o.slots || 0, gc: !!global.gc, rows, sha: seal.digest('hex'), why: o.why })}`);
});
// 每次等待都多繞一圈，讓已經送到的中止訊號先被收進來
soak(min, jobs, first, {
  wall: () => Date.now(), mono: () => Number(process.hrtime.bigint()) / 1e6, nap: turn, stopped: () => stop, hardMs: LIMIT.hardMs, id: process.env.LONGID || '', note: o => { const l = JSON.stringify(o) + '\n'; rows++; seal.update(l); if (book) fs.writeSync(book, l); },
  gc: !!global.gc, mem: () => { if (global.gc) global.gc(); return process.memoryUsage().heapUsed / 1048576; }, log: s => console.log(s),
}).then(async o => { await turn(0); done = o; process.exitCode = o.code; }).catch(e => { console.log(`失敗：工具自己出錯 ${e.message}`); process.exitCode = 1; });
