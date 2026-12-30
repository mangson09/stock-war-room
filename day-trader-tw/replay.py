"""重播檢查：python3 replay.py tw-scan-data.json.gz（約 30 秒）"""
import gzip,json,sys,statistics as st
from multiprocessing import Pool
import scan as S
d=json.load(gzip.open(sys.argv[1],'rt'))
def one(c):
    b=S.bars_of(d['D'][c],d['rows'][c],d['day']); days=[None if x[0] is None else S.tw(x[0]).date().isoformat() for x in b]; out=[]
    for i in range(max(400,len(b)-86),len(b)-6):
        w=b[:i+1]
        if w[-1][4]<10 or sum(x[4]*x[5] for x in w[-20:])/20<5e7: continue
        if any(abs(b[j][4]/b[j-1][4]-1)>.115 for j in range(i-59,i+6)): continue
        t,warn,m=S.setups(w); g=len({S.SETUPS[k][1] for k in t}); o=b[i+1][1]
        out.append((days[i],c,bool(t),g,g>=3 and m['tt']==1 and not warn,t,b[i+5][4]/o-1,b[i+2][4]/o-1))
    return out
if __name__=='__main__':
    with Pool() as p: R=[x for r in p.imap_unordered(one,list(d['D']),4) for x in r]
    D={}
    for x in R: D.setdefault(x[0],[]).append(x)
    base={k:(st.mean(x[6] for x in v),st.mean(x[7] for x in v)) for k,v in D.items()}
    print('天數',len(D),min(D),max(D),'筆',len(R))
    def show(n,f):
        s=[x for x in R if f(x)]
        if not s: return print(n,0)
        byd={}
        for x in s: byd.setdefault(x[0],[]).append(x[6]-base[x[0]][0])
        e=[st.mean(v) for v in byd.values()]
        print(n,len(s),'天',len(byd),'5日 %.2f%% 贏大家 %.2f%% 勝率 %.0f%%(扣0.585成本) 2日 %.2f%% 逐日平均超額 %.2f%%'%(100*st.mean(x[6] for x in s),100*st.mean(x[6]-base[x[0]][0] for x in s),100*st.mean(x[6]>.00585 for x in s),100*st.mean(x[7] for x in s),100*st.mean(e)))
    show('全部',lambda x:1); show('符合任一',lambda x:x[2]); show('三類以上',lambda x:x[3]>=3); show('重點觀察',lambda x:x[4])
    for k in S.SETUPS: show(S.SETUPS[k][0],lambda x:k in x[5])
