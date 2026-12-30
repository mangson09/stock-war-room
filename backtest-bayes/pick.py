"""只看前段：python3 pick.py D|H <資料夾>"""
import sys, json, numpy as np, pandas as pd
from multiprocessing import Pool
from core import *
LAB, OUT = sys.argv[1:3]; SPL, MID, MINW = ('2015-01-01', '2010-01-01', 30) if LAB == 'D' else ('2025-05-01', '2024-07-01', 20)
E = pd.read_pickle(f'{OUT}/{LAB}_E.pkl'); R = np.load(f'{OUT}/{LAB}_R.npy', mmap_mode='r'); N = np.load(f'{OUT}/{LAB}_N.npy', mmap_mode='r'); MODE = ['訊號收盤', '下一根開盤', '拉回中點', '突破才買']
E['wk'] = pd.factorize(pd.to_datetime(E.d).dt.strftime('%G%V'), sort=True)[0]
S, X, T, U, L = E.S, E.X, E['T'], E.U, E.L
FAM = {'長紅身綠框': S, '長紅身綠框+▲': S & E.XN, '長紅身綠框+翻多': S & E.TN, '長紅身綠框+▲+翻多': S & E.XN & E.TN, '▲': X, 'TT翻多': T, '機率上穿0.5': U, '多頭+機率≥.5+RSI2<25': L & (E.P >= .5) & (E.R2 < 25), '多頭+RSI2<25': L & (E.R2 < 25), 'RSI2<25': E.R2 < 25}
NOD = {'機率上穿0.5', '多頭+機率≥.5+RSI2<25', '多頭+RSI2<25'}; MK = {'不限': None, '大盤多頭': 'mL', '大盤跌10%': 'mD', '大盤跌10%站回5日': 'mU'}
def filt():
    for f, m in FAM.items():
        for d in ([0] if f in NOD else [0, 10, 20, 30]):
            for v in (0, 1):
                for k, c in MK.items():
                    z = m.copy()
                    if d: z &= E['drop'] <= -d / 100
                    if v: z &= E.V2
                    if c: z &= E[c]
                    yield (f, d, v, k), z
def dedup(z):
    i = np.flatnonzero(z.values); c = E.code.values[i]; q = E.di.values[i]; keep = np.r_[True, (c[1:] != c[:-1]) | (np.diff(q) > 5)]; return i[keep]
def wt(r, wk):
    o = np.argsort(wk, kind='stable'); r = r[o]; w = wk[o]; m = r.mean(0); st = np.r_[0, np.flatnonzero(np.diff(w)) + 1]; g = np.add.reduceat(r - m, st, 0); return m, m * len(r) / np.sqrt((g ** 2).sum(0)), len(st)
def go(a):
    key, i = a; i = i[E.d.values[i] < SPL]; out = []
    if len(i) < 100: return out
    for mo in range(4):
        r = np.asarray(R[mo][i], float); ok = ~np.isnan(r[:, 0]); r = r[ok]; j = i[ok]
        if len(j) < 100: continue
        m, t, nw = wt(r, E.wk.values[j]); a = E.d.values[j] < MID
        if nw < MINW or a.sum() < 20 or (~a).sum() < 20: continue
        h = np.asarray(N[mo][j], float).mean(0) + .5; m1, m2 = r[a].mean(0), r[~a].mean(0); w = (r > 0).mean(0)
        for c in range(NC): out.append((*key, mo, c, len(j), nw, w[c], m[c], t[c], m1[c], m2[c], h[c]))
    return out
if __name__ == '__main__':
    J = [(k, dedup(z)) for k, z in filt()]
    with Pool(4) as P: Z = pd.DataFrame([x for o in P.imap(go, J, 2) for x in o], columns='fam drop vol mkt mo c n nw win m t m1 m2 days'.split())
    ok = Z[(Z.m >= .005) & (Z.m1 > 0) & (Z.m2 > 0)]; print(LAB, '條件組', len(J), '試過組合', len(Z), '合格', len(ok)); ok = ok.assign(pd_=ok.m / ok.days)
    A = ok.sort_values(['win', 'm'], ascending=False).iloc[0]; B = ok.sort_values('t', ascending=False).iloc[0]; q = ok[ok.win >= .6]; C = q.sort_values('pd_', ascending=False).iloc[0] if len(q) else B
    pd.set_option('display.width', 250, 'display.max_columns', 30); F = pd.DataFrame([A, B, C], index=['甲 勝率最高', '乙 t最高', '丙 每天賺最多']); F['出場'] = [cname(int(c)) for c in F.c]; F['進場'] = [MODE[int(x)] for x in F.mo]; print(F.round(4).to_string())
    F.to_json(f'{OUT}/{LAB}_final.json', orient='index', force_ascii=False); Z.to_pickle(f'{OUT}/{LAB}_grid.pkl')
    print('各家族合格組最高勝率'); print(ok.sort_values('win', ascending=False).groupby('fam').head(1)[['fam', 'drop', 'vol', 'mkt', 'mo', 'n', 'nw', 'win', 'm', 't', 'days', 'c']].assign(c=lambda z: z.c.map(cname)).round(4).to_string())
    print('各家族 t 最高'); print(ok.sort_values('t', ascending=False).groupby('fam').head(1)[['fam', 'drop', 'vol', 'mkt', 'mo', 'n', 'nw', 'win', 'm', 't', 'days', 'c']].assign(c=lambda z: z.c.map(cname)).round(4).to_string())
