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
 * 同一套規則（30zn）：跑的時候和事後核對都用 referee() 判，一筆一筆照順序餵。跑的時候每一筆都原樣存成逐次紀錄（時鐘讀數、計算開始和結束、答案摘要），
 *   audit() 拿紀錄從第一筆重新餵一次：缺欄、多欄、型別不對、順序不對、時間倒退或重疊、混到別次的，都是未完成；已經看得出來的失敗（連續 3 次、答案不同、出錯、記憶體上升）仍是失敗。
 * 份量：每個循環各自算，不能拿別的循環補。常態至少要有應有次數的八成，無條件進位（108 次要 87 次）。整 10 分鐘的循環，兩種負載都要各自涵蓋 14 種工作。480 分鐘另外要求 48 個循環、96 段都齊，而且開著 --expose-gc
 */
'use strict';
const crypto = require('crypto'), hash = v => crypto.createHash('sha256').update(String(v)).digest('hex');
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

// 跑完以後，只看逐次紀錄再獨立檢查一次。o：{ ran, gc, slots: [{n, mem}], hits: [{at, on, end, k, burst}] }，at 決定算哪一段，on 到 end 是真的在算（沒有 on 就當成 at），都是從開始算的毫秒
function enough(p, names, o) {
  const on = h => (h.on == null ? h.at : h.on), bad = [], per = Array.from({ length: p.cycles }, () => ({ s: 0, b: 0, S: new Set(), B: new Set(), top: 0, sum: 0 }));
  if (o.ran.mono < p.total || o.ran.wall < p.total - Math.max(SKEW, p.total * DRIFT)) bad.push(`實際經過不足（計時器 ${(o.ran.mono / MIN).toFixed(2)} 分、日曆時鐘 ${(o.ran.wall / MIN).toFixed(2)} 分）`);
  o.hits.forEach(h => { const c = per[Math.min(p.cycles - 1, Math.floor(h.at / p.cycle))]; c.top = Math.max(c.top, h.end - on(h)); c.sum += over(h.end - on(h)); if (h.burst) { c.b++; c.B.add(names[h.k]); } else { c.s++; c.S.add(names[h.k]); } });
  const rests = [...o.hits.map((h, i) => idle(p, i ? o.hits[i - 1].end : 0, on(h))), idle(p, o.hits.length ? o.hits[o.hits.length - 1].end : 0, Math.max(p.total, o.ran.mono))].filter(Boolean); if (rests.length) bad.push(`${rests[0]}${rests.length > 1 ? `，這種情形共 ${rests.length} 次` : ''}`);
  per.forEach((c, i) => {
    const from = i * p.cycle, len = Math.min(p.cycle, p.total - from), want = Math.max(1, Math.ceil(Math.min(len, p.steady) / PACE * SHARE - 1e-9)), x = from + p.steady, y = from + len;
    if (c.s < want) bad.push(`第 ${i + 1} 個循環常態只有 ${c.s} 次，至少要 ${want} 次`);
    if (c.top >= LONG) bad.push(`第 ${i + 1} 個循環有一次計算花了 ${secs(c.top)} 秒（要少於 ${LONG / 1000} 秒）`); if (c.sum > SPARE) bad.push(`第 ${i + 1} 個循環超過 5 秒的部分加起來 ${secs(c.sum)} 秒（最多 ${SPARE / 1000} 秒）`);
    if (y > x) { const busy = o.hits.reduce((n, h) => n + Math.max(0, Math.min(y, h.end, on(h) + SLOW) - Math.max(x, on(h))), 0) / (y - x); if (busy < COVER) bad.push(`第 ${i + 1} 個循環連算期間只有 ${(busy * 100).toFixed(1)}% 的時間在算，至少要 ${COVER * 100}%`); }
    if (len === 10 * MIN) [['常態', c.S], ['連算', c.B]].forEach(([w, got]) => { const miss = JOBS.filter(j => !got.has(j)); if (miss.length) bad.push(`第 ${i + 1} 個循環${w}沒有涵蓋：${miss.join('、')}`); });
  });
  const lack = Array.from({ length: p.slots }, (_, i) => i).filter(i => !o.slots[i] || !o.slots[i].n || !reading(o.slots[i].mem)); if (lack.length) bad.push(`第 ${lack.map(i => i + 1).join('、')} 段沒有有效取樣（共 ${p.slots} 段）`);
  if (p.full && !o.gc) bad.push('沒有開 --expose-gc，記憶體數字不能比較');
  return bad;
}
// 第一個四分之一當暖機；拿第二個跟最後一個比。樣本不到 8 筆不比，回傳 null
const rise = mem => { if (mem.length < 8) return null; const q = Math.floor(mem.length / 4), a = avg(mem.slice(q, 2 * q)), z = avg(mem.slice(-q)); return { a, z, up: z > a * 1.25 + 5 }; };
/*
 * 記憶體取樣能不能拿來比（30zv）。跑的時候、逐筆核對、只看留下來的紀錄，三邊都用這一個。l：每一段 { slot, n, mem, a, b, from, to }，from、to 是前後兩筆紀錄的時間（有才比），m0 是開始那一刻的計時器（知道才比）
 * 有一段不能用，就整個不比：不跳過、不補零、不拿旁邊的代替。回傳 { r: 比較的結果（不能比就是 null）, up: 每一段都齊而且上升, odd: 哪一段為什麼不能用 }
 */
const reading = v => num(v) && v > 0, before = (x, y) => x[0] < y[0] || x[1] < y[1];
function climb(p, l, m0) {
  const why = (x, i) => {
    if (x.off) return x.off; if (x.slot !== i + 1) return `順序不對，寫第 ${x.slot} 段`; if (!(x.n > 0)) return '沒有計算次數'; if (!reading(x.mem)) return '記憶體讀值無效，要大於 0';
    const from = [i ? l[i - 1].b : null, x.from].filter(Boolean); if (before(x.b, x.a) || from.some(t => before(x.a, t)) || (x.to && before(x.to, x.b))) return '取樣時間倒退';
    if ([[x.a, x.b], ...from.map(t => [t, x.a])].some(([s, t]) => Math.abs((t[0] - s[0]) - (t[1] - s[1])) > SKEW)) return '取樣時的兩個時鐘對不上'; return m0 != null && x.a[1] - m0 < Math.min(p.total, (i + 1) * p.slot) ? '還沒到取樣的時候' : '';
  };
  const odd = []; for (let i = 0; i < l.length; i++) { const w = why(l[i], i); if (w) { odd.push(`第 ${i + 1} 段${w}`); if (l[i].off || w.startsWith('順序')) break; } }   // 看不懂或接不上以後，後面的沒有辦法對
  const r = odd.length ? null : rise(l.map(x => x.mem)); return { r, up: !!(r && r.up && l.length === p.slots), odd };
}

// 印出來的字只由紀錄決定，事後核對時可以重新產生、逐字比
const kindOf = (p, minutes, simulated) => (simulated ? `模擬時鐘 ${minutes} 分鐘，只驗規則，不抵任何真正經過的時間` : p.full ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`);
const slotLine = (p, s, at) => `${new Date(s.b[0]).toISOString()}　第 ${s.slot}／${p.slots} 段　計時器 ${(at / MIN).toFixed(1)} 分　${s.n} 次　P95 ${show(s.p95)} 毫秒　記憶體 ${show(s.mem)} MB`;
const lastLine = (kind, z) => (z.state === 'pass' ? `規則都符合（${kind}）：答案和警戒每一次都跟開始時相同。這一行不是結論，要看結束紀錄和退出碼` : `${z.state === 'fail' ? '失敗' : '未完成，不能當成跑過'}（${kind}）：${z.why}`);

/*
 * 裁判：照順序收每一筆，記住時鐘、次數、慢的累計。跑的時候和事後核對用同一個。時鐘讀數一律是 [日曆時鐘, 計時器]
 * first 是基準答案。look 看一次時鐘；calc、slot 收一筆；settle 定案
 */
function referee(p, names, first, hardMs, begin, wrong) {
  let cur = begin, part = [], late = 0, row = 0, fail = '', gap = wrong || '', turn = -1, extra = 0, last = 0; const t = watch(() => cur[0], () => cur[1]), slots = [], hits = [], all = [], m0 = begin[1];
  const look = (pt, stopped) => { cur = pt; gap = gap || t.look() || (stopped ? '被外面中止' : ''); return !gap; }, rest = () => { gap = gap || idle(p, last, t.mono()); };
  const R = {
    look, rest, ok: () => !gap && !fail, gap: () => gap, fail: () => fail, now: () => cur, at: () => t.mono(), count: () => ({ runs: all.length, slots: slots.length }),
    burst: () => t.mono() % p.cycle >= p.steady, due: () => slots.length < p.slots && t.mono() >= Math.min(p.total, (slots.length + 1) * p.slot), tally: () => ({ slot: slots.length + 1, n: part.length, p95: pct(part, 0.95) }),
    // x：{ k, on, off, b, err }，v 是這一次的答案。開始前的時鐘已經看過了
    calc(x, v, stopped) {
      const at = t.mono(), burst = R.burst(), ms = x.off - x.on, on = x.on - m0, still = look(x.b, stopped);
      if (x.err) fail = `${names[x.k]}：${x.err}`; else if (v !== first[x.k]) fail = `${names[x.k]}：答案跟開始時不同`;
      if (ms > hardMs) { late++; if (++row >= 3) fail = fail || '連續 3 次超過 5 秒'; } else row = 0;
      if (!still) return;                                               // 算到一半休眠：這一次不算數
      gap = idle(p, last, on); last = x.off - m0; const c = Math.floor(at / p.cycle); hits.push({ at, on, end: last, k: x.k, burst }); all.push(ms); part.push(ms); if (c !== turn) { turn = c; extra = 0; } extra += over(ms);
      if (ms >= LONG) gap = `${names[x.k]}：一次計算花了 ${secs(ms)} 秒（15 秒以上算太慢）`; else if (extra > SPARE) gap = `第 ${c + 1} 個循環超過 5 秒的部分加起來 ${secs(extra)} 秒（最多 ${SPARE / 1000} 秒）`;
    },
    // 收一段以後馬上再看一次：取樣本身也會花時間，中止也可能在這時候到
    slot(x, stopped) { slots.push({ slot: x.slot, n: x.n, p95: x.p95, mem: x.mem, a: x.a, b: x.b }); part = []; if (look(x.b, stopped)) rest(); },
    // 等到下一次該算的時候，但不等過連算的開頭
    wait() { const h = hits[hits.length - 1], edge = Math.min(p.total, Math.floor(h.at / p.cycle) * p.cycle + p.steady); return h.burst ? 0 : Math.max(0, Math.min(PACE - (h.end - h.on), edge - t.mono())); },
    summary() {
      const { r, up, odd } = climb(p, slots, m0), s = hits.filter(h => !h.burst).length; if (up && !fail) fail = `記憶體上升：${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB`;
      return `日曆時鐘 ${(t.wall() / MIN).toFixed(2)} 分，計時器 ${(t.mono() / MIN).toFixed(2)} 分；${all.length} 次（常態 ${s}、連算 ${hits.length - s}），涵蓋 ${new Set(hits.map(h => h.k)).size}／${names.length} 種工作；取樣 ${slots.length}／${p.slots} 段；P50 ${show(pct(all, 0.5))}　P95 ${show(pct(all, 0.95))}　最久 ${show(pct(all, 1))} 毫秒；超過 5 秒 ${late} 次；記憶體 ${r ? `${r.a.toFixed(0)} → ${r.z.toFixed(0)} MB` : odd.length ? `${odd[0]}，沒有比較` : '樣本不足，沒有比較'}`;
    },
    settle(gc) {
      const ran = { wall: t.wall(), mono: t.mono() }, short = gap || fail ? [] : enough(p, names, { ran, gc, slots, hits }), s = hits.filter(h => !h.burst).length;
      const state = fail ? 'fail' : gap || short.length ? 'incomplete' : 'pass', why = [fail, gap || short.join('；')].filter(Boolean).join('；');
      return { state, code: { pass: 0, fail: 1, incomplete: 3 }[state], why, ran, runs: all.length, steady: s, burst: hits.length - s, slots: slots.length, late };
    },
  };
  return R;
}

/*
 * jobs: [[名稱, 算一次並回傳答案]]，first: 開始時的答案。env: { wall, mono, nap, mem, gc, hardMs, simulated, stopped, log, note, id }
 * note：每一筆紀錄給一次，讓外面存起來，格式見 SHAPE。這裡只說「規則都符合」，通過與否由 long-run.js 的結束紀錄和 long-go.js 的驗收說了算
 */
async function soak(minutes, jobs, first, env) {
  const p = plan(minutes), names = jobs.map(j => j[0]), log = env.log || (() => {}), clock = () => [env.wall(), env.mono()], halted = () => !!(env.stopped && env.stopped()), kind = kindOf(p, minutes, env.simulated); let i = 0, q = 0;
  const note = (t, o) => { if (env.note) env.note({ i, id: env.id || '', t, ...o }); i++; };
  log(kind); const list = roster(names, first), begin = clock(), R = referee(p, names, first, env.hardMs, begin, list.length ? `工作名單不對，一次都沒有算：${list.join('；')}` : ''); note('head', { minutes, names, first: first.map(hash), hardMs: env.hardMs, gc: !!env.gc, p: begin });
  const sample = () => { while (R.ok() && R.due()) { const s = { ...R.tally(), mem: env.mem(), a: R.now() }, at = R.at(); s.b = clock(); note('slot', s); log(slotLine(p, s, at)); R.slot(s, halted()); } };
  R.look(clock(), halted());
  while (R.ok() && R.at() < p.total) {
    const k = q % jobs.length, a = R.now(), burst = R.burst(), on = env.mono(); let v, err = ''; try { v = jobs[k][1](); } catch (e) { err = String((e && e.message) || e) || '出錯'; }
    const off = env.mono(), b = clock(), x = { q, k, job: names[k], burst, a, on, off, b, ms: off - on, ans: err ? '' : hash(v), err }; q++; R.calc(x, v, halted()); note('calc', x);
    if (!R.ok()) break; sample(); if (!R.ok()) break;
    await env.nap(R.wait()); if (R.look(clock(), halted())) { R.rest(); sample(); }
  }
  log(R.summary());
  if (!R.gap()) { await env.nap(0); if (R.look(clock(), halted())) R.rest(); }         // 讓還在路上的中止訊號進來，再看最後一次，才定案
  const z = R.settle(env.gc); note('end', { p: R.now(), stopped: halted(), state: z.state, code: z.code, runs: z.runs, slots: z.slots }); log(lastLine(kind, z));
  return { ...z, kind };
}

// 逐次紀錄每一種有哪些欄、是什麼型別。多一欄、少一欄、型別不對都不收
const num = v => typeof v === 'number' && Number.isFinite(v), int = v => Number.isInteger(v) && v >= 0, bool = v => typeof v === 'boolean', str = v => typeof v === 'string', pt = v => Array.isArray(v) && v.length === 2 && v.every(num), list = f => v => Array.isArray(v) && v.every(f), sum64 = v => str(v) && /^[0-9a-f]{64}$/.test(v);
const SHAPE = {
  head: { minutes: num, names: list(str), first: list(sum64), hardMs: num, gc: bool, p: pt }, calc: { q: int, k: int, job: str, burst: bool, a: pt, on: num, off: num, b: pt, ms: num, ans: str, err: str },
  slot: { slot: int, n: int, p95: num, mem: num, a: pt, b: pt }, end: { p: pt, stopped: bool, state: str, code: int, runs: int, slots: int },
};
// 一個東西的欄位要剛好是 want 列的那些，型別也要對。原因只寫欄名，不把內容抄出來：錯型的內容轉成文字可能會當掉（30zr）。long-go.js 核對開始、程序狀態、結束紀錄也用這個
const fields = (x, want) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return '不是一筆紀錄'; const lack = Object.keys(want).filter(k => !Object.hasOwn(x, k)), odd = Object.keys(x).filter(k => !Object.hasOwn(want, k)), off = Object.keys(want).filter(k => Object.hasOwn(x, k) && !want[k](x[k])); return lack.length ? `少了 ${lack.join('、')}` : odd.length ? `多了 ${odd.map(k => (/^[\w-]{1,30}$/.test(k) ? k : '看不懂的欄名')).join('、')}` : off.length ? `${off.join('、')} 的內容不對` : '';
};
const shape = (x, id) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return '不是一筆紀錄'; if (!str(x.t) || !Object.hasOwn(SHAPE, x.t)) return '看不出是哪一種'; return fields(x, { i: int, id: str, t: str, ...SHAPE[x.t] }) || (x.id !== id ? '是別次的紀錄' : '');
};
/*
 * 基準答案能不能拿來比（30zt）。開頭要剛好一筆、欄位對、14 種工作和 14 個基準都齊、順序對。缺一個就沒有東西可以比，不能說答案變了。
 * 還有一種是順序錯位：每一種工作第一次的答案，合起來剛好就是那幾個基準、只是配錯工作，那是基準放錯位置，也不能說答案變了。真的跑的時候答案一不同就停，不會長成這樣。後來又變的，照「同一種工作前後不同」算失敗
 */
function basis(rows, id) {
  const heads = rows.filter(x => x.t === 'head'), h = heads[0], why = heads.length !== 1 ? `開頭有 ${heads.length} 筆` : shape(h, id) || roster(h.names, h.first).join('；'); if (why) return { first: null, why };
  const seen = new Map(); rows.filter(answered).forEach(x => { if (!seen.has(x.k)) seen.set(x.k, x.ans); }); const got = [...seen], line = f => got.map(f).sort().join();
  return got.some(([k, a]) => a !== h.first[k]) && line(([k]) => h.first[k]) === line(([, a]) => a) ? { first: null, why: '基準答案的順序跟工作對不上' } : { first: h.first, why: '' };
}
// 看得出是第幾次、哪一種工作，而且真的有答案的計算
const answered = x => x.t === 'calc' && !x.err && sum64(x.ans) && int(x.q) && x.k === x.q % JOBS.length && x.job === JOBS[x.k];
/*
 * 不管紀錄完不完整，光看留下來的就能確定的失敗：出錯、連續 3 次超過 5 秒、答案不同、記憶體上升。
 * 只看這一次的、自己看得懂的那幾筆；中間斷掉就不算連續。每一種失敗只靠自己的證據（30zt）：
 *   出錯、連續慢：跟總長、跟基準都無關。慢看起訖兩個讀數，讀數不全才看寫的毫秒數
 *   答案不同：有基準就跟基準比；沒有基準，只有同一種工作前後算出兩種答案才算
 *   記憶體上升：要知道總長（p），而且每一段都齊、都能用（climb）；跟前後兩筆的時間矛盾也不能用
 */
function known(p, rows, id) {
  const mine = rows.filter(x => x && typeof x === 'object' && x.id === id), base = basis(mine, id), was = base.first || [], bad = new Set(); let row = 0, prev = null;
  mine.filter(x => x.t === 'calc').forEach(x => {
    if (str(x.err) && x.err) bad.add(`${str(x.job) ? x.job : '有一次計算'}：${x.err}`); else if (answered(x)) { if (was[x.k] == null) was[x.k] = x.ans; else if (x.ans !== was[x.k]) bad.add(`${x.job}：${base.first ? '答案跟開始時不同' : '同一種工作前後答案不同'}`); }
    const ms = num(x.on) && num(x.off) ? x.off - x.on : num(x.ms) ? x.ms : 0; row = ms > SLOW && int(x.q) ? (prev != null && x.q === prev + 1 ? row + 1 : 1) : 0; prev = int(x.q) ? x.q : null; if (row >= 3) bad.add('連續 3 次超過 5 秒');
  });
  if (!p) return { fail: [...bad], base: base.why, odd: [] };
  const good = mine.map(x => !shape(x, id)), heads = mine.filter((x, i) => good[i] && x.t === 'head'), next = (i, step) => { let j = i + step; while (mine[j] && !good[j]) j += step; return mine[j]; }, head = x => x && (x.p || x.a), tail = x => x && (x.p || x.b);
  const mem = climb(p, mine.map((x, i) => (x.t !== 'slot' ? null : good[i] ? { ...x, from: tail(next(i, -1)), to: head(next(i, 1)) } : { off: `的紀錄看不懂（${shape(x, id)}）` })).filter(Boolean), heads.length === 1 ? heads[0].p[1] : null);
  if (mem.up) bad.add('記憶體上升'); return { fail: [...bad], base: base.why, odd: mem.odd };
}
/*
 * 拿逐次紀錄從第一筆重新判一次。o：{ id, minutes, simulated }。回傳 { fail: 確定的失敗, bad: 不能採用的原因, lines: 應該印出來的每一行, z: 重算的結果, rows: 幾筆 }
 * 不知道總長（minutes 是 0）：不重算、不猜，只回報跟總長無關的失敗，而且一定附上不能採用的原因（30zt）
 * 每一筆都要看得懂、接得上前一筆，而且跟重算的一樣：第幾次、輪到哪一種、常態或連算、計算時間、每一段的次數和 P95
 */
function audit(text, o) {
  const p = o.minutes ? plan(o.minutes) : null, kind = p ? kindOf(p, o.minutes, o.simulated) : '', raw = String(text).split('\n'), bad = [], lines = [kind], rows = []; let R = null, z = null, q = 0, span = null; if (raw.pop() !== '') bad.push('逐次紀錄最後一筆沒有寫完整');
  raw.forEach((x, i) => { try { const y = JSON.parse(x), z = JSON.stringify(y); rows.push(y); if (z !== x) bad.push(`逐次紀錄第 ${i + 1} 筆寫法不對（同一欄寫了兩次，或多了空白）`); } catch (e) { rows.push(null); bad.push(`逐次紀錄第 ${i + 1} 筆讀不出來`); } });
  const sees = known(p, rows, o.id); if (!p) return { fail: sees.fail, bad: [...bad, ...(sees.base ? [`逐次紀錄：${sees.base}`] : []), '不知道這一次是幾分鐘，足不足時、每一段、記憶體都沒辦法判斷'], lines: [], z: null, rows: rows.length, gc: false, span: null };
  const step = (x, i) => {
    const off = shape(x, o.id); if (off) return off; if (x.i !== i) return `編號是 ${x.i}`; if ((x.t === 'head') !== (i === 0)) return i ? '開頭又出現一次' : '第一筆不是開頭'; if (z) return '結尾後面還有紀錄';
    if (x.t === 'head') { const l = roster(x.names, x.first); if (l.length) return `工作名單不對：${l.join('；')}`; if (sees.base) return sees.base; if (x.minutes !== o.minutes) return `開頭寫 ${x.minutes} 分鐘`; if (x.hardMs !== SLOW) return `慢的界線寫 ${x.hardMs} 毫秒`; R = referee(p, x.names, x.first, x.hardMs, x.p, ''); R.gc = x.gc; span = [x.p[0]]; return ''; }
    const from = x.t === 'end' ? x.p : x.a, now = R.now(); if (from[1] < now[1] || from[0] < now[0]) return '時間比前一筆早'; if (R.look(from, false)) R.rest();
    if (x.t === 'end') { if (x.stopped) R.look(from, true); lines.push(R.summary()); z = R.settle(R.gc); span.push(x.p[0]); lines.push(lastLine(kind, z)); return x.state !== z.state || x.code !== z.code || x.runs !== z.runs || x.slots !== z.slots ? `結尾寫 ${x.state}、${x.runs} 次、${x.slots} 段，重算是 ${z.state}、${z.runs} 次、${z.slots} 段` : ''; }
    if (!R.ok()) return '已經該停了，後面還有紀錄';
    if (x.t === 'slot') { const s = R.tally(), at = R.at(); if (!R.due()) return '還沒到取樣的時候'; if (x.slot !== s.slot || x.n !== s.n || x.p95 !== s.p95) return `寫第 ${x.slot} 段 ${x.n} 次、P95 ${x.p95}，重算是第 ${s.slot} 段 ${s.n} 次、P95 ${s.p95}`; if (!reading(x.mem)) return '記憶體數字不對'; if (before(x.b, x.a)) return '時間倒退'; lines.push(slotLine(p, x, at)); R.slot(x, false); return ''; }
    if (R.due()) return '該取樣卻沒有取樣'; if (R.at() >= p.total) return '時間到了還在算'; if (x.q !== q) return `寫第 ${x.q} 次，應該是第 ${q} 次`; if (x.k !== q % JOBS.length || x.job !== JOBS[x.k]) return `輪到的工作不對（${x.k} ${x.job}）`; if (x.burst !== R.burst()) return '常態和連算寫反了';
    if (!(x.a[1] <= x.on && x.on <= x.off && x.off <= x.b[1])) return '計算的起訖順序不對'; if (x.ms !== x.off - x.on) return `計算時間寫 ${x.ms} 毫秒，起訖相差 ${x.off - x.on} 毫秒`; if (!x.err && !sum64(x.ans)) return '沒有答案'; q++; R.calc(x, x.ans, false); return '';
  };
  for (let i = 0; i < rows.length; i++) { const w = rows[i] ? step(rows[i], i) : '讀不出來'; if (w) { bad.push(`逐次紀錄第 ${i + 1} 筆：${w}`); break; } }   // 接不上以後，後面的就不能當證據
  if (sees.odd.length) bad.push(`記憶體的取樣不能用，沒有比較：${sees.odd.join('、')}`); if (!z && !bad.length) bad.push('逐次紀錄沒有結尾'); const sure = R ? R.fail() : '', fail = [sure, ...sees.fail].filter((x, i) => x && (!i || !sure.startsWith(x))); if (z && z.state !== 'pass' && z.state !== 'fail') bad.push(z.why);
  return { fail, bad, lines, z, rows: rows.length, gc: !!(R && R.gc), span: z ? span : null };
}
module.exports = { soak, plan, watch, enough, rise, roster, idle, audit, hash, fields, is: { num, int, bool, str, pt, list, sum64 }, JOBS, SKEW, DRIFT };
