"""挑選期：每個產業最多 k 檔（大戶的分散做法）"""
import gzip; import lab; from lab import *
f=json.load(gzip.open(W+'/raw/daily-delisted-official-20261221/fm_info.json.gz')); s=json.load(gzip.open(W+'/raw/daily-snapshot-20261221/snap.json.gz')); ind={}
for r in (f if isinstance(f,list) else f.get('data',[])): ind.setdefault(r['stock_id'],r['industry_category'])
G=np.array([ind.get(c,'?'+c) for c in D.codes]); print('有產業',np.mean([not g.startswith('?') for g in G]))
def cap(c,Q,k):
    A=score(c); B=A.copy()
    out=[];prev=[]
    for q in Q:
        d=d0[q]
        if c['gate'] and not G200[d]: out.append([]);prev=[];continue
        ok=P[q]&(V20[q]>=c['liq'])&np.isfinite(A[q]); y=d+1; can=ok&(D.O[y]>0)&~D.up[y]; s=np.where(ok,A[q],-9); od=np.argsort(-s,kind='stable'); rk=np.empty(S,int); rk[od]=np.arange(S); n=c['n']; cnt={}; new=[]
        for j in sorted([j for j in prev if ok[j] and rk[j]<2*n],key=lambda j:rk[j])+[j for j in od[:300] if can[j]]:
            if len(new)==n: break
            if j in new or cnt.get(G[j],0)>=k: continue
            new.append(j); cnt[G[j]]=cnt.get(G[j],0)+1
        out.append(new);prev=new
    return out
if __name__=='__main__':
    Q=ix(*FIND)
    for fam in('RVLM','RLM','RVM'):
        for n in(10,20):
            c=dict(fam=fam,n=n,gate=1,buf=1,liq=2e7)
            for k in(2,3,4,99): print(k,show(c,rep(Q,*sim(Q,c,L=cap(c,Q,k)))))
