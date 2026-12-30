"""加停損有沒有比較好（逐筆，驗證後補看）"""
import stress; from stress import *
T,_=trades(b('RVLM'),ALL)
for nm,f in(('挑選','2006'),('驗證','2019')):
    A=[t for t in T if (cal[t[1]]>='2019')==(f=='2019')]
    for st in(None,.08,.10,.15,.20):
        o=[];hit=0
        for j,e,d,r,k in A:
            if st:
                w=np.where(D.CF[e:d,j]<D.O[e,j]*(1-st))[0]
                if len(w) and e+w[0]+1<d:
                    x=e+w[0]+1; q=D.O[x,j] if D.O[x,j]>0 else D.CF[x,j]; r=q/D.O[e,j]*(1-SELL)/(1+BUY)-1; hit+=1
            o.append(r)
        o=np.array(o); print(nm,'停損',st,'平均',round(o.mean()*100,2),'勝率',round((o>0).mean()*100),'最慘',round(o.min()*100),'碰到',hit,'/',len(o))
