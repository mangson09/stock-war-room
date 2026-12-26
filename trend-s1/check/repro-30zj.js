/*
 * 30zj 的反例，可以拿來跑任何一版（要有 soak.js、gauge.js，也就是 30zi 以後）。用法：unshare -rn node trend-s1/check/repro-30zj.js [那一版的 trend-s1 資料夾]
 * 全部用模擬時鐘和替身測試，不抵任何真正經過的時間。在修正前的 1063814 會列出「還在」；修好以後都是「已擋下」，對照都要維持「是」
 */
'use strict';
const path = require('path'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), { soak } = require(path.join(dir, 'check', 'soak.js')), { sim, gaugeRun, JOBS } = require('./stage.js'), S = 1000, MIN = 60000, CYC = 10 * MIN, list = [];
const add = async (w, f, want) => { let v; try { v = await f(); } catch (e) { v = ['測具中斷 ' + e.message]; } list.push([w, v[0], !!want, v[1] || '']); }, burst = t => t % CYC >= 9 * MIN;
const run = async o => { const r = await sim(soak, 480, o); return [r.code === 0, `退出 ${r.code}　${r.runs} 次（常態 ${r.steady}、連算 ${r.burst}）　${r.why.slice(0, 90)}`]; }, gauge = (set, o) => { const r = gaugeRun(dir, set, o); return [r.code === 0, `退出 ${r.code}　${(l => l.find(x => /^[✓✗]/.test(x)) || l.find(x => /舊紀錄|什麼都沒跑/.test(x)) || l.pop())(r.out.trim().split('\n')).slice(0, 150)}`]; };
(async () => {
  await add('對照：480 分鐘規格（模擬），中間沒事，算通過', () => run(), true);
  await add('對照：一步裡兩個時鐘剛好差 2 秒，算通過', () => run({ at: { [100 * MIN]: [7 * S, 5 * S] } }), true);
  await add('對照：常態每 6.25 秒一次、每輪 87 次，算通過', () => run({ lag: ms => (ms ? ms + 1250 : 0) }), true);
  await add('30zj-1 中途兩個時鐘一起空 89 秒，仍算通過', () => run({ at: { [100 * MIN]: [89 * S, 89 * S] } }));
  await add('30zj-1 最後一分鐘只連算 3 秒，再等 57 秒到終點，仍算通過', () => run({ cost: () => 200, at: { [479 * MIN + 3 * S]: [57 * S, 57 * S] } }));
  await add('30zj-1 最後一分鐘只連算 3 秒，再等 60 秒直接跨過終點，仍算通過', () => run({ cost: () => 200, at: { [479 * MIN + 3 * S]: [60 * S, 60 * S] } }));
  await add('30zj-1 每一輪都只連算 3 秒，再空 57 秒，仍算通過', () => run({ cost: () => 200, lag: (ms, t) => (burst(t) && t % CYC >= 9 * MIN + 3 * S && t % CYC < 9 * MIN + 10 * S ? 57 * S : ms) }));
  await add('30zj-1 連算期間每次都停 3 秒（每一次都不長，加起來九成沒在算），仍算通過', () => run({ lag: (ms, t) => (burst(t) && !ms ? 3 * S : ms) }));
  await add('30zj-2 一開始就只給 13 種工作，仍算通過', () => run({ names: JOBS.slice(0, 13) }));
  await add('30zj-2 給 14 個，但有一種重複，仍算通過', () => run({ names: JOBS.map((x, i) => (i === 13 ? JOBS[12] : x)) }));
  await add('30zj-2 給 14 個，但有一種被換掉，仍算通過', () => run({ names: JOBS.map((x, i) => (i === 13 ? '別的' : x)) }));
  await add('30zj-2 有一種工作沒有基準答案，仍算通過', () => run({ first: JOBS.map((_, i) => (i === 5 ? undefined : `答案${i}`)) }));
  await add('30zj-2 常態每 6.3 秒一次、每輪 86 次（不到八成），仍算通過', () => run({ lag: ms => (ms ? ms + 1300 : 0) }));
  await add('對照：對照組完整、改壞那一處有完整的測試抓到，算通過', () => gauge({ 'test-zf.js': '抓到' }), true);
  await add('30zj-3 有瀏覽器時留下的紀錄，拿到沒有瀏覽器的環境再跑一次，仍報全過', () => { const r = gaugeRun(dir, { 'test-page.js': '看環境的瀏覽器' }, { part: 'page', twice: true }); if (r.before !== 0) throw new Error(`第一次就沒過 ${r.before}`); return [r.code === 0, `退出 ${r.code}　${r.out.trim().split('\n').pop().slice(0, 150)}`]; });
  for (const k of ['只跑一項', '標題是別組的', '先報錯再報沒錯', '摘要以後還有輸出', '逐條比摘要少一項']) await add(`30zj-4 對照組有一支「${k}」，仍報全過`, () => gauge({ 'test-zf.js': '抓到', 'test-x.js': k }));
  for (const k of ['改壞才零項有錯', '改壞才少跑', '改壞才有斷言又中斷']) await add(`30zj-4 改壞以後「${k.slice(3)}」，仍算完整抓到`, () => gauge({ 'test-zf.js': k }));
  let bad = 0; list.forEach(([w, v, want, more]) => { const good = v === want; if (!good) bad++; console.log(`${good ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}　｜${more}`); });
  console.log(`30zj 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
})();
