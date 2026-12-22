"""補充檢查（看過第一次結果之後才加，已在報告註明）。用法：python3 extra.py <prep.pkl> <twii.json> <輸出資料夾> [自己持股]"""
import sys, pickle
import run2 as R2, numpy as np, pandas as pd
from engine import *
from prep import tick
X = R2.X; cs = list(X)
# a. 當天收盤一律買回（最接近使用者的說法）與壓力距離
rows = []
for g, (c, k) in R2.G.items():
    n = R2.expo(c, k)
    for nm, lo in (('當天收盤一律買回', 1.005), ('同上，壓力至少高 3%', 1.03), ('同上，壓力至少高 5%', 1.05)): rows.append(dict(g=g, rule=nm, **R2.st(R2.events(c, k, 0, 0, {q: resist(X[q], lo) for q in c}), n)))
    rows.append(dict(g=g, rule='第 5 天，壓力至少高 3%', **R2.st(R2.events(c, k, 5, 0, {q: resist(X[q], 1.03) for q in c}), n)))
r = pd.DataFrame(rows); r['before_cost'] = r.avg + .00585; print(r[['g', 'rule', 'n', 'per_mo', 'win', 'avg', 'before_cost', 'h1', 'h2', 'month', 'month28', 'worst']].round(4).to_string()); r.to_csv(R2.OUT + '/p2_extra.csv', index=False)
# b. 股票池本身的漲跌（每天等權買前 200 大）
d = []
for c, x in X.items():
    cl = x['C'][x['last']]; e = x['D']['elig']; i = np.array(x['iso']); m = e & (i >= '2023-09-01'); m[0] = False
    d.append(pd.DataFrame(dict(d=i[m], r=(cl / x['D']['pc'] - 1)[m], oc=(cl / x['O'][x['first']] - 1)[m])))
d = pd.concat(d); z = d.groupby('d').mean(); print('前200大等權 每日 %.4f%% 累積 %.3f 日內 %.4f%%' % (z.r.mean() * 100, (1 + z.r).prod() - 1, z.oc.mean() * 100))
# c. 停手條件三：最近 20 筆已結束的訊號合計賺錢才做（用紙上訊號算，停手後能恢復）
try:
    L = pd.read_csv(R2.OUT + '/p1_ledger.csv', dtype={'code': str})
    for n, q in (('A', L), ('B', L[L.day == 1])):
        q = q.sort_values(['ed', 'es']); x = q.sort_values('xd'); s = x.r.rolling(20).sum().values; k = np.searchsorted(x.xd.values, q.ed.values) - 1; g = np.where(k >= 19, s[np.maximum(k, 0)], np.nan)
        for nm, z in (('近 20 筆賺', q[g > 0]), ('近 20 筆賠', q[g <= 0])): print(n, nm, len(z), round(z.r.mean(), 4), round((z.r > 0).mean(), 3))
except FileNotFoundError: print('先跑 run1.py')
