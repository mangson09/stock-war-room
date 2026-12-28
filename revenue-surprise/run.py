"""run.py find|final|orig  ── 先 find（只算到 2020），存下挑選結果後才能 final"""
import sys, json, os, itertools
import numpy as np
from multiprocessing import get_context
from engine import Data, stats
W = os.environ.get('RSW', '/home/user/work'); OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'output'); os.makedirs(OUT, exist_ok=True)
GRID = [dict(type='m', sig=a, mkt=b, pool=c, filt=d, n=e, hold=f) for a, b, c, d, e, f in itertools.product(range(4), range(3), range(2), range(5), (10, 20), (1, 3))] + \
       [dict(type='e', sig=a, mkt=b, pool=c, pull=d, ex=e) for a, b, c, d, e in itertools.product(range(4), range(3), range(2), (False, True), range(3))]
FIND, FINAL = ('2006-03', '2021-01'), ('2021-01', '2027-01'); ORIG = dict(type='m', sig=0, mkt=0, pool=0, filt=0, n=10, hold=1)
def one(i):
    nav, _ = D.sim(KS, GRID[i]); r, m = D.monthly(KS, nav); return stats(r, m, nav, len(nav)), r, m
def rnd(a):
    c, ks, sd, mult = a; o = []
    for q in sd:
        nav, _ = D.sim(ks, c, rng=np.random.default_rng(q), mult=mult); o.append((nav[-1] ** (245 / len(nav)) - 1, stats(*D.monthly(ks, nav), nav, len(nav))['t']))
    return o
def pool_map(f, a, ch=1):
    with get_context('fork').Pool(4) as p: return p.map(f, a, ch)
def random_test(ks, c, n=1000): return np.array([x for L in pool_map(rnd, [(c, ks, range(q, q + 25), 1.) for q in range(0, n, 25)]) for x in L])
def reality(R, M, B=5000, block=6, seed=1):
    """White reality check（用 t 值標準化）：在『全部都沒有超額』的假設下，最好的一組能有多高"""
    rg = np.random.default_rng(seed); n = len(M); X = np.c_[np.ones(n), M]
    def tv(Y, X): b = np.linalg.solve(X.T @ X, X.T @ Y); e = Y - X @ b; s2 = (e * e).sum(0) / (n - 2); return b, e, b[0] / np.sqrt(np.maximum(s2 * np.linalg.inv(X.T @ X)[0, 0], 1e-18))
    b, e, t = tv(R, X); Y0 = R - b[0]; mx = np.empty(B)
    for q in range(B):
        ix = (rg.integers(0, n, (n + block - 1) // block)[:, None] + np.arange(block)).ravel()[:n] % n; mx[q] = tv(Y0[ix], X[ix])[2].max()
    return t, mx
def neigh(i):
    c = GRID[i]; return [j for j, x in enumerate(GRID) if x['type'] == c['type'] and sum(x[k] != c[k] for k in c) == 1]
if __name__ == '__main__':
    D = Data(f'{W}/panel.npz', f'{W}/dead-rev.json'); mode = sys.argv[1]
    q = np.array([x[2] for x in D.chk]); print('補上下市公司月份', D.filled, '；FinMind 與公開資訊觀測站相符(±0.5%)', np.mean(abs(q - 1) < .005).round(3), len(q))
    if mode == 'find':
        KS = D.span(*FIND); print(len(KS), '個月', D.months[KS[0]], D.months[KS[-1]]); D.sim(KS, GRID[0]); D.sim(KS, GRID[-1])
        res = pool_map(one, range(len(GRID)), 8); R = np.array([x[1] for x in res]).T; M = res[0][2]; t, mx = reality(R, M); S = [x[0] for x in res]
        al = np.array([s['alpha'] for s in S]); nb = [float(np.median(al[neigh(i)])) for i in range(len(GRID))]; pick = []; seen = set()
        for i in np.argsort(-t):
            k = (GRID[i]['type'], GRID[i]['sig'])
            if nb[i] > 0 and al[i] > 0 and k not in seen: pick.append(int(i)); seen.add(k)
            if len(pick) == 3: break
        json.dump(dict(grid=GRID, stats=S, neigh=nb, t=t.tolist(), p=[float((mx >= x).mean()) for x in t], mx95=float(np.quantile(mx, .95)), pick=pick), open(f'{OUT}/find.json', 'w'))
        np.savez(f'{W}/find-months.npz', R=R, M=M)
        print('alpha>0 的組數', (al > 0).sum(), '；t>2', (t > 2).sum(), '；最佳 t', t.max().round(2), '運氣 95% 門檻', np.quantile(mx, .95).round(2), 'p', (mx >= t.max()).mean())
        for i in list(np.argsort(-t)[:12]): print(i, GRID[i], {k: round(float(v), 3) for k, v in S[i].items()}, 'nb', round(nb[i], 3))
        print('挑選', pick)
