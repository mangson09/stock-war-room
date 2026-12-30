import sys; O_ = sys.argv[1]; YC = sys.argv[2]; sys.argv = ['x', 'D', O_]
import json, gzip, datetime as dt, numpy as np, pandas as pd, os
import pick; from pick import E, R, N, dedup, wt; from core import *; from lab import rollx, rsi2, bayes, feats, atr
F = json.load(open(O_ + '/D_final.json'))['甲 勝率最高']; mo, c = int(F['mo']), int(F['c']); i = dedup((E.R2 < 25) & E.V2 & E.mD & (E['drop'] <= -.3)); r = np.asarray(R[mo][i, c], float); h = np.asarray(N[mo][i, c]).astype(int); ok = ~np.isnan(r); print('訊號日', len(i), '有等到突破', ok.sum()); i, r, h = i[ok], r[ok], h[ok]
print('抱幾天 中位/75%/90%', np.percentile(h, [50, 75, 90]), '賺的', np.percentile(h[r > 0], [50, 75, 90]), '勝', (r > 0).mean(), '平均', r.mean(), '賺', r[r > 0].mean(), '賠', r[r <= 0].mean(), 'n賠', (r <= 0).sum())
PX = {}; codes = set(E.code.values[i])
for s in open(os.environ['LD']):
    if s[9:13].strip('"') in codes or json.loads(s[:s.index(',')] + '}')['code'] in codes: X = json.loads(s); PX[X['code']] = (X['name'], [b[0] for b in X['b']], np.array([b[1:6] for b in X['b']], float))
rows = []; nx = []; sb = []; mae = []
for q, rr, hh in zip(i, r, h):
    nm, D, P = PX[E.code.values[q]]; k = E.i.values[q]; e = next(j for j in range(k + 1, k + 6) if P[j, 3] > P[k, 1]); b = P[e, 3]; mae.append(P[e + 1:e + 1 + max(hh, 1), 2].min() / b - 1 if e + 1 < len(P) else 0)
    p, _ = bayes(P[:, 1], P[:, 2], P[:, 3], np.maximum(P[:, 4] / P[:, 3], 1e-9)); m = np.abs(P[e - 20:e, 3] - P[e - 20:e, 0]).mean(); sb.append((P[e, 3] > P[e, 0]) and p[e] < .48 and P[e, 3] / P[e, 0] - 1 >= .015 and P[e, 3] - P[e, 0] >= 1.5 * m)
    if e + 1 < len(P):   # 隔天開盤才買
        o1 = P[e + 1, 0]; z = None; pend = False
        for j in range(e + 1, len(P)):
            if pend: z = P[j, 0]; break
            if P[j, 1] > o1 * 1.05: z = max(o1 * 1.05, P[j, 0] if j > e + 1 else 0); break
            if j - e - 1 >= 40 or j == len(P) - 1: z = P[j, 3]; break
            pend = P[j, 3] < o1 * .8
        nx.append((D[e], z / o1 - 1 - COST))
    if D[k] >= '2025-01-01': rows.append((D[k], D[e], E.code.values[q], nm, round(b, 2), D[min(e + hh, len(D) - 1)], hh, round(rr * 100, 1), sb[-1]))
nx = pd.DataFrame(nx, columns=['d', 'r']); sb = np.array(sb); print('隔天開盤買：', [(a, len(g), round((g.r > 0).mean(), 3), round(g.r.mean(), 4)) for a, g in nx.groupby(nx.d < '2015')]); print('突破那根就是長紅身綠框', sb.mean(), '是', (r[sb] > 0).mean(), r[sb].mean(), '不是', (r[~sb] > 0).mean(), r[~sb].mean()); print('途中最深跌 中位/90%', np.percentile(mae, [50, 10]))
print(pd.DataFrame(rows, columns='訊號日 買進日 代號 名稱 買價 賣出日 抱天 淨% 長紅綠框'.split()).to_string())
d = pd.Series(E.d.values[i]).str[:7].value_counts().sort_index(); print(d.to_dict())
# 今天
Y = json.load(gzip.open(YC)); out = []; T = []
for cd, x in Y['D'].items():
    if not x: continue
    b = np.array([y for y in x['bars'] if None not in y], float)
    if cd[0] == '^' or len(b) < 80: continue
    T.append((np.mean(b[-20:, 4] * b[-20:, 5]), cd))
top = {cd for _, cd in sorted(T, reverse=True)[:200]}; ds = lambda t: dt.datetime.fromtimestamp(t / 1000 + 28800, dt.timezone.utc).strftime('%m-%d')
for cd in top | set('2351 6451 3363 4991 2449 5434 8422'.split()):
    if cd not in Y['D']: continue
    b = np.array([y for y in Y['D'][cd]['bars'] if None not in y], float); C = b[:, 4]; Hh = b[:, 2]; r2 = rsi2(C); n = len(C)
    for k in range(n - 22, n):
        dr = C[k - 1] / Hh[k - 60:k].max() - 1; v = b[k, 5] / b[k - 20:k, 5].mean()
        if (dr <= -.3 and r2[k] < 25 and v >= 1.5): e = next((j for j in range(k + 1, min(n, k + 6)) if C[j] > Hh[k]), None); out.append((cd, Y['D'][cd]['name'], cd in top, ds(b[k, 0]), round(dr * 100), round(v, 1), round(r2[k]), Hh[k], C[k], ds(b[e, 0]) if e else '', C[e] if e else '', C[-1]))
    if cd in '2351 6451 3363 4991 2449 5434 8422'.split(): print(cd, Y['D'][cd]['name'], '前200' if cd in top else '不在前200', '離60日高 %.0f%%' % ((C[-1] / Hh[-60:].max() - 1) * 100), 'RSI2 %.0f' % r2[-1], '量比 %.1f' % (b[-1, 5] / b[-21:-1, 5].mean()), C[-1])
print(pd.DataFrame(out, columns='代號 名稱 前200 訊號日 跌深 量比 RSI2 當天高 當天收 突破日 突破收 最新'.split()).to_string())
print('前200中離60日高低30%以上', sum(1 for cd in top if (lambda b: b[-2, 4] / b[-61:-1, 2].max() - 1 <= -.3)(np.array([y for y in Y['D'][cd]['bars'] if None not in y], float))))
