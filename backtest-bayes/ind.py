"""Bayesian Trend [ChartPrime] v2 公開原始碼的 Python 重算；%R Trend Exhaustion ▲"""
import numpy as np
from numba import njit


@njit(cache=True)
def ema(x, n):
    """跟 Pine v5 ta.ema 相同：第一個有效值起算，不用 SMA 當種子"""
    o = np.full(len(x), np.nan); a = 2 / (n + 1); p = np.nan
    for i in range(len(x)):
        if np.isnan(x[i]): continue
        p = x[i] if np.isnan(p) else a * x[i] + (1 - a) * p
        o[i] = p
    return o


def ssum(x, n):
    o = np.full(len(x), np.nan)
    if len(x) >= n: s = np.r_[0., np.cumsum(x)]; o[n - 1:] = s[n:] - s[:-n]
    return o


def sig(s, m, g=10):
    n = len(s); r = np.zeros(n); done = np.zeros(n, bool)
    for k in range(10):
        p = np.r_[np.full(g - k, np.nan), m[:n - (g - k)]]; hit = ~done & (s >= p); r[hit] = 1 - .1 * k; done |= hit
    return ema(r, 4)


def bayes(h, l, c, v, L=60, G=20):
    s = (h + l + c) / 3; P = {}
    for k, n in (('slow', L), ('fast', L - G)):
        e = ema(s, n); P[k] = [sig(s, m) for m in (ssum(s, n) / n, e, ema(2 * e - ema(e, n), n), ssum(s * v, n) / ssum(v, n))]
    u, w = np.mean(P['slow'], 0), np.mean(P['fast'], 0); d = u * w + (1 - u) * (1 - w)
    return np.where(d > 0, u * w / np.where(d > 0, d, 1), 0.), P


def rollx(x, n, f):
    o = np.full(len(x), np.nan)
    if len(x) >= n: o[n - 1:] = f(np.lib.stride_tricks.sliding_window_view(x, n), axis=1)
    return o


def exh(h, l, c):
    def wr(n):
        H, L = rollx(h, n, np.max), rollx(l, n, np.min); return np.where(H > L, (c - H) / np.where(H > L, H - L, 1) * 100, np.nan)
    a, b = ema(wr(21), 7), ema(wr(112), 3); os = (a <= -80) & (b <= -80)
    return np.r_[False, os[:-1] & ~os[1:]], a, b
