/* 只測試哪些公開資料拿得到，不做任何回測 */
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'};
const sl=ms=>new Promise(r=>setTimeout(r,ms));
async function g(n,u,o={}){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(40000),...o});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{};console.log('\n###',n,r.status,'len',t.length);if(j){const tb=j.tables?j.tables.map(x=>[x.title,(x.data||[]).length,x.fields,(x.data||[])[0],(x.data||[]).slice(-1)[0]]):null;console.log(JSON.stringify(tb||(j.data&&Array.isArray(j.data)?{stat:j.stat,msg:j.msg,title:j.title,f:j.fields,n:j.data.length,a:j.data.slice(0,2),z:j.data.slice(-2)}:j)).slice(0,1800))}else console.log(t.slice(0,300).replace(/\s+/g,' '));}catch(e){console.log('\n###',n,'ERR',e.message)}await sl(3500)}
(async()=>{
const F='https://api.finmindtrade.com/api/v4/data?dataset=';
await g('fm delist',F+'TaiwanStockDelisting');
for(const c of ['2311','2448','5264','1606','2381'])await g('fm px '+c,F+`TaiwanStockPrice&data_id=${c}&start_date=2003-01-01&end_date=2026-12-21`);
await g('fm divres 2311',F+'TaiwanStockDividendResult&data_id=2311&start_date=2003-01-01');
await g('fm capred',F+'TaiwanStockCapitalReductionReferencePrice&data_id=2448&start_date=2003-01-01');
await g('fm info',F+'TaiwanStockInfo');
for(const y of ['2311.TW','2448.TW','5264.TW','3474.TW'])await g('yf '+y,`https://query1.finance.yahoo.com/v8/finance/chart/${y}?interval=1mo&period1=0&period2=1790000000`);
for(const d of ['20040211','20050103','20081013'])await g('twse MI '+d,`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${d}&type=ALLBUT0999&response=json`);
for(const d of ['2005/01/03','2007/01/02','2007/07/02','2015/01/05'])await g('tpex q '+d,`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(d)}&response=json`);
for(const d of ['2005/01/03','2007/07/02'])await g('tpex otc '+d,`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${encodeURIComponent(d)}&type=EW&response=json`);
await g('twse 49U','https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20050101&endDate=20051231&response=json');
await g('twse AUU','https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?startDate=20050101&endDate=20261221&response=json');
await g('twse susp','https://www.twse.com.tw/rwd/zh/company/suspendListing?response=json');
await g('twse susp csv','https://www.twse.com.tw/company/suspendListingCsvAndHtml?type=html&lang=zh');
await g('tpex exd','https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=2010%2F01%2F01&endDate=2010%2F12%2F31&response=json');
await g('tpex exd05','https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=2005%2F01%2F01&endDate=2008%2F12%2F31&response=json');
await g('tpex red','https://www.tpex.org.tw/www/zh-tw/bulletin/revivt?startDate=2005%2F01%2F01&endDate=2026%2F12%2F21&response=json');
await g('tpex delist','https://www.tpex.org.tw/www/zh-tw/company/deListed?response=json');
})();
