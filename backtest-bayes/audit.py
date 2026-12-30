"""從原始 15 分 K 另外重算抽樣 400 筆訊號（棒身、1/5/10 天報酬、途中最低）；再列截圖例子的後續"""
import sys, json, gzip, datetime as dt, numpy as np, pandas as pd
SRC, SIG, YC = sys.argv[1:4]; s = pd.read_pickle(SIG).sample(400, random_state=7); bad = []; tz = dt.timezone(dt.timedelta(hours=8))
def bars(c):
    D = {}
    for t, o, h, l, cl, v in json.load(open(f'{SRC}/{c}.json')):
        d = dt.datetime.fromtimestamp(t / 1000, tz); m = d.hour * 60 + d.minute
        if 540 <= m <= 815 and min(o, h, l, cl) > 0: D.setdefault(str(d.date()), []).append((min(d.hour, 13) - 9, o, h, l, cl))
    return D
for r in s.itertuples():
    D = bars(r.code); ds = sorted(D); i = ds.index(r.d); g = [x for x in D[r.d] if x[0] == r.sl]; c = g[-1][4]
    R = [D[ds[i + k]][-1][4] / c - 1 for k in (1, 5, 10)]; lo = min([x[3] for x in D[r.d] if x[0] > r.sl] + [x[3] for k in range(1, 11) for x in D[ds[i + k]]]) / c - 1
    e = max(abs(c / g[0][1] - 1 - r.body), abs(R[0] - r.r1), abs(R[1] - r.r5), abs(R[2] - r.r10), abs(lo - r.mae))
    if e > .001: bad.append((r.code, r.d, round(R[2] - r.r10, 4), round(abs(c / g[0][1] - 1 - r.body), 4)))
print('抽查 400，不符', len(bad), bad[:12])
Y = json.load(gzip.open(YC))
for c, d0, sl in [('2308', '2026-12-09', 2), ('2308', '2026-12-16', 1), ('2308', '2026-12-16', 2), ('2472', '2026-12-24', 3), ('2472', '2026-12-28', 1), ('6451', '2026-12-29', 0), ('4991', '2026-12-29', 0), ('2449', '2026-12-29', 0), ('5434', '2026-12-28', 1)]:
    B = {}
    for t, o, h, l, cl, v in Y['H'][c]['bars']:
        d = dt.datetime.fromtimestamp(t / 1000, tz); B.setdefault(str(d.date()), []).append((min(d.hour, 13) - 9, o, h, l, cl))
    x = [b for b in B[d0] if b[0] == sl][-1][4]; aft = [(b, k) for k in sorted(B) if k >= d0 for b in B[k] if k > d0 or b[0] > sl]
    hi = max(aft, key=lambda z: z[0][2]); lo = min(aft, key=lambda z: z[0][3]); print(c, d0, sl, x, '之後最高', hi[0][2], hi[1], '%.1f%%' % (hi[0][2] / x * 100 - 100), '最低', lo[0][3], lo[1], '%.1f%%' % (lo[0][3] / x * 100 - 100), '最新', aft[-1][0][4], aft[-1][1], {k: B[k][-1][4] for k in sorted(B) if k > d0})
import pickle
if len(sys.argv) > 4:
    X = pickle.load(open(sys.argv[4], 'rb')); n = 0
    for b in bad:
        x = X[b[0]]; i = x['iso'].index(b[1]); f = x['F'][i:i + 11]; ch = np.ptp(f) / f.mean() > .001; n += ch
        if not ch: print('無法用除權息解釋', b)
    print('不符的', len(bad), '筆中，期間內還原係數有變（除權息或減資）', n)
