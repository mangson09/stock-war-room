"""獨立重算：不用 core.py，直接照規則文字用最笨的寫法重找訊號與損益，再和交易明細逐筆比。
用法：python3 audit.py <資料夾 out> <結果資料夾> <D|H|M> [抽幾檔]"""
import sys, pickle, math, random
import numpy as np, pandas as pd
SRC, RES, TF = sys.argv[1:4]; N = int(sys.argv[4]) if len(sys.argv) > 4 else 60
X = pickle.load(open(f'{SRC}/{TF}.pkl', 'rb')); Q = pd.read_pickle(f'{RES}/{TF}_trades.pkl'); Q = Q[(Q.v == '主版本') & (Q.g == '前200')]


def find(o, h, l, c, tk):
    n = len(c); tr = [h[0] - l[0]] + [max(h[i], c[i - 1]) - min(l[i], c[i - 1]) for i in range(1, n)]; A = [math.nan] * n; A[13] = sum(tr[:14]) / 14
    for i in range(14, n): A[i] = A[i - 1] + (tr[i] - A[i - 1]) / 14
    PL = [p for p in range(8, n - 8) if min(l[p - 8:p]) > l[p] and min(l[p + 1:p + 9]) >= l[p]]; PH = [p for p in range(3, n - 3) if max(h[p - 3:p]) < h[p] and max(h[p + 1:p + 4]) <= h[p]]
    # 每個前低第一次被跌破的位置；每個短高第一次被收盤站上的位置
    LB = {p: next((i for i in range(p + 9, n) if l[i] < l[p]), n) for p in PL}; HB = {p: next((i for i in range(p + 1, n) if c[i] > h[p]), n) for p in PH}
    hit = {}
    for p, i in LB.items(): hit.setdefault(i, []).append(p)
    def level(i):
        for p in reversed(PH[:np.searchsorted(PH, i - 3, 'right')]):
            if HB[p] > i: return h[p]
        return None
    def swept(i):
        L = []
        for p in hit.get(i, []):
            gone = False                                                # 之後又出現 6 個還沒被跌破的新前低，就被擠掉
            nw = [q for q in PL if p < q <= i - 9]
            for t in (q + 8 for q in nw):
                if sum(1 for q in nw if q + 8 <= t and LB[q] > t) >= 6: gone = True; break
            if not gone and c[i] > l[p]: L.append(p)
        return bool(L)
    out = {}; i = 0; sw = [i for i in sorted(hit) if i < n and swept(i)]; sws = set(sw)
    for s in sw:
        ext, eb, ms, m, i = l[s], s, level(s), None, s + 1
        while i < n:
            if i in sws: break
            if m is None:
                if l[i] < ext: ext, eb, ms = l[i], i, level(i)
                elif ms is not None and c[i] > ms and i - s <= 20: m = i
                elif ms is None: ms = level(i)
                if m is None and i - s >= 20: break
            elif l[i] < ext: break
            if m is not None:
                g = None
                for k in range(i, eb + 1, -1):
                    top = min(l[k:i + 1]); z = top - h[k - 2]
                    if .1 * A[i] <= z <= .85 * A[i]: g = (top, z); break
                if g:
                    e = math.floor((g[0] - g[1] / 2) / tk[i] + 1e-6) * tk[i]; st = min(ext - A[i] / 4, e - A[i] / 2)
                    if e - st <= 4 * A[i] and max(h[m:i + 1]) < e + 2 * (e - st): out[i] = (e, st); break
                if i - m >= 2: break
            i += 1
    return out


bad = tot = 0; w = []; random.seed(3)
for code in random.sample(sorted(Q.code.unique()), min(N, Q.code.nunique())):
    x = X[code]; o, h, l, c, tk = [list(map(float, x[k])) for k in ('o', 'h', 'l', 'c', 'tk')]; lo = find(o, h, l, c, tk); neg = lambda v: [-a for a in v]; sh = find(neg(o), neg(l), neg(h), neg(c), tk); T = []; i = 0; n = len(c)
    pend = None; pos = None
    for i in range(n):
        if pos:
            e, st, a, b0 = pos; r = b0 - a; done = None
            if x['bad'][i]: done = math.nan
            elif i == flip: done = o[i] - tk[i]
            elif i == b1:
                if l[i] <= st and not x['dn'][i]: done = min(st, b0) - tk[i]
            elif l[i] <= st and not x['dn'][i]: done = min(o[i], st) - tk[i]
            elif h[i] > b0 + 3 * r: done = max(o[i], b0 + 3 * r)
            elif h[i] > b0 + r: st = max(st, b0); pos = (e, st, a, b0)
            if done is None and i == n - 1: done = c[i]
            if done is None:
                if i in sh and i + 1 < n and not x['bad'][i + 1]: flip = i + 1
                continue
            T.append((b1, i, b0, done)); pos = None
        if pend is not None and i > pend:
            e, st = lo[pend]
            if x['bad'][i]: pend = None
            elif l[i] < e or o[i] <= e:
                b0 = min(o[i], e); b1 = i; flip = -1; pend = None
                if b0 <= st: T.append((i, i, b0, b0 - tk[i]))
                elif l[i] <= st and not x['dn'][i]: T.append((i, i, b0, st - tk[i]))
                else:
                    pos = (e, st, st, b0)
                    if i in sh and i + 1 < n: flip = i + 1
                    if i == n - 1: T.append((i, i, b0, c[i])); pos = None
                    if pos: continue
            elif h[i] >= e + 2 * (e - st) or i - pend >= 20: pend = None
        if i in lo and x['elig'][i]: pend = i
        elif i in sh: pend = None
    mine = {}
    for b1_, j, b0, ex in T:
        if ex == ex: tax = .0015 if x['day'][b1_] == x['day'][j] else .003; mine[b1_] = ex * (1 - .001425 - tax) / (b0 * 1.001425) - 1
    ref = dict(zip(Q[(Q.code == code) & ~Q.short].i, Q[(Q.code == code) & ~Q.short].r))
    for k in set(mine) | set(ref):
        tot += 1
        if k not in mine or k not in ref or abs(mine[k] - ref[k]) > 1e-6: bad += 1; w.append((code, k, mine.get(k), ref.get(k)))
print(TF, '比對', tot, '筆，不一致', bad); print(w[:12])
