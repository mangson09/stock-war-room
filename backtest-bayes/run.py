"""1 小時圖回測。python3 run.py <prep.pkl> <15分K資料夾> <輸出資料夾>；規則見 規則凍結.md"""
import sys, os, json, pickle, datetime as dt, warnings
import numpy as np, pandas as pd
from multiprocessing import Pool
from numba import njit
from ind import bayes, exh, rollx
warnings.simplefilter('ignore')
PK, SRC, OUT = sys.argv[1:4] if len(sys.argv) > 3 else ('', os.environ.get('SRC', ''), ''); START, HALF, COST = '2023-09-01', '2025-05-01', .0041


@njit(cache=True)
def path(o, h, l, c, di, last, lo60, i, tgt):
    """10 個交易日內先到 +tgt（1）、先破波段低（2）、都沒有（0）；最深跌幅；天數"""
    n = len(i); w = np.zeros(n, np.int8); mae = np.zeros(n); mfe = np.zeros(n); wd = np.zeros(n, np.int64)
    for q in range(n):
        s = i[q]; b = c[s]; mn = b; mx = b; j = s + 1
        while j < len(c) and di[j] - di[s] <= 10:
            mn = min(mn, l[j]); mx = max(mx, h[j])
            if w[q] == 0:
                if l[j] < lo60[s]: w[q] = 2; wd[q] = di[j] - di[s]
                elif h[j] >= b * (1 + tgt): w[q] = 1; wd[q] = di[j] - di[s]
            j += 1
        mae[q] = mn / b - 1; mfe[q] = mx / b - 1
    return w, mae, mfe, wd


def vol15(code):
    D = {}
    for r in json.load(open(f'{SRC}/{code}.json')):
        t, v = (r['t'], r['v']) if isinstance(r, dict) else (r[0], r[5])
        z = int(t / 1000 + 28800); m = z % 86400 // 60
        if 540 <= m <= 815: k = (z // 86400) * 10 + min((m - 540) // 60, 4); D[k] = D.get(k, 0) + v
    return D


def one(a):
    code, x = a; he = np.flatnonzero(x['hour_end']); hs = np.r_[0, he[:-1] + 1]
    O, H, L, C = x['O'][hs], np.maximum.reduceat(x['H'], hs), np.minimum.reduceat(x['L'], hs), x['C'][he]; di = x['di'][he]; sl = x['slot'][he] // 4
    V = vol15(code); v = np.array([V.get(int(x['day'][d]) * 10 + int(s), 0) for d, s in zip(di, sl)], float) / x['F'][di]; v = np.maximum(v, 1e-9)
    n = len(C)
    if n < 300: return None
    p, _ = bayes(H, L, C, v); r, _, _ = exh(H, L, C); t = x['t60'][he]; flip = np.r_[False, (t[1:] == 1) & (t[:-1] == -1)]
    near = lambda b: np.convolve(b.astype(int), np.ones(6, int))[:n] > 0
    body = (C - O) / O; m20 = np.r_[np.nan, rollx(np.abs(C - O), 20, np.mean)[:-1]]; hi = np.r_[np.nan, rollx(H, 60, np.max)[:-1]]; lo = rollx(L, 60, np.min); pc = np.r_[np.nan, C[:-1]]
    last = np.r_[np.flatnonzero(np.diff(di)), n - 1]; dc = C[last]; ND = len(last); yc = np.r_[np.nan, dc[:-1]][di]
    f = lambda k: np.where(di + k < ND, dc[np.minimum(di + k, ND - 1)], np.nan)
    no = np.r_[O[1:], np.nan]; iso = np.array(x['iso'])[di]
    i = np.arange(n); w, mae, mfe, wd = path(O, H, L, C, di, last, lo, i, .05)
    Z = pd.DataFrame(dict(code=code, d=iso, sl=sl, px=np.round(C / x['F'][di], 2), p=p, body=body, mul=(C - O) / np.where(m20 > 0, m20, np.nan), drop=pc / hi - 1, lim=C >= yc * 1.095, elig=x['D']['elig'][di], ex=near(r), tt=near(flip), exn=r, ttn=flip, w=w, wd=wd, mae=mae, mfe=mfe, low=lo / C - 1))
    for k in (1, 3, 5, 10): Z[f'r{k}'] = f(k) / C - 1; Z[f'n{k}'] = f(k) / no - 1
    # 資料異常：前後 10 天內單日漲跌超過 11%
    j = np.r_[0, np.abs(np.diff(dc) / dc[:-1])] > .11; cs = np.r_[0, np.cumsum(j)]; Z['bad'] = (cs[np.minimum(di + 11, ND)] - cs[np.maximum(di - 12, 0)]) > 0
    return Z[(Z.d >= START) & (i >= 200) & (Z.r10.notna())]


if __name__ == '__main__':
    X = pickle.load(open(PK, 'rb')); os.makedirs(OUT, exist_ok=True); path(np.ones(9), np.ones(9), np.ones(9), np.ones(9), np.zeros(9, np.int64), np.array([8]), np.ones(9), np.arange(9), .05)
    with Pool(4) as p: Q = pd.concat([z for z in p.imap(one, X.items(), 8) if z is not None], ignore_index=True)
    Q['name'] = Q.code.map({c: x['name'] for c, x in X.items()}); print('1 小時棒', len(Q), '資料異常剔除', Q.bad.sum()); Q = Q[~Q.bad]; Q.to_pickle(OUT + '/bars.pkl')
