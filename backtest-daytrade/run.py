"""小時 RSI<30＋15 分轉強當沖回測（規則見 規則凍結.md）。
用法：python3 run.py <prep.pkl> <twii.json> <radar/output/backtest.json> <輸出資料夾> [count|wide|mine|mkt|sells|div]
count：只數訊號，不看損益。wide：第二輪，停損設寬。"""
import sys, os, json, pickle, warnings
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd
from numba import njit
A_ = sys.argv[1:]; sys.argv = ['x', '', '', '']
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../backtest-bounce'))
from prep import tt, tick, roll
warnings.simplefilter('ignore')
PK, TW, RAD, OUT = A_[:4]; os.makedirs(OUT, exist_ok=True)
FEE, TAX_D, TAX_N = .001425, .0015, .003
START, HALF = '2023-09-01', '2025-05-01'
X = pickle.load(open(PK, 'rb'))
T = pd.DataFrame(json.load(open(TW)), columns=['d', 'o', 'h', 'l', 'c']).set_index('d')
T['tt'] = tt(*(T[k].values.astype(float) for k in 'hlc'))[0]; T['ma60'] = T.c.rolling(60).mean(); PT = T.shift(1)
rad = pd.Series({r['d']: r['l'] for r in json.load(open(RAD))['rows']})
lab = {d: rad.get(p) for d, p in zip(T.index[1:], T.index[:-1])}   # 前一交易日收盤後＋當晚美股，開盤前就知道


@njit(cache=True)
def rma_rsi(c, n):
    o = np.full(len(c), np.nan); u = d = 0.
    for i in range(1, len(c)):
        x = c[i] - c[i - 1]; a = max(x, 0.); b = max(-x, 0.)
        if i <= n:
            u += a / n; d += b / n
            if i < n: continue
        else: u = (u * (n - 1) + a) / n; d = (d * (n - 1) + b) / n
        o[i] = 100. if d == 0 else 100 - 100 / (1 + u / d)
    return o


@njit(cache=True)
def ema(x, n):
    o = np.full(len(x), np.nan); a = 2 / (n + 1); p = np.nan
    for i in range(len(x)):
        if np.isnan(x[i]): continue
        p = x[i] if np.isnan(p) else p + a * (x[i] - p); o[i] = p
    return o


@njit(cache=True)
def dayhigh(h, first, last):
    o = np.empty(len(h))
    for d in range(len(first)):
        m = 0.
        for j in range(first[d], last[d] + 1): m = max(m, h[j]); o[j] = m
    return o


def prepare(c):
    x = X[c]; di = x['di']; F = x['F'][di]; D = x['D']; H, L, C = x['H'], x['L'], x['C']; he = np.flatnonzero(x['hour_end'])
    k = np.searchsorted(he, np.arange(len(C)), 'right') - 1
    x['rsi'] = {}
    for n in (7, 9, 14):
        r = rma_rsi(C[he], n); m5 = roll(np.nan_to_num(r, nan=99.), 5, np.min)
        x['rsi'][n] = (np.where(k >= 0, r[k], np.nan), np.where(k >= 0, m5[k], np.nan))
    f, l = x['first'], x['last']; dh = np.maximum.reduceat(H, f); dl = np.minimum.reduceat(L, f); pc = np.r_[np.nan, C[l][:-1]]
    x['pc'] = pc; rng = (dh - dl) / pc; rng[0] = np.nan; v = np.full(len(rng), np.nan)
    if len(rng) > 61: v[61:] = roll(rng[1:], 60, np.mean)[59:-1]
    x['vol'] = v; x['rngY'] = np.where(pc > 0, v * pc / x['F'], np.nan)
    ma10 = roll(C, 10, np.mean); O = x['O']; p = lambda a: np.r_[np.nan, a[:-1]]
    def wr(n, e):
        hh, ll = roll(H, n, np.max), roll(L, n, np.min); return ema(np.where(hh > ll, 100 * (C - hh) / (hh - ll), np.nan), e)
    os_ = (wr(21, 7) <= -80) & (wr(112, 3) <= -80)
    x['turn'] = {'T1': np.r_[False, (x['t15'][1:] == 1) & (x['t15'][:-1] == -1)], 'T2': (C > O) & (C > p(H)), 'T3': (C > ma10) & (p(C) <= p(ma10)), 'T4': np.r_[False, os_[:-1] & ~os_[1:]]}
    R = np.vstack([D[q][di] for q in ('ma20', 'ma60', 'hi10c', 'hi20', 'hi60')] + [x['up60'], np.r_[np.nan, dh[:-1]][di], dayhigh(H, f, l)])
    x['res'] = np.nanmin(np.where(R > C, R, np.inf), 0)
    x['room'] = (x['res'] - C) / F
    x['res2'] = np.nanmin(np.where(R >= C * 1.02, R, np.inf), 0) / F   # 上方 2% 以上最近的壓力，真實股價
    for q in 'OHLC': x['r' + q] = np.round(x[q] / F, 2)
    x['tk'] = tick(x['rC']); x['rpc'] = np.round(pc / x['F'], 2)[di]


with ThreadPoolExecutor(4) as p: list(p.map(prepare, X))
# 每天股票池（成交金額前 200）內的波動排名
V = pd.concat([pd.DataFrame(dict(d=x['iso'], c=c, v=np.where(x['D']['elig'], x['vol'], np.nan))) for c, x in X.items()]).dropna()
V['rk'] = V.groupby('d').v.rank(ascending=False, method='first')
for c, g in V.groupby('c'): X[c]['vrk'] = pd.Series(g.rk.values, g.d.values).reindex(X[c]['iso']).fillna(999).values
for x in X.values(): x.setdefault('vrk', np.full(len(x['iso']), 999.))


@njit(cache=True)
def sim(o, h, l, c, di, last, rpc, idx, sl, tp, pctm, slip, best, hold):
    """逐筆模擬。why：1 停利 2 停損 3 收盤 4 跌停留倉"""
    n = len(idx); ep = np.zeros(n); xp = np.zeros(n); why = np.zeros(n, np.int8); xi = np.full(n, -1, np.int64)
    def tk(p): return .01 if p < 10 else .05 if p < 50 else .1 if p < 100 else .5 if p < 500 else 1. if p < 1000 else 5.
    for q in range(n):
        i = idx[q] + 1
        if i >= len(c) or di[i] != di[idx[q]] or o[i] >= rpc[i] * 1.095: continue
        b = o[i]; e = b + slip * tk(b); s = b * (1 - sl[q]) if pctm else b - sl[q]; g = b * (1 + tp[q]) if pctm else b + tp[q]  # 停損停利從開盤成交價算，滑價另外當成本
        s = np.floor(s / tk(s) + 1e-6) * tk(s) if s > 0 else -1.; g = np.ceil(g / tk(g) - 1e-6) * tk(g)
        ep[q] = e; j = i; pend = False
        while True:
            lock = h[j] == l[j] and c[j] <= rpc[j] * .905; nl = j == last[di[j]]
            if pend and not lock: xp[q] = o[j] - slip * tk(o[j]); why[q] = 4; xi[q] = j; break
            hs = l[j] <= s and not lock; ht = h[j] > g
            if hs and not (best and ht and o[j] > s): xp[q] = min(o[j], s) - slip * tk(s); why[q] = 2; xi[q] = j; break
            if ht: xp[q] = max(o[j], g); why[q] = 1; xi[q] = j; break
            if nl and di[j] - di[i] >= hold:
                if lock: pend = True
                else: xp[q] = c[j]; why[q] = 3; xi[q] = j; break
            if j == len(c) - 1: xp[q] = c[j]; why[q] = 3; xi[q] = j; break
            j += 1
    return ep, xp, why, xi


def one(c, turn='T1', lit=True, n=14, th=30, top=50, room=10, sl=2.5, tp=10., pctm=False, slip=1, best=False, hold=0, all_=False, rsi=True, fee=FEE, band=None):
    x = X[c]; di = x['di']; iso = np.array(x['iso'])
    m = (x['vrk'][di] <= top) & (iso[di] >= START) & (x['slot'] <= 13) & (x['room'] >= room)
    if band: m &= (x['rC'] >= band[0]) & (x['rC'] < band[1])
    if rsi: m &= x['rsi'][n][0 if lit else 1] < th
    if not all_: m &= x['turn'][turn]
    i = np.flatnonzero(m)
    if not len(i): return None
    nx = x['rO'][np.minimum(i + 1, len(di) - 1)]; sv = sl(nx, x['rngY'][di[i]]) if callable(sl) else np.full(len(i), float(sl)); tv = tp(nx, x['res2'][i]) if callable(tp) else np.full(len(i), float(tp))
    ep, xp, why, xi = sim(x['rO'], x['rH'], x['rL'], x['rC'], di, x['last'], x['rpc'], i, sv, tv, pctm, slip, best, hold)
    k = xi >= 0; i, ep, xp, why, xi = i[k], ep[k], xp[k], why[k], xi[k]
    if not len(i): return None
    if not all_: _, u = np.unique(di[i], return_index=True); i, ep, xp, why, xi = i[u], ep[u], xp[u], why[u], xi[u]
    adj = x['F'][di[xi]] / x['F'][di[i]]; tax = np.where(di[xi] == di[i], TAX_D, TAX_N)
    r = xp * adj * (1 - fee - tax) / (ep * (1 + fee)) - 1
    return pd.DataFrame(dict(code=c, i=i, d=iso[di[i]], es=x['slot'][i] + 1, xs=x['slot'][xi], xd=iso[di[xi]], ep=ep, xp=xp, why=why, r=r, g=xp * adj / ep - 1, yuan=r * ep * (1 + fee), room=x['room'][i], vrk=x['vrk'][di[i]], rngY=x['rngY'][di[i]], unreach=ep + 10 > x['rpc'][i] * 1.1))


def go(**k):
    with ThreadPoolExecutor(4) as p: z = [y for y in p.map(lambda c: one(c, **k), X) if y is not None]
    return pd.concat(z, ignore_index=True)


def st(q):
    if not len(q): return dict(n=0)
    r = q.r.values; w = r > 0
    return dict(n=len(q), win=w.mean(), avg=r.mean(), med=np.median(r), aw=r[w].mean() if w.any() else 0, al=r[~w].mean() if (~w).any() else 0, pf=r[w].sum() / max(1e-9, -r[~w].sum()), gross=q.g.mean(), yuan=q.yuan.mean(), tp=(q.why == 1).mean(), sl=(q.why == 2).mean(), cl=(q.why >= 3).mean(), h1=q.r[q.d < HALF].mean(), h2=q.r[q.d >= HALF].mean(), px=q.ep.median())


cal = [d for d in T.index if START <= d <= '2026-12-21']


def port(q, slots=5):
    """當沖帳戶：每檔 1/slots，賣掉後同一天可再用。"""
    byd = dict(tuple(q.sort_values(['es', 'vrk']).groupby('d'))); eq = 1.; E = []; n = 0
    for d in cal:
        if d in byd:
            op = []; pl = 0.
            for t in byd[d].itertuples():
                op = [z for z in op if z >= t.es]
                if len(op) < slots: op.append(t.xs if t.xd == d else 99); pl += t.r / slots; n += 1
            eq *= 1 + pl
        E.append(eq)
    e = pd.Series(E, index=cal); m = e.groupby(e.index.str[:7]).last(); m = m / m.shift(1).fillna(1) - 1
    return dict(trades=n, total=e.iloc[-1] - 1, dd=(e / e.cummax().clip(lower=1) - 1).min(), mavg=m.mean(), mmed=m.median(), mpos=(m > 0).mean(), m5=int((m >= .05).sum()), months=len(m), mworst=m.min(), mbest=m.max()), m


def flip(x, j, ep, a):
    """抱到 15 分 Target Trend 翻空，下一根開盤賣；還沒翻空就用最後收盤。回傳報酬、抱幾天。"""
    k = np.flatnonzero(x['t15'][j:] == -1); m = j + k[0] + 1 if len(k) else len(x['di']); m, p = (m, x['rO'][m] - x['tk'][m]) if m < len(x['di']) else (len(x['di']) - 1, x['rC'][-1]); d = x['di'][m] - x['di'][j]
    return p * a[m] * (1 - FEE - (TAX_N if d else TAX_D)) / (ep * (1 + FEE)) - 1, d


def mine():
    """第三輪：指定股票（<prep.pkl> 只放這些股票）最近 20 個交易日，和更早的每一段 20 天比。"""
    D = sorted({d for x in X.values() for d in x['iso'] if d >= START}); win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}; di_ = {d: i for i, d in enumerate(D)}
    P5 = lambda o, r: o * .05; ex = {f'{a}{b}': dict(sl=s, hold=h) for b, h in (('當日', 0), ('抱3天', 3), ('抱5天', 5)) for a, s in (('2.5元', 2.5), ('5%', P5), ('不停損', 1e5))}
    out = []
    for vn, k in (('只看轉強', dict(rsi=False, room=-1)), ('只看轉強、有10元空間', dict(rsi=False, room=10)), ('原版', dict(lit=True, room=10)), ('不要求空間', dict(lit=True, room=-1)), ('一天內<30', dict(lit=False, room=10)), ('一天內<30、不要求空間', dict(lit=False, room=-1))):
        for t in ('T1', 'T2', 'T3', 'T4'):
            Q = {n: go(turn=t, top=1e9, **k, **e) for n, e in ex.items()} if any(one(c, turn=t, top=1e9, **k) is not None for c in X) else {}
            if not Q: continue
            q = Q['2.5元當日'][['code', 'i', 'd', 'es', 'ep', 'room']].copy(); q.insert(0, 'v', vn); q.insert(1, 't', t)
            for n in ex: q[n] = Q[n].r.values
            up = []
            for r in q.itertuples():
                x = X[r.code]; j = r.i + 1; d = x['di'][j]; a = x['F'][x['di']] / x['F'][d]; h = x['rH'] * a; o = x['rO'][j]; l = x['last']; e = lambda n: l[min(d + n, len(l) - 1)] + 1
                up.append((h[j:e(0)].max() / o - 1, h[j:e(3)].max() / o - 1, h[j:e(5)].max() / o - 1, x['rL'][j:e(0)].min() / o - 1, x['rC'][e(0) - 1] / o - 1, x['rsi'][14][0][r.i], *[x['rC'][e(n) - 1] * a[e(n) - 1] * (1 - FEE - TAX_N) / (r.ep * (1 + FEE)) - 1 for n in (3, 5)], *flip(x, j, r.ep, a), o))
            q[['up0', 'up3', 'up5', 'dn0', 'cl0', 'rsi', 'c3', 'c5', 'fr', 'fdays', 'px']] = up; q['win'] = q.d.map(win); q['left'] = q.d.map(lambda d: len(D) - 1 - di_[d]); out.append(q)
    o = pd.concat(out, ignore_index=True); o.to_csv(OUT + '/mine.csv', index=False)
    print('最近 20 天', D[-20], D[-1]); w = o[o.win == 0]
    for v, g in w[w.v.isin(['原版', '一天內<30、不要求空間'])].groupby('v', sort=False): print('\n', v); print(g.drop(columns=['v', 'i', 'win']).sort_values(['d', 'es']).round(3).to_string())
    for (v, t), g in o.groupby(['v', 't'], sort=False):
        a = g[g.win == 0]; print(f'\n{v} {t} 最近 {len(a)} 筆、之前 {len(g) - len(a)} 筆')
        z = pd.DataFrame({'最近': a[[*ex, 'up0', 'up3', 'up5']].mean(), '最近勝率': (a[[*ex]] > 0).mean(), '之前': g[g.win > 0][[*ex, 'up0', 'up3', 'up5']].mean(), '之前勝率': (g[g.win > 0][[*ex]] > 0).mean()}); m = g[g.win > 0].groupby('win')[list(ex)].mean(); m = m[g[g.win > 0].groupby('win').size() >= 1]
        z['之前有訊號的段數'] = len(m); z['賺的段數'] = (m > 0).sum(); print(z.round(4).to_string())


def mkt():
    """第四輪：大盤也轉強才買。環境變數 MINE＝使用者股票代號（逗號分隔），不寫在程式裡。"""
    R = []
    for c, x in X.items():
        di = x['di']; p = np.r_[np.nan, x['C'][:-1]]; k = x['D']['elig'][di] & (p > 0)
        R.append(pd.DataFrame(dict(d=x['day'][di][k], s=x['slot'][k], o=(x['O'] / p)[k], c=(x['C'] / p)[k], up=(x['C'] > x['pc'][di])[k])))
    I = pd.concat(R).groupby(['d', 's']).agg(o=('o', 'mean'), c=('c', 'mean'), up=('up', 'mean'), n=('up', 'size')).reset_index()
    lv = I.c.cumprod().values; o = np.r_[1, lv[:-1]] * I.o.values; h, l = np.maximum(o, lv), np.minimum(o, lv); I['t15'] = tt(h, l, lv)[0]
    hk = (I.d * 10 + I.s // 4).values; hs = np.flatnonzero(np.r_[True, hk[1:] != hk[:-1]]); he = np.r_[hs[1:], len(hk)] - 1; t60 = tt(np.maximum.reduceat(h, hs), np.minimum.reduceat(l, hs), lv[he])[0]
    k = np.searchsorted(he, np.arange(len(hk)), 'right') - 1; I['t60'] = np.where(k >= 0, t60[k], 0)
    import datetime as dt
    I['d'] = [dt.date.fromordinal(int(v) + 719163).isoformat() for v in I.d]; I.to_csv(OUT + '/index15.csv', index=False); M = I.set_index(['d', 's'])
    ma20 = T.c.rolling(20).mean().shift(1); D = [d for d in sorted(set(I.d)) if d >= START]; win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}
    P5 = lambda o, r: o * .05; ex = {'原版當日': dict(sl=2.5, hold=0), '5%抱3天': dict(sl=P5, hold=3), '5%抱5天': dict(sl=P5, hold=5)}; me = set(os.environ['MINE'].split(',')); S = {}
    for n in ('mine', 'top200'):
        Q = {}
        for e, kw in ex.items():
            z = [one(c, turn='T1', rsi=False, room=-1, top=1e9 if n == 'mine' else 200, **kw) for c in X if n == 'top200' or c in me]; Q[e] = pd.concat([v for v in z if v is not None], ignore_index=True)
        q = Q['原版當日'][['code', 'i', 'd', 'es', 'ep']].copy()
        for e in ex: q[e] = Q[e].r.values
        up = []
        for r in q.itertuples():
            x = X[r.code]; j = r.i + 1; d = x['di'][j]; a = x['F'][x['di']] / x['F'][d]; L = x['last']; e = lambda n: L[min(d + n, len(L) - 1)]
            up.append((*[x['rC'][e(n)] * a[e(n)] * (1 - FEE - TAX_N) / (r.ep * (1 + FEE)) - 1 for n in (3, 5)], flip(x, j, r.ep, a)[0]))
        q[['抱3天', '抱5天', '抱到翻空']] = up; m = M.reindex(pd.MultiIndex.from_arrays([q.d, q.es - 1])).reset_index(drop=True)
        q['M1'] = m.t15 == 1; q['M2'] = m.t60 == 1; q['M3'] = q.M1 & q.M2; q['M4'] = m.up >= .6; q['M5'] = q.d.map(PT.tt) == 1; q['M6'] = q.d.map(PT.c) > q.d.map(ma20); q['M7'] = q.d.map(lab).isin(['green', 'yellow']); q['win'] = q.d.map(win); S[n] = q; q.to_csv(f'{OUT}/mkt_{n}.csv', index=False)
    E = [*ex, '抱3天', '抱5天', '抱到翻空']; out = []
    for n, q in S.items():
        for c in ('全部', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', '非M7'):
            z = q if c == '全部' else q[~q.M7 & q.d.map(lab).notna()] if c == '非M7' else q[q[c]]
            for pn, g in (('最近20天', z[z.win == 0]), ('更早', z[z.win > 0])):
                w = g.groupby('win')[E].mean()
                for e in E: out.append(dict(樣本=n, 條件=c, 期間=pn, 賣法=e, n=len(g), 勝率=(g[e] > 0).mean(), 平均=g[e].mean(), 前半=g[e][g.d < HALF].mean(), 後半=g[e][g.d >= HALF].mean(), 賺段=(w[e] > 0).sum(), 段=len(w)))
    o = pd.DataFrame(out); o.to_csv(OUT + '/mkt.csv', index=False)
    for (n, p), g in o.groupby(['樣本', '期間'], sort=False): print('\n', n, p); print(g.pivot(index='條件', columns='賣法', values='平均')[E].reindex(g.條件.unique()).assign(n=g.groupby('條件').n.first(), **{'賺段(5%抱3天)': g[g.賣法 == '5%抱3天'].set_index('條件').賺段, '賺段(翻空)': g[g.賣法 == '抱到翻空'].set_index('條件').賺段}).round(4).to_string())
    print(o[(o.期間 == '更早') & (o.平均 > 0)].round(4).to_string())
    r = S['mine']; r = r[r.win == 0]; print(r.groupby('d')[['M1', 'M2', 'M4', 'M5', 'M6', 'M7', '抱到翻空', '5%抱3天']].mean().round(3).assign(n=r.groupby('d').size()).to_string())


@njit(cache=True)
def trail(o, h, l, c, di, last, rpc, F, ei, ep, stop, back, hold):
    """停損 stop、從最高點回落 back 就賣（最高點只看前面收完的 K 棒）、最多抱 hold 天。價格換算回買進當天的基準。"""
    n = len(ei); xp = np.zeros(n); xd = np.zeros(n, np.int64)
    for q in range(n):
        i = ei[q]; b = o[i]; top = b; j = i
        while True:
            a = F[di[j]] / F[di[i]]; s = max(b * (1 - stop), top * (1 - back)) / a; lock = h[j] == l[j] and c[j] <= rpc[j] * .905
            if l[j] <= s and not lock: xp[q] = min(o[j], s) * .9985 * a; break
            if j == len(c) - 1 or (j == last[di[j]] and di[j] - di[i] >= hold and not lock): xp[q] = c[j] * a; break
            top = max(top, h[j] * a); j += 1
        xd[q] = di[j] - di[i]
    return xp, xd


def sells():
    """第五輪：漲上去先賣。環境變數 MINE 同 mkt。"""
    P5 = lambda o, r: o * .05; res = lambda o, r: np.where(np.isfinite(r), np.where(r > o * 1.002, r - o, o * .02), 1e5); pc = lambda v: (lambda o, r: o * v); me = set(os.environ['MINE'].split(',')); out = []; led = []
    D = sorted({d for x in X.values() for d in x['iso'] if d >= START}); win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}
    for n in ('mine', 'top200'):
        for hd in (3, 5):
            def run(tp): return pd.concat([v for v in (one(c, turn='T1', rsi=False, room=-1, top=1e9 if n == 'mine' else 200, sl=P5, tp=tp, hold=hd) for c in X if n == 'top200' or c in me) if v is not None], ignore_index=True)
            Q = {k: run(t) for k, t in (('壓力價', res), ('+3%', pc(.03)), ('+5%', pc(.05)), ('+8%', pc(.08)), ('+10%', pc(.1)), ('到期', 1e5))}; q = Q['到期'][['code', 'i', 'd', 'es', 'ep']].copy()
            for k in Q: q[k] = Q[k].r.values
            q['半+3%半+10%'] = (q['+3%'] + q['+10%']) / 2; q['半+5%半+10%'] = (q['+5%'] + q['+10%']) / 2; q['半壓力半到期'] = (q['壓力價'] + q['到期']) / 2; q['回落3%'] = 0.
            for c, g in q.groupby('code'):
                x = X[c]; xp, xd = trail(x['rO'], x['rH'], x['rL'], x['rC'], x['di'], x['last'], x['rpc'], x['F'], g.i.values + 1, g.ep.values, .05, .03, hd); q.loc[g.index, '回落3%'] = xp * (1 - FEE - np.where(xd > 0, TAX_N, TAX_D)) / (g.ep.values * (1 + FEE)) - 1
            q['win'] = q.d.map(win); q.to_csv(f'{OUT}/sells_{n}_{hd}.csv', index=False)
            for e in ('壓力價', '+3%', '+5%', '+8%', '+10%', '半+3%半+10%', '半+5%半+10%', '半壓力半到期', '回落3%', '到期'):
                a, b = q[q.win == 0], q[q.win > 0]; w = b.groupby('win')[e].mean(); g1, g2 = b[e][b.d < HALF], b[e][b.d >= HALF]
                out.append(dict(樣本=n, 抱=hd, 賣法=e, 近n=len(a), 近勝=(a[e] > 0).mean(), 近平均=a[e].mean(), 近無1216=a[e][a.d != '2026-12-16'].mean(), n=len(b), 勝=(b[e] > 0).mean(), 平均=b[e].mean(), 賺時=b[e][b[e] > 0].mean(), 賠時=b[e][b[e] <= 0].mean(), 前半=g1.mean(), 後半=g2.mean(), 賺段=(w > 0).sum(), 段=len(w), 每日=b.groupby('d')[e].mean().mean()))
    o = pd.DataFrame(out); o.to_csv(OUT + '/sells.csv', index=False); print(o.round(4).to_string())


@njit(cache=True)
def divsig(h, ind, w, gap):
    """頂背離：左右各 w 根的轉折高點，比前一個轉折高點（gap 根內）更高、指標更低。訊號放在確認的那根（高點後第 w 根）。"""
    o = np.zeros(len(h), np.bool_); p = -1
    for j in range(2 * w, len(h)):
        k = j - w; m = h[k]; ok = True
        for z in range(k - w, k):
            if h[z] > m: ok = False
        for z in range(k + 1, j + 1):
            if h[z] >= m: ok = False
        if not ok: continue
        if p >= 0 and k - p <= gap and m > h[p] and ind[k] < ind[p]: o[j] = True
        p = k
    return o


@njit(cache=True)
def sigexit(o, h, l, c, di, last, rpc, F, tk, ei, sig, w, stop, hold):
    """停損 stop；訊號確認後下一根開盤賣（高點要在買進之後）；最多抱 hold 天。why：1 訊號 2 停損 3 到期"""
    n = len(ei); xp = np.zeros(n); xd = np.zeros(n, np.int64); why = np.zeros(n, np.int8)
    for q in range(n):
        i = ei[q]; b = o[i]; j = i; pend = False
        while True:
            a = F[di[j]] / F[di[i]]; s = b * (1 - stop) / a; lock = h[j] == l[j] and c[j] <= rpc[j] * .905
            if pend and not lock: xp[q] = (o[j] - tk[j]) * a; why[q] = 1; break
            if l[j] <= s and not lock: xp[q] = (min(o[j], s) - tk[j]) * a; why[q] = 2; break
            if j == len(c) - 1 or (j == last[di[j]] and di[j] - di[i] >= hold and not lock): xp[q] = c[j] * a; why[q] = 3; break
            if sig[j] and j - w >= i: pend = True
            j += 1
        xd[q] = di[j] - di[i]
    return xp, xd, why


def div():
    """第六輪：15 分 K 頂背離就賣。環境變數 MINE 同 mkt。"""
    me = set(os.environ['MINE'].split(',')); P5 = lambda o, r: o * .05; out = []
    D = sorted({d for x in X.values() for d in x['iso'] if d >= START}); win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}; SG = {}
    for c, x in X.items():
        C = x['C']; dif = ema(C, 12) - ema(C, 26); I = {'RSI': np.nan_to_num(rma_rsi(C, 14), nan=50.), 'DIF': dif, '柱': dif - ema(dif, 9)}
        SG[c] = {(k, w): divsig(x['H'], v, w, 60) for k, v in I.items() for w in (2, 3, 5)}
        for w in (2, 3, 5): SG[c]['RSI或DIF', w] = SG[c]['RSI', w] | SG[c]['DIF', w]
    for n in ('mine', 'top200'):
        for hd in (3, 5, 10):
            def run(tp, p=False): return pd.concat([v for v in (one(c, turn='T1', rsi=False, room=-1, top=1e9 if n == 'mine' else 200, sl=P5, tp=tp, hold=hd) for c in X if n == 'top200' or c in me) if v is not None], ignore_index=True)
            a = run(1e5); q = a[['code', 'i', 'd', 'es', 'ep']].copy(); q['到期'] = a.r.values; q['+10%'] = run(lambda o, r: o * .1).r.values; ks = list(SG[a.code[0]]); W = {}
            new = {k: np.zeros(len(q)) for k in ks}; wh = {k: np.zeros(len(q)) for k in ks}; dy = {k: np.zeros(len(q)) for k in ks}; q['回落3%'] = 0.
            for c, g in q.groupby('code'):
                x = X[c]; A = (x['rO'], x['rH'], x['rL'], x['rC'], x['di'], x['last'], x['rpc'], x['F']); e = g.i.values + 1; N = lambda xp, xd: xp * (1 - FEE - np.where(xd > 0, TAX_N, TAX_D)) / (g.ep.values * (1 + FEE)) - 1
                q.loc[g.index, '回落3%'] = N(*trail(*A, e, g.ep.values, .05, .03, hd))
                for k in ks: xp, xd, y = sigexit(*A, x['tk'], e, SG[c][k], k[1], .05, hd); new[k][g.index] = N(xp, xd); wh[k][g.index] = y; dy[k][g.index] = xd
            for k in ks: q[f'{k[0]}背離{k[1]}'] = new[k]; q[f'why_{k[0]}背離{k[1]}'] = wh[k]; q[f'day_{k[0]}背離{k[1]}'] = dy[k]
            q['win'] = q.d.map(win); q.to_csv(f'{OUT}/div_{n}_{hd}.csv', index=False)
            for e in ['到期', '+10%', '回落3%'] + [f'{k[0]}背離{k[1]}' for k in ks]:
                a, b = q[q.win == 0], q[q.win > 0]; w = b.groupby('win')[e].mean(); s = b.get('why_' + e, pd.Series(np.nan, b.index)); hit = b[e][s == 1]
                out.append(dict(樣本=n, 抱=hd, 賣法=e, 近勝=(a[e] > 0).mean(), 近平均=a[e].mean(), 近無1216=a[e][a.d != '2026-12-16'].mean(), n=len(b), 勝=(b[e] > 0).mean(), 平均=b[e].mean(), 賺時=b[e][b[e] > 0].mean(), 賠時=b[e][b[e] <= 0].mean(), 前半=b[e][b.d < HALF].mean(), 後半=b[e][b.d >= HALF].mean(), 賺段=(w > 0).sum(), 背離賣比例=(s == 1).mean(), 停損比例=(s == 2).mean(), 背離賣平均=hit.mean(), 那些抱到到期=b['到期'][s == 1].mean()))
    o = pd.DataFrame(out); o.to_csv(OUT + '/div.csv', index=False); print(o.sort_values(['樣本', '抱'], kind='stable').round(4).to_string())


def pctr():
    """第七輪：%R 白線從 −80 以下往上，搭配 15 分 Target Trend。環境變數 MINE 同 mkt。"""
    me = set(os.environ['MINE'].split(',')); P5 = lambda o, r: o * .05; out = []; SG = {}
    D = sorted({d for x in X.values() for d in x['iso'] if d >= START}); win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}
    pv = lambda a, n=1: np.r_[np.full(n, np.nan), a[:-n]]
    for c, x in X.items():
        H, L, C = x['H'], x['L'], x['C']; hh, ll = roll(H, 21, np.max), roll(L, 21, np.min)
        f = ema(np.where(hh > ll, 100 * (C - hh) / (hh - ll), np.nan), 7); x['fast'] = f; up = x['t15'] == 1; was = pv(x['t15'].astype(float)) == 1; fl = x['turn']['T1']
        def sig(k, cr):
            near = cr | np.any([pv(cr.astype(float), n) == 1 for n in range(1, 5)], 0); t = x['turn']
            t[k + 'A'] = cr & up & was; t[k + 'B'] = fl & near; t[k + 'AB'] = t[k + 'A'] | t[k + 'B']; t[k + 'C'] = cr & ~up
        for k, th in (('穿80', -80), ('穿70', -70), ('穿90', -90)): sig(k, (pv(f) <= th) & (f > th))
        sig('彎', (pv(f) <= -80) & (pv(f) <= pv(f, 2)) & (f > pv(f)))
        dif = ema(C, 12) - ema(C, 26); SG[c] = {k: divsig(H, v, 3, 60) for k, v in (('RSI背離', np.nan_to_num(rma_rsi(C, 14), nan=50.)), ('DIF背離', dif))}
    for n in ('mine', 'top200'):
        cs = [c for c in X if n == 'top200' or c in me]
        def run(t, **k): return pd.concat([v for v in (one(c, turn=t, rsi=False, room=-1, top=1e9 if n == 'mine' else 200, **k) for c in cs) if v is not None], ignore_index=True)
        al = {}
        for hd in (3, 5): g = run('T1', all_=True, sl=P5, tp=1e5, hold=hd); al[hd] = g.groupby('d').r.mean()
        for t in ('T1', '穿80A', '穿80B', '穿80AB', '穿80C', '彎A', '彎B', '彎AB', '彎C', '穿70AB', '穿90AB'):
            for hd in (0, 3, 5) if t[:3] not in ('穿70', '穿90') else (5,):
                a = run(t, sl=P5, tp=1e5, hold=hd); q = a[['code', 'i', 'd', 'es', 'ep']].copy(); q['到期'] = a.r.values; es = ['到期']
                if hd == 0: q['原版'] = run(t, sl=2.5, tp=10., hold=0).r.values; es = ['原版', '到期']
                else:
                    q['+10%'] = run(t, sl=P5, tp=lambda o, r: o * .1, hold=hd).r.values; es += ['+10%', '回落3%', 'RSI背離', 'DIF背離']; q['任何時間'] = q.d.map(al[hd])
                    for e in es[2:]: q[e] = 0.
                    for c, g in q.groupby('code'):
                        x = X[c]; A = (x['rO'], x['rH'], x['rL'], x['rC'], x['di'], x['last'], x['rpc'], x['F']); e = g.i.values + 1; N = lambda xp, xd: xp * (1 - FEE - np.where(xd > 0, TAX_N, TAX_D)) / (g.ep.values * (1 + FEE)) - 1
                        q.loc[g.index, '回落3%'] = N(*trail(*A, e, g.ep.values, .05, .03, hd))
                        for k in SG[c]: xp, xd, y = sigexit(*A, x['tk'], e, SG[c][k], 3, .05, hd); q.loc[g.index, k] = N(xp, xd); q.loc[g.index, 'why_' + k] = y
                q['win'] = q.d.map(win); q.to_csv(f'{OUT}/pctr_{n}_{t}_{hd}.csv', index=False); a, b = q[q.win == 0], q[q.win > 0]
                for e in es:
                    w = b.groupby('win')[e].mean()
                    out.append(dict(樣本=n, 進場=t, 抱=hd, 賣法=e if hd or e == '原版' else '5%當天', 近n=len(a), 近勝=(a[e] > 0).mean(), 近平均=a[e].mean(), 近無1216=a[e][a.d != '2026-12-16'].mean(), n=len(b), 勝=(b[e] > 0).mean(), 平均=b[e].mean(), 賺時=b[e][b[e] > 0].mean(), 賠時=b[e][b[e] <= 0].mean(), 前半=b[e][b.d < HALF].mean(), 後半=b[e][b.d >= HALF].mean(), 賺段=(w > 0).sum(), 段=len(w), 任何時間=b['任何時間'].mean() if hd else np.nan, 近任何時間=a['任何時間'].mean() if hd else np.nan))
    o = pd.DataFrame(out); o.to_csv(OUT + '/pctr.csv', index=False); pd.set_option('display.width', 300, 'display.max_columns', 40, 'display.max_rows', 500); print(o.round(4).to_string())
    print('有效', o[(o.平均 > 0) & (o.前半 > 0) & (o.後半 > 0)][['樣本', '進場', '抱', '賣法', '平均']].to_string())


def wide():
    """第二輪：停損設寬。"""
    SL = {'2.5元': 2.5, '5元': 5., '7.5元': 7.5, '10元': 10., '15元': 15., '1%': lambda o, r: o * .01, '2%': lambda o, r: o * .02, '3%': lambda o, r: o * .03, '5%': lambda o, r: o * .05,
          '0.25倍波動': lambda o, r: r * .25, '0.5倍波動': lambda o, r: r * .5, '1倍波動': lambda o, r: r * 1., '不停損': 1e5}
    rng = np.random.default_rng(1); out = []; mon = {}
    for tn, tp in (('停利10元', 10.), ('不停利', 1e5)):
        for sn, sl in SL.items():
            pool = {d: g.r.values for d, g in go(all_=True, sl=sl, tp=tp).groupby('d')}
            for t in ('T1', 'T2', 'T3', 'T4'):
                q = go(turn=t, sl=sl, tp=tp); z = np.zeros(1000)
                for d, m in q.groupby('d').size().items(): z += pool[d][rng.integers(0, len(pool[d]), (1000, m))].sum(1)
                z /= len(q); p, m = port(q); mon[f'{t} {tn} {sn}'] = m; L = q.d.map(lab); s = st(q); b = q[q.ep < 500]
                out.append(dict(t=t, tp_=tn, sl_=sn, n=s['n'], win=s['win'], avg=s['avg'], gross=s['gross'], h1=s['h1'], h2=s['h2'], hitT=s['tp'], hitS=s['sl'], aw=s['aw'], al=s['al'], rnd=z.mean(), pct=(z < s['avg']).mean(), mavg=p['mavg'], dd=p['dd'], m5=p['m5'], mworst=p['mworst'], radar=q.r[L.isin(['green', 'yellow'])].mean(), lt500=b.r.mean(), lt500h1=b.r[b.d < HALF].mean(), lt500h2=b.r[b.d >= HALF].mean(), y23=q.r[q.d < '2024'].mean(), y24=q.r[q.d.str[:4] == '2024'].mean(), y25=q.r[q.d.str[:4] == '2025'].mean(), y26=q.r[q.d >= '2026'].mean(), worst=q.r.min(), noNov19=q.r[q.d != '2026-11-19'].mean()))
    o = pd.DataFrame(out); o.to_csv(OUT + '/wide.csv', index=False); pd.DataFrame(mon).to_csv(OUT + '/wide_months.csv')
    pd.set_option('display.width', 300, 'display.max_columns', 40)
    print((o.set_index(['t', 'tp_', 'sl_']).sort_index(level=[0, 1], sort_remaining=False) * 1).round(4).to_string())
    print('有效', len(o[(o.avg > 0) & (o.h1 > 0) & (o.h2 > 0) & (o.pct > .95)]), '平均>0', (o.avg > 0).sum(), '/', len(o))


if __name__ == '__main__':
    if A_[4:] == ['pctr']: pctr(); sys.exit()
    if A_[4:] == ['div']: div(); sys.exit()
    if A_[4:] == ['sells']: sells(); sys.exit()
    if A_[4:] == ['mkt']: mkt(); sys.exit()
    if A_[4:] == ['wide']: wide(); sys.exit()
    if A_[4:] == ['mine']: pd.set_option('display.width', 300, 'display.max_columns', 40); mine(); sys.exit()
    pd.set_option('display.width', 260, 'display.max_columns', 40)
    vs = [(f'{"甲" if l else "乙"}+{t}', dict(turn=t, lit=l)) for l in (True, False) for t in ('T1', 'T2', 'T3', 'T4')]
    if len(A_) > 4:
        for n, k in vs: q = go(**k); print(n, len(q), q.code.nunique(), q.d.nunique(), '停利價高於漲停', round(q.unreach.mean(), 2), '股價中位', q.ep.median())
        sys.exit()
    S = {n: go(**k) for n, k in vs}; show = lambda d, f: (pd.DataFrame(d).T.to_csv(f'{OUT}/{f}.csv'), print(f'\n## {f}\n', pd.DataFrame(d).T.astype(float).round(4).to_string()))
    # 隨機時間對照
    rng = np.random.default_rng(1); res = {}
    PL = {l: {d: g.r.values for d, g in go(lit=l, all_=True).groupby('d')} for l in (True, False)}
    for n, k in vs:
        res[n] = st(S[n]); z = np.zeros(1000)
        for d, m in S[n].groupby('d').size().items(): z += PL[k['lit']][d][rng.integers(0, len(PL[k['lit']][d]), (1000, m))].sum(1)
        z /= len(S[n]); res[n].update(rnd=z.mean(), pct=(z < res[n]['avg']).mean())
    show(res, 'main'); P, M = {}, {}
    for n in S: P[n], M[n] = port(S[n])
    MAIN = ['甲+T2', '甲+T1', '乙+T1']; cond = {}
    for n in MAIN:
        q = S[n]; L = q.d.map(lab); g = q.d.map(PT.tt); u = q.d.map(PT.c > PT.ma60).astype(bool)
        C_ = {'雷達期間全部': L.notna(), '雷達🟢🟡': L.isin(['green', 'yellow']), '雷達🟠🔴': L.isin(['orange', 'red']), **{'雷達' + z: L == z for z in ('green', 'yellow', 'orange', 'red')}, '大盤日線多': g == 1, '大盤日線空': g == -1, '季線上': u, '季線下': ~u}
        for z, m in C_.items():
            cond[f'{n} {z}'] = st(q[m])
            if z in ('雷達🟢🟡', '大盤日線多'): P[f'{n} {z}'], M[f'{n} {z}'] = port(q[m])
        for y, z in q.groupby(q.d.str[:4]): cond[f'{n} {y}'] = st(z)
        b = pd.cut(q.ep, [0, 100, 250, 500, 1000, 1e6], right=False)
        for y, z in q.groupby(b, observed=True): cond[f'{n} 股價{y}'] = {**st(z), 'unreach': z.unreach.mean()}
    show(cond, 'cond'); show(P, 'port'); pd.DataFrame(M).to_csv(OUT + '/months.csv')
    N = {}
    for n in MAIN:
        b = dict(vs)[n]
        for z, k in (('RSI7', dict(n=7)), ('RSI9', dict(n=9)), ('門檻25', dict(th=25)), ('門檻35', dict(th=35)), ('不看RSI', dict(rsi=False)), ('波動前25', dict(top=25)), ('波動前100', dict(top=100)), ('不看波動', dict(top=200)), ('空間不限', dict(room=-1)), ('空間5元', dict(room=5)), ('空間20元', dict(room=20)), ('改2.5%/10%', dict(sl=.025, tp=.1, pctm=True)), ('改5%/不停利', dict(sl=.05, tp=9., pctm=True)), ('不停利', dict(tp=1e5)), ('只收盤賣', dict(sl=1e5, tp=1e5)), ('留倉5天', dict(hold=5)), ('手續費2.8折', dict(fee=FEE * .28)), ('無滑價', dict(slip=0)), ('只做100–500元', dict(band=(100, 500))), ('只做100–500元、2.8折、無滑價', dict(band=(100, 500), fee=FEE * .28, slip=0)), ('只做500元以下、不停損只收盤賣', dict(band=(0, 500), sl=1e5, tp=1e5)), ('同根算停利', dict(best=True)), ('最樂觀：2.8折+無滑價+同根算停利', dict(fee=FEE * .28, slip=0, best=True))):
            N[f'{n} {z}'] = st(go(**{**b, **k}))
    show(N, 'neigh')
    for n in MAIN: S[n].to_csv(f'{OUT}/ledger_{n}.csv', index=False)
