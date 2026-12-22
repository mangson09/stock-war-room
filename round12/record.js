/* 前瞻記錄（尚未排程）：把「當天看得到的」股票池、產業、廣度、合格與被拒訊號存下來，不回填過去 */
'use strict';
const fs = require('fs'), path = require('path');
const { load, ymd, CUTOFF, num } = require('./data.js'); const { build, signalMap } = require('./prep.js');
const RULE = { version: 'r12-frozen-1', frozenAt: '2026-12-22', groups: ['A60', 'H250+'], entry: '日線TT多+RSI2<25+大盤日線多+60日強度>大盤(不含息)', pool: '20日均成交值前200∪核心73', fill: '次日開盤<=昨收+3%', exit: '次日可成交開盤', risk: 0.005, maxPos: 8, cap: 0.15, initAtr: 2.5, trailAtr: 3, capital: 600000 };
const s = load(), D = build(s, true), t = D.cal.filter(d => ymd(d) <= CUTOFF).pop(), day = ymd(t), j = D.mI.get(t);
const mRs = x => D.M[D.mI.get(x)].c / D.M[D.mI.get(x) - 60].c - 1, L = signalMap(D, mRs).sigs.get(t) || [];
const ind = new Map(); for (const r of s.ind.tse || []) ind.set(r['公司代號'], r['產業別']); for (const r of s.ind.otc || []) ind.set(r.SecuritiesCompanyCode, r.SecuritiesIndustryCode);
const today = D.XS.filter(X => X.idx.has(t)).map(X => { const k = X.idx.get(t), b = X.bars; return { X, k, val: b[k].val, ch: b[k].c / b[k - 1].c - 1, rs: b[k].c / b[k - 60].c - 1 }; });
const G = new Map(); for (const x of today) { const c = ind.get(x.X.code) || '缺'; if (!G.has(c)) G.set(c, []); G.get(c).push(x); }
const out = { rule: RULE, date: day, recordedAt: new Date().toISOString(), snapshotAt: s.made, sha256: s.sha256, sources: s.log, note: '首批樣本：由快照產生，尚未啟用排程；12/21 之後的紀錄才算前瞻',
  market: { close: D.M[j].raw, tt: D.mT[j], rs60: mRs(t) }, counts: { universe: s.uni.length, fresh: today.length, up: today.filter(x => x.ch > 0).length, down: today.filter(x => x.ch < 0).length, missingIndustry: today.filter(x => !ind.has(x.X.code)).length },
  industries: [...G].map(([c, a]) => ({ code: c, n: a.length, value: Math.round(a.reduce((q, x) => q + x.val, 0)), avgChg: +(a.reduce((q, x) => q + x.ch, 0) / a.length * 100).toFixed(2), up: a.filter(x => x.ch > 0).length, leader: a.sort((p, q) => q.rs - p.rs)[0].X.code })).sort((a, b) => b.value - a.value),
  pool: today.filter(x => x.X.v20[x.k] >= D.thr.get(t) || D.core.has(x.X.code)).map(x => x.X.code),
  signals: L.map(q => ({ code: q.X.code, name: q.X.name, close: q.X.bars[q.i].raw, rsi2: +q.X.rsi2[q.i].toFixed(2), rs60: +(q.rs * 100).toFixed(2), emaUp: q.X.E20[q.i] > q.X.E60[q.i], result: q.why || '合格' })),
  toFill: ['13:20 預警價與預警內容', '13:30 收盤確認訊號', '盤中零股委託/成交時間價格', '盤後零股委託/成交', '次日 09:00 零股首次撮合價', '次日整股開盤價'] };
fs.mkdirSync(path.join(__dirname, 'output', '前瞻記錄'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'output', '前瞻記錄', day + '.json'), JSON.stringify(out, null, 1));
console.log('前瞻記錄', day, JSON.stringify(out.counts), out.signals.length);
