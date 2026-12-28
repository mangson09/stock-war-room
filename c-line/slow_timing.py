"""大盤慢速風控：規則見 規則凍結_大盤慢速風控.md。用法 python3 slow_timing.py idx.csv 輸出資料夾
idx.csv 欄位：d 日期, p 加權指數收盤, tr 含息報酬指數（2004-06 以後）"""
import sys, json, numpy as np, pandas as pd
x = pd.read_csv(sys.argv[1], parse_dates=['d']).set_index('d').sort_index(); OUT = sys.argv[2]
p = x.p; ret_all = x.tr.pct_change().where(x.tr.shift(1).notna() & x.tr.notna(), p.pct_change()).fillna(0)
days = p.index; ym = days.to_period('M'); last = pd.Series(days, index=days).groupby(ym).max()
me = p.loc[last.values]                                  # 每月最後一個交易日收盤
vol = p.pct_change().rolling(60).std() * 252 ** .5
def ma(n): return (me > me.rolling(n).mean()).where(me.rolling(n).mean().notna())
SIG = {'主規則_10月均': ma(10), '8月均': ma(8), '12月均': ma(12),
       '200日均線': (p > p.rolling(200).mean()).where(p.rolling(200).mean().notna()).loc[me.index],
       '近6月漲跌': (me > me.shift(6)).where(me.shift(6).notna()), '近12月漲跌': (me > me.shift(12)).where(me.shift(12).notna())}
SIG = {k: v.astype(float) for k, v in SIG.items()}
VT = np.minimum(1, .15 / vol).loc[me.index]
SIG['波動調整'] = VT; SIG['10月均×波動'] = SIG['主規則_10月均'] * VT; SIG['一直持有'] = me * 0 + 1.
pos = {d: i for i, d in enumerate(days)}
def run(sig, a, b, E, cost=1, cash=0.):
    """a~b（含）逐日淨值。月底訊號、下一個交易日收盤成交；期初那天直接照上個月底訊號建立部位"""
    ia, ib = days.searchsorted(pd.Timestamp(a)), days.searchsorted(pd.Timestamp(b), 'right') - 1
    B, S = (.001425 + .0005) * cost, (.001425 + .001 + .0005) * cost
    trade = {}
    for d, s in sig.items():
        if pos[d] + 1 <= ib: trade[pos[d] + 1] = s
    prev = [s for d, s in sig.items() if pos[d] < ia]; r = ret_all.values
    etf, c = 0., 1.; nav = []; turn = 0
    def reb(t):
        nonlocal etf, c, turn
        tot = etf + c; diff = t * tot - etf
        fee = diff * B if diff > 0 else -diff * S
        etf += diff; c -= diff + fee; turn += abs(diff) / tot
    if not np.isnan(prev[-1]): reb(prev[-1] * E)
    cr = cash / 252
    for i in range(ia, ib + 1):
        etf *= 1 + r[i]; c *= 1 + cr
        if i in trade and not np.isnan(trade[i]) and i > ia: reb(trade[i] * E)
        nav.append(etf + c)
    return pd.Series(np.r_[1., nav], index=days[ia - 1:ib + 1]), turn
def stat(n):
    y = (n.index[-1] - n.index[0]).days / 365.25; m = n.resample('ME').last().pct_change(); m.iloc[0] = n[:m.index[0]].iloc[-1] - 1
    dd = n / n.cummax() - 1; u = (n < n.cummax()); lg = u.groupby((~u).cumsum()).sum().max()
    return dict(年化=(n.iloc[-1] ** (1 / y) - 1) * 100, 回落=dd.min() * 100, 最差月=m.min() * 100, 月5=int((m >= .05).sum()), 月10=int((m >= .10).sum()), 月數=len(m), 最長未回本交易日=int(lg))
def fit(sig, a, b, cost=1, cash=0., tgt=.10):
    lo, hi = 0., 1.
    f = lambda E: -(lambda n: (n / n.cummax() - 1).min())(run(sig, a, b, E, cost, cash)[0])
    if f(1.) <= tgt: return 1.
    for _ in range(18):
        m = (lo + hi) / 2
        if f(m) <= tgt: lo = m
        else: hi = m
    return lo
PER = {'前段': ('2005-01-01', '2014-12-31'), '後段': ('2015-01-01', '2026-11-30'), '全段': ('2005-01-01', '2026-11-30')}
rows = []
for k, s in SIG.items():
    for pn, (a, b) in PER.items():
        for cost, cash in ((1, 0.), (2, 0.), (1, .01)):
            n, t = run(s, a, b, 1., cost, cash); full = stat(n); E = fit(s, a, b, cost, cash); q = stat(run(s, a, b, E, cost, cash)[0])
            rows.append(dict(版本=k, 期間=pn, 成本倍數=cost, 現金利率=cash, 全放年化=full['年化'], 全放回落=full['回落'], 年週轉=t / (full['月數'] / 12), 壓到10的比例=E * 100, **{'10%_' + z: v for z, v in q.items()}))
R = pd.DataFrame(rows); R.to_csv(OUT + '/主表.csv', index=False)
pd.set_option('display.width', 250, 'display.max_columns', 40, 'display.float_format', lambda v: '%.2f' % v)
print(R[(R.成本倍數 == 1) & (R.現金利率 == 0)].drop(columns=['成本倍數', '現金利率']).to_string(index=False))
g = R.set_index(['版本', '期間', '成本倍數', '現金利率'])['10%_年化']
win = lambda k, c: [g[k, pn, c, 0.] > g['一直持有', pn, c, 0.] for pn in PER]
J = {'1 主規則三段': win('主規則_10月均', 1), '2 加倍成本三段': win('主規則_10月均', 2)}
nb = {k: win(k, 1) for k in ('8月均', '12月均', '200日均線', '近6月漲跌', '近12月漲跌')}; J['3 鄰近版本'] = {**nb, '全贏數': sum(all(v) for v in nb.values())}
o = {}
for k in ('主規則_10月均', '一直持有'):
    E = fit(SIG[k], '1998-07-01', '2014-12-31'); o[k] = dict(E=E * 100, 壓力段=stat(run(SIG[k], '1998-07-01', '2004-12-31', E)[0]), 後段=stat(run(SIG[k], *PER['後段'], E)[0]), 後段現金1=stat(run(SIG[k], *PER['後段'], E, 1, .01)[0]))
J['4 事前比例'] = o
s = SIG['主規則_10月均']; core = s[(s.index >= '2004-12-01') & (s.index <= '2026-11-30')]; rng = np.random.default_rng(20261228)
def ratio(sig): q = stat(run(sig, *PER['全段'], 1.)[0]); return q['年化'] / -q['回落']
act = ratio(core); sh = np.array([ratio(pd.Series(np.roll(core.values, k), index=core.index)) for k in range(1, len(core))])   # 平移只有這麼多種，全部列舉，等於無限次抽樣
J['5 平移'] = dict(實際=act, 種數=len(sh), 贏過=float((sh < act).mean() * 100), 中位=float(np.median(sh)), 持有月比例=float(core.mean()))
print(json.dumps(J, ensure_ascii=False, indent=1, default=lambda v: v.item() if hasattr(v, 'item') else str(v)))
json.dump(J, open(OUT + '/判定.json', 'w'), ensure_ascii=False, indent=1, default=lambda v: v.item() if hasattr(v, 'item') else str(v))
yr = {k: run(SIG[k], *PER['全段'], 1.)[0] for k in ('主規則_10月均', '一直持有')}; Y = pd.DataFrame({k: v.resample('YE').last().pct_change().fillna(v.resample('YE').last() - 1) * 100 for k, v in yr.items()}); Y.to_csv(OUT + '/逐年.csv'); print(Y.round(1).to_string())
