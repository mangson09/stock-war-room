# 選出還缺 5 分 K 的「盤前掃描名單」股票與日期（名單只留在主機上，不進公開分支）
# 用法：python need.py <資料夾> <輸出.json>
import gzip, json, os, re, sys, collections, datetime as D
R, OUT = sys.argv[1] + '/', sys.argv[2]
ds = lambda t: (D.datetime(1970, 1, 1) + D.timedelta(seconds=t + 28800)).strftime('%Y-%m-%d')
def yb(j):
    o = {}
    for i, t in enumerate(j.get('t') or []):
        if t < 1756000000: continue
        x = [j[k][i] for k in 'ohlcv']
        if None not in x[:4]: o[ds(t)] = x
    return o
sn = json.load(gzip.open(R + 'daily-snapshot-20261221/snap.json.gz')); dd = R + 'daily-delisted-official-20261221/'
B = {c: yb(j) for c, j in sn['px'].items()}
cal = [d for d in sorted(sn['tr']) if '2025-08-25' <= d <= '2026-12-21']
for c, m in json.load(gzip.open(dd + 'cur_codes.json.gz')):
    f = dd + f'yf/{c}.json.gz'
    if os.path.exists(f): B[c] = yb(json.load(gzip.open(f)) or {})
for f in os.listdir(dd + 'fm'):
    c = f.split('.')[0]
    if c not in B: B[c] = {x[0]: x[1:6] for x in json.load(gzip.open(dd + 'fm/' + f)) or [] if x[0] > '2025-08-25' and x[5] > 0 and x[4] > 0}
B.pop('^TWII'); have = collections.defaultdict(set)
for d in ['fugle-overnight-5m', 'fugle-books']:
    for f in os.listdir(R + d):
        m = re.match(r'^(\d{4})_2', f) or re.match(r'^f_(\d{4})_5_', f)
        if m: have[m[1]] |= {ds(b['t'] / 1000) for b in json.load(open(f'{R}{d}/{f}'))}
need = {'cand': collections.defaultdict(set), 'risk': collections.defaultdict(set)}
for i in range(6, len(cal)):
    day, ref = cal[i], cal[i - 1]
    if day < '2025-12-22': continue
    L = []
    for c, b in B.items():
        if not re.match(r'^[1-9]\d{3}$', c) or ref not in b or day not in b or cal[i - 2] not in b: continue
        pv = [b[cal[k]][4] for k in range(i - 6, i - 1) if cal[k] in b][-4:]
        if len(pv) < 4: continue
        o, h, l, cl, v = b[ref]; g = (cl / b[cal[i - 2]][3] - 1) * 100
        if cl >= 10 and v > 0: L.append((c, g, cl, h, v, v / (sum(pv) / 4) if sum(pv) else 0))
    ca = sorted([x for x in L if 3 <= x[1] < 8 and x[2] >= x[3] * .985 and x[4] >= 1e6], key=lambda x: -x[2] * x[4])[:25]
    ri = sorted([x for x in L if 0 < x[1] < 10.5], key=lambda x: -x[1])[:20]
    for k, l in (('cand', [x for x in ca if x[5] >= 1.5]), ('risk', ri)):
        for x in l:
            if day not in have[x[0]]: need[k][x[0]].add(day)
print({k: (len(v), sum(map(len, v.values()))) for k, v in need.items()})
json.dump({k: {c: sorted(s) for c, s in v.items()} for k, v in need.items()}, open(OUT, 'w'))
