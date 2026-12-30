#!/usr/bin/env python3
"""台股版圖形掃描（改自 day-trader-skill 的 trader-scanner/scan.py，MIT 授權，原作者 Jake Schincariol）。

只用 Python 標準函式庫。只讀公開行情，不接券商、不下單、不推播、不需要任何密碼。

    python3 scan.py fetch --out data.json.gz              # 抓名單＋日線＋1 小時線（要能連證交所、櫃買、Yahoo）
    python3 scan.py daily --data data.json.gz --out 結果   # 掃描，寫出 結果.md 和 結果.json（不用網路）

跟原版不同的地方
  名單    原版抓那斯達克的美股名單；這裡抓證交所、櫃買「當天收盤行情」裡的四碼普通股（ETF、權證、特別股不掃）
  收盤價  最後一天的開高低收量一律用交易所官方數字，之前的歷史用 Yahoo
  門檻    股價 10 元以上、20 日平均成交值 5,000 萬以上（原版是 5 美元、100 萬股）
  漲跌停  10%，照台股升降單位算；收在漲停的另外標示
  交易日  不寫死假日表：官方當天有行情才算交易日
  沒有搬  開盤 15 分鐘突破（orb）：那是當沖用的，而且 Yahoo 台股盤中慢約 20 分鐘

掃描是「符合條件的名單」，不是買進名單。
"""
import argparse, datetime as dt, gzip, json, math, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {"User-Agent": "Mozilla/5.0 (compatible; tw-scanner/1.0)", "Accept": "*/*"}
HOSTS = ("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")
MIN_PRICE, MIN_VALUE, PRE_VALUE, MIN_BARS = 10, 5e7, 1.5e7, 61
NOTE = "掃描結果是「符合條件的名單」，不是買進名單。以上僅供參考，最終決策由你自己負責。"

SETUPS = {  # 代號: (名稱, 類別)
    "breakout_20d": ("突破20日收盤新高", "型態"), "bull_flag": ("強勢後橫盤", "型態"), "reclaim_ma20": ("站回月線", "型態"),
    "oversold": ("RSI低於30", "超賣"), "oversold_bounce": ("超賣後反彈", "超賣"), "deep_rebound": ("跌深反彈", "超賣"),
    "tt_flip": ("Target Trend日線剛翻多", "翻多"), "bayes_flip": ("Bayesian日線剛翻多", "翻多"), "bayes_frame": ("Bayesian長紅身綠框", "翻多"),
    "vol_surge": ("放量上漲(2倍以上)", "量能"), "engulf": ("多頭吞噬", "K棒"), "hammer": ("低檔長下影線", "K棒"),
}


# ---------------------------------------------------------------- 網路
def get(url, tries=4, timeout=25):
    last = None
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError, ValueError) as e:
            last = e
            if isinstance(e, urllib.error.HTTPError) and e.code == 404: break
            time.sleep(1.5 * (k + 1))
    raise RuntimeError("%s：%s" % (urllib.parse.urlsplit(url).netloc, last))


def num(s):
    try:
        v = float(str(s).replace(",", "").strip())
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def tables(doc):
    return [t for t in (doc.get("tables") or [doc]) if isinstance(t, dict) and t.get("fields") and t.get("data")]


def pick(fields, *keys):
    f = [str(x).replace(" ", "").replace("<br>", "") for x in fields]
    for k in keys:
        for i, x in enumerate(f):
            if x == k or x.startswith(k): return i
    raise RuntimeError("交易所表格的欄位變了，找不到「%s」：%s" % (keys[0], f))


def official(day):
    """交易所網站的當日收盤行情 -> ({代號: 資料}, 加權指數收盤)。那天沒有行情回傳 ({}, None)。"""
    out, idx = {}, None
    j = get("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=%s&type=ALLBUT0999&response=json" % day.strftime("%Y%m%d"))
    for t in tables(j):
        for r in t["data"]:
            if str(r[0]).strip() == "發行量加權股價指數": idx = num(r[1])
        if "證券代號" in "".join(map(str, t["fields"])):
            _rows(t, "tse", ".TW", out, ("證券代號",), ("證券名稱",), ("成交股數",), ("成交金額",))
    if not out: return {}, None
    n = len(out)
    j = get("https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s&type=EW&response=json" % urllib.parse.quote(day.strftime("%Y/%m/%d")), tries=7)
    got = str(j.get("date") or "")
    if got and got.replace("/", "") not in (day.strftime("%Y%m%d"), "%d%s" % (day.year - 1911, day.strftime("%m%d"))):
        raise RuntimeError("櫃買回的是 %s，不是 %s" % (got, day))
    for t in tables(j):
        _rows(t, "otc", ".TWO", out, ("代號",), ("名稱",), ("成交股數",), ("成交金額",))
    if len(out) == n: raise RuntimeError("櫃買 %s 的名單是空的" % day)
    return out, idx


def _rows(t, mkt, sfx, out, *k):
    f = t["fields"]
    c, nm, v, val = [pick(f, *x) for x in k]
    o, h, l, cl = pick(f, "開盤"), pick(f, "最高"), pick(f, "最低"), pick(f, "收盤")
    for r in t["data"]:
        code = str(r[c]).strip()
        if len(code) == 4 and code.isdigit() and code[0] != "0":
            out[code] = {"code": code, "name": str(r[nm]).strip(), "mkt": mkt, "yf": code + sfx, "o": num(r[o]), "h": num(r[h]),
                         "l": num(r[l]), "c": num(r[cl]), "v": num(r[v]), "val": num(r[val])}


def special():
    """處置股、注意股。抓不到就說抓不到，不當成沒有。"""
    out, status = {}, {}
    for key, name, url in (
            ("處置", "證交所處置", "https://www.twse.com.tw/rwd/zh/announcement/punish?response=json"),
            ("處置", "櫃買處置", "https://www.tpex.org.tw/www/zh-tw/bulletin/disposal?response=json"),
            ("注意", "證交所注意", "https://www.twse.com.tw/rwd/zh/announcement/notice?response=json"),
            ("注意", "櫃買注意", "https://www.tpex.org.tw/www/zh-tw/bulletin/attention?response=json")):
        try:
            ts = [t for t in (get(url).get("tables") or [get(url)]) if t.get("fields")]
            n = 0
            for t in ts:
                c = pick(t["fields"], "證券代號", "代號")
                p = next((i for i, x in enumerate(t["fields"]) if "起迄" in str(x) or "起訖" in str(x)), None)
                for r in t.get("data") or []:
                    code = str(r[c]).strip(); n += 1
                    out.setdefault(code, {})[key] = str(r[p]) if p is not None else ""
            status[name] = n if ts else "表格格式不認得"
        except Exception as e:
            status[name] = "抓不到：%s" % str(e)[:80]
    return out, status


def yahoo(sym, interval, rng):
    last = None
    for host in HOSTS * 2:
        try:
            x = get("%s/v8/finance/chart/%s?interval=%s&range=%s&includePrePost=false" % (host, urllib.parse.quote(sym), interval, rng), tries=1)["chart"]["result"][0]
            q = x["indicators"]["quote"][0]
            return [[t, q["open"][i], q["high"][i], q["low"][i], q["close"][i], q["volume"][i] or 0] for i, t in enumerate(x.get("timestamp") or [])
                    if None not in (q["open"][i], q["high"][i], q["low"][i], q["close"][i])]
        except Exception as e:
            last = e; time.sleep(1.5)
    raise RuntimeError(str(last))


def tw(ts): return dt.datetime(1970, 1, 1) + dt.timedelta(seconds=ts, hours=8)


def cmd_fetch(a):
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) + dt.timedelta(hours=8)
    day = dt.date.fromisoformat(a.date) if a.date else (now.date() if now.time() >= dt.time(15, 0) else now.date() - dt.timedelta(days=1))
    for _ in range(12):  # 往回找最近一個有官方行情的日子（連假也找得到）
        rows, idx = official(day) if day.weekday() < 5 else ({}, None)
        if rows: break
        if a.date: raise RuntimeError("%s 沒有官方行情（休市，或還沒公布）" % day)
        print(day, "沒有官方行情，往前一天找"); day -= dt.timedelta(days=1)
    else: raise RuntimeError("找不到最近的交易日")
    want = [r for r in rows.values() if (r["val"] or 0) >= PRE_VALUE and r["c"]]
    print("官方名單 %s：%d 檔，成交值夠的 %d 檔" % (day, len(rows), len(want)))
    spec, status = special(); print("處置／注意：", status)
    D, H, miss = {}, {}, []

    def one(r, dst, interval, rng):
        try: dst[r["code"]] = yahoo(r["yf"], interval, rng)
        except Exception: miss.append(r["code"] + "/" + interval)
    with ThreadPoolExecutor(8) as ex: list(ex.map(lambda r: one(r, D, "1d", "2y"), want))
    with ThreadPoolExecutor(6) as ex: list(ex.map(lambda r: one(r, H, "60m", "6mo"), [r for r in want if r["val"] >= MIN_VALUE and r["code"] in D]))
    index = yahoo("^TWII", "1d", "2y")
    doc = {"at": now.isoformat(timespec="seconds"), "day": day.isoformat(), "index_close": idx, "index": index, "rows": rows, "special": spec,
           "special_status": status, "D": D, "H": H, "miss": miss}
    with gzip.open(a.out, "wt", encoding="utf-8") as f: json.dump(doc, f, ensure_ascii=False)
    print("日線 %d、1 小時 %d、缺 %d" % (len(D), len(H), len(miss)))
    if len(D) < len(want) * .95: raise RuntimeError("日線缺太多，這次不能用")


# ---------------------------------------------------------------- 指標
def sma(x, n):
    out, s, k = [None] * len(x), 0.0, 0
    for i, v in enumerate(x):
        if v is None: s, k = 0.0, 0; continue
        s += v; k += 1
        if k > n: s -= x[i - n]; k = n
        if k == n: out[i] = s / n
    return out


def ema(x, n):  # 跟 Pine 的 ta.ema 一樣，第一個有效值起算
    out, p, a = [], None, 2 / (n + 1)
    for v in x:
        if v is not None: p = v if p is None else a * v + (1 - a) * p
        out.append(p if v is not None else None)
    return out


def atr(b, n):
    out, p, s = [None] * len(b), None, 0.0
    for i, x in enumerate(b):
        tr = x[2] - x[3] if i == 0 else max(x[2], b[i - 1][4]) - min(x[3], b[i - 1][4])
        if i < n:
            s += tr
            if i == n - 1: p = s / n
        else: p = (p * (n - 1) + tr) / n
        if i >= n - 1: out[i] = p
    return out


def target_trend(b, n=10):
    """和戰情室 tt.js 同一套公式。回傳 (每根的方向, 翻多價, 翻空價)。"""
    at, sh, sl = sma(atr(b, 200), 200), sma([x[2] for x in b], n), sma([x[3] for x in b], n)
    up = [None if x is None or y is None else y + .8 * x for x, y in zip(at, sh)]
    dn = [None if x is None or y is None else y - .8 * x for x, y in zip(at, sl)]
    tr = [0] * len(b)
    for i in range(1, len(b)):
        c, p, tr[i] = b[i][4], b[i - 1][4], tr[i - 1]
        if up[i] is not None and up[i - 1] is not None:
            if c > up[i] and p <= up[i - 1]: tr[i] = 1
            elif c < dn[i] and p >= dn[i - 1]: tr[i] = -1
    return tr, up[-1], dn[-1]


def bayes(b, L=60, G=20, gap=10):
    """TradingView 公開指標 Bayesian Trend 的上漲機率（0～1）。大於 0.52 偏多，小於 0.48 偏空。"""
    s, v = [(x[2] + x[3] + x[4]) / 3 for x in b], [x[5] for x in b]

    def sig(m):
        r = []
        for i, x in enumerate(s):
            z = 0.0
            for k in range(10):
                j = i - (gap - k)
                if j >= 0 and m[j] is not None and x >= m[j]: z = 1 - .1 * k; break
            r.append(z)
        return ema(r, 4)

    def group(n):
        e = ema(s, n); e2 = ema([2 * p - q for p, q in zip(e, ema(e, n))], n)
        sv, vv = sma([p * q for p, q in zip(s, v)], n), sma(v, n)
        vw = [None if p is None or not q else p / q for p, q in zip(sv, vv)]
        return [sum(z) / 4 for z in zip(*(sig(m) for m in (sma(s, n), e, e2, vw)))]
    out = []
    for p, q in zip(group(L), group(L - G)):
        d = p * q + (1 - p) * (1 - q); out.append(p * q / d if d else 0.0)
    return out


def rsi(c, n=14):  # 原版的 Wilder RSI
    g = [max(0.0, c[i] - c[i - 1]) for i in range(1, len(c))]; l = [max(0.0, c[i - 1] - c[i]) for i in range(1, len(c))]
    p, q = sum(g[:n]) / n, sum(l[:n]) / n
    for i in range(n, len(g)): p, q = (p * (n - 1) + g[i]) / n, (q * (n - 1) + l[i]) / n
    return 100 - 100 / (1 + p / q) if q else 100.0


def tick(p): return .01 if p < 10 else .05 if p < 50 else .1 if p < 100 else .5 if p < 500 else 1 if p < 1000 else 5


def limit_up(prev):
    x = prev * 1.1; t = tick(x)
    return round(math.floor(x / t + 1e-9) * t, 2)


# ---------------------------------------------------------------- 掃描
def bars_of(raw, row, day):
    """Yahoo 歷史（那天以前）＋官方當天那一根。"""
    b = [x for x in raw if tw(x[0]).date().isoformat() < day]
    if row["o"] and row["h"] and row["l"] and row["c"]: b.append([None, row["o"], row["h"], row["l"], row["c"], row["v"] or 0])
    return b


def setups(b):
    c, h, l, v = ([x[i] for x in b] for i in (4, 2, 3, 5))
    o, last, prev = b[-1][1], c[-1], c[-2]
    ma20, ma20p = sum(c[-20:]) / 20, sum(c[-21:-1]) / 20
    r, rp, hi60 = rsi(c), rsi(c[:-1]), max(h[-60:])
    body, rng = abs(last - o), h[-1] - l[-1]
    volx = v[-1] / (sum(v[-21:-1]) / 20 or 1)
    pos = (last - l[-1]) / rng if rng else 1.0                       # 收在當天高低的哪裡，1 = 最高
    t = []
    # 前五個是原版的條件，數字沒有動
    if last > max(c[-21:-1]): t.append("breakout_20d")
    if c[-6] / c[-16] - 1 > .10 and (max(c[-5:]) - min(c[-5:])) / last < .05: t.append("bull_flag")
    if prev < ma20p and last > ma20: t.append("reclaim_ma20")
    if r < 30: t.append("oversold")
    if rp < 30 and last > prev: t.append("oversold_bounce")
    # 以下是照截圖那份清單加的
    ready = len(b) >= 400
    tr, up, dn = target_trend(b) if ready else ([0, 0], None, None)
    if tr[-1] == 1 and tr[-2] == -1: t.append("tt_flip")
    p = bayes(b[-300:]) if len(b) >= 200 else None
    if p and p[-1] > .52 >= p[-2]: t.append("bayes_flip")
    avg_body = sum(abs(x[4] - x[1]) for x in b[-21:-1]) / 20
    if p and p[-1] < .48 and last > o and body / o >= .015 and body >= 1.5 * avg_body and last <= .9 * hi60: t.append("bayes_frame")
    if volx >= 2 and last > prev: t.append("vol_surge")
    if c[-2] < b[-2][1] and last > o and o <= c[-2] and last >= b[-2][1] and body > abs(c[-2] - b[-2][1]): t.append("engulf")
    if rng and min(o, last) - l[-1] >= max(2 * body, .6 * rng) and l[-1] <= min(l[-11:-1]): t.append("hammer")
    if last <= .8 * hi60 and last / prev >= 1.03 and pos >= .67: t.append("deep_rebound")
    warn = []
    if last >= limit_up(prev) - 1e-9: warn.append("收在漲停")
    if rng and rng / prev >= .02 and pos < .5 and any(k in t for k in ("breakout_20d", "reclaim_ma20", "tt_flip", "vol_surge")): warn.append("留上影線，收在下半部")
    if "breakout_20d" in t and last <= max(h[-21:-1]): warn.append("還沒過20日最高價%g" % round(max(h[-21:-1]), 2))
    if volx < 1 and last > prev and t != ["bull_flag"]: warn.append("上漲但量比平常少")
    if .08 <= last / prev - 1 and "收在漲停" not in warn: warn.append("當天已漲8%以上")
    if last / ma20 > 1.15 or r > 80: warn.append("短線漲多")
    return t, warn, {"close": last, "pct": round((last / prev - 1) * 100, 2), "rsi": round(r, 1), "volx": round(volx, 2), "ma20": round(ma20, 2),
                     "from_hi60": round((last / hi60 - 1) * 100, 1), "tt": tr[-1], "tt_up": up, "tt_dn": dn, "bayes": None if p is None else round(p[-1], 2)}


def h1_state(raw, day, close):
    b = [x for x in raw if tw(x[0]).minute == 0 and x[2] and tw(x[0]).date().isoformat() <= day]
    if len(b) < 400 or tw(b[-1][0]).date().isoformat() != day: return None
    b[-1] = b[-1][:4] + [close, b[-1][5]]                             # 最後一根補上官方收盤（含 13:30 集合競價）
    return target_trend(b)[0][-1]


def scan(doc):
    day, hits, n = doc["day"], [], {"official": len(doc["rows"]), "fetched": len(doc["D"]), "illiquid": 0, "short": 0, "adjusted": 0, "scanned": 0}
    for code, raw in doc["D"].items():
        row, b = doc["rows"][code], None
        b = bars_of(raw, row, day)
        if len(b) < MIN_BARS: n["short"] += 1; continue
        val = sum(x[4] * x[5] for x in b[-20:]) / 20
        if row["c"] < MIN_PRICE or val < MIN_VALUE: n["illiquid"] += 1; continue
        if any(abs(b[i][4] / b[i - 1][4] - 1) > .115 for i in range(len(b) - 60, len(b))): n["adjusted"] += 1; continue
        n["scanned"] += 1
        t, warn, m = setups(b)
        if not t: continue
        sp = doc["special"].get(code, {})
        if "處置" in sp and active(sp["處置"], day): warn.insert(0, "處置股")
        if "注意" in sp: warn.append("注意股")
        hits.append(dict(m, code=code, name=row["name"], mkt=row["mkt"], setups=t, groups=len({SETUPS[k][1] for k in t}), warn=warn,
                         value=round(row["val"] / 1e8, 1), h1=h1_state(doc["H"].get(code, []), day, row["c"])))
    ib = [x for x in doc["index"] if tw(x[0]).date().isoformat() < day] + [x for x in doc["index"] if tw(x[0]).date().isoformat() == day][:1]
    c = doc["index_close"]
    if tw(ib[-1][0]).date().isoformat() != day and c: ib.append([None, c, c, c, c, 0])
    if c: ib[-1] = ib[-1][:4] + [c, 0]
    tr, up, dn = target_trend(ib)
    hits.sort(key=lambda x: (-x["groups"], -x["value"]))
    n["hits"] = len(hits)
    return {"day": day, "at": doc["at"], "counts": n, "special_status": doc["special_status"], "miss": len(doc["miss"]),
            "index": {"close": ib[-1][4], "tt": tr[-1], "tt_up": round(up), "tt_dn": round(dn)}, "note": NOTE, "hits": hits}


def active(period, day):
    """處置起迄（民國或西元）是否包含掃描日的下一天；看不懂就當作還在處置。"""
    import re
    d = re.findall(r"(\d{2,4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})", period)
    if len(d) < 2: return True
    y, m, dd = map(int, d[1])
    return dt.date(y + 1911 if y < 1911 else y, m, dd) > dt.date.fromisoformat(day)


def focus(res):  # 重點觀察：至少三類條件同時出現、日線 Target Trend 多、沒有任何警告
    return [h for h in res["hits"] if h["groups"] >= 3 and h["tt"] == 1 and not h["warn"]]


def cmd_daily(a):
    with gzip.open(a.data, "rt", encoding="utf-8") as f: res = scan(json.load(f))
    f, n, ix = focus(res), res["counts"], res["index"]
    w = {1: "多", -1: "空", 0: "—", None: "—"}
    line = lambda h: "| %s %s | %g | %+.1f%% | %.1f 倍 | %s／%s | %s | %s |" % (h["name"], h["code"], h["close"], h["pct"], h["volx"], w[h["tt"]], w[h["h1"]],
                                                                          "、".join(SETUPS[k][0] for k in h["setups"]), "、".join(h["warn"]) or "無")
    head = "| 股票 | 收盤 | 漲跌 | 量比 | 日線／1小時 | 符合的條件 | 要小心 |\n|---|---|---|---|---|---|---|"
    out = ["# 台股圖形掃描 %s 收盤" % res["day"], "",
           "加權指數 %s，日線 Target Trend **%s**（收盤%s %s 才會翻%s）。" % (("{:,.0f}".format(ix["close"]), w[ix["tt"]]) + (("跌破", "{:,}".format(ix["tt_dn"]), "空") if ix["tt"] == 1 else ("站上", "{:,}".format(ix["tt_up"]), "多"))), "",
           "上市上櫃普通股 %d 檔 → 成交值夠、真的掃描的 %d 檔 → 符合任一條件的 %d 檔 → 重點觀察 %d 檔。" % (n["official"], n["scanned"], n["hits"], len(f)),
           "沒掃的：成交值太小或股價低於 10 元 %d 檔、上市不夠久 %d 檔、近 60 天有除權減資或異常跳動 %d 檔、行情抓不到 %d 筆。" % (
               n["official"] - n["fetched"] + n["illiquid"], n["short"], n["adjusted"], res["miss"]),
           "處置／注意股名單：" + "、".join("%s %s" % (k, "%d 筆" % v if isinstance(v, int) else v) for k, v in res["special_status"].items()), "",
           "## 重點觀察", "", "至少三類條件同時出現、日線偏多、而且沒有警告。", "", head] + ([line(h) for h in f] or ["| 今天沒有 |  |  |  |  |  |  |"]) + [
           "", "## 條件也多，但有警告或日線偏空", "", head] + [line(h) for h in res["hits"] if h["groups"] >= 3 and h not in f] + ["", "## 各條件的名單（成交值大的在前，各列 10 檔）"]
    for k, (nm, _) in SETUPS.items():
        s = sorted((h for h in res["hits"] if k in h["setups"]), key=lambda h: -h["value"])
        out += ["", "### %s：%d 檔" % (nm, len(s)), "", head] + [line(h) for h in s[:10]]
    out += ["", NOTE]
    open(a.out + ".md", "w", encoding="utf-8").write("\n".join(out) + "\n")
    json.dump(res, open(a.out + ".json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\n".join(out[:out.index("## 各條件的名單（成交值大的在前，各列 10 檔）")]))


def main():
    ap = argparse.ArgumentParser(description="台股圖形掃描"); s = ap.add_subparsers(dest="cmd", required=True)
    p = s.add_parser("fetch"); p.add_argument("--out", default="data.json.gz"); p.add_argument("--date", default="")
    p = s.add_parser("daily"); p.add_argument("--data", default="data.json.gz"); p.add_argument("--out", default="結果")
    a = ap.parse_args()
    try: {"fetch": cmd_fetch, "daily": cmd_daily}[a.cmd](a)
    except RuntimeError as e: sys.exit("停下來了：%s" % e)


if __name__ == "__main__": main()
