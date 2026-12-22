"""核對：主規則用另一套逐日引擎重算、本益比分十組的下一季報酬、最低本益比股票抽樣、賺賠最多的股票、官方收盤價對照"""
import sys, json, warnings; warnings.filterwarnings('ignore')
import numpy as np
import run, audit_engine, lib
from lib import CAL, ND
S = run.S; J = {}
for p in run.PER:
    i0, i1, D = run.dates(p); P = {i: run.rank(i) for i in D}; a, _ = lib.simulate(S, P, i0, i1, 20); b = audit_engine.slow(S, P, i0, i1, 20); print(p, '兩套引擎最大差', np.abs(a / b - 1).max(), '精確年化', lib.cagr(a), run.judge(a, p)['同波動年化'])
    for nm, ix in (('本益比', 1), ('波動', 2)):
        g = [[] for _ in range(10)]
        for x, y in zip(D, D[1:] + [i1]):
            inf = run.info(x); ok = inf[0] & np.isfinite(inf[1]) & np.isfinite(inf[2]); q = run.pct(inf[ix], ok); r = S['F'][y] / S['F'][x] - 1
            for k in range(10): m = ok & (q >= k / 10) & (q < (k + 1) / 10); g[k].append(r[m].mean())
        print(p, nm, '由低到高十組，平均每季報酬%', [round(float(np.mean(x)) * 100, 1) for x in g])
    C = {}
    for x, y in zip(D, D[1:] + [i1]):
        for j in P[x][:20]: C[S['name'][j]] = C.get(S['name'][j], 0) + (S['F'][y, j] / S['F'][x, j] - 1) / 20
    s = sorted(C.items(), key=lambda t: t[1]); print('賠最多', [(a, round(b * 100, 1)) for a, b in s[:6]], '賺最多', [(a, round(b * 100, 1)) for a, b in s[-6:]], '檔數', len(s))
i0, i1, D = run.dates('後段 2015–2026')
for x, y in list(zip(D, D[1:] + [i1]))[::6]:
    k = run.rank(x, 'pe')[:20]; print(CAL[x], [(S['name'][j], run.PEs[CAL[x]][S['code'][j]], round(float(S['F'][y, j] / S['F'][x, j] - 1) * 100)) for j in k[:9]])
n = z = 0; w = []
for i in [d for q in run.PER for d in run.dates(q)[2]]:   # 官方表 2017 年起上市有收盤價
    import gzip, os
    j = json.load(gzip.open(f'{lib.PE}/twse_{CAL[i]}.json.gz'))
    if '收盤價' not in j['fields']: continue
    c = j['fields'].index('收盤價')
    for r in j['data']:
        q = run.pos.get(r[0])
        if q is not None and S['TRD'][i, q]: n += 1; e = abs(S['RAW'][i, q] / lib.num(r[c]) - 1) > .005; z += e; w += [(CAL[i], r[1])] if e else []
print('收盤價對官方', n, '不符', z, w[:5])
