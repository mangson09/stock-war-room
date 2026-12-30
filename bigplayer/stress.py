"""驗證後的挑毛病（不用來改規則）"""
from final import *
b=lambda f,**k:dict(dict(fam=f,n=10,gate=1,buf=1,liq=2e7,cap=3),**k)
def line(nm,c,per,k=.54,**kw):
    Q=ix(*per); L=kw.pop('L',None); a,nav,t=sim(Q,c,L=L,**kw); s=rep(Q,a,nav,t); r=nav[1:]/nav[:-1]-1; n=np.r_[1,scale(r,k)]; print(f"  {nm:16s} 年{s['ann']*100:5.1f} 回落{s['dd']*100:6.1f} 夏普{s['sh']:.2f} 大盤{s['mkt']*100:.1f} 同險{s['same']*100:.1f} t{s['t']:.1f} | 投54% 年{(n[-1]**(245/len(r))-1)*100:.1f} 回落{mdd(n)*100:.1f}"); return a,nav
def trades(c,per):
    Q=ix(*per); L=lists(Q,c); T=[]; op={}
    for k,q in enumerate(Q+[None]):
        if q is None: d=d0[Q[-1]+1]+1 if Q[-1]+1<len(d0) else ND-1; cur=[]
        else: d=d0[q]+1; cur=L[k]
        for j in list(op):
            if j not in cur: e,p=op.pop(j); x=D.O[d,j] if D.O[d,j]>0 else D.CF[d,j]; T.append((j,e,d,x/p*(1-SELL)/(1+BUY)-1,k))
        for j in cur:
            if j not in op: op[j]=(d,D.O[d,j])
    return T,L
if __name__=='__main__':
    for f in('RVLM','RVLMC','RVLMH'):
        print('==',f)
        for nm,per in(('全期',ALL),('挑選',FIND),('驗證',VAL)): line(nm,b(f),per)
        line('驗證 晚5天',b(f),VAL,lag=5); line('驗證 成本3倍',b(f),VAL,mult=3.); line('驗證 1億門檻',b(f,liq=1e8),VAL); line('驗證 20檔',b(f,n=20),VAL); line('驗證 5檔',b(f,n=5),VAL); line('驗證 不看大盤',b(f,gate=0),VAL)
        T,L=trades(b(f),ALL); 
        for nm,A in(('全期',[t for t in T]),('驗證',[t for t in T if cal[t[1]]>='2019'])):
            x=np.array([t[3] for t in A]); h=np.array([t[2]-t[1] for t in A]); print(f'  {nm} 交易{len(x)} 勝率{(x>0).mean()*100:.0f}% 平均{x.mean()*100:.1f}% 賺時{x[x>0].mean()*100:.1f}% 賠時{x[x<0].mean()*100:.1f}% 中位抱{np.median(h):.0f}天 最長{h.max()} >250天{(h>250).sum()} 最慘{x.min()*100:.0f}% 最好{x.max()*100:.0f}%')
        best={(t[0],t[1]) for t in sorted([t for t in T if cal[t[1]]>='2019'],key=lambda t:-t[3])[:10]}; Q=ix(*VAL); L=lists(Q,b(f)); L2=[]
        for q,l in zip(Q,L): d=d0[q]+1; L2.append([j for j in l if not any(j==t[0] and t[1]<=d<t[2] and (t[0],t[1]) in best for t in T)])
        line('拿掉最好10筆',b(f),VAL,L=L2)
        a,nav=line('全期',b(f),ALL); r=nav[1:]/nav[:-1]-1; dts=cal[a+1:a+len(nav)]; mo=np.array([c[:7] for c in dts]); u=sorted(set(mo))
        for k in(.54,1.):
            m=np.array([np.prod(1+k*r[mo==x])-1 for x in u]); n=np.r_[1,scale(r,k)]; pk=np.maximum.accumulate(n); uw=n<pk; g=mx=0
            for z in uw: g=g+1 if z else 0; mx=max(mx,g)
            print(f'   投{k:.0%}: 月平均{m.mean()*100:.2f}% ≥5%月{(m>=.05).sum()}/{len(m)} 賠錢月{(m<-1e-9).mean()*100:.0f}% 最差月{m.min()*100:.1f}%({u[m.argmin()]}) 最久沒創新高{mx}日 回落{mdd(n)*100:.1f} 於{dts[(n/pk).argmin()-1]}')
        rg=np.random.default_rng(1); B=21; dd=[]
        for _ in range(1000): i=(rg.integers(0,len(r),len(r)//B+1)[:,None]+np.arange(B)).ravel()[:len(r)]%len(r); dd.append(mdd(np.r_[1,scale(r[i],.54)]))
        print('   打散重排 投54% 回落中位',round(np.median(dd)*100,1),'最差5%',round(np.quantile(dd,.05)*100,1)); print('   空手月份比例',np.mean([len(l)==0 for l in lists(ix(*ALL),b(f))]).round(2))
    Q=ix(*ALL); x=[]
    for f in('RVLM','RVLMC','RVLMH'): a,nav,_=sim(Q,b(f)); x.append(monthly(Q,a,nav)[0])
    for i,n in((1,'C'),(2,'H')): d=x[i]-x[0]; print('比主方案每月多',n,round(d.mean()*100,2),'t',round(d.mean()/d.std()*len(d)**.5,2))
