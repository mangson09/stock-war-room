# 只用 CSV 重算第十三輪主要結論。用法：python3 verify13.py 資料夾路徑
import csv, sys, os, collections
P = sys.argv[1]
def rd(f):
    with open(os.path.join(P, f), encoding='utf-8-sig') as h: return list(csv.DictReader(h))
F = lambda x: float(x) if x not in ('', None) else 0.0
bad = 0
def ck(n, ok, info=''):
    global bad; bad += (not ok); print('通過' if ok else '失敗', n, info)
main = {(r['期間'], r['策略'], r['成本'], r['排序或對照']): r for r in rd('排序主表.csv')}
NM = {'A': 'A 60日漲幅', 'C': 'C 20日成交值'}
rnd = collections.defaultdict(list)
for r in rd('隨機排序_每次結果.csv'): rnd[r['期間'], r['策略'], r['成本']].append(F(r['年化']))
tr = collections.defaultdict(list)
for t in rd('逐筆成交_A與C.csv'): tr[t['期間'], t['策略'], t['成本'], t['排序']].append(t)
for p, last in [('2005-2014', '2015-01'), ('2015-2026', '2026-12')]:
    day, mon = rd(f'每日淨值_{p}.csv'), rd(f'逐月報酬_{p}.csv')
    for g in ['A60', 'H250+']:
        for c in ['正常', '加倍']:
            for k in 'AC':
                q = f'{g}_{c}_{k}'; o, i = collections.Counter(), collections.Counter()
                for t in tr[p, g, c, k]:
                    o[t['買進日']] += F(t['買進總支出'])
                    if t['賣出日']: i[t['賣出日']] += F(t['賣出淨收入'])
                cash, mc, me, pk, dd = 6e5, 0, {}, 6e5, 0
                for d in day:
                    cash += i[d['日期']] - o[d['日期']]; mc = max(mc, abs(cash - F(d[q + '_現金']))); e = F(d[q + '_淨值'])
                    if d['日期'][:7] < last: me[d['日期'][:7]] = e; pk = max(pk, e); dd = min(dd, e / pk - 1)
                r, b = [], 6e5
                for m, e in me.items(): r.append(e / b - 1); b = e
                ann = (b / 6e5) ** (12 / len(r)) - 1; z = main[p, g, c, NM[k]]; v = rnd[p, g, c]
                pct = (sum(x < ann - 1e-12 for x in v) + sum(abs(x - ann) <= 1e-12 for x in v) / 2) / len(v)
                run = mx = 0
                for x in r: run = run + 1 if x < .05 else 0; mx = max(mx, run)
                ck(f'{p} {q}', mc < .01 and abs(ann - F(z['年化'])) < 1e-9 and abs(dd - F(z['每日最大回落'])) < 1e-9 and sum(x >= .05 for x in r) == int(z['≥5%月數']) and mx == int(z['最長連續未達5%(月)']) and abs(pct - F(z['年化在隨機中的百分位'])) < 1e-9 and max(abs(x - F(y[q])) for x, y in zip(r, mon)) < 1e-9, f'年化 {ann*100:.2f}% 百分位 {pct*100:.1f} 隨機中位 {sorted(v)[(len(v)-1)//2]*100:.2f}%')
# 單日比較
C = collections.defaultdict(lambda: collections.defaultdict(list))
for r in rd('單日比較_候選明細.csv'): C[r['期間'], r['策略'], r['帳戶路徑']][r['買進日']].append(r)
for s in rd('單日比較_摘要.csv'):
    if s['成本'] != '正常': continue
    D = C[s['期間'], s['策略'], s['帳戶路徑']]; a = c = b = n = 0
    for l in D.values():
        k = int(l[0]['空位']); n += k; v = [F(x['對帳戶貢獻']) for x in l]
        a += sum(F(x['對帳戶貢獻']) for x in l if int(x['A名次']) <= k); c += sum(F(x['對帳戶貢獻']) for x in l if int(x['C名次']) <= k); b += sum(v) / len(v) * k
    ck(f"單日 {s['期間']} {s['策略']} 路徑{s['帳戶路徑'][0]}", len(D) == int(s['競爭日數']) and abs(a / n - F(s['A每筆對帳戶貢獻'])) < 1e-9 and abs(c / n - F(s['C每筆對帳戶貢獻'])) < 1e-9 and abs(b / n - F(s['隨機期望每筆貢獻'])) < 1e-9, f'{len(D)} 天 {n} 個名額')
print('全部通過' if not bad else f'{bad} 項失敗'); sys.exit(1 if bad else 0)
