"""看完最後驗證之後的挑毛病檢查（事後做的，不用來改規則）"""
import json, numpy as np, os
import run, report
from run import *
D = Data(f'{W}/panel.npz', f'{W}/dead-rev.json'); run.D = D; F = json.load(open(f'{OUT}/find.json')); R = json.load(open(f'{OUT}/final.json'))['res']; out = {}
ALL = ('2006-03', '2027-01'); print('個別校正後 p', {i: F['p'][i] for i in F['pick']})
for i in (578, 328):
    c = GRID[i]; print('\n==', i, c)
    for per in ('找方法2006-2020', '驗證2021-2026'):
        o = R[f'{per}|組合{i}']; print(per, {y: [round(x, 2) for x in v] for y, v in o['years'].items()}); print('  最賺', [(b['code'], b['name'], b['buy'], b['sell'], round(b['ret'], 2)) for b in o['best']], '\n  最賠', [(b['code'], b['name'], b['buy'], b['sell'], round(b['ret'], 2)) for b in o['worst']], '前5筆占比', round(o['top5share'], 3))
    for nm, sp in (('找', FIND), ('驗', FINAL)):
        KS = D.span(*sp); d0 = D.D0[KS[0]]
        def go(**k): nav, _ = D.sim(KS, c, **k); s = stats(*D.monthly(KS, nav), nav, len(nav)); return round(float(s['ann']), 3), round(float(s['same']), 3), round(float(s['dd']), 3), round(float(s['t']), 2)
        print(nm, '原', go(), '成本2倍', go(mult=2.), '3倍', go(mult=3.))
        T = report.trades(D, KS, c); hit = {(int(a), int(b)) for a, b in T[np.argsort(-T[:, 3])[:10], :2]}; keep = [s.copy() for s in D.sig]
        for a, b in hit:                       # 拿掉最賺的 10 筆：那個月當作沒有這個訊號
            k = max(q for q in KS if D.D0[q] < b); D.sig[c['sig']][k, a] = np.nan
        print('  拿掉最賺10筆', go()); D.sig = keep
        # 晚幾天買：把 D0 往後移
        base = list(D.D0)
        for L in (1, 3, 5, 10): D.D0 = [min(x + L, len(D.cal) - 2) if x >= 0 else x for x in base]; print('  晚', L, '天', go()); D.D0 = list(base)
    KS = D.span(*ALL); nav, _ = D.sim(KS, c); r, m = D.monthly(KS, nav); s = stats(r, m, nav, len(nav)); d0 = D.D0[KS[0]]; g = np.r_[nav[0], nav[1:] / nav[:-1]] - 1; gm = D.tr[d0:d0 + len(nav)]; gm = np.r_[0, gm[1:] / gm[:-1] - 1]
    print('全程', {k: round(float(v), 3) for k, v in s.items()}, report.drawdown(D, d0, nav)); a = [k for k, x in enumerate(D.cal[d0:d0 + len(nav)]) if x[:4] == '2008']
    for w in (1, .5, .35, .3, .25, .2):
        v = np.cumprod(1 + w * g); dd = (v / np.maximum.accumulate(v) - 1).min(); rm = w * r; h = report.drawdown(D, d0, v); print('  投入', w, '年化', round(v[-1] ** (245 / len(v)) - 1, 3), '回落', round(dd, 3), '月≥5%', int((rm >= .05).sum()), len(rm), '月賠', round((rm < 0).mean(), 2), '最差月', round(rm.min(), 3), '2008', round(np.prod(1 + w * g[a]) - 1, 3), h['peak'], h['trough'], h['recover'], '吐回', h['giveback'] and round(h['giveback'], 2))
    lo, hi = 0., 1.
    for _ in range(30):
        q = (lo + hi) / 2; v = np.cumprod(1 + q * gm); lo, hi = (q, hi) if (v / np.maximum.accumulate(v) - 1).min() > -.1 else (lo, q)
    v = np.cumprod(1 + lo * gm); print('  指數壓10%', round(lo, 3), round(v[-1] ** (245 / len(v)) - 1, 4), '指數2008', round(np.prod(1 + gm[a]) - 1, 3), '指數全程', round(np.prod(1 + gm) ** (245 / len(gm)) - 1, 3), report.drawdown(D, d0, np.cumprod(1 + gm)))
    # 重抽 12 個月一塊，看回落會不會比歷史更慘
    rg = np.random.default_rng(1); n = len(g); L = []
    for _ in range(2000): ix = (rg.integers(0, n, n // 120 + 1)[:, None] + np.arange(120)).ravel()[:n] % n; v = np.cumprod(1 + .3 * g[ix]); L.append((v / np.maximum.accumulate(v) - 1).min())
    print('  投入30%、重抽回落 中位/最差5%', np.quantile(L, [.5, .05]).round(3))
# 全部 624 組在驗證段的樣子（只描述，不挑）
run.KS = D.span(*FINAL); D.sim(run.KS, GRID[0]); D.sim(run.KS, GRID[-1]); S = pool_map(one, range(len(GRID)), 8); S = [x[0] for x in S]; g = np.array([s['ann'] - s['same'] for s in S]); t = np.array([s['t'] for s in S]); tf = np.array(F['t']); rk = lambda x: np.argsort(np.argsort(x))
print('\n驗證段 624 組：贏同波動大盤', (g > 0).sum(), 't>0', (t > 0).sum(), '找方法與驗證的 t 名次相關', np.corrcoef(rk(tf), rk(t))[0, 1].round(2))
for k, L in (('sig', range(4)), ('mkt', range(3)), ('pool', range(2)), ('type', 'me')): print(k, [(v, round(float(np.median(g[[i for i, c in enumerate(GRID) if c[k] == v]])), 3)) for v in L])
json.dump([{k: float(v) for k, v in s.items()} for s in S], open(f'{OUT}/final-all.json', 'w'))
