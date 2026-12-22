"""第九輪：1 小時 K 轉強、收盤價買、停損 3%、停利 6–10%（規則見 規則凍結.md）。
用法：MINE=代號,代號 python3 hour.py <prep.pkl> <輸出資料夾>"""
import sys, os, pickle, warnings
import numpy as np, pandas as pd
from numba import njit
A_ = sys.argv[1:]; sys.argv = ['x', '', '', '']
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../backtest-bounce'))
from prep import tick, roll
warnings.simplefilter('ignore')
FEE, TAX_D, TAX_N, START, HALF = .001425, .0015, .003, '2023-09-01', '2025-05-01'


@njit(cache=True)
def trade(o, h, l, c, tk, F, di, last, rpc, si, nxt, stop, target, hold):
    """si：訊號那根（收盤價買）；nxt=True 改成下一根開盤買。why：1 停利 2 停損 3 到期或資料結束。回傳報酬、原因、出場位置、停損時未扣成本的跌幅"""
    n = len(si); r = np.full(n, np.nan); why = np.zeros(n, np.int8); xj = np.zeros(n, np.int64); raw = np.zeros(n)
    for q in range(n):
        s = si[q]; j = s + 1; e = j if nxt else s; b = o[j] if nxt else c[s]
        while True:
            a = F[di[j]] / F[di[e]]; lock = h[j] == l[j] and c[j] <= rpc[j] * .905
            if l[j] * a <= b * (1 - stop) and not lock: x = min(o[j] * a, b * (1 - stop)) - tk[j] * a; why[q] = 2; break
            if h[j] * a > b * (1 + target): x = max(o[j] * a, b * (1 + target)); why[q] = 1; break
            if j == len(c) - 1 or (j == last[di[j]] and di[j] - di[e] >= hold and not lock): x = c[j] * a; why[q] = 3; break
            j += 1
        r[q] = x * (1 - FEE - (TAX_N if di[j] > di[e] else TAX_D)) / ((b + tk[e]) * (1 + FEE)) - 1; raw[q] = x / b - 1; xj[q] = j
    return r, why, xj, raw


def run(code, x):
    C, H, di, F = x['C'], x['H'], x['di'], x['F']; n = len(C); iso = np.array(x['iso']); he = np.flatnonzero(x['hour_end']); hs = np.r_[0, he[:-1] + 1]
    t = x['t60'][he]; pt = np.r_[0, t[:-1]]; hh = np.maximum.reduceat(H, hs); p3 = np.r_[np.nan, roll(hh, 3, np.max)[:-1]]; br = C[he] > p3
    S = {'TT': (t == 1) & (pt == -1), 'EARLY': br & ~np.r_[False, br[:-1]] & (t == -1), '每根': np.ones(len(he), bool)}
    q = {k: np.round(x[k] / F[di], 2) for k in 'OHLC'}; tk = tick(q['C']); pc = np.r_[np.nan, C[x['last']][:-1]]; rpc = np.round(pc / F, 2)[di]; out = []
    for k, m in S.items():
        i = he[m]; i = i[(i + 1 < n)]; i = i[(iso[di[i]] >= START) & (q['C'][i] < rpc[i] * 1.095)]
        if k != '每根': i = i[np.unique(di[i], return_index=True)[1]]
        if not len(i): continue
        z = pd.DataFrame(dict(k=k, code=code, name=x['name'], i=i, d=iso[di[i]], sl=x['slot'][i], px=q['C'][i], elig=x['D']['elig'][di[i]]))
        for hn, hold in (('', 10 ** 6), ('_5天', 5)):
            for tn, tg in (('6', .06), ('8', .08), ('10', .10)):
                r, w, xj, raw = trade(q['O'], q['H'], q['L'], q['C'], tk, F, di, x['last'], rpc, i, False, .03, tg, hold); z['r' + tn + hn] = r; z['w' + tn + hn] = w; z['xd' + tn + hn] = iso[di[xj]]; z['days' + tn + hn] = di[xj] - di[i]; z['raw' + tn + hn] = raw; z['xj' + tn + hn] = xj
            z['r半' + hn] = (z['r6' + hn] + z['r10' + hn]) / 2
        j = i[di[i] == di[i]]
        for tn, tg in (('6', .06), ('8', .08), ('10', .10)): z['n' + tn] = trade(q['O'], q['H'], q['L'], q['C'], tk, F, di, x['last'], rpc, i, True, .03, tg, 10 ** 6)[0]
        z['n半'] = (z.n6 + z.n10) / 2; out.append(z)
    return pd.concat(out) if out else None


if __name__ == '__main__':
    X = pickle.load(open(A_[0], 'rb')); os.makedirs(A_[1], exist_ok=True); me = os.environ['MINE'].split(',')
    Q = pd.concat([v for v in (run(c, x) for c, x in X.items()) if v is not None], ignore_index=True)
    D = sorted(Q.d.unique()); D = sorted({d for x in X.values() for d in x['iso'] if d >= START}); win = {d: (len(D) - 1 - i) // 20 for i, d in enumerate(D)}; Q['win'] = Q.d.map(win); Q.to_pickle(A_[1] + '/hour.pkl'); R = []
    for n, q in (('10檔', Q[Q.code.isin(me)]), ('前200', Q[Q.elig])):
        for k in ('TT', 'EARLY', '每根'):
            for p, g in (('近20', q[(q.k == k) & (q.win == 0)]), ('更早', q[(q.k == k) & (q.win > 0)])):
                for hn in ('', '_5天'):
                    for t in ('6', '8', '10', '半'):
                        r = g['r' + t + hn]; w = g.groupby('win')['r' + t + hn].mean(); W, L = r[r > 0].mean(), r[r <= 0].mean(); b = t if t != '半' else '6'; s = g[g['w' + b + hn] == 2]; dm = g.groupby('d')['r' + t + hn]; m = r.mean()
                        R.append(dict(樣本=n, 進場=k, 期間=p, 抱=hn or '不限', 停利=t, n=len(g), 勝率=(r > 0).mean(), 平均=m, t=m * len(g) / np.sqrt(((dm.sum() - m * dm.size()) ** 2).sum()), 賺時=W, 賠時=L, 打平勝率=-L / (W - L), 前半=r[g.d < HALF].mean(), 後半=r[g.d >= HALF].mean(), 賺段=(w > 0).sum(), 段=len(w), 停損比=(g['w' + b + hn] == 2).mean(), 跌破3p5=(s['raw' + b + hn] < -.04).mean(), 最慘=s['raw' + b + hn].min(), 天數=g['days' + b + hn].mean(), 未出場=(g['w' + b + hn] == 3).mean(), 無1216=r[g.d != '2026-12-16'].mean(), 下根開盤買=g['n' + t].mean()))
    R = pd.DataFrame(R); R.to_csv(A_[1] + '/hour.csv', index=False); pd.set_option('display.width', 330, 'display.max_columns', 40, 'display.max_rows', 200); print(R.round(4).to_string())
