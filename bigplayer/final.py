"""驗證：final.py <方案.json>。方案＝[{name,c,use}]；投入比例用挑選期回落 8% 決定"""
import sys
from combo import *
def rnd(a):
    c,per,sd=a; Q=ix(*per); o=[]
    for s in sd:
        _,nav,_=sim(Q,c,rng=np.random.default_rng(s)); o.append(nav[-1]**(245/len(nav))-1)
    return o
def reality(R,M,B=2000,block=6,seed=1):
    rg=np.random.default_rng(seed); n=len(M); X_=np.c_[np.ones(n),M]
    def tv(Y,X): b=np.linalg.solve(X.T@X,X.T@Y); e=Y-X@b; s2=(e*e).sum(0)/(n-2); return b,e,b[0]/np.sqrt(np.maximum(s2*np.linalg.inv(X.T@X)[0,0],1e-18))
    b,e,t=tv(R,X_); Y0=R-b[0]; mx=np.array([tv(Y0[i],X_[i])[2].max() for i in ((rg.integers(0,n,(n+block-1)//block)[:,None]+np.arange(block)).ravel()[:n]%n for _ in range(B))]); return t,mx
def years(a,r):
    y=np.array([c[:4] for c in cal[a:a+len(r)]]); return {k:round((np.prod(1+r[y==k])-1)*100,1) for k in sorted(set(y))}
def evalu(p,per):
    c=p['c']; o={}; Q=ix(*per); a,nav,t=sim(Q,c); s=rep(Q,a,nav,t); r=np.r_[0,nav[1:]/nav[:-1]-1]
    for nm,kw in(('原本',{}),('成本2倍',dict(mult=2.)),('晚1天',dict(lag=1))):
        a2,n2,t2=sim(Q,c,**kw); q=rep(Q,a2,n2,t2); o[nm]={k:round(float(q[k]),4) for k in('ann','dd','sh','msh','beta','alpha','t','same','mkt','k10','y10','my10','turn')}
    z=np.array([x for l in pmap(rnd,[(c,per,range(i,i+10)) for i in range(0,400,10)],1) for x in l]); o['隨機']=dict(中位=round(float(np.median(z)),4),贏=round(float((z<s['ann']).mean()),4)); return o,a,r
if __name__=='__main__':
    pl=json.load(open(sys.argv[1])); which=sys.argv[2]   # find 或 val
    if which=='find':
        z=np.load(f'{W}/find-m.npz'); t,mx=reality(z['R'],z['M']); print('多重測試：最佳 t',t.max().round(2),'95%門檻',np.quantile(mx,.95).round(2),'p',(mx>=t.max()).mean())
    per={'find':FIND,'val':VAL,'all':ALL}[which]
    for p in pl:
        o,a,r=evalu(p,per); print('##',p['name'],p['c']); [print('  ',k,v) for k,v in o.items()]; print('   分年',years(a,r))
        f,_=mixes(p['c'],FIND); q,a=mixes(p['c'],per); m=np.r_[D.tr[a:a+len(q['股'])]]; mr=np.r_[0,m[1:]/m[:-1]-1]
        for use in p['use']:
            w=weights(f,use); x=sum(w[u]*q[u] for u in use); k,ym=atdd(mr,-met(x)['回落']); mo=np.array([c[:7] for c in cal[a:a+len(x)]]); mm=np.array([np.prod(1+x[mo==u])-1 for u in sorted(set(mo))])
            print('   ','＋'.join(use),{u:round(float(v),2) for u,v in w.items()},{k:round(float(v),3) for k,v in met(x).items()},'同回落大盤',round(ym,3),'≥5%月',int((mm>=.05).sum()),'/',len(mm),'最差月',round(mm.min(),3),'分年',years(a,x))
