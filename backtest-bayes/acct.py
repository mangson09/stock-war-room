"""日線實驗室：入選做法的帳戶、鄰近設定、加不加長紅綠框、獨立重算。python3 acct.py <資料夾>"""
import sys; O_ = sys.argv[1]; sys.argv = ['x', 'D', O_]
import json, numpy as np, pandas as pd
import pick
from pick import E, R, N, filt, dedup, wt, MODE, FAM
from core import *
from lab import wd, WC, rollx, atr, tts
import os
pd.set_option('display.width', 250, 'display.max_columns', 30, 'display.max_rows', 200)
F = json.load(open(O_ + '/D_final.json')); base = (E['drop'] <= -.30) & E.mD
PX = {}
for s in open(os.environ['LD']):
    X = json.loads(s); PX[X['code']] = (np.array([b[0] for b in X['b']]), np.array([b[1:5] for b in X['b']], float), X['name'])
def st(i, mo, c, nm):
    r = np.asarray(R[mo][i, c], float); ok = ~np.isnan(r); r = r[ok]; j = i[ok]; d = E.d.values[j]; h = np.asarray(N[mo][j, c], float); o = [nm]
    for m in (d < '2015', d >= '2015'):
        if m.sum() < 5: o += [m.sum()] + [np.nan] * 5; continue
        a, t, w = wt(r[m][:, None], E.wk.values[j][m]); o += [m.sum(), w, (r[m] > 0).mean() * 100, a[0] * 100, t[0], h[m].mean()]
    return o
co = ['', 'n前', '週前', '勝前', '均前', 't前', '天前', 'n後', '週後', '勝後', '均後', 't後', '天後']; V = E.V2; pa, pc = F['甲 勝率最高'], F['丙 每天賺最多']
i0 = dedup((E.R2 < 25) & V & base)
if os.environ.get('GRID'):
    print('=== 恐慌條件（大盤低10%、個股低30%）下，換訊號；出場用甲／丙'); rows = []
    for nm, m in {'RSI2<25+爆量': (E.R2 < 25) & V, 'RSI2<25 不看量': E.R2 < 25, '長紅綠框': E.S, '長紅綠框+爆量': E.S & V, '長紅綠框+▲': E.S & E.XN, '▲': E.X, 'TT翻多': E['T']}.items():
        i = dedup(m & base)
        for v, n in ((pa, '甲'), (pc, '丙')): rows.append(st(i, int(v['mo']), int(v['c']), nm + '/' + n))
        rows.append(st(i, 1, int(pa['c']), nm + '/甲出場+隔天開盤買')); rows.append(st(i, 1, int(pc['c']), nm + '/丙出場+隔天開盤買'))
    print(pd.DataFrame(rows, columns=co).round(2).to_string())
    print('=== RSI2<25+爆量，鄰近門檻'); rows = []
    for dd in (15, 20, 25, 30, 35, 40):
        i = dedup((E.R2 < 25) & V & E.mD & (E['drop'] <= -dd / 100)); rows += [st(i, int(pa['mo']), int(pa['c']), f'跌{dd}/甲'), st(i, int(pc['mo']), int(pc['c']), f'跌{dd}/丙')]
    i0 = dedup((E.R2 < 25) & V & base); i1 = dedup((E.R2 < 25) & V & (E['drop'] <= -.3) & ~E.mD); rows += [st(i1, int(pa['mo']), int(pa['c']), '大盤沒跌10%/甲'), st(i1, int(pc['mo']), int(pc['c']), '大盤沒跌10%/丙')]
    for mo in range(4):
        for t in range(8): c = t * 60 + 15 * 3; rows.append(st(i0, mo, c + 3, f'{MODE[mo]}/{TG[t][0]}/-20%/40天'))
    for h in range(5): rows.append(st(i0, 1, 45 + h, f'隔天開盤/+5%/-20%/{HD[h]}天')); rows.append(st(i0, 1, 3 * 60 + 45 + h, f'隔天開盤/+15%/-20%/{HD[h]}天'))
    for s in range(4): rows.append(st(i0, 1, s * 15 + 3, f'隔天開盤/+5%/{ST[s]}/40天'))
    print(pd.DataFrame(rows, columns=co).round(2).to_string())
def acct(i, mo, c, slots=10, w=.1, a='2005-01-01', b='2027'):
    cal = wd[(wd >= a) & (wd < b)]; ix = {d: k for k, d in enumerate(cal)}; r = np.asarray(R[mo][i, c], float); h = np.asarray(N[mo][i, c]).astype(int); T = []
    for q, rr, hh in zip(i, r, h):
        d0 = E.d.values[q]
        if np.isnan(rr) or not a <= d0 < b: continue
        D, P, _ = PX[E.code.values[q]]; k = E.i.values[q]; lim = np.zeros(len(D), bool); e, bp = entry(P[:, 0], P[:, 1], P[:, 2], P[:, 3], lim, k, mo, 3)
        if e < 0: continue
        T.append((D[e], -E['drop'].values[q], E.code.values[q], e, min(e + hh, len(D) - 1), bp, rr))
    T.sort(key=lambda x: (x[0], -x[1])); eq = 1.; cash = 1.; pos = []; cur = []; k = 0; nav = []; used = 0
    for d in cal:
        new = []
        while k < len(T) and T[k][0] <= d: new.append(T[k]); k += 1
        for t in new:
            if len(pos) < slots and t[2] not in [p[2] for p in pos] and d in ix: amt = min(w * eq, cash); cash -= amt; pos.append((*t, amt)); used += 1
        keep = []; mv = 0
        for p in pos:
            D, P, _ = PX[p[2]]; xi = p[4]
            if D[xi] <= d: cash += p[7] * (1 + p[6])
            else: j = np.searchsorted(D, d, side='right') - 1; mv += p[7] * P[max(j, p[3]), 3] / p[5]; keep.append(p)
        pos = keep; eq = cash + mv; nav.append(eq)
    nav = np.array(nav); y = len(cal) / 245; return dict(年報酬=(nav[-1] ** (1 / y) - 1) * 100, 最大回落=(nav / np.maximum.accumulate(nav) - 1).min() * 100, 筆數=used, 最差年=0), pd.Series(nav, cal)
print('=== 帳戶'); rows = []
F2 = {k: v for k, v in F.items() if k[0] != '乙'}; F2['事後：隔天開盤買、+10%、-20%、40天'] = dict(mo=1, c=2 * 60 + 45 + 3)
for n, v in F2.items():
    for a, b in (('2005', '2015'), ('2015', '2027'), ('2005', '2027')):
        for w in (.1, .05):
            o, nav = acct(i0, int(v['mo']), int(v['c']), 10, w, a, b); rows.append(dict(方案=n, 期間=a + '-' + b, 每檔=w, **o))
            if a == '2005' and b == '2027' and w == .1: yy = nav.groupby(nav.index.str[:4]).last(); print(n, '分年', (yy / yy.shift(1, fill_value=1) - 1).mul(100).round(1).to_dict())
print(pd.DataFrame(rows).round(2).to_string())
for a, b in (('2005', '2015'), ('2015', '2027')): c = WC[(wd >= a) & (wd < b)]; print('加權指數(不含息)', a, b, round((c[-1] / c[0]) ** (245 / len(c)) * 100 - 100, 1), round((c / np.maximum.accumulate(c) - 1).min() * 100, 1))
# 獨立重算（不用 numba 版）
import random; random.seed(3); bad = 0; nchk = 0
for v in (pa, pc):
    mo, c = int(v['mo']), int(v['c']); tp = TV[c // 60]; sx = c % 60 // 15; ix_ = c % 15 // 5; mh = HD[c % 5]
    for q in random.sample(list(i0), 150):
        x = R[mo][q, c]; D, P, _ = PX[E.code.values[q]]; k = E.i.values[q]; o, h, l, cl = P.T; e = None
        if mo == 2:
            m = (o[k] + cl[k]) / 2
            for j in range(k + 1, min(k + 4, len(cl))):
                if l[j] < m: e, b = j, min(o[j], m); break
        else:
            for j in range(k + 1, min(k + 6, len(cl))):
                if cl[j] > h[k]: e, b = j, cl[j]; break
        if e is None or np.isnan(x): continue
        A = atr(h, l, cl); t = tts(h, l, cl); sp = b * .8 if sx == 3 else b - 2.5 * A[e]; pend = False; z = None
        for j in range(e + 1, len(cl)):
            if pend: z = o[j]; break
            if h[j] > b * (1 + tp): z = max(o[j], b * (1 + tp)); break
            if j - e >= mh or j == len(cl) - 1: z = cl[j]; break
            pend = cl[j] < sp or (ix_ == 1 and t[j] == -1 and t[j - 1] == 1)
        nchk += 1; bad += abs(z / b - 1 - COST - x) > 1e-4
print('獨立重算', nchk, '不符', bad)
k = len(wd) - 1; print('大盤最後', wd[-1], WC[-1], '離60日高', (WC / rollx(np.array(WC), 60, np.max) - 1)[-1])
