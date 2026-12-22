"""跑 Undertow 回測。用法：MINE=代號,… python3 run.py <資料夾> <D|H|M> <輸出資料夾>"""
import sys, os, pickle, warnings
import numpy as np, pandas as pd, datetime as dt
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import *
warnings.simplefilter('ignore')
SRC, TF, OUT = sys.argv[1:4]; ME = os.environ['MINE'].split(','); HALF = {'D': '2015-01-01'}.get(TF, '2025-05-01')
VAR = {'主版本': {}, '成本過濾7%': dict(costmax=.07), '作者同根算法': dict(same=1), '前低5根': dict(piv=5), '前低13根': dict(piv=13), '掛缺口上緣': dict(depth=0.), '掛缺口下緣': dict(depth=1.), '停損1.5ATR': dict(slmode=1), '2R就賣': dict(tpR=2.), '不移保本': dict(be=0), '缺口不限大': dict(gmax=99.), '讀法：取最大缺口': dict(pick=1), '讀法：轉強看最新高點': dict(newest=1)}
iso = lambda t: dt.date.fromordinal(int(t) + 719163).isoformat()
X = None


def side(x, short):
    if short: return -x['o'], -x['l'], -x['h'], -x['c'], x['up']
    return x['o'], x['h'], x['l'], x['c'], x['dn']


def one(code):
    x = X[code]; R = []; P = []; sig = {}
    for vn, v in VAR.items():
        p = BASE | v; key = (p['piv'], p['depth'], p['slmode'], p['gmax'], p['costmax'], p['pick'], p['newest'])
        for sh in (False, True):
            if (key, sh) not in sig:
                o, h, l, c, _ = side(x, sh); sig[key, sh] = setups(h, l, c, atr(h, l, c), x['tk'], *key, COST)
        for sh in (False, True):
            o, h, l, c, lock = side(x, sh); E, S = sig[key, sh]; opp = ~np.isnan(sig[key, not sh][0])
            for g in ('前200', '10檔'):
                if g == '10檔' and code not in ME: continue
                T, pl = trades(o, h, l, c, x['tk'], lock, x['bad'], E, S, opp, x['elig'] if g == '前200' else x['base'], p['tpR'], p['be'], p['same']); P.append((g, vn, sh, pl))
                if not len(T): continue
                a, i, j = T[:, 0].astype(int), T[:, 1].astype(int), T[:, 2].astype(int); b, s, ex = T[:, 3], T[:, 4], T[:, 5]; sd = x['day'][i] == x['day'][j]
                R.append(pd.DataFrame(dict(g=g, v=vn, short=sh, code=code, name=x['name'], a=a, i=i, j=j, t=x['day'][i], tj=x['day'][j], slot=x['slot'][i], b=np.abs(b), s=np.abs(s), x=np.abs(ex), why=T[:, 6].astype(int), risk=(b - s) / np.abs(b), gross=(ex - b) / np.abs(b), r=ret(b, ex, sd, sh), r28=ret(b, ex, sd, sh, FEE * .28), bars=j - i)))
    return (pd.concat(R) if R else None), P


def rnd(Q, K=20):
    """每筆交易抽 K 檔同一時間的隨機股票，同樣停損寬度與規則（反向訊號也照用）"""
    key = lambda d, s: d * 100 + s; rng = np.random.default_rng(7); pool = {}
    for c, x in X.items():
        for k, z in zip(key(x['day'], x['slot'])[x['elig']], np.flatnonzero(x['elig'])): pool.setdefault(k, []).append((c, z))
    oppL = {}
    out = np.full((len(Q), K), np.nan); todo = {}
    for n, (d, s) in enumerate(zip(Q.t, Q.slot)):
        L = pool.get(key(d, s))
        if L is None: continue
        for k, u in enumerate(rng.integers(len(L), size=K)): todo.setdefault(L[u][0], []).append((n, k, L[u][1]))
    risk = Q.risk.to_numpy(); sh = Q.short.to_numpy()
    for c, L in todo.items():
        x = X[c]; A = np.array(L)
        for short in (False, True):
            m = sh[A[:, 0]] == short
            if not m.any(): continue
            q = A[m]; o, h, l, cc, lock = side(x, short); o2, h2, l2, c2, _ = side(x, not short); opp = ~np.isnan(setups(h2, l2, c2, atr(h2, l2, c2), x['tk'], 8, .5, 0, .85, 0., 0, 0, COST)[0])
            f = batch(o, h, l, cc, x['tk'], lock, x['bad'], opp, q[:, 2], risk[q[:, 0]]); out[q[:, 0], q[:, 1]] = np.where(np.isnan(f[:, 0]), np.nan, ret(cc[q[:, 2]], f[:, 0], x['day'][q[:, 2]] == x['day'][f[:, 1].astype(int)], short))
    return out


@njit(cache=True)
def batch(o, h, l, c, tk, lock, bad, opp, i, risk):
    r = np.empty((len(i), 2))
    for q in range(len(i)):
        z = i[q]; e = c[z]
        if z + 1 >= len(c): r[q] = np.nan; r[q, 1] = z; continue
        x, j, w = hold(o, h, l, c, tk, lock, bad, opp, z + 1, e, e - abs(e) * risk[q], 3., 1, 0, False); r[q, 0] = x; r[q, 1] = j
    return r


def stat(g):
    r = g.r; m = r.mean(); n = len(g); z = g.groupby('t').r; W, L = r[r > 0].mean(), r[r <= 0].mean(); y = g.groupby(g.d.str[:4]).r.mean(); w = g.why.value_counts(normalize=True)
    return dict(n=n, 勝率=(r > 0).mean(), 平均=m, t=m * n / np.sqrt(((z.sum() - m * z.size()) ** 2).sum()), 未扣成本=g.gross.mean(), 淨R=(r / g.risk).mean(), 毛R=(g.gross / g.risk).mean(), 前半=r[g.d < HALF].mean(), 後半=r[g.d >= HALF].mean(), 賺時=W, 賠時=L, 打平勝率=-L / (W - L), 停損寬=g.risk.median(), 天數=(g.tj - g.t).median(), 停利=w.get(1, 0), 停損=w.get(2, 0), 保本=w.get(3, 0), 反向=w.get(4, 0), 賺年=(y > 0).sum(), 年=len(y), 折28=g.r28.mean(), 最慘=r.min())


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); X = pickle.load(open(f'{SRC}/{TF}.pkl', 'rb'))
    one(next(iter(X)))                      # 先編譯
    with Pool(int(os.environ.get('NP', 4))) as p: Z = p.map(one, list(X), 8)
    Q = pd.concat([z[0] for z in Z if z[0] is not None], ignore_index=True); PL = pd.DataFrame([a for z in Z for a in z[1]], columns=['g', 'v', 'short', 'n']).groupby(['g', 'v', 'short']).n.sum()
    bad = Q.r.isna(); print(TF, '交易', len(Q), '碰到異常日刪除', int(bad.sum())); Q = Q[~bad].reset_index(drop=True); u = {t: iso(t) for t in Q.t.unique()}; Q['d'] = Q.t.map(u); Q.to_pickle(f'{OUT}/{TF}_trades.pkl')
    R = [dict(樣本=g, 規則=v, 方向='空' if s else '多', 掛單=PL[g, v, s], **stat(q)) for (g, v, s), q in Q.groupby(['g', 'v', 'short'], sort=False)]; R = pd.DataFrame(R)
    M = Q[Q.v.isin(['主版本', '成本過濾7%'])].reset_index(drop=True); K = rnd(M); rng = np.random.default_rng(1); C = []
    for (g, v, s), q in M.groupby(['g', 'v', 'short'], sort=False):
        k = K[q.index]; ok = ~np.isnan(k).any(1); k = k[ok]; r = q.r.to_numpy()[ok]; sim = np.array([k[np.arange(len(k)), rng.integers(k.shape[1], size=len(k))].mean() for _ in range(1000)]); C.append(dict(樣本=g, 規則=v, 方向='空' if s else '多', 隨機平均=k.mean(), 贏過隨機=(r.mean() > sim).mean(), 隨機95=np.quantile(sim, .95)))
    R = R.merge(pd.DataFrame(C), how='left', on=['樣本', '規則', '方向']); R.to_csv(f'{OUT}/{TF}_summary.csv', index=False)
    np.save(f'{OUT}/{TF}_rnd.npy', K); pd.set_option('display.width', 350, 'display.max_columns', 40); print(R.sort_values(['樣本', '方向']).round(4).to_string())
