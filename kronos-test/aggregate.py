"""把每檔的 output/<代號>.json 整理成 output/summary.md（數字表）和 output/results.json"""
import glob, json, os
import numpy as np

OUT = os.path.join(os.path.dirname(__file__), 'output')
COST = 0.001425 * 2 + 0.003   # 買賣手續費原價 + 證交稅
TH = 0.01                     # Kronos 預測 5 日漲 > 1% 才算「做多訊號」


def stats(rows):
    c = np.array([r['close'] for r in rows])
    p = np.array([r['pred'] for r in rows])
    a = np.array([r['actual'] for r in rows])
    tt = np.array([r['tt'] for r in rows])
    res = {'n': len(rows)}
    for h in (1, 5):
        pr, ar = p[:, h - 1] / c - 1, a[:, h - 1] / c - 1
        m = ar != 0
        res[f'k_hit{h}'] = float((np.sign(pr[m]) == np.sign(ar[m])).mean())
        mt = m & (tt != 0)
        res[f'tt_hit{h}'] = float((np.sign(tt[mt]) == np.sign(ar[mt])).mean()) if mt.any() else None
        res[f'up_share{h}'] = float((ar[m] > 0).mean())
        res[f'k_move{h}'] = float(np.median(np.abs(pr)))   # 預測漲跌幅中位數（檢查有沒有失真）
        res[f'real_move{h}'] = float(np.median(np.abs(ar)))
        if h == 5:
            res['ic5'] = float(np.corrcoef(np.argsort(np.argsort(pr)), np.argsort(np.argsort(ar)))[0, 1]) if len(pr) > 2 else None
            res['k_mae5'] = float(np.mean(np.abs(pr - ar)))
            res['naive_mae5'] = float(np.mean(np.abs(ar)))
            for key, sel in (('k_long', pr > TH), ('tt_long', tt == 1), ('both_long', (pr > TH) & (tt == 1)),
                             ('all', np.ones_like(pr, bool))):
                r = ar[sel] - COST
                res[key] = {'n': int(sel.sum()), 'avg': float(r.mean()) if sel.any() else None,
                            'win': float((r > 0).mean()) if sel.any() else None}
    return res


def fmt(x, pct=True):
    if x is None:
        return '—'
    return f'{x*100:.1f}%' if pct else f'{x:.2f}'


def main():
    files = sorted(glob.glob(os.path.join(OUT, '[0-9]*.json')))
    data = [json.load(open(f, encoding='utf-8')) for f in files]
    results = {'stocks': {}, 'all': {}}
    for tf in ('daily_bt', 'hourly_bt'):
        allrows = []
        for d in data:
            results['stocks'].setdefault(d['code'], {'name': d['name']})[tf] = stats(d[tf])
            allrows += d[tf]
        results['all'][tf] = stats(allrows)
    results['forecast'] = {d['code']: {'name': d['name'], **d['forecast']} for d in data}

    L = ['# Kronos 測試數字表（自動產生）', '']
    for tf, title in (('daily_bt', '日線：站在當天收盤，預測 1 天後／5 天後'), ('hourly_bt', '1 小時：站在當天 13:00 那根，預測下一根／5 根後')):
        L += [f'## {title}', '', '| 股票 | 次數 | Kronos 1根命中 | TT 1根命中 | 上漲比例 | Kronos 5根命中 | TT 5根命中 | 上漲比例 | 5根預測/實際幅度中位 | IC | Kronos 做多 n/平均/勝率 | TT 多方 n/平均/勝率 | 兩者都多 n/平均/勝率 |', '|' + '---|' * 13]
        rows = [(d['code'] + ' ' + d['name'], results['stocks'][d['code']][tf]) for d in data] + [('**全部**', results['all'][tf])]
        for nm, s in rows:
            tr = lambda k: f"{s[k]['n']} / {fmt(s[k]['avg'])} / {fmt(s[k]['win'])}"
            L.append(f"| {nm} | {s['n']} | {fmt(s['k_hit1'])} | {fmt(s['tt_hit1'])} | {fmt(s['up_share1'])} | {fmt(s['k_hit5'])} | {fmt(s['tt_hit5'])} | {fmt(s['up_share5'])} | {fmt(s['k_move5'])}/{fmt(s['real_move5'])} | {fmt(s['ic5'], False)} | {tr('k_long')} | {tr('tt_long')} | {tr('both_long')} |")
        L.append('')
    L += ['## 最新預測（Kronos-small / Kronos-base，各 30 條模擬路徑）', '',
          '| 股票 | 最後收盤 | small 5日後均值 | small 看漲機率 | base 5日後均值 | base 看漲機率 | base 10%~90% 區間 | 1h small 明天收 | 1h base 明天收 | 1h base 看漲機率 | TT 日 | TT 1h |', '|' + '---|' * 12]
    for d in data:
        f = d['forecast']
        ds, db, hs, hb = f['daily_small'], f['daily_base'], f['hourly_small'], f['hourly_base']
        L.append(f"| {d['code']} {d['name']} | {ds['last_close']:.2f} | {ds['close_mean'][-1]:.2f} | {fmt(ds['prob_up_end'])} | {db['close_mean'][-1]:.2f} | {fmt(db['prob_up_end'])} | {db['close_p10'][-1]:.1f}~{db['close_p90'][-1]:.1f} | {hs['close_mean'][-1]:.2f} | {hb['close_mean'][-1]:.2f} | {fmt(hb['prob_up_end'])} | {'多' if f['tt_daily']==1 else '空'} | {'多' if f['tt_1h']==1 else '空'} |")
    L += ['', f"日 K 最後一根：{data[0]['forecast']['daily_small']['last_time'][:10]}；預測日期：{', '.join(t[:10] for t in data[0]['forecast']['daily_small']['times'])}",
          f"執行時間：{data[0]['run_at']}；Kronos 版本 {data[0]['kronos_commit'][:7]}；看 {data[0]['ctx_d']} 根日 K／{data[0]['ctx_h']} 根 1h K；成本 {COST*100:.3f}%／筆；Kronos 做多門檻 5 日預測漲 > {TH*100:.0f}%", '']
    open(os.path.join(OUT, 'summary.md'), 'w', encoding='utf-8').write('\n'.join(L))
    json.dump(results, open(os.path.join(OUT, 'results.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\n'.join(L))


if __name__ == '__main__':
    main()
