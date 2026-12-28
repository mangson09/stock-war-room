"""用回測的資料核對：追蹤程式選出來的名單，要和回測引擎（組合 578）一模一樣。用法：test_parity.py panel.npz dead-rev.json"""
import sys, os; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'revenue-surprise'))
import numpy as np, engine, track
D = engine.Data(sys.argv[1], sys.argv[2]); z = np.load(sys.argv[1]); C, V, R = z['C'], z['V'], z['R']; bad = n = 0
for i in D.span('2009-01', '2027-01'):
    d = D.D0[i]; a = d - 480 if d > 480 else 0
    ok = D.ok(i, 0, 0) & ~np.isnan(D.sig[2][i]) & (D.E20[d] > D.E60[d]); w = np.where(ok)[0]; w = w[np.argsort(-D.sig[2][i][w], kind='stable')]
    s, yoy, good = track.scores(D.cur[i - 37:i + 1], D.ly[i - 37:i + 1], np.array([m.endswith('-02') for m in D.months[i - 37:i + 1]])); j = track.pick(s, good, C[a:d + 1], V[a:d + 1], R[a:d + 1])
    n += 1
    if list(j[:25]) != list(w[:25]): bad += 1; print(D.months[i], [D.codes[q] for q in w[:25]], [D.codes[q] for q in j[:25]])
    if bool(D.tr[d] > np.mean(D.tr[d - 199:d + 1])) != bool(D.gate[2][d]): bad += 1; print('大盤條件不同', D.months[i])
# 交易核對：把每一批餵給帳本，買賣日與報酬要和引擎的交易明細相同
KS = D.span('2021-01', '2027-01'); c = dict(type='e', sig=2, mkt=2, pool=0, pull=False, ex=2); D.sim_e(KS, c, log=5000); E = {(D.codes[int(x[0])], D.cal[int(x[1])]): (D.cal[int(x[2])], x[3]) for x in D.log}
P = object.__new__(track.Px); P.cal = D.cal; P.codes = D.codes; P.C, P.O, P.V, P.RAW, P.RO, P.G = C, D.O, V, R, D.O, z['G']; P.at = {c: j for j, c in enumerate(D.codes)}; tr = dict(zip(D.cal, D.tr)); st = {'cohorts': []}
for i in KS:
    m = np.array([q.endswith('-02') for q in D.months[i - 37:i + 1]]); L = track.make_list(P, tr, D.cal[D.D0[i]], D.codes, {}, D.cur[i - 37:i + 1], D.ly[i - 37:i + 1], m); st['cohorts'].append(dict(month=D.months[i], D0=D.cal[D.D0[i]], frozen_at='', **L))
track.settle(st, P, tr, lambda *a: None); T = {(b['code'], b['buy_date']): (b['sell_date'], b.get('ret')) for x in st['cohorts'] for b in x['buys'] if b['sell_date']}
dif = [k for k in set(T) | set(E) if k not in T or k not in E or T[k][0] != E[k][0] or abs(T[k][1] - E[k][1]) > 1e-4]
print('名單核對', n, '個月，不同', bad, '；交易核對 引擎', len(E), '帳本', len(T), '不同', len(dif), sorted(dif)[:8]); late = [b['late_ret'] for x in st['cohorts'] for b in x['buys'] if 'late_ret' in b]; print('晚一天買的平均', np.mean(late).round(4), '準時', np.mean([v[1] for v in T.values()]).round(4)); sys.exit(bool(bad))
