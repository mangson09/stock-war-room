"""開高先別急著賣。用法：run.py <x.pkl> <daily.json> <night.json> <輸出資料夾> [自己持股,逗號]"""
import sys,json,pickle,os
import numpy as np,pandas as pd
np.seterr(all='ignore'); import warnings; warnings.simplefilter('ignore')
PK,DJ,NJ,OUT=sys.argv[1:5]; MINE=sys.argv[5].split(',') if len(sys.argv)>5 else []; os.makedirs(OUT,exist_ok=True)
X=pickle.load(open(PK,'rb')); NG=json.load(open(NJ)); T={r[0]:r[4] for r in json.load(open(DJ))['twii']}
def tk(p): return .01 if p<10 else .05 if p<50 else .1 if p<100 else .5 if p<500 else 1. if p<1000 else 5.
def fl(p): t=tk(p); return round(np.floor(p/t+1e-6)*t,4)
def near(c,lo,hi):
    v=[x for x in c if x==x and lo<=x<=hi]; return min(v) if v else None
def sim(x,e,rt=1,H=5):
    """回傳各賣法賣價（原始價、第 e 天的價格基準）與賣出日。rt=09:15/09:30/10:00 那根收盤（slot 0/1/3）"""
    F=x['F'];D=x['D'];f,l=x['first'],x['last'];a=f[e];z=l[e]; g=F[e]
    O,Hh,C=x['O']/g,x['H']/g,x['C']/g; op=O[a]; pc=D['pc'][e]/g; lim=fl(pc*1.1); P=e_P(x,e)
    i=a+np.searchsorted(x['slot'][a:z+1],rt,side='right')-1; p9=C[i]; sell=lambda p:p-tk(p)
    dayhi=Hh[a:i+1].max(); ks=('ma20','ma60','hi10c','hi20','hi60')
    R=near([fl(D[k][e]/g) for k in ks]+[dayhi],p9*1.005,lim-1e-9)
    cl=C[z]; hit=R is not None and i<z and Hh[i+1:z+1].max()>R+1e-9
    r=dict(A=op,E=sell(p9),F=sell(cl),B=R if hit else sell(cl),R=R,hit=hit,p9=p9,cl=cl,P=P,op=op,xB=e)
    if hit: d,xd=R,e
    else:
        d=None
        if cl<P-1e-9 and e+1<len(f): d,xd=sell(O[f[e+1]]),e+1
        else:
            for q in range(e+1,min(e+H,len(f))):
                pq=D['pc'][q]/g; Rq=near([D[k][q]/g for k in ks],pq*1.005,pq*1.095); c=C[l[q]]
                if Rq and Hh[f[q]:l[q]+1].max()>Rq*(1+1e-9): d,xd=max(Rq,O[f[q]]),q;break
                if c<P-1e-9 and q+1<len(f): d,xd=sell(O[f[q+1]]),q+1;break
                if q==e+H-1: d,xd=sell(c),q
            if d is None: return None
    r.update(D=d,xd=xd,C=op/3+d*2/3); return r
def e_P(x,e):
    D=x['D'];pc=D['pc'][e];g=x['F'][e]; v=near([D['ma20'][e],D['hi10c'][e],D['up60_prev'][e]],pc*1.005,pc*1.095); return fl(v/g) if v else None
def events(rt=1,H=5,codes=None,elig=True):
    o=[]
    for c in codes or X:
        x=X[c]; D=x['D'];F=x['F']; n=len(x['first']); jump=np.r_[False,np.abs(np.diff(np.log(F)))>.15]
        for e in range(1,n):
            d=x['iso'][e]
            if d<'2023-09-01' or (elig and not D['elig'][e]) or x['slot'][x['first'][e]]!=0: continue
            if jump[max(0,e-1):e+H+1].any(): continue
            op=x['O'][x['first'][e]]/F[e]; P=e_P(x,e)
            if P is None or op<=P+1e-9: continue
            r=sim(x,e,rt,H)
            if r is None: continue
            t0=T.get(d);t1=T.get(x['iso'][r['xd']]); r['mk']=t1/t0-1 if t0 and t1 else np.nan
            r.update(code=c,d=d,deep=bool(D['td'][e]==-1 and D['pc'][e]<=.7*D['hi120'][e]),ng=NG.get(d,np.nan),gap=op/(D['pc'][e]/F[e])-1,hold=r['xd']-e); o.append(r)
    E=pd.DataFrame(o)
    for k in 'BCDEF': E['g'+k]=E[k]/E.A-1
    return E
def ci(E,k,q,n=5000):
    g=E.groupby('d')[k].agg(['sum','count']).values; rng=np.random.default_rng(1); w=rng.multinomial(len(g),np.full(len(g),1/len(g)),n); m=(w@g[:,0])/(w@g[:,1]); return np.quantile(m,[q/2,1-q/2])
def row(E,k):
    g=E[k]; y=g.groupby(E.d.str[:4]).mean(); lo,hi=ci(E,k,.0167); mk=E.mk*{'gD':1,'gC':2/3}.get(k,0)
    return dict(n=len(E),days=E.d.nunique(),avg=g.mean(),lo=lo,hi=hi,med=g.median(),better=(g>0).mean(),p5=g[g<=g.quantile(.05)].mean(),worst=g.min(),adj=(g-mk).mean(),**{'y'+a:y.get(a,np.nan) for a in('2023','2024','2025','2026')})
if __name__=='__main__':
    pd.set_option('display.width',300,'display.max_columns',50); E=events(); E.to_pickle(OUT+'/ev.pkl'); res=[]
    G={'全部':E,'深套':E[E.deep],'夜盤>1%':E[E.ng>.01],'夜盤≤1%':E[E.ng<=.01],'深套且夜盤>1%':E[E.deep&(E.ng>.01)],'開高走低':E[E.cl<E.op],'開高走高或平':E[E.cl>=E.op]}
    for g,e in G.items():
        for k in('gB','gC','gD','gE','gF'): res.append(dict(g=g,k=k,**row(e,k)))
    R=pd.DataFrame(res); print((R.set_index(['g','k'])*1).round(4).to_string()); R.to_csv(OUT+'/main.csv',index=False)
    print('夜盤缺',E.ng.isna().sum(),'09:30 掛單成交率',E.hit.mean(),'D 平均抱',E.hold.mean(),'開高走低比例',(E.cl<E.op).mean())
    for rt,H,n in((0,5,'09:15'),(3,5,'10:00'),(1,3,'3天'),(1,10,'10天')):
        e=events(rt,H); print(n,len(e),{k:(round(e[k].mean(),4),round(e[e.deep][k].mean(),4)) for k in('gB','gC','gD')})
    if MINE:
        e=events(codes=MINE,elig=False); M=pd.DataFrame([dict(k=k,**row(e,k)) for k in('gB','gC','gD','gE','gF')]); print('自己持股',e.code.nunique()); print(M.round(4).to_string()); M.to_csv(OUT+'/mine.csv',index=False)
