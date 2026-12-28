"""事後檢查（回應 ChatGPT C02 第三節第 8 點）：開盤漲停買不到就空著，不看開盤結果遞補"""
from run import *
import run, report
D = Data(f'{W}/panel.npz', f'{W}/dead-rev.json'); c = GRID[578]
for nm, sp in (('2006-2020', FIND), ('2021-2026', FINAL), ('全程', ('2006-03', '2027-01'))):
    KS = D.span(*sp)
    for f in (True, False):
        for mult in (1., 2.):
            nav, _ = D.sim_e(KS, c, mult=mult, log=20000, fill=f); s = stats(*D.monthly(KS, nav), nav, len(nav)); g = np.r_[nav[0], nav[1:] / nav[:-1]] - 1; v = np.cumprod(1 + .3 * g)
            print(nm, '遞補' if f else '不遞補', '成本', mult, '年化', round(s['ann'], 3), '同風險大盤', round(s['same'], 3), '回落', round(s['dd'], 3), 't', round(s['t'], 2), '筆數', len(D.log), '每筆', round(D.log[:, 3].mean(), 4), '| 投入30% 年化', round(v[-1] ** (245 / len(v)) - 1, 3), '回落', round((v / np.maximum.accumulate(v) - 1).min(), 3))
print('\n同一份名單、只把買進往後移（大盤、均線、股票池都不變）')
for nm, sp in (('2006-2020', FIND), ('2021-2026', FINAL), ('全程', ('2006-03', '2027-01'))):
    KS = D.span(*sp)
    for L in (0, 1, 2, 3, 5): nav, _ = D.sim_e(KS, c, log=20000, lag=L); s = stats(*D.monthly(KS, nav), nav, len(nav)); print(nm, '晚', L, '天 年化', round(s['ann'], 3), '同風險大盤', round(s['same'], 3), '回落', round(s['dd'], 3), 't', round(s['t'], 2), '每筆', round(D.log[:, 3].mean(), 4))
