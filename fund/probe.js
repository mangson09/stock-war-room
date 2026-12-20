// 探測：基本面資料來源（月營收、季報）在 GitHub Actions 上能不能抓、格式長怎樣
'use strict';
const fs = require('fs'), path = require('path');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const OUT = path.join(__dirname, 'output'); fs.mkdirSync(OUT, { recursive: true });
const md = [];
async function hit(name, url, body, json) {
  try {
    const opt = { headers: { ...UA }, signal: AbortSignal.timeout(40000) };
    if (body) { opt.method = 'POST'; opt.body = body; opt.headers['Content-Type'] = json ? 'application/json' : 'application/x-www-form-urlencoded'; }
    const r = await fetch(url, opt); const buf = Buffer.from(await r.arrayBuffer());
    let t = buf.toString('utf8'); if (/charset=big5/i.test(t.slice(0, 2000)) || (t.match(/\uFFFD/g) || []).length > 20) t = new TextDecoder('big5').decode(buf);
    const plain = t.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    md.push(`## ${name}`, `${url} ${body || ''}`, `HTTP ${r.status}, ${buf.length} bytes, tables=${(t.match(/<table/gi) || []).length}`, '```', plain.slice(0, 1500), '```', '');
  } catch (e) { md.push(`## ${name}`, url, 'ERR ' + e.message, ''); }
}
(async () => {
  const q = (t, y, s) => `encodeURIComponent=1&step=1&firstin=1&off=1&isQuery=Y&TYPEK=${t}&year=${y}&season=${s}`;
  for (const host of ['https://mopsov.twse.com.tw', 'https://mops.twse.com.tw']) {
    await hit('rev 113/1 sii _0 ' + host, `${host}/nas/t21/sii/t21sc03_113_1_0.html`);
    await hit('rev 94/1 sii ' + host, `${host}/nas/t21/sii/t21sc03_94_1.html`);
    await hit('rev 94/1 sii _0 ' + host, `${host}/nas/t21/sii/t21sc03_94_1_0.html`);
    await hit('rev 98/6 otc ' + host, `${host}/nas/t21/otc/t21sc03_98_6.html`);
    await hit('sb04 113Q1 sii ' + host, `${host}/mops/web/ajax_t163sb04`, q('sii', 113, '01'));
    await hit('sb05 113Q1 sii ' + host, `${host}/mops/web/ajax_t163sb05`, q('sii', 113, '01'));
    await hit('sb04 98Q2 sii ' + host, `${host}/mops/web/ajax_t163sb04`, q('sii', 98, '02'));
    await hit('t51sb02 98 sii ' + host, `${host}/mops/web/ajax_t51sb02`, 'encodeURIComponent=1&run=Y&step=1&TYPEK=sii&year=98&isnew=&firstin=1&off=1&ifrs=N');
  }
  await hit('new api t163sb04', 'https://mops.twse.com.tw/mops/api/t163sb04', JSON.stringify({ companyId: '', TYPEK: 'sii', year: '113', season: '1' }), true);
  await hit('finmind rev 2330', 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=2330&start_date=2004-01-01&end_date=2005-06-01');
  await hit('finmind fin 2330', 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&data_id=2330&start_date=2004-01-01&end_date=2006-01-01');
  await hit('finmind bs 2330', 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockBalanceSheet&data_id=2330&start_date=2004-01-01&end_date=2006-01-01');
  fs.writeFileSync(path.join(OUT, 'probe.md'), md.join('\n'));
  console.log(md.join('\n'));
})();
