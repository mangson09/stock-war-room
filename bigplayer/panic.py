"""恐慌反彈（12/30 凍結規則，不改）→ 每日淨值 panic.npz。每檔 10%，最多 10 檔"""
import json,os,numpy as np
from multiprocessing import Pool
W='/home/user/work'; T=json.load(open(W+'/twii.json')); td=np.array([x[0] for x in T]); tc=np.array([x[4] for x in T],float)
rm=lambda x,n:np.r_[np.full(n-1,np.nan),np.lib.stride_tricks.sliding_window_view(x,n).max(1)]
mD=tc/rm(tc,60)-1<=-.10; cal=[str(x) for x in np.load(W+'/panel.npz')['cal']]; ci={d:i for i,d in enumerate(cal)}
B,SL=.001425+.001,.001425+.003+.001
def work(s):
    X=json.loads(s); b=X['b']; d=np.array([x[0] for x in b]); O,H,L,C,V=np.array([x[1:] for x in b],float).T; n=len(C)
    if n<450: return []
    from pandas import Series
    df=np.r_[0,np.diff(C)]; g=Series(np.maximum(df,0)).ewm(alpha=.5,adjust=False).mean().values; l=Series(np.maximum(-df,0)).ewm(alpha=.5,adjust=False).mean().values; r2=100*g/np.where(g+l>0,g+l,1)
    hi=np.r_[np.nan,rm(H,60)[:-1]]; pc=np.r_[np.nan,C[:-1]]; vo=V/C; mv=np.r_[np.full(20,np.nan),np.lib.stride_tricks.sliding_window_view(vo,20).mean(1)[:-1]]; a20=np.r_[np.full(19,np.nan),np.lib.stride_tricks.sliding_window_view(V,20).mean(1)]
    k=np.minimum(np.searchsorted(td,d,side='right')-1,len(td)-1); bad=np.r_[0,np.abs(np.diff(C)/C[:-1])]>.11
    sig=np.flatnonzero((r2<25)&(vo>=2*mv)&(pc/hi-1<=-.30)&mD[k]&(np.arange(n)>=60)&(d>='2005')); out=[]; lastk=-99
    for i in sig:
        if i-lastk<=5: lastk=i; continue
        lastk=i
        if bad[max(0,i-60):i+60].any(): continue
        e=next((j for j in range(i+1,min(i+6,n)) if C[j]>H[i]),None)
        if e is None or C[e]>=C[e-1]*(1.095 if d[e]>='2015-06-01' else 1.065): continue
        p=C[e]; x=None; path=[]
        for j in range(e+1,min(e+41,n)):
            if path and path[-1]<p*.8: x=j; q=O[j]; break
            if H[j]>=p*1.05: x=j; q=max(O[j],p*1.05); break
            path.append(C[j])
        if x is None: x=min(e+40,n-1); q=C[x]
        out.append((d[e],X['code'],d[i],a20[i],pc[i]/hi[i]-1,d[x],q/p*(1-SL)/(1+B)-1,[float(C[j]/p) for j in range(e,x)],[d[j] for j in range(e,x)]))
    return out
if __name__=='__main__':
    # 前 200 大成交值門檻
    z=np.load(W+'/panel.npz'); V=z['V']; cv=np.vstack([np.zeros((1,V.shape[1])),np.cumsum(V,0)]); th={cal[i]:np.sort((cv[i+1]-cv[i-19])/20)[-200] for i in range(20,len(cal))}
    with Pool(4) as p: E=[x for o in p.imap_unordered(work,open(W+'/ld.jsonl'),20) for x in o]
    E=sorted([x for x in E if x[2] in th and x[3]>=th[x[2]]],key=lambda x:(x[0],x[4])); r=np.array([x[6] for x in E]); dt=np.array([x[0] for x in E])
    for a,b in(('2005','2015'),('2015','2019'),('2005','2019'),('2019','2027')): m=(dt>=a)&(dt<b); print(a,b,m.sum(),'勝率',(r[m]>0).mean().round(3),'平均',r[m].mean().round(4)) if b<='2019' or os.environ.get('VAL') else None
    nav=np.ones(len(cal)); cash=1.; pos=[]; k=0; eq=1.; used=np.zeros(len(cal))
    for i,c in enumerate(cal):
        keep=[]
        for t,a in pos:
            if t[5]<=c: cash+=a*(1+t[6])
            else: keep.append((t,a))
        pos=keep
        while k<len(E) and E[k][0]<=c:
            if len(pos)<10 and E[k][0]==c and cash>.05*eq: a=min(.1*eq,cash); cash-=a; pos.append((E[k],a))
            k+=1
        mv=0
        for t,a in pos: q=[v for v,d in zip(t[7],t[8]) if d<=c]; mv+=a*(q[-1] if q else 1)
        eq=cash+mv; nav[i]=eq; used[i]=mv/eq
    np.savez(W+'/panic.npz',nav=nav,used=used); i=cal.index('2006-03-10'); j=[q for q,c in enumerate(cal) if c<'2019'][-1]; n=nav[i:j+1]/nav[i]; print('挑選期 年',n[-1]**(245/len(n))-1,'回落',(n/np.maximum.accumulate(n)-1).min())
    json.dump([x[:7] for x in E],open(W+'/panic.json','w'))
