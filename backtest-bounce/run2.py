"""第二部分：手上持股壓力價賣、收盤買回。用法：python3 run2.py <prep.pkl> <twii.json> <輸出資料夾> [自己持股代號,逗號分隔]
自己持股的結果只印在畫面和輸出資料夾，不放進分支。"""
import sys, json, pickle, os
import numpy as np, pandas as pd
from engine import *
from prep import tt
PK, TW, OUT = sys.argv[1:4]; MINE = sys.argv[4].split(',') if len(sys.argv) > 4 else []; os.makedirs(OUT, exist_ok=True)
X = pickle.load(open(PK, 'rb')); START, HALF = '2023-09-01', '2025-05-01'
T = pd.DataFrame(json.load(open(TW)), columns=['d', 'o', 'h', 'l', 'c']).set_index('d'); T['tt'] = tt(T.h.values.astype(float), T.l.values.astype(float), T.c.values.astype(float))[0]; T['ma60'] = T.c.rolling(60).mean(); PT = T.shift(1)
np.seterr(all='ignore'); rng = np.random.default_rng(2)


def states(x):
    D = x['D']; iso = np.array(x['iso']); s = iso >= START
    return dict(iso=iso, s=s, deep=s & D['elig'] & (D['td'] == -1) & (D['pc'] <= .7 * D['hi120']), top=s & D['elig'], all=s)


def events(codes, key, H=5, chk=0, R=None):
    o = []
    for c in codes:
        x = X[c]; z = states(x); D = x['D']; r = resist(x) if R is None else R[c]
        bad = ~(x['C'][x['last']] > D['dn60_end'])
        d, s, b, p = part2(x['O'], x['H'], x['C'], x['di'], x['first'], x['last'], r, z[key], H, chk, bad)
        pc = D['pc'][d]; o.append(pd.DataFrame(dict(code=c, d=z['iso'][d], b=z['iso'][b], n=b - d, sp=s / x['F'][d], bp=p / x['F'][b], g=(s * (1 - FEE - TAX) - p * (1 + FEE)) / pc, g28=(s * (1 - .28 * FEE - TAX) - p * (1 + .28 * FEE)) / pc)))
    return pd.concat(o, ignore_index=True)


def expo(codes, key): return sum(int(states(X[c])[key].sum()) for c in codes)


def st(e, days):
    if not len(e): return dict(n=0)
    return dict(n=len(e), per_mo=len(e) / (days / 20.3), same=(e.n == 0).mean(), win=(e.g > 0).mean(), avg=e.g.mean(), avg_same=e.g[e.n == 0].mean(), avg_late=e.g[e.n > 0].mean(), worst=e.g.min(), h1=e.g[e.d < HALF].mean(), h2=e.g[e.d >= HALF].mean(), month=e.g.sum() / (days / 20.3), month28=e.g28.sum() / (days / 20.3))


ALL = list(X); G = {'深套股（前200大）': (ALL, 'deep'), '前200大全部': (ALL, 'top')}
if MINE: G.update({'我的持股（全部日子）': (MINE, 'all'), '我的持股（深套時）': (MINE, 'deep')})
rows = []
for g, (cs, k) in G.items():
    n = expo(cs, k)
    for H in (5, 1, 3, 10, -1):
        rows.append(dict(g=g, rule=f'最晚第 {H} 天買回' if H > 0 else '永不追買', **st(events(cs, k, H), n)))
    rows.append(dict(g=g, rule='第 5 天，1 小時破線不買回', **st(events(cs, k, 5, 1), n)))
R = pd.DataFrame(rows); pd.set_option('display.width', 250, 'display.max_columns', 40); print(R.round(4).to_string()); R.to_csv(OUT + '/p2.csv', index=False)

# 壓力準不準：每個有壓力價的股票日各自獨立看；對照＝同樣距離分布、別檔別天抽來的價格
def acc(cs, k):
    H, C, O, PC, RR, DD, C5 = [], [], [], [], [], [], []
    for c in cs:
        x = X[c]; z = states(x)[k]; r = resist(x); m = z & ~np.isnan(r); f, l = x['first'], x['last']; hi = np.maximum.reduceat(x['H'], f); cl = x['C'][l]; c5 = np.r_[cl[5:], np.full(min(5, len(cl)), cl[-1])][:len(cl)]
        H.append(hi[m]); C.append(cl[m]); O.append(x['O'][f][m]); PC.append(x['D']['pc'][m]); RR.append(r[m]); DD.append(np.array(x['iso'])[m]); C5.append(c5[m])
    H, C, O, PC, RR, DD, C5 = map(np.concatenate, (H, C, O, PC, RR, DD, C5)); u = RR / PC
    def f(u):
        L = PC * u; h = H > L; s = np.maximum(O, L)[h]; ok = C[h] <= s * (1 - .00585)
        g = np.where(ok, s * (1 - FEE - TAX) - C[h] * (1 + FEE), s * (1 - FEE - TAX) - C5[h] * (1 + FEE)) / PC[h]
        return h.mean(), (C[h] < s).mean(), ok.mean(), g.mean(), (s / PC[h] - 1).mean()
    real = f(u); dist = np.unique(DD, return_inverse=True)[1]
    pl = np.array([f(rng.permutation(u)) for _ in range(300)])
    return dict(days=len(u), hit=real[0], below=real[1], enough=real[2], g=real[3], pl_hit=pl[:, 0].mean(), pl_below=pl[:, 1].mean(), pl_enough=pl[:, 2].mean(), pl_g=pl[:, 3].mean(), pct=(pl[:, 3] < real[3]).mean())
Q = pd.DataFrame({g: acc(cs, k) for g, (cs, k) in G.items()}).T; print(Q.round(4).to_string()); Q.to_csv(OUT + '/p2_acc.csv')

# 行情
rows = []
for g, (cs, k) in G.items():
    e = events(cs, k, 5); t = e.d.map(PT.tt); u = e.d.map(PT.c > PT.ma60); ds = pd.Series(np.concatenate([states(X[c])['iso'][states(X[c])[k]] for c in cs])); ch = e.d.map(T.c / PT.c - 1); mm = T.c.groupby(T.index.str[:7]).last().pct_change(); mk = e.d.str[:7].map(mm); dk = ds.str[:7].map(mm)
    for n, m, q in (('大盤日線多', t == 1, ds.map(PT.tt) == 1), ('大盤日線空', t == -1, ds.map(PT.tt) == -1), ('大盤季線上', u == True, ds.map(PT.c > PT.ma60) == True), ('大盤季線下', u == False, ds.map(PT.c > PT.ma60) == False), ('大盤月漲>3%', mk > .03, dk > .03), ('大盤月±3%', mk.abs() <= .03, dk.abs() <= .03), ('大盤月跌>3%', mk < -.03, dk < -.03), *((y, e.d.str[:4] == y, ds.str[:4] == y) for y in ('2023', '2024', '2025', '2026'))):
        rows.append(dict(g=g, cond=n, **st(e[m], max(1, int(q.sum())))))
R = pd.DataFrame(rows); print(R[['g', 'cond', 'n', 'same', 'win', 'avg', 'month', 'worst']].round(4).to_string()); R.to_csv(OUT + '/p2_regime.csv', index=False)

if MINE:
    cal = sorted({d for c in MINE for d in X[c]['iso'] if d >= START}); hold = []; trick = []
    for c in MINE:
        x = X[c]; e = events([c], 'all', 5); cl = pd.Series(x['C'][x['last']], index=x['iso']); pc = pd.Series(x['D']['pc'], index=x['iso']); hr = (cl / pc - 1).reindex(cal).fillna(0); tr = hr.copy()
        for t in e.itertuples():
            f = pd.Series(x['F'], index=x['iso']); sp = t.sp * f[t.d]; bp = t.bp * f[t.b]
            if t.d == t.b: tr[t.d] = hr[t.d] + t.g
            else:
                tr[t.d] = sp * (1 - FEE - TAX) / pc[t.d] - 1
                i, j = cal.index(t.d), cal.index(t.b)
                for q in cal[i + 1:j]: tr[q] = 0
                tr[t.b] = -FEE
        hold.append(hr); trick.append(tr)
    for n, L in (('抱著不動', hold), ('壓力賣、收盤買回', trick)):
        r = sum(L) / len(L); e = (1 + r).cumprod(); m = (1 + r).groupby(r.index.str[:7]).prod() - 1; print(n, 'total %.3f' % (e.iloc[-1] - 1), 'dd %.3f' % (e / e.cummax() - 1).min(), 'm5 %.2f' % (m >= .05).mean(), 'worst %.3f' % m.min(), 'last days', (r[r.index >= '2026-12-15'] * 100).round(2).to_dict())
        (1 + r).cumprod().to_csv(OUT + f'/p2_mine_{n}.csv')
    e = events(MINE, 'all', 5); print(e[e.d >= '2026-12-14'].round(4).to_string()); e.to_csv(OUT + '/p2_mine_events.csv', index=False)
    m = e.groupby(e.d.str[:7]).g.sum() / len(MINE); print('每月多賺（7 檔平均）', m.round(4).to_dict())
