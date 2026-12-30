"""台股開盤 15 分鐘突破回測（15 分 K，規則先寫死再跑）。
股票池：前一天為止 20 日平均成交值前 200 名。區間＝9:00~9:15 那根的高低。
進場：之後第一根「收盤」站上區間高的 15 分 K，下一根開盤 + 1 檔買。停損＝區間中點，停利＝R 倍數；同一根都碰到算停損。
收盤前出場：13:15（13:00 那根的收盤）− 1 檔。只做多。收盤已在漲停附近（買不到）不進。"""
import json,glob,os,sys,pickle
import numpy as np
from multiprocessing import Pool
def tick(p): return .01 if p<10 else .05 if p<50 else .1 if p<100 else .5 if p<500 else 1 if p<1000 else 5
def one(f):
    a=np.array(json.load(open(f)),float)
    if len(a)<800: return None
    loc=(a[:,0]/1000+28800).astype(np.int64); day=loc//86400; mn=(loc%86400)//60
    out=[];pc=None;val=[];ov=[]
    for d in np.unique(day):
        m=day==d; x=a[m]; t=mn[m]; tv=float((x[:,4]*x[:,5]).sum()*1000); v0=x[0,5] if t[0]==540 else np.nan
        tr=np.mean(val[-20:]) if len(val)>=20 else 0; ro=v0/np.mean(ov[-14:]) if len(ov)>=14 and np.mean(ov[-14:])>0 else np.nan
        r=dict(d=int(d),code=os.path.basename(f)[:4],tr=tr,ro=ro,tr_=None)
        if pc and t[0]==540 and abs(x[0,1]/pc-1)<=.11 and len(x)>=10:
            hi,lo=x[0,2],x[0,3]; e=None
            for i in range(1,len(x)-1):
                if t[i]>=690: break
                if x[i,4]>hi: e=i;break
            if e is not None and hi>lo:
                sig=x[e,4]; en=x[e+1,1]+tick(x[e+1,1]); st=(hi+lo)/2
                r['tr_']=dict(at=int(t[e]+15),en=en,st=st,sig=sig,lim=x[e+1,1]>=pc*1.095,vx=x[e,5]/x[0,5] if x[0,5] else 0,gap=x[0,1]/pc-1,bars=x[e+1:][t[e+1:]<=780][:,1:5].tolist(),px=x[0,1])
        out.append(r); val.append(tv)
        if t[0]==540: ov.append(v0)
        pc=x[-1,4]
    return out
def sim(q,R,fee):
    en,st=q['en'],q['st']; risk=en-st; k=tick(en)
    if risk<=0: return None
    tg=en+R*risk if R else 1e9; ex=None;why='收盤前'
    for o,h,l,c in q['bars']:
        if o<=st: ex,why=o,'停損';break
        if l<=st: ex,why=st,'停損';break
        if o>=tg: ex,why=o,'停利';break
        if h>=tg: ex,why=tg,'停利';break
    if ex is None: ex=q['bars'][-1][3]
    if why!='停利': ex-=k
    return ex/en-1-(.001425*fee*(1+ex/en)+.0015*ex/en),why,ex/en-1
if __name__=='__main__':
    with Pool() as p: L=[r for x in p.imap_unordered(one,glob.glob(''+sys.argv[1]+'/*.json'),8) if x for r in x]
    D={}
    for r in L: D.setdefault(r['d'],[]).append(r)
    T=[]
    for d,v in D.items():
        v=[r for r in v if r['tr']>0]; v.sort(key=lambda r:-r['tr']); v=v[:200]
        if len(v)<150: continue
        for i,r in enumerate(sorted(v,key=lambda r:-(r['ro'] if r['ro']==r['ro'] else 0))): r['rk']=i
        T+=v
    days=sorted({r['d'] for r in T}); mid=days[len(days)//2]
    dt=lambda d:np.datetime64(int(d),'D'); print('交易日',len(days),dt(days[0]),dt(days[-1]),'股票日',len(T),'有突破',sum(r['tr_'] is not None for r in T))
    pickle.dump(T,open('T.pkl','wb'))
    S={'全部突破':lambda r,q:1,'10點前突破':lambda r,q:q['at']<=600,'開盤量前20(熱門股)':lambda r,q:r['rk']<20 and r['ro']>1,'熱門股+10點前':lambda r,q:r['rk']<20 and r['ro']>1 and q['at']<=600,'突破量>=第一根':lambda r,q:q['vx']>=1,'風險>=1.5%':lambda r,q:(q['en']-q['st'])/q['en']>=.015}
    print('規則|停利|筆數|勝率|平均(原價手續費)|2.8折|不計成本|前半|後半|停損/停利/收盤%|賺錢月份')
    for n,f in S.items():
        for R in (1,2,None):
            X=[(r['d'],sim(r['tr_'],R,1),sim(r['tr_'],R,.28)) for r in T if r['tr_'] and not r['tr_']['lim'] and f(r,r['tr_'])]; X=[x for x in X if x[1]]
            a=np.array([x[1][0] for x in X]);b=np.array([x[2][0] for x in X]);g=np.array([x[1][2] for x in X]);d=np.array([x[0] for x in X]);w=[x[1][1] for x in X]
            mo=np.array([str(dt(q))[:7] for q in d]); ms=[a[mo==z].mean()>0 for z in np.unique(mo)]
            print(f"{n}|{R or '無'}|{len(a)}|{100*(a>0).mean():.0f}%|{100*a.mean():.2f}%|{100*b.mean():.2f}%|{100*g.mean():.2f}%|{100*a[d<mid].mean():.2f}|{100*a[d>=mid].mean():.2f}|{100*w.count('停損')/len(w):.0f}/{100*w.count('停利')/len(w):.0f}/{100*w.count('收盤前')/len(w):.0f}|{sum(ms)}/{len(ms)}")
