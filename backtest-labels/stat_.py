import numpy as np
rng=np.random.default_rng(7)
def boot(days,vals,mask=None,n=4000):
    """整天一起抽。mask: 兩組差 (A=True,B=False)；回傳 平均, 低, 高"""
    days=np.asarray(days);v=np.asarray(vals,float);ok=np.isfinite(v)
    if mask is not None: mask=np.asarray(mask,bool)[ok]
    u,ix=np.unique(days[ok],return_inverse=True);v=v[ok];D=len(u)
    if len(v)<5 or D<3: return (np.nan,)*3
    w=rng.multinomial(D,np.ones(D)/D,n)
    def m(sel):
        s=np.bincount(ix[sel],v[sel],D);c=np.bincount(ix[sel],minlength=D)
        with np.errstate(all='ignore'): return s.sum()/c.sum(),(w@s)/(w@c)
    if mask is None: a,b=m(np.ones(len(v),bool))
    else:
        if mask.sum()<5 or (~mask).sum()<5: return (np.nan,)*3
        a1,b1=m(mask);a2,b2=m(~mask);a,b=a1-a2,b1-b2
    return a,*np.nanpercentile(b,[2.5,97.5])
fm=lambda t:'%+.2f [%+.2f,%+.2f]'%t
