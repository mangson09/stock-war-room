/*
 * 正式長測從這裡開。開 long-run.js、存下原始輸出，等它真的離開以後才核對、才下結論。
 * 用法：unshare -rn node trend-s1/check/long-go.js 分鐘數 新的輸出檔。會寫兩個檔：輸出檔（畫面上的字）、輸出檔.calls（逐次紀錄）。檔案已經在就停，不接著寫、不覆蓋
 * 　　　node trend-s1/check/long-go.js --check 輸出檔。不跑測試，只拿存下來的兩個檔重新核對一次
 * 要全部成立才算通過（30zn、30zp）：
 *   開始：編號、分鐘數、時間、程式指紋、斷網檢查，一欄不能多、不能少、型別要對；時間跟外面量的起點相同
 *   程序狀態：退出碼 0、沒有訊號、沒有收過中止，都要明明白白寫著，沒寫不當成沒事；外面自己量的兩個時鐘也走得夠久、對得上；跑完再查一次斷網，前後相同
 *   結束紀錄：唯一、在最後一行、編號和分鐘數是這一次的，筆數和指紋跟逐次紀錄相同，寫通過就不能有原因
 *   逐次紀錄：只用旁邊那個檔。用 soak.js 的 audit() 從第一筆重新判一次也符合，重算的時間、次數、段數跟結束紀錄相同，重新產生的每一行字跟原始輸出逐字相同
 * 已經看得出來的失敗（連續 3 次超過 5 秒、答案不同、出錯、記憶體上升）一律是失敗，不會因為別的地方缺證據就降成未完成
 * 退出碼：0 通過，1 失敗，2 用法不對，3 未完成。沒有「驗收結果」這一行，就是沒有結論
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { audit, hash, fields, is, SKEW, DRIFT } = require('./soak.js'), HEAD = '結束紀錄　', OPEN = '開始　', PROC = '程序狀態　', DONE = '驗收結果　';
const { num, int, bool, str, pt, list, sum64 } = is, ID = v => str(v) && /^[0-9a-f]{16}$/.test(v), iso = v => str(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v, only = (...l) => v => l.includes(v), maybe = f => v => v === null || f(v), nest = w => v => fields(v, w) === '';
/*
 * 有沒有對外的路。直接讀系統的網路介面表和兩張路由表（有的環境裡 Node 自己的查詢會出錯）。三種情況分開（30zp）：
 *   讀到了而且沒有外路：放行。沒有任何路由時，表是空的、或只有標題，都是正常的。協定確認沒有啟用：放行，只有第六版可能這樣，要「兩張表都不存在」而且系統的協定清單讀得到、裡面沒有任何第六版。清單要整份完整才算讀得到，標題不對、少一段、有一行沒寫完，都不能拿來證明沒有啟用（30zr）。
 *   讀取失敗、格式看不懂、被截斷：不能確認，不放行。
 * 介面只有 lo 才行；系統自己附的空通道（tunl0 這一類）沒有任何路由也可以，但會照實寫出來
 * get(檔名) 回傳 { text } 或 { err: 錯誤代號 }。回傳 { dev: 介面名稱, v4, v6, why: 不放行的原因 }
 */
const NONE = '沒有路由', LO = '只有 lo', OFF = '沒有啟用', TUN = /^(tunl|sit|gre|gretap|erspan|ip_vti|ip6_vti|ip6tnl|ip6gre)0$/;
// 標題要整行相同（中間空幾格不管），每一行的欄數和格式也要對，最後要有換行。協定清單的標題有新舊兩種，差在有沒有 sp 那一欄；不認得的版本一律當成看不懂（30zr）
const HDEV = ['Inter-| Receive | Transmit', 'face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed'], H4 = ['Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT'], HPRO = ['re bi', 're sp bi'].map(x => `protocol size sockets memory press maxhdr slab module cl co di ac io in de sh ss gs se ${x} br ha uh gp em`);
const DEV = /^ *([^\s:|]+):[ ]*\d+(?: +\d+){15} *$/, R4 = /^(\S+)\t[0-9A-F]{8}\t[0-9A-F]{8}\t[0-9A-F]{4}\t-?\d+\t-?\d+\t-?\d+\t[0-9A-F]{8}\t\d+\t\d+\t\d+ *$/i, R6 = /^[0-9a-f]{32} [0-9a-f]{2} [0-9a-f]{32} [0-9a-f]{2} [0-9a-f]{32} [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} +(\S+)$/i, PRO = h => new RegExp(`^(\\S+) +\\d+ +-?\\d+ +-?\\d+ +(?:NI|yes|no) +\\d+ +(?:yes|no) +\\S+(?: +[yn]){${h.split(' ').length - 8}}$`);
const squash = x => String(x).replace(/[ \t]+/g, ' ').replace(/^ | $/g, ''), table = (t, heads, re) => { const l = t.split('\n'); if (l.pop() !== '') return null; if (heads.some((h, i) => squash(l[i]) !== h)) return null; const m = l.slice(heads.length).map(x => x.match(re)); return m.every(Boolean) ? m.map(x => x[1]) : null; };
function probe(get) {
  const out = { dev: [], v4: '', v6: '', why: '' }, stop = why => ({ ...out, why }), sum = l => (l.length ? LO : NONE), d = get('dev'), four = get('route'), six = get('ipv6_route');
  if (!str(d.text)) return stop(`讀不到網路介面表（${d.err}），不能確認有沒有斷網`); const dev = table(d.text, HDEV, DEV); if (!dev || new Set(dev).size !== dev.length || !dev.includes('lo')) return stop('網路介面表的格式看不懂，不能確認有沒有斷網');
  out.dev = dev; const odd = dev.filter(x => x !== 'lo' && !TUN.test(x)); if (odd.length) return stop(`還有對外網路（${odd.join('、')}）`);
  if (!str(four.text)) return stop(`讀不到第四版路由表（${four.err}），不能確認有沒有斷網`); const a = four.text === '' ? [] : table(four.text, H4, R4); if (!a) return stop('第四版路由表的格式看不懂，不能確認有沒有斷網');
  let b = null; if (str(six.text)) { b = six.text === '' ? [] : table(six.text, [], R6); if (!b) return stop('第六版路由表的格式看不懂，不能確認有沒有斷網'); }
  else {
    // 清單由新到舊排，NETLINK 最早登記，一定在最後一行；最後一行不是它，就是後面少了一段
    const p = get('protocols'), t = str(p.text) ? p.text : '', names = HPRO.map(h => table(t, [h], PRO(h))).find(Boolean) || [];
    if (six.err !== 'ENOENT' || get('if_inet6').err !== 'ENOENT' || !names.includes('TCP') || names.some(x => /v6$/i.test(x)) || names[names.length - 1] !== 'NETLINK') return stop(`讀不到第六版路由表（${six.err}），也不能確認第六版沒有啟用，不能確認有沒有斷網`);
  }
  const via = [...new Set([...a, ...(b || [])])].filter(x => x !== 'lo'); if (via.length) return stop(`還有對外的路由（${via.join('、')}）`); out.v4 = sum(a); out.v6 = b ? sum(b) : OFF; return out;
}
const read = f => { try { return { text: fs.readFileSync(`/proc/self/net/${f}`, 'utf8') }; } catch (e) { return { err: e.code || '讀取錯誤' }; } };
// 寫進紀錄的樣子。內容本身就不是斷網的，欄位這一關就過不了
const NET = { id: ID, at: num, dev: v => list(str)(v) && v.includes('lo') && new Set(v).size === v.length && v.every(x => x === 'lo' || TUN.test(x)), v4: only(NONE, LO), v6: only(NONE, LO, OFF) }, looked = (id, n) => ({ id, at: Date.now(), dev: n.dev, v4: n.v4, v6: n.v6 }), same = (a, b) => ['dev', 'v4', 'v6'].every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
// 斷網檢查讀的是 Linux 的系統表，所以紀錄也只能是 Linux 跑的（30zr）。只看寫法合不合理，不必跟核對用的電腦相同
const LINUX = /^linux \d+\.\d+\S* (?:x64|arm64|arm|ia32|loong64|mips|mipsel|ppc64|riscv64|s390x)$/;
const START = { id: ID, minutes: v => num(v) && v > 0 && v <= 480, at: iso, node: v => str(v) && /^v\d+\.\d+\.\d+\S*$/.test(v), os: v => str(v) && LINUX.test(v), cpus: v => int(v) && v > 0, net: nest(NET), soak: sum64, run: sum64, go: sum64, code: sum64 };
const STATE = { id: ID, code: maybe(int), signal: maybe(v => str(v) && /^SIG[A-Z0-9]+$/.test(v)), stopped: bool, outer: maybe(nest({ a: pt, b: pt })), net: maybe(nest(NET)) };
const LAST = { id: ID, minutes: num, state: only('pass', 'fail', 'incomplete'), code: only(0, 1, 3), stopped: bool, began: int, ended: int, ran: maybe(nest({ wall: num, mono: num })), runs: int, slots: int, gc: bool, rows: int, sha: sum64, why: str };
// 外面自己量的時間：{ a: [日曆, 計時器], b: [日曆, 計時器] }，開它以前和它離開以後各一次
const outside = (w, r) => {
  const bad = [], wall = w.b[0] - w.a[0], mono = w.b[1] - w.a[1];
  if (wall < 0 || mono < 0) bad.push('外面的時鐘倒退'); if (Math.abs(wall - mono) > Math.max(SKEW, mono * DRIFT)) bad.push(`外面的兩個時鐘相差 ${((wall - mono) / 1000).toFixed(3)} 秒`);
  if (r.ran && (mono < r.ran.mono || r.began < w.a[0] || r.ended > w.b[0] || r.ended - r.began < r.ran.wall)) bad.push(`外面量到 ${(mono / 60000).toFixed(2)} 分，裝不下裡面說的起訖`); return bad;
};
/*
 * o：{ text 原始輸出, calls 逐次紀錄的文字, start 開始那一筆, proc 程序狀態那一筆 }。剛跑完和事後核對都走這裡。
 * 每一筆先驗欄位和型別，不合就只寫哪一欄，裡面的值都不再拿來用；結束紀錄自己寫的「失敗」也要型別全對才算數，其他失敗只看逐次紀錄（30zr）
 * 四樣東西各有各的來源，一欄一欄明白取用，不會把哪一筆整個攤開來蓋掉別的
 */
function judge(o) {
  const text = String(o.text), calls = String(o.calls), s = o.start, p = o.proc, bad = [], lines = text.split('\n').filter(x => x.trim()), recs = lines.filter(x => x.startsWith(HEAD)), sOff = fields(s, START), pOff = fields(p, STATE), id = s && ID(s.id) ? s.id : '', minutes = s && START.minutes(s.minutes) ? s.minutes : 0;
  if (sOff) bad.push(`開始那一筆：${sOff}`); if (pOff) bad.push(`程序狀態那一筆：${pOff}`); // 知道是哪一次就查得出明確的錯；只缺分鐘數，不能讓真的失敗跟著不見。不知道是哪一次，就不能拿來定罪（30zt）
  const v = id ? audit(calls, { id, minutes }) : { fail: [], bad: ['不知道是哪一次，逐次紀錄沒辦法核對'], lines: [], z: null, rows: 0 }, fail = v.fail.slice(); let r = null; try { r = JSON.parse(recs[recs.length - 1].slice(HEAD.length)); } catch (e) { r = null; } const rOff = fields(r, LAST);
  if (!pOff) {
    if (p.signal !== null) bad.push(`被 ${p.signal} 結束`); if (p.stopped !== false) bad.push('收到中止訊號'); if ((p.code === null) === (p.signal === null)) bad.push('程序狀態的退出碼和訊號互相矛盾，或還沒等到它離開');
    if (p.id !== id) bad.push('程序狀態不是這一次的'); if (!p.outer) bad.push('沒有外面量的時間'); if (!p.net) bad.push('跑完以後沒有再確認斷網');
  }
  if (!sOff && s.net.id !== id) bad.push('開始的斷網檢查不是這一次的');
  if (!sOff && !pOff && p.outer) {
    if (Date.parse(s.at) !== p.outer.a[0]) bad.push(`開始寫 ${s.at}，跟外面量的起點不同`); if (s.net.at < p.outer.a[0] || (!rOff && s.net.at > r.began)) bad.push('開始的斷網檢查不是在開跑以前做的');
    if (p.net) { if (p.net.id !== id) bad.push('跑完的斷網檢查不是這一次的'); if (p.net.at > p.outer.b[0] || (!rOff && p.net.at < r.ended)) bad.push('跑完的斷網檢查不是在離開以後做的'); if (!same(s.net, p.net)) bad.push('開跑前和跑完以後的網路狀態不同'); }
  }
  if (recs.length !== 1) bad.push(recs.length ? `結束紀錄有 ${recs.length} 筆` : '沒有結束紀錄'); else if (!lines[lines.length - 1].startsWith(HEAD)) bad.push('結束紀錄不在最後一行'); else if (!text.endsWith('\n')) bad.push('結束紀錄沒有寫完整');
  if (recs.length && rOff) bad.push(r === null ? '結束紀錄讀不出來' : `結束紀錄的欄位不對：${rOff}`);
  if (!rOff) {
    if (r.id !== id) bad.push('結束紀錄不是這一次的'); if (minutes && r.minutes !== minutes) bad.push(`結束紀錄寫 ${r.minutes} 分鐘，這次是 ${minutes} 分鐘`); if (!pOff && r.code !== p.code) bad.push(`退出碼是 ${p.code}，結束紀錄寫 ${r.code}`); if (r.stopped !== false) bad.push('跑的那一支收到中止訊號');
    if (r.state === 'fail' && r.id === id) fail.push(r.why || '結束紀錄寫失敗'); else if (r.state !== 'pass' || r.code !== 0) bad.push(r.why || `結束紀錄寫 ${r.state}`); else if (r.why !== '') bad.push(`結束紀錄寫通過，原因卻寫「${r.why}」`);
    if (r.rows !== v.rows || r.sha !== hash(calls)) bad.push(`逐次紀錄跟結束紀錄不是同一份（${v.rows} 筆，結束紀錄寫 ${r.rows} 筆）`);
    if (v.z && (!r.ran || r.ran.wall !== v.z.ran.wall || r.ran.mono !== v.z.ran.mono || r.runs !== v.z.runs || r.slots !== v.z.slots || r.gc !== v.gc)) bad.push(`結束紀錄寫 ${r.runs} 次、${r.slots} 段，重算是 ${v.z.runs} 次、${v.z.slots} 段，或時間對不上`);
    if (v.span && !(r.began <= v.span[0] && v.span[1] <= r.ended)) bad.push('逐次紀錄的時間不在結束紀錄的起訖裡面');
    if (v.z && v.z.state === 'pass' && text !== `${v.lines.join('\n')}\n${HEAD}${JSON.stringify(r)}\n`) bad.push('原始輸出跟逐次紀錄重算出來的字不同'); if (!pOff && p.outer) bad.push(...outside(p.outer, r));
  }
  bad.push(...v.bad); if ((!v.z || v.z.state !== 'pass') && !bad.length && !fail.length) bad.push('逐次紀錄重算沒有通過');
  const why = [...new Set([...fail, ...bad])].filter(Boolean).join('；').replace(/[\r\n\u2028\u2029]+/g, ' '); return fail.length ? { state: 'fail', code: 1, why } : bad.length ? { state: 'incomplete', code: 3, why } : { state: 'pass', code: 0, why: '' };
}
const say = (v, minutes, id) => `${DONE}${{ pass: '通過', fail: '失敗', incomplete: '未完成，不能當成跑過' }[v.state]}（${minutes === 480 ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`}，編號 ${id}）${v.why ? `：${v.why}` : ''}`;
// 這一版工具和診斷程式的指紋
const sum = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), tools = () => { const up = path.join(__dirname, '..'), h = crypto.createHash('sha256'); fs.readdirSync(up).filter(f => /\.js$/.test(f)).sort().forEach(f => h.update(`${f} ${sum(path.join(up, f))}\n`)); return { soak: sum(path.join(__dirname, 'soak.js')), run: sum(path.join(__dirname, 'long-run.js')), go: sum(__filename), code: h.digest('hex') }; };
// 拿存下來的整份輸出再核對一次：開始、程序狀態、驗收結果都要唯一、在對的位置，結論要跟重算的一模一樣。calls 只能是旁邊那個檔的內容
function recheck(file, calls, mine) {
  const l = file.split('\n'), at = h => l.map((x, i) => (x.startsWith(h) ? i : -1)).filter(i => i >= 0), n = l.length, bad = [];
  // 同一欄寫兩次、多了空白，解讀出來會跟看到的不同，所以寫法也要一模一樣
  const get = (i, h, w) => { try { const x = JSON.parse(l[i].slice(h.length)); if (JSON.stringify(x) !== l[i].slice(h.length)) bad.push(`${w}那一筆寫法不對（同一欄寫了兩次，或多了空白）`); return x; } catch (e) { return null; } };
  if (l[n - 1] !== '' || at(OPEN).join() !== '0' || at(PROC).join() !== String(n - 3) || at(DONE).join() !== String(n - 2)) bad.push('輸出檔的開始、程序狀態、驗收結果不是各一行、或不在該在的位置');
  const start = get(0, OPEN, '開始'), proc = bad.length ? null : get(n - 3, PROC, '程序狀態'), v = judge({ text: l.slice(1, Math.max(1, n - 3)).map(x => `${x}\n`).join(''), calls, start, proc });
  if (!fields(start, START) && l[n - 2] !== say(v, start.minutes, start.id)) bad.push('驗收結果那一行跟重算的不同'); Object.keys(mine).forEach(k => { if (start && start[k] !== mine[k]) bad.push(`不是同一版程式（${k}）`); });
  return !bad.length || v.state === 'fail' ? v : { state: 'incomplete', code: 3, why: [...bad, v.why].filter(Boolean).join('；') };
}
module.exports = { judge, recheck, probe, say };
if (require.main === module) {
  const quit = s => { console.log(s); process.exit(2); };
  // 工具自己出錯不是「失敗」：Node 沒接住的錯誤會退出 1，跟失敗分不開，所以一律接住，退出 3（30zr）
  const broke = e => { process.exitCode = 3; try { console.log(`未完成，沒有結論：驗收工具自己出錯（${String((e && (e.code || e.message)) || '不明').slice(0, 100)}）`); } catch (x) { /* 連印都印不出來，就只剩退出碼 */ } };
  process.on('uncaughtException', e => { broke(e); if (p) p.kill('SIGKILL'); process.exit(3); }); let p = null;
  if (process.argv[2] === '--check') { const f = process.argv[3]; if (!f || !fs.existsSync(f) || !fs.existsSync(`${f}.calls`)) quit('請給輸出檔名，旁邊要有同名的 .calls'); const v = recheck(fs.readFileSync(f, 'utf8'), fs.readFileSync(`${f}.calls`, 'utf8'), tools()); console.log(`重新核對　${v.state === 'pass' ? '符合，存下來的結論成立' : `不能當成通過（${v.state === 'fail' ? '失敗' : '未完成'}）：${v.why}`}`); process.exit(v.code); }
  const minutes = Number(process.argv[2]), file = process.argv[3], calls = `${file}.calls`;
  if (!(minutes > 0 && minutes <= 480) || !file) quit('請給 1 到 480 的分鐘數，和一個新的輸出檔名'); [file, calls].forEach(f => { if (fs.existsSync(f)) quit(`${f} 已經在了，不接著寫、不覆蓋，請換一個檔名`); });
  const clock = () => [Date.now(), Number(process.hrtime.bigint()) / 1e6], a = clock(), way = probe(read); if (way.why) quit(`${way.why}，請用 unshare -rn 開`);
  const id = crypto.randomBytes(8).toString('hex'), put = s => { fs.writeSync(fd, s); process.stdout.write(s); }; let text = '', stopped = false, end = null, fd;
  const start = { id, minutes, at: new Date(a[0]).toISOString(), node: process.version, os: `${os.platform()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, net: looked(id, way), ...tools() };
  // 寫進去以後才發現自己的紀錄不合格，就白跑了，所以開跑前先核對
  const off = fields(start, START); if (off) quit(`開始那一筆不合格（${off}），沒有開跑。只支援 Linux`); try { fd = fs.openSync(file, 'wx'); } catch (e) { quit(`開不了新的輸出檔（${e.code}）`); }
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stopped = true; if (p) p.kill(s); }));
  put(`${OPEN}${JSON.stringify(start)}\n`);
  p = spawn(process.execPath, ['--expose-gc', path.join(__dirname, 'long-run.js'), String(minutes)], { env: { ...process.env, LONGID: id, LONGCALLS: calls } }); const add = d => { text += d; put(String(d)); }; p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stdout.on('data', add); p.stderr.on('data', add);
  p.on('error', e => add(`開不起來 ${e.message}\n`));
  // 離開以後再查一次斷網。查到有外路或查不出來，照查到的寫，核對時不會通過
  p.on('close', (code, signal) => { const net = looked(id, probe(read)), b = clock(); setTimeout(() => setImmediate(() => { end = { code, signal, outer: { a, b }, net }; }), 0); });
  // 真的要離開時才寫結論
  process.on('exit', () => { try {
    if (text && !text.endsWith('\n')) { put('\n'); } const e = end || { code: null, signal: null, outer: null, net: null }, proc = { id, code: e.code, signal: e.signal, stopped, outer: e.outer, net: e.net }, v = judge({ text, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '', start, proc });
    process.exitCode = v.code; put(`${PROC}${JSON.stringify(proc)}\n${say(v, minutes, id)}\n`);
  } catch (e) { broke(e); } });
}
