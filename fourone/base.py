"""營收創新高、抱 20 天：紙上追蹤。只記錄，不下單、不推播。
規則與 revenue-surprise/engine.py 的組合 578 完全相同，追蹤期間不改。
用法：track.py run [--test 2026-12-10]    # 抓資料、該出名單就出名單、該記成交就記成交
"""
import sys, os, json, re, time, math, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); REV = f'{HERE}/rev'; TW = timezone(timedelta(hours=8))
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'}
BUY, SELL, N, HOLD, SPARE = .001425 + .001, .001425 + .003 + .001, 10, 20, 15

# ───────── 規則（純計算，可用歷史資料核對） ─────────
def ema(x, n):
    a = last = np.nan; o = np.empty(len(x))     # 沒成交的日子沿用前一天收盤，和回測相同
    for i, c in enumerate(x):
        if not np.isnan(c): last = c
        if not np.isnan(last): a = last if np.isnan(a) else a + (last - a) * 2 / (n + 1)
        o[i] = a
    return o
def scores(cur, ly, feb):
    """cur、ly：月 × 股，最後一列是這次公布的月份；feb：每列是不是 2 月。回傳 z、年增、是否合格"""
    a, b = cur.copy(), ly.copy()
    for i in np.where(feb)[0]:
        if i: a[i] += cur[i - 1]; b[i] += ly[i - 1]
        else: a[i] = np.nan
    with np.errstate(all='ignore'):
        import warnings; warnings.simplefilter('ignore')
        g = np.log(np.where((a > 0) & (b > 0), a / b, np.nan)); h = g[-25:-1]; sd = np.maximum(np.nanstd(h, 0, ddof=1), .05)
        z = np.where((~np.isnan(h)).sum(0) >= 18, (g[-1] - np.nanmean(h, 0)) / sd, np.nan)
        p = cur[-37:-1]; new = (cur[-1] >= np.nanmax(p, 0)) & ((~np.isnan(p)).sum(0) >= 24)
    return z, np.exp(g[-1]) - 1, new & (g[-1] > 0) & ~np.isnan(z)
def pick(z, good, C, V, RAW):
    """C：清理後的收盤（沒成交是空值），V：成交金額，RAW：原始股價；最後一列＝D0。回傳依分數排好的欄位"""
    tr = ~np.isnan(C); v = V[-20:].sum(0) / 20; ok = tr[-1] & (RAW[-1] >= 10) & (tr.sum(0) >= 60) & (v >= 2e7) & good
    j = np.where(ok)[0]; j = np.array([q for q in j if ema(C[:, q], 20)[-1] > ema(C[:, q], 60)[-1]], int)
    return j[np.argsort(-z[j], kind='stable')]
def limit_up(o, prev): return o / prev - 1 >= .095
def limit_dn(o, prev): return o / prev - 1 <= -.095

# ───────── 抓資料 ─────────
def get(url, tries=4, enc=None):
    err = None
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r: b = r.read()
            return b if enc is None else b.decode(enc, 'replace')
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            err = e
        except Exception as e: err = e
        time.sleep(3 * (k + 1))
    raise RuntimeError(f'{url} {err}')
num = lambda s: float(s) if re.fullmatch(r'-?[\d.]+', s := re.sub(r'[,\s]', '', s)) else None
def fetch_rev(y, m):
    """當月月營收彙總表（上市、上櫃，含國外公司）。回傳 {市場: {代號: [當月, 去年同月, 年增]}}、名稱"""
    out, names = {}, {}
    for mk in ('sii', 'otc'):
        o = {}
        for k in (0, 1):
            b = get(f'https://mopsov.twse.com.tw/nas/t21/{mk}/t21sc03_{y - 1911}_{m}_{k}.html'); time.sleep(1.5)
            if not b: continue
            t = b.decode('utf-8', 'replace'); t = b.decode('big5', 'replace') if t.count('\ufffd') > 20 else t
            for row in re.split(r'<tr[\s>]', t, flags=re.I)[1:]:
                c = [re.sub(r'\s+|&nbsp;', '', re.sub(r'<[^>]+>', '', x)) for x in re.findall(r'<t[dh][^>]*>(.*?)(?=</?t[dhr][\s>]|</table|$)', row, flags=re.I | re.S)]
                if len(c) >= 7 and re.fullmatch(r'\d{4}', c[0]) and num(c[2]) is not None: o[c[0]] = [num(c[2]), num(c[4]), num(c[6])]; names[c[0]] = c[1]
        out[mk] = o
    return out, names
def yahoo(sym, rng='2y', iv='1d'):
    b = get(f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval={iv}&range={rng}&includePrePost=false&events=div,split')
    return json.loads(b)['chart']['result'][0] if b else None
day = lambda ts: datetime.fromtimestamp(ts, TW).strftime('%Y-%m-%d')
def bars(r):
    """Yahoo 日線 → {日期: (開, 高, 低, 收, 還原收, 量)}，跳過空的；最後一天如果是空的，用即時欄位的收盤補"""
    q = r['indicators']['quote'][0]; a = (r['indicators'].get('adjclose') or [{}])[0].get('adjclose'); o = {}
    for i, ts in enumerate(r.get('timestamp') or []):
        x = [q[k][i] for k in ('open', 'high', 'low', 'close', 'volume')]
        if None in x[:4] or min(x[0], x[3]) <= 0 or not x[4]: continue
        o[day(ts)] = (*x[:4], a[i] if a and a[i] else x[3], x[4])
    m = r['meta']; t = m.get('regularMarketTime'); p = m.get('regularMarketPrice'); v = m.get('regularMarketVolume')
    if t and p and v and day(t) not in o and datetime.fromtimestamp(t, TW).strftime('%H:%M') >= '13:25': o[day(t)] = (None, m.get('regularMarketDayHigh') or p, m.get('regularMarketDayLow') or p, p, p, v)
    return o
def first5(sym, d, kinds=('1m', '5m'), sec=300):
    """09:00 到未滿 09:05 的成交。先用 1 分線，抓不到再用 5 分線。None＝這天的資料抓不到；avg 是 None＝有資料但這 5 分鐘沒有成交。
    Yahoo 沒有成交金額：均價＝每根（高＋低＋收）÷3 按量加權；value、most＝全用最低價、最高價算的金額下限與上限"""
    t0 = int(datetime.fromisoformat(d).replace(tzinfo=TW).timestamp())
    for iv in kinds:
        if iv == '1m' and time.time() - t0 > 29 * 86400: continue    # 1 分線只留約 30 天
        try:
            b = get(f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval={iv}&' + (f'period1={t0}&period2={t0 + 86400}' if iv == '1m' else 'range=60d') + '&includePrePost=false', tries=2); r = json.loads(b)['chart']['result'][0]; q = r['indicators']['quote'][0]
            x = [(ts, *(q[k][i] for k in ('high', 'low', 'close', 'volume'))) for i, ts in enumerate(r.get('timestamp') or []) if day(ts) == d and q['close'][i]]
        except Exception as e: print('分線', iv, sym, d, e); continue
        if not x: print('分線是空的', iv, sym, d, len(r.get('timestamp') or [])); continue
        w = [y for y in x if 9 * 3600 <= y[0] - t0 < 9 * 3600 + sec and y[4]]; vol = sum(y[4] for y in w)
        if not vol: return dict(avg=None, bar=iv, value=0, most=0, shares=0)
        return dict(avg=round(sum((y[1] + y[2] + y[3]) / 3 * y[4] for y in w) / vol, 3), bar=iv, low=round(min(y[2] for y in w), 3), high=round(max(y[1] for y in w), 3), shares=int(vol), value=int(sum(y[2] * y[4] for y in w)), most=int(sum(y[1] * y[4] for y in w)), day_shares=int(sum(y[4] or 0 for y in x)))
def index_tr(asof, months=16):
    y, m = int(asof[:4]), int(asof[5:7]); o = {}
    for _ in range(months):
        j = json.loads(get(f'https://www.twse.com.tw/rwd/zh/TAIEX/MFI94U?response=json&date={y}{m:02d}01'))
        for r in j.get('data') or []: a, b, c = r[0].strip().split('/'); o[f'{int(a) + 1911}-{b}-{c}'] = float(r[1].replace(',', ''))
        y, m = (y - 1, 12) if m == 1 else (y, m - 1); time.sleep(1.2)
    return o

class Px:
    """整理成矩陣：和回測一樣，零成交不用，超過漲跌停的跳動歸零"""
    def __init__(s, cal, data):
        s.cal = cal; s.codes = sorted(data); D, S = len(cal), len(s.codes); ix = {d: i for i, d in enumerate(cal)}
        s.C, s.O, s.RAW, s.RO = (np.full((D, S), np.nan) for _ in range(4)); s.V = np.zeros((D, S)); s.fix = set(); s.G = np.full((D, S), np.nan)
        for j, c in enumerate(s.codes):
            p = i0 = None; lev = 1.
            for d, (o, h, l, c0, adj, v) in sorted(data[c].items()):
                i = ix.get(d)
                if i is None: continue
                r = 0 if p is None else adj / p - 1
                if abs(r) > .111: r = 0; s.fix.add((i, j))          # 減資、分割等，價格要人工核對
                lev *= 1 + r; s.C[i, j] = lev; s.RAW[i, j] = c0; s.V[i, j] = c0 * v; p = adj
                if o: s.O[i, j] = lev * o / c0; s.RO[i, j] = o; s.G[i, j] = np.nan if i0 is None else s.O[i, j] / s.C[i0, j] - 1
                i0 = i
        s.at = {c: j for j, c in enumerate(s.codes)}

# ───────── 帳本 ─────────
def load(): return json.load(open(f'{HERE}/state.json')) if os.path.exists(f'{HERE}/state.json') else {'rule': '營收創 36 個月新高、年增>0；含息指數>200 日均線；日均成交≥2,000 萬、股價≥10、EMA20>EMA60；依 z 取前 10；隔天開盤買、抱 20 個交易日', 'cohorts': []}
def d0_of(cal, y, m): return next((d for d in cal if d >= f'{y}-{m:02d}-10'), None)
def make_list(P, tr, D0, codes, names, cur, ly, feb):
    k = P.cal.index(D0); z, yoy, good = scores(cur, ly, feb); pos = {c: i for i, c in enumerate(codes)}; m = np.array([pos.get(c, -1) for c in P.codes]); g2 = np.where(m >= 0, good[m], False); z2 = np.where(m >= 0, z[m], np.nan)
    j = pick(z2, g2, P.C[:k + 1], P.V[:k + 1], P.RAW[:k + 1]); td = [tr[d] for d in P.cal[k - 199:k + 1]]
    return dict(gate=bool(tr[D0] > np.mean(td)), index=tr[D0], ma200=round(float(np.mean(td)), 2), qualified=len(j),
                list=[dict(code=P.codes[q], name=names.get(P.codes[q], P.codes[q]), z=round(float(z2[q]), 2), yoy=round(float(yoy[m[q]]), 4), close=float(P.RAW[k, q])) for q in j[:N + SPARE]])
def snapshot(c, P, k, need, codes, cur, ly, z, yoy):
    """開盤前看到的輸入值：每一檔營收合格的股票，之後可以拿來核對排名"""
    os.makedirs(f'{HERE}/snap', exist_ok=True); o = {}
    for q, code in enumerate(codes):
        j = P.at.get(code)
        if code not in need or j is None: continue
        x = P.C[:k + 1, j]; f = lambda v, n: None if np.isnan(v) else round(float(v), n)
        o[code] = dict(rev=cur[-1, q], last_year=ly[-1, q], z=f(z[q], 4), yoy=f(yoy[q], 4), close=f(P.RAW[k, j], 2), turnover20=int(P.V[max(0, k - 19):k + 1, j].sum() / 20), days=int((~np.isnan(x)).sum()), ema20=f(ema(x, 20)[-1], 5), ema60=f(ema(x, 60)[-1], 5))
    json.dump(dict(month=c['month'], D0=c['D0'], stocks=o), open(f"{HERE}/snap/{'test-' if c.get('test') else ''}{c['month']}.json", 'w'), indent=0)
def settle(st, P, tr, five):
    """補記買進、賣出。已經結清的不再改"""
    cal = P.cal; last = len(cal) - 1; busy = []                     # busy：(代號, 賣出日索引)
    def leave(e, j):                                                # 滿 20 天的開盤賣，跌停或停牌就等
        x = e + HOLD
        while x <= last and (not P.O[x, j] > 0 or limit_dn(1 + P.G[x, j], 1)): x += 1
        return x if x <= last else None
    def ret(j, e, x): return float(P.O[x, j] * (1 - SELL) / P.O[e, j] / (1 + BUY) - 1)
    for c in st['cohorts']:
        if c.get('done'):
            busy += [(b['code'], b['sell_date']) for b in c['buys']]; continue
        e = cal.index(c['D0']) + 1
        if e > last or not c['gate']: c['done'] = not c['gate']; c.setdefault('buys', []); continue
        if not c.get('buys'):
            free = N - sum(1 for _, s in busy if s is None or s > cal[e]); held = {k for k, s in busy if s is None or s > cal[e]}; c['buys'] = []; c['skipped'] = []; seen = 0      # seen：扣掉已持有後的順位；超過空位數的就是開盤後才遞補
            for rk, x in enumerate(c['list'], 1):
                if len(c['buys']) >= free: break
                j = P.at.get(x['code'])
                why = '已持有' if x['code'] in held else '沒有開盤價' if j is None or not P.O[e, j] > 0 else '開盤漲停，買不到' if limit_up(1 + P.G[e, j], 1) else None
                seen += why != '已持有'
                if why: c['skipped'].append(dict(rank=rk, code=x['code'], name=x['name'], why=why)); continue
                c['buys'].append(dict(rank=rk, filled=seen > free, code=x['code'], name=x['name'], buy_date=cal[e], open=float(P.RO[e, j]), gap=round(float(P.G[e, j]), 4), sell_date=None))
            c['buy_date'] = cal[e]
        for b in c['buys']:
            j = P.at.get(b['code'])
            if j is None: b['note'] = '這次抓不到股價'; continue
            if 'first5' not in b:
                f = five(b['code'], cal[e])
                if f and f.get('avg'): b['first5'] = f; b['first5_gap'] = round(f['avg'] / b['open'] - 1, 4)
            if e + 1 <= last and 'late_open' not in b and P.O[e + 1, j] > 0: b['late_open'] = float(P.RO[e + 1, j]); b['late_locked'] = bool(limit_up(1 + P.G[e + 1, j], 1))
            x = leave(e, j)
            if x:
                b.update(sell_date=cal[x], sell_open=float(P.RO[x, j]), ret=round(ret(j, e, x), 4)); b.pop('unsold', None)
                if 'sell_first5' not in b and (f := five(b['code'], cal[x])) and f.get('avg'): b['sell_first5'] = f
            elif e + HOLD <= last: b['unsold'] = f"{cal[last]} {'停牌或沒有成交' if not P.O[last, j] > 0 else '開盤跌停'}，還沒賣掉"
            y = leave(e + 1, j)
            if y and P.O[e + 1, j] > 0 and not b.get('late_locked'): b['late_ret'] = round(ret(j, e + 1, y), 4)
            i = min(last, x or last); w = P.C[:i + 1, j]; w = w[~np.isnan(w)]; b['now'] = round(float(w[-1] * (1 - SELL) / P.O[e, j] / (1 + BUY) - 1), 4)
        for key, o in (('bench', 0), ('late_bench', 1)):              # 大盤：買進前一天收盤到 20 個交易日後收盤前一天，和持股同天數
            if e + o + HOLD <= last: c[key] = round(tr[cal[e + o + HOLD - 1]] / tr[cal[e + o - 1]] - 1, 4)
        c['done'] = bool(c['buys']) and all(b.get('sell_date') and ('late_ret' in b or 'late_open' not in b or b.get('late_locked')) for b in c['buys']) and 'late_bench' in c or not c['buys']
        busy += [(b['code'], b['sell_date']) for b in c['buys']]

NEED = 2_000_000                                                    # 試算每檔 10 萬元，不超過前 5 分鐘成交金額的 5%
ETF = (1 - .002925) / (1 + .001925)                                 # 大盤用 ETF 代理成本，期初買、期末賣各一次（C04 第四節）
def verify(st, P, tr, five):
    """可核對帳：只算開盤前凍結的第 1～10 名，不遞補；買取開盤與前 5 分鐘均價較貴的，賣取較便宜的。
    每日淨值存在 st['book']，只往後加，不回頭改。"""
    cal = P.cal; last = len(cal) - 1; co = st['cohorts']
    if not co: return
    B = st.setdefault('book', dict(date=co[0]['D0'], cash=1.0, pos={}, nav=[[co[0]['D0'], 1.0, tr[co[0]['D0']]]]))
    by = {cal.index(c['D0']) + 1: c for c in co if c['D0'] in cal}; pos = B['pos']
    for c in co:
        if c.get('late'): c['check'] = []; c['check_note'] = '名單遲到，可核對帳整批不計'
    adj = lambda i, j, v: P.O[i, j] * v / P.RO[i, j]                # 原始價格換成還原價
    traded = lambda i, j: j is not None and P.O[i, j] > 0
    mark = {}                                                       # 每檔最近一次估值用的還原價；基準每次抓都可能變，所以不存檔，每次重算
    for code in pos:
        if code in P.at: w = P.C[:cal.index(B['date']) + 1, P.at[code]]; mark[code] = w[~np.isnan(w)][-1]
    rec = lambda code: next(r for c in reversed(co) for r in c.get('check', []) if r['code'] == code and r['status'] == '買到' and not r.get('sell_date'))
    B.pop('wait', None)
    for i in range(cal.index(B['date']) + 1, last + 1):
        gone = [code for code in pos if code not in P.at]
        if gone: B['wait'] = f"{'、'.join(gone)} 抓不到股價"; return
        c = by.get(i); c = None if c and c.get('late') else c; F = {}
        age = {code: i - cal.index(pos[code]['buy_date']) for code in pos}; due = [code for code in pos if age[code] >= HOLD]
        planned = N - sum(a != HOLD for a in age.values()); fail = 0  # 開盤前就能分配的名額：空位，加上今天剛好到期的；逾期沒賣掉的舊倉照樣占位，當天賣掉也不回填
        if i == last and any(P.C[i, P.at[x]] > 0 and not P.O[i, P.at[x]] > 0 for x in due + [x['code'] for x in (c['list'][:N] if c and c['gate'] else [])] if x in P.at): B['wait'] = f'{cal[i]} 的開盤價還沒到'; return
        # 要用到的 5 分線先全部抓好；沒抓到就停在前一天，下次再補，太久都補不到才往下走
        ask = [(code, 5) for code in due if traded(i, P.at[code]) and not limit_dn(1 + P.G[i, P.at[code]], 1)]
        if c and c['gate']: ask += [(x['code'], 20) for x in c['list'][:N] if traded(i, P.at.get(x['code'])) and not limit_up(1 + P.G[i, P.at[x['code']]], 1)]
        for code, limit in ask:
            f = five(code, cal[i])
            if f is None and last - i <= limit: B['wait'] = f'{code} {cal[i]} 的 5 分線還沒抓到'; return
            F[code] = f or {}
        size = B['nav'][-1][1] / N
        for code in due:
            q, j, r = pos[code], P.at[code], rec(code)
            why = '停牌或沒有成交' if not traded(i, j) else '開盤跌停' if limit_dn(1 + P.G[i, j], 1) else None
            if why: r['unsold'] = f'{cal[i]} {why}，還沒賣掉'; fail += age[code] == HOLD; continue
            f = F[code]; v = min(P.RO[i, j], f.get('avg') or P.RO[i, j]); got = q['value'] * adj(i, j, v) / mark[code] * (1 - SELL)
            B['cash'] += got; r.update(sell_date=cal[i], sell=round(float(v), 3), sell_first5=f or None, ret=round(float(got / q['cost'] - 1), 4)); r.pop('unsold', None); del pos[code]
            if not f.get('avg'): r['note'] = '賣出日前 5 分鐘資料缺，暫用開盤價，待核'; r['unsure'] = True
            elif f['value'] < NEED: r['note'] = f"賣出日前 5 分鐘約成交 {f['value'] / 1e4:,.0f} 萬元，不到 200 萬，賣價可能偏好"
        if c and not c['gate']: c['check'] = []; c['check_note'] = '大盤條件沒過，買 0 檔，全部現金'
        elif c:
            c['check'] = []; free = planned; c['slots'] = planned; real = planned - fail
            for rk, x in enumerate(c['list'][:N], 1):
                code, j = x['code'], P.at.get(x['code']); r = dict(rank=rk, code=code, name=x['name']); c['check'].append(r)
                if code in pos: r.update(status='沒買', why='已持有'); continue
                if free == 0: r.update(status='沒買', why='沒有空位'); continue
                free -= 1; f = F.get(code) or {}                    # 沒買到也占一個位置，留現金，不遞補
                if planned - free > real: r.update(status='沒買到', why='舊倉今天賣不掉，沒有空位'); continue
                if j is None: r.update(status='無法核實', why='抓不到股價'); continue
                if not traded(i, j): r.update(status='沒買到', why='沒有開盤成交'); continue
                if limit_up(1 + P.G[i, j], 1): r.update(status='沒買到', why='開盤漲停'); continue
                if not f.get('avg'): r.update(status='無法核實', why='沒有開盤前 5 分鐘的成交資料'); continue
                r['first5'] = f
                if f['value'] < NEED: r.update(**(dict(status='沒買到', why=f"前 5 分鐘最多成交 {f['most'] / 1e4:,.0f} 萬元，不到 200 萬") if f['most'] < NEED else dict(status='無法核實', why='前 5 分鐘成交金額落在 200 萬元上下，無法確認'))); continue
                cost = min(size, B['cash']); v = max(P.RO[i, j], f['avg'])
                if cost <= 0: r.update(status='沒買到', why='現金不足'); continue
                B['cash'] -= cost; r.update(status='買到', buy_date=cal[i], buy=round(float(v), 3)); pos[code] = dict(buy_date=cal[i], cost=cost, value=cost / (1 + BUY)); mark[code] = adj(i, j, v)
        for code, q in pos.items():                                 # 收盤估值
            j = P.at[code]
            if P.C[i, j] > 0: q['value'] = float(q['value'] * P.C[i, j] / mark[code]); mark[code] = P.C[i, j]
            rec(code)['now'] = round(q['value'] * (1 - SELL) / q['cost'] - 1, 4)
            if (i, j) in P.fix: rec(code)['note'] = f'{cal[i]} 價格跳動超過漲跌幅（可能減資或分割），待核'
        B['cash'] = float(B['cash']); B['nav'].append([cal[i], B['cash'] + sum(q['value'] for q in pos.values()) * (1 - SELL), tr[cal[i]]]); B['date'] = cal[i]      # 未賣的先預留賣出成本
def book_stats(B, starts=()):
    """starts：每一批的公布截止日，用來數「單期 5% 以上」。大盤同一天開始、同一天結束，扣一次買賣成本"""
    v = np.array([x[1] for x in B['nav']]); m = np.array([x[2] for x in B['nav']]); g = np.r_[0, v[1:] / v[:-1] - 1]; h = np.r_[0, m[1:] / m[:-1] - 1]; o = []; days = [x[0] for x in B['nav']]
    dd = lambda x: float((x / np.maximum.accumulate(x) - 1).min()); cut = sorted({days.index(d) for d in starts if d in days}); fee = 1 - ETF
    for cap, w, k in ((10, .31, .13), (15, .48, .20), (20, .66, .28), (30, 1., .45)):
        a, b = np.cumprod(1 + w * g), np.cumprod(1 + k * h); big = sum(a[y] / a[x] - 1 >= .05 for x, y in zip(cut, cut[1:]))
        o.append((cap, w, float(a[-1] - 1), dd(a), int(big), k, float(b[-1] * (1 - k * fee) - 1), dd(b)))
    return dict(ret=float(v[-1] - 1), dd=dd(v), mkt=float(m[-1] / m[0] * (1 - fee) - 1), periods=max(0, len(cut) - 1), rows=o)
def checks(co, B):
    """C03 第 3 節的四項標準（Manson 2026-12-28 同意，看到第一批之前寫死，不改）。回傳 [項目, 目前數字, 結果]"""
    k = book_stats(B); y, m = map(int, co[0]['month'].split('-')); have = {c['month']: c for c in co}; bad = []
    while (q := f'{y}-{m:02d}') <= co[-1]['month']:
        if q not in have or have[q].get('late'): bad.append(q)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    r = [x for c in co for x in c.get('check', []) if x.get('why') not in ('已持有', '沒有空位')]; got = [x for x in r if x['status'] == '買到']; closed = sum('ret' in x for x in got); batches = sum(any(x['status'] == '買到' for x in c.get('check', [])) for c in co); rate = len(got) / len(r) if r else None; gap = k['ret'] - k['mkt']
    unsure = sum(bool(x.get('unsure')) for x in got) + bool(B.get('wait')); lack = sum(x['status'] == '無法核實' for x in r); full = len(co) >= 6      # 滿 6 批前只報進度，不判定
    judge = lambda stop, close: '還沒滿 6 批，不判定' if not full else '建議結案' if close else '不升級' if stop else '達標'
    return dict(enough=batches >= 4 and closed >= 30 and len(co) >= 6 and not unsure, months=len(co), unsure=unsure, batches=batches, closed=closed, rows=[
        ('漏記或遲到的批次', f"{len(bad)} 批{'（' + '、'.join(bad) + '）' if bad else ''}", '不升級，重新累積 6 批' if len(bad) >= 2 else '要說明原因並修正' if bad else '達標'),
        ('買得到的比例', '—' if rate is None else f'{rate:.0%}（{len(got)}／{len(r)}；其中缺證據 {lack} 檔）', '還沒有資料' if rate is None else judge(rate < .8, rate < .6)),
        ('贏大盤多少', f'{gap * 100:+.1f} 個百分點', judge(gap <= 0, gap <= -.15)),
        ('最大回落', f"{-k['dd']:.1%}", judge(k['dd'] < -.2, k['dd'] < -.3))])
def revised(c):
    """上一批的名單凍結後，營收有沒有被更正；只註記，不重排"""
    y, m = map(int, c['month'].split('-')); new, _ = fetch_rev(y, m); o = []; add = []; was = set()
    for mk, v in new.items():
        f = f'{REV}/{mk}-{y - 1911}-{m}.json'; old = json.load(open(f)) if os.path.exists(f) else {}; was |= set(old); add += list(v)
        o += [f"{x['code']} {x['name']}（{old[x['code']][0]:,.0f} → {v[x['code']][0]:,.0f} 千元）" for x in c['list'][:N] if x['code'] in old and x['code'] in v and old[x['code']][0] != v[x['code']][0]]
    c['revised'] = o; c['afterwards'] = sorted(set(add) - was) if was else []
def is_late(D0, now, last): return last > D0 or (now.strftime('%Y-%m-%d') > D0 and now.hour >= 9 and now.weekday() < 5)
def seal():
    """存檔推送前最後一步：凍結時間記「完成」的時間，跨過 09:00 就算遲到"""
    st = load(); now = datetime.now(TW); new = [c for c in st['cohorts'] if c.pop('fresh', None)]
    for c in new:
        c['frozen_at'] = now.strftime('%Y-%m-%d %H:%M')
        if not c.get('test') and is_late(c['D0'], now, c['D0']): c['late'] = True; print('注意：名單在開盤後才完成')
    if new: save(st)
def save(st): json.dump(st, open(f'{HERE}/state.json', 'w'), ensure_ascii=False, indent=1); open(f'{HERE}/紀錄.md', 'w').write(report(st) + '\n')
def report(st):
    p = lambda v: '—' if v is None else f'{v * 100:+.1f}%'; L = ['# 營收創新高、抱 20 天：紙上追蹤', '', f"規則：{st['rule']}", '', '只記錄，不下單。報酬已扣手續費、稅、滑價。僅供參考，最終決策由你自己負責。', '', '「36 個月新高」：過去 36 個月裡至少要有 24 個月有資料，和最高值一樣也算；2 月用 1＋2 月合計算年增。前 5 分鐘均價用 09:00～09:04 的 1 分線按成交量加權（太久抓不到 1 分線就用 5 分線），是近似值；成交金額用最低價估、量再照日線總量打折，寧可少算。買進日算第 1 天，抱滿 20 個交易日後的下一個開盤賣。', '']
    done = [c for c in st['cohorts'] if c.get('done') and not c.get('test') and not c.get('late') and c['buys']]
    if done:
        a = [b['ret'] for c in done for b in c['buys']]; l = [b['late_ret'] for c in done for b in c['buys'] if 'late_ret' in b]
        L += ['## 模型帳（和回測同算法，買不到會遞補）', '', f'- 完成 {len(done)} 批、{len(a)} 檔；平均每檔 {p(float(np.mean(a)))}，賺錢的占 {np.mean(np.array(a) > 0):.0%}', f'- 晚一天買：平均每檔 {p(float(np.mean(l))) if l else "—"}', f"- 同期間大盤平均 {p(float(np.mean([c['bench'] for c in done])))}", '']
    for B, t in ((st.get('book'), ''), (st.get('test_book'), '（測試，不計入成績）')):
        if not B or len(B['nav']) < 2: continue
        co = [c for c in st['cohorts'] if bool(c.get('test')) == bool(t)]; k = book_stats(B, [c['D0'] for c in co]); q = checks(co, B); cl = [r['ret'] for c in co for r in c.get('check', []) if 'ret' in r]
        L += [f'## 可核對帳{t}', '', '只算開盤前排定的前 10 名，買不到就留現金；買用開盤與前 5 分鐘均價較貴的，賣用較便宜的。要不要往下走，只看這一本。', '', f"- {B['nav'][0][0]} 到 {B['date']}（含還沒賣的估值）：{p(k['ret'])}；同期間含息大盤全部投入（扣一次 ETF 買賣成本）{p(k['mkt'])}；最大回落 {p(k['dd'])}", f"- 真的有買的 {q['batches']} 批；已賣出 {q['closed']} 檔，平均 {p(float(np.mean(cl)) if cl else None)}", '',
              '停止標準（2026-12-28 Manson 同意，第一次檢查 2027-07-12）：', '', '| 項目 | 目前 | 照標準看 |', '|---|---|---|'] + [f'| {a} | {b} | {c} |' for a, b, c in q['rows']] + ['', '證據量：' + ('夠了' if q['enough'] else '還不夠（要滿 6 個月、真的有買的 4 批、賣出 30 檔，而且沒有待核的價格），上表只是目前的數字，不是結論') + '。全部達標也只代表可以討論，不會自動做任何事。', '',
              '| 回落上限 | 投入選股 | 報酬 | 最大回落 | 單期 5% 以上 | 同口徑大盤投入 | 報酬 | 最大回落 | 實際可投入金額 |', '|---|---|---|---|---|---|---|---|---|'] + [f"| {a}% | {w:.0%} | {p(x)} | {p(y)} | {n}／{k['periods']} | {u:.0%} | {p(v)} | {p(z)} | 0 |" for a, w, x, y, n, u, v, z in k['rows']] + ['']
        if B.get('wait'): L += [f"（還停在 {B['date']}：{B['wait']}，下次補）", '']
    for i, c in reversed(list(enumerate(st['cohorts'], 1))):
        L += [f"## {'' if c.get('test') else f'第 {i} 批：'}{c['month']} 營收{'（測試，不計入成績）' if c.get('test') else ''}", '', f"名單完成：{c['frozen_at']}；大盤條件：{'過' if c['gate'] else '沒過，這批不買'}；合格 {c['qualified']} 檔", '', f"截止日 {c['D0']}；{'測試，事後產生' if c.get('test') else '遲到，開盤後才完成，不計入平均' if c.get('late') else '準時，開盤前完成'}；含息指數 {c['index']:,.0f}、200 日均線 {c['ma200']:,.0f}；公司數 {sum(c['companies'].values())}；程式版本 {c.get('version') or '—'}", '']
        if 'missing' in c: L += [f"比上個月少的公司（{len(c['missing'])}）：{'、'.join(c['missing']) or '無'}；多的公司（{len(c.get('added', []))}）：{'、'.join(c.get('added', [])) or '無'}", '']
        if c.get('afterwards'): L += [f"凍結後才看到營收、不加入的公司（{len(c['afterwards'])}）：{'、'.join(c['afterwards'])}", '']
        if c.get('revised'): L += ['凍結後營收有更正（名單不重排）：' + '、'.join(c['revised']), '']
        if c.get('buys'):
            L += ['| 順位 | 代號 | 名稱 | 買進日 | 開盤價 | 開盤跳空 | 前 5 分鐘均價比開盤 | 賣出日 | 報酬（未賣為目前） | 晚一天買 |', '|---|---|---|---|---|---|---|---|---|---|'] + [f"| {b.get('rank', '')}{'（遞補）' if b.get('filled') else ''} | {b['code']} | {b['name']} | {b['buy_date']} | {b['open']:.2f} | {p(b['gap'])} | {p(b.get('first5_gap'))} | {b['sell_date'] or '持有中'} | {p(b.get('ret', b.get('now')))} | {'漲停，無法成交' if b.get('late_locked') else p(b.get('late_ret'))} |" for b in c['buys']]
            if c.get('skipped'): L += ['', '買不到或跳過：' + '、'.join(f"{s['code']} {s['name']}（{s['why']}）" for s in c['skipped'])]
        elif c['gate']: L += ['等開盤後記錄。名單前 10 名：' + '、'.join(f"{x['code']} {x['name']}" for x in c['list'][:N])]
        if c.get('buys') and all('ret' in b for b in c['buys']): L += ['', f"全部 10 檔位置平均：遞補版 {p(sum(b['ret'] for b in c['buys']) / N)}；不遞補（買不到就空著）{p(sum(b['ret'] for b in c['buys'] if not b.get('filled')) / N)}"]
        if any(b.get('unsold') for b in c.get('buys', [])): L += ['', '到期沒賣掉：' + '、'.join(f"{b['code']} {b['unsold']}" for b in c['buys'] if b.get('unsold'))]
        if c.get('check'):
            tag = lambda f: '—' if not f else f"{f['avg']:.2f}（{f['value'] / 1e4:,.0f} 萬）"
            L += ['', '可核對帳：', '', '| 順位 | 代號 | 名稱 | 結果 | 買價 | 買進日前 5 分鐘均價（金額） | 賣出日 | 賣價 | 賣出日前 5 分鐘均價（金額） | 報酬 | 備註 |', '|---|---|---|---|---|---|---|---|---|---|---|'] + [f"| {r['rank']} | {r['code']} | {r['name']} | {r['status']}{'：' + r['why'] if r.get('why') else ''} | {r.get('buy', '—')} | {tag(r.get('first5'))} | {r.get('sell_date') or ('未結' if r['status'] == '買到' else '—')} | {r.get('sell', '—')} | {tag(r.get('sell_first5'))} | {p(r['ret']) if 'ret' in r else p(r['now']) + '（目前）' if 'now' in r else '—'} | {'；'.join(r[k] for k in ('unsold', 'note') if r.get(k))} |" for r in c['check']]
        elif c.get('check_note'): L += ['', f"可核對帳：{c['check_note']}"]
        L += ['', f"同期間大盤 {p(c.get('bench'))}；晚一天 {p(c.get('late_bench'))}", '']
    return '\n'.join(L)

def main():
    test = sys.argv[sys.argv.index('--test') + 1] if '--test' in sys.argv else None; now = datetime.now(TW); st = load(); names = json.load(open(f'{HERE}/names.json')) if os.path.exists(f'{HERE}/names.json') else {}
    tr = index_tr(now.strftime('%Y-%m-%d')); cal = sorted(tr); y, m = (int(test[:4]), int(test[5:7])) if test else (now.year, now.month); D0 = d0_of(cal, y, m); py, pm = (y - 1, 12) if m == 1 else (y, m - 1); month = f'{py}-{pm:02d}'
    print('現在', now, '指數最後一天', cal[-1], 'D0', D0, '營收月', month)
    have = {c['month'] for c in st['cohorts'] if not c.get('test')}; want = D0 and (test or (month not in have and month >= '2026-12')); info = {}
    if want:                                                        # 出名單前一定重抓當月營收，不用舊的
        R, nm = fetch_rev(py, pm); names.update(nm); info = {k: len(v) for k, v in R.items()}; prev = {k: len(json.load(open(f'{REV}/{k}-{(py - (pm == 1)) - 1911}-{pm - 1 or 12}.json'))) for k in R}; print('月營收家數', info, '上個月', prev); was = {c for k in R for c in json.load(open(f'{REV}/{k}-{(py - (pm == 1)) - 1911}-{pm - 1 or 12}.json'))}; cur_codes = set(R['sii']) | set(R['otc']); missing, added = sorted(was - cur_codes), sorted(cur_codes - was)
        if any(info[k] < prev[k] * .97 for k in R): raise SystemExit('月營收還不完整，不出名單')
        if not test:
            for k, v in R.items(): json.dump(v, open(f'{REV}/{k}-{py - 1911}-{pm}.json', 'w'))
        json.dump(names, open(f'{HERE}/names.json', 'w'), ensure_ascii=False)
    ms = []; q = (py, pm) if want else None
    if want:
        for _ in range(38): ms.insert(0, q); q = (q[0] - 1, 12) if q[1] == 1 else (q[0], q[1] - 1)
        T = [{k: v for mk in ('sii', 'otc') for k, v in (R[mk] if u == (py, pm) else json.load(open(f'{REV}/{mk}-{u[0] - 1911}-{u[1]}.json'))).items()} for u in ms]; codes = sorted(T[-1]); f = lambda i: np.array([[(t.get(c) or [None] * 3)[i] if (t.get(c) or [None] * 3)[i] is not None else np.nan for c in codes] for t in T], float)
        cur, ly = f(0), f(1); both = np.isnan(cur) | np.isnan(ly); cur[both] = ly[both] = np.nan; z, yoy, good = scores(cur, ly, np.array([u[1] == 2 for u in ms])); need = [c for i, c in enumerate(codes) if good[i]]
        mk = {c: 'TW' if c in R['sii'] else 'TWO' for c in codes}
    else: need, mk = [], {}
    hold = {x['code'] for c in st['cohorts'] if not c.get('done') or (c['gate'] and not c.get('late') and 'check' not in c) for x in c['list']} | set((st.get('book') or {}).get('pos', {})); cache = json.load(open(f'{HERE}/market.json')) if os.path.exists(f'{HERE}/market.json') else {}; cache.update(mk)
    def one(c):
        try: r = yahoo(f'{c}.{cache[c]}'); return c, bars(r) if r else {}
        except Exception as e: print('抓不到', c, e); return c, {}
    todo = sorted(set(need) | hold)
    with ThreadPoolExecutor(4) as ex: data = {c: b for c, b in ex.map(one, todo) if b}
    print('營收合格', len(need), '抓到股價', len(data), '/', len(todo))
    if len(data) < len(todo) * .97: raise SystemExit('股價缺太多，不更新')
    P = Px(cal, data)
    if want:
        k = cal.index(D0); fresh = np.mean([D0 in data[c] for c in need if c in data]); print('D0 當天有股價', round(fresh, 3))
        if fresh < .95: raise SystemExit('D0 的股價還沒到齊，不出名單')
        c = dict(month=month, D0=D0, started_at=now.strftime('%Y-%m-%d %H:%M'), frozen_at='', fresh=True, companies=info, missing=missing, added=added, version=os.environ.get('GITHUB_SHA', '')[:7], **make_list(P, tr, D0, codes, names, cur, ly, np.array([u[1] == 2 for u in ms])))
        if test: c['test'] = True; st['cohorts'] = [x for x in st['cohorts'] if not x.get('test')]
        elif is_late(D0, now, cal[-1]): c['late'] = True; print('注意：名單在開盤後才產生')
        snapshot(c, P, k, need, codes, cur, ly, z, yoy)
        st['cohorts'].append(c); st['cohorts'].sort(key=lambda x: x['D0'])
    memo = {}
    def five(code, d):
        if (code, d) in memo: return memo[code, d]
        f = first5(f'{code}.{cache[code]}', d); j = P.at.get(code)
        if f and f['avg'] and j is not None:                         # Yahoo 分線的量加起來常比日線多，下限照日線比例打折；兩種分線取較大的當上限
            v = P.V[cal.index(d), j] / P.RAW[cal.index(d), j]; f['day_total'] = int(v) if v > 0 else 0
            if f['day_shares'] > v > 0: f['value'] = int(f['value'] * v / f['day_shares'])
            if f['bar'] == '1m' and (g := first5(f'{code}.{cache[code]}', d, ('5m',))): f['most'] = max(f['most'], g['most'])
        memo[code, d] = f; return f
    if test:                                                        # 順便檢查分線抓不抓得到、股數單位和日線合不合
        for i in (-1, -14):
            for c in [x['code'] for x in st['cohorts'][-1]['list'][:3] if x['code'] in P.at]: j = P.at[c]; print('分線檢查', c, cal[i], five(c, cal[i]), '日線股數', round(P.V[i, j] / P.RAW[i, j]), '開盤', P.RO[i, j])
    if test:                                                        # 測試批單獨結算，不占正式的名額
        t = {'cohorts': [x for x in st['cohorts'] if x.get('test')]}; settle(t, P, tr, five); verify(t, P, tr, five); st['test_book'] = t.get('book')
    r = {'cohorts': [x for x in st['cohorts'] if not x.get('test')], **({'book': st['book']} if st.get('book') else {})}; settle(r, P, tr, five); verify(r, P, tr, five)
    if r.get('book'): st['book'] = r['book']
    if want and not test and len(r['cohorts']) > 1: revised(r['cohorts'][-2])
    st['updated'] = now.strftime('%Y-%m-%d %H:%M'); json.dump(cache, open(f'{HERE}/market.json', 'w')); save(st); print(report(st))
if __name__ == '__main__': seal() if sys.argv[1:2] == ['seal'] else main()
