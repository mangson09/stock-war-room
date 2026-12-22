"""把日線與月營收整理成矩陣，存成 panel.npz。用法：build.py px資料夾 meta.json rev資料夾 輸出.npz"""
import sys, json, os, glob
import numpy as np
from datetime import datetime, timedelta
from multiprocessing import Pool
PX, META, REV, OUT = sys.argv[1:5]
meta = json.load(open(META)); cal = meta['cal']; ci = {d: i for i, d in enumerate(cal)}; ND = len(cal)
LIM = ci[min(d for d in cal if d >= '2015-06-01')]
EPO = datetime(1970, 1, 1)
day = lambda ms: (EPO + timedelta(milliseconds=ms + 8 * 3600e3)).strftime('%Y-%m-%d')
def one(f):
    code = os.path.basename(f)[:-5]; j = json.load(open(f)); rows = {}
    if j['src'] == 'yf':
        r = j['r']; A = r.get('a')
        for i, ts in enumerate(r.get('t') or []):
            o, c, v = r['o'][i], r['c'][i], r['v'][i]
            if not o or not c or not v or o <= 0 or c <= 0: continue
            k = ci.get(day(ts * 1000))
            if k is None: continue
            a = A[i] / c if A and A[i] else 1.0
            rows[k] = (o / c, c * a, c * v, c)
    else:
        for t, o, c, val, raw in j['b']:
            k = ci.get(day(t))
            if k is not None and val: rows[k] = (o / c, c, val, raw)
    if len(rows) < 60: return None
    ks = np.array(sorted(rows)); M = np.array([rows[k] for k in ks]); adj = M[:, 1]
    ret = np.zeros(len(ks)); ret[1:] = adj[1:] / adj[:-1] - 1
    lim = np.where(ks >= LIM, .111, .081); bad = np.abs(ret) > lim
    red = {ci[d] for d in meta['red'].get(code, []) if d in ci}
    for d in red:                      # 減資恢復日（或之後第一個成交日）
        i = np.searchsorted(ks, d)
        if i < len(ks): bad[i] = True
    ret[bad] = 0
    C = np.full(ND, np.nan, 'f8'); O = C.copy(); V = np.zeros(ND); R = C.copy(); G = C.copy()
    idx = np.cumprod(1 + ret); C[ks] = idx; O[ks] = idx * np.clip(M[:, 0], .8, 1.25); V[ks] = M[:, 2]; R[ks] = M[:, 3]
    G[ks[1:]] = O[ks[1:]] / idx[:-1] - 1
    term = j.get('term')
    return code, C, O, V, R, G, int(bad.sum()), (term['rec'] if term else -1)
if __name__ == '__main__':
    with Pool(4) as p: L = [x for x in p.imap_unordered(one, glob.glob(PX + '/*.json'), 20) if x]
    L.sort(key=lambda x: x[0]); codes = [x[0] for x in L]; pos = {c: i for i, c in enumerate(codes)}
    # 月營收：g 的矩陣（月, 股）；另存 1+2 月合計
    months = [(y, m) for y in range(2004, 2027) for m in range(1, 13) if (y, m) <= (2026, 11)]
    cur = np.full((len(months), len(codes)), np.nan); ly = cur.copy()
    for i, (y, m) in enumerate(months):
        for mk in ('sii', 'otc'):
            for c, v in json.load(open(f'{REV}/{mk}-{y-1911}-{m}.json')).items():
                if c in pos and v[0] is not None and v[1] is not None: cur[i, pos[c]] = v[0]; ly[i, pos[c]] = v[1]
    st = lambda k: np.array([x[k] for x in L]).T
    tr = np.array([meta['tr'][d] for d in cal])
    np.savez(OUT, codes=codes, names=[meta['nm'].get(c, c) for c in codes], cal=cal, C=st(1), O=st(2), V=st(3), R=st(4), G=st(5), rec=[x[7] for x in L],
             dead=[c in set(meta['dead']) for c in codes], cur=cur, ly=ly, months=[f'{y}-{m:02d}' for y, m in months], tr=tr)
    print(len(codes), '檔', ND, '天', cal[0], cal[-1], '歸零', sum(x[6] for x in L), '下市', sum(c in set(meta['dead']) for c in codes))
