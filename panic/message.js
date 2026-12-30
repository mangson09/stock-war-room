/* 恐慌反彈買點：通知文字（純文字，Telegram 直接可用）。勝率和報告的「隔天開盤買」相同，賠的部分用 replay.js 同一批 90 次算出（報告寫的四次半是當天收盤買），改規則才需要改 */
'use strict';
const { RULE } = require('./rules.js');
// 台股升降單位
const tick = p => p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5;
const px = p => String(+p.toFixed(2)).replace(/\B(?=(\d{3})+(?!\d)(?=[^.]*$|\.))/g, (m, _, i, s) => s.includes('.') && i > s.indexOf('.') ? '' : ',');
const up = p => { const t = tick(p); return +(Math.ceil(p / t - 1e-6) * t).toFixed(2); };
const down = p => { const t = tick(p); return +(Math.floor(p / t + 1e-6) * t).toFixed(2); };
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const HIST = '歷史成績（2015–2026，共 90 次，隔天開盤買）：100 次約 93 次賺，扣成本後平均每筆賺 3.4%。\n賠的 6 次平均賠約 16%，賠一次大約要賺三次半才補得回來。今年 9 次就賠了 3 次。';
const NOTE = '以上是歷史統計，僅供參考，不是投資建議，最終決策由你自己負責。';
const MAX = 10;      // 一則最多列幾檔（跟規則的「最多 10 檔」一樣）

function plan(g) { return { target: up(g.close * (1 + RULE.target / 100)), stop: down(g.close * (1 - RULE.stop / 100)) }; }

// L：今天四個條件到齊的股票，{ code, name, day 恐慌日, buyDay 今天, close, high, mkt, drop, volX, rsi }，成交金額大的排前面
function message(L) {
  if (!L.length) return null;
  const show = L.slice(0, MAX), many = L.length > 1;
  const one = (g, k) => {
    const p = plan(g);
    return [
      `${many ? `${k + 1}. ` : ''}【${g.name} ${g.code}】${md(g.buyDay)} 收盤 ${px(g.close)} 元`,
      '為什麼符合：',
      `✅ 大盤夠慘：${md(g.day)} 加權指數比近 60 個交易日最高點低 ${Math.floor(-g.mkt)}%（要 ${RULE.mktDrop}% 以上）`,
      `✅ 個股夠慘：大跌前就已經比最高點低 ${Math.floor(-g.drop)}%（要 ${RULE.stockDrop}% 以上）`,
      `✅ 爆量重挫：${md(g.day)} 成交量是平常的 ${(Math.floor(g.volX * 10) / 10).toFixed(1)} 倍（要 ${RULE.volX} 倍以上），而且兩天內跌得很急`,
      `✅ 轉強：今天收盤 ${px(g.close)}，站上 ${md(g.day)} 最高價 ${px(g.high)}`,
      `用今天收盤價估算：+5% 停利約 ${px(p.target)}，停損是收盤低於 ${px(p.stop)}`,
    ].join('\n');
  };
  return [
    `🔔 恐慌反彈觀察提醒：今天有 ${L.length} 檔四個條件都到齊`,
    '⚠️ 這是觀察提醒，不是叫你買。你目前的決定是「暫時不加新的」。',
    ...show.map(one),
    L.length > MAX ? `另外還有 ${L.length - MAX} 檔也符合：${L.slice(MAX).map(g => `${g.name} ${g.code}`).join('、')}` : '',
    [
      '如果要照規則做：',
      '1. 買：下一個交易日開盤買（收盤後才算得出來，今天已經來不及）',
      '2. 停利：買到後馬上掛「你的買價 × 1.05」，全部賣',
      '3. 停損：收盤低於「你的買價 × 0.8」，隔天開盤全部賣',
      `4. 時間：抱滿 ${RULE.maxDays} 個交易日還沒到，收盤賣`,
      `5. 資金：一檔最多用總資金的 ${RULE.capPct}%，不攤平，最多同時 ${RULE.slots} 檔`,
    ].join('\n'),
    HIST, NOTE,
  ].filter(Boolean).join('\n\n');
}
module.exports = { message, plan, px, up, down };
