/*
 * 改壞測試：一次拿掉一條防線，至少要有一項測試失敗。原檔不動，改的是暫存副本。
 * 只算「測試斷言抓到」。測試程式自己當掉另外列，不算抓到，整體判失敗。沒改的副本要先全過，結果才有效。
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
  ['V3 五日沒走完就能提請', 'reconcile.js', '&& end != null && now >= end', ''],
  ['V3 60 對 15 不符時預設 60 對', 'reconcile.js', "if (!b.indep) stop('h1', b.slot.start, 'h1-m15');", ''],
  ['V3 對帳不符不停', 'adapter.js', 'blocks[tf].push(open[tf]); };', '};'],
  ['V3 自編序號可裁決', 'adapter.js', '...(p.src && p.rev != null ? { rev: p.rev } : {})', '...(r.rev != null ? { rev: r.rev } : {})'],
  ['V4 公告更正可清掉警戒', 'card.js', "fixes = marks.filter(m => m.fix && o.events.capped)", 'fixes = []', ['card.js', "(m.kind === 'event' && !m.fix)", "m.kind === 'event'"]],
  ['V4 撤回退回上一版', 'contract.js', 'return { at: x, since:', "return { at: x.status === 'withdraw' ? seen.find(y => y.v === x.supersedes) : x, since:"],
  ['V4 取最後收到的版本', 'contract.js', 'return { at: x, since:', 'return { at: seen.slice().sort((a, b) => b.known - a.known)[0], since:'],
  ['V4 兩個第一版挑一個', 'contract.js', "if (root0.length !== 1) return { why: 'chain' };", '', ['contract.js', "if (n !== seen.length) return { why: 'chain' };", '']],
  ['V4 前收盤近似就放行', 'bars.js', 'e.split, o.strict)', 'e.split, false)'],
  ['V4 分頁不完整也算查過', 'events.js', '&& r.got === r.pages', ''],
  ['V4 警戒不見了不通報', 'alerts.js', 'else bad.push(key);', 'else push(key, r, "結束", "");'],
  ['V4 算不到就當結束', 'alerts.js', "{ keep(key, r, '目前算不到這一根'); return; }", "{ push(key, r, '結束', ''); return; }"],
  ['V4 更正後丟掉舊輪', 'alerts.js', 'if (other && other.length) {', 'if (false) {'],
  ['V4 存檔壞了照開', 'evidence.js', 'sha(stable(body)) !== d.sum', 'false'],
  ['V4 不擋同時發布', 'evidence.js', "if (base !== (cur ? cur.v : 0)) return no('race');", ''],
  ['V4 倒填得知時間', 'evidence.js', "throw new Error('得知時間不能倒填')", '0'],
  ['V5 跟隨跳轉', 'guard.js', 'return !viaRedirect &&', 'return'],
  ['V5 內網位址放行', 'guard.js', 'if (ips && (!ips.length || ips.some(inside))) return false;', ''],
  ['V5 修訂不設上限', 'guard.js', 'if (n > max) stopped.add(key);', ''],
  ['V5 逾時照樣用結果', 'guard.js', "r({ ok: false, why: '計算逾時，待核' });", 'w.done.then(out => r({ ok: true, out }));', ['guard.js', 'late() ?', 'false ?']],
  ['V5 舊證據算出的結果照用', 'guard.js', 'version() === v0 ?', 'true ?'],
  ['V5 錯誤訊息不遮蔽', 'evidence.js', "const scrub = s => String(s)", 'const scrub = s => String(s) || String(s)'],
  ['V5 醒來直接當現況', 'guard.js', 'now - tick > LIMIT.wakeMs', 'false'],
  ['V6 沒權限也能註記', 'alerts.js', "!(perms || []).includes('notes:write') || !who", '!who'],
  ['V6 證據變了仍算看過', 'alerts.js', 'n.ver === r.ver) })).sort', 'true) })).sort'],
  // ── 30z ──
  ['Z1 非尾棒不核對場次', 'contract.js', "if (p.session !== sessionOf(market, slot.day)) return { why: 'noproof' };", ''],
  ['Z1 指紋不含沒見過的欄位', 'contract.js', '.filter(([k]) => !FREE.has(k))', ".filter(([k]) => ['type', 'symbol', 'tf', 'day', 'rows', 'start'].includes(k))"],
  ['Z1 不問權威、自算指紋就收', 'contract.js', " || typeof c.verify !== 'function' || c.verify(sealText(p), p.seal) !== true", ''],
  ['Z1 單位由資料自己說', 'contract.js', "(rec.type === 'bars' && rec.unit !== c.unit) ||", ''],
  ['Z1 沒編號制度也收修訂序號', 'contract.js', "c.numbered === true && p.revision === 'numbered' &&", ''],
  ['Z1 卡片不凍結', 'adapter.js', 'made.set(freeze(out)', 'made.set(out'],
  ['Z1 證明裡自稱可信也放行', 'contract.js', '[r.proof].concat(r.rows)', '[].concat(r.rows)'],
  ['Z2 看得到未來的紀錄', 'adapter.js', 'if (r.known > now) return false;', ''],
  ['Z2 中介紀錄沒蓋章也用', 'adapter.js', "if (v === 'ok') return true;", "if (v) return true;"],
  ['Z2 蓋章者沒權限也用', 'contract.js', '(c.types || []).includes(r.type) &&', ''],
  ['Z2 商品版本衝突取第一筆', 'adapter.js', 'if (tip.why || segs.some(', 'if (!seg && segs.some(', ['adapter.js', 'seg = tip.at;', 'seg = tip.at || segs[0];']],
  ['Z2 同代號不看市場', 'adapter.js', 'same.filter(r => r.market === market)', 'same'],
  ['Z2 沒寫市場照收', 'adapter.js', "same.filter(r => !r.market).forEach(r => flag(r, 'market'));", ''],
  ['Z2 正式入口吃測試設定', 'adapter.js', 'opt = (synthetic && opt) || {};', 'opt = opt || {};'],
  ['Z3 承接輪結束就跟著結束', 'alerts.js', "if (why) push(key", "if (why || (r.heir && Object.values(rounds).some(q => q !== r && q.tf === r.tf && q.state === '結束'))) push(key"],
  ['Z3 原輪改用現在的資料判斷', 'alerts.js', 'C.diagnose(asBorn(o, r), now)', 'C.diagnose(o, now)'],
  ['Z3 算不到也結束原輪', 'alerts.js', "if (!list.length || list[0][1].sn.code === 'pending') return null;", "if (!list.length || list[0][1].sn.code === 'pending') return '算不到';"],
  ['Z3 看過只比時間不比內容', 'alerts.js', 'v.slot.start, says(v)]', 'v.slot.start]'],
  ['Z4 不連通的循環不檢查', 'contract.js', "if (n !== seen.length) return { why: 'chain' };", ''],
  ['Z4 公布時間倒走不檢查', 'contract.js', "if (x.published != null && y.published != null && y.published < x.published) return { why: 'time' };", ''],
  ['Z4 兩條場次取第一條', 'sessions.js', 'fit.length === 1 ? fit[0] : null', 'fit[0] || null'],
  ['Z4 市場級也能說 13:33', 'sessions.js', '&& (!whole || end === d0 + CLOSE * MIN)', ''],
  ['Z4 重開只驗總指紋', 'evidence.js', 'if (!redo().ok) return fail(b.why);', 'redo();'],
  ['Z4 重播不比警戒', 'evidence.js', '|| stable(u.reg) !== stable(h.reg)', ''],
  ['Z4 不比錨', 'evidence.js', "if (anchor && stable(anchor) !== stable(l.anchor)) return fail('anchor');", ''],
  ['Z4 現況可以直接改', 'evidence.js', "cur = freeze({ v: (cur ? cur.v : 0) + 1, op: 'publish'", "cur = Object({ v: (cur ? cur.v : 0) + 1, op: 'publish'"],
  ['Z5 官方矛盾只停不獨立的', 'reconcile.js', "if (official === 'conflict') { whole('official');", "if (official === 'conflict') { stop('h1', firstOpen(hs), 'official');"],
  ['Z5 15 分沒到齊就比', 'reconcile.js', 'full15 ? same(f, b) : f.h <= b.h && f.l >= b.l', 'same(f, b)'],
  ['Z5 一家就算獨立', 'adapter.js', '.filter(b => !fine.has(b))).size >= 2', '.filter(b => !fine.has(b))).size >= 1'],
  ['Z5 同發布者也算獨立', 'reconcile.js', '|| (x.by != null && x.by === b.by)', ''],
  ['Z5 相信對帳紀錄自己寫的結論', 'adapter.js', "if (r.basis !== o.basis || r.status !== o.status || r.h1 !== o.h1 || r.m15 !== o.m15) { flag(r, 'recon'); return; }", 'Object.assign(o, { h1: r.h1, m15: r.m15, status: r.status, clear: { h1: r.h1 == null, m15: r.m15 == null } });'],
  ['Z5 空的對帳可解除衝突', 'adapter.js', 'else if (o.clear[tf]) shut(tf, t);', 'else shut(tf, t);'],
  ['Z5 口徑不看契約', 'adapter.js', "bases.size === 1 && !bases.has(undefined) ? 'same' : 'mixed'", "'same'"],
  ['Z5 沒成交的證明裡有成交也收', 'reconcile.js', "if ((rows || []).length) return { ok: false, why: 'trade' };", ''],
  ['Z5 來源又異常仍可提請', 'reconcile.js', '&& good.includes(last)', ''],
  ['Z6 舊要求晚到也發布', 'guard.js', 'if (mine !== token) return false;', '', ['guard.js', 'o.token === mine && o.key === key &&', ''], ['guard.js', 'if (work) work.kill();', '']],
  ['Z6 停用時照算', 'guard.js', "if (v0 == null || v0 === false) return Promise.resolve({ ok: false, why: '來源已停用，待核' });", ''],
  ['Z6 休眠後不用時鐘驗逾時', 'guard.js', 'late() ?', 'false ?'],
];
const run = (file, tmp, args) => new Promise(r => { let out = ''; const p = spawn(process.execPath, [path.join(__dirname, file), ...args], { env: { ...process.env, S1DIR: tmp } }); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', c => r({ c, out })); });
const one = async ([name, ...first]) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 's1-')), tmp = path.join(home, 'trend-s1'), edits = first.length ? [first.slice(0, 3), ...first.slice(3)] : []; fs.mkdirSync(tmp); fs.copyFileSync(path.join(dir, '../tt.js'), path.join(home, 'tt.js'));
  fs.readdirSync(dir).filter(f => f.endsWith('.js')).forEach(f => fs.copyFileSync(path.join(dir, f), path.join(tmp, f)));
  for (const [f, a, b] of edits) { const p = path.join(tmp, f), s = fs.readFileSync(p, 'utf8'); if (!s.includes(a)) return { name, miss: true }; fs.writeFileSync(p, s.replace(a, () => b)); }
  const rs = [await run('test-z.js', tmp, []), await run('test-x.js', tmp, []), await run('test-s1.js', tmp, ['--quick'])]; fs.rmSync(home, { recursive: true });
  const ids = [...new Set(rs.flatMap(x => [...x.out.matchAll(/錯誤　(\S+)　/g)].map(m => m[1])))].filter(x => x !== '矩陣' && x !== 'V5-11'), crash = rs.some(x => !/項，錯誤 \d+ 項/.test(x.out) || /測具中斷　/.test(x.out));
  return { name, ids, crash };
};
(async () => {
  // 先跑沒改的副本：它要全過，後面「抓到」才有意義
  const clean = await one(['未改']); if (clean.ids.length || clean.crash) { console.log('未改的副本就沒過，結果無效', clean); process.exitCode = 1; return; }
  const only = process.argv[2], q = M.filter(m => !only || m[0].includes(only)), out = []; await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) out.push(await one(q.shift())); }));
  let bad = 0; out.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(o => { const hit = !o.miss && o.ids.length > 0; if (!hit) bad++; console.log(`${hit ? '✓' : '✗'}　${o.name}　→ ${o.miss ? '找不到要改的地方' : hit ? '斷言抓到：' + o.ids.join('、') + (o.crash ? '（另有測試中斷）' : '') : o.crash ? '只有測試中斷，不算抓到' : '沒有測試抓到'}`); });
  console.log(`\n改壞 ${out.length} 處：斷言抓到 ${out.length - bad}（其中 ${out.filter(o => o.ids && o.ids.length && o.crash).length} 處同時有測試中斷），沒抓到或只有中斷 ${bad}`); process.exitCode = bad ? 1 : 0;
})();
