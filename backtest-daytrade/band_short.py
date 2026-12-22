"""第十一輪：第十輪反過來做空（規則見 規則凍結.md）。
用法：MINE=代號,代號 python3 band_short.py <longdaily.js 的輸出資料夾> <輸出資料夾>"""
import numpy as np, pandas as pd, datetime as dt
from numba import njit
from band import I, A, O, od, ot, me, OUT, T0, TD, TG, tick, roll, cross
CF = .001425; COST = 2 * CF + .003 + .0008


@njit(cache=True)
def short(o, h, l, c, tk, bad, si, sp, tg, hold, rev):
    """收盤放空。rev：照做多的出場（漲 tg 就回補認賠）；否則跌 tg 回補、sp 停損（<=0 不設）。回傳扣成本後、扣成本前、原因 1 停利 2 停損 3 到期 4 資料結束 9 異常"""
    n = len(si); r = np.full(n, np.nan); g = np.full(n, np.nan); why = np.zeros(n, np.int8)
    for q in range(n):
        s = si[q]; b = c[s]; j = s + 1; slip = 1
        while True:
            if j >= len(c): x = c[j - 1]; why[q] = 4; break
            if bad[j]: why[q] = 9; break
            lock = h[j] == l[j] and c[j] > c[j - 1] * 1.06; lockd = h[j] == l[j] and c[j] < c[j - 1] * .94
            if rev:
                if h[j] > b * (1 + tg): x = max(o[j], b * (1 + tg)); why[q] = 2; break
                if j - s >= hold and not lockd: x = c[j]; why[q] = 3; break
            else:
                if sp[q] > 0 and h[j] >= sp[q] and not lock: x = max(o[j], sp[q]); why[q] = 2; break
                if l[j] < b * (1 - tg): x = min(o[j], b * (1 - tg)); why[q] = 1; slip = 0; break
                if j - s >= hold and not lock: x = c[j]; why[q] = 3; break
            j += 1
        if why[q] != 9: g[q] = 1 - x / b; r[q] = (1 - tk[s]) * (1 - CF - .003 - .0008) - x / b * (1 + slip * tk[min(j, len(c) - 1)]) * (1 + CF)
    return r, g, why


def main():
    V = []
    for q, x in enumerate(I):
        a = A[x['pos']:x['pos'] + x['n']]
        if len(a) < 80: continue
        v = roll(a[:, 5], 20, np.mean); k = a[1:, 0] >= T0; V.append(pd.DataFrame(dict(q=q, t=a[1:, 0][k].astype(int), v=v[:-1][k])))
    V = pd.concat(V).dropna(); V['rk'] = V.groupby('t').v.rank(ascending=False, method='first'); EL = {q: set(g.t) for q, g in V[V.rk <= 200].groupby('q')}; R = []
    for q, x in enumerate(I):
        if q not in EL and x['code'] not in me: continue
        a = A[x['pos']:x['pos'] + x['n']]; t = a[:, 0].astype(int); o, h, l, c = a[:, 1:5].T; n = len(c)
        if n < 80: continue
        ko = np.searchsorted(t, ot); p = [(ot[i], O[od[i]][x['code']] / a[ko[i], 6]) for i in range(len(ot)) if ko[i] < n and t[ko[i]] == ot[i] and O[od[i]].get(x['code'])]
        nom = a[:, 6] * (np.array([z[1] for z in p])[np.abs(t[:, None] - np.array([z[0] for z in p])[None]).argmin(1)] if p else 1.)
        tk = tick(nom) / nom; ch = np.r_[0, c[1:] / c[:-1] - 1]; late = t >= TD('2015-06-01'); bad = np.abs(ch) > np.where(late, .111, .081); b25 = np.convolve(bad, np.ones(26))[:n] > 0; m5, m20, sd = roll(c, 5, np.mean), roll(c, 20, np.mean), roll(c, 20, np.std)
        S, _ = cross(l, m20 - 2 * sd, c, m5, 10); U, hi = cross(-h, -(m20 + 2 * sd), -c, -m5, 10); up = np.where(late, .095, .065)
        el = np.array([z in EL.get(q, ()) for z in t]); base = (t >= T0) & ~b25 & (el | (x['code'] in me)) & (np.arange(n) >= 60) & (np.arange(n) < n - 1); g3 = np.abs(c - m5) / c * nom <= 3
        for k, m in (('下軌', S & g3 & (ch < up)), ('上軌', U & g3 & (ch > -up)), ('每天', (ch > -up))):
            i = np.flatnonzero(base & m)
            if not len(i): continue
            z = pd.DataFrame(dict(k=k, code=x['code'], name=x['name'], i=i, t=t[i], el=el[i], nom=nom[i])); V_ = {'不設': np.zeros(len(i)), '3%': c[i] * 1.03}
            if k == '上軌': V_['高點'] = -hi[i] * 1.0001
            for sn, sp in V_.items():
                for tn, tg in TG.items(): z[f'{sn}|{tn}'], z[f'g{sn}|{tn}'], z[f'w{sn}|{tn}'] = short(o, h, l, c, tk, bad, i, sp, tg, 20, False)
                for y in ('', 'g'): z[f'{y}{sn}|半'] = (z[f'{y}{sn}|5'] + z[f'{y}{sn}|10']) / 2
            if k == '下軌':
                for tn, tg in TG.items(): z[f'反|{tn}'], z[f'g反|{tn}'], z[f'w反|{tn}'] = short(o, h, l, c, tk, bad, i, V_['不設'], tg, 20, True)
                for y in ('', 'g'): z[f'{y}反|半'] = (z[f'{y}反|5'] + z[f'{y}反|10']) / 2
            R.append(z)
    Q = pd.concat(R, ignore_index=True); Q['d'] = [dt.date.fromordinal(int(v) + 719163).isoformat() for v in Q.t]; Q.to_pickle(OUT + '/short.pkl'); B = Q[Q.k == '每天']; W = []
    for n, f in (('前200', lambda z: z[z.el]), ('10檔', lambda z: z[z.code.isin(me)])):
        for p, a, e in (('近6月', '2026-06-23', '2027'), ('2005–14', '2005', '2015'), ('2015–26', '2015', '2027'), ('全部', '2005', '2027'), ('2008', '2008', '2009'), ('2022', '2022', '2023')):
            for k in ('下軌', '上軌'):
                z = f(Q[(Q.k == k) & (Q.d >= a) & (Q.d < e)]); b = f(B[(B.d >= a) & (B.d < e)])
                for s in ('反', '不設', '3%', '高點'):
                    if (s == '反' and k == '上軌') or (s == '高點' and k == '下軌'): continue
                    for t_ in ('5', '8', '10', '半'):
                        r = z[f'{s}|{t_}'].dropna(); m = r.mean(); g = r.groupby(z.d[r.index]); W.append(dict(樣本=n, 期間=p, 訊號=k, 停損=s, 回補=t_, n=len(r), 勝率=(r > 0).mean(), 扣成本前=z[f'g{s}|{t_}'].mean() * 100, 扣成本後=m * 100, t=m * len(r) / np.sqrt(((g.sum() - m * g.size()) ** 2).sum()), 賺時=r[r > 0].mean() * 100, 賠時=r[r <= 0].mean() * 100, 最慘=r.min() * 100, 每天放空=b[f'{s}|{t_}'].mean() * 100 if s in ('不設', '3%') else np.nan))
    W = pd.DataFrame(W); W.to_csv(OUT + '/short.csv', index=False); pd.set_option('display.width', 250, 'display.max_columns', 30, 'display.max_rows', 500); print(W.round(3).to_string())


if __name__ == '__main__': main()
