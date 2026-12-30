/*
 * 30zf 的反例，可以拿來跑任何一版。用法：unshare -rn node trend-s1/check/repro-30zf.js [那一版的 trend-s1 資料夾]
 * 在修正前的 5c3c0c9 會列出每一個「還在」；修好以後應該全部是「已擋下」，對照都要維持「是」
 */
'use strict';
const path = require('path'), fs = require('fs'), dir = path.resolve(process.argv[2] || path.join(__dirname, '..')), need = f => require(path.join(dir, f));
const F = need('fake.js'), K = need('bars.js'), S1A = need('adapter.js'), D = need('scenes.js'), { LEAD, mk, feed } = need('cases.js'), SQ = require('./square.js')(K);
const T = '2026-12-24', Y = '2026-12-23', at = (h, d) => F.at(d || T, h), sel = F.sel, OPT = { fixedA: 2, lag: { d1: 180, h1: 5, m15: 5 } }, D0 = LEAD(0.5), slots = (d, tf) => K.slotsOf(d, tf), clone = v => JSON.parse(JSON.stringify(v));
const make = (d, h, uh, o) => { o = o || {}; return F.fromInput((o.raw ? x => x : SQ)({ d1: feed('d1', d, at('13:30', o.dd || Y)), h1: feed('h1', h, uh || at('11:00')) }), o); }, bar = (r, tf, d, i) => { const s = slots(d, tf)[i]; return r.find(x => x.type === 'bars' && x.tf === tf && x.day === d && x.rows[0].t === (tf === 'd1' ? d : F.iso(s.start))); };
const show = (r, t) => F.diagnose(r, sel, t, OPT), list = [], add = (w, f, want) => { let v; try { v = f(); } catch (e) { v = '測具中斷 ' + e.message; } list.push([w, v, !!want]); };

// 30zf-6：直接拿頁面自己的驗收函式來問。包裝只換真正畫出來的資料，警戒、文字、版本都不動
{
  const src = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), body = /accept\(o\) \{\n([\s\S]*?)\n    \},/.exec(src)[1], page = () => { const p = new Map(), f = new Function('o', 'S1D', 'src', 'prints', 'aged', body); return o => f(o, D, { feed: fd }, p, () => false); }, fd = { seq: 1, at: 5, data: 1 };
  // 整張卡（含原始資料）加上這一版實際送出的繪圖資料；edit 改 [點, 旗標] 的兩份來源
  const pack = id => { const o = D.build(D.SCENES.find(s => s.id === id)); return { token: 1, key: id, ...clone(o), versions: D.versions(id, fd, o.marks), origin: S1A.origin(o.card) }; };
  const cut = { 一點的價格: (d, g) => { const i = d.bars.length - 2; d.bars[i].c += 30e8; if (g) g.main[i].v += 30; }, 一點的時間: (d, g) => { const i = d.bars.length - 2; d.seq[i].end -= 864e5; if (g) g.main[i].t -= 864e5; }, 換算標記: (d, g) => { d.stale = !d.stale; if (g) g.stale = !g.stale; }, 尾端標記: (d, g) => { d.tail = d.tail ? null : [1]; if (g) g.tail = !g.tail; }, 換參考段: (d, g) => { d.ref = { tf: 'd1', sn: { code: 'pending' }, slot: { start: d.seq[d.seq.length - 5].start }, bars: d.bars.slice(-5), seq: d.seq.slice(-5), held: [], stale: false, prior: [] }; if (g) g.ref = g.main.slice(-5); } };
  for (const k of ['ok', 'read', 'reopen']) {
    add(`對照：${k} 正常包，頁面會採用`, () => page()(pack(k)), true);
    for (const [w, f] of Object.entries(cut)) add(`30zf-6 ${k} 首次收到只改「${w}」的包，仍採用`, () => { const o = pack(k); f(o.card.raw.d, o.plot); return page()(o); });
  }
  add('30zf-6 先收正常包，再收同一版只改一點的包，仍採用', () => { const a = page(), o = pack('ok'); cut.一點的價格(o.card.raw.d, o.plot); if (!a(pack('ok'))) throw new Error('正常包沒過'); return a(o); });
}
// 30zf-5B：同一刻撤回舊的無成交證明、換上另一筆
{
  const HV = D0.concat(mk([102, 103, 104, 103, 103.5], 0.5)), dz = D0.concat([{ c: 103.5, h: 104.5, l: 101.5 }]), r0 = F.fromInput(SQ({ d1: feed('d1', dz, at('13:30')), h1: feed('h1', HV, at('13:30')) }));
  const nt = (id, t, z) => F.sign({ type: 'noTrade', id, market: 'TWSE', symbol: F.SYM, tf: 'h1', day: T, start: slots(T, 'h1')[1].start, known: at(t), dataset: 'fake-min', endpoint: 'candles', proof: F.proof('h1', T, at(t)), ...z }), old = nt('NT-old', '13:41'), r = r0.filter(x => x !== bar(r0, 'h1', T, 1)).concat(old), a = F.reconcile(r, sel, T, at('15:10')), say = (l, t) => { const c = show(l, at(t)); if (c.stopped) throw new Error('整條線停下'); return c.recon; };
  add('對照：有一根無成交，對過帳是相符', () => say(r.concat(a), '15:59') === 'match', true);
  add('對照：相隔 5 秒才換上新證明，回到還沒對帳', () => say(r.concat(a, F.withdraw(old, at('16:00')), nt('NT-new', '16:00:05', { rev: 1 })), '16:01') === 'await', true);
  add('30zf-5B 同一刻換掉無成交證明，舊對帳仍寫相符', () => say(r.concat(a, F.withdraw(old, at('16:00')), nt('NT-new', '16:00', { rev: 1 })), '16:01') === 'match');
}
// 30zf-2：確認單列了四張，其中一張不合格
{
  const ds = ['2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], L = make(D0.concat(mk(new Array(12).fill(103), 0.5)), D0.concat(mk([102, 103], 0.5)), null, { raw: true }), m = bar(L, 'd1', ds[0], 0), sl = slots(ds[0], 'd1')[0], rest = L.filter(x => x !== m), g = (i, z, dt) => F.receipt('d1', ds[0], sl.start, sl.end, at('18:00', ds[i]) + (dt || 0), z), three = [1, 2, 3].map(i => g(i)), sick = g(2, { healthy: false, id: 'SICK' }, -10000);
  const say = l => F.sign({ type: 'lost', id: 'LOST', market: 'TWSE', symbol: F.SYM, tf: 'd1', day: ds[0], start: sl.start, known: at('19:00', ds[5]), by: 'Manson', tries: l.map(x => x.id) }), lost = l => F.assemble(rest.concat(l), sel, { ...OPT, now: at('11:06') }).inp.d1.lost[sl.start] != null;
  add('對照：三張合格收據加確認，永久缺成立', () => lost(three.concat(say(three))), true);
  add('對照：早先一次異常、之後正常，沒有列進確認單，仍成立', () => lost(three.concat(sick, say(three))), true);
  add('30zf-2 三張合格加一張異常都列進確認單，仍成立', () => lost(three.concat(sick, say(three.concat(sick)))));
}
let bad = 0; list.forEach(([w, v, want]) => { const good = want ? v === true : v === false; if (!good) bad++; console.log(`${good ? '✓' : '✗'}　${w}　→ ${typeof v === 'string' ? v : want ? (v ? '是' : '否') : v ? '還在' : '已擋下'}`); });
console.log(`30zf 反例：${list.length} 項，${bad} 個不符`); process.exitCode = bad ? 1 : 0;
