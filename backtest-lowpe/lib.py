"""低本益比＋低波動回測的資料矩陣與帳戶引擎。環境變數 LP_DATA＝日線資料夾（longdaily.js、red.js 的輸出），LP_PE＝本益比表資料夾"""
import json, os, glob, gzip
import numpy as np
D = os.environ['LP_DATA']; PE = os.environ['LP_PE']
from datetime import date, timedelta
CAL = [d for d in json.load(open(D + '/cal.json')) if '2004-06-01' <= d <= '2026-12-21']; CI = {d: i for i, d in enumerate(CAL)}; ND = len(CAL)
meta = json.load(open(D + '/meta.json')); TR = np.array([meta['tr'].get(d, np.nan) for d in CAL])
LIM = next(i for i, d in enumerate(CAL) if d >= '2015-06-01')
def load():
    idx = json.load(open(D + '/index.json')); X = np.fromfile(D + '/long.bin').reshape(-1, 7); E = date(1970, 1, 1)
    dn = np.array([(date.fromisoformat(d) - E).days for d in CAL]); n = len(idx)
    R = np.full((ND, n), np.nan); OP = R.copy(); VAL = np.zeros((ND, n)); RAW = R.copy(); GAP = R.copy(); zero = []
    for j, s in enumerate(idx):
        B = X[s['pos']:s['pos'] + s['n']]; k = np.searchsorted(dn, B[:, 0]); ok = k < ND; ok[ok] = dn[k[ok]] == B[ok, 0]; B = B[ok]; k = k[ok]
        if len(k) < 60: continue
        c = B[:, 4]; r = np.zeros(len(k)); r[1:] = c[1:] / c[:-1] - 1
        # 中間缺了 1–4 個交易日（Yahoo 漏抓）時，放寬成幾天漲跌停的複利；缺更久視為停牌，只用一天的漲跌停
        g = np.ones(len(k)); g[1:] = k[1:] - k[:-1]; g[g > 5] = 1; l = np.where(k >= LIM, .10, .07)
        bad = (r > (1 + l) ** g - 1 + .011) | (r < (1 - l) ** g - 1 - .011); bad[0] = False
        for d in meta['red'].get(s['code'], []):
            i = np.searchsorted(k, np.searchsorted(CAL, d))
            if 0 < i < len(k): bad[i] = True
        zero += [(s['code'], CAL[k[i]], r[i]) for i in np.where(bad)[0]]; r[bad] = 0
        R[k, j] = r; OP[k, j] = np.clip(B[:, 1] / c, .8, 1.25); VAL[k, j] = B[:, 5]; RAW[k, j] = B[:, 6]
        gap = np.full(len(k), np.nan); gap[1:] = OP[k[1:], j] * (1 + r[1:]) - 1; GAP[k, j] = gap
    P = np.where(np.isnan(R), np.nan, np.nancumprod(1 + np.nan_to_num(R), axis=0)); TRD = ~np.isnan(P)
    last = np.where(TRD.any(0), ND - 1 - TRD[::-1].argmax(0), -1); F = np.nancumprod(1 + np.nan_to_num(R), axis=0)
    rec = np.array([1. if l >= 0 and RAW[l, j] >= 5 else 0. for j, l in enumerate(last)])
    return dict(code=np.array([s['code'] for s in idx]), name=[s['name'] for s in idx], dead=np.array([s['dead'] for s in idx]), R=R, F=F, OPEN=F * OP, VAL=VAL, RAW=RAW, GAP=GAP, TRD=TRD, last=last, rec=rec, zero=zero)
def num(s):
    try: return float(str(s).replace(',', ''))
    except ValueError: return np.nan
def pe_tables():
    out = {}; cnt = {}
    for f in sorted(glob.glob(PE + '/*.json.gz')):
        mk, d = os.path.basename(f)[:-8].split('_'); j = json.load(gzip.open(f)); T = [j] if mk == 'twse' else j['tables']; m = out.setdefault(d, {})
        for t in T:
            fl = [str(x).replace(' ', '') for x in t.get('fields') or []]
            if '本益比' not in fl: continue
            ic = next(i for i, x in enumerate(fl) if x in ('證券代號', '股票代號')); ip = fl.index('本益比')
            for r in t['data']: m[str(r[ic]).strip()] = num(r[ip])
            cnt[mk, d] = len(t['data'])
    return out, cnt
def simulate(S, picks, i0, i1, N, k=1., slip=.001):
    """picks＝{選股日: 依序的候選代號索引}。選股日的下一個交易日開盤成交。回傳 i0..i1 每日淨值（i0 收盤＝1）與統計"""
    cb = .001425 * k + slip * k; cs = .001425 * k + .003 * k + slip * k   # k＝成本倍數
    F, O, TRD, GAP, last, rec = S['F'], S['OPEN'], S['TRD'], S['GAP'], S['last'], S['rec']
    cash = 1.; u = {}; pend = set(); nav = np.ones(i1 - i0 + 1); turn = 0.; hold = []; reb = {d + 1: l for d, l in picks.items() if i0 <= d < i1}
    lim = lambda t: .095 if t >= LIM else .065
    stops = sorted(reb) + [i1 + 1]; t = i0 + 1
    while t <= i1:
        if t in reb:
            L = lim(t); pv = {j: x * (O[t, j] if TRD[t, j] else F[t, j]) for j, x in u.items()}; tot = cash + sum(pv.values())
            can = [j for j in reb[t] if (j in u and TRD[t, j]) or (TRD[t, j] and GAP[t, j] < L)][:N]; tgt = tot / N; T = set(can); pend = set()
            for j in list(u):
                if j not in T:
                    if TRD[t, j] and GAP[t, j] > -L: cash += pv[j] * (1 - cs); turn += pv[j] / tot; del u[j]
                    else: pend.add(j)
                elif pv[j] > tgt and GAP[t, j] > -L: s = pv[j] - tgt; cash += s * (1 - cs); turn += s / tot; u[j] = tgt / O[t, j]
            need = {j: tgt - (u[j] * O[t, j] if j in u else 0) for j in can}; need = {j: v for j, v in need.items() if v > 1e-12 and GAP[t, j] < L}; q = sum(need.values()) * (1 + cb); g = min(1., cash / q) if q > 0 else 0
            for j, v in need.items(): cash -= v * g * (1 + cb); u[j] = u.get(j, 0) + v * g / O[t, j]
            hold.append((t, len(u)))
        nx = min(x for x in stops if x > t); ev = [last[j] + 20 for j in u if last[j] < ND - 30]
        # 沒有事件的日子整段算
        e = nx - 1 if not pend else t
        for x in ev:
            if x <= e: e = max(t, min(e, x))
        e = min(e, i1); js = np.array(list(u), int); nav[t - i0:e - i0 + 1] = cash + (F[t:e + 1, js] @ np.array([u[j] for j in js]) if len(js) else 0)
        for j in list(u):
            if last[j] < ND - 30 and last[j] + 20 <= e:
                v = u.pop(j) * F[e, j]; cash += v * rec[j]; pend.discard(j); nav[e - i0] = cash + sum(u[x] * F[e, x] for x in u)
        t = e + 1
        if pend and t <= i1 and t not in reb:
            for j in list(pend):
                if TRD[t, j] and GAP[t, j] > -lim(t): cash += u.pop(j) * O[t, j] * (1 - cs); pend.discard(j)
    return nav, dict(turn=turn, hold=hold)
def mdd(n): return float((n / np.maximum.accumulate(n) - 1).min())
def cagr(n): return float(n[-1] ** (243 / (len(n) - 1)) - 1)
def vol(n): return float(np.std(n[1:] / n[:-1] - 1) * 243 ** .5)
def mix(r, w): return np.concatenate([[1.], np.cumprod(1 + w * r)])
def same_dd(r, target):
    a, b = 0., 3.
    for _ in range(50):
        m = (a + b) / 2; a, b = (m, b) if mdd(mix(r, m)) > target else (a, m)
    return a
