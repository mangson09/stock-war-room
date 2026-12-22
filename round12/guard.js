/* 市場清單完整度檢查（隔離測試版，尚未接到正式掃描）
 * 分母用「來源回傳的全部普通股列數」近 N 個正常交易日中位數，上市、上櫃分開算。
 * 不用「有量 ≥300 張的檔數」：那個數字每天自然變動，會誤報。
 */
'use strict';
const med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; };
// src: { tse:{ok, date, rows, err}, otc:{...} }；base: { tse:[近日列數], otc:[...] }
function check(src, base, today) {
  const M = { tse: '上市', otc: '上櫃' }, notes = [], out = { level: '正常', buyOk: true, retry: false, pct: {}, notes };
  const worse = (l) => { const o = ['正常', '警告', '停止買進']; if (o.indexOf(l) > o.indexOf(out.level)) out.level = l; };
  for (const k of ['tse', 'otc']) {
    const s = src[k] || { ok: false, err: '沒有回應' };
    if (!s.ok) { worse('停止買進'); out.retry = true; notes.push(`${M[k]}清單抓取失敗（${s.err || '不明'}）`); continue; }
    if (s.date !== today) { worse('停止買進'); out.retry = true; notes.push(`${M[k]}清單過期：資料日 ${s.date}，應為 ${today}`); continue; }
    const b = med(base[k] || []); if (!b) { worse('停止買進'); notes.push(`${M[k]}沒有正常日的筆數可比較`); continue; }
    const p = s.rows / b; out.pct[k] = p;
    if (p < 0.90) { worse('停止買進'); out.retry = true; notes.push(`${M[k]}只有正常筆數的 ${(p * 100).toFixed(1)}%`); }
    else if (p < 0.95) { worse('警告'); out.retry = true; notes.push(`${M[k]}只有正常筆數的 ${(p * 100).toFixed(1)}%，重試一次`); }
  }
  out.buyOk = out.level !== '停止買進';
  return out;
}
// 重試：fetcher(第幾次) → src
async function checkWithRetry(fetcher, base, today, max = 3) { let r; for (let k = 1; k <= max; k++) { r = check(await fetcher(k), base, today); r.tries = k; if (!r.retry) return r; } return r; }
// 通知文字：名單不可用時絕不說「沒有符合的股票」；持倉停損照常，行情缺的另外報
function message(g, cands, pos) {
  const L = [];
  if (!g.buyOk) L.push('⚠ 今天的買進名單不可用：' + g.notes.join('；') + '。今天先不要新買。');
  else { if (g.level === '警告') L.push('⚠ 資料不完整：' + g.notes.join('；')); L.push(cands.length ? `符合 ${cands.length} 檔` : '沒有符合條件的股票（清單完整）'); }
  for (const p of pos || []) L.push(p.price == null ? `⚠ ${p.code} 行情缺失，停損無法判斷，請自己看盤` : p.price < p.stop ? `🔴 ${p.code} 跌破停損線` : `${p.code} 停損正常`);
  return L;
}
module.exports = { check, checkWithRetry, message };
if (require.main === module) (async () => {
  const D = '2026-12-21', base = { tse: [1000, 1000, 1000], otc: [800, 800, 800] }, ok = n => ({ ok: true, date: D, rows: n });
  const T = [], t = (n, e, a) => T.push([n, JSON.stringify(e), JSON.stringify(a), JSON.stringify(e) === JSON.stringify(a) ? '通過' : '失敗']);
  const lv = (a, b) => { const g = check({ tse: a, otc: b }, base, D); return [g.level, g.buyOk]; };
  t('兩市場完整', ['正常', true], lv(ok(1000), ok(800)));
  t('剛好 95%', ['正常', true], lv(ok(950), ok(760)));
  t('94.9%：警告並重試', ['警告', true], lv(ok(949), ok(800)));
  t('剛好 90%：警告', ['警告', true], lv(ok(1000), ok(720)));
  t('89.9%：停止買進', ['停止買進', false], lv(ok(899), ok(800)));
  t('上櫃整個失敗（12/22 的 HTTP 502）', ['停止買進', false], lv(ok(1000), { ok: false, err: 'HTTP 502' }));
  t('上市整個失敗', ['停止買進', false], lv({ ok: false, err: '逾時' }, ok(800)));
  t('筆數完整但資料過期', ['停止買進', false], lv({ ok: true, date: '2026-12-18', rows: 1000 }, ok(800)));
  t('合計超過 90% 但上櫃只剩 80%：仍要停', ['停止買進', false], lv(ok(1000), ok(640)));
  const rec = await checkWithRetry(k => ({ tse: ok(1000), otc: k < 3 ? { ok: false, err: 'HTTP 502' } : ok(800) }), base, D);
  t('前兩次失敗、第三次恢復', ['正常', 3], [rec.level, rec.tries]);
  const bad = check({ tse: ok(1000), otc: { ok: false, err: 'HTTP 502' } }, base, D), m = message(bad, [], [{ code: 'X', price: 90, stop: 95 }, { code: 'Y', price: null, stop: 10 }]);
  t('名單不可用時不說「沒有符合」', false, m.join().includes('沒有符合'));
  t('名單不可用時，持倉停損照常提醒', true, m.some(x => x.includes('X 跌破停損線')));
  t('持股行情缺失另外報', true, m.some(x => x.includes('Y 行情缺失')));
  t('清單完整且 0 檔，才說沒有符合', true, message(check({ tse: ok(1000), otc: ok(800) }, base, D), [], []).join().includes('沒有符合'));
  // 自然波動：786/820/854 都是資料完整的日子
  t('「有量檔數」當分母會誤報（786 ÷ 中位數 854 → 警告）', '警告', check({ tse: ok(786), otc: ok(800) }, { tse: [854, 854, 820], otc: [800] }, D).level);
  T.forEach(x => console.log(x[3], x[0], x[3] === '失敗' ? x[1] + ' / ' + x[2] : ''));
  const fs = require('fs'), path = require('path'); fs.mkdirSync(path.join(__dirname, 'output'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'output', '市場清單檢查測試.csv'), '\ufeff案例,預期,實際,結果\n' + T.map(r => r.map(v => '"' + v.replace(/"/g, '""') + '"').join(',')).join('\n') + '\n');
  if (T.some(x => x[3] === '失敗')) process.exit(1);
})();
