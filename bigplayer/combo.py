"""把選股、大盤擇時、恐慌反彈合併：權重與投入比例只用挑選期決定"""
from lab import *
from tim import tim
pn=np.load(f'{W}/panic.npz')['nav']; pr=np.r_[0,pn[1:]/pn[:-1]-1]
def series(c,per,**k):
    Q=ix(*per); a,nav,t=sim(Q,c,**k); r=np.r_[0,nav[1:]/nav[:-1]-1]; return a,r
def met(r):
    n=np.r_[1,np.cumprod(1+r)]; return dict(年=n[-1]**(245/len(r))-1,回落=mdd(n),夏普=r.mean()/r.std()*245**.5)
def mixes(c,per=FIND,**k):
    a,s=series(c,per,**k); b=a+len(s); return dict(股=s,盤=tim('ma',a,b),慌=pr[a:b]),a
def weights(parts,use,cap=.08):
    v=np.array([1/parts[u].std() for u in use]); v/=v.sum(); r=sum(x*parts[u] for x,u in zip(v,use)); k,_=atdd(r,cap,1/1.); return dict(zip(use,v*k))
if __name__=='__main__':
    J=json.load(open(f'{W}/find.json')); seen=[]; o=np.argsort(-np.array(J['nb']))
    for i in o:
        f=J['g'][i]['fam']
        if f in seen: continue
        seen.append(f); c=J['g'][i]; p,a=mixes(c); print(c); print('  相關',np.corrcoef([p[u] for u in p]).round(2)[np.triu_indices(3,1)])
        for use in(['股'],['股','盤'],['股','慌'],['股','盤','慌']):
            w=weights(p,use); r=sum(w[u]*p[u] for u in use); print('  ','＋'.join(use),{u:round(x,2) for u,x in w.items()},{k:round(v*100 if k!='夏普' else v,1) for k,v in met(r).items()})
        if len(seen)==3: break
