/*
 * 改壞測試怎麼判定（mutate.js、suite.js 用）。規則只有一份，test-zh.js、test-zj.js 直接驗它。
 * SUITES：每一支測試應該是什麼標題、幾項、摘要有沒有「測具中斷」欄。改了測試的項數，這裡要跟著改。
 * 一支測試一律用 --all 跑，逐條印出每一項。read() 把逐條的結果跟摘要對：摘要只能有一個、在最後一行、標題和項數都對、錯誤和中斷跟逐條數得一樣，才算「完整」。
 * 每一項還要對身分（30zl）：roster.js 是固定名單，寫著每一支該有哪些檢查、照什麼順序。少一條、多一條、重複、順序不同、名單上沒有的（不管它說通過還是失敗），都不算完整，也不算抓到。
 * 對照（沒改的副本）→ 每一支都要：正常結束、退出 0、完整、零錯誤、零中斷，而且應到的每一支都到。差一樣，整組無效，一處都不跑。
 * 改壞的副本 → 要有一支完整、零中斷、退出 1、列得出是哪一項斷言失敗的測試，才算抓到。有斷言但同一支有中斷或沒跑滿，另外列成「有斷言、不完整」，不算抓到。
 */
'use strict';
const ROSTER = require('./roster.js');
const SUITES = {
  'test-zf.js': ['ZF 補充（30zf）', 52, true], 'test-zd.js': ['ZD 補充（30zd）', 53, true], 'test-zb.js': ['ZB 補充（30zb）', 54, true], 'test-z.js': ['Z 補充（30z）', 73, true], 'test-x.js': ['X 補充', 70, false],
  'test-s1.js': ['S1', 143, false, '完整組：矩陣 65 列有測，沒有跳過'], 'test-s1.js --quick': ['S1', 141, false, '快速組：矩陣 64 列有測，跳過 1 列（V5-11，重負載的量測）。不能當成完整驗收'],
  'test-zh.js': ['ZH 補充（30zh）', 32, true], 'test-zj.js': ['ZJ 補充（30zj）', 32, true], 'test-zl.js': ['ZL 補充（30zl）', 28, true], 'test-zn.js': ['ZN 補充（30zn）', 69, true], 'test-zp.js': ['ZP 補充（30zp）', 116, true], 'test-zr.js': ['ZR 補充（30zr）', 133, true], 'test-zt.js': ['ZT 補充（30zt）', 128, true], 'test-zv.js': ['ZV 補充（30zv）', 161, true], 'test-min.js ZFS': ['單獨核對 ZFS', 3, true], 'test-min.js ZD5A': ['單獨核對 ZD5A', 3, true], 'test-min.js ZD5B': ['單獨核對 ZD5B', 3, true], 'test-page.js': ['頁面入口', 65, false],
};
// 改壞測試的兩組各要跑哪些
const CORE = ['test-zf.js', 'test-zd.js', 'test-zb.js', 'test-z.js', 'test-x.js', 'test-s1.js --quick', 'test-zh.js', 'test-zj.js', 'test-zl.js', 'test-zn.js', 'test-zp.js', 'test-zr.js', 'test-zt.js', 'test-zv.js', 'test-min.js ZFS', 'test-min.js ZD5A', 'test-min.js ZD5B'], PAGE = ['test-page.js'];
// 矩陣只說明有沒有測到，不是行為的斷言；V5-11 是量測
const NOT = ['矩陣', 'V5-11'];
// 一條一項：狀態、編號、文字。文字後面「　→ 」接的是細節，不算身分
const ITEM = /^(✓|✗ 錯誤|！ 測具中斷)　([^　]+)　(.+?)(?:　→ .*)?$/, brief = l => l.slice(0, 3).join('、') + (l.length > 3 ? ` 等 ${l.length} 條` : '');
const items = out => out.split('\n').filter(x => /^[✓✗！]/.test(x)).map(x => { const m = x.match(ITEM); return m ? { state: m[1][0], id: m[2], key: `${m[2]}　${m[3]}` } : { state: '?', id: '', key: x.slice(0, 40) }; });
// 逐條跟固定名單對
const roll = (got, want) => { const keys = got.map(x => x.key), odd = [...new Set(keys.filter(k => !want.includes(k)))], twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))], lack = want.filter(k => !keys.includes(k)), bad = []; if (odd.length) bad.push(`名單上沒有：${brief(odd)}`); if (twice.length) bad.push(`重複：${brief(twice)}`); if (lack.length) bad.push(`少了：${brief(lack)}`); if (!bad.length && keys.some((k, i) => k !== want[i])) bad.push('順序跟名單不同'); return bad; };
const read = (file, r) => {
  // 摘要要自己占一整行。程式當掉時 Node 會把出錯那行原始碼印出來，裡面的字樣不能當成摘要
  const LINE = /^([^：'"`]{1,30})：(\d+) 項，錯誤 (\d+) 項(?:，測具中斷 (\d+) 項)?$/, l = r.out.split('\n'), sums = l.map(x => x.match(LINE)).filter(Boolean), sum = sums[sums.length - 1], end = l.filter(x => x.trim()).pop() || '', list = items(r.out), ids = list.filter(x => x.state === '✗').map(x => x.id);
  const good = list.filter(x => x.state === '✓').length, cuts = list.filter(x => x.state === '！').length + l.filter(x => /^測具中斷(　|：)/.test(x)).length, want = SUITES[file], flaws = [];
  if (!want) flaws.push('不在名單上'); if (!sum) flaws.push('沒有跑到摘要');
  if (want && sum) {
    if (sums.length > 1) flaws.push(`摘要有 ${sums.length} 個`); if (!LINE.test(end)) flaws.push('摘要不在最後一行，後面還有別的輸出');
    if (sums.some(x => x[1] !== want[0])) flaws.push(`標題是「${sums.map(x => x[1]).join('、')}」，應該是「${want[0]}」`); if ((sum[4] != null) !== want[2]) flaws.push('摘要的中斷欄不對');
    if (+sum[2] !== want[1]) flaws.push(`摘要說 ${sum[2]} 項，應該是 ${want[1]} 項`); if (good + ids.length + cuts !== +sum[2]) flaws.push(`逐條只數到 ${good + ids.length + cuts} 項，摘要說 ${sum[2]} 項`);
    if (ids.length !== +sum[3]) flaws.push(`逐條錯 ${ids.length} 項，摘要說錯 ${sum[3]} 項`); if (cuts !== +(sum[4] || 0)) flaws.push(`逐條中斷 ${cuts} 項，摘要說 ${sum[4] || 0} 項`);
    flaws.push(...roll(list, ROSTER[file] || []));
    if (want[3] && !l.includes(want[3]) && !ids.includes('矩陣')) flaws.push('沒有寫明是快速組還是完整組');
  }
  return { file, code: r.c, signal: r.signal || null, done: !!sum, full: !flaws.length, flaws, n: sum ? +sum[2] : 0, errors: sum ? +sum[3] : null, cuts: Math.max(cuts, sum && sum[4] ? +sum[4] : 0), ids, skip: (r.out.match(/^快速組：.*$/m) || [''])[0], fault: r.fault || '' };
};
const unclean = t => [t.fault && `開不起來：${t.fault}`, t.signal && `被 ${t.signal} 中止`, t.code !== 0 && `退出碼 ${t.code}`, ...t.flaws, t.errors > 0 && `錯誤 ${t.errors} 項`, t.ids.length > 0 && `斷言失敗：${[...new Set(t.ids)].join('、')}`, t.cuts > 0 && `測具中斷 ${t.cuts} 項`].filter(Boolean);
// 列得出來的斷言（還沒看這一支完不完整）
const named = (t, off) => [...new Set(t.ids)].filter(x => !NOT.includes(x) && !(off || []).includes(x));
const cut = t => t.cuts > 0 || !t.full || !!t.signal || !!t.fault;
const hits = (t, off) => (!cut(t) && t.code === 1 && t.errors > 0 ? named(t, off) : []);
const tell = (t, off) => { const h = named(t, off); return `${t.file}（退出 ${t.signal || t.code}，${t.full ? '完整' : t.flaws.join('、') || '不完整'}${t.cuts ? `，中斷 ${t.cuts} 項` : ''}）${hits(t, off).length ? `抓到 ${h.join('、')}` : h.length ? `有斷言 ${h.join('、')}，但不完整` : '沒有斷言'}`; };

/*
 * 一組：先跑對照，再跑每一處。one(改法) 回傳 { name, tests: [read 的結果], miss?, book? }
 * book：改壞以後發布端的帳產生不出來的原因。這時副本裡還是舊帳，跟帳有關的斷言（BOOKISH）一定會失敗，不能當證據
 */
const BOOKISH = ['ZD6', 'ZF6', 'ZFP', 'Z6'];
// 每次啟動都實跑：對照和每一處都沒有「沿用舊紀錄」這回事
async function group(title, want, names, one, lanes, log) {
  const n = names.length, clean = await one(null), came = clean.tests.map(t => t.file), bad = clean.tests.map(t => [t, unclean(t)]).filter(([, w]) => w.length).concat(want.filter(f => !came.includes(f)).map(f => [{ file: f }, ['應該要跑，但沒有跑']]));
  clean.tests.forEach(t => log(`${title}對照　${t.file}　退出 ${t.signal || t.code}　${t.n} 項、錯誤 ${t.errors == null ? '—' : t.errors}、中斷 ${t.cuts}${t.skip ? `　${t.skip}` : ''}`));
  if (bad.length) { bad.forEach(([t, w]) => log(`✗　${title}對照沒過　${t.file}：${w.join('；')}`)); log(`${title}：對照沒過，這一組無效，${n} 處都沒有跑`); return { valid: false, n, caught: 0, mixed: 0, missed: 0, ran: 0, idle: n, list: [] }; }
  log(`${title}：對照 ${clean.tests.length} 支都是這一次實跑，退出 0、項數完整、零錯誤、零中斷，開始改壞 ${n} 處`); const q = names.slice(), list = []; await Promise.all(Array.from({ length: lanes }, async () => { while (q.length) list.push(await one(q.shift())); }));
  list.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(o => {
    const off = o.book ? BOOKISH : [], by = (o.tests || []).filter(t => hits(t, off).length), broke = (o.tests || []).filter(cut); o.hit = !o.miss && by.length > 0; o.mixed = o.hit && broke.length > 0;
    log(`${o.hit ? '✓' : '✗'}　${o.name}　→ ${o.miss ? '找不到要改的地方' : by.length ? by.map(t => tell(t, off)).join('；') : broke.some(t => named(t, off).length) ? '有斷言、但那一支不完整，不算抓到' : broke.length ? '只有中斷，不算抓到' : '沒有測試抓到'}${broke.length ? `　｜中斷或不完整：${broke.map(t => tell(t, off)).join('；')}` : ''}${o.book ? `　｜發布帳重建失敗：${o.book}（跟帳有關的斷言不採用）` : ''}`);
  });
  const c = list.filter(o => o.hit).length; return { valid: true, n, caught: c, mixed: list.filter(o => o.mixed).length, missed: n - c, ran: list.length, idle: 0, list };
}
module.exports = { SUITES, ROSTER, items, roll, CORE, PAGE, read, unclean, named, hits, cut, group, BOOKISH };
