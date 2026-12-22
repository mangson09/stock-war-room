"""日線：和大盤比、帳戶模擬、分年、集中度。用法：MINE=… python3 post.py <資料夾 out> <結果資料夾> <tr.json 含息加權指數>"""
import sys, os, json, pickle, datetime as dt
import numpy as np, pandas as pd
SRC, RES, TRF = sys.argv[1:4]; X = pickle.load(open(SRC + '/D.pkl', 'rb')); Q0 = pd.read_pickle(RES + '/D_trades.pkl'); K = np.load(RES + '/D_rnd.npy')
TR = json.load(open(TRF)); td = np.array([dt.date.fromisoformat(d).toordinal() - 719163 for d in sorted(TR)]); tv = np.array([TR[d] for d in sorted(TR)])
M = Q0[Q0.v.isin(['主版本', '成本過濾7%'])].reset_index(drop=True); at = lambda t: tv[np.searchsorted(td, t, 'right') - 1]


def acct(q, slots, seed=0):
    """每筆固定占帳戶 1/slots（以前一天淨值算），滿了就跳過；同一天太多就隨機取"""
    q = q.sample(frac=1, random_state=seed).sort_values('t', kind='stable'); D = td[(td >= q.t.min()) & (td <= q.tj.max())]; by = {t: g for t, g in q.groupby('t')}; cash = 1.; pos = []; nav = []; exp = []; eq = 1.; took = 0
    for t in D:
        pos2 = []
        for p in pos:
            if p['tj'] <= t: cash += p['w'] * (1 + p['r'])
            else: pos2.append(p)
        pos = pos2
        if t in by:
            for z in by[t].itertuples():
                if len(pos) >= slots: break
                w = min(eq / slots, cash)
                if w <= 0: break
                took += 1
                if z.tj <= t: cash += w * z.r; continue
                x = X[z.code]; pos.append(dict(w=w, r=z.r, tj=z.tj, day=x['day'], c=x['c'], b=z.b)); cash -= w
        mv = sum(p['w'] * p['c'][np.searchsorted(p['day'], t, 'right') - 1] / p['b'] for p in pos); eq = cash + mv; nav.append(eq); exp.append(mv / eq)
    s = pd.Series(nav, index=pd.to_datetime(D, unit='D')); m = s.resample('ME').last().pct_change().dropna(); yrs = len(s) / 245; e = float(np.mean(exp)); tr = pd.Series(at(D), index=s.index); b = (1 + (tr.pct_change().fillna(0) * np.r_[0, exp[:-1]])).cumprod()
    dd = lambda z: (z / z.cummax() - 1).min()
    return dict(格數=slots, 成交=took, 年報酬=s.iloc[-1] ** (1 / yrs) - 1, 最大回檔=dd(s), 最差月=m.min(), 月5pct=(m >= .05).sum(), 月數=len(m), 平均持股=e, 同持股大盤年=b.iloc[-1] ** (1 / yrs) - 1, 同持股大盤回檔=dd(b), 大盤年=(tr.iloc[-1] / tr.iloc[0]) ** (1 / yrs) - 1, 大盤回檔=dd(tr))


pd.set_option('display.width', 300, 'display.max_columns', 40); B = []
for (g, v), q in M[~M.short].groupby(['g', 'v'], sort=False):
    k = np.nanmean(K[q.index], 1); q = q.assign(ex=q.r - k, tr=at(q.tj.to_numpy()) / at(q.t.to_numpy()) - 1); e = q.r - q.tr
    ct = lambda z: z.mean() / (np.sqrt(((z - z.mean()).groupby(q.t).sum() ** 2).sum()) / len(z)); s = np.sort(q.r)[::-1]
    print(f'{g} {v} 筆數{len(q)} 平均{q.r.mean():.4f} 同期大盤{q.tr.mean():.4f} 贏大盤{e.mean():.4f} t={ct(e):.2f} 前半{e[q.d < "2015"].mean():.4f} 後半{e[q.d >= "2015"].mean():.4f}｜贏隨機{q.ex.mean():.4f} t={ct(q.ex.fillna(0)):.2f}｜拿掉最賺10筆 {s[10:].mean():.4f} 最賺5% {s[int(len(s) * .05):].mean():.4f} 中位{np.median(s):.4f} 平均曆日 {(q.tj - q.t).mean():.0f} 檔數 {q.code.nunique()} 天數 {q.t.nunique()}')
    for a, z in (('全期', q), ('2015起', q[q.d >= '2015']), ('2005-14', q[q.tj < 16436])):
        for n in (5, 10): R = [acct(z, n, i) for i in range(5)]; B.append(dict(樣本=g, 規則=v, 期間=a, **pd.DataFrame(R).median().to_dict()))
    if v == '主版本': y = q.groupby(q.d.str[:4]).agg(n=('r', 'size'), 平均=('r', 'mean'), 勝率=('r', lambda r: (r > 0).mean()), 同期大盤=('tr', 'mean')); y.to_csv(f'{RES}/D_分年_{g}.csv'); print(y.round(3).T.to_string())
B = pd.DataFrame(B); B.to_csv(RES + '/D_account.csv', index=False); print(B.round(3).to_string())
q = Q0[(Q0.g == '10檔') & (Q0.v == '主版本') & ~Q0.short].sort_values('t'); q['出'] = [dt.date.fromordinal(int(v) + 719163).isoformat() for v in q.tj]; print(q[['name', 'd', '出', 'b', 's', 'x', 'why', 'r']].tail(12).round(3).to_string())
