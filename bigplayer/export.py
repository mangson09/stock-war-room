"""輸出每日淨值與逐月持股，供核對。不改規則、不重新挑選"""
import csv
from lab import *
O=os.path.join(os.path.dirname(os.path.abspath(__file__)),'output') if 'os' in globals() else 'output'
Q=ix(*ALL); TR=np.load(f'{W}/panel.npz')['tr']; N={}
for f in('RVLM','RVLMC'):
    c=dict(fam=f,n=10,gate=1,buf=1,liq=2e7,cap=3); L=lists(Q,c); a,nav,_=sim(Q,c,L=L); N[f]=nav; N[f+'_2x']=sim(Q,c,mult=2.,L=L)[1]
    with open(f'{O}/持股-{f}.csv','w') as h:
        w=csv.writer(h); w.writerow(['名單日','大盤過關','持股']); [w.writerow([cal[d0[q]],bool(G200[d0[q]]),' '.join(f'{D.codes[j]}{D.names[j]}' for j in l)]) for q,l in zip(Q,L)]
with open(f'{O}/每日淨值.csv','w') as h:
    w=csv.writer(h); w.writerow(['日期','四合一','四合一_成本2倍','加投信','加投信_成本2倍','含息大盤']); n=len(N['RVLM'])
    for i in range(n): w.writerow([cal[a+i]]+[round(float(N[k][i]),6) for k in('RVLM','RVLM_2x','RVLMC','RVLMC_2x')]+[round(float(TR[a+i]/TR[a]),6)])
def yr(x,k=1.):
    r=np.r_[0,k*(x[1:]/x[:-1]-1)]; h=np.cumprod(1+r); return round(h[-1]**(245/(len(h)-1))-1,4),round(float((h/np.maximum.accumulate(h)-1).min()),4)
T=TR[a:a+n]/TR[a]; cut=[i for i in range(n) if str(cal[a+i])>='2019-01-10'][0]
for nm,x in list(N.items())+[('TAIEX',T)]: print(nm,'全',yr(x),'前',yr(x[:cut]),'後',yr(x[cut:]),'45%全',yr(x,.45))
