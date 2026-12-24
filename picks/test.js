/* 每日前三名的測試：node picks/test.js（不連網，用自己編的 K 棒檢查每一條規則） */
'use strict';
const assert = require('assert');
const R = require('./rules.js'), { update, listOf } = require('./run.js');
const T0 = Date.parse('2024-01-01T00:00:00+08:00');
let n = 0;
const ok = (name, f) => { f(); n++; console.log('✓', name); };

// 交易日：跳過六日
const cal = []; for (let t = T0; cal.length < 460; t += R.DAY) if (![0, 6].includes(new Date(t + 8 * 3600e3).getUTCDay())) cal.push(t);
const bar = (t, o, h, l, c, lots) => ({ t, o, h, l, c, raw: c, val: c * lots * 1000 });
const D = 450;    // 選股日
// 平盤很久 → 前幾天突破（日線翻多）→ 選股日漲 5%、爆量、收最高
function stock(o = {}) {
  const b = cal.slice(0, D).map((t, i) => { const c = i < D - 5 ? 100 : 108 + (i - D + 5); return bar(t, c, c + 1, c - 1, c, 1000); });
  if (o.peak) b[D - 40].h = o.peak;
  const p = b[D - 1].c, c = p * (1 + (o.pct == null ? 5 : o.pct) / 100);
  if (o.prevLimit) { b[D - 1].c = b[D - 1].raw = b[D - 2].c * 1.098; b[D - 1].h = b[D - 1].c; }
  const c2 = o.prevLimit ? b[D - 1].c * 1.05 : c;
  b.push(bar(cal[D], p, o.high || c2, p - 2, c2, o.lots || 3000));
  for (const [i, x] of (o.after || []).entries()) if (x) b.push(bar(cal[D + 1 + i], ...x, 1000));
  return b;
}
const S = (code, bars) => ({ s: { code, name: code, mkt: 'tse' }, bars });
const pick = (...L) => R.pick(L, cal[D]);
const flat = new Map(cal.map(t => [t, { o: 1000, c: 1000 }]));

ok('符合全部條件會選到 A 組', () => { const r = pick(S('1111', stock())); assert.deepEqual(r.matched, { a: 1, b: 0 }); assert.equal(r.picks[0].volX, 3); assert.equal(r.picks[0].group, 'a'); assert.equal(r.picks[0].tt, 1); });
ok('漲太少、漲 8%～9.5%、量不夠、沒有大人、上影線太長都不選', () => {
  for (const o of [{ pct: 2.9 }, { pct: 8.1 }, { pct: 9.4 }, { lots: 900 }, { lots: 1900 }, { high: 125 }]) assert.deepEqual(pick(S('1', stock(o))).matched, { a: 0, b: 0 }, JSON.stringify(o));
});
ok('漲停＋有大人歸 B 組，名次和 A 組分開算', () => { const r = pick(S('1', stock({ pct: 9.9, lots: 9000 })), S('2', stock())); assert.deepEqual(r.picks.map(p => [p.group, p.code, p.rank]), [['a', '2', 1], ['b', '1', 1]]); });
ok('日線空方也會選，只是記錄方向', () => {   // 前面一路在 130，五天前跌到 100，今天反彈 5%
  const b = stock(); b.forEach((x, k) => Object.assign(x, k < D - 5 ? bar(x.t, 130, 131, 129, 130, 1000) : k < D ? bar(x.t, 100, 101, 99, 100, 1000) : bar(x.t, 100, 105, 99, 105, 3000)));
  assert.equal(pick(S('1', b)).picks[0].tt, -1);
});
ok('照量比排序，只取前三', () => { const r = pick(S('1', stock({ lots: 2500 })), S('2', stock({ lots: 5000 })), S('3', stock({ lots: 4000 })), S('4', stock({ lots: 3000 }))); assert.deepEqual(r.picks.map(p => p.code), ['2', '3', '4']); assert.equal(r.matched.a, 4); });
ok('A 組只看成交金額前 25 名', () => { const L = Array.from({ length: 25 }, (_, i) => { const b = stock({ lots: 9000 }); b.slice(D - 4, D).forEach(x => { x.val = x.c * 8000 * 1000; }); return S('b' + i, b); }); assert.equal(pick(...L, S('small', stock())).matched.a, 0); assert.equal(pick(...L.slice(1), S('small', stock())).matched.a, 1); });
ok('選股不受之後的 K 棒影響（沒有偷看未來）', () => { const a = pick(S('1', stock())), b = pick(S('1', stock({ after: [[200, 300, 50, 60], [60, 61, 59, 60]] }))); assert.deepEqual(a, b); });
ok('壓力價用前波高點；沒有就用收盤＋2×ATR；停損是當天最低', () => {
  const a = pick(S('1', stock({ peak: 125 }))).picks[0], b = pick(S('1', stock())).picks[0];
  assert.equal(a.target, 125); assert.equal(a.targetFrom, '前波高點'); assert.equal(a.stop, 110); assert(b.target > b.close && b.targetFrom !== '前波高點');
});
const P0 = pick(S('1', stock({ peak: 125 }))).picks[0];
const tr = (after, idx = flat, c = cal) => R.track(P0, stock({ peak: 125, after }), c, idx);
ok('報酬從隔天開盤算、扣 0.585% 成本', () => { const t = tr([[120, 121, 119, 120], [120, 122, 119, 121.2], [121, 122, 119, 120], [120, 121, 119, 120], [120, 121, 119, 123.1]]); assert.equal(t.status, 'done'); assert.equal(t.days[1].ret, 0.42); assert.equal(t.days[4].ret, 2); assert.equal(t.first, 'none'); assert.equal(t.plan, 2); });
ok('同一天碰到兩個價，算停損', () => { const t = tr([[120, 126, 109, 120]]); assert.equal(t.first, 'stop'); assert.equal(t.plan, -8.92); });
ok('先碰壓力價就照壓力價賣；跳空跌破用開盤價賣', () => { assert.equal(tr([[120, 125, 119, 124]]).plan, 3.58); assert.equal(tr([[120, 121, 119, 120], [105, 106, 104, 105]]).plan, -13.08); });
ok('隔天鎖漲停買不到', () => { const L = Math.round(P0.close * 1.099 * 100) / 100; assert.equal(tr([[L, L, L, L]]).status, 'nofill'); });
ok('除息不會被當成跌破停損', () => { const b = stock({ peak: 125, after: [[120, 121, 119, 120], [120, 121, 119, 120]] }); b.forEach((x, i) => { if (i <= D + 1) for (const k of ['o', 'h', 'l', 'c']) x[k] *= 0.9; }); Object.assign(b[D + 2], { o: 108, h: 109, l: 107.5, c: 108, raw: 108 }); const t = R.track(P0, b, cal, flat); assert.equal(t.first, null); assert(Math.abs(t.days[1].ret + 0.585) < 0.01); assert.equal(t.entry, 120); });
ok('當天日 K 還沒到就等，不會補成平盤', () => { const t = tr([[120, 121, 119, 120]]); assert.equal(t.status, 'open'); assert.equal(t.days.length, 1); });

// 整個流程：逐日更新，和一次補算的結果要一樣；選過的不會再變
const mk = d => { const L = [S('1111', stock({ peak: 125, after: Array(6).fill([120, 121, 119, 120]) }))]; for (let i = 0; i < 9; i++) L.push(S('9' + i, cal.map(t => bar(t, 50, 51, 49, 50, 1000)))); return L.map(x => ({ s: x.s, bars: x.bars.filter(b => b.t <= cal[d]) })); };
const M = d => cal.slice(0, d + 1).map(t => bar(t, 1000, 1010, 990, 1000, 1));
const at = (d, h) => cal[d] + h * 3600e3;
ok('逐日更新：選出後不改，滿 5 天定案', () => {
  let db = update(null, mk(D), M(D), at(D, 16)); assert.equal(db.days.length, 1); assert.equal(db.days[0].late, false);
  const frozen = JSON.stringify({ ...db.days[0].picks[0], track: 0 });
  for (let d = D + 1; d <= D + 5; d++) db = update(JSON.parse(JSON.stringify(db)), mk(d), M(d), at(d, 16));
  assert.equal(JSON.stringify({ ...db.days[0].picks[0], track: 0 }), frozen);
  assert.equal(db.days[0].picks[0].track.status, 'done'); assert.equal(db.days.length, 6); assert.equal(R.stats(db.days.flatMap(x => x.picks)).n, 1);
  const again = update(JSON.parse(JSON.stringify(db)), mk(D + 5), M(D + 5), at(D + 5, 20)); assert.deepEqual(again.days, db.days);
});
ok('盤中不選今天；隔天開盤後才補的會標記補選', () => {
  let db = update(null, mk(D - 1), M(D - 1), at(D - 1, 16)); db = update(db, mk(D), M(D), at(D, 11)); assert.equal(db.days.length, 1);
  db = update(db, mk(D), M(D), at(D + 1, 10)); assert.equal(db.days[1].late, true);
});
ok('第一次在開盤後才執行：不回頭補前一天', () => { const db = update(null, mk(D), M(D), at(D + 1, 10)); assert.equal(db.days.length, 0); });
ok('當天資料不齊就先不選', () => { const L = mk(D); L.slice(5).forEach(x => x.bars.pop()); const db = update({ version: R.VERSION, start: R.ymd(cal[D]), days: [] }, L, M(D), at(D, 16)); assert.equal(db.days.length, 0); });

// 官方名單連不上時改用存檔
(async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picks-')), now = Date.parse('2026-12-24T15:41:00+08:00');
  const rows = k => Array.from({ length: k }, (_, i) => ({ code: String(1000 + i), name: '測' + i, mkt: 'otc', date: '2026-12-24' }));
  const save = (d, k) => fs.writeFileSync(path.join(dir, `${d}-otc.csv.gz`), zlib.gzipSync(['code,name,open,high,low,close,volume_shares,value', ...rows(k).map(r => `${r.code},${r.name},1,1,1,1,1000,1000`)].join('\n')));
  const down = async () => { throw new Error('HTTP 525'); };
  const okA = async (name, f) => { await f(); n++; console.log('✓', name); };
  await okA('官方名單正常就用官方的', async () => { save('2026-12-23', 800); const L = await listOf('otc', async () => rows(900), dir, now); assert.equal(L.length, 900); assert.equal(L[0].date, '2026-12-24'); });
  await okA('官方連不上或名單不完整，改用最近一次存檔', async () => { save('2026-12-22', 700); for (const f of [down, async () => rows(50)]) { const L = await listOf('otc', f, dir, now); assert.equal(L.length, 800); assert.deepEqual([L[0].code, L[0].mkt, L[0].date], ['1000', 'otc', '2026-12-23']); } });
  await okA('存檔太舊或沒有存檔就停，不用殘缺名單', async () => { await assert.rejects(listOf('otc', down, dir, now + 20 * 864e5)); await assert.rejects(listOf('tse', down, dir, now)); });
  fs.rmSync(dir, { recursive: true });
  console.log(`全部 ${n} 項通過`);
})().catch(e => { console.error(e); process.exit(1); });
