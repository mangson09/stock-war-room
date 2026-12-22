"""第一部分：支撐起漲買、壓力賣。用法：python3 run1.py <prep.pkl> <twii.json> <輸出資料夾>"""
import sys, json, pickle, os
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd
from engine import *
PK, TW, OUT = sys.argv[1:4]; os.makedirs(OUT, exist_ok=True)
X = pickle.load(open(PK, 'rb')); START, HALF = '2023-09-01', '2025-05-01'
T = pd.DataFrame(json.load(open(TW)), columns=['d', 'o', 'h', 'l', 'c']).set_index('d')
from prep import tt
T['tt'] = tt(T.h.values.astype(float), T.l.values.astype(float), T.c.values.astype(float))[0]; T['ma60'] = T.c.rolling(60).mean()
prevT = T.shift(1)


def one(code, x, kw={}, hold=10, mode=0, allbars=False):
    s = setup(x, **kw); D, di = x['D'], x['di']; iso = np.array(x['iso'])
    el = D['elig'][di] & (iso[di] >= START) & ~np.isnan(s['tgt']) & ~np.isnan(s['stop'])
    flip = np.r_[False, (x['t15'][1:] == 1) & (x['t15'][:-1] == -1)]
    idx = np.flatnonzero(el if allbars else el & flip)
    if not len(idx): return None
    ei, ep, xi, xp, why = sim(x['O'], x['H'], x['L'], x['C'], di, x['first'], x['last'], x['hour_end'], s['tk'], idx, s['tgt'][idx], s['stop'][idx], hold, mode)
    k = ei >= 0; i = idx[k]; d = di[i]
    return pd.DataFrame(dict(code=code, i=i, ei=ei[k], ep=ep[k], xi=xi[k], xp=xp[k], why=why[k], d=iso[d], ed=iso[di[ei[k]]], es=x['slot'][ei[k]], xd=iso[di[xi[k]]], xs=x['slot'][xi[k]], flip=flip[i], h1=x['t60'][i] == 1, sup=~np.isnan(s['sup'][i]), day=D['td'][d], rank=D['rank'][d], rs=D['c60'][d],
                             tg=s['tgt'][i] / x['C'][i] - 1, sl=1 - s['stop'][i] / x['C'][i], r=net(ep[k], xp[k]), r28=net(ep[k], xp[k], FEE * .28), days=di[xi[k]] - di[ei[k]], dn=D['pc'][d] / D['hi120'][d] - 1))


def allof(**k):
    with ThreadPoolExecutor(4) as p: return pd.concat([z for z in p.map(lambda c: one(c, X[c], **k), X) if z is not None], ignore_index=True)


def st(q):
    if not len(q): return dict(n=0)
    r = q.r.values; w = r > 0
    return dict(n=len(q), win=w.mean(), avg=r.mean(), med=np.median(r), aw=r[w].mean() if w.any() else 0, al=r[~w].mean() if (~w).any() else 0, pf=r[w].sum() / max(1e-9, -r[~w].sum()), days=q.days.mean(), h1=q.r[q.d < HALF].mean(), h2=q.r[q.d >= HALF].mean(), gross=(q.xp / q.ep - 1).mean(), a28=q.r28.mean(), hitT=(q.why == 1).mean(), stop=(q.why == 2).mean())


cal = sorted({d for x in X.values() for d in x['iso'] if d >= START}); ci = {d: i for i, d in enumerate(cal)}
CL = {c: pd.Series(x['C'][x['last']], index=x['iso']).reindex(cal).ffill().values for c, x in X.items()}
OP = None


def port(q, slots=8, w=None, gate=None, fee=FEE):
    """8 檔、每檔 1/8（用前一天淨值），每日收盤計價。"""
    w = w or 1 / slots; q = q.sort_values(['ed', 'es', 'rank'], kind='stable'); byd = {d: g for d, g in q.groupby('ed')}
    cash, pos, eq, prev, tr, last20 = 1., {}, [], 1., [], []
    for d in cal:
        ev = []
        if d in byd: ev = list(byd[d].itertuples())
        def close_until(slot):
            nonlocal cash
            for c, (sh, t) in list(pos.items()):
                if t.xd < d or (t.xd == d and t.xs < slot): cash += sh * t.xp * (1 - fee - TAX); last20.append(t.r); del pos[c]
        for t in ev:
            close_until(t.es)
            if t.code in pos or len(pos) >= slots or (gate and not gate(d, last20)): continue
            v = min(prev * w, cash)
            if v < prev * w * .5: continue
            pos[t.code] = (v / (t.ep * (1 + fee)), t); cash -= v; tr.append(t.Index)
        close_until(99)
        prev = cash + sum(sh * CL[c][ci[d]] for c, (sh, t) in pos.items()); eq.append(prev)
    e = pd.Series(eq, index=cal); return e, tr


def perf(e):
    m = e.groupby(e.index.str[:7]).last(); m = m / m.shift(1).fillna(1) - 1; y = len(e) / 243
    return dict(total=e.iloc[-1] - 1, cagr=e.iloc[-1] ** (1 / y) - 1, dd=(e / e.cummax().clip(lower=1) - 1).min(), mavg=m.mean(), mmed=m.median(), mpos=(m > 0).mean(), m5=(m >= .05).mean(), mworst=m.min(), months=len(m)), m


if __name__ == '__main__':
    A = allof(allbars=True); print('全部可買時點', len(A))
    F = A[A.flip]; V = {
        '主 A：不看日線': F.h1 & F.sup, '主 B：日線也多（三週期共振）': F.h1 & F.sup & (F.day == 1), '主 C：日線是空': F.h1 & F.sup & (F.day == -1),
        '拿掉支撐條件': F.h1, '拿掉支撐條件、日線多': F.h1 & (F.day == 1), '沒碰支撐的': F.h1 & ~F.sup, '拿掉 1 小時條件': F.sup, '1 小時是空': F.sup & ~F.h1, '只有 15 分翻多': F.h1 | True}
    res, sel = {}, {}
    for k, m in V.items(): sel[k] = F[m]; res[k] = st(F[m])
    # 隨機買：同一天、同樣數量、同股票池，同樣賣法
    rng = np.random.default_rng(1); dayi = {d: g.r.values for d, g in A.groupby('d')}; dayb = {d: g.r.values for d, g in A[A.day == 1].groupby('d')}
    for k, pool in (('主 A：不看日線', dayi), ('主 B：日線也多（三週期共振）', dayb)):
        cnt = sel[k].groupby('d').size(); sim_ = np.zeros(1000); tot = 0
        for d, n in cnt.items(): sim_ += pool[d][rng.integers(0, len(pool[d]), (1000, n))].sum(1); tot += n
        sim_ /= tot; res[k].update(rnd=sim_.mean(), pct=(sim_ < res[k]['avg']).mean())
    pd.DataFrame(res).T.to_csv(OUT + '/p1_trades.csv'); pd.set_option('display.width', 250, 'display.max_columns', 40); print(pd.DataFrame(res).T.round(4).to_string())
    P, M, E = {}, {}, {}
    tl = lambda d, _: prevT.tt.get(d, 0) == 1; m60 = lambda d, _: prevT.c.get(d, 0) > prevT.ma60.get(d, 1e9); l20 = lambda d, z: len(z) < 20 or sum(z[-20:]) > 0
    jobs = [('A', '主 A：不看日線', {}), ('B', '主 B：日線也多（三週期共振）', {}), ('C', '主 C：日線是空', {}), ('拿掉支撐', '拿掉支撐條件', {})]
    for a, k in (('A', '主 A：不看日線'), ('B', '主 B：日線也多（三週期共振）')): jobs += [(a + '＋大盤日線多才買', k, dict(gate=tl)), (a + '＋大盤在季線上才買', k, dict(gate=m60)), (a + '＋手續費2.8折', k, dict(fee=FEE * .28)), (a + '＋5檔', k, dict(slots=5))]
    for n, k, kw in jobs:
        e, tr = port(sel[k], **kw); P[n], M[n] = perf(e); P[n]['trades'] = len(tr); P[n]['avgtr'] = F.loc[tr].r.mean(); E[n] = e
    b = T.c.reindex(cal).ffill(); b = b / T.c[T.index < cal[0]].iloc[-1]; P['大盤抱著'], M['大盤抱著'] = perf(b); E['大盤抱著'] = b
    print(pd.DataFrame(P).T.round(4).to_string()); pd.DataFrame(P).T.to_csv(OUT + '/p1_port.csv'); pd.DataFrame(M).to_csv(OUT + '/p1_months.csv'); pd.DataFrame(E).to_csv(OUT + '/p1_equity.csv')
    # 行情
    out = []
    for a, k in (('A', '主 A：不看日線'), ('B', '主 B：日線也多（三週期共振）')):
        q = sel[k]; g = q.d.map(prevT.tt); u = q.d.map(prevT.c > prevT.ma60)
        for n, m in (('大盤日線多', g == 1), ('大盤日線空', g == -1), ('大盤季線上', u == True), ('大盤季線下', u == False)): out.append(dict(v=a, cond=n, **st(q[m])))
        for y, z in q.groupby(q.d.str[:4]): out.append(dict(v=a, cond=y, **st(z)))
        mm = b.groupby(b.index.str[:7]).last().pct_change(); mk = q.d.str[:7].map(mm)
        for n, m in (('大盤月漲>3%', mk > .03), ('大盤月±3%', mk.abs() <= .03), ('大盤月跌>3%', mk < -.03)): out.append(dict(v=a, cond=n, **st(q[m])))
    o = pd.DataFrame(out); o.to_csv(OUT + '/p1_regime.csv'); print(o[['v', 'cond', 'n', 'win', 'avg', 'pf', 'h1', 'h2']].round(4).to_string())
    # 換參數
    out = []
    for n, kw in (('基準', {}), ('支撐範圍 1%', dict(kw=dict(near=.01))), ('支撐範圍 2.5%', dict(kw=dict(near=.025))), ('看 1 天', dict(kw=dict(look=18))), ('看 3 天', dict(kw=dict(look=54))), ('壓力至少 1.5%', dict(kw=dict(gap=.015))), ('壓力至少 3%', dict(kw=dict(gap=.03))), ('壓力至少 5%', dict(kw=dict(gap=.05))), ('抱 3 天', dict(hold=3)), ('抱 5 天', dict(hold=5)), ('抱 20 天', dict(hold=20)), ('盤中碰到就停損', dict(mode=1))):
        q = allof(**kw); q = q[q.h1 & q['sup']]
        for a, z in (('A', q), ('B', q[q.day == 1])): out.append(dict(p=n, v=a, **st(z), port=perf(port(z)[0])[0]['cagr'], dd=perf(port(z)[0])[0]['dd']))
    for n, m in (('強股（60 日漲幅 > 大盤）', None), ('賺賠比 ≥ 1', None), ('賺賠比 ≥ 2', None)):
        q = sel['主 A：不看日線']; mr = q.d.map(prevT.c / prevT.c.shift(60) - 1)
        q = q[q.rs > mr] if '強股' in n else q[q.tg / q.sl >= (1 if '1' in n else 2)]
        for a, z in (('A', q), ('B', q[q.day == 1])): out.append(dict(p=n, v=a, **st(z), port=perf(port(z)[0])[0]['cagr'], dd=perf(port(z)[0])[0]['dd']))
    o = pd.DataFrame(out); o.to_csv(OUT + '/p1_neigh.csv'); print(o[['p', 'v', 'n', 'win', 'avg', 'pf', 'h1', 'h2', 'port', 'dd']].round(4).to_string())
    sel['主 A：不看日線'].to_csv(OUT + '/p1_ledger.csv', index=False)
