"""官方收盤價（2017 起的上市本益比表）對照來源收盤價：差異應該只是後來配股造成的固定倍數；另用兩個選股日之間的報酬對照"""
import run, lib, json, gzip, numpy as np
S = run.S; prev = {}; Y = {}; bad = []
for i in run.ME:
    try: j = json.load(gzip.open(f'{lib.PE}/twse_{lib.CAL[i]}.json.gz'))
    except FileNotFoundError: continue
    if '收盤價' not in j['fields']: continue
    c = j['fields'].index('收盤價'); cur = {}
    for r in j['data']:
        q = run.pos.get(r[0]); o = lib.num(r[c])
        if q is None or not S['TRD'][i, q] or not o > 0: continue
        k = S['RAW'][i, q] / o; cur[q] = (o, k); y = Y.setdefault(lib.CAL[i][:4], [0, 0, 0, 0]); y[0] += 1; y[1] += abs(k - 1) > .005
        if q in prev:                       # 上個月到這個月：還原報酬 vs 官方原始價報酬
            a = S['F'][i, q] / S['F'][prev[q][2], q] - 1; b = o / prev[q][0] - 1; y[2] += 1; y[3] += abs(a - b) > .15
            if abs(a - b) > .15: bad.append((lib.CAL[i], r[1], round(a, 2), round(b, 2)))
    prev = {q: (*v, i) for q, v in cur.items()}
print({y: v for y, v in Y.items()}); print(len(bad), bad[::max(1, len(bad) // 25)])
