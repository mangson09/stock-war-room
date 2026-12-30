from final import *
c=dict(fam='RVLM',n=10,gate=1,buf=1,liq=2e7,cap=3); A=score(c); nx=F['nx']
for nm,per in(('挑選',FIND),('驗證',VAL)):
    for g,t in((None,'全部月份'),(False,'大盤在200日線下')):
        z=[]
        for q in ix(*per):
            if g is False and G200[d0[q]]: continue
            ok=P[q]&np.isfinite(A[q])&np.isfinite(nx[q]); r=rankdata(-A[q][ok])/ok.sum(); y=nx[q][ok]; z.append([y[(r>k/10)&(r<=(k+1)/10)].mean() for k in range(10)]+[y.mean(),y[r>.85].mean()])
        z=np.array(z); print(nm,t,len(z),'每月% 由好到壞',(z.mean(0)[:10]*100).round(2),'平均',round(z[:,10].mean()*100,2),'最差15%減平均',round((z[:,11]-z[:,10]).mean()*100,2),'t',round((z[:,11]-z[:,10]).mean()/(z[:,11]-z[:,10]).std()*len(z)**.5,1))
Q=ix(*ALL); a,nav,_=sim(Q,c); r=np.r_[0,nav[1:]/nav[:-1]-1]; mr=np.r_[0,D.tr[a+1:a+len(r)]/D.tr[a:a+len(r)-1]-1]; pan=pr[a:a+len(r)]
dts=cal[a:a+len(r)]; mo=np.array([x[:7] for x in dts]); u=sorted(set(mo))
for nm,x in [(f'投{k}',k*r) for k in(.4,.45,.5,.54,1.,1.5)]+[('45%+恐慌(每檔5%)',.45*r+.5*pan),('大盤100%',mr)]:
    m=np.array([np.prod(1+x[mo==v])-1 for v in u]); 
    for s,f in(('全期','2006'),('驗證','2019')):
        w=dts>=f; q=met(x[w]); mm=np.array([v>=f for v in u]); print(nm,s,'年',round(q['年']*100,1),'回落',round(q['回落']*100,1),'夏普',round(q['夏普'],2),'≥5%',int((m[mm]>=.05).sum()),'/',mm.sum(),'最差月',round(m[mm].min()*100,1),'月均',round(m[mm].mean()*100,2))
y=lambda x:{v:round((np.prod(1+x[[d[:4]==v for d in dts]])-1)*100,1) for v in sorted({d[:4] for d in dts})}
print('45%分年',{str(k):float(v) for k,v in y(.45*r).items()}); print('100%分年',{str(k):float(v) for k,v in y(r).items()}); print('大盤分年',{str(k):float(v) for k,v in y(mr).items()})
_,mw=atdd(mr[dts>='2019'],-met(.45*r[dts>='2019'])['回落']); _,ma_=atdd(mr,-met(.45*r)['回落']); print('同回落大盤 驗證',mw,'全期',ma_)
import stress
T,L=stress.trades(c,ALL); z=[(D.codes[t[0]],D.names[t[0]],cal[t[1]],cal[t[2]],round(t[3]*100,1)) for t in T if cal[t[1]]>='2024']; z.sort(key=lambda t:t[4]); print(z[:5],z[-5:]); q=Q[-3]; [print(cal[d0[q]],G200[d0[q]],[D.names[j] for j in l]) for q,l in zip(Q[-6:],L[-6:])]
