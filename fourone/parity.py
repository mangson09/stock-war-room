import sys; sys.path[:0]=['/home/user/stock-war-room/bigplayer','/home/user/stock-war-room/fourone']
import core; from lab import *
import feats as FT
z=np.load(f'{W}/panel.npz'); V=z['V']; RAW=z['R']; pe=FT.pe; pos=FT.pos; bad=0; n=0
from tim import tim
CH=np.load(f'{W}/chips.npz')
for f,fams in(('RVLM','RVLM'),('RVLMC','RVLMC')):
    c=dict(fam=f,n=10,gate=1,buf=1,liq=2e7,cap=3); Q=ix(*ALL); L=lists(Q,c); prev=[]
    for q,l in zip(Q,L):
        d=d0[q]; i=ks[q]
        if not G200[d]: prev=[]; assert l==[]; continue
        a=0; X1,ok,v=core.price(D.C[a:d+1],V[a:d+1],RAW[a:d+1]); X1.update(core.revenue(D.cur[max(0,i-37):i+1],D.ly[max(0,i-37):i+1],D.months[max(0,i-37):i+1])) 
        e=np.full((S,3),np.nan)
        for t in pe.values():
            u=max((x for x in t if x<=cal[d]),default=None)
            if u and u>=str(np.datetime64(cal[d])-np.timedelta64(45,'D')):
                for k,w in t[u].items():
                    if k in pos: e[pos[k]]=w
        X1.update(core.value(e)); X1['trust4']=CH['X'][q,:,0]; X1['dfor3']=CH['X'][q,:,2]
        s,_=core.score(X1,ok,fams); y=d+1; new,_=core.choose(s,ok,prev,IND,(D.O[y]>0)&~D.up[y]); prev=new; n+=1
        if new!=[int(j) for j in l]: bad+=1; print(cal[d],f,'不同',[D.codes[j] for j in set(new)^set(l)]) if bad<6 else 0
print('月份',n,'不同',bad)
q=list(cal[d0]).index('2014-02-10'); d=d0[q]; i=ks[q]; a=0; A=score(dict(fam='RVLM')); X1,ok,v=core.price(D.C[a:d+1],V[a:d+1],RAW[a:d+1]); X1.update(core.revenue(D.cur[i-37:i+1],D.ly[i-37:i+1],D.months[i-37:i+1]))
for n in X1:
    x=X[q,:,NM.index(n)]; y=np.asarray(X1[n],np.float32); w=np.where(ok&~np.isclose(x,y,rtol=1e-5,equal_nan=True))[0]; print(n,len(w),[(D.codes[j],x[j],y[j]) for j in w[:3]])
print('池差',(ok!=P[q]).sum()); j=D.codes.index('1563'),D.codes.index('2464'); print(A[q][list(j)],[D.O[d+1,k] for k in j],[IND[k] for k in j])
