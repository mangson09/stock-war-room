/* 第一階段：第十二輪補正與對帳。只讀同一份快照，不改第十二輪任何結果 */
'use strict';
const L = require('./lib.js'); const { fs, path, ymd, avg, med, Q, G, PER, FEE, TAX, SLIP } = L;
const R12 = path.join(__dirname, '../round12/output'), OUT = path.join(R12, '補充對帳'), csv = L.writer(OUT);
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const W = L.setup(), { D, SG, ctx, lite, tr, mon } = W, P = PER['2015-2026'], S = {}, NAMES = Object.keys(G), fn = g => g.replace('+', 'plus');
const base = { capital: 600000, risk: 0.005, maxPos: 8, cap: 0.15, init: 2.5, from: P.from, to: P.to };
const sim = (g, o = {}, c = ctx) => L.simulate(c, { ...base, ...G[g], ...o });
const rd = f => { const t = fs.readFileSync(path.join(R12, f), 'utf8').replace(/^\ufeff/, '').trim().split('\n').map(x => x.split(',')); const h = t.shift(); return t.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };

// ---- 1 五組：逐日帳戶、持倉、逐筆、委託 ----
const MAIN = {}, MET = {}, chk = [], perf = [];
const PH = ['ann', 'avg', 'med', 'worst', 'best', 'mdd', 'longest', 'longCal', 'openDays', 'openDD', 'ge5', 'ge10', 'lt5', 'n', 'missRun', 'lossRun', 'expo', 'pos', 'trades', 'open', 'win', 'pf', 'fees', 'tax', 'slip', 'cost', 'costPct', 'end'];
const PN = ['年化', '月平均', '月中位數', '最差月', '最佳月', '每日最大回落', '最長回本(交易日)', '最長回本(日曆日)', '期末未回本(交易日)', '期末距高點', '≥5%月數', '≥10%月數', '<−5%月數', '完整月數', '最長連續未達5%(月)', '最長連虧(月)', '平均持股比例', '平均檔數', '已平倉筆數', '期末未平倉', '勝率', '獲利因子', '已平倉手續費(元)', '已平倉證交稅(元)', '已平倉滑價(元)', '全部交易成本(元，至2026-11-30)', '年平均成本占淨值', '期末淨值(2026-11-30)'];
for (const g of NAMES) {
  const hold = [], R = sim(g, { onClose: (d, p, k) => hold.push([ymd(d), p.id, p.X.code, p.X.name, p.sh, p.rawP, p.P, p.X.bars[k].c, p.X.bars[k].raw, p.lastV, ymd(p.X.bars[k].t) === ymd(d) ? '' : '沿用 ' + ymd(p.X.bars[k].t), p.pend ? p.pend.why : '']) });
  MAIN[g] = R; const m = MET[g] = L.metrics(R, P, mon); perf.push([g, ...PH.map(k => m[k])]);
  const o = rd(`每日淨值_${fn(g)}.csv`); let df = 0, dc = 0, dn = 0; R.days.forEach((x, i) => { df = Math.max(df, Math.abs(x.eq - o[i]['淨值'])); dc = Math.max(dc, Math.abs(x.cash - o[i]['現金'])); if (x.n !== +o[i]['檔數']) dn++; });
  chk.push([g, R.days.length, o.length, df, dc, dn, R.trades.length + R.open.length, rd(`逐筆成交_${fn(g)}.csv`).length, R.checks.reconcile, R.checks.negCash]);
  if (df > 0.0051 || dc > 0.0051 || dn) throw new Error('與第十二輪不同：' + g);
  csv(`每日帳戶_${fn(g)}.csv`, ['日期', '淨值', '現金', '持股市值', '持股比例', '檔數', '開盤前空位', '候選檔數', '當天買進檔數', '當天賣出檔數', '當天交易成本(元)', '開盤交易後持股比例', '含息大盤指數'], R.days.map(x => [ymd(x.d), x.eq, x.cash, x.mv, x.mv / x.eq, x.n, x.slots0, x.cand, x.bought, x.sold, x.cost, x.wOpen, tr.get(x.d)]));
  csv(`每日持倉_${fn(g)}.csv`, ['日期', '編號', '股票', '名稱', '股數', '買進原始價', '買進還原價', '當日還原收盤', '當日原始收盤', '市值', '收盤價來源', '待賣原因'], hold);
  csv(`逐筆成交_${fn(g)}.csv`, ['編號', '股票', '名稱', '訊號日', '買進日', '買進原始價', '買進還原價', '訊號日ATR14', '股數', '買進總支出(含費用滑價)', '出場訊號日', '賣出日', '賣出原始價', '賣出還原價', '賣出淨收入', '出場原因', '持有交易日', '淨報酬', '淨損益', '手續費', '證交稅', '滑價', '延後天數', '狀態'],
    [...R.trades.map(t => [t.id, t.code, t.name, ymd(t.ts), ymd(t.t), t.rawIn, t.P, t.A, t.shares, t.cost, ymd(t.tSig), ymd(t.tx), t.rawOut, t.xAdj, t.net, t.why, t.days, t.ret, t.pnl, t.fees, t.tax, t.slip, t.delay || 0, '已平倉']), ...R.open.map(t => [t.id, t.code, t.name, ymd(t.ts), ymd(t.t), t.rawIn, t.P, t.A, t.shares, t.cost, '', '', '', '', '', t.pend || '', '', t.ret, t.pnl, '', '', '', '', '期末未平倉'])]);
  const od = R.signals.filter(s => ['成交', '開盤超過限價', '開盤無法成交', '資金不足'].includes(s.r));
  csv(`委託明細_${fn(g)}.csv`, ['訊號日(收盤後決定)', '委託日(開盤前送出)', '模擬成交時間', '股票', '名稱', '排序名次', '候選檔數', '開盤前空位', '60日漲幅', '訊號日原始收盤', '限價(昨收+3%)', '當日原始開盤', '目標股數', '委託股數', '成交股數', '結果', '成交編號'], od.map(s => { const B = s.X.bars, e = s.X.idx.get(s.od), b = e != null ? B[e] : null; return [ymd(s.d), ymd(s.od), s.r === '成交' ? '當日開盤 09:00（日線開盤價近似）' : '', s.X.code, s.X.name, s.rank, s.cand, s.slots0, s.rs, B[s.i].raw, B[s.i].raw * 1.03, b ? b.o * b.raw / b.c : '', s.want, s.osh, s.sh, s.r, s.id]; }));
}
csv('績效摘要_未四捨五入.csv', ['代號', ...PN], perf);
csv('與第十二輪逐日核對.csv', ['代號', '本次天數', '第十二輪天數', '淨值最大差(元)', '現金最大差(元)', '檔數不同天數', '本次筆數', '第十二輪筆數', '帳戶對帳差(元)', '現金為負天數'], chk);

// ---- 2 訊號對帳 ----
{ const rows = [], b4 = [], pd = []; S.sig = {};
  for (const g of ['A60', 'H250+']) { const R = MAIN[g], c = {}; R.signals.forEach(s => { c[s.r] = (c[s.r] || 0) + 1; }); const all = R.signals.length, passF = all - (c['大盤日線空'] || 0) - (c['沒有比大盤強'] || 0);
    const pre = R.signals.filter(s => s.d < P.from), preP = pre.filter(s => !['大盤日線空', '沒有比大盤強'].includes(s.r)), pend = R.pending, lastD = R.days[R.days.length - 1].d;
    let s4 = 0, lastPass = 0; for (const [t, l] of SG.sigs) if (t >= P.from) { const k = l.filter(s => !s.why).length; s4 += k; if (t === lastD) lastPass += k; }
    const lastHeld = lastPass - pend.length, fil = (c['開盤超過限價'] || 0) + (c['開盤無法成交'] || 0), need = passF - (c['EMA20未高於EMA60'] || 0) - (c['已持有'] || 0), sent = (c['成交'] || 0) + fil;
    S.sig[g] = { all, c, passF, s4, pre: preP.length, pend: pend.length, lastHeld, need, sent };
    rows.push([g, '第七節原因合計（池內原始訊號）', all, ''], [g, '減：大盤日線空', -(c['大盤日線空'] || 0), ''], [g, '減：沒有比大盤強', -(c['沒有比大盤強'] || 0), ''], [g, '＝第七節口徑：通過大盤與強度', passF, '訊號日範圍 2014-12-31～2026-12-18 的已處理訊號，加上 12/21 收盤當下已判定的部分'],
      [g, '減：2014-12-31 的訊號（2015 年第一個交易日買）', -preP.length, '第四節只數訊號日在 2015-01-01 以後的'], [g, '加：2026-12-21 訊號（要隔天才買，期末待執行）', pend.length, '第七節沒有結果可記，所以沒列'], [g, '＝第四節口徑', passF - preP.length + pend.length, '第四節直接計數為 ' + s4],
      [g, '第七節口徑再減 EMA 濾網與已持有＝真正候選', need, ''], [g, '其中額滿（沒有掛單）', c['額滿'] || 0, ''], [g, '其中資金不足（沒有掛單）', c['資金不足'] || 0, ''], [g, '其中已掛單', sent, ''], [g, '　掛單後開盤超過 +3% 沒成交', c['開盤超過限價'] || 0, '限價單已送出，占用當天名額'], [g, '　掛單後開盤無成交量或無價', c['開盤無法成交'] || 0, '同上'], [g, '　成交', c['成交'] || 0, ''], [g, '委託成交率', (c['成交'] || 0) / sent, '成交／已掛單'], [g, '候選變成成交的比例', (c['成交'] || 0) / need, '成交／真正候選']);
    preP.forEach(s => b4.push([g, '第七節有、第四節沒有', ymd(s.d), s.X.code, s.X.name, s.r])); pend.forEach(s => b4.push([g, '第四節有、第七節沒有', ymd(s.d), s.X.code, s.X.name, '期末待執行']));
    if (g === 'A60' && (s4 !== passF - preP.length + pend.length || s4 !== 23005 || all !== 56991)) throw new Error('訊號仍對不上 ' + JSON.stringify(S.sig[g]));
    csv(`候選與結果_${fn(g)}.csv`, ['訊號日', '股票', '名稱', '60日漲幅', '20日平均成交值(元)', '結果', '委託日', '排序名次', '候選檔數', '開盤前空位', '成交編號'], [...R.signals.map(s => [ymd(s.d), s.X.code, s.X.name, L.rs60(s.X, s.i), Math.round(s.X.v20[s.i]), s.r, s.od ? ymd(s.od) : '', s.rank, s.cand, s.slots0, s.id]), ...pend.map(s => [ymd(s.d), s.X.code, s.X.name, s.rs, Math.round(s.X.v20[s.i]), '期末待執行', '', '', '', '', ''])]);
    const K = { '沒有候選': 0, '有候選但沒有空位': 0, '有空位且候選多於空位': 0, '無須競爭（候選≤空位）': 0 }, sl = { a: 0, b: 0 }; for (const x of R.days) { const k = !x.cand ? '沒有候選' : x.slots0 <= 0 ? '有候選但沒有空位' : x.cand > x.slots0 ? '有空位且候選多於空位' : '無須競爭（候選≤空位）'; K[k]++; if (k === '有空位且候選多於空位') { sl.a += x.slots0; sl.b += x.cand; } }
    S.sig[g].K = K; for (const k in K) pd.push([g, k, K[k], K[k] / R.days.length, k === '有空位且候選多於空位' ? sl.a : '', k === '有空位且候選多於空位' ? sl.b : '']); }
  csv('訊號對帳.csv', ['代號', '項目', '數量', '說明'], rows); csv('訊號差異逐筆.csv', ['代號', '差異', '訊號日', '股票', '名稱', '結果'], b4); csv('名額競爭日統計.csv', ['代號', '交易日類型', '天數', '占全部交易日', '這些日子的空位合計', '這些日子的候選合計'], pd); }

// ---- 3 成本公式 ----
{ const rows = [], C = [['一般滑價 0.1%（主表）', {}], ['總折減 0.5%（04 的作法，取代滑價）', { sellHair: 0.005 }], ['總折減 1%（04 的作法，取代滑價）', { sellHair: 0.01 }], ['滑價＋額外 0.5%', { extraHair: 0.005 }], ['滑價＋額外 1%', { extraHair: 0.01 }]]; S.cost = {};
  for (const [n, o] of C) for (const cm of [1, 2]) for (const g of NAMES) { const R = sim(g, { ...o, costMult: cm }, lite), m = L.metrics(R, P, mon), h = o.extraHair ? SLIP * cm + o.extraHair : o.sellHair || SLIP * cm; const M = MAIN[g], sg = M.trades.reduce((a, t) => a + t.shares * t.rawIn * t.xAdj / t.P, 0);
    S.cost[[n, cm, g].join('|')] = m.ann; rows.push([n, cm === 1 ? '正常' : '加倍', g, h, h - SLIP * cm, m.ann, m.mdd, m.worst, m.ge5, m.ge10, m.lt5, m.trades, Math.round(sg * (h - SLIP * cm)), Math.round(M.eq - R.eq)]); }
  csv('賣出折減對照.csv', ['情境', '費用稅滑價', '代號', '賣方總折減', '比同成本基準多出的折減', '年化', '每日最大回落', '最差月', '≥5%月數', '≥10%月數', '<−5%月數', '平倉筆數', '主表同一批成交只加折減的損失(元)', '期末淨值與主表實際差(元)'], rows);
  const r2 = []; S.minFee = {}; for (const g of NAMES) { const a = L.metrics(sim(g, { minFee: 20 }, lite), P, mon); S.minFee[g] = a.ann; r2.push([g, MET[g].ann, a.ann, a.ann - MET[g].ann]); } csv('最低手續費20元.csv', ['代號', '主表年化', '每筆至少 20 元的年化', '差'], r2); }

// ---- 4 第十二輪隨機排序 200 次逐次結果（同一種子序列重現） ----
{ const rows = [], RA = {}, RH = {}; for (const g of NAMES) { RA[g] = []; RH[g] = []; for (let k = 0; k < 200; k++) { const m = L.metrics(sim(g, { rnd: L.mk(1000 + k), light: true }, lite), P, mon); RA[g].push(m.ann); const h = L.metrics(sim(g, { rank: L.rndRank(k + 1), light: true }, lite), P, mon); RH[g].push(h.ann); rows.push([g, k, 1000 + k, m.ann, m.mdd, m.worst, m.ge5, m.ge10, m.lt5, m.trades, k + 1, h.ann, h.mdd, h.ge5, h.ge10]); } }
  csv('隨機排序200次.csv', ['代號', '次', '第十二輪種子', '年化', '每日最大回落', '最差月', '≥5%月數', '≥10%月數', '<−5%月數', '平倉筆數', '配對種子', '配對亂數年化', '配對最大回落', '配對≥5%月數', '配對≥10%月數'], rows);
  const w = (o, a, b) => o[a].filter((x, i) => x > o[b][i]).length / 200; S.rand = { old: Object.fromEntries(NAMES.map(g => [g, [med(RA[g]), RA[g].filter(x => x >= MET[g].ann).length]])), neu: Object.fromEntries(NAMES.map(g => [g, [med(RH[g]), RH[g].filter(x => x >= MET[g].ann).length]])), h250: [w(RA, 'H250', 'A60'), w(RH, 'H250', 'A60')], h250p: [w(RA, 'H250+', 'A60'), w(RH, 'H250+', 'A60')] }; }

// ---- 5 被剔除的日線 ----
{ const rows = [], near = [], cnt = { 上市初期: 0, 暖機期: 0, 之後: 0 }; const hit = {}; const T0 = {};
  for (const X of D.XS) { const r = W.snap.px[X.code], ds = new Set(X.dropped); let p = null, k = 0; const f0 = r.t.length ? r.t[0] : 0; void f0;
    for (let i = 0; i < r.t.length; i++) { const c = r.c[i]; if (r.o[i] == null || r.h[i] == null || r.l[i] == null || c == null || r.o[i] <= 0 || c <= 0) continue; const t = require('../round12/data.js').dayOf(r.t[i] * 1000), a = r.a && r.a[i] ? r.a[i] : c; if (ds.has(t)) { const ty = k < 10 ? '上市初期' : k < 420 ? '暖機期' : '之後'; cnt[ty]++; rows.push([X.code, X.name, ymd(t), ty, p ? p.c : '', c, p ? a / p.a - 1 : '', r.v[i]]); } p = { c, a }; k++; } }
  csv('剔除日線清單.csv', ['股票', '名稱', '日期', '階段', '前一根原始收盤', '當天原始收盤', '還原漲跌', '成交股數'], rows); S.drop = { n: rows.length, cnt };
  const by = new Map(D.XS.map(X => [X.code, X]));
  for (const g of ['A60', 'H250+']) { hit[g] = { 訊號前60根內: 0, 持有期間: 0 }; for (const t of [...MAIN[g].trades, ...MAIN[g].open]) { const X = by.get(t.code), s60 = X.bars[t.i - 60].t; for (const d of X.dropped) { const w = d > s60 && d <= t.ts ? '訊號前60根內' : d > t.ts && d <= (t.tx || P.to) ? '持有期間' : null; if (w) { hit[g][w]++; near.push([g, t.id, t.code, t.name, ymd(t.ts), ymd(t.t), t.tx ? ymd(t.tx) : '', ymd(d), w, t.ret]); } } } }
  csv('剔除日線_影響到的成交.csv', ['代號', '成交編號', '股票', '名稱', '訊號日', '買進日', '賣出日', '被剔除的日期', '位置', '淨報酬'], near); S.dropHit = hit; }

// ---- 6 測試、版本 ----
const T1 = require('../round12/test.js'), T2 = require('./test.js');
csv('帳戶測試_編號.csv', ['編號', '案例', '預期', '實際', '結果'], [...T1.map((t, i) => ['T' + (i + 1), t.name, t.expect, t.actual, t.pass ? '通過' : '失敗']), ...T2.map(t => [t.id, t.name, t.expect, t.actual, t.pass ? '通過' : '失敗'])]);
fs.copyFileSync(path.join(R12, '漏訊號清單_A.csv'), path.join(OUT, '漏訊號清單_A.csv')); fs.copyFileSync(path.join(R12, '漏訊號清單_H.csv'), path.join(OUT, '漏訊號清單_H.csv'));
S.met = MET; for (const g of NAMES) { delete S.met[g].all; delete S.met[g].ms; }
S.ver = { snapshotSha256: W.snap.sha256, cutoff: L.CUTOFF, snapMade: W.snap.made, code: process.env.GITHUB_SHA || '', round12Results: '5cc8593', node: process.version };
fs.writeFileSync(path.join(OUT, '補充摘要.json'), JSON.stringify(S, null, 1)); console.log(JSON.stringify({ sig: S.sig, cost: S.cost, minFee: S.minFee, rand: S.rand, drop: S.drop, dropHit: S.dropHit }));
