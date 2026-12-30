#!/usr/bin/env python3
"""台股版當沖工具：開盤突破掃描、進場計時、出場規劃、歷史重播。改自 day-trader-skill（MIT，Jake Schincariol）。

只讀行情、只做多、不接券商、不下單、不推播。只用 Python 標準函式庫。

    python3 daytrade.py fetch --out day.json.gz [--date 2026-12-30] [--codes 2330,2454]
    python3 daytrade.py run --data day.json.gz --out 結果 [--at 10:15] [--codes 2330] [--r 1] [--max-loss 3000] [--discount 1]

規則（原版的規則，換成台股時間）
  掃描  9:00～9:15 三根 5 分 K 的最高、最低是「開盤區間」；之後第一根收完、而且收盤站上最高價的 5 分 K 就是突破
  進場  還沒突破＝等；剛突破 5 分鐘內＝剛觸發；更久＝已過；11:30 以後不再找新的
  出場  停損＝開盤區間中點（往下取到能掛的價位）；停利＝風險的 1 倍（--r 可改）；13:20 前一定出場，不留倉
  重播  用這檔最近約 60 天的 5 分 K 模擬 10,000 次剩下的時間，再把同一套規則套回過去每一天。都扣掉手續費、當沖稅、買賣各 1 檔滑價
"""
import argparse, datetime as dt, gzip, json, math, os, random, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import scan as S

SLOTS, LAST, NR = 52, 51, 3            # 9:00～13:15 共 52 根；最後一根 13:15 開始、13:20 收完；開盤區間 3 根
CUT, FEE, TAX, SEED, N = 30, .001425, .0015, 19, 10000    # 第 30 根 = 11:30
TOP, MAX_CODES = 200, 10


def hm(k): return "%d:%02d" % divmod(540 + 5 * k, 60)
def slot_of(t): return ((t.hour - 9) * 60 + t.minute) // 5
def fl(p): t = S.tick(p); return round(math.floor(p / t + 1e-6) * t, 2)
def ce(p): t = S.tick(p); return round(math.ceil(p / t - 1e-6) * t, 2)
def net(en, ex, disc): return ex / en - 1 - FEE * disc * (1 + ex / en) - TAX * ex / en


def eligible(day):
    """可當沖名單 {代號: True=不能先賣後買}。這裡只做先買後賣。"""
    out = {}
    j = S.get("https://www.twse.com.tw/rwd/zh/dayTrading/TWTB4U?date=%s&selectType=All&response=json" % day.strftime("%Y%m%d"))
    for u in (j, S.get("https://www.tpex.org.tw/www/zh-tw/intraday/list?date=%s&response=json" % day.strftime("%Y/%m/%d"), tries=7)):
        got = 0
        for t in S.tables(u):
            if "證券代號" in t["fields"]:
                for r in t["data"]: out[str(r[0]).strip()] = bool(str(r[2]).strip()); got += 1
        if not got: raise RuntimeError("%s 的可當沖名單是空的" % day)
    return out


def fugle(code, key):
    req = urllib.request.Request("https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/%s?timeframe=5" % code, headers={"X-API-KEY": key})
    with urllib.request.urlopen(req, timeout=20) as r: j = json.loads(r.read())
    return j.get("date"), [[int(dt.datetime.fromisoformat(d["date"]).timestamp()), d["open"], d["high"], d["low"], d["close"], (d["volume"] or 0) * 1000] for d in j.get("data") or []]


def cmd_fetch(a):
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) + dt.timedelta(hours=8)
    day = dt.date.fromisoformat(a.date) if a.date else now.date()
    if day > now.date() or day.weekday() > 4: raise RuntimeError("%s 不是能掃的日子" % day)
    prev = day
    for _ in range(14):                # 名單一律用前一個交易日：開盤時就知道，不偷看當天
        prev -= dt.timedelta(days=1)
        rows = S.official(prev)[0] if prev.weekday() < 5 else {}
        if rows: break
    else: raise RuntimeError("找不到前一個交易日")
    el, (spec, status) = eligible(prev), S.special()
    bad = {c for c, x in spec.items() if "處置" in x and S.active(x["處置"], (day - dt.timedelta(days=1)).isoformat())}
    codes = [c for c in a.codes.replace("，", ",").replace(" ", ",").split(",") if c][:MAX_CODES]
    ok = [r for r in rows.values() if r["code"] in el and r["code"] not in bad and (r["c"] or 0) >= 10]
    pool = sorted(ok, key=lambda r: -(r["val"] or 0))[:TOP]
    pool += [rows[c] for c in codes if c in rows and c not in {r["code"] for r in pool}]
    M, miss = {}, []

    def one(r):
        try: M[r["code"]] = S.yahoo(r["yf"], "5m", "60d")
        except Exception: miss.append(r["code"])
    with ThreadPoolExecutor(6) as ex: list(ex.map(one, pool))
    if len(M) < .9 * len(pool): raise RuntimeError("5 分 K 缺太多（%d／%d）" % (len(M), len(pool)))
    live, key = {}, os.environ.get("FUGLE_KEY", "").strip()
    for c in codes if key and day == now.date() else []:
        try:
            d, b = fugle(c, key)
            if d == day.isoformat() and b: M[c] = [x for x in M.get(c, []) if S.tw(x[0]).date() < day] + b; live[c] = now.strftime("%H:%M")
        except Exception as e: status["富果 " + c] = "抓不到：" + type(e).__name__
    doc = {"at": now.isoformat(timespec="seconds"), "day": day.isoformat(), "prev": prev.isoformat(), "rows": {r["code"]: r for r in pool}, "codes": codes,
           "eligible": {c: c in el and c not in bad for c in set(codes) | {r["code"] for r in pool}}, "status": status, "M": M, "live": live, "miss": miss}
    with gzip.open(a.out, "wt", encoding="utf-8") as f: json.dump(doc, f, ensure_ascii=False)
    print("掃 %s，名單用 %s：可當沖 %d 檔 → 成交值前 %d 檔，5 分 K 抓到 %d、缺 %d，富果即時 %d 檔" % (day, prev, len(ok), len(pool), len(M), len(miss), len(live)))


def sessions(raw):
    """{日期: [52 格]}；沒成交的格子用前一個收盤補平，還沒到的格子是 None。"""
    D = {}
    for x in raw:
        t = S.tw(x[0])
        if t.second or t.minute % 5 or not 0 <= slot_of(t) < SLOTS: continue
        D.setdefault(t.date().isoformat(), [None] * SLOTS)[slot_of(t)] = x[1:]
    for b in D.values():
        end = max(i for i, x in enumerate(b) if x)
        for i in range(1, end):
            if b[i] is None and b[i - 1]: c = b[i - 1][3]; b[i] = [c, c, c, c, 0]
    return D


def breakout(b, upto):
    """upto = 已收完的根數。回傳 (第幾根突破 或 None, 區間高, 區間低)。"""
    if upto < NR or any(x is None for x in b[:NR]): return None, None, None
    hi, lo = max(x[1] for x in b[:NR]), min(x[2] for x in b[:NR])
    for k in range(NR, min(upto, CUT)):
        if b[k] and b[k][3] > hi: return k, hi, lo
    return None, hi, lo


def follow(bars, en, st, tg, disc):
    """照計畫走完：停損優先；跳空跌破用開盤價。回傳 (結果, 出場價, 淨報酬)。"""
    c = en
    for x in bars:
        if x is None: continue
        o, h, l, c = x[:4]
        if o <= st or l <= st: p = min(o, st) - S.tick(st); return "停損", p, net(en, p, disc)
        if h >= tg: return "停利", tg, net(en, tg, disc)
    p = c - S.tick(c); return "時間到", p, net(en, p, disc)


def plan(en, hi, lo, r, lim, disc, max_loss):
    st = fl((hi + lo) / 2); risk = en - st
    if risk <= 0: return None
    tg = ce(en + r * risk); capped = tg > lim; tg = min(tg, lim)
    be = ce(en * (1 + FEE * disc) / (1 - FEE * disc - TAX))           # 含來回成本的打平價
    lot = 1000 * en; loss = -1000 * en * net(en, st - S.tick(st), disc)
    win, los = net(en, tg, disc), -net(en, st - S.tick(st), disc)
    p = {"entry": en, "stop": st, "target": tg, "breakeven": be, "risk_pct": round(100 * risk / en, 2), "lot_value": round(lot), "lot_loss": round(loss),
         "lot_win": round(1000 * en * win), "need_win": round(100 * los / (los + win)) if win > 0 else None, "warn": []}
    if win <= 0: p["warn"].append("停利價還不夠付成本")
    if capped: p["warn"].append("停利被漲停價擋住")
    if risk / en < .005: p["warn"].append("停損太近，正常跳動就會掃到")
    if en >= lim: p["warn"].append("已經漲停，買不到")
    if max_loss: p["lots"] = int(max_loss // loss) if loss > 0 else 0
    return p


def timemachine(D, day, k, p, r, disc):
    past = [(d, b) for d, b in sorted(D.items()) if d < day and all(b)]
    if len(past) < 20: return {"error": "完整的歷史不到 20 天（%d 天），不重播" % len(past)}
    pool = [[(b[i][0] / b[i - 1][3], b[i][1] / b[i - 1][3], b[i][2] / b[i - 1][3], b[i][3] / b[i - 1][3]) for _, b in past] for i in range(1, SLOTS)]
    rnd, cnt, tot = random.Random(SEED), {"停利": 0, "停損": 0, "時間到": 0}, 0.0
    en, st, tg = p["entry"], p["stop"], p["target"]
    for _ in range(N):
        c, path = en, None
        for i in range(k + 1, SLOTS):
            q = pool[min(SLOTS - 2, max(0, i - 1 + rnd.randint(-2, 2)))]; o, h, l, x = q[int(rnd.random() * len(q))]
            if c * l <= st: w, e = "停損", min(c * o, st) - S.tick(st); break
            if c * h >= tg: w, e = "停利", tg; break
            c *= x
        else: w, e = "時間到", c - S.tick(c)
        cnt[w] += 1; tot += net(en, e, disc)
    H = []
    for d, b in past:                                                  # 歷史：下一根開盤 + 1 檔才買到，比訊號價保守
        j, hi, lo = breakout(b, SLOTS)
        if j is None: continue
        e = b[j + 1][0] + S.tick(b[j + 1][0]); s = fl((hi + lo) / 2)
        if e > s: H.append(follow(b[j + 1:], e, s, ce(e + r * (e - s)), disc))
    return {"sessions": len(past), "sim": {q: round(100 * v / N, 1) for q, v in cnt.items()}, "sim_avg": round(100 * tot / N, 2),
            "hist": {"n": len(H), "win": sum(x[2] > 0 for x in H), "stop": sum(x[0] == "停損" for x in H), "target": sum(x[0] == "停利" for x in H),
                     "avg": round(100 * sum(x[2] for x in H) / len(H), 2) if H else None}}


def analyse(doc, code, upto, r, disc, max_loss):
    D, day, row = sessions(doc["M"].get(code) or []), doc["day"], doc["rows"].get(code)
    if not row: return {"code": code, "name": "", "state": "找不到這檔"}
    x = {"code": code, "name": row["name"], "eligible": doc["eligible"].get(code, False), "source": "富果即時" if code in doc["live"] else "Yahoo"}
    b = D.get(day)
    if not b or b[0] is None: return dict(x, state="今天沒有開盤的 5 分 K")
    have = max(i for i, q in enumerate(b) if q) + 1; seen = min(upto, have)
    k, hi, lo = breakout(b, seen)
    if hi is None: return dict(x, state="開盤區間還沒走完")
    last = b[seen - 1][3]
    x.update(or_high=hi, or_low=lo, last=last, last_at=hm(seen), lag=5 * (upto - seen), value=sum(q[3] * q[4] for q in b[:seen] if q))
    if k is None: return dict(x, state="今天不再找新的（過了 11:30 沒突破）" if seen >= CUT else "等：還差 %.1f%%" % (100 * (hi / last - 1)) if last < hi else "等：碰到但沒站上")
    age = 5 * (upto - k - 1); en = b[k][3]
    x.update(state="剛觸發" if age < 5 else "已過 %d 分鐘" % age, at=hm(k + 1), k=k, over=round(100 * (last / en - 1), 2), plan=plan(en, hi, lo, r, S.limit_up(row["c"]), disc, max_loss))
    if seen < have or seen >= SLOTS: x["after"] = b[k + 1:]            # 事後看：只有重播過去時才有
    x["D"] = D
    return x


def cmd_run(a):
    with gzip.open(a.data, "rt", encoding="utf-8") as f: doc = json.load(f)
    at = dt.datetime.fromisoformat(doc["at"]); today = at.date().isoformat() == doc["day"]
    clock = dt.time.fromisoformat(a.at.zfill(5)) if a.at else (at.time() if today else dt.time(13, 20))
    if today and clock > at.time(): raise RuntimeError("%s 還沒到，現在是 %s" % (a.at, at.strftime("%H:%M")))
    upto = max(0, min(SLOTS, slot_of(clock)))
    if upto <= NR: raise RuntimeError("最早 9:20 以後才掃得到：開盤區間要到 9:15，突破那根最快 9:20 收完")
    R = [analyse(doc, c, upto, a.r, a.discount, a.max_loss) for c in doc["rows"]]
    hits = [x for x in R if x.get("plan")]; hits.sort(key=lambda x: -x["value"])
    usable = [x for x in R if "or_high" in x]; want = [x for x in R if x["code"] in doc["codes"]]
    want += [{"code": c, "name": "", "state": "找不到這檔"} for c in doc["codes"] if c not in doc["rows"]]
    deep = want + [x for x in hits if x not in want][:a.top]
    for x in deep:
        if x.get("plan"): x["tm"] = timemachine(x["D"], doc["day"], x["k"], x["plan"], a.r, a.discount)
    lag = sorted(x["lag"] for x in usable); lag = lag[len(lag) // 2] if lag else 0
    out = ["# 台股當沖工具 %s %s" % (doc["day"], hm(upto)), "",
           "資料抓取時間 %s，名單用 %s 的可當沖名單、成交值前 %d 檔（處置股已排除）。" % (doc["at"][5:16].replace("T", " "), doc["prev"], TOP),
           "行情只到約 %s：Yahoo 台股大約慢 20 分鐘；標「富果即時」的才是即時。" % hm(max(0, upto - lag // 5)) if lag else "這是已收完的 5 分 K，不是逐筆即時。", "",
           "掃得到的 %d 檔，已經突破開盤區間的 %d 檔。" % (len(usable), len(hits)), ""]
    f = lambda v: "%g" % round(v, 2)
    for x in deep:
        out.append("## %s %s：%s%s" % (x["name"], x["code"], x["state"], "" if x.get("eligible", True) else "（不能當沖）"))
        out.append("")
        if "or_high" in x: out.append("- 開盤區間 %s～%s，%s 價格 %s（%s）" % (f(x["or_low"]), f(x["or_high"]), x["last_at"], f(x["last"]), x["source"]))
        p = x.get("plan")
        if p:
            out.append("- %s 突破，訊號價 **%s**；停損 **%s**（−%.1f%%），停利 **%s**，打平價 %s，13:20 前一定出場" % (x["at"], f(p["entry"]), f(p["stop"]), p["risk_pct"], f(p["target"]), f(p["breakeven"])))
            out.append("- 買 1 張約 %s 元；停損約賠 %s 元，停利約賺 %s 元（含成本）%s" % ("{:,}".format(p["lot_value"]), "{:,}".format(p["lot_loss"]), "{:,}".format(p["lot_win"]),
                       "；照你的上限最多 %d 張" % p["lots"] if "lots" in p else ""))
            if x["over"] > 0: out.append("- 現在比訊號價高 %.1f%%，追進去停損距離更遠，上面的數字不適用" % x["over"])
            t = x.get("tm") or {}
            if "sim" in t:
                out.append("- 重播 1 萬次：先停利 %s%%、先停損 %s%%、到時間 %s%%，平均每筆 **%+.2f%%**" % (t["sim"]["停利"], t["sim"]["停損"], t["sim"]["時間到"], t["sim_avg"]))
                h = t["hist"]; out.append("- 這檔過去 %d 天同規則出現 %d 次，扣成本賺 %d 次，平均 %s" % (t["sessions"], h["n"], h["win"], "%+.2f%%" % h["avg"] if h["n"] else "—"))
            elif "error" in t: out.append("- " + t["error"])
            if p["warn"]: out.append("- 要小心：" + "、".join(p["warn"]))
        out.append("")
    aft = [follow(x["after"], x["plan"]["entry"], x["plan"]["stop"], x["plan"]["target"], a.discount) for x in hits if x.get("after") and any(x["after"]) and x["eligible"] and "已經漲停，買不到" not in x["plan"]["warn"]]
    if aft:
        out += ["## 事後看：這天全部突破的 %d 檔照計畫做會怎樣" % len(aft), "",
                "停利 %d、停損 %d、到時間 %d；扣成本賺錢 %d 檔，平均每筆 %+.2f%%。" % (*(sum(q[0] == w for q in aft) for w in ("停利", "停損", "時間到")), sum(q[2] > 0 for q in aft), 100 * sum(q[2] for q in aft) / len(aft)), ""]
    out += ["成本：手續費 0.1425%% × %g 折扣、當沖稅 0.15%%、出場 1 檔滑價。" % a.discount, S.NOTE]
    for x in R:
        x.pop("D", None); x.pop("after", None)
    open(a.out + ".md", "w", encoding="utf-8").write("\n".join(out) + "\n")
    json.dump({"day": doc["day"], "at": hm(upto), "hits": hits, "asked": want, "after": aft}, open(a.out + ".json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("寫好了：突破 %d 檔，細看 %d 檔" % (len(hits), len(deep)))       # 執行紀錄是公開的，不印個股


def main():
    ap = argparse.ArgumentParser(); s = ap.add_subparsers(dest="cmd", required=True)
    p = s.add_parser("fetch"); p.add_argument("--out", default="day.json.gz"); p.add_argument("--date", default=""); p.add_argument("--codes", default="")
    p = s.add_parser("run"); p.add_argument("--data", default="day.json.gz"); p.add_argument("--out", default="當沖"); p.add_argument("--at", default="")
    p.add_argument("--r", type=float, default=1); p.add_argument("--discount", type=float, default=1); p.add_argument("--max-loss", type=float, default=0); p.add_argument("--top", type=int, default=5)
    a = ap.parse_args()
    try: {"fetch": cmd_fetch, "run": cmd_run}[a.cmd](a)
    except RuntimeError as e: sys.exit("停下來了：%s" % e)


if __name__ == "__main__": main()
