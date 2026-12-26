/*
 * 改壞測試：一次拿掉一條防線，至少要有一項測試失敗。原檔不動，改的是暫存副本。
 * 只算「測試斷言抓到」。測試程式自己當掉另外列，不算抓到，整體判失敗。沒改的副本要先全過，結果才有效。
 * 用法：unshare -rn node trend-s1/check/mutate.js [core|page] [名稱裡的字]。不寫 core 或 page 就兩組都跑
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), dir = path.join(__dirname, '..');
const M = [
  ['V1 不核對內容指紋', 'contract.js', "p.hash !== (hash || contentHash(rec)) ||", ''],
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
  ['Z2 蓋章者沒權限也用', 'contract.js', '!(c.types || []).includes(r.type) ||', ''],
  ['Z2 商品版本衝突取第一筆', 'adapter.js', 'if (tip.why || segs.some(', 'if (!seg && segs.some(', ['adapter.js', 'seg = tip.at;', 'seg = tip.at || segs[0];']],
  ['Z2 同代號不看市場', 'adapter.js', 'same.filter(r => r.market === market)', 'same'],
  ['Z2 沒寫市場照收', 'adapter.js', "same.filter(r => !r.market).forEach(r => flag(r, 'market'));", '', ['contract.js', 'c.markets.includes(market)) &&', "c.markets.includes(market) || market == null) &&"]],
  ['Z2 正式入口吃測試設定', 'adapter.js', 'opt = (synthetic && opt) || {};', 'opt = opt || {};'],
  ['Z3 承接輪結束就跟著結束', 'alerts.js', 'const why = ownEnd(inp && inp[r.tf], r, now); if (why)', "const why = ownEnd(inp && inp[r.tf], r, now) || (r.heir && Object.values(rounds).some(q => q !== r && q.tf === r.tf && q.state === '結束') ? { rule: '承接輪結束', by: {} } : null); if (why)"],
  ['Z3 原輪改用現在的資料判斷', 'alerts.js', 'w = reach(b.o, r, now)', 'w = reach(o, r, now)'],
  ['Z3 算不到也結束原輪', 'alerts.js', 'if (!w) return null;', "if (!w) return { rule: '算不到', by: {} };"],
  ['Z3 看過只比時間不比內容', 'alerts.js', 'v.slot.start, says(v)]', 'v.slot.start]'],
  ['Z4 不連通的循環不檢查', 'contract.js', "if (n !== seen.length) return { why: 'chain' };", ''],
  ['Z4 公布時間倒走不檢查', 'contract.js', "if (x.published != null && y.published != null && y.published < x.published) return { why: 'time' };", ''],
  ['Z4 兩條場次取第一條', 'sessions.js', 'fit.length === 1 ? fit[0] : null', 'fit[0] || null'],
  ['Z4 市場級也能說 13:33', 'sessions.js', '&& (!whole || end === d0 + CLOSE * MIN)', ''],
  ['Z4 重開只驗總指紋', 'evidence.js', "if (!redo().ok) return fail('broken', b.why);", 'redo();'],
  ['Z4 重播不比警戒', 'evidence.js', '|| stable(u.reg) !== stable(h.reg)', ''],
  ['Z4 不比錨', 'evidence.js', "if (anchor && stable(anchor) !== stable(l.anchor)) return fail('truncated', 'anchor');", ''],
  ['Z4 現況可以直接改', 'evidence.js', "cur = freeze({ v: (cur ? cur.v : 0) + 1, op: 'publish'", "cur = Object({ v: (cur ? cur.v : 0) + 1, op: 'publish'"],
  ['Z5 官方矛盾只停不獨立的', 'reconcile.js', "if (official === 'conflict') { whole('official');", "if (official === 'conflict') { stop('h1', firstOpen(hs), 'official');"],
  ['Z5 15 分沒到齊就比', 'reconcile.js', 'full15 ? same(f, b) : f.h <= b.h && f.l >= b.l', 'same(f, b)'],
  ['Z5 一家就算獨立', 'adapter.js', '.filter(b => !fine.has(b))).size >= 2', '.filter(b => !fine.has(b))).size >= 1'],
  ['Z5 同發布者也算獨立', 'reconcile.js', '|| (x.by != null && x.by === b.by)', ''],
  ['Z5 相信對帳紀錄自己寫的結論', 'adapter.js', "if (r && r.known === t && (r.basis !== o.basis || r.status !== o.status || r.h1 !== o.h1 || r.m15 !== o.m15)) { flag(r, 'recon'); return; }", 'if (r && r.known === t) Object.assign(o, { h1: r.h1, m15: r.m15, status: r.status, clear: { h1: r.h1 == null, m15: r.m15 == null } });'],
  ['Z5 空的對帳可解除衝突', 'adapter.js', 'else if (o.clear[tf] && same) shut(tf, t);', 'else if (same) shut(tf, t);'],
  ['Z5 口徑不看契約', 'adapter.js', "bases.size === 1 && !bases.has(undefined) ? 'same' : 'mixed'", "'same'"],
  ['Z5 沒成交的證明裡有成交也收', 'reconcile.js', "if ((rows || []).length) return { ok: false, why: 'trade' };", ''],
  ['Z5 來源又異常仍可提請', 'reconcile.js', '&& !bad && last &&', '&& !bad &&'],
  ['Z6 舊要求晚到也發布', 'guard.js', 'if (mine !== token) return false;', '', ['guard.js', 'o.token === mine && o.key === key &&', ''], ['guard.js', 'if (work) work.kill();', '']],
  ['Z6 停用時照算', 'guard.js', "if (v0 == null || v0 === false) return Promise.resolve({ ok: false, why: '來源已停用，待核' });", ''],
  ['Z6 休眠後不用時鐘驗逾時', 'guard.js', 'late() ?', 'false ?'],
  // ── 30zb ──
  ['ZB3 卡片說修復就結案，不用自己的證據再算', 'alerts.js', 'const own = ownEnd(inp && inp[r.tf], r, now);', "const own = done ? done.fate.rule : f.rule;"],
  ['ZB3 亮起後的更正可以改寫收盤', 'alerts.js', 'l = c == null ? l1 : l1.filter(b => b.arr <= c);', 'l = l1;'],
  ['ZB3 補來的最後一根也能結案', 'alerts.js', '(y.last && b.first.has(y.last.start) && !b.first.get(y.last.start))', 'false'],
  ['ZB3 撤回後的替代版本算準時', 'alerts.js', 'c != null && c === c0 &&', 'c != null &&'],
  ['ZB3 被撤回的收盤還拿來結案', 'alerts.js', 'l1 = v.filter(b => !out(b))', 'l1 = v.map(b => ({ ...b, gone: undefined }))'],
  ['ZB3 第一次正式公告不能結案', 'alerts.js', "return { rule: 'void', by: { event: one.length ? one : ids } };", 'return null;'],
  ['ZB3 亮起時還沒收到的那根永遠當缺', 'alerts.js', 'if (s.end > t || !at(l, m, t)) {', 'if (s.end > t) {'],
  ['ZB1 不看撤回紀錄', 'adapter.js', 'const w = pulled.size ? pulled.get(hashOf(r)) : null', 'const w = null'],
  ['ZB1 撤回倒填到資料一開始', 'adapter.js', 'Math.max(w, r.known)', 'r.known'],
  ['ZB1 指不到資料的撤回不理會', 'adapter.js', "forEach(r => flag(r, 'withdraw'))", 'forEach(() => {})'],
  ['ZB1 存檔照收 gone', 'evidence.js', 'if (r.gone !== undefined) throw', 'if (false) throw'],
  ['ZB2 停用的發出者照用', 'contract.js', "? 'off' : 'ok'", "? 'ok' : 'ok'"],
  ['ZB2 不看發出者的有效期間', 'contract.js', "if (!num(c.from) || !(r.known >= c.from) || (c.until != null && !(r.known < c.until))) return 'expired';", ''],
  ['ZB2 不看發出者的市場和商品', 'contract.js', '|| !Array.isArray(c.markets) || !within(c, r.market, r.type === \'symbol\' ? r.code : r.symbol)', ''],
  ['ZB2 不看發出者的版本', 'contract.js', 'x.id === s.issuer && x.version === s.version', 'x.id === s.issuer'],
  ['ZB2 收件章不看', 'adapter.js', 'p = p0.src && loose.has(r) ? { why: \'noproof\' } : p0;', 'p = p0;'],
  ['ZB2 收件章不含收到時間', 'contract.js', "stable(['intake', r.type, r.id, r.known,", "stable(['intake', r.type, r.id,"],
  ['ZB2 永久缺不看收據', 'adapter.js', 'ids.size !== then.length || !said.every(id => ids.has(id) && ids.get(id).reply) ||', '', ['adapter.js', 'said.map(id => ids.get(id))', "said.map((id, i) => ids.get(id) || { kind: 'empty', healthy: true, from: v.start, to: v.end, at: r.known - i * 86400000 })"]],
  ['ZB2 漏列的收據不看', 'adapter.js', 'q.close : null; }, then), r.by', 'q.close : null; }), r.by'],
  ['ZB2 五天只看最後一天收盤', 'reconcile.js', 'span.length === 5 && ends.every(Number.isFinite)', 'span.length === 5'],
  ['ZB4 空的歷史照開', 'evidence.js', "if (recs.length || d.chain.length || (anchor && (anchor.v || anchor.n))) return fail('truncated', 'no-history');", ''],
  ['ZB4 沒有錨也能發布', 'evidence.js', "anchor ? null : 'unanchored'", 'null'],
  ['ZB4 還原不出來寫成沒有警戒', 'evidence.js', "可能不完整）` : LOST }", "可能不完整）` : '' }"],
  ['ZB4 先切換再寫檔', 'evidence.js', 'files.put(slot, text); if (files.get(slot)', 'marks.swap(m, { slot, anchor: l.anchor, alerts: { rounds: {}, notes: [] } }); files.put(slot, text); if (files.get(slot)'],
  ['ZB4 錨不見當成全新', 'evidence.js', 'if (!m && any.length) {', 'if (false) {'],
  ['ZB5A 無成交不看撤回和停用', 'adapter.js', 'ends = [goneOf(r), p.terms.disabled, p.terms.until, ...moved].filter(num)', 'ends = [...moved]'],
  ['ZB5A 無成交不看場次更正', 'adapter.js', 'ends = [goneOf(r), p.terms.disabled, p.terms.until, ...moved].filter(num)', 'ends = [goneOf(r), p.terms.disabled, p.terms.until].filter(num)'],
  ['ZB5A 有成交資料仍選無成交', 'bars.js', "return got.some(b => !b.hole) ? { why: 'trade' } : { skip: true };", 'return { skip: true };'],
  ['ZB5B 沒有對帳紀錄就不比', 'adapter.js', 'if (!q.min && !l.length) return;', 'if (!l.length) return;'],
  ['ZB5B 更正後不用重新核對就解除', 'adapter.js', 'o.clear[tf] && same', 'o.clear[tf]'],
  ['ZB5B 資料變了仍寫相符', 'adapter.js', 'const same = !!r && r.basis === o.basis && r.known >= turned;', 'const same = !!r;'],
  ['ZB6 組裝不給截止時間', 'adapter.js', 'let a; try { a = assemble(recs, sel, { ...opt, now })', 'let a; try { a = assemble(recs, sel, { ...opt })'],
  // ── 30zd ──
  ['ZD3 結案不做拿掉公告的對照', 'alerts.js', 'if (!ids.length || !fell(ids)) return null;', 'if (!ids.length) return null;'],
  ['ZD3 沒有公告也能以不成立結案', 'alerts.js', 'if (!ids.length || !fell(ids)) return null;', ''],
  ['ZD3 改版的公告當成第一次公告', 'events.js', "x.status !== 'official' || x.supersedes != null", "x.status !== 'official'"],
  ['ZD3 結案不寫依據', 'alerts.js', '...(by ? {', '...(false ? {'],
  ['ZD3 警戒依據跟到達順序有關', 'alerts.js', '.sort((p, q) => (JSON.stringify(p) < JSON.stringify(q) ? -1 : 1))', ''],
  ['ZD4 舊的工作階段可以蓋掉新的', 'evidence.js', "if (!eq(m, base)) return { ok: false, why: 'stale' };", ''],
  ['ZD4 換 marks 不比對', 'evidence.js', 'marks.swap(m, next)', 'marks.swap(marks.get() || null, next)'],
  ['ZD4 清舊檔時連別人剛存的也清掉', 'evidence.js', 'parseInt(k, 10) < l.anchor.v', 'k !== slot'],
  ['ZD4 錨不見仍可當第一次存', 'evidence.js', "if (!m && files.keys().some(k => !own.has(k))) return { ok: false, why: 'no-anchor' };", ''],
  ['ZD4 每次都寫同一個檔名', 'evidence.js', '`${l.anchor.v}-${tag()}`', "'a'"],
  ['ZD4 發布時間可以倒退', 'evidence.js', "return no('race'); if (!(now >= clock())) return no('time');", "return no('race');"],
  ['ZD4 註記時間可以倒退', 'evidence.js', "if (!(now >= clock())) return no('time'); const o", 'const o'],
  ['ZD2 確認以後情況變了仍算永久缺', 'adapter.js', '&& (now === Infinity || lostAt(r, now))', ''],
  ['ZD2 同一時間有好有壞取後面那筆', 'reconcile.js', 'late.filter(x => x.at === top).every(fine)', 'fine(late.filter(x => x.at === top).pop())'],
  ['ZD2 同一張收據重複列', 'adapter.js', 'new Set(said).size !== said.length ||', '', ['reconcile.js', 'new Set(good.map(x => K.ymdOf(x.at))).size', 'good.length']],
  ['ZD2 確認後又抓到資料仍算永久缺', 'adapter.js', "|| l.some(x => x.known > r.known && x.kind === 'data' && x.hit === true)", ''],
  ['ZD2 限定商品的權限可管整個市場', 'contract.js', 'symbol == null ? c.symbols === null :', 'symbol == null ? true :'],
  ['ZD5A 只看收盤時間，不看是哪一筆場次', 'adapter.js', '&& q.id === a.id && q.id === r.proof.closing', ''],
  ['ZD5A 有價格的尾棒不跟著場次失效', 'adapter.js', 'p.src && isTail ? [gone, ...movedAt(r, slot)]', 'false ? [gone]'],
  ['ZD5B 數字繞回原樣就用舊的對帳', 'adapter.js', '&& r.known >= turned', ''],
  ['ZD5B 對帳不含場次版本', 'adapter.js', ', [se.state, se.close, se.id, se.known]', '', ['adapter.js', '&& q.id === a.id && q.id === r.proof.closing', '']],
  ['ZD5B 官方有成交、60 分整天說沒有也不停', 'reconcile.js', 'if (!hs.length && (h || []).length && done.h1)', 'if (false)'],
  ['ZD5B 官方有成交、15 分整天說沒有也不停', 'reconcile.js', 'if (!ms.length && (m || []).length && done.m15)', 'if (false)'],
  ['ZD5B 官方改成沒成交算不出相符', 'adapter.js', "d.skip ? 'quiet' : 'none'", "'none'"],
  ['ZD6 不核對版本', 'scenes.js', "return 'version';", ';'],
  ['ZD6 不核對截止時間', 'scenes.js', "return 'cutoff';", ';'],
  ['ZD6 不核對警戒清單', 'scenes.js', "return 'alerts';", ';'],
  ['ZD6 不核對能不能當現況', 'scenes.js', "return 'live';", ';'],
  ['ZD6 不核對整包指紋', 'scenes.js', "return 'print';", ';'],
  ['ZD6 不核對卡片和警戒是同一次', 'scenes.js', "return 'rounds';", ';'],
  ['ZD6 不核對卡片內容', 'scenes.js', "return 'card';", ';'],
  // ── 30zf ──
  ['ZF6 不核對畫圖資料', 'scenes.js', "return sign(o.plot) !== m.plot || (c.raw && sign(plot(c)) !== m.plot) ? 'plot' : null;", 'return null;'],
  ['ZF6 包裡帶著的原始結果不核對', 'scenes.js', '|| (c.raw && sign(plot(c)) !== m.plot)', ''],
  ['ZF6 有原始結果就不看畫圖資料', 'scenes.js', 'sign(o.plot) !== m.plot || (c.raw &&', '(c.raw || sign(o.plot) !== m.plot) && (!c.raw ||'],
  ['ZF6 圖的指紋只含價格', 'scenes.js', 'plot: sign(draw)', 'plot: sign(draw.main.concat(draw.ref).map(x => x.v))', ['scenes.js', 'sign(o.plot) !== m.plot || (c.raw && sign(plot(c)) !== m.plot)', 'sign(o.plot.main.concat(o.plot.ref).map(x => x.v)) !== m.plot']],
  ['ZF6 圖的指紋不含標記', 'scenes.js', 'plot: sign(draw)', 'plot: sign([draw.main, draw.ref])', ['scenes.js', 'sign(o.plot) !== m.plot || (c.raw && sign(plot(c)) !== m.plot)', 'sign([o.plot.main, o.plot.ref]) !== m.plot']],
  ['ZF6 圖的截止時間不核對', 'scenes.js', '|| o.plot.now !== m.now', ''],
  ['ZF6 發布端不檢查圖的規則', 'scenes.js', 'if (!sound(draw)) throw', 'if (false) throw'],
  ['ZF6 圖的時間可以倒退', 'scenes.js', '&& (!i || x.t > l[i - 1].t)', ''],
  ['ZF6 圖可以畫到截止點以後', 'scenes.js', '&& x.t <= p.now', ''],
  ['ZF6 亮著的清單跟原始結果不同也收', 'scenes.js', '|| Q.stable(now) !== Q.stable(o.on)', ''],
  ['ZF6 畫面那一份不凍結', 'scenes.js', 'Object.freeze(v); } return v; }; return f(JSON', '} return v; }; return f(JSON'],
  ['ZF6 畫面直接用原包，不另外複製', 'scenes.js', 'return f(JSON.parse(Q.stable({ card: slim(o.card), plot: o.plot, alerts: o.alerts, fresh: o.fresh, now: o.now })));', 'return { card: slim(o.card), plot: o.plot, alerts: o.alerts, fresh: o.fresh, now: o.now };'],
  ['ZF6 送出去仍帶原始計算結果', 'scenes.js', '({ card: slim(card), plot: draw, on, alerts, fresh, now, print })', '({ card, plot: draw, on, alerts, fresh, now, print })'],
  ['ZF5B 對帳只記「沒成交」，不記是哪一筆證明', 'adapter.js', 'r.skip ? mute(tf, s) :', "r.skip ? 'skip' :"],
  ['ZF5B 日線的無成交換證明不算', 'adapter.js', 'r.skip ? mute(tf, s) :', "r.skip ? (tf === 'd1' ? 'skip' : mute(tf, s)) :"],
  ['ZF5B 15 分的無成交換證明不算', 'adapter.js', 'r.skip ? mute(tf, s) :', "r.skip ? (tf === 'm15' ? 'skip' : mute(tf, s)) :"],
  ['ZF5B 撤回一筆還有另一筆就當沒變', 'adapter.js', 'filter(x => x.from <= t && !(x.till != null && x.till <= t))', 'filter(x => x.from <= t)'],
  ['ZF5B 只記最後一筆證明', 'adapter.js', '.map(x => Q.stable(x.say)).sort()]', '.map(x => Q.stable(x.say)).slice(-1)]'],
  ['ZF2 列名的不合格收據默默略過', 'reconcile.js', '&& good.length === tries.length', ''],
  ['ZF2 沒列名的早先異常也擋', 'reconcile.js', 'good.length === tries.length', 'every.every(fine)'],
  ['ZFP 五秒門檻放寬', 'guard.js', 'hardMs: 5000', 'hardMs: 8000'],
  ['ZFP 指紋的暫存區沒清乾淨', 'contract.js', 'W0.fill(0, 0, n * 16)', 'W0'],
  // ── 頁面 ──
  ['頁面 不核對內容（版本、警戒、現況、卡片）', 'index.html', 'S1D.verify(o, src.feed) !== null', 'false'],
  ['頁面 不核對內容，同版換內容也照收', 'index.html', 'S1D.verify(o, src.feed) !== null', 'false', ['index.html', 'prints.has(k) && prints.get(k).p !== p', 'false']],
  ['頁面 圖直接拿背景原包，不核對圖', 'index.html', '...prints.get(`${r.key}#${src.feed.data}`).view', '...r.out', ['scenes.js', "return sign(o.plot) !== m.plot || (c.raw && sign(plot(c)) !== m.plot) ? 'plot' : null;", 'return null;'], ['index.html', 'prints.has(k) && prints.get(k).p !== p', 'false']],
  ['頁面 恢復後不等新證據', 'index.html', 'src.feed = null; src.ver++; desk.drop(cur, src.on ? why', "src.feed = { seq: ++src.seq, at: Date.now(), data: src.data }; src.ver++; if (src.on) { desk.ask(cur); return; } desk.drop(cur, src.on ? why"],
  ['頁面 圖和說明不標上次', 'index.html', "const mark = () => (view.live ?", "const mark = () => (true ?"],
  ['頁面 方向不標上次', 'index.html', "fresh.live ? '' : '（上次）'", "''"],
  ['頁面 證據過期不處理', 'index.html', 'src.on && src.feed && aged()', 'false', ['index.html', "|| aged()) refresh('待檢查')", ") refresh('待檢查')"]],
  ['頁面 警戒未知不顯示', 'index.html', '${alerts.line ? `<div class="old">', '${alerts.rows.length ? `<div class="old">'],
];
const run = (file, tmp, args) => new Promise(r => { let out = ''; const p = spawn(process.execPath, [path.join(__dirname, file), ...args], { env: { ...process.env, S1DIR: tmp } }); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', c => r({ c, out })); });
const PAGE = /^頁面/, pkg = [dir, __dirname].flatMap(d => fs.readdirSync(d).filter(f => /\.(js|html)$/.test(f)).sort().map(f => fs.readFileSync(path.join(d, f)))), code = pkg.reduce((h, b) => h.update(b), require('crypto').createHash('sha256')).digest('hex');
const one = async ([name, ...first], page) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 's1-')), tmp = path.join(home, 'trend-s1'), edits = first.length ? [first.slice(0, 3), ...first.slice(3)] : []; fs.mkdirSync(tmp); ['tt.js', 'war.css'].forEach(f => fs.copyFileSync(path.join(dir, '..', f), path.join(home, f)));
  fs.readdirSync(dir).filter(f => /\.(js|html)$/.test(f)).forEach(f => fs.copyFileSync(path.join(dir, f), path.join(tmp, f)));
  for (const [f, a, b] of edits) { const p = path.join(tmp, f), s = fs.readFileSync(p, 'utf8'); if (!s.includes(a)) { fs.rmSync(home, { recursive: true }); return { name, miss: true }; } fs.writeFileSync(p, s.replace(a, () => b)); }
  // 示範頁的帳跟著改壞的版本重新產生，不然「帳過期」會讓每一處都看起來被抓到
  if (edits.length) { const b = await run('make-book.js', tmp, []); if (b.c === 0) fs.writeFileSync(path.join(tmp, 'book.js'), b.out); }
  // 先跑跟這一處同一輪的測試；斷言抓到、而且那支測試沒有中斷，就不必再跑其他的。沒抓到才全部跑完。未改的對照一定全部跑
  const own = { ZF: 'test-zf.js', ZD: 'test-zd.js', ZB: 'test-zb.js', Z: 'test-z.js', V: 'test-s1.js' }[(name.match(/^(Z[A-Z]|[A-Z])/) || [])[1]], list = page ? [['test-page.js']] : [['test-zf.js'], ['test-zd.js'], ['test-zb.js'], ['test-z.js'], ['test-x.js'], ['test-s1.js', '--quick']].sort((a, b) => (b[0] === own) - (a[0] === own)), hits = o => [...o.matchAll(/錯誤　(\S+)　/g)].map(m => m[1]).filter(x => x !== '矩陣' && x !== 'V5-11'), broke = o => !/項，錯誤 \d+ 項/.test(o) || /測具中斷　/.test(o);
  const rs = []; for (const [f, ...a] of list) { const x = await run(f, tmp, a); rs.push(x); if (edits.length && hits(x.out).length && !broke(x.out)) break; } fs.rmSync(home, { recursive: true });
  const ids = [...new Set(rs.flatMap(x => hits(x.out)))], crash = rs.some(x => broke(x.out));
  return { name, ids, crash };
};
/*
 * 核心組（不用瀏覽器）和頁面組各有自己的乾淨對照，各自單獨也能跑。沒過的那一組，結果無效。
 * S1KEEP=檔名：每做完一項就記下來，環境中途重開可以接著跑。程式或測試改過一個字，舊紀錄就不算
 */
const group = async (page, only, keep) => {
  const title = page ? '頁面組' : '核心組', q = M.filter(m => PAGE.test(m[0]) === page && (!only || m[0].includes(only))), n = q.length, out = [], old = new Map(); if (!n) return { bad: 0, n: 0, cut: 0 };
  if (keep && fs.existsSync(keep)) fs.readFileSync(keep, 'utf8').split('\n').filter(Boolean).forEach(l => { try { const r = JSON.parse(l); if (r.code === code) old.set(r.name, r); } catch (e) { /* 寫到一半斷掉的那一行 */ } });
  const go = async m => { if (old.has(m[0])) return old.get(m[0]); const r = await one(m, page); if (keep) fs.appendFileSync(keep, JSON.stringify({ ...r, code }) + '\n'); return r; };
  // 先跑沒改的副本：它要全過，後面「抓到」才有意義
  const clean = await go([`未改（${title}）`]); if (clean.ids.length || clean.crash) { console.log(`${title}：未改的副本就沒過，這一組結果無效`, clean); return { bad: n, n, cut: 0 }; }
  console.log(`${title}：未改的副本全過，開始改壞 ${n} 處`); await Promise.all(Array.from({ length: page ? 2 : 4 }, async () => { while (q.length) out.push(await go(q.shift())); }));
  let bad = 0; out.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(o => { const hit = !o.miss && o.ids.length > 0; if (!hit) bad++; console.log(`${hit ? '✓' : '✗'}　${o.name}　→ ${o.miss ? '找不到要改的地方' : hit ? '斷言抓到：' + o.ids.join('、') + (o.crash ? '（另有測試中斷）' : '') : o.crash ? '只有測試中斷，不算抓到' : '沒有測試抓到'}`); });
  return { bad, n, cut: out.filter(o => o.ids && o.ids.length && o.crash).length };
};
(async () => {
  const [what, only] = ['core', 'page'].includes(process.argv[2]) ? process.argv.slice(2) : [null, process.argv[2]], rs = []; for (const page of [false, true]) if (!what || (what === 'page') === page) rs.push(await group(page, only, process.env.S1KEEP));
  const sum = k => rs.reduce((n, r) => n + r[k], 0); console.log(`\n改壞 ${sum('n')} 處：斷言抓到 ${sum('n') - sum('bad')}（其中 ${sum('cut')} 處同時有測試中斷），沒抓到或只有中斷 ${sum('bad')}`); process.exitCode = sum('bad') ? 1 : 0;
})();
