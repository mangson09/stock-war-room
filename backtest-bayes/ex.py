import sys, numpy as np, pandas as pd
pd.set_option('display.width', 250, 'display.max_columns', 40, 'display.max_rows', 400); O = sys.argv[1]; Q = pd.read_pickle(O + '/bars.pkl'); s = pd.read_pickle(O + '/sig.pkl')
A = Q[Q.elig & (Q.p < .48) & (Q['drop'] <= -.1) & ~Q.lim]; A = A[~A.index.isin(s.index)]
b = [-1, -.2, -.15, -.1, -.075, -.05, -.025, 0.01]; x = lambda z: pd.cut(z.low, b)
t = pd.concat([s.groupby(x(s)).agg(n=('w', 'size'), 訊號先5=('w', lambda v: (v == 1).mean()), 訊號破底=('w', lambda v: (v == 2).mean())), A.groupby(x(A)).agg(對照先5=('w', lambda v: (v == 1).mean()), 對照破底=('w', lambda v: (v == 2).mean()))], axis=1); print(t.round(3)); w = t.n / t.n.sum(); print('同樣離底距離加權：訊號 先+5 %.3f 破底 %.3f｜對照 %.3f %.3f' % tuple((t[c] * w).sum() for c in ('訊號先5', '訊號破底', '對照先5', '對照破底')))
d = s[s.tier == '>30']; print('跌>30 週次', d.groupby('wk').agg(n=('r5', 'size'), r5=('r5', 'mean')).sort_values('n', ascending=False).head(8)); print('各週平均為正', (d.groupby('wk').r5.mean() > 0).mean(), d.wk.nunique())
W = s.groupby('wk').agg(n=('r5', 'size'), r5=('r5', 'mean'), D=('D_r5', 'mean')).sort_values('n', ascending=False); print(W.head(12)); print('訊號最多 10 週以外 平均', s[~s.wk.isin(W.index[:10])].r5.mean())
print('先破底者 r5 平均', s[s.w == 2].r5.mean(), 'r10', s[s.w == 2].r10.mean(), '中位天數', s[s.w == 2].wd.median(), ' 5天內跌>5%%: %.3f 跌>10%%: %.3f' % ((s.r5 < -.05).mean(), (s.r5 < -.1).mean()), 'mae<-10%%: %.3f' % (s.mae < -.1).mean())
# 大盤方向（同一時間股票池之後 5 天平均）
print(s.groupby(pd.cut(s.D_r5, [-1, -.02, 0, .02, 1])).agg(n=('r5', 'size'), r5=('r5', 'mean'), win=('r5', lambda v: (v > .0041).mean())))
big = (Q.body >= .015) & (Q['mul'] >= 1.5) & (Q.p < .48) & (Q['drop'] <= -.1)
for c in sys.argv[2].split(','):
    z = Q[big & (Q.code == c)]; print(c, z.name.iloc[0] if len(z) else '', '次數', len(z), '先+5 %.0f%% 破底 %.0f%% r5 %.2f%% r10 %.2f%% 勝率5 %.0f%%' % ((z.w == 1).mean() * 100, (z.w == 2).mean() * 100, z.r5.mean() * 100, z.r10.mean() * 100, (z.r5 > .0041).mean() * 100) if len(z) else '')
z = Q[big & Q.code.isin(sys.argv[2].split(','))]; print('合計', len(z), (z.w == 1).mean(), (z.w == 2).mean(), z.r5.mean(), z.r10.mean(), (z.r5 > .0041).mean())
c = ['d', 'code', 'name', 'sl', 'px', 'p', 'body', 'mul', 'drop', 'exn', 'ttn', 'w', 'wd', 'r1', 'r3', 'r5', 'r10', 'mae', 'mfe']; print(z[z.d >= '2026-09-01'][c].round(3).to_string())
print(s[(s.w == 2) & (s.rank if False else True)].sort_values('r10')[c].groupby('code').head(1).head(25).round(3).to_string())
