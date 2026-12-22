"""第十輪：碰布林下軌後站上五日線（規則見 規則凍結.md）。
用法：MINE=代號,代號 python3 band.py <longdaily.js 的輸出資料夾> <輸出資料夾>"""
import sys, os, json, datetime as dt, warnings
import numpy as np, pandas as pd
from numba import njit
warnings.simplefilter('ignore')
SRC, OUT = sys.argv[1:3]; os.makedirs(OUT, exist_ok=True)
FEE, TAX = .001425, .003; TD = lambda s: dt.date.fromisoformat(s).toordinal() - 719163; T0 = TD('2005-01-01'); TG = {'5': .05, '8': .08, '10': .10}


def tick(p): return np.select([p < 10, p < 50, p < 100, p < 500, p < 1000], [.01, .05, .1, .5, 1.], 5.)


@njit(cache=True)
def trade(o, h, l, c, tk, bad, si, sp, tg, hold, nxt, dead):
    """收盤買（nxt：隔天開盤買）。sp＝停損價（還原，<=0 不設）。tk＝一檔占股價比例。why：1 停利 2 停損 3 到期 4 資料結束；bad＝碰到異常日"""
    n = len(si); r = np.full(n, np.nan); why = np.zeros(n, np.int8); days = np.zeros(n, np.int32)
    for q in range(n):
        s = si[q]; b = o[s + 1] if nxt else c[s]; st = sp[q]; j = s + 1; x = np.nan
        while True:
            if j >= len(c): x = c[j - 1] if dead != 2 else 0.; why[q] = 4; break
            if bad[j]: why[q] = 9; break
            lock = h[j] == l[j] and c[j] < c[j - 1] * .94
            if st > 0 and l[j] <= st and not lock: x = min(o[j], st) * (1 - tk[j]); why[q] = 2; break
            if h[j] > b * (1 + tg) and not (nxt and j == s + 1 and False): x = max(o[j], b * (1 + tg)); why[q] = 1; break
            if j - s >= hold and not lock: x = c[j]; why[q] = 3; break
            j += 1
        days[q] = j - s
        if why[q] != 9: r[q] = x * (1 - FEE - TAX) / (b * (1 + tk[s]) * (1 + FEE)) - 1
    return r, why, days


def roll(x, n, f):
    o = np.full(len(x), np.nan); o[n - 1:] = f(np.lib.stride_tricks.sliding_window_view(x, n), axis=1); return o


@njit(cache=True)
def cross(low, band, c, m5, gap):
    """回傳訊號與碰下軌以來的最低價：最後一次碰下軌（含當天）之後第一次站上五日線，且在 gap 天內"""
    n = len(c); s = np.zeros(n, np.bool_); lo = np.full(n, np.nan); k = -999; used = False; m = np.inf
    for i in range(1, n):
        if low[i] <= band[i]:
            if used or i - k > gap: m = np.inf
            k = i; used = False
        m = min(m, low[i])
        if c[i - 1] <= m5[i - 1] and c[i] > m5[i] and not used and i - k <= gap: s[i] = True; lo[i] = m; used = True
    return s, lo


I = json.load(open(SRC + '/index.json')); A = np.fromfile(SRC + '/long.bin').reshape(-1, 7); O = json.load(open(SRC + '/official.json')); od = sorted(O); ot = np.array([TD(d) for d in od])
me = os.environ['MINE'].split(',')
if __name__ == '__main__':
    # 每天前 200 名：前一天為止的 20 日平均成交金額
    V = [];
    for q, x in enumerate(I):
        a = A[x['pos']:x['pos'] + x['n']]
        if len(a) < 80: continue
        v = roll(a[:, 5], 20, np.mean); k = a[1:, 0] >= T0; V.append(pd.DataFrame(dict(q=q, t=a[1:, 0][k].astype(int), v=v[:-1][k])))
    V = pd.concat(V).dropna(); V['rk'] = V.groupby('t').v.rank(ascending=False, method='first'); V = V[V.rk <= 200]; EL = {q: set(g.t) for q, g in V.groupby('q')}; print('股票池股票數', len(EL))
    R = []; step = [0, 0]
    for q, x in enumerate(I):
        mine = x['code'] in me
        if q not in EL and not mine: continue
        a = A[x['pos']:x['pos'] + x['n']]; t = a[:, 0].astype(int); o, h, l, c = a[:, 1:5].T; n = len(c)
        if n < 80: continue
        ko = np.searchsorted(t, ot); pts = [(ot[i], O[od[i]][x['code']] / a[ko[i], 6]) for i in range(len(ot)) if ko[i] < n and t[ko[i]] == ot[i] and O[od[i]].get(x['code'])]
        if pts: pt, pr = np.array([p[0] for p in pts]), np.array([p[1] for p in pts]); step[0] += (np.abs(pr[1:] / pr[:-1] - 1) > .02).sum(); step[1] += len(pr) - 1; nom = a[:, 6] * pr[np.abs(t[:, None] - pt[None]).argmin(1)]
        else: nom = a[:, 6]
        tk = tick(nom) / nom; ch = np.r_[0, c[1:] / c[:-1] - 1]; lim = np.where(t >= TD('2015-06-01'), .111, .081); bad = np.abs(ch) > lim; b25 = np.convolve(bad, np.ones(26))[:n] > 0
        m5, m20 = roll(c, 5, np.mean), roll(c, 20, np.mean); sd = roll(c, 20, np.std); s, lo = cross(l, m20 - 2 * sd, c, m5, 10); up = np.where(t >= TD('2015-06-01'), .095, .065)
        el = np.array([z in EL.get(q, ()) for z in t]); ok = (t >= T0) & ~b25 & (ch < up) & (el | mine) & (np.arange(n) >= 60) & (np.arange(n) < n - 1); i = np.flatnonzero(ok)
        if not len(i): continue
        dead = 0 if not x['dead'] else 2 if a[-1, 6] < 5 else 1
        z = pd.DataFrame(dict(code=x['code'], name=x['name'], t=t[i], sig=s[i], el=el[i], nom=nom[i], gap=(c / m5 - 1)[i], g3=((c / m5 - 1) / (c / m5) * nom)[i], px=c[i]))
        stp = {'不設': np.zeros(len(i)), '3%': c[i] * .97, '低點': np.where(s[i], lo[i] * .9999, 0)}
        for sn, sp in stp.items():
            for hd in (20, 60):
                for tn, tg in TG.items():
                    r, w, d = trade(o, h, l, c, tk, bad, i, sp, tg, hd, False, dead); z[f'{sn}|{hd}|{tn}'] = r; z[f'w{sn}|{hd}|{tn}'] = w; z[f'd{sn}|{hd}|{tn}'] = d
                    if sn == '低點': z.loc[~z.sig, f'{sn}|{hd}|{tn}'] = np.nan
                z[f'{sn}|{hd}|半'] = (z[f'{sn}|{hd}|5'] + z[f'{sn}|{hd}|10']) / 2
        on = np.r_[o[1:], np.nan]; z['ngap'] = ((on - m5) / c * nom)[i]
        for tn, tg in TG.items(): z[f'隔天|不設|20|{tn}'] = trade(o, h, l, c, tk, bad, i, stp['不設'], tg, 20, True, dead)[0]
        z['stopd'] = np.where(s[i], 1 - lo[i] / c[i], np.nan); z['q'] = np.where(z.sig, i, i); R.append(z.astype({k: 'float32' for k in z if '|' in k and k[0] not in 'wd'}))
    Q = pd.concat(R, ignore_index=True); Q['d'] = [dt.date.fromordinal(int(v) + 719163).isoformat() for v in Q.t]; Q.to_pickle(OUT + '/band.pkl'); print('半年間名目比例有變', step, '列', len(Q), '訊號', (Q.sig & Q.el).sum())
