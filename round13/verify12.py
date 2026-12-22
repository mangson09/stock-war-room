# 只用 CSV 重算第十二輪（不需要價格快照、不需要安裝套件）
# 用法：python3 verify12.py 資料夾路徑（有「每日帳戶_A60.csv」的那一層）
import csv, sys, os, collections
P = sys.argv[1]
def rd(f):
    with open(os.path.join(P, f), encoding='utf-8-sig') as h: return list(csv.DictReader(h))
F = lambda x: float(x) if x not in ('', None) else 0.0
bad = 0
def ck(name, ok, info=''):
    global bad; bad += (not ok); print('通過' if ok else '失敗', name, info)
perf = {r['代號']: r for r in rd('績效摘要_未四捨五入.csv')}
for g, fn in [('A60','A60'),('A250','A250'),('H60','H60'),('H250','H250'),('H250+','H250plus')]:
    day, hold, tr, od = rd(f'每日帳戶_{fn}.csv'), rd(f'每日持倉_{fn}.csv'), rd(f'逐筆成交_{fn}.csv'), rd(f'委託明細_{fn}.csv')
    out, inn, mv, cnt = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
    for t in tr:
        out[t['買進日']] += F(t['買進總支出(含費用滑價)'])
        if t['賣出日']: inn[t['賣出日']] += F(t['賣出淨收入'])
        gross = F(t['股數']) * F(t['買進原始價'])
        assert abs(gross * 1.001 * 1.001425 - F(t['買進總支出(含費用滑價)'])) < 1e-6
        if t['賣出日']:
            s = F(t['股數']) * F(t['買進原始價']) * F(t['賣出還原價']) / F(t['買進還原價'])
            assert abs(s * 0.999 * (1 - 0.004425) - F(t['賣出淨收入'])) < 1e-6
    seen = set()
    for h in hold:
        v = F(h['股數']) * F(h['買進原始價']) * F(h['當日還原收盤']) / F(h['買進還原價'])
        mv[h['日期']] += v; cnt[h['日期']] += 1
        k = (h['日期'], h['股票']); assert k not in seen; seen.add(k)
    cash, mc, me, mn, low = 600000.0, 0, 0, 0, 1e18
    month, peak, dd = {}, 600000.0, 0
    for d in day:
        cash += inn[d['日期']] - out[d['日期']]; eq = cash + mv[d['日期']]
        mc = max(mc, abs(cash - F(d['現金']))); me = max(me, abs(eq - F(d['淨值']))); mn += cnt[d['日期']] != int(d['檔數']); low = min(low, cash)
        month[d['日期'][:7]] = eq
        if d['日期'] < '2026-12': peak = max(peak, eq); dd = min(dd, eq / peak - 1)
    ms, p = [], 600000.0
    for m, e in month.items(): ms.append((m, e / p - 1)); p = e
    ms = [r for m, r in ms if m < '2026-12']; prod = 1
    for r in ms: prod *= 1 + r
    ann = prod ** (12 / len(ms)) - 1
    ck(f'{g} 現金、淨值、檔數', mc < 0.01 and me < 0.01 and mn == 0 and low >= 0, f'現金差 {mc:.1e} 淨值差 {me:.1e} 最低現金 {low:.0f}')
    q = perf[g]
    ck(f'{g} 年化、回落、達標月數', abs(ann - F(q['年化'])) < 1e-9 and abs(dd - F(q['每日最大回落'])) < 1e-9 and sum(r >= .05 for r in ms) == int(q['≥5%月數']) and sum(r >= .1 for r in ms) == int(q['≥10%月數']) and sum(r < -.05 for r in ms) == int(q['<−5%月數']), f'年化 {ann*100:.4f}% 回落 {dd*100:.2f}% 月數 {len(ms)}')
    ck(f'{g} 成交委託＝成交筆數', sum(o['結果'] == '成交' for o in od) == len(tr), f'{len(tr)} 筆；已掛單 {sum(o["結果"] != "資金不足" for o in od)}')
    ck(f'{g} 沒有超限價成交', all(F(o['當日原始開盤']) <= F(o['限價(昨收+3%)']) * 1.03 for o in od if o['結果'] == '成交'))
for g, fn in [('A60','A60'),('H250+','H250plus')]:
    c = collections.Counter(r['結果'] for r in rd(f'候選與結果_{fn}.csv')); s = {r['項目']: r['數量'] for r in rd('訊號對帳.csv') if r['代號'] == g}
    proc = sum(c.values()) - c['期末待執行']
    ck(f'{g} 訊號合計', proc == int(s['第七節原因合計（池內原始訊號）']), dict(c))
    n4 = sum(1 for r in rd(f'候選與結果_{fn}.csv') if r['訊號日'] >= '2015-01-01' and r['結果'] not in ('大盤日線空', '沒有比大盤強'))
    ck(f'{g} 第四節口徑', n4 == int(s['＝第四節口徑']), n4)
print('全部通過' if not bad else f'{bad} 項失敗'); sys.exit(1 if bad else 0)
