// 戰情室・部位計算與盤勢燈號（面板、當沖頁共用）
// ------------------------------------------------------------
// 總資金和每筆風險只存在「這台裝置的瀏覽器」（localStorage），不會上傳、也不會出現在公開網頁的程式碼裡。
// 推播（Telegram）的張數由 Cloudflare Worker 的 CAPITAL 機密變數另外計算，兩邊互不影響。
//
// 三本帳的預設每筆風險（佔總資金）：波段 0.5%（高報酬版先小量，累積 30 筆再考慮 1%；波段帳頁另存在 swingRisk）、隔日沖 0.25%（剛上線，先小量）、當沖 0.3%。
// 張數公式：股數 = 總資金 × 每筆風險 × 盤勢倍數 ÷（進場價 − 停損價），
//          而且單筆金額不超過總資金的 maxPos%（預設 25%）。
(function (root) {
  const KEY = 'ttRisk';
  const DEF = { capital: 0, swing: 0.5, overnight: 0.25, day: 0.3, maxPos: 25 };   // 隔日沖先小量：0.25%
  const BOOK = { swing: '波段', overnight: '隔日沖', day: '當沖' };

  function getCfg() {
    let c = {};
    try { c = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { c = {}; }
    return Object.assign({}, DEF, c);
  }
  function setCfg(c) { localStorage.setItem(KEY, JSON.stringify(Object.assign(getCfg(), c))); }

  // 盤勢燈號：看加權指數「日線 Target Trend」和「季線（60 日均線）」
  //   🟢 綠燈：日線多＋站上季線 → 新倉正常風險（倍數 1）
  //   🟡 黃燈：兩個條件只符合一個 → 新倉風險減半（倍數 0.5）
  //   🔴 紅燈：日線空＋跌破季線 → 不開新倉，只處理持股（倍數 0）
  function regime(trend, close, ma60) {
    if (!trend || close == null || ma60 == null) return { color: 'na', icon: '⚪', label: '資料不足', mult: 0.5, text: '盤勢資料不足，先保守處理：新倉風險減半' };
    const above = close >= ma60;
    if (trend === 1 && above) return { color: 'green', icon: '🟢', label: '綠燈', mult: 1, text: '大盤日線多、站上季線：新倉正常風險' };
    if (trend === -1 && !above) return { color: 'red', icon: '🔴', label: '紅燈', mult: 0, text: '大盤日線空、跌破季線：不開新倉，只處理持股' };
    return { color: 'yellow', icon: '🟡', label: '黃燈', mult: 0.5, text: `大盤${trend === 1 ? '日線多但跌破季線' : '日線空但還在季線上'}：新倉風險減半` };
  }
  function ma(bars, n) {
    if (!bars || bars.length < n) return null;
    let s = 0;
    for (let i = bars.length - n; i < bars.length; i++) s += bars[i].c;
    return s / n;
  }

  // 追價上限：進場後「到 T1 的空間」至少要是「到停損的 1.5 倍」
  // （往下取到跳動單位，掛單價不會超過上限）
  function tick(p) { return p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5; }
  function maxEntry(t1, stop) { const v = (t1 + 1.5 * stop) / 2.5, t = tick(v); return Math.round(Math.floor(v / t + 1e-9) * t * 100) / 100; }

  // 算股數；沒設定總資金、或停損在進場價上方時回傳 null
  function size(entry, stop, book, mult) {
    const c = getCfg();
    const per = entry - stop;
    if (!c.capital || !(per > 0) || !(entry > 0)) return null;
    const m = mult == null ? 1 : mult;
    const riskAmt = c.capital * (c[book] || DEF[book]) / 100 * m;
    let shares = Math.floor(riskAmt / per);
    shares = Math.min(shares, Math.floor(c.capital * c.maxPos / 100 / entry));
    shares = Math.max(0, shares);
    return { shares, lots: Math.floor(shares / 1000), odd: shares % 1000, amount: shares * entry, riskAmt: shares * per, pctRisk: c[book] * m, book: BOOK[book] };
  }
  function fmtShares(z) {
    if (!z) return '';
    if (!z.shares) return '0 股（停損太遠或資金上限，放棄這筆）';
    const parts = [];
    if (z.lots) parts.push(`${z.lots} 張`);
    if (z.odd) parts.push(`${z.odd} 股零股`);
    return parts.join('＋');
  }
  function money(v) { return 'NT$' + Math.round(v).toLocaleString('en-US'); }
  function sizeText(z) {
    if (!z) return '';
    if (!z.shares) return fmtShares(z);
    return `<b>${fmtShares(z)}</b>（約 ${money(z.amount)}；停損約賠 ${money(z.riskAmt)}）`;
  }

  root.RISK = { getCfg, setCfg, regime, ma, maxEntry, size, fmtShares, sizeText, money, BOOK };
})(typeof window !== 'undefined' ? window : globalThis);
