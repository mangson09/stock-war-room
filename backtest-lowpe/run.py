"""主規則、對照、鄰近版本、隨機組合。用法：LP_DATA=.. LP_PE=.. python3 run.py 輸出資料夾"""
import sys, os, json, csv
import numpy as np
from multiprocessing import Pool
import lib
from lib import CAL, CI, ND, TR
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
S = lib.load(); PEs, CNT = lib.pe_tables(); pos = {c: j for j, c in enumerate(S['code'])}
RR = TR[1:] / TR[:-1] - 1
PER = {'前段 2006–2014': ('2005-12-30', '2014-12-31'), '後段 2015–2026': ('2014-12-31', '2026-12-21')}
ME = [i for i in range(ND - 1) if CAL[i][:7] != CAL[i + 1][:7]]
MID = [CI[d] for d in PEs if d in CI and CI[d] not in set(ME)]
CSV = np.cumsum(S['VAL'], 0); CNTB = np.cumsum(S['TRD'], 0); R0 = S['R']
IND = np.array([lib.meta['ind'].get(c, '其他') for c in S['code']])
def info(i, minval=2e7, vw=252):
    """選股日 i 收盤後看得到的資料：合格股票、本益比、波動"""
    pe = np.full(len(S['code']), np.nan); 
    for c, v in PEs.get(CAL[i], {}).items():
        if c in pos: pe[pos[c]] = v
    with np.errstate(all='ignore'): sd = np.nanstd(R0[max(0, i - vw + 1):i + 1], axis=0); n = np.isfinite(R0[max(0, i - vw + 1):i + 1]).sum(0)
    base = (CSV[i] - CSV[i - 20]) / 20 >= minval; base &= (CNTB[i] >= 200) & S['TRD'][i] & (n >= vw * .75)
    return base, np.where(pe > 0, pe, np.nan), sd
def pct(x, ok): r = np.full(len(x), np.nan); k = np.where(ok)[0]; o = np.argsort(np.argsort(x[k], kind='stable')); r[k] = (o + .5) / len(k); return r
def rank(i, mode='both', cap=0, **kw):
    base, pe, sd = info(i, **kw); ok = base & np.isfinite(pe) & np.isfinite(sd); a, b = pct(pe, ok), pct(sd, ok)
    s = {'both': a + b, 'pe': a, 'vol': b}[mode]; k = np.where(ok)[0]; k = k[np.argsort(s[k], kind='stable')]
    if cap:
        c = {}; q = []
        for j in k:
            c[IND[j]] = c.get(IND[j], 0) + 1
            if c[IND[j]] <= cap: q.append(j)
        k = q
    return list(k)
def dates(p, months=(2, 5, 8, 11), mid=False):
    i0, i1 = CI[PER[p][0]], CI[PER[p][1]]; D = [i for i in (MID if mid else ME) if i0 < i < i1 and int(CAL[i][5:7]) in months]
    return i0, i1, [i0] + sorted(D)
def go(p, N=20, k=1., months=(2, 5, 8, 11), mid=False, **kw):
    i0, i1, D = dates(p, months, mid); P = {i: rank(i, **kw) for i in D if CAL[i] in PEs}; n, st = lib.simulate(S, P, i0, i1, N, k); return n, st, P
def judge(n, p):
    i0, i1 = CI[PER[p][0]], CI[PER[p][1]]; r = RR[i0:i1]; v = lib.vol(n) / lib.vol(lib.mix(r, 1)); w = lib.same_dd(r, lib.mdd(n)); f = lib.mix(r, v); g = lib.mix(r, w)
    return dict(年化=lib.cagr(n), 最大回落=lib.mdd(n), 波動=lib.vol(n), 同波動比重=v, 同波動年化=lib.cagr(f), 同波動回落=lib.mdd(f), 同回落比重=w, 同回落年化=lib.cagr(g))
_G = {}
def rnd(seed):
    g = np.random.default_rng(seed); i0, i1, C = _G['x']; n, _ = lib.simulate(S, {i: list(g.permutation(c)[:60]) for i, c in C.items()}, i0, i1, 20); return lib.cagr(n), lib.mdd(n), lib.vol(n)
if __name__ == '__main__':
    J = {}; navs = {}
    # 資料涵蓋率
    rows = []
    for i in dates('前段 2006–2014')[2] + dates('後段 2015–2026')[2][1:]:
        t = PEs.get(CAL[i], {}); base, pe, sd = info(i); inT = np.array([c in t for c in S['code']])
        rows.append([CAL[i], CNT.get(('twse', CAL[i]), 0), CNT.get(('tpex', CAL[i]), 0), int(base.sum()), int((base & inT).sum()), int((base & np.isfinite(pe)).sum()), int((base & S['dead']).sum()), int((base & S['dead'] & inT).sum())])
    csv.writer(open(OUT + '/涵蓋率.csv', 'w', encoding='utf-8-sig')).writerows([['選股日', '上市表檔數', '上櫃表檔數', '池子(未看本益比)', '其中有表', '有正本益比', '池中後來下市', '其中有表']] + rows)
    V = {'主規則': {}, '主規則 成本加倍': dict(k=2.), '只看本益比': dict(mode='pe'), '只看低波動': dict(mode='vol')}
    NB = {'10 檔': dict(N=10), '30 檔': dict(N=30), '每月換': dict(months=tuple(range(1, 13))), '1/4/7/10 月換': dict(months=(1, 4, 7, 10)), '3/6/9/12 月換': dict(months=(3, 6, 9, 12)), '晚半個月選': dict(months=(3, 6, 9, 12), mid=True), '波動看 120 天': dict(vw=120), '池子 5,000 萬': dict(minval=5e7), '同產業最多 5 檔': dict(cap=5)}
    T = []; led = []
    for p in PER:
        i0, i1, D = dates(p)
        for nm, kw in {**V, **NB}.items():
            n, st, P = go(p, **kw); j = judge(n, p); j['年換手'] = st['turn'] / 2 / ((i1 - i0) / 243); T.append([p, nm] + list(j.values())); J[p + '|' + nm] = j; navs[p + '|' + nm] = n
            if nm == '主規則': led += [[CAL[i], k + 1, S['code'][x], S['name'][x], '已下市' if S['dead'][x] else '', PEs[CAL[i]][S['code'][x]], round(float(info(i)[2][x] * 243 ** .5), 4), IND[x]] for i, l in P.items() for k, x in enumerate(l[:20])]; J[p + '|持股數'] = [int(h[1]) for h in st['hold']]
        pool = {i: rank(i) for i in D}; L = max(len(x) for x in pool.values())
        # 股票池等權：每次把整池都買進
        n = np.ones(i1 - i0 + 1); ds = D + [i1]
        for a, b in zip(ds[:-1], ds[1:]): js = pool[a]; seg = (S['F'][a:b + 1, js] / S['F'][a, js]).mean(1); n[a - i0:b - i0 + 1] = n[a - i0] * seg
        navs[p + '|股票池等權(不扣成本)'] = n; J[p + '|股票池等權(不扣成本)'] = judge(n, p); T.append([p, '股票池等權(不扣成本)'] + list(J[p + '|股票池等權(不扣成本)'].values()) + [''])
        navs[p + '|大盤含息'] = lib.mix(RR[i0:i1], 1); J[p + '|大盤含息'] = judge(navs[p + '|大盤含息'], p); T.append([p, '大盤含息'] + list(J[p + '|大盤含息'].values()) + [''])
        _G['x'] = (i0, i1, pool)
        with Pool(4) as q: Z = np.array(q.map(rnd, range(1000), 25))
        m = J[p + '|主規則']; J[p + '|隨機'] = dict(中位=float(np.median(Z[:, 0])), p5=float(np.quantile(Z[:, 0], .05)), p95=float(np.quantile(Z[:, 0], .95)), 贏過=float((Z[:, 0] < m['年化']).mean()), 回落中位=float(np.median(Z[:, 1])))
        # 逐年
        for y in range(int(CAL[i0 + 1][:4]), int(CAL[i1][:4]) + 1):
            a = max(i for i in range(ND) if CAL[i][:4] < str(y)); b = max(i for i in range(ND) if CAL[i][:4] == str(y)); o = [p, y]
            for nm in ('主規則', '大盤含息', '股票池等權(不扣成本)', '只看本益比', '只看低波動'): s = navs[p + '|' + nm][a - i0:b - i0 + 1]; s = s / s[0]; o += [s[-1] - 1, lib.mdd(s)]
            s = lib.mix(RR[a:b], m['同波動比重']); o += [s[-1] - 1, lib.mdd(s)]; J.setdefault('逐年', []).append(o)
        # 超額報酬的不確定性：對同波動指數＋現金，60 日區塊重抽
        x = navs[p + '|主規則']; d = np.log(x[1:] / x[:-1]) - np.log1p(m['同波動比重'] * RR[i0:i1]); g = np.random.default_rng(7); nb = len(d) // 60 + 1
        B = [d[(g.integers(0, len(d) - 60, nb)[:, None] + np.arange(60)).ravel()].mean() * 243 for _ in range(4000)]; J[p + '|超額區間'] = [float(np.quantile(B, q)) for q in (.025, .5, .975)]
        # 總資金最多賠 10%：放 f 比例、其餘現金，每天調回同比例
        for nm in ('主規則', '大盤含息'): r = navs[p + '|' + nm]; r = r[1:] / r[:-1] - 1; w = lib.same_dd(r, -.10); J[p + '|10%回落|' + nm] = [w, lib.cagr(lib.mix(r, w))]
    csv.writer(open(OUT + '/主表.csv', 'w', encoding='utf-8-sig')).writerows([['期間', '版本', '年化', '最大回落', '波動', '同波動比重', '同波動年化', '同波動回落', '同回落比重', '同回落年化', '年換手(倍)']] + [[(round(x, 4) if isinstance(x, float) else x) for x in r] for r in T])
    csv.writer(open(OUT + '/逐年.csv', 'w', encoding='utf-8-sig')).writerows([['期間', '年'] + [a + b for a in ('主規則', '大盤', '股票池', '只看本益比', '只看低波動', '同波動指數加現金') for b in ('報酬', '年內最大回落')]] + [[(round(float(x), 4) if isinstance(x, float) else x) for x in r] for r in J['逐年']])
    csv.writer(open(OUT + '/每季選股名單.csv', 'w', encoding='utf-8-sig')).writerows([['選股日', '名次', '代號', '名稱', '下市', '本益比', '年化波動', '產業']] + led)
    for p in PER: i0, i1, _ = dates(p); csv.writer(open(OUT + f'/每日淨值_{p[:2]}.csv', 'w', encoding='utf-8-sig')).writerows([['日期', '主規則', '大盤含息']] + [[CAL[i0 + k], round(float(a), 5), round(float(b), 5)] for k, (a, b) in enumerate(zip(navs[p + '|主規則'], navs[p + '|大盤含息']))])
    json.dump(J, open(OUT + '/摘要.json', 'w'), ensure_ascii=False, indent=1, default=float)
    for r in T: print(r[0][:2], r[1], *[f'{x*100:.1f}' if isinstance(x, float) else x for x in r[2:]])
    for k, v in J.items():
        if any(s in k for s in ('隨機', '區間', '10%', '持股')): print(k, v)
