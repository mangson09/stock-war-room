import sys, numpy as np, pandas as pd
pd.set_option('display.width', 300, 'display.max_columns', 40, 'display.max_rows', 300); OUT = sys.argv[1]; COST = .0041; HALF = '2025-05-01'
Q = pd.read_pickle(OUT + '/bars.pkl'); Q['wk'] = pd.to_datetime(Q.d).dt.strftime('%G%V'); Q['y'] = Q.d.str[:4]
def tier(x): return pd.cut(-x, [-9, .05, .10, .15, .20, .30, 9], labels=['<5', '5-10', '10-15', '15-20', '20-30', '>30'])
Q['tier'] = tier(Q['drop']).astype(str); red = Q.p < .48
def big(m=1.5, b=.015): return (Q.body >= b) & (Q['mul'] >= m)
def ct(x, wk):
    x = x.dropna(); wk = wk[x.index]; m = x.mean(); g = (x - m).groupby(wk).sum(); return m / np.sqrt((g ** 2).sum()) * len(x) if len(g) > 2 else np.nan
S0 = big() & red & (Q['drop'] <= -.10)
Q['S'] = S0
# 第一根／連兩根
prev = Q.groupby('code').S.shift(1, fill_value=False); any5 = sum(Q.groupby('code').S.shift(k, fill_value=False).astype(int) for k in range(1, 6)) > 0
Q['ord'] = np.where(prev, '連兩根', np.where(any5, '5根內重複', '第一根'))
key = ['d', 'sl']
def ctrl(U, cols, name):
    pool = U; g = pool.groupby(cols)[['r1', 'r3', 'r5', 'r10', 'mae']].mean(); g.columns = [f'{name}_{c}' for c in g.columns]; return g
def line(n, s, extra=()):
    o = dict(組=n, n=len(s), 檔=s.code.nunique())
    for k in (1, 3, 5, 10): o[f'd{k}%'] = s[f'r{k}'].mean() * 100
    o['5中位'] = s.r5.median() * 100; o['5勝率(扣成本)'] = (s.r5 > COST).mean() * 100; o['5漲%'] = (s.r5 > 0).mean() * 100; o['5淨'] = (s.r5.mean() - COST) * 100; o['t淨'] = ct(s.r5 - COST, s.wk)
    o['最深中位'] = s.mae.median() * 100; o['先+5'] = (s.w == 1).mean() * 100; o['先破底'] = (s.w == 2).mean() * 100
    if 'A_r5' in s: x = s.r5 - s.A_r5; o['贏甲5'] = x.mean() * 100; o['t甲'] = ct(x, s.wk); o['贏甲10'] = (s.r10 - s.A_r10).mean() * 100; x = s.r5 - s.D_r5; o['贏丁5'] = x.mean() * 100; o['t丁'] = ct(x, s.wk)
    return o
for un, um in (('前200', Q.elig), ('全部', pd.Series(True, Q.index))):
    U = Q[um & ~Q.lim]; A = U[(U.p < .48) & ~U.S]; ga = ctrl(A, key + ['tier'], 'A'); gd = ctrl(U, key, 'D')
    J = U.join(ga, on=key + ['tier']).join(gd, on=key); s = J[J.S]; L = (J.body >= .015) & (J['mul'] >= 1.5)
    print('\n=====', un, '訊號', len(s), '漲停買不到', int((Q[um].S & Q[um].lim).sum()), '有甲組可比', int(s.A_r5.notna().sum()), '週數', s.wk.nunique())
    R = [line('主版本', s), line('甲 同跌深紅身沒訊號', J[(J.p < .48) & ~J.S & (J['drop'] <= -.10)]), line('乙 長棒跌深但機率≥.48', J[L & (J['drop'] <= -.10) & (J.p >= .48)]), line('丙 所有長棒', J[L]), line('丁 全部', J)]
    print(pd.DataFrame(R).round(2).to_string())
    print('下一根開盤買 5天淨 %.2f 10天淨 %.2f' % ((s.n5.mean() - COST) * 100, (s.n10.mean() - COST) * 100))
    R = [line('前半', s[s.d < HALF]), line('後半', s[s.d >= HALF])] + [line(y, g) for y, g in s.groupby('y')]; print(pd.DataFrame(R).round(2).to_string())
    R = [line(k, g) for k, g in s.groupby('ord')] + [line('跌' + k, g) for k, g in s.groupby('tier')] + [line('▲有', s[s.ex]), line('▲無', s[~s.ex]), line('TT翻多有', s[s.tt]), line('TT翻多無', s[~s.tt]), line('▲+TT', s[s.ex & s.tt]), line('只▲', s[s.ex & ~s.tt]), line('只TT', s[~s.ex & s.tt]), line('都沒有', s[~s.ex & ~s.tt]), line('▲同一根', s[s.exn]), line('第一根+▲', s[s.ex & (s.ord == '第一根')])]
    print(pd.DataFrame(R).round(2).to_string())
    r = J.p < .48; g = J.body > 0; d = J['drop']; bb = lambda m, b=.015: (J.body >= b) & (J['mul'] >= m)
    V = {'不要求跌深': bb(1.5) & r, '機率≤.10': bb(1.5) & (J.p <= .10) & (d <= -.1), '2倍': bb(2) & r & (d <= -.1), '3倍': bb(3) & r & (d <= -.1), '棒≥3%': bb(0, .03) & r & (d <= -.1), '跌≥5': bb(1.5) & r & (d <= -.05), '跌≥15': bb(1.5) & r & (d <= -.15), '跌≥20': bb(1.5) & r & (d <= -.20), '所有▲(不管長棒)': J.exn, '所有TT翻多(不管長棒)': J.ttn}
    print(pd.DataFrame([line(k, J[m]) for k, m in V.items()]).round(2).to_string())
    if un == '前200': J[J.S].to_pickle(OUT + '/sig.pkl')
