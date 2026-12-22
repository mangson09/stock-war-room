"""把 15 分 K、日線整理成回測用的陣列（每檔一個 npz 內容，合併存成 pickle）。
用法：python3 prep.py <15 分 K 資料夾> <daily.json> <輸出.pkl> [5|15]
"""
import json, sys, glob, os, pickle, datetime as dt
from multiprocessing import Pool
import numpy as np
from numba import njit

SRC, DAILY, OUT = sys.argv[1:4]
D = None


@njit(cache=True)
def tt(h, l, c):
    """跟 tt.js 相同：SMA(ATR200,200)*0.8、SMA(高/低,10)、收盤穿越。"""
    n = len(c); a = np.full(n, np.nan); up = np.full(n, np.nan); dn = np.full(n, np.nan); tr_ = np.zeros(n, np.int8)
    prev = 0.0; seed = 0.0
    for i in range(n):
        tr = h[i] - l[i] if i == 0 else max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
        if i < 200:
            seed += tr
            if i == 199: prev = seed / 200; a[i] = prev
        else:
            prev = (prev * 199 + tr) / 200; a[i] = prev
    for i in range(398, n):
        w = np.mean(a[i - 199:i + 1]) * 0.8
        up[i] = np.mean(h[i - 9:i + 1]) + w; dn[i] = np.mean(l[i - 9:i + 1]) - w
    for i in range(1, n):
        tr_[i] = tr_[i - 1]
        if not np.isnan(up[i]) and not np.isnan(up[i - 1]):
            if c[i] > up[i] and c[i - 1] <= up[i - 1]: tr_[i] = 1
            elif c[i] < dn[i] and c[i - 1] >= dn[i - 1]: tr_[i] = -1
    return tr_, up, dn


def roll(x, n, f):
    o = np.full(len(x), np.nan)
    if len(x) >= n: o[n - 1:] = f(np.lib.stride_tricks.sliding_window_view(x, n), axis=1)
    return o


def tick(p):
    return np.select([p < 10, p < 50, p < 100, p < 500, p < 1000], [.01, .05, .1, .5, 1.], 5.)


def one(f):
    code = os.path.basename(f)[:4]
    if code not in D['codes']: return None
    r = json.load(open(f))
    if not r: return None
    if isinstance(r[0], dict): r = [[x['t'], x['o'], x['h'], x['l'], x['c'], x['v']] for x in r]
    a = np.array(r, float); a = a[(a[:, 1:5] > 0).all(1)]
    loc = (a[:, 0] / 1000 + 28800).astype(np.int64); day = loc // 86400; mn = (loc % 86400) // 60
    ok = (mn >= 540) & (mn <= 815); a, day, mn = a[ok], day[ok], mn[ok]
    slot = np.minimum((mn - 540) // 15, 17)          # 13:30 收盤集合競價併入 13:15 那根（跟 TradingView 一樣 18 根）
    key = day * 100 + slot; _, st = np.unique(key, return_index=True); en = np.r_[st[1:], len(a)] - 1
    o, c = a[st, 1], a[en, 4]; h = np.maximum.reduceat(a[:, 2], st); l = np.minimum.reduceat(a[:, 3], st); day, slot = day[st], slot[st]
    # 日線（還原價），日期 → 天數
    B = D['codes'][code]['bars']; bd = np.array([dt.date.fromisoformat(b[0]).toordinal() - 719163 for b in B]); dv = np.array([b[1:5] for b in B], float)
    ud, di = np.unique(day, return_inverse=True); last = np.r_[np.flatnonzero(np.diff(di)), len(di) - 1]
    j = np.searchsorted(bd, ud); hit = (j < len(bd)); hit[hit] = bd[j[hit]] == ud[hit]
    F = np.full(len(ud), np.nan); F[hit] = dv[j[hit], 3] / c[last[hit]]
    miss = int((~hit).sum())
    if hit.sum() < 100: return None
    for k in range(1, len(F)):
        if np.isnan(F[k]): F[k] = F[k - 1]
    F[np.isnan(F)] = F[~np.isnan(F)][0]
    # 兩個來源對不上的日子（還原係數一天內跳動又跳回來）
    fj = np.abs(np.diff(np.log(F))); odd = int((fj > .15).sum())
    f15 = F[di]; O, H, L, C = o * f15, h * f15, l * f15, c * f15
    t15, up15, dn15 = tt(H, L, C)
    hk = di * 10 + slot // 4; _, hs = np.unique(hk, return_index=True); he = np.r_[hs[1:], len(hk)] - 1
    HH = np.maximum.reduceat(H, hs); HL = np.minimum.reduceat(L, hs); HC = C[he]
    t60, up60, dn60 = tt(HH, HL, HC)
    hour_end = np.zeros(len(C), bool); hour_end[he] = True
    kk = np.cumsum(hour_end) - 1; kk[~hour_end] = np.where(kk[~hour_end] >= 0, kk[~hour_end], 0)  # 最近一根「已收完」的 1 小時 K
    # 每日指標：用前一個交易日（含）以前
    dt_, _, _ = tt(dv[:, 1], dv[:, 2], dv[:, 3]); cl = dv[:, 3]
    ind = dict(td=dt_.astype(float), pc=cl, ma20=roll(cl, 20, np.mean), ma60=roll(cl, 60, np.mean), hi10c=roll(cl, 10, np.max), hi20=roll(dv[:, 1], 20, np.max), hi60=roll(dv[:, 1], 60, np.max), hi120=roll(dv[:, 1], 120, np.max), c60=np.r_[np.full(60, np.nan), cl[60:] / cl[:-60] - 1])
    lo = roll(dv[:, 2], 20, np.min); ind['lo20x'] = np.r_[np.full(2, np.nan), lo[:-2]]
    p = np.searchsorted(bd, ud) - 1; DD = {k: np.where(p >= 0, v[np.maximum(p, 0)], np.nan) for k, v in ind.items()}
    iso = [dt.date.fromordinal(int(x) + 719163).isoformat() for x in ud]
    pd_ = [B[q][0] if q >= 0 else '' for q in p]
    DD['elig'] = np.array([x in TOPS and code in TOPS[x] for x in pd_]); DD['rank'] = np.array([TOPR[x].get(code, 999) if x in TOPR else 999 for x in pd_])
    lh = np.searchsorted(he, last); DD['up60_prev'] = np.r_[np.nan, up60[lh][:-1]]; DD['dn60_end'] = dn60[lh]; DD['t60_end'] = t60[lh]
    return code, dict(O=O, H=H, L=L, C=C, di=di, slot=slot, day=ud, iso=iso, F=F, last=last, first=np.r_[0, last[:-1] + 1], t15=t15, t60=t60[kk], up60=up60[kk], dn60=dn60[kk], hour_end=hour_end, D=DD, miss=miss, odd=odd, name=D['codes'][code]['name'])


def init():
    global D, TOPS, TOPR
    D = json.load(open(DAILY)); TOPS = {k: set(v) for k, v in D['top'].items()}; TOPR = {k: {c: i for i, c in enumerate(v)} for k, v in D['top'].items()}


if __name__ == '__main__':
    tt(np.ones(500), np.ones(500), np.ones(500))
    with Pool(4, init) as p: R = [x for x in p.imap_unordered(one, sorted(glob.glob(SRC + '/*.json')), 4) if x]
    R = dict(sorted(R)); pickle.dump(R, open(OUT, 'wb'), 4)
    print('股票', len(R), '15 分 K', sum(len(x['C']) for x in R.values()), '日線缺日', sum(x['miss'] for x in R.values()), '還原係數異常日', sum(x['odd'] for x in R.values()))
