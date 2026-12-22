# 只用 CSV 重算第十四輪主要結論。用法：python3 verify14.py 資料夾路徑（不需要連網或原始行情）
import csv, sys, os, collections, itertools
P = sys.argv[1]
def rd(f):
    with open(os.path.join(P, f), encoding='utf-8-sig') as h: return list(csv.DictReader(h))
F = lambda x: float(x) if x not in ('', None) else 0.0
bad = 0
def ck(n, ok, info=''):
    global bad; bad += (not ok); print('通過' if ok else '失敗', n, info)
NM = {'A': 'A 60日漲幅', 'C': 'C 20日成交值'}
main = {(r['版本'], r['期間'], r['策略'], r['成本'], r['排序或對照']): r for r in rd('主表.csv')}
rnd = collections.defaultdict(list)
for r in rd('隨機排序_每次結果.csv'): rnd[r['版本'], r['期間'], r['策略'], r['成本']].append(F(r['年化']))
tr = collections.defaultdict(list)
for t in rd('逐筆成交.csv'): tr[t['版本'], t['期間'], t['策略'], t['成本'], t['排序']].append(t)
ts = {(r['版本'], r['期間'], r['策略'], r['成本'], r['排序']): r for r in rd('交易層級統計.csv')}
sl = {(r['版本'], r['期間'], r['策略'], r['成本'], r['排序']): r for r in rd('名額與資金效率.csv')}
gate = collections.defaultdict(dict)
for p, last in [('2005-2014', '2015-01'), ('2015-2026', '2026-12')]:
    day = rd(f'每日帳戶_{p}.csv')
    for key in [k for k in tr if k[1] == p and '終止' not in k[0]]:
        u, _, g, c, k = key; q = f'{u}_{g}_{c}_{k}_'; o, i = collections.Counter(), collections.Counter()
        for t in tr[key]:
            o[t['買進日']] += F(t['買進總支出'])
            if t['賣出日']: i[t['賣出日']] += F(t['賣出淨收入'])
        cash, mc, me, pk, dd, slot = 6e5, 0, {}, 6e5, 0, 0
        for d in day:
            cash += i[d['日期']] - o[d['日期']]; mc = max(mc, abs(cash - F(d[q + '現金']))); e = F(d[q + '淨值']); slot += 8 - int(d[q + '開盤前空位']) + int(d[q + '掛單數'])
            if d['日期'][:7] < last: me[d['日期'][:7]] = e; pk = max(pk, e); dd = min(dd, e / pk - 1)
        r, b = [], 6e5
        for m, e in me.items(): r.append(e / b - 1); b = e
        ann = (b / 6e5) ** (12 / len(r)) - 1; z = main[u, p, g, c, NM[k]]; v = rnd[u, p, g, c]; x0 = F(z['年化'])
        pct = (sum(x < x0 for x in v) + sum(x == x0 for x in v) / 2) / len(v); con = sum(F(t['帳戶貢獻']) for t in tr[key])
        ck(' '.join(key), mc < .02 and abs(ann - x0) < 1e-7 and abs(dd - F(z['每日最大回落'])) < 1e-6 and sum(x >= .05 for x in r) == int(z['≥5%月數']) and sum(x >= .1 for x in r) == int(z['≥10%月數']) and abs(pct - F(z['年化在隨機中的百分位'])) < 1e-9 and abs(con - F(ts[u, p, g, c, NM[k]]['貢獻總和'])) < 1e-9 and slot == int(sl[u, p, g, c, NM[k]]['占用名額日']) and abs(con / slot * 100 - F(sl[u, p, g, c, NM[k]]['每100名額日貢獻(占淨值)'])) < 1e-9, f'年化 {ann*100:.2f}% 百分位 {pct*100:.1f}')
        gate[u, g, k][p, c] = (x0 > sorted(v)[int(.5 * (len(v) - 1))] and x0 > F(main[u, p, g, c, '大盤 固定比例']['年化']) and x0 > F(main[u, p, g, c, f'大盤 依{k}已知持股比例']['年化']), pct)
# Shapley 六項加總＝貢獻差，並獨立重算 C 減 A
for r in rd('報酬拆解_Shapley.csv'):
    s = sum(F(r[k]) for k in ['筆數', '平均權重', '大盤漲跌', '超額選股', '交易成本', '權重與報酬搭配'])
    if abs(s - F(r['合計(占淨值貢獻總和)'])) > 1e-9: ck('Shapley 加總 ' + r['版本'], False)
    if r['比較'] == 'C 減 A':
        h = (r['版本'], r['期間'], r['策略'], r['成本']); A, C = ts[h + (NM['A'],)], ts[h + (NM['C'],)]; K = ['筆數(含期末未平倉)', '平均進場權重', '平均淨報酬', '權重報酬共變異']; a, b = [F(A[k]) for k in K], [F(C[k]) for k in K]; f = lambda z: z[0] * (z[1] * z[2] + z[3]); w = [0] * 4
        for pm in itertools.permutations(range(4)):
            z = a[:]
            for j in pm: v = f(z); z[j] = b[j]; w[j] += (f(z) - v) / 24
        if max(abs(w[0] - F(r['筆數'])), abs(w[1] - F(r['平均權重'])), abs(w[2] - F(r['大盤漲跌']) - F(r['超額選股']) - F(r['交易成本'])), abs(w[3] - F(r['權重與報酬搭配']))) > 1e-9: ck('Shapley 重算', False, str(h))
print('Shapley 檢查完成')
print('--- 兩道關卡（只用 CSV 判定）---')
for (u, g, k), x in sorted(gate.items()):
    if len(x) == 4: a = sum(v[0] for v in x.values()); s = [x[p, '正常'][1] for p in ['2005-2014', '2015-2026']]; print(u, g, NM[k], f'初篩 {a}/4', '百分位', [round(v * 100, 1) for v in s], '統計', '通過' if min(s) >= .95 else '未通過')
print('全部通過' if not bad else f'{bad} 項失敗'); sys.exit(1 if bad else 0)
