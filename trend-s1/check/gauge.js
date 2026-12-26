/*
 * 改壞測試怎麼判定（mutate.js 用）。規則只有一份，test-zh.js 直接驗它。
 * 一支測試的執行結果 → read()：退出碼、有沒有跑到最後的摘要、錯誤幾項、中斷幾項、哪些編號的斷言失敗。
 * 對照（沒改的副本）→ 每一支都要：正常結束、退出 0、有摘要、至少一項、零錯誤、零中斷、摘要前後一致。差一樣，整組無效，一處都不跑。
 * 改壞的副本 → 要有一支「跑完」的測試、以非零退出、列得出是哪一項斷言失敗，才算抓到。只有中斷、沒跑完、退出碼不對，都不算；中斷另外列。
 */
'use strict';
// 矩陣只說明有沒有測到，不是行為的斷言；V5-11 是量測
const NOT = ['矩陣', 'V5-11'];
const read = (file, r) => {
  // 摘要要自己占一整行。程式當掉時 Node 會把出錯那行原始碼印出來，裡面的字樣不能當成摘要
  const LINE = /^[^：'"`]{1,30}：(\d+) 項，錯誤 (\d+) 項(?:，測具中斷 (\d+) 項)?$/, l = r.out.split('\n'), sum = l.map(x => x.match(LINE)).filter(Boolean).pop(), ids = l.map(x => (x.match(/^✗ 錯誤　(\S+)　/) || [])[1]).filter(Boolean), cuts = l.filter(x => /^(！ )?測具中斷(　|：)/.test(x)).length;
  return { file, code: r.c, signal: r.signal || null, done: !!sum, n: sum ? +sum[1] : 0, errors: sum ? +sum[2] : null, cuts: Math.max(cuts, sum && sum[3] ? +sum[3] : 0), ids, skip: (r.out.match(/^快速組：.*$/m) || [''])[0], fault: r.fault || '' };
};
const unclean = t => [t.fault && `開不起來：${t.fault}`, t.signal && `被 ${t.signal} 中止`, t.code !== 0 && `退出碼 ${t.code}`, !t.done && '沒有跑到摘要', t.done && !t.n && '一項都沒測', t.errors > 0 && `錯誤 ${t.errors} 項`, t.ids.length > 0 && `斷言失敗：${[...new Set(t.ids)].join('、')}`, t.cuts > 0 && `測具中斷 ${t.cuts} 項`].filter(Boolean);
const hits = (t, off) => (t.done && !t.signal && t.code === 1 && t.errors > 0 ? [...new Set(t.ids)].filter(x => !NOT.includes(x) && !(off || []).includes(x)) : []);
const cut = t => t.cuts > 0 || !t.done || !!t.signal || !!t.fault;
const tell = (t, off) => { const h = hits(t, off); return `${t.file}（退出 ${t.signal || t.code}，${t.done ? '跑完' : '沒跑完'}${t.cuts ? `，中斷 ${t.cuts} 項` : ''}）${h.length ? `抓到 ${h.join('、')}` : '沒有抓到'}`; };

/*
 * 一組：先跑對照，再跑每一處。one(改法) 回傳 { name, tests: [read 的結果], miss?, book? }
 * book：改壞以後發布端的帳產生不出來的原因。這時副本裡還是舊帳，跟帳有關的斷言（BOOKISH）一定會失敗，不能當證據
 */
const BOOKISH = ['ZD6', 'ZF6', 'ZFP', 'Z6'];
async function group(title, names, one, lanes, log) {
  const n = names.length, clean = await one(null), bad = clean.tests.length ? clean.tests.map(t => [t, unclean(t)]).filter(([, w]) => w.length) : [[{ file: '（沒有任何測試）' }, ['沒有對照']]];
  clean.tests.forEach(t => log(`${title}對照　${t.file}　退出 ${t.signal || t.code}　${t.n} 項、錯誤 ${t.errors == null ? '—' : t.errors}、中斷 ${t.cuts}${t.skip ? `　${t.skip}` : ''}`));
  if (bad.length) { bad.forEach(([t, w]) => log(`✗　${title}對照沒過　${t.file}：${w.join('；')}`)); log(`${title}：對照沒過，這一組無效，${n} 處都沒有跑`); return { valid: false, n, caught: 0, mixed: 0, missed: 0, idle: n, list: [] }; }
  log(`${title}：對照 ${clean.tests.length} 支都退出 0、零錯誤、零中斷，開始改壞 ${n} 處`); const q = names.slice(), list = []; await Promise.all(Array.from({ length: lanes }, async () => { while (q.length) list.push(await one(q.shift())); }));
  list.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(o => {
    const off = o.book ? BOOKISH : [], by = (o.tests || []).filter(t => hits(t, off).length), broke = (o.tests || []).filter(cut); o.hit = !o.miss && by.length > 0; o.mixed = o.hit && broke.length > 0;
    log(`${o.hit ? '✓' : '✗'}　${o.name}　→ ${o.miss ? '找不到要改的地方' : by.length ? by.map(t => tell(t, off)).join('；') : broke.length ? '只有中斷，不算抓到' : '沒有測試抓到'}${broke.length ? `　｜中斷：${broke.map(t => tell(t, off)).join('；')}` : ''}${o.book ? `　｜發布帳重建失敗：${o.book}（跟帳有關的斷言不採用）` : ''}`);
  });
  const c = list.filter(o => o.hit).length; return { valid: true, n, caught: c, mixed: list.filter(o => o.mixed).length, missed: n - c, idle: 0, list };
}
module.exports = { read, unclean, hits, cut, group, BOOKISH };
