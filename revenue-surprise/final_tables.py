"""報告用的全程數字（組合578，2006-03～2026-12）"""
import json, numpy as np, report, run
from run import *
D = Data(f'{W}/panel.npz', f'{W}/dead-rev.json'); KS = D.span('2006-03', '2027-01'); c = GRID[578]; run.D = D
o, r, m = report.full(D, KS, c); print({k: v for k, v in o.items() if k not in ('years', 'best', 'worst', 'cfg')}); d0 = D.D0[KS[0]]; nav, _ = D.sim(KS, c); g = np.r_[nav[0], nav[1:] / nav[:-1]] - 1
for w in (1, .3):
    v = np.r_[1, np.cumprod(1 + w * g)]; cal = [D.cal[d0]] + D.cal[d0:d0 + len(g)]; pk = np.maximum.accumulate(v); L = []; k = 0
    while k < len(v):
        if v[k] < pk[k]:
            a = k - 1; e = k
            while e < len(v) and v[e] < v[a]: e += 1
            b = a + int(np.argmin(v[a:e])); L.append((v[b] / v[a] - 1, cal[a], cal[b], cal[e] if e < len(v) else '還沒', e - a, (v[a] - v[b]) / (v[a] - 1) if v[a] > 1 else None)); k = e
        k += 1
    print('投入', w); [print('  ', round(x[0], 3), *x[1:5], x[5] and round(x[5], 2)) for x in sorted(L)[:5]]; print('  現在回落', v[-1] / pk[-1] - 1)
T = D.log; raw = np.load(f'{W}/panel.npz')['R']; ck = [('2641', '2021-06-11', '2021-07-12'), ('6672', '2026-09-11', '2026-10-14'), ('4721', '2017-08-11', '2017-09-08'), ('6456', '2026-11-11', '2026-12-09'), ('3324', '2024-07-11', '2024-08-12'), ('2637', '2021-04-13', '2021-05-12'), ('4973', '2026-02-11', '2026-03-24')]
for a, b, e in ck:
    j = D.codes.index(a); x, y = D.cal.index(b), D.cal.index(e); i = max(q for q in KS if D.D0[q] < x); print(a, D.names[j], b, '原價收', raw[x, j].round(2), '→', e, raw[y, j].round(2), '營收月', D.months[i], '年增', round(float(D.cur[i, j] / D.ly[i, j] - 1), 2), '新高', not np.isnan(D.sig[2][i, j]))
n = [int((~np.isnan(np.where(D.pool[i][0], D.sig[2][i], np.nan)) & (D.E20[D.D0[i]] > D.E60[D.D0[i]])).sum()) for i in KS]; print('每月合格檔數 中位/最少', np.median(n), min(n), '大盤條件不過的月', sum(not D.gate[2][D.D0[i]] for i in KS), len(KS))
