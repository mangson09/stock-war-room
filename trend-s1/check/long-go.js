/*
 * 正式長測從這裡開。開 long-run.js、存下原始輸出，等它真的離開以後才核對、才下結論。
 * 用法：unshare -rn node trend-s1/check/long-go.js 分鐘數 新的輸出檔。會寫兩個檔：輸出檔（畫面上的字）、輸出檔.calls（每一次計算、每一段取樣）。檔案已經在就停，不接著寫、不覆蓋
 * 要全部成立才算通過：退出碼 0、不是被訊號結束、最後一行是唯一的結束紀錄而且編號和分鐘數是這一次的、紀錄說規則都符合、沒有收過中止訊號，再拿逐次紀錄用 soak.js 的規則從頭重算一遍也符合
 * 退出碼：0 通過，1 失敗，2 用法不對，3 未完成。沒有「驗收結果」這一行，就是沒有結論
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { plan, enough, rise, JOBS } = require('./soak.js'), HEAD = '結束紀錄　';
// o：{ text 原始輸出, calls 逐次紀錄的文字, code, signal, id, minutes, stopped }
function judge(o) {
  const lines = o.text.split('\n').filter(x => x.trim()), recs = lines.filter(x => x.startsWith(HEAD)), bad = []; let r = null; try { r = JSON.parse(recs[recs.length - 1].slice(HEAD.length)); } catch (e) { r = null; }
  if (o.signal) bad.push(`被 ${o.signal} 結束`); if (o.stopped) bad.push('收到中止訊號'); if (recs.length !== 1) bad.push(recs.length ? `結束紀錄有 ${recs.length} 筆` : '沒有結束紀錄'); else if (!lines[lines.length - 1].startsWith(HEAD)) bad.push('結束紀錄不在最後一行'); else if (!o.text.endsWith('\n')) bad.push('結束紀錄沒有寫完整');
  if (recs.length && !r) bad.push('結束紀錄讀不出來'); if (!r) return { state: 'incomplete', code: 3, why: bad.join('；') };
  if (r.id !== o.id) bad.push('結束紀錄不是這一次的'); if (r.minutes !== o.minutes) bad.push(`結束紀錄寫 ${r.minutes} 分鐘，這次是 ${o.minutes} 分鐘`); if (r.code !== o.code) bad.push(`退出碼是 ${o.code}，結束紀錄寫 ${r.code}`); if (r.stopped) bad.push('跑的那一支收到中止訊號');
  if (r.state === 'fail') return { state: 'fail', code: 1, why: [r.why, ...bad].join('；') };
  if (r.state !== 'pass' || r.code !== 0) bad.push(r.why || `結束紀錄寫 ${r.state}`);
  let rows = []; try { rows = String(o.calls).split('\n').filter(Boolean).map(x => JSON.parse(x)); } catch (e) { bad.push('逐次紀錄讀不出來'); }
  const hits = rows.filter(x => x.k != null), slots = rows.filter(x => x.slot != null); if (hits.length !== r.runs) bad.push(`逐次紀錄有 ${hits.length} 次，結束紀錄寫 ${r.runs} 次`); if (slots.some((x, i) => x.slot !== i + 1) || slots.length !== r.slots) bad.push('取樣紀錄的段數不對');
  if (!bad.length) { bad.push(...enough(plan(o.minutes), JOBS, { ran: r.ran || { wall: 0, mono: 0 }, gc: r.gc, slots, hits })); const m = rise(slots.map(x => x.mem)); if (m && m.up) return { state: 'fail', code: 1, why: '重算：記憶體上升' }; }
  return bad.length ? { state: 'incomplete', code: 3, why: bad.join('；') } : { state: 'pass', code: 0, why: '' };
}
module.exports = { judge };
if (require.main === module) {
  const minutes = Number(process.argv[2]), file = process.argv[3], calls = `${file}.calls`, quit = s => { console.log(s); process.exit(2); };
  if (!(minutes > 0 && minutes <= 480) || !file) quit('請給 1 到 480 的分鐘數，和一個新的輸出檔名'); [file, calls].forEach(f => { if (fs.existsSync(f)) quit(`${f} 已經在了，不接著寫、不覆蓋，請換一個檔名`); });
  if (Object.values(os.networkInterfaces()).flat().some(x => !x.internal)) quit('還有對外網路，請用 unshare -rn 開');
  const id = crypto.randomBytes(8).toString('hex'), fd = fs.openSync(file, 'wx'), put = s => { fs.writeSync(fd, s); process.stdout.write(s); }, sum = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, f))).digest('hex'); let text = '', stopped = false, end = null, p = null;
  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(s => process.on(s, () => { stopped = true; if (p) p.kill(s); }));
  put(`開始　${JSON.stringify({ id, minutes, at: new Date().toISOString(), node: process.version, os: `${os.platform()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, soak: sum('soak.js'), run: sum('long-run.js'), go: sum('long-go.js') })}\n`);
  p = spawn(process.execPath, ['--expose-gc', path.join(__dirname, 'long-run.js'), String(minutes)], { env: { ...process.env, LONGID: id, LONGCALLS: calls } }); const add = d => { text += d; put(String(d)); }; p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stdout.on('data', add); p.stderr.on('data', add);
  p.on('error', e => { text += `開不起來 ${e.message}\n`; });
  p.on('close', (code, signal) => setTimeout(() => setImmediate(() => { end = { code, signal }; }), 0));
  // 真的要離開時才寫結論
  process.on('exit', () => { const v = end ? judge({ text, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '', ...end, id, minutes, stopped }) : { state: 'incomplete', code: 3, why: '還沒等到它離開' }; process.exitCode = v.code; put(`驗收結果　${{ pass: '通過', fail: '失敗', incomplete: '未完成，不能當成跑過' }[v.state]}（${minutes === 480 ? '正式長測 480 分鐘' : `短測 ${minutes} 分鐘，只驗工具，不抵 8 小時`}，編號 ${id}）${v.why ? `：${v.why}` : ''}\n`); });
}
