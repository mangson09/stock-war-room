// 把 results.json 整理成簡單的表格（給人看的）
'use strict';
const pct = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
const num = v => v == null ? '—' : v === Infinity ? '∞' : v.toFixed(2);
const d = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const row = (name, s) => `| ${name} | ${s.n} | ${pct(s.winRate)} | ${pct(s.avgWin)} | ${pct(s.avgLoss)} | ${pct(s.expectancy)} | ${num(s.profitFactor)} | ${pct(s.maxDrawdown)} | ${pct(s.worst)} | ${s.avgDays == null ? '—' : s.avgDays.toFixed(1)} |`;
const head = '| 項目 | 交易數 | 勝率 | 平均賺 | 平均賠 | 每筆平均 | 獲利因子 | 最大回撤(各股中位數) | 最慘一筆 | 平均持有天數 |\n|---|---|---|---|---|---|---|---|---|---|';
module.exports = out => {
  const ok = out.stocks.filter(s => !s.error);
  let md = `# Target Trend 回測摘要（自動產生 ${out.generated}）\n\n`;
  md += `成功 ${ok.length} 檔，失敗：${out.stocks.filter(s => s.error).map(s => `${s.code}(${s.error})`).join('、') || '無'}\n\n`;
  md += `## 1 小時＋日線（約 2 年）\n\n${head}\n`;
  for (const [k, v] of Object.entries(out.variants)) {
    md += row(`${k} 全部｜${v.label}`, out.summary.hourly[k].all) + '\n';
    md += row(`${k} 只看持股 7 檔`, out.summary.hourly[k].hold) + '\n';
  }
  md += `\n## 只看日線（約 10 年）\n\n${head}\n`;
  for (const [k, v] of Object.entries(out.dailyVariants)) {
    md += row(`${v.label} 全部`, out.summary.daily[k].all) + '\n' + row(`同上 持股 7 檔`, out.summary.daily[k].hold) + '\n';
  }
  for (const k of [...Object.keys(out.variants)]) {
    md += `\n## 各股：1 小時策略 ${k}\n\n| 股票 | 期間 | 交易數 | 勝率 | 每筆平均 | 獲利因子 | 累積報酬 | 最大回撤 | 同期買進持有 | 目前持有中 |\n|---|---|---|---|---|---|---|---|---|---|\n`;
    ok.forEach(s => { const h = s.hourly[k], st = h.stats;
      md += `| ${s.code} ${s.name}${s.hold ? ' ★' : ''} | ${d(h.from)}~${d(h.to)} | ${st.n} | ${pct(st.winRate)} | ${pct(st.expectancy)} | ${num(st.profitFactor)} | ${pct(st.totalCompound)} | ${pct(st.maxDrawdown)} | ${pct(s.bhHourlyPeriod)} | ${h.open ? pct(h.open.ret) : ''} |\n`; });
  }
  for (const k of Object.keys(out.dailyVariants).filter(k => k !== 'plain')) {
    md += `\n## 各股：只看日線 ${k}\n\n| 股票 | 期間 | 交易數 | 勝率 | 每筆平均 | 獲利因子 | 累積報酬 | 最大回撤 | 同期買進持有 | 目前持有中 |\n|---|---|---|---|---|---|---|---|---|---|\n`;
    ok.forEach(s => { const h = s.daily[k], st = h.stats;
      md += `| ${s.code} ${s.name}${s.hold ? ' ★' : ''} | ${d(h.from)}~${d(h.to)} | ${st.n} | ${pct(st.winRate)} | ${pct(st.expectancy)} | ${num(st.profitFactor)} | ${pct(st.totalCompound)} | ${pct(st.maxDrawdown)} | ${pct(s.bhDailyPeriod)} | ${h.open ? pct(h.open.ret) : ''} |\n`; });
  }
  md += `\n## 各股：只看日線\n\n| 股票 | 期間 | 交易數 | 勝率 | 每筆平均 | 獲利因子 | 累積報酬 | 最大回撤 | 同期買進持有 | 目前持有中 |\n|---|---|---|---|---|---|---|---|---|---|\n`;
  ok.forEach(s => { const h = s.daily.plain, st = h.stats;
    md += `| ${s.code} ${s.name}${s.hold ? ' ★' : ''} | ${d(h.from)}~${d(h.to)} | ${st.n} | ${pct(st.winRate)} | ${pct(st.expectancy)} | ${num(st.profitFactor)} | ${pct(st.totalCompound)} | ${pct(st.maxDrawdown)} | ${pct(s.bhDailyPeriod)} | ${h.open ? pct(h.open.ret) : ''} |\n`; });
  return md;
};
