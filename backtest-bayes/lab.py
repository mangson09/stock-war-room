"""python3 lab.py D|H <輸出資料夾>：算出所有事件 × 4 種進場 × 480 種出場。路徑用環境變數 LD（日線 jsonl）、PK（prep.pkl）、SRC（15 分 K）、TW（twii.json）"""
import sys, os, json, pickle, warnings, numpy as np, pandas as pd
from multiprocessing import Pool
from ind import bayes, exh, rollx, ema
from core import *
warnings.simplefilter('ignore'); LAB, OUT = sys.argv[1:3] if len(sys.argv) > 2 else ('D', '')
W = json.load(open(os.environ['TW'])); wd = np.array([x[0] for x in W]); WO, WH, WL, WC = np.array([x[1:] for x in W], float).T
wtt = tts(WH, WL, WC); wdd = WC / rollx(WH, 60, np.max) - 1; wm5 = rollx(WC, 5, np.mean)
ELIG = None
def rsi2(c):
    d = np.r_[0, np.diff(c)]; u = np.maximum(d, 0); w = np.maximum(-d, 0); a = pd.Series(u).ewm(alpha=.5, adjust=False).mean().values; b = pd.Series(w).ewm(alpha=.5, adjust=False).mean().values
    return np.where(a + b > 0, 100 * a / np.where(a + b > 0, a + b, 1), 50)
def atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]; return np.r_[np.full(n - 1, np.nan), rollx(np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc))), n, np.mean)[n - 1:]]
def feats(O, H, L, C, V, di, day, lab):
    n = len(C); p, _ = bayes(H, L, C, V); x, _, _ = exh(H, L, C); t = tts(H, L, C); fl = np.r_[False, (t[1:] == 1) & (t[:-1] == -1)]
    near = lambda b: np.convolve(b.astype(int), np.ones(6, int))[:n] > 0
    m = np.r_[np.nan, rollx(np.abs(C - O), 20, np.mean)[:-1]]; hi = np.r_[np.nan, rollx(H, 60, np.max)[:-1]]; pc = np.r_[np.nan, C[:-1]]; mv = np.r_[np.nan, rollx(V, 20, np.mean)[:-1]]
    drop = pc / hi - 1; body = (C - O) / O; S = (body >= .015) & (C - O >= 1.5 * m) & (p < .48) & (drop <= -.05); up = np.r_[False, (p[1:] > .5) & (p[:-1] <= .5)]; r2 = rsi2(C)
    k = np.searchsorted(wd, day, side='right' if lab == 'D' else 'left') - 1   # 日線用當天收盤（隔天才買），1 小時用前一天
    return dict(S=S, X=x, T=fl, U=up, XN=near(x), TN=near(fl), L=t == 1, P=p, R2=r2, drop=drop, V2=V >= 2 * mv, mL=wtt[k] == 1, mD=wdd[k] <= -.10, mU=(wdd[k] <= -.10) & (WC[k] > wm5[k])), t, p, rollx(L, 60, np.min)
def load_D(s):
    X = json.loads(s); b = X['b']; d = np.array([x[0] for x in b]); O, H, L, C, V = np.array([x[1:] for x in b], float).T; n = len(C)
    if n < 450: return None
    j = np.r_[0, np.abs(np.diff(C) / C[:-1])] > .11; cs = np.r_[0, np.cumsum(j)]; i = np.arange(n); bad = cs[np.minimum(i + 62, n)] - cs[np.maximum(i - 60, 0)] > 0
    pc = np.r_[np.nan, C[:-1]]; lim = C >= pc * np.where(d < '2015-06-01', 1.065, 1.095); di = np.arange(n, dtype=np.int64)
    return X['code'], X['name'], O, H, L, C, np.maximum(V / C, 1e-9), di, d, lim, bad, atr(H, L, C), rollx(C, 20, np.mean), None
def load_H(a):
    code, x = a; he = np.flatnonzero(x['hour_end']); hs = np.r_[0, he[:-1] + 1]; O, H, L, C = x['O'][hs], np.maximum.reduceat(x['H'], hs), np.minimum.reduceat(x['L'], hs), x['C'][he]; di = x['di'][he].astype(np.int64); sl = x['slot'][he] // 4; n = len(C)
    if n < 900: return None
    from run import vol15
    v = vol15(code); V = np.maximum(np.array([v.get(int(x['day'][q]) * 10 + int(s), 0) for q, s in zip(di, sl)], float) / x['F'][di], 1e-9)
    last = np.r_[np.flatnonzero(np.diff(di)), n - 1]; first = np.r_[0, last[:-1] + 1]; dc = C[last]; ND = len(last); dh = np.maximum.reduceat(H, first); dl = np.minimum.reduceat(L, first); A = np.r_[np.nan, atr(dh, dl, dc)[:-1]][di]
    yc = np.r_[np.nan, dc[:-1]][di]; j = np.r_[0, np.abs(np.diff(dc) / dc[:-1])] > .11; cs = np.r_[0, np.cumsum(j)]; bad = cs[np.minimum(di + 62, ND)] - cs[np.maximum(di - 12, 0)] > 0
    return code, x['name'], O, H, L, C, V, di, np.array(x['iso'])[di], C >= yc * 1.095, bad, A, rollx(C, 60, np.mean), (x['D']['elig'][di], sl)
def work(a):
    Z = (load_D if LAB == 'D' else load_H)(a)
    if Z is None: return None
    code, name, O, H, L, C, V, di, day, lim, bad, A, MA, ex = Z; F, t, p, lo = feats(O, H, L, C, V, di, day, LAB)
    el = np.array([code in ELIG.get(d, ()) for d in day]) if LAB == 'D' else ex[0]; i0 = 400 if LAB == 'D' else 400
    m = (F['S'] | F['X'] | F['T'] | F['U'] | (F['R2'] < 25)) & el & ~bad & (np.arange(len(C)) >= i0) & ~np.isnan(A) & (day >= ('2005-01-01' if LAB == 'D' else '2023-09-01'))
    if LAB == 'H': m &= F['S'] | F['X'] | F['T'] | F['U'] | (F['R2'] < 10) | ((F['R2'] < 25) & (ex[1] == 4))
    I = np.flatnonzero(m)
    if not len(I): return None
    E = pd.DataFrame({k: v[I] for k, v in F.items()}); E['code'] = code; E['name'] = name; E['d'] = day[I]; E['di'] = di[I]; E['i'] = I; E['sl'] = 0 if ex is None else ex[1][I]
    R = np.full((4, len(I), NC), np.nan, np.float32); N = np.zeros((4, len(I), NC), np.int8); XB = np.zeros(NC, np.int64); r = np.zeros(NC)
    for mo in range(4):
        for q, i in enumerate(I):
            e, b = entry(O, H, L, C, lim, i, mo, 3 if LAB == 'D' else 5)
            if e < 0: continue
            sim(O, H, L, C, di, t, p, MA, A, lo, e, b, mo != 1, r, XB); R[mo, q] = r; N[mo, q] = di[XB] - di[e]
    return E, R, N
def src():
    global ELIG
    if LAB == 'D':
        rows = open(os.environ['LD']).read().splitlines(); top = {}
        for s in rows:
            X = json.loads(s); v = np.array([x[5] for x in X['b']], float)
            if len(v) < 21: continue
            a = rollx(v, 20, np.mean)
            for k in range(19, len(v)): top.setdefault(X['b'][k][0], []).append((a[k], X['code']))
        ELIG = {d: {c for _, c in sorted(x, reverse=True)[:200]} for d, x in top.items()}; return rows
    return list(pickle.load(open(os.environ['PK'], 'rb')).items())
if __name__ == '__main__':
    import time; t0 = time.time(); A = src(); print('讀檔', round(time.time() - t0)); os.makedirs(OUT, exist_ok=True)
    with Pool(4) as P: Z = [z for z in P.imap(work, A, 8) if z is not None]
    E = pd.concat([z[0] for z in Z], ignore_index=True); E.to_pickle(f'{OUT}/{LAB}_E.pkl'); R = np.concatenate([z[1] for z in Z], 1); N = np.concatenate([z[2] for z in Z], 1); del Z
    np.save(f'{OUT}/{LAB}_R.npy', R); np.save(f'{OUT}/{LAB}_N.npy', N); print(LAB, '事件', len(E), '檔', E.code.nunique(), E.d.min(), E.d.max(), '秒', round(time.time() - t0)); print({k: int(E[k].sum()) for k in 'S X T U L V2 mL mD mU'.split()})
