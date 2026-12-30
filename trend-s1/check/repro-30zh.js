/*
 * 30zh 的反例，可以拿來跑任何一版。用法：unshare -rn node trend-s1/check/repro-30zh.js [那一版的 trend-s1 資料夾]
 * 全部用模擬時鐘和替身測試，不抵任何真正經過的時間。在修正前的 70bf080 會列出「還在」；修好以後都是「已擋下」，對照都要維持「是」
 */
'use strict';
const path = require('path'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), { soakRun, gaugeRun } = require('./stage.js'), list = [], add = async (w, f, want) => { let v; try { v = await f(); } catch (e) { v = ['測具中斷 ' + e.message]; } list.push([w, v[0], !!want, v[1] || '']); };
const S = 1000, soak = async (min, naps) => { const r = await soakRun(dir, min, { naps }); return [r.code === 0, `退出 ${r.code}　${r.last}`]; }, gauge = (set, o) => { const r = gaugeRun(dir, set, o); return [r.code === 0, `退出 ${r.code}　${(l => l.find(x => /^[✓✗]/.test(x)) || l.find(x => /未改的副本|什麼都沒跑/.test(x)) || l.pop())(r.out.trim().split('\n'))}`]; };
(async () => {
  await add('對照：三分鐘短測，中間沒有中斷，算通過', () => soak(3), true);
  await add('30zh-1 第一次等待，日曆時鐘走 92 秒、計時器只走 5 秒，仍算通過', () => soak(3, [[92 * S, 5 * S]]));
  await add('30zh-1 日曆時鐘直接跨過終點（181 秒）、只算了一次，仍算通過', () => soak(3, [[181 * S, 5 * S]]));
  await add('30zh-1 兩個時鐘一起走 91 秒，仍算通過', () => soak(10, [[91 * S, 91 * S]]));
  await add('30zh-1 日曆時鐘倒退 30 秒，仍算通過', () => soak(3, [[-30 * S, 5 * S]]));
  await add('30zh-1 每次等待都拖成 20 秒、次數只剩四分之一，仍算通過', () => soak(3, Array.from({ length: 60 }, () => [20 * S, 20 * S])));
  await add('對照：對照組都好、改壞那一處有斷言抓到，算通過', () => gauge({ 'test-zf.js': '抓到' }), true);
  for (const k of ['只錯矩陣', '有摘要但退出非零', '被中止', '一項都沒測']) await add(`30zh-2 對照組有一支「${k}」，仍報全過`, () => gauge({ 'test-zf.js': '抓到', 'test-s1.js': k }));
  await add('30zh-2 只印了斷言就當掉、沒跑完的測試，仍算抓到', () => gauge({ 'test-zf.js': '印了斷言就當掉' }));
  await add('30zh-2 發布帳重建失敗、只有跟舊帳對不上的斷言，仍算抓到', () => gauge({ 'test-zf.js': '帳過期才抓到' }, { book: '失敗' }));
  await add('30zh-2 名稱打錯、一處都沒跑，仍算通過', () => gauge({}, { name: '沒有這一處' }));
  await add('30zh-2 對照組只有中斷，仍報全過（原本就擋得住）', () => gauge({ 'test-zf.js': '抓到', 'test-z.js': '只有中斷' }));
  await add('30zh-2 頁面組缺瀏覽器，仍報全過（原本就擋得住）', () => gauge({ 'test-page.js': '缺瀏覽器' }, { part: 'page' }));
  let bad = 0; list.forEach(([w, v, want, more]) => { const good = v === want; if (!good) bad++; console.log(`${good ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}　｜${more}`); });
  console.log(`30zh 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
})();
