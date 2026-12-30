"""獨立重算：不用 numba 引擎，逐月用開盤價算；另抽查因子"""
from lab import *
c=dict(fam='RVLM',n=10,gate=1,buf=1,liq=2e7); Q=ix(*FIND); L=lists(Q,c); a,nav,t=sim(Q,c,L=L)
v=1.; prev={}
for k,q in enumerate(Q):
    e=d0[q]+1
    if prev:
        for j in prev: p=D.O[e,j] if D.O[e,j]>0 else D.CF[e,j]; prev[j]*=p/px[j]
        v=sum(prev.values())+cash
    else: v=v if k==0 else v
    w={j:1/c['n'] for j in L[k]}; cost=sum(max(w.get(j,0)*v-prev.get(j,0),0)*BUY+max(prev.get(j,0)-w.get(j,0)*v,0)*SELL for j in set(w)|set(prev)); v-=cost
    prev={j:v/c['n'] for j in w}; cash=v-sum(prev.values()); px={j:D.O[e,j] for j in prev}
    if k in(20,60,100,154): print(cal[e],'簡算',round(v,3),'引擎',round(nav[d0[q]+1-a],3))
q=Q[130]; print('持股',cal[d0[q]],[(D.codes[j],D.names[j]) for j in L[130]])
for j in L[130][:3]:
    d=d0[q]; print(D.codes[j],'mom12',round(float(X[q,j,NM.index('mom12')]),3),'EP',round(float(X[q,j,NM.index('ep')]),4),'DY',X[q,j,NM.index('dy')],'營收年增',round(float(np.exp(X[q,j,NM.index('revg')])-1),3),D.months[ks[q]],'原始價',np.load(f'{W}/panel.npz')['R'][d,j])
cnt={}
