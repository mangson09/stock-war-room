"""獨立重算：直接讀富果原始 15 分 K，用直白迴圈重做 RSI、壓力空間、進出場，和 run.py 的明細逐筆比對。
轉強只重算 T2；波動排名、均線與池子沿用 prep。用法：python3 audit.py <15 分 K 資料夾> <prep.pkl> <ledger_甲+T2.csv> [檔數]"""
import sys, json, pickle, math, random, datetime as dt
import pandas as pd
src, pk, led = sys.argv[1:4]; n = int(sys.argv[4]) if len(sys.argv) > 4 else 60
X = pickle.load(open(pk, 'rb')); L = pd.read_csv(led, dtype={'code': str})
def tk(p): return .01 if p < 10 else .05 if p < 50 else .1 if p < 100 else .5 if p < 500 else 1 if p < 1000 else 5
random.seed(3); codes = random.sample(sorted(set(L.code)), min(n, L.code.nunique())); tot = bad = 0
for c in codes:
    x = X[c]; F = dict(zip(x['iso'], x['F'])); days = {}
    for r in json.load(open(f'{src}/{c}.json')):
        if isinstance(r, dict): r = [r[k] for k in 'tohlcv']
        if min(r[1:5]) <= 0: continue
        z = dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone(dt.timedelta(hours=8))); s = (z.hour - 9) * 4 + z.minute // 15
        if s < 0 or s > 18: continue
        s = min(s, 17); b = days.setdefault(z.date().isoformat(), {})
        if s in b: q = b[s]; q[1] = max(q[1], r[2]); q[2] = min(q[2], r[3]); q[3] = r[4]
        else: b[s] = list(r[1:5])
    ds = sorted(days); hc = []; rsi = None; u = d_ = 0; m = 0; prev = None; prevday = None; pb = None; up60 = {}
    k = 0
    for d in ds:
        for s in sorted(days[d]): up60[d, s] = x['up60'][k]; k += 1
    want = {(r.d, r.es - 1): r for r in L[L.code == c].itertuples()}; seen = set()
    for di, d in enumerate(ds):
        B = days[d]; S = sorted(B); hi = 0; j = x['iso'].index(d); D = x['D']; f = F[d]; lastc = prevday and prevday[1] * F[prevday[2]] / f
        for a, s in enumerate(S):
            o, h, l, cl = B[s]; hi = max(hi, h)
            if a == len(S) - 1 or S[a + 1] // 4 != s // 4:      # 1 小時收完
                v = cl * f
                if prev is not None:
                    e = v - prev; m += 1; g, w = max(e, 0), max(-e, 0)
                    if m <= 14: u += g / 14; d_ += w / 14
                    else: u = (u * 13 + g) / 14; d_ = (d_ * 13 + w) / 14
                    if m >= 14: rsi = 100 if d_ == 0 else 100 - 100 / (1 + u / d_)
                prev = v
            turn = pb is not None and cl > o and cl * f > pb; pb = h * f
            if (d, s) in want: seen.add((d, s))
            if (d, s) in want:
                w = want[d, s]; tot += 1
                res = [v / f for v in (D['ma20'][j], D['ma60'][j], D['hi10c'][j], D['hi20'][j], D['hi60'][j], up60[d, s]) if v == v] + [hi, prevday[0] * F[prevday[2]] / f]
                res = [v for v in res if v > cl]; ok = turn and rsi < 30 and res and min(res) - cl >= 10 - .01 and s <= 13 and D['elig'][j]
                b = B[S[a + 1]][0]; ep = b + tk(b); st = math.floor((b - 2.5) / tk(b - 2.5) + 1e-6) * tk(b - 2.5); tg = math.ceil((b + 10) / tk(b + 10) - 1e-6) * tk(b + 10); xp = None
                for q in S[a + 1:]:
                    O, H, Lo, C = B[q]; lock = H == Lo and C <= lastc * .905
                    if lock: continue                          # 跌停鎖死賣不掉
                    if Lo <= st: xp = min(O, st) - tk(st); break
                    if H > tg: xp = max(O, tg); break
                tax = .0015
                if xp is None and lock:                        # 收盤還鎖死：隔天開盤賣
                    N = days[ds[di + 1]]; O = N[min(N)][0]; xp = (O - tk(O)) * F[ds[di + 1]] / f; tax = .003
                if xp is None: xp = B[S[-1]][3]
                r = xp * (1 - .001425 - tax) / (ep * 1.001425) - 1
                if not ok or abs(r - w.r) > 1e-6: bad += 1; print(c, d, s, ok, r, w.r, w.why)
        prevday = (max(v[1] for v in B.values()), B[S[-1]][3], d)
    miss = set(want) - seen; bad += len(miss)
print('比對', len(codes), '檔', tot, '筆，不一致', bad)
