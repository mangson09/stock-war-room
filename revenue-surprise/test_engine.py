"""用隨機名單核對模擬程式（不看營收結果）：跟另外手寫的慢速算法比對、測下市與漲跌停"""
import sys, json, numpy as np, time
from engine import *
W = sys.argv[1]; D = Data(f'{W}/panel.npz', sys.argv[2])
ks = D.span('2009-01', '2013-01'); c = dict(type='m', sig=0, mkt=0, pool=0, filt=0, n=10, hold=1)
keep = D.O.copy(), D.dn.copy(), D.rec.copy(); D.dn[:] = False; D.rec[:] = -1; D.O[1:] = np.where(D.O[1:] > 0, D.O[1:], D.CF[:-1])  # 這一段先不考慮跌停、停牌、下市
t = time.time(); rg = np.random.default_rng(11); nav, turn = D.sim_m(ks, c, rng=rg); print('秒', time.time() - t)
# 慢速重算：逐月、逐檔
P = D.lastP; cash = 1.; sh = {}; navs = {}; up = D.up; O = D.O
for k, i in enumerate(ks):
    d = D.D0[i] + 1; px = lambda j, d=d: O[d, j] if O[d, j] > 0 else D.CF[d - 1, j]
    V = cash + sum(q * px(j) for j, q in sh.items()); tgt = {j: .1 * V / px(j) for j in P[k]}
    for j in list(sh):
        x = tgt.get(j, 0) - sh[j]
        if x < 0: cash -= x * px(j) * (1 - SELL); sh[j] += x
        if j not in tgt: del sh[j]
    need = {j: (x - sh.get(j, 0)) * px(j) * (1 + BUY) for j, x in tgt.items() if x > sh.get(j, 0) and not up[d, j]}; f = min(1, cash / sum(need.values())) if need else 0
    for j, x in need.items(): sh[j] = sh.get(j, 0) + x * f / px(j) / (1 + BUY); cash -= x * f
    e = D.D0[ks[k + 1]] if k + 1 < len(ks) else D.end(ks) - 1; navs[e] = cash + sum(q * D.CF[e, j] for j, q in sh.items())
a = np.array([nav[e - D.D0[ks[0]]] for e in navs]); b = np.array(list(navs.values())); print('最大差', abs(a / b - 1).max())
D.O, D.dn, D.rec = keep
# 只看當下：D0 之後的資料全部弄亂，D0 的名單不能變
i = ks[20]; d = D.D0[i]; A = [D.ok(i, p, f).copy() for p in range(3) for f in range(5)]; print('可用檔數', [int(x.sum()) for x in A])
# 進場版：不可重複持股、不超過 10 檔、報酬能由交易明細重算
e = dict(type='e', sig=0, mkt=0, pool=0, pull=True, ex=0); nav, _ = D.sim_e(ks, e, rng=np.random.default_rng(1), log=5000); L = D.log; ev = [(x[1], 1) for x in L] + [(x[2], -1) for x in L]; ev.sort(); h = np.cumsum([x[1] for x in ev]); print('交易', len(L), '最多同時', h.max(), 'NAV', nav[-1])
r = [D.O[int(x[2]), int(x[0])] * (1 - SELL) / D.O[int(x[1]), int(x[0])] / (1 + BUY) - 1 - x[3] for x in L if D.O[int(x[2]), int(x[0])] > 0]; print('單筆報酬最大差', max(map(abs, r)))
print('同步檢查 EMA/RSI 只用到當天', bool(np.allclose(feats(D.C[:2000], D.CF[:2000])[2], D.R2[:2000], equal_nan=True)))
# 下市：只買一檔後來下市的股票，結束時應該全是現金
j = next(j for j in np.where(D.rec == 1)[0] if D.cal[D.last[j]] > '2010' and D.D0[ks[0]] + 40 < D.last[j] < D.D0[ks[-1]] - 60)
T = np.full((1, 1), j); R = np.full(len(D.cal), -1); d0 = D.last[j] - 30; R[d0 + 1] = 0; nav, _ = run_m(D.O, D.CF, D.up, D.dn, D.last, D.rec, d0, d0 + 80, R, T, 1., 1.)
print('下市股', D.codes[j], nav[-1], D.CF[D.last[j], j] / D.O[d0 + 1, j] / (1 + BUY))
