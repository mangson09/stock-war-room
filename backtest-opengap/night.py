"""台指期夜盤漲跌：每個交易日＝當天凌晨收的夜盤收盤 ÷ 前一個日盤收盤。用法：night.py <資料夾> <輸出json>"""
import json,sys,glob
day,ng={}, {}
for f in sorted(glob.glob(sys.argv[1]+'/tx-*.json')):
    for r in json.load(open(f))['data']:
        m=str(r['contract_date'])
        if '/' in m or 'W' in m or len(m)!=6 or not r['close']: continue
        (day if r['trading_session']=='position' else ng).setdefault(r['date'],{})[m]=(r['volume'],r['open'],r['close'])
D=sorted(day); o={}; chk=[]
for i in range(1,len(D)):
    d,p=D[i],D[i-1]
    if d not in ng: continue
    m=max(ng[d],key=lambda k:ng[d][k][0])
    if m in day[p]:
        o[d]=ng[d][m][2]/day[p][m][2]-1; chk.append(abs(ng[d][m][1]/day[p][m][2]-1))
json.dump(o,open(sys.argv[2],'w'))
print(len(D),len(o),'夜盤開盤與前一日盤收盤差（中位數，應很小）',sorted(chk)[len(chk)//2],'>1%:',sum(v>.01 for v in o.values()),list(o.items())[-3:])
