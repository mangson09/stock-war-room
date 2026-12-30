"""後段只驗證一次：python3 valid.py D|H <資料夾>（含同時間同跌幅隨便買的對照）"""
import sys; LAB_, OUT_ = sys.argv[1:3]
import json, numpy as np, pandas as pd
from multiprocessing import Pool
import lab, pick
from lab import *
from pick import E as EV, R, N, filt, dedup, wt, MODE
from core import *
SPL, MIDV = ('2015-01-01', '2021-01-01') if LAB_ == 'D' else ('2025-05-01', '2026-03-01')
F = json.load(open(f'{OUT_}/{LAB_}_final.json')); FL = {tuple([v['fam'], v['drop'], v['vol'], v['mkt']]) for v in F.values()}; IDX = {k: dedup(z) for k, z in filt() if k in FL}
TI = lambda x: np.digitize(-x, [.1, .2, .3])
need = {}
for n, v in F.items():
    i = IDX[(v['fam'], v['drop'], v['vol'], v['mkt'])]
    for q in i: need.setdefault((EV.d.values[q], int(EV.sl.values[q]), int(TI(EV['drop'].values[q]))), set()).add(EV.code.values[q])
KS = {(a, b) for a, b, _ in need}; CS = [int(v['c']) for v in F.values()]
def ctl(a):
    Z = (load_D if LAB_ == 'D' else load_H)(a)
    if Z is None: return []
    code, name, O, H, L, C, V, di, day, lim, bad, A, MA, ex = Z; Fe, t, p, lo = feats(O, H, L, C, V, di, day, LAB_); T_ = TI(Fe['drop']); r = np.zeros(NC); XB = np.zeros(NC, np.int64); o = []
    for i in range(400, len(C)):
        s = 0 if ex is None else int(ex[1][i]); k = (day[i], s)
        if k not in KS or bad[i] or lim[i] or np.isnan(A[i]) or not ((code in lab.ELIG.get(day[i], ())) if LAB_ == 'D' else ex[0][i]): continue
        kk = (*k, int(T_[i]))
        if kk not in need or code in need[kk]: continue
        sim(O, H, L, C, di, t, p, MA, A, lo, i, C[i], True, r, XB); o.append((*kk, *r[CS]))
    return o
def rep(n, v):
    i = IDX[(v['fam'], v['drop'], v['vol'], v['mkt'])]; mo, c = int(v['mo']), int(v['c']); r = np.asarray(R[mo][i, c], float); h = np.asarray(N[mo][i, c]); ok = ~np.isnan(r); i, r, h = i[ok], r[ok], h[ok]; d = EV.d.values[i]; wk = EV.wk.values[i]
    g = CT[n]; key = list(zip(d, EV.sl.values[i], TI(EV['drop'].values[i]))); cv = np.array([g.get(k, np.nan) for k in key]); cw = np.array([CW[n].get(k, np.nan) for k in key]); out = []
    for nm, m in (('前段(挑選)', d < SPL), ('後段(驗證)', d >= SPL), ('後段前半', (d >= SPL) & (d < MIDV)), ('後段後半', d >= MIDV)):
        if m.sum() < 3: out.append(dict(方案=n, 段=nm, n=m.sum())); continue
        a, t, nw = wt(r[m][:, None], wk[m]); z = m & ~np.isnan(cv); a2, t2, _ = wt((r - cv)[z][:, None], wk[z]); w = r[m]
        out.append(dict(方案=n, 段=nm, n=m.sum(), 週=nw, 勝率=(w > 0).mean() * 100, 平均=a[0] * 100, t=t[0], 賺時=w[w > 0].mean() * 100, 賠時=w[w <= 0].mean() * 100 if (w <= 0).any() else 0, 最慘=w.min() * 100, 天=h[m].mean(), 對照平均=cv[z].mean() * 100, 對照勝率=np.nanmean(cw[z]) * 100, 贏對照=a2[0] * 100, t對照=t2[0]))
    pd.DataFrame(dict(i=i, d=d, code=EV.code.values[i], r=r, h=h)).to_pickle(f'{OUT_}/{LAB_}_{n[0]}_trades.pkl')
    y = pd.Series(r).groupby(pd.Series(d).str[:4]).agg(['size', 'mean', lambda x: (x > 0).mean()]).round(3); return out, y
A = src()
with Pool(4) as P: Q = pd.DataFrame([x for o in P.imap(ctl, A, 8) for x in o], columns=['d', 'sl', 'tier', *F.keys()])
G = Q.groupby(['d', 'sl', 'tier'])[list(F)]; gm = G.mean(); gw = G.agg(lambda x: (x > 0).mean()); CT = {n: gm[n].to_dict() for n in F}; CW = {n: gw[n].to_dict() for n in F}
pd.set_option('display.width', 250, 'display.max_columns', 30); T = [rep(n, v) for n, v in F.items()]
for n, v in F.items(): print(n, v['fam'], '跌深', v['drop'], '量', v['vol'], v['mkt'], MODE[int(v['mo'])], cname(int(v['c'])))
print(pd.DataFrame([x for t in T for x in t[0]]).round(2).to_string())
for n, t in zip(F, T): print(n, '分年', ' '.join(f'{y}:{int(a)}筆{b*100:+.1f}%/{w*100:.0f}%' for y, a, b, w in t[1].itertuples()))
