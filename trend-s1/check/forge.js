/*
 * 30zn 的正反例：一整份長測證據（stage.js 的 bundle）改一處以後，那一版 long-go.js 的 judge() 該說什麼。repro-30zn.js 和 test-zn.js 共用
 * 每一例：[分類, 說明, 應有的退出碼, 怎麼做]。怎麼做：o 是產生那一次執行的條件，edit 是跑完以後改哪裡，loose 是只改紀錄、不一起改指紋
 * 舊格式（30zm 以前）一筆是 { at, end, k, burst }／{ slot, n, p95, mem }，新格式見 soak.js 的 SHAPE；同一個意思兩種都改得到。時鐘全是模擬的，不抵任何真正經過的時間
 */
'use strict';
const S = 1000, MIN = 60000, LOUD = 1e9;
const calc = b => b.rows.filter(x => x && x.k != null), slot = b => b.rows.filter(x => x && x.slot != null), at = (b, x) => b.rows.indexOf(x), other = 'f'.repeat(64);
const renum = b => b.rows.forEach((x, i) => { if (x.i != null) x.i = i; });
// 從某個時刻起，連續 n 次改成 ms
const streak = (from, n, ms) => { let left = n; return (_, t) => (left && t >= from ? (left--, ms) : 300); };
const slow = o => ({ o: { hardMs: LOUD, forge: true, ...o } });
const CASES = [
  ['對照', '10 分鐘，什麼都沒改', 0, {}],
  ['對照', '480 分鐘，什麼都沒改', 0, { minutes: 480 }],
  ['對照', '兩次 5.1 秒以後恢復，不算連續三次', 0, { o: { cost: streak(0, 2, 5100) } }],
  // ── 逐次紀錄看得出來的失敗 ──
  ['失敗', '開頭三次 0–5.1、5.1–10.2、10.2–15.3 秒，第四次 15.3–15.5 秒', 1, slow({ cost: q => (q < 3 ? 5100 : q === 3 ? 200 : 300) })],
  ['失敗', '480 分鐘，跨過第 1、2 個循環的連續三次 5.1 秒', 1, { minutes: 480, ...slow({ cost: streak(10 * MIN - 6 * S, 3, 5100) }) }],
  ['失敗', '480 分鐘，最後連續三次 5.1 秒', 1, { minutes: 480, ...slow({ cost: streak(480 * MIN - 15200, 3, 5100) }) }],
  ['失敗', '連續三次 5.1 秒，而且沒有結束紀錄、被強制結束', 1, { ...slow({ cost: streak(0, 3, 5100) }), cut: true }],
  ['失敗', '連續三次 5.1 秒，後面又有一筆亂碼', 1, { ...slow({ cost: streak(0, 3, 5100) }), edit: b => { b.rows.push('{'); } }],
  ['失敗', '有一次的答案跟基準不同，結束紀錄仍寫通過', 1, { edit: b => { calc(b)[40].ans = other; } }],
  ['失敗', '有一次出錯，結束紀錄仍寫通過', 1, { edit: b => { Object.assign(calc(b)[40], { err: '壞了', ans: '' }); } }],
  ['失敗', '記憶體一路上升，結束紀錄仍寫通過', 1, { edit: b => slot(b).forEach((x, i) => { x.mem = 20 + 10 * i; }) }],
  // ── 慢的額度和閒置 ──
  ['額度', '有一次 15 秒，結束紀錄仍寫通過', 3, { o: { forge: true, cost: streak(100 * S, 1, 15000) } }],
  ['額度', '同一個循環超過的部分加起來 10.2 秒，結束紀錄仍寫通過', 3, { o: { forge: true, cost: (q, t) => (q % 3 === 0 && q < 9 ? 8400 : 300) } }],
  // ── 逐次紀錄本身 ──
  ['紀錄', '第一段的次數寫成 777', 3, { edit: b => { slot(b)[0].n = 777; } }],
  ['紀錄', '第一段的 P95 改掉', 3, { edit: b => { slot(b)[0].p95 += 1; } }],
  ['紀錄', '第一段的記憶體改掉，跟印出來的不同', 3, { edit: b => { slot(b)[0].mem += 7; } }],
  ['紀錄', '前兩次對調', 3, { edit: b => { const [x, y] = calc(b), i = at(b, x), j = at(b, y); b.rows[i] = y; b.rows[j] = x; } }],
  ['紀錄', '前兩次對調，編號也一起改', 3, { edit: b => { const [x, y] = calc(b), i = at(b, x), j = at(b, y); b.rows[i] = y; b.rows[j] = x; if (x.q != null) [x.q, y.q] = [y.q, x.q]; renum(b); } }],
  ['紀錄', '只有「第幾次」寫錯', 3, { edit: b => { const x = calc(b)[2]; if (x.q != null) x.q = 9; } }],
  ['紀錄', '第一次的工作編號寫成 20', 3, { edit: b => { calc(b)[0].k = 20; } }],
  ['紀錄', '第二次的工作換成別種', 3, { edit: b => { calc(b)[1].k = 5; } }],
  ['紀錄', '第一次常態改寫成連算', 3, { edit: b => { calc(b)[0].burst = true; } }],
  ['紀錄', '第一次的結束時間是 -2', 3, { edit: b => { const x = calc(b)[0]; if (x.off != null) x.off = x.on - 2; else x.end = -2; } }],
  ['紀錄', '第三次跟第二次重疊', 3, { edit: b => { const [, x, y] = calc(b); if (y.on != null) { y.a = x.a.slice(); y.on = x.on + 100; y.off = x.on + 400; y.b = [x.a[0] + 400, x.on + 400]; } else { y.at = x.at + 100; y.end = x.at + 400; } } }],
  ['紀錄', '計算時間寫得比起訖短', 3, { edit: b => { calc(b)[3].ms = 1; } }],
  ['紀錄', '時間寫成文字', 3, { edit: b => { const x = calc(b)[3], k = x.off != null ? 'off' : 'end'; x[k] = String(x[k]); } }],
  ['紀錄', '時間是空的（無限大存下來會變空）', 3, { edit: b => { const x = calc(b)[3]; x[x.off != null ? 'off' : 'end'] = Infinity; } }],
  ['紀錄', '少一欄', 3, { edit: b => { const x = calc(b)[3]; delete x[x.err != null ? 'err' : 'burst']; } }],
  ['紀錄', '多一欄', 3, { edit: b => { calc(b)[3].more = 1; } }],
  ['紀錄', '最後多一個空的 {}', 3, { edit: b => { b.rows.push({}); } }],
  ['紀錄', '最後多一個 null', 3, { edit: b => { b.rows.push('null'); } }],
  ['紀錄', '一筆同時是計算又是取樣', 3, { edit: b => { calc(b)[3].slot = 1; } }],
  ['紀錄', '中間少一次計算，次數也一起改', 3, { edit: b => { b.rows.splice(at(b, calc(b)[20]), 1); b.rec.runs--; renum(b); } }],
  ['紀錄', '同一次計算出現兩遍，次數也一起改', 3, { edit: b => { const x = calc(b)[20]; b.rows.splice(at(b, x), 0, { ...x }); b.rec.runs++; renum(b); } }],
  ['紀錄', '最後一筆被切掉一半', 3, { edit: b => { const x = JSON.stringify(b.rows.pop()); b.raw = x.slice(0, x.length >> 1); } }],
  ['紀錄', '混進另一次執行的一筆', 3, { edit: (b, twin) => { const i = at(b, calc(b)[30]); b.rows[i] = twin.rows[i]; } }],
  ['紀錄', '整份換成另一次執行的', 3, { edit: (b, twin) => { b.rows = twin.rows; } }],
  ['紀錄', '逐次紀錄是空的', 3, { edit: b => { b.rows = []; } }],
  // ── 結束紀錄、輸出、程序狀態 ──
  ['結束', '結束紀錄刪掉日曆時鐘的時間', 3, { edit: b => { b.rec.ran = { mono: b.rec.ran.mono }; } }],
  ['結束', '結束紀錄的時間都不見', 3, { edit: b => { delete b.rec.ran; } }],
  ['結束', '結束紀錄的時間寫長一分鐘', 3, { edit: b => { b.rec.ran = { wall: b.rec.ran.wall + MIN, mono: b.rec.ran.mono + MIN }; } }],
  ['結束', '結束紀錄的日曆時間差 1 毫秒', 3, { edit: b => { b.rec.ran = { ...b.rec.ran, wall: b.rec.ran.wall + 1 }; } }],
  ['結束', '結束紀錄寫的是 480 分鐘', 3, { edit: b => { b.rec.minutes = 480; } }],
  ['結束', '結束紀錄的次數少一', 3, { edit: b => { b.rec.runs--; } }],
  ['結束', '結束紀錄多一欄', 3, { edit: b => { b.rec.more = 1; } }],
  ['結束', '結束紀錄是別次的', 3, { edit: b => { b.rec.id = 'b2b2b2b2b2b2b2b2'; } }],
  ['結束', '結束紀錄是別次的，而且寫失敗：不能當成這一次失敗', 3, { edit: b => { Object.assign(b.rec, { id: 'b2b2b2b2b2b2b2b2', state: 'fail', code: 1, why: '答案不同' }); b.code = 1; } }],
  ['結束', '只改逐次紀錄的一個記憶體小數，指紋沒改', 3, { loose: true, edit: b => { slot(b)[0].mem += 0.01; } }],
  ['結束', '印出來的統計改了一個字', 3, { edit: b => { b.log = b.log.map(x => x.replace(/超過 5 秒 0 次/, '超過 5 秒 1 次')); } }],
  ['結束', '印出來的少一段', 3, { edit: b => { b.log.splice(2, 1); } }],
  ['結束', '程式離開時不是 0', 3, { edit: b => { b.code = 1; } }],
  ['結束', '被 SIGKILL 結束', 3, { edit: b => { b.code = null; b.signal = 'SIGKILL'; } }],
  ['結束', '最後一段取樣時被中止，結束紀錄仍寫通過', 3, { o: { forge: true, last: true } }],
  // ── 外面自己量的時間 ──
  ['外面', '沒有外面量的時間', 3, { edit: b => { delete b.outer; } }],
  ['外面', '外面只過了 1 分鐘', 3, { edit: b => { b.outer.b = [b.outer.a[0] + MIN, b.outer.a[1] + MIN]; } }],
  ['外面', '外面的兩個時鐘差了 9 秒', 3, { edit: b => { b.outer.b[0] += 9 * S; } }],
  ['外面', '外面的時鐘倒退', 3, { edit: b => { b.outer.b = [b.outer.a[0] - 1, b.outer.a[1] - 1]; } }],
];
// 照一例的條件做出 judge() 要的東西
async function make(stage, soak, c) {
  const x = c[3], minutes = x.minutes || 10, o = { ...x.o }; if (o.last) { let hit = false; const n = 8; o.mem = i => { if (i === n - 1) hit = true; return 50; }; o.stop = () => hit; delete o.last; }
  const b = await stage.bundle(soak, minutes, o), twin = x.edit && x.edit.length > 1 ? await stage.bundle(soak, minutes, { id: 'b2b2b2b2b2b2b2b2', cost: () => 299 }) : null; const seal = b.neo ? (z => ({ rows: z.rows, sha: z.sha }))(JSON.parse(stage.pack(b).text.trim().split('結束紀錄　').pop())) : {};
  if (x.edit) x.edit(b, twin); if (x.cut) { b.code = null; b.signal = 'SIGKILL'; } const p = stage.pack(b, x.loose && seal); return x.cut ? { ...p, text: p.text.split('結束紀錄　')[0] } : p;
}
module.exports = { CASES, make };
