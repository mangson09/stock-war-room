// 大盤成交值：今天盤中（公開看盤頁）與前幾天同一時間的累計
const fs = require('fs');
const get = async u => { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) }); const t = await r.text(); try { return JSON.parse(t); } catch { return { status: r.status, head: t.slice(0, 200) }; } } catch (e) { return { err: String(e) }; } };
(async () => {
  const o = { at: new Date().toISOString() };
  o.live = await get('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw|otc_o00.tw|otc_3293.tw|tse_2395.tw|tse_1477.tw&json=1&delay=0');
  o.month = await get('https://www.twse.com.tw/exchangeReport/FMTQIK?response=json&date=20261230');
  o.m5 = {};
  for (const d of ['20261222', '20261223', '20261224', '20261228', '20261229', '20261230']) { o.m5[d] = await get('https://www.twse.com.tw/exchangeReport/MI_5MINS?response=json&date=' + d); await new Promise(r => setTimeout(r, 3000)); }
  fs.writeFileSync(process.argv[2], JSON.stringify(o));
})();
// 12/30 收盤後
