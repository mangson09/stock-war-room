/*
 * 長測的規則（long-run.js 用）。時鐘、等待、記憶體都從外面給，所以可以用模擬時鐘驗規則；模擬跑完不抵任何真正經過的時間。
 * 三種結果分開：通過 0；失敗 1（答案或警戒不同、程式出錯、連續 3 次超過 5 秒、記憶體上升）；未完成 3（時間不連續、取樣或負載不足、被中止）。
 *
 * 時間連續：開始、每次算之前、算完、每次等待回來、結束，都同時讀兩個時鐘（日曆時鐘、只會往前的計時器）。
 *   倒退、一步相差超過 2 秒、累計相差超過「2 秒或經過時間的萬分之五取大的」、一步空了 90 秒以上（89.999 秒可以，90 秒不行），都是未完成，當場停，不拼接。
 * 循環：每 10 分鐘，前 9 分鐘常態（每 5 秒一次），後 1 分鐘連算。不到 10 分鐘的短測照比例縮成一個循環。
 * 取樣：每 5 分鐘一段（短測是總長的八分之一），每段都要有計算，結束時收一筆 P95 和記憶體。
 * 份量：每個循環的常態至少要有應有次數的八成；整分鐘的連算至少要把每一種工作輪過一次。480 分鐘另外要求 48 個循環、96 段都齊，每個循環裡兩種負載都涵蓋每一種工作，而且開著 --expose-gc
 */
'use strict';
const MIN = 60000, PACE = 5000, GAP = 90000, SKEW = 2000, DRIFT = 0.0005, FULL = 480, SHARE = 0.8;
const pct = (l, q) => (l.length ? l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] : null), show = v => (v == null ? '—' : v.toFixed(0)), avg = l => l.reduce((a, b) => a + b, 0) / l.length;

const plan = minutes => { const total = minutes * MIN, cycle = Math.min(10 * MIN, total), slot = Math.min(5 * MIN, total / 8); return { full: minutes === FULL, total, cycle, steady: cycle * 0.9, slot, slots: Math.ceil(total / slot - 1e-9), cycles: Math.ceil(total / cycle - 1e-9) }; };

// 兩個時鐘一起看。回傳中斷的原因，沒問題就是空字串
function watch(wall, mono) {
  const w0 = wall(), m0 = mono(); let w = w0, m = m0;
  return { look() {
    const a = wall(), b = mono(), dw = a - w, dm = b - m, off = Math.abs((a - w0) - (b - m0)), sec = v => (v / 1000).toFixed(3); w = a; m = b;
    if (dw < 0 || dm < 0) return `時鐘倒退（日曆時鐘 ${sec(dw)} 秒、計時器 ${sec(dm)} 秒）`;
    if (Math.abs(dw - dm) > SKEW) return `兩個時鐘對不上：這一步日曆時鐘走了 ${sec(dw)} 秒、計時器走了 ${sec(dm)} 秒（休眠或時鐘被改）`;
    if (Math.max(dw, dm) >= GAP) return `中間空了 ${sec(Math.max(dw, dm))} 秒（90 秒以上算中斷）`;
    return off > Math.max(SKEW, (b - m0) * DRIFT) ? `兩個時鐘累計相差 ${sec(off)} 秒` : '';
  }, wall: () => w - w0, mono: () => m - m0 };
}

// 跑完以後檢查份量夠不夠。o：{ ran, gc, slots: [{n, mem}], hits: [{at, k, burst}] }，at 是從開始算的毫秒
function enough(p, names, o) {
  const bad = [], per = Array.from({ length: p.cycles }, () => ({ s: 0, b: 0, S: new Set(), B: new Set() }));
  if (o.ran.mono < p.total || o.ran.wall < p.total - Math.max(SKEW, p.total * DRIFT)) bad.push(`實際經過不足（計時器 ${(o.ran.mono / MIN).toFixed(2)} 分、日曆時鐘 ${(o.ran.wall / MIN).toFixed(2)} 分）`);
  o.hits.forEach(h => { const c = per[Math.min(p.cycles - 1, Math.floor(h.at / p.cycle))]; if (h.burst) { c.b++; c.B.add(h.k); } else { c.s++; c.S.add(h.k); } });
  per.forEach((c, i) => {
    const len = Math.min(p.cycle, p.total - i * p.cycle), want = Math.max(1, Math.floor(Math.min(len, p.steady) / PACE * SHARE)), burst = len <= p.steady ? 0 : len === 10 * MIN ? names.length : 1, miss = names.filter((_, k) => !c.S.has(k) || !c.B.has(k));
    if (c.s < want) bad.push(`第 ${i + 1} 個循環常態只有 ${c.s} 次，至少要 ${want} 次`);
    if (c.b < burst) bad.push(`第 ${i + 1} 個循環連算只有 ${c.b} 次，至少要 ${burst} 次`);
    if (p.full && miss.length) bad.push(`第 ${i + 1} 個循環沒有在兩種負載都涵蓋：${miss.join('、')}`);
  });
  const lack = Array.from({ length: p.slots }, (_, i) => i).filter(i => !o.slots[i] || !o.slots[i].n || !Number.isFinite(o.slots[i].mem)); if (lack.length) bad.push(`第 ${lack.map(i => i + 1).join('、')} 段沒有有效取樣（共 ${p.slots} 段）`);
  if (p.full && !o.gc) bad.push('沒有開 --expose-gc，記憶體數字不能比較');
  return bad;
}
// 第一個四分之一當暖機；拿第二個跟最後一個比。樣本不到 8 筆不比，回傳 null
const rise = mem => { if (mem.length < 8) return null; const q = Math.floor(mem.length / 4), a = avg(mem.slice(q, 2 * q)), z = avg(mem.slice(-q)); return { a, z, up: z > a * 1.25 + 5 }; };

/* jobs: [[名稱, 算一次並回傳答案]]，first: 開始時的答案。env: { wall, mono, nap, mem, gc, hardMs, simulated, stopped, log } */
async function soak(minutes, jobs, first, env) {
  const p = plan(minutes), names = jobs.map(j => j[0]), log = env.log || (() => {}), t = watch(env.wall, env.mono), slots = [], hits = [], all = []; let part = [], i = 0, late = 0, row = 0, fail = '', gap = '';
  const kind = env.simulated ? `模擬時鐘 ${minutes} 分鐘，只驗規則，不抵任何真正經過的時間` : p.full ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`;
  const close = at => { while (slots.length < p.slots && at >= Math.min(p.total, (slots.length + 1) * p.slot)) { const s = { n: part.length, p95: pct(part, 0.95), mem: env.mem() }; slots.push(s); log(`${new Date(env.wall()).toISOString()}　第 ${slots.length}／${p.slots} 段　計時器 ${(at / MIN).toFixed(1)} 分　${s.n} 次　P95 ${show(s.p95)} 毫秒　記憶體 ${show(s.mem)} MB`); part = []; } };
  const look = () => { gap = gap || t.look() || (env.stopped && env.stopped() ? '被外面中止' : ''); return !gap; };
  log(kind); look();
  while (!gap && !fail && t.mono() < p.total) {
    const at = t.mono(), burst = at % p.cycle >= p.steady, k = i++ % jobs.length, a = env.mono(); let v, err = null; try { v = jobs[k][1](); } catch (e) { err = e; }
    const ms = env.mono() - a; if (!look()) break;                    // 算到一半休眠：這一次不算數
    if (err) fail = `${names[k]}：${err.message}`; else if (v !== first[k]) fail = `${names[k]}：答案跟開始時不同`;
    hits.push({ at, k, burst }); all.push(ms); part.push(ms); if (ms > env.hardMs) { late++; if (++row >= 3) fail = fail || '連續 3 次超過 5 秒'; } else row = 0;
    if (fail) break; close(t.mono());
    await env.nap(burst ? 0 : Math.max(0, Math.min(PACE - ms, p.total - t.mono()))); if (look()) close(t.mono());
  }
  const ran = { wall: t.wall(), mono: t.mono() }, short = gap || fail ? [] : enough(p, names, { ran, gc: env.gc, slots, hits }), r = rise(slots.map(s => s.mem)); if (!gap && !fail && r && r.up) fail = `記憶體上升：${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB`;
  const state = fail ? 'fail' : gap || short.length ? 'incomplete' : 'pass', why = fail || gap || short.join('；'), s = hits.filter(h => !h.burst).length;
  log(`日曆時鐘 ${(ran.wall / MIN).toFixed(2)} 分，計時器 ${(ran.mono / MIN).toFixed(2)} 分；${all.length} 次（常態 ${s}、連算 ${hits.length - s}），涵蓋 ${new Set(hits.map(h => h.k)).size}／${names.length} 種工作；取樣 ${slots.length}／${p.slots} 段；P50 ${show(pct(all, 0.5))}　P95 ${show(pct(all, 0.95))}　最久 ${show(pct(all, 1))} 毫秒；超過 5 秒 ${late} 次；記憶體 ${r ? `${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB` : '樣本不足，沒有比較'}`);
  log(state === 'pass' ? `通過（${kind}）：答案和警戒每一次都跟開始時相同` : `${state === 'fail' ? '失敗' : '未完成，不能當成跑過'}（${kind}）：${why}`);
  return { state, code: { pass: 0, fail: 1, incomplete: 3 }[state], why, ran, runs: all.length, steady: s, burst: hits.length - s, slots: slots.length, late, kind };
}
module.exports = { soak, plan, watch, enough, rise };
