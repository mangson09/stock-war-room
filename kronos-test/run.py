"""
Kronos 測試（一檔股票跑一次）
------------------------------------------------------------
在 GitHub 免費主機上跑（主機可以連 Hugging Face 下載模型、連 Yahoo 抓 K 線）：
  1. 抓這檔股票的日 K（全部歷史）和 1 小時 K（約 2 年）
  2. 用 Kronos 預測「下一週（5 個交易日）」和「下一個交易日（5 根 1 小時 K）」的走勢
  3. 往回測試：在過去約 1 年裡，每隔幾天假裝站在那一天，只給 Kronos 看那天以前的 K 線，
     讓它預測接下來 1～5 天漲跌，再拿真實結果對答案；同一天也記下 Target Trend 是多還是空
輸出：kronos-test/output/<代號>.json，最後由 aggregate.py 整理成報告
用法：python run.py 2344
"""
import json, os, sys, time
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import requests
import torch

sys.path.insert(0, os.environ.get('KRONOS_SRC', 'kronos-src'))
from model import Kronos, KronosTokenizer, KronosPredictor  # noqa: E402

STOCKS = {
    '2472': ('立隆電', '2472.TW'), '2449': ('京元電子', '2449.TW'), '2344': ('華邦電', '2344.TW'),
    '2351': ('順德', '2351.TW'), '6451': ('訊芯-KY', '6451.TW'), '3363': ('上詮', '3363.TWO'),
    '4991': ('環宇-KY', '4991.TWO'), '2330': ('台積電', '2330.TW'), '6277': ('宏正', '6277.TW'),
}
PROXY = 'https://stock-proxy.mangshin.workers.dev'
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'}
TPE = timezone(timedelta(hours=8))

# 給模型看幾根 K 線（模型上限 512）。日線用 400 根時，大漲大跌過的股票預測會失真（第一輪測試：台積電隔天預測中位數差 14%），
# 所以日線改用最近 100 根（約 5 個月），1 小時維持 400 根（約 80 個交易日）
CTX_D = int(os.environ.get('CTX_D', 100))
CTX_H = int(os.environ.get('CTX_H', 400))
H = 5                                                 # 預測幾根
TEST_DAYS = int(os.environ.get('TEST_DAYS', 250))     # 日線回測：最近幾個交易日
STEP_D = int(os.environ.get('STEP_D', 1))             # 日線回測：每幾天測一次
TEST_DAYS_1H = int(os.environ.get('TEST_DAYS_1H', 120))
STEP_1H = int(os.environ.get('STEP_1H', 1))           # 1 小時回測：每幾個交易日測一次（在當天收盤時）
SAMPLES_BT = int(os.environ.get('SAMPLES_BT', 5))     # 回測時每次讓模型模擬幾條路徑取平均
PATHS_LIVE = int(os.environ.get('PATHS_LIVE', 30))    # 最新預測：模擬幾條路徑（用來算看漲機率）
BATCH = int(os.environ.get('BATCH', 16))


# ── 資料 ──
def get_json(url):
    last = None
    for u in (url, PROXY + '/?url=' + requests.utils.quote(url, safe='')):
        for k in range(3):
            try:
                r = requests.get(u, headers=UA, timeout=30)
                r.raise_for_status()
                return r.json()
            except Exception as e:  # noqa: BLE001
                last = e
                time.sleep(1.5 * (k + 1))
    raise last


def yahoo(sym, interval, period1):
    now = int(time.time())
    url = (f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}?period1={period1}&period2={now}'
           f'&interval={interval}&includePrePost=false&events=div%2Csplit')
    j = get_json(url)['chart']['result'][0]
    q = j['indicators']['quote'][0]
    df = pd.DataFrame({'ts': j['timestamp'], 'open': q['open'], 'high': q['high'], 'low': q['low'],
                       'close': q['close'], 'volume': q['volume']}).dropna()
    df = df[(df.high > 0) & (df.low > 0)]
    df['time'] = pd.to_datetime(df.ts, unit='s', utc=True).dt.tz_convert('Asia/Taipei').dt.tz_localize(None)
    if interval == '1d':
        df['time'] = df.time.dt.normalize()
        df = df.drop_duplicates('time', keep='last')
    df['volume'] = df.volume.astype(float)
    df['amount'] = df.volume * df[['open', 'high', 'low', 'close']].mean(axis=1)
    return df.sort_values('time').reset_index(drop=True)


# ── Target Trend（和 tt.js 同一套算法）──
def sma(a, n):
    s = pd.Series(a)
    return s.rolling(n, min_periods=n).mean().to_numpy()


def atr_rma(h, l, c, n):
    tr = np.empty(len(c))
    tr[0] = h[0] - l[0]
    tr[1:] = np.maximum.reduce([h[1:] - l[1:], np.abs(h[1:] - c[:-1]), np.abs(l[1:] - c[:-1])])
    out = np.full(len(c), np.nan)
    if len(c) >= n:
        prev = tr[:n].mean()
        out[n - 1] = prev
        for i in range(n, len(c)):
            prev = (prev * (n - 1) + tr[i]) / n
            out[i] = prev
    return out


def tt_trend(df):
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy()
    a = sma(atr_rma(h, l, c, 200), 200) * 0.8
    up, dn = sma(h, 10) + a, sma(l, 10) - a
    tr = np.zeros(len(c), dtype=int)
    for i in range(1, len(c)):
        cu = not np.isnan(up[i]) and not np.isnan(up[i - 1]) and c[i] > up[i] and c[i - 1] <= up[i - 1]
        cd = not np.isnan(dn[i]) and not np.isnan(dn[i - 1]) and c[i] < dn[i] and c[i - 1] >= dn[i - 1]
        tr[i] = 1 if cu else -1 if cd else tr[i - 1]
    return tr, up, dn


# ── 模型 ──
def load(name):
    tok = KronosTokenizer.from_pretrained('NeoQuasar/Kronos-Tokenizer-base')
    mdl = Kronos.from_pretrained(f'NeoQuasar/{name}')
    tok.eval(); mdl.eval()
    return KronosPredictor(mdl, tok, device='cpu', max_context=512)


COLS = ['open', 'high', 'low', 'close', 'volume', 'amount']


def run_batch(pred, df, ends, y_times, samples, CTX):
    """ends: 每個測試點最後一根 K 的位置；y_times: 每個測試點要預測的 5 個時間。回傳 [n, H] 收盤預測"""
    out = []
    for k in range(0, len(ends), BATCH):
        es, ys = ends[k:k + BATCH], y_times[k:k + BATCH]
        dfs = [df.iloc[e - CTX + 1:e + 1][COLS].reset_index(drop=True) for e in es]
        xts = [df.iloc[e - CTX + 1:e + 1].time.reset_index(drop=True) for e in es]
        yts = [pd.Series(y) for y in ys]
        res = pred.predict_batch(dfs, xts, yts, pred_len=H, T=1.0, top_p=0.9, sample_count=samples, verbose=False)
        out += [r.close.to_numpy().tolist() for r in res]
    return out


def next_trading_days(last, n):
    d, out = last, []
    while len(out) < n:
        d += timedelta(days=1)
        if d.weekday() < 5:
            out.append(d)
    return out


def next_hours(last, n):
    hours = [9, 10, 11, 12, 13]
    out, d = [], last.normalize()
    if last.hour < 13:
        out = [d + timedelta(hours=x) for x in hours if x > last.hour]
    while len(out) < n:
        d = next_trading_days(d, 1)[0]
        out += [d + timedelta(hours=x) for x in hours]
    return out[:n]


def live(pred, df, ys, paths, CTX):
    e = len(df) - 1
    dfs = [df.iloc[e - CTX + 1:e + 1][COLS].reset_index(drop=True)] * paths
    xts = [df.iloc[e - CTX + 1:e + 1].time.reset_index(drop=True)] * paths
    res = pred.predict_batch(dfs, xts, [pd.Series(ys)] * paths, pred_len=H, T=1.0, top_p=0.9, sample_count=1, verbose=False)
    closes = np.array([r.close.to_numpy() for r in res])   # [paths, H]
    highs = np.array([r.high.to_numpy() for r in res])
    lows = np.array([r.low.to_numpy() for r in res])
    c0 = float(df.close.iloc[-1])
    return {
        'last_time': str(df.time.iloc[-1]), 'last_close': c0, 'times': [str(t) for t in ys],
        'close_mean': closes.mean(0).round(2).tolist(),
        'close_p10': np.percentile(closes, 10, axis=0).round(2).tolist(),
        'close_p90': np.percentile(closes, 90, axis=0).round(2).tolist(),
        'high_max_med': float(np.median(highs.max(1))), 'low_min_med': float(np.median(lows.min(1))),
        'prob_up_end': float((closes[:, -1] > c0).mean()),
    }


def main():
    code = sys.argv[1]
    name, sym = STOCKS[code]
    torch.manual_seed(42); np.random.seed(42)
    torch.set_num_threads(os.cpu_count() or 2)
    t0 = time.time()

    d = yahoo(sym, '1d', 0)
    h1 = yahoo(sym, '60m', int(time.time()) - 729 * 86400)
    print(code, name, '日K', len(d), d.time.iloc[0].date(), '→', d.time.iloc[-1].date(), '| 1hK', len(h1))

    d_tr, d_up, d_dn = tt_trend(d)
    h_tr, _, _ = tt_trend(h1)
    small = load('Kronos-small')
    print('模型載入', round(time.time() - t0), '秒')

    # ── 日線回測 ──
    N = len(d)
    ends = [e for e in range(N - 1 - H - TEST_DAYS, N - H) if e >= 400][::STEP_D]
    t1 = time.time()
    preds = run_batch(small, d, ends, [d.time.iloc[e + 1:e + 1 + H].tolist() for e in ends], SAMPLES_BT, CTX_D)
    print('日線回測', len(ends), '點', round(time.time() - t1), '秒')
    daily = [{
        'date': str(d.time.iloc[e].date()), 'close': float(d.close.iloc[e]), 'pred': [round(x, 3) for x in p],
        'actual': d.close.iloc[e + 1:e + 1 + H].round(3).tolist(), 'tt': int(d_tr[e]),
    } for e, p in zip(ends, preds)]

    # ── 1 小時回測：在每個交易日最後一根（13:00）收盤時預測下一天 5 根 ──
    h1['day'] = h1.time.dt.normalize()
    last_of_day = h1.groupby('day').tail(1).index.to_numpy()
    cand = [e for e in last_of_day if e >= CTX_H - 1 and e + H < len(h1)]
    ends_h = cand[-TEST_DAYS_1H:][::STEP_1H]
    t1 = time.time()
    preds_h = run_batch(small, h1, ends_h, [h1.time.iloc[e + 1:e + 1 + H].tolist() for e in ends_h], SAMPLES_BT, CTX_H)
    print('1小時回測', len(ends_h), '點', round(time.time() - t1), '秒')
    hourly = [{
        'time': str(h1.time.iloc[e]), 'close': float(h1.close.iloc[e]), 'pred': [round(x, 3) for x in p],
        'actual': h1.close.iloc[e + 1:e + 1 + H].round(3).tolist(), 'tt': int(h_tr[e]),
    } for e, p in zip(ends_h, preds_h)]

    # ── 最新預測 ──
    base = load('Kronos-base')
    yd = next_trading_days(d.time.iloc[-1], H)
    yh = next_hours(h1.time.iloc[-1], H)
    fc = {
        'daily_small': live(small, d, yd, PATHS_LIVE, CTX_D),
        'daily_base': live(base, d, yd, PATHS_LIVE, CTX_D),
        'hourly_small': live(small, h1, yh, PATHS_LIVE, CTX_H),
        'hourly_base': live(base, h1, yh, PATHS_LIVE, CTX_H),
        'tt_daily': int(d_tr[-1]), 'tt_1h': int(h_tr[-1]),
        'tt_daily_flip_up': float(d_up[-1]), 'tt_daily_flip_dn': float(d_dn[-1]),
    }

    os.makedirs(os.path.join(os.path.dirname(__file__), 'output'), exist_ok=True)
    out = {'code': code, 'name': name, 'ctx_d': CTX_D, 'ctx_h': CTX_H, 'samples_bt': SAMPLES_BT, 'kronos_commit': os.environ.get('KRONOS_SHA', ''),
           'run_at': datetime.now(TPE).isoformat(timespec='minutes'), 'seconds': round(time.time() - t0),
           'daily_bt': daily, 'hourly_bt': hourly, 'forecast': fc}
    with open(os.path.join(os.path.dirname(__file__), 'output', f'{code}.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print('完成', round(time.time() - t0), '秒')


if __name__ == '__main__':
    main()
