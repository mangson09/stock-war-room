import numpy as np
z=np.load('/tmp/rs/w/nav578.npz'); nav=z['nav']; cal=z['cal']; tr=z['tr']; pts=z['pts']; n=len(nav)
g=np.r_[nav[0],nav[1:]/nav[:-1]]-1; gm=np.r_[0,tr[1:]/tr[:-1]-1]
print(cal[0],cal[-1],n,'期數',len(pts)-1)
fin=.065/245
def path(w,x,cash=0.): return np.cumprod(1+w*x+(1-w)*cash/245 if w<=1 else 1+w*x-(w-1)*fin)
def dd(v): return (v/np.maximum.accumulate(np.r_[1,v])[1:]-1).min()
def under(v):
    p=np.maximum.accumulate(np.r_[1,v])[1:]; m=u=0
    for a,b in zip(v,p): u=u+1 if a<b else 0; m=max(m,u)
    return m,u
def fit(x,T,hi=3.,cash=0.):
    lo=0.
    for _ in range(50):
        q=(lo+hi)/2; lo,hi=(q,hi) if dd(path(q,x,cash))>-T else (lo,q)
    return lo
def rep(x,w,cash=0.):
    v=path(w,x,cash); a=v[-1]**(245/n)-1; r=v[pts[1:]]/v[pts[:-1]]-1; m,u=under(v)
    y=[r[i:i+12] for i in range(len(r)-11)]; roll=np.mean([np.prod(1+q)>=1.05**12 for q in y])
    h=[ (v[b]/(v[a0-1] if a0 else 1)-1) for a0,b in [(np.argmax(cal>=s),np.nonzero(cal<e)[0][-1]) for s,e in (('2006','2021'),('2021','2028'))]]
    ny=[(np.sum((cal>=s)&(cal<e))) for s,e in (('2006','2021'),('2021','2028'))]; seg=[(1+k)**(245/q)-1 for k,q in zip(h,ny)]
    i08=(cal>='2008')&(cal<'2009'); return dict(w=round(w,3),年=round(a*100,1),月幾何=round(((1+a)**(1/12)-1)*100,2),月算術=round(r.mean()*100,2),dd=round(dd(v)*100,1),月5=(int((r>=.05).sum()),len(r),round((r>=.05).mean()*100,1)),賠月=round((r<0).mean()*100),最差月=round(r.min()*100,1),最久天=m,期末未回=u,滾12月達標=round(roll*100,1),前段後段=[round(s*100,1) for s in seg],y2008=round((np.prod(1+w*x[i08])-1)*100,1))
rg=np.random.default_rng(1); IX=[(rg.integers(0,n,n//120+1)[:,None]+np.arange(120)).ravel()[:n]%n for _ in range(2000)]
def boot(x,w): L=np.array([dd(path(w,x[i])) for i in IX]); return np.round(np.quantile(L,[.5,.05])*100,1)
for nm,x in (('月營收',g),('大盤',gm)):
    print('==',nm)
    for T in (.10,.15,.20,.30):
        w=fit(x,T); print(T,rep(x,w),'重抽',boot(x,w)); 
        if w>1: print('   上限不借錢',rep(x,1.),boot(x,1.))
        if nm=='大盤': wc=fit(x,T,cash=.018); print('   現金1.8%',round(wc,3),round(((path(wc,x,.018)[-1])**(245/n)-1)*100,2))
# 要平均每月 5% 需要多少倍（不計利息 / 計利息）
for nm,x in (('月營收',g),('大盤',gm)):
    A=[(w,path(w,x)[-1]**(245/n)-1,dd(path(w,x))) for w in np.arange(1,6.01,.1) if (1+w*x).min()>0]; b=max(A,key=lambda q:q[1]); h=next((q for q in A if q[1]>=1.05**12-1),None); print(nm,'達到每月5%需',h,'最高年化點',b)
# 有把握版：重抽最差5%仍在上限內
for T in (.10,.15,.20,.30):
    lo,hi=0.,1.5
    for _ in range(12):
        q=(lo+hi)/2; lo,hi=(q,hi) if boot(g,q)[1]>-T*100 else (lo,q)
    print('重抽九成五守住',T,round(lo,2),rep(g,lo)['年'],rep(g,lo)['月幾何'])
