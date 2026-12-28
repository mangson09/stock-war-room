"""資料、訊號、模擬。給 run.py 用。"""
import json, math
import numpy as np
from numba import njit
BUY, SELL = .001425 + .001, .001425 + .003 + .001

@njit(cache=True)
def feats(C, CF):
    D, S = C.shape; E20 = np.full((D, S), np.nan, np.float32); E60 = E20.copy(); R2 = E20.copy(); cnt = np.zeros((D, S), np.int32)
    for s in range(S):
        a = b = np.nan; g = l = 0.; n = 0
        for d in range(D):
            c = CF[d, s]
            if np.isnan(c): continue
            if not np.isnan(C[d, s]): n += 1
            cnt[d, s] = n
            if np.isnan(a): a = b = c
            else:
                a += (c - a) * 2 / 21; b += (c - b) * 2 / 61; x = c - CF[d - 1, s]
                if not np.isnan(C[d, s]): g = (g + max(x, 0.)) / 2; l = (l + max(-x, 0.)) / 2
            E20[d, s] = a; E60[d, s] = b
            if g + l > 0: R2[d, s] = 100 * g / (g + l)
    return E20, E60, R2, cnt

@njit(cache=True)
def run_m(O, CF, up, dn, last, rec, d0, d1, isreb, T, W, mult):
    """月換股：T[k] 是第 k 次換股的目標名單（可重複，每格權重 W）"""
    S = O.shape[1]; bc = BUY * mult; sc = SELL * mult; cash = 1.; sh = np.zeros(S); held = np.zeros(S, np.bool_); L = np.zeros(S, np.int64); n = 0
    pend = np.zeros(S, np.bool_); nav = np.empty(d1 - d0); turn = 0.; tw = np.zeros(S)
    for d in range(d0, d1):
        k = isreb[d]
        for q in range(n):
            j = L[q]
            if rec[j] >= 0 and d >= last[j] + 20 and sh[j] > 0: cash += sh[j] * CF[d, j] * rec[j]; sh[j] = 0
        if k >= 0:
            V = cash
            for q in range(n):
                j = L[q]; V += sh[j] * (O[d, j] if O[d, j] > 0 else CF[d - 1, j])
            for j in T[k]:
                if j >= 0:
                    tw[j] += W
                    if not held[j]: held[j] = True; L[n] = j; n += 1
            need = 0.
            for q in range(n):
                j = L[q]; pend[j] = False; p = O[d, j]
                if not p > 0:
                    pend[j] = tw[j] == 0 and sh[j] > 0; continue
                x = tw[j] * V / p - sh[j]
                if x < 0:
                    if dn[d, j]: pend[j] = tw[j] == 0
                    else: cash -= x * p * (1 - sc); turn -= x * p / V; sh[j] = 0. if tw[j] == 0 else sh[j] + x
                elif not up[d, j]: need += x * p * (1 + bc)
            f = min(1., cash / need) if need > 0 else 0.
            for q in range(n):
                j = L[q]; p = O[d, j]
                if p > 0 and not up[d, j] and tw[j] > 0:
                    x = tw[j] * V / p - sh[j]
                    if x > 0: sh[j] += x * f; cash -= x * f * p * (1 + bc)
                tw[j] = 0
            m = 0
            for q in range(n):
                j = L[q]
                if sh[j] > 0: L[m] = j; m += 1
                else: held[j] = False
            n = m
        else:
            for q in range(n):
                j = L[q]
                if pend[j] and O[d, j] > 0 and not dn[d, j]: cash += sh[j] * O[d, j] * (1 - sc); sh[j] = 0; pend[j] = False
        v = cash
        for q in range(n): v += sh[L[q]] * CF[d, L[q]]
        nav[d - d0] = v
    return nav, turn

@njit(cache=True)
def run_e(O, C, CF, up, dn, last, rec, E20, E60, R2, d0, d1, kd, start, T, gate, pull, ex, N, mult, log, fill=True, lag=0, own=False, top=0, pre=False):
    """抱到轉弱：kd[d] 是當天有效的公布月，start[k] 是該月 D0，T[k] 是依分數排好的名單"""
    bc = BUY * mult; sc = SELL * mult; cash = 1.; P = np.full(N, -1); sh = np.zeros(N); hi = np.zeros(N); e = np.zeros(N, np.int64); sell = np.zeros(N, np.bool_); px = np.zeros(N)
    nav = np.empty(d1 - d0); prev = 1.; nl = 0; done = np.zeros(O.shape[1], np.int64) - 1
    for d in range(d0, d1):
        room = 0
        for q in range(N): room += P[q] < 0                        # 開盤前就空著的位置
        for q in range(N):
            j = P[q]
            if j < 0: continue
            if rec[j] >= 0 and d >= last[j] + 20: r = CF[d, j] * rec[j]; cash += sh[q] * r
            elif sell[q] and O[d, j] > 0 and not dn[d, j]: r = O[d, j] * (1 - sc); cash += sh[q] * r
            else: continue
            if nl < len(log):
                log[nl, 0] = j; log[nl, 1] = e[q]; log[nl, 2] = d; log[nl, 3] = r / (px[q] * (1 + bc)) - 1
            nl += 1
            P[q] = -1; sell[q] = False
        y = d - 1 - lag; k = kd[y] if y >= 0 else -1; free = 0     # lag：名單、大盤、均線都用原本那天，只晚幾天買
        for q in range(N): free += P[q] < 0
        if pre: free = room                                        # 當天開盤才賣出的位置，不在同一個開盤補進
        if k >= 0 and free and gate[y] and y >= d0 - 1 and (pull or y == start[k]):
            rk = 0
            for j in T[k]:
                if j < 0 or free == 0: break
                if own or top:                                 # own：已持有的先跳過，不再占一格；top：只看原順位前幾名
                    if not E20[y, j] > E60[y, j] or np.isnan(C[y, j]): continue
                    rk += 1
                    if top and rk > top: break
                    h = False
                    for q in range(N): h |= P[q] == j
                    if h: continue
                if not fill and done[j] != k and E20[y, j] > E60[y, j] and not np.isnan(C[y, j]) and (up[d, j] or not O[d, j] > 0) and (not pull or R2[y, j] < 25):
                    free -= 1; done[j] = k; continue      # 嚴格版：開盤買不到就空著，不遞補
                if done[j] == k or not O[d, j] > 0 or up[d, j] or not E20[y, j] > E60[y, j] or np.isnan(C[y, j]): continue
                if pull and not R2[y, j] < 25: continue
                h = False
                for q in range(N): h |= P[q] == j
                if h: continue
                a = min(prev / N, cash) / (1 + bc)
                if a < prev / N * .2: break
                for q in range(N):
                    if P[q] < 0: P[q] = j; sh[q] = a / O[d, j]; px[q] = O[d, j]; e[q] = d; hi[q] = 0; sell[q] = False; break
                cash -= a * (1 + bc); free -= 1; done[j] = k
        v = cash
        for q in range(N):
            j = P[q]
            if j < 0: continue
            c = CF[d, j]; v += sh[q] * c; hi[q] = max(hi[q], c); a = d - e[q] + 1
            if ex == 0: sell[q] |= E20[d, j] < E60[d, j] or a >= 250
            elif ex == 1: sell[q] |= c < hi[q] * .85 or a >= 250
            else: sell[q] |= a >= 20
        nav[d - d0] = prev = v
    return nav, nl

class Data:
    def __init__(s, panel, dead):
        z = np.load(panel); s.codes = list(z['codes']); s.names = list(z['names']); s.cal = list(z['cal']); s.O = z['O']; s.C = z['C']; s.tr = z['tr']; s.rec = z['rec'].astype(np.int64)
        D, S = s.C.shape; tr = ~np.isnan(s.C); ix = np.where(tr, np.arange(D)[:, None], -1); ix = np.maximum.accumulate(ix, 0)
        s.CF = np.where(ix >= 0, s.C[np.maximum(ix, 0), np.arange(S)], np.nan); raw = np.where(ix >= 0, z['R'][np.maximum(ix, 0), np.arange(S)], np.nan)
        s.last = np.array([np.where(tr[:, j])[0][-1] for j in range(S)]); L = np.array([.095 if d >= '2015-06-01' else .065 for d in s.cal])[:, None]
        s.up = z['G'] >= L; s.dn = z['G'] <= -L
        s.E20, s.E60, s.R2, cnt = feats(s.C, s.CF)
        cv = np.vstack([np.zeros((1, S)), np.cumsum(z['V'], 0)])
        ma = lambda n: np.array([s.tr[max(0, i - n + 1):i + 1].mean() if i >= n - 1 else np.inf for i in range(D)])
        s.gate = [np.ones(D, bool), s.tr > ma(60), s.tr > ma(200)]
        # 月營收，下市公司用 FinMind 補
        months = list(z['months']); cur = z['cur']; ly = z['ly']; fm = json.load(open(dead))['out']; mi = {m: i for i, m in enumerate(months)}; s.filled = 0; s.chk = []
        for c, r in fm.items():
            if c not in s.codes: continue
            j = s.codes.index(c); v = {f'{y}-{m:02d}': x / 1000 for y, m, x in r}
            for m, x in v.items():
                i = mi.get(m)
                if i is None: continue
                p = v.get(f'{int(m[:4]) - 1}{m[4:]}')
                if not np.isnan(cur[i, j]):
                    if cur[i, j] > 0: s.chk.append((c, m, x / cur[i, j]))
                elif p is not None: cur[i, j] = x; ly[i, j] = p; s.filled += 1
        s.months = months; s.cur = cur; s.ly = ly
        with np.errstate(all='ignore'):
            def zs(a, b, w=24, need=18):
                g = np.log(np.where((a > 0) & (b > 0), a / b, np.nan)); Z = np.full(g.shape, np.nan)
                for i in range(w, len(g)):
                    h = g[i - w:i]; n = (~np.isnan(h)).sum(0); m = np.nanmean(h, 0); sd = np.maximum(np.nanstd(h, 0, ddof=1), .05); Z[i] = np.where(n >= need * w / 24, (g[i] - m) / sd, np.nan)
                return g, Z
            import warnings; warnings.simplefilter('ignore')
            a = cur.copy(); b = ly.copy(); feb = [i for i, m in enumerate(months) if m.endswith('-02')]
            for i in feb: a[i] += cur[i - 1]; b[i] += ly[i - 1]
            s.zs = lambda w: zs(a, b, w, 18)
            g, Z = s.zs(24); s.g, s.Z = g, Z
            c3 = np.full_like(cur, np.nan); l3 = c3.copy()
            for i in range(2, len(cur)): c3[i] = cur[i - 2:i + 1].sum(0); l3[i] = ly[i - 2:i + 1].sum(0)
            g3, Z3 = zs(c3, l3)
            hi = np.zeros(cur.shape, bool)
            for i in range(24, len(cur)):
                h = cur[max(0, i - 36):i]; hi[i] = (cur[i] >= np.nanmax(h, 0)) & ((~np.isnan(h)).sum(0) >= 24)
            Zp = np.vstack([np.full((1, S), np.nan), Z[:-1]]); N = np.nan
            s.sig = [np.where((Z >= 1) & (g > 0), Z, N), np.where((Z3 >= 1) & (g3 > 0) & (g > 0), Z3, N), np.where(hi & (g > 0), Z, N), np.where((Z >= 1) & (Zp >= 1) & (g > 0), (Z + Zp) / 2, N)]
            # 每個公布月的 D0 與股票池
            s.D0 = []; s.pool = []; s.filt = []
            for i, m in enumerate(months):
                y, mm = int(m[:4]), int(m[5:]); y, mm = (y + 1, 1) if mm == 12 else (y, mm + 1); key = f'{y}-{mm:02d}-10'
                d = next((k for k, c in enumerate(s.cal) if c >= key), None) if key >= s.cal[70] else None
                s.D0.append(-1 if d is None or d + 1 >= D else d)
                if s.D0[-1] < 0: s.pool.append(None); s.filt.append(None); continue
                v = (cv[d + 1] - cv[d - 19]) / 20; ok = (raw[d] >= 10) & (cnt[d] >= 60) & tr[d]
                A = ok & (v >= 2e7); t = np.sort(v[ok])[-200:][0]; B = ok & (v >= t); Q = ok & (v >= 5e7)
                r60 = s.CF[d] / s.CF[d - 60] - 1; r20 = s.CF[d] / s.CF[d - 20] - 1; vol = np.nanstd(np.diff(np.log(s.CF[d - 60:d + 1]), axis=0), 0)
                lv = [vol <= np.nanmedian(vol[X]) for X in (A, B, Q)]
                s.pool.append([A, B, Q]); base = np.ones(S, bool)
                s.filt.append([base, (s.E20[d] > s.E60[d]) & (s.CF[d] > s.E60[d]), r60 > s.tr[d] / s.tr[d - 60] - 1, r20 < .10, lv])
    def span(s, a, b):
        """公布月的索引：D0 落在 [a, b)"""
        return [i for i, d in enumerate(s.D0) if d >= 0 and a <= s.cal[d] < b]
    def ok(s, i, pl, fl):
        f = s.filt[i][fl]; return s.pool[i][pl] & (f[pl] if fl == 4 else f)
    def picks(s, ks, c, score=None, rng=None, lag=0):
        """每月名單。rng 有值時：同月同檔數、同條件但隨機"""
        out = []; prev = set()
        for i in ks:
            d = s.D0[i] + 1 + lag; z = (s.sig[c['sig']] if score is None else score)[i]; ok = s.ok(i, c['pool'], c['filt'])
            if not s.gate[c['mkt']][s.D0[i]]: out.append([]); prev = set(); continue
            can = ok & (~s.up[d] & (s.O[d] > 0) | np.isin(np.arange(len(ok)), list(prev))); w = np.where(can & ~np.isnan(z))[0]; w = w[np.argsort(-z[w], kind='stable')][:c['n']]
            if rng is not None: u = np.where(can)[0]; w = rng.choice(u, min(len(w), len(u)), replace=False)
            out.append(list(w)); prev = set(w)
        return out
    def end(s, ks):
        i = ks[-1] + 1; return s.D0[i] + 1 if i < len(s.D0) and s.D0[i] >= 0 else len(s.cal)
    def sim_m(s, ks, c, mult=1., lag=0, **kw):
        P = s.picks(ks, c, lag=lag, **kw); H, N = c['hold'], c['n']; T = np.full((len(ks), N * H), -1)
        for k in range(len(ks)):
            x = [j for h in range(H) if k - h >= 0 for j in P[k - h]]; T[k, :len(x)] = x
        d0 = s.D0[ks[0]]; d1 = s.end(ks); R = np.full(len(s.cal), -1)
        for k, i in enumerate(ks): R[s.D0[i] + 1 + lag] = k
        nav, t = run_m(s.O, s.CF, s.up, s.dn, s.last, s.rec, d0, d1, R, T, 1 / (N * H), mult); s.lastP = P; return nav, t
    def sim_e(s, ks, c, mult=1., rng=None, log=None, fill=True, lag=0, own=False, top=0, pre=False):
        S = len(s.codes); L = []
        for i in ks:
            ok = s.ok(i, c['pool'], 0); z = s.sig[c['sig']][i]; w = np.where(ok & ~np.isnan(z))[0]; w = w[np.argsort(-z[w], kind='stable')]
            if rng is not None: w = rng.permutation(np.where(ok)[0])[:len(w)] if c.get('match', True) else rng.permutation(np.where(ok)[0])
            L.append(w)
        T = np.full((len(ks), max(map(len, L)) + 1), -1)
        for k, w in enumerate(L): T[k, :len(w)] = w
        st = np.array([s.D0[i] for i in ks]); kd = np.full(len(s.cal), -1)
        for k, d in enumerate(st): kd[d:d + 20] = k
        d0 = st[0]; d1 = s.end(ks); G = np.zeros((0 if log is None else log, 4))
        nav, nl = run_e(s.O, s.C, s.CF, s.up, s.dn, s.last, s.rec, s.E20, s.E60, s.R2, d0, d1, kd, st, T, s.gate[c['mkt']], c['pull'], c['ex'], 10, mult, G, fill, lag, own, top, pre); s.log = G[:min(nl, len(G))]; return nav, 0.
    def sim(s, ks, c, **kw): return s.sim_m(ks, c, **kw) if c['type'] == 'm' else s.sim_e(ks, c, **kw)
    def monthly(s, ks, nav):
        d0 = s.D0[ks[0]]; p = np.array([s.D0[i] for i in ks] + [s.end(ks) - 1]); p = np.unique(p); return nav[p[1:] - d0] / nav[p[:-1] - d0] - 1, s.tr[p[1:]] / s.tr[p[:-1]] - 1

def stats(r, m, nav, days):
    x = m - m.mean(); b = (x * r).sum() / (x * x).sum(); a = r.mean() - b * m.mean(); e = r - a - b * m; se = math.sqrt((e @ e) / (len(r) - 2) * (1 / len(r) + m.mean() ** 2 / (x @ x))); y = days / 245
    w = r.std() / m.std(); ann = lambda q: np.prod(1 + q) ** (1 / y) - 1
    pk = np.maximum.accumulate(np.r_[1, nav]); dd = (np.r_[1, nav] / pk - 1).min()
    return dict(ann=nav[-1] ** (1 / y) - 1, dd=dd, vol=r.std() * 12 ** .5, beta=b, alpha=a * 12, t=a / se if se > 0 else 0, same=ann(w * m), w=w, mkt=ann(m), p5=(r >= .05).mean(), worst=r.min(), up=r[m > 0].mean(), down=r[m <= 0].mean())
