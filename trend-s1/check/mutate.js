/*
 * 改壞測試：一次拿掉一條防線，至少要有一項測試失敗。原檔不動，改的是暫存副本。
 * 用法：unshare -rn node trend-s1/check/mutate.js
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), dir = path.join(__dirname, '..');
const M = [
  ['V1 不核對內容指紋', 'contract.js', "p.hash !== contentHash(rec) ||", ''],
  ['V1 不核對市場', 'contract.js', 'p.market !== market ||', ''],
  ['V1 證明沒涵蓋到收棒也收', 'contract.js', 'p.to < slot.end ||', ''],
  ['V1 證明可以宣稱涵蓋到未來', 'contract.js', 'p.to > (num(rec.got) ? rec.got : rec.known) ||', ''],
  ['V1 資料可以自稱可信', 'contract.js', 'claims = r => CLAIM', 'claims = r => [].concat() && false && CLAIM'],
  ['V1 不看 Manson 核准', 'contract.js', "c.approvedBy !== 'Manson' ||", ''],
  ['V1 有反例的契約照用', 'contract.js', 'c.counterexample ||', ''],
  ['V1 契約到期照用', 'contract.js', "|| (c.until != null && !(rec.known < c.until))", ''],
  ['V1 契約停用照用', 'adapter.js', "why: 'contract' }); }));", "why: 'contract' }), blocks[tf].pop(); }));"],
  ['V1 官方日線可證明分鐘', 'contract.js', "rec.tf === 'd1' && slot.tail && p.status === 'published'", "p.status === 'published'", ['contract.js', '!c.tfs.includes(rec.tf) ||', ''], ['contract.js', 'c.kind !== p.kind ||', '']],
  ['V1 正式入口收夾帶的契約', 'adapter.js', "recs.filter(r => r.type === 'contract' || r.type === 'card').forEach", '[].forEach'],
  ['V2 尾棒不看真正收盤', 'contract.js', "if (slot.tail && !(sess && sess.state === 'closed'", "if (false && !(sess && sess.state === 'closed'", ['bars.js', "if (!q || q.state !== 'closed') {", 'if (!q) {']],
  ['V2 收盤撮合分不清也採用', 'adapter.js', "g.stray || times.size > 1 ? 'slot'", "false ? 'slot'"],
  ['V2 試撮和零股照收', 'adapter.js', 'z.x.trial ||', 'false && z.x.trial ||', ['adapter.js', "z.x.board !== 'regular'", 'false']],
  ['V2 級距不看適用日', 'sessions.js', 'day >= r.from && day <= r.to &&', "'2026-12-24' >= r.from && '2026-12-24' <= r.to &&"],
  ['V2 跳過不明的平日猜下一個交易日', 'sessions.js', 'if (w && w < 6 && !c.off.includes(d)) return null;', ''],
  ['V2 日曆改版不標矛盾', 'adapter.js', 'cal.flips.filter(f => inSeg(f.day))', '[]'],
  ['V2 單位沒寫也猜', 'contract.js', "else return { why: 'unit' };", 'else ms = Number(raw);'],
  ['V2 不比對交易日', 'contract.js', "return day && dayOf(ms) !== day ? { why: 'day' } : { ms };", 'return { ms };'],
  ['V3 量對得上就當無成交', 'reconcile.js', "if (!proved || !proved.src || proved.src < slot.end) return { ok: false, why: 'noproof' };", 'if (volume && volume.minute === volume.day) return { ok: true };'],
  ['V3 不用 Manson 確認永久缺', 'reconcile.js', "by === 'Manson' &&", ''],
  ['V3 五日沒走完就能提請', 'reconcile.js', '&& span.length === 5 && now >= K.dayMs(span[4]) + 810 * 60000', ''],
  ['V3 60 對 15 不符時預設 60 對', 'reconcile.js', "if (!b.indep) stop('h1', b.slot.start, 'h1-m15');", ''],
  ['V3 對帳不符不停', 'adapter.js', "why: 'recon' }); }));", "why: 'recon' }), blocks[tf].pop(); }));"],
  ['V3 自編序號可裁決', 'adapter.js', '(c && c.numbered) ? r.rev : undefined', 'true ? r.rev : undefined'],
  ['V4 公告更正可清掉警戒', 'card.js', "fixes = marks.filter(m => m.fix && o.events.capped)", 'fixes = []', ['card.js', "(m.kind === 'event' && !m.fix)", "m.kind === 'event'"]],
  ['V4 撤回退回上一版', 'contract.js', "over = seen.filter(x => x.supersedes != null)", "over = seen.filter(x => x.supersedes != null && x.status !== 'withdraw')"],
  ['V4 取最後收到的版本', 'contract.js', "if (root0.length !== 1 || leaf.length !== 1) return { why: 'chain' };", ''],
  ['V4 前收盤近似就放行', 'bars.js', 'e.split, o.strict)', 'e.split, false)'],
  ['V4 分頁不完整也算查過', 'events.js', '&& r.got === r.pages', ''],
  ['V4 警戒不見了不通報', 'alerts.js', 'else bad.push(key);', 'else push(key, r, "結束", "");'],
  ['V4 算不到就當結束', 'alerts.js', "{ keep(key, r, '目前算不到這一根'); return; }", "{ push(key, r, '結束', ''); return; }"],
  ['V4 更正後丟掉舊輪', 'alerts.js', "heir = f.rule === 'void' && list.find", 'heir = false && list.find'],
  ['V4 存檔壞了照開', 'evidence.js', 'sha(stable(d.body)) !== d.sum', 'false'],
  ['V4 不擋同時發布', 'evidence.js', "if (base !== (cur ? cur.v : 0)) return no('race');", ''],
  ['V4 倒填得知時間', 'evidence.js', "throw new Error('得知時間不能倒填')", '0'],
  ['V5 跟隨跳轉', 'guard.js', 'return !viaRedirect &&', 'return'],
  ['V5 內網位址放行', 'guard.js', 'if (ips && (!ips.length || ips.some(inside))) return false;', ''],
  ['V5 修訂不設上限', 'guard.js', 'if (n > max) stopped.add(key);', ''],
  ['V5 逾時照樣用結果', 'guard.js', "r({ ok: false, why: '計算逾時，待核' });", 'w.done.then(out => r({ ok: true, out }));'],
  ['V5 舊證據算出的結果照用', 'guard.js', 'version() === v0 ?', 'true ?'],
  ['V5 錯誤訊息不遮蔽', 'evidence.js', "const scrub = s => String(s)", 'const scrub = s => String(s) || String(s)'],
  ['V5 醒來直接當現況', 'guard.js', 'now - tick > LIMIT.wakeMs', 'false'],
  ['V6 沒權限也能註記', 'alerts.js', "!(perms || []).includes('notes:write') || !who", '!who'],
  ['V6 證據變了仍算看過', 'alerts.js', 'n.ver === r.ver) })).sort', 'true) })).sort'],
];
const run = (file, tmp, args) => new Promise(r => { let out = ''; const p = spawn(process.execPath, [path.join(__dirname, file), ...args], { env: { ...process.env, S1DIR: tmp } }); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', c => r({ c, out })); });
const one = async ([name, ...first]) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 's1-')), tmp = path.join(home, 'trend-s1'), edits = first.length ? [first.slice(0, 3), ...first.slice(3)] : []; fs.mkdirSync(tmp); fs.copyFileSync(path.join(dir, '../tt.js'), path.join(home, 'tt.js'));
  fs.readdirSync(dir).filter(f => f.endsWith('.js')).forEach(f => fs.copyFileSync(path.join(dir, f), path.join(tmp, f)));
  for (const [f, a, b] of edits) { const p = path.join(tmp, f), s = fs.readFileSync(p, 'utf8'); if (!s.includes(a)) return { name, miss: true }; fs.writeFileSync(p, s.replace(a, () => b)); }
  const rs = [await run('test-x.js', tmp, []), await run('test-s1.js', tmp, ['--quick'])]; fs.rmSync(home, { recursive: true });
  const ids = [...new Set(rs.flatMap(x => [...x.out.matchAll(/錯誤　(\S+)　/g)].map(m => m[1])))].filter(x => x !== '矩陣' && x !== 'V5-11'), crash = rs.some(x => /Error/.test(x.out) && !/項，錯誤/.test(x.out));
  return { name, ids, crash };
};
(async () => {
  // 先跑沒改的副本：它要全過，後面「抓到」才有意義
  const clean = await one(['未改']); if (clean.ids.length || clean.crash) { console.log('未改的副本就沒過，結果無效', clean); process.exitCode = 1; return; }
  const only = process.argv[2], q = M.filter(m => !only || m[0].includes(only)), out = []; await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) out.push(await one(q.shift())); }));
  let bad = 0; out.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(o => { const hit = !o.miss && (o.ids.length || o.crash); if (!hit) bad++; console.log(`${hit ? '✓' : '✗'}　${o.name}　→ ${o.miss ? '找不到要改的地方' : hit ? (o.ids.join('、') || '') + (o.crash ? '（測試中斷）' : '') : '沒有測試抓到'}`); });
  console.log(`\n改壞 ${out.length} 處，沒抓到 ${bad} 處`); process.exitCode = bad ? 1 : 0;
})();
