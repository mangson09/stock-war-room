"""Undertow 假跌破反轉：訊號與交易模擬（規則見 規則凍結.md）。
做空＝把價格乘上 -1 後用同一套程式（低點變高點），所以多空規則一定對稱。"""
import numpy as np
from numba import njit

BASE = dict(piv=8, depth=.5, slmode=0, tpR=3., be=1, gmax=.85, same=0, costmax=0., touch=0)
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
def setups(h, l, c, a, tk, piv, depth, slmode, gmax, costmax, touch, cost):
    """每根 K 收完時成立的掛單：entry、stop（沒有就是 NaN）。照 TradingView 原始碼。tk＝一檔的價差（正數）"""
    n = len(c); E = np.full(n, np.nan); S = np.full(n, np.nan); lv = np.empty(8); nl = 0
    ph = 0; ext = 0.; eb = 0; sb = 0; ms = np.nan; mb = 0; inner = np.nan      # ph：0 等待 1 已假跌破 2 已轉強
    for i in range(n):
        p = i - piv
        if p >= piv:
            ok = True
            for q in range(1, piv + 1):
                if l[p - q] <= l[p] or l[p + q] < l[p]: ok = False; break
            if ok:
                if nl == 6: lv[:5] = lv[1:6].copy(); nl = 5
                lv[nl] = l[p]; nl += 1
        p = i - 3
        if p >= 3:
            ok = True
            for q in range(1, 4):
                if h[p - q] >= h[p] or h[p + q] > h[p]: ok = False
            if ok: inner = h[p]
        best = np.nan; k = 0
        for q in range(nl):
            if l[i] < lv[q]:
                if c[i] > lv[q] and not (best <= lv[q]): best = lv[q]
            else: lv[k] = lv[q]; k += 1
        nl = k
        if best == best and inner > c[i]: ph = 1; ext = l[i]; eb = sb = i; ms = inner
        elif ph:
            deep = l[i] < ext
            if (ph == 1 and i - sb > 20) or (deep and ph == 2): ph = 0
            else:
                if deep:
                    ext = l[i]; eb = i
                    if inner > c[i]: ms = inner
                if ph == 1 and c[i] > ms: ph = 2; mb = i
        if ph != 2: continue
        near = np.inf; g = 0.; mn = max(.1 * a[i], tk[i]) if a[i] == a[i] else np.inf
        for j in range(i, eb + 1, -1):
            near = min(near, l[j])
            if near - h[j - 2] >= mn * (1 - 1e-9): g = near - h[j - 2]; break
        if g > 0:
            ph = 0; m = (near - g * depth) / tk[i]; e = (np.floor(m + .5) if touch else np.floor(m + 1e-6)) * tk[i]
            s = min(ext - .25 * a[i], e - .5 * a[i]) if slmode == 0 else e - 1.5 * a[i]
            r = e - s
            if g <= gmax * a[i] and r <= 4 * a[i] and h[mb:i + 1].max() < e + 2 * r and (costmax <= 0 or abs(e) * cost / r <= costmax): E[i] = e; S[i] = s
        elif i - mb >= 2: ph = 0
    return E, S


@njit(cache=True)
def hold(o, h, l, c, tk, lock, bad, opp, j, e, s0, tpR, be, same, touch, fillbar):
    """持有到出場。回傳 出場價、出場位置、原因（1 停利 2 停損 3 保本 4 反向 5 資料結束 9 異常日）"""
    r = e - s0; st = s0; t1 = False; n = len(c); first = fillbar
    while True:
        if j >= n: return c[n - 1], n - 1, 5
        if bad[j]: return np.nan, j, 9
        if first:
            if l[j] <= st and not lock[j]: return min(st, e) - tk[j], j, 2
        else:
            hs = l[j] <= st and not lock[j]
            if same == 1 and hs and not t1 and be == 1 and o[j] > st and (h[j] > e + r or touch and h[j] >= e + r): t1 = True; st = e
            if hs: return min(o[j], st) - tk[j], j, (3 if t1 else 2)
            if h[j] > e + tpR * r or touch and h[j] >= e + tpR * r: return max(o[j], e + tpR * r), j, 1
            if (h[j] > e + r or touch and h[j] >= e + r) and be == 1: t1 = True; st = max(st, e)
        first = False
        if opp[j] and j + 1 < n and not bad[j + 1]: return o[j + 1] - tk[j + 1], j + 1, 4
        j += 1


@njit(cache=True)
def trades(o, h, l, c, tk, lock, bad, E, S, opp, ok, tpR, be, same, touch):
    n = len(c); out = np.empty((n // 2 + 2, 8)); m = 0; pend = -1; i = 0; placed = 0
    while i < n:
        if pend >= 0:
            e, s = E[pend], S[pend]
            if bad[i]: pend = -1
            elif l[i] < e or o[i] <= e or touch and l[i] <= e:
                b = min(o[i], e)
                if b <= s: x, xj, w = b - tk[i], i, 2          # 開盤就在停損下：成交後立刻停損
                else:
                    x, xj, w = hold(o, h, l, c, tk, lock, bad, opp, i, b, s, tpR, be, same, touch, True)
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
