"""把日線、15 分、1 小時整理成同一種格式。用法：python3 load.py <資料夾 out> <prep.pkl>；輸出 D.pkl、H.pkl、M.pkl"""
import sys, os, json, pickle, datetime as dt
import numpy as np, pandas as pd
OUT, PREP = sys.argv[1:3]; TD = lambda s: dt.date.fromisoformat(s).toordinal() - 719163


def tick(p): return np.select([p < 10, p < 50, p < 100, p < 500, p < 1000], [.01, .05, .1, .5, 1.], 5.)


def roll(x, n): o = np.full(len(x), np.nan); o[n - 1:] = np.lib.stride_tricks.sliding_window_view(x, n).mean(1); return o


def locks(h, l, c, pc, lim): return (h == l) & (c <= pc * (1 - lim)), (h == l) & (c >= pc * (1 + lim))


def daily():
    I = json.load(open(OUT + '/index.json')); A = np.fromfile(OUT + '/long.bin').reshape(-1, 7); O = json.load(open(OUT + '/official.json')); od = sorted(O); ot = np.array([TD(d) for d in od]); T0 = TD('2005-01-01'); V = []
    for q, x in enumerate(I):
        a = A[x['pos']:x['pos'] + x['n']]
        if len(a) < 80: continue
        v = roll(a[:, 5], 20); k = a[1:, 0] >= T0; V.append(pd.DataFrame(dict(q=q, t=a[1:, 0][k].astype(int), v=v[:-1][k])))
    V = pd.concat(V).dropna(); V['rk'] = V.groupby('t').v.rank(ascending=False, method='first'); V = V[V.rk <= 200]; EL = {q: g.t.to_numpy() for q, g in V.groupby('q')}; R = {}
    me = os.environ['MINE'].split(',')
    for q, x in enumerate(I):
        if q not in EL and x['code'] not in me: continue
        a = A[x['pos']:x['pos'] + x['n']]; t = a[:, 0].astype(int); o, h, l, c = a[:, 1:5].T.copy(); n = len(c)
        if n < 80: continue
        ko = np.searchsorted(t, ot); pts = [(ot[i], O[od[i]][x['code']] / a[ko[i], 6]) for i in range(len(ot)) if ko[i] < n and t[ko[i]] == ot[i] and O[od[i]].get(x['code'])]
        nom = a[:, 6]
        if pts: pt, pr = np.array([p[0] for p in pts]), np.array([p[1] for p in pts]); nom = nom * pr[np.abs(t[:, None] - pt[None]).argmin(1)]
        pc = np.r_[c[0], c[:-1]]; new = t >= TD('2015-06-01'); bad = np.abs(c / pc - 1) > np.where(new, .111, .081); b25 = np.convolve(bad, np.ones(41))[:n] > 0
        dn, up = locks(h, l, c, pc, np.where(new, .094, .064)); base = (t >= T0) & ~b25 & (np.arange(n) >= 60)
        if x['dead'] and a[-1, 6] < 5: o, h, l, c = [np.r_[v, 1e-6] for v in (o, h, l, c)]; t = np.r_[t, t[-1] + 1]; nom = np.r_[nom, nom[-1]]; dn = np.r_[dn, True]; up = np.r_[up, False]; bad = np.r_[bad, False]; base = np.r_[base, False]
        R[x['code']] = dict(name=x['name'], o=o, h=h, l=l, c=c, tk=tick(nom) / nom * c, dn=dn, up=up, bad=bad, base=base, elig=np.isin(t, EL.get(q, [])) & base, day=t, slot=np.zeros(len(t), int), dead=x['dead'])
    return R


def intra(hour):
    X = pickle.load(open(PREP, 'rb')); R = {}; T0 = TD('2023-09-01')
    for code, x in X.items():
        di, F = x['di'], x['F']; O, H, L, C = x['O'], x['H'], x['L'], x['C']; sl = x['slot']; e = np.arange(len(C))
        dc = C[x['last']]; pc = np.r_[dc[0], dc[:-1]][di]
        if hour: e = np.flatnonzero(x['hour_end']); s = np.r_[0, e[:-1] + 1]; O, H, L, C = O[s], np.maximum.reduceat(H, s), np.minimum.reduceat(L, s), C[e]; di, sl, pc = di[e], sl[e], pc[e]
        raw = C / F[di]; dn, up = locks(H, L, C, pc, .094); day = x['day'][di]; dj = np.abs(np.r_[0, np.diff(np.log(dc))]) > .12
        bad = np.zeros(len(C), bool); fi = np.r_[0, np.flatnonzero(np.diff(di)) + 1]; bad[fi] = dj; base = (day >= T0) & (np.arange(len(C)) > 100)
        R[code] = dict(name=x['name'], o=O, h=H, l=L, c=C, tk=tick(raw) * F[di], dn=dn, up=up, bad=bad, base=base, elig=base & x['D']['elig'][di].astype(bool), day=day, slot=sl, dead=False)
    return R


if __name__ == '__main__':
    for k, f in (('H', lambda: intra(True)), ('M', lambda: intra(False)), ('D', daily)):
        r = f(); pickle.dump(r, open(f'{OUT}/{k}.pkl', 'wb'), 4); print(k, '股票', len(r), 'K棒', sum(len(x['c']) for x in r.values()), '可買', sum(int(x['elig'].sum()) for x in r.values()), '異常日', sum(int(x['bad'].sum()) for x in r.values()), flush=True)
