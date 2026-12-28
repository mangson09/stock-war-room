"""事後檢查（回應 ChatGPT C04 第一節）：不遞補時，已持有的股票有沒有重複占位；只看原順位前 10；當天開盤才空出的位置不補"""
from run import *
D = Data(f'{W}/panel.npz', f'{W}/dead-rev.json'); c = GRID[578]
KINDS = [('遞補（原模型）', {}), ('不遞補（C03a 用的）', dict(fill=False)), ('不遞補，已持有不占位', dict(fill=False, own=True)), ('不遞補，只看原前 10 名', dict(fill=False, top=10)), ('同上，當天才空出的位置不補', dict(fill=False, top=10, pre=True))]
for nm, sp in (('2006-2020', FIND), ('2021-2026', FINAL), ('全程', ('2006-03', '2027-01'))):
    KS = D.span(*sp); base = None
    for t, kw in KINDS:
        nav, _ = D.sim_e(KS, c, log=20000, **kw); s = stats(*D.monthly(KS, nav), nav, len(nav)); L = {(int(a), int(b)) for a, b, *_ in D.log}; base = base or L
        print(nm, t, '年化', round(s['ann'], 4), '同風險大盤', round(s['same'], 4), '回落', round(s['dd'], 4), '筆數', len(L), '比原模型多', len(L - base), '少', len(base - L))
KS = D.span('2006-03', '2027-01'); d = [D.D0[i] for i in KS]; g = [b - a for a, b in zip(d, d[1:]) if D.gate[2][a] and D.gate[2][b]]; print('連續兩批都有買的', len(g), '次；間隔剛好 20 天（舊倉當天才賣）', sum(x == 20 for x in g), '；不到 20 天（舊倉還在）', sum(x < 20 for x in g))
