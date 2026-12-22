"""第八輪：從資料反推「轉強後大漲」的模式（規則見 規則凍結.md）。
用法：python3 pattern.py <prep.pkl> <15 分 K 資料夾> <twii.json> <radar/output/backtest.json> <輸出資料夾>
步驟一只做候選買點與特徵，存成 cand.pkl；搜尋在 search.py。"""
import sys, os, json, pickle, warnings
from multiprocessing import Pool
import numpy as np, pandas as pd
from numba import njit
A_ = sys.argv[1:]; sys.argv = ['x', '', '', '']
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../backtest-bounce'))
from prep import tt, tick, roll
warnings.simplefilter('ignore')
FEE, TAX_D, TAX_N, START = .001425, .0015, .003, '2023-09-01'


@njit(cache=True)
def ema(x, n):
    o = np.full(len(x), np.nan); k = 2 / (n + 1); p = np.nan
    for i in range(len(x)):
        if np.isnan(x[i]): continue
        p = x[i] if np.isnan(p) else p + k * (x[i] - p); o[i] = p
    return o


@njit(cache=True)
def rsi(c, n):
    o = np.full(len(c), np.nan); u = d = 0.
    for i in range(1, len(c)):
        e = c[i] - c[i - 1]; a, b = max(e, 0.), max(-e, 0.)
        if i <= n: u += a / n; d += b / n
        else: u = (u * (n - 1) + a) / n; d = (d * (n - 1) + b) / n
        if i >= n: o[i] = 100. if d == 0 else 100 - 100 / (1 + u / d)
    return o


@njit(cache=True)
def trade(o, h, l, c, tk, F, di, last, rpc, ei, stop, target, hold):
    """下一根開盤加一檔買；停損 stop、停利 target（要超過）、最多抱 hold 天。同根都碰到算停損。why：1 停利 2 停損 3 到期"""
    n = len(ei); r = np.full(n, np.nan); why = np.zeros(n, np.int8); mx = np.zeros(n); xj = np.zeros(n, np.int64)
    for q in range(n):
        i = ei[q]; b = o[i]; j = i; top = 0.
        while True:
            a = F[di[j]] / F[di[i]]; lock = h[j] == l[j] and c[j] <= rpc[j] * .905
            if l[j] * a <= b * (1 - stop) and not lock: x = min(o[j] * a, b * (1 - stop)) - tk[j] * a; why[q] = 2; break
            top = max(top, h[j] * a / b - 1)
            if h[j] * a > b * (1 + target): x = max(o[j] * a, b * (1 + target)); why[q] = 1; break
            if j == len(c) - 1 or (j == last[di[j]] and di[j] - di[i] >= hold and not lock): x = c[j] * a; why[q] = 3; break
            j += 1
        r[q] = x * (1 - FEE - (TAX_N if di[j] > di[i] else TAX_D)) / ((b + tk[i]) * (1 + FEE)) - 1; mx[q] = top; xj[q] = j
    return r, why, mx, xj


def shift(a, n=1): return np.r_[np.full(n, np.nan), np.asarray(a, float)[:-n]]


def volume(code, x):
    a = np.array([r if isinstance(r, list) else [r[k] for k in 'tohlcv'] for r in json.load(open(f'{A_[1]}/{code}.json'))], float); a = a[(a[:, 1:5] > 0).all(1)]
    loc = (a[:, 0] / 1000 + 28800).astype(np.int64); day = loc // 86400; mn = (loc % 86400) // 60; ok = (mn >= 540) & (mn <= 815); k = day[ok] * 100 + np.minimum((mn[ok] - 540) // 15, 17)
    _, st = np.unique(k, return_index=True); v = np.add.reduceat(a[ok, 5], st); assert len(v) == len(x['C']); return v


def feat(code):
    x = X[code]; O, H, L, C = (x[k] for k in 'OHLC'); di, sl, D = x['di'], x['slot'], x['D']; F = x['F']; f, l = x['first'], x['last']; n = len(C); nd = len(f); iso = np.array(x['iso']); V = volume(code, x)
    wr = lambda k, e: ema(np.where(roll(H, k, np.max) > roll(L, k, np.min), 100 * (C - roll(H, k, np.max)) / (roll(H, k, np.max) - roll(L, k, np.min)), np.nan), e)
    w, b = wr(21, 7), wr(112, 3); dh, dl, dc, dv = np.maximum.reduceat(H, f), np.minimum.reduceat(L, f), C[l], np.add.reduceat(V, f); pc = np.r_[np.nan, dc[:-1]]
    he = np.flatnonzero(x['hour_end']); hk = np.searchsorted(he, np.arange(n), 'right') - 1; h1 = rsi(C[he], 14)
    lows18 = pd.Series(w).rolling(18).min().values; hi3 = shift(roll(H, 3, np.max)); br = C > hi3
    E = br & (shift(br) == 0) & (lows18 <= -80) & (sl <= 13); Dd = (sl == 16) & (w <= -80)
    ok = (iso[di] >= START) & (np.arange(n) + 1 < n)
    S = []
    for k, m in (('E', E), ('D', Dd), ('Z', sl == 8)):   # Z：對照，每天 11:15 隨便買
        i = np.flatnonzero(m & ok); i = i[i + 1 < n]; i = i[di[np.minimum(i + 1, n - 1)] == di[i]]; _, u = np.unique(di[i], return_index=True); S.append((k, i[u]))
    # 特徵：全部只用到訊號那根收盤
    day = pd.DataFrame(dict(h=dh, l=dl, c=dc, v=dv)); ret = day.c.pct_change(); T_ = np.maximum.accumulate; cv = np.cumsum(V) - (np.cumsum(V)[f] - V[f])[di]
    P = pd.DataFrame(dict(sl=sl, v=V, cv=cv)); g = P.groupby('sl'); av = g.v.transform(lambda s: s.shift(1).rolling(20, 10).mean()).values; acv = g.cv.transform(lambda s: s.shift(1).rolling(20, 10).mean()).values
    R_ = pd.Series(H).rolling; ch = pd.Series(H).groupby(di).cummax().values; cl = pd.Series(L).groupby(di).cummin().values; dif = ema(C, 12) - ema(C, 26); r15 = rsi(C, 14)
    fl = np.flatnonzero(np.r_[True, np.diff(x['t15']) != 0]); since = np.arange(n) - fl[np.searchsorted(fl, np.arange(n), 'right') - 1]
    d_ = lambda s: s.shift(1).values[di]; lv = np.vstack([D[q][di] for q in ('ma20', 'ma60', 'hi10c', 'hi20', 'hi60')] + [x['up60'], shift(dh)[di], ch]); sv = np.vstack([D[q][di] for q in ('ma20', 'ma60', 'lo20x')] + [x['dn60'], shift(dl)[di]])
    up = np.nanmin(np.where(lv > C, lv, np.inf), 0); dn = np.nanmax(np.where(sv < C, sv, -np.inf), 0); ma20, ma60 = roll(C, 20, np.mean), roll(C, 60, np.mean); lo54, hi90 = roll(L, 54, np.min), roll(H, 90, np.max)
    vs18, vs90 = roll(V, 18, np.mean), roll(V, 90, np.mean); rng = (day.h - day.l) / day.c.shift(1); atr = d_(rng.rolling(60).mean())
    FT = dict(白線=w, 白線斜率=w - shift(w), 白線3根變化=w - shift(w, 3), 藍線=b, 藍線斜率=b - shift(b, 3), 十五分TT=x['t15'], TT多久=since * x['t15'], 小時TT=x['t60'], 日線TT=D['td'][di], 十五分RSI=r15, 小時RSI=np.where(hk >= 0, h1[hk], np.nan), MACD柱=(dif - ema(dif, 9)) / C * 100, 離壓力=np.where(np.isfinite(up), up / C - 1, .3), 離支撐=np.where(np.isfinite(dn), 1 - dn / C, .3), 這根量比=V / av, 當天累積量比=cv / acv, 近一天量縮=vs18 / vs90, 今天跳空=O[f][di] / pc[di] - 1, 今天漲跌=C / pc[di] - 1, 離五天高點=C / hi90 - 1, 離三天低點=C / lo54 - 1, 離低點幾個波動=(C / lo54 - 1) / atr, 時間=sl, 六十日強弱=D['c60'][di], 平均日波動=atr, 離月線=C / D['ma20'][di] - 1, 離季線=C / D['ma60'][di] - 1, 離六十日高=C / D['hi60'][di] - 1, 五天漲幅=d_(day.c.pct_change(5)), 二十天漲幅=d_(day.c.pct_change(20)), 昨天漲跌=d_(ret), 近五天漲停次數=d_((ret > .095).astype(float).rolling(5).sum()), 近五天最大單日漲=d_(ret.rolling(5).max()), 昨天收在當天位置=d_((day.c - day.l) / (day.h - day.l).replace(0, np.nan)), 現在在當天位置=(C - cl) / np.where(ch > cl, ch - cl, np.nan), 昨天量比=d_(day.v / day.v.shift(1).rolling(20).mean()), 均線排列=ma20 / ma60 - 1, 這根實體=(C - O) / np.where(H > L, H - L, np.nan), 股價=C / F[di], 成交排名=D['rank'][di].astype(float))
    q = {k: np.round(x[k] / F[di], 2) for k in 'OHLC'}; tk = tick(q['C']); rpc = np.round(pc / F, 2)[di]; out = []
    for k, i in S:
        i = i[q['O'][i + 1] < rpc[i + 1] * 1.095]
        if not len(i): continue
        A = (q['O'], q['H'], q['L'], q['C'], tk, F, di, l, rpc, i + 1); r5, y5, mx, xj = trade(*A, .05, 9., 5); r10, y10, _, _ = trade(*A, .05, .10, 5)
        z = pd.DataFrame({a: np.asarray(v, float)[i] for a, v in FT.items()}); z.insert(0, 'k', k); z.insert(1, 'code', code); z.insert(2, 'd', iso[di[i]]); z.insert(3, 'i', i); z.insert(4, 'px', q['O'][i + 1]); z['r'] = r5; z['r10'] = r10; z['big'] = y10 == 1; z['mx'] = mx; z['xd'] = iso[di[xj]]; z['elig'] = D['elig'][di[i]]; z['why'] = y5; out.append(z)
    # 事後看的大漲起點：前後 54／18 根最低，之後 54 根內漲 12% 以上
    lo = np.flatnonzero((L <= roll(L, 54, np.min)) & (np.r_[pd.Series(L[::-1]).rolling(19).min().values[::-1]] >= L) & ok & D['elig'][di]); st = []; prev = -99
    for i in lo:
        if i + 54 >= n or i - prev < 54: continue
        m = H[i:i + 55].max() / L[i] - 1
        if m < .12: continue
        prev = i; pk = i + H[i:i + 55].argmax(); a = i + np.flatnonzero((w[i + 1:pk + 1] > -80) & (w[i:pk] <= -80)); a = a[0] + 1 if len(a) else -1; t = i + np.flatnonzero((x['t15'][i + 1:pk + 1] == 1) & (x['t15'][i:pk] != 1)); t = t[0] + 1 if len(t) else -1; e = i + np.flatnonzero(br[i + 1:pk + 1]); e = e[0] + 1 if len(e) else -1
        on = [O[j] / C[j - 1] - 1 for j in range(i + 1, pk + 1) if di[j] != di[j - 1]]; g = lambda j: O[min(j + 1, n - 1)] / L[i] - 1 if j > 0 else np.nan
        st.append((code, iso[di[i]], sl[i], m, w[max(i - 1, 0):i + 3].min(), g(a), g(e), g(t), sum(on), x['t15'][i], D['td'][di[i]], D['c60'][di[i]]))
    return (pd.concat(out) if out else None), st


def mkt():
    R = []
    for c, x in X.items():
        di = x['di']; pc = np.r_[np.nan, x['C'][x['last']][:-1]][di]; k = x['D']['elig'][di] & (pc > 0); R.append(pd.DataFrame(dict(d=np.array(x['iso'])[di][k], s=x['slot'][k], m=(x['C'] / pc - 1)[k])))
    g = pd.concat(R).groupby(['d', 's']).m; return pd.DataFrame(dict(大盤今天=g.mean(), 上漲家數=g.apply(lambda v: (v > 0).mean())))


X = pickle.load(open(A_[0], 'rb'))
if __name__ == '__main__':
    os.makedirs(A_[4], exist_ok=True)
    with Pool(4) as p: R = p.map(feat, list(X), 8)
    Q = pd.concat([r[0] for r in R if r[0] is not None], ignore_index=True); B = pd.DataFrame([s for r in R for s in r[1]], columns='code d slot rise w cross early tt overnight t15 td c60'.split())
    M = mkt(); j = pd.MultiIndex.from_arrays([Q.d, Q.時間.astype(int)]); m = M.reindex(j).reset_index(drop=True); Q[['大盤今天', '上漲家數']] = m[['大盤今天', '上漲家數']].values; Q['比大盤強'] = Q.今天漲跌 - Q.大盤今天
    T = pd.DataFrame(json.load(open(A_[2])), columns=['d', 'o', 'h', 'l', 'c']).set_index('d'); t = pd.DataFrame(dict(加權日線TT=tt(*(T[k].values.astype(float) for k in 'hlc'))[0], 加權離月線=T.c / T.c.rolling(20).mean() - 1, 加權離季線=T.c / T.c.rolling(60).mean() - 1, 加權昨天=T.c.pct_change(), 加權五天=T.c.pct_change(5))).shift(1)
    # 雷達只從 2024-12-31 開始，前一交易日的燈
    rad = pd.Series({r['d']: {'green': 2, 'yellow': 1, 'orange': -1, 'red': -2}[r['l']] for r in json.load(open(A_[3]))['rows']}); t['雷達'] = rad.reindex(T.index).shift(1)
    for c in t: Q[c] = Q.d.map(t[c])
    Q.to_pickle(A_[4] + '/cand.pkl'); B.to_csv(A_[4] + '/starts.csv', index=False)
    e = Q[Q.elig]; print(e.groupby('k').agg(n=('r', 'size'), 勝=('r', lambda s: (s > 0).mean()), 平均=('r', 'mean'), 停利10=('r10', 'mean'), 大漲=('big', 'mean')).round(4)); print(len(B)); print(B.describe().round(3).to_string())
