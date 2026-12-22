"""第十輪統計：python3 band_an.py <band.pkl> <輸出資料夾>，環境變數 MINE"""
import sys, os, numpy as np, pandas as pd
Q = pd.read_pickle(sys.argv[1]); OUT = sys.argv[2]; me = os.environ['MINE'].split(','); pd.set_option('display.width', 300, 'display.max_columns', 40, 'display.max_rows', 300)
C = [f'{s}|{h}|{t}' for s in ('不設', '3%', '低點') for h in (20, 60) for t in ('5', '8', '10', '半')]; P = [('2005–14', '2005', '2015'), ('2015–26', '2015', '2027'), ('全部', '2005', '2027')]
def row(z, c, base=None, dayb=None):
    r = z[c].dropna(); m = r.mean(); W, L = r[r > 0].mean(), r[r <= 0].mean(); g = r.groupby(z.d[r.index]); t = m * len(r) / np.sqrt(((g.sum() - m * g.size()) ** 2).sum()) if len(r) else np.nan
    o = dict(n=len(r), 勝率=(r > 0).mean(), 平均=m * 100, t=t, 賺時=W * 100, 賠時=L * 100, 打平勝率=-L / (W - L), 最慘=r.min() * 100)
    if base is not None: o['隨便一天'] = base[c].mean() * 100
    if dayb is not None: o['比同日池'] = (r - z.d[r.index].map(dayb[c])).mean() * 100
    return o
S = Q[Q.sig & (Q.g3 <= 3)]; E = Q[Q.el]; M = Q[Q.code.isin(me)]; DB = E.groupby('d')[[c for c in C if c[:2] != '低點']].mean(); R = []
for n, z, b in (('前200', S[S.el], E), ('10檔', S[S.code.isin(me)], M)):
    for p, a, e in P + ([('2008', '2008', '2009'), ('2022', '2022', '2023')] if n == '前200' else [('近6月', '2026-06-23', '2027')]):
        f = lambda v: v[(v.d >= a) & (v.d < e)]
        for c in C: R.append(dict(樣本=n, 期間=p, 做法=c, **row(f(z), c, None if c[:2] == '低點' else f(b), DB if c[:2] != '低點' else None)))
R = pd.DataFrame(R); R.to_csv(OUT + '/band.csv', index=False); print(R[R.做法.str.contains('20')].round(3).to_string()); print(R[(R.做法.str.contains('60')) & R.期間.isin(['2005–14', '2015–26', '近6月'])].round(3).to_string())
print('\n年度 不設|20|10'); s = S[S.el]; y = s.groupby(s.d.str[:4])[['不設|20|5', '不設|20|10', '3%|20|10', '低點|20|10']].mean() * 100; y['n'] = s.groupby(s.d.str[:4]).size(); y['隨便一天10'] = E.groupby(E.d.str[:4])['不設|20|10'].mean() * 100; print(y.round(2).to_string())
print('\n3 元限制'); al = Q[Q.sig & Q.el]
def ln(k, z): print(k, {p: (len(f), *[round(f[c].mean() * 100, 2) for c in ('不設|20|5', '不設|20|10', '3%|20|10', '低點|20|10')]) for p, a, e in P[:2] for f in [z[(z.d >= a) & (z.d < e)]]})
ln('不限', al); ln('≤3元', al[al.g3 <= 3]); ln('>3元', al[al.g3 > 3]); [ln(f'≤{g:.0%}', al[al.gap <= g]) for g in (.01, .02, .03)]; ln('>3%', al[al.gap > .03])
b = pd.cut(al.nom, [0, 30, 50, 100, 200, 500, 1000, 1e9], right=False)
for k, z in al.groupby(b): print(k, 'n', len(z), '3元=幾%', round((3 / z.nom).median() * 100, 1), '通過', round((z.g3 <= 3).mean(), 3), '通過組', round(z[z.g3 <= 3]['不設|20|10'].mean() * 100, 2), '沒過', round(z[z.g3 > 3]['不設|20|10'].mean() * 100, 2), '同價隨便買', round(E[(E.nom >= k.left) & (E.nom < k.right)]['不設|20|10'].mean() * 100, 2))
print('\n隔天開盤買'); z = al[al.ngap <= 3]
for t in ('5', '8', '10'): print(t, {p: (len(f), round(f[f'隔天|不設|20|{t}'].mean() * 100, 2)) for p, a, e in P for f in [z[(z.d >= a) & (z.d < e)]]})
w = Q[Q.sig & Q.el & (Q.g3 <= 3)]; print('異常排除', (w['w不設|20|10'] == 9).sum(), '/', len(w), '原因', w['w不設|20|10'].value_counts(normalize=True).round(3).to_dict(), '停損距離中位', w.stopd.median(), '天數', w['d不設|20|10'].mean())
r = S[S.code.isin(me) & (S.d >= '2026-06-23')].sort_values('t'); r = r[['d', 'name', 'nom', 'gap', 'g3', '不設|20|5', '不設|20|10', 'w不設|20|5', 'w不設|20|10', 'd不設|20|5', 'd不設|20|10', '3%|20|5', '3%|20|10', '低點|20|10', 'stopd']]; print(r.round(3).to_string())
r2 = Q[Q.sig & Q.code.isin(me) & (Q.d >= '2026-06-23') & (Q.g3 > 3)][['d', 'name', 'nom', 'g3', '不設|20|10']]; print('超過 3 元'); print(r2.sort_values('d').round(3).to_string()); m = S[S.code.isin(me)]; print(m.groupby('name')['不設|20|10'].agg(['size', 'mean']).round(4))
