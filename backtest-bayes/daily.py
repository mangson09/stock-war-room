"""補充：同一套定義用在日線，2005–2026、含已下市"""
import sys, json, numpy as np, pandas as pd, warnings
from multiprocessing import Pool
from ind import bayes, rollx
warnings.simplefilter('ignore'); COST = .0041
def one(s):
    X = json.loads(s); b = X['b']; d = np.array([x[0] for x in b]); O, H, L, C, V = np.array([x[1:] for x in b], float).T; n = len(C)
    v = np.maximum(V / C, 1e-9); p, _ = bayes(H, L, C, v); m = np.r_[np.nan, rollx(np.abs(C - O), 20, np.mean)[:-1]]; hi = np.r_[np.nan, rollx(H, 60, np.max)[:-1]]; pc = np.r_[np.nan, C[:-1]]
    f = lambda k: np.r_[C[k:], np.full(k, np.nan)] / C - 1
    Z = pd.DataFrame(dict(code=X['code'], d=d, p=p, body=(C - O) / O, mul=(C - O) / np.where(m > 0, m, np.nan), drop=pc / hi - 1, lim=C >= pc * np.where(d < '2015-06-01', 1.065, 1.095), val=np.r_[np.full(19, np.nan), rollx(V, 20, np.mean)[19:]], r5=f(5), r10=f(10), r20=f(20)))
    j = np.r_[0, np.abs(np.diff(C) / C[:-1])] > .11; cs = np.r_[0, np.cumsum(j | (V <= 0))]; i = np.arange(n); Z['bad'] = cs[np.minimum(i + 21, n)] - cs[np.maximum(i - 60, 0)] > 0
    return Z[(i >= 200) & (d >= '2005-01-01') & Z.r20.notna()]
with Pool(4) as P: Q = pd.concat(P.imap(one, open(sys.argv[1]), 8), ignore_index=True)
Q['rk'] = Q.groupby('d').val.rank(ascending=False); Q = Q[(Q.rk <= 200) & ~Q.bad & ~Q.lim]; Q['y'] = Q.d.str[:4]; Q['wk'] = pd.to_datetime(Q.d).dt.strftime('%G%m')
Q['tier'] = pd.cut(-Q['drop'], [-9, .1, .15, .2, .3, 9], labels=list('abcde')).astype(str)
S = (Q.body >= .015) & (Q['mul'] >= 1.5) & (Q.p < .48) & (Q['drop'] <= -.1); red = Q.p < .48
g = Q[red & ~S].groupby(['d', 'tier'])[['r5', 'r10', 'r20']].mean(); g.columns = ['a5', 'a10', 'a20']; s = Q[S].join(g, on=['d', 'tier'])
def ct(x, wk): x = x.dropna(); m = x.mean(); return m / np.sqrt(((x - m).groupby(wk[x.index]).sum() ** 2).sum()) * len(x)
def ln(n, s): return dict(組=n, n=len(s), d5=s.r5.mean() * 100, d10=s.r10.mean() * 100, d20=s.r20.mean() * 100, 勝率5=(s.r5 > COST).mean() * 100, 勝率20=(s.r20 > COST).mean() * 100, 淨5=(s.r5.mean() - COST) * 100, t=ct(s.r5 - COST, s.wk), 贏甲5=(s.r5 - s.a5).mean() * 100, t甲=ct(s.r5 - s.a5, s.wk), 贏甲20=(s.r20 - s.a20).mean() * 100, t甲20=ct(s.r20 - s.a20, s.wk))
R = [ln('全部', s), ln('2005-14', s[s.y < '2015']), ln('2015-26', s[s.y >= '2015'])] + [ln(y, x) for y, x in s.groupby('y')]
print(pd.DataFrame(R).round(2).to_string())
