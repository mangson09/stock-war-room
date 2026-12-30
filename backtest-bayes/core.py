import numpy as np
from numba import njit
TG = [('全賣+5%', 1, .05), ('全賣+8%', 1, .08), ('全賣+10%', 1, .10), ('全賣+15%', 1, .15), ('半賣+5%', 2, .05), ('半賣+8%', 2, .08), ('碰均線壓力', 3, 0.), ('不設停利', 0, 0.)]
ST = ['波段低', '-8%', '-2.5ATR', '-20%']; IX = ['無', 'TT翻空', '機率回落']; HD = [5, 10, 20, 40, 60]
NC = len(TG) * len(ST) * len(IX) * len(HD); COST = .0041
def cname(k): a, r = divmod(k, 60); b, r = divmod(r, 15); c, d = divmod(r, 5); return f'{TG[a][0]}｜停損{ST[b]}｜指標{IX[c]}｜最長{HD[d]}天'
TK = np.array([t[1] for t in TG]); TV = np.array([t[2] for t in TG]); HA = np.array(HD)


@njit(cache=True)
def tts(h, l, c):
    n = len(c); a = np.full(n, np.nan); up = np.full(n, np.nan); dn = np.full(n, np.nan); s = np.zeros(n, np.int8); prev = 0.; seed = 0.
    for i in range(n):
        tr = h[i] - l[i] if i == 0 else max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
        if i < 200:
            seed += tr
            if i == 199: prev = seed / 200; a[i] = prev
        else: prev = (prev * 199 + tr) / 200; a[i] = prev
    for i in range(398, n): w = np.mean(a[i - 199:i + 1]) * .8; up[i] = np.mean(h[i - 9:i + 1]) + w; dn[i] = np.mean(l[i - 9:i + 1]) - w
    for i in range(1, n):
        s[i] = s[i - 1]
        if not np.isnan(up[i - 1]):
            if c[i] > up[i] and c[i - 1] <= up[i - 1]: s[i] = 1
            elif c[i] < dn[i] and c[i - 1] >= dn[i - 1]: s[i] = -1
    return s


@njit(cache=True)
def entry(o, h, l, c, lim, i, mode, wait):
    """回傳 (進場棒, 價, 是否當根收盤後才開始算)；-1＝沒買到。lim：該棒收盤是否漲停；開盤漲停由呼叫端 olim 處理"""
    n = len(c)
    if mode == 0: return (i, c[i]) if not lim[i] else (-1, 0.)
    if i + 1 >= n: return -1, 0.
    if mode == 1: return (i + 1, o[i + 1]) if not (lim[i + 1] and o[i + 1] == c[i + 1] and h[i + 1] == l[i + 1]) else (-1, 0.)
    if mode == 2:
        m = (o[i] + c[i]) / 2
        for j in range(i + 1, min(n, i + 1 + wait)):
            if l[j] < m: return j, min(o[j], m)
        return -1, 0.
    for j in range(i + 1, min(n, i + 6)):
        if c[j] > h[i]: return (j, c[j]) if not lim[j] else (-1, 0.)
    return -1, 0.


@njit(cache=True)
def sim(o, h, l, c, di, tt, p, ma, atr, lo, e, b, atclose, R, X):
    """一筆進場、480 種出場。R：淨報酬，X：出場棒"""
    n = len(c); k = 0; a0 = atr[e]
    for t in range(len(TK)):
        for s in range(4):
            sp = lo[e] if s == 0 else b * .92 if s == 1 else b - 2.5 * a0 if s == 2 else b * .8
            for x in range(3):
                # 走一次最長路徑，每個最長天數另外結算
                hi = b; half = False; got = 0.; hot = False; done = False; d = 0; j = e; pend = False; px = 0.; q = 0
                start = e + 1 if atclose else e; j = start; fin = False
                if start >= n:
                    for d in range(5): R[k + d] = np.nan; X[k + d] = e
                    k += 5; continue
                while j < n and q < 5:
                    if pend: px = o[j]; fin = True
                    else:
                        if TK[t] == 1 and h[j] > b * (1 + TV[t]): px = max(b * (1 + TV[t]), o[j] if j > e else 0.); fin = True
                        elif TK[t] == 3 and j > e and ma[j - 1] > b * 1.02 and h[j] > ma[j - 1]: px = max(ma[j - 1], o[j]); fin = True
                        elif TK[t] == 2 and not half and h[j] > b * (1 + TV[t]): half = True; got = max(b * (1 + TV[t]), o[j] if j > e else 0.)
                    if fin:
                        r = (px if not half else (got + px) / 2) / b - 1 - COST
                        while q < 5: R[k + q] = r; X[k + q] = j; q += 1
                        break
                    hi = max(hi, c[j]); hot = hot or p[j] > .5
                    stop = sp if not half else max(b, hi - 3 * a0)
                    if c[j] < stop or (x == 1 and tt[j] == -1 and j > 0 and tt[j - 1] == 1) or (x == 2 and hot and p[j] < .5): pend = True
                    if j == n - 1 or di[j + 1] != di[j]:
                        while q < 5 and (di[j] - di[e] >= HA[q] or j == n - 1): R[k + q] = (c[j] if not half else (got + c[j]) / 2) / b - 1 - COST; X[k + q] = j; q += 1
                    j += 1
                k += 5
