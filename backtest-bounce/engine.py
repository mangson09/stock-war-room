"""第一、二部分的模擬核心（規則見 規則凍結.md）。"""
import numpy as np
from numba import njit
from prep import tick
FEE, TAX = .001425, .003


def ftick(p):  # 無條件捨去到升降單位
    t = tick(p); return np.floor(p / t + 1e-6) * t


@njit(cache=True)
def sim(o, h, l, c, di, first, last, he, tk, idx, tgt, stop, hold, mode):
    """回傳：進場棒、進場價、出場棒、出場價（都含滑價，不含手續費）、原因 1 壓力 2 停損 3 到期 0 沒成交 4 資料結束"""
    n = len(idx); N = len(c); ei = np.full(n, -1, np.int64); ep = np.zeros(n); xi = np.full(n, -1, np.int64); xp = np.zeros(n); why = np.zeros(n, np.int8)
    nd = di[-1]
    for q in range(n):
        i = idx[q] + 1
        if i >= N or np.isnan(tgt[q]) or np.isnan(stop[q]): continue
        d = di[i]; pc = c[last[d - 1]] if d > 0 else o[i]
        if o[i] >= pc * 1.095 or o[i] >= tgt[q] or o[i] <= stop[q]: continue
        ei[q] = i; ep[q] = o[i] * (1 + tk[i]); pend = False; de = min(d + hold, nd)
        j = i
        while True:
            dj = di[j]; pcj = c[last[dj - 1]] if dj > 0 else o[j]
            lock = h[j] == l[j] and c[j] <= pcj * .905
            if pend and not lock: xi[q] = j; xp[q] = o[j] * (1 - tk[j]); why[q] = 2; break
            if mode == 1 and l[j] <= stop[q] and not lock:
                xi[q] = j; xp[q] = min(o[j], stop[q]) * (1 - tk[j]); why[q] = 2; break
            if h[j] > tgt[q]: xi[q] = j; xp[q] = max(o[j], tgt[q]); why[q] = 1; break
            if dj >= d + hold and j == last[dj] and not lock: xi[q] = j; xp[q] = c[j] * (1 - tk[j]); why[q] = 3; break
            if mode == 0 and he[j] and c[j] < stop[q]: pend = True
            if j == N - 1: xi[q] = j; xp[q] = c[j] * (1 - tk[j]); why[q] = 4; break
            j += 1
    return ei, ep, xi, xp, why


def rollmin(x, n):
    o = np.full(len(x), np.nan)
    if len(x) >= n: o[n - 1:] = np.lib.stride_tricks.sliding_window_view(x, n).min(1)
    return o


def setup(x, near=.015, under=.02, look=36, gap=.02):
    """每根 15 分 K：碰到的支撐、停損、壓力。"""
    D, di, C, F = x['D'], x['di'], x['C'], x['F'][x['di']]
    low = rollmin(x['L'], look)
    S = np.vstack([D['ma20'][di], D['ma60'][di], D['lo20x'][di], x['dn60']])
    below = np.where(S < C, S, np.nan)
    touch = np.where((low <= S * (1 + near)) & (low >= S * (1 - under)), below, np.nan)
    with np.errstate(all='ignore'):
        import warnings; warnings.simplefilter('ignore')
        sup = np.nanmax(touch, 0); anyS = np.nanmax(below, 0)
        base = np.where(np.isnan(sup), anyS, sup); stop = np.fmin(base, low)
        R = np.vstack([D[k][di] for k in ('ma20', 'ma60', 'hi10c', 'hi20', 'hi60')])
        tgt = np.nanmin(np.where(R >= C * (1 + gap), R, np.nan), 0)
    tgt = ftick(tgt / F) * F
    tk = tick(C / F) / (C / F)
    return dict(sup=sup, stop=stop, tgt=tgt, tk=tk, low=low)


def net(ep, xp, fee=FEE): return xp * (1 - fee - TAX) / (ep * (1 + fee)) - 1


@njit(cache=True)
def part2(o, h, c, di, first, last, R, state, H, stopchk, bad_end):
    """壓力價賣、收盤買回。回傳每次事件：日、賣價、買回日、買回價、同日買回。H<0＝永不追買。stopchk＝1 小時已翻空就不買回（到期仍買回）"""
    nd = len(last); D = np.zeros(nd, np.int64); S = np.zeros(nd); B = np.zeros(nd, np.int64); P = np.zeros(nd); n = 0
    d = 1
    while d < nd:
        if not state[d] or np.isnan(R[d]): d += 1; continue
        a, b = first[d], last[d]; sp = 0.0
        if o[a] > R[d]: sp = o[a]
        else:
            for j in range(a, b + 1):
                if h[j] > R[d]: sp = R[d]; break
        if sp == 0: d += 1; continue
        cap = sp * (1 - .00585); k = d; done = -1
        while k < nd:
            if c[last[k]] <= cap and not (stopchk and bad_end[k]): done = k; break
            if H >= 0 and k - d >= H: done = k; break
            k += 1
        if done < 0: done = nd - 1
        D[n] = d; S[n] = sp; B[n] = done; P[n] = c[last[done]]; n += 1
        d = done + 1
    return D[:n], S[:n], B[:n], P[:n]


def resist(x, lo=1.005, hi=1.095):
    D = x['D']; pc = D['pc']; V = np.vstack([D['ma20'], D['hi10c'], D['up60_prev']])
    import warnings; warnings.simplefilter('ignore')
    with np.errstate(all='ignore'): R = np.nanmin(np.where((V >= pc * lo) & (V <= pc * hi), V, np.nan), 0)
    Fp = np.r_[x['F'][0], x['F'][:-1]]
    return ftick(R / x['F']) * x['F']
