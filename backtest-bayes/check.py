"""用截圖核對：python3 check.py <15分K資料夾> <yahoo.json.gz> 代號...（12/22 前用富果、之後接 Yahoo）"""
import sys, json, gzip, datetime as dt, numpy as np
from ind import bayes, exh, rollx
Y = json.load(gzip.open(sys.argv[2])); print('抓取時間', Y['at'], 'H', len(Y['H'])); tz = dt.timezone(dt.timedelta(hours=8))
for code in sys.argv[3:]:
    if code not in Y['H']: print(code, '沒有'); continue
    B = {}
    for t, o, h, l, c, v in json.load(open(f'{sys.argv[1]}/{code}.json')):
        d = dt.datetime.fromtimestamp(t / 1000, tz)
        if not 540 <= d.hour * 60 + d.minute <= 815: continue
        k = (d.date(), min(d.hour, 13)); b = B.get(k)
        B[k] = [o, h, l, c, v] if b is None else [b[0], max(b[1], h), min(b[2], l), c, b[4] + v]
    last = max(k[0] for k in B); yv = {}
    for t, o, h, l, c, v in Y['H'][code]['bars']:
        d = dt.datetime.fromtimestamp(t / 1000, tz); k = (d.date(), min(d.hour, 13))
        if d.date() > last: b = B.get(k); B[k] = [o, h, l, c, v / 1000] if b is None else [b[0], max(b[1], h), min(b[2], l), c, b[4] + v / 1000]
    ks = sorted(B); o, h, l, c, v = np.array([B[k] for k in ks], float).T
    v = np.maximum(v, 1e-9)
    p, P = bayes(h, l, c, v); r, a, b = exh(h, l, c); body = (c - o) / o; m = np.r_[np.nan, rollx(np.abs(c - o), 20, np.mean)[:-1]]; hi = np.r_[np.nan, rollx(h, 60, np.max)[:-1]]
    print('\n', code, '機率 %.2f%%' % (p[-1] * 100), {k: [f'{x[-1]:.2f}' for x in P[k]] for k in P}, '(順序 SMA EMA DEMA VWMA)  %%R %.2f %.2f' % (a[-1], b[-1]))
    for i in range(len(ks) - 85, len(ks)):
        f = c[i] > o[i] and p[i] < .48; big = body[i] >= .015 and c[i] - o[i] >= 2 * m[i]; pc = np.r_[np.nan, c[:-1]]
        if f and (body[i] >= .01) or r[i] or i >= len(ks) - 11: print(ks[i][0], ks[i][1], o[i], h[i], l[i], c[i], f'v{v[i]:.0f} p={p[i]:.2f} 棒身{body[i]*100:.1f}% {(c[i]-o[i])/m[i]:.1f}倍 跌深{(pc[i]/hi[i]-1)*100:.1f}%', '長棒' if big else '', '★' if big and f and pc[i] <= .9 * hi[i] else '', '▲' if r[i] else '')
