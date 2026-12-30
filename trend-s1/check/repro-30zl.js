/*
 * 30zl 的反例，可以拿來跑任何一版（要有 soak.js、gauge.js，也就是 30zi 以後）。用法：unshare -rn node trend-s1/check/repro-30zl.js [那一版的 trend-s1 資料夾]
 * 時鐘是模擬的，「真的訊號」那幾項是真的程式、真的作業系統訊號、假的時鐘，都不抵任何真正經過的時間。在修正前的 7bdcc92 會列出「還在」；修好以後都是「已擋下」，對照都要維持「是」
 */
'use strict';
const path = require('path'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), ck = path.join(dir, 'check'), { soak } = require(path.join(ck, 'soak.js')), G = require(path.join(ck, 'gauge.js')), { sim, realRun } = require('./stage.js'), { ROSTER } = require('./gauge.js'), S = 1000, MIN = 60000, CYC = 10 * MIN, list = [];
const add = async (w, f, want) => { let v; try { v = await f(); } catch (e) { v = ['測具中斷 ' + e.message]; } list.push([w, v[0], !!want, v[1] || '']); }, slow = l => { const q = l.slice(); return (_, t) => (q.length && t >= q[0][0] ? q.shift()[1] : 300); };
const run = async o => { const r = await sim(soak, 480, o); return [r.code === 0, `退出 ${r.code}　${r.runs} 次（常態 ${r.steady}、連算 ${r.burst}），取樣 ${r.slots} 段　${r.why.slice(0, 90)}`]; };
const WAYS = { 最後一次計算算到終點: {}, 最後一次等待等到終點: { cost: () => 199, lag: ms => ms || 1 } }, last = f => { let hit = false; return { mem: (i, go) => { if (i === 95) { hit = true; if (f) go(...f); } return 50; }, stop: () => !f && hit }; };
const X = 'test-x.js', L = ROSTER[X], read = (l, bad, c) => G.read(X, { out: `${l.join('\n')}\n\nX 補充：70 項，錯誤 ${bad} 項\n`, c }), flaw = t => `完整 ${t.full}　${(t.flaws || []).join('；').slice(0, 110)}`, up = L.map(x => `✓　${x}`);
(async () => {
  await add('對照：480 分鐘規格（模擬），中間沒事，退出 0', () => run(), true);
  await add('對照：常態有一次 6 秒、有一次 14.999 秒，退出 0', () => run({ cost: slow([[50 * MIN, 6 * S], [100 * MIN, 14999]]) }), true);
  for (const ms of [15000, 29000, 29999]) await add(`30zl-1 常態一次計算 ${ms / 1000} 秒，仍退出 0`, () => run({ cost: slow([[100 * MIN, ms]]) }));
  await add('30zl-1 每一輪常態四次不連續的 29 秒（共 192 次），仍退出 0', () => { const at = []; for (let c = 0; c < 48; c++) for (let i = 0; i < 4; i++) at.push([c * CYC + (i + 1) * 100 * S, 29 * S]); return run({ cost: slow(at) }); });
  await add('30zl-1 只有最後一輪，四次不連續的 14 秒，仍退出 0', () => run({ cost: slow([1, 2, 3, 4].map(i => [47 * CYC + i * 100 * S, 14 * S])) }));
  await add('對照：同一輪兩次 10 秒（超過的部分加起來剛好 10 秒），退出 0', () => run({ cost: slow([[100 * S, 10 * S], [200 * S, 10 * S]]) }), true);
  for (const [k, w] of Object.entries(WAYS)) {
    await add(`對照：${k}，沒事，退出 0`, () => run(w), true);
    await add(`30zl-2 ${k}，第 96 段取樣時被中止，仍退出 0`, () => run({ ...w, ...last() }));
    await add(`30zl-2 ${k}，第 96 段取樣時雙鐘跳 91 秒，仍退出 0`, () => run({ ...w, ...last([91 * S, 91 * S]) }));
    await add(`30zl-2 ${k}，第 96 段取樣時日曆時鐘跳 5 秒，仍退出 0`, () => run({ ...w, ...last([5 * S, 0]) }));
  }
  const real = async (on, sig) => { const r = await realRun(ck, 10, { on, sig }); return [r.code === 0, `退出 ${r.signal || r.code}　${/通過（/.test(r.text) ? '印了「通過」　' : ''}${r.last.slice(0, 60)}`]; };
  await add('對照：真的 long-run.js（假時鐘、10 分鐘）沒有訊號，退出 0', () => real({}), true);
  await add('30zl-2 真的 SIGTERM，在最後一段取樣時送到，仍退出 0', () => real({ sample: 8 }, 'SIGTERM'));
  await add('30zl-2 真的 SIGTERM，在統計印出來時送到，仍退出 0', () => real({ line: '日曆時鐘' }, 'SIGTERM'));
  await add('30zl-2 真的 SIGTERM，在最後一句印出來時送到，仍退出 0', () => real({ line: '短測 10 分鐘，只驗工具，不抵 8 小時）：' }, 'SIGTERM'));
  await add('30zl-2 真的 SIGKILL 在最後一句印出來時送到，輸出裡已經有「通過」兩個字', async () => { const r = await realRun(ck, 10, { on: { line: '短測 10 分鐘，只驗工具，不抵 8 小時）：' }, sig: 'SIGKILL' }); return [/通過/.test(r.text), `被 ${r.signal} 結束　${r.last.slice(0, 60)}`]; });
  await add('對照：70 條都照名單，算完整', () => { const t = read(up, 0, 0); return [t.full, flaw(t)]; }, true);
  await add('對照：照名單有一條失敗，算抓到', () => { const t = read(up.map((x, i) => (i === 3 ? `✗ 錯誤　${L[3]}　→ x` : x)), 1, 1); return [G.hits(t).length === 1, flaw(t)]; }, true);
  await add('30zl-3 連印 70 條相同的「✓　X1　same」，仍算完整', () => { const t = read(L.map(() => '✓　X1　same'), 0, 0); return [t.full, flaw(t)]; });
  await add('30zl-3 69 條重複加一條不存在的 FAKE 失敗，仍算抓到', () => { const t = read(L.map((_, i) => (i ? '✓　X1　same' : '✗ 錯誤　FAKE　x')), 1, 1); return [G.hits(t).length > 0, flaw(t)]; });
  await add('30zl-3 換掉一條、數量不變，仍算完整', () => { const t = read(up.map((x, i) => (i === 5 ? '✓　X9　別的' : x)), 0, 0); return [t.full, flaw(t)]; });
  await add('30zl-3 少一條、另一條印兩次，仍算完整', () => { const t = read(up.map((x, i) => (i === 5 ? up[4] : x)), 0, 0); return [t.full, flaw(t)]; });
  let bad = 0; list.forEach(([w, v, want, more]) => { const good = v === want; if (!good) bad++; console.log(`${good ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}　｜${more}`); });
  console.log(`30zl 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
})();
