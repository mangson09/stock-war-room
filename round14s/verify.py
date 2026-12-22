"""只用輸出的 CSV 重新計算，不用 JavaScript 引擎的任何結果。"""
import csv, sys, os, math, collections
D = sys.argv[1]; rd = lambda f: list(csv.DictReader(open(os.path.join(D, f), encoding='utf-8-sig'))); bad = 0
def ok(n, c, x=''):
    global bad; bad += not c; print('通過' if c else '失敗', n, x)
main = {(r['期間'], r['策略'], r['成本'], r['排序']): r for r in rd('放空_主表.csv') if r['版本'] == '正式'}
T = collections.defaultdict(list); mx = 0
for r in rd('放空_逐筆成交.csv'):
    T[(r['期間'], r['策略'], r['成本'], r['排序'])].append(r); g, P, x, c = (float(r[k]) for k in ('放空金額', '放空還原價', '回補還原價', '總成本')); mx = max(mx, abs(g * (1 - x / P) - c - float(r['淨損益'])))
ok('每筆放空損益＝金額×(1−回補價÷放空價)−成本', mx < 1e-4, mx)
E = collections.defaultdict(list)
for r in rd('放空_每日帳戶.csv'): E[(r['期間'], r['策略'], r['成本'], r['排序'])].append(r)
a = b = m = w = 0
for k, L in E.items():
    end = '2014-12' if k[0] < '2015' else '2026-11'; e = 6e5; pk = 6e5; dd = 0; me = {}
    for r in L:
        v = float(r['淨值']); me[r['日期'][:7]] = v
        if r['日期'][:7] <= end: pk = max(pk, v); dd = min(dd, v / pk - 1)
    p = 6e5; rs = []
    for q in sorted(me):
        if q <= end: rs.append(me[q] / p - 1)
        p = me[q]
    an = math.prod(1 + x for x in rs) ** (12 / len(rs)) - 1; M = main[k]
    a = max(a, abs(an - float(M['年化']))); m = max(m, abs(dd - float(M['最大回落']))); b = max(b, abs(sum(float(t['淨損益']) for t in T[k]) + 6e5 - float(L[-1]['淨值']))); w += sum(x >= .05 for x in rs) != int(M['≥5%月數']) or sum(x >= .1 for x in rs) != int(M['≥10%月數'])
ok('由每日淨值重算年化', a < 1e-9, a); ok('由每日淨值重算最大回落', m < 1e-9, m); ok('逐筆損益合計＝期末淨值變化', b < .01, b); ok('達 5%、10% 月數', w == 0, w)
R = collections.defaultdict(list)
for r in rd('放空_隨機每次.csv'):
    if r['版本'] == '正式': R[(r['期間'], r['策略'], r['成本'])].append(float(r['年化']))
z = 0
for k, r in main.items():
    if r['隨機百分位']: v = R[k[:3]]; z = max(z, abs(sum(x < float(r['年化']) for x in v) / len(v) - float(r['隨機百分位'])))
ok('隨機百分位', z < 1e-9, z)
H = collections.defaultdict(list)
for r in rd('避險_每日淨值.csv'): H[(r['做多帳'], r['期間'], r['工具'], r['大小'])].append((r['日期'], float(r['淨值'])))
z = 0
for r in rd('避險_主表.csv'):
    if r['成本'] != '正常' or not r['大小']: continue
    L = H[(r['做多帳'], r['期間'], r['工具'], r['大小'])]; end = '2014-12' if r['期間'] < '2015' else '2026-11'; me = {d[:7]: v for d, v in L if d[:7] <= end}; z = max(z, abs(me[max(me)] ** (12 / len(me)) - 1 - float(r['年化'])))
ok('避險帳年化', z < 1e-9, z); print('全部通過' if not bad else f'{bad} 項失敗'); sys.exit(bad > 0)
