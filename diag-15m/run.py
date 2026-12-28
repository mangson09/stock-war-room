# 研究用：重算 15 分 Target Trend，查 12/28 11:01 立隆電「轉多」推播（不影響戰情室）
import json,os,time,urllib.request,datetime as D
TW=D.timezone(D.timedelta(hours=8)); H={'User-Agent':'Mozilla/5.0'}
def get(u,h=H):
    for i in range(4):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers=h),timeout=30))
        except Exception as e: err=e; time.sleep(3)
    raise err
def yahoo(s,tf):
    r=get(f'https://query1.finance.yahoo.com/v8/finance/chart/{s}?interval={tf}m&range={"60d" if tf>1 else "7d"}&includePrePost=false')['chart']['result'][0]
    q=r['indicators']['quote'][0]
    return [(t,q['high'][i],q['low'][i],q['close'][i]) for i,t in enumerate(r['timestamp']) if None not in (q['high'][i],q['low'][i],q['close'][i])]
def fugle(c,tf):
    k={'X-API-KEY':os.environ['FUGLE_KEY'],**H}; out={}
    a=D.date(2026,9,1)
    while a<=D.date(2026,12,28):
        b=min(a+D.timedelta(days=27),D.date(2026,12,28))
        for d in get(f'https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/{c}?timeframe={tf}&from={a}&to={b}&fields=open,high,low,close,volume',k).get('data',[]):
            t=int(D.datetime.fromisoformat(d['date']).timestamp()); out[t]=(t,d['high'],d['low'],d['close'])
        a=b+D.timedelta(days=1); time.sleep(1.2)
    if max(out,default=0)<D.datetime(2026,12,28,tzinfo=TW).timestamp():
        for d in get(f'https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/{c}?timeframe={tf}',k).get('data',[]):
            t=int(D.datetime.fromisoformat(d['date']).timestamp()); out[t]=(t,d['high'],d['low'],d['close'])
    return [out[k] for k in sorted(out)]
def sma(x,n):
    return [None if i<n-1 or None in x[i-n+1:i+1] else sum(x[i-n+1:i+1])/n for i in range(len(x))]
def tt(b):
    tr=[b[0][1]-b[0][2]]+[max(b[i][1]-b[i][2],abs(b[i][1]-b[i-1][3]),abs(b[i][2]-b[i-1][3])) for i in range(1,len(b))]
    a=[None]*len(b); p=None
    for i in range(len(b)):
        if i==199: p=sum(tr[:200])/200
        elif i>199: p=(p*199+tr[i])/200
        a[i]=p
    A=sma(a,200); h=sma([x[1] for x in b],10); l=sma([x[2] for x in b],10); s=0; o=[]
    for i in range(len(b)):
        if A[i] is None: continue
        u=h[i]+.8*A[i]; d=l[i]-.8*A[i]; f=0
        if o:
            if b[i][3]>u and b[i-1][3]<=o[-1]['u']: n=1
            elif b[i][3]<d and b[i-1][3]>=o[-1]['d']: n=-1
            else: n=s
            if n!=s and s: f=n
            s=n
        o.append(dict(t=D.datetime.fromtimestamp(b[i][0],TW).strftime('%m-%d %H:%M'),c=b[i][3],h=b[i][1],u=round(u,3),d=round(d,3),atr=round(A[i],3),s=s,f=f))
    return o
res=[]
for name,sym,code in [('立隆電','2472.TW','2472'),('台達電','2308.TW','2308'),('上詮','3363.TWO','3363')]:
    for src in ('yahoo','fugle'):
        for tf in (5,15):
            try:
                b=yahoo(sym,tf) if src=='yahoo' else fugle(code,tf); o=tt(b)
                res.append(f'## {name} {src} {tf}分 bars={len(b)}')
                res.append('翻轉: '+', '.join(f"{x['t']} {'多' if x['f']>0 else '空'}@{x['c']}" for x in o if x['f'] and x['t']>='12-21'))
                if tf==15 or name=='立隆電':
                    # 富果數值不公開：只留收盤離上軌的距離（%）
                    for x in o:
                        if x['t'].startswith('12-28'):
                            g=(x['c']/x['u']-1)*100
                            res.append(f"{x['t']} 離上軌 {g:+.2f}% s={x['s']}"+(f" c={x['c']} h={x['h']} u={x['u']} d={x['d']} atr={x['atr']}" if src=='yahoo' else ''))
            except Exception as e: res.append(f'## {name} {src} {tf} 失敗 {type(e).__name__} {e}')
open('diag-15m/result.txt','w').write('\n'.join(res)+'\n')
