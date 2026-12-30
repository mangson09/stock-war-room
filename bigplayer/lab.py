"""組合實驗。lab.py find：只算挑選期"""
import os,sys,json,itertools,warnings
import numpy as np
from multiprocessing import get_context
from scipy.stats import rankdata
from engine import Data,stats,run_m,BUY,SELL
warnings.simplefilter('ignore')
W=os.environ.get('RSW','/home/user/work')
D=Data(f'{W}/panel.npz',f'{W}/dead-rev.json'); cal=np.array(D.cal); ND=len(cal); S=len(D.codes)
F=np.load(f'{W}/feats.npz'); X=F['X']; P=F['P']; V20=F['V20']; ks=F['ks']; d0=np.array([D.D0[i] for i in ks]); NM=list(F['names'])
if os.path.exists(f'{W}/chips.npz'):
    c=np.load(f'{W}/chips.npz'); X=np.concatenate([X,c['X']],2); NM+=list(c['names'])
FAM=dict(R=['revz','revg','rev3'],V=['ep','dy','bp'],L=['lowvol','lowmax'],M=['mom12','hi52'],C=['dfor3','trust4'],A=['dmar3','turnchg'],H=['lowmar','forlvl'])
def pct(x,ok):
    o=np.full(len(x),np.nan); k=ok&~np.isnan(x)
    if k.sum()>30: o[k]=(rankdata(x[k])-.5)/k.sum()
    return o
PR={}
import gzip; _i={}
for _r in json.load(gzip.open(W+'/raw/daily-delisted-official-20261221/fm_info.json.gz'))['data']: _i.setdefault(_r['stock_id'],_r['industry_category'])
IND=[_i.get(c,'?'+c) for c in D.codes]
def build():
    for f,l in FAM.items():
        if not all(n in NM for n in l): continue
        A=np.full((len(ks),S),np.nan)
        for q in range(len(ks)):
            with warnings.catch_warnings(): warnings.simplefilter('ignore'); u=np.array([pct(X[q,:,NM.index(n)],P[q]) for n in l]); A[q]=np.where(np.isnan(u).all(0),np.nan,np.nanmean(np.where(np.isnan(u),.5,u),0))
            if np.isfinite(A[q]).sum()<30: A[q]=np.nan
        PR[f]=A
build()
ma=np.array([D.tr[i-199:i+1].mean() if i>=199 else np.inf for i in range(ND)]); G200=D.tr>ma
wd=np.array([np.datetime64(c).astype(int) for c in cal]); wk=(wd+3)//7; WE=np.r_[wk[1:]!=wk[:-1],False]
ix=lambda a,b:[q for q in range(len(ks)) if a<=cal[d0[q]]<b]
FIND,VAL,ALL=('2006-03','2019-01'),('2019-01','2027-01'),('2006-03','2027-01')
def score(c):
    fs=[f for f in c['fam']]; u=np.array([PR[f] for f in fs]); return np.where(np.isnan(u).all(0),np.nan,np.nanmean(u,0))
def lists(Q,c,sc=None,rng=None,lag=0):
    A=score(c) if sc is None else sc; out=[]; prev=[]
    for q in Q:
        d=d0[q]
        if c['gate'] and not G200[d]: out.append([]); prev=[]; continue
        ok=P[q]&(V20[q]>=c['liq'])&np.isfinite(A[q]); y=d+1+lag; can=ok&(D.O[y]>0)&~D.up[y]; n=c['n']
        if rng is not None: w=rng.permutation(np.where(can)[0])[:n]; out.append(list(w)); continue
        s=np.where(ok,A[q],-9); od=np.argsort(-s,kind='stable'); rk=np.empty(S,int); rk[od]=np.arange(S); keep=[j for j in prev if ok[j] and rk[j]<(2*n if c['buf'] else n)][:n]
        if c.get('cap'):
            new=[]; ct={}
            for j in sorted(keep,key=lambda j:rk[j])+[j for j in od[:300] if can[j] and j not in keep]:
                if len(new)<n and ct.get(IND[j],0)<c['cap']: new.append(j); ct[IND[j]]=ct.get(IND[j],0)+1
            prev=new; out.append(new); continue
        new=[j for j in od[:4*n+50] if can[j] and j not in keep][:n-len(keep)]; prev=sorted(keep+new,key=lambda j:rk[j]); out.append(prev)
    return out
def sim(Q,c,mult=1.,lag=0,sc=None,rng=None,L=None):
    L=lists(Q,c,sc,rng,lag) if L is None else L; a=d0[Q[0]]; b=d0[Q[-1]+1]+1 if Q[-1]+1<len(d0) else ND; T=np.full((len(Q)+1,c['n']),-1)
    for k,l in enumerate(L): T[k,:len(l)]=l
    R=np.full(ND,-1)
    if c['gate']==2:
        for d in range(a,b-1):
            if WE[d] and not G200[d]: R[d+1]=len(Q)
    for k,q in enumerate(Q): R[d0[q]+1+lag]=k
    nav,t=run_m(D.O,D.CF,D.up,D.dn,D.last,D.rec,a,b,R,T,1/c['n'],mult); return a,nav,t
def mdd(n): return float((n/np.maximum.accumulate(n)-1).min())
def scale(r,k): return np.cumprod(1+k*r)
def atdd(r,cap=.10,top=1.):
    lo,hi=0.,top
    if mdd(np.r_[1,scale(r,top)])>-cap: k=top
    else:
        for _ in range(30):
            m=(lo+hi)/2; lo,hi=(m,hi) if mdd(np.r_[1,scale(r,m)])>-cap else (lo,m)
        k=lo
    return k,scale(r,k)[-1]**(245/len(r))-1
def monthly(Q,a,nav):
    p=np.unique(np.array([d0[q] for q in Q]+[a+len(nav)-1])); return nav[p[1:]-a]/nav[p[:-1]-a]-1,D.tr[p[1:]]/D.tr[p[:-1]]-1
def rep(Q,a,nav,turn=0):
    r,m=monthly(Q,a,nav); s=stats(r,m,nav,len(nav)); dr=nav[1:]/nav[:-1]-1; k,y=atdd(dr); mr=D.tr[a+1:a+len(nav)]/D.tr[a:a+len(nav)-1]-1; km,ym=atdd(mr)
    s.update(k10=k,y10=y,mk10=km,my10=ym,sh=dr.mean()/dr.std()*245**.5,msh=mr.mean()/mr.std()*245**.5,turn=turn/len(nav)*245); return s
def grid():
    fs=[f for f in FAM if f in PR]
    return [dict(fam=''.join(s),n=n,gate=g,buf=b,liq=l) for k in range(1,len(fs)+1) for s in itertools.combinations(fs,k) for n in(10,20,30) for g in(0,1,2) for b in(0,1) for l in(2e7,1e8)]
def one(c): a,nav,t=sim(QQ,c); return rep(QQ,a,nav,t),monthly(QQ,a,nav)
def pmap(f,a,ch=8):
    with get_context('fork').Pool(4) as p: return p.map(f,a,ch)
def show(c,s): return f"{c['fam']:7s} n{c['n']} g{c['gate']} b{c['buf']} {c['liq']/1e8:.1f}億 年{s['ann']*100:+5.1f} 回落{s['dd']*100:5.1f} 夏普{s['sh']:.2f} β{s['beta']:.2f} α{s['alpha']*100:+5.1f} t{s['t']:4.1f} 同險大盤{s['same']*100:5.1f} | 壓10%: 投{s['k10']*100:3.0f}% 年{s['y10']*100:.1f} (大盤{s['my10']*100:.1f}) 換手{s['turn']:.1f}"
if __name__=='__main__':
    QQ=ix(*FIND); g=grid(); c=dict(fam='R',n=10,gate=1,buf=0,liq=2e7); sim(QQ,c); res=pmap(one,g); st=[x[0] for x in res]
    y=np.array([s['y10'] for s in st]); t=np.array([s['t'] for s in st]); key=[tuple(c.values()) for c in g]; K=np.array(key,dtype=object)
    nb=[np.median(y[[i]+[j for j in range(len(g)) if sum(a!=b for a,b in zip(key[i][1:],key[j][1:]))+len(set(key[i][0])^set(key[j][0]))==1]]) for i in range(len(g))]
    json.dump(dict(g=g,st=st,nb=list(map(float,nb))),open(f'{W}/find.json','w'),default=float); np.savez(f'{W}/find-m.npz',R=np.array([x[1][0] for x in res]).T,M=res[0][1][1])
    print(len(g),'組；大盤',{k:round(st[0][k],3) for k in('mkt','my10','msh')},'贏大盤壓10%:',(y>st[0]['my10']).mean(),'t>2:',(t>2).mean())
    for i in np.argsort(-np.array(nb))[:25]: print(f'{nb[i]*100:.1f}',show(g[i],st[i]))
    print('單一類別');[print(show(g[i],st[i])) for i in range(len(g)) if len(g[i]['fam'])==1 and g[i]['n']==20 and g[i]['buf'] and g[i]['liq']==2e7]
