/*
 * 正式長測從這裡開。開 long-run.js、存下原始輸出，等它真的離開以後才核對、才下結論。
 * 用法：unshare -rn node trend-s1/check/long-go.js 分鐘數 新的輸出檔。會寫兩個檔：輸出檔（畫面上的字）、輸出檔.calls（逐次紀錄）。檔案已經在就停，不接著寫、不覆蓋
 * 　　　node trend-s1/check/long-go.js --check 輸出檔。不跑測試，只拿存下來的兩個檔重新核對一次
 * 要全部成立才算通過（30zn）：
 *   程序：退出碼 0、不是被訊號結束、兩邊都沒有收過中止訊號，外面自己量的兩個時鐘也走得夠久、對得上
 *   結束紀錄：唯一、在最後一行、編號和分鐘數是這一次的，筆數和指紋跟逐次紀錄相同
 *   逐次紀錄：用 soak.js 的 audit() 從第一筆重新判一次也符合，重算的時間、次數、段數跟結束紀錄相同，重新產生的每一行字跟原始輸出逐字相同
 * 已經看得出來的失敗（連續 3 次超過 5 秒、答案不同、出錯、記憶體上升）一律是失敗，不會因為別的地方缺證據就降成未完成
 * 退出碼：0 通過，1 失敗，2 用法不對，3 未完成。沒有「驗收結果」這一行，就是沒有結論
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { audit, plan, hash, SKEW, DRIFT } = require('./soak.js'), HEAD = '結束紀錄　', OPEN = '開始　', PROC = '程序狀態　', DONE = '驗收結果　';
const num = v => typeof v === 'number' && Number.isFinite(v), KEYS = 'id,minutes,state,code,stopped,began,ended,ran,runs,slots,gc,rows,sha,why';
// 外面自己量的時間：{ a: [日曆, 計時器], b: [日曆, 計時器] }，開它以前和它離開以後各一次
const outside = (o, r) => {
  const w = o.outer, bad = []; if (!w || ![w.a, w.b].every(x => Array.isArray(x) && x.length === 2 && x.every(num))) return ['沒有外面量的時間']; const wall = w.b[0] - w.a[0], mono = w.b[1] - w.a[1];
  if (wall < 0 || mono < 0) bad.push('外面的時鐘倒退'); if (Math.abs(wall - mono) > Math.max(SKEW, mono * DRIFT)) bad.push(`外面的兩個時鐘相差 ${((wall - mono) / 1000).toFixed(3)} 秒`);
  if (r.ran && (mono < r.ran.mono || r.began < w.a[0] || r.ended > w.b[0] || r.ended - r.began < r.ran.wall)) bad.push(`外面量到 ${(mono / 60000).toFixed(2)} 分，裝不下裡面說的起訖`); return bad;
};
// o：{ text 原始輸出, calls 逐次紀錄的文字, code, signal, id, minutes, stopped, outer }
function judge(o) {
  const lines = o.text.split('\n').filter(x => x.trim()), recs = lines.filter(x => x.startsWith(HEAD)), bad = [], v = audit(o.calls, { id: o.id, minutes: o.minutes }), fail = v.fail.slice(); let r = null; try { r = JSON.parse(recs[recs.length - 1].slice(HEAD.length)); } catch (e) { r = null; }
  if (o.signal) bad.push(`被 ${o.signal} 結束`); if (o.stopped) bad.push('收到中止訊號'); if (recs.length !== 1) bad.push(recs.length ? `結束紀錄有 ${recs.length} 筆` : '沒有結束紀錄'); else if (!lines[lines.length - 1].startsWith(HEAD)) bad.push('結束紀錄不在最後一行'); else if (!o.text.endsWith('\n')) bad.push('結束紀錄沒有寫完整');
  if (recs.length && (!r || typeof r !== 'object')) { r = null; bad.push('結束紀錄讀不出來'); }
  if (r) {
    if (Object.keys(r).join() !== KEYS || ![r.began, r.ended, r.runs, r.slots, r.rows].every(num) || !r.ran || !num(r.ran.wall) || !num(r.ran.mono) || typeof r.gc !== 'boolean' || typeof r.stopped !== 'boolean') bad.push('結束紀錄的欄位不對');
    if (r.id !== o.id) bad.push('結束紀錄不是這一次的'); if (r.minutes !== o.minutes) bad.push(`結束紀錄寫 ${r.minutes} 分鐘，這次是 ${o.minutes} 分鐘`); if (r.code !== o.code) bad.push(`退出碼是 ${o.code}，結束紀錄寫 ${r.code}`); if (r.stopped) bad.push('跑的那一支收到中止訊號');
    if (r.state === 'fail' && r.id === o.id) fail.push(r.why || '結束紀錄寫失敗'); else if (r.state !== 'pass' || r.code !== 0) bad.push(r.why || `結束紀錄寫 ${r.state}`);
    if (r.rows !== v.rows || r.sha !== hash(o.calls)) bad.push(`逐次紀錄跟結束紀錄不是同一份（${v.rows} 筆，結束紀錄寫 ${r.rows} 筆）`);
    if (v.z && (!r.ran || r.ran.wall !== v.z.ran.wall || r.ran.mono !== v.z.ran.mono || r.runs !== v.z.runs || r.slots !== v.z.slots || r.gc !== v.gc)) bad.push(`結束紀錄寫 ${r.runs} 次、${r.slots} 段，重算是 ${v.z.runs} 次、${v.z.slots} 段，或時間對不上`);
    if (v.z && v.z.state === 'pass' && o.text !== `${v.lines.join('\n')}\n${HEAD}${JSON.stringify(r)}\n`) bad.push('原始輸出跟逐次紀錄重算出來的字不同'); bad.push(...outside(o, r));
  }
  bad.push(...v.bad); if (!v.z || v.z.state !== 'pass') { if (!bad.length && !fail.length) bad.push('逐次紀錄重算沒有通過'); }
  const why = [...new Set([...fail, ...bad])].filter(Boolean).join('；'); return fail.length ? { state: 'fail', code: 1, why } : bad.length ? { state: 'incomplete', code: 3, why } : { state: 'pass', code: 0, why: '' };
}
const say = (v, minutes, id) => `${DONE}${{ pass: '通過', fail: '失敗', incomplete: '未完成，不能當成跑過' }[v.state]}（${minutes === 480 ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`}，編號 ${id}）${v.why ? `：${v.why}` : ''}`;
// 這一版工具和診斷程式的指紋
const sum = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'), tools = () => { const up = path.join(__dirname, '..'), h = crypto.createHash('sha256'); fs.readdirSync(up).filter(f => /\.js$/.test(f)).sort().forEach(f => h.update(`${f} ${sum(path.join(up, f))}\n`)); return { soak: sum(path.join(__dirname, 'soak.js')), run: sum(path.join(__dirname, 'long-run.js')), go: sum(__filename), code: h.digest('hex') }; };
// 拿存下來的整份輸出再核對一次：開始、程序狀態、驗收結果都要唯一、在對的位置，結論要跟重算的一模一樣
function recheck(file, calls, mine) {
  const l = file.split('\n'), at = h => l.map((x, i) => (x.startsWith(h) ? i : -1)).filter(i => i >= 0), n = l.length, bad = [], get = (i, h) => { try { return JSON.parse(l[i].slice(h.length)); } catch (e) { return null; } };
  if (l[n - 1] !== '' || at(OPEN).join() !== '0' || at(PROC).join() !== String(n - 3) || at(DONE).join() !== String(n - 2)) return { state: 'incomplete', code: 3, why: '輸出檔的開始、程序狀態、驗收結果不是各一行、或不在該在的位置' };
  const a = get(0, OPEN), b = get(n - 3, PROC); if (!a || !b) return { state: 'incomplete', code: 3, why: '開始或程序狀態讀不出來' };
  const v = judge({ text: l.slice(1, n - 3).map(x => `${x}\n`).join(''), calls, id: a.id, minutes: a.minutes, ...b }); if (l[n - 2] !== say(v, a.minutes, a.id)) bad.push('驗收結果那一行跟重算的不同'); Object.keys(mine).forEach(k => { if (a[k] !== mine[k]) bad.push(`不是同一版程式（${k}）`); });
  return !bad.length || v.state === 'fail' ? v : { state: 'incomplete', code: 3, why: [v.why, ...bad].filter(Boolean).join('；') };
}
/*
 * 有沒有對外的路。直接讀系統的網路介面表和路由表（有的環境裡 Node 自己的查詢會出錯）。讀不到就當作不能確認，不放行
 * 只有 lo 才行；系統自己附的空通道（tunl0 這一類）沒有任何路由也可以
 */
const offline = (dev, v4, v6) => { if (typeof dev !== 'string' || !/^\s*lo:/m.test(dev)) return '讀不到網路介面表，不能確認有沒有斷網'; const names = dev.split('\n').map(x => (x.match(/^\s*([^\s:|]+):/) || [])[1]).filter(Boolean), odd = names.filter(x => x !== 'lo' && !/^(tunl|sit|gre|gretap|erspan|ip_vti|ip6_vti|ip6tnl|ip6gre)0$/.test(x)); if (odd.length) return `還有對外網路（${odd.join('、')}）`; const via = [...String(v4 || '').split('\n').slice(1).map(x => x.trim().split(/\s+/)[0]), ...String(v6 || '').split('\n').map(x => x.trim().split(/\s+/).pop())].filter(x => x && x !== 'lo'); return via.length ? `還有對外的路由（${[...new Set(via)].join('、')}）` : ''; };
const net = () => { const get = f => { try { return fs.readFileSync(`/proc/self/net/${f}`, 'utf8'); } catch (e) { return null; } }; return offline(get('dev'), get('route'), get('ipv6_route')); };
module.exports = { judge, recheck, offline, say };
if (require.main === module) {
  const quit = s => { console.log(s); process.exit(2); };
  if (process.argv[2] === '--check') { const f = process.argv[3]; if (!f || !fs.existsSync(f) || !fs.existsSync(`${f}.calls`)) quit('請給輸出檔名，旁邊要有同名的 .calls'); const v = recheck(fs.readFileSync(f, 'utf8'), fs.readFileSync(`${f}.calls`, 'utf8'), tools()); console.log(`重新核對　${v.state === 'pass' ? '符合，存下來的結論成立' : `不成立：${v.why}`}`); process.exit(v.code); }
  const minutes = Number(process.argv[2]), file = process.argv[3], calls = `${file}.calls`;
  if (!(minutes > 0 && minutes <= 480) || !file) quit('請給 1 到 480 的分鐘數，和一個新的輸出檔名'); [file, calls].forEach(f => { if (fs.existsSync(f)) quit(`${f} 已經在了，不接著寫、不覆蓋，請換一個檔名`); });
  const way = net(); if (way) quit(`${way}，請用 unshare -rn 開`);
  const id = crypto.randomBytes(8).toString('hex'), fd = fs.openSync(file, 'wx'), put = s => { fs.writeSync(fd, s); process.stdout.write(s); }, clock = () => [Date.now(), Number(process.hrtime.bigint()) / 1e6]; let text = '', stopped = false, end = null, p = null;
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stopped = true; if (p) p.kill(s); }));
  put(`${OPEN}${JSON.stringify({ id, minutes, at: new Date().toISOString(), node: process.version, os: `${os.platform()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, net: '只有 lo', ...tools() })}\n`);
  const a = clock(); p = spawn(process.execPath, ['--expose-gc', path.join(__dirname, 'long-run.js'), String(minutes)], { env: { ...process.env, LONGID: id, LONGCALLS: calls } }); const add = d => { text += d; put(String(d)); }; p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stdout.on('data', add); p.stderr.on('data', add);
  p.on('error', e => add(`開不起來 ${e.message}\n`));
  p.on('close', (code, signal) => { const b = clock(); setTimeout(() => setImmediate(() => { end = { code, signal, outer: { a, b } }; }), 0); });
  // 真的要離開時才寫結論
  process.on('exit', () => {
    if (text && !text.endsWith('\n')) { put('\n'); } const s = end ? { ...end, stopped } : { code: null, signal: null, outer: null, stopped }, v = end ? judge({ text, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '', ...s, id, minutes }) : { state: 'incomplete', code: 3, why: '還沒等到它離開' };
    process.exitCode = v.code; put(`${PROC}${JSON.stringify(s)}\n${say(v, minutes, id)}\n`);
  });
}
