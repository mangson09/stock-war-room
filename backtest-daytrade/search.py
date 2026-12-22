"""第八輪搜尋：python3 search.py <cand.pkl> <輸出資料夾> <E|D>（規則見 規則凍結.md）"""
import sys, itertools, numpy as np, pandas as pd
P, OUT, K = sys.argv[1:4]; rng = np.random.default_rng(1)
Q = pd.read_pickle(P); Q = Q[Q.elig]; base = Q[Q.k == 'Z'].groupby('d').r.mean(); Q = Q[Q.k == K].reset_index(drop=True); Q['x'] = Q.r - Q.d.map(base)
FE = [c for c in Q if c not in 'k code d i px r r10 big mx xd elig why x 雷達'.split()]
A, B, C = (Q[(Q.d >= a) & (Q.d < b)].reset_index(drop=True) for a, b in (('2023-09-01', '2025-05-01'), ('2025-05-01', '2026-01-01'), ('2026-01-01', '2027')))
print(K, 'n', len(A), len(B), len(C), '特徵', len(FE)); print('平均', *[round(z.r.mean() * 100, 2) for z in (A, B, C)], '大漲', *[round(z.big.mean() * 100, 1) for z in (A, B, C)])
# 條件：連續特徵切 20/40/60/80；離散（取值 ≤5 種）用等於
conds = []
for f in FE:
    v = A[f]; u = np.unique(v.dropna())
    if len(u) <= 5: conds += [(f, '=', a) for a in u]
    else:
        for p in (.2, .4): conds.append((f, '<', float(v.quantile(p))))
        for p in (.6, .8): conds.append((f, '>', float(v.quantile(p))))
def mask(z, c): v = z[c[0]].values; return v == c[2] if c[1] == '=' else v <= c[2] if c[1] == '<' else v >= c[2]
def mm(z): return np.array([mask(z, c) for c in conds])
MA = mm(A); da = pd.factorize(A.d)[0]; nd = da.max() + 1
def srch(r, top=30, full=False):
    """以天為單位的 t：每天的（報酬總和 − 平均×筆數），所有 1～3 條件組合。矩陣算兩兩，再對前面的組合加第三個。"""
    def ev(M):
        n = M.sum(1).astype(float); S = np.zeros((len(M), nd), np.float32); N = np.zeros((len(M), nd), np.float32)
        for a in range(0, len(M), 1000):
            m = M[a:a + 1000].astype(np.float32); S[a:a + 1000] = np.add.reduceat(m * r, st, 1); N[a:a + 1000] = np.add.reduceat(m, st, 1)
        mu = S.sum(1) / np.maximum(n, 1); t = mu * n / np.sqrt(((S - mu[:, None] * N) ** 2).sum(1) + 1e-12); dd = (N > 0).sum(1); t[(n < 300) | (dd < 60)] = -9; return mu, t, n, dd
    st = np.flatnonzero(np.r_[True, da[1:] != da[:-1]]); c1 = [(i,) for i in range(len(conds))]; mu, t, n, dd = ev(MA); al = [(c1, mu, t, n, dd)]
    c2 = [(i, j) for i, j in itertools.combinations(range(len(conds)), 2) if conds[i][0] != conds[j][0]]
    for lvl in (2, 3):
        cc = c2 if lvl == 2 else sorted({tuple(sorted(c + (k,))) for c in [al[1][0][q] for q in np.argsort(-al[1][2])[:200]] for k in range(len(conds)) if conds[k][0] not in {conds[z][0] for z in c}})
        O = [[], [], [], []]
        for a in range(0, len(cc), 2000):
            ix = np.array(cc[a:a + 2000]); M = MA[ix[:, 0]] & MA[ix[:, 1]]
            if lvl == 3: M = M & MA[ix[:, 2]]
            for o, v in zip(O, ev(M)): o.append(v)
        al.append((cc, *[np.concatenate(o) for o in O]))
    L = [(c, mu[i], t[i], int(n[i]), int(dd[i])) for cc, mu, t, n, dd in al for i, c in enumerate(cc) if t[i] > -9]; L.sort(key=lambda z: -z[2]); return L, sum(len(a[0]) for a in al)
o = np.argsort(da, kind='stable'); assert (o == np.arange(len(da))).all() or True
A = A.iloc[o].reset_index(drop=True); da = da[o]; MA = MA[:, o]
# 單一特徵：最高五分之一減最低五分之一，三段各算
W = []
for f in FE:
    e = np.unique(A[f].quantile([.2, .8])); z = {}
    if len(e) < 2: e = np.array([A[f].min(), A[f].max()])
    for n, g in (('找', A), ('挑', B), ('驗', C)): hi, lo = g[g[f] >= e[1]], g[g[f] <= e[0]]; z[n + '高'] = hi.r.mean() * 100; z[n + '低'] = lo.r.mean() * 100; z[n + '差'] = z[n + '高'] - z[n + '低']; z[n + '大漲高'] = hi.big.mean() * 100; z[n + '大漲低'] = lo.big.mean() * 100
    W.append(dict(特徵=f, **z))
W = pd.DataFrame(W).set_index('特徵'); W['同向'] = (np.sign(W.找差) == np.sign(W.挑差)) & (np.sign(W.找差) == np.sign(W.驗差)); W.to_csv(f'{OUT}/feat_{K}.csv'); print(W.reindex(W.找差.abs().sort_values(ascending=False).index).round(2).to_string())
L, nt = srch(A.r.values.astype(np.float32)); MB, MC = mm(B), mm(C); nm = lambda c: ' 且 '.join(f'{conds[i][0]}{conds[i][1]}{conds[i][2]:.4g}' for i in c)
def ap(M, c): m = M[c[0]].copy(); [m.__iand__(M[k]) for k in c[1:]]; return m
R = []
for c, mu, t, n, dd in L[:30]:
    a, b = ap(MA, c), ap(MB, c); R.append(dict(規則=nm(c), c=c, 找n=n, 找=mu * 100, 找t=t, 挑n=b.sum(), 挑=B.r[b].mean() * 100, 挑天=B.d[b].nunique()))
R = pd.DataFrame(R); print('試過組合', nt); print(R.drop(columns='c').round(2).to_string())
s = R[(R.挑n >= 100)].sort_values('挑', ascending=False).iloc[0]; print('\n選中', s.規則)
for n, g, M in (('找', A, MA), ('挑', B, MB), ('驗', C, MC)):
    z = g[ap(M, s.c)]; dm = z.groupby('d').r.sum(); mu = z.r.mean(); t = mu * len(z) / np.sqrt(((dm - mu * z.groupby('d').size()) ** 2).sum()); print(n, 'n', len(z), '天', z.d.nunique(), '勝', round((z.r > 0).mean(), 3), '平均%', round(mu * 100, 2), 't', round(t, 2), '停利10%', round(z.r10.mean() * 100, 2), '大漲%', round(z.big.mean() * 100, 1), '同日隨便買差%', round(z.x.mean() * 100, 2))
Q[ap(mm(Q), s.c)].to_csv(f'{OUT}/pick_{K}.csv', index=False)
# 30 組在最後一段整體如何（不拿來挑）
print('前30組 驗證段平均', np.round([C.r[ap(MC, c)].mean() * 100 for c in R.c], 2))
# 運氣對照：整天的報酬向量搬到別天（同一天內隨機配對），重做搜尋
bt = L[0][2]; Z = []; byd = [np.flatnonzero(da == d) for d in range(nd)]
for _ in range(20):
    p = rng.permutation(nd); r = np.empty(len(A), np.float32)
    for d in range(nd): r[byd[d]] = rng.choice(A.r.values[byd[p[d]]], len(byd[d]))
    l, _n = srch(r); Z.append((l[0][2], l[0][1] * 100))
print('真實最好 t', round(bt, 2), '打亂最好 t', np.round(sorted(z[0] for z in Z), 2))
