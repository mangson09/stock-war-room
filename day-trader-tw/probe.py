import json,sys; sys.path.insert(0,'day-trader-tw'); import scan as S
for u in ("https://www.twse.com.tw/rwd/zh/trading/exchange/TWTB4U?date=20261230&selectType=All&response=json","https://www.twse.com.tw/rwd/zh/afterTrading/TWTB4U?date=20261230&selectType=All&response=json","https://www.twse.com.tw/rwd/zh/dayTrading/TWTB4U?date=20261230&selectType=All&response=json","https://www.tpex.org.tw/www/zh-tw/intraday/list?date=2026/12/30&response=json","https://www.tpex.org.tw/www/zh-tw/intraday/stat?type=Daily&date=2026/12/30&response=json","https://openapi.twse.com.tw/v1/exchangeReport/TWTB4U","https://www.tpex.org.tw/openapi/v1/tpex_intraday_trading_statistics"):
    try:
        j=S.get(u,tries=2); print(u,'\n  ',type(j).__name__,len(json.dumps(j)))
        if isinstance(j,list): print('   ',len(j),json.dumps(j[:2],ensure_ascii=False))
        else:
            print('   ',{k:(v if not isinstance(v,(list,dict)) else '..') for k,v in j.items()})
            for t in (j.get('tables') or [j]): print('    T',t.get('title'),t.get('fields'),len(t.get('data') or []),(t.get('data') or [])[:2])
    except Exception as e: print(u,'ERR',e)
for iv,rg in (('5m','60d'),('1m','1d')):
    b=S.yahoo('2330.TW',iv,rg); d={}
    for x in b: d.setdefault(S.tw(x[0]).date(),[]).append(x)
    print(iv,len(b),len(d),[(str(k),len(v),str(S.tw(v[0][0]).time()),str(S.tw(v[-1][0]).time())) for k,v in list(d.items())[-3:]],b[-3:])
