'use strict';
// 一次性：測試各資料來源在 GitHub 主機上能不能抓、格式長怎樣
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function show(name, url, opt = {}) {
  try {
    const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) } });
    const t = await r.text();
    console.log(`\n### ${name} HTTP ${r.status} len ${t.length}\n${t.slice(0, 1500)}`);
    try { const j = JSON.parse(t); console.log('KEYS', Object.keys(j)); if (j.tables) j.tables.forEach((x, i) => console.log('T', i, x.title, JSON.stringify(x.fields), JSON.stringify((x.data || []).slice(0, 3)))); } catch (e) {}
  } catch (e) { console.log(`\n### ${name} ERR ${e.message}`); }
  await sleep(2500);
}
(async () => {
  const d = '20251217';
  await show('twse margin MS', `https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${d}&selectType=MS&response=json`);
  await show('twse margin ALL', `https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${d}&selectType=ALL&response=json`);
  await show('twse MI_INDEX MS', `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${d}&type=MS&response=json`);
  await show('twse MI_INDEX ALLBUT0999', `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${d}&type=ALLBUT0999&response=json`);
  await show('twse FMTQIK', `https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=20251201&response=json`);
  await show('twse BFI82U', `https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${d}&response=json`);
  await show('tpex margin new', `https://www.tpex.org.tw/www/zh-tw/margin/balance?date=2025/12/17&response=json`);
  await show('tpex margin old', `https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&d=114/12/17&o=json`);
  await show('tpex quotes new', `https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=2025/12/17&type=EW&response=json`);
  await show('tpex quotes old', `https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&d=114/12/17&se=EW&o=json`);
  await show('tpex index', `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex?date=2025/12/01&response=json`);
  await show('taifex fut csv', 'https://www.taifex.com.tw/cht/3/futContractsDateDown', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'queryStartDate=2025%2F12%2F01&queryEndDate=2025%2F12%2F17&commodityId=TXF' });
  await show('taifex openapi', 'https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate');
  for (const s of ['DX-Y.NYB', 'TWD=X', '^TNX', '^SOX', 'TSM', 'UMC', '^TWII', 'XLU'])
    await show('yahoo ' + s, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=5d`);
})();
