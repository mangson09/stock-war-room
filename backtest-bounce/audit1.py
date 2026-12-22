"""獨立重算：不用 engine.py 的函式，用最直白的迴圈重做第一部分的訊號與出場，和 run1 的交易明細逐筆比對。
用法：python3 audit1.py <prep.pkl> <p1_ledger.csv> [檔數]"""
import sys, pickle, math, random
import pandas as pd
X = pickle.load(open(sys.argv[1], 'rb')); L = pd.read_csv(sys.argv[2], dtype={'code': str}); n = int(sys.argv[3]) if len(sys.argv) > 3 else 40
def tk(p): return .01 if p < 10 else .05 if p < 50 else .1 if p < 100 else .5 if p < 500 else 1 if p < 1000 else 5
random.seed(7); codes = random.sample(sorted(set(L.code)), n); bad = tot = 0
for c in codes:
    x = X[c]; o, h, l, C = (x[k].tolist() for k in 'OHLC'); di = x['di'].tolist(); D = {k: v.tolist() for k, v in x['D'].items()}; F = x['F'].tolist(); N = len(C); t15 = x['t15'].tolist(); t60 = x['t60'].tolist(); dn60 = x['dn60'].tolist(); he = x['hour_end'].tolist(); iso = x['iso']; got = {}
    dayclose = {}
    for i in range(N): dayclose[di[i]] = C[i]
    for i in range(36, N - 1):
        d = di[i]
        if not (t15[i] == 1 and t15[i - 1] == -1 and t60[i] == 1 and D['elig'][d] and iso[d] >= '2023-09-01'): continue
        low = min(l[i - 35:i + 1]); s = [v for v in (D['ma20'][d], D['ma60'][d], D['lo20x'][d], dn60[i]) if v == v and v < C[i] and v * .98 <= low <= v * 1.015]
        if not s: continue
        stop = min(max(s), low); r = [v for v in (D['ma20'][d], D['ma60'][d], D['hi10c'][d], D['hi20'][d], D['hi60'][d]) if v == v and v >= C[i] * 1.02]
        if not r: continue
        raw = min(r) / F[d]; tg = math.floor(raw / tk(raw) + 1e-6) * tk(raw) * F[d]; e = i + 1; pc = dayclose[di[e] - 1]
        if o[e] >= pc * 1.095 or o[e] >= tg or o[e] <= stop: continue
        T = lambda j: tk(C[j] / F[di[j]]) / (C[j] / F[di[j]]); ep = o[e] * (1 + T(e)); pend = False; j = e
        while True:
            lock = h[j] == l[j] and C[j] <= dayclose[di[j] - 1] * .905
            if pend and not lock: xp = o[j] * (1 - T(j)); break
            if h[j] > tg: xp = max(o[j], tg); break
            endday = j == N - 1 or di[j + 1] != di[j]
            if di[j] >= di[e] + 10 and endday and not lock: xp = C[j] * (1 - T(j)); break
            if he[j] and C[j] < stop: pend = True
            if j == N - 1: xp = C[j] * (1 - T(j)); break
            j += 1
        got[i] = xp * .995575 / (ep * 1.001425) - 1
    q = L[L.code == c].set_index('i').r.to_dict(); tot += len(set(got) | set(q))
    bad += sum(1 for k in set(got) | set(q) if k not in got or k not in q or abs(got[k] - q[k]) > 1e-9)
print('比對', n, '檔', tot, '筆，不一致', bad)
