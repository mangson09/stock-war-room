"""Undertow 假跌破反轉：訊號與交易模擬（規則見 規則凍結.md）。
做空＝把價格乘上 -1 後用同一套程式（低點變高點），所以多空規則一定對稱。"""
import numpy as np
from numba import njit

BASE = dict(piv=8, depth=.5, slmode=0, tpR=3., be=1, gmax=.85, same=0, costmax=0., pick=0, newest=0)
FEE, TAX, TAXD, BORROW, COST = .001425, .003, .0015, .0008, .00585


@njit(cache=True)
def atr(h, l, c, n=14):
    a = np.full(len(c), np.nan); s = 0.
    for i in range(len(c)):
        t = h[i] - l[i] if i == 0 else max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
        if i < n:
            s += t
            if i == n - 1: a[i] = s / n
        else: a[i] = (a[i - 1] * (n - 1) + t) / n
    return a


@njit(cache=True)
def setups(h, l, c, a, tk, piv, depth, slmode, gmax, costmax, pick, newest, cost):
    """每根 K 收完時成立的掛單：entry、stop（沒有就是 NaN）。tk＝一檔的價差（正數）"""
    n = len(c); E = np.full(n, np.nan); S = np.full(n, np.nan)
    lv = np.empty(64); nl = 0; hv = np.empty(64); nh = 0
    on = False; ext = 0.; eb = 0; sb = 0; ms = np.nan; mb = -1; hi = -np.inf; lastp = np.nan
    for i in range(n):
        # 假跌破：先用既有的前低判斷，跌破就移除
        best = np.nan; k = 0
        for q in range(nl):
            if l[i] < lv[q]:
                if c[i] > lv[q] and not (best <= lv[q]): best = lv[q]
            else: lv[k] = lv[q]; k += 1
        nl = k
        # 已被收盤站上的短線高點移除
        k = 0
        for q in range(nh):
            if not c[i] > hv[q]: hv[k] = hv[q]; k += 1
        brk = on and mb < 0 and c[i] > ms
        nh = k
        # 新確認的短線高點（左右 3 根）
        p = i - 3
        if p >= 3:
            ok = True
            for q in range(1, 4):
                if h[p - q] >= h[p] or h[p + q] > h[p]: ok = False
            if ok: lastp = h[p]
            if ok and not c[i] > h[p]:
                if nh == 64: hv[:63] = hv[1:].copy(); nh = 63
                hv[nh] = h[p]; nh += 1
        top = lastp if newest else hv[nh - 1] if nh else np.nan      # 轉強價：最近一個還沒被站上的高點（newest＝不管有沒有被站上）
        # 狀態
        if on and mb >= 0 and l[i] < ext: on = False
        if best == best:
            on = True; ext = l[i]; eb = i; sb = i; mb = -1; ms = top
        elif on:
            if mb < 0:
                if l[i] < ext:
                    ext = l[i]; eb = i; ms = top
                elif brk and i - sb <= 20: mb = i; hi = -np.inf
                elif ms != ms: ms = top
                if mb < 0 and i - sb >= 20: on = False
            if on and mb >= 0:
                hi = max(hi, h[i])
                near = np.inf; j = i; bg = 0.; bn = 0.
                while j >= eb + 2:
                    near = min(near, l[j]); g = near - h[j - 2]
                    if g >= .1 * a[i] and g <= gmax * a[i] and g > bg: bg = g; bn = near
                    if bg > 0 and (pick == 0 or j == eb + 2):
                        g = bg; near = bn
                        e = np.floor((near - g * depth) / tk[i] + 1e-6) * tk[i]
                        s = ext - .25 * a[i] if slmode == 0 else e - 1.5 * a[i]
                        if e - s < .5 * a[i]: s = e - .5 * a[i]
                        r = e - s
                        if r <= 4 * a[i] and hi < e + 2 * r and (costmax <= 0 or abs(e) * cost / r <= costmax):
                            E[i] = e; S[i] = s; on = False
                        break
                    j -= 1
                if on and i - mb >= 2: on = False
        # 新確認的前低（左右 piv 根）
        p = i - piv
        if p >= piv:
            ok = True
            for q in range(1, piv + 1):
                if l[p - q] <= l[p] or l[p + q] < l[p]: ok = False; break
            if ok:
                if nl == 6: lv[:5] = lv[1:6].copy(); nl = 5
                lv[nl] = l[p]; nl += 1
    return E, S


@njit(cache=True)
def hold(o, h, l, c, tk, lock, bad, opp, j, e, s0, tpR, be, same, fillbar):
    """持有到出場。回傳 出場價、出場位置、原因（1 停利 2 停損 3 保本 4 反向 5 資料結束 9 異常日）"""
    r = e - s0; st = s0; t1 = False; n = len(c); first = fillbar
    while True:
        if j >= n: return c[n - 1], n - 1, 5
        if bad[j]: return np.nan, j, 9
        if first:
            if l[j] <= st and not lock[j]: return min(st, e) - tk[j], j, 2
        else:
            hs = l[j] <= st and not lock[j]
            if same == 1 and hs and not t1 and be == 1 and o[j] > st and h[j] > e + r: t1 = True; st = e
            if hs: return min(o[j], st) - tk[j], j, (3 if t1 else 2)
            if h[j] > e + tpR * r: return max(o[j], e + tpR * r), j, 1
            if h[j] > e + r and be == 1: t1 = True; st = max(st, e)
        first = False
        if opp[j] and j + 1 < n and not bad[j + 1]: return o[j + 1] - tk[j + 1], j + 1, 4
        j += 1


@njit(cache=True)
def trades(o, h, l, c, tk, lock, bad, E, S, opp, ok, tpR, be, same):
    n = len(c); out = np.empty((n // 2 + 2, 8)); m = 0; pend = -1; i = 0; placed = 0
    while i < n:
        if pend >= 0:
            e, s = E[pend], S[pend]
            if bad[i]: pend = -1
            elif l[i] < e or o[i] <= e:
                b = min(o[i], e)
                if b <= s: x, xj, w = b - tk[i], i, 2          # 開盤就在停損下：成交後立刻停損
                else:
                    x, xj, w = hold(o, h, l, c, tk, lock, bad, opp, i, b, s, tpR, be, same, True)
                out[m, 0] = pend; out[m, 1] = i; out[m, 2] = xj; out[m, 3] = b; out[m, 4] = s; out[m, 5] = x; out[m, 6] = w; out[m, 7] = e; m += 1; pend = -1
                i = max(i, xj)
            elif h[i] >= e + 2 * (e - s) or i - pend >= 20: pend = -1
        if E[i] == E[i] and ok[i]: pend = i; placed += 1
        elif opp[i]: pend = -1
        i += 1
    return out[:m], placed


def ret(b, x, sameday, short, fee=FEE):
    tax = np.where(sameday, TAXD, TAX); b, x = np.abs(b), np.abs(x)
    return (b * (1 - fee - tax - BORROW) - x * (1 + fee)) / b if short else x * (1 - fee - tax) / (b * (1 + fee)) - 1
