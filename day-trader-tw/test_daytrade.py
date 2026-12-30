"""當沖工具測試（假資料，不用網路）：python3 test_daytrade.py"""
import datetime as dt, gzip, json, os, random, subprocess, sys, tempfile
import daytrade as T, scan as S
H = os.path.dirname(os.path.abspath(__file__))
flat = [100, 100.5, 99.5, 100, 1000]
b = [flat] * 9 + [[100, 101.5, 100, 101, 2000]] + [[101, 101.2, 100.8, 101, 500]] * 42
assert T.breakout(b, 9) == (None, 100.5, 99.5) and T.breakout(b, 10)[0] == 9, "收盤站上才算"
assert T.breakout([flat] * 9 + [[100, 109, 100, 100.4, 9]] + [flat] * 42, 52)[0] is None, "只有上影線不算"
assert T.breakout([flat] * 30 + [[100, 109, 100, 108, 9]] * 22, 52)[0] is None, "11:30 以後不算"
assert T.follow([[100, 106, 94, 100, 1]], 100, 95, 105, 1)[0] == "停損", "同一根都碰到算停損"
assert T.follow([[90, 91, 89, 90, 1]], 100, 95, 105, 1)[1] == 90 - S.tick(95), "跳空跌破用開盤價"
p = T.plan(101, 100.5, 99.5, 1, 110, 1, 3000)
assert (p["stop"], p["target"]) == (100, 102) and p["breakeven"] == 101.5 and p["lots"] == 1, p
assert T.net(101, p["breakeven"], 1) >= 0 > T.net(101, 101, 1)
assert "停利被漲停價擋住" in T.plan(109, 108, 104, 1, 110, 1, 0)["warn"]
rnd = random.Random(1); raw = []; day = dt.datetime(2026, 9, 1)
while len(raw) < 52 * 40:
    if day.weekday() < 5:
        c = 100.0
        for k in range(52):
            o = c; c = max(90, c * (1 + rnd.gauss(0, .003))); t = day + dt.timedelta(minutes=540 + 5 * k - 480)
            raw.append([int((t - dt.datetime(1970, 1, 1)).total_seconds()), o, max(o, c) * 1.001, min(o, c) * .999, c, 1000])
        last = day.date().isoformat()
    day += dt.timedelta(1)
def run(at, now, cut=0, codes=("1111",)):
    d = tempfile.mkdtemp(); m = raw[:len(raw) - cut]
    json.dump({"at": now, "day": last, "prev": last, "rows": {"1111": {"code": "1111", "name": "測試", "c": 100}}, "codes": list(codes), "eligible": {"1111": True}, "status": {}, "M": {"1111": m}, "live": {}, "miss": []},
              gzip.open(d + "/x.gz", "wt", encoding="utf-8"))
    r = subprocess.run([sys.executable, "-B", H + "/daytrade.py", "run", "--data", d + "/x.gz", "--out", d + "/o", "--at", at], capture_output=True, text=True)
    return r, open(d + "/o.md", encoding="utf-8").read() if r.returncode == 0 else ""
assert "還沒到" in run("10:30", last + "T10:00:00")[0].stderr and "最早" in run("9:15", last + "T10:00:00")[0].stderr
r, m = run("", last + "T10:00:00", 44); assert "慢 20 分鐘" in m and "剛觸發" not in m, (r.stderr, m)
assert "找不到這檔" in run("", last + "T13:40:00", 0, ("1111", "9999"))[1]
a, c = run("", last + "T13:40:00")[1], run("", last + "T13:40:00")[1]; assert a == c, "同樣資料要有同樣結果"
print("全部通過")
