"""每個月公布日 D0（10 日截止日收盤）算全市場因子。輸出 feats.npz：X[月,股,因子]、股票池、次月報酬"""
import os,json,glob,gzip,sys
import numpy as np, warnings
from engine import Data
warnings.simplefilter('ignore')
W=os.environ.get('RSW','/home/user/work')
D=Data(f'{W}/panel.npz',f'{W}/dead-rev.json'); z=np.load(f'{W}/panel.npz'); V=z['V']; RAW=z['R']; S=len(D.codes); cal=np.array(D.cal); pos={c:j for j,c in enumerate(D.codes)}
CUT=os.environ.get('CUT'); NOW=os.environ.get('NOW')
if CUT:
    e=int(np.searchsorted(cal,CUT)); D.C[e:]=np.nan; D.O[e:]=np.nan; D.CF[e:]=np.nan; V[e:]=0; D.tr=D.tr.copy(); D.tr[e:]=1
    k=sum(m<CUT[:7] for m in D.months); D.cur[k:]=np.nan; D.ly[k:]=np.nan
if NOW:
    i=len(D.D0)-1; d=len(cal)-2; D.D0[i]=d; cv0=np.vstack([np.zeros((1,S)),np.cumsum(V,0)]); v=(cv0[d+1]-cv0[d-19])/20; D.pool[i]=[(v>=2e7)&(RAW[d]>=10)&~np.isnan(D.C[d])]
rawF=np.where(np.isnan(RAW),0,RAW)
def num(s):
    try: return float(str(s).replace(',',''))
    except ValueError: return np.nan
# 本益比表：D0 前最後一張月底表
pe={}
for f in sorted(glob.glob(f'{W}/pe/pe/*.json.gz')):
    mk,d=os.path.basename(f)[:-8].split('_'); j=json.load(gzip.open(f)); T=[j] if mk=='twse' else j.get('tables',[]); m=pe.setdefault(mk,{}).setdefault(d,{})
    for t in T:
        fl=[str(x).replace(' ','') for x in t.get('fields') or []]
        if '本益比' not in fl: continue
        ic=next(i for i,x in enumerate(fl) if x in('證券代號','股票代號')); ip=fl.index('本益比'); iy=fl.index('殖利率(%)'); ib=fl.index('股價淨值比')
        for r in t['data']: m[str(r[ic]).strip()]=(num(r[ip]),num(r[iy]),num(r[ib]))
R=np.diff(np.log(D.CF),axis=0,prepend=np.nan); mk=np.diff(np.log(D.tr),prepend=np.nan)
cv=np.vstack([np.zeros((1,S)),np.cumsum(V,0)]); NM=['mom12','mom6','mom3','rev1m','hi52','lowvol','lowmax','lowbeta','ep','bp','dy','roe','revz','revg','revhi','rev3','cold','small','turnchg']
ks=[i for i,d in enumerate(D.D0) if d>=300]; X=np.full((len(ks),S,len(NM)),np.nan,np.float32); P=np.zeros((len(ks),S),bool); V20=np.zeros((len(ks),S))
c3=np.full_like(D.cur,np.nan); l3=c3.copy()
for i in range(2,len(D.cur)): c3[i]=D.cur[i-2:i+1].sum(0); l3[i]=D.ly[i-2:i+1].sum(0)
for q,i in enumerate(ks):
    d=D.D0[i]; C=D.CF; P[q]=D.pool[i][0]&(np.sum(~np.isnan(D.C[d-250:d+1]),0)>=200); V20[q]=(cv[d+1]-cv[d-19])/20
    r=R[d-119:d+1]; m=mk[d-119:d+1]; x=np.where(np.isnan(r),0,r); beta=((m-m.mean())[:,None]*x).sum(0)/((m-m.mean())**2).sum()
    e=np.full((S,3),np.nan)
    for t in pe.values():
        u=max((a for a in t if a<=cal[d]),default=None)
        if u and u>=str(np.datetime64(cal[d])-np.timedelta64(45,'D')):
            for c,v in t[u].items():
                if c in pos: e[pos[c]]=v
    P0=np.where(e[:,0]>0,1/e[:,0],0); P0=np.where(np.isnan(e).all(1),np.nan,P0); B=np.where(e[:,2]>0,1/e[:,2],np.nan)
    f=[C[d-20]/C[d-250]-1,C[d-20]/C[d-125]-1,C[d]/C[d-60]-1,-(C[d]/C[d-20]-1),C[d]/np.nanmax(C[d-249:d+1],0),-np.nanstd(r[-60:],0),-np.sort(np.nan_to_num(R[d-19:d+1]),0)[-3:].mean(0),-beta,P0,B,e[:,1],P0/B,D.Z[i],D.g[i],np.where(D.sig[2][i]==D.sig[2][i],1.,0.),np.log(np.where((c3[i]>0)&(l3[i]>0),c3[i]/l3[i],np.nan)),-np.log(V20[q]+1),np.full(S,np.nan),-np.log((V20[q]+1)/((cv[d+1]-cv[d-119])/120+1))]
    for k,v in enumerate(f): X[q,:,k]=v
nx=np.full((len(ks),S),np.nan)
for q,i in enumerate(ks):
    a=D.D0[i]+1; b=(D.D0[ks[q+1]]+1) if q+1<len(ks) else len(cal)-1
    p0=np.where(D.O[a]>0,D.O[a],np.nan); p1=np.where(D.O[b]>0,D.O[b],D.CF[b-1]); nx[q]=np.where(D.up[a],np.nan,p1/p0-1)
np.savez(f'{W}/{os.environ.get("OUTF","feats")}.npz',X=X,P=P,nx=nx,V20=V20,ks=ks,names=NM,d0=[cal[D.D0[i]] for i in ks])
print(len(ks),cal[D.D0[ks[0]]],P.sum(1)[[0,60,120,180,-1]]); print({n:round(float(np.isnan(X[...,k][P]).mean()),3) for k,n in enumerate(NM)})
