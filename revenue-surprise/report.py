"""第七節 11 項驗收數字。定義在看結果之前寫好。"""
import numpy as np
from engine import *

def spells(D, ks, P):
    """月換股版：連續留在名單上的期間算一筆。報酬＝進場開盤到出場開盤，扣來回成本"""
    o = []; op = {}; e_last = D.end(ks) - 1
    def close(j, d0, d1):
        L = D.last[j]; dead = D.rec[j] >= 0 and L < d1
        while d1 < e_last and not dead and (not D.O[d1, j] > 0 or D.dn[d1, j]): d1 += 1
        p = D.CF[L, j] * D.rec[j] if dead else (D.O[d1, j] * (1 - SELL) if D.O[d1, j] > 0 else D.CF[d1, j] * (1 - SELL))
        o.append((j, d0, min(d1, L) if dead else d1, p / D.O[d0, j] / (1 + BUY) - 1))
    for k, i in enumerate(ks):
        d = D.D0[i] + 1
        for j in [x for x in op if x not in P[k]]: close(j, op.pop(j), d)
        for j in P[k]: op.setdefault(j, d)
    for j, d in op.items(): close(j, d, e_last)
    return np.array(sorted(o, key=lambda x: (x[2], x[1])), float)

def trades(D, ks, c):
    if c['type'] == 'e': D.sim_e(ks, c, log=20000); return D.log.copy()
    P = D.picks(ks, c); return spells(D, ks, P)     # 抱 3 個月時，每批各自到期，這裡以名單連續期間近似

def drawdown(D, d0, nav):
    v = np.r_[1, nav]; pk = np.maximum.accumulate(v); dd = v / pk - 1; b = int(dd.argmin()); a = int(v[:b + 1].argmax()); r = next((k for k in range(b, len(v)) if v[k] >= v[a]), None); cal = lambda k: D.cal[min(d0 + max(k - 1, 0), len(D.cal) - 1)]
    gain = v[a] - 1; under = m = 0
    for k in range(len(v)): under = under + 1 if v[k] < pk[k] else 0; m = max(m, under)
    return dict(dd=float(dd.min()), peak=cal(a), trough=cal(b), recover=cal(r) if r else '還沒', days_fall=b - a, days_back=(r - b) if r else None, giveback=float((v[a] - v[b]) / gain) if gain > .02 else None, longest_underwater=m)

def regimes(D, ks, r, B):
    """月初（D0）時的大盤狀態：多＝指數在 200 日線上且均線比 20 天前高；空＝相反；其他＝盤整"""
    t = D.tr; lab = []
    for i in ks[:len(r)]:
        d = D.D0[i]; a = t[d - 199:d + 1].mean(); b = t[d - 219:d - 19].mean(); lab.append('多頭' if t[d] > a and a > b else '空頭' if t[d] < a and a < b else '盤整')
    lab = np.array(lab); return {k: dict(n=int((lab == k).sum()), mine=float(r[lab == k].mean()), mkt=float(B[lab == k].mean())) for k in ('多頭', '空頭', '盤整') if (lab == k).any()}

def pool_avg(D, ks, pl):
    p = [D.D0[i] for i in ks] + [D.end(ks) - 1]; return np.array([np.nanmean(D.CF[p[k + 1]][D.pool[i][pl]] / D.CF[p[k]][D.pool[i][pl]]) - 1 if p[k + 1] > p[k] else 0 for k, i in enumerate(ks)])

def full(D, ks, c):
    nav, _ = D.sim(ks, c); r, m = D.monthly(ks, nav); s = stats(r, m, nav, len(nav)); d0 = D.D0[ks[0]]; T = trades(D, ks, c); x = T[:, 3]; w, l = x[x > 0], x[x <= 0]
    run = best = 0
    for q in x: run = run + 1 if q <= 0 else 0; best = max(best, run)
    n2, _ = D.sim(ks, c, mult=2.); r2, _ = D.monthly(ks, n2); s2 = stats(r2, m, n2, len(n2)); pa = pool_avg(D, ks, c['pool'])[:len(r)]
    days = (T[:, 2] - T[:, 1]); N = c.get('n', 10); expo = min(1., days.sum() / (N * len(nav)))
    k = np.array([D.cal[D.D0[i]][:4] for i in ks]); yr = {}
    for y in np.unique(k): z = k[:len(r)] == y; yr[str(y)] = (float(np.prod(1 + r[z]) - 1), float(np.prod(1 + m[z]) - 1))
    out = dict(stats={a: float(b) for a, b in s.items()}, trades=len(x), win=float((x > 0).mean()), avgw=float(w.mean()), avgl=float(l.mean()), payoff=float(-w.mean() / l.mean()), exp=float(x.mean()), median=float(np.median(x)), pf=float(-w.sum() / l.sum()), streak=best, hold=float(np.mean(days)), maxhold=int(days.max()), exposure=float(expo),
               dd=drawdown(D, d0, nav), double=dict(ann=float(s2['ann']), same=float(s2['same'])), regimes=regimes(D, ks, r, m), years=yr,
               up_vs_pool=(float(r[m > 0].mean()), float(pa[m > 0].mean() * expo)), down_vs_pool=(float(r[m <= 0].mean()), float(pa[m <= 0].mean() * expo)), p5=int((r >= .05).sum()), p10=int((r >= .10).sum()), months=len(r), mkt_p5=int((m >= .05).sum()))
    lo, hi = 0., 1.                              # 每月調整到固定比例，把最大回落壓到 10%
    g = np.r_[nav[0], nav[1:] / nav[:-1]] - 1
    f = lambda q: (np.cumprod(1 + q * g) / np.maximum.accumulate(np.cumprod(1 + q * g)) - 1).min()
    for _ in range(40):
        q = (lo + hi) / 2; lo, hi = (q, hi) if f(q) > -.10 else (lo, q)
    out['cap10'] = dict(weight=lo, ann=float(np.prod(1 + lo * g) ** (245 / len(g)) - 1), p5=int((lo * r >= .05).sum()))
    gm = D.tr[d0:d0 + len(nav)]; gm = np.r_[0, gm[1:] / gm[:-1] - 1]; lo, hi = 0., 1.
    fm = lambda q: (np.cumprod(1 + q * gm) / np.maximum.accumulate(np.cumprod(1 + q * gm)) - 1).min()
    for _ in range(40):
        q = (lo + hi) / 2; lo, hi = (q, hi) if fm(q) > -.10 else (lo, q)
    out['mkt10'] = dict(weight=lo, ann=float(np.prod(1 + lo * gm) ** (245 / len(gm)) - 1), full_dd=float(fm(1.)))
    order = np.argsort(-x); nm = lambda q: dict(code=D.codes[int(T[q, 0])], name=str(D.names[int(T[q, 0])]), buy=D.cal[int(T[q, 1])], sell=D.cal[int(T[q, 2])], ret=float(x[q]))
    out['best'] = [nm(q) for q in order[:5]]; out['worst'] = [nm(q) for q in order[-5:]]; out['top5share'] = float(np.sort(x)[-5:].sum() / x.sum()) if x.sum() > 0 else None
    return out, r, m
