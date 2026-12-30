'use strict';
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const T=d=>`https://www.twse.com.tw/rwd/zh/${d}&response=json`,P=d=>`https://www.tpex.org.tw/www/zh-tw/${d}&response=json`,F=d=>`https://api.finmindtrade.com/api/v4/data?dataset=${d}`;
const L=[T('fund/TWT54U?date=20140603&selectType=ALLBUT0999'),T('fund/TWT54U?date=20100603&selectType=ALLBUT0999'),T('fund/TWT47U?date=20140603&selectType=ALLBUT0999'),T('fund/T86?date=20140603&selectType=ALLBUT0999'),T('fund/TWT44U?date=20100603'),T('fund/TWT38U?date=20100603'),T('fund/MI_QFIIS?date=20060310&selectType=ALLBUT0999'),T('fund/MI_QFIIS?date=20160310&selectType=ALLBUT0999'),
T('marginTrading/MI_MARGN?date=20060310&selectType=ALL'),T('marginTrading/MI_MARGN?date=20160310&selectType=ALL'),
P('insti/dailyTrade?type=Weekly&sect=AL&date=2014%2F06%2F03'),P('insti/dailyTrade?type=Monthly&sect=AL&date=2014%2F06%2F01'),P('insti/dailyTrade?type=Daily&sect=AL&date=2014%2F06%2F03'),P('insti/dailyTrade?type=Weekly&sect=AL&date=2008%2F06%2F03'),P('insti/dailyTrade?type=Weekly&sect=AL&date=2024%2F06%2F03'),P('insti/qfii?date=2014%2F06%2F03'),P('insti/qfii?date=2008%2F06%2F03'),P('margin/balance?date=2008%2F06%2F03'),P('margin/balance?date=2014%2F06%2F03'),
F('TaiwanStockTotalInstitutionalInvestors&start_date=2004-01-01'),F('TaiwanStockTotalMarginPurchaseShortSale&start_date=2001-01-01'),F('TaiwanFuturesInstitutionalInvestors&data_id=TX&start_date=2018-01-01'),F('TaiwanStockHoldingSharesPer&data_id=2330&start_date=2014-01-01')];
(async()=>{for(const u of L){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(60000)});const x=await r.text();let j;try{j=JSON.parse(x)}catch{}
 const one=(f,d)=>`欄 ${JSON.stringify(f||[]).slice(0,700)} | 列 ${(d||[]).length} | ${JSON.stringify((d||[])[0]||'').slice(0,400)}`;
 console.log('##',r.status,u,'\n',j?[j.stat,j.title,j.date,j.msg].join(' / '):x.slice(0,150),'\n',j?(j.tables?j.tables.map(t=>t.title+' '+t.date+' '+t.subtitle+' '+one(t.fields,t.data)).join('\n '):one(j.fields,j.data)):'');}catch(e){console.log('##',u,e.message)}await sleep(3500)}})();
