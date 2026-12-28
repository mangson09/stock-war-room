/*
 * 長測的規則（long-run.js 用）。時鐘、等待、記憶體都從外面給，所以可以用模擬時鐘驗規則；模擬跑完不抵任何真正經過的時間。
 * 三種結果分開：通過 0；失敗 1（答案或警戒不同、程式出錯、連續 3 次超過 5 秒、記憶體上升）；未完成 3（時間不連續、取樣或負載不足、被中止）。
 *
 * 工作：JOBS 是固定的 14 種，收到的名單、順序、基準答案要跟它逐一相同；少一種、重複、換掉、沒有基準答案、兩種答案一樣，一次都不算就是未完成。
 * 時間連續：開始、每次算完、每次等待回來、結束，都同時讀兩個時鐘（日曆時鐘、只會往前的計時器）。
 *   倒退、一步相差超過 2 秒、累計相差超過「2 秒或經過時間的萬分之五取大的」、一步走了 30 秒以上，都是未完成，當場停，不拼接。
 *   30 秒只是明顯中斷的底線，不是「算得慢可以慢到這裡」：慢另外管，看下一條。
 * 算得慢（30zl）：跟閒置分開記，只看計算本身花的時間，常態和連算都算。
 *   一次 15 秒以上：未完成，當場停。常態每 5 秒該算一次，慢 15 秒等於至少兩個時點沒算到。
 *   同一個循環，每次超過 5 秒的部分加起來，最多 10 秒，再多就是未完成，當場停。10 秒跟常態閒置的上限相同：不管是沒在算還是算太慢，一個循環能耽誤的一樣多。
 *   連續 3 次超過 5 秒仍是失敗。答案不同、出錯、連續 3 次，就算同時碰到太慢或中斷，也照失敗算，不降成未完成。
 * 閒置：沒有在算的時間（開頭、兩次之間、結尾都看）。常態一次最多 10 秒（節奏 5 秒，加 5 秒餘裕）；連算期間一次最多 5 秒，而且那段時間至少九成真的在算（一次計算超過 5 秒的部分不算進去）。
 * 循環：每 10 分鐘，前 9 分鐘常態（每 5 秒一次），後 1 分鐘連算。不到 10 分鐘的短測照比例縮成一個循環。
 * 取樣：每 5 分鐘一段（短測是總長的八分之一），每段都要有計算，結束時收一筆 P95 和記憶體。
 * 結束：最後一段取樣要花時間，所以每次取樣以後、印出統計以後，都再看一次兩個時鐘和中止狀態，閒置也照算，最後才定案（30zl）。
 * 份量：每個循環各自算，不能拿別的循環補。常態至少要有應有次數的八成，無條件進位（108 次要 87 次）。整 10 分鐘的循環，兩種負載都要各自涵蓋 14 種工作。480 分鐘另外要求 48 個循環、96 段都齊，而且開著 --expose-gc
 */
'use strict';
const MIN = 60000, PACE = 5000, GAP = 30000, REST = 10000, HOLE = 5000, COVER = 0.9, SLOW = 5000, LONG = 15000, SPARE = 10000, SKEW = 2000, DRIFT = 0.0005, FULL = 480, SHARE = 0.8;
const JOBS = ['正常', '連缺 60 日', 'daily', 'ok', 'delay', 'recon', 'fix', 'cal', 'tick', 'read', 'stop', 'sleep', 'nohist', 'reopen'];
const over = ms => Math.max(0, ms - SLOW), secs = ms => (ms / 1000).toFixed(3);
const pct = (l, q) => (l.length ? l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] : null), show = v => (v == null ? '—' : v.toFixed(0)), avg = l => l.reduce((a, b) => a + b, 0) / l.length;

const plan = minutes => { const total = minutes * MIN, cycle = Math.min(10 * MIN, total), slot = Math.min(5 * MIN, total / 8); return { full: minutes === FULL, total, cycle, steady: cycle * 0.9, slot, slots: Math.ceil(total / slot - 1e-9), cycles: Math.ceil(total / cycle - 1e-9) }; };

// 兩個時鐘一起看。回傳中斷的原因，沒問題就是空字串
function watch(wall, mono) {
  const w0 = wall(), m0 = mono(); let w = w0, m = m0;
  return { look() {
    const a = wall(), b = mono(), dw = a - w, dm = b - m, off = Math.abs((a - w0) - (b - m0)), sec = v => (v / 1000).toFixed(3); w = a; m = b;
    if (dw < 0 || dm < 0) return `時鐘倒退（日曆時鐘 ${sec(dw)} 秒、計時器 ${sec(dm)} 秒）`;
    if (Math.abs(dw - dm) > SKEW) return `兩個時鐘對不上：這一步日曆時鐘走了 ${sec(dw)} 秒、計時器走了 ${sec(dm)} 秒（休眠或時鐘被改）`;
    if (Math.max(dw, dm) >= GAP) return `一步走了 ${sec(Math.max(dw, dm))} 秒（30 秒以上算中斷，分不出是算得慢還是電腦停住）`;
    return off > Math.max(SKEW, (b - m0) * DRIFT) ? `兩個時鐘累計相差 ${sec(off)} 秒` : '';
  }, wall: () => w - w0, mono: () => m - m0 };
}

// 名單和基準答案要跟固定的 14 種逐一相同
function roster(names, first) {
  const bad = [], lost = JOBS.filter(x => !names.includes(x)), odd = names.filter(x => !JOBS.includes(x)), twice = [...new Set(names.filter((x, i) => names.indexOf(x) !== i))], none = JOBS.filter((_, i) => first[i] == null || first[i] === '');
  if (lost.length) bad.push(`少了 ${lost.join('、')}`); if (odd.length) bad.push(`多了 ${odd.join('、')}`); if (twice.length) bad.push(`重複 ${twice.join('、')}`); if (!bad.length && names.some((x, i) => x !== JOBS[i])) bad.push('順序不對');
  if (none.length) bad.push(`沒有基準答案：${none.join('、')}`); else if (new Set(first).size !== first.length || first.length !== JOBS.length) bad.push('基準答案有重複或數目不對，分不出是哪一種工作');
  return bad;
}
// 從 a 到 b 沒有在算。太久就回傳原因。連算的部分單獨量，不跟前面的常態混在一起
function idle(p, a, b) {
  for (let i = Math.floor(a / p.cycle); i * p.cycle < b; i++) { const x = Math.max(a, i * p.cycle + p.steady), y = Math.min(b, (i + 1) * p.cycle, p.total); if (y - x > HOLE) return `第 ${i + 1} 個循環連算期間有 ${((y - x) / 1000).toFixed(3)} 秒沒有在算（最多 ${HOLE / 1000} 秒）`; }
  return b - a > REST ? `有 ${((b - a) / 1000).toFixed(3)} 秒沒有在算（常態最多 ${REST / 1000} 秒）` : '';
}

// 跑完以後，只看逐次紀錄再獨立檢查一次。o：{ ran, gc, slots: [{n, mem}], hits: [{at, end, k, burst}] }，at、end 是從開始算的毫秒
function enough(p, names, o) {
  const bad = [], per = Array.from({ length: p.cycles }, () => ({ s: 0, b: 0, S: new Set(), B: new Set(), top: 0, sum: 0 }));
  if (o.ran.mono < p.total || o.ran.wall < p.total - Math.max(SKEW, p.total * DRIFT)) bad.push(`實際經過不足（計時器 ${(o.ran.mono / MIN).toFixed(2)} 分、日曆時鐘 ${(o.ran.wall / MIN).toFixed(2)} 分）`);
  o.hits.forEach(h => { const c = per[Math.min(p.cycles - 1, Math.floor(h.at / p.cycle))]; c.top = Math.max(c.top, h.end - h.at); c.sum += over(h.end - h.at); if (h.burst) { c.b++; c.B.add(names[h.k]); } else { c.s++; c.S.add(names[h.k]); } });
  const rests = [...o.hits.map((h, i) => idle(p, i ? o.hits[i - 1].end : 0, h.at)), idle(p, o.hits.length ? o.hits[o.hits.length - 1].end : 0, Math.max(p.total, o.ran.mono))].filter(Boolean); if (rests.length) bad.push(`${rests[0]}${rests.length > 1 ? `，這種情形共 ${rests.length} 次` : ''}`);
  per.forEach((c, i) => {
    const from = i * p.cycle, len = Math.min(p.cycle, p.total - from), want = Math.max(1, Math.ceil(Math.min(len, p.steady) / PACE * SHARE - 1e-9)), x = from + p.steady, y = from + len;
    if (c.s < want) bad.push(`第 ${i + 1} 個循環常態只有 ${c.s} 次，至少要 ${want} 次`);
    if (c.top >= LONG) bad.push(`第 ${i + 1} 個循環有一次計算花了 ${secs(c.top)} 秒（要少於 ${LONG / 1000} 秒）`); if (c.sum > SPARE) bad.push(`第 ${i + 1} 個循環超過 5 秒的部分加起來 ${secs(c.sum)} 秒（最多 ${SPARE / 1000} 秒）`);
    if (y > x) { const busy = o.hits.reduce((n, h) => n + Math.max(0, Math.min(y, h.end, h.at + SLOW) - Math.max(x, h.at)), 0) / (y - x); if (busy < COVER) bad.push(`第 ${i + 1} 個循環連算期間只有 ${(busy * 100).toFixed(1)}% 的時間在算，至少要 ${COVER * 100}%`); }
    if (len === 10 * MIN) [['常態', c.S], ['連算', c.B]].forEach(([w, got]) => { const miss = JOBS.filter(j => !got.has(j)); if (miss.length) bad.push(`第 ${i + 1} 個循環${w}沒有涵蓋：${miss.join('、')}`); });
  });
  const lack = Array.from({ length: p.slots }, (_, i) => i).filter(i => !o.slots[i] || !o.slots[i].n || !Number.isFinite(o.slots[i].mem)); if (lack.length) bad.push(`第 ${lack.map(i => i + 1).join('、')} 段沒有有效取樣（共 ${p.slots} 段）`);
  if (p.full && !o.gc) bad.push('沒有開 --expose-gc，記憶體數字不能比較');
  return bad;
}
// 第一個四分之一當暖機；拿第二個跟最後一個比。樣本不到 8 筆不比，回傳 null
const rise = mem => { if (mem.length < 8) return null; const q = Math.floor(mem.length / 4), a = avg(mem.slice(q, 2 * q)), z = avg(mem.slice(-q)); return { a, z, up: z > a * 1.25 + 5 }; };

/*
 * jobs: [[名稱, 算一次並回傳答案]]，first: 開始時的答案。env: { wall, mono, nap, mem, gc, hardMs, simulated, stopped, log, note }
 * note：每算完一次、每收完一段就給一筆，讓外面存成逐次紀錄。這裡只說「規則都符合」，通過與否由 long-run.js 的結束紀錄和 long-go.js 的驗收說了算
 */
async function soak(minutes, jobs, first, env) {
  const p = plan(minutes), names = jobs.map(j => j[0]), log = env.log || (() => {}), t = watch(env.wall, env.mono), slots = [], hits = [], all = []; const note = env.note || (() => {}); let part = [], i = 0, late = 0, row = 0, fail = '', gap = '', turn = -1, extra = 0, last = 0;
  const kind = env.simulated ? `模擬時鐘 ${minutes} 分鐘，只驗規則，不抵任何真正經過的時間` : p.full ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`;
  const close = at => { while (slots.length < p.slots && at >= Math.min(p.total, (slots.length + 1) * p.slot)) { const s = { n: part.length, p95: pct(part, 0.95), mem: env.mem() }; slots.push(s); note({ slot: slots.length, ...s }); log(`${new Date(env.wall()).toISOString()}　第 ${slots.length}／${p.slots} 段　計時器 ${(at / MIN).toFixed(1)} 分　${s.n} 次　P95 ${show(s.p95)} 毫秒　記憶體 ${show(s.mem)} MB`); part = []; } };
  const look = () => { gap = gap || t.look() || (env.stopped && env.stopped() ? '被外面中止' : ''); return !gap; };
  // 收一段以後馬上再看一次：取樣本身也會花時間，中止也可能在這時候到
  const sample = () => { const c = slots.length; close(t.mono()); if (slots.length > c && look()) gap = idle(p, last, t.mono()); };
  log(kind); const list = roster(names, first); if (list.length) gap = `工作名單不對，一次都沒有算：${list.join('；')}`; look();
  while (!gap && !fail && t.mono() < p.total) {
    const at = t.mono(), burst = at % p.cycle >= p.steady, k = i++ % jobs.length, a = env.mono(); let v, err = null; try { v = jobs[k][1](); } catch (e) { err = e; }
    const ms = env.mono() - a, still = look();
    if (err) fail = `${names[k]}：${err.message}`; else if (v !== first[k]) fail = `${names[k]}：答案跟開始時不同`;
    if (ms > env.hardMs) { late++; if (++row >= 3) fail = fail || '連續 3 次超過 5 秒'; } else row = 0;
    if (!still) break;                                                  // 算到一半休眠：這一次不算數
    last = t.mono(); const h = { at, end: last, k, burst }, c = Math.floor(at / p.cycle); hits.push(h); note(h); all.push(ms); part.push(ms); if (c !== turn) { turn = c; extra = 0; } extra += over(ms);
    if (ms >= LONG) gap = `${names[k]}：一次計算花了 ${secs(ms)} 秒（15 秒以上算太慢）`; else if (extra > SPARE) gap = `第 ${c + 1} 個循環超過 5 秒的部分加起來 ${secs(extra)} 秒（最多 ${SPARE / 1000} 秒）`;
    if (fail || gap) break; sample(); if (gap) break;
    const now = t.mono(), edge = Math.min(p.total, Math.floor(at / p.cycle) * p.cycle + p.steady);   // 等到下一次該算的時候，但不等過連算的開頭
    await env.nap(burst ? 0 : Math.max(0, Math.min(PACE - ms, edge - now))); if (look()) { gap = idle(p, last, t.mono()); if (!gap) sample(); }
  }
  const r = rise(slots.map(s => s.mem)); if (slots.length === p.slots && !fail && r && r.up) fail = `記憶體上升：${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB`;
  const s = hits.filter(h => !h.burst).length;
  log(`日曆時鐘 ${(t.wall() / MIN).toFixed(2)} 分，計時器 ${(t.mono() / MIN).toFixed(2)} 分；${all.length} 次（常態 ${s}、連算 ${hits.length - s}），涵蓋 ${new Set(hits.map(h => h.k)).size}／${names.length} 種工作；取樣 ${slots.length}／${p.slots} 段；P50 ${show(pct(all, 0.5))}　P95 ${show(pct(all, 0.95))}　最久 ${show(pct(all, 1))} 毫秒；超過 5 秒 ${late} 次；記憶體 ${r ? `${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB` : '樣本不足，沒有比較'}`);
  if (!gap) { await env.nap(0); look(); }                               // 讓還在路上的中止訊號進來，再看最後一次，才定案
  const ran = { wall: t.wall(), mono: t.mono() }, short = gap || fail ? [] : enough(p, names, { ran, gc: env.gc, slots, hits });
  const state = fail ? 'fail' : gap || short.length ? 'incomplete' : 'pass', why = [fail, gap || short.join('；')].filter(Boolean).join('；');
  log(state === 'pass' ? `規則都符合（${kind}）：答案和警戒每一次都跟開始時相同。這一行不是結論，要看結束紀錄和退出碼` : `${state === 'fail' ? '失敗' : '未完成，不能當成跑過'}（${kind}）：${why}`);
  return { state, code: { pass: 0, fail: 1, incomplete: 3 }[state], why, ran, runs: all.length, steady: s, burst: hits.length - s, slots: slots.length, late, kind };
}
module.exports = { soak, plan, watch, enough, rise, roster, idle, JOBS };
