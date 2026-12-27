const fs = require('fs'), O = __dirname + '/out/'; fs.mkdirSync(O, { recursive: true });
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', Accept: 'application/json,*/*' };
const Y = c => `https://query1.finance.yahoo.com/v8/finance/chart/${c}?interval=1d&range=2y&includePrePost=false&events=div%2Csplit`;
// 大家都認得的大型股，加幾檔有配股、減資的特殊情形。不是任何個人名單
const codes = ['2330.TW', '2317.TW', '2454.TW', '2881.TW', '2891.TW', '0050.TW', '1519.TW', '1414.TW', '2412.TW', '6488.TWO', '5347.TWO', '8069.TWO', '3105.TWO'];
const T = 'https://openapi.twse.com.tw/v1/exchangeReport/', P = 'https://www.tpex.org.tw/openapi/v1/', W = 'https://www.twse.com.tw/rwd/zh/', X = 'https://www.tpex.org.tw/www/zh-tw/bulletin/';
const jobs = { twse: T + 'STOCK_DAY_ALL', tpex: P + 'tpex_mainboard_daily_close_quotes', twse_ahead: T + 'TWT48U_ALL', tpex_ahead: P + 'tpex_exright_prepost', tpex_swagger: 'https://www.tpex.org.tw/openapi/swagger.json',
  twse_ex: W + 'exRight/TWT49U?startDate=20261215&endDate=20261227&response=json', twse_red: W + 'reducation/TWTAUU?startDate=20261215&endDate=20261227&response=json',
  tpex_ex: X + 'exDailyQ?startDate=2026/12/15&endDate=2026/12/27&response=json', tpex_red: X + 'revivt?startDate=2026/12/15&endDate=2026/12/27&response=json' };
codes.forEach(c => { jobs['y_' + c] = Y(c); });
(async () => {
  const log = {};
  for (const [k, u] of Object.entries(jobs)) {
    const t = Date.now();
    try {
      const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(60000) }), s = await r.text(); let j = null; try { j = JSON.parse(s); } catch (e) { /* 記在 log */ }
      log[k] = { http: r.status, bytes: s.length, ms: Date.now() - t, json: !!j, n: Array.isArray(j) ? j.length : undefined };
      if (!j) { log[k].head = s.slice(0, 200); continue; }
      if (k === 'tpex_swagger') j = Object.entries(j.paths || {}).filter(([p]) => /exright|daily_close/i.test(p)).map(([p, v]) => [p, v.get && v.get.summary]);
      if (k === 'tpex') j = j.filter(x => /^([1-9]\d{3}|00\d{2,4}[A-Z]?)$/.test(x.SecuritiesCompanyCode));
      fs.writeFileSync(O + k + '.json', JSON.stringify(j));
    } catch (e) { log[k] = { error: String(e).slice(0, 200), ms: Date.now() - t }; }
  }
  fs.writeFileSync(O + 'log.json', JSON.stringify(log, null, 1)); console.log(log);
})();
