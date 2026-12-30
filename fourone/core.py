"""四合一選股的計算，和 bigplayer/ 回測相同。純計算，不抓資料"""
import numpy as np, warnings
from scipy.stats import rankdata
FAM=dict(R=['revz','revg','rev3'],V=['ep','dy','bp'],L=['lowvol','lowmax'],M=['mom12','hi52'],C=['dfor3','trust4'])
def ffill(C):
    D,S=C.shape; ix=np.maximum.accumulate(np.where(~np.isnan(C),np.arange(D)[:,None],-1),0); return np.where(ix>=0,C[np.maximum(ix,0),np.arange(S)],np.nan)
def revenue(cur,ly,months):
    """最後一列＝這次公布的月份；至少 26 列。months 是 'YYYY-MM'"""
    a,b=cur.copy(),ly.copy()
    for i,m in enumerate(months):
        if m.endswith('-02') and i: a[i]=a[i]+cur[i-1]; b[i]=b[i]+ly[i-1]
    with np.errstate(all='ignore'),warnings.catch_warnings():
        warnings.simplefilter('ignore'); g=np.log(np.where((a>0)&(b>0),a/b,np.nan)); h=g[-25:-1]; sd=np.maximum(np.nanstd(h,0,ddof=1),.05); z=np.where((~np.isnan(h)).sum(0)>=18,(g[-1]-np.nanmean(h,0))/sd,np.nan)
        c3,l3=cur[-3:].sum(0),ly[-3:].sum(0); r3=np.log(np.where((c3>0)&(l3>0),c3/l3,np.nan))
    return dict(revz=z,revg=g[-1],rev3=r3)
def price(C,V,RAW):
    """最後一列＝D0，至少 251 列。C：還原收盤（沒成交空值）、V：成交金額、RAW：原始股價。回傳因子、股票池、20 日均成交值"""
    F=ffill(C); v=V[-20:].sum(0)/20; tr=~np.isnan(C); ok=(RAW[-1]>=10)&(tr.sum(0)>=60)&tr[-1]&(v>=2e7)&(tr[-251:].sum(0)>=200)
    with np.errstate(all='ignore'),warnings.catch_warnings():
        warnings.simplefilter('ignore'); r=np.diff(np.log(F[-61:]),axis=0)
        return dict(mom12=F[-21]/F[-251]-1,hi52=F[-1]/np.nanmax(F[-250:],0),lowvol=-np.nanstd(r,0),lowmax=-np.sort(np.nan_to_num(r[-20:]),0)[-3:].mean(0)),ok,v
def value(pe):
    """pe：股 × (本益比, 殖利率, 股價淨值比)"""
    none=np.isnan(pe).all(1)
    with np.errstate(all='ignore'): return dict(ep=np.where(none,np.nan,np.where(pe[:,0]>0,1/pe[:,0],0)),dy=pe[:,1],bp=np.where(pe[:,2]>0,1/pe[:,2],np.nan))
def pct(x,ok):
    o=np.full(len(x),np.nan); k=ok&~np.isnan(x)
    if k.sum()>30: o[k]=(rankdata(x[k])-.5)/k.sum()
    return o
def score(X,ok,fams):
    A={}
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        for f in fams:
            u=np.array([pct(np.asarray(X[n],np.float32),ok) for n in FAM[f]]); a=np.where(np.isnan(u).all(0),np.nan,np.nanmean(np.where(np.isnan(u),.5,u),0)); A[f]=a if np.isfinite(a).sum()>=30 else np.full(len(ok),np.nan)
        return np.nanmean(np.array(list(A.values())),0),A
def choose(s,ok,prev,ind,can,n=10,cap=3):
    """prev：目前持有的欄位；can：買不買得到。名次在前 2n 名內續抱"""
    ok=ok&np.isfinite(s); od=np.argsort(-np.where(ok,s,-9),kind='stable'); rk=np.empty(len(s),int); rk[od]=np.arange(len(s)); keep=sorted([j for j in prev if ok[j] and rk[j]<2*n],key=lambda j:rk[j]); new=[]; ct={}
    for j in keep+[j for j in od[:300] if ok[j] and can[j] and j not in keep]:
        if len(new)<n and ct.get(ind[j],0)<cap: new.append(int(j)); ct[ind[j]]=ct.get(ind[j],0)+1
    return new,rk
